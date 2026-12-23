import { z } from "zod";

const DAY = 86_400_000;
/** Start of today in Bahrain (UTC+3), as epoch ms. */
const bahrainDayStart = (t = Date.now()) => { const s = t + 3 * 3600_000; return s - (s % DAY) - 3 * 3600_000; };

// Usage of the table games (migration 0060): what a play is, what the owner sees. Pure parts first, so they are tested on their own.

export const GAMES = ["xo", "dom", "bal", "bj"] as const;
export type Game = (typeof GAMES)[number];

export const GameEventInput = z.object({
  venue: z.string().regex(/^[a-z0-9-]{1,60}$/),
  table: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/).optional(),
  kind: z.enum(["open", "play"]),
  game: z.enum(["lobby", "xo", "dom", "bal", "bj"]),
  seconds: z.number().min(0).max(7200),
  outcome: z.enum(["open", "finished", "left"]),
  lang: z.enum(["en", "ar"]).default("en"),
}).refine((e) => (e.kind === "open" ? e.game === "lobby" && e.outcome === "open" : e.game !== "lobby" && e.outcome !== "open"));

export type GameRow = { kind: string; game: string; seconds: number; outcome: string; created_at: string };
export type GamesView = {
  days: number;
  opens: number;
  plays: number;
  finished: number;
  avgSeconds: number | null;
  perGame: { game: Game; plays: number; finished: number; avgSeconds: number | null }[];
  perDay: { day: string; opens: number; plays: number }[];
};

const bahrainDay = (iso: string) => new Date(new Date(iso).getTime() + 3 * 3600_000).toISOString().slice(0, 10);
const avg = (n: number[]) => (n.length ? Math.round(n.reduce((a, b) => a + b, 0) / n.length) : null);

/** The owner's numbers for the last `days` days (Bahrain days). Plays under 5 seconds were never logged, so every play counts. */
export function gamesView(rows: GameRow[], days: number, now = Date.now()): GamesView {
  const plays = rows.filter((r) => r.kind === "play");
  const perDay = [];
  for (let i = days - 1; i >= 0; i--) {
    const day = bahrainDay(new Date(bahrainDayStart(now) - i * DAY + 12 * 3600_000).toISOString());
    perDay.push({ day, opens: rows.filter((r) => r.kind === "open" && bahrainDay(r.created_at) === day).length, plays: plays.filter((r) => bahrainDay(r.created_at) === day).length });
  }
  return {
    days,
    opens: rows.filter((r) => r.kind === "open").length,
    plays: plays.length,
    finished: plays.filter((r) => r.outcome === "finished").length,
    avgSeconds: avg(plays.map((r) => r.seconds)),
    perGame: GAMES.map((g) => {
      const p = plays.filter((r) => r.game === g);
      return { game: g, plays: p.length, finished: p.filter((r) => r.outcome === "finished").length, avgSeconds: avg(p.map((r) => r.seconds)) };
    }),
    perDay,
  };
}


/** Is the games row switched on for this venue? GAMES_VENUES="roshinah,spaloon" (comma separated slugs). Off when unset. */
export function gamesOn(slug: string, env: string | undefined = process.env.GAMES_VENUES): boolean {
  return (env ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean).includes(slug.toLowerCase());
}
