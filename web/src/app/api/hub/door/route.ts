import { fail } from "@/lib/staffApi";
import { hubFromRequest } from "@/lib/hub/hubDb";
import { doorCookie } from "@/lib/staffDoor";

/**
 * Lets the venue's own device in through the staff door (lib/staffDoor.ts) with its hub key, so the Sunmi app needs
 * no secret staff link typed into it. It opens the door only: the staff PIN is still asked as on any device.
 */
export async function GET(request: Request) {
  const hub = await hubFromRequest(request);
  if (!hub) return fail("Unknown or switched-off hub key.", 401);
  return new Response(null, { status: 204, headers: { "set-cookie": doorCookie(), "cache-control": "no-store" } });
}
