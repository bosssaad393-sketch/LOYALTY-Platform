import { getVenue } from "@/lib/supabase";
import { bagScan } from "@/lib/bag";

/** The delivery-bag card's QR (0058): counts the scan, then opens the venue's own join page marked as from a bag. */
export async function GET(request: Request, ctx: RouteContext<"/bag/[venue]">) {
  const { venue: slug } = await ctx.params;
  if (!/^[a-z0-9-]{1,60}$/.test(slug)) return new Response("Not found", { status: 404 });
  const venue = await getVenue(slug).catch(() => null);
  if (!venue) return new Response("Not found", { status: 404 });
  await bagScan(venue.id);
  return Response.redirect(new URL(`/join/${venue.slug}?src=bag`, request.url), 302);
}
