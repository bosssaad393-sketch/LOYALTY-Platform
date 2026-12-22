import { withOwner } from "@/lib/ownerApi";
import { isDay, readHr } from "@/lib/ownerReportsDb";
import { rangeOf } from "@/lib/ownerReportsRange";

/** HR: one row per team member with what the till saw them do (?from=&to=, Bahrain days, at most 62). Owner only. Reads only. */
export async function GET(request: Request) {
  return withOwner(async (staff) => {
    const q = new URL(request.url).searchParams;
    const { from, to } = rangeOf(isDay(q.get("from")) ? q.get("from") : null, isDay(q.get("to")) ? q.get("to") : null, 30);
    return Response.json(await readHr(staff.venueId, from, to), { headers: { "cache-control": "no-store" } });
  }, true);
}
