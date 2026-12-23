import "server-only";
import { randomBytes } from "node:crypto";
import { must } from "../must";
import { db } from "../supabase";
import { awayLabel, type AwayChannel, type AwayDetails, type AwayRow } from "./away";

// Pick-up and delivery-app orders (0046). Every read and write filters by the signed-in staff member's venue.

/**
 * Opens an order that is not for a table: a hidden table (never listed, so never on the floor plan or a move target)
 * and its details. Answers the hidden table's id; the caller then places the first round on it like on any table.
 */
export async function startAwayOrder(venueId: string, d: AwayDetails, staffId: string): Promise<{ id: string; label: string }> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const last = must(await db().from("away_orders").select("no").eq("venue_id", venueId).eq("channel", d.channel).order("no", { ascending: false }).limit(1)) as { no: number }[];
    const no = (last[0]?.no ?? 0) + 1 + attempt;
    const label = awayLabel(d.channel, no);
    const made = await db().from("venue_tables").insert({ venue_id: venueId, label, token: randomBytes(18).toString("base64url"), active: false, kind: "away" }).select("id").single();
    // 23505: another till took this number a moment ago; try the next one.
    if (made.error) { if ((made.error as { code?: string }).code === "23505") continue; throw new Error(made.error.message); }
    const id = (made.data as { id: string }).id;
    const { error } = await db().from("away_orders").insert({ venue_id: venueId, table_id: id, channel: d.channel, no, ref: d.ref, name: d.name, phone: d.phone, note: d.note, created_by: staffId });
    if (error) {
      await db().from("venue_tables").delete().eq("id", id).eq("venue_id", venueId);
      if ((error as { code?: string }).code === "23505") continue;
      throw new Error(error.message);
    }
    return { id, label };
  }
  throw new Error("Could not number the order. Try again.");
}

type Raw = { table_id: string; channel: AwayChannel; no: number; ref: string | null; name: string | null; phone: string | null; note: string | null };

/** The orders behind these hidden tables. Empty on a database without 0046. */
export async function awayRows(venueId: string, tables: { id: string; label: string }[]): Promise<AwayRow[]> {
  if (!tables.length) return [];
  const { data, error } = await db().from("away_orders").select("table_id, channel, no, ref, name, phone, note").eq("venue_id", venueId).in("table_id", tables.map((t) => t.id));
  if (error || !data) return [];
  const labelOf = new Map(tables.map((t) => [t.id, t.label]));
  return (data as Raw[]).map((r) => ({ id: r.table_id, label: labelOf.get(r.table_id) ?? "?", channel: r.channel, no: r.no, ref: r.ref, name: r.name, phone: r.phone, note: r.note }));
}

/** The channel behind a tab, or null for an ordinary table (or a database without 0046). */
export async function awayChannelOfTab(venueId: string, tabId: string): Promise<AwayChannel | null> {
  const tab = must(await db().from("tabs").select("table_id").eq("id", tabId).eq("venue_id", venueId).maybeSingle()) as { table_id: string } | null;
  if (!tab) return null;
  const { data, error } = await db().from("away_orders").select("channel").eq("venue_id", venueId).eq("table_id", tab.table_id).maybeSingle();
  return error || !data ? null : (data as { channel: AwayChannel }).channel;
}

/** A hidden order still open for more dishes: it exists in this venue and its bill is not closed yet. */
export async function openAwayTable(venueId: string, tableId: string): Promise<{ id: string; venueId: string } | null> {
  const { data, error } = await db().from("away_orders").select("table_id").eq("venue_id", venueId).eq("table_id", tableId).maybeSingle();
  if (error || !data) return null;
  const closed = must(await db().from("tabs").select("id").eq("venue_id", venueId).eq("table_id", tableId).eq("status", "paid").limit(1)) as unknown[];
  return closed.length ? null : { id: tableId, venueId };
}
