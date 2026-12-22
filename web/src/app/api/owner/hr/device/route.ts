import { z } from "zod";
import { deviceOf, setDevice } from "@/lib/hrDb";
import { withOwner } from "@/lib/ownerApi";
import { fail } from "@/lib/staffApi";

/** HR: the venue's fingerprint clock (serial number and when it last called in). Owner only. */
export async function GET() {
  return withOwner(async (staff) => Response.json({ device: await deviceOf(staff.venueId) }, { headers: { "cache-control": "no-store" } }), true);
}

/** Registers the clock by its serial number, or removes it (serial: null). */
export async function POST(request: Request) {
  return withOwner(async (staff) => {
    const parsed = z.object({ serial: z.string().trim().regex(/^[A-Za-z0-9]{6,32}$/).nullable() }).safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail("Check the serial number: letters and digits only, as shown on the device.");
    return (await setDevice(staff.venueId, parsed.data.serial)) === "taken" ? fail("This serial number is already registered.", 409) : Response.json({ ok: true });
  }, true);
}
