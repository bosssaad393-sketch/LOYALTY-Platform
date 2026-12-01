import "server-only";
import { db } from "../supabase";

// A party moves to another table: their open bill, its rounds and its calls go with them (Saad, 2026-12-01).

type Raw = Record<string, unknown>;
export type MoveResult = { ok: true; from: string; to: string } | { ok: false; why: "not_found" | "same" | "busy" };

/**
 * Moves the open tab `tabId` to `toTableId`. Both must belong to `venueId`; the destination must be an active table
 * with no open bill of its own (two parties never share a bill by accident). The rounds and open calls follow the tab.
 * The database allows one open bill per table, so two cashiers moving to the same table at once cannot both win.
 */
export async function moveTab(venueId: string, tabId: string, toTableId: string): Promise<MoveResult> {
  const tab = ((await db().from("tabs").select("id, table_id").eq("id", tabId).eq("venue_id", venueId).eq("status", "open").maybeSingle()).data ?? null) as Raw | null;
  if (!tab) return { ok: false, why: "not_found" };
  if (String(tab.table_id) === toTableId) return { ok: false, why: "same" };
  const tables = ((await db().from("venue_tables").select("id, label").eq("venue_id", venueId).eq("active", true).in("id", [String(tab.table_id), toTableId])).data ?? []) as Raw[];
  const from = tables.find((t) => t.id === tab.table_id), to = tables.find((t) => t.id === toTableId);
  if (!to) return { ok: false, why: "not_found" };
  const taken = ((await db().from("tabs").select("id").eq("table_id", toTableId).eq("venue_id", venueId).eq("status", "open").limit(1)).data ?? []) as Raw[];
  if (taken.length) return { ok: false, why: "busy" };
  const moved = await db().from("tabs").update({ table_id: toTableId }).eq("id", tabId).eq("venue_id", venueId).eq("status", "open").select("id");
  if (moved.error) {
    if (moved.error.code === "23505") return { ok: false, why: "busy" };
    throw moved.error;
  }
  if (!((moved.data ?? []) as Raw[]).length) return { ok: false, why: "not_found" };
  const o = await db().from("orders").update({ table_id: toTableId }).eq("tab_id", tabId).eq("venue_id", venueId);
  if (o.error) throw o.error;
  const r = await db().from("table_requests").update({ table_id: toTableId }).eq("tab_id", tabId).eq("venue_id", venueId);
  if (r.error) throw r.error;
  return { ok: true, from: String(from?.label ?? ""), to: String(to.label) };
}
