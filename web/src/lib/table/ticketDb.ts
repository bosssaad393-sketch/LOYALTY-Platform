import "server-only";
import { db } from "../supabase";
import { ownNote, type LineOption } from "./rules";

// The kitchen ticket (printed on the kitchen's 80 mm printer): one round, its table, time and dishes, optionally only
// the dishes of some menu sections (a station: the grill prints grills, the bar prints drinks). Venue-scoped.

export type TicketData = { table: string; at: string; source: string; round: number; lines: { qty: number; name: string; nameAr: string | null; note: string | null; options?: LineOption[]; seat?: number }[] };

export async function kitchenTicket(venueId: string, orderId: string, sections: string[] = []): Promise<TicketData | null> {
  const o = await db().from("orders").select("id, table_id, tab_id, source, created_at").eq("id", orderId).eq("venue_id", venueId).maybeSingle();
  if (o.error || !o.data) return null;
  const order = o.data as { table_id: string; tab_id: string; source: string; created_at: string };
  const [table, lines, rounds] = await Promise.all([
    db().from("venue_tables").select("label").eq("id", order.table_id).eq("venue_id", venueId).maybeSingle(),
    // The options as data and the seat (0063) when the database has them.
    db().from("order_items").select("item_id, name_en, name_ar, qty, note, options, seat").eq("venue_id", venueId).eq("order_id", orderId)
      .then((r) => (r.error ? db().from("order_items").select("item_id, name_en, name_ar, qty, note").eq("venue_id", venueId).eq("order_id", orderId) : r)),
    db().from("orders").select("id, created_at").eq("venue_id", venueId).eq("tab_id", order.tab_id).order("created_at"),
  ]);
  let rows = (lines.data ?? []) as { item_id: string | null; name_en: string; name_ar: string | null; qty: number; note: string | null; options?: LineOption[] | null; seat?: number | null }[];
  if (sections.length) {
    const ids = [...new Set(rows.map((l) => l.item_id).filter((x): x is string => !!x))];
    const cats = ids.length ? (((await db().from("menu_items").select("id, category_id").eq("venue_id", venueId).in("id", ids)).data ?? []) as { id: string; category_id: string }[]) : [];
    const catOf = new Map(cats.map((c) => [c.id, c.category_id]));
    // An extra made at another station is its own line, routed by its station (0063).
    rows = rows.filter((l) => sections.includes((l.item_id && catOf.get(l.item_id)) || l.options?.find((o) => o.cat)?.cat || ""));
  }
  const no = ((rounds.data ?? []) as { id: string }[]).findIndex((r) => r.id === orderId) + 1;
  return {
    table: String((table.data as { label?: string } | null)?.label ?? "?"), at: order.created_at, source: order.source, round: Math.max(1, no),
    lines: rows.map((l) => ({ qty: Number(l.qty), name: l.name_en, nameAr: l.name_ar, note: ownNote(l.note, l.options), ...(l.options?.length ? { options: l.options } : {}), ...(l.seat ? { seat: l.seat } : {}) })),
  };
}
