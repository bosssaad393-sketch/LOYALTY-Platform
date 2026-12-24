// The stall's Sunmi. A sale is written on the device first, then printed, then sent: no internet never stops the queue.
import { $, bhd, call, clock, codeSvg, h, icon, METHODS, photo, Refused, signIn, sure, uuid } from "./lib.js";
import { START } from "./start.js";
import { qr } from "./qr.js";
import { receipt } from "./receipt.js";

const KEY = "orbyn-events", app = $("#app");
/** token, name (who is selling), alone (selling before anybody signed in), letter, day + last (the number given out last), notes (the last credit note), settings, orders (what is open or not sent yet), ref (the right time, see now) */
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
if (!s.ref) s.settings = START; // not online yet: the menu and the bill this version comes with, until the dashboard's own arrive
let tab = "orders", cart = {}, shown = null, online = true, printed = "", signedOut = !s.token, who = false; // who: the PIN page is open for the next person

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
  const o = { id: uuid(), token: secret(), day, letter: s.letter, n: ++s.last, lines: l, total: l.reduce((t, x) => t + x.qty * x.price, 0), method, seller: s.name ?? "", status: "making", statusAt: at, at, pending: true };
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
  Object.assign(o, { method, seller: s.name ?? "", status: "making", at: iso(), statusAt: iso(), pending: true }); mark(o, true);
  if (!save()) { Object.assign(o, before); alert("This device's memory is full. The sale was NOT saved."); return; }
  shown = o.id; tab = "sell";
  print(o); render(); sync(); scrollTo(0, 0);
}
/** Paid and called off: the money goes back, and the customer gets a credit note for it. The law wants those numbered one after
    the other, so each Sunmi counts its own (notes). One that has its number already is printed again as it was. */
function cancel(was) {
  const o = live(was), had = !!o.note;
  if (!had) { s.notes = (s.notes ?? 0) + 1; o.note = `CN-${s.letter}${s.notes}`; setStatus(o, "cancelled"); }
  shown = o.id; tab = "sell"; print(o, had); render(); scrollTo(0, 0);
}
function setStatus(was, status) {
  const o = live(was);
  o.status = status; o.statusAt = new Date(Math.max(now(), Date.parse(o.statusAt) + 1)).toISOString(); o.pending = true; mark(o);
  save(); render(); sync();
}

// ---- printing: the app gives the page window.OrbynEvents.print(base64) and answers through window.printed(ok) --------------

// The tax law wants a second paper marked as a copy. blank: no paper has come out for these orders yet, so the next one is the first.
const jobs = [], blank = new Set();
function print(o, second = false) {
  printed = window.OrbynEvents ? "Printing" : "No printer on this device. The customer can scan the code here.";
  if (window.OrbynEvents) {
    jobs.push(o.id);
    try {
      let t = ""; for (const b of receipt({ ...o, copy: second && !blank.has(o.id) }, s.settings, linkOf(o))) t += String.fromCharCode(b);
      window.OrbynEvents.print(btoa(t));
    } catch { jobs.pop(); blank.add(o.id); printed = "Not printed. The sale is saved. Tap Print again."; }
  }
  calm();
}
/** The page that comes now takes no taps for a moment: somebody who taps Cash three times must not cancel the sale with it. */
let calmed = 0;
function calm() { app.style.pointerEvents = "none"; clearTimeout(calmed); calmed = setTimeout(() => { app.style.pointerEvents = ""; }, 800); }
window.printed = (ok) => { const id = jobs.shift(); if (ok) blank.delete(id); else blank.add(id); printed = ok ? "Printed" : "Not printed, but saved. Check the paper and Bluetooth, then tap Print again."; render(); };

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
    s.settings = r.settings; s.letter = r.letter; s.notes = Math.max(s.notes ?? 0, r.notes ?? 0);
    if (r.day > s.day) { s.day = r.day; s.last = r.last; } else if (r.day === s.day) s.last = Math.max(s.last, r.last);
    // Only what the server has answered for is let go; a button pressed while this was on its way is still to be sent.
    for (const o of s.orders) if (sent[o.id] === o.statusAt) { if (r.saved.includes(o.id)) o.pending = false; else if (r.refused.includes(o.id)) { o.pending = false; o.refused = true; } }
    const held = s.orders.filter((o) => o.pending || o.refused), ours = new Set(held.map((o) => o.id)), theirs = r.orders.filter((o) => !ours.has(o.id));
    const still = s.orders.filter((o) => o.id === shown && !ours.has(o.id) && !theirs.some((x) => x.id === o.id));
    s.orders = [...held, ...still, ...theirs];
    save();
    if (first || (unsent().length && batch.length === 50)) again = true;
  } catch (e) {
    if (e instanceof Refused && e.message === "signed_out") { signedOut = true; who = false; s.token = s.name = ""; s.alone = false; save(); } else online = false;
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
const LATE = 15 * 60_000; // an order that waits longer turns red, as on the restaurant's screens
const tick = () => {
  if (!timed()) restamp();
  document.querySelectorAll("[data-since]").forEach((e) => { const t = since(e.dataset.since); if (e.textContent !== t) e.textContent = t; });
  document.querySelectorAll("[data-late]").forEach((e) => e.classList.toggle("late", now() - Date.parse(e.dataset.late) >= LATE));
  const c = $(".clock"); if (c) c.textContent = clock(now());
};
/** From paid to ready, in words. */
const span = (o) => { const m = Math.round((Date.parse(o.statusAt) - Date.parse(o.at)) / 60_000); return m < 1 ? "under a minute" : m === 1 ? "1 minute" : `${m} minutes`; };
const what = (o) => h("p", { class: "what" }, o.lines.flatMap((l, i) => [i ? h("br") : null, h("b", { class: l.opt === "spicy" ? "hot" : null }, `${l.qty} × ${l.optName ?? l.name}`)]));

const go = (to) => { tab = to; shown = null; render(); scrollTo(0, 0); };
const number = (o) => h("span", { class: "no num" }, `${o.letter}${o.n}`), from = (o) => h("span", { class: `src${o.letter === "Q" ? " qr" : ""}` }, o.letter === "Q" ? "Phone" : "Stall");
const dishes = (o) => h("div", { class: "body" }, photo(o.lines[0].id, "thumb"), what(o));

function sellView() {
  const l = lines(), total = l.reduce((t, x) => t + x.qty * x.price, 0), count = l.reduce((t, x) => t + x.qty, 0), queue = making();
  const change = (c, by) => () => { cart[c.key] = Math.max(0, Math.min(99, (cart[c.key] ?? 0) + by)); render(); };
  return h("div", { class: "view" },
    now() < (window.BUILT ?? 0) ? h("p", { class: "note bad" }, "The date on this Sunmi is wrong, and receipts print it. Open Settings and set the date and time.") : null,
    // Who is waiting, longest first, without leaving the selling screen.
    queue.length ? h("button", { type: "button", class: "queue", "aria-label": `${queue.length} orders waiting. Open the list.`, onclick: () => go("orders") },
      queue.slice(0, 2).map((o) => h("span", { "data-late": o.at }, h("em", { class: "num" }, `${o.letter}${o.n}`), timer(o.at))), queue.length > 2 ? h("span", { class: "rest" }, `+${queue.length - 2}`) : null) : null,
    s.settings.items.map((i) => h("section", { class: "dish" },
      h("div", { class: "pic" }, photo(i.id)),
      h("div", { class: "name" }, h("h2", {}, i.en, " ", h("span", { lang: "ar" }, i.ar)), h("b", { class: "num" }, `BHD ${bhd(i.price)}`)),
      h("div", { class: "opts" }, choices().filter((c) => c.item === i).map((c) => h("div", { class: `opt${cart[c.key] ? " has" : ""}` },
        h("button", { type: "button", class: "add", onclick: change(c, 1) }, c.opt?.en ?? i.en, h("small", { lang: "ar" }, c.opt?.ar ?? i.ar)),
        h("div", { class: "step" },
          h("button", { type: "button", "aria-label": `One less ${c.opt?.en ?? i.en}`, disabled: !cart[c.key], onclick: change(c, -1) }, "−"),
          h("b", { class: "num" }, String(cart[c.key] ?? 0)),
          h("button", { type: "button", "aria-label": `One more ${c.opt?.en ?? i.en}`, onclick: change(c, 1) }, "+"))))))),
    h("div", { class: "pay" },
      h("div", { class: "sum" }, h("span", {}, count ? `${count === 1 ? "1 item" : `${count} items`}, total` : "Tap what they want"), h("b", { class: "num" }, `BHD ${bhd(total)}`)),
      ways(pay, !l.length)));
}
const ways = (run, off) => h("div", { class: "ways" }, Object.entries(METHODS).map(([k, [en, ar]]) => h("button", { type: "button", class: "main", disabled: off, onclick: () => run(k) }, en, h("small", { lang: "ar" }, ar))));

function phoneView() {
  const list = waiting();
  return h("div", { class: "view" },
    list.length ? h("p", { class: "note" }, "The customer says their number. Take the money, then tap how they paid.") : h("p", { class: "empty" }, "Nobody is waiting to pay. Orders from the QR code appear here."),
    list.map((o) => h("article", { class: "row" },
      h("div", { class: "head" }, number(o), from(o), h("span", { class: "for" }, h("b", { class: "num" }, bhd(o.total)), h("small", { class: "num" }, `BHD, sent ${minutes(o)} min ago`))), dishes(o),
      ways((m) => payPhone(o, m), false),
      h("div", { class: "more" }, h("span"), sure("Remove", "Tap again to remove", () => setStatus(o, "dropped"))))),
    list.length > 1 ? sure("Remove all of these", `Tap again to remove all ${list.length}`, () => list.forEach((o) => { if (live(o).status === "new") setStatus(o, "dropped"); })) : null);
}

function doneView(o) {
  const notes = [5000, 10000, 20000].filter((n) => n > o.total);
  return h("div", { class: "view done" },
    h("article", { class: "row paid" }, h("div", {},
      h("p", { class: "dim" }, "Order number ", h("span", { lang: "ar" }, "رقم الطلب")),
      h("p", { class: "no num" }, `${o.letter}${o.n}`), what(o),
      h("p", { class: "num" }, `BHD ${bhd(o.total)}, ${METHODS[o.method][0]}`)), codeSvg(qr(linkOf(o)))),
    o.method === "cash" && notes.length ? h("div", { class: "change num" }, notes.map((n) => h("div", {}, `From BHD ${n / 1000}`, h("b", {}, bhd(n - o.total)), "change"))) : null,
    h("p", { class: printed.startsWith("Not") ? "bad" : "dim", role: "status" }, printed),
    h("button", { type: "button", class: "main", onclick: () => go("sell") }, "New order ", h("span", { lang: "ar" }, "طلب جديد")),
    h("div", { class: "two" }, h("button", { type: "button", onclick: () => { print(o, true); render(); } }, "Print again"), sure("Cancel this order", "Tap again to cancel", () => cancel(o))));
}
const backView = (o) => h("div", { class: "view done" },
  h("article", { class: "row paid" }, h("div", {},
    h("p", { class: "dim" }, "Cancelled ", h("span", { lang: "ar" }, "ملغي")), h("p", { class: "no num" }, `${o.letter}${o.n}`), what(o)),
    h("div", { class: "change num" }, h("div", {}, "Give back", h("b", {}, bhd(o.total)), METHODS[o.method][0]))),
  h("p", { class: "note" }, "The customer gets the credit note."),
  h("p", { class: printed.startsWith("Not") ? "bad" : "dim", role: "status" }, printed),
  h("button", { type: "button", class: "main", onclick: () => go("sell") }, "New order ", h("span", { lang: "ar" }, "طلب جديد")),
  h("button", { type: "button", onclick: () => cancel(o) }, o.note ? "Print again" : "Print the credit note"));

// The next order moves up under the finger, so the second tap of a double tap would answer for the wrong customer.
let tapped = 0;
const step = (o, status) => { if (Date.now() - tapped > 600) { tapped = Date.now(); setStatus(o, status); } };
function ordersView() {
  const reprint = (o) => h("button", { type: "button", class: "quiet", onclick: () => { shown = o.id; tab = "sell"; print(o, true); render(); scrollTo(0, 0); } }, "Print again");
  const make = making(), pick = ready(), back = (o) => sure("Cancel", "Tap again to cancel", () => cancel(o));
  // Collected: still here for half an hour, for whoever wants their money back or a second bill.
  const gone = s.orders.filter((o) => o.status === "done" && now() - Date.parse(o.statusAt) < 30 * 60_000).sort((a, b) => Date.parse(b.statusAt) - Date.parse(a.statusAt));
  const head = (label, n) => h("h2", { class: "sec" }, label, h("b", { class: "num" }, String(n)));
  return h("div", { class: "view" },
    refused().length ? h("div", { class: "note bad" }, `Not saved on the dashboard: ${refused().map((o) => `number ${o.letter}${o.n}, BHD ${bhd(o.total)}`).join("; ")}. Write this down and tell Orbyn.`) : null,
    !online && !signedOut ? h("p", { class: "note" }, "No internet. Keep selling: every sale is kept on this Sunmi and sent when the internet is back.") : null,
    make.length || pick.length ? null : h("p", { class: "empty" }, "No orders waiting. Tap New order to sell."),
    make.length ? head("Waiting, longest first", make.length) : null,
    make.map((o) => h("article", { class: "row", "data-late": o.at },
      h("div", { class: "head" }, number(o), from(o), h("span", { class: "for" }, timer(o.at), h("small", { class: "num" }, `since ${clock(o.at)}`))), dishes(o),
      h("div", { class: "acts one" }, h("button", { type: "button", class: "main", onclick: () => step(o, "ready") }, "Ready ", h("span", { lang: "ar" }, "جاهز"))),
      h("div", { class: "more" }, reprint(o), back(o)))),
    pick.length ? head("Ready to collect", pick.length) : null,
    pick.map((o) => h("article", { class: "row go" },
      h("div", { class: "head" }, number(o), from(o), h("span", { class: "for" }, timer(o.statusAt), h("small", { class: "num" }, `ready since ${clock(o.statusAt)}`))), dishes(o),
      h("div", { class: "acts" }, h("button", { type: "button", class: "main", onclick: () => step(o, "done") }, "Collected ", h("span", { lang: "ar" }, "تم الاستلام")), h("button", { type: "button", onclick: () => step(o, "making") }, "Not ready")),
      h("div", { class: "more" }, h("span", { class: "dim num" }, `Made in ${span(o)}`), reprint(o)))),
    gone.length ? head("Collected, last half hour", gone.length) : null,
    gone.map((o) => h("article", { class: "row gone" }, h("div", { class: "head" }, number(o), from(o), h("span", { class: "for" }, h("small", { class: "num" }, `at ${clock(o.statusAt)}`))), what(o), h("div", { class: "more" }, reprint(o), back(o)))));
}

// The screen is only redrawn when something on it changed, and never under a finger: a button replaced mid-tap loses the tap.
let drawn = "", finger = false, late = false;
addEventListener("pointerdown", () => { finger = true; });
const lifted = () => { finger = false; if (late) setTimeout(() => { if (late && !finger) { late = false; render(); } }, 60); };
addEventListener("pointerup", lifted); addEventListener("pointercancel", lifted);
function render() {
  const left = unsent().length, o = shown && s.orders.find((x) => x.id === shown);
  const sig = signedOut && !s.alone ? `sign in ${left}` : who ? "who" : JSON.stringify([signedOut, s.name, tab, cart, shown, online, left, s.letter, s.settings, making().length, waiting().length, s.alone, s.orders.map((x) => [x.id, x.status, x.refused, x.at]), tab === "phone" ? waiting().map(minutes) : 0, o?.status, printed]);
  if (sig === drawn) return;
  if (finger || $("[data-armed]")) { late = true; return; }
  drawn = sig;
  // Sold before the first sign-in: A1, A2 (the server gives no letter, then B, C...), so no number is given out twice.
  const signed = (r) => { Object.assign(s, { token: r.same ? s.token : r.token, name: r.name, last: r.day === s.day && r.letter === s.letter ? Math.max(s.last, r.last) : r.last, notes: r.letter === s.letter ? s.notes : 0, letter: r.letter, day: r.day, alone: false }); signedOut = who = false; save(); render(); sync(); };
  if (who && !signedOut) {
    app.replaceChildren(signIn("staff", "Who is selling now?", signed, s.token), h("div", { class: "sign later" }, h("button", { type: "button", onclick: () => { who = false; render(); } }, s.name ? `Back, ${s.name} goes on` : "Back")));
    return;
  }
  if (signedOut && !s.alone) {
    app.replaceChildren(signIn("staff", "Sign in on this Sunmi", signed),
      h("div", { class: "sign later" }, h("button", { type: "button", onclick: () => { s.alone = true; s.letter = s.letter || "A"; save(); render(); } }, "No internet? Sell now, sign in later"), h("p", { class: "dim" }, "Every sale is kept on this device and sent after you sign in.")), ...(left ? [h("p", { class: "sign bad" }, `${left} sale(s) are kept on this device and are sent after you sign in.`)] : []));
    return;
  }
  const y = scrollY, open = making().length + ready().length;
  const t = (id, label, d, n) => h("button", { type: "button", class: id === "sell" ? "new" : null, "aria-current": tab === id ? "page" : null, onclick: () => go(id) }, icon(d), h("span", {}, label), n ? h("b", { class: "badge num" }, String(n)) : null);
  app.replaceChildren(h("div", { class: "sell" },
    h("header", { class: "top" },
      h("div", {}, signedOut ? h("p", {}, s.settings.event) : h("button", { type: "button", class: "seller", "aria-label": `${s.name || "Nobody"} is selling. Change the person.`, onclick: () => { who = true; render(); } },
        icon("M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 21a8 8 0 0 1 16 0"), h("span", {}, h("u", {}, s.name || "Who is selling?"), s.letter ? `, Sunmi ${s.letter}` : "")),
        h("h1", {}, tab === "orders" ? "Orders" : tab === "phone" ? "To pay" : !o ? "New order" : o.status === "cancelled" ? "Cancelled" : "Paid")),
      signedOut ? h("button", { type: "button", class: "main in", onclick: () => { s.alone = false; save(); render(); } }, left ? `Sign in to send ${left}` : "Sign in")
        : [online ? null : h("span", { class: "pill bad" }, "Offline"), left ? h("span", { class: "pill num" }, online ? `Sending ${left}` : `${left} kept`) : null],
      h("b", { class: "clock num" }, clock(now()))),
    tab === "orders" ? ordersView() : tab === "phone" ? phoneView() : !o ? sellView() : o.status === "cancelled" ? backView(o) : doneView(o),
    h("nav", { class: "tabs" }, t("orders", "Orders", "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01", open), t("sell", "New order", "M12 5v14M5 12h14"),
      (s.settings.phone && !signedOut) || waiting().length || tab === "phone" ? t("phone", "To pay", "M3 7h18v11H3zM3 11h18M7 15h3", waiting().length) : null)));
  scrollTo(0, y); tick();
}

// ---- starting ---------------------------------------------------------------------------------------------------------

// The bill is drawn with these letters. They are read now, so that the first sale has them.
for (const f of ["600 20px Hanken", "700 20px Hanken", "500 20px Tajawal", "700 20px Tajawal"]) document.fonts?.load(f, "Aع").catch(() => {});
render(); sync();
setInterval(sync, 5000); setInterval(render, 20_000); setInterval(tick, 1000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) sync(); });
addEventListener("online", sync);
// The app carries this page inside itself (app/build.sh). In a browser the page is kept on the device instead, so it also
// opens with no internet. A newer version is put aside and shown when nobody is mid-sale.
const FILES = ["/sell", "/sell.js", "/lib.js", "/start.js", "/receipt.js", "/art.js", "/qr.js", "/glass.css", "/icon.png", "/wordmark.png", "/ground.webp", "/ground-wide.webp", "/dish/tikka-taco.webp", "/fonts/hanken.woff2", "/fonts/cinzel.woff2", "/fonts/tajawal-500.ttf", "/fonts/tajawal-700.ttf"];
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
