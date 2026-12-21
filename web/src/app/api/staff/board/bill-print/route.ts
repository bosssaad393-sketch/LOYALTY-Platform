import { z } from "zod";
import { fail } from "@/lib/staffApi";
import { withBoard } from "@/lib/boardLock";
import { receiptData } from "@/lib/till/store";
import { billEscpos } from "@/lib/till/escposBill";

const Input = z.object({ tabId: z.uuid() });

/** The bill of one tab of the signed-in venue as ESC/POS (base64) for a handheld's own 58 mm printer. */
export async function POST(request: Request) {
  return withBoard(async (staff) => {
    const parsed = Input.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail("Check the tab.");
    const r = await receiptData(staff.venueId, parsed.data.tabId);
    if (!r) return fail("Tab not found.", 404);
    return Response.json({ b64: Buffer.from(billEscpos(r)).toString("base64") });
  });
}
