import { z } from "zod";
import { fail } from "@/lib/staffApi";
import { withBoard } from "@/lib/boardLock";
import { cleanCode, SETTLE_METHODS } from "@/lib/till/payMethods";
import { cardByCode, listAccounts, settleAccount } from "@/lib/till/tenders";

/** The guests' debt accounts, for the payment screen and paying a debt back (0064). */
export async function GET() {
  return withBoard(async (staff) => {
    const accounts = await listAccounts(staff.venueId, true);
    return Response.json({ ready: accounts != null, accounts: (accounts ?? []).map((a) => ({ id: a.id, name: a.name, balanceFils: a.balanceFils, limitFils: a.limitFils })) });
  });
}

const Input = z.discriminatedUnion("action", [
  z.object({ action: z.literal("check"), kind: z.enum(["voucher", "gift"]), code: z.string().max(40) }),
  z.object({ action: z.literal("settle"), accountId: z.uuid(), method: z.enum(SETTLE_METHODS), amountFils: z.number().int().min(1).max(100_000_000) }),
]);

/** What is left on a voucher or gift card, or a guest paying back what they owe (into the open shift). */
export async function POST(request: Request) {
  return withBoard(async (staff) => {
    const parsed = Input.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail("Check the code or the amount.");
    const d = parsed.data;
    if (d.action === "check") {
      const c = await cardByCode(staff.venueId, cleanCode(d.code));
      if (!c || c.kind !== d.kind) return fail("No card with that code.", 404);
      if (!c.active) return fail("That card is switched off.", 409);
      return Response.json({ code: c.code, kind: c.kind, balanceFils: c.balanceFils });
    }
    const r = await settleAccount(staff.venueId, staff.id, d.accountId, d.method, d.amountFils);
    if (r === "no_shift") return Response.json({ error: "No shift is open. Open the shift first, so this money is on the X and Z reports.", noShift: true }, { status: 409 });
    if (r === "over") return fail("That is more than the guest owes.", 409);
    if (r === "not_found") return fail("Account not found.", 404);
    if (r === "busy") return fail("The account was just used. Try again.", 409);
    if (r === "not_ready") return fail("Debt accounts need the till update on the database first (migration 0064).", 409);
    return Response.json({ ok: true });
  });
}
