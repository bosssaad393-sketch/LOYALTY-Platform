import { z } from "zod";
import { fail } from "@/lib/staffApi";
import { withOwner } from "@/lib/ownerApi";
import { createHub, hubLog, listHubs, revokeHub } from "@/lib/hub/hubDb";

/** The venue's hubs and the last steps they sent. Owner only. */
export async function GET() {
  return withOwner(async (staff) => {
    const hubs = await listHubs(staff.venueId);
    if (!hubs) return fail("The venue hub needs the database update first (migration 0056).", 409);
    return Response.json({ hubs, log: await hubLog(staff.venueId) }, { headers: { "cache-control": "no-store" } });
  }, true);
}

const Input = z.union([
  z.object({ action: z.literal("add"), name: z.string().trim().min(1).max(40) }),
  z.object({ action: z.literal("off"), id: z.uuid() }),
]);

/** Add a hub (its key is shown once, to paste into the hub on the venue PC), or switch one off. Owner only. */
export async function POST(request: Request) {
  const parsed = Input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Give the hub a name, for example “Office PC”.");
  const input = parsed.data;
  return withOwner(async (staff) => {
    if (input.action === "add") {
      const r = await createHub(staff.venueId, input.name, staff.id);
      if (r === "not_ready") return fail("The venue hub needs the database update first (migration 0056).", 409);
      return Response.json({ id: r.id, key: r.key }, { headers: { "cache-control": "no-store" } });
    }
    return (await revokeHub(staff.venueId, input.id, staff.id)) ? Response.json({ ok: true }) : fail("That hub is not in the list, or is already off.", 404);
  }, true);
}
