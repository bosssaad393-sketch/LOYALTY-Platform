import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FakeState } from "./helpers/fakeDb";
import type { Staff } from "../src/lib/staffAuth";
import { liveTables, ordersSummary, rangeStart, TOP_DISHES, type ItemRow, type OrderRow, type TabRow } from "../src/lib/ownerOrders";

// The owner's Orders section: what is open right now, the most sold dishes, the busiest tables and the time to serve.
// The arithmetic on its own, then the real route handler against the in-memory database. Invented data only.

const h = vi.hoisted(() => ({ state: undefined as unknown as FakeState, staff: null as Staff | null }));
vi.mock("server-only", () => ({}));
vi.mock("../src/lib/supabase", async () => {
  const { makeDb } = await import("./helpers/fakeDb");
  return { db: () => makeDb(h.state) };
});
vi.mock("../src/lib/staffAuth", () => ({ currentStaff: async () => h.staff }));

import { newState } from "./helpers/fakeDb";
import { GET } from "../src/app/api/owner/orders/route";

// 1 December 2026, 22:30 UTC = 2 December, 01:30 in Bahrain.
const NOW = Date.parse("2026-12-01T22:30:00Z");
const min = (m: number) => new Date(NOW - m * 60_000).toISOString();
const labels = new Map([["t1", "1"], ["t2", "2"], ["o5", "O-5"], ["t12", "12"]]);
const o = (id: string, table: string, tab: string | null, status: string, ago: number, servedAfter?: number): OrderRow => ({
  id, table_id: table, tab_id: tab, status, created_at: min(ago), served_at: servedAfter === undefined ? null : min(ago - servedAfter),
});
const it_ = (order: string, name: string, qty: number, price: number, ar: string | null = null): ItemRow => ({ order_id: order, name_en: name, name_ar: ar, price_fils: price, qty });

describe("the period", () => {
  it("starts at midnight in Bahrain and counts today as one of its days", () => {
    expect(new Date(rangeStart("today", NOW)).toISOString()).toBe("2026-12-01T21:00:00.000Z");
    expect(new Date(rangeStart("7d", NOW)).toISOString()).toBe("2026-11-25T21:00:00.000Z");
    expect(new Date(rangeStart("30d", NOW)).toISOString()).toBe("2026-11-02T21:00:00.000Z");
    // Just before midnight in Bahrain it is still the day before.
    expect(new Date(rangeStart("today", Date.parse("2026-12-01T20:59:00Z"))).toISOString()).toBe("2026-11-30T21:00:00.000Z");
  });
});

describe("being ordered now", () => {
  const tabs: TabRow[] = [
    { id: "A", table_id: "t1", status: "open", opened_at: min(60) },
    { id: "B", table_id: "o5", status: "open", opened_at: min(40) },
    { id: "C", table_id: "t2", status: "open", opened_at: min(30) },
    { id: "D", table_id: "t12", status: "open", opened_at: min(5) },
  ];
  const orders = [
    o("a1", "t1", "A", "served", 55, 12),
    o("a2", "t1", "A", "accepted", 9),
    o("b1", "o5", "B", "new", 3),
    o("b2", "o5", "B", "ready", 18),
    o("c1", "t2", "C", "served", 25, 10),
    o("d1", "t12", "D", "cancelled", 4),
  ];
  const items = [
    it_("a1", "Karak", 2, 500), it_("a1", "Karak", 1, 500), it_("a1", "Mixed grill", 1, 6500),
    it_("a2", "Kunafa", 1, 2500),
    it_("b1", "Fresh lime", 3, 1200), it_("b2", "Hummus", 1, 1800),
    it_("c1", "Karak", 1, 500),
    it_("d1", "Fish platter", 1, 12000),
  ];
  const live = liveTables(tabs, orders, items, labels, NOW);

  it("puts the tables with the most rounds waiting first, then the longest wait", () => {
    expect(live.map((t) => [t.table, t.waiting.length, t.longestWait])).toEqual([["O-5", 2, 18], ["1", 1, 9], ["2", 0, 0]]);
  });

  it("leaves out a bill whose only round was cancelled", () => {
    expect(live.some((t) => t.table === "12")).toBe(false);
  });

  it("shows each round plainly, oldest first, with minutes waited, and the bill so far", () => {
    const t1 = live.find((t) => t.table === "1")!;
    expect(t1.waiting).toEqual([{ id: "a2", status: "accepted", at: min(9), minutes: 9, dishes: [{ name: "Kunafa", nameAr: null, qty: 1 }] }]);
    expect(t1.served[0].dishes).toEqual([{ name: "Karak", nameAr: null, qty: 3 }, { name: "Mixed grill", nameAr: null, qty: 1 }]);
    expect(t1.totalFils).toBe(3 * 500 + 6500 + 2500);
    expect(live[0].waiting.map((r) => r.id)).toEqual(["b2", "b1"]);
  });
});

describe("the period's figures", () => {
  const orders = [
    o("p1", "t1", "X", "served", 600, 20), // yesterday in Bahrain: outside "today"
    o("n1", "t1", "Y", "served", 80, 14),
    o("n2", "t1", "Y", "served", 50, 8),
    o("n3", "o5", "Z", "served", 40), // served before serve times were kept: no time
    o("n4", "o5", "Z", "cancelled", 35),
    o("n5", "t2", "W", "new", 2),
  ];
  const items = [
    it_("p1", "Karak", 10, 500),
    it_("n1", "Karak", 2, 500, "كرك"), it_("n1", "Mixed grill", 1, 6500),
    it_("n2", "Karak", 1, 500), it_("n2", "Kunafa", 2, 2500),
    it_("n3", "Mixed grill", 2, 6500),
    it_("n4", "Fish platter", 5, 12000),
    it_("n5", "Fresh lime", 1, 1200),
  ];
  const closedTabs: TabRow[] = [
    { id: "X", table_id: "t1", status: "paid", paid_method: "cash", opened_at: min(620), closed_at: min(70) }, // opened yesterday, paid today
    { id: "Y", table_id: "t1", status: "paid", paid_method: "benefit", opened_at: min(85), closed_at: min(20) },
    { id: "Z", table_id: "o5", status: "paid", paid_method: "benefit", opened_at: min(45), closed_at: min(10) },
  ];
  const s = ordersSummary({ range: "today", now: NOW, orders, items, closedTabs, closedOrders: orders.filter((x) => ["X", "Y", "Z"].includes(x.tab_id ?? "")), labels });

  it("counts rounds and dishes in the period, cancelled ones apart", () => {
    expect(s.from).toBe("2026-12-02");
    expect(s.to).toBe("2026-12-02");
    expect(s.summary.orders).toBe(4);
    expect(s.summary.cancelled).toBe(1);
    expect(s.summary.dishes).toBe(3 + 3 + 2 + 1);
  });

  it("averages the time to serve over served rounds that have a serve time", () => {
    expect(s.summary.avgServeMinutes).toBe(11);
    expect(s.summary.servedTimed).toBe(2);
  });

  it("adds up the bills paid in the period, a bill opened the day before counted in full", () => {
    expect(s.summary.bills).toBe(3);
    const x = 10 * 500, y = 2 * 500 + 6500 + 500 + 2 * 2500, z = 2 * 6500;
    expect(s.summary.billsFils).toBe(x + y + z);
    expect(s.summary.avgBillFils).toBe(Math.round((x + y + z) / 3));
    expect(s.summary.byMethod).toEqual([{ method: "benefit", bills: 2, fils: y + z }, { method: "cash", bills: 1, fils: x }]);
  });

  it("ranks the most sold dishes by quantity, then money, cancelled rounds left out", () => {
    expect(s.top).toEqual([
      { name: "Mixed grill", nameAr: null, qty: 3, fils: 19500 },
      { name: "Karak", nameAr: "كرك", qty: 3, fils: 1500 },
      { name: "Kunafa", nameAr: null, qty: 2, fils: 5000 },
      { name: "Fresh lime", nameAr: null, qty: 1, fils: 1200 },
    ]);
    expect(s.top.some((d) => d.name === "Fish platter")).toBe(false);
  });

  it("ranks the busiest tables by rounds sent", () => {
    expect(s.tables).toEqual([
      { table: "1", orders: 2, fils: 2 * 500 + 6500 + 500 + 2 * 2500 },
      { table: "O-5", orders: 1, fils: 13000 },
      { table: "2", orders: 1, fils: 1200 },
    ]);
  });

  it("keeps at most 15 dishes, and says nothing it does not know", () => {
    const many = Array.from({ length: 20 }, (_, i) => it_("n1", `Dish ${i}`, 1, 100));
    expect(ordersSummary({ range: "7d", now: NOW, orders, items: many, closedTabs: [], closedOrders: [], labels }).top).toHaveLength(TOP_DISHES);
    const none = ordersSummary({ range: "today", now: NOW, orders: [], items: [], closedTabs: [], closedOrders: [], labels });
    expect(none.summary).toMatchObject({ orders: 0, dishes: 0, bills: 0, billsFils: 0, avgBillFils: null, avgServeMinutes: null, cancelled: 0, byMethod: [] });
  });
});

describe("GET /api/owner/orders", () => {
  const V = "venue-a", VB = "venue-b";
  const as = (role: Staff["role"], venueId = V): Staff => ({ id: "s1", name: role, role, venueId, venueSlug: "a", venueName: "A" });
  const get = (q = "") => GET(new Request(`http://test.local/api/owner/orders${q}`));

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    h.staff = as("owner");
    h.state = newState({
      venue_tables: [
        { id: "t1", venue_id: V, label: "1", active: true },
        { id: "o5", venue_id: V, label: "O-5", active: true },
        { id: "tb", venue_id: VB, label: "1", active: true },
      ],
      tabs: [
        { id: "A", venue_id: V, table_id: "t1", status: "open", paid_method: null, opened_at: min(30), closed_at: null },
        { id: "P", venue_id: V, table_id: "o5", status: "paid", paid_method: "card", opened_at: min(700), closed_at: min(60) },
        { id: "B", venue_id: VB, table_id: "tb", status: "open", paid_method: null, opened_at: min(10), closed_at: null },
      ],
      orders: [
        { id: "a1", venue_id: V, table_id: "t1", tab_id: "A", status: "new", source: "guest", created_at: min(7), served_at: null },
        { id: "p1", venue_id: V, table_id: "o5", tab_id: "P", status: "served", source: "staff", created_at: min(690), served_at: min(680) },
        { id: "p2", venue_id: V, table_id: "o5", tab_id: "P", status: "served", source: "guest", created_at: min(90), served_at: min(75) },
        { id: "b1", venue_id: VB, table_id: "tb", tab_id: "B", status: "new", source: "guest", created_at: min(5), served_at: null },
      ],
      order_items: [
        { order_id: "a1", venue_id: V, name_en: "Karak", name_ar: "كرك", price_fils: 500, qty: 2, created_at: min(7) },
        { order_id: "p1", venue_id: V, name_en: "Mixed grill", name_ar: null, price_fils: 6500, qty: 1, created_at: min(690) },
        { order_id: "p2", venue_id: V, name_en: "Kunafa", name_ar: null, price_fils: 2500, qty: 2, created_at: min(90) },
        { order_id: "b1", venue_id: VB, name_en: "Secret dish of venue B", name_ar: null, price_fils: 9000, qty: 9, created_at: min(5) },
      ],
    });
  });
  afterEach(() => { vi.useRealTimers(); });

  it("401 signed out, 403 for a till login, 200 for a manager", async () => {
    h.staff = null;
    expect((await get()).status).toBe(401);
    h.staff = as("staff");
    expect((await get()).status).toBe(403);
    h.staff = as("manager");
    expect((await get()).status).toBe(200);
  });

  it("answers with today's live tables and figures, this venue only", async () => {
    const r = await get("?range=today");
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body.range).toBe("today");
    expect(body.live).toEqual([expect.objectContaining({ table: "1", totalFils: 1000, longestWait: 7, served: [] })]);
    expect(body.live[0].waiting[0].dishes).toEqual([{ name: "Karak", nameAr: "كرك", qty: 2 }]);
    // The card bill was opened yesterday and paid today: it counts in full, the earlier round included.
    expect(body.summary).toMatchObject({ orders: 2, dishes: 4, bills: 1, billsFils: 6500 + 5000, avgServeMinutes: 15, byMethod: [{ method: "card", bills: 1, fils: 11500 }] });
    expect(body.top.map((d: { name: string }) => d.name)).toEqual(["Kunafa", "Karak"]);
    expect(JSON.stringify(body)).not.toContain("venue B");
  });

  it("?part=live answers with the open tables only", async () => {
    const body = await (await get("?part=live")).json();
    expect(Object.keys(body).sort()).toEqual(["live", "now"]);
    expect(body.live.map((x: { table: string }) => x.table)).toEqual(["1"]);
    h.staff = as("staff");
    expect((await get("?part=live")).status).toBe(403);
  });

  it("an unknown range falls back to today; 7 days reaches the day before", async () => {
    expect((await (await get("?range=forever")).json()).range).toBe("today");
    const week = await (await get("?range=7d")).json();
    expect(week.summary.orders).toBe(3);
    expect(week.top.map((d: { name: string; qty: number }) => [d.name, d.qty])).toEqual([["Kunafa", 2], ["Karak", 2], ["Mixed grill", 1]]);
  });
});
