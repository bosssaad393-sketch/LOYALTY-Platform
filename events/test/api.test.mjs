// node --test test/   (PGLITE=path/to/pglite/dist/index.js when the package is not installed here). Invented data.
import { before, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";
import { api, sha256, vapid, newKeys } from "../core.js";
import { database } from "../dev.mjs";
import { migration } from "../db/migrate.mjs";
import { databaseUrl } from "../db/url.mjs";
import { START } from "../site/start.js";

let db, call, pushed = [], owner, a, b;
const DAY = new Date(Date.now() - 2 * 3600_000).toISOString().slice(0, 10); // Bahrain is UTC+3, the day turns at 5
const token = () => randomBytes(12).toString("base64url");
const order = (n, over = {}) => { const qty = over.qty ?? 1; const at = new Date().toISOString(); return { id: randomUUID(), token: token(), day: DAY, letter: "", n, lines: [{ id: "tikka-taco", name: "Tikka Taco", opt: "spicy", optName: "Spicy", qty, price: 2000 }], total: 2000 * qty, method: "cash", status: "making", statusAt: at, at, ...over }; };
const sync = async (t, ...orders) => (await call("sync", { orders }, t)).body;
const later = (o, status, ms = 5) => ({ ...o, status, statusAt: new Date(Date.parse(o.statusAt) + ms).toISOString() });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

before(async () => {
  const d = await database(); db = d.db;
  const handle = api({ rpc: d.rpc, fetch: async (url, o) => { pushed.push({ url, auth: o.headers.authorization }); return new Response(null, { status: url.includes("gone") ? 410 : 201 }); } });
  call = async (name, body = {}, t = "", ip = "1.1.1.1", method = "POST") => {
    const r = await handle(new Request(`http://x/api/${name}`, { method, headers: { "x-events-token": t, "x-real-ip": ip }, body: method === "POST" ? (typeof body === "string" ? body : JSON.stringify(body)) : undefined }));
    return { status: r.status, body: await r.json() };
  };
  await db.query("update events.settings set setup_code = $1", [await sha256("one-time-code-0123456789")]);
});

test("nothing opens before the PINs are set, and the setup code works once", async () => {
  assert.equal((await call("login", { role: "staff", pin: "111222" })).body.error, "not_set_up");
  assert.equal((await call("setup", { code: "wrong-code-01234567890", owner: "123456", staff: "111222" })).status, 403);
  assert.equal((await call("setup", { code: "one-time-code-0123456789", owner: "111222", staff: "111222" })).body.error, "same_pin");
  assert.equal((await call("setup", { code: "one-time-code-0123456789", owner: "123456", staff: "111222" })).status, 200);
  assert.equal((await call("setup", { code: "one-time-code-0123456789", owner: "999999", staff: "888888" })).status, 403);
  const kept = (await db.query("select owner_pin, staff_pin from events.settings")).rows[0];
  assert.ok(!JSON.stringify(kept).includes("123456"));
});

test("sign-in: right PIN for the right screen; letters and numbers", async () => {
  assert.equal((await call("login", { role: "owner", pin: "111222" })).status, 401);
  owner = (await call("login", { role: "owner", pin: "123456" })).body.token;
  const one = (await call("login", { role: "staff", pin: "111222" })).body, two = (await call("login", { role: "staff", pin: "111222" })).body;
  assert.deepEqual([one.letter, two.letter, one.last, one.day], ["", "B", 0, DAY]);
  a = one.token; b = two.token;
  assert.equal((await call("sync", { orders: [] }, owner)).status, 401, "a dashboard token is not a Sunmi");
  assert.equal((await call("report", {}, a)).status, 401, "a Sunmi token does not open the dashboard");
  assert.equal((await call("report", {}, "")).status, 401);
});

test("an order sent twice is one order, and every Sunmi sees it", async () => {
  const o = order(1);
  assert.deepEqual((await sync(a, o)).saved, [o.id]);
  await sync(a, o);
  assert.equal((await db.query("select count(*)::int c from events.orders")).rows[0].c, 1);
  const seen = (await sync(b)).orders;
  assert.deepEqual([seen.length, seen[0].n, seen[0].status, seen[0].total], [1, 1, "making", 2000]);
});

test("a bad order is refused alone; the good one beside it is kept", async () => {
  const good = order(2), wrong = order(3, { total: 1 }), minus = order(4); minus.lines[0].qty = -1; minus.total = -2000;
  const r = await sync(a, wrong, good, minus, { nonsense: true });
  assert.deepEqual(r.saved, [good.id]);
  assert.equal(r.refused.length, 3);
});

test("ready wakes the guest's phone, once; a made-up address never", async () => {
  const o = order(5); await sync(a, o);
  assert.equal((await call("alert", { o: o.token, endpoint: "https://evil.example/x" })).status, 400);
  assert.equal((await call("alert", { o: o.token, endpoint: "https://fcm.googleapis.com/fcm/send/one" })).body.ok, true);
  assert.equal((await call("alert", { o: o.token, endpoint: "https://fcm.googleapis.com/gone" })).body.ok, true);
  assert.equal((await call("alert", { o: token(), endpoint: "https://fcm.googleapis.com/fcm/send/one" })).body.ok, false);
  await wait(10);
  const r = later(o, "ready"); await sync(b, r); await sync(b, r); await sync(a, o);
  assert.equal(pushed.filter((p) => p.url.endsWith("/one")).length, 1);
  assert.match(pushed[0].auth, /^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=[\w-]{87}$/);
  assert.equal((await db.query("select count(*)::int c from events.alerts")).rows[0].c, 1, "the address that is gone is forgotten");
  assert.equal((await call("track", { o: o.token })).body.order.status, "ready");
});

test("the guest's page: number, how many are before, and nothing about anyone else", async () => {
  const o = order(6, { qty: 2 }); await sync(a, o);
  const t = (await call("track", { o: o.token })).body.order;
  assert.deepEqual([t.number, t.status, t.total, t.ahead], ["6", "making", 4000, 2]);
  assert.deepEqual(Object.keys(t).sort(), ["ahead", "at", "lines", "number", "status", "total"]);
  assert.equal((await call("track", { o: token() })).body.order, null);
  assert.equal((await call("track", { o: "' or 1=1 --xxxxx" })).body.order, null);
});

test("the number on the receipt opens that order, however it is typed, and only today", async () => {
  const o = order(8); await sync(a, o);
  for (const number of ["8", " ٨ ", "#8", "۸", "08"]) assert.equal((await call("find", { number })).body.o, o.token, number);
  for (const number of ["9999", "", "8 or 1=1", "ABC8", "%"]) assert.equal((await call("find", { number })).body.o, null, number);
  assert.equal((await call("find", { number: 8 })).status, 400);
  await db.query("update events.orders set day = day - 1 where id = $1", [o.id]);
  assert.equal((await call("find", { number: "8" })).body.o, null, "yesterday's number 8 is not today's");
  await db.query("delete from events.orders where id = $1", [o.id]);
});

test("undo works, an old status never beats a newer one, and cancelled stays cancelled", async () => {
  const o = order(7); await sync(a, o); await wait(30);
  const ready = later(o, "ready", 10), back = later(o, "making", 20), stale = later(o, "done", 5);
  await sync(a, ready); await sync(a, back); await sync(b, stale);
  assert.equal((await call("track", { o: o.token })).body.order.status, "making");
  assert.equal((await call("cancel", { id: o.id }, owner)).body.ok, true);
  await sync(a, { ...later(o, "ready"), statusAt: new Date(Date.now() + 9e6).toISOString() });
  assert.equal((await call("track", { o: o.token })).body.order.status, "cancelled");
});

test("a cancel made with no internet wins, even when another Sunmi pressed Ready later", async () => {
  const o = order(9); await sync(a, o); await wait(30);
  const cancel = later(o, "cancelled", 5);
  await sync(b, later(o, "ready", 20)); await sync(a, cancel);
  assert.equal((await call("track", { o: o.token })).body.order.status, "cancelled");
  await db.query("delete from events.orders where id = $1", [o.id]);
});

test("the Sunmi is always told the last number it gave out", async () => {
  const r = await sync(a);
  assert.deepEqual([r.last, r.day], [7, DAY]);
  assert.equal((await sync(b)).last, 0);
});

test("orders taken with no internet arrive later, with their own time and ready already pressed", async () => {
  const at = new Date(Date.now() - 40 * 60_000).toISOString();
  const o = order(8, { at, status: "done", statusAt: at, method: "benefit" });
  assert.deepEqual((await sync(a, o)).saved, [o.id]);
  const row = (await db.query("select created_at, status from events.orders where id = $1", [o.id])).rows[0];
  assert.deepEqual([row.created_at.toISOString(), row.status], [at, "done"]);
});

test("the dashboard adds up, and cancelled orders are not sales", async () => {
  const r = (await call("report", { day: DAY }, owner)).body;
  // 1, 2, 5, 6 (two), 8 = 6 tacos; 7 is cancelled
  assert.deepEqual([r.orders, r.items, r.sales, r.cancelled, r.cancelledFils], [5, 6, 12000, 1, 2000]);
  assert.deepEqual(r.methods, { cash: { orders: 4, fils: 10000 }, benefit: { orders: 1, fils: 2000 } });
  assert.deepEqual(r.sauces, [{ name: "Tikka Taco", opt: "spicy", optName: "Spicy", qty: 6, fils: 12000 }]);
  assert.equal(r.hours.reduce((n, h) => n + h.fils, 0), 12000);
  assert.equal(r.list.length, 6);
  const other = (await call("report", { day: "2020-01-01" }, owner)).body;
  assert.equal(other.sales, 0);
  // What is open right now and the days side by side are the same whichever day is looked at.
  for (const x of [r, other]) {
    assert.deepEqual(x.daily, [{ day: DAY, orders: 5, fils: 12000 }]);
    assert.equal(x.open.length, r.making + r.ready);
    assert.ok(x.open.every((o) => ["making", "ready"].includes(o.status) && o.lines.length));
    assert.deepEqual(x.open.map((o) => o.at), x.open.map((o) => o.at).sort());
    assert.ok(Math.abs(Date.parse(x.now) - Date.now()) < 60_000);
  }
  assert.equal((await call("report", { day: null }, owner)).body.sales, 12000);
});

test("the owner changes the price; the old sales keep theirs", async () => {
  const s = (await call("report", {}, owner)).body.settings;
  const bad = (over) => call("save", { was: s, ...s, ...over }, owner).then((r) => r.status);
  assert.equal(await bad({ items: [{ ...s.items[0], price: 3.8 }] }), 400);
  assert.equal(await bad({ items: [] }), 400);
  assert.equal(await bad({ event: "" }), 400);
  assert.equal(await bad({ vatNumber: "12ab" }), 400);
  assert.equal((await call("save", { was: s, ...s, items: [{ ...s.items[0], price: 4000 }] }, a)).status, 401);
  assert.equal((await call("save", { was: s, ...s, items: [{ ...s.items[0], price: 4000 }] }, owner)).body.settings.items[0].price, 4000);
  assert.equal((await sync(a)).settings.items[0].price, 4000);
  // A form that was opened before that change must not put the old price back.
  assert.equal((await call("save", { was: s, ...s, footer: "Thank you" }, owner)).body.error, "changed");
  assert.equal((await sync(a)).settings.items[0].price, 4000);
  assert.equal((await call("report", { day: DAY }, owner)).body.sales, 12000);
});

test("a Sunmi that signs in again goes on from the next number; a removed one is out", async () => {
  const id = (await call("report", {}, owner)).body.devices.find((d) => d.letter === "").id;
  await call("remove", { id }, owner);
  assert.equal((await call("sync", { orders: [] }, a)).body.error, "signed_out");
  const again = (await call("login", { role: "staff", pin: "111222" })).body;
  assert.deepEqual([again.letter, again.last], ["C", 0], "never a number a signed-out Sunmi may still hold");
  await db.query("update events.devices set last_seen_at = now() - interval '21 hours' where removed");
  const next = (await call("login", { role: "staff", pin: "111222" })).body;
  assert.deepEqual([next.letter, next.last], ["", 8], "after that the letter goes on from its last number");
  assert.equal((await call("pin", { role: "staff", pin: "777888" }, owner)).body.ok, true);
  assert.equal((await call("sync", { orders: [] }, b)).status, 401);
  assert.equal((await call("report", {}, owner)).status, 200);
});

test("five wrong PINs lock that address for a while, forty lock everybody", async () => {
  for (let i = 0; i < 5; i++) assert.equal((await call("login", { role: "owner", pin: "000000" }, "", "9.9.9.9")).status, 401);
  assert.equal((await call("login", { role: "owner", pin: "123456" }, "", "9.9.9.9")).status, 429);
  assert.equal((await call("login", { role: "owner", pin: "123456" }, "", "8.8.8.8")).status, 200);
  let blocked = 0;
  for (let i = 0; i < 45; i++) if ((await call("login", { role: "owner", pin: "000000" }, "", `7.7.7.${i}`)).status === 429) blocked++;
  assert.ok(blocked >= 5);
});

test("knowing the Sunmi PIN gives no extra guesses at the dashboard PIN", async () => {
  await db.query("delete from events.tries");
  const seen = [];
  for (let i = 0; i < 6; i++) {
    seen.push((await call("login", { role: "owner", pin: "000000" }, "", "6.6.6.6")).status);
    assert.equal((await call("login", { role: "staff", pin: "777888" }, "", "6.6.6.6")).status, 200);
  }
  assert.deepEqual(seen, [401, 401, 401, 401, 401, 429]);
});

// ---- orders from the customer's own phone ----

const phone = (over = {}) => ({ id: randomUUID(), token: token(), lines: [{ id: "tikka-taco", opt: "spicy", qty: 2 }, { id: "tikka-taco", opt: "not-spicy", qty: 1 }], ...over });
const staffIn = async () => (await call("login", { role: "staff", pin: "777888" }, "", "5.5.5.5")).body.token;
const paid = (o, method = "benefit", over = {}) => ({ ...o, method, status: "making", statusAt: new Date().toISOString(), at: new Date().toISOString(), ...over });

test("a phone order: the price is ours, it waits to be paid, and it is no sale until then", async () => {
  await db.query("delete from events.tries");
  const c = await staffIn(), menu = (await call("menu")).body, price = menu.items[0].price;
  assert.deepEqual(Object.keys(menu).sort(), ["event", "items", "phone"]);
  const before = (await call("report", { day: DAY }, owner)).body, o = phone();
  o.lines[0].price = 1; o.total = 1;
  assert.deepEqual((await call("order", o)).body, { number: "Q1" });
  assert.deepEqual((await call("order", o)).body, { number: "Q1" }, "sent twice is one order");
  assert.equal((await call("order", { ...o, token: token() })).status, 400, "nobody else gets its number");
  const t = (await call("track", { o: o.token })).body.order;
  assert.deepEqual([t.number, t.status, t.total], ["Q1", "new", 3 * price]);
  const after = (await call("report", { day: DAY }, owner)).body;
  assert.deepEqual([after.sales, after.orders, after.list.length, after.cancelled], [before.sales, before.orders, before.list.length, before.cancelled]);
  const seen = (await sync(c)).orders.find((x) => x.id === o.id);
  assert.deepEqual([seen.status, seen.method, seen.letter, seen.n], ["new", null, "Q", 1]);

  // Paid at the stall, sent twice, and then a late "take it off" from another Sunmi: it stays paid.
  await sync(c, paid(seen)); await sync(c, paid(seen)); await sync(c, { ...seen, status: "dropped", statusAt: new Date().toISOString() });
  assert.equal((await call("track", { o: o.token })).body.order.status, "making");
  const sold = (await call("report", { day: DAY }, owner)).body;
  assert.deepEqual([sold.sales - before.sales, sold.orders - before.orders, sold.methods.benefit.fils - before.methods.benefit.fils], [3 * price, 1, 3 * price]);
  await sync(c, { ...paid(seen), status: "ready", statusAt: new Date(Date.now() + 5).toISOString() });
  assert.equal((await call("track", { o: o.token })).body.order.status, "ready");
});

test("one phone order paid on two Sunmis: the second is told, not thanked", async () => {
  const c = await staffIn(), d = await staffIn(), o = phone(); await call("order", o);
  const seen = (await sync(c)).orders.find((x) => x.id === o.id), first = paid(seen, "cash");
  await sync(c, first); await wait(5);
  const second = paid(seen, "card");
  assert.deepEqual((await sync(d, second)).refused, [o.id]);
  assert.deepEqual((await sync(c, first)).saved, [o.id], "the same payment sent twice is fine");
  const kept = (await sync(d)).orders.find((x) => x.id === o.id);
  assert.deepEqual((await sync(d, later(kept, "ready"))).saved, [o.id], "the other Sunmi may press Ready");
  assert.equal((await call("track", { o: o.token })).body.order.status, "ready");
});

test("a phone order taken off the list is gone; paid after all, it counts", async () => {
  const c = await staffIn(), o = phone(); await call("order", o);
  const seen = (await sync(c)).orders.find((x) => x.id === o.id);
  await sync(c, { ...seen, status: "dropped", statusAt: new Date().toISOString() });
  assert.equal((await call("track", { o: o.token })).body.order.status, "dropped");
  assert.equal((await sync(c)).orders.some((x) => x.id === o.id), false);
  assert.deepEqual((await sync(c, { ...paid(seen), method: null })).refused, [o.id], "never paid by nothing");
  await sync(c, paid(seen, "cash"));
  assert.equal((await call("track", { o: o.token })).body.order.status, "making");
});

test("an unpaid phone order leaves the lists after two hours", async () => {
  const c = await staffIn(), o = phone(); await call("order", o);
  await db.query("update events.orders set created_at = now() - interval '3 hours' where id = $1", [o.id]);
  assert.equal((await sync(c)).orders.some((x) => x.id === o.id), false);
  assert.equal((await call("track", { o: o.token })).body.order.status, "dropped");
});

test("phone orders: nonsense is refused, floods are stopped, and the owner can switch them off", async () => {
  const L = (l) => call("order", phone({ lines: l })).then((r) => r.status);
  assert.equal(await L([]), 400);
  assert.equal(await L([{ id: "tikka-taco", opt: "spicy", qty: 0 }]), 400);
  assert.equal(await L([{ id: "tikka-taco", opt: "spicy", qty: 1.5 }]), 400);
  assert.equal(await L([{ id: "tikka-taco", qty: 1 }]), 400, "a sauce must be chosen");
  assert.equal(await L([{ id: "gold", opt: "spicy", qty: 1 }]), 400);
  assert.equal(await L([{ id: "tikka-taco", opt: "spicy", qty: 15 }, { id: "tikka-taco", opt: "not-spicy", qty: 15 }]), 400);
  assert.equal((await call("order", { ...phone(), token: "x" })).status, 400);
  let last;
  for (let i = 0; i < 31; i++) last = await call("order", phone(), "", "4.4.4.4");
  assert.deepEqual([last.status, last.body.error], [429, "busy"]);
  assert.equal((await call("order", phone(), "", "4.4.4.5")).status, 200);
  // One of them pays: its place is free again, and its address is forgotten.
  const c = await staffIn(), { id } = (await db.query("select id from events.orders where ip = $1", [await sha256("4.4.4.4")])).rows[0], one = (await sync(c)).orders.find((x) => x.id === id);
  await sync(c, paid(one));
  assert.equal((await db.query("select ip from events.orders where id = $1", [one.id])).rows[0].ip, null);
  assert.equal((await call("order", phone(), "", "4.4.4.4")).status, 200);
  const s = (await call("report", {}, owner)).body.settings;
  assert.equal((await call("save", { was: s, ...s, phone: false }, owner)).body.settings.phone, false);
  assert.equal((await call("menu")).body.phone, false);
  assert.deepEqual((await call("order", phone(), "", "4.4.4.6")).body, { error: "closed" });
});

test("no Sunmi is ever given the letter Q", async () => {
  await db.query("update events.devices set removed = true where role = 'staff'");
  const got = [];
  for (let i = 0; i < 18; i++) { await db.query("delete from events.tries"); got.push((await call("login", { role: "staff", pin: "777888" })).body.letter); }
  assert.equal(got.includes("Q"), false);
  assert.equal(new Set(got).size, 18);
});

test("the database script can run again on every build and touches nothing", async () => {
  const all = () => db.query("select (select count(*) from events.orders) o, (select owner_pin from events.settings) p, (select phone_orders from events.settings) f").then((r) => JSON.stringify(r.rows));
  const before = await all();
  await db.query(await migration());
  assert.equal(await all(), before);
});

test("wrong requests get a plain no", async () => {
  assert.equal((await call("nothing")).status, 404);
  assert.equal((await call("constructor")).status, 404);
  assert.equal((await call("track", "{", "")).status, 400);
  assert.equal((await call("track", "null", "")).status, 400);
  assert.equal((await call("track", {}, "", "1", "GET")).status, 405);
});

test("only the server's own role may call the database functions", async () => {
  const open = (await db.query("select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'ev%' and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute') or not has_function_privilege('service_role', p.oid, 'execute'))")).rows;
  assert.deepEqual(open, []);
  assert.equal((await db.query("select has_schema_privilege('anon', 'events', 'usage') x")).rows[0].x, false);
});

test("the alert's signature is one a phone maker accepts", async () => {
  const k = await newKeys(), h = await vapid("https://fcm.googleapis.com/x", k), [, jwt] = h.match(/t=([^,]+)/), [x, y, s] = jwt.split(".");
  const key = await crypto.subtle.importKey("raw", Buffer.from(k.publicKey, "base64url"), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  assert.ok(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, Buffer.from(s, "base64url"), Buffer.from(`${x}.${y}`)));
  assert.equal(JSON.parse(Buffer.from(y, "base64url")).aud, "https://fcm.googleapis.com");
});

test("only the live site gets the real database", () => {
  const DATABASE_URL = "postgresql://u:p@host-pooler.eu.neon.tech/neondb?sslmode=require";
  assert.equal(databaseUrl({ DATABASE_URL, VERCEL_ENV: "production" }), DATABASE_URL);
  for (const VERCEL_ENV of ["preview", "development", undefined]) assert.equal(databaseUrl({ DATABASE_URL, VERCEL_ENV }), DATABASE_URL.replace("/neondb", "/orbyn_test"));
  assert.throws(() => databaseUrl({}));
});

test("a Sunmi that has never been online sells the same menu as a new database", async () => {
  const fresh = await database(), { r } = (await fresh.db.query("select events.public_settings() r")).rows[0];
  const same = (x) => ({ ...x, vatNumber: x.vatNumber || "", header: x.header || "", footer: x.footer || "" });
  assert.deepEqual(same(START), same(r));
});

test("sales made before anybody signed in arrive in one go, with their own times and numbers", async () => {
  await db.query("delete from events.tries");
  const c = await staffIn(), at = (min) => new Date(Date.now() - min * 60_000).toISOString();
  const early = [order(501, { at: at(9), statusAt: at(9) }), order(502, { at: at(8), statusAt: at(3), status: "ready" }), order(503, { at: at(7), statusAt: at(1), status: "cancelled" })];
  assert.deepEqual((await sync(c, ...early)).saved, early.map((o) => o.id));
  const { rows } = await db.query("select n, status, round(extract(epoch from now() - created_at) / 60)::int m from events.orders where n between 501 and 503 order by n");
  assert.deepEqual(rows, [{ n: 501, status: "making", m: 9 }, { n: 502, status: "ready", m: 8 }, { n: 503, status: "cancelled", m: 7 }]);
  await db.query("delete from events.orders where n between 501 and 503");
});
