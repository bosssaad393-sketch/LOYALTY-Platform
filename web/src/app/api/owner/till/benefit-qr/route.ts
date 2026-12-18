import { z } from "zod";
import { fail } from "@/lib/staffApi";
import { withOwner } from "@/lib/ownerApi";
import { parsePhoto } from "@/lib/table/photo";
import { benefitQrOf, setBenefitQr } from "@/lib/till/benefitQr";

const NOT_READY = "The BenefitPay QR needs the database update first (migration 0057).";

export async function GET() {
  return withOwner(async (staff) => Response.json({ url: await benefitQrOf(staff.venueId) }));
}

/** Owner only: the venue's BenefitPay merchant QR, as a picture (shrunk in the owner's browser first). */
export async function POST(request: Request) {
  return withOwner(async (staff) => {
    const parsed = z.object({ image: z.string().max(1_000_000) }).safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail("That picture is too large. Please choose a smaller one.");
    const photo = parsePhoto(parsed.data.image);
    if (!photo) return fail("Please choose a JPEG, PNG or WebP picture of the QR.");
    if ((await setBenefitQr(staff, photo)) === "not_ready") return fail(NOT_READY, 409);
    return Response.json({ url: await benefitQrOf(staff.venueId) });
  }, true);
}

export async function DELETE() {
  return withOwner(async (staff) => {
    if ((await setBenefitQr(staff, null)) === "not_ready") return fail(NOT_READY, 409);
    return Response.json({ url: null });
  }, true);
}
