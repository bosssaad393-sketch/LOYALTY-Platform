// Small things every page uses.
export const $ = (s, el = document) => el.querySelector(s);
export const bhd = (fils) => (Number(fils || 0) / 1000).toFixed(3);
export const METHODS = { cash: ["Cash", "نقداً"], card: ["Card", "بطاقة"], benefit: ["BenefitPay", "بنفت"] };
export const clock = (at) => new Date(at).toLocaleTimeString("en-GB", { timeZone: "Asia/Bahrain", hour: "2-digit", minute: "2-digit" });
export const lineName = (l) => (l.optName ? `${l.name}, ${l.optName}` : l.name);

/** An element: h("p", { class: "x", onclick }, "text", child). Text is always text, never HTML. */
export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...kids.flat(Infinity).filter((x) => x != null && x !== false));
  return el;
}

/** Two taps for anything that cannot be taken back. */
export function sure(label, again, run, cls = "quiet") {
  const b = h("button", { type: "button", class: cls }, label);
  let armed = null;
  const off = () => { clearTimeout(armed); armed = null; b.textContent = label; b.removeAttribute("data-armed"); document.removeEventListener("pointerdown", away, true); };
  const away = (e) => { if (!b.contains(e.target)) off(); }; // touching anything else means no
  b.addEventListener("click", () => {
    if (armed) { off(); run(b); return; }
    b.textContent = again; b.setAttribute("data-armed", ""); // the page is not redrawn while a button waits for its second tap
    armed = setTimeout(off, 4000); document.addEventListener("pointerdown", away, true);
  });
  return b;
}

export class Refused extends Error { constructor(status, why) { super(why); this.status = status; } }
/** crypto.randomUUID, also on a device whose browser is too old to have it. */
export const uuid = () => crypto.randomUUID?.() ?? "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (+c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (+c / 4)))).toString(16));
/** Throws Refused when the server says no, and any other error when it cannot be reached. */
export async function call(name, body = {}, token = "") {
  // Weak Wi-Fi can leave a request hanging for ever: after 12 seconds it counts as no connection.
  let late;
  const ask = async () => { const r = await fetch(`/api/${name}`, { method: "POST", headers: { "content-type": "application/json", "x-events-token": token }, body: JSON.stringify(body) }); return [r, await r.json().catch(() => null)]; };
  const [r, data] = await Promise.race([ask(), new Promise((_, no) => { late = setTimeout(() => no(new Error("late")), 12000); })]).finally(() => clearTimeout(late));
  if (!r.ok || !data) throw r.status >= 400 && r.status < 500 && data ? new Refused(r.status, data.error) : new Error("server");
  return data;
}
export const SAYS = {
  wrong_pin: "That PIN is not right.", wait: "Too many wrong tries. Wait 15 minutes.", not_set_up: "The PINs are not set yet. Open the set-up link first.",
  used: "This link was used already, or it is not complete.", same_pin: "Choose two different PINs.", pin: "A PIN is 6 to 10 numbers.",
  price: "Check the price.", changed: "Not saved: somebody changed this on another phone. Close this part, open it again and check.", name: "Every item needs an English name.", event: "Give the event a name.", vat_number: "A VAT number is numbers only, 9 to 15 of them.",
};
export const why = (e) => (e instanceof Refused ? SAYS[e.message] ?? "That did not work. Try again." : "No connection. Try again.");

/** The PIN page, for the Sunmi and for the dashboard. */
export function signIn(role, title, done) {
  const input = h("input", { type: "password", inputmode: "numeric", autocomplete: "off", maxlength: "10", required: true, id: "pin" });
  const note = h("p", { class: "bad", role: "alert" }), go = h("button", { class: "main" }, "Sign in");
  return h("form", { class: "sign", onsubmit: async (e) => {
    e.preventDefault(); go.disabled = true; note.textContent = "";
    try { done(await call("login", { role, pin: input.value.trim() })); } catch (x) { note.textContent = why(x); input.value = ""; input.focus(); }
    go.disabled = false;
  } }, h("p", { class: "brand" }, "Orbyn Events"), h("h1", {}, title), h("label", { for: "pin" }, "PIN"), input, go, note);
}

/** The square code, drawn as one picture so it stays sharp at any size. */
export function codeSvg(rows) {
  const n = rows.length, ns = "http://www.w3.org/2000/svg", svg = document.createElementNS(ns, "svg"), path = document.createElementNS(ns, "path");
  svg.setAttribute("viewBox", `-4 -4 ${n + 8} ${n + 8}`); svg.setAttribute("role", "img"); svg.setAttribute("aria-label", "QR code to follow this order");
  path.setAttribute("d", rows.flatMap((r, y) => r.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : ""))).join(""));
  svg.append(path);
  return svg;
}
