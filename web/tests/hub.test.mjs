import { createHmac } from "node:crypto";
import { networkInterfaces } from "node:os";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, appendFileSync, writeFileSync } from "node:fs";
import http from "node:http";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { kitchenTicket, printable, receiptTicket } from "../../hub/lib/escpos.mjs";
import { billPage } from "../../hub/lib/bill.mjs";
import { routeRound } from "../../hub/lib/routing.mjs";
import { Journal } from "../../hub/lib/journal.mjs";
import { KEEP_MS, Paper } from "../../hub/lib/paper.mjs";
import { saveFile } from "../../hub/lib/save.mjs";
import { menuIndex, overlay, priceLine, roundProblem, vatOf } from "../../hub/lib/overlay.mjs";
import { forwardHeaders, isScreen, keepable, plainCsp, rewriteSetCookie } from "../../hub/lib/proxy.mjs";

// The venue hub on the venue PC (hub/): printer bytes, food/drinks routing, the journal that survives a power cut,
// the board it shows with no internet, and how it passes requests on. Invented data.

const printers = [
  { name: "Food kitchen", host: "x", sections: ["rest"] },
  { name: "Drinks", host: "y", sections: ["Hot drinks", "cold drinks"] },
  { name: "Counter", host: "z", role: "receipt" },
];
const names = new Map([["c1", "Breakfast"], ["c2", "Hot drinks"], ["c3", "Cold drinks"]]);

describe("hub printing", () => {
  it("sends each dish to its kitchen: drinks to the bar, everything else to food; the receipt printer gets none", () => {
    const lines = [{ name: "Shakshooka", qty: 1, cat: "c1" }, { name: "Karak", qty: 2, cat: "c2" }, { name: "Mojito", qty: 1, cat: "c3" }, { name: "Mystery", qty: 1, cat: null }];
    const r = routeRound(lines, printers, (c) => names.get(c) ?? "");
    expect(r.map((x) => [x.printer.name, x.lines.map((l) => l.name)])).toEqual([["Food kitchen", ["Shakshooka", "Mystery"]], ["Drinks", ["Karak", "Mojito"]]]);
    // A round with only drinks prints nothing in the food kitchen.
    expect(routeRound([lines[1]], printers, (c) => names.get(c) ?? "").map((x) => x.printer.name)).toEqual(["Drinks"]);
  });
  it("writes ESC/POS: starts clean, has the table and dishes, ends with a cut", () => {
    const b = kitchenTicket({ printer: "Drinks", venue: "Cafe", table: "O-5", no: 2, at: "2026-12-18T17:05:00Z", lines: [{ name: "Karak", qty: 2, note: "less sugar" }] });
    expect([...b.subarray(0, 2)]).toEqual([0x1b, 0x40]);
    const text = b.toString("latin1");
    expect(text).toContain("TABLE O-5");
    expect(text).toContain("Round 2  20:05");
    expect(text).toContain("2 x Karak");
    expect(text).toContain("> less sugar");
    expect([...b.subarray(-4)]).toEqual([0x1d, 0x56, 0x42, 0x00]);
    // No round number is better than a wrong one (a ticket printed before the cloud has numbered the round).
    expect(kitchenTicket({ printer: "Drinks", venue: "Cafe", table: "4", no: null, at: "2026-12-18T17:05:00Z", lines: [] }).toString("latin1")).not.toContain("Round");
    expect(printable("كرك × 2 – tea")).toBe("??? x 2 - tea");
  });
  it("prints an offline receipt with the VAT inside the total and the change", () => {
    const text = receiptTicket({ venue: "Cafe", vatNumber: "200000000000003", table: "4", lines: [{ name: "Tea", qty: 2, priceFils: 550 }], totalFils: 1100, vatFils: vatOf(1100, 1000, true), rateBp: 1000, paid: true, method: "cash", tenderedFils: 2000, at: "2026-12-18T17:05:00Z" }).toString("latin1");
    expect(text).toContain("SIMPLIFIED TAX INVOICE");
    expect(text).toContain("Offline - receipt number given on sync");
    expect(text).toMatch(/TOTAL +BHD 1\.100/);
    expect(text).toMatch(/incl\. VAT 10% +BHD 0\.100/);
    expect(text).toMatch(/Change +BHD 0\.900/);
  });
});

describe("hub journal", () => {
  it("keeps steps across a restart, skips a half-written line, and forgets answered ones only when all are answered", () => {
    const f = join(mkdtempSync(join(tmpdir(), "hub-")), "journal.jsonl");
    const j = new Journal(f);
    expect(j.add({ kind: "round", ref: "ref-00000001", at: "t" })).toBe(true);
    expect(j.add({ kind: "round", ref: "ref-00000001", at: "t" })).toBe(false);
    j.add({ kind: "close", ref: "ref-00000002", at: "t" });
    appendFileSync(f, '{"kind":"rou');
    const again = new Journal(f);
    expect(again.pending().map((e) => e.ref)).toEqual(["ref-00000001", "ref-00000002"]);
    again.ack("ref-00000001", "placed x");
    again.compact();
    expect(new Journal(f).pending().map((e) => e.ref)).toEqual(["ref-00000002"]);
    again.ack("ref-00000002", "refused: no open bill");
    expect(again.refused().map((e) => e.result)).toEqual(["refused: no open bill"]);
    again.compact();
    expect(readFileSync(f, "utf8")).toBe("");
  });
});

describe("the hub's files", () => {
  it("are replaced whole: a write cut short leaves the last good one", () => {
    const f = join(mkdtempSync(join(tmpdir(), "hub-")), "snapshot.json");
    saveFile(f, '{"a":1}');
    saveFile(f, '{"a":2}');
    expect(readFileSync(f, "utf8")).toBe('{"a":2}');
    expect(() => saveFile(f, undefined)).toThrow();
    expect(readFileSync(f, "utf8")).toBe('{"a":2}');
  });
});

describe("hub board with no internet", () => {
  const snap = {
    tables: [{ id: "aaaaaaaa-0000-4000-8000-000000000001", label: "1" }, { id: "aaaaaaaa-0000-4000-8000-000000000002", label: "2" }],
    tabs: [{ id: "tab-1", table: "1", openedAt: "t", totalFils: 1000, paidFils: 0, balanceFils: 1000, paying: false, pointsTo: null, canClose: true, lines: [{ name: "Tea", qty: 2, priceFils: 500 }] }],
    orders: [{ id: "ord-1", table: "1", status: "ready", source: "guest", at: "t", acceptedAt: null, readyMinutes: null, lines: [] }],
    calls: [{ id: "c", table: "1", kind: "bill", at: "t" }],
    cardPaid: [],
    menu: [{ id: "m1", name: "Drinks", items: [{ id: "d1", name: "Tea", priceFils: 500, available: true }, { id: "d2", name: "Latte", priceFils: 1500, available: false, choices: [{ en: "Oat milk", fils: 300, extra: true }] }] }],
  };
  it("adds a round to a new bill, serves a round, and takes a paid table off the board", () => {
    const b = overlay(snap, [
      { kind: "round", ref: "r1", at: "t", tableId: "aaaaaaaa-0000-4000-8000-000000000002", items: [{ id: "d1", qty: 3 }], localId: "loc-1" },
      { kind: "serve", ref: "s1", at: "t", orderId: "ord-1" },
    ]);
    expect(b.tabs.find((t) => t.table === "2")).toMatchObject({ totalFils: 1500, balanceFils: 1500, lines: [{ name: "Tea", qty: 3, priceFils: 500 }] });
    expect(b.orders.map((o) => [o.id, o.status])).toEqual([["loc-1", "new"]]);
    const closed = overlay(snap, [{ kind: "close", ref: "c1", at: "t", tableId: "aaaaaaaa-0000-4000-8000-000000000001", method: "cash", totalFils: 1000 }]);
    expect(closed.tabs).toEqual([]);
    expect(closed.calls).toEqual([]);
    // The cloud's copy is never changed.
    expect(snap.tabs).toHaveLength(1);
  });
  it("adds VAT on top when prices do not include it, and refuses sold-out or unknown dishes", () => {
    const b = overlay(snap, [{ kind: "round", ref: "r1", at: "t", tableId: "aaaaaaaa-0000-4000-8000-000000000001", items: [{ id: "d1", qty: 2 }], localId: "l" }], "t", { rateBp: 1000, inclusive: false });
    expect(b.tabs[0].totalFils).toBe(1000 + 1100);
    expect(roundProblem(snap, [{ id: "d2", qty: 1 }])).toMatch(/sold out/);
    expect(roundProblem(snap, [{ id: "nope", qty: 1 }])).toMatch(/not on the menu/);
    expect(roundProblem(snap, [{ id: "d1", qty: 1 }])).toBeNull();
  });
  it("writes a removal as NO, and takes a size's price instead of the dish price", () => {
    const dish = menuIndex({ menu: [{ id: "m", name: "Food", items: [{ id: "x", name: "Burger", priceFils: 2000, choices: [{ en: "Onion", no: true }, { en: "Cheese", extra: true, fils: 300 }, { en: "Large", size: true, fils: 2500 }] }] }] }).get("x");
    expect(priceLine(dish, { id: "x", qty: 1, opts: [0, 1], note: "well done" })).toMatchObject({ note: "NO Onion, Cheese / well done", priceFils: 2300 });
    expect(priceLine(dish, { id: "x", qty: 1, opts: [1, 2] }).priceFils).toBe(2800);
  });
});

describe("hub passing requests on", () => {
  it("drops Secure and the domain from cookies, so a till on the venue Wi-Fi keeps its sign-in", () => {
    expect(rewriteSetCookie("loyalty_staff=abc; Path=/; Max-Age=60; HttpOnly; SameSite=Lax; Secure; Domain=orbyn.co")).toBe("loyalty_staff=abc; Path=/; Max-Age=60; HttpOnly; SameSite=Lax");
  });
  it("lets the page load its files over http, and keeps every other rule", () => {
    expect(plainCsp("default-src 'self'; frame-ancestors 'none'; upgrade-insecure-requests")).toBe("default-src 'self'; frame-ancestors 'none'");
  });
  it("keeps only a real screen as the till: not the 'go and sign in' page, not a page's data alone", () => {
    const html = "text/html; charset=utf-8";
    expect(isScreen(html, Buffer.from("<main>till</main>"))).toBe(true);
    expect(isScreen(html, Buffer.from('<html id="__next_error__">'))).toBe(false);
    expect(isScreen(html, Buffer.from('"digest":"NEXT_REDIRECT;replace;/staff?go=till;307;"'))).toBe(false);
    expect(isScreen("text/x-component", Buffer.from("0:{}"))).toBe(false);
  });
  it("tells the cloud the request is for itself, and keeps only the till's pages and files", () => {
    const h = forwardHeaders({ host: "192.168.1.10:8787", origin: "http://192.168.1.10:8787", referer: "http://192.168.1.10:8787/staff/till", cookie: "a=b", "content-length": "5" }, "https://roshinah.orbyn.co");
    expect(h).toEqual({ origin: "https://roshinah.orbyn.co", referer: "https://roshinah.orbyn.co/staff/till", cookie: "a=b" });
    expect(keepable("/staff/waiter")).toBe(true);
    expect(keepable("/device")).toBe(true);
    expect(keepable("/venues/roshinah/menu/001-s.webp")).toBe(true);
    expect(keepable("/_next/static/chunks/a.js")).toBe(true);
    expect(keepable("/owner")).toBe(false);
    expect(keepable("/api/staff/board")).toBe(false);
  });
});

describe("tickets a printer did not take", () => {
  it("keeps them through a restart and prints each once, in order, when the printer is back", async () => {
    const file = join(mkdtempSync(join(tmpdir(), "hub-")), "unprinted.json");
    const food = { name: "Food" }, drinks = { name: "Drinks" }, out = [];
    let on = false;
    const send = async (p, b) => { if (p.name === "Food" && !on) return false; out.push(p.name + ":" + b.toString()); return true; };
    const first = new Paper(file, send);
    expect(await first.print(food, Buffer.from("1"))).toBe(false);
    expect(await first.print(drinks, Buffer.from("a"))).toBe(true); // the other printer does not wait
    await first.retry();
    on = true;
    await first.print(food, Buffer.from("2")); // back on, but round 1 still waits: 2 goes behind it
    const again = new Paper(file, send); // the PC restarted
    await again.retry();
    await again.retry();
    expect(out).toEqual(["Drinks:a", "Food:1", "Food:2"]);
    expect(new Paper(file, send).waiting).toEqual([]);
  });
  it("has the ticket on disk before it is sent, so a crash in between still prints it", async () => {
    const file = join(mkdtempSync(join(tmpdir(), "hub-")), "unprinted.json");
    void new Paper(file, () => new Promise(() => {})).print({ name: "Food" }, Buffer.from("1")); // the PC dies here
    const out = [];
    await new Paper(file, async (_, b) => { out.push(b.toString()); return true; }).retry();
    expect(out).toEqual(["1"]);
  });
  it("sends one ticket at a time to a printer, and none twice when a retry falls in the middle", async () => {
    const out = [];
    let open = 0, most = 0;
    const p = new Paper(join(mkdtempSync(join(tmpdir(), "hub-")), "u.json"), async (_, b) => { most = Math.max(most, ++open); await new Promise((r) => setTimeout(r, 10)); open--; out.push(b.toString()); return true; });
    await Promise.all([p.print({ name: "Food" }, Buffer.from("1")), p.print({ name: "Food" }, Buffer.from("2")), p.retry()]);
    expect([out, most, p.waiting]).toEqual([["1", "2"], 1, []]);
  });
  it("a printer that hangs up: the ticket comes again marked COPY, less and less often, and the next one is not held up", async () => {
    const food = { name: "Food" }, seen = [];
    let hangs = (t) => t.includes("round-A");
    const p = new Paper(join(mkdtempSync(join(tmpdir(), "hub-")), "u.json"), async (_, b) => { const t = b.toString("latin1"); seen.push(t); return hangs(t) ? "broke" : true; });
    await p.print(food, Buffer.from("round-A"), 0);
    await p.print(food, Buffer.from("round-B"), 0);
    expect(seen.slice(0, 2)).toEqual(["round-A", "round-B"]);
    hangs = () => true;
    seen.length = 0;
    for (let at = 5000; at <= KEEP_MS; at += 5000) await p.retry(at);
    expect(seen.length).toBeGreaterThan(8);
    expect(seen.length).toBeLessThan(15);
    expect(seen.every((t) => t.includes("COPY? CHECK BEFORE COOKING") && t.endsWith("round-A"))).toBe(true);
    expect(p.waiting).toHaveLength(1);
    // It takes a ticket again: the one that waits is tried at once.
    hangs = () => false;
    seen.length = 0;
    await p.print(food, Buffer.from("round-C"), 60_000);
    expect(seen).toHaveLength(2);
    expect(p.waiting).toEqual([]);
  });
  it("drops a ticket from hours ago instead of printing it", async () => {
    const out = [];
    let on = false;
    const p = new Paper(join(mkdtempSync(join(tmpdir(), "hub-")), "u.json"), async (_, b) => { if (on) out.push(b.toString()); return on; });
    await p.print({ name: "Food" }, Buffer.from("old"), 0);
    on = true;
    await p.retry(KEEP_MS + 1);
    expect(out).toEqual([]);
    expect(p.waiting).toEqual([]);
  });
});

// The whole program, with a pretend cloud and a pretend printer on this machine.
const T1 = "aaaaaaaa-0000-4000-8000-000000000001", AWAY = "aaaaaaaa-0000-4000-8000-000000000009";
const stops = [];
afterEach(async () => { for (const stop of stops.splice(0).reverse()) await stop(); });
const listen = (server) => new Promise((ok) => server.listen(0, "127.0.0.1", () => { stops.push(() => { server.closeAllConnections?.(); server.close(); }); ok(server.address().port); }));

async function venue({ printers = 1, more = {} } = {}) {
  const paper = [];
  const printer = await listen(net.createServer((s) => { const b = []; s.on("data", (c) => b.push(c)); s.on("end", () => paper.push(Buffer.concat(b).toString("latin1"))); s.on("error", () => {}); }));
  // `add` and `sync` say how the cloud answers a round; both put a placed one on the kitchen's list, once per ref.
  const cloud = { up: true, orders: [], batches: [], add: () => 200, sync: () => "placed" };
  cloud.place = (ref, more = {}) => { if (!cloud.orders.some((o) => o.ref === ref)) cloud.orders.push({ id: `id-${ref}`, ref, table: "1", status: "new", no: 1, at: new Date().toISOString(), lines: [{ name: `Dish ${ref}`, qty: 1, cat: "c1" }], ...more }); };
  const board = { tables: [{ id: T1, label: "1" }], away: [{ id: AWAY, label: "P-1" }], tabs: [], orders: [], menu: [{ id: "c1", name: "Food", items: [{ id: "d1", name: "Tea", priceFils: 500, available: true }, { id: "gone", name: "Cake", priceFils: 900, available: false }] }] };
  cloud.board = board;
  const server = http.createServer(async (req, res) => {
    if (!cloud.up) return req.socket.destroy();
    let text = ""; for await (const c of req) text += c;
    const body = text ? JSON.parse(text) : null;
    const send = (status, x) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(x)); };
    if (req.url === "/api/hub/board") return cloud.boardDown?.() ? req.socket.destroy() : send(200, { venue: "Cafe", board, kitchen: { orders: cloud.orders, sections: [], notices: [] } });
    if (req.url === "/api/hub/sync") {
      if (cloud.syncDown) return send(500, { error: "no" });
      cloud.batches.push(body.entries.map((e) => e.ref));
      if (body.entries.some((e) => e.items?.[0]?.note === "bad")) return send(400, { error: "Check the steps sent." });
      return send(200, { results: body.entries.map((e) => { const result = cloud.sync(e); if (!result.startsWith("refused")) cloud.place(e.ref, e.items?.every((i) => i.hold) ? { held: true, status: "held" } : {}); return { ref: e.ref, result }; }) });
    }
    if (req.url === "/api/staff/board/add") {
      const status = await cloud.add(body);
      if (status === "lost") { cloud.place(body.clientRef); cloud.up = false; return req.socket.destroy(); }
      if (status === 200) cloud.place(body.clientRef);
      return send(status, status === 200 ? board : { error: "no" });
    }
    return send(200, board);
  });
  const dir = mkdtempSync(join(tmpdir(), "hub-"));
  const cfgFile = join(dir, "config.json");
  const port = await new Promise((ok) => { const s = net.createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => ok(p)); }); });
  const cfg = { cloud: `http://127.0.0.1:${await listen(server)}`, key: "hub_test", port, host: "127.0.0.1", dataDir: join(dir, "data"), pollSeconds: 0.1, printers: printers ? [{ name: "Food", host: "127.0.0.1", port: printer, sections: ["rest"] }] : [], ...more };
  writeFileSync(cfgFile, "\uFEFF" + JSON.stringify(cfg));
  const hub = startHub(cfgFile);
  const call = async (path, body) => { const r = await fetch(`http://127.0.0.1:${port}${path}`, { method: body ? "POST" : "GET", headers: { cookie: "loyalty_staff=till", "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, body: await r.json() }; };
  await vi.waitFor(async () => expect((await call("/hub/status")).body.online).toBe(true), 10_000);
  await call("/api/staff/board"); // the hub now knows this till
  const add = (ref, more = {}) => call("/api/staff/board/add", { tableId: T1, clientRef: ref, items: [{ id: "d1", qty: 1 }], ticket: { lines: [{ name: `Dish ${ref}`, qty: 1, cat: "c1" }] }, ...more });
  const go = async (up) => { cloud.up = up; await vi.waitFor(async () => expect((await call("/hub/status")).body.online).toBe(up), 10_000); };
  /** What came out of the printer, as short words: the dish, or CANCEL and the dish. Waits for a few more polls first. */
  const printedNow = async (n) => { await vi.waitFor(() => expect(paper.length).toBeGreaterThanOrEqual(n), 10_000); await new Promise((r) => setTimeout(r, 700)); return paper.map((t) => (/CANCEL/.test(t) ? "CANCEL " : "") + /\d x (Dish )?([\w-]+)/.exec(t)[2]); };
  return { paper, cloud, add, go, printedNow, call, hub, cfg, cfgFile };
}
function startHub(cfgFile) {
  const p = spawn(process.execPath, [join(import.meta.dirname, "../../hub/hub.mjs"), cfgFile]);
  p.out = "";
  p.stdout.on("data", (d) => { p.out += d; });
  p.stderr.on("data", (d) => { p.out += d; });
  p.gone = new Promise((ok) => p.on("exit", ok));
  stops.push(() => { p.kill(); return p.gone; });
  return p;
}

/** An address of this machine that is not "this PC" to the hub, as a handheld's would be. */
const lanIp = Object.values(networkInterfaces()).flat().find((i) => i.family === "IPv4" && !i.internal)?.address;

describe("a handheld's round over the venue Wi-Fi", () => {
  const code = "abcd2345ef";
  const q = (ref, body = {}) => ({ ref, path: "add", at: "2026-12-23T09:00:00.000Z", label: "1", body: { tableId: T1, clientRef: ref, items: [{ id: "d1", qty: 2 }], ...body } });
  const post = (v, x, sign = code, host = "127.0.0.1") => { const body = JSON.stringify(x); return fetch(`http://${host}:${v.cfg.port}/lan/round`, { method: "POST", headers: { "x-orbyn-sign": createHmac("sha256", sign).update(body).digest("hex") }, body }).then((r) => r.status); };
  it("is on the till's bill during an outage, once, reaches the cloud, and is never printed when the handheld did", async () => {
    const v = await venue({ more: { lanCode: code } });
    await v.go(false);
    expect([await post(v, q("dp-hand-0001")), await post(v, q("dp-hand-0001"))]).toEqual([200, 200]);
    expect((await v.call("/api/staff/board")).body.tabs).toMatchObject([{ table: "1", totalFils: 1000 }]);
    expect(await post(v, q("hand-plain-1"))).toBe(200); // that handheld could not print it: the hub does
    expect(await v.printedNow(1)).toEqual(["Tea"]);
    await v.go(true);
    await vi.waitFor(() => expect(v.cloud.orders.map((o) => o.ref)).toEqual(["dp-hand-0001", "hand-plain-1"]), 10_000);
    expect(await v.printedNow(1)).toEqual(["Tea"]);
  }, 30_000);
  it("is not billed twice when the cloud had it and only the answer was lost", async () => {
    const v = await venue({ more: { lanCode: code } });
    v.cloud.place("dp-hand-0002");
    await new Promise((r) => setTimeout(r, 500));
    await v.go(false);
    expect(await post(v, q("dp-hand-0002"))).toBe(200);
    expect((await v.call("/hub/status")).body.waiting).toBe(0);
  }, 30_000);
  it("is not billed again in a later outage by a handheld that was off since", async () => {
    const v = await venue({ more: { lanCode: code } });
    await v.go(false);
    await post(v, q("dp-hand-0005"));
    await v.go(true);
    v.cloud.orders.length = 0; // served and paid
    await vi.waitFor(async () => expect((await v.call("/hub/status")).body.waiting).toBe(0));
    await new Promise((r) => setTimeout(r, 500));
    await v.go(false);
    expect(await post(v, q("dp-hand-0005"))).toBe(200);
    expect((await v.call("/api/staff/board")).body.tabs).toEqual([]);
  }, 30_000);
  it("the line comes back for a moment and drops: nothing on a bill twice, nothing lost, a paid table stays paid", async () => {
    const v = await venue({ more: { lanCode: code } });
    const bill = { id: "tab-1", table: "1", totalFils: 1000, paidFils: 0, balanceFils: 1000, lines: [{ name: "Tea", qty: 2, priceFils: 500 }] };
    await v.go(false);
    await post(v, q("dp-hand-0006"));
    // The handheld got through by itself, and the hub's own steps did not.
    v.cloud.place("dp-hand-0006"); v.cloud.board.tabs = [bill]; v.cloud.syncDown = true;
    v.cloud.place("guest-0001");
    v.cloud.up = true;
    // Until the cloud has the hub's steps the tills stay on the hub's own board, and the kitchen still gets what guests send.
    expect(await v.printedNow(1)).toEqual(["guest-0001"]);
    expect((await v.call("/hub/status")).body).toMatchObject({ online: false, waiting: 1 });
    // Served meanwhile, so it is not on the kitchen's list any more.
    v.cloud.orders.length = 0;
    await new Promise((r) => setTimeout(r, 400));
    v.cloud.up = false;
    expect((await v.call("/api/staff/board")).body.tabs).toMatchObject([{ totalFils: 1000 }]);
    // The steps are taken, but the line drops before the new board arrives: not "online" yet, for any moment.
    const n = v.cloud.batches.length;
    v.cloud.boardDown = () => v.cloud.batches.length > n;
    v.cloud.syncDown = false; v.cloud.up = true;
    const seen = new Set();
    await vi.waitFor(async () => { seen.add((await v.call("/hub/status")).body.online); expect(v.cloud.batches.length).toBeGreaterThan(n); }, { timeout: 10_000, interval: 5 });
    for (let i = 0; i < 20; i++) seen.add((await v.call("/hub/status")).body.online);
    expect([...seen]).toEqual([false]);
    v.cloud.boardDown = null;
    await v.go(true);
    await v.go(false);
    // Paid here, sent, and the line drops before a new copy of the board arrives.
    expect((await v.call("/api/staff/board/close", { tabId: "tab-1", method: "card" })).status).toBe(200);
    const sent = v.cloud.batches.length;
    v.cloud.boardDown = () => v.cloud.batches.length > sent;
    v.cloud.up = true;
    await vi.waitFor(() => expect(v.cloud.batches.length).toBeGreaterThan(sent), 10_000);
    await new Promise((r) => setTimeout(r, 400));
    await v.go(false);
    expect((await v.call("/hub/status")).body.waiting).toBe(0);
    expect((await v.call("/api/staff/board")).body.tabs).toEqual([]);
  }, 40_000);
  it("a broken address from the network does not stop the hub", async () => {
    const v = await venue({ more: { lanCode: code } });
    const raw = (line) => new Promise((ok) => { const s = net.connect(v.cfg.port, "127.0.0.1", () => s.write(`${line} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`)); let t = ""; s.on("data", (d) => { t += d; }); s.on("close", () => ok(t.split("\r\n")[0])); });
    for (const bad of ["GET //", "GET /\\", "GET //other.example/x", "POST //lan/round"]) expect(await raw(bad)).toMatch(/ (400|500) /);
    expect((await v.call("/hub/status")).status).toBe(200);
  }, 30_000);
  it("needs the till's code and a real round", async () => {
    const v = await venue({ more: { lanCode: code } });
    expect(await post(v, q("dp-hand-0003"), "wrong")).toBe(401);
    expect(await post(v, { ping: true })).toBe(200);
    expect(await post(v, q("dp-hand-0003", { items: [{ id: "d1", qty: "9" }] }))).toBe(400);
    expect(await post(v, q("dp-hand-0003", { tableId: "nope" }))).toBe(503);
    expect(await post(v, q("dp-hand-0003", { note: "x".repeat(40_000) })).catch(() => "cut off")).toBe("cut off");
    expect((await v.call("/hub/status")).body.waiting).toBe(0);
  }, 30_000);
  it.skipIf(!lanIp)("is all the network may do: every screen and every other call is for the till itself", async () => {
    const v = await venue({ more: { lanCode: code, host: "0.0.0.0" } });
    const get = (path) => fetch(`http://${lanIp}:${v.cfg.port}${path}`, { headers: { cookie: "loyalty_staff=till" } }).then((r) => r.status);
    expect([await get("/staff/till"), await get("/api/staff/board"), await get("/hub/status")]).toEqual([403, 403, 403]);
    expect(await post(v, q("dp-hand-0004"), code, lanIp)).toBe(200);
  }, 30_000);
});

describe("the bill with no internet", () => {
  const tab = (path, v, cookie = "loyalty_staff=till") => fetch(`http://127.0.0.1:${v.cfg.port}/staff/receipt/${path}`, { headers: { cookie } }).then(async (r) => ({ status: r.status, text: await r.text() }));
  it("the till prints the bill, then the receipt with the change, from the hub's own page", async () => {
    const v = await venue();
    await v.go(false);
    await v.add("till-bill-0001", { items: [{ id: "d1", qty: 2 }] });
    const id = (await v.call("/api/staff/board")).body.tabs[0].id;
    const bill = await tab(`${id}?print=1`, v);
    expect(bill.status).toBe(200);
    expect(bill.text).toMatch(/BILL - NOT A RECEIPT[\s\S]*Tea[\s\S]*1\.000[\s\S]*print\(\)<\/script>/);
    expect((await v.call("/api/staff/board/close", { tabId: id, method: "cash", tenderedFils: 5000 })).body.changeFils).toBe(4000);
    expect((await tab(`${id}?print=1`, v)).text).toMatch(/RECEIPT[\s\S]*Paid Order[\s\S]*5\.000[\s\S]*4\.000/);
    expect((await tab(`${id}?gift=1`, v)).text).not.toMatch(/\d\.\d{3}/);
    // The next guest at the same table gets their own bill, not the receipt of the last one.
    await v.add("till-bill-0002");
    expect((await tab(id, v)).text).toMatch(/BILL - NOT A RECEIPT[\s\S]*0\.500/);
    expect((await tab(id, v, "loyalty_staff=stranger")).status).toBe(503);
  }, 30_000);
  it("puts names on paper as text, never as code, and shows a discount and what is left to pay", () => {
    const html = billPage({ venue: "A & B", receipt: { rateBp: 1000, inclusive: true, vatNumber: "1" }, at: "2026-12-23T09:00:00Z", tab: { table: "1", totalFils: 1100, paidFils: 100, balanceFils: 1000, lines: [{ name: "<script>x</script>", qty: 1, priceFils: 1300 }] } });
    expect(html).not.toContain("<script>x");
    expect(html).toMatch(/-0\.200[\s\S]*1\.000[\s\S]*0\.100[\s\S]*1\.100[\s\S]*To pay[^0-9]*1\.000/);
  });
});

describe("the hub running", () => {
  it("prints a round it first saw without its dishes once they are there", async () => {
    const v = await venue();
    v.cloud.place("guest-early-1", { lines: [] });
    expect(await v.printedNow(0)).toEqual([]);
    v.cloud.orders[0].lines = [{ name: "Tea", qty: 1, cat: "c1" }];
    expect(await v.printedNow(1)).toEqual(["Tea"]);
  }, 30_000);
  it("prints a till's round at the tap, before the cloud answers, and never again when the poll sees it", async () => {
    const v = await venue();
    let answered = false;
    v.cloud.add = async () => { await vi.waitFor(() => expect(v.paper).toHaveLength(1), 5000); answered = true; return 200; };
    expect((await v.add("till-0001")).status).toBe(200);
    expect(answered).toBe(true);
    expect(await v.printedNow(1)).toEqual(["till-0001"]);
    // A guest's round and one without lines to print come through the poll, once.
    v.cloud.add = () => 200;
    v.cloud.place("guest-001", { ref: null });
    await v.add("plain-001", { ticket: undefined });
    expect((await v.printedNow(3)).sort()).toEqual(["guest-001", "plain-001", "till-0001"]);
  });

  it("leaves a held round until it is fired, and a handheld's own round always", async () => {
    const v = await venue();
    v.cloud.place("dp-round-1");
    v.cloud.place("held-0001", { held: true });
    v.cloud.place("after-001");
    expect(await v.printedNow(1)).toEqual(["after-001"]);
    v.cloud.orders.find((o) => o.ref === "held-0001").held = false;
    expect(await v.printedNow(2)).toEqual(["after-001", "held-0001"]);
  });

  it("tells the kitchen to stop when the cloud refuses, but not when the till will send again", async () => {
    const v = await venue();
    v.cloud.add = () => 423;
    await v.add("till-0002");
    v.cloud.add = () => 409;
    expect(await v.printedNow(1)).toEqual(["till-0002"]);
    expect((await v.add("till-0002")).status).toBe(409);
    expect(await v.printedNow(2)).toEqual(["till-0002", "CANCEL till-0002"]);
    // Sent once more and placed this time: it needs paper again.
    v.cloud.add = () => 200;
    await v.add("till-0002");
    expect(await v.printedNow(3)).toEqual(["till-0002", "CANCEL till-0002", "till-0002"]);
  });

  it("prints once when the cloud took the round and the answer was lost", async () => {
    const v = await venue();
    v.cloud.add = () => "lost";
    expect((await v.add("till-0003")).status).toBe(200); // the hub keeps it itself
    await v.go(true);
    await vi.waitFor(() => expect(v.cloud.batches).toEqual([["till-0003"]]), 5000);
    expect(await v.printedNow(1)).toEqual(["till-0003"]);
    expect(v.cloud.orders).toHaveLength(1);
  });

  it("offline: takes a pick-up order's round like a table's, so the rounds after it still print, and its bill", async () => {
    const v = await venue();
    await v.go(false);
    expect((await v.add("away-0001", { tableId: AWAY })).status).toBe(200);
    const after = await v.add("table-001");
    expect(after.body.tabs.map((t) => t.table)).toEqual(["P-1", "1"]);
    expect(await v.printedNow(2)).toEqual(["away-0001", "table-001"]);
    expect(v.paper[0]).toContain("TABLE P-1");
    const closed = await v.call("/api/staff/board/close", { tabId: after.body.tabs[0].id });
    expect([closed.status, closed.body.away, closed.body.tabs.length]).toEqual([200, [], 1]);
    const sent = [];
    v.cloud.sync = (e) => { sent.push([e.kind, e.tableId]); return "placed"; };
    await v.go(true);
    // "Online" means the cloud already has every step: a till never sees a board without its own orders.
    expect(sent).toEqual([["round", AWAY], ["round", T1], ["close", AWAY]]);
  });

  it("forgets a till the cloud signed out: no more tickets at the tap, no board with no internet", async () => {
    const v = await venue();
    v.cloud.add = () => 401;
    expect((await v.add("ghost-001")).status).toBe(401); // the hub could not know yet
    await v.add("ghost-002");
    expect(await v.printedNow(1)).toEqual(["ghost-001"]);
    await v.go(false);
    expect((await v.call("/api/staff/board")).status).toBe(401);
    expect(JSON.parse(readFileSync(join(v.cfg.dataDir, "devices.json"), "utf8"))).toEqual([]);
  });

  it("offline: prints what is not held, keeps a round for an unknown table on the till, and one unreadable step blocks nothing", async () => {
    const v = await venue();
    await v.go(false);
    expect((await v.add("nowhere-1", { tableId: "aaaaaaaa-0000-4000-8000-00000000000f" })).status).toBe(503);
    expect((await v.add("sold-0001", { items: [{ id: "gone", qty: 1 }] })).status).toBe(409);
    const hold = { id: "d1", qty: 1, hold: true };
    await v.add("mixed-001", { items: [{ id: "d1", qty: 1 }, hold], ticket: undefined });
    await v.add("held-0002", { items: [hold], ticket: { lines: [] } });
    await v.add("dp-round-2");
    await v.add("unread-01", { items: [{ id: "d1", qty: 1, note: "bad" }] });
    await v.add("refuse-01");
    expect(await v.printedNow(3)).toEqual(["Tea", "unread-01", "refuse-01"]);
    v.cloud.sync = (e) => (e.ref === "refuse-01" ? "refused: sold out" : "placed");
    await v.go(true);
    expect(await v.printedNow(5)).toEqual(["Tea", "unread-01", "refuse-01", "CANCEL unread-01", "CANCEL refuse-01"]);
    expect(v.cloud.orders.map((o) => o.ref)).toEqual(["mixed-001", "held-0002", "dp-round-2"]);
    // Still listed for a person to look at, long after the steps themselves are done with.
    expect((await v.call("/hub/status")).body.refused.map((x) => [x.table, x.result.slice(0, 7)])).toEqual([["1", "refused"], ["1", "refused"]]);
    // Fired later: its first paper.
    Object.assign(v.cloud.orders[1], { held: false, status: "new" });
    expect((await v.printedNow(6)).at(-1)).toBe("held-0002");
    expect(v.paper).toHaveLength(6);
  });

  it("with no printers set another program prints: those rounds do not come out when the printers are added", async () => {
    const v = await venue({ printers: 0 });
    v.cloud.place("before-01");
    await v.add("before-02");
    await vi.waitFor(() => expect(JSON.parse(readFileSync(join(v.cfg.dataDir, "printed.json"), "utf8"))).toEqual(expect.arrayContaining(["before-01", "before-02"])), 5000);
    v.hub.kill(); await v.hub.gone;
    writeFileSync(v.cfgFile, JSON.stringify({ ...v.cfg, printers: [{ name: "Food", host: "127.0.0.1", port: await listen(net.createServer((s) => { const b = []; s.on("data", (c) => b.push(c)); s.on("end", () => v.paper.push(Buffer.concat(b).toString("latin1"))); })) }] }));
    startHub(v.cfgFile);
    v.cloud.place("after-002");
    expect(await v.printedNow(1)).toEqual(["after-002"]);
  });

  it("says so and stops when another program has the port", async () => {
    const dir = mkdtempSync(join(tmpdir(), "hub-"));
    const taken = await listen(net.createServer());
    writeFileSync(join(dir, "config.json"), JSON.stringify({ cloud: "http://127.0.0.1:9", key: "k", port: taken, host: "127.0.0.1", dataDir: join(dir, "data") }));
    const hub = startHub(join(dir, "config.json"));
    expect(await hub.gone).toBe(1);
    expect(hub.out).toContain(`Port ${taken} is already in use`);
  });
});
