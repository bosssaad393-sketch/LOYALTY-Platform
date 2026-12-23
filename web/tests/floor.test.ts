import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FakeState } from "./helpers/fakeDb";
import type { Staff } from "../src/lib/staffAuth";
import { hasZones, openMinutes, planCells, zonesOf, PLAN_COLS } from "../src/lib/table/floor";

// The floor plan (0049): zones, plan cells, named bills, and the routes that change them. Invented data.

describe("floor plan rules", () => {
  it("lists each zone once, in order, and knows when a venue uses zones", () => {
    const tables = [{ id: "1", label: "1", zone: "Outdoor" }, { id: "2", label: "2", zone: "lounge" }, { id: "3", label: "3", zone: "outdoor " }, { id: "4", label: "4" }];
    expect(zonesOf(tables)).toEqual(["lounge", "Outdoor"]);
    expect(hasZones(tables)).toBe(true);
    expect(hasZones([{ id: "1", label: "1", zone: "  " }])).toBe(false);
  });
  it("keeps saved cells, fills the rest in label order, never two on one cell, long tables take two", () => {
    const cells = planCells([
      { id: "a", label: "10", x: 0, y: 0 },
      { id: "b", label: "2" },
      { id: "c", label: "1", x: 0, y: 0 },
      { id: "d", label: "3", shape: "long" as const, x: PLAN_COLS - 1, y: 2 },
    ]);
    const at = Object.fromEntries(cells.map((c) => [c.id, [c.cx, c.cy, c.span]]));
    expect(at.a).toEqual([0, 0, 1]);
    expect(at.c).not.toEqual([0, 0, 1]);
    expect(at.d).toEqual([PLAN_COLS - 2, 2, 2]);
    const keys = cells.flatMap((c) => Array.from({ length: c.span }, (_, i) => `${c.cx + i},${c.cy}`));
    expect(new Set(keys).size).toBe(keys.length);
  });
  it("counts how long a bill has been open", () => {
    expect(openMinutes("2026-12-13T10:00:00Z", "2026-12-13T11:20:30Z")).toBe(80);
    expect(openMinutes("2026-12-13T10:00:00Z", "2026-12-13T09:00:00Z")).toBe(0);
  });
});

const h = vi.hoisted(() => ({ state: undefined as unknown as FakeState, staff: null as Staff | null, pinStaff: null as Staff | null }));
vi.mock("server-only", () => ({}));
vi.mock("../src/lib/supabase", async () => {
  const { makeDb } = await import("./helpers/fakeDb");
  return { db: () => makeDb(h.state) };
});
vi.mock("../src/lib/staffAuth", () => ({ currentStaff: async () => h.staff }));
vi.mock("../src/lib/pin", () => ({ signInWithPin: async () => (h.pinStaff ? { ok: true, staff: h.pinStaff } : { ok: false, reason: "wrong" }) }));
vi.mock("next/headers", async () => (await import("./helpers/tablesUnlocked")).tablesUnlockedHeaders(() => h.staff?.id));

import { newState } from "./helpers/fakeDb";
import { POST as floorPOST } from "../src/app/api/staff/board/floor/route";
import { POST as tabPOST } from "../src/app/api/staff/board/tab/route";

const id = (n: number) => `eeeeeeee-eeee-4eee-8eee-${String(n).padStart(12, "0")}`;
const VA = id(1), VB = id(2), T1 = id(11), TB = id(12), TAB = id(21), TAB_B = id(22);
const who = (n: number, role: Staff["role"], venueId = VA): Staff => ({ id: id(n), name: "S", role, venueId, venueSlug: "a", venueName: "A" });
const post = (body: unknown) => new Request("http://x/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

beforeEach(() => {
  h.staff = who(90, "staff");
  h.pinStaff = null;
  h.state = newState({
    venues: [{ id: VA, slug: "a", name: "A", active: true }, { id: VB, slug: "b", name: "B", active: true }],
    venue_tables: [{ id: T1, venue_id: VA, label: "1", token: "t1", active: true }, { id: TB, venue_id: VB, label: "1", token: "tb", active: true }],
    tabs: [{ id: TAB, venue_id: VA, table_id: T1, status: "open", opened_at: "2026-12-13T10:00:00Z" }, { id: TAB_B, venue_id: VB, table_id: TB, status: "open", opened_at: "2026-12-13T10:00:00Z" }],
    orders: [], order_items: [], table_requests: [], payments: [], audit_log: [], menu_categories: [], menu_items: [], away_orders: [],
  });
});

describe("arranging the floor", () => {
  it("needs a manager, then saves the zone, seats, shape and cell", async () => {
    expect((await floorPOST(post({ tableId: T1, zone: "VIP" }))).status).toBe(403);
    h.pinStaff = who(91, "manager");
    const r = await floorPOST(post({ tableId: T1, zone: " VIP ", seats: 6, shape: "round", x: 3, y: 1, pin: "1234" }));
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body.tables[0]).toMatchObject({ zone: "VIP", seats: 6, shape: "round", x: 3, y: 1 });
  });
  it("never moves another venue's table", async () => {
    h.staff = who(95, "owner");
    expect((await floorPOST(post({ tableId: TB, zone: "VIP" }))).status).toBe(404);
    expect(h.state.tables.venue_tables[1].zone).toBeUndefined();
  });
});

describe("naming a bill", () => {
  it("lets any staff name an open bill and set the guests; not another venue's", async () => {
    const r = await tabPOST(post({ tabId: TAB, name: "Hashem", covers: 4 }));
    expect(r.status).toBe(200);
    expect((await r.json()).tabs[0]).toMatchObject({ name: "Hashem", covers: 4 });
    expect((await tabPOST(post({ tabId: TAB_B, name: "X" }))).status).toBe(404);
    expect((await tabPOST(post({ tabId: TAB, covers: 0 }))).status).toBe(400);
  });
});
