import "server-only";
import { randomBytes } from "node:crypto";
import { db } from "../supabase";
import type { Staff } from "../staffAuth";
import { bookingMoment } from "../bookings";
import { missing } from "../till/store";
import { clashOn, dayRange, HOLD_AFTER_MIN, HOLD_AHEAD_MIN, type Reservation, type ReservationStatus, type ReserveInput } from "./reservations";

// Reservations on the till (0050) over the booking requests of 0028. Every read and write is scoped to the signed-in
// staff member's venue. On a database without 0050 the day's list still shows (no tables held, no seated state) and
// the actions that need it answer "not_ready".

type Raw = Record<string, unknown>;
const NEW = "id, name, phone, party, at, note, status, table_id, seated_at, source, card_id";
const OLD = "id, name, phone, party, at, note, status, card_id";

const view = (b: Raw): Reservation => ({
  id: String(b.id), name: String(b.name), phone: String(b.phone), party: Number(b.party), at: String(b.at),
  note: (b.note as string | null) ?? null, status: b.status as ReservationStatus, tableId: (b.table_id as string | null) ?? null,
  seatedAt: (b.seated_at as string | null) ?? null, source: b.source === "staff" ? "staff" : "guest", member: Boolean(b.card_id),
});

/** Bookings whose time falls between two moments, soonest first; the older columns only on a database without 0050. */
async function between(venueId: string, from: string, to: string): Promise<Reservation[]> {
  const q = (cols: string) => db().from("bookings").select(cols).eq("venue_id", venueId).gte("at", from).lt("at", to).order("at", { ascending: true }).limit(300);
  let r = await q(NEW);
  if (r.error && missing(r.error)) r = await q(OLD);
  if (r.error) {
    if (missing(r.error)) return [];
    throw new Error(r.error.message);
  }
  return ((r.data ?? []) as unknown as Raw[]).map(view);
}

/** One Bahrain day of the diary, every state (the screen greys the closed ones). */
export async function dayReservations(venueId: string, day: string): Promise<Reservation[]> {
  const range = dayRange(day);
  return range ? between(venueId, range.from, range.to) : [];
}

/** Bookings that may hold a table now (the till's tiles), and the guest requests still waiting for an answer. */
export async function liveReservations(venueId: string, now: number = Date.now()): Promise<Reservation[]> {
  const list = await between(venueId, new Date(now - HOLD_AFTER_MIN * 60_000).toISOString(), new Date(now + HOLD_AHEAD_MIN * 60_000).toISOString());
  return list.filter((r) => r.status === "pending" || r.status === "confirmed");
}

async function tableOfVenue(venueId: string, tableId: string): Promise<boolean> {
  const { data } = await db().from("venue_tables").select("id").eq("id", tableId).eq("venue_id", venueId).eq("active", true).maybeSingle();
  return Boolean(data);
}

async function audit(staff: Staff, action: string, detail: Raw) {
  try { await db().from("audit_log").insert({ venue_id: staff.venueId, actor: staff.id, action, detail }); } catch { /* best effort */ }
}

export type ReserveResult = "ok" | "not_found" | "not_ready" | "bad_time" | "bad_table" | "clash";

/** A booking staff take at the till: confirmed at once, optionally holding a table. */
export async function createStaffReservation(staff: Staff, input: ReserveInput): Promise<ReserveResult> {
  const at = bookingMoment(input.date, input.time);
  if (!at) return "bad_time";
  if (at.getTime() < Date.now() - 6 * 3_600_000) return "bad_time";
  const tableId = input.tableId ?? null;
  if (tableId) {
    if (!(await tableOfVenue(staff.venueId, tableId))) return "bad_table";
    const day = await between(staff.venueId, new Date(at.getTime() - 86_400_000).toISOString(), new Date(at.getTime() + 86_400_000).toISOString());
    if (clashOn(day, tableId, at.toISOString())) return "clash";
  }
  const row: Raw = {
    venue_id: staff.venueId, token: randomBytes(18).toString("base64url"), name: input.name, phone: input.phone.replace(/[^\d+]/g, ""),
    party: input.party, at: at.toISOString(), note: input.note || null, status: "confirmed", decided_at: new Date().toISOString(), decided_by: staff.id,
    source: "staff", table_id: tableId,
  };
  let r = await db().from("bookings").insert(row).select("id").maybeSingle();
  if (r.error && missing(r.error)) {
    // Before 0050: the booking still goes in the diary, without a table.
    if (tableId) return "not_ready";
    delete row.source;
    delete row.table_id;
    r = await db().from("bookings").insert(row).select("id").maybeSingle();
  }
  if (r.error) {
    if (missing(r.error)) return "not_ready";
    throw new Error(r.error.message);
  }
  await audit(staff, "booking_taken", { booking: (r.data as { id?: string } | null)?.id ?? null, party: input.party, at: at.toISOString(), table: tableId });
  return "ok";
}

async function one(venueId: string, id: string): Promise<Reservation | null> {
  const r = await db().from("bookings").select(NEW).eq("id", id).eq("venue_id", venueId).maybeSingle();
  if (r.error) {
    if (missing(r.error)) return null;
    throw new Error(r.error.message);
  }
  return r.data ? view(r.data as unknown as Raw) : null;
}

async function patch(venueId: string, id: string, fields: Raw, from: ReservationStatus[]): Promise<"ok" | "not_found" | "not_ready"> {
  const r = await db().from("bookings").update(fields).eq("id", id).eq("venue_id", venueId).in("status", from).select("id");
  if (r.error) {
    // A missing column, or the status check of 0028 refusing 'seated' / 'no_show' (23514).
    if (missing(r.error) || r.error.code === "23514") return "not_ready";
    throw new Error(r.error.message);
  }
  return (r.data as unknown[]).length ? "ok" : "not_found";
}

/** Holds a table for the booking, or lets it go (null). Refused when another booking holds it at about that time. */
export async function setReservationTable(staff: Staff, id: string, tableId: string | null): Promise<ReserveResult> {
  const b = await one(staff.venueId, id);
  if (!b) return "not_found";
  if (tableId) {
    if (!(await tableOfVenue(staff.venueId, tableId))) return "bad_table";
    const t = Date.parse(b.at);
    const near = await between(staff.venueId, new Date(t - 86_400_000).toISOString(), new Date(t + 86_400_000).toISOString());
    if (clashOn(near, tableId, b.at, b.id)) return "clash";
  }
  const r = await patch(staff.venueId, id, { table_id: tableId }, ["pending", "confirmed"]);
  if (r === "ok") await audit(staff, "booking_table", { booking: id, table: tableId });
  return r;
}

/**
 * The guests arrived: the booking is seated at its table (or the one given). If that table already has an open bill
 * without a name, the bill takes the booking's name and party size, so the till tile says who is sitting there.
 */
export async function seatReservation(staff: Staff, id: string, tableId?: string | null): Promise<ReserveResult> {
  const b = await one(staff.venueId, id);
  if (!b) return "not_found";
  const table = tableId ?? b.tableId;
  if (table && !(await tableOfVenue(staff.venueId, table))) return "bad_table";
  const r = await patch(staff.venueId, id, { status: "seated", seated_at: new Date().toISOString(), table_id: table ?? null }, ["pending", "confirmed"]);
  if (r !== "ok") return r;
  if (table) {
    try {
      await db().from("tabs").update({ guest_name: b.name.slice(0, 40), covers: Math.min(99, b.party) }).eq("venue_id", staff.venueId).eq("table_id", table).eq("status", "open").is("guest_name", null);
    } catch { /* a database without 0049 keeps the bill unnamed */ }
  }
  await audit(staff, "booking_seated", { booking: id, table });
  return "ok";
}

const MOVES: Record<"confirm" | "decline" | "no_show" | "cancel", { status: ReservationStatus; from: ReservationStatus[]; action: string }> = {
  confirm: { status: "confirmed", from: ["pending"], action: "booking_confirmed" },
  decline: { status: "declined", from: ["pending"], action: "booking_declined" },
  no_show: { status: "no_show", from: ["confirmed"], action: "booking_no_show" },
  cancel: { status: "cancelled", from: ["pending", "confirmed", "seated"], action: "booking_cancelled" },
};

/** Confirm or decline a guest's request, mark a no-show, or cancel (the guest rang to cancel). */
export async function moveReservation(staff: Staff, id: string, to: keyof typeof MOVES): Promise<"ok" | "not_found" | "not_ready"> {
  const m = MOVES[to];
  const fields: Raw = { status: m.status };
  if (to === "confirm" || to === "decline") Object.assign(fields, { decided_at: new Date().toISOString(), decided_by: staff.id });
  const r = await patch(staff.venueId, id, fields, m.from);
  if (r === "ok") await audit(staff, m.action, { booking: id });
  return r;
}
