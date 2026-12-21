import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FakeState } from "./helpers/fakeDb";
import type { Staff } from "../src/lib/staffAuth";

// The offline till (0052): a round sent twice with the same tablet reference is placed once. Invented data.
const h = vi.hoisted(() => ({ state: undefined as unknown as FakeState, staff: null as Staff | null }));
vi.mock("server-only", () => ({}));
vi.mock("../src/lib/supabase", async () => {
  const { makeDb } = await import("./helpers/fakeDb");
  return { db: () => makeDb(h.state) };
});
vi.mock("../src/lib/staffAuth", () => ({ currentStaff: async () => h.staff }));
vi.mock("next/headers", async () => (await import("./helpers/tablesUnlocked")).tablesUnlockedHeaders(() => h.staff?.id));

import { newState } from "./helpers/fakeDb";
import { POST } from "../src/app/api/staff/board/add/route";

const id = (n: number) => `eeeeeeee-eeee-4eee-8eee-${String(n).padStart(12, "0")}`;
const VA = id(1), VB = id(2), T1 = id(11), DISH = id(41);
const post = (body: unknown) => new Request("http://x/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

beforeEach(() => {
  h.staff = { id: id(90), name: "S", role: "staff", venueId: VA, venueSlug: "a", venueName: "A" };
  h.state = newState({
    venues: [{ id: VA, slug: "a", name: "A", active: true }, { id: VB, slug: "b", name: "B", active: true }],
    venue_tables: [{ id: T1, venue_id: VA, label: "1", token: "t1", active: true }],
    menu_items: [{ id: DISH, venue_id: VA, name_en: "Tea", name_ar: null, price_fils: 600, available: true, active: true, sort: 1 }],
    menu_categories: [], tabs: [], orders: [], order_items: [], table_requests: [], payments: [], audit_log: [], away_orders: [],
  });
});

describe("rounds sent from the offline till", () => {
  it("places a round once however often the tablet sends it", async () => {
    const body = { tableId: T1, items: [{ id: DISH, qty: 2 }], clientRef: "tablet-round-0001" };
    expect((await POST(post(body))).status).toBe(200);
    expect((await POST(post(body))).status).toBe(200);
    expect(h.state.tables.orders).toHaveLength(1);
    expect(h.state.tables.order_items).toHaveLength(1);
    expect((await POST(post({ ...body, clientRef: "tablet-round-0002" }))).status).toBe(200);
    expect(h.state.tables.orders).toHaveLength(2);
  });
  it("does not match another venue's round with the same reference", async () => {
    h.state.tables.orders.push({ id: id(77), venue_id: VB, client_ref: "tablet-round-0001", status: "new" });
    expect((await POST(post({ tableId: T1, items: [{ id: DISH, qty: 1 }], clientRef: "tablet-round-0001" }))).status).toBe(200);
    expect(h.state.tables.orders.filter((o) => o.venue_id === VA)).toHaveLength(1);
  });
  it("refuses a malformed reference", async () => {
    expect((await POST(post({ tableId: T1, items: [{ id: DISH, qty: 1 }], clientRef: "x" }))).status).toBe(400);
  });
});
