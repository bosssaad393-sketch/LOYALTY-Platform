import { boardJson } from "@/lib/boardWire";
import { z } from "zod";
import { fail } from "@/lib/staffApi";
import { withBoard } from "@/lib/boardLock";
import { staffCardByPhone } from "@/lib/cards";
import { fullMobile } from "@/lib/dialCodes";
import { must } from "@/lib/must";
import { db } from "@/lib/supabase";
import { addTabGuest } from "@/lib/table/points";
import { readBoard } from "@/lib/table/db";
import { logTable } from "@/lib/table/audit";

const Input = z.object({ tabId: z.uuid(), mobile: z.string().trim().min(4).max(30), dial: z.string().regex(/^\+\d{1,4}$/).optional() });

/**
 * The cashier adds a member to an open bill by their mobile number (a guest who did not scan, or is on a new phone).
 * The first card on a bill keeps it; any further one is added beside it, so each guest gets their visit or share.
 */
export async function POST(request: Request) {
  return withBoard(async (staff) => {
    const parsed = Input.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail("Check the bill and the mobile number.");
    const phone = fullMobile(parsed.data.dial ?? "+973", parsed.data.mobile);
    if (!phone) return fail("That mobile number doesn't look right.");
    const tab = must(await db().from("tabs").select("id, card_id").eq("id", parsed.data.tabId).eq("venue_id", staff.venueId).eq("status", "open").maybeSingle()) as { id: string; card_id: string | null } | null;
    if (!tab) return fail("Bill not found.", 404);
    const cardId = await staffCardByPhone(staff.venueId, phone);
    if (!cardId) return fail("No member here with that number. The guest can join from the table's QR.", 404);
    if (!tab.card_id) {
      const set = must(await db().from("tabs").update({ card_id: cardId }).eq("id", tab.id).eq("venue_id", staff.venueId).eq("status", "open").is("card_id", null).select("id")) as unknown[];
      if (!set.length && !(await addTabGuest(staff.venueId, tab.id, cardId))) return fail("This bill cannot take another guest card.", 409);
    } else if (tab.card_id !== cardId && !(await addTabGuest(staff.venueId, tab.id, cardId))) {
      return fail("This bill cannot take another guest card.", 409);
    }
    await logTable(staff.venueId, staff.id, "guest_added", { tabId: tab.id });
    return boardJson(request, await readBoard(staff.venueId));
  });
}
