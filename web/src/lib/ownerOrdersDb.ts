import "server-only";
import { db } from "./supabase";
import { must } from "./must";
import { liveTables, ordersSummary, rangeStart, type ItemRow, type OrderRow, type OrdersRange, type OrdersView, type TabRow } from "./ownerOrders";

/** Supabase answers at most 1000 rows per request: longer reads go page by page. */
const PAGE = 1000;
/** Hard stop at 50,000 rows a read, so a runaway read fails loudly instead of showing short totals. */
const MAX_PAGES = 50;
/** Order ids per `in (...)` filter, to keep each request's address short. */
const CHUNK = 150;

type Page = PromiseLike<{ data: unknown; error: { message: string } | null }>;

export async function allRows<T>(page: (from: number, to: number) => Page): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < MAX_PAGES; i++) {
    const part = (must(await page(i * PAGE, i * PAGE + PAGE - 1)) ?? []) as T[];
    out.push(...part);
    if (part.length < PAGE) return out;
  }
  throw new Error("Too many rows to add up here.");
}

export async function inChunks<T>(ids: string[], read: (chunk: string[]) => Promise<T[]>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += CHUNK) out.push(...(await read(ids.slice(i, i + CHUNK))));
  return out;
}

const ORDER_COLS = "id, table_id, tab_id, status, created_at, served_at";
const ITEM_COLS = "order_id, name_en, name_ar, price_fils, qty";
const TAB_COLS = "id, table_id, status, paid_method, opened_at, closed_at";

/** Everything the Orders section shows, for one venue and one period. Reads only. */
export async function readOwnerOrders(venueId: string, range: OrdersRange, now = Date.now()): Promise<OrdersView> {
  const sinceIso = new Date(rangeStart(range, now)).toISOString();
  const d = () => db();

  // Table names, switched-off tables included, so past orders keep their name.
  const tables = must(await d().from("venue_tables").select("id, label").eq("venue_id", venueId)) as { id: string; label: string }[];
  const labels = new Map(tables.map((t) => [t.id, t.label]));

  const [openTabs, closedTabs, recent] = await Promise.all([
    allRows<TabRow>((f, t) => d().from("tabs").select(TAB_COLS).eq("venue_id", venueId).eq("status", "open").order("opened_at").range(f, t)),
    allRows<TabRow>((f, t) => d().from("tabs").select(TAB_COLS).eq("venue_id", venueId).eq("status", "paid").gte("closed_at", sinceIso).order("closed_at").range(f, t)),
    allRows<OrderRow>((f, t) => d().from("orders").select(ORDER_COLS).eq("venue_id", venueId).gte("created_at", sinceIso).order("created_at").range(f, t)),
  ]);

  // Rounds on open bills and on bills closed in the period that were sent before it started (a late-night bill).
  const known = new Set(recent.map((o) => o.id));
  const tabIds = [...new Set([...openTabs, ...closedTabs].map((t) => t.id))];
  const older = (await inChunks(tabIds, (chunk) =>
    allRows<OrderRow>((f, t) => d().from("orders").select(ORDER_COLS).eq("venue_id", venueId).in("tab_id", chunk).order("created_at").range(f, t)),
  )).filter((o) => !known.has(o.id));
  const orders = [...recent, ...older];

  const items = await inChunks(orders.map((o) => o.id), (chunk) =>
    allRows<ItemRow>((f, t) => d().from("order_items").select(ITEM_COLS).eq("venue_id", venueId).in("order_id", chunk).order("created_at").range(f, t)),
  );

  const closedIds = new Set(closedTabs.map((t) => t.id));
  return {
    range,
    now: new Date(now).toISOString(),
    live: liveTables(openTabs, orders, items, labels, now),
    ...ordersSummary({ range, now, orders: recent, items, closedTabs, closedOrders: orders.filter((o) => o.tab_id && closedIds.has(o.tab_id)), labels }),
  };
}

/** Only the tables with something open right now: what the screen re-reads every 15 seconds. */
export async function readLiveOrders(venueId: string, now = Date.now()): Promise<Pick<OrdersView, "live" | "now">> {
  const d = () => db();
  const tables = must(await d().from("venue_tables").select("id, label").eq("venue_id", venueId)) as { id: string; label: string }[];
  const openTabs = await allRows<TabRow>((f, t) => d().from("tabs").select(TAB_COLS).eq("venue_id", venueId).eq("status", "open").order("opened_at").range(f, t));
  const orders = await inChunks(openTabs.map((t) => t.id), (chunk) =>
    allRows<OrderRow>((f, t) => d().from("orders").select(ORDER_COLS).eq("venue_id", venueId).in("tab_id", chunk).order("created_at").range(f, t)),
  );
  const items = await inChunks(orders.map((o) => o.id), (chunk) =>
    allRows<ItemRow>((f, t) => d().from("order_items").select(ITEM_COLS).eq("venue_id", venueId).in("order_id", chunk).order("created_at").range(f, t)),
  );
  return { now: new Date(now).toISOString(), live: liveTables(openTabs, orders, items, new Map(tables.map((t) => [t.id, t.label])), now) };
}
