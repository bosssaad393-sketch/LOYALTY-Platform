import { z } from "zod";
import { fail } from "@/lib/staffApi";
import { withBoard } from "@/lib/boardLock";
import { kitchenMark, kitchenStart, readKitchen } from "@/lib/table/kitchenDb";
import { fireOrder } from "@/lib/table/db";

// The kitchen screen (/staff/kitchen). Behind the same sign-in and tables PIN as the board; every answer renews the unlock.

export async function GET() {
  return withBoard(async (staff) => Response.json(await readKitchen(staff.venueId), { headers: { "cache-control": "no-store" } }));
}

const Input = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start"), orderId: z.uuid() }),
  z.object({ action: z.literal("fire"), orderId: z.uuid() }),
  z.object({ action: z.literal("mark"), orderId: z.uuid(), lineIds: z.array(z.uuid()).min(1).max(60), done: z.boolean() }),
]);

export async function POST(request: Request) {
  return withBoard(async (staff) => {
    const parsed = Input.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail("Check the action.");
    const p = parsed.data;
    if (p.action === "fire") {
      if (!(await fireOrder(staff.venueId, p.orderId))) return fail("That round is not held any more.", 409);
      return Response.json(await readKitchen(staff.venueId), { headers: { "cache-control": "no-store" } });
    }
    const r = p.action === "start"
      ? await kitchenStart(staff.venueId, p.orderId, staff.id)
      : await kitchenMark(staff.venueId, p.orderId, p.lineIds, p.done, staff.id);
    if (r === "not_found") return fail("Order not found.", 404);
    if (r === "not_allowed") return fail("That step does not apply to this order.", 409);
    // "changed" = someone else moved it a moment ago: the fresh screen below shows where it is now.
    return Response.json(await readKitchen(staff.venueId), { headers: { "cache-control": "no-store" } });
  });
}
