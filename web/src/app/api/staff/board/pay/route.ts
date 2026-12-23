import { boardJson } from "@/lib/boardWire";
import { z } from "zod";
import { fail } from "@/lib/staffApi";
import { withBoard } from "@/lib/boardLock";
import { closeTabCash, readBoard, TILL_METHODS } from "@/lib/table/db";
import { logTable } from "@/lib/table/audit";
import { tabMoney } from "@/lib/tap/payments";
import { featureOn, payNeedsShift, recordTillPayment, withMoneyLock, type PaymentExtra } from "@/lib/till/store";
import { changeFor } from "@/lib/till/money";
import { closeMethodAllowed } from "@/lib/table/away";
import { awayChannelOfTab } from "@/lib/table/awayDb";
import { cleanCode, TIP_METHODS, type ScreenMethod } from "@/lib/till/payMethods";
import { chargeAccount, payMethodsOf, refundCard, spendCard, unchargeAccount } from "@/lib/till/tenders";
import { managerApproval } from "@/lib/till/manager";

const BUSY = "Another till is taking payment on this bill. Check the bill and try again.";
const NO_SHIFT = "No shift is open. Open the shift first, so this money is on the X and Z reports.";

const Input = z.object({
  tabId: z.uuid(),
  method: z.enum(TILL_METHODS),
  amountFils: z.number().int().min(1).max(10_000_000),
  tenderedFils: z.number().int().min(1).max(10_000_000).optional(),
  tipFils: z.number().int().min(0).max(1_000_000).optional(),
  note: z.string().trim().max(120).optional(),
  /** The voucher or gift card's code. */
  code: z.string().max(40).optional(),
  /** The guest's debt account. */
  accountId: z.uuid().optional(),
  /** A manager's PIN, for debt when the cashier is not a manager. */
  pin: z.string().regex(/^\d{4,8}$/).optional(),
});

/**
 * A payment at the till, from the payment screen: all of what is left (the bill closes) or part of it (a split bill).
 * Cash can be handed over in excess: the change is given back in the answer. A tip is kept apart from the sale.
 * A voucher or gift card comes off the code's balance, debt goes on a guest's account (manager's PIN).
 * No money is taken while the venue's shift is closed: it would be on no X or Z report.
 */
export async function POST(request: Request) {
  return withBoard(async (staff) => {
    const parsed = Input.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail("Check the amount.");
    const { tabId, method, amountFils, tenderedFils } = parsed.data;
    const tipFils = parsed.data.tipFils ?? 0;
    if (tenderedFils != null && method !== "cash") return fail("Only cash has change.");
    if (tipFils > 0 && !(TIP_METHODS as readonly string[]).includes(method)) return fail("A tip can be added to cash, card, Benefit, cheque or wallet only.");
    const change = changeFor(amountFils + tipFils, tenderedFils);
    if (change == null) return fail("The cash handed over is less than the amount.");
    const channel = await awayChannelOfTab(staff.venueId, tabId);
    if (!closeMethodAllowed(channel, method)) return fail("Close a Talabat or Keeta order as paid through that app, and only such an order.", 409);
    if (method !== "talabat" && method !== "keeta" && !(await payMethodsOf(staff.venueId))[method as ScreenMethod]) return fail("That way of paying is switched off for the venue.", 403);
    if (await payNeedsShift(staff.venueId)) return Response.json({ error: NO_SHIFT, noShift: true }, { status: 409 });
    const m = await tabMoney(staff.venueId, tabId).catch(() => null);
    if (!m) return fail("Bill not found.", 404);
    if (amountFils > m.balanceFils) return fail("That is more than is left on the bill.", 409);
    const closing = amountFils === m.balanceFils;
    if (!closing && !(await featureOn(staff.venueId, "split"))) return fail("Split payments are switched off for the venue.", 403);

    // The voucher, gift card or debt account first; given back if the payment does not go through.
    let undo: (() => Promise<unknown>) | null = null;
    const extra: PaymentExtra = { tipFils, note: parsed.data.note || null };
    if (method === "voucher" || method === "gift") {
      const code = cleanCode(parsed.data.code ?? "");
      if (code.length < 4) return fail("Type the code on the voucher or gift card.");
      const s = await spendCard(staff.venueId, method, code, amountFils);
      if (!s.ok) return fail(s.reason === "short" ? "There is not that much left on the card." : s.reason === "off" ? "That card is switched off." : s.reason === "busy" ? "The card was just used. Check it and try again." : "No card with that code.", 409);
      extra.refId = s.id;
      undo = () => refundCard(staff.venueId, s.id, amountFils);
    } else if (method === "debt") {
      if (!parsed.data.accountId) return fail("Pick the guest's account.");
      const ok = await managerApproval(staff, parsed.data.pin, request);
      if (!ok.ok) return fail(ok.error, ok.status);
      const accountId = parsed.data.accountId;
      const c = await chargeAccount(staff.venueId, accountId, amountFils);
      if (c !== "ok") return fail(c === "limit" ? "That is over the account's limit." : c === "off" ? "That account is switched off." : c === "busy" ? "The account was just used. Try again." : "Account not found.", 409);
      extra.refId = accountId;
      undo = () => unchargeAccount(staff.venueId, accountId, amountFils);
    }

    try {
      if (closing) {
        const r = await closeTabCash(staff.venueId, tabId, staff.id, method, tenderedFils ?? null, extra);
        if (r !== "ok") {
          await undo?.();
          if (r === "not_found") return fail("Bill not found.", 404);
          if (r === "busy") return fail(BUSY, 409);
          if (r === "wrong_method") return fail("Close a Talabat or Keeta order as paid through that app, and only such an order.", 409);
          return fail("A round on this bill is still open. Finish or cancel it first.", 409);
        }
        await logTable(staff.venueId, staff.id, "bill_closed", { tabId }, { method, amount_fils: amountFils, tip_fils: tipFils });
        return boardJson(request, { ...(await readBoard(staff.venueId)), changeFils: change, closed: tabId });
      }
      // Checked again under the bill's money lock (0054): two part payments at once can never take more than the bill.
      const taken = await withMoneyLock(staff.venueId, tabId, async () => {
        const now = await tabMoney(staff.venueId, tabId);
        if (amountFils >= now.balanceFils) return "over" as const;
        return (await recordTillPayment(staff.venueId, tabId, method, amountFils, tenderedFils ?? null, staff.id, extra)) ? "ok" as const : "not_ready" as const;
      });
      if (taken !== "ok") {
        await undo?.();
        if (taken === "busy") return fail(BUSY, 409);
        if (taken === "over") return fail("The bill changed. Check what is left and try again.", 409);
        return fail("Split payments need the till update on the database first (migration 0048).", 409);
      }
      await logTable(staff.venueId, staff.id, "bill_part_paid", { tabId }, { method, amount_fils: amountFils, tip_fils: tipFils });
      return boardJson(request, { ...(await readBoard(staff.venueId)), changeFils: change });
    } catch (e) {
      await undo?.();
      throw e;
    }
  });
}
