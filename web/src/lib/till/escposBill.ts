// The bill as ESC/POS bytes for a 58 mm receipt printer (the Sunmi V2s's built-in one: 32 characters across).
// Same figures as the printed page (receiptData): VAT, discounts, total. English only on paper: a basic printer has no
// Arabic code page, so dish names print in English (the menu already has them).

const ESC = 0x1b, GS = 0x1d, LF = 0x0a;
const clean = (s: string) => String(s ?? "").replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2013\u2014]/g, "-").replace(/\u00d7/g, "x").replace(/[^\x20-\x7e]/g, "?");
const bhd = (fils: number) => `BHD ${(Number(fils || 0) / 1000).toFixed(3)}`;
const bh = (iso: string | null) => new Date(Date.parse(iso ?? new Date().toISOString()) + 3 * 3600_000).toISOString();

type Receipt = {
  venueName: string; header?: string | null; footer?: string | null; vatNumber?: string | null; table: string; closed: boolean; receiptNo: number | null;
  openedAt: string; closedAt: string | null; lines: { name: string; qty: number; priceFils: number }[];
  bill: { subtotalFils: number; voidFils: number; discountFils: number; vatFils: number; totalFils: number; rateBp: number | null; inclusive: boolean };
};

export function billEscpos(r: Receipt, width = 32): Uint8Array {
  const out: number[] = [ESC, 0x40];
  const raw = (...b: number[]) => out.push(...b);
  const text = (s: string) => { for (const ch of clean(s)) out.push(ch.charCodeAt(0)); };
  const line = (s = "") => { text(s); raw(LF); };
  const align = (a: "left" | "center") => raw(ESC, 0x61, a === "center" ? 1 : 0);
  const bold = (on: boolean) => raw(ESC, 0x45, on ? 1 : 0);
  const pair = (l: string, rt: string) => {
    const right = clean(rt), room = Math.max(1, width - right.length - 1), left = clean(l);
    line((left.length > room ? left.slice(0, room) : left.padEnd(room)) + " " + right);
  };
  // Centred text wrapped at word boundaries so no line is wider than the paper.
  const para = (s: string) => {
    let cur = "";
    for (const w of clean(s).split(/(?<!\bVAT) /)) { // "VAT (10%)" stays on one line
      if (cur && (cur + " " + w).length > width) { line(cur); cur = w; } else cur = cur ? cur + " " + w : w;
    }
    if (cur) line(cur);
  };
  const rule = () => line("-".repeat(width));

  const when = bh(r.closedAt ?? r.openedAt);
  align("center"); bold(true); raw(GS, 0x21, 0x11); line(r.venueName); raw(GS, 0x21, 0x00); bold(false);
  for (const h of String(r.header ?? "").split("\n").filter(Boolean)) para(h);
  if (r.vatNumber) line(`VAT no. ${r.vatNumber}`);
  bold(true); line(r.closed ? (r.vatNumber ? "TAX INVOICE" : "RECEIPT") : "BILL"); bold(false);
  line(`Table ${r.table}`);
  line(`${when.slice(8, 10)}/${when.slice(5, 7)}/${when.slice(0, 4)} ${when.slice(11, 16)}`);
  if (r.receiptNo) line(`Check No ${r.receiptNo}`);
  align("left"); rule();
  const rate = r.bill.rateBp;
  // The rate stands next to the word VAT everywhere on the paper (Saad, 23 Dec 2026).
  const vat = rate != null ? `VAT ${(rate / 100).toFixed(rate % 100 ? 2 : 0)}%` : "";
  for (const l of r.lines) {
    for (let i = 0, n = clean(l.name); i < n.length; i += width) line(n.slice(i, i + width));
    const sum = (l.priceFils * l.qty / 1000).toFixed(3), each = `${l.qty} x ${(l.priceFils / 1000).toFixed(3)}`;
    const inside = rate != null && r.bill.inclusive ? `${vat} ${(Math.round((l.priceFils * l.qty * rate) / (10000 + rate)) / 1000).toFixed(3)}` : "";
    // Big amounts do not fit on one line of narrow paper: the VAT then goes under, never cut short.
    const fits = `${each} ${inside} ${sum}`.length <= width;
    pair(inside && fits ? `${each} ${inside}` : each, sum);
    if (inside && !fits) line(inside);
  }
  rule();
  const b = r.bill;
  if (b.voidFils) pair("Voids", `-${bhd(b.voidFils)}`);
  if (b.discountFils) pair("Discount", `-${bhd(b.discountFils)}`);
  bold(true); pair("TOTAL", bhd(b.totalFils)); bold(false);
  if (b.rateBp != null && b.vatFils) pair(`${b.inclusive ? "incl. " : ""}${vat}`, bhd(b.vatFils));
  if (rate != null) {
    rule(); align("center"); line(`${vat} Summary`); align("left");
    pair("Net", bhd(b.totalFils - b.vatFils)); pair(vat, bhd(b.vatFils)); pair("Total", bhd(b.totalFils));
  }
  align("center");
  if (r.closed) { bold(true); line("**Paid Order**"); bold(false); }
  // Not twice when the owner's own receipt text already says it (as on the printed page).
  if (rate != null && b.inclusive && !r.footer?.includes("inclusive")) para(`All prices are inclusive of ${vat}`);
  for (const f of String(r.footer ?? "").split("\n").filter(Boolean)) para(f);
  raw(LF, LF, LF, GS, 0x56, 0x42, 0x00);
  return Uint8Array.from(out);
}
