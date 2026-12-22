import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { sampleMode, serverSecret } from "./demo";
import { brandVenue } from "./brand";
import { COOKIE_NAMES, readSession } from "./staffAuth";

/**
 * The staff door (Saad, 2026-12-12: "I don't want anyone to access it with just writing roshinah.orbyn.co/staff").
 *
 * The staff screens (/staff, /staff/board, /staff/till, /staff/kitchen) answer "not found" to a browser that has never been let in.
 * A browser is let in by opening the venue's secret staff link once (/staff/open/<key>, shown to the owner under Team),
 * by the team join link, or by being signed in already. It then keeps a door cookie for 400 days, renewed on each sign-in,
 * so the staff phones and tablets never have to open the link again. The PIN is still asked as before; the door only
 * hides the sign-in screen from anyone who simply types the address.
 *
 * The key is made from the server secret and the venue, so there is nothing to store; STAFF_DOOR_VERSION changes it
 * (a new link for everyone) without touching anything else. A sample/demo deployment has no door.
 */
export const DOOR_COOKIE = "loyalty_door";
const DOOR_DAYS = 400;

export function doorKey(venueSlug: string = brandVenue(), env: NodeJS.ProcessEnv = process.env): string {
  const base = serverSecret(env);
  if (!base) throw new Error("No secret available for the staff door.");
  return createHmac("sha256", base).update(`staff-door-v1:${venueSlug}:${env.STAFF_DOOR_VERSION ?? ""}`).digest("base64url").slice(0, 24);
}

/** True when the value is this venue's door key. */
export function doorMatches(value: string | undefined | null, venueSlug: string = brandVenue()): boolean {
  if (!value) return false;
  const expected = Buffer.from(doorKey(venueSlug));
  const given = Buffer.from(value);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export function doorCookie(venueSlug: string = brandVenue()): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${DOOR_COOKIE}=${doorKey(venueSlug)}; Path=/; Max-Age=${DOOR_DAYS * 86400}; HttpOnly; SameSite=Lax${secure}`;
}

const cookieIn = (header: string | null, name: string) =>
  header?.split(/;\s*/).find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1);

/**
 * STAFF_DOOR=off: the venue chose to show the staff sign-in to anyone who types the address (Saad, 22 Dec 2026, Al
 * Roshinah: "keep /staff on the web, we have a PIN"). The PIN and its lock (5 wrong tries from one address) still guard it.
 */
export const doorOff = (env: NodeJS.ProcessEnv = process.env) => env.STAFF_DOOR?.trim().toLowerCase() === "off";

/** For route handlers: was this request's browser let in (door cookie, or a staff or owner sign-in)? */
export function doorOpenFor(cookieHeader: string | null, venueSlug: string = brandVenue()): boolean {
  if (sampleMode() || doorOff()) return true;
  if (doorMatches(cookieIn(cookieHeader, DOOR_COOKIE), venueSlug)) return true;
  return Boolean(readSession(cookieIn(cookieHeader, COOKIE_NAMES.staff), "staff") || readSession(cookieIn(cookieHeader, COOKIE_NAMES.owner), "owner"));
}

/** For pages: the same question, from the request's cookies. */
export async function staffDoorOpen(venueSlug: string = brandVenue()): Promise<boolean> {
  if (sampleMode() || doorOff()) return true;
  // The sign-in check reads the clock (session expiry): mark the page as per request first, or Next.js stops on Date.now().
  await connection();
  const jar = await cookies();
  if (doorMatches(jar.get(DOOR_COOKIE)?.value, venueSlug)) return true;
  return Boolean(readSession(jar.get(COOKIE_NAMES.staff)?.value, "staff") || readSession(jar.get(COOKIE_NAMES.owner)?.value, "owner"));
}
