import "server-only";
import { must } from "./must";
import { db } from "./supabase";
import { cardNames } from "./table/points";
import { feedbackView, type FeedbackView } from "./feedbackRules";

// Feedback from the counter page (migration 0018). Only a guest holding this venue's card can send it; the route checks that.

type Row = { id: string; card_id: string | null; rating: number; message: string | null; created_at: string; table_label?: string | null };

/** `cardId` is null for a guest without a card (0040); `table` is the label of the table it was sent from, when known. */
export async function addFeedback(venueId: string, cardId: string | null, rating: number, message: string, table: string | null = null): Promise<void> {
  const row: Record<string, unknown> = { venue_id: venueId, card_id: cardId, rating, message: message || null };
  const saved = await db().from("feedback").insert(table ? { ...row, table_label: table } : row);
  // A database without 0040 has no place for the table: the note is still kept.
  if (saved.error && table && /table_label/.test(saved.error.message ?? "")) { must(await db().from("feedback").insert(row)); return; }
  must(saved);
}

/** The latest 200, with the guest's first name only (never a phone or email). */
export async function listFeedback(venueId: string): Promise<FeedbackView> {
  let got = await db().from("feedback").select("id, card_id, rating, message, created_at, table_label").eq("venue_id", venueId).order("created_at", { ascending: false }).limit(200);
  if (got.error) got = await db().from("feedback").select("id, card_id, rating, message, created_at").eq("venue_id", venueId).order("created_at", { ascending: false }).limit(200) as typeof got;
  const rows = must(got) as Row[];
  const names = await cardNames(venueId, [...new Set(rows.map((r) => r.card_id).filter((c): c is string => Boolean(c)))]);
  return feedbackView(rows.map((r) => ({ id: r.id, rating: r.rating, message: r.message ?? "", firstName: r.card_id ? names.get(r.card_id) ?? null : null, createdAt: r.created_at, table: r.table_label ?? null })));
}
