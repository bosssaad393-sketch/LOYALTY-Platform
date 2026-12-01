import { getVenue } from "@/lib/supabase";
import { addFeedback } from "@/lib/feedback";
import { FeedbackInput } from "@/lib/feedbackRules";
import { LIMITS, allowed } from "@/lib/rateLimitDb";
import { guestCardFrom, venueCard } from "@/lib/table/points";
import { findTable } from "@/lib/table/db";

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
  await addFeedback(venue.id, card?.id ?? null, parsed.data.rating, parsed.data.message, table && table.venueId === venue.id ? table.label : null);
  return Response.json({ ok: true });
}
