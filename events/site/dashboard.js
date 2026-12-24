// Hawa Al Manama's sales, live, in the look of Al Roshinah's own dashboard, with three pages: Overview, Orders, Settings.
// Every figure comes from the paid orders themselves; cancelled ones are shown apart.
import { $, bhd, call, clock, h, lineName, METHODS, Refused, signIn, sure, why } from "./lib.js";

const KEY = "orbyn-events-dashboard", app = $("#app");
let drawn = null, token = localStorage.getItem(KEY) ?? "", view = "overview", day = "today", r = null, note = "", sunmis = null;
const PLACE = "Roshinah Events: Hawa Al Manama";
const PAGES = { overview: "Overview", orders: "Orders", settings: "Settings" }, LATE = 15; // minutes, as on the Sunmi
const date = (d, how) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { ...how, timeZone: "UTC" });
const dayName = (d) => date(d, { weekday: "short", day: "numeric", month: "short" });
const STATUS = { making: "Being made", ready: "Ready", done: "Collected", cancelled: "Cancelled" };
const ask = (name, body = {}) => call(name, body, token);
// The event's day turns over at 5 in the morning in Bahrain, as in the database.
const today = () => new Date(Date.now() - 2 * 3600_000).toISOString().slice(0, 10);
const which = () => (view !== "orders" || day === "today" ? today() : day === "all" ? null : day);
const plural = (n, one, more) => `${n} ${Number(n) === 1 ? one : more}`;

async function load() {
  if (!token) return out();
  const asked = which(), mine = token; // an answer that comes after Lock, or for another day, is not shown any more
  try { const x = await ask("report", { day: asked }); if (mine !== token || asked !== which()) return; news(r, x); r = { ...x, asked, fresh: true }; note = ""; }
  catch (e) { if (mine !== token) return; if (e instanceof Refused && e.message === "signed_out") return out(); note = "No connection. These figures may be old."; }
  if (!$("[data-armed]")) draw();
}
/** A new paid order since the last refresh is announced for a few seconds, whichever page is open. */
function news(before, now) {
  if (!before || before.asked !== which() || !before.fresh) return;
  const known = new Set(before.list.map((o) => o.id)), fresh = now.list.filter((o) => !known.has(o.id) && o.status !== "cancelled").slice(0, 3);
  fresh.reverse().forEach((o, i) => setTimeout(() => {
    const t = h("div", { class: "toast", role: "status" }, h("b", { class: "num" }, `New order ${o.number}`), h("span", { class: "num" }, `BHD ${bhd(o.total)}`), h("small", {}, o.lines.map((l) => `${l.qty} × ${lineName(l)}`).join(", ")));
    document.body.append(t); setTimeout(() => t.remove(), 6000);
  }, i * 600));
}
function out() {
  token = ""; localStorage.removeItem(KEY); r = null; view = "overview"; day = "today";
  app.replaceChildren(signIn("owner", "Dashboard", (x) => { token = x.token; localStorage.setItem(KEY, token); load(); }));
  $("#pin").focus();
}

// ---- the pieces --------------------------------------------------------------------------------------------------------

const panel = (title, ...kids) => h("section", { class: "panel" }, h("h2", {}, title), ...kids);
const fig = (label, value, small, cls, count) => h("div", { class: cls }, h("dt", {}, label), h("dd", {}, h("b", { class: "num", ...(count ? { "data-count": String(count.n), "data-key": label, "data-money": count.money ? "1" : "" } : {}) }, value), small ? h("small", {}, small) : null));
/** Figures that change count up (or down) to their new value; the first time they count up from nothing. Plain for people who ask for less motion. */
const shown = new Map();
function animate() {
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  for (const el of document.querySelectorAll("[data-count]")) {
    const to = Number(el.dataset.count), key = `${view}|${el.dataset.key}`, from = shown.get(key) ?? 0, money = el.dataset.money === "1", text = (v) => (money ? `BHD ${bhd(Math.round(v))}` : String(Math.round(v)));
    shown.set(key, to);
    if (calm || from === to || Number.isNaN(to)) { el.textContent = text(to); continue; }
    const t0 = performance.now(), ms = 800;
    const step = (t) => { const k = Math.min(1, (t - t0) / ms), e = 1 - (1 - k) ** 3; el.textContent = text(from + (to - from) * e); if (k < 1 && el.isConnected) requestAnimationFrame(step); else el.textContent = text(to); };
    el.textContent = text(from); requestAnimationFrame(step);
  }
}
const head = (small, title, text) => h("header", { class: "band" }, h("p", { class: "eyebrow" }, small), h("h1", {}, title), h("p", {}, text));
/** Columns of BHD. cols: [{ label, title, fils, on }] */
function chart(cols) {
  const most = Math.max(0, ...cols.map((c) => c.fils));
  if (!most) return h("p", { class: "dim" }, "Nothing sold yet. The first sale will show up here.");
  const unit = 10 ** Math.floor(Math.log10(most)), top = [1, 1.2, 1.6, 2, 2.4, 3, 4, 5, 6, 8, 10].map((x) => x * unit).find((x) => x >= most); // each has a clean half
  const label = (f) => (top >= 10_000 ? String(Math.round(f / 1000)) : (f / 1000).toFixed(top >= 1000 ? 1 : 3));
  const line = (part) => { const g = h("div", { class: "g" }, h("span", { class: "num" }, part ? label(top * part) : "0")); g.style.bottom = `${part * 100}%`; return g; };
  const bar = (c) => { const i = h("i"); i.style.height = `${(100 * c.fils) / top}%`; return h("div", { class: c.on ? "on" : null, title: c.title }, i); };
  return [h("div", { class: "chart", role: "img", "aria-label": cols.map((c) => c.title).join("; ") }, line(0), line(0.5), line(1), h("div", { class: "bars" }, cols.map(bar))),
    h("div", { class: "under num", "aria-hidden": "true" }, cols.map((c) => h("span", { class: c.on ? "on" : null }, c.label)))];
}
const minutesSince = (at) => Math.max(0, Math.floor((Date.parse(r.now) - Date.parse(at)) / 60_000));
const span = (min) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60}`);
const wait = () => (r.waitSeconds == null ? "None yet" : r.waitSeconds < 60 ? `${r.waitSeconds} s` : `${Math.round(r.waitSeconds / 60)} min`);
const hoursChart = () => { const peak = Math.max(0, ...r.hours.map((x) => Number(x.fils))); return chart(r.hours.map((x) => ({ label: String(x.hour).padStart(2, "0"), title: `${x.hour}:00: BHD ${bhd(x.fils)}, ${plural(x.orders, "order", "orders")}`, fils: Number(x.fils), on: Number(x.fils) === peak }))); };
const sold = (title) => { const most = Math.max(1, ...r.sauces.map((x) => Number(x.qty))); return panel(title, r.sauces.length ? h("ol", { class: "list" }, r.sauces.map((x, i) => h("li", {}, h("span", { class: "rank" }, String(i + 1)), h("span", { class: "what" }, x.optName ? `${x.name}, ${x.optName}` : x.name, h("small", { class: "num" }, `BHD ${bhd(x.fils)}`), h("i", { class: "share", style: `width:${Math.max(4, Math.round((100 * Number(x.qty)) / most))}%` })), h("span", { class: "n num" }, `× ${x.qty}`)))) : h("p", { class: "dim" }, "Nothing sold yet. The first sale will show up here.")); };
/** How the money came in: one bar split three ways, each with its own share. */
const mix = () => {
  const rows = Object.entries(METHODS).map(([k, [en]]) => ({ k, en, fils: Number(r.methods[k]?.fils ?? 0), n: Number(r.methods[k]?.orders ?? 0) })), all = rows.reduce((t, x) => t + x.fils, 0);
  if (!all) return h("p", { class: "dim" }, "Nothing sold yet. The first sale will show up here.");
  return [h("div", { class: "mixbar", role: "img", "aria-label": rows.map((x) => `${x.en} ${Math.round((100 * x.fils) / all)} percent`).join(", ") }, rows.filter((x) => x.fils).map((x) => { const i = h("i", { class: `m-${x.k}` }); i.style.width = `${(100 * x.fils) / all}%`; return i; })),
    h("ul", { class: "list mix" }, rows.map((x) => h("li", {}, h("span", { class: `dot m-${x.k}` }), h("span", { class: "what" }, x.en, h("small", {}, plural(x.n, "order", "orders"))), h("span", { class: "n num" }, `${Math.round((100 * x.fils) / all)}%`, h("small", { class: "num" }, `BHD ${bhd(x.fils)}`)))))];
};
const whoSold = () => panel("Who sold", r.sellers.length ? h("ul", { class: "list" }, r.sellers.map((x) => h("li", {}, h("span", { class: "what" }, x.name || "No name", h("small", {}, plural(x.orders, "order", "orders"))), h("span", { class: "n num" }, `BHD ${bhd(x.fils)}`)))) : h("p", { class: "dim" }, "Nothing sold yet. The first sale will show up here."));

// ---- the pages ---------------------------------------------------------------------------------------------------------

function overview() {
  const making = r.open.filter((o) => o.status === "making"), ready = r.open.length - making.length, longest = making.length ? minutesSince(making[0].at) : null;
  const hour = (new Date(r.now).getUTCHours() + 3) % 24, days = Array.from({ length: 14 }, (_, i) => new Date(Date.parse(r.today) - (13 - i) * 86_400_000).toISOString().slice(0, 10));
  const of = Object.fromEntries(r.daily.map((d) => [d.day, d])), daysWithSales = days.filter((d) => Number(of[d]?.fils ?? 0) > 0).length; // one day alone makes one lonely bar: the hours of today say more
  const sales = Number(r.sales), avg = r.orders ? Math.round(sales / Number(r.orders)) : 0, peak = [...r.hours].sort((x, y) => Number(y.fils) - Number(x.fils))[0];
  const eventFils = r.daily.reduce((t, d) => t + Number(d.fils), 0), eventOrders = r.daily.reduce((t, d) => t + Number(d.orders), 0);
  return [
    head(PLACE, "Overview", `${hour < 5 || hour >= 17 ? "Good evening" : hour < 12 ? "Good morning" : "Good afternoon"}. It is ${date(r.today, { weekday: "long", day: "numeric", month: "long" })}, and this is how the evening is going, live.`),
    h("section", { class: "strip now" }, h("header", {}, h("h2", {}, "Right now"), h("small", {}, "Refreshes by itself every 10 seconds")),
      h("dl", { class: "figs four-eq" }, fig("Being made", String(making.length), null, null, { n: making.length }), fig("Ready to collect", String(ready), null, null, { n: ready }), fig("Longest wait", longest == null ? "None" : span(longest), null, longest >= LATE ? "late" : null), fig("Average wait", wait(), "Paid to ready"))),
    h("section", { class: "strip hero" }, h("dl", { class: "figs four" },
      fig("Sales today", `BHD ${bhd(r.sales)}`, Number(r.cancelled) ? `${plural(r.cancelled, "cancelled order", "cancelled orders")}, BHD ${bhd(r.cancelledFils)}, not counted` : "All paid orders: cash, card and BenefitPay", "big", { n: sales, money: true }),
      fig("Orders today", String(r.orders), null, null, { n: Number(r.orders) }), fig("Items sold", String(r.items), null, null, { n: Number(r.items) }), fig("Average order", avg ? `BHD ${bhd(avg)}` : "None yet", peak && Number(peak.fils) ? `Busiest hour ${String(peak.hour).padStart(2, "0")}:00` : null))),
    h("div", { class: "cols" }, panel("Sales by hour today, BHD", hoursChart()), panel("How they paid", mix())),
    h("div", { class: "cols even" }, sold("Best sellers today"), whoSold()),
    daysWithSales > 1 ? panel(`Sales per day, the event so far: BHD ${bhd(eventFils)}, ${plural(eventOrders, "order", "orders")}`, chart(days.map((d) => ({ label: date(d, { weekday: "narrow" }), title: `${dayName(d)}: BHD ${bhd(of[d]?.fils)}, ${plural(of[d]?.orders ?? 0, "order", "orders")}`, fils: Number(of[d]?.fils ?? 0), on: d === r.today })))) : null,
  ];
}

function orders() {
  const pick = h("select", { "aria-label": "Day", onchange: (e) => { day = e.target.value; draw(); load(); } }, h("option", { value: "today", selected: day === "today" }, `Today, ${dayName(r.today)}`), r.days.filter((d) => d !== r.today).map((d) => h("option", { value: d, selected: day === d }, dayName(d))), h("option", { value: "all", selected: day === "all" }, "The whole event"));
  const card = (o) => {
    const min = minutesSince(o.at), making = o.status === "making";
    return h("li", { class: making ? (min >= LATE ? "late" : null) : "calm" },
      h("div", { class: "head" }, h("b", { class: "no num" }, o.number), h("span", { class: "state num" }, making ? `Waiting ${span(min)}` : "Ready to collect")),
      h("p", { class: "meta num" }, h("span", {}, STATUS[o.status]), h("span", {}, `Paid ${clock(o.at)}`)),
      h("p", {}, o.lines.flatMap((l, i) => [i ? h("br") : null, `${l.qty} × ${lineName(l)}`])),
      h("p", { class: "tot num" }, h("span", {}, METHODS[o.method][0]), h("b", {}, `BHD ${bhd(o.total)}`)));
  };
  return [
    head(PLACE, "Orders", "What is cooking, what has sold and how people paid."),
    h("div", { class: "pickday" }, pick, h("button", { type: "button", onclick: download }, "Download (Excel)")),
    day === "today" ? [h("div", { class: "sechead" }, h("h2", {}, "Open orders"), h("p", {}, "Refreshes by itself every 10 seconds")), r.open.length ? h("ul", { class: "live" }, r.open.map(card)) : h("p", { class: "note" }, "Nothing is waiting at the moment.")] : null,
    h("section", { class: "strip" }, h("dl", { class: "figs four" }, fig("Sales", `BHD ${bhd(r.sales)}`, Number(r.cancelled) ? `${plural(r.cancelled, "cancelled order", "cancelled orders")}, BHD ${bhd(r.cancelledFils)}, not counted` : null, "big"), fig("Orders", String(r.orders)), fig("Items sold", String(r.items)), fig("Average wait", wait(), "Paid to ready"))),
    h("div", { class: "cols" },
      panel("Sales by hour, BHD", hoursChart()),
      panel("How they paid", mix())),
    h("div", { class: "cols even" }, sold("What sold"), whoSold()),
    panel(r.list.length < 40 ? "All orders" : "The latest 40 orders", h("p", { class: "dim" }, "Giving money back? Cancel the order on the Sunmi, so it prints the credit note the tax rules require. Cancelling here prints nothing."), r.list.length ? h("ul", { class: "list" }, r.list.map((o) => h("li", { class: o.status === "cancelled" ? "void" : null, "data-id": o.id },
      h("span", { class: "what num" }, `${o.number}: ${o.lines.map((l) => `${l.qty} × ${lineName(l)}`).join(", ")}`, h("small", {}, `${day === "all" ? `${dayName(o.day)}, ` : ""}${clock(o.at)}, ${METHODS[o.method][0]}, ${STATUS[o.status]}${o.note ? ` (${o.note})` : ""}${o.seller ? `, ${o.seller}` : ""}`)),
      h("span", { class: "side2" }, h("span", { class: "n num" }, bhd(o.total)), o.status === "cancelled" ? null : [" ", sure("Cancel", "Sure?", async () => { try { await ask("cancel", { id: o.id }); } catch (e) { alert(why(e)); } load(); })])))) : h("p", { class: "dim" }, "No orders on this day yet.")),
  ];
}

async function download() {
  const asked = which(); let all;
  try { all = (await ask("report", { day: asked, all: true })).list; } catch (e) { alert(why(e)); return; }
  const cell = (v) => `"${String(v).replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`;
  const rows = [["Number", "Day", "Time", "Order", "Sold BHD", "Refunded BHD", "Paid by", "Status", "Sold by", "Credit note"], ...all.reverse().map((o) => [o.number, o.day, clock(o.at), o.lines.map((l) => `${l.qty} x ${lineName(l)}`).join("; "), ...(o.status === "cancelled" ? ["0.000", bhd(o.total)] : [bhd(o.total), "0.000"]), METHODS[o.method][0], STATUS[o.status], o.seller, o.note ?? ""])]; // the first column adds up to the sales on the page
  const a = h("a", { download: `orbyn-events-${asked ?? "all"}.csv`, href: URL.createObjectURL(new Blob(["\ufeff" + rows.map((x) => x.map(cell).join(",")).join("\r\n")], { type: "text/csv" })) });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

function settings() {
  let s = r.settings;
  const said = h("p", { role: "status", hidden: true });
  const f = (id, label, value, props = {}) => h("div", { class: "f" }, h("label", { for: id }, label), props.area ? h("textarea", { id, maxlength: "200", rows: props.rows }, value ?? "") : h("input", { id, value: value ?? "", autocomplete: "off", ...props }));
  const v = (id) => $(`#${id}`).value.trim(), tell = (t, bad) => { said.textContent = t; said.className = `note${bad ? " bad" : ""}`; said.hidden = false; said.scrollIntoView({ block: "nearest" }); };
  const pinForm = h("form", { class: "f", onsubmit: async (e) => {
    e.preventDefault();
    try { await ask("pin", { pin: v("pin") }); $("#pin").value = ""; tell("New dashboard PIN saved. Other phones must sign in again."); } catch (x) { tell(why(x), true); }
  } }, h("label", { for: "pin" }, "New PIN, 6 to 10 numbers"), h("div", { class: "pair" }, h("input", { id: "pin", type: "password", inputmode: "numeric", pattern: "[0-9]{6,10}", maxlength: "10", required: true, autocomplete: "new-password" }), h("button", {}, "Change")));
  const person = async (name, pin) => { try { sellers.replaceChildren(...rows((await ask("person", { name, pin })).people)); tell(pin ? `Saved. ${name} signs in on the Sunmi with that PIN.` : `${name} cannot sign in any more.`); load(); return true; } catch (x) { tell(why(x), true); return false; } };
  const rows = (names) => names.map((n) => h("li", {}, h("span", { class: "what" }, n), sure("Remove", "Sure?", () => person(n, null)))), sellers = h("ul", { class: "list" }, rows(r.people));
  const on = (at) => dayName(new Date(Date.parse(at) + 3 * 3600_000).toISOString().slice(0, 10));
  sunmis = () => (!r.devices.length ? h("p", { class: "dim", id: "sunmis" }, "None yet.") : h("ul", { class: "list", id: "sunmis" }, r.devices.map((d) => h("li", {}, h("span", { class: "what" }, d.letter ? `Sunmi ${d.letter}` : "First Sunmi", h("small", {}, `${d.name ? `${d.name}, last` : "Last"} seen ${on(d.seen)}, ${clock(d.seen)}`)), sure("Sign out", "Sure?", async (b) => { try { await ask("remove", { id: d.id }); b.closest("li").remove(); } catch (x) { tell(why(x), true); } })))));
  return [said, panel("Price and bill", h("form", { class: "form", onsubmit: async (e) => {
      e.preventDefault();
      const items = s.items.map((i) => ({ ...i, en: v(`en-${i.id}`), ar: v(`ar-${i.id}`), price: Math.round(Number(v(`price-${i.id}`).replace(",", ".")) * 1000) }));
      try { s = (await ask("save", { was: s, event: v("event"), items, vatNumber: v("vat"), header: v("header"), footer: v("footer"), phone: $("#phone").checked })).settings; tell("Saved. The Sunmi shows it within a few seconds."); } catch (x) { tell(why(x), true); }
    } },
      s.items.map((i) => h("fieldset", {}, h("legend", {}, i.en), f(`price-${i.id}`, "Price, BHD", bhd(i.price), { inputmode: "decimal", required: true }), h("div", { class: "pair" }, f(`en-${i.id}`, "Name", i.en, { maxlength: "40", required: true }), f(`ar-${i.id}`, "Arabic name", i.ar, { maxlength: "40", dir: "rtl" })))),
      f("event", "Event name", s.event, { maxlength: "40", required: true }),
      f("header", "Bill: company name, then its details", s.header, { area: true, rows: "6" }), f("footer", "Bill: last line", s.footer, { area: true }),
      f("vat", "VAT number (empty = the bill shows no VAT)", s.vatNumber, { inputmode: "numeric", maxlength: "20" }),
      h("label", { class: "tick" }, h("input", { id: "phone", type: "checkbox", checked: s.phone }), h("span", {}, "Customers can order from the QR code", h("small", {}, "Off: the QR code only shows the menu."))),
      h("button", { class: "main" }, "Save"))),
    panel("Who can sell", sellers, h("form", { class: "form", onsubmit: async (e) => { e.preventDefault(); if (await person(v("person"), v("person-pin"))) e.target.reset(); } },
      h("div", { class: "pair" }, f("person", "Name", "", { maxlength: "30", required: true }), f("person-pin", "PIN, 4 to 10 numbers", "", { inputmode: "numeric", pattern: "[0-9]{4,10}", maxlength: "10", required: true })),
      h("p", { class: "dim" }, "Add someone new, or give a name that is already here a new PIN."), h("button", {}, "Save"))),
    panel("Dashboard PIN", h("div", { class: "form" }, pinForm)),
    panel("Sunmis signed in", sunmis())];
}

// ---- the screen --------------------------------------------------------------------------------------------------------

function draw() {
  if (!r) { app.replaceChildren(h("div", { class: "sign" }, h("p", { class: "by" }, note || "Loading"))); return; }
  // The settings are left as they are once open: somebody may be typing in them. Only the list of Sunmis goes on.
  if (view === "settings" && $("#event")) { $("#sunmis").replaceWith(sunmis()); return; }
  const y = $(".page")?.dataset.view === view ? scrollY : 0;
  const enter = drawn !== view; drawn = view; // the page only moves in when it is opened, not at every refresh
  // Settings always open with what is saved now, never with an older answer.
  const nav = Object.entries(PAGES).map(([id, label]) => h("button", { type: "button", "aria-current": view === id ? "page" : null, onclick: () => { view = id; if (id === "settings") { r.fresh = false; $(".page").remove(); } draw(); load(); } }, label));
  // A new order moves the list: the row in the middle of the screen stays where it is, so nobody cancels the one beside it.
  const at = (e) => e?.closest("[data-id]"), row = at(document.elementFromPoint(innerWidth / 2, innerHeight / 2)), top = row?.getBoundingClientRect().top, had = document.activeElement?.closest("#app button");
  app.replaceChildren(h("div", { class: "shell" },
    h("aside", { class: "side" }, h("img", { class: "mark", src: "/wordmark.png", alt: "Al Roshinah" }), h("nav", {}, nav), h("p", { class: "who" }, "Roshinah Events", h("br"), "Hawa Al Manama", h("br"), "Powered by orbyn.co"), h("button", { type: "button", class: "lock", onclick: out }, "Lock")),
    h("main", { class: enter ? "page enter" : "page", "data-view": view }, note ? h("p", { class: "note bad", role: "alert" }, note) : null,
      // Figures of another day are never shown under this page's title.
      r.asked !== which() || (view === "settings" && !r.fresh) ? h("p", { class: "note" }, "Loading") : view === "orders" ? orders() : view === "settings" ? [head(PLACE, "Settings", "Prices, the bill, who can sell, and the Sunmis."), settings()] : overview())));
  scrollTo(0, y);
  animate();
  const same = row && $(`[data-id="${row.dataset.id}"]`);
  if (same) scrollBy(0, same.getBoundingClientRect().top - top);
  if (had) [...app.querySelectorAll("button")].find((b) => b.textContent === had.textContent && at(b)?.dataset.id === at(had)?.dataset.id)?.focus({ preventScroll: true });
}
if (token) draw();
load();
let held = 0; // the day list keeps the focus after it is closed: it holds the figures back twice at most
setInterval(() => { if (!token || document.hidden || $("[data-armed]") || (document.activeElement?.tagName === "SELECT" && held++ < 2)) return; held = 0; load(); }, 10_000);
document.addEventListener("visibilitychange", () => { if (!document.hidden && token) load(); });
