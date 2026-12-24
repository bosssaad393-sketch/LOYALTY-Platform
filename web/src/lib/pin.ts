import "server-only";
import { randomInt } from "node:crypto";
import { mac, pinLookup } from "./pinHash";
import { showcase } from "./demo";
import { db } from "./supabase";
import { loadStaffByPin, type Staff } from "./staffAuth";

/**
 * PIN sign-in. A PIN is a short secret, so it is protected by three things:
 *   1. It is stored only as a keyed hash (HMAC with a server secret). Not reversible, not checkable without the secret.
 *   2. Guessing is locked out: too many wrong tries from one caller, or too many wrong tries overall, and sign-in pauses.
 *      The counters live in the database, so they work across all server instances.
 *   3. Longer PINs for owners and managers (6+ digits), and obvious ones (0000, 1234, 111111) are refused.
 */

const WINDOW_MS = 10 * 60_000;
const PER_CALLER = 5;
const OVERALL = 30;

export { pinLookup };

export function minPinLength(role: Staff["role"]): number {
  return role === "staff" ? 4 : 6;
}

/** null when the PIN is acceptable, otherwise the reason in plain words. */
export function pinProblem(pin: string, role: Staff["role"]): string | null {
  if (!/^\d+$/.test(pin)) return "A PIN is digits only.";
  if (pin.length !== minPinLength(role)) return `A PIN for this role is ${minPinLength(role)} digits.`;
  if (/^(\d)\1+$/.test(pin)) return "That PIN is too easy to guess (all the same digit).";
  const d = [...pin].map(Number);
  const step = d[1] - d[0];
  if ((step === 1 || step === -1) && d.every((x, i) => i === 0 || x - d[i - 1] === step)) return "That PIN is too easy to guess (a run of numbers).";
  return null;
}

/** A random PIN for a role, never an easy one. */
export function generatePin(role: Staff["role"]): string {
  for (;;) {
    const len = minPinLength(role);
    const pin = String(randomInt(0, 10 ** len)).padStart(len, "0");
    if (!pinProblem(pin, role)) return pin;
  }
}

export type PinResult = { ok: true; staff: Staff } | { ok: false; reason: "locked" | "wrong" };

/** The venue a till or owner screen signs in to, from its slug. Null when there is no such venue. */
async function venueIdOf(slug: string): Promise<string | null> {
  if (!/^[a-z0-9-]{1,60}$/.test(slug)) return null;
  const { data, error } = await db().from("venues").select("id").eq("slug", slug).maybeSingle();
  if (error) throw error;
  return (data?.id as string | undefined) ?? null;
}

/**
 * Checks a PIN at ONE venue (the screen says which). Counts failures and refuses while locked. The caller is a stable string
 * for the caller's address. A PIN of another venue is simply a wrong PIN here.
 */
export async function signInWithPin(pin: string, caller: string, venueSlug: string, now = Date.now()): Promise<PinResult> {
  const who = mac(`caller:${caller}`);
  const since = new Date(now - WINDOW_MS).toISOString();
  const venueId = await venueIdOf(venueSlug);
  // Read together so sign-in waits for one trip to the database, not three. The lock is still judged first.
  const [mine, all, staff] = await Promise.all([
    db().from("pin_attempts").select("id").eq("who", who).gte("at", since),
    db().from("pin_attempts").select("id").gte("at", since),
    venueId ? loadStaffByPin(venueId, pinLookup(pin)) : Promise.resolve(null),
  ]);
  if (mine.error) throw mine.error;
  if (all.error) throw all.error;
  if ((mine.data ?? []).length >= PER_CALLER || (all.data ?? []).length >= OVERALL) return { ok: false, reason: "locked" };

  if (!staff) {
    // The Orbyn showcase prints its PINs on its start page, and its front door hides who is calling: a lock-out would only pause every viewer.
    if (!showcase()) await db().from("pin_attempts").insert({ who, at: new Date(now).toISOString() });
    // The try that pauses sign-in for everyone is written to the log once, so the owner sees that someone was guessing.
    if (venueId && (all.data ?? []).length + 1 === OVERALL) {
      await db().from("audit_log").insert({ venue_id: venueId, actor: "system", action: "pin_locked", detail: { wrong_tries: OVERALL, minutes: WINDOW_MS / 60_000 } });
    }
    return { ok: false, reason: "wrong" };
  }
  return { ok: true, staff };
}

/**
 * Sets the PIN of one person of THIS venue. Returns "taken" when someone else in the same venue already uses it (never
 * looks at other venues, so it cannot reveal anyone's PIN there), false when the person is not in this venue.
 */
export async function setPin(venueId: string, staffId: string, pin: string, actor: string): Promise<true | "taken" | false> {
  const { data: person, error } = await db().from("staff_users").select("id, role").eq("id", staffId).eq("venue_id", venueId).maybeSingle();
  if (error) throw error;
  if (!person) return false;
  const lookup = pinLookup(pin);
  const { data: clash, error: e2 } = await db().from("staff_users").select("id").eq("venue_id", venueId).eq("pin_lookup", lookup).neq("id", staffId).maybeSingle();
  if (e2) throw e2;
  if (clash) return "taken";
  const { error: e3 } = await db().from("staff_users").update({ pin_lookup: lookup, pin_set_at: new Date().toISOString() }).eq("id", staffId).eq("venue_id", venueId);
  if (e3) throw e3;
  await db().from("audit_log").insert({ venue_id: venueId, actor, action: "pin_set", detail: { staff: staffId } });
  return true;
}

export async function roleOf(venueId: string, staffId: string): Promise<Staff["role"] | null> {
  const { data, error } = await db().from("staff_users").select("role").eq("id", staffId).eq("venue_id", venueId).maybeSingle();
  if (error) throw error;
  return (data?.role as Staff["role"] | undefined) ?? null;
}
