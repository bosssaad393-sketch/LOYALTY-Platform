import { describe, expect, it } from "vitest";
import { kitchenWait, pairsFrom, suggestFor } from "../src/lib/till/upsell";

// Upsell at order and the kitchen wait: only from the venue's own orders, nothing suggested or shown on thin data.

const rounds = (n: number, items: string[], start = 0) => Array.from({ length: n }, (_, k) => items.map((item_id) => ({ order_id: `o${start + k}`, item_id }))).flat();

describe("dishes ordered together", () => {
  it("pairs dishes ordered together at least three times, best first", () => {
    const p = pairsFrom([...rounds(5, ["grill", "karak"]), ...rounds(3, ["grill", "hummus"], 10), ...rounds(2, ["grill", "salad"], 20)]);
    expect(p.grill).toEqual(["karak", "hummus"]);
    expect(p.karak).toEqual(["grill"]);
    expect(p.salad).toBeUndefined();
  });

  it("counts a dish once per round, and ignores removed dishes", () => {
    const p = pairsFrom([...rounds(2, ["a", "a", "b"]), { order_id: "x", item_id: null }, { order_id: "x", item_id: "a" }]);
    expect(p.a).toBeUndefined();
  });

  it("suggests what is not on the ticket and still available, newest dish first", () => {
    const pairs = { grill: ["karak", "hummus"], tea: ["cake"] };
    expect(suggestFor(["grill", "tea"], pairs, new Set(["karak", "hummus", "cake"]))).toEqual(["cake", "karak", "hummus"]);
    expect(suggestFor(["grill", "karak"], pairs, new Set(["karak"]))).toEqual([]);
  });
});

describe("kitchen wait", () => {
  const now = new Date("2026-12-18T18:00:00Z");
  const o = (placedMinAgo: number, tookMin: number | null, status = "ready") => ({
    created_at: new Date(now.getTime() - placedMinAgo * 60_000).toISOString(),
    ready_at: tookMin == null ? null : new Date(now.getTime() - (placedMinAgo - tookMin) * 60_000).toISOString(),
    status,
  });

  it("is the median time to ready over the last three hours, with rounds waiting", () => {
    expect(kitchenWait([o(60, 10), o(50, 14), o(40, 30), o(5, null, "new"), o(3, null, "accepted")], now)).toEqual({ minutes: 14, queue: 2 });
  });

  it("shows no minutes with fewer than three recent rounds", () => {
    expect(kitchenWait([o(60, 10), o(50, 14), o(300, 12)], now)).toEqual({ minutes: null, queue: 0 });
  });
});

// Through the route, against the in-memory database: own venue only, and the owner's switch turns it off.
import { beforeEach, vi } from "vitest";
import type { FakeState } from "./helpers/fakeDb";
import type { Staff } from "../src/lib/staffAuth";

const h = vi.hoisted(() => ({ state: undefined as unknown as FakeState, staff: null as Staff | null }));
vi.mock("server-only", () => ({}));
vi.mock("../src/lib/supabase", async () => {
  const { makeDb } = await import("./helpers/fakeDb");
  return { db: () => makeDb(h.state) };
});
vi.mock("../src/lib/staffAuth", () => ({ currentStaff: async () => h.staff }));
vi.mock("next/headers", async () => (await import("./helpers/tablesUnlocked")).tablesUnlockedHeaders(() => h.staff?.id));

import { newState } from "./helpers/fakeDb";
import { GET as upsellGET } from "../src/app/api/staff/board/upsell/route";

const VA = "cdcdcdcd-cdcd-4dcd-8dcd-000000000001", VB = "cdcdcdcd-cdcd-4dcd-8dcd-000000000002";

describe("upsell route", () => {
  beforeEach(() => {
    h.staff = { id: "cdcdcdcd-cdcd-4dcd-8dcd-000000000090", name: "S", role: "staff", venueId: VA, venueSlug: "a", venueName: "A" };
    const at = new Date(Date.now() - 3600_000).toISOString();
    const orders: Record<string, unknown>[] = [], items: Record<string, unknown>[] = [];
    for (let k = 0; k < 4; k++) for (const [v, a, b] of [[VA, "grill", "karak"], [VB, "grill", "secret"]] as const) {
      const id = `${v}-o${k}`;
      orders.push({ id, venue_id: v, status: "served", created_at: at, ready_at: at });
      items.push({ venue_id: v, order_id: id, item_id: a, created_at: at }, { venue_id: v, order_id: id, item_id: b, created_at: at });
    }
    h.state = newState({ venues: [{ id: VA, till_features: {} }, { id: VB, till_features: {} }], orders, order_items: items });
  });

  it("pairs come from this venue's orders only", async () => {
    const d = await (await upsellGET()).json();
    expect(d.on).toBe(true);
    expect(d.pairs.grill).toEqual(["karak"]);
    expect(JSON.stringify(d)).not.toContain("secret");
  });

  it("is off when the owner switches it off", async () => {
    h.state.tables.venues[0].till_features = { upsell: false };
    expect(await (await upsellGET()).json()).toEqual({ on: false, pairs: {}, wait: null });
  });
});
