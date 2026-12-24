// The customer's bill for the Sunmi's own 58 mm printer. It is drawn as one picture, 384 dots across: the printer's own
// letters know no Arabic and lose their thin lines. bill() says what is on it, receipt() draws that.
import { LOGO } from "./art.js";
import { qr } from "./qr.js";
import { bhd, METHODS } from "./lib.js";

const W = 384;
/** Bahrain time, whatever the device is set to. */
const when = (at) => { const d = new Date(Date.parse(at) + 3 * 3600_000).toISOString(); return `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)} ${d.slice(11, 16)}`; };
/** The part of a price that is VAT, to the nearest fils. The price has it inside. */
export const vatIn = (fils, bp) => Math.round((fils * bp) / (10000 + bp));

/** Top to bottom: { logo }, { rule }, { gap }, { qr }, { mid } centred, { big } the total beside its two names, or a line { en, ar }
    with English left and Arabic right, and either v in the middle, or a column of sums at the end (sum; wide = the widest one).
    What must be on it: Bahrain's VAT regulations, articles 52 (D: a copy says so), 53 (a small invoice) and 54 (a credit note).
    o.copy = printed once already; a cancelled order = the credit note for the money that went back. */
export function bill(o, s, link) {
  const taxed = !!s.vatNumber, pct = `${s.vatBp / 100}%`, vat = taxed ? vatIn(o.total, s.vatBp) : 0, [paid, paidAr] = METHODS[o.method];
  const ar = (l) => { const i = s.items.find((x) => x.id === l.id), p = i?.options.find((x) => x.id === l.opt); return [i?.ar, p?.ar].filter(Boolean).join("، "); };
  const back = o.status === "cancelled", no = `${o.day.slice(2).replace(/-/g, "")}-${o.letter}${o.n}`, row = (en, ar, v) => (back ? { en, ar, sum: v, wide: v } : { en, ar, v });
  const [name, ...about] = String(s.header ?? "").split("\n").map((x) => x.trim()).filter(Boolean);
  return [
    { logo: true }, { gap: 14 },
    { en: back ? "CREDIT NOTE" : taxed ? "TAX INVOICE" : "RECEIPT", ar: back ? "إشعار دائن" : taxed ? "فاتورة ضريبية" : "إيصال", size: 27, bold: true }, o.copy ? { en: "Duplicate of original", ar: "نسخة طبق الأصل", size: 21, bold: true } : null, { gap: 6 }, { rule: true }, { gap: 8 },
    s.event && s.event !== "Al Roshinah" ? { mid: s.event, size: 23, bold: true } : null,
    name ? { mid: name, size: 23, bold: true } : null, about.map((x) => ({ mid: x, size: 20 })),
    taxed ? { mid: `VAT No. ${s.vatNumber}`, size: 20, bold: true } : null,
    { gap: 8 }, { rule: true }, { gap: 8 },
    { en: "Order number", ar: "رقم الطلب", size: 22, bold: true }, { mid: `${o.letter}${o.n}`, size: 104, bold: true, tight: true }, { gap: 8 }, { rule: true }, { gap: 8 },
    back ? row("Credit note no.", "رقم الإشعار", o.note) : null, row(back ? "For invoice no." : "Invoice no.", "رقم الفاتورة", no),
    row("Date", "التاريخ", when(back ? o.statusAt : o.at)),
    o.seller ? row("Served by", "البائع", o.seller) : null,
    back ? [{ en: "Customer", ar: "العميل" }, { gap: 40 }] : null, // the name and address are written by hand, when the customer gives them
    { gap: 8 }, { rule: true }, { gap: 8 },
    { en: "Item", ar: "الصنف", sum: "BHD", wide: bhd(o.total), size: 18 }, { gap: 4 },
    o.lines.flatMap((l) => [{ en: l.optName ? `${l.name}, ${l.optName}` : l.name, sum: bhd(l.qty * l.price), size: 23, bold: true }, { en: `${l.qty} × ${bhd(l.price)}`, ar: ar(l) }, { gap: 4 }]),
    { gap: 4 }, { rule: true }, { gap: 8 },
    taxed ? [{ en: "Total excl. VAT", ar: "المجموع بدون الضريبة", sum: bhd(o.total - vat), wide: bhd(o.total) }, { en: `VAT ${pct}`, ar: `ضريبة القيمة المضافة ${pct}`, sum: bhd(vat), wide: bhd(o.total) }, { gap: 8 }] : null,
    { big: `BHD ${bhd(o.total)}`, en: taxed ? "Total incl. VAT" : "Total", ar: taxed ? "المجموع شامل الضريبة" : "المجموع" }, { gap: 8 },
    back ? { en: `Refunded, ${paid}`, ar: `تم رد المبلغ، ${paidAr}`, size: 21, bold: true } : { en: `Paid, ${paid}`, ar: `مدفوعة، ${paidAr}`, size: 21, bold: true }, { gap: 8 }, { rule: true }, { gap: back ? 8 : 16 },
    back ? null : [{ qr: link }, { gap: 12 }, { mid: "امسح الرمز لمتابعة طلبك", size: 23, bold: true }, { mid: "Scan to follow your order", size: 21 }, { gap: 10 }],
    taxed && !back ? [{ mid: `الأسعار تشمل ضريبة القيمة المضافة ${pct}`, size: 19 }, { mid: `All prices include VAT ${pct}`, size: 19 }] : null,
    s.footer ? String(s.footer).split("\n").map((x) => ({ mid: x || " ", size: 20 })) : null,
    { gap: 8 }, { mid: "Powered by Orbyn", size: 17 },
  ].flat(Infinity).filter(Boolean);
}

const ARABIC = /[\u0600-\u06ff]/;
export function draw(rows) {
  const c = document.createElement("canvas"); c.width = W; c.height = 4000;
  const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, W, c.height); x.fillStyle = "#000"; x.textBaseline = "alphabetic";
  let y = 0;
  const font = (t, size, bold) => { const ar = ARABIC.test(t); x.direction = ar ? "rtl" : "ltr"; x.font = ar ? `${bold ? 700 : 500} ${size}px Tajawal, sans-serif` : `${bold ? 700 : 600} ${size}px Hanken, Tajawal, sans-serif`; return x.measureText(t).width; };
  const put = (t, at, align, size, bold) => { font(t, size, bold); x.textAlign = align; x.fillText(ARABIC.test(t) ? `${t}\u200f` : t, at, y); }; // the mark keeps the % on its side where a browser knows no direction
  const dots = ([across, down, b64], left) => { const d = atob(b64); for (let v = 0; v < down; v++) for (let h = 0; h < across * 8; h++) if (d.charCodeAt(v * across + (h >> 3)) & (128 >> (h % 8))) x.fillRect(left + h, y + v, 1, 1); };
  for (const r of rows) {
    if (r.gap) y += r.gap;
    else if (r.rule) { x.fillRect(0, y, W, 2); y += 2; }
    else if (r.logo) { const [across, down] = LOGO, w = across * 8, left = (W - w) >> 1; x.lineWidth = 3; x.strokeRect(left - 22.5, 1.5, w + 45, down + 38); y = 20; dots(LOGO, left); y = down + 41; }
    else if (r.qr) { const q = qr(r.qr), k = Math.min(7, Math.floor(W / (q.length + 2))), left = (W - q.length * k) >> 1; q.forEach((row, v) => row.forEach((on, h) => { if (on) x.fillRect(left + h * k, y + v * k, k, k); })); y += q.length * k; }
    else if (r.mid) {
      const words = r.mid.split(" "), out = [""];
      for (const w of words) { const next = out[out.length - 1] ? `${out[out.length - 1]} ${w}` : w; if (font(next, r.size, r.bold) > W && out[out.length - 1]) out.push(w); else out[out.length - 1] = next; }
      for (const t of out) { y += Math.round(r.size * (r.tight ? 0.86 : 1)); put(t, W / 2, "center", r.size, r.bold); y += Math.round(r.size * (r.tight ? 0.06 : 0.28)); }
    } else if (r.big) {
      let size = 46; while (font(r.big, size, true) > W - 12 - Math.max(font(r.en, 21, true), font(r.ar, 21, true))) size--;
      y += 21; put(r.en, 0, "left", 21, true); y += 26; put(r.ar, 0, "left", 21, true); y -= 4; put(r.big, W, "right", size, true); y += 10;
    } else {
      const size = r.size ?? 20, fit = (t, room, bold, z = size) => { while (z > 12 && font(t, z, bold) > room) z--; return z; }; y += size; // a long name gets smaller letters, never the words beside it
      put(r.en, 0, "left", r.sum ? fit(r.en, W - 10 - font(r.wide ?? r.sum, size, r.bold), r.bold) : size, r.bold);
      if (r.sum) put(r.sum, W, "right", size, r.bold);
      if (r.ar) { const end = r.wide ? W - 14 - font(r.wide, size, r.bold) : W, room = end - 10 - font(r.en, size, r.bold); put(r.ar, end, "right", fit(r.ar, room, r.bold, r.wide ? size - 1 : size), r.bold); }
      if (r.v) put(r.v, W / 2, "center", fit(r.v, W - 16 - 2 * Math.max(font(r.en, size, r.bold), font(r.ar, size, r.bold)), true), true);
      y += Math.round(size * 0.32);
    }
  }
  return { canvas: c, height: y };
}

/** The bytes for the printer: the picture in bands of 240 lines, then paper up to the edge it is torn off at. */
export function receipt(o, settings, link) {
  const { canvas, height } = draw(bill(o, settings, link)), px = canvas.getContext("2d").getImageData(0, 0, W, height).data, across = W / 8, out = [0x1b, 0x40];
  for (let top = 0; top < height; top += 240) {
    const down = Math.min(240, height - top);
    out.push(0x1d, 0x76, 0x30, 0, across, 0, down, 0);
    for (let y = top; y < top + down; y++) for (let b = 0; b < across; b++) { let v = 0; for (let i = 0; i < 8; i++) if (px[(y * W + b * 8 + i) * 4] < 150) v |= 128 >> i; out.push(v); }
  }
  out.push(10, 10, 10, 10);
  return Uint8Array.from(out);
}
