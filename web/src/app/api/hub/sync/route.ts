import { z } from "zod";
import { fail } from "@/lib/staffApi";
import { applyHubEntries, HubEntry, hubFromRequest } from "@/lib/hub/hubDb";

const Input = z.object({ entries: z.array(HubEntry).min(1).max(200) });

/**
 * The venue hub sends what it did while the internet was down (rounds, served, paid bills), in order. Each step is
 * applied once, however many times it is sent. Signed in with the hub's own key (0056), never a staff cookie.
 */
export async function POST(request: Request) {
  const hub = await hubFromRequest(request);
  if (!hub) return fail("Unknown or switched-off hub key.", 401);
  const parsed = Input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Check the steps sent.");
  try {
    return Response.json({ results: await applyHubEntries(hub, parsed.data.entries) }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error("hub sync failed", e instanceof Error ? e.message : String(e));
    return fail("Could not apply the steps. They stay on the hub; try again.", 500);
  }
}
