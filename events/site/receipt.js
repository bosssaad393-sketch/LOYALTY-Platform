// The customer's receipt as bytes for the Sunmi's own 58 mm printer: 32 characters, 384 dots across.
// The printer has no Arabic letters, so Arabic is a small picture (art.js).
import { LOGO, SCAN_AR } from "./art.js";
import { qr } from "./qr.js";
import { bhd, METHODS } from "./lib.js";

const W = 32;
const clean = (s) => String(s ?? "").replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2013\u2014]/g, "-").replace(/[^\x20-\x7e]/g, "?");
/** Bahrain time, whatever the device is set to. */
const when = (at) => { const d = new Date(Date.parse(at) + 3 * 3600_000).toISOString(); return `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)} ${d.slice(11, 16)}`; };

export function receipt(o, settings, link) {
  const out = [0x1b, 0x40];
  const raw = (...b) => { for (const x of b) out.push(x); };
  const line = (s = "") => { for (const c of clean(s)) out.push(c.charCodeAt(0)); out.push(10); };
  const centre = (on) => raw(0x1b, 0x61, on ? 1 : 0), bold = (on) => raw(0x1b, 0x45, on ? 1 : 0), size = (n) => raw(0x1d, 0x21, n);
  const pair = (l, r) => { const room = W - r.length - 1; let s = clean(l); while (s.length > room) { line(s.slice(0, room)); s = s.slice(room); } line(s.padEnd(room) + " " + r); };
  const para = (s) => { for (const p of String(s ?? "").split("\n")) { let cur = ""; for (const x of clean(p).replace(/\bVAT /g, "VAT\u0000").split(" ")) { const w = x.replace("\u0000", " "); if (cur && cur.length + 1 + w.length > W) { line(cur); cur = w; } else cur = cur ? `${cur} ${w}` : w; } if (cur) line(cur); } };
  const picture = ([across, down, dots]) => { raw(0x1d, 0x76, 0x30, 0, across & 255, across >> 8, down & 255, down >> 8); for (const c of atob(dots)) out.push(c.charCodeAt(0)); raw(10); };
  const rule = () => line("-".repeat(W));

  const taxed = !!settings.vatNumber;
  centre(true); picture(LOGO);
  if (settings.event && settings.event !== "Al Roshinah") { bold(true); para(settings.event); bold(false); }
  if (settings.header) para(settings.header);
  if (taxed) line(`VAT no. ${settings.vatNumber}`);
  bold(true); line(taxed ? "TAX INVOICE" : "RECEIPT");
  line("ORDER NUMBER"); size(0x33); line(`${o.letter}${o.n}`); size(0); bold(false);
  line(when(o.at)); centre(false); rule();
  for (const l of o.lines) { pair(`${l.qty} x ${l.name}`, bhd(l.qty * l.price)); if (l.optName) line(`    ${l.optName}`); }
  rule(); bold(true); pair("TOTAL", `BHD ${bhd(o.total)}`); bold(false);
  if (taxed) { const pct = `${settings.vatBp / 100}%`; pair(`incl. VAT ${pct}`, `BHD ${bhd(Math.round((o.total * settings.vatBp) / (10000 + settings.vatBp)))}`); }
  pair("Paid by", METHODS[o.method][0]);
  centre(true); raw(10); picture(square(link)); picture(SCAN_AR);
  para("Scan to follow your order. We tell you when it is ready.");
  if (settings.footer) { raw(10); para(settings.footer); }
  raw(10, 0x1b, 0x4d, 1); line("Powered by Orbyn"); raw(0x1b, 0x4d, 0);
  raw(10, 10, 10, 10);
  return Uint8Array.from(out);
}

/** The QR as a picture, 7 dots a square: every printer draws it the same. */
function square(text) {
  const rows = qr(text), k = 7, dots = rows.length * k, across = Math.ceil(dots / 8);
  let s = "";
  for (const r of rows) {
    const b = new Uint8Array(across);
    for (let x = 0; x < dots; x++) if (r[Math.floor(x / k)]) b[x >> 3] |= 128 >> (x % 8);
    s += String.fromCharCode(...b).repeat(k);
  }
  return [across, dots, btoa(s)];
}
