import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FakeState } from "./helpers/fakeDb";
import type { Staff } from "../src/lib/staffAuth";

// What staff and the till do with tables lands in the owner's activity log. Real route handlers against the
// in-memory database. Invented data.

const h = vi.hoisted(() => ({ state: undefined as unknown as FakeState, staff: null as Staff | null }));
vi.mock("server-only", () => ({}));
vi.mock("../src/lib/supabase", async () => {
  const { makeDb } = await import("./helpers/fakeDb");
  return { db: () => makeDb(h.state) };
});
vi.mock("../src/lib/staffAuth", () => ({ currentStaff: async () => h.staff }));
// These screens need the tables PIN too (boardLock.ts); here it has been typed.
vi.mock("next/headers", async () => (await import("./helpers/tablesUnlocked")).tablesUnlockedHeaders(() => h.staff?.id));

import { newState } from "./helpers/fakeDb";
import { POST as edit } from "../src/app/api/staff/board/order-edit/route";

const id = (n: number) => `dddddddd-dddd-4ddd-8ddd-${String(n).padStart(12, "0")}`;
const V = id(1), T5 = id(11), T9 = id(12), T2 = id(13), TAB = id(21), O1 = id(31), O2 = id(32), REQ = id(41);
const AT = "2026-12-01T17:00:00Z";
const json = (body: unknown) => new Request("http://test.local/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const notices = () => (h.state.tables.audit_log ?? []).filter((r) => r.action === "kitchen_notice").map((r) => r.detail as Record<string, unknown>);

beforeEach(() => {
  h.staff = { id: "s1", name: "Sara", role: "staff", venueId: V, venueSlug: "a", venueName: "A" };
  h.state = newState({
    venues: [{ id: V, slug: "a", name: "A", active: true }],
    venue_tables: [
      { id: T5, venue_id: V, label: "O-5", token: "tok-a-5-xxxxxxxxxxxx", active: true },
      { id: T9, venue_id: V, label: "9", token: "tok-a-9-xxxxxxxxxxxx", active: true },
      { id: T2, venue_id: V, label: "2", token: "tok-a-2-xxxxxxxxxxxx", active: true },
    ],
    tabs: [{ id: TAB, venue_id: V, table_id: T5, status: "open", paid_method: null, opened_at: AT, closed_at: null, closed_by: null, card_id: null, points_added: null }],
    orders: [
      { id: O1, venue_id: V, table_id: T5, tab_id: TAB, status: "new", source: "guest", created_at: AT },
      { id: O2, venue_id: V, table_id: T5, tab_id: TAB, status: "new", source: "guest", created_at: AT },
    ],
    order_items: [
      { id: id(51), venue_id: V, order_id: O1, name_en: "Karak", name_ar: null, price_fils: 500, qty: 2, note: null, created_at: AT },
      { id: id(52), venue_id: V, order_id: O2, name_en: "Platter", name_ar: null, price_fils: 12000, qty: 1, note: null, created_at: AT },
    ],
    table_requests: [{ id: REQ, venue_id: V, tab_id: TAB, table_id: T5, kind: "waiter", created_at: AT, handled_at: null, handled_by: null }],
    tab_payments: [], menu_categories: [], menu_items: [], audit_log: [],
  });
});


describe("changing a round that is not served yet", () => {
  it("lowers a quantity, takes a dish off, and tells the kitchen with only the differences", async () => {
    const r = await edit(json({ orderId: O1, edits: [{ lineId: id(51), qty: 1 }] }));
    expect(r.status).toBe(200);
    expect(h.state.tables.order_items!.find((l) => l.id === id(51))!.qty).toBe(1);
    expect(notices()).toEqual([{ kind: "changed", table: "O-5", round: null, added: [], removed: [], changed: [{ name: "Karak", nameAr: null, from: 2, to: 1 }] }]);
    const r2 = await edit(json({ orderId: O1, edits: [{ lineId: id(51), qty: 0 }] }));
    expect(r2.status).toBe(200);
    expect(h.state.tables.orders!.find((o) => o.id === O1)!.status).toBe("cancelled");
    expect(notices()[1]).toMatchObject({ kind: "changed", removed: [{ name: "Karak", qty: 1 }] });
  });
  it("adds more of a dish, up to 20, and tells the kitchen", async () => {
    expect((await edit(json({ orderId: O1, edits: [{ lineId: id(51), qty: 5 }] }))).status).toBe(200);
    expect(h.state.tables.order_items!.find((l) => l.id === id(51))!.qty).toBe(5);
    expect(notices()[0]).toMatchObject({ kind: "changed", changed: [{ name: "Karak", from: 2, to: 5 }] });
    expect((await edit(json({ orderId: O1, edits: [{ lineId: id(51), qty: 21 }] }))).status).toBe(400);
  });
  it("refuses a served round and another venue's round", async () => {
    h.state.tables.orders!.find((o) => o.id === O2)!.status = "served";
    expect((await edit(json({ orderId: O2, edits: [{ lineId: id(52), qty: 0 }] }))).status).toBe(409);
    h.staff = { ...h.staff!, venueId: id(99) };
    expect((await edit(json({ orderId: O1, edits: [{ lineId: id(51), qty: 1 }] }))).status).toBe(404);
    expect(notices()).toEqual([]);
  });
});
