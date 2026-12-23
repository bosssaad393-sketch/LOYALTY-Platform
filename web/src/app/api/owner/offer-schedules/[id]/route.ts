import { fail } from "@/lib/staffApi";
import { withOwner } from "@/lib/ownerApi";
import { ACCESS } from "@/lib/roles";
import { OfferError } from "@/lib/offersDb";
import { ScheduleSwitch, isScheduleId } from "@/lib/offerSchedules";
import { removeSchedule, switchSchedule } from "@/lib/offerSchedulesDb";

type Ctx = RouteContext<"/api/owner/offer-schedules/[id]">;

/** Switches one repeating offer on or off. Owner only. 400 bad id or body, 404 not one of this venue. */
export async function PATCH(request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return withOwner(async (staff) => {
    if (!isScheduleId(id)) return fail("That repeating offer id is not valid.");
    const parsed = ScheduleSwitch.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail("Choose on or off.");
    try {
      return Response.json(await switchSchedule(staff, id, parsed.data.enabled));
    } catch (err) {
      if (err instanceof OfferError) return fail(err.message, err.status);
      throw err;
    }
  }, ACCESS.offersSend);
}

/** Removes one repeating offer. Owner only. Offers it already sent stay in the sent list. */
export async function DELETE(_request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return withOwner(async (staff) => {
    if (!isScheduleId(id)) return fail("That repeating offer id is not valid.");
    try {
      await removeSchedule(staff, id);
      return Response.json({ ok: true });
    } catch (err) {
      if (err instanceof OfferError) return fail(err.message, err.status);
      throw err;
    }
  }, ACCESS.offersSend);
}
