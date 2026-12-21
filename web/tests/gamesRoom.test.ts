import { describe, expect, it } from "vitest";
import { applyMove, newRoomState, nextRound, publicView, roomCode, RoomInput } from "../src/lib/gamesRoom";

const room = () => { const s = newRoomState(3, "x-token-xxxxxxxxxxxx"); s.tokens.O = "o-token-oooooooooooo"; return s; };
const X = "x-token-xxxxxxxxxxxx", O = "o-token-oooooooooooo";

describe("friend play XO room", () => {
  it("makes four-letter codes and refuses bad input", () => {
    expect(roomCode()).toMatch(/^[A-Z]{4}$/);
    expect(RoomInput.safeParse({ act: "join", code: "abcd" }).success).toBe(true);
    expect(RoomInput.safeParse({ act: "join", code: "ab1d" }).success).toBe(false);
    expect(RoomInput.safeParse({ act: "move", code: "ABCD", token: "short", i: 1 }).success).toBe(false);
  });
  it("waits for the second player, then enforces turns, free cells and seats", () => {
    const waiting = newRoomState(3, X);
    expect(applyMove(waiting, X, 0)).toEqual({ ok: false, code: "waiting" });
    const s = room();
    expect(applyMove(s, O, 0)).toEqual({ ok: false, code: "not_your_turn" });
    expect(applyMove(s, "stranger-stranger-1", 0)).toEqual({ ok: false, code: "no_seat" });
    const r = applyMove(s, X, 4); expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.turn).toBe("O"); expect(r.state.b[4]).toBe("X");
    expect(applyMove(r.state, O, 4)).toEqual({ ok: false, code: "taken" });
    expect(applyMove(r.state, O, 99)).toEqual({ ok: false, code: "bad_cell" });
    expect(s.b[4]).toBe(""); // the old state is never changed
  });
  it("finds a win, a draw, and starts the next round with the other player first", () => {
    let s = room();
    for (const [t, i] of [[X, 0], [O, 3], [X, 1], [O, 4], [X, 2]] as [string, number][]) { const r = applyMove(s, t, i); if (!r.ok) throw new Error(r.code); s = r.state; }
    expect(s.win).toBe("X"); expect(s.line).toEqual([0, 1, 2]); expect(s.score.X).toBe(1);
    expect(applyMove(s, O, 8)).toEqual({ ok: false, code: "over" });
    const n = nextRound(s, O)!;
    expect(n.b.every((c) => c === "")).toBe(true); expect(n.turn).toBe("O"); expect(n.score.X).toBe(1);
    let d = room();
    for (const [t, i] of [[X, 0], [O, 1], [X, 2], [O, 4], [X, 3], [O, 5], [X, 7], [O, 6], [X, 8]] as [string, number][]) { const r = applyMove(d, t, i); if (!r.ok) throw new Error(r.code); d = r.state; }
    expect(d.win).toBe("draw"); expect(d.score.draw).toBe(1);
    expect(nextRound(room(), X)).toBeNull(); // nothing to restart mid-game
  });
  it("never shows the seat tokens to a phone", () => {
    const v = publicView(room(), X);
    expect(JSON.stringify(v)).not.toContain("token"); expect(v.seat).toBe("X"); expect(v.joined).toBe(true);
    expect(publicView(room(), "other").seat).toBeNull();
  });
});
