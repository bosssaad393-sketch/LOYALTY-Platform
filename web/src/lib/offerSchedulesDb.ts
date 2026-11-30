import "server-only";
import { db } from "./supabase";
import type { Staff } from "./staffAuth";
import { OFFER_WINDOW_MS } from "./offers";
import { OfferError, sendOffer } from "./offersDb";
import { MAX_SCHEDULES, bahrainDay, datedMessage, isDue, scheduleView, type OfferSchedule, type ScheduleInputValue } from "./offerSchedules";

// Offers that repeat on chosen weekdays (migration 0036). The owner's screen reads and writes them here;
// the daily job (api/cron/daily) calls runScheduledOffers.

type Raw = Record<string, unknown>;

/** The venue's repeating offers, oldest first. A database without migration 0036 has none. */
export async function listSchedules(venueId: string): Promise<OfferSchedule[]> {
  const { data, error } = await db().from("offer_schedules").select("*").eq("venue_id", venueId).order("created_at", { ascending: true });
  if (error) return [];
  return ((data ?? []) as Raw[]).map(scheduleView);
}

export async function createSchedule(staff: Staff, input: ScheduleInputValue): Promise<OfferSchedule> {
  const { data: have, error: e0 } = await db().from("offer_schedules").select("id").eq("venue_id", staff.venueId);
  if (e0) throw new OfferError("Repeating offers need a database update first. Ask Orbyn.");
  if ((have ?? []).length >= MAX_SCHEDULES) throw new OfferError("You already have 5 repeating offers. Remove one first.");
  const { data, error } = await db()
    .from("offer_schedules")
    .insert({ venue_id: staff.venueId, message: input.message, segment: input.segment, weekdays: input.weekdays, enabled: true, created_by: staff.id, last_sent_on: "1970-01-01", last_recipients: 0 })
    .select("*")
    .single();
  if (error) throw error;
  await db().from("audit_log").insert({ venue_id: staff.venueId, actor: staff.id, action: "offer_schedule_added", detail: { schedule: (data as Raw).id, segment: input.segment, weekdays: input.weekdays } });
  return scheduleView(data as Raw);
}

/** Switches one repeating offer of the signed-in person's venue on or off. */
export async function switchSchedule(staff: Staff, id: string, enabled: boolean): Promise<OfferSchedule> {
  const { data, error } = await db().from("offer_schedules").update({ enabled }).eq("id", id).eq("venue_id", staff.venueId).select("*");
  if (error) throw error;
  const row = ((data ?? []) as Raw[])[0];
  if (!row) throw new OfferError("That repeating offer was not found.", 404);
  await db().from("audit_log").insert({ venue_id: staff.venueId, actor: staff.id, action: "offer_schedule_changed", detail: { schedule: id, enabled } });
  return scheduleView(row);
}

/** Removes one repeating offer of the signed-in person's venue. Offers it already sent stay in the sent list. */
export async function removeSchedule(staff: Staff, id: string): Promise<void> {
  // Looked up first, scoped to the venue: another venue's offer looks exactly like one that does not exist.
  const { data: mine, error: e0 } = await db().from("offer_schedules").select("id").eq("id", id).eq("venue_id", staff.venueId).maybeSingle();
  if (e0) throw e0;
  if (!mine) throw new OfferError("That repeating offer was not found.", 404);
  const { error } = await db().from("offer_schedules").delete().eq("id", id).eq("venue_id", staff.venueId);
  if (error) throw error;
  await db().from("audit_log").insert({ venue_id: staff.venueId, actor: staff.id, action: "offer_schedule_removed", detail: { schedule: id } });
}

/**
 * The daily job: sends every repeating offer that is due today (Bahrain) at this venue. Returns how many went out.
 * - The day is claimed first with a conditional update, so two runs on one day send once.
 * - The offer goes through sendOffer: only guests who agreed, the chosen group, the same Wallet delivery, and it
 *   shows in the owner's list of sent offers, where it can be withdrawn.
 * - A day when nobody is in the group counts as done (0 guests); it is not tried again that day.
 * Never throws: one venue's trouble must not stop the birthday notices of the others.
 */
export async function runScheduledOffers(venue: { id: string; name: string }, now: number = Date.now()): Promise<number> {
  let sent = 0;
  try {
    const today = bahrainDay(now).iso;
    for (const s of (await listSchedules(venue.id)).filter((x) => isDue(x, now))) {
      const { data: claimed, error } = await db().from("offer_schedules").update({ last_sent_on: today }).eq("id", s.id).eq("enabled", true).lt("last_sent_on", today).select("id");
      if (error || !claimed || (claimed as Raw[]).length === 0) continue;
      let recipients = 0;
      try {
        // Same words as an offer still on the cards: add the date, or Wallet shows it without alerting anyone.
        const { data: live } = await db().from("offers").select("id").eq("venue_id", venue.id).eq("message", s.message).is("withdrawn_at", null).gte("sent_at", new Date(now - OFFER_WINDOW_MS).toISOString()).limit(1);
        const message = live && (live as Raw[]).length > 0 ? datedMessage(s.message, now) : s.message;
        recipients = (await sendOffer({ id: null, venueId: venue.id, venueName: venue.name }, { message, audience: "all", segment: s.segment })).recipients;
        sent++;
      } catch (e) {
        if (!(e instanceof OfferError)) console.error("scheduled offer failed", e instanceof Error ? e.message : e);
      }
      await db().from("offer_schedules").update({ last_recipients: recipients }).eq("id", s.id);
    }
  } catch (e) {
    console.error("scheduled offers failed", e instanceof Error ? e.message : e);
  }
  return sent;
}
