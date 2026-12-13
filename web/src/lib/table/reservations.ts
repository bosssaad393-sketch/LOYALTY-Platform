// Reservations on the till (migration 0050, on top of the booking requests of 0028). Pure rules, safe in the browser.
// The old POS (INVO) had "Reserve" on a table and a reservations calendar: staff take a phone booking, hold a table,
// see the day's list, seat the guests when they arrive or mark a no-show.
import { z } from "zod";
import { BOOK_MAX_PARTY, bookingMoment } from "../bookings";

export type ReservationStatus = "pending" | "confirmed" | "declined" | "cancelled" | "seated" | "no_show";
export type Reservation = {
  id: string; name: string; phone: string; party: number; at: string; note: string | null; status: ReservationStatus;
  tableId: string | null; seatedAt: string | null; source: "guest" | "staff"; member: boolean;
};

/** A table shows "Reserved 20:00" from this long before the time... */
export const HOLD_AHEAD_MIN = 180;
/** ...and keeps it this long after, while the guests may still come. Later than that they are "late". */
export const LATE_AFTER_MIN = 15;
export const HOLD_AFTER_MIN = 45;

const uuid = z.string().uuid();
const phone = z.string().trim().regex(/^\+?[0-9 ()-]{7,20}$/);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

/** A booking staff take at the till (on the phone or at the door). Confirmed at once: staff know the room. */
export const ReserveInput = z.object({
  name: z.string().trim().min(1).max(80),
  phone,
  party: z.number().int().min(1).max(BOOK_MAX_PARTY),
  date: day,
  time,
  note: z.string().trim().max(300).optional().default(""),
  tableId: uuid.nullable().optional(),
});
export type ReserveInput = z.infer<typeof ReserveInput>;

export const ReserveAction = z.discriminatedUnion("action", [
  ReserveInput.extend({ action: z.literal("create") }),
  z.object({ action: z.literal("table"), id: uuid, tableId: uuid.nullable() }),
  z.object({ action: z.literal("seat"), id: uuid, tableId: uuid.nullable().optional() }),
  z.object({ action: z.enum(["confirm", "decline", "no_show", "cancel"]), id: uuid }),
]);
export type ReserveAction = z.infer<typeof ReserveAction>;

/** The Bahrain day (UTC+3 all year) of a moment, as YYYY-MM-DD. */
export function bahrainDay(at: number | string | Date = Date.now()): string {
  return new Date(new Date(at).getTime() + 3 * 3_600_000).toISOString().slice(0, 10);
}

/** The first and last moment of a Bahrain day, for the database query. Null for a date that does not exist. */
export function dayRange(d: string): { from: string; to: string } | null {
  const start = bookingMoment(d, "00:00");
  if (!start) return null;
  return { from: start.toISOString(), to: new Date(start.getTime() + 86_400_000).toISOString() };
}

/** The day before or after, for the calendar's arrows. */
export function shiftDay(d: string, by: number): string {
  const start = bookingMoment(d, "12:00");
  return bahrainDay((start ? start.getTime() : Date.now()) + by * 86_400_000);
}

/** Still expected: waiting for an answer or confirmed, and not yet seated. */
export const expected = (r: Pick<Reservation, "status">) => r.status === "pending" || r.status === "confirmed";

/** Confirmed and more than LATE_AFTER_MIN past its time without being seated. */
export function isLate(r: Pick<Reservation, "status" | "at">, now: number = Date.now()): boolean {
  return r.status === "confirmed" && now - Date.parse(r.at) > LATE_AFTER_MIN * 60_000;
}

/**
 * The booking each table is held for right now: the soonest expected one with that table, from HOLD_AHEAD_MIN before
 * its time to HOLD_AFTER_MIN after. A table with none is left out.
 */
export function tableHolds<R extends Pick<Reservation, "status" | "at" | "tableId">>(list: readonly R[], now: number = Date.now()): Map<string, R> {
  const holds = new Map<string, R>();
  const sorted = [...list].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  for (const r of sorted) {
    if (!r.tableId || !expected(r) || holds.has(r.tableId)) continue;
    const t = Date.parse(r.at);
    if (t - now <= HOLD_AHEAD_MIN * 60_000 && now - t <= HOLD_AFTER_MIN * 60_000) holds.set(r.tableId, r);
  }
  return holds;
}

/** Guests expected on the day and how many people, for the heading ("6 bookings · 23 guests"). */
export function dayTotals(list: readonly Pick<Reservation, "status" | "party">[]): { bookings: number; guests: number; seated: number } {
  const live = list.filter((r) => expected(r) || r.status === "seated");
  return { bookings: live.length, guests: live.reduce((n, r) => n + r.party, 0), seated: list.filter((r) => r.status === "seated").length };
}

/** Two bookings on the same table less than this apart clash (a table is usually kept about two hours). */
export const TABLE_TURN_MIN = 120;

/** Another expected booking already on that table within TABLE_TURN_MIN of this time, or null. */
export function clashOn<R extends Pick<Reservation, "id" | "status" | "at" | "tableId">>(list: readonly R[], tableId: string, at: string, exceptId?: string): R | null {
  const t = Date.parse(at);
  return list.find((r) => r.id !== exceptId && r.tableId === tableId && (expected(r) || r.status === "seated") && Math.abs(Date.parse(r.at) - t) < TABLE_TURN_MIN * 60_000) ?? null;
}
