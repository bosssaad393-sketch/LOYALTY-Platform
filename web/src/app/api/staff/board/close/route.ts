import { boardJson } from "@/lib/boardWire";
import { z } from "zod";
import { fail } from "@/lib/staffApi";
import { withBoard } from "@/lib/boardLock";
import { closeTabCash, readBoard, TILL_METHODS } from "@/lib/table/db";
import { logTable } from "@/lib/table/audit";
import { payNeedsShift } from "@/lib/till/store";
import { payMethodsOf } from "@/lib/till/tenders";
import type { ScreenMethod } from "@/lib/till/payMethods";

const Input = z.object({ tabId: z.uuid(), method: z.enum(TILL_METHODS).optional() });

/** Paid at the till for what is left (cash unless the cashier says card or BenefitPay): closes the tab. Card and BENEFIT payments close the tab by themselves (lib/tap/payments.ts). */
export async function POST(request: Request) {
  return withBoard(async (staff) => {
    const parsed = Input.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail("Check the tab.");
    const method = parsed.data.method ?? "cash";
    // A voucher, gift card or debt needs its code or account: those go through the payment screen (board/pay).
    if (method === "voucher" || method === "gift" || method === "debt") return fail("Use the payment screen for a voucher, gift card or debt.");
    if (method !== "talabat" && method !== "keeta" && !(await payMethodsOf(staff.venueId))[method as ScreenMethod]) return fail("That way of paying is switched off for the venue.", 403);
    // Money taken with no shift open would be on no X or Z report.
    if (await payNeedsShift(staff.venueId)) return Response.json({ error: "No shift is open. Open the shift first, so this money is on the X and Z reports.", noShift: true }, { status: 409 });
    const r = await closeTabCash(staff.venueId, parsed.data.tabId, staff.id, method);
    if (r === "not_found") return fail("Tab not found.", 404);
    if (r === "busy") return fail("Another till is taking payment on this bill. Check the bill and try again.", 409);
    if (r === "wrong_method") return fail("Close a Talabat or Keeta order as paid through that app, and only such an order.", 409);
    if (r === "unfinished") return fail("A round on this tab is still open. Finish or cancel it first.", 409);
    await logTable(staff.venueId, staff.id, "bill_closed", { tabId: parsed.data.tabId }, { method });
    return boardJson(request, await readBoard(staff.venueId));
  });
}
