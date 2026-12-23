// ESC/POS: the language of almost every receipt and kitchen printer (Epson, Xprinter, Rongta, Sunmi...).
// Plain text with bold, double size and a cut. Arabic needs the printer's own code page or a picture of the text,
// which differs by model, so tickets print the English dish name (the kitchen already works from the English menu).

const ESC = 0x1b, GS = 0x1d, LF = 0x0a;

/** Characters a basic printer cannot show become "?" (Latin-1 range kept). */
export const printable = (s) => String(s ?? "").replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2013\u2014]/g, "-").replace(/\u00d7/g, "x").replace(/[^\x20-\x7e\xa0-\xff]/g, "?");

export class Ticket {
  constructor(width = 42) { this.width = width; this.parts = [Buffer.from([ESC, 0x40])]; }
  raw(bytes) { this.parts.push(Buffer.from(bytes)); return this; }
  text(s) { this.parts.push(Buffer.from(printable(s), "latin1")); return this; }
  line(s = "") { return this.text(s).raw([LF]); }
  bold(on) { return this.raw([ESC, 0x45, on ? 1 : 0]); }
  big(on) { return this.raw([GS, 0x21, on ? 0x11 : 0x00]); }
  align(where) { return this.raw([ESC, 0x61, where === "center" ? 1 : where === "right" ? 2 : 0]); }
  rule(ch = "-") { return this.line(ch.repeat(this.width)); }
  /** Left text and right text on one line (a price at the edge). */
  pair(left, right) {
    const r = printable(right);
    const room = Math.max(1, this.width - r.length - 1);
    const l = printable(left);
    return this.line((l.length > room ? l.slice(0, room) : l.padEnd(room)) + " " + r);
  }
  cut() { return this.raw([LF, LF, LF, GS, 0x56, 0x42, 0x00]); }
  beep() { return this.raw([ESC, 0x42, 2, 2]); }
  bytes() { return Buffer.concat(this.parts); }
}

export const bhd = (fils) => `BHD ${(Number(fils || 0) / 1000).toFixed(3)}`;

/** A kitchen or bar ticket: big table name, round number (left out when not known yet), the dishes with notes. */
export function kitchenTicket({ printer, venue, table, no, at, lines, offline = false, width = 42 }) {
  const t = new Ticket(width).beep().align("center").bold(true).line(printer.toUpperCase()).big(true).line(`TABLE ${table}`).big(false);
  t.line(`${no ? `Round ${no}  ` : ""}${hhmm(at)}${offline ? "  (offline)" : ""}`).bold(false).align("left").rule();
  for (const l of lines) {
    t.big(true).line(`${l.qty} x ${l.name}`).big(false);
    // The extras and answers picked for the dish (0063): without them the kitchen cooks the plain dish.
    for (const o of l.options ?? []) t.line(`   ${o.no ? "NO " : "+ "}${o.qty > 1 ? `${o.qty} x ` : ""}${o.en}`);
    if (l.note) t.line(`   > ${l.note}`);
  }
  return t.rule().align("center").line(venue).cut().bytes();
}

/** The same ticket again after the printer hung up on it: the kitchen may already have the first one. */
export const copyTicket = (bytes, receipt = false) => Buffer.concat([new Ticket().raw([LF, LF]).align("center").bold(true).raw([GS, 0x21, 0x01]).line(receipt ? "COPY?" : "COPY? CHECK BEFORE COOKING").big(false).bold(false).align("left").bytes(), bytes]);

/** A slip that is not a new round: ORDER CHANGED (only what differs) or TABLE MOVED. Goes to every kitchen printer. */
export function noticeTicket({ printer, venue, notice, width = 42 }) {
  const t = new Ticket(width).beep().align("center").bold(true).line(printer.toUpperCase());
  if (notice.kind === "moved") {
    t.big(true).line("TABLE MOVED").line(`${notice.from} -> ${notice.to}`).big(false).bold(false).align("left").rule();
    t.line(`Everything for table ${notice.from} now goes to table ${notice.to}.`).line("Same order. Do not cook it twice.");
  } else {
    t.big(true).line("ORDER CHANGED").line(`TABLE ${notice.table}`).big(false).bold(false).align("left").rule();
    for (const l of notice.removed ?? []) t.big(true).line(`CANCEL ${l.qty} x ${l.name}`).big(false);
    for (const l of notice.changed ?? []) t.big(true).line(`${l.name}: ${l.from} -> ${l.to}`).big(false);
  }
  return t.rule().align("center").line(`${hhmm(notice.at)}  ${venue}`).cut().bytes();
}

/** A bill or receipt. `offline`: printed by the hub with no internet; the receipt number comes when it syncs. */
export function receiptTicket({ venue, header, footer, vatNumber, table, lines, totalFils, vatFils, rateBp, paid, method, tenderedFils, at, offline = true, width = 42 }) {
  const t = new Ticket(width).align("center").bold(true).big(true).line(venue).big(false).bold(false);
  if (header) for (const h of String(header).split("\n")) t.line(h);
  if (vatNumber) t.line(`VAT no. ${vatNumber}`);
  t.line(paid ? (vatNumber ? "SIMPLIFIED TAX INVOICE" : "RECEIPT") : "BILL").line(`Table ${table}  ${ddmm(at)} ${hhmm(at)}`);
  if (offline) t.line("Offline - receipt number given on sync");
  t.align("left").rule();
  for (const l of lines) t.pair(`${l.qty} x ${l.name}`, bhd(l.priceFils * l.qty));
  t.rule().bold(true).pair("TOTAL", bhd(totalFils)).bold(false);
  if (rateBp != null && vatFils != null) t.pair(`incl. VAT ${(rateBp / 100).toFixed(rateBp % 100 ? 2 : 0)}%`, bhd(vatFils));
  if (paid) {
    t.pair(`Paid (${method})`, bhd(tenderedFils ?? totalFils));
    if (tenderedFils && tenderedFils > totalFils) t.pair("Change", bhd(tenderedFils - totalFils));
  }
  t.align("center");
  if (footer) for (const f of String(footer).split("\n")) t.line(f);
  return t.cut().bytes();
}

const BH = (iso) => new Date(Date.parse(iso || new Date().toISOString()) + 3 * 3600_000);
const hhmm = (iso) => BH(iso).toISOString().slice(11, 16);
const ddmm = (iso) => { const d = BH(iso).toISOString(); return `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`; };
