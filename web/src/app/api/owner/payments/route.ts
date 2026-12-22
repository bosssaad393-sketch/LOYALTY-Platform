import { z } from "zod";
import { fail } from "@/lib/staffApi";
import { withOwner } from "@/lib/ownerApi";
import { SCREEN_METHODS } from "@/lib/till/payMethods";
import { addAccount, issueCard, listAccounts, listCards, payMethodsOf, savePayMethods, setAccountActive, setCardActive } from "@/lib/till/tenders";

/** The till's ways to pay, vouchers and gift cards, and guests' debt accounts (0064). */
export async function GET() {
  return withOwner(async (staff) => {
    const [methods, cards, accounts] = await Promise.all([payMethodsOf(staff.venueId), listCards(staff.venueId), listAccounts(staff.venueId)]);
    return Response.json({ ready: cards != null && accounts != null, methods, cards: cards ?? [], accounts: accounts ?? [] });
  });
}

const Fils = z.number().int().min(1).max(10_000_000);
const Text = (n: number) => z.string().trim().max(n).transform((v) => v || null);
const Input = z.discriminatedUnion("action", [
  z.object({ action: z.literal("methods"), methods: z.object(Object.fromEntries(SCREEN_METHODS.map((m) => [m, z.boolean()])) as Record<(typeof SCREEN_METHODS)[number], z.ZodBoolean>) }),
  z.object({ action: z.literal("issue"), kind: z.enum(["voucher", "gift"]), amountFils: Fils, note: Text(120) }),
  z.object({ action: z.literal("card"), id: z.uuid(), active: z.boolean() }),
  z.object({ action: z.literal("account"), name: z.string().trim().min(2).max(80), phone: Text(20), limitFils: z.number().int().min(0).max(100_000_000).nullable(), note: Text(120) }),
  z.object({ action: z.literal("accountActive"), id: z.uuid(), active: z.boolean() }),
]);

/** Owner only. */
export async function POST(request: Request) {
  return withOwner(async (staff) => {
    const parsed = Input.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail("Check the amount and the name.");
    const d = parsed.data;
    const notReady = () => fail("Payment methods need the till update on the database first (migration 0064).", 409);
    if (d.action === "methods") {
      if ((await savePayMethods(staff.venueId, staff.id, d.methods)) === "not_ready") return notReady();
      return Response.json({ methods: await payMethodsOf(staff.venueId) });
    }
    if (d.action === "issue") {
      const c = await issueCard(staff.venueId, staff.id, d.kind, d.amountFils, d.note);
      return c === "not_ready" ? notReady() : Response.json({ card: c });
    }
    if (d.action === "card") return (await setCardActive(staff.venueId, staff.id, d.id, d.active)) ? Response.json({ ok: true }) : fail("Not found.", 404);
    if (d.action === "account") {
      const a = await addAccount(staff.venueId, staff.id, d);
      return a === "not_ready" ? notReady() : Response.json({ account: a });
    }
    return (await setAccountActive(staff.venueId, staff.id, d.id, d.active)) ? Response.json({ ok: true }) : fail("Not found.", 404);
  }, true);
}
