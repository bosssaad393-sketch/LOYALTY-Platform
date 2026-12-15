import "server-only";
import { must } from "./must";
import { db } from "./supabase";
import { cardNames } from "./table/points";
import { feedbackView, type FeedbackView } from "./feedbackRules";

// Feedback from the counter page (migration 0018). Only a guest holding this venue's card can send it; the route checks that.

type Row = { id: string; card_id: string | null; rating: number; message: string | null; created_at: string; table_label?: string | null; tab_id?: string | null; contact_name?: string | null; contact_phone?: string | null };

/** `cardId` is null for a guest without a card (0040); `table` is the label of the table it was sent from, when known. */
export async function addFeedback(venueId: string, cardId: string | null, rating: number, message: string, table: string | null = null,
  extra: { tabId?: string | null; name?: string; phone?: string } = {}): Promise<void> {
  const row: Record<string, unknown> = {
    venue_id: venueId, card_id: cardId, rating, message: message || null,
    ...(extra.tabId ? { tab_id: extra.tabId } : {}), ...(extra.name ? { contact_name: extra.name } : {}), ...(extra.phone ? { contact_phone: extra.phone } : {}),
  };
  const saved = await db().from("feedback").insert(table ? { ...row, table_label: table } : row);
  // A database without 0040 has no place for the table: the note is still kept.
  if (saved.error && table && /table_label/.test(saved.error.message ?? "")) { must(await db().from("feedback").insert(row)); return; }
  must(saved);
}

/** The latest 200, with the guest's first name only (never a phone or email). */
export async function listFeedback(venueId: string): Promise<FeedbackView> {
  let got = await db().from("feedback").select("id, card_id, rating, message, created_at, table_label, tab_id, contact_name, contact_phone").eq("venue_id", venueId).order("created_at", { ascending: false }).limit(200);
  if (got.error) got = await db().from("feedback").select("id, card_id, rating, message, created_at").eq("venue_id", venueId).order("created_at", { ascending: false }).limit(200) as typeof got;
  const rows = must(got) as Row[];
  const names = await cardNames(venueId, [...new Set(rows.map((r) => r.card_id).filter((c): c is string => Boolean(c)))]);
  const ordered = await orderedOn(venueId, [...new Set(rows.map((r) => r.tab_id).filter((c): c is string => Boolean(c)))]);
  return feedbackView(rows.map((r) => ({
    id: r.id, rating: r.rating, message: r.message ?? "", firstName: r.card_id ? names.get(r.card_id) ?? null : null, createdAt: r.created_at, table: r.table_label ?? null,
    ordered: r.tab_id ? ordered.get(r.tab_id) ?? [] : undefined, contactName: r.contact_name ?? null, contactPhone: r.contact_phone ?? null,
  })));
}

/** Each bill's dishes as "2× Lava (spicy)", rounds the guest or staff did not cancel. */
async function orderedOn(venueId: string, tabIds: string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (!tabIds.length) return out;
  const orders = must(await db().from("orders").select("id, tab_id, status").eq("venue_id", venueId).in("tab_id", tabIds)) as { id: string; tab_id: string; status: string }[];
  const live = orders.filter((o) => o.status !== "cancelled");
  if (!live.length) return out;
  const tabOf = new Map(live.map((o) => [o.id, o.tab_id]));
  const lines = must(await db().from("order_items").select("order_id, name_en, qty, note").eq("venue_id", venueId).in("order_id", live.map((o) => o.id))) as { order_id: string; name_en: string; qty: number; note: string | null }[];
  for (const l of lines) {
    const tab = tabOf.get(l.order_id)!;
    out.set(tab, [...(out.get(tab) ?? []), `${l.qty}× ${l.name_en}${l.note ? ` (${l.note})` : ""}`]);
  }
  return out;
}
