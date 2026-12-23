import { withOwner } from "@/lib/ownerApi";
import { stockOverview } from "@/lib/ownerStock";
import { listStock, recentMoves } from "@/lib/till/stockDb";

/** The owner's Stock overview: active items, low and out of stock, the notice list and the last changes. Reads only. */
export async function GET() {
  return withOwner(async (staff) => {
    const [all, moves] = await Promise.all([listStock(staff.venueId), recentMoves(staff.venueId, 20)]);
    return Response.json(stockOverview(all?.items ?? null, moves));
  });
}
