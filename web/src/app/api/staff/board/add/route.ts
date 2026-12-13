import { z } from "zod";
import { fail } from "@/lib/staffApi";
import { withBoard } from "@/lib/boardLock";
import { placeOrder, readBoard, venueTable } from "@/lib/table/db";
import { openAwayTable } from "@/lib/table/awayDb";
import { CartInput } from "@/lib/table/rules";
import { logTable } from "@/lib/table/audit";

const Input = CartInput.extend({ tableId: z.uuid() });

/** Staff add a round for a guest who ordered by voice. */
export async function POST(request: Request) {
  return withBoard(async (staff) => {
    const parsed = Input.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail("Pick a table and at least one item.");
    // A table, or a pick-up / delivery-app order whose bill is still open (0046).
    const table = (await venueTable(staff.venueId, parsed.data.tableId)) ?? (await openAwayTable(staff.venueId, parsed.data.tableId));
    if (!table) return fail("Table not found.", 404);
    const r = await placeOrder(table, { items: parsed.data.items }, { source: "staff", staffId: staff.id });
    if (!r.ok) return fail("Something in this order is sold out.", 409);
    await logTable(staff.venueId, staff.id, "order_taken", { tableId: parsed.data.tableId }, { items: parsed.data.items.reduce((n, i) => n + i.qty, 0) });
    return Response.json(await readBoard(staff.venueId));
  });
}
