import { withOwner } from "@/lib/ownerApi";
import { isOrdersRange } from "@/lib/ownerOrders";
import { readLiveOrders, readOwnerOrders } from "@/lib/ownerOrdersDb";

/**
 * The owner's Orders section: tables with something open right now (rounds not served yet and how long they have
 * waited), and for today, 7 or 30 days the orders, dishes sold, bills closed, time to serve, the most sold dishes and
 * the busiest tables. `?part=live` answers with the open tables only (the screen re-reads that every 15 seconds).
 * Owner and manager. Reads only.
 */
export async function GET(request: Request) {
  return withOwner(async (staff) => {
    const params = new URL(request.url).searchParams;
    if (params.get("part") === "live") return Response.json(await readLiveOrders(staff.venueId));
    const asked = params.get("range");
    const range = isOrdersRange(asked) ? asked : "today";
    return Response.json(await readOwnerOrders(staff.venueId, range));
  });
}
