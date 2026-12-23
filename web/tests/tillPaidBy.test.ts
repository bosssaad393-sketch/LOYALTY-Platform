import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FakeState } from "./helpers/fakeDb";
import type { Staff } from "../src/lib/staffAuth";

// Closing a bill at the till: the cashier says how it was paid (cash, card or BenefitPay, migration 0038).
// Real route handler against the in-memory database. Invented data.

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
import { POST as close } from "../src/app/api/staff/board/close/route";

const id = (n: number) => `cccccccc-cccc-4ccc-8ccc-${String(n).padStart(12, "0")}`;
const V = id(1), OTHER = id(2), T1 = id(11), TAB = id(21), TAB_OTHER = id(22), ORDER = id(31);
const AT = "2026-12-01T17:00:00Z";
const json = (body: unknown) => new Request("http://test.local/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const tab = () => h.state.tables.tabs!.find((t) => t.id === TAB)!;

beforeEach(() => {
  h.staff = { id: "s1", name: "S", role: "staff", venueId: V, venueSlug: "a", venueName: "A" };
  h.state = newState({
    // The till takes money only in an open shift (0064): one is open here.
    shifts: [{ id: "dddddddd-dddd-4ddd-8ddd-000000000001", venue_id: V, z_no: 1, opened_at: "2026-12-01T08:00:00Z", opened_by: null, float_fils: 0, closed_at: null, closed_by: null, counted_cash_fils: null, note: null }],
    venues: [{ id: V, slug: "a", name: "A", active: true }, { id: OTHER, slug: "b", name: "B", active: true }],
    venue_tables: [{ id: T1, venue_id: V, label: "1", token: "tok-a-1-xxxxxxxxxxxx", active: true }],
    tabs: [
      { id: TAB, venue_id: V, table_id: T1, status: "open", paid_method: null, opened_at: AT, closed_at: null, closed_by: null, card_id: null, points_added: null },
      { id: TAB_OTHER, venue_id: OTHER, table_id: T1, status: "open", paid_method: null, opened_at: AT, closed_at: null, closed_by: null, card_id: null, points_added: null },
    ],
    orders: [{ id: ORDER, venue_id: V, table_id: T1, tab_id: TAB, status: "served", source: "guest", created_at: AT }],
    order_items: [], table_requests: [], tab_payments: [], menu_categories: [], menu_items: [], audit_log: [],
  });
});

describe("closing a bill at the till", () => {
  for (const method of ["cash", "card", "benefit"] as const) {
    it(`records ${method} and closes the tab`, async () => {
      expect((await close(json({ tabId: TAB, method }))).status).toBe(200);
      expect(tab()).toMatchObject({ status: "paid", paid_method: method, closed_by: "s1" });
    });
  }
  it("is cash when no method is sent (the table board's button)", async () => {
    expect((await close(json({ tabId: TAB }))).status).toBe(200);
    expect(tab().paid_method).toBe("cash");
  });
  it("refuses a method it does not know, and changes nothing", async () => {
    expect((await close(json({ tabId: TAB, method: "crypto" }))).status).toBe(400);
    expect(tab().status).toBe("open");
  });
  it("cannot close another venue's tab, or a tab with a round not served yet", async () => {
    expect((await close(json({ tabId: TAB_OTHER, method: "card" }))).status).toBe(404);
    h.state.tables.orders![0].status = "new";
    expect((await close(json({ tabId: TAB, method: "card" }))).status).toBe(409);
    expect(tab().status).toBe("open");
  });
  it("a table opened with nothing ordered closes as no sale: no method, no receipt, on no report", async () => {
    h.state.tables.till_payments = [];
    h.state.tables.table_requests = [{ id: id(51), venue_id: V, table_id: T1, tab_id: TAB, kind: "waiter", created_at: AT, handled_at: null }];
    for (const orders of [[], [{ ...h.state.tables.orders![0], status: "cancelled" }]]) {
      h.state.tables.orders = orders;
      Object.assign(tab(), { status: "open", points_added: null, closed_by: null });
      expect((await close(json({ tabId: TAB }))).status).toBe(200);
      expect(tab()).toMatchObject({ status: "paid", paid_method: null, closed_at: null, points_added: 0, closed_by: "s1" });
      expect(tab().receipt_no ?? null).toBeNull();
    }
    expect(h.state.tables.till_payments).toHaveLength(0);
    expect(h.state.tables.table_requests[0].handled_at).not.toBeNull();
  });
  it("food given free of charge is still a sale of 0.000, not an empty table", async () => {
    h.state.tables.order_items = [{ id: id(41), venue_id: V, order_id: ORDER, name_en: "Tea", price_fils: 0, qty: 1, created_at: AT }];
    expect((await close(json({ tabId: TAB }))).status).toBe(200);
    expect(tab().paid_method).toBe("cash");
    expect(tab().closed_at).not.toBeNull();
  });
  it("needs a staff sign-in", async () => {
    h.staff = null;
    expect((await close(json({ tabId: TAB, method: "cash" }))).status).toBe(401);
  });
  it("a double tap or two tablets at once records the cash only once", async () => {
    h.state.tables.order_items = [{ id: id(41), venue_id: V, order_id: ORDER, name_en: "Tea", price_fils: 1100, qty: 2, created_at: AT }];
    h.state.tables.till_payments = [];
    const [a, b] = await Promise.all([close(json({ tabId: TAB, method: "cash" })), close(json({ tabId: TAB, method: "cash" }))]);
    expect([a.status, b.status].filter((x) => x === 200)).toHaveLength(1);
    expect(h.state.tables.till_payments).toHaveLength(1);
    expect(h.state.tables.till_payments![0]).toMatchObject({ amount_fils: 2200 });
  });
});
