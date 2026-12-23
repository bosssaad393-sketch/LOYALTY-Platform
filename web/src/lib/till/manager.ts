import "server-only";
import type { Staff } from "../staffAuth";
import { signInWithPin } from "../pin";

/**
 * Who allows a discount, a void or a shift close. A manager or owner signed in on the till allows it themself; anyone
 * else needs a manager's or owner's PIN of the SAME venue typed on the spot. Wrong PINs count towards the normal
 * sign-in lock-out, so the PIN box cannot be used to guess PINs.
 */
export async function managerApproval(staff: Staff, pin: string | undefined, request: Request): Promise<{ ok: true; approverId: string } | { ok: false; error: string; status: number }> {
  if (staff.role === "manager" || staff.role === "owner") return { ok: true, approverId: staff.id };
  if (!pin) return { ok: false, error: "A manager's PIN is needed for this.", status: 403 };
  const caller = request.headers.get("x-forwarded-for")?.split(",")[0].trim() || request.headers.get("x-real-ip") || "unknown";
  const r = await signInWithPin(pin, caller, staff.venueSlug);
  if (!r.ok) return r.reason === "locked" ? { ok: false, error: "Too many tries. Please wait a few minutes and try again.", status: 429 } : { ok: false, error: "That is not a manager's PIN.", status: 403 };
  if (r.staff.venueId !== staff.venueId || (r.staff.role !== "manager" && r.staff.role !== "owner")) return { ok: false, error: "That is not a manager's PIN.", status: 403 };
  return { ok: true, approverId: r.staff.id };
}
