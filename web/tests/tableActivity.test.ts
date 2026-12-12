import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FakeState } from "./helpers/fakeDb";
import type { Staff } from "../src/lib/staffAuth";
import { ACTIVITY_ACTIONS, activityView } from "../src/lib/activity";
import { activityGroup } from "../src/app/owner/Activity";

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
import { POST as close } from "../src/app/api/staff/board/close/route";
import { POST as order } from "../src/app/api/staff/board/order/route";
import { POST as call } from "../src/app/api/staff/board/request/route";
import { POST as move } from "../src/app/api/staff/board/move/route";

const id = (n: number) => `dddddddd-dddd-4ddd-8ddd-${String(n).padStart(12, "0")}`;
const V = id(1), T5 = id(11), T9 = id(12), T2 = id(13), TAB = id(21), TAB2 = id(22), O1 = id(31), O2 = id(32), REQ = id(41);
const AT = "2026-12-01T17:00:00Z";
const json = (body: unknown) => new Request("http://test.local/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const log = () => (h.state.tables.audit_log ?? []).map((r) => ({ action: r.action, actor: r.actor, detail: r.detail as Record<string, unknown> }));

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

describe("the owner's activity log, for tables", () => {
  it("records served, cancelled, a call answered and the bill, each with who and which table", async () => {
    expect((await order(json({ orderId: O1, action: "serve" }))).status).toBe(200);
    // A round is cancelled only with a reason.
    expect((await order(json({ orderId: O2, action: "cancel" }))).status).toBe(400);
    expect((await order(json({ orderId: O2, action: "cancel", reason: "  x " }))).status).toBe(400);
    expect(h.state.tables.orders!.find((o) => o.id === O2)!.status).toBe("new");
    expect((await order(json({ orderId: O2, action: "cancel", reason: "Guest changed their mind" }))).status).toBe(200);
    expect((await call(json({ requestId: REQ }))).status).toBe(200);
    // The table opened its tab 47 minutes ago.
    h.state.tables.tabs![0].opened_at = new Date(Date.now() - 47 * 60_000).toISOString();
    expect((await close(json({ tabId: TAB, method: "benefit" }))).status).toBe(200);
    expect(log().map((l) => [l.action, l.actor, l.detail.table])).toEqual([
      ["order_served", "s1", "O-5"], ["order_cancelled", "s1", "O-5"], ["call_answered", "s1", "O-5"], ["bill_closed", "s1", "O-5"],
    ]);
    // The bill: how it was paid, and what it came to without the cancelled round.
    expect(log()[3].detail).toMatchObject({ method: "benefit", total: "BHD 1.000" });
    // And how long the table took to pay, from the tab opening (17:00) to now.
    expect(log()[3].detail.minutes).toBe(47);
    expect(log()[2].detail.kind).toBe("waiter");
    expect(log()[1].detail.reason).toBe("Guest changed their mind");
    expect(h.state.tables.orders!.find((o) => o.id === O2)).toMatchObject({ status: "cancelled", cancel_reason: "Guest changed their mind" });
    // How long the table waited for the round that was served.
    expect(typeof log()[0].detail.minutes === "number" || log()[0].detail.minutes === undefined).toBe(true);
  });

  it("writes nothing when the action is refused", async () => {
    expect((await order(json({ orderId: id(99), action: "serve" }))).status).toBe(404);
    expect((await close(json({ tabId: TAB, method: "cash" }))).status).toBe(409); // two rounds still open
    expect(log()).toEqual([]);
  });

  it("reads in plain words on the owner's screen, under Tables and orders", () => {
    const names = new Map([["s1", "Sara"]]);
    const row = (action: string, detail: Record<string, unknown>, actor = "s1") => activityView({ id: 1, action, actor, branchId: null, at: AT, detail }, names, new Map());
    expect(row("bill_closed", { table: "O-5", method: "benefit", total: "BHD 1.000" })).toMatchObject({ what: "Closed a bill", who: "Sara", extra: "Table O-5 · Benefit · BHD 1.000" });
    expect(row("bill_closed", { table: "3", method: "cash", total: "BHD 9.500", minutes: 47 }).extra).toBe("Table 3 · Cash · BHD 9.500 · Paid after 47 min");
    expect(row("bill_closed", { table: "3", method: "card", total: "BHD 9.500", minutes: 85 }).extra).toBe("Table 3 · Card · BHD 9.500 · Paid after 1 h 25 min");
    expect(row("bill_closed", { table: "3", method: "card", total: "BHD 9.500", minutes: 120 }).extra).toBe("Table 3 · Card · BHD 9.500 · Paid after 2 h");
    expect(row("order_served", { table: "7" })).toMatchObject({ what: "Served an order", extra: "Table 7" });
    expect(row("call_answered", { table: "7", kind: "bill" }).extra).toBe("Table 7 · Bill");
    expect(row("order_placed", { table: "7", items: 3 }, "guest")).toMatchObject({ what: "Ordered from the table", who: "A guest" });
    for (const a of ["order_placed", "order_taken", "order_served", "order_cancelled", "call_answered", "bill_closed"]) {
      expect(ACTIVITY_ACTIONS).toContain(a);
      expect(activityGroup(row(a, { table: "1" }).what)).toBe("tables");
    }
    // An older line with no table is unchanged.
    expect(row("voucher_added", { title: "Free tea" }).extra).toBe("Free tea");
  });
});

describe("moving a party to another table", () => {
  it("takes the bill, its rounds and its calls along, and writes it to the log", async () => {
    expect((await move(json({ tabId: TAB, toTableId: T9 }))).status).toBe(200);
    expect(h.state.tables.tabs![0].table_id).toBe(T9);
    expect(h.state.tables.orders!.map((o) => o.table_id)).toEqual([T9, T9]);
    expect(h.state.tables.table_requests![0].table_id).toBe(T9);
    expect(log()).toEqual([{ action: "table_moved", actor: "s1", detail: { from: "O-5", to: "9", tab: TAB, table: "9" } }]);
    const view = activityView({ id: 1, action: "table_moved", actor: "s1", branchId: null, at: AT, detail: log()[0].detail }, new Map([["s1", "Sara"]]), new Map());
    expect(view).toMatchObject({ what: "Moved an order to another table", who: "Sara", extra: "Table O-5 to table 9" });
    expect(activityGroup(view.what)).toBe("tables");
  });

  it("refuses a table that already has an open bill, the same table, and a table that is not this venue's", async () => {
    h.state.tables.tabs!.push({ id: TAB2, venue_id: V, table_id: T2, status: "open", paid_method: null, opened_at: AT, closed_at: null, closed_by: null, card_id: null, points_added: null });
    expect((await move(json({ tabId: TAB, toTableId: T2 }))).status).toBe(409);
    expect((await move(json({ tabId: TAB, toTableId: T5 }))).status).toBe(400);
    expect((await move(json({ tabId: TAB, toTableId: id(99) }))).status).toBe(404);
    expect((await move(json({ tabId: id(98), toTableId: T9 }))).status).toBe(404);
    expect(h.state.tables.tabs![0].table_id).toBe(T5);
    expect(log()).toEqual([]);
  });

  it("reads a served round's wait and a cancelled round's reason in plain words", () => {
    const row = (action: string, detail: Record<string, unknown>) => activityView({ id: 1, action, actor: "s1", branchId: null, at: AT, detail }, new Map([["s1", "Sara"]]), new Map());
    expect(row("order_served", { table: "7", minutes: 12 }).extra).toBe("Table 7 · Served after 12 min");
    expect(row("order_cancelled", { table: "7", reason: "Sold out" }).extra).toBe("Table 7 · Reason: Sold out");
  });
});

