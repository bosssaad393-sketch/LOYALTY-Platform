import { describe, expect, it } from "vitest";
import { GameEventInput, gamesOn, gamesView } from "../src/lib/gamesRules";

const NOW = Date.parse("2026-12-21T12:00:00Z");
const row = (kind: string, game: string, seconds: number, outcome: string, at: string) => ({ kind, game, seconds, outcome, created_at: at });

describe("table games usage", () => {
  it("accepts a play and an open, refuses mismatches and nonsense", () => {
    expect(GameEventInput.safeParse({ venue: "roshinah", kind: "play", game: "xo", seconds: 42, outcome: "finished", lang: "ar" }).success).toBe(true);
    expect(GameEventInput.safeParse({ venue: "roshinah", kind: "open", game: "lobby", seconds: 0, outcome: "open" }).success).toBe(true);
    expect(GameEventInput.safeParse({ venue: "roshinah", kind: "open", game: "xo", seconds: 0, outcome: "open" }).success).toBe(false);
    expect(GameEventInput.safeParse({ venue: "roshinah", kind: "play", game: "xo", seconds: 99999, outcome: "left" }).success).toBe(false);
    expect(GameEventInput.safeParse({ venue: "Bad Venue!", kind: "play", game: "xo", seconds: 9, outcome: "left" }).success).toBe(false);
    expect(GameEventInput.safeParse({ venue: "roshinah", kind: "play", game: "poker", seconds: 9, outcome: "left" }).success).toBe(false);
  });
  it("counts per game and per Bahrain day", () => {
    const v = gamesView([
      row("open", "lobby", 0, "open", "2026-12-21T04:10:00Z"),
      row("play", "xo", 60, "finished", "2026-12-21T04:20:00Z"),
      row("play", "xo", 20, "left", "2026-12-21T04:30:00Z"),
      row("play", "bal", 300, "finished", "2026-12-20T20:59:00Z"), // 23:59 Bahrain on the 20th
      row("play", "bj", 40, "finished", "2026-12-20T21:01:00Z"), // 00:01 Bahrain on the 21st
    ], 3, NOW);
    expect(v.plays).toBe(4); expect(v.opens).toBe(1); expect(v.finished).toBe(3);
    expect(v.perGame.find((g) => g.game === "xo")).toEqual({ game: "xo", plays: 2, finished: 1, avgSeconds: 40 });
    expect(v.perDay.map((d) => d.day)).toEqual(["2026-12-19", "2026-12-20", "2026-12-21"]);
    expect(v.perDay.map((d) => d.plays)).toEqual([0, 1, 3]);
  });
  it("is empty and honest with no rows", () => {
    const v = gamesView([], 14, NOW);
    expect(v.plays).toBe(0); expect(v.avgSeconds).toBeNull(); expect(v.perDay).toHaveLength(14);
  });
  it("is off unless the venue is listed", () => {
    expect(gamesOn("roshinah", undefined)).toBe(false);
    expect(gamesOn("roshinah", "")).toBe(false);
    expect(gamesOn("roshinah", "spaloon, Roshinah")).toBe(true);
    expect(gamesOn("roshinah", "spaloon")).toBe(false);
  });
});
