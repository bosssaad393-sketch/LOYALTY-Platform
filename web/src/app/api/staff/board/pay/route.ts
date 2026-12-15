import { z } from "zod";
import { fail } from "@/lib/staffApi";
import { withBoard } from "@/lib/boardLock";
import { closeTabCash, readBoard, TILL_METHODS } from "@/lib/table/db";
import { logTable } from "@/lib/table/audit";
import { tabMoney } from "@/lib/tap/payments";
import { featureOn, recordTillPayment, withMoneyLock } from "@/lib/till/store";
import { changeFor } from "@/lib/till/money";
import { closeMethodAllowed } from "@/lib/table/away";
import { awayChannelOfTab } from "@/lib/table/awayDb";

const BUSY = "Another till is taking payment on this bill. Check the bill and try again.";

const Input = z.object({
  tabId: z.uuid(),
  method: z.enum(TILL_METHODS),
  amountFils: z.number().int().min(1).max(10_000_000),
  tenderedFils: z.number().int().min(1).max(10_000_000).optional(),
});

/**
 * Part of a bill paid at the till (a split bill: one guest pays their share by card, another in cash). When the
 * payment covers what is left, the bill closes like the Paid button. Cash can be handed over in excess: the change is
 * given back in the answer.
 */
export async function POST(request: Request) {
  return withBoard(async (staff) => {
    const parsed = Input.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail("Check the amount.");
    const { tabId, method, amountFils, tenderedFils } = parsed.data;
    if (tenderedFils != null && method !== "cash") return fail("Only cash has change.");
    const change = changeFor(amountFils, tenderedFils);
    if (change == null) return fail("The cash handed over is less than the amount.");
    if (!closeMethodAllowed(await awayChannelOfTab(staff.venueId, tabId), method)) return fail("Close a Talabat or Keeta order as paid through that app, and only such an order.", 409);
    const m = await tabMoney(staff.venueId, tabId).catch(() => null);
    if (!m) return fail("Bill not found.", 404);
    if (amountFils > m.balanceFils) return fail("That is more than is left on the bill.", 409);
    if (amountFils === m.balanceFils) {
      const r = await closeTabCash(staff.venueId, tabId, staff.id, method, tenderedFils ?? null);
      if (r === "not_found") return fail("Bill not found.", 404);
      if (r === "busy") return fail(BUSY, 409);
      if (r === "wrong_method") return fail("Close a Talabat or Keeta order as paid through that app, and only such an order.", 409);
      if (r === "unfinished") return fail("A round on this bill is still open. Finish or cancel it first.", 409);
      await logTable(staff.venueId, staff.id, "bill_closed", { tabId }, { method, amount_fils: amountFils });
      return Response.json({ ...(await readBoard(staff.venueId)), changeFils: change, closed: tabId });
    }
    if (!(await featureOn(staff.venueId, "split"))) return fail("Split payments are switched off for the venue.", 403);
    // Checked again under the bill's money lock (0054): two part payments at once can never take more than the bill.
    const taken = await withMoneyLock(staff.venueId, tabId, async () => {
      const now = await tabMoney(staff.venueId, tabId);
      if (amountFils >= now.balanceFils) return "over" as const;
      return (await recordTillPayment(staff.venueId, tabId, method, amountFils, tenderedFils ?? null, staff.id)) ? "ok" as const : "not_ready" as const;
    });
    if (taken === "busy") return fail(BUSY, 409);
    if (taken === "over") return fail("The bill changed. Check what is left and try again.", 409);
    if (taken === "not_ready") return fail("Split payments need the till update on the database first (migration 0048).", 409);
    await logTable(staff.venueId, staff.id, "bill_part_paid", { tabId }, { method, amount_fils: amountFils });
    return Response.json({ ...(await readBoard(staff.venueId)), changeFils: change });
  });
}
