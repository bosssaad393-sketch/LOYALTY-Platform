import { getVenue } from "@/lib/supabase";
import { findTable } from "@/lib/table/db";
import { addGameEvent } from "@/lib/games";
import { GameEventInput } from "@/lib/gamesRules";
import { callerBucket, allowed } from "@/lib/rateLimitDb";

/**
 * The table games report one line per play (which game, how many seconds, finished or left) so the owner can see whether guests
 * use them. Public, like the guest page; nothing about the guest is sent or kept. Capped per phone so a script cannot flood it.
 */
export async function POST(request: Request) {
  const parsed = GameEventInput.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ code: "invalid" }, { status: 400 });
  const venue = await getVenue(parsed.data.venue).catch(() => null);
  if (!venue) return Response.json({ code: "not_found" }, { status: 404 });
  if (!(await allowed({ bucket: `games:${callerBucket(request.headers)}`, max: 1200, windowSeconds: 60 * 60 }))) return Response.json({ code: "too_many" }, { status: 429 });
  const table = parsed.data.table ? await findTable(parsed.data.table).catch(() => null) : null;
  await addGameEvent(venue.id, table && table.venueId === venue.id ? table.id : null, parsed.data);
  return new Response(null, { status: 204 });
}
