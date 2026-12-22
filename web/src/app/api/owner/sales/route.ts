import { withOwner } from "@/lib/ownerApi";
import { isChannel, isPreset, periodOf } from "@/lib/ownerSales";
import { readSales } from "@/lib/ownerSalesDb";

/**
 * The owner's Sales dashboard: paid bills in a period (?preset=today|yesterday|7d|30d|month|custom&from=&to=, Bahrain
 * days) against the period before, for one channel (?channel=dine_in|pickup|talabat|keeta) or all. Owner and manager.
 * Reads only.
 */
export async function GET(request: Request) {
  return withOwner(async (staff) => {
    const q = new URL(request.url).searchParams;
    const preset = q.get("preset");
    const channel = q.get("channel");
    const period = periodOf(isPreset(preset) ? preset : "today", Date.now(), q.get("from"), q.get("to"));
    return Response.json(await readSales(staff.venueId, period, isChannel(channel) ? channel : null));
  });
}
