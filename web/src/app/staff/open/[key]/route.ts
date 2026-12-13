import { doorCookie, doorMatches } from "@/lib/staffDoor";

/**
 * The venue's secret staff link (lib/staffDoor.ts). The right key lets this browser in for 400 days and opens the
 * staff sign-in; anything else is a plain "not found", the same as any address that does not exist.
 */
export async function GET(request: Request, ctx: RouteContext<"/staff/open/[key]">) {
  const { key } = await ctx.params;
  if (!doorMatches(key)) return new Response("Not found", { status: 404, headers: { "content-type": "text/plain", "cache-control": "no-store" } });
  return new Response(null, { status: 303, headers: { location: new URL("/staff", request.url).toString(), "set-cookie": doorCookie(), "cache-control": "no-store", "referrer-policy": "no-referrer" } });
}
