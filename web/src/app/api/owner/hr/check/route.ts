import { z } from "zod";
import { checkInOut } from "@/lib/hrDb";
import { withOwner } from "@/lib/ownerApi";
import { fail } from "@/lib/staffApi";

/** HR check-in board: stamps an employee in, or out when they are already in today. Owner only. */
export async function POST(request: Request) {
  return withOwner(async (staff) => {
    const parsed = z.object({ employeeId: z.uuid() }).safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail("Employee not found.", 404);
    const r = await checkInOut(staff.venueId, staff.id, parsed.data.employeeId);
    return r === "not_found" ? fail("Employee not found.", 404) : Response.json({ ok: true, now: r });
  }, true);
}
