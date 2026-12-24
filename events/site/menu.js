// What the QR code opens: the dish, how hot, how many, and one button. Arabic first. Paying happens at the stall.
import { $, bhd, call, h, Refused } from "./lib.js";
import { about } from "./about.js";

const KEY = "orbyn-guest", app = $("#app");
const keep = (v) => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* private window: it still works, once */ } };
let kept = {}; try { kept = JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { /* nothing yet */ }
kept.last = [kept.last ?? []].flat();
let menu = null, cart = {}, note = null, busy = false, mine = [], tried = null;

const both = (ar, en) => [h("b", {}, ar), h("span", { lang: "en", dir: "ltr" }, en)];
const choices = () => (menu?.items ?? []).flatMap((i) => (i.options.length ? i.options.map((o) => ({ key: `${i.id}|${o.id}`, id: i.id, opt: o.id, price: i.price })) : [{ key: i.id, id: i.id, opt: "", price: i.price }]));
const lines = () => choices().filter((c) => cart[c.key]).map((c) => ({ id: c.id, opt: c.opt, qty: cart[c.key] }));
const count = () => Object.values(cart).reduce((a, b) => a + b, 0);
const MOST = 20; // as in the database

async function order() {
  const l = lines();
  if (!l.length || busy) return;
  // The same choice sent again after a lost answer keeps its id, so it stays one order.
  const o = tried && JSON.stringify(tried.lines) === JSON.stringify(l) ? tried : { id: crypto.randomUUID?.() ?? "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (+c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (+c / 4)))).toString(16)), token: btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(12)))).replace(/\+/g, "-").replace(/\//g, "_"), lines: l };
  tried = o;
  busy = true; note = null; draw();
  try {
    await call("order", o);
    keep(kept = { last: [...kept.last, o.token].slice(-3) });
    location.href = `/o/${o.token}`;
    return;
  } catch (e) {
    const no = e instanceof Refused ? e.message : "";
    if (no) tried = null;
    note = no === "closed" ? ["الطلب من الجوال مغلق الآن. اطلب من الكشك.", "Phone orders are closed now. Please order at the stall."]
      : no === "busy" ? ["الطلبات كثيرة الآن. اطلب من الكشك.", "Too many phone orders right now. Please order at the stall."]
      : no ? ["تغيّر المنيو. اختر مرة أخرى.", "The menu changed. Please choose again."]
      : ["لم يصل طلبك. اضغط مرة أخرى.", "Your order did not reach us. Tap again."];
    if (no) { cart = {}; load(); }
  }
  busy = false; draw();
}

function pick(key, ar, en, hot) {
  const n = cart[key] ?? 0, set = (v) => { cart[key] = v; note = null; draw(); $(`[data-key="${key}"] .${v < n && !v ? "more" : v < n ? "less" : "more"}`)?.focus({ preventScroll: true }); };
  return h("div", { class: `choose${hot ? " hotter" : ""}${n ? " on" : ""}`, "data-key": key },
    h("div", { class: "name" }, both(ar, en)),
    menu.phone ? h("div", { class: "step", dir: "ltr" },
      h("button", { type: "button", class: "less", "aria-label": `One less, ${en}`, disabled: !n || busy, onclick: () => set(n - 1) }, "−"),
      h("output", { class: "num", "aria-label": en }, String(n)),
      h("button", { type: "button", class: "more", "aria-label": `One more, ${en}`, disabled: busy || count() >= MOST, onclick: () => set(n + 1) }, "+")) : null);
}

function draw() {
  if (!menu) { app.replaceChildren(h("p", { class: "wait2" }, note ? both(...note) : both("لحظة من فضلك", "One moment"))); return; }
  const total = lines().reduce((t, l) => t + l.qty * menu.items.find((i) => i.id === l.id).price, 0);
  app.replaceChildren(...[
    ...mine.map((o) => h("a", { class: "mine", href: `/o/${o.token}` }, both(`تابع طلبك ${o.number}`, `Follow your order ${o.number}`))),
    ...menu.items.map((i) => h("section", { class: "taco" },
      h("header", {}, h("h1", {}, i.ar || i.en, h("span", { lang: "en", dir: "ltr" }, i.ar ? i.en : "")), h("p", { class: "cost num", dir: "ltr" }, h("small", {}, "BHD"), bhd(i.price))),
      (i.options.length ? i.options : [{ id: "", ar: "العدد", en: "How many" }]).map((o) => pick(o.id ? `${i.id}|${o.id}` : i.id, o.ar || o.en, o.en, o.id === "spicy")))),
    note ? h("p", { class: "tell", role: "alert" }, both(...note)) : null,
    menu.phone ? h("button", { type: "button", class: "send", disabled: !total || busy, onclick: order }, both(busy ? "نرسل طلبك" : "اطلب الآن", busy ? "Sending" : "Order now"), total ? h("em", { class: "num", dir: "ltr" }, `BHD ${bhd(total)}`) : null) : null,
    h("p", { class: "how" }, menu.phone ? both("تدفع عند الكشك: نقداً أو بطاقة أو بنفت", "You pay at the stall: cash, card or BenefitPay") : both("اطلب وادفع عند الكشك", "Order and pay at the stall")),
    about(), h("p", { class: "foot", dir: "ltr" }, "Powered by Orbyn"),
  ].filter(Boolean));
}

let again = null;
async function load() {
  clearTimeout(again);
  try { menu = await call("menu"); } catch { if (!menu) { note = ["لا يوجد اتصال. نحاول مرة أخرى.", "No connection. Trying again."]; draw(); note = null; } again = setTimeout(load, 4000); return; }
  if (note?.[1].startsWith("No connection")) note = null;
  draw();
}
async function before() { // orders already on their way from this phone
  const all = await Promise.all(kept.last.map((token) => call("track", { o: token }).then((r) => ({ ...r.order, token }), () => ({})))); // the menu matters more than an error here
  mine = all.filter((o) => ["new", "making", "ready"].includes(o.status));
  if (menu) draw();
}

/* The same QR code for a customer who paid at the stall: the number on the receipt opens that order's page. */
const typed = h("input", { id: "number", type: "text", maxlength: "8", autocomplete: "off", autocapitalize: "characters", enterkeyhint: "go", dir: "ltr", placeholder: "12" });
const go = h("button", { type: "submit" }, both("تابع", "Follow")), missed = h("p", { class: "miss", role: "alert" });
app.before(h("form", { class: "find", onsubmit: async (e) => {
  e.preventDefault();
  if (!typed.value.trim() || go.disabled) return typed.focus();
  go.disabled = true; missed.replaceChildren();
  try {
    const { o } = await call("find", { number: typed.value });
    if (o) { keep(kept = { last: [...kept.last.filter((x) => x !== o), o].slice(-3) }); location.href = `/o/${o}`; return; }
    missed.replaceChildren(...both("لم نجد هذا الرقم بعد. تأكد منه أو جرّب بعد قليل.", "We can't find that number yet. Check it, or try again in a moment."));
  } catch { missed.replaceChildren(...both("لا يوجد اتصال. جرّب مرة أخرى.", "No connection. Try again.")); }
  go.disabled = false;
} }, h("label", { for: "number" }, both("طلبت؟ اكتب رقم طلبك", "Already ordered? Type your number")), typed, go, missed));
draw(); load(); before();
addEventListener("pageshow", (e) => { if (e.persisted) { busy = go.disabled = false; cart = {}; tried = null; load(); before(); } });
