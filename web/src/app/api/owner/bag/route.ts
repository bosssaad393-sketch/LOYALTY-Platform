import { z } from "zod";
import { fail } from "@/lib/staffApi";
import { withOwner } from "@/lib/ownerApi";
import { bagStats, setBagOffer } from "@/lib/bag";

/** The delivery-bag card's numbers (owner and managers read). */
export async function GET() {
  return withOwner(async (staff) => Response.json(await bagStats(staff.venueId)));
}

/** Owner only: the line printed on the card. */
export async function POST(request: Request) {
  return withOwner(async (staff) => {
    const parsed = z.object({ offer: z.string().max(120) }).safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail("Keep the line under 120 letters.");
    if ((await setBagOffer(staff, parsed.data.offer)) === "not_ready") return fail("The bag card needs the database update first (migration 0058).", 409);
    return Response.json(await bagStats(staff.venueId));
  }, true);
}
