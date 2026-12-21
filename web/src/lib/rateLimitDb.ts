import "server-only";
import { serverSecret } from "./demo";
import { createHmac } from "node:crypto";
import { db } from "./supabase";
import { clientKey } from "./rateLimit";

// Rate limits counted in the database (migration 0014, function rate_hit), so they hold across every server instance.
// rateLimit.ts (in memory) stays for cheap per-instance smoothing; this is the one that actually stops a script.
//
// Fail open: if the database cannot answer, the request goes through and the problem is logged. A limiter outage must not
// lock guests out of joining or staff out of the till; the request itself still needs the database anyway.

export type Limit = { bucket: string; max: number; windowSeconds: number };

/** A keyed hash, so addresses and emails are never stored in the clear. Same input, same bucket, across instances. */
export function hashed(kind: string, value: string): string {
  const base = serverSecret() ?? "";
  const key = createHmac("sha256", base).update("orbyn-rate-v1").digest();
  return `${kind}:${createHmac("sha256", key).update(value.trim().toLowerCase()).digest("base64url").slice(0, 32)}`;
}

/** The caller's address as a bucket part (hashed). */
export const callerBucket = (headers: Headers) => hashed("ip", clientKey(headers));

/** True when this request is allowed. Every limit is checked in order and counted; the first one over its limit refuses. */
export async function allowed(...limits: Limit[]): Promise<boolean> {
  for (const l of limits) {
    try {
      const { data, error } = await db().rpc("rate_hit", { p_bucket: l.bucket, p_limit: l.max, p_window_seconds: l.windowSeconds });
      if (error) throw new Error(error.message);
      if (data === false) return false;
    } catch (e) {
      console.error("rate limit check failed (allowing)", l.bucket.split(":")[0], e instanceof Error ? e.message : e);
    }
  }
  return true;
}

/** The limits used by the public routes, in one place so they can be read and tuned together. */
export const LIMITS = {
  /** Guest sign-up from one address. A restaurant's Wi-Fi shows every guest as ONE address (21 Dec 2026: guests at Al Roshinah were
   *  told "too many attempts"), so this is loose and only stops a script; joinPerVenue below is the real cap on a night. */
  joinPerCaller: (headers: Headers): Limit => ({ bucket: `join:${callerBucket(headers)}`, max: 60, windowSeconds: 10 * 60 }),
  /** All sign-ups at one venue. A busy night is far below this; a script filling the 9000 card codes is not. */
  joinPerVenue: (venueId: string): Limit => ({ bucket: `join:venue:${venueId}`, max: 300, windowSeconds: 60 * 60 }),
  /** Email + password tries for one account (the developer signs in this way). */
  loginPerEmail: (email: string): Limit => ({ bucket: `login:${hashed("email", email)}`, max: 5, windowSeconds: 15 * 60 }),
  /** Email + password tries from one address, across accounts. */
  loginPerCaller: (headers: Headers): Limit => ({ bucket: `login:${callerBucket(headers)}`, max: 20, windowSeconds: 15 * 60 }),
  /** Feedback from one loyalty card: a guest rates a visit, not every minute. */
  feedbackPerCard: (cardId: string): Limit => ({ bucket: `feedback:${cardId}`, max: 3, windowSeconds: 24 * 60 * 60 }),
  /** Notes from guests without a card, for the whole venue: enough for a full house, too few to bury the owner's list. */
  feedbackPerVenue: (venueId: string): Limit => ({ bucket: `feedback-open:${venueId}`, max: 120, windowSeconds: 60 * 60 }),
  /** Card lookups by one signed-in till person (typed codes and scans). */
  cardLookupPerStaff: (staffId: string): Limit => ({ bucket: `lookup:${staffId}`, max: 240, windowSeconds: 10 * 60 }),
  /** Table requests from one address: a person books a table or two, not a list. */
  bookPerCaller: (headers: Headers): Limit => ({ bucket: `book:${callerBucket(headers)}`, max: 4, windowSeconds: 30 * 60 }),
  /** All table requests at one venue. */
  bookPerVenue: (venueId: string): Limit => ({ bucket: `book:venue:${venueId}`, max: 120, windowSeconds: 60 * 60 }),
  /** Rounds sent from one phone at a table: a guest orders a few times in a sitting, not every minute. */
  orderPerCaller: (tableId: string, headers: Headers): Limit => ({ bucket: `order:${tableId}:${callerBucket(headers)}`, max: 15, windowSeconds: 10 * 60 }),
  /** All rounds sent from one table's code, whoever sends them: a full table is far below this; a script is not. */
  orderPerTable: (tableId: string): Limit => ({ bucket: `order:table:${tableId}`, max: 40, windowSeconds: 10 * 60 }),
  /** Waiter and bill calls from one table's code. A call that is still open is not repeated anyway. */
  callPerTable: (tableId: string): Limit => ({ bucket: `call:table:${tableId}`, max: 30, windowSeconds: 10 * 60 }),
  /** Feedback from one address, across cards. */
  feedbackPerCaller: (headers: Headers): Limit => ({ bucket: `feedback:${callerBucket(headers)}`, max: 10, windowSeconds: 60 * 60 }),
} as const;
