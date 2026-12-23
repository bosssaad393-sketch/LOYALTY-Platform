import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FakeState } from "./helpers/fakeDb";

// The staff door (Saad, 2026-12-12): typing /staff or /staff/board must not get anyone to the sign-in. Only a browser
// let in by the secret staff link (or the join link, or already signed in) sees it. REAL route code, in-memory database.

const h = vi.hoisted(() => ({ state: undefined as unknown as FakeState, jar: {} as Record<string, string> }));

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (n: string) => (h.jar[n] ? { value: h.jar[n] } : undefined) }) }));
vi.mock("next/server", async (actual) => ({ ...(await actual<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => ({}) }));
vi.mock("../src/lib/supabase", async () => {
  const { makeDb } = await import("./helpers/fakeDb");
  return { db: () => makeDb(h.state) };
});

process.env.STAFF_SESSION_SECRET = "test-secret-not-real";
process.env.BRAND_DEFAULT_VENUE = "a";

import { newState } from "./helpers/fakeDb";
import { COOKIE_NAMES, makeSessionValue } from "../src/lib/staffAuth";
import { pinLookup } from "../src/lib/pin";
import { DOOR_COOKIE, doorKey, doorMatches, doorOpenFor, staffDoorOpen } from "../src/lib/staffDoor";
import { GET as open } from "../src/app/staff/open/[key]/route";
import { POST as pinLogin } from "../src/app/api/staff/pin-login/route";

const VA = "venue-a";
const row = (id: string, name: string, role: string, pin: string) => ({ id, venue_id: VA, name, role, active: true, pin_lookup: pinLookup(pin) });

beforeEach(() => {
  h.jar = {};
  h.state = newState({
    venues: [{ id: VA, slug: "a", name: "Venue A" }],
    staff_users: [row("u-owner", "Owner", "owner", "482915"), row("u-sara", "Sara", "staff", "7391")],
    pin_attempts: [],
    audit_log: [],
  });
});

const openLink = (key: string) => open(new Request(`http://t/staff/open/${key}`), { params: Promise.resolve({ key }) } as never);
const login = (pin: string, area: string | undefined, cookie?: string) =>
  pinLogin(new Request("http://t/api", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": "1.1.1.1", ...(cookie ? { cookie } : {}) }, body: JSON.stringify({ pin, area, venue: "a" }) }));

describe("the secret staff link", () => {
  it("lets this browser in for 400 days and goes to the sign-in", async () => {
    const r = await openLink(doorKey());
    expect(r.status).toBe(303);
    expect(r.headers.get("location")).toBe("http://t/staff");
    expect(r.headers.get("set-cookie")).toContain(`${DOOR_COOKIE}=${doorKey()}`);
    expect(r.headers.get("set-cookie")).toContain(`Max-Age=${400 * 86400}`);
    expect(r.headers.get("set-cookie")).toContain("HttpOnly");
  });

  it("any other key is a plain not found, and sets nothing", async () => {
    for (const key of ["guess", doorKey().slice(0, -1) + "x", ""]) {
      const r = await openLink(key);
      expect(r.status).toBe(404);
      expect(r.headers.get("set-cookie")).toBeNull();
    }
  });

  it("is different for every venue and changes with STAFF_DOOR_VERSION", () => {
    expect(doorKey("a")).not.toBe(doorKey("b"));
    expect(doorKey("a", { ...process.env, STAFF_DOOR_VERSION: "2" })).not.toBe(doorKey("a"));
    expect(doorMatches(doorKey("b"), "a")).toBe(false);
  });
});

describe("who is let in", () => {
  it("not a browser that only typed the address", async () => {
    expect(doorOpenFor(null)).toBe(false);
    expect(doorOpenFor(`${DOOR_COOKIE}=made-up`)).toBe(false);
    expect(await staffDoorOpen()).toBe(false);
    // A venue that switched the door off (STAFF_DOOR=off) shows the sign-in to everyone; the PIN still guards it.
    process.env.STAFF_DOOR = "off";
    try { expect(doorOpenFor(null)).toBe(true); expect(await staffDoorOpen()).toBe(true); } finally { delete process.env.STAFF_DOOR; }
    expect(doorOpenFor(null)).toBe(false);
  });

  it("a browser with the door cookie, or already signed in as staff or owner", async () => {
    expect(doorOpenFor(`${DOOR_COOKIE}=${doorKey()}`)).toBe(true);
    expect(doorOpenFor(`x=1; ${COOKIE_NAMES.staff}=${makeSessionValue("u-sara", "staff").value}`)).toBe(true);
    expect(doorOpenFor(`${COOKIE_NAMES.owner}=${makeSessionValue("u-owner", "owner").value}`)).toBe(true);
    // a staff cookie relabelled for another screen does not count
    expect(doorOpenFor(`${COOKIE_NAMES.owner}=${makeSessionValue("u-sara", "staff").value}`)).toBe(false);
    h.jar[DOOR_COOKIE] = doorKey();
    expect(await staffDoorOpen()).toBe(true);
  });

  it("everyone in a sample deployment (its PINs are printed on screen anyway)", () => {
    vi.stubEnv("ORBYN_DEMO", "1");
    expect(doorOpenFor(null)).toBe(true);
    vi.unstubAllEnvs();
  });
});

describe("till sign-in behind the door", () => {
  it("is not found for a browser that was not let in, before any PIN is checked", async () => {
    const r = await login("7391", "staff");
    expect(r.status).toBe(404);
    expect(r.headers.get("set-cookie")).toBeNull();
    expect(h.state.tables.pin_attempts).toHaveLength(0);
    // asking for no screen is the till too
    expect((await login("7391", undefined)).status).toBe(404);
  });

  it("the owner screen keeps its own sign-in, and it never hands out a till cookie or the door", async () => {
    expect((await login("482915", "owner")).status).toBe(200);
    // a staff PIN typed on the owner screen gets no till cookie (the owner screens check the role themselves)
    const r = await login("7391", "owner");
    expect(r.headers.get("set-cookie") ?? "").not.toContain(`${COOKIE_NAMES.staff}=`);
    expect(r.headers.get("set-cookie") ?? "").not.toContain(`${DOOR_COOKIE}=`);
  });

  it("works through the door and renews it", async () => {
    const r = await login("7391", "staff", `${DOOR_COOKIE}=${doorKey()}`);
    expect(r.status).toBe(200);
    const set = r.headers.get("set-cookie") ?? "";
    expect(set).toContain(`${COOKIE_NAMES.staff}=`);
    expect(set).toContain(`${DOOR_COOKIE}=${doorKey()}`);
  });
});
