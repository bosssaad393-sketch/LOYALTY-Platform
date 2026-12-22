import { boardJson } from "@/lib/boardWire";
import { withBoard } from "@/lib/boardLock";
import { readBoard } from "@/lib/table/db";

// The tests call this with no request: then nothing is left out.
export async function GET(request: Request = new Request("http://board.local/")) {
  return withBoard(async (staff) => boardJson(request, await readBoard(staff.venueId)));
}
