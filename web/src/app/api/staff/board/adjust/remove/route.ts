import { boardJson } from "@/lib/boardWire";
import { z } from "zod";
import { fail } from "@/lib/staffApi";
import { withBoard } from "@/lib/boardLock";
import { readBoard } from "@/lib/table/db";
import { removeAdjustment } from "@/lib/till/store";
import { managerApproval } from "@/lib/till/manager";

const Input = z.object({ id: z.uuid(), pin: z.string().regex(/^\d{4,8}$/).optional() });

/** Takes a discount or void back off an open bill (kept in the log, never deleted). Needs a manager like adding one. */
export async function POST(request: Request) {
  return withBoard(async (staff) => {
    const parsed = Input.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail("Check the line.");
    const ok = await managerApproval(staff, parsed.data.pin, request);
    if (!ok.ok) return fail(ok.error, ok.status);
    if (!(await removeAdjustment(staff.venueId, parsed.data.id, ok.approverId))) return fail("Not found, or the bill is already closed.", 404);
    return boardJson(request, await readBoard(staff.venueId));
  });
}
