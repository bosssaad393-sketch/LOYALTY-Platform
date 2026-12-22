import { boardJson } from "@/lib/boardWire";
import { z } from "zod";
import { fail } from "@/lib/staffApi";
import { withBoard } from "@/lib/boardLock";
import { readBoard } from "@/lib/table/db";
import { editOrder } from "@/lib/table/editOrder";

const Input = z.object({ orderId: z.uuid(), edits: z.array(z.object({ lineId: z.uuid(), qty: z.number().int().min(0).max(99) })).min(1).max(40) });

/** Raise or lower a dish's quantity, or take a dish off a round that is not served yet. The kitchen prints a CHANGED slip. */
export async function POST(request: Request) {
  return withBoard(async (staff) => {
    const parsed = Input.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail("Check the quantities.");
    const r = await editOrder(staff.venueId, staff.id, parsed.data.orderId, parsed.data.edits);
    if (r === "not_found") return fail("Round not found.", 404);
    if (r === "closed") return fail("This round is already served or the bill is closed.", 409);
    if (r === "nothing") return fail("Nothing was changed. A dish can be at most 20.");
    return boardJson(request, await readBoard(staff.venueId));
  });
}
