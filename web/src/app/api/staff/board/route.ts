import { withBoard } from "@/lib/boardLock";
import { readBoard } from "@/lib/table/db";

export async function GET() {
  return withBoard(async (staff) => Response.json(await readBoard(staff.venueId)));
}
