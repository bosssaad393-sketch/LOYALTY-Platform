import { boardJson } from "@/lib/boardWire";
import { z } from "zod";
import { fail } from "@/lib/staffApi";
import { withBoard } from "@/lib/boardLock";
import { fireOrder, readBoard } from "@/lib/table/db";
import { logTable } from "@/lib/table/audit";

const Input = z.object({ orderId: z.uuid() });

/** Hold & Fire (0063): staff send a held round (the mains) to the kitchen now. */
export async function POST(request: Request) {
  return withBoard(async (staff) => {
    const parsed = Input.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail("Check the order.");
    if (!(await fireOrder(staff.venueId, parsed.data.orderId))) return fail("That round is not held any more.", 409);
    await logTable(staff.venueId, staff.id, "order_fired", { orderId: parsed.data.orderId });
    return boardJson(request, await readBoard(staff.venueId));
  });
}
