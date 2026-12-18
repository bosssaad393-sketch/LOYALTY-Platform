import { z } from "zod";
import { fail } from "@/lib/staffApi";
import { withBoard } from "@/lib/boardLock";
import { db } from "@/lib/supabase";
import { must } from "@/lib/must";
import { receiptUrl } from "@/lib/receipt/link";

const Input = z.object({ tabId: z.uuid() });

/** The guest's receipt link for a closed bill of this venue, for the cashier's WhatsApp message (sent by hand). */
export async function POST(request: Request) {
  return withBoard(async (staff) => {
    const parsed = Input.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail("Check the tab.");
    const tab = must(await db().from("tabs").select("id, status").eq("id", parsed.data.tabId).eq("venue_id", staff.venueId).maybeSingle()) as { id: string; status: string } | null;
    if (!tab) return fail("Tab not found.", 404);
    if (tab.status === "open") return fail("Close the bill first.", 409);
    const url = receiptUrl(tab.id);
    if (!url) return fail("Receipt links need the site address (PUBLIC_BASE_URL) set up first.", 409);
    return Response.json({ url });
  });
}
