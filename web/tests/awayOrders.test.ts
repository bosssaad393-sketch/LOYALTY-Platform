import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FakeState } from "./helpers/fakeDb";
import type { Staff } from "../src/lib/staffAuth";
import { AwayDetailsInput, awayLabel, closeMethodAllowed } from "../src/lib/table/away";
import { tillGroups } from "../src/app/staff/till/tillState";

// Pick-up and delivery-app orders taken at the till (0046): the rules, then the real route handlers against the in-memory
// database. Invented data.

const h = vi.hoisted(() => ({ state: undefined as unknown as FakeState, staff: null as Staff | null }));

vi.mock("server-only", () => ({}));
vi.mock("../src/lib/supabase", async () => {
  const { makeDb } = await import("./helpers/fakeDb");
  return { db: () => makeDb(h.state) };
});
vi.mock("../src/lib/staffAuth", () => ({ currentStaff: async () => h.staff }));
vi.mock("next/headers", async () => (await import("./helpers/tablesUnlocked")).tablesUnlockedHeaders(() => h.staff?.id));

import { newState } from "./helpers/fakeDb";
import { POST as awayPOST } from "../src/app/api/staff/board/away/route";
import { POST as addPOST } from "../src/app/api/staff/board/add/route";
import { POST as closePOST } from "../src/app/api/staff/board/close/route";
import { POST as orderPOST } from "../src/app/api/staff/board/order/route";
import { GET as boardGET } from "../src/app/api/staff/board/route";

const id = (n: number) => `cccccccc-cccc-4ccc-8ccc-${String(n).padStart(12, "0")}`;
const VA = id(1), VB = id(2);
const T1 = id(11);
const KARAK = id(51), JUICE = id(52), B_DISH = id(53);
const staffOf = (venueId: string): Staff => ({ id: id(90), name: "S", role: "staff", venueId, venueSlug: "a", venueName: "A" });
const post = (body: unknown) => new Request("http://x/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const item = (iid: string, venue: string, name: string, fils: number) => ({ id: iid, venue_id: venue, category_id: id(40), name_en: name, name_ar: null, price_fils: fils, available: true, active: true, sort: 0 });

beforeEach(() => {
  h.staff = staffOf(VA);
  h.state = newState({
    // The till takes money only in an open shift (0064): one is open here.
    shifts: [{ id: "dddddddd-dddd-4ddd-8ddd-000000000001", venue_id: VA, z_no: 1, opened_at: "2026-12-01T08:00:00Z", opened_by: null, float_fils: 0, closed_at: null, closed_by: null, counted_cash_fils: null, note: null }],
    venues: [{ id: VA, slug: "a", name: "A", active: true }, { id: VB, slug: "b", name: "B", active: true }],
    venue_tables: [{ id: T1, venue_id: VA, label: "1", token: "tok-a-1", active: true }],
    menu_categories: [{ id: id(40), venue_id: VA, name_en: "Drinks", name_ar: null, sort: 0, active: true }],
    menu_items: [item(KARAK, VA, "Karak", 500), item(JUICE, VA, "Orange juice", 1500), item(B_DISH, VB, "B secret", 900)],
    away_orders: [],
    tabs: [],
    orders: [],
    order_items: [],
    table_requests: [],
    payments: [],
    audit_log: [],
  });
});

describe("pick-up and delivery rules", () => {
  it("asks a delivery app's order for its number, and keeps pick-up details optional", () => {
    expect(AwayDetailsInput.safeParse({ channel: "talabat" }).success).toBe(false);
    expect(AwayDetailsInput.safeParse({ channel: "keeta", ref: "  " }).success).toBe(false);
    expect(AwayDetailsInput.parse({ channel: "talabat", ref: " 88123 " })).toEqual({ channel: "talabat", ref: "88123", name: null, phone: null, note: null });
    expect(AwayDetailsInput.parse({ channel: "pickup", name: "Ali", phone: "3333 4444" })).toMatchObject({ name: "Ali", phone: "33334444" });
    expect(AwayDetailsInput.safeParse({ channel: "pickup", phone: "call me" }).success).toBe(false);
    expect(AwayDetailsInput.safeParse({ channel: "uber" }).success).toBe(false);
  });
  it("names each order with a short label that fits a table's 20 characters", () => {
    expect(awayLabel("pickup", 7)).toBe("Pick-up 7");
    expect(awayLabel("talabat", 123456).length).toBeLessThanOrEqual(20);
  });
  it("closes an app's order only as paid through that app, and nothing else that way", () => {
    expect(closeMethodAllowed("talabat", "talabat")).toBe(true);
    expect(closeMethodAllowed("talabat", "cash")).toBe(false);
    expect(closeMethodAllowed("keeta", "talabat")).toBe(false);
    expect(closeMethodAllowed("pickup", "card")).toBe(true);
    expect(closeMethodAllowed(null, "keeta")).toBe(false);
    expect(closeMethodAllowed(null, "benefit")).toBe(true);
  });
  it("puts the open orders after the floor, as their own group, oldest number first", () => {
    const g = tillGroups([{ id: "a", label: "1" }], [{ id: "b", label: "Talabat 3", no: 3 }, { id: "c", label: "Pick-up 1", no: 1 }]);
    expect(g.map((x) => x.key)).toEqual(["all", "away"]);
    expect(g[1].tables.map((x) => x.label)).toEqual(["Pick-up 1", "Talabat 3"]);
    expect(tillGroups([{ id: "a", label: "1" }]).map((x) => x.key)).toEqual(["all"]);
  });
});

describe("taking a pick-up or delivery-app order at the till", () => {
  it("numbers it, prices it from the menu, and shows it on the board without adding a table", async () => {
    const res = await awayPOST(post({ details: { channel: "talabat", ref: "TB-9911", name: "Sara" }, items: [{ id: JUICE, qty: 2 }] }));
    expect(res.status).toBe(200);
    const b = await res.json();
    expect(b.tables.map((t: { label: string }) => t.label)).toEqual(["1"]);
    expect(b.away).toEqual([expect.objectContaining({ id: b.madeId, label: "Talabat 1", channel: "talabat", no: 1, ref: "TB-9911", name: "Sara" })]);
    expect(b.orders).toEqual([expect.objectContaining({ table: "Talabat 1", status: "new", source: "staff" })]);
    expect(b.tabs).toEqual([expect.objectContaining({ table: "Talabat 1", totalFils: 3000 })]);
    // The hidden table is never active, so the table lists, the QR kit and the guest's QR page leave it out.
    expect(h.state.tables.venue_tables.find((t) => t.id === b.madeId)).toMatchObject({ active: false, kind: "away", venue_id: VA });

    const second = await (await awayPOST(post({ details: { channel: "talabat", ref: "TB-9912" }, items: [{ id: KARAK, qty: 1 }] }))).json();
    expect(second.away.map((a: { label: string }) => a.label).sort()).toEqual(["Talabat 1", "Talabat 2"]);
    const pickup = await (await awayPOST(post({ details: { channel: "pickup" }, items: [{ id: KARAK, qty: 1 }] }))).json();
    expect(pickup.away.some((a: { label: string }) => a.label === "Pick-up 1")).toBe(true);
  });

  it("refuses a delivery-app order without its number, another venue's dish, and a sold-out dish (leaving no empty order)", async () => {
    expect((await awayPOST(post({ details: { channel: "keeta" }, items: [{ id: KARAK, qty: 1 }] }))).status).toBe(400);
    expect((await awayPOST(post({ details: { channel: "pickup" }, items: [{ id: B_DISH, qty: 1 }] }))).status).toBe(409);
    h.state.tables.menu_items.find((m) => m.id === JUICE)!.available = false;
    expect((await awayPOST(post({ details: { channel: "pickup" }, items: [{ id: JUICE, qty: 1 }] }))).status).toBe(409);
    expect(h.state.tables.venue_tables.length).toBe(1);
    expect(h.state.tables.away_orders.length).toBe(0);
  });

  it("takes more dishes on the open order, then closes a Talabat order only as paid through Talabat", async () => {
    const b = await (await awayPOST(post({ details: { channel: "talabat", ref: "55" }, items: [{ id: KARAK, qty: 1 }] }))).json();
    expect((await addPOST(post({ tableId: b.madeId, items: [{ id: JUICE, qty: 1 }] }))).status).toBe(200);
    const board = await (await boardGET()).json();
    const tab = board.tabs[0];
    expect(tab.totalFils).toBe(2000);
    for (const o of board.orders) expect((await orderPOST(post({ orderId: o.id, action: "serve" }))).status).toBe(200);

    expect((await closePOST(post({ tabId: tab.id, method: "cash" }))).status).toBe(409);
    expect((await closePOST(post({ tabId: tab.id, method: "talabat" }))).status).toBe(200);
    expect(h.state.tables.tabs.find((t) => t.id === tab.id)).toMatchObject({ status: "paid", paid_method: "talabat" });
    // Closed: it leaves the board, and no more dishes go on it.
    expect((await (await boardGET()).json()).away).toEqual([]);
    expect((await addPOST(post({ tableId: b.madeId, items: [{ id: KARAK, qty: 1 }] }))).status).toBe(404);
  });

  it("never closes a table's bill as paid through an app", async () => {
    h.state.tables.tabs.push({ id: id(70), venue_id: VA, table_id: T1, status: "open", opened_at: "2026-12-12T08:00:00Z" });
    expect((await closePOST(post({ tabId: id(70), method: "keeta" }))).status).toBe(409);
    expect((await closePOST(post({ tabId: id(70), method: "cash" }))).status).toBe(200);
  });

  it("keeps each venue's orders to itself", async () => {
    const b = await (await awayPOST(post({ details: { channel: "pickup", name: "Ali" }, items: [{ id: KARAK, qty: 1 }] }))).json();
    h.staff = staffOf(VB);
    const other = await (await boardGET()).json();
    expect(other.away).toEqual([]);
    expect(JSON.stringify(other)).not.toContain("Ali");
    expect((await addPOST(post({ tableId: b.madeId, items: [{ id: B_DISH, qty: 1 }] }))).status).toBe(404);
  });
});
