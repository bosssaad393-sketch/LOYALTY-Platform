// The owner's Overview for a venue with table service: what is happening on the floor now, how today went,
// tables per day, what sells and what guests said. Pure: the route fetches the rows, this counts them.

export const TODAY_DAYS = 14;
export const SELLER_DAYS = 7;
/** A waiter call or an order older than this is left over from an earlier shift, not "waiting now". */
export const LIVE_HOURS = 12;

const DAY = 86_400_000;

export type TabRow = { id: string; status: string; opened_at: string; closed_at: string | null };
export type OrderRow = { id: string; status: string; created_at: string };
export type ItemRow = { order_id: string; name_en: string; name_ar: string | null; qty: number; price_fils: number; created_at: string };
export type RequestRow = { kind: string; created_at: string; handled_at: string | null };
export type FeedbackRow = { rating: number; message: string | null; table_label: string | null; created_at: string };

export type Today = {
  now: { openTables: number; tables: number; callsWaiting: number; billsWaiting: number; ordersInProgress: number };
  today: { tables: number; orders: number; salesFils: number; calls: number; responseMin: number | null; responseMinWeek: number | null };
  perDay: { day: string; visits: number }[];
  sellers: { en: string; ar: string | null; qty: number; fils: number }[];
  rating: { avg: number | null; count: number };
  reviews: FeedbackRow[];
};

/** "2026-12-11" for the Bahrain day the moment falls on. */
export const bahrainDay = (t: number) => new Date(t + 3 * 3600_000).toISOString().slice(0, 10);

const minutes = (rows: RequestRow[]) => {
  const done = rows.filter((r) => r.handled_at).map((r) => (Date.parse(r.handled_at as string) - Date.parse(r.created_at)) / 60_000).filter((m) => m >= 0 && m < 180);
  if (done.length === 0) return null;
  const sorted = [...done].sort((a, b) => a - b);
  // Median, so one call left open through a busy hour does not hide how fast the floor usually is.
  const mid = Math.floor(sorted.length / 2);
  const med = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return Math.round(med * 10) / 10;
};

export function countToday(input: {
  now: number;
  dayStart: number;
  tables: number;
  tabs: TabRow[];
  orders: OrderRow[];
  items: ItemRow[];
  requests: RequestRow[];
  feedback: FeedbackRow[];
}): Today {
  const { now, dayStart, tabs, orders, items, requests, feedback } = input;
  const live = now - LIVE_HOURS * 3600_000;
  const isToday = (iso: string) => Date.parse(iso) >= dayStart;
  const cancelled = new Set(orders.filter((o) => o.status === "cancelled").map((o) => o.id));
  const kept = items.filter((i) => !cancelled.has(i.order_id));
  const waiting = requests.filter((r) => !r.handled_at && Date.parse(r.created_at) >= live);

  const days = Array.from({ length: TODAY_DAYS }, (_, i) => bahrainDay(dayStart - (TODAY_DAYS - 1 - i) * DAY));
  const perDay = new Map(days.map((d) => [d, 0]));
  for (const t of tabs) {
    const d = bahrainDay(Date.parse(t.opened_at));
    if (perDay.has(d)) perDay.set(d, (perDay.get(d) ?? 0) + 1);
  }

  const sellerSince = dayStart - (SELLER_DAYS - 1) * DAY;
  const sold = new Map<string, { en: string; ar: string | null; qty: number; fils: number }>();
  for (const i of kept) {
    if (Date.parse(i.created_at) < sellerSince) continue;
    const s = sold.get(i.name_en) ?? { en: i.name_en, ar: i.name_ar, qty: 0, fils: 0 };
    s.qty += i.qty;
    s.fils += i.qty * i.price_fils;
    sold.set(i.name_en, s);
  }

  const weekStart = dayStart - (SELLER_DAYS - 1) * DAY;
  const week = feedback.filter((f) => Date.parse(f.created_at) >= weekStart);
  const todayCalls = requests.filter((r) => isToday(r.created_at) && r.kind === "waiter");

  return {
    now: {
      openTables: tabs.filter((t) => t.status === "open").length,
      tables: input.tables,
      callsWaiting: waiting.filter((r) => r.kind === "waiter").length,
      billsWaiting: waiting.filter((r) => r.kind !== "waiter").length,
      ordersInProgress: orders.filter((o) => o.status !== "served" && o.status !== "cancelled" && Date.parse(o.created_at) >= live).length,
    },
    today: {
      tables: tabs.filter((t) => isToday(t.opened_at)).length,
      orders: orders.filter((o) => isToday(o.created_at) && o.status !== "cancelled").length,
      salesFils: kept.filter((i) => isToday(i.created_at)).reduce((s, i) => s + i.qty * i.price_fils, 0),
      calls: todayCalls.length,
      responseMin: minutes(todayCalls),
      responseMinWeek: minutes(requests.filter((r) => r.kind === "waiter" && Date.parse(r.created_at) >= weekStart)),
    },
    perDay: days.map((d) => ({ day: d, visits: perDay.get(d) ?? 0 })),
    sellers: [...sold.values()].sort((a, b) => b.qty - a.qty || b.fils - a.fils).slice(0, 6),
    rating: { avg: week.length ? Math.round((week.reduce((s, f) => s + f.rating, 0) / week.length) * 10) / 10 : null, count: week.length },
    reviews: [...feedback].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)).slice(0, 3),
  };
}
