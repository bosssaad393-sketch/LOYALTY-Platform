// The printable QR kit: one card per table, plus a counter card for the till (the loyalty card).
// Pure helpers, no database, so the links and the page layout can be tested on their own.
import { QR_QUIET, qrShape as shapeOf } from "../qr";

export type KitCard =
  | { kind: "table"; id: string; label: string; url: string }
  | { kind: "join"; id: "join"; url: string }
  /** The delivery-bag card (0058): into Talabat and Keeta bags, opens the join page through /bag so scans are counted. */
  | { kind: "bag"; id: string; url: string };

/**
 * Three looks. `niche`: the venue's plaster wall, the code on a plate in its arch. `ivory`: paper, dark ink, one thin
 * accent frame (the one that saves ink). `palm`: the venue's lit wall, a paper arch holding the code.
 */
export const KIT_LOOKS = ["niche", "ivory", "palm"] as const;
export type KitLook = (typeof KIT_LOOKS)[number];
/** Anything unknown, including the two looks this kit had before (`dark`, `light`), gives the ivory card. */
export const kitLook = (asked: unknown): KitLook => (KIT_LOOKS as readonly unknown[]).includes(asked) ? (asked as KitLook) : "ivory";

/** `a6`: four cards on an A4 sheet. `a5`: the counter card alone, large, on its own A4 page. */
export type KitSize = "a6" | "a5";
export const kitSize = (asked: unknown): KitSize => (asked === "a5" ? "a5" : "a6");

/**
 * The address printed into every code. PUBLIC_BASE_URL wins when it is a plain https address, so a code printed today
 * keeps working when the site is opened through another address. Without it, the address this page was opened on
 * (https only; this computer is allowed for design work, and the page then warns that guests cannot open it).
 */
export function kitBase(publicBaseUrl: string | undefined, host: string | null, proto: string | null): string | null {
  const set = publicAddress(publicBaseUrl);
  if (set) return set;
  if (!host || !/^[A-Za-z0-9.-]+(:\d+)?$/.test(host)) return null;
  if (LOCAL.test(host)) return `${proto === "https" ? "https" : "http"}://${host}`;
  return proto === "https" ? `https://${host}` : null;
}

const LOCAL = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|0\.0\.0\.0)(:\d+)?$/;

/** PUBLIC_BASE_URL as it goes into a code: https, a real host, no sign-in part, no query; a path is kept. Else null. */
function publicAddress(value: string | undefined): string | null {
  const text = (value ?? "").trim();
  if (!/^https:\/\/[^/\s]+/i.test(text) || /\s/.test(text)) return null;
  try {
    const u = new URL(text);
    if (u.protocol !== "https:" || u.username || u.password || u.search || u.hash) return null;
    return `https://${u.host}${u.pathname.replace(/\/+$/, "")}`;
  } catch {
    return null;
  }
}

/** True when the codes would point at this computer: fine for looking at the design, useless on a guest's phone. */
export const isLocalBase = (base: string) => LOCAL.test(shortHost(base));

/** Every table in name order (4 before 10), and the counter card last. `only` keeps one table and leaves the counter card out. */
export function kitCards(base: string, venueSlug: string, tables: { id: string; label: string; token: string }[], only?: string | null): KitCard[] {
  const sorted = [...tables].sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
  const picked = only ? sorted.filter((t) => t.id === only) : sorted;
  const cards: KitCard[] = picked.map((t) => ({ kind: "table", id: t.id, label: t.label, url: `${base}/t/${encodeURIComponent(t.token)}` }));
  if (!only) cards.push(counterCard(base, venueSlug));
  return cards;
}

/** The counter card on its own (for the large print). */
export const counterCard = (base: string, venueSlug: string): KitCard => ({ kind: "join", id: "join", url: `${base}/counter/${encodeURIComponent(venueSlug)}` });

/** One A4 sheet of four identical delivery-bag cards. */
export const bagCards = (base: string, venueSlug: string): KitCard[] =>
  [1, 2, 3, 4].map((n) => ({ kind: "bag", id: `bag-${n}`, url: `${base}/bag/${encodeURIComponent(venueSlug)}` }));

/** A4 sheets of four A6 cards. */
export function sheets<T>(cards: T[], perSheet = 4): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < cards.length; i += perSheet) out.push(cards.slice(i, i + perSheet));
  return out;
}

/** The code as one SVG path. Level Q still scans with a scratch or a drink ring on the card. */
export const qrShape = (url: string): { size: number; d: string } => shapeOf(url);

/** Side of the light plate under the code on an A6 card, in millimetres, quiet zone included. qrkit.css reads the same number. */
export const KIT_PLATE_MM = 52;

/** Width of the code itself (dark modules, without the quiet zone) on a plate of `plateMm`. */
export const codeWidthMm = (size: number, plateMm = KIT_PLATE_MM) => (plateMm * size) / (size + QR_QUIET * 2);

/**
 * How large a table's name is set, by its length, so "7" is big and "Terrace 12" still fits on one line:
 * xl (1 to 2 characters), l (3 to 4), m (5 to 10), s (up to 24, may wrap to two lines), xs (longer, three lines at most).
 */
export type LabelFit = "xl" | "l" | "m" | "s" | "xs";
export function labelFit(label: string): LabelFit {
  const n = Array.from(label.trim()).length;
  return n <= 2 ? "xl" : n <= 4 ? "l" : n <= 10 ? "m" : n <= 24 ? "s" : "xs";
}

/**
 * The ink for the code and for text on paper: the venue's own background colour when it is dark enough to scan and
 * read well on ivory (a deep green, a deep teal), else a near-black. Never a light colour.
 */
export function kitInk(venueBg: string | undefined): string {
  const NEUTRAL = "#101415";
  const hex = (venueBg ?? "").trim().toLowerCase();
  if (!/^#[0-9a-f]{6}$/.test(hex)) return NEUTRAL;
  const [r, g, b] = [1, 3, 5].map((i) => {
    const s = parseInt(hex.slice(i, i + 2), 16) / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b <= 0.1 ? hex : NEUTRAL;
}

/** The address as people would type it: no https, no long table code. */
export const shortHost = (base: string) => base.replace(/^https?:\/\//, "").replace(/\/.*$/, "");
