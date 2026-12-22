import { boardJson } from "@/lib/boardWire";
import { z } from "zod";
import { fail } from "@/lib/staffApi";
import { withBoard } from "@/lib/boardLock";
import { handleRequest, readBoard } from "@/lib/table/db";
import { logTable } from "@/lib/table/audit";

const Input = z.object({ requestId: z.uuid() });

/** Stops the clock on a call. */
export async function POST(request: Request) {
  return withBoard(async (staff) => {
    const parsed = Input.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail("Check the request.");
    if (!(await handleRequest(staff.venueId, parsed.data.requestId, staff.id))) return fail("Already done, or not found.", 404);
    await logTable(staff.venueId, staff.id, "call_answered", { requestId: parsed.data.requestId });
    return boardJson(request, await readBoard(staff.venueId));
  });
}
