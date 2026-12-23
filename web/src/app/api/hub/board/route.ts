import { createHash } from "node:crypto";
import { fail } from "@/lib/staffApi";
import { hubFromRequest } from "@/lib/hub/hubDb";
import { readBoard } from "@/lib/table/db";
import { readKitchen } from "@/lib/table/kitchenDb";
import { missing, venueTax } from "@/lib/till/store";
import { db } from "@/lib/supabase";

/**
 * What the venue hub keeps a copy of, so the venue can carry on when the internet drops: the board (tables, bills,
 * menu), the rounds being made (to print each new one on its kitchen or bar printer) and the receipt settings.
 *
 * `?only=kitchen` is for a device that only prints (the Sunmi app): no board, so the answer is a few KB, and an
 * unchanged answer is an empty 304 (`if-none-match`), since it asks every 3 seconds.
 */
export async function GET(request: Request) {
  const hub = await hubFromRequest(request);
  if (!hub) return fail("Unknown or switched-off hub key.", 401);
  const kitchenOnly = new URL(request.url).searchParams.get("only") === "kitchen";
  const [board, kitchen, tax, venue] = await Promise.all([
    kitchenOnly ? null : readBoard(hub.venueId),
    readKitchen(hub.venueId),
    venueTax(hub.venueId),
    db().from("venues").select("name").eq("id", hub.venueId).maybeSingle(),
  ]);
  const { features: _features, ...receipt } = tax;
  void _features;
  // Each round's own reference from the till or the hub (0052), so the hub never prints a round it already printed offline.
  const ids = kitchen.orders.map((o) => o.id);
  const refs = ids.length ? await db().from("orders").select("id, client_ref").eq("venue_id", hub.venueId).in("id", ids) : { data: [], error: null };
  // Without its reference a round looks like nobody's and prints twice, so a failed read is no answer: they ask again.
  if (refs.error && !missing(refs.error)) return fail("Try again.", 503);
  const refOf = new Map(((refs.error ? [] : refs.data) as { id: string; client_ref: string | null }[]).map((o) => [o.id, o.client_ref]));
  // Printing programs print only "new". A held round waits for Fire; a "dp-" round is printed by the handheld that took
  // it (lib/table/localPrint.ts) and by nobody else.
  const orders = kitchen.orders.map((o) => {
    const ref = refOf.get(o.id) ?? null;
    return { ...o, ref, status: o.status !== "new" ? o.status : o.held ? "held" : ref?.startsWith("dp-") ? "printed" : "new" };
  });
  const venueName = (venue.data as { name: string } | null)?.name ?? "";
  if (kitchenOnly) {
    const { now: _now, ...steady } = kitchen;
    void _now;
    const etag = `"${createHash("sha1").update(JSON.stringify([venueName, steady, orders])).digest("base64url").slice(0, 16)}"`;
    const headers = { etag, "cache-control": "no-store" };
    if (request.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });
    return Response.json({ hub: { id: hub.id, name: hub.name }, venue: venueName, kitchen: { ...kitchen, orders } }, { headers });
  }
  return Response.json(
    { hub: { id: hub.id, name: hub.name }, venue: venueName, board, kitchen: { ...kitchen, orders }, receipt },
    { headers: { "cache-control": "no-store" } },
  );
}
