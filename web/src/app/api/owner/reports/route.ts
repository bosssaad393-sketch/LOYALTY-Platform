import { withOwner } from "@/lib/ownerApi";
import { isDay, readReports } from "@/lib/ownerReportsDb";
import { rangeOf } from "@/lib/ownerReportsRange";

/** Reports: every shift by date (?from=&to=, Bahrain days, at most 62) with its staff, sections and summary. Owner and manager. Reads only. */
export async function GET(request: Request) {
  return withOwner(async (staff) => {
    const q = new URL(request.url).searchParams;
    const { from, to } = rangeOf(isDay(q.get("from")) ? q.get("from") : null, isDay(q.get("to")) ? q.get("to") : null, 14);
    return Response.json(await readReports(staff.venueId, from, to), { headers: { "cache-control": "no-store" } });
  });
}
