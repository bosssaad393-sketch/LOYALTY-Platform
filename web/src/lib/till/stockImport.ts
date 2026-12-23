// Importing the stock sheet the venue already keeps (Excel or CSV). Pure rules plus a small .xlsx reader that runs in
// the browser (an .xlsx file is a zip of XML; no package is needed). Nothing is saved until the person confirms the preview.
import { UNITS, type Unit } from "./stock";

export type Table = string[][];
export type Mapping = { name: number; unit: number; onHand: number; lowAt: number }; // column index, -1 = none
export type ImportRow = { name: string; unit: Unit; onHand: number | null; lowAt: number | null };

/** Splits CSV text (commas, semicolons or tabs; quotes allowed) into rows. */
export function parseCsv(text: string): Table {
  const src = text.replace(/^\uFEFF/, "");
  const first = src.split(/\r?\n/, 1)[0] ?? "";
  const sep = [",", ";", "\t"].map((s) => [s, first.split(s).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const rows: Table = [];
  let row: string[] = [], cell = "", q = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (q) { if (c === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; continue; }
    if (c === '"') q = true;
    else if (c === sep) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && src[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.map((r) => r.map((x) => x.trim())).filter((r) => r.some(Boolean));
}

const u16 = (d: DataView, o: number) => d.getUint16(o, true);
const u32 = (d: DataView, o: number) => d.getUint32(o, true);
async function inflate(raw: Uint8Array): Promise<string> {
  const stream = new Blob([raw as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Response(stream).text();
}
/** Reads the first sheet of an .xlsx file. Throws a plain message when the file is not one. */
export async function parseXlsx(buf: ArrayBuffer): Promise<Table> {
  const bytes = new Uint8Array(buf), dv = new DataView(buf);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 70_000); i--) if (u32(dv, i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("This is not an Excel (.xlsx) file. Save it as .xlsx or .csv and try again.");
  const files = new Map<string, { method: number; start: number; size: number }>();
  let p = u32(dv, eocd + 16);
  for (let n = u16(dv, eocd + 10); n > 0 && u32(dv, p) === 0x02014b50; n--) {
    const method = u16(dv, p + 10), size = u32(dv, p + 20), nameLen = u16(dv, p + 28), extra = u16(dv, p + 30), cmt = u16(dv, p + 32), off = u32(dv, p + 42);
    files.set(new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLen)), { method, start: off, size });
    p += 46 + nameLen + extra + cmt;
  }
  const read = async (name: string) => {
    const f = files.get(name);
    if (!f) return null;
    const dataAt = f.start + 30 + u16(dv, f.start + 26) + u16(dv, f.start + 28);
    const raw = bytes.subarray(dataAt, dataAt + f.size);
    return f.method === 0 ? new TextDecoder().decode(raw) : inflate(raw);
  };
  const sheetName = [...files.keys()].filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort()[0];
  const sheet = sheetName ? await read(sheetName) : null;
  if (!sheet) throw new Error("No sheet found in this file.");
  const shared: string[] = [];
  const ss = await read("xl/sharedStrings.xml");
  if (ss) new DOMParser().parseFromString(ss, "application/xml").querySelectorAll("si").forEach((si) => shared.push([...si.querySelectorAll("t")].map((t) => t.textContent ?? "").join("")));
  const doc = new DOMParser().parseFromString(sheet, "application/xml");
  const out: Table = [];
  doc.querySelectorAll("sheetData > row").forEach((r) => {
    const row: string[] = [];
    r.querySelectorAll("c").forEach((c) => {
      const ref = c.getAttribute("r") ?? "";
      let col = 0;
      for (const ch of ref.replace(/\d+/g, "")) col = col * 26 + ch.charCodeAt(0) - 64;
      const type = c.getAttribute("t"), v = c.querySelector("v")?.textContent ?? "";
      row[col - 1] = type === "s" ? shared[Number(v)] ?? "" : type === "inlineStr" ? c.querySelector("is")?.textContent ?? "" : v;
    });
    out.push(Array.from(row, (x) => (x ?? "").trim()));
  });
  return out.filter((r) => r.some(Boolean));
}

const has = (h: string, words: string[]) => words.some((w) => h.toLowerCase().includes(w));
/** Guesses which column is which from the header row (English and Arabic words). */
export function guessMapping(header: string[]): Mapping {
  const find = (words: string[]) => header.findIndex((h) => has(h, words));
  return {
    name: find(["name", "item", "product", "ingredient", "supply", "الصنف", "المادة", "اسم", "المنتج"]),
    unit: find(["unit", "uom", "measure", "الوحدة"]),
    onHand: find(["on hand", "onhand", "qty", "quantity", "stock", "count", "balance", "الكمية", "الرصيد", "المخزون"]),
    lowAt: find(["low", "min", "reorder", "par", "الحد"]),
  };
}

const UNIT_WORDS: Record<string, Unit> = { pcs: "pcs", pc: "pcs", piece: "pcs", pieces: "pcs", each: "pcs", ea: "pcs", unit: "pcs", قطعة: "pcs", حبة: "pcs", g: "g", gm: "g", gram: "g", grams: "g", غرام: "g", kg: "kg", kilo: "kg", kilogram: "kg", kilograms: "kg", كيلو: "kg", ml: "ml", millilitre: "ml", milliliter: "ml", l: "l", lt: "l", ltr: "l", litre: "l", liter: "l", litres: "l", لتر: "l", pack: "pack", packs: "pack", box: "pack", carton: "pack", bag: "pack", bottle: "pcs", can: "pcs", علبة: "pack", كرتون: "pack" };
export const unitOf = (s: string): Unit => UNIT_WORDS[s.trim().toLowerCase()] ?? (UNITS.includes(s.trim().toLowerCase() as Unit) ? (s.trim().toLowerCase() as Unit) : "pcs");
const num = (s: string): number | null => {
  const n = Number(s.replace(/,(?=\d{3}\b)/g, "").replace(",", ".").replace(/[^\d.\-]/g, ""));
  return s.trim() !== "" && Number.isFinite(n) && n >= 0 ? Math.round(n * 1000) / 1000 : null;
};

/** The rows to import: the data under the header, mapped; rows with no name are skipped; the same name twice keeps the first. */
export function toRows(table: Table, m: Mapping): { rows: ImportRow[]; skipped: number } {
  const seen = new Set<string>();
  const rows: ImportRow[] = [];
  let skipped = 0;
  for (const r of table.slice(1)) {
    const name = (m.name >= 0 ? r[m.name] ?? "" : "").trim().slice(0, 60);
    if (!name || seen.has(name.toLowerCase())) { skipped++; continue; }
    seen.add(name.toLowerCase());
    rows.push({ name, unit: m.unit >= 0 ? unitOf(r[m.unit] ?? "") : "pcs", onHand: m.onHand >= 0 ? num(r[m.onHand] ?? "") : null, lowAt: m.lowAt >= 0 ? num(r[m.lowAt] ?? "") : null });
  }
  return { rows, skipped };
}
