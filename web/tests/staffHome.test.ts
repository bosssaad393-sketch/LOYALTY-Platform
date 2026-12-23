import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FakeState } from "./helpers/fakeDb";

// A PIN with its own screen (0061, Saad 2026-12-21: "a different PIN so you know it's Sunmi"), on top of the
// staff door set-up below. The staff door (Saad, 2026-12-12): typing /staff or /staff/board must not get anyone to the sign-in. Only a browser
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
import { PATCH as patchTeam } from "../src/app/api/owner/team/route";

const VA = "venue-a";
const row = (id: string, name: string, role: string, pin: string) => ({ id, venue_id: VA, name, role, active: true, pin_lookup: pinLookup(pin) });

beforeEach(() => {
  h.jar = {};
  h.state = newState({
    venues: [{ id: VA, slug: "a", name: "Venue A" }],
    staff_users: [row("u-owner", "Owner", "owner", "482915"), row("u-sara", "Sara", "staff", "7391"), { ...row("u-sunmi", "Sunmi", "staff", "2580"), home_screen: "waiter" }],
    pin_attempts: [],
    audit_log: [],
  });
});

const openLink = (key: string) => open(new Request(`http://t/staff/open/${key}`), { params: Promise.resolve({ key }) } as never);
const login = (pin: string, area: string | undefined, cookie?: string) =>
  pinLogin(new Request("http://t/api", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": "1.1.1.1", ...(cookie ? { cookie } : {}) }, body: JSON.stringify({ pin, area, venue: "a" }) }));

const door = `${DOOR_COOKIE}=${doorKey()}`;
const owner = () => `${COOKIE_NAMES.owner}=${makeSessionValue("u-owner", "owner").value}`;

describe("a PIN with its own screen", () => {
  it("the Sunmi PIN tells the till screen to open the waiter screen", async () => {
    const r = await login("2580", "staff", door);
    expect(r.status).toBe(200);
    expect((await r.json()).home).toBe("waiter");
  });

  it("an ordinary PIN carries no screen", async () => {
    const r = await login("7391", "staff", door);
    expect((await r.json()).home).toBeUndefined();
  });

  it("the owner sets and clears it, only for their own team", async () => {
    h.jar[COOKIE_NAMES.owner] = owner().split("=").slice(1).join("=");
    const patch = (body: object) => patchTeam(new Request("http://t/api", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
    expect((await patch({ id: "00000000-0000-4000-8000-000000000001", home: "kitchen" })).status).toBe(404);
    h.state.tables.staff_users[1].id = "00000000-0000-4000-8000-000000000002";
    expect((await patch({ id: "00000000-0000-4000-8000-000000000002", home: "till" })).status).toBe(200);
    expect(h.state.tables.staff_users[1].home_screen).toBe("till");
    expect((await patch({ id: "00000000-0000-4000-8000-000000000002", home: null })).status).toBe(200);
    expect(h.state.tables.staff_users[1].home_screen).toBeNull();
    expect((await patch({ id: "00000000-0000-4000-8000-000000000002", home: "garden" })).status).toBe(400);
  });
});
