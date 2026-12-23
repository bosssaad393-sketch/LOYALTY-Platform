import { withBoard } from "@/lib/boardLock";
import { venueTax } from "@/lib/till/store";
import { venuePairs, venueWait } from "@/lib/till/upsellDb";

/** Dishes often ordered together (for suggestions while taking an order) and the kitchen wait now. Off = nothing. */
export async function GET() {
  return withBoard(async (staff) => {
    if (!(await venueTax(staff.venueId)).features.upsell) return Response.json({ on: false, pairs: {}, wait: null });
    const [pairs, wait] = await Promise.all([venuePairs(staff.venueId), venueWait(staff.venueId)]);
    return Response.json({ on: true, pairs, wait });
  });
}
