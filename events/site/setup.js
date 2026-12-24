// Opened once, from the one-time link: the owner chooses the two PINs. The code sits after the #, so it is never in a web log.
import { $, call, h, why } from "./lib.js";

const app = $("#app"), note = h("p", { class: "bad", role: "alert" }), go = h("button", { class: "main" }, "Save the PINs");
const pin = (id, label, hint) => h("div", {}, h("label", { for: id }, label), h("input", { id, type: "text", inputmode: "numeric", pattern: "[0-9]{6,10}", minlength: "6", maxlength: "10", autocomplete: "off", required: true }), h("p", { class: "dim" }, hint));

app.append(h("form", { class: "sign", onsubmit: async (e) => {
  e.preventDefault(); go.disabled = true; note.textContent = "";
  try {
    await call("setup", { code: location.hash.slice(1), owner: $("#owner").value.trim(), staff: $("#staff").value.trim() });
    history.replaceState(null, "", "/setup");
    app.replaceChildren(h("div", { class: "sign" }, h("h1", {}, "The PINs are set"), h("p", {}, "This link does not work any more."), h("p", {}, h("a", { href: "/dashboard" }, "Open the dashboard"))));
  } catch (x) { note.textContent = why(x); go.disabled = false; }
} }, h("img", { class: "mark", src: "/wordmark.png", alt: "Al Roshinah" }), h("h1", {}, "Choose two PINs"), pin("owner", "Dashboard PIN", "For you and the people who may see the sales. 6 to 10 numbers."), pin("staff", "Sunmi PIN", "For whoever sells at the stall. A different one."), go, note));
