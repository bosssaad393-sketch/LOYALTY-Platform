import { boardJson } from "@/lib/boardWire";
import { z } from "zod";
import { fail } from "@/lib/staffApi";
import { withBoard } from "@/lib/boardLock";
import { readBoard } from "@/lib/table/db";
import { moveTab } from "@/lib/table/move";
import { logTable } from "@/lib/table/audit";
import { recordNotice } from "@/lib/table/notice";

const Input = z.object({ tabId: z.uuid(), toTableId: z.uuid(), join: z.boolean().optional() });

/**
 * A party changed tables: their open bill, its rounds and calls move to the new table. If that table already has a bill,
 * `join: true` makes the two one bill there (refused while a card payment is under way, or when each has its own guest
 * card). Written to the activity log.
 */
export async function POST(request: Request) {
  return withBoard(async (staff) => {
    const parsed = Input.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail("Pick the table to move to.");
    const r = await moveTab(staff.venueId, parsed.data.tabId, parsed.data.toTableId, parsed.data.join === true);
    if (!r.ok) {
      if (r.why === "busy") return fail("That table already has an open bill. Pick a free table.", 409);
      if (r.why === "paying") return fail("A payment is under way or already taken on one of these bills. Close the moving bill first, then move the party.", 409);
      if (r.why === "two_cards") return fail("Both bills have a guest card. Points go to one card only: close one bill first.", 409);
      if (r.why === "same") return fail("The order is already on that table.");
      return fail("Bill or table not found.", 404);
    }
    await logTable(staff.venueId, staff.id, "table_moved", { tableId: parsed.data.toTableId }, { from: r.from, to: r.to, tab: parsed.data.tabId, ...(r.joined ? { joined: true } : {}) });
    await recordNotice(staff.venueId, staff.id, { kind: "moved", from: r.from, to: r.to });
    return boardJson(request, await readBoard(staff.venueId));
  });
}
