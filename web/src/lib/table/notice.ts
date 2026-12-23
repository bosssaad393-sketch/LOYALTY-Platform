import "server-only";
import { db } from "../supabase";

// Slips the kitchen prints besides a new round: an order that was CHANGED (only what differs) and a party that MOVED
// table. Kept in the activity log (audit_log, action "kitchen_notice"), so no database change is needed. Every read and
// write is filtered by the venue.

export type Notice =
  | { kind: "changed"; table: string; round: number | null; added: { name: string; nameAr: string | null; qty: number }[]; removed: { name: string; nameAr: string | null; qty: number }[]; changed: { name: string; nameAr: string | null; from: number; to: number }[] }
  | { kind: "moved"; from: string; to: string };

export async function recordNotice(venueId: string, actor: string, n: Notice): Promise<void> {
  try {
    await db().from("audit_log").insert({ venue_id: venueId, actor, action: "kitchen_notice", detail: n });
  } catch (e) {
    console.error("notice log failed", e instanceof Error ? e.message : e);
  }
}

type Row = { id: string | number; created_at: string; detail: Notice };
const asNotice = (r: Row) => ({ id: String(r.id), at: r.created_at, ...r.detail });
export type StoredNotice = ReturnType<typeof asNotice>;

/** The slips of the last `minutes` minutes, oldest first. */
export async function recentNotices(venueId: string, minutes = 30): Promise<StoredNotice[]> {
  const since = new Date(Date.now() - minutes * 60_000).toISOString();
  const r = await db().from("audit_log").select("id, created_at, detail").eq("venue_id", venueId).eq("action", "kitchen_notice").gte("created_at", since).order("created_at").limit(40);
  if (r.error) return [];
  return ((r.data ?? []) as Row[]).map(asNotice);
}

export async function noticeById(venueId: string, id: string): Promise<StoredNotice | null> {
  const r = await db().from("audit_log").select("id, created_at, detail").eq("venue_id", venueId).eq("action", "kitchen_notice").eq("id", id).maybeSingle();
  return r.error || !r.data ? null : asNotice(r.data as Row);
}
