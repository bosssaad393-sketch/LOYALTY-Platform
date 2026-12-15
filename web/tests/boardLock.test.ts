import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FakeState } from "./helpers/fakeDb";

// The tables lock (Saad, 2026-12-12): the board and the till need a PIN of their own on top of the 12-hour staff sign-in,
// checked on the server. REAL staffAuth, pin and route code against the in-memory database; invented data only.

const h = vi.hoisted(() => ({ state: undefined as unknown as FakeState, jar: {} as Record<string, string> }));

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (n: string) => (h.jar[n] ? { value: h.jar[n] } : undefined) }) }));
vi.mock("next/server", async (actual) => ({ ...(await actual<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => ({}) }));
vi.mock("../src/lib/supabase", async () => {
  const { makeDb } = await import("./helpers/fakeDb");
  return { db: () => makeDb(h.state) };
});
vi.mock("../src/lib/table/db", () => ({ readBoard: async (venueId: string) => ({ venueId, tables: [], calls: [], orders: [], tabs: [], cardPaid: [], menu: [] }) }));
vi.mock("../src/lib/trustedTills", () => ({ staffPinAllowed: async () => true }));

process.env.STAFF_SESSION_SECRET = "test-secret-not-real";

import { newState } from "./helpers/fakeDb";
import { COOKIE_NAMES, makeSessionValue } from "../src/lib/staffAuth";
import { pinLookup } from "../src/lib/pin";
import { BOARD_COOKIE, BOARD_UNLOCK_MINUTES, boardUnlocked, makeBoardUnlock } from "../src/lib/boardLock";
import { GET as board } from "../src/app/api/staff/board/route";
import { POST as unlock } from "../src/app/api/staff/board/unlock/route";
import { POST as lock } from "../src/app/api/staff/board/lock/route";

const VA = "venue-a";
const VB = "venue-b";
const row = (id: string, venue: string, name: string, role: string, pin: string | null) => ({ id, venue_id: venue, name, role, active: true, pin_lookup: pin ? pinLookup(pin) : null });

beforeEach(() => {
  h.jar = {};
  h.state = newState({
    venues: [{ id: VA, slug: "a", name: "Venue A" }, { id: VB, slug: "b", name: "Venue B" }],
    staff_users: [
      row("u-sara", VA, "Sara", "staff", "7391"),
      row("u-owner", VA, "Owner", "owner", "482915"),
      row("u-other", VB, "Other", "staff", "5555"),
      row("u-dev", VA, "Dev", "developer", "918273"),
    ],
    pin_attempts: [],
    audit_log: [],
  });
});

const signIn = (id = "u-sara") => { h.jar[COOKIE_NAMES.staff] = makeSessionValue(id, "staff").value; };
const tryPin = (pin: string) => unlock(new Request("http://t/api", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": "1.1.1.1" }, body: JSON.stringify({ pin }) }));
const cookieValue = (r: Response) => /loyalty_board=([^;]*)/.exec(r.headers.get("set-cookie") ?? "")?.[1];

describe("the tables API", () => {
  it("refuses everyone who is not signed in", async () => {
    expect((await board()).status).toBe(401);
    expect((await tryPin("7391")).status).toBe(401);
  });

  it("refuses a signed-in phone that has not typed a PIN for the tables", async () => {
    signIn();
    const r = await board();
    expect(r.status).toBe(423);
    expect(await r.json()).toMatchObject({ locked: true });
  });

  it("opens with a PIN of the same venue, and every answer renews the unlock", async () => {
    signIn();
    const r = await tryPin("7391");
    expect(r.status).toBe(200);
    const value = cookieValue(r)!;
    expect(r.headers.get("set-cookie")).toContain(`Max-Age=${BOARD_UNLOCK_MINUTES * 60}`);
    expect(r.headers.get("set-cookie")).toContain("HttpOnly");
    h.jar[BOARD_COOKIE] = value;
    const b = await board();
    expect(b.status).toBe(200);
    expect(await b.json()).toMatchObject({ venueId: VA });
    expect(cookieValue(b)).toBeTruthy();
  });

  it("any PIN of the venue's team opens it, not only the signed-in person's", async () => {
    signIn();
    expect((await tryPin("482915")).status).toBe(200);
  });

  it("does not open with a wrong PIN, another venue's PIN or a developer's PIN, and counts the wrong tries", async () => {
    signIn();
    for (const pin of ["0000", "5555", "918273"]) {
      const r = await tryPin(pin);
      expect(r.status).toBe(403);
      expect(cookieValue(r)).toBeUndefined();
    }
    expect(h.state.tables.pin_attempts.length).toBeGreaterThanOrEqual(1);
  });

  it("Lock closes it again at once", async () => {
    signIn();
    const r = await lock();
    expect(r.headers.get("set-cookie")).toContain("loyalty_board=;");
    expect(r.headers.get("set-cookie")).toContain("Max-Age=0");
  });
});

describe("the unlock value", () => {
  it("only works for the person it was made for, and not when tampered with or expired", () => {
    const now = Date.now();
    const v = makeBoardUnlock("u-sara", now);
    expect(boardUnlocked(v, "u-sara", now)).toBe(true);
    expect(boardUnlocked(v, "u-owner", now)).toBe(false);
    expect(boardUnlocked(v.replace("u-sara", "u-owner"), "u-owner", now)).toBe(false);
    expect(boardUnlocked(v.slice(0, -2) + "xx", "u-sara", now)).toBe(false);
    expect(boardUnlocked(v, "u-sara", now + BOARD_UNLOCK_MINUTES * 60_000 + 1)).toBe(false);
    expect(boardUnlocked(undefined, "u-sara", now)).toBe(false);
    expect(boardUnlocked("garbage", "u-sara", now)).toBe(false);
  });

  it("another sign-in on the same phone cannot use it", async () => {
    signIn("u-owner");
    h.jar[BOARD_COOKIE] = makeBoardUnlock("u-sara");
    expect((await board()).status).toBe(423);
  });
});
