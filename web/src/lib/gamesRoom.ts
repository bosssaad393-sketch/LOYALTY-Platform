import { z } from "zod";

/** Friend play for XO: the rules of a room, kept free of the database so they can be tested on their own. */
export type Seat = "X" | "O";
export type RoomState = {
  n: 3 | 4;
  b: string[];
  turn: Seat;
  win: Seat | "draw" | null;
  line: number[] | null;
  tokens: { X: string; O: string | null };
  score: { X: number; O: number; draw: number };
};

const lines = (n: number): number[][] => {
  const L: number[][] = [];
  for (let i = 0; i < n; i++) {
    L.push(Array.from({ length: n }, (_, j) => i * n + j), Array.from({ length: n }, (_, j) => j * n + i));
  }
  L.push(Array.from({ length: n }, (_, i) => i * n + i), Array.from({ length: n }, (_, i) => i * n + (n - 1 - i)));
  return L;
};

export function newRoomState(n: 3 | 4, xToken: string): RoomState {
  return { n, b: Array(n * n).fill(""), turn: "X", win: null, line: null, tokens: { X: xToken, O: null }, score: { X: 0, O: 0, draw: 0 } };
}

export function seatOf(s: RoomState, token: string | null | undefined): Seat | null {
  if (!token) return null;
  if (s.tokens.X === token) return "X";
  if (s.tokens.O === token) return "O";
  return null;
}

export type MoveResult = { ok: true; state: RoomState } | { ok: false; code: "no_seat" | "not_your_turn" | "waiting" | "over" | "taken" | "bad_cell" };

export function applyMove(s: RoomState, token: string, i: number): MoveResult {
  const seat = seatOf(s, token);
  if (!seat) return { ok: false, code: "no_seat" };
  if (!s.tokens.O) return { ok: false, code: "waiting" };
  if (s.win) return { ok: false, code: "over" };
  if (s.turn !== seat) return { ok: false, code: "not_your_turn" };
  if (!Number.isInteger(i) || i < 0 || i >= s.b.length) return { ok: false, code: "bad_cell" };
  if (s.b[i]) return { ok: false, code: "taken" };
  const next: RoomState = { ...s, b: [...s.b], score: { ...s.score } };
  next.b[i] = seat;
  const hit = lines(s.n).find((l) => l.every((k) => next.b[k] === seat));
  if (hit) { next.win = seat; next.line = hit; next.score[seat]++; }
  else if (next.b.every(Boolean)) { next.win = "draw"; next.score.draw++; }
  else next.turn = seat === "X" ? "O" : "X";
  return { ok: true, state: next };
}

/** A new round in the same room: the board clears and the starter swaps, the score stays. */
export function nextRound(s: RoomState, token: string): RoomState | null {
  if (!seatOf(s, token) || !s.win) return null;
  return { ...s, b: Array(s.n * s.n).fill(""), win: null, line: null, turn: s.turn === "X" ? "O" : "X" };
}

/** What a phone may see: everything except the seat tokens, plus which seat it holds. */
export function publicView(s: RoomState, token: string | null | undefined) {
  return { n: s.n, b: s.b, turn: s.turn, win: s.win, line: s.line, score: s.score, seat: seatOf(s, token), joined: !!s.tokens.O };
}

export const RoomInput = z.discriminatedUnion("act", [
  z.object({ act: z.literal("create"), venue: z.string().regex(/^[a-z0-9-]{1,60}$/), n: z.union([z.literal(3), z.literal(4)]).default(3) }),
  z.object({ act: z.literal("join"), code: z.string().regex(/^[A-Za-z]{4}$/) }),
  z.object({ act: z.literal("move"), code: z.string().regex(/^[A-Za-z]{4}$/), token: z.string().min(16).max(64), i: z.number().int().min(0).max(15) }),
  z.object({ act: z.literal("again"), code: z.string().regex(/^[A-Za-z]{4}$/), token: z.string().min(16).max(64) })
]);

const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ";
export const roomCode = (rand: () => number = Math.random) => Array.from({ length: 4 }, () => LETTERS[Math.floor(rand() * LETTERS.length)]).join("");
