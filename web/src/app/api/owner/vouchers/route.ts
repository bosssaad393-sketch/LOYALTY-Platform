import { fail } from "@/lib/staffApi";
import { withOwner } from "@/lib/ownerApi";
import { z } from "zod";
import { VoucherInput, deleteVoucher, listVouchers, saveVoucher, voucherCounts } from "@/lib/vouchersDb";
import { sendCardDesign } from "@/lib/cardDesign";

/** The venue's vouchers with how many were unlocked, used and are still waiting. */
export async function GET() {
  return withOwner(async (staff) => {
    const [vouchers, counts] = await Promise.all([listVouchers(staff.venueId), voucherCounts(staff.venueId)]);
    return Response.json({ vouchers: vouchers.map((v) => ({ ...v, counts: counts[v.id] ?? { issued: 0, redeemed: 0, waiting: 0 } })) });
  });
}

/** Owner only: add a voucher, or change one (send its id). */
export async function POST(request: Request) {
  return withOwner(async (staff) => {
    const parsed = VoucherInput.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail("Check the voucher: a title (up to 80 characters) and, if it expires, a number of days.");
    const saved = await saveVoucher(staff, parsed.data);
    if (saved === "not_found") return fail("Voucher not found.", 404);
    if (saved === "bad_branch") return fail("That branch is not one of yours.");
    if (saved === "no_visit_number") return fail("Say which visit unlocks this gift: a number from 2 to 1000.");
    if (saved === "too_many") return fail("You can keep 3 gifts at most. Delete one to add another.");
    // A gift that guests are holding was changed: its name is printed on their Wallet cards, so the saved cards are
    // told to fetch themselves again. Best effort: the card also refreshes at the guest's next visit.
    if (parsed.data.id) {
      const waiting = (await voucherCounts(staff.venueId).catch(() => ({} as Record<string, { waiting: number }>)))[saved.id]?.waiting ?? 0;
      if (waiting > 0) await sendCardDesign(staff.venueId, staff.id).catch((e) => console.error("gift change refresh failed", e instanceof Error ? e.message : e));
    }
    return Response.json({ voucher: saved });
  }, true);
}

const Del = z.object({ id: z.uuid() });

/**
 * Owner only: delete a gift for good. It leaves every guest's card with it; the Wallet cards of guests who were
 * holding it are told to fetch themselves again (best effort, as after a change).
 */
export async function DELETE(request: Request) {
  return withOwner(async (staff) => {
    const parsed = Del.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail("Gift missing.");
    const gone = await deleteVoucher(staff, parsed.data.id);
    if (gone === "not_found") return fail("Gift not found.", 404);
    if (gone.waiting > 0) await sendCardDesign(staff.venueId, staff.id).catch((e) => console.error("gift delete refresh failed", e instanceof Error ? e.message : e));
    return Response.json({ deleted: true, title: gone.title, waiting: gone.waiting });
  }, true);
}
