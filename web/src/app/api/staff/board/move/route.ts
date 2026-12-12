import { z } from "zod";
import { fail } from "@/lib/staffApi";
import { withBoard } from "@/lib/boardLock";
import { readBoard } from "@/lib/table/db";
import { moveTab } from "@/lib/table/move";
import { logTable } from "@/lib/table/audit";

const Input = z.object({ tabId: z.uuid(), toTableId: z.uuid() });

/** A party changed tables: their open bill, its rounds and calls move to the new table. Written to the activity log. */
export async function POST(request: Request) {
  return withBoard(async (staff) => {
    const parsed = Input.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail("Pick the table to move to.");
    const r = await moveTab(staff.venueId, parsed.data.tabId, parsed.data.toTableId);
    if (!r.ok) {
      if (r.why === "busy") return fail("That table already has an open bill. Pick a free table.", 409);
      if (r.why === "same") return fail("The order is already on that table.");
      return fail("Bill or table not found.", 404);
    }
    await logTable(staff.venueId, staff.id, "table_moved", { tableId: parsed.data.toTableId }, { from: r.from, to: r.to, tab: parsed.data.tabId });
    return Response.json(await readBoard(staff.venueId));
  });
}
