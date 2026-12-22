import { boardJson } from "@/lib/boardWire";
import { z } from "zod";
import { fail } from "@/lib/staffApi";
import { withBoard } from "@/lib/boardLock";
import { readBoard, setItemAvailable } from "@/lib/table/db";

const Input = z.object({ itemId: z.uuid(), available: z.boolean() });

/** Sold out, or back on. */
export async function POST(request: Request) {
  return withBoard(async (staff) => {
    const parsed = Input.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail("Check the item.");
    if (!(await setItemAvailable(staff.venueId, parsed.data.itemId, parsed.data.available))) return fail("Item not found.", 404);
    return boardJson(request, await readBoard(staff.venueId));
  });
}
