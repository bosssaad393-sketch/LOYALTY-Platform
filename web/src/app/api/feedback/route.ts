import { getVenue } from "@/lib/supabase";
import { addFeedback } from "@/lib/feedback";
import { FeedbackInput } from "@/lib/feedbackRules";
import { LIMITS, allowed } from "@/lib/rateLimitDb";
import { guestCardFrom, venueCard } from "@/lib/table/points";
import { findTable } from "@/lib/table/db";
import { db } from "@/lib/supabase"; // tabs lookup only

const RECENT_MS = 4 * 60 * 60_000;

/** The bill this note is about: that table's latest one, or else this card's, opened in the last four hours. */
async function recentTab(venueId: string, tableId: string | null, cardId: string | null): Promise<string | null> {
  if (!tableId && !cardId) return null;
  let q = db().from("tabs").select("id").eq("venue_id", venueId).gte("opened_at", new Date(Date.now() - RECENT_MS).toISOString());
  q = tableId ? q.eq("table_id", tableId) : q.eq("card_id", cardId!);
  const got = await q.order("opened_at", { ascending: false }).limit(1);
  return (got.data as { id: string }[] | null)?.[0]?.id ?? null;
}

const no = (code: string, status: number) => Response.json({ code }, { status });

/**
 * A private rating and note for the manager. Any guest may send one (Saad, 2026-12-01): a phone that remembers this
 * venue's card sends it under that guest's first name, anyone else sends it without a name. Sent from a table's page,
 * it carries the table's name. Capped per card, per caller and per venue, so the owner's list cannot be flooded.
 */
export async function POST(request: Request) {
  const parsed = FeedbackInput.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return no("invalid", 400);
  const venue = await getVenue(parsed.data.venue);
  if (!venue) return no("not_found", 404);
  const cardId = guestCardFrom(request.headers.get("cookie"));
  const card = cardId ? await venueCard(venue.id, cardId) : null;
  const limits = card ? [LIMITS.feedbackPerCard(card.id), LIMITS.feedbackPerCaller(request.headers)] : [LIMITS.feedbackPerCaller(request.headers), LIMITS.feedbackPerVenue(venue.id)];
  if (!(await allowed(...limits))) return no("too_many", 429);
  const table = parsed.data.table ? await findTable(parsed.data.table).catch(() => null) : null;
  const here = table && table.venueId === venue.id ? table : null;
  const tabId = await recentTab(venue.id, here?.id ?? null, card?.id ?? null).catch(() => null);
  await addFeedback(venue.id, card?.id ?? null, parsed.data.rating, parsed.data.message, here?.label ?? null,
    { tabId, ...(card ? {} : { name: parsed.data.name, phone: parsed.data.phone }) });
  return Response.json({ ok: true });
}
