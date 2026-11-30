// Offers that repeat on chosen weekdays (migration 0036). Pure rules: no database, no framework.
// offerSchedulesDb.ts stores them and sends the ones that are due from the daily job.
import { z } from "zod";
import { OFFER_MAX_CHARS, OFFER_SEGMENTS, cleanMessage, type OfferSegment } from "./offers";
import { bahrainDate } from "./autoMessages";

/** A venue keeps at most this many repeating offers: more than a handful would flood the guests' cards. */
export const MAX_SCHEDULES = 5;
/**
 * Shorter than a hand-sent offer: when last week's text is still on the cards, the date is added to the end
 * (see datedMessage), and the result must still fit in OFFER_MAX_CHARS.
 */
export const SCHEDULE_MAX_CHARS = 190;
/** 0 = Sunday ... 6 = Saturday, in Bahrain. */
export const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6] as const;

export type OfferSchedule = {
  id: string;
  message: string;
  segment: OfferSegment;
  weekdays: number[];
  enabled: boolean;
  /** The Bahrain date it last went out (YYYY-MM-DD), or null when it never has. */
  lastSentOn: string | null;
  lastRecipients: number;
};

const weekdays = z.array(z.number().int().min(0).max(6)).min(1).max(7).transform((d) => [...new Set(d)].sort((a, b) => a - b));

export const ScheduleInput = z.object({
  message: z.string().max(2000).transform(cleanMessage).pipe(z.string().min(1).max(SCHEDULE_MAX_CHARS)),
  segment: z.enum(OFFER_SEGMENTS).default("all"),
  weekdays,
});
export type ScheduleInputValue = z.infer<typeof ScheduleInput>;

export const ScheduleSwitch = z.object({ enabled: z.boolean() });

export const isScheduleId = (id: unknown): id is string => z.uuid().safeParse(id).success;

/** The weekday (0 = Sunday) and the date in Bahrain at this moment. */
export function bahrainDay(now: number = Date.now()): { weekday: number; iso: string } {
  const { iso } = bahrainDate(now);
  return { weekday: new Date(`${iso}T00:00:00Z`).getUTCDay(), iso };
}

/** Goes out today: switched on, today is one of its weekdays, and it has not gone out today already. */
export function isDue(s: Pick<OfferSchedule, "enabled" | "weekdays" | "lastSentOn">, now: number = Date.now()): boolean {
  const today = bahrainDay(now);
  return s.enabled && s.weekdays.includes(today.weekday) && (s.lastSentOn === null || s.lastSentOn < today.iso);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * A Wallet card alerts the guest only when the offer text changes. A weekly offer with the same words would
 * therefore arrive silently while last week's copy is still on the card, so the date is added to the end:
 * "Buy one, get one free today. (7 Dec)".
 */
export function datedMessage(message: string, now: number = Date.now()): string {
  const t = bahrainDate(now);
  return `${message} (${t.day} ${MONTHS[t.month - 1]})`.slice(0, OFFER_MAX_CHARS);
}

export function scheduleView(row: Record<string, unknown>): OfferSchedule {
  const days = Array.isArray(row.weekdays) ? row.weekdays.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6) : [];
  const last = typeof row.last_sent_on === "string" && row.last_sent_on > "1971" ? row.last_sent_on.slice(0, 10) : null;
  return {
    id: String(row.id),
    message: String(row.message ?? ""),
    segment: (OFFER_SEGMENTS as readonly string[]).includes(String(row.segment)) ? (row.segment as OfferSegment) : "all",
    weekdays: [...new Set(days)].sort((a, b) => a - b),
    enabled: row.enabled !== false,
    lastSentOn: last,
    lastRecipients: Number(row.last_recipients ?? 0) || 0,
  };
}
