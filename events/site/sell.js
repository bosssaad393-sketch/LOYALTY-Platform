// The stall's Sunmi. A sale is written on the device first, then printed, then sent: no internet never stops the queue.
import { $, bhd, call, codeSvg, h, METHODS, Refused, signIn, sure } from "./lib.js";
import { qr } from "./qr.js";
import { receipt } from "./receipt.js";

const KEY = "orbyn-events", app = $("#app");
/** token, letter, day + last (the number given out last), settings, orders (what is open or not sent yet), clock (server - device, ms) */
// The browser writes its own storage to the disk seconds later, so a dead battery could lose sales. The app writes its copy
// at once (keep), and the newer of the two is used at the start.
const read = (get) => { try { return JSON.parse(get() || "null"); } catch { return null; } };
const s = [read(() => localStorage.getItem(KEY)), read(() => window.OrbynEvents?.kept?.())].filter(Boolean).sort((a, b) => (b.seq ?? 0) - (a.seq ?? 0))[0]
  ?? { token: "", orders: [], letter: "", day: "", last: 0, settings: null, clock: 0 };
/** True when at least one of the two copies was written. */
function save() {
  s.seq = (s.seq ?? 0) + 1;
  const all = JSON.stringify(s);
  let ok = false;
  try { localStorage.setItem(KEY, all); ok = true; } catch { /* full */ }
  try { if (window.OrbynEvents?.keep?.(all)) ok = true; } catch { /* an app without it */ }
  return ok;
}
let tab = "sell", cart = {}, shown = null, online = true, printed = "", signedOut = !s.token;

const now = () => Date.now() + (s.clock || 0);
const iso = () => new Date(now()).toISOString();
/** The event's day: Bahrain time, turning over at 5 in the morning (as in the database). */
const today = () => new Date(now() - 2 * 3600_000).toISOString().slice(0, 10);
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
  s.last = Math.max(s.last, ...s.orders.filter((o) => o.day === day && o.letter === s.letter).map((o) => o.n)); // never a number twice
  const at = iso();
  const o = { id: crypto.randomUUID(), token: secret(), day, letter: s.letter, n: ++s.last, lines: l, total: l.reduce((t, x) => t + x.qty * x.price, 0), method, status: "making", statusAt: at, at, pending: true };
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
  Object.assign(o, { method, status: "making", at: iso(), statusAt: iso(), pending: true });
  if (!save()) { Object.assign(o, before); alert("This device's memory is full. The sale was NOT saved."); return; }
  shown = o.id; tab = "sell";
  print(o); render(); sync(); scrollTo(0, 0);
}
function setStatus(was, status) {
  const o = live(was);
  o.status = status; o.statusAt = new Date(Math.max(now(), Date.parse(o.statusAt) + 1)).toISOString(); o.pending = true;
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
    const batch = unsent().slice(0, 50), sent = Object.fromEntries(batch.map((o) => [o.id, o.statusAt]));
    const t0 = Date.now(), r = await call("sync", { orders: batch.map(({ pending, refused, ...o }) => o) }, s.token);
    online = true;
    s.clock = Math.round(Date.parse(r.now) - (t0 + Date.now()) / 2); if (Math.abs(s.clock) < 2000) s.clock = 0;
    s.settings = r.settings; s.letter = r.letter;
    if (r.day > s.day) { s.day = r.day; s.last = r.last; } else if (r.day === s.day) s.last = Math.max(s.last, r.last);
    // Only what the server has answered for is let go; a button pressed while this was on its way is still to be sent.
    for (const o of s.orders) if (sent[o.id] === o.statusAt) { if (r.saved.includes(o.id)) o.pending = false; else if (r.refused.includes(o.id)) { o.pending = false; o.refused = true; } }
    const held = s.orders.filter((o) => o.pending || o.refused), ours = new Set(held.map((o) => o.id)), theirs = r.orders.filter((o) => !ours.has(o.id));
    const still = s.orders.filter((o) => o.id === shown && !ours.has(o.id) && !theirs.some((x) => x.id === o.id));
    s.orders = [...held, ...still, ...theirs];
    save();
    if (unsent().length && batch.length === 50) again = true;
  } catch (e) {
    if (e instanceof Refused && e.message === "signed_out") { signedOut = true; s.token = ""; save(); } else online = false;
  }
  busy = false;
  render();
  if (again) { again = false; sync(); }
}

// ---- the screen -------------------------------------------------------------------------------------------------------

const minutes = (o) => Math.max(0, Math.floor((now() - Date.parse(o.at)) / 60_000));
const what = (o) => h("p", { class: "what" }, o.lines.flatMap((l, i) => [i ? h("br") : null, h("b", { class: l.opt === "spicy" ? "hot" : null }, `${l.qty} × ${l.optName ?? l.name}`)]));

function sellView() {
  if (!s.settings) return h("div", { class: "view" }, h("p", {}, online ? "Loading the menu" : "No connection yet. The first start needs the internet once."));
  const total = lines().reduce((t, l) => t + l.qty * l.price, 0);
  return h("div", { class: "view" },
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

function ordersView() {
  const reprint = (o) => h("button", { type: "button", class: "quiet", onclick: () => { shown = o.id; tab = "sell"; print(o); render(); scrollTo(0, 0); } }, "Print again");
  const make = making(), pick = ready();
  return h("div", { class: "view list" },
    refused().length ? h("div", { class: "note bad" }, `Not saved on the dashboard: ${refused().map((o) => `number ${o.letter}${o.n}, BHD ${bhd(o.total)}`).join("; ")}. Write this down and tell Orbyn.`) : null,
    h("h2", {}, `To make: ${make.length}`),
    make.length ? null : h("p", { class: "dim" }, "Nothing to make right now."),
    make.map((o) => h("article", { class: "card now" },
      h("div", { class: "head" }, h("span", { class: "no num" }, `${o.letter}${o.n}`), h("span", { class: "state num" }, `${minutes(o)} min`)), what(o),
      h("div", { class: "acts one" }, h("button", { type: "button", class: "main", onclick: () => setStatus(o, "ready") }, "Ready ", h("span", { lang: "ar" }, "جاهز"))),
      h("div", { class: "more" }, reprint(o), sure("Cancel", "Tap again to cancel", () => setStatus(o, "cancelled"))))),
    pick.length ? h("h2", {}, `Ready, waiting for the customer: ${pick.length}`) : null,
    pick.map((o) => h("article", { class: "card go" },
      h("div", { class: "head" }, h("span", { class: "no num" }, `${o.letter}${o.n}`), h("span", { class: "state" }, "Ready")), what(o),
      h("div", { class: "acts" }, h("button", { type: "button", class: "main", onclick: () => setStatus(o, "done") }, "Collected ", h("span", { lang: "ar" }, "تم الاستلام")), h("button", { type: "button", onclick: () => setStatus(o, "making") }, "Not ready")))));
}

// The screen is only redrawn when something on it changed, and never under a finger: a button replaced mid-tap loses the tap.
let drawn = "", finger = false, late = false;
addEventListener("pointerdown", () => { finger = true; });
const lifted = () => { finger = false; if (late) setTimeout(() => { if (late && !finger) { late = false; render(); } }, 60); };
addEventListener("pointerup", lifted); addEventListener("pointercancel", lifted);
function render() {
  const left = unsent().length, o = shown && s.orders.find((x) => x.id === shown);
  const sig = JSON.stringify([signedOut, tab, cart, shown, online, left, s.letter, s.settings, making().length, waiting().length, tab !== "sell" ? s.orders.map((x) => [x.id, x.status, x.refused, minutes(x)]) : [o?.status, printed]]);
  if (sig === drawn) return;
  if (finger || $("[data-armed]")) { late = true; return; }
  drawn = sig;
  if (signedOut) {
    app.replaceChildren(signIn("staff", "Sign in on this Sunmi", (r) => { Object.assign(s, { token: r.token, last: r.day === s.day && r.letter === s.letter ? Math.max(s.last, r.last) : r.last, letter: r.letter, day: r.day }); signedOut = false; save(); render(); sync(); }), ...(left ? [h("p", { class: "sign bad" }, `${left} sale(s) are kept on this device and are sent after you sign in.`)] : []));
    return;
  }
  const y = scrollY, t = (id, label) => h("button", { type: "button", role: "tab", "aria-selected": String(tab === id), onclick: () => { tab = id; render(); scrollTo(0, 0); } }, label);
  app.replaceChildren(h("div", { class: "sell" },
    h("header", { class: "top" }, h("b", {}, s.settings?.event ?? "Orbyn Events", s.letter ? `, Sunmi ${s.letter}` : ""), h("span", { class: `link${online ? "" : " off"}` }, online ? (left ? `Sending ${left}` : "Online") : left ? `Offline, ${left} to send` : "Offline, selling works")),
    h("div", { class: "tabs", role: "tablist" }, t("sell", "Sell"), s.settings?.phone || waiting().length || tab === "phone" ? t("phone", `To pay (${waiting().length})`) : null, t("orders", `To make (${making().length})`)),
    tab === "orders" ? ordersView() : tab === "phone" ? phoneView() : o && o.status !== "cancelled" ? doneView(o) : sellView()));
  scrollTo(0, y);
}

// ---- starting ---------------------------------------------------------------------------------------------------------

render(); sync();
setInterval(sync, 5000); setInterval(render, 20_000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) sync(); });
addEventListener("online", sync);
// The page is kept on the device so it opens with no internet. A newer version is put aside and shown when nobody is mid-sale.
const FILES = ["/sell", "/sell.js", "/lib.js", "/receipt.js", "/art.js", "/qr.js", "/style.css", "/icon.png"];
let newer = false;
async function keep() {
  const box = await caches.open("orbyn-events-1"), all = async () => Promise.all(FILES.map(async (f) => (await box.match(f))?.text() ?? ""));
  const before = await all();
  await box.addAll(FILES.map((f) => new Request(f, { cache: "reload" })));
  if (before[0] && (await all()).some((x, i) => x !== before[i])) newer = true;
}
navigator.serviceWorker?.register("/sw.js").then(() => navigator.serviceWorker.ready).then(keep).catch(() => {});
setInterval(() => { keep().catch(() => {}); }, 10 * 60_000);
setInterval(() => { if (newer && online && !busy && !shown && !finger && !Object.values(cart).some(Boolean) && !$("[data-armed]")) location.reload(); }, 3000);
