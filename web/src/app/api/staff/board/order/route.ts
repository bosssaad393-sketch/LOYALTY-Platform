import { boardJson } from "@/lib/boardWire";
import { z } from "zod";
import { fail } from "@/lib/staffApi";
import { withBoard } from "@/lib/boardLock";
import { actOnOrder, readBoard } from "@/lib/table/db";
import { logTable } from "@/lib/table/audit";
import { db } from "@/lib/supabase";

const Input = z.object({ orderId: z.uuid(), action: z.enum(["accept", "ready", "serve", "cancel"]), minutes: z.union([z.literal(10), z.literal(20)]).optional(), reason: z.string().trim().min(3).max(200).optional() });

export async function POST(request: Request) {
  return withBoard(async (staff) => {
    const parsed = Input.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail("Check the action.");
    // Staff say why before a round is cancelled (Saad, 2026-12-01): the owner reads it in the activity log.
    if (parsed.data.action === "cancel" && !parsed.data.reason) return fail("Say why this order is cancelled.");
    const r = await actOnOrder(staff.venueId, parsed.data.orderId, parsed.data.action, parsed.data.minutes, staff.id);
    if (r === "not_found") return fail("Order not found.", 404);
    if (r === "not_allowed") return fail("That step does not apply to this order.", 409);
    if (r === "changed") return fail("Someone else just changed this order.", 409);
    // The owner's activity log: who served or cancelled which table's order.
    if (parsed.data.action === "serve") await logTable(staff.venueId, staff.id, "order_served", { orderId: parsed.data.orderId });
    if (parsed.data.action === "cancel") {
      // Kept on the round too (0039); a database without the column still has it in the log.
      await db().from("orders").update({ cancel_reason: parsed.data.reason }).eq("id", parsed.data.orderId).eq("venue_id", staff.venueId).then(() => {}, () => {});
      await logTable(staff.venueId, staff.id, "order_cancelled", { orderId: parsed.data.orderId }, { reason: parsed.data.reason });
    }
    return boardJson(request, await readBoard(staff.venueId));
  });
}
