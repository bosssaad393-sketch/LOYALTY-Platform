// The sales, live. Every figure comes from the paid orders themselves; cancelled ones are shown apart.
import { $, bhd, call, clock, h, lineName, METHODS, Refused, signIn, sure, why } from "./lib.js";

const KEY = "orbyn-events-dashboard", app = $("#app");
let token = localStorage.getItem(KEY) ?? "", day = "today", r = null, note = "", open = false;
const dayName = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const STATUS = { making: "Being made", ready: "Ready", done: "Collected", cancelled: "Cancelled" };
const ask = (name, body = {}) => call(name, body, token);
// The event's day turns over at 5 in the morning in Bahrain, as in the database.
const which = () => (day === "all" ? null : day === "today" ? new Date(Date.now() - 2 * 3600_000).toISOString().slice(0, 10) : day);

async function load() {
  if (!token) return out();
  const asked = which();
  try { const x = await ask("report", { day: asked }); if (asked !== which()) return; r = x; note = ""; } catch (e) { if (e instanceof Refused && e.message === "signed_out") return out(); note = "No connection. These figures may be old."; }
  draw();
}
function out() {
  token = ""; localStorage.removeItem(KEY); r = null; open = false;
  app.replaceChildren(signIn("owner", "Sales dashboard", (x) => { token = x.token; localStorage.setItem(KEY, token); load(); }));
}

function bar(label, sub, part, whole, cls = "") {
  const i = h("i"); i.style.width = `${whole ? (100 * part) / whole : 0}%`;
  return h("div", { class: `bar ${cls}` }, h("div", { class: "t" }, h("span", {}, label), h("span", { class: "num" }, sub)), h("div", { class: "b" }, i));
}
const many = (n) => (Number(n) === 1 ? "1 order" : `${n} orders`);
const pct = (a, b) => (Number(b) ? `${Math.round((100 * a) / b)}%` : "0%");
const fig = (label, value, small) => h("div", { class: "card" }, h("dt", {}, label), h("dd", { class: "num" }, value), small ? h("dd", { class: "small" }, small) : null);

function figures() {
  const s = r.sauces, top = Math.max(1, ...r.hours.map((x) => Number(x.fils))), wait = r.waitSeconds == null ? null : Number(r.waitSeconds);
  return [
    h("dl", { class: "figs" },
      fig("Sales, BHD", bhd(r.sales), Number(r.cancelled) ? `Not counted: ${r.cancelled} cancelled, BHD ${bhd(r.cancelledFils)}` : null),
      fig("Orders", String(r.orders), `${r.making} being made, ${r.ready} ready`),
      fig("Items sold", String(r.items)),
      fig("Average wait", wait == null ? "–" : wait < 60 ? `${wait} s` : `${Math.round(wait / 60)} min`, "From paying to ready")),
    h("div", { class: "cols" },
      h("section", { class: "panel" }, h("h2", {}, "What sold"), s.length ? s.map((x) => bar(x.optName ? `${x.name}, ${x.optName}` : x.name, `${x.qty} sold, ${pct(x.qty, r.items)}`, Number(x.qty), Number(r.items), x.opt === "spicy" ? "hotbar" : "")) : h("p", { class: "dim" }, "Nothing sold yet.")),
      h("section", { class: "panel" }, h("h2", {}, "How they paid"), Object.entries(METHODS).map(([k, [en]]) => bar(en, `BHD ${bhd(r.methods[k]?.fils)}, ${many(r.methods[k]?.orders ?? 0)}`, Number(r.methods[k]?.fils ?? 0), Number(r.sales))))),
    r.hours.length ? h("section", { class: "panel" }, h("h2", {}, "Sales by hour"), r.hours.map((x) => bar(`${String(x.hour).padStart(2, "0")}:00`, `BHD ${bhd(x.fils)}, ${many(x.orders)}`, Number(x.fils), top))) : null,
    h("section", { class: "panel" }, h("h2", {}, "Latest orders"),
      r.list.length ? h("div", { class: "scroll" }, h("table", {},
        h("thead", {}, h("tr", {}, ["No.", "Time", "Order", "BHD", "Paid by", "Status", ""].map((x) => h("th", {}, x)))),
        h("tbody", {}, r.list.map((o) => h("tr", { class: o.status === "cancelled" ? "void" : null },
          h("td", { class: "num" }, h("b", {}, o.number)), h("td", { class: "num" }, day === "all" ? `${dayName(o.day)}, ` : "", clock(o.at)), h("td", {}, o.lines.map((l) => `${l.qty} × ${l.optName ?? l.name}`).join(", ")),
          h("td", { class: "num" }, bhd(o.total)), h("td", {}, METHODS[o.method][0]), h("td", {}, STATUS[o.status]),
          h("td", {}, o.status === "cancelled" ? "" : sure("Cancel", "Sure?", async () => { try { await ask("cancel", { id: o.id }); } catch (e) { alert(why(e)); } load(); }))))))) : h("p", { class: "dim" }, "No orders on this day."),
      Number(r.orders) + Number(r.cancelled) ? h("button", { type: "button", onclick: download }, "Download all orders (Excel)") : null),
  ];
}

async function download() {
  let all;
  try { all = (await ask("report", { day: which(), all: true })).list; } catch (e) { alert(why(e)); return; }
  const cell = (v) => `"${String(v).replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`;
  const rows = [["Number", "Day", "Time", "Order", "Total BHD", "Paid by", "Status"], ...all.reverse().map((o) => [o.number, o.day, clock(o.at), o.lines.map((l) => `${l.qty} x ${lineName(l)}`).join("; "), bhd(o.total), METHODS[o.method][0], STATUS[o.status]])];
  const a = h("a", { download: `orbyn-events-${which() ?? "all"}.csv`, href: URL.createObjectURL(new Blob(["\ufeff" + rows.map((x) => x.map(cell).join(",")).join("\r\n")], { type: "text/csv" })) });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

function settings() {
  let s = r.settings;
  const said = h("p", { role: "status" });
  const f = (id, label, value, props = {}) => h("div", { class: "f" }, h("label", { for: id }, label), props.area ? h("textarea", { id, maxlength: "200" }, value ?? "") : h("input", { id, value: value ?? "", autocomplete: "off", ...props }));
  const v = (id) => $(`#${id}`).value.trim(), tell = (t, bad) => { said.textContent = t; said.className = bad ? "bad" : ""; };
  const pinForm = (role, label) => h("form", { class: "f", onsubmit: async (e) => {
    e.preventDefault();
    try { await ask("pin", { role, pin: v(`pin-${role}`) }); $(`#pin-${role}`).value = ""; tell(role === "staff" ? "New Sunmi PIN saved. Every Sunmi must sign in again." : "New dashboard PIN saved. Other phones must sign in again."); } catch (x) { tell(why(x), true); }
  } }, h("label", { for: `pin-${role}` }, label), h("div", { class: "pair" }, h("input", { id: `pin-${role}`, type: "password", inputmode: "numeric", pattern: "[0-9]{6,10}", maxlength: "10", required: true, autocomplete: "new-password" }), h("button", {}, "Change")));
  return h("div", { class: "form" },
    h("form", { class: "form", onsubmit: async (e) => {
      e.preventDefault();
      const items = s.items.map((i) => ({ ...i, en: v(`en-${i.id}`), ar: v(`ar-${i.id}`), price: Math.round(Number(v(`price-${i.id}`).replace(",", ".")) * 1000) }));
      try { s = (await ask("save", { was: s, event: v("event"), items, vatNumber: v("vat"), header: v("header"), footer: v("footer"), phone: $("#phone").checked })).settings; tell("Saved. The Sunmi shows it within a few seconds."); } catch (x) { tell(why(x), true); }
    } },
      s.items.map((i) => h("fieldset", {}, h("legend", {}, i.en), f(`price-${i.id}`, "Price, BHD", bhd(i.price), { inputmode: "decimal", required: true }), h("div", { class: "pair" }, f(`en-${i.id}`, "Name", i.en, { maxlength: "40", required: true }), f(`ar-${i.id}`, "Arabic name", i.ar, { maxlength: "40", dir: "rtl" })))),
      f("event", "Event name", s.event, { maxlength: "40", required: true }),
      f("header", "Receipt: address and phone", s.header, { area: true }), f("footer", "Receipt: last line", s.footer, { area: true }),
      f("vat", "VAT number (empty = the receipt shows no VAT)", s.vatNumber, { inputmode: "numeric", maxlength: "20" }),
      h("label", { class: "tick" }, h("input", { id: "phone", type: "checkbox", checked: s.phone }), h("span", {}, "Customers can order from the QR code", h("small", {}, "Off: the code shows the menu only."))),
      h("button", { class: "main" }, "Save")), said,
    pinForm("staff", "New Sunmi PIN"), pinForm("owner", "New dashboard PIN"),
    h("div", { class: "f" }, h("h3", {}, "Sunmis signed in"), r.devices.length ? h("ul", { class: "list" }, r.devices.map((d) => h("li", { class: "dev" }, h("span", {}, `${d.letter ? `Sunmi ${d.letter}` : "First Sunmi"}, last seen ${clock(d.seen)}`), sure("Sign out", "Sure?", async (b) => { try { await ask("remove", { id: d.id }); b.closest("li").remove(); } catch (x) { tell(why(x), true); } })))) : h("p", { class: "dim" }, "None yet.")));
}

function draw() {
  if (!r) { app.replaceChildren(h("div", { class: "sign" }, h("h1", {}, "Orbyn Events"), h("p", {}, note || "Loading"))); return; }
  const kept = $("#set");
  const pick = h("select", { "aria-label": "Day", onchange: (e) => { day = e.target.value; load(); } }, h("option", { value: "today", selected: day === "today" }, `Today, ${dayName(r.today)}`), r.days.filter((d) => d !== r.today).map((d) => h("option", { value: d, selected: day === d }, dayName(d))), h("option", { value: "all", selected: day === "all" }, "All days"));
  // The settings are left as they are while they are open: somebody may be typing in them.
  const set = open && kept ? kept : h("details", { class: "panel", id: "set", ontoggle: (e) => { open = e.target.open; if (!open) draw(); } }, h("summary", {}, "Price, receipt and PINs"), settings());
  const y = scrollY, had = document.activeElement;
  const top = h("div", { class: "dash", id: "figures" }, h("header", {}, h("div", {}, h("p", { class: "brand" }, "Orbyn Events"), h("h1", {}, r.settings.event)), pick), note ? h("p", { class: "note bad", role: "alert" }, note) : "", ...figures().filter(Boolean));
  if (set === kept) $("#figures").replaceWith(top); // never move an open form: the keyboard would close
  else app.replaceChildren(top, h("div", { class: "dash after" }, set, h("button", { type: "button", class: "quiet", onclick: out }, "Sign out")));
  if (set === kept && had && set.contains(had)) had.focus();
  scrollTo(0, y);
}
load();
setInterval(() => { if (token && !document.hidden && !$("[data-armed]") && document.activeElement?.tagName !== "SELECT") load(); }, 10_000);
document.addEventListener("visibilitychange", () => { if (!document.hidden && token) load(); });
