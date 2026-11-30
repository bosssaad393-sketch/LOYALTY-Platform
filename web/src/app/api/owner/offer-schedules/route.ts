import { fail } from "@/lib/staffApi";
import { withOwner } from "@/lib/ownerApi";
import { ACCESS } from "@/lib/roles";
import { OfferError } from "@/lib/offersDb";
import { ScheduleInput } from "@/lib/offerSchedules";
import { createSchedule, listSchedules } from "@/lib/offerSchedulesDb";

/** The venue's repeating offers (0036). Owner and manager. */
export async function GET() {
  return withOwner(async (staff) => Response.json({ schedules: await listSchedules(staff.venueId) }), ACCESS.offersView);
}

/** Adds a repeating offer: the words, the group of guests and the weekdays. Owner only. Nothing is sent now. */
export async function POST(request: Request) {
  return withOwner(async (staff) => {
    const parsed = ScheduleInput.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail("Write a short message (up to 190 characters) and choose at least one day.");
    try {
      return Response.json(await createSchedule(staff, parsed.data));
    } catch (err) {
      if (err instanceof OfferError) return fail(err.message, err.status);
      throw err;
    }
  }, ACCESS.offersSend);
}
