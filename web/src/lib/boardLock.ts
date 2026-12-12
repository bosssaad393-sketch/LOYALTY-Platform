import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { withStaff } from "./staffApi";
import type { Staff } from "./staffAuth";

/**
 * The tables lock (Saad, 2026-12-12: "no one should be able to access this without a code or PIN").
 *
 * The tables board and the till show every table, its orders and its bill. A staff sign-in lasts 12 hours, so any phone
 * that used the till earlier could open them again from the link. Now they also need a short unlock of their own:
 * a PIN typed on the screen gives this browser an unlock cookie for 15 minutes, and every answer of the table API
 * renews it. A screen that is open keeps itself unlocked (it asks every few seconds); one that was closed or put away
 * for 15 minutes asks for a PIN again. Checked on the server on every call, never only in the page.
 *
 * The cookie is signed with the server secret and tied to the person signed in on this browser, so it cannot be
 * copied to another sign-in or made by hand.
 */
export const BOARD_COOKIE = "loyalty_board";
export const BOARD_UNLOCK_MINUTES = 15;
const UNLOCK_MS = BOARD_UNLOCK_MINUTES * 60_000;

function key(): string {
  const base = process.env.STAFF_SESSION_SECRET ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base) throw new Error("No secret available to sign the tables lock.");
  return createHmac("sha256", base).update("loyalty-board-unlock-v1").digest("hex");
}

const sign = (payload: string) => createHmac("sha256", key()).update(payload).digest("base64url");

export function makeBoardUnlock(staffId: string, now = Date.now()): string {
  const payload = `${staffId}.${now + UNLOCK_MS}`;
  return `${payload}.${sign(payload)}`;
}

/** True when the value is a genuine, unexpired unlock made for this signed-in person. */
export function boardUnlocked(value: string | undefined, staffId: string, now = Date.now()): boolean {
  if (!value) return false;
  const parts = value.split(".");
  if (parts.length !== 3) return false;
  const [who, exp, mac] = parts;
  if (who !== staffId) return false;
  const expected = Buffer.from(sign(`${who}.${exp}`));
  const given = Buffer.from(mac);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return false;
  return Number(exp) > now;
}

export function boardCookie(value: string): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${BOARD_COOKIE}=${value}; Path=/; Max-Age=${UNLOCK_MS / 1000}; HttpOnly; SameSite=Lax${secure}`;
}

export const clearBoardCookie = () => `${BOARD_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`;

/** What a locked table screen gets back: 423, so the page shows the PIN pad instead of sending staff to sign in again. */
export const lockedResponse = () => Response.json({ error: "Enter a PIN to open the tables.", locked: true }, { status: 423, headers: { "cache-control": "no-store" } });

/** Runs a table-screen handler: needs the staff sign-in AND an unlock; every answer renews the unlock. */
export async function withBoard(handler: (staff: Staff) => Promise<Response>): Promise<Response> {
  return withStaff(async (staff) => {
    if (!boardUnlocked((await cookies()).get(BOARD_COOKIE)?.value, staff.id)) return lockedResponse();
    const res = await handler(staff);
    res.headers.append("set-cookie", boardCookie(makeBoardUnlock(staff.id)));
    return res;
  });
}

/** For the pages: is this browser's tables screen unlocked right now? */
export async function boardIsUnlocked(staff: Staff): Promise<boolean> {
  return boardUnlocked((await cookies()).get(BOARD_COOKIE)?.value, staff.id);
}
