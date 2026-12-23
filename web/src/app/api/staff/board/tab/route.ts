import { boardJson } from "@/lib/boardWire";
import { fail } from "@/lib/staffApi";
import { withBoard } from "@/lib/boardLock";
import { readBoard, setTabName } from "@/lib/table/db";
import { TabNameInput } from "@/lib/table/floor";

/** Names an open bill ("Hashem", "Ahmed's party") and sets how many guests sit at it (0049). Any staff. */
export async function POST(request: Request) {
  return withBoard(async (staff) => {
    const parsed = TabNameInput.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail("Check the name (up to 40 letters) and guests (1 to 99).");
    const { tabId, ...f } = parsed.data;
    const r = await setTabName(staff.venueId, tabId, f);
    if (r === "not_found") return fail("Bill not found or already closed.", 404);
    if (r === "not_ready") return fail("Naming bills needs the update on the database first (migration 0049).", 409);
    return boardJson(request, await readBoard(staff.venueId));
  });
}
