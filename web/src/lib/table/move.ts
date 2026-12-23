import "server-only";
import { db } from "../supabase";
import { must } from "../must";
import { missing } from "../till/store";

// A party moves to another table: their open bill, its rounds and its calls go with them (Saad, 2026-12-01).
// If the new table already has a bill, staff can join the two into one (Saad, 2026-12-12: "the customer sits outside and
// orders, and he changes tables").

type Raw = Record<string, unknown>;

/** Rows of a query on a table a newer migration adds; null when the database does not have it yet. */
async function optional(q: PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }>): Promise<Raw[] | null> {
  const r = await q;
  if (r.error) {
    if (missing(r.error)) return null;
    throw new Error(r.error.message ?? "database error");
  }
  return (r.data ?? []) as Raw[];
}
export type MoveResult =
  | { ok: true; from: string; to: string; joined: boolean }
  | { ok: false; why: "not_found" | "same" | "busy" | "paying" | "two_cards" };

/** Payments that are not a failed attempt: money taken, a card page open, or one a person must check. */
const LIVE_PAYMENT = ["initiated", "captured", "review"];

/**
 * Moves the open tab `tabId` to `toTableId`. Both must belong to `venueId` and the destination must be an active table.
 * The rounds and open calls follow the tab. The database allows one open bill per table, so two cashiers moving to the
 * same table at once cannot both win.
 *
 * When the destination already has an open bill: without `join` the answer is "busy" (two parties never share a bill by
 * accident). With `join` the moving bill's rounds, calls and failed card attempts become part of the destination's bill,
 * and the emptied bill is removed. A join is refused while either bill has a card payment taken, open or under review
 * (money must never move between bills), or when the moving bill already has till money on it (a part payment), and when each bill carries a different guest card (points go to one card only).
 */
export async function moveTab(venueId: string, tabId: string, toTableId: string, join = false): Promise<MoveResult> {
  const tab = ((await db().from("tabs").select("id, table_id, card_id").eq("id", tabId).eq("venue_id", venueId).eq("status", "open").maybeSingle()).data ?? null) as Raw | null;
  if (!tab) return { ok: false, why: "not_found" };
  if (String(tab.table_id) === toTableId) return { ok: false, why: "same" };
  const tables = ((await db().from("venue_tables").select("id, label").eq("venue_id", venueId).eq("active", true).in("id", [String(tab.table_id), toTableId])).data ?? []) as Raw[];
  const from = tables.find((t) => t.id === tab.table_id), to = tables.find((t) => t.id === toTableId);
  if (!to) return { ok: false, why: "not_found" };
  const taken = ((await db().from("tabs").select("id, card_id").eq("table_id", toTableId).eq("venue_id", venueId).eq("status", "open").limit(1)).data ?? []) as Raw[];
  if (taken.length) {
    if (!join) return { ok: false, why: "busy" };
    const r = await joinTabs(venueId, tab, taken[0], toTableId);
    return r === "ok" ? { ok: true, from: String(from?.label ?? ""), to: String(to.label), joined: true } : { ok: false, why: r };
  }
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
  return { ok: true, from: String(from?.label ?? ""), to: String(to.label), joined: false };
}

/** Folds the open tab `src` into the open tab `dst` on `toTableId`. */
async function joinTabs(venueId: string, src: Raw, dst: Raw, toTableId: string): Promise<"ok" | "paying" | "two_cards" | "not_found"> {
  const srcId = String(src.id), dstId = String(dst.id);
  const live = must(await db().from("payments").select("id").eq("venue_id", venueId).in("tab_id", [srcId, dstId]).in("status", LIVE_PAYMENT).limit(1)) as Raw[];
  if (live.length) return "paying";
  // Till money already taken on the moving bill (a part payment) stays on that bill: money never moves between bills.
  const tillPaid = await db().from("till_payments").select("id").eq("venue_id", venueId).eq("tab_id", srcId).limit(1);
  if (tillPaid.error && !missing(tillPaid.error)) throw new Error(tillPaid.error.message);
  if (((tillPaid.data ?? []) as Raw[]).length) return "paying";
  const srcCard = (src.card_id as string | null) ?? null, dstCard = (dst.card_id as string | null) ?? null;
  if (srcCard && dstCard && srcCard !== dstCard) return "two_cards";
  // The moving guest's card goes with them when the other bill has none.
  if (srcCard && !dstCard) must(await db().from("tabs").update({ card_id: srcCard }).eq("id", dstId).eq("venue_id", venueId).eq("status", "open").is("card_id", null).select("id"));

  // Close the moving bill first, so nothing new can land on it while its rounds move. It is removed below; if that
  // step fails it stays as an empty closed bill with no card and no points, never as money.
  const now = new Date().toISOString();
  const closed = must(await db().from("tabs").update({ status: "paid", paid_method: null, closed_at: now, card_id: null, points_added: 0 }).eq("id", srcId).eq("venue_id", venueId).eq("status", "open").select("id")) as Raw[];
  if (!closed.length) return "not_found";

  must(await db().from("orders").update({ tab_id: dstId, table_id: toTableId }).eq("tab_id", srcId).eq("venue_id", venueId).select("id"));
  // One open call of each kind per bill: a call the other table already has open is marked answered, not doubled.
  const dstOpen = new Set((must(await db().from("table_requests").select("kind").eq("tab_id", dstId).eq("venue_id", venueId).is("handled_at", null)) as Raw[]).map((r) => String(r.kind)));
  const srcCalls = must(await db().from("table_requests").select("id, kind, handled_at").eq("tab_id", srcId).eq("venue_id", venueId)) as Raw[];
  for (const c of srcCalls) {
    const dup = c.handled_at == null && dstOpen.has(String(c.kind));
    must(await db().from("table_requests").update(dup ? { tab_id: dstId, table_id: toTableId, handled_at: now } : { tab_id: dstId, table_id: toTableId }).eq("id", String(c.id)).eq("venue_id", venueId).select("id"));
  }
  must(await db().from("payments").update({ tab_id: dstId }).eq("tab_id", srcId).eq("venue_id", venueId).select("id"));
  must(await db().from("feedback").update({ tab_id: dstId }).eq("tab_id", srcId).eq("venue_id", venueId).select("id"));
  // Voids and discounts follow their dishes (0048); without this the delete below would fail (0055) or, before 0055,
  // silently take them with it.
  await optional(db().from("tab_adjustments").update({ tab_id: dstId }).eq("tab_id", srcId).eq("venue_id", venueId).select("id"));
  // Guest cards on the moving bill (0053) join the other bill, once each.
  const have = new Set(((await optional(db().from("tab_guests").select("card_id").eq("tab_id", dstId).eq("venue_id", venueId))) ?? []).map((g) => String(g.card_id)));
  for (const g of (await optional(db().from("tab_guests").select("card_id").eq("tab_id", srcId).eq("venue_id", venueId))) ?? []) {
    if (have.has(String(g.card_id))) continue;
    await optional(db().from("tab_guests").update({ tab_id: dstId }).eq("tab_id", srcId).eq("card_id", String(g.card_id)).eq("venue_id", venueId).select("card_id"));
  }

  // Remove the emptied bill only if nothing is left on it.
  const left = must(await db().from("orders").select("id").eq("tab_id", srcId).eq("venue_id", venueId).limit(1)) as Raw[];
  if (!left.length) must(await db().from("tabs").delete().eq("id", srcId).eq("venue_id", venueId).eq("status", "paid").select("id"));
  return "ok";
}
