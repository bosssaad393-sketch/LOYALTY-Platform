import { getVenue } from "@/lib/supabase";
import { createRoom, readRoom, RoomsNotReady, saveRoom } from "@/lib/games";
import { gamesOn } from "@/lib/gamesRules";
import { applyMove, nextRound, publicView, RoomInput, seatOf } from "@/lib/gamesRoom";
import { randomBytes } from "node:crypto";
import { callerBucket, allowed } from "@/lib/rateLimitDb";

/**
 * Friend play: two guests play XO on their own phones through a four-letter room code. The server holds the board and
 * checks every move (whose turn, free cell), so a phone cannot cheat. Nothing about the guests is stored.
 * Phones ask for the board every second or so (GET, tiny); each move is one POST.
 */
export async function POST(request: Request) {
  const parsed = RoomInput.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ code: "invalid" }, { status: 400 });
  const input = parsed.data;
  const caller = callerBucket(request.headers);

  if (input.act === "create") {
    if (!gamesOn(input.venue)) return Response.json({ code: "not_found" }, { status: 404 });
    const venue = await getVenue(input.venue).catch(() => null);
    if (!venue) return Response.json({ code: "not_found" }, { status: 404 });
    if (!(await allowed({ bucket: `gameroom-new:${caller}`, max: 200, windowSeconds: 60 * 60 }))) return Response.json({ code: "too_many" }, { status: 429 });
    const r = await createRoom(venue.id, input.n).catch((e) => (e instanceof RoomsNotReady ? null : Promise.reject(e)));
    if (!r) return Response.json({ code: "not_ready" }, { status: 503 });
    return Response.json({ code: r.code, token: r.token, ...publicView(r.row.state, r.token), version: 1 });
  }

  const code = input.code.toUpperCase();
  // Counted per room, not per address: every guest on the restaurant's Wi-Fi shares one address.
  if (!(await allowed({ bucket: `gameroom:${code}`, max: 1200, windowSeconds: 60 * 60 }))) return Response.json({ code: "too_many" }, { status: 429 });
  const room = await readRoom(code);
  if (!room) return Response.json({ code: "no_room" }, { status: 404 });
  let s = room.state;

  if (input.act === "join") {
    if (s.tokens.O) return Response.json({ code: "full" }, { status: 409 });
    const token = randomBytes(18).toString("base64url");
    s = { ...s, tokens: { ...s.tokens, O: token } };
    if (!(await saveRoom(code, room.version, s))) {
      const again = await readRoom(code);
      if (again?.state.tokens.O) return Response.json({ code: "full" }, { status: 409 });
      return Response.json({ code: "busy" }, { status: 409 });
    }
    return Response.json({ code, token, ...publicView(s, token), version: room.version + 1 });
  }

  if (input.act === "move") {
    const r = applyMove(s, input.token, input.i);
    if (!r.ok) return Response.json({ code: r.code }, { status: r.code === "no_seat" ? 403 : 409 });
    if (!(await saveRoom(code, room.version, r.state))) return Response.json({ code: "busy" }, { status: 409 });
    return Response.json({ ...publicView(r.state, input.token), version: room.version + 1 });
  }

  const next = nextRound(s, input.token);
  if (!next) return Response.json({ code: seatOf(s, input.token) ? "over_first" : "no_seat" }, { status: 409 });
  if (!(await saveRoom(code, room.version, next))) return Response.json({ code: "busy" }, { status: 409 });
  return Response.json({ ...publicView(next, input.token), version: room.version + 1 });
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = (url.searchParams.get("code") ?? "").toUpperCase();
  if (!/^[A-Z]{4}$/.test(code)) return Response.json({ code: "invalid" }, { status: 400 });
  // No limit on this read: it is a tiny answer, phones ask about once a second, and a shared Wi-Fi address would hit any per-address cap.
  const room = await readRoom(code);
  if (!room) return Response.json({ code: "no_room" }, { status: 404 });
  const since = Number(url.searchParams.get("since") ?? 0);
  if (since === room.version) return new Response(null, { status: 204 });
  return Response.json({ ...publicView(room.state, url.searchParams.get("token")), version: room.version });
}
