import "server-only";
import { db } from "../supabase";
import { must } from "../must";
import { kitchenWait, pairsFrom, type KitchenWait } from "./upsell";

const DAYS = 60;

/** Dishes often ordered together at this venue, from the last 60 days of rounds (cancelled rounds left out). */
export async function venuePairs(venueId: string, now = new Date()): Promise<Record<string, string[]>> {
  const since = new Date(now.getTime() - DAYS * 86_400_000).toISOString();
  const orders = must(await db().from("orders").select("id, status").eq("venue_id", venueId).gte("created_at", since).limit(5000)) as { id: string; status: string }[];
  const live = new Set(orders.filter((o) => o.status !== "cancelled").map((o) => o.id));
  if (!live.size) return {};
  const lines = must(await db().from("order_items").select("order_id, item_id").eq("venue_id", venueId).gte("created_at", since).limit(20000)) as { order_id: string; item_id: string | null }[];
  return pairsFrom(lines.filter((l) => live.has(l.order_id)));
}

/** The kitchen wait right now, from today's rounds. */
export async function venueWait(venueId: string, now = new Date()): Promise<KitchenWait> {
  const since = new Date(now.getTime() - 4 * 3600_000).toISOString();
  const orders = must(await db().from("orders").select("created_at, ready_at, status").eq("venue_id", venueId).gte("created_at", since).limit(2000)) as { created_at: string; ready_at: string | null; status: string }[];
  return kitchenWait(orders, now);
}
