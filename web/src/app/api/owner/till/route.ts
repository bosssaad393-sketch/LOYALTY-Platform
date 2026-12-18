import { fail } from "@/lib/staffApi";
import { withOwner } from "@/lib/ownerApi";
import { readTillSettings, saveTillSettings, TillSettingsInput } from "@/lib/till/settings";
import { practiceUrl } from "@/lib/practice";

/** The till's VAT, receipt text and modules. */
export async function GET() {
  // practiceUrl: the training till (PRACTICE_URL), so the owner can send staff to practise on it.
  return withOwner(async (staff) => Response.json({ ...(await readTillSettings(staff.venueId)), practiceUrl: practiceUrl() }));
}

/** Owner only. */
export async function POST(request: Request) {
  return withOwner(async (staff) => {
    const parsed = TillSettingsInput.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail("Check the VAT rate (0 to 50%) and the receipt text (up to 300 characters).");
    if ((await saveTillSettings(staff, parsed.data)) === "not_ready") return fail("The till update is not on the database yet (migration 0048).", 409);
    return Response.json(await readTillSettings(staff.venueId));
  }, true);
}
