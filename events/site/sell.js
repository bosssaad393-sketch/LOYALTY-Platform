// The stall's Sunmi. A sale is written on the device first, then printed, then sent: no internet never stops the queue.
import { $, bhd, call, clock, codeSvg, h, METHODS, Refused, signIn, sure, uuid } from "./lib.js";
import { START } from "./start.js";
import { qr } from "./qr.js";
import { receipt } from "./receipt.js";

const KEY = "orbyn-events", app = $("#app");
/** token, alone (selling before anybody signed in), letter, day + last (the number given out last), settings, orders (what is open or not sent yet), ref (the right time, see now) */
// The browser writes its own storage to the disk seconds later, so a dead battery could lose sales. The app writes its copy
// at once (keep), and the newer of the two is used at the start.
const read = (get) => { try { return JSON.parse(get() || "null"); } catch { return null; } };
const s = [read(() => localStorage.getItem(KEY)), read(() => window.OrbynEvents?.kept?.())].filter(Boolean).sort((a, b) => (b.seq ?? 0) - (a.seq ?? 0))[0]
  ?? { token: "", orders: [], letter: "", day: "", last: 0, settings: null, ref: null };
/** True when at least one of the two copies was written. */
function save() {
  s.seq = (s.seq ?? 0) + 1;
  const all = JSON.stringify(s);
  let ok = false;
  try { localStorage.setItem(KEY, all); ok = true; } catch { /* full */ }
  try { if (window.OrbynEvents?.keep?.(all)) ok = true; } catch { /* an app without it */ }
  return ok;
}
s.settings ??= START; // the menu the app comes with, until the dashboard's own arrives
let tab = "sell", cart = {}, shown = null, online = true, printed = "", signedOut = !s.token;

// A Sunmi whose battery ran flat starts with a wrong date, and Android may correct it in the middle of the evening. So the
// time comes from the server once (ref) and is counted on from there with the device's own running time, which nobody can set.
const up = () => Number(window.OrbynEvents?.up?.() ?? Date.now()), boot = Number(window.OrbynEvents?.boot?.() ?? 0);
const timed = () => !!s.ref && s.ref.boot === boot && up() >= s.ref.up;
const now = () => (timed() ? s.ref.time + up() - s.ref.up : Date.now());
const iso = () => new Date(now()).toISOString();
/** The event's day: Bahrain time, turning over at 5 in the morning (as in the database). */
const dayOf = (at) => new Date(at - 2 * 3600_000).toISOString().slice(0, 10), today = () => dayOf(now());
/** Before the right time is known, an order also keeps the running time of its sale (up) and of its last button (upStatus). */
const mark = (o, sold) => { if (!timed()) Object.assign(o, { boot, upStatus: up() }, sold ? { up: up() } : {}); };
/** Puts those orders at the right time: how long ago they were made is known, whatever the date on the device was. */
function restamp(known) {
  for (const o of s.orders) {
    if (!o.pending || o.boot !== boot) continue;
    const at = o.up ? now() - (up() - o.up) : Date.parse(o.at);
    if (o.up && Math.abs(at - Date.parse(o.at)) > 2000) { o.at = new Date(at).toISOString(); if (o.letter !== "Q") o.day = dayOf(at); }
    const status = Math.max(at, now() - (up() - o.upStatus));
    if (Math.abs(status - Date.parse(o.statusAt)) > 2000) o.statusAt = new Date(status).toISOString();
    if (known) { delete o.up; delete o.upStatus; delete o.boot; }
  }
}
const secret = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(12)))).replace(/\+/g, "-").replace(/\//g, "_");
const linkOf = (o) => `${location.origin}/o/${o.token}`;
const byTime = (a, b) => Date.parse(a.at) - Date.parse(b.at);
const making = () => s.orders.filter((o) => o.status === "making").sort(byTime), ready = () => s.orders.filter((o) => o.status === "ready").sort(byTime);
/** Ordered on the customer's own phone and not paid yet. */
const waiting = () => s.orders.filter((o) => o.status === "new").sort(byTime); // oldest first: a new one must never move the card under somebody's finger
const unsent = () => s.orders.filter((o) => o.pending), refused = () => s.orders.filter((o) => o.refused);

// ---- selling -----------------------------------------------------------------------------------------------------------

const choices = () => (s.settings?.items ?? []).flatMap((i) => (i.options.length ? i.options.map((o) => ({ key: `${i.id}|${o.id}`, item: i, opt: o })) : [{ key: i.id, item: i, opt: null }]));
const lines = () => choices().filter((c) => cart[c.key]).map((c) => ({ id: c.item.id, name: c.item.en, qty: cart[c.key], price: c.item.price, ...(c.opt ? { opt: c.opt.id, optName: c.opt.en } : {}) }));

function pay(method) {
  const l = lines();
  if (!l.length) return;
  const day = today(), before = { day: s.day, last: s.last };
  if (s.day !== day) { s.day = day; s.last = 0; }
  s.last = Math.max(s.last, ...s.orders.filter((o) => o.letter === s.letter && (o.day === day || o.pending || o.status === "making" || o.status === "ready")).map((o) => o.n)); // never a number twice
  const at = iso();
  const o = { id: uuid(), token: secret(), day, letter: s.letter, n: ++s.last, lines: l, total: l.reduce((t, x) => t + x.qty * x.price, 0), method, status: "making", statusAt: at, at, pending: true };
  mark(o, true);
  s.orders.push(o);
  if (!save()) { s.orders.pop(); Object.assign(s, before); alert("This device's memory is full. The sale was NOT saved."); return; }
  cart = {}; shown = o.id;
  print(o); render(); sync();
}
// A button may be older than the last answer from the server, which brings new copies of the orders.
const live = (was) => s.orders.find((x) => x.id === was.id) ?? s.orders[s.orders.push({ ...was }) - 1];
/** The customer said their number and paid: from here it is an order like any other, and its wait starts now. */
function payPhone(was, method) {
  const o = live(was), before = { ...o };
  if (o.status !== "new") { render(); return; }
  Object.assign(o, { method, status: "making", at: iso(), statusAt: iso(), pending: true }); mark(o, true);
  if (!save()) { Object.assign(o, before); alert("This device's memory is full. The sale was NOT saved."); return; }
  shown = o.id; tab = "sell";
  print(o); render(); sync(); scrollTo(0, 0);
}
function setStatus(was, status) {
  const o = live(was);
  o.status = status; o.statusAt = new Date(Math.max(now(), Date.parse(o.statusAt) + 1)).toISOString(); o.pending = true; mark(o);
  save(); render(); sync();
}

// ---- printing: the app gives the page window.OrbynEvents.print(base64) and answers through window.printed(ok) --------------

function print(o) {
  if (!window.OrbynEvents) { printed = "No printer on this device. The customer can scan the code here."; return; }
  printed = "Printing";
  try {
    let t = ""; for (const b of receipt(o, s.settings, linkOf(o))) t += String.fromCharCode(b);
    window.OrbynEvents.print(btoa(t));
  } catch { printed = "Not printed. The sale is saved. Tap Print again."; }
}
window.printed = (ok) => { printed = ok ? "Printed" : "Not printed. The sale is saved. Turn Bluetooth on, check the paper, then tap Print again."; render(); };

// ---- sending -----------------------------------------------------------------------------------------------------------

let busy = false, again = false;
async function sync() {
  if (signedOut || (document.hidden && !unsent().length)) return; // a sleeping Sunmi lets the free database sleep too
  if (busy) { again = true; return; }
  busy = true;
  try {
    const first = !timed() && unsent().length > 0; // ask for the right time before anything is sent with a wrong one
    const batch = first ? [] : unsent().slice(0, 50), sent = Object.fromEntries(batch.map((o) => [o.id, o.statusAt]));
    const t0 = up(), r = await call("sync", { orders: batch.map(({ pending, refused, up, upStatus, boot, ...o }) => o) }, s.token);
    online = true;
    const t1 = up(), time = Date.parse(r.now) + (t1 - t0) / 2;
    if (!timed()) { s.ref = { boot, up: t1, time }; s.day = ""; restamp(true); }
    else if (Math.abs(time - now()) > 2000) s.ref = { boot, up: t1, time };
    s.settings = r.settings; s.letter = r.letter;
    if (r.day > s.day) { s.day = r.day; s.last = r.last; } else if (r.day === s.day) s.last = Math.max(s.last, r.last);
    // Only what the server has answered for is let go; a button pressed while this was on its way is still to be sent.
    for (const o of s.orders) if (sent[o.id] === o.statusAt) { if (r.saved.includes(o.id)) o.pending = false; else if (r.refused.includes(o.id)) { o.pending = false; o.refused = true; } }
    const held = s.orders.filter((o) => o.pending || o.refused), ours = new Set(held.map((o) => o.id)), theirs = r.orders.filter((o) => !ours.has(o.id));
    const still = s.orders.filter((o) => o.id === shown && !ours.has(o.id) && !theirs.some((x) => x.id === o.id));
    s.orders = [...held, ...still, ...theirs];
    save();
    if (first || (unsent().length && batch.length === 50)) again = true;
  } catch (e) {
    if (e instanceof Refused && e.message === "signed_out") { signedOut = true; s.token = ""; s.alone = false; save(); } else online = false;
  }
  busy = false;
  render();
  if (again) { again = false; sync(); }
}

// ---- the screen -------------------------------------------------------------------------------------------------------

const minutes = (o) => Math.max(0, Math.floor((now() - Date.parse(o.at)) / 60_000));
/** 0:07, 6:24, 1:02:10: how long since then. Every second the numbers are changed where they stand (tick), nothing is redrawn. */
const since = (at) => { const t = Math.max(0, Math.floor((now() - Date.parse(at)) / 1000)), m = Math.floor(t / 60), two = (n) => String(n).padStart(2, "0"); return m < 60 ? `${m}:${two(t % 60)}` : `${Math.floor(m / 60)}:${two(m % 60)}:${two(t % 60)}`; };
const timer = (at) => h("b", { class: "timer num", "data-since": at }, since(at));
const tick = () => { if (!timed()) restamp(); document.querySelectorAll("[data-since]").forEach((e) => { const t = since(e.dataset.since); if (e.textContent !== t) e.textContent = t; }); };
/** From paid to ready, in words. */
const span = (o) => { const m = Math.round((Date.parse(o.statusAt) - Date.parse(o.at)) / 60_000); return m < 1 ? "under a minute" : m === 1 ? "1 minute" : `${m} minutes`; };
const what = (o) => h("p", { class: "what" }, o.lines.flatMap((l, i) => [i ? h("br") : null, h("b", { class: l.opt === "spicy" ? "hot" : null }, `${l.qty} × ${l.optName ?? l.name}`)]));

function sellView() {
  const total = lines().reduce((t, l) => t + l.qty * l.price, 0);
  const queue = making();
  return h("div", { class: "view" },
    now() < (window.BUILT ?? 0) ? h("p", { class: "note bad" }, "The date on this Sunmi is wrong, and receipts print it. Open Settings and set the date and time.") : null,
    // Who is waiting, longest first, without leaving the selling screen.
    queue.length ? h("button", { type: "button", class: "queue", "aria-label": `${queue.length} orders waiting. Open the list.`, onclick: () => { tab = "orders"; render(); scrollTo(0, 0); } },
      queue.slice(0, 2).map((o) => h("span", {}, h("em", { class: "num" }, `${o.letter}${o.n}`), timer(o.at))), queue.length > 2 ? h("span", { class: "rest" }, `+${queue.length - 2}`) : null) : null,
    s.settings.items.map((i) => [
      h("div", { class: "dish" }, h("h1", {}, i.en, " ", h("span", { lang: "ar" }, i.ar)), h("span", { class: "num" }, `BHD ${bhd(i.price)}`)),
      choices().filter((c) => c.item === i).map((c) => h("div", { class: `pick ${c.opt?.id === "spicy" ? "spicy" : "mild"}` },
        h("button", { type: "button", class: "add", onclick: () => { cart[c.key] = Math.min(99, (cart[c.key] ?? 0) + 1); render(); } },
          h("span", {}, c.opt?.en ?? i.en, h("small", { lang: "ar" }, c.opt?.ar ?? i.ar)), h("b", { class: "q num" }, String(cart[c.key] ?? 0))),
        h("button", { type: "button", class: "less", "aria-label": `One less ${c.opt?.en ?? i.en}`, disabled: !cart[c.key], onclick: () => { cart[c.key]--; render(); } }, "−"))),
    ].flat()),
    h("div", { class: "pay" },
      h("div", { class: "sum" }, h("span", {}, "Total ", h("span", { lang: "ar" }, "المجموع")), h("b", { class: "num" }, bhd(total))),
      ways(pay, !lines().length)));
}
const ways = (run, off) => h("div", { class: "ways" }, Object.entries(METHODS).map(([k, [en, ar]]) => h("button", { type: "button", class: "main", disabled: off, onclick: () => run(k) }, en, h("small", { lang: "ar" }, ar))));

function phoneView() {
  const list = waiting();
  return h("div", { class: "view list" },
    h("p", {}, "The customer says their number. Take the money, then tap how they paid."),
    list.length ? null : h("p", { class: "dim" }, "Nobody is waiting to pay."),
    list.map((o) => h("article", { class: "card wait" },
      h("div", { class: "head" }, h("span", { class: "no num" }, `${o.letter}${o.n}`), h("span", { class: "due num" }, `BHD ${bhd(o.total)}`)), what(o),
      h("div", { class: "pay" }, ways((m) => payPhone(o, m), false)),
      h("div", { class: "more" }, h("span", { class: "dim num" }, `Sent ${minutes(o)} min ago`), sure("Remove", "Tap again to remove", () => setStatus(o, "dropped"))))),
    list.length > 1 ? sure("Remove all of these", `Tap again to remove all ${list.length}`, () => list.forEach((o) => { if (live(o).status === "new") setStatus(o, "dropped"); })) : null);
}

function doneView(o) {
  const notes = [5000, 10000, 20000].filter((n) => n > o.total);
  return h("div", { class: "view done" },
    h("p", { class: "dim" }, "Order number ", h("span", { lang: "ar" }, "رقم الطلب")),
    h("p", { class: "no num" }, `${o.letter}${o.n}`),
    h("p", {}, `${o.lines.map((l) => `${l.qty} ${l.optName ?? l.name}`).join(", ")}: BHD ${bhd(o.total)}, ${METHODS[o.method][0]}`),
    o.method === "cash" && notes.length ? h("div", { class: "change num" }, notes.map((n) => h("div", {}, `From BHD ${n / 1000}`, h("b", {}, bhd(n - o.total)), "change"))) : null,
    codeSvg(qr(linkOf(o))),
    h("p", { class: printed.startsWith("Not") ? "bad" : "dim", role: "status" }, printed),
    h("button", { type: "button", class: "main", onclick: () => { shown = null; render(); } }, "New order ", h("span", { lang: "ar" }, "طلب جديد")),
    h("div", { class: "two" }, h("button", { type: "button", onclick: () => { print(o); render(); } }, "Print again"), sure("Cancel this order", "Tap again to cancel", () => { shown = null; setStatus(o, "cancelled"); })));
}

// The next order moves up under the finger, so the second tap of a double tap would answer for the wrong customer.
let tapped = 0;
const step = (o, status) => { if (Date.now() - tapped > 600) { tapped = Date.now(); setStatus(o, status); } };
function ordersView() {
  const reprint = (o) => h("button", { type: "button", class: "quiet", onclick: () => { shown = o.id; tab = "sell"; print(o); render(); scrollTo(0, 0); } }, "Print again");
  const make = making(), pick = ready();
  return h("div", { class: "view list" },
    refused().length ? h("div", { class: "note bad" }, `Not saved on the dashboard: ${refused().map((o) => `number ${o.letter}${o.n}, BHD ${bhd(o.total)}`).join("; ")}. Write this down and tell Orbyn.`) : null,
    h("h2", {}, make.length ? `Waiting now: ${make.length}, longest first` : "Waiting now: 0"),
    make.length ? null : h("p", { class: "dim" }, "Nothing to make right now."),
    make.map((o) => h("article", { class: "card now" },
      h("div", { class: "head" }, h("span", { class: "no num" }, `${o.letter}${o.n}`), h("span", { class: "wait-for" }, timer(o.at), h("small", { class: "num" }, `since ${clock(o.at)}`))), what(o),
      h("div", { class: "acts one" }, h("button", { type: "button", class: "main", onclick: () => step(o, "ready") }, "Ready ", h("span", { lang: "ar" }, "جاهز"))),
      h("div", { class: "more" }, reprint(o), sure("Cancel", "Tap again to cancel", () => setStatus(o, "cancelled"))))),
    pick.length ? h("h2", {}, `Ready, waiting for the customer: ${pick.length}`) : null,
    pick.map((o) => h("article", { class: "card go" },
      h("div", { class: "head" }, h("span", { class: "no num" }, `${o.letter}${o.n}`), h("span", { class: "wait-for" }, timer(o.statusAt), h("small", { class: "num" }, `ready since ${clock(o.statusAt)}`))), what(o),
      h("p", { class: "dim num" }, `Made in ${span(o)}`),
      h("div", { class: "acts" }, h("button", { type: "button", class: "main", onclick: () => step(o, "done") }, "Collected ", h("span", { lang: "ar" }, "تم الاستلام")), h("button", { type: "button", onclick: () => step(o, "making") }, "Not ready")))));
}

// The screen is only redrawn when something on it changed, and never under a finger: a button replaced mid-tap loses the tap.
let drawn = "", finger = false, late = false;
addEventListener("pointerdown", () => { finger = true; });
const lifted = () => { finger = false; if (late) setTimeout(() => { if (late && !finger) { late = false; render(); } }, 60); };
addEventListener("pointerup", lifted); addEventListener("pointercancel", lifted);
function render() {
  const left = unsent().length, o = shown && s.orders.find((x) => x.id === shown);
  const sig = signedOut && !s.alone ? `sign in ${left}` : JSON.stringify([signedOut, tab, cart, shown, online, left, s.letter, s.settings, making().length, waiting().length, s.alone, s.orders.map((x) => [x.id, x.status, x.refused, x.at]), tab === "phone" ? waiting().map(minutes) : 0, o?.status, printed]);
  if (sig === drawn) return;
  if (finger || $("[data-armed]")) { late = true; return; }
  drawn = sig;
  if (signedOut && !s.alone) {
    app.replaceChildren(signIn("staff", "Sign in on this Sunmi", (r) => { Object.assign(s, { token: r.token, last: r.day === s.day && r.letter === s.letter ? Math.max(s.last, r.last) : r.last, letter: r.letter, day: r.day, alone: false }); signedOut = false; save(); render(); sync(); }),
      h("div", { class: "sign later" }, h("p", {}, "No internet, or no PIN yet?"), h("button", { type: "button", onclick: () => { s.alone = true; save(); render(); } }, "Sell now, sign in later"), h("p", { class: "dim" }, "Every sale is kept on this device and sent after you sign in.")), ...(left ? [h("p", { class: "sign bad" }, `${left} sale(s) are kept on this device and are sent after you sign in.`)] : []));
    return;
  }
  const y = scrollY, t = (id, label) => h("button", { type: "button", role: "tab", "aria-selected": String(tab === id), onclick: () => { tab = id; render(); scrollTo(0, 0); } }, label);
  app.replaceChildren(h("div", { class: "sell" },
    h("header", { class: "top" }, h("b", {}, s.settings?.event ?? "Orbyn Events", s.letter ? `, Sunmi ${s.letter}` : ""), signedOut ? h("button", { type: "button", class: "in", onclick: () => { s.alone = false; save(); render(); } }, left ? `Sign in to send ${left}` : "Sign in")
      : h("span", { class: `link${online ? "" : " off"}` }, online ? (left ? `Sending ${left}` : "Online") : left ? `Offline, ${left} to send` : "Offline, selling works")),
    h("div", { class: "tabs", role: "tablist" }, t("sell", "Sell"), (s.settings.phone && !signedOut) || waiting().length || tab === "phone" ? t("phone", `To pay (${waiting().length})`) : null, t("orders", `Orders (${making().length + ready().length})`)),
    tab === "orders" ? ordersView() : tab === "phone" ? phoneView() : o && o.status !== "cancelled" ? doneView(o) : sellView()));
  scrollTo(0, y);
}

// ---- starting ---------------------------------------------------------------------------------------------------------

render(); sync();
setInterval(sync, 5000); setInterval(render, 20_000); setInterval(tick, 1000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) sync(); });
addEventListener("online", sync);
// The app carries this page inside itself (app/build.sh). In a browser the page is kept on the device instead, so it also
// opens with no internet. A newer version is put aside and shown when nobody is mid-sale.
const FILES = ["/sell", "/sell.js", "/lib.js", "/start.js", "/receipt.js", "/art.js", "/qr.js", "/style.css", "/icon.png"];
let newer = false;
async function keep() {
  const box = await caches.open("orbyn-events-1"), all = async () => Promise.all(FILES.map(async (f) => (await box.match(f))?.text() ?? ""));
  const before = await all();
  await box.addAll(FILES.map((f) => new Request(f, { cache: "reload" })));
  if (before[0] && (await all()).some((x, i) => x !== before[i])) newer = true;
}
if (!window.OrbynEvents) {
  navigator.serviceWorker?.register("/sw.js").then(() => navigator.serviceWorker.ready).then(keep).catch(() => {});
  setInterval(() => { keep().catch(() => {}); }, 10 * 60_000);
}
setInterval(() => { if (newer && online && !busy && !shown && !finger && !Object.values(cart).some(Boolean) && !$("[data-armed]")) location.reload(); }, 3000);
