// The owner's Sales dashboard (GET /api/owner/sales): pure arithmetic over paid bills, no database (reads in
// ownerSalesDb.ts). Bahrain time (UTC+3, no daylight saving). Money is integer fils. Real bills only: a figure the
// data cannot give (guests when covers were never typed, profit without dish costs, refunds the till does not record)
// is null, never guessed.

export const DAY = 86_400_000;
const SHIFT = 3 * 3_600_000;
/** Longest custom period, so one request never reads years of bills. */
export const MAX_DAYS = 92;
export const LIST_MAX = 300;
export const TOP_MAX = 10;

export type SalesPreset = "today" | "yesterday" | "7d" | "30d" | "month" | "custom";
export const PRESETS: SalesPreset[] = ["today", "yesterday", "7d", "30d", "month", "custom"];
export const isPreset = (x: unknown): x is SalesPreset => typeof x === "string" && (PRESETS as string[]).includes(x);

export type SalesChannel = "dine_in" | "pickup" | "talabat" | "keeta";
export const CHANNELS: SalesChannel[] = ["dine_in", "pickup", "talabat", "keeta"];
export const isChannel = (x: unknown): x is SalesChannel => typeof x === "string" && (CHANNELS as string[]).includes(x);

/** Midnight in Bahrain of the day `ms` falls in, as epoch ms. */
export const dayStart = (ms: number) => { const s = ms + SHIFT; return s - (((s % DAY) + DAY) % DAY) - SHIFT; };
/** "2026-12-22" for a moment, in Bahrain. */
export const dayKey = (ms: number) => new Date(ms + SHIFT).toISOString().slice(0, 10);
/** Midnight in Bahrain of a "YYYY-MM-DD" day. */
export const keyStart = (key: string) => Date.parse(`${key}T00:00:00Z`) - SHIFT;
const isKey = (x: unknown): x is string => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x) && !Number.isNaN(Date.parse(`${x}T00:00:00Z`));

/** Weekday (0 = Sunday) and hour (0-23) of a moment, in Bahrain. */
export function hourBucket(iso: string): { weekday: number; hour: number } {
  const d = new Date(Date.parse(iso) + SHIFT);
  return { weekday: d.getUTCDay(), hour: d.getUTCHours() };
}

export type Period = {
  preset: SalesPreset;
  /** First and last Bahrain day, both included. */
  from: string;
  to: string;
  /** [start, end) in epoch ms; end is never later than now. */
  start: number;
  end: number;
  days: number;
  /** The period before, the same length, cut at the same point (today until 14:00 is compared with yesterday until 14:00). */
  prevStart: number;
  prevEnd: number;
  prevFrom: string;
  prevTo: string;
};

/** The period asked for. A custom period with bad, reversed, future or too-long days is clamped, never refused. */
export function periodOf(preset: SalesPreset, now: number, from?: string | null, to?: string | null): Period {
  const today = dayStart(now);
  let start: number;
  let lastDay: number;
  if (preset === "today") { start = today; lastDay = today; }
  else if (preset === "yesterday") { start = today - DAY; lastDay = today - DAY; }
  else if (preset === "7d") { start = today - 6 * DAY; lastDay = today; }
  else if (preset === "30d") { start = today - 29 * DAY; lastDay = today; }
  else if (preset === "month") { start = keyStart(`${dayKey(now).slice(0, 7)}-01`); lastDay = today; }
  else {
    let a = isKey(from) ? keyStart(from) : today;
    let b = isKey(to) ? keyStart(to) : a;
    if (a > b) [a, b] = [b, a];
    b = Math.min(b, today);
    a = Math.min(a, b);
    a = Math.max(a, b - (MAX_DAYS - 1) * DAY);
    start = a; lastDay = b;
  }
  const end = Math.min(lastDay + DAY, now);
  const days = Math.round((lastDay - start) / DAY) + 1;
  const prevStart = start - days * DAY;
  const prevEnd = prevStart + (end - start);
  return { preset, from: dayKey(start), to: dayKey(lastDay), start, end, days, prevStart, prevEnd, prevFrom: dayKey(prevStart), prevTo: dayKey(prevStart + (days - 1) * DAY) };
}

/**
 * Percent change on the period before, rounded. Null when there is nothing to compare with (the period before was 0
 * and this one is not, or either side is unknown). 0 on 0 is 0.
 */
export function pctChange(cur: number | null, prev: number | null): number | null {
  if (cur === null || prev === null) return null;
  if (prev === 0) return cur === 0 ? 0 : null;
  return Math.round(((cur - prev) / Math.abs(prev)) * 100);
}

export type SalesBill = {
  id: string;
  closedAt: string;
  receiptNo: number | null;
  /** Table label, or the pick-up / delivery order's number. */
  label: string;
  channel: SalesChannel;
  zone: string | null;
  method: string;
  covers: number | null;
  cardIds: string[];
  subtotalFils: number;
  voidFils: number;
  discountFils: number;
  vatFils: number;
  totalFils: number;
  voids: number;
  discounts: number;
  cancelledRounds: number;
};
export type SalesLine = { tabId: string; name: string; nameAr: string | null; qty: number; fils: number; section: string | null; sectionAr: string | null };

export type Kpi = { value: number | null; prev: number | null; change: number | null; series: (number | null)[] };
export type Split = { key: string; bills: number; fils: number };
export type Ranked = { name: string; nameAr: string | null; qty: number; fils: number };

export type SalesView = {
  period: Omit<Period, "start" | "end" | "prevStart" | "prevEnd">;
  byHour: boolean;
  channel: SalesChannel | null;
  /** Channels with at least one bill in this period or the one before: the filter shows only these. */
  channels: SalesChannel[];
  kpis: { sales: Kpi; bills: Kpi; avgBill: Kpi; guests: Kpi };
  /** Guests seen through their loyalty card: new = card made in this period. */
  cards: { total: number; new: number; returning: number };
  /** Bills where staff typed how many sat at the table, of all bills. */
  coversBills: number;
  /** Labels of the trend buckets: hours "0".."23" for one day, else Bahrain days. */
  buckets: string[];
  trend: number[];
  money: { grossFils: number; voidFils: number; discountFils: number; vatFils: number; netFils: number; totalFils: number; refundsFils: null; profitFils: null };
  top: Ranked[];
  sections: Ranked[];
  heat: { hours: number[]; rows: { weekday: number; cells: number[] }[]; max: number };
  status: { paid: number; open: number; cancelledRounds: number; voids: number; voidFils: number; discounts: number; discountFils: number };
  methods: Split[];
  services: Split[];
  zones: Split[];
  days: { day: string; bills: number; fils: number; guests: number | null }[];
  bills: Omit<SalesBill, "cardIds">[];
  billsTotal: number;
};

const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);
const inside = (b: SalesBill, a: number, z: number) => { const t = Date.parse(b.closedAt); return t >= a && t < z; };

function split(bills: SalesBill[], key: (b: SalesBill) => string): Split[] {
  const m = new Map<string, Split>();
  for (const b of bills) {
    const k = key(b);
    const r = m.get(k) ?? { key: k, bills: 0, fils: 0 };
    r.bills += 1; r.fils += b.totalFils;
    m.set(k, r);
  }
  return [...m.values()].sort((a, b) => b.fils - a.fils || b.bills - a.bills || a.key.localeCompare(b.key));
}

function rank(lines: SalesLine[], key: (l: SalesLine) => string | null, ar: (l: SalesLine) => string | null): Ranked[] {
  const m = new Map<string, Ranked>();
  for (const l of lines) {
    const k = key(l);
    if (!k) continue;
    const r = m.get(k) ?? { name: k, nameAr: ar(l), qty: 0, fils: 0 };
    r.qty += l.qty; r.fils += l.fils;
    if (!r.nameAr) r.nameAr = ar(l);
    m.set(k, r);
  }
  return [...m.values()].sort((a, b) => b.qty - a.qty || b.fils - a.fils || a.name.localeCompare(b.name));
}

/** Guests: what staff typed as covers. Null when no bill in the set has covers. */
const guestsOf = (bills: SalesBill[]) => (bills.some((b) => b.covers !== null) ? sum(bills.map((b) => b.covers ?? 0)) : null);

/** The whole dashboard. `allBills` holds the period and the one before; `cardsMadeAt` = loyalty card id -> created_at. */
export function salesReport(input: { period: Period; channel: SalesChannel | null; allBills: SalesBill[]; lines: SalesLine[]; openBills: number; cardsMadeAt: Map<string, string> }): SalesView {
  const { period: p, channel } = input;
  const channels = CHANNELS.filter((c) => input.allBills.some((b) => b.channel === c));
  const chosen = input.allBills.filter((b) => !channel || b.channel === channel);
  const cur = chosen.filter((b) => inside(b, p.start, p.end)).sort((a, b) => (a.closedAt < b.closedAt ? 1 : -1));
  const prev = chosen.filter((b) => inside(b, p.prevStart, p.prevEnd));
  const curIds = new Set(cur.map((b) => b.id));
  const lines = input.lines.filter((l) => curIds.has(l.tabId));

  // Trend buckets: hours for one day, else days.
  const byHour = p.days === 1;
  const bucketOf = (iso: string) => (byHour ? hourBucket(iso).hour : Math.floor((dayStart(Date.parse(iso)) - p.start) / DAY));
  const nb = byHour ? 24 : p.days;
  const buckets = byHour ? Array.from({ length: 24 }, (_, i) => String(i)) : Array.from({ length: nb }, (_, i) => dayKey(p.start + i * DAY));
  const per = Array.from({ length: nb }, () => [] as SalesBill[]);
  for (const b of cur) { const i = bucketOf(b.closedAt); if (i >= 0 && i < nb) per[i].push(b); }
  const fils = (bs: SalesBill[]) => sum(bs.map((b) => b.totalFils));
  const avg = (bs: SalesBill[]) => (bs.length ? Math.round(fils(bs) / bs.length) : null);
  const kpi = (f: (bs: SalesBill[]) => number | null): Kpi => { const v = f(cur), w = f(prev); return { value: v, prev: w, change: pctChange(v, w), series: per.map(f) }; };

  // Cards on the bills: new when the card was made inside the period.
  const seen = new Set(cur.flatMap((b) => b.cardIds));
  let fresh = 0;
  for (const id of seen) { const at = input.cardsMadeAt.get(id); if (at && Date.parse(at) >= p.start && Date.parse(at) < p.end) fresh += 1; }

  // Bills per weekday and hour, only the hours that had a bill, so the table stays narrow on a phone.
  const grid = Array.from({ length: 7 }, () => new Array<number>(24).fill(0));
  for (const b of cur) { const h = hourBucket(b.closedAt); grid[h.weekday][h.hour] += 1; }
  const hours = Array.from({ length: 24 }, (_, i) => i).filter((h) => grid.some((r) => r[h] > 0));
  const rows = [6, 0, 1, 2, 3, 4, 5].map((w) => ({ weekday: w, cells: hours.map((h) => grid[w][h]) })); // the Bahrain week starts on Saturday

  const days = byHour ? [] : buckets.map((day, i) => ({ day, bills: per[i].length, fils: fils(per[i]), guests: guestsOf(per[i]) })).reverse();

  return {
    period: { preset: p.preset, from: p.from, to: p.to, days: p.days, prevFrom: p.prevFrom, prevTo: p.prevTo },
    byHour,
    channel,
    channels,
    kpis: { sales: kpi(fils), bills: kpi((bs) => bs.length), avgBill: kpi(avg), guests: kpi(guestsOf) },
    cards: { total: seen.size, new: fresh, returning: seen.size - fresh },
    coversBills: cur.filter((b) => b.covers !== null).length,
    buckets,
    trend: per.map(fils),
    money: {
      grossFils: sum(cur.map((b) => b.subtotalFils)),
      voidFils: sum(cur.map((b) => b.voidFils)),
      discountFils: sum(cur.map((b) => b.discountFils)),
      vatFils: sum(cur.map((b) => b.vatFils)),
      netFils: sum(cur.map((b) => b.totalFils - b.vatFils)),
      totalFils: fils(cur),
      refundsFils: null,
      profitFils: null,
    },
    top: rank(lines, (l) => l.name, (l) => l.nameAr).slice(0, TOP_MAX),
    sections: rank(lines, (l) => l.section, (l) => l.sectionAr),
    heat: { hours, rows, max: Math.max(0, ...grid.flat()) },
    status: {
      paid: cur.length,
      open: input.openBills,
      cancelledRounds: sum(cur.map((b) => b.cancelledRounds)),
      voids: sum(cur.map((b) => b.voids)),
      voidFils: sum(cur.map((b) => b.voidFils)),
      discounts: sum(cur.map((b) => b.discounts)),
      discountFils: sum(cur.map((b) => b.discountFils)),
    },
    methods: split(cur, (b) => b.method),
    services: split(cur, (b) => b.channel),
    zones: split(cur, (b) => b.zone ?? ""),
    days,
    bills: cur.slice(0, LIST_MAX).map((b) => { const o: Partial<SalesBill> = { ...b }; delete o.cardIds; return o as Omit<SalesBill, "cardIds">; }),
    billsTotal: cur.length,
  };
}
