import "server-only";
import { randomBytes } from "node:crypto";
import { newRoomState, roomCode, type RoomState } from "./gamesRoom";
import type { z } from "zod";
import { must } from "./must";
import { db } from "./supabase";
import { bahrainDayStart, DAY } from "./ownerApi";
import { gamesView, type GameEventInput, type GameRow, type GamesView } from "./gamesRules";

export async function addGameEvent(venueId: string, tableId: string | null, e: z.infer<typeof GameEventInput>): Promise<void> {
  must(await db().from("game_events").insert({ venue_id: venueId, table_id: tableId, kind: e.kind, game: e.game, seconds: Math.round(e.seconds), outcome: e.outcome, lang: e.lang }));
}

export async function readGames(venueId: string, days = 14): Promise<GamesView> {
  const since = new Date(bahrainDayStart() - (days - 1) * DAY).toISOString();
  const rows = must(await db().from("game_events").select("kind, game, seconds, outcome, created_at").eq("venue_id", venueId).gte("created_at", since).order("created_at", { ascending: false }).limit(20000)) as GameRow[];
  return gamesView(rows, days);
}


/* ===== friend play rooms (migration 0062) ===== */

export class RoomsNotReady extends Error {}

export type RoomRow = { code: string; venue_id: string; state: RoomState; version: number };

export async function createRoom(venueId: string, n: 3 | 4): Promise<{ code: string; token: string; row: RoomRow }> {
  await db().from("game_rooms").delete().lt("updated_at", new Date(Date.now() - 6 * 3600_000).toISOString());
  const token = randomBytes(18).toString("base64url");
  for (let tries = 0; tries < 8; tries++) {
    const code = roomCode();
    const row = { code, venue_id: venueId, game: "xo", state: newRoomState(n, token), version: 1 };
    const { error } = await db().from("game_rooms").insert(row);
    if (!error) return { code, token, row };
    // A missing table (migration 0062 not applied yet) is "not ready", not "no free code": say so instead of failing 8 times.
    if (error.code === "42P01" || error.code === "PGRST205" || /game_rooms/.test(error.message ?? "") && /does not exist|schema cache/.test(error.message ?? "")) throw new RoomsNotReady();
  }
  throw new Error("no free room code");
}

export async function readRoom(code: string): Promise<RoomRow | null> {
  const { data } = await db().from("game_rooms").select("code, venue_id, state, version").eq("code", code.toUpperCase()).maybeSingle();
  return (data as RoomRow | null) ?? null;
}

/** Writes only if nobody moved since `version` was read (compare and swap), so two taps at once cannot both win. */
export async function saveRoom(code: string, version: number, state: RoomState): Promise<boolean> {
  const { data } = await db().from("game_rooms").update({ state, version: version + 1, updated_at: new Date().toISOString() }).eq("code", code).eq("version", version).select("code");
  return Array.isArray(data) && data.length === 1;
}
