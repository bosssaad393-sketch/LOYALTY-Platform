import "server-only";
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

