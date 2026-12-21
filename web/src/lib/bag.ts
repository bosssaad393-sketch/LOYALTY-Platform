import "server-only";
import { db } from "./supabase";
import type { Staff } from "./staffAuth";
import { missing } from "./till/store";

// The delivery-bag card (0058): a QR card in Talabat and Keeta bags that opens the venue's own join page through
// /bag/<venue>, so the owner sees scans, guests who joined from a bag, and how many of them came back.

/** One scan. Never fails the guest's redirect: a database without 0058 simply does not count. */
export async function bagScan(venueId: string): Promise<void> {
  await Promise.resolve(db().rpc("bag_scan", { p_venue: venueId })).catch(() => undefined);
}

/** Marks a new card as joined from a bag. Best effort (a database without 0058 keeps the card, unmarked). */
export async function markBagCard(venueId: string, cardId: string): Promise<void> {
  await Promise.resolve(db().from("cards").update({ came_from: "bag" }).eq("id", cardId).eq("venue_id", venueId)).catch(() => undefined);
}

export async function bagOfferOf(venueId: string): Promise<string | null> {
  const r = await db().from("venues").select("bag_offer").eq("id", venueId).maybeSingle();
  return r.error ? null : ((r.data as { bag_offer?: string | null } | null)?.bag_offer ?? null) || null;
}

export type BagStats = { ready: boolean; scans30: number; joined: number; cameBack: number; offer: string | null };

/** Last 30 days of scans, and every guest who joined from a bag: how many have at least one visit since. */
export async function bagStats(venueId: string, now = new Date()): Promise<BagStats> {
  const since = new Date(now.getTime() + 3 * 3600_000 - 29 * 86_400_000).toISOString().slice(0, 10);
  const scans = await db().from("bag_scans").select("scans, day").eq("venue_id", venueId).gte("day", since);
  if (scans.error) {
    if (missing(scans.error)) return { ready: false, scans30: 0, joined: 0, cameBack: 0, offer: null };
    throw new Error(scans.error.message);
  }
  const cards = await db().from("cards").select("id, visits").eq("venue_id", venueId).eq("came_from", "bag");
  if (cards.error) throw new Error(cards.error.message);
  const list = (cards.data ?? []) as { id: string; visits: number | null }[];
  return {
    ready: true,
    scans30: (scans.data ?? []).reduce((n, r) => n + Number((r as { scans: number }).scans ?? 0), 0),
    joined: list.length,
    cameBack: list.filter((c) => Number(c.visits ?? 0) > 0).length,
    offer: await bagOfferOf(venueId),
  };
}

/** Owner only: the line printed on the card, in their own words (empty = none). */
export async function setBagOffer(staff: Staff, offer: string): Promise<"ok" | "not_ready"> {
  const r = await db().from("venues").update({ bag_offer: offer.trim() || null }).eq("id", staff.venueId).select("id");
  if (r.error) { if (missing(r.error)) return "not_ready"; throw new Error(r.error.message); }
  await db().from("audit_log").insert({ venue_id: staff.venueId, actor: staff.id, action: "bag_offer_set", detail: {} });
  return "ok";
}
