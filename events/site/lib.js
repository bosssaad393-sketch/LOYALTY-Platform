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
  used: "This link was used already, or it is not complete.", same_pin: "That PIN is taken. Choose another one.", pin: "The dashboard PIN is 6 to 10 numbers.", staff_pin: "A PIN is 4 to 10 numbers.", person: "Write the person's name.", people: "20 people is the most. Remove somebody first.",
  price: "Check the price.", changed: "Not saved: somebody changed this on another phone. Tap Settings again and check.", name: "Every item needs an English name.", event: "Give the event a name.", vat_number: "A VAT number is numbers only, 9 to 15 of them.",
};
export const why = (e) => (e instanceof Refused ? SAYS[e.message] ?? "That did not work. Try again." : "No connection. Try again.");

/** The PIN page, for the Sunmi and for the dashboard: the restaurant's own number pad. A keyboard works too. token = this Sunmi's sign-in, when only the person changes. */
export function signIn(role, title, done, token = "") {
  const input = h("input", { type: "password", inputmode: "none", autocomplete: "off", maxlength: "10", required: true, id: "pin", "aria-label": "PIN" });
  const note = h("p", { class: "bad", role: "alert" }), go = h("button", { class: "main" }, "Enter");
  const key = (label, run, cls) => h("button", { type: "button", class: cls, onclick: () => { run(); note.textContent = ""; } }, label);
  const digit = (d) => key(d, () => { if (input.value.length < 10) input.value += d; });
  // On a laptop, Enter would press the number that was clicked last once more.
  return h("form", { class: "sign", onkeydown: (e) => { if (e.key === "Enter" && e.target !== go) { e.preventDefault(); go.click(); } }, onsubmit: async (e) => {
    e.preventDefault(); go.disabled = true; note.textContent = "";
    try { done(await call("login", { role, pin: input.value.trim() }, token)); } catch (x) { note.textContent = why(x) + (role === "staff" && x.message === "wait" ? " Or save your PIN again on the dashboard: that opens it at once." : ""); input.value = ""; }
    go.disabled = false;
  } }, h("img", { class: "mark", src: "/wordmark.png", alt: "Al Roshinah" }), h("h1", {}, title), input, note,
    h("div", { class: "keys" }, [..."123456789"].map(digit), key("Clear", () => { input.value = ""; }, "word"), digit("0"), h("button", { type: "button", "aria-label": "Delete the last number", onclick: () => { input.value = input.value.slice(0, -1); } }, "⌫"), go),
    role === "owner" ? h("p", { class: "by" }, "Powered by orbyn.co") : null);
}
/** The dish's own photo; without one there is simply no picture. */
export const photo = (id, cls) => h("img", { class: cls, src: `/dish/${id}.webp`, alt: "", onerror: (e) => e.target.remove() });
/** A line drawing, 24 by 24. */
export function icon(d) {
  const ns = "http://www.w3.org/2000/svg", svg = document.createElementNS(ns, "svg"), path = document.createElementNS(ns, "path");
  svg.setAttribute("viewBox", "0 0 24 24"); svg.setAttribute("aria-hidden", "true"); path.setAttribute("d", d); svg.append(path);
  return svg;
}

/** The square code, drawn as one picture so it stays sharp at any size. */
export function codeSvg(rows) {
  const n = rows.length, ns = "http://www.w3.org/2000/svg", svg = document.createElementNS(ns, "svg"), path = document.createElementNS(ns, "path");
  svg.setAttribute("viewBox", `-4 -4 ${n + 8} ${n + 8}`); svg.setAttribute("role", "img"); svg.setAttribute("aria-label", "QR code to follow this order");
  path.setAttribute("d", rows.flatMap((r, y) => r.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : ""))).join(""));
  svg.append(path);
  return svg;
}
