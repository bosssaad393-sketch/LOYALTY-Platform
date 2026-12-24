// The customer's bill: what is on it, and the bytes as the printer reads them. JSQR = path to jsqr when it is not installed here. Invented data.
import { test } from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { bill, receipt, vatIn } from "../site/receipt.js";
import { START } from "../site/start.js";

const LINK = "https://event.orbyn.co/o/AbCdEfGhIjKlMnOp";
const order = { letter: "", n: 27, day: "2026-12-25", at: "2026-12-25T21:30:00.000Z", seller: "Mona", method: "cash", total: 6000, lines: [{ id: "tikka-taco", opt: "spicy", name: "Tikka Taco", optName: "Spicy", qty: 2, price: 2000 }, { id: "tikka-taco", opt: "not-spicy", name: "Tikka Taco", optName: "Not Spicy", qty: 1, price: 2000 }] };
const row = (rows, en) => rows.find((r) => r.en === en), words = (rows) => JSON.stringify(rows);

test("the bill of a seller with a VAT number: a tax invoice, and the sums are right", () => {
  const b = bill(order, START, LINK);
  assert.equal(b.find((r) => r.size === 104).mid, "27", "the order number is the biggest thing on it");
  assert.deepEqual([row(b, "Tikka Taco, Spicy").sum, row(b, "2 × 2.000").ar, row(b, "Tikka Taco, Not Spicy").sum], ["4.000", "تيكا تاكو، حار", "2.000"]);
  assert.deepEqual([row(b, "Total excl. VAT").sum, row(b, "VAT 10%").sum, row(b, "Total incl. VAT").big], ["5.455", "0.545", "BHD 6.000"]);
  assert.deepEqual([row(b, "Date").v, row(b, "Invoice no.").v, row(b, "Served by").v, row(b, "Paid, Cash").ar], ["26/12/2026 00:30", "261225-27", "Mona", "مدفوعة، نقداً"], "Bahrain time; the number belongs to the event's day");
  for (const want of ["فاتورة ضريبية", `VAT No. ${START.vatNumber}`, "CR No. 38264-09", "Block 745, Sanad, Bahrain", "All prices include VAT 10%"]) assert.ok(words(b).includes(want), want);
  assert.equal(b.at(-1).mid, "Powered by Orbyn");
});

test("a second print says that it is a copy; money that went back gets a credit note of its own", () => {
  assert.ok(!row(bill(order, START, LINK), "Duplicate of original") && row(bill({ ...order, copy: true }, START, LINK), "Duplicate of original").ar === "نسخة طبق الأصل");
  const b = bill({ ...order, status: "cancelled", statusAt: "2026-12-25T21:45:00.000Z", note: "CN-4" }, START, LINK);
  assert.deepEqual([row(b, "CREDIT NOTE").ar, row(b, "Credit note no.").sum, row(b, "For invoice no.").sum, row(b, "Date").sum], ["إشعار دائن", "CN-4", "261225-27", "26/12/2026 00:45"]);
  assert.deepEqual([row(b, "VAT 10%").sum, row(b, "Total incl. VAT").big, row(b, "Refunded, Cash").ar], ["0.545", "BHD 6.000", "تم رد المبلغ، نقداً"]);
  assert.ok(row(b, "Customer") && words(b).includes(`VAT No. ${START.vatNumber}`) && !b.some((r) => r.qr) && !/TAX INVOICE|Paid/.test(words(b)));
});

test("no VAT number: a plain receipt that does not say VAT anywhere", () => {
  const b = bill({ ...order, seller: "" }, { ...START, vatNumber: null }, LINK);
  assert.ok(bill(order, { ...START, footer: "Thank you\n\nFollow us" }, LINK).every((r) => r.logo || r.gap || r.rule || r.qr || r.mid || r.big || r.en), "an empty line stays an empty line, not a word");
  assert.ok(!/VAT|ضريب/.test(words(b)));
  assert.ok(row(b, "RECEIPT") && row(b, "Total") && !row(b, "Served by"));
});

test("net and VAT always add up to the price, to the fils", () => {
  assert.deepEqual([2000, 3800, 5000, 1, 0, 11400].map((f) => vatIn(f, 1000)), [182, 345, 455, 0, 0, 1036]);
});

/** Enough of a canvas for shapes: letters are left out. */
function canvas() {
  let px, c = { width: 0, height: 0 };
  const x = { fillStyle: "", measureText: (t) => ({ width: t.length * 9 }), fillText() {}, strokeRect() {},
    fillRect(l, t, w, h) { px ??= new Uint8ClampedArray(c.width * c.height * 4); const v = x.fillStyle === "#000" ? 0 : 255; for (let y = t; y < t + h; y++) px.fill(v, (y * c.width + l) * 4, (y * c.width + l + w) * 4); },
    getImageData: (l, t, w, h) => ({ data: px.slice(0, w * h * 4) }) };
  return Object.assign(c, { getContext: () => x });
}

test("the printer gets whole lines, 384 dots wide, and the code on the paper opens the customer's own page", async () => {
  globalThis.document = { createElement: canvas };
  const b = receipt(order, START, LINK), lines = []; let i = 2;
  assert.deepEqual([...b.slice(0, 2)], [0x1b, 0x40]);
  while (b[i] === 0x1d) { assert.deepEqual([...b.slice(i, i + 6)], [0x1d, 0x76, 0x30, 0, 48, 0]); const down = b[i + 6] + 256 * b[i + 7]; assert.ok(down > 0 && down <= 240); i += 8; for (let y = 0; y < down; y++, i += 48) lines.push(b.slice(i, i + 48)); }
  assert.deepEqual([...b.slice(i)], [10, 10, 10, 10], "nothing after the picture but the paper feed");
  assert.ok(lines.length > 900 && lines.length < 1700 && (b.length * 4) / 3 < 200000, "the app takes 200,000 characters at most");
  const jsQR = (await import(process.env.JSQR ? pathToFileURL(process.env.JSQR).href : "jsqr")).default, px = new Uint8ClampedArray(384 * lines.length * 4).fill(255);
  lines.forEach((l, y) => { for (let x = 0; x < 384; x++) if (l[x >> 3] & (128 >> (x % 8))) px.fill(0, (y * 384 + x) * 4, (y * 384 + x) * 4 + 3); });
  assert.equal((jsQR.default ?? jsQR)(px, 384, lines.length)?.data, LINK);
});
