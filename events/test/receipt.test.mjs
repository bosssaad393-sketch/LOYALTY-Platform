// The receipt, read back the way the printer reads it. JSQR = path to jsqr when it is not installed here. Invented data.
import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { receipt } from "../site/receipt.js";

const LINK = "https://events.orbyn.co/o/AbCdEfGhIjKlMnOp";
const settings = { event: "Al Roshinah", items: [], vatNumber: null, vatBp: 1000, header: "Sanad, Bahrain\n+973 00000000", footer: null };
const order = { letter: "", n: 27, at: "2026-12-25T21:30:00.000Z", method: "cash", total: 11400, lines: [{ name: "Tikka Taco", optName: "Spicy", qty: 2, price: 3800 }, { name: "Tikka Taco", optName: "Not Spicy", qty: 1, price: 3800 }] };

/** Text lines and pictures, in order. */
function read(b) {
  const out = []; let cur = "", i = 0, big = 0;
  while (i < b.length) {
    const c = b[i];
    if (c === 0x1b && b[i + 1] === 0x40) i += 2;
    else if (c === 0x1b && [0x61, 0x45, 0x4d].includes(b[i + 1])) i += 3;
    else if (c === 0x1d && b[i + 1] === 0x21) { big = b[i + 2]; i += 3; }
    else if (c === 0x1d && b[i + 1] === 0x76) { const w = b[i + 4] + 256 * b[i + 5], h = b[i + 6] + 256 * b[i + 7]; out.push({ w, h, dots: b.slice(i + 8, i + 8 + w * h) }); assert.equal(out.at(-1).dots.length, w * h); i += 8 + w * h; }
    else if (c === 10) { out.push(big ? { text: cur, big } : cur); cur = ""; i++; }
    else { assert.ok(c >= 0x20 && c < 0x7f, `stray byte ${c} at ${i}`); cur += String.fromCharCode(c); i++; }
  }
  return out;
}

test("the number is big, the sums are right, nothing is wider than the paper", () => {
  const r = read(receipt(order, settings, LINK)), text = r.filter((x) => typeof x === "string");
  assert.deepEqual(r.find((x) => x.text), { text: "27", big: 0x33 });
  assert.ok(text.includes("2 x Tikka Taco             7.600") && text.includes("1 x Tikka Taco             3.800"));
  assert.ok(text.includes("    Spicy") && text.includes("    Not Spicy"));
  assert.ok(text.includes("TOTAL                 BHD 11.400") && text.includes("Paid by                     Cash"));
  assert.ok(text.includes("26/12/2026 00:30"), "Bahrain time");
  assert.equal(text.filter(Boolean).at(-1), "Powered by Orbyn");
  for (const t of text) assert.ok(t.length <= 32, t);
  for (const p of r.filter((x) => x.w)) assert.ok(p.w <= 48);
});

test("no VAT number, no VAT; with one it is a tax invoice and says 10%", () => {
  assert.ok(!read(receipt(order, settings, LINK)).join("|").includes("VAT"));
  const t = read(receipt(order, { ...settings, vatNumber: "200000000000002" }, LINK));
  for (const want of ["TAX INVOICE", "VAT no. 200000000000002", "incl. VAT 10%          BHD 1.036"]) assert.ok(t.includes(want), want);
});

test("the code on the paper opens the customer's own page", async () => {
  const jsQR = (await import(process.env.JSQR ? pathToFileURL(process.env.JSQR).href : "jsqr")).default, read2 = jsQR.default ?? jsQR;
  const p = read(receipt(order, settings, LINK)).filter((x) => x.w)[1], pad = 30, w = p.w * 8 + pad * 2, h = p.h + pad * 2, px = new Uint8ClampedArray(w * h * 4).fill(255);
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w * 8; x++) if (p.dots[y * p.w + (x >> 3)] & (128 >> (x % 8))) px.fill(0, ((y + pad) * w + x + pad) * 4, ((y + pad) * w + x + pad) * 4 + 3);
  assert.equal(read2(px, w, h)?.data, LINK);
});

test("a picture of it to look at", { skip: !process.env.SHOW }, () => {
  const html = read(receipt(order, settings, LINK)).map((x) => (x.w ? `<svg width="${x.w * 8}" height="${x.h}" style="display:block;margin:auto">${Array.from({ length: x.h }, (_, y) => Array.from({ length: x.w * 8 }, (_, i) => (x.dots[y * x.w + (i >> 3)] & (128 >> (i % 8)) ? `<path d="M${i} ${y}h1v1h-1z"/>` : "")).join("")).join("")}</svg>` : x.text ? `<b>${x.text}</b>` : `<pre>${x || " "}</pre>`)).join("");
  writeFileSync(process.env.SHOW, `<meta charset=utf-8><body style="margin:0;padding:12px 0;width:384px;background:#fff;text-align:center"><style>pre{margin:0;font:20px/24px Consolas,monospace}b{font:700 80px/96px Consolas}</style>${html}`);
});
