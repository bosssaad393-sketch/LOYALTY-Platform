import { boardJson } from "@/lib/boardWire";
import { fail } from "@/lib/staffApi";
import { withBoard } from "@/lib/boardLock";
import { readBoard, setTableFloor } from "@/lib/table/db";
import { FloorInput } from "@/lib/table/floor";
import { featureOn } from "@/lib/till/store";
import { managerApproval } from "@/lib/till/manager";

/** Arranges the floor plan: a table's cell, zone, seats or shape (0049). A manager or owner, or their PIN. */
export async function POST(request: Request) {
  return withBoard(async (staff) => {
    const parsed = FloorInput.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail("Check the table's place, zone (up to 30 letters) and seats (1 to 99).");
    if (!(await featureOn(staff.venueId, "floor"))) return fail("The floor plan is switched off for the venue.", 403);
    const ok = await managerApproval(staff, parsed.data.pin, request);
    if (!ok.ok) return fail(ok.error, ok.status);
    const { tableId, pin: _pin, ...f } = parsed.data;
    void _pin;
    const r = await setTableFloor(staff.venueId, tableId, f);
    if (r === "not_found") return fail("Table not found.", 404);
    if (r === "not_ready") return fail("The floor plan needs the update on the database first (migration 0049).", 409);
    return boardJson(request, await readBoard(staff.venueId));
  });
}
