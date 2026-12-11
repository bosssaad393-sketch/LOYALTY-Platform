import { db } from "@/lib/supabase";
import { bahrainDayStart, DAY, withOwner } from "@/lib/ownerApi";
import { countToday, TODAY_DAYS, type FeedbackRow, type ItemRow, type OrderRow, type RequestRow, type TabRow } from "@/lib/ownerToday";

/**
 * The Overview for a venue with table service: tables open now, calls and orders waiting, today's menu sales,
 * how fast waiter calls are answered, tables per day, best sellers and the latest reviews. A venue with no tables
 * gets { tables: 0 } and the Overview leaves this out.
 */
export async function GET() {
  return withOwner(async (staff) => {
    const now = Date.now();
    const dayStart = bahrainDayStart(now);
    const since = new Date(dayStart - (TODAY_DAYS - 1) * DAY).toISOString();
    const v = staff.venueId;
    const [tables, tabs, orders, items, requests, feedback] = await Promise.all([
      db().from("venue_tables").select("id", { count: "exact", head: true }).eq("venue_id", v).eq("active", true),
      db().from("tabs").select("id, status, opened_at, closed_at").eq("venue_id", v).or(`opened_at.gte.${since},status.eq.open`).limit(5000),
      db().from("orders").select("id, status, created_at").eq("venue_id", v).gte("created_at", since).limit(5000),
      db().from("order_items").select("order_id, name_en, name_ar, qty, price_fils, created_at").eq("venue_id", v).gte("created_at", since).limit(10000),
      db().from("table_requests").select("kind, created_at, handled_at").eq("venue_id", v).gte("created_at", since).limit(5000),
      db().from("feedback").select("rating, message, table_label, created_at").eq("venue_id", v).order("created_at", { ascending: false }).limit(200),
    ]);
    if (tables.error) throw tables.error;
    const count = tables.count ?? 0;
    if (count === 0) return Response.json({ tables: 0 });
    for (const r of [tabs, orders, items, requests, feedback]) if (r.error) throw r.error;
    return Response.json(countToday({
      now,
      dayStart,
      tables: count,
      tabs: (tabs.data ?? []) as TabRow[],
      orders: (orders.data ?? []) as OrderRow[],
      items: ((items.data ?? []) as ItemRow[]).map((i) => ({ ...i, qty: Number(i.qty), price_fils: Number(i.price_fils) })),
      requests: (requests.data ?? []) as RequestRow[],
      feedback: (feedback.data ?? []) as FeedbackRow[],
    }));
  });
}
