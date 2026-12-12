import { withOwner } from "@/lib/ownerApi";
import { doorKey } from "@/lib/staffDoor";

/** The venue's secret staff link (lib/staffDoor.ts): opened once on a staff phone or tablet, it shows the staff sign-in. Owner only. */
export async function GET() {
  return withOwner(async () => Response.json({ path: `/staff/open/${doorKey()}` }, { headers: { "cache-control": "no-store" } }), true);
}
