import { fail } from "@/lib/staffApi";
import { hubFromRequest } from "@/lib/hub/hubDb";
import { readBoard } from "@/lib/table/db";
import { readKitchen } from "@/lib/table/kitchenDb";
import { venueTax } from "@/lib/till/store";
import { db } from "@/lib/supabase";

/**
 * What the venue hub keeps a copy of, so the venue can carry on when the internet drops: the board (tables, bills,
 * menu), the rounds being made (to print each new one on its kitchen or bar printer) and the receipt settings.
 */
export async function GET(request: Request) {
  const hub = await hubFromRequest(request);
  if (!hub) return fail("Unknown or switched-off hub key.", 401);
  const [board, kitchen, tax, venue] = await Promise.all([
    readBoard(hub.venueId),
    readKitchen(hub.venueId),
    venueTax(hub.venueId),
    db().from("venues").select("name").eq("id", hub.venueId).maybeSingle(),
  ]);
  const { features: _features, ...receipt } = tax;
  void _features;
  // Each round's own reference from the till or the hub (0052), so the hub never prints a round it already printed offline.
  const ids = kitchen.orders.map((o) => o.id);
  const refs = ids.length ? await db().from("orders").select("id, client_ref").eq("venue_id", hub.venueId).in("id", ids) : { data: [], error: null };
  const refOf = new Map(((refs.error ? [] : refs.data) as { id: string; client_ref: string | null }[]).map((o) => [o.id, o.client_ref]));
  const orders = kitchen.orders.map((o) => ({ ...o, ref: refOf.get(o.id) ?? null }));
  return Response.json(
    { hub: { id: hub.id, name: hub.name }, venue: (venue.data as { name: string } | null)?.name ?? "", board, kitchen: { ...kitchen, orders }, receipt },
    { headers: { "cache-control": "no-store" } },
  );
}
