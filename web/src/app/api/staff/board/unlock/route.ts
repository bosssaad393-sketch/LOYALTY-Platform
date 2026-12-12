import { z } from "zod";
import { fail, withStaff } from "@/lib/staffApi";
import { signInWithPin } from "@/lib/pin";
import { staffPinAllowed } from "@/lib/trustedTills";
import { boardCookie, makeBoardUnlock } from "@/lib/boardLock";

const Input = z.object({ pin: z.string().regex(/^\d{4,6}$/) });

/**
 * Unlocks the tables board and the till on this browser for 15 minutes (renewed while the screen is open), see
 * lib/boardLock.ts. Needs the staff sign-in AND a PIN of someone at the SAME venue. Wrong PINs count towards the same
 * lock-out as sign-in, and the trusted-tills rule applies to staff PINs here too.
 */
export async function POST(request: Request) {
  return withStaff(async (staff) => {
    const parsed = Input.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail("Enter your PIN.");
    const cookieHeader = request.headers.get("cookie");
    if (parsed.data.pin.length === 4 && !(await staffPinAllowed(staff.venueId, cookieHeader).catch(() => true))) {
      return fail("This device is not one of the venue's tills. Ask the owner to add it.", 403);
    }
    const caller = request.headers.get("x-forwarded-for")?.split(",")[0].trim() || request.headers.get("x-real-ip") || "unknown";
    const r = await signInWithPin(parsed.data.pin, caller, staff.venueSlug);
    if (!r.ok) return r.reason === "locked" ? fail("Too many tries. Please wait a few minutes and try again.", 429) : fail("That PIN is not right.", 403);
    if (r.staff.venueId !== staff.venueId || r.staff.role === "developer") return fail("That PIN is not right.", 403);
    const res = Response.json({ ok: true }, { headers: { "cache-control": "no-store" } });
    res.headers.append("set-cookie", boardCookie(makeBoardUnlock(staff.id)));
    return res;
  });
}
