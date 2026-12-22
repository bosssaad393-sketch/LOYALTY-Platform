import "server-only";
import { db } from "../supabase";
import { filsMoney } from "../format";

// What staff and the till do with tables, written to the owner's activity log (audit_log): an order taken, served or
// cancelled, a call answered, a bill closed and how it was paid. Best effort: a log line that cannot be written never
// stops the action it describes.

export type TableAction = "order_placed" | "order_taken" | "order_served" | "order_cancelled" | "call_answered" | "bill_closed" | "bill_part_paid" | "table_moved" | "guest_added" | "order_fired";
type Where = { tableId?: string; orderId?: string; tabId?: string; requestId?: string };
type Raw = Record<string, unknown>;

const one = async (table: string, id: string, venueId: string, columns: string) =>
  ((await db().from(table).select(columns).eq("id", id).eq("venue_id", venueId).maybeSingle()).data ?? null) as Raw | null;

/** What a tab came to: every dish on its rounds that were not cancelled. Zero when it cannot be read. */
async function tabTotalFils(venueId: string, tabId: string): Promise<number> {
  const orders = ((await db().from("orders").select("id, status").eq("tab_id", tabId).eq("venue_id", venueId)).data ?? []) as Raw[];
  const live = orders.filter((o) => o.status !== "cancelled").map((o) => String(o.id));
  if (!live.length) return 0;
  const lines = ((await db().from("order_items").select("price_fils, qty").eq("venue_id", venueId).in("order_id", live)).data ?? []) as Raw[];
  return lines.reduce((sum, l) => sum + (Number(l.price_fils) || 0) * (Number(l.qty) || 0), 0);
}

/**
 * Writes one line. `actor` is the staff member's id, or "guest" for an order sent from a table's own code.
 * The table is found from whichever id is given; `extra` is kept as it is (for example { method: "card" }).
 */
export async function logTable(venueId: string, actor: string, action: TableAction, where: Where, extra: Raw = {}): Promise<void> {
  try {
    let tableId = where.tableId ?? null;
    const detail: Raw = { ...extra };
    if (where.orderId) {
      const o = await one("orders", where.orderId, venueId, "table_id, created_at, served_at");
      tableId ??= o ? String(o.table_id) : null;
      detail.order = where.orderId;
      // How long the table waited for this round: from the order being sent to it being marked served.
      if (action === "order_served") {
        const sent = Date.parse(String(o?.created_at ?? "")), done = Date.parse(String(o?.served_at ?? "")) || Date.now();
        if (Number.isFinite(sent) && done >= sent) detail.minutes = Math.round((done - sent) / 60_000);
      }
    }
    if (where.requestId) { const r = await one("table_requests", where.requestId, venueId, "table_id, kind"); tableId ??= r ? String(r.table_id) : null; if (r) detail.kind = String(r.kind); }
    if (where.tabId) {
      const t = await one("tabs", where.tabId, venueId, "table_id, opened_at, closed_at");
      tableId ??= t ? String(t.table_id) : null;
      detail.tab = where.tabId;
      if (action === "bill_closed") {
        detail.total = filsMoney(await tabTotalFils(venueId, where.tabId));
        // How long the table took to pay: from its first order (the tab opening) to the bill being closed.
        const opened = Date.parse(String(t?.opened_at ?? "")), closed = Date.parse(String(t?.closed_at ?? "")) || Date.now();
        if (Number.isFinite(opened) && closed >= opened) detail.minutes = Math.round((closed - opened) / 60_000);
      }
    }
    if (tableId) { const t = await one("venue_tables", tableId, venueId, "label"); if (t) detail.table = String(t.label); }
    await db().from("audit_log").insert({ venue_id: venueId, actor, action, detail });
  } catch (e) {
    console.error("table log failed", e instanceof Error ? e.message : e);
  }
}
