// The owner's Orders section (GET /api/owner/orders): what is being ordered right now, and what sold in a period.
// Pure arithmetic, no database: the reads are in ownerOrdersDb.ts. Days are Bahrain days (UTC+3, no daylight saving).

export type OrdersRange = "today" | "7d" | "30d";
export const ORDER_RANGES: OrdersRange[] = ["today", "7d", "30d"];
export const isOrdersRange = (x: unknown): x is OrdersRange => typeof x === "string" && (ORDER_RANGES as string[]).includes(x);

const DAY = 86_400_000;
const SHIFT = 3 * 3_600_000;
const DAYS: Record<OrdersRange, number> = { today: 1, "7d": 7, "30d": 30 };

/** Start of the period: midnight in Bahrain, today or 6 / 29 days before it (the period counts today as one of its days). */
export function rangeStart(range: OrdersRange, now: number): number {
  const shifted = now + SHIFT;
  const today = shifted - (shifted % DAY) - SHIFT;
  return today - (DAYS[range] - 1) * DAY;
}

/** "2026-12-01" for a moment, in Bahrain. */
const dayKey = (ms: number) => new Date(ms + SHIFT).toISOString().slice(0, 10);

export type OrderRow = { id: string; table_id: string; tab_id: string | null; status: string; created_at: string; served_at?: string | null };
export type ItemRow = { order_id: string; name_en: string; name_ar?: string | null; price_fils: number; qty: number };
export type TabRow = { id: string; table_id: string; status: string; paid_method?: string | null; opened_at: string; closed_at?: string | null };

/** A round that is not served yet: new (not seen), accepted (being made) or ready (waiting to go to the table). */
const WAITING = new Set(["new", "accepted", "ready"]);

export type Dish = { name: string; nameAr: string | null; qty: number };
export type LiveRound = { id: string; status: string; at: string; minutes: number; dishes: Dish[] };
export type LiveTable = {
  table: string;
  openedAt: string;
  /** Rounds sent and not served yet, oldest first. */
  waiting: LiveRound[];
  /** Rounds already served on this bill, oldest first. */
  served: LiveRound[];
  /** The bill so far, cancelled rounds left out. */
  totalFils: number;
  /** Minutes the oldest round not served yet has been waiting; 0 when everything is served. */
  longestWait: number;
};

export type PayMethod = "cash" | "card" | "benefit" | "tap" | "mixed" | "talabat" | "keeta" | "unknown";
export type OrdersSummary = {
  /** Rounds sent in the period and not cancelled. */
  orders: number;
  /** Plates and drinks on those rounds (quantities added up). */
  dishes: number;
  /** Bills closed (paid) in the period, and the money on them. */
  bills: number;
  billsFils: number;
  avgBillFils: number | null;
  /** From a round being sent to it being served, rounds served only. Null when none has a serve time. */
  avgServeMinutes: number | null;
  /** How many served rounds that average is taken from. */
  servedTimed: number;
  cancelled: number;
  byMethod: { method: PayMethod; bills: number; fils: number }[];
};
export type TopDish = { name: string; nameAr: string | null; qty: number; fils: number };
export type BusyTable = { table: string; orders: number; fils: number };

export type OrdersView = {
  range: OrdersRange;
  /** First and last Bahrain day of the period, both included. */
  from: string;
  to: string;
  now: string;
  live: LiveTable[];
  summary: OrdersSummary;
  top: TopDish[];
  tables: BusyTable[];
};

export const TOP_DISHES = 15;
export const BUSY_TABLES = 10;

const minutesBetween = (from: string, to: number) => Math.max(0, Math.floor((to - Date.parse(from)) / 60_000));

/** The dishes of one round, added up per name, in the order they were ordered. */
function dishesOf(lines: ItemRow[]): Dish[] {
  const out = new Map<string, Dish>();
  for (const l of lines) {
    const d = out.get(l.name_en) ?? { name: l.name_en, nameAr: l.name_ar ?? null, qty: 0 };
    d.qty += Number(l.qty);
    out.set(l.name_en, d);
  }
  return [...out.values()];
}

const money = (lines: ItemRow[]) => lines.reduce((s, l) => s + Number(l.price_fils) * Number(l.qty), 0);

function linesByOrder(items: ItemRow[]) {
  const by = new Map<string, ItemRow[]>();
  for (const l of items) {
    const list = by.get(l.order_id);
    if (list) list.push(l); else by.set(l.order_id, [l]);
  }
  return by;
}

const byTime = (a: { created_at: string }, b: { created_at: string }) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0);

/**
 * Tables with a bill open right now. A table shows when its open bill has at least one round that was not cancelled.
 * Loudest first: most rounds not served yet, then the longest wait, then the table name.
 */
export function liveTables(openTabs: TabRow[], orders: OrderRow[], items: ItemRow[], labels: Map<string, string>, now: number): LiveTable[] {
  const lines = linesByOrder(items);
  const out: LiveTable[] = [];
  for (const tab of openTabs) {
    const own = orders.filter((o) => o.tab_id === tab.id && o.status !== "cancelled").sort(byTime);
    if (!own.length) continue;
    const round = (o: OrderRow): LiveRound => ({ id: o.id, status: o.status, at: o.created_at, minutes: minutesBetween(o.created_at, now), dishes: dishesOf(lines.get(o.id) ?? []) });
    const waiting = own.filter((o) => WAITING.has(o.status)).map(round);
    const served = own.filter((o) => o.status === "served").map(round);
    out.push({
      table: labels.get(tab.table_id) ?? "?",
      openedAt: tab.opened_at,
      waiting,
      served,
      totalFils: own.reduce((s, o) => s + money(lines.get(o.id) ?? []), 0),
      longestWait: waiting.length ? Math.max(...waiting.map((r) => r.minutes)) : 0,
    });
  }
  return out.sort((a, b) => b.waiting.length - a.waiting.length || b.longestWait - a.longestWait || a.table.localeCompare(b.table, "en", { numeric: true }));
}

const METHODS: PayMethod[] = ["cash", "card", "benefit", "tap", "mixed", "talabat", "keeta"];
const methodOf = (m: string | null | undefined): PayMethod => (METHODS as string[]).includes(m ?? "") ? (m as PayMethod) : "unknown";

/**
 * The period's figures.
 * - `orders`: every round sent in the period (from `since` on), cancelled ones counted apart.
 * - `closedTabs`: bills paid in the period; `closedOrders` are ALL the rounds on those bills (a bill opened before the
 *   period started still counts in full on the day it was paid).
 * - Money is what the dishes on the bill came to, cancelled rounds left out.
 */
export function ordersSummary(input: {
  range: OrdersRange;
  now: number;
  orders: OrderRow[];
  items: ItemRow[];
  closedTabs: TabRow[];
  closedOrders: OrderRow[];
  labels: Map<string, string>;
}): Pick<OrdersView, "summary" | "top" | "tables" | "from" | "to"> {
  const since = rangeStart(input.range, input.now);
  const lines = linesByOrder(input.items);
  const inRange = input.orders.filter((o) => Date.parse(o.created_at) >= since && Date.parse(o.created_at) <= input.now);
  const live = inRange.filter((o) => o.status !== "cancelled");
  const cancelled = inRange.length - live.length;

  // Most sold: per dish name, quantities and money added up, cancelled rounds left out.
  const dishes = new Map<string, TopDish>();
  let dishCount = 0;
  for (const o of live) {
    for (const l of lines.get(o.id) ?? []) {
      const d = dishes.get(l.name_en) ?? { name: l.name_en, nameAr: l.name_ar ?? null, qty: 0, fils: 0 };
      d.qty += Number(l.qty);
      d.fils += Number(l.price_fils) * Number(l.qty);
      if (!d.nameAr && l.name_ar) d.nameAr = l.name_ar;
      dishes.set(l.name_en, d);
      dishCount += Number(l.qty);
    }
  }
  const top = [...dishes.values()].sort((a, b) => b.qty - a.qty || b.fils - a.fils || a.name.localeCompare(b.name)).slice(0, TOP_DISHES);

  // Busiest tables: rounds sent from each table, and what those rounds came to.
  const perTable = new Map<string, BusyTable>();
  for (const o of live) {
    const label = input.labels.get(o.table_id) ?? "?";
    const row = perTable.get(label) ?? { table: label, orders: 0, fils: 0 };
    row.orders += 1;
    row.fils += money(lines.get(o.id) ?? []);
    perTable.set(label, row);
  }
  const tables = [...perTable.values()].sort((a, b) => b.orders - a.orders || b.fils - a.fils || a.table.localeCompare(b.table, "en", { numeric: true })).slice(0, BUSY_TABLES);

  // Time to serve: from the round being sent to staff marking it served. Rounds with no serve time are left out.
  const waits = live
    .filter((o) => o.status === "served" && o.served_at && Date.parse(o.served_at) >= Date.parse(o.created_at))
    .map((o) => (Date.parse(o.served_at!) - Date.parse(o.created_at)) / 60_000);
  const avgServeMinutes = waits.length ? Math.round(waits.reduce((s, x) => s + x, 0) / waits.length) : null;

  // Bills closed in the period, and how they were paid.
  const closed = input.closedTabs.filter((t) => t.status === "paid" && t.closed_at && Date.parse(t.closed_at) >= since && Date.parse(t.closed_at) <= input.now);
  const tabFils = new Map<string, number>();
  for (const o of input.closedOrders) {
    if (o.status === "cancelled" || !o.tab_id) continue;
    tabFils.set(o.tab_id, (tabFils.get(o.tab_id) ?? 0) + money(lines.get(o.id) ?? []));
  }
  const methods = new Map<PayMethod, { method: PayMethod; bills: number; fils: number }>();
  let billsFils = 0;
  for (const t of closed) {
    const fils = tabFils.get(t.id) ?? 0;
    billsFils += fils;
    const m = methodOf(t.paid_method);
    const row = methods.get(m) ?? { method: m, bills: 0, fils: 0 };
    row.bills += 1;
    row.fils += fils;
    methods.set(m, row);
  }

  return {
    from: dayKey(since),
    to: dayKey(input.now),
    summary: {
      orders: live.length,
      dishes: dishCount,
      bills: closed.length,
      billsFils,
      avgBillFils: closed.length ? Math.round(billsFils / closed.length) : null,
      avgServeMinutes,
      servedTimed: waits.length,
      cancelled,
      byMethod: [...methods.values()].sort((a, b) => b.bills - a.bills || b.fils - a.fils),
    },
    top,
    tables,
  };
}
