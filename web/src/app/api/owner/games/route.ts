import { withOwner } from "@/lib/ownerApi";
import { readGames } from "@/lib/games";

/** How the table games are used, last 14 days. */
export async function GET() {
  return withOwner(async (staff) => Response.json(await readGames(staff.venueId, 14)));
}
