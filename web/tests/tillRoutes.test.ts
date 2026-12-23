import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FakeState } from "./helpers/fakeDb";
import type { Staff } from "../src/lib/staffAuth";

// The till's money pack (0048) through the real route handlers, against the in-memory database: discounts and voids
// with a manager PIN, split payments with change, closing with a receipt number, shifts with X and Z reports, the
// owner's switches, and that another venue's bill can never be touched. Invented data.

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
import { POST as adjustPOST } from "../src/app/api/staff/board/adjust/route";
import { POST as removePOST } from "../src/app/api/staff/board/adjust/remove/route";
import { POST as payPOST } from "../src/app/api/staff/board/pay/route";
import { POST as closePOST } from "../src/app/api/staff/board/close/route";
import { GET as shiftGET, POST as shiftPOST } from "../src/app/api/staff/shift/route";
import { GET as boardGET } from "../src/app/api/staff/board/route";

const id = (n: number) => `dddddddd-dddd-4ddd-8ddd-${String(n).padStart(12, "0")}`;
const VA = id(1), VB = id(2);
const T1 = id(11), TB = id(12);
const TAB = id(21), TAB_B = id(22);
const who = (n: number, role: Staff["role"], venueId = VA): Staff => ({ id: id(n), name: "S", role, venueId, venueSlug: venueId === VA ? "a" : "b", venueName: "A" });
const post = (body: unknown) => new Request("http://x/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const json = async (r: Response) => ({ status: r.status, body: await r.json() });

beforeEach(() => {
  h.staff = who(90, "staff");
  h.pinStaff = null;
  h.state = newState({
    venues: [{ id: VA, slug: "a", name: "Cafe A", active: true }, { id: VB, slug: "b", name: "B", active: true }],
    venue_tables: [{ id: T1, venue_id: VA, label: "1", token: "t1", active: true }, { id: TB, venue_id: VB, label: "1", token: "tb", active: true }],
    menu_categories: [], menu_items: [],
    tabs: [
      { id: TAB, venue_id: VA, table_id: T1, status: "open", opened_at: "2026-12-13T10:00:00Z", card_id: null },
      { id: TAB_B, venue_id: VB, table_id: TB, status: "open", opened_at: "2026-12-13T10:00:00Z", card_id: null },
    ],
    orders: [
      { id: id(31), venue_id: VA, tab_id: TAB, table_id: T1, status: "served", source: "staff", created_at: "2026-12-13T10:01:00Z" },
      { id: id(32), venue_id: VB, tab_id: TAB_B, table_id: TB, status: "served", source: "staff", created_at: "2026-12-13T10:01:00Z" },
    ],
    order_items: [
      { id: id(41), venue_id: VA, order_id: id(31), name_en: "Karak", name_ar: null, price_fils: 500, qty: 4, note: null },
      { id: id(42), venue_id: VA, order_id: id(31), name_en: "Mixed grill", name_ar: null, price_fils: 8000, qty: 1, note: null },
      { id: id(43), venue_id: VB, order_id: id(32), name_en: "B dish", name_ar: null, price_fils: 3000, qty: 1, note: null },
    ],
    table_requests: [], payments: [], audit_log: [], away_orders: [],
  });
});

const tabOf = (body: { tabs: { id: string }[] }) => body.tabs.find((t) => t.id === TAB) as unknown as { totalFils: number; balanceFils: number; paidFils: number; bill: { discountFils: number; voidFils: number; vatFils: number } };

describe("discounts and voids", () => {
  it("need a manager: staff without a PIN are refused, a manager's PIN works", async () => {
    expect((await adjustPOST(post({ kind: "discount", tabId: TAB, percentBp: 1000, reason: "Regular guest" }))).status).toBe(403);
    h.pinStaff = who(91, "staff");
    expect((await adjustPOST(post({ kind: "discount", tabId: TAB, percentBp: 1000, reason: "Regular guest", pin: "1234" }))).status).toBe(403);
    h.pinStaff = who(92, "manager", VB);
    expect((await adjustPOST(post({ kind: "discount", tabId: TAB, percentBp: 1000, reason: "Regular guest", pin: "1234" }))).status).toBe(403);
    h.pinStaff = who(93, "manager");
    const r = await json(await adjustPOST(post({ kind: "discount", tabId: TAB, percentBp: 1000, reason: "Regular guest", pin: "1234" })));
    expect(r.status).toBe(200);
    expect(tabOf(r.body)).toMatchObject({ totalFils: 9000, bill: { discountFils: 1000 } });
    expect(h.state.tables.tab_adjustments[0]).toMatchObject({ approved_by: id(93), staff_id: id(90) });
    expect(h.state.tables.audit_log.some((a) => a.action === "bill_discount")).toBe(true);
  });
  it("voids a dish only as many times as it is on the bill, and can be undone", async () => {
    h.staff = who(95, "manager");
    expect((await adjustPOST(post({ kind: "void", tabId: TAB, itemName: "Karak", priceFils: 500, qty: 5, reason: "Wrong order" }))).status).toBe(409);
    const r = await json(await adjustPOST(post({ kind: "void", tabId: TAB, itemName: "Karak", priceFils: 500, qty: 2, reason: "Wrong order" })));
    expect(tabOf(r.body).totalFils).toBe(9000);
    const adjId = h.state.tables.tab_adjustments[0].id as string;
    const back = await json(await removePOST(post({ id: adjId })));
    expect(tabOf(back.body).totalFils).toBe(10000);
    expect(h.state.tables.tab_adjustments[0].removed_at).toBeTruthy();
  });
  it("pins a void to the exact dish lines (0055), and a cancelled round drops its void instead of undercharging", async () => {
    h.staff = who(95, "manager");
    // A second round of the same Karak at the same price.
    h.state.tables.orders.push({ id: id(33), venue_id: VA, tab_id: TAB, table_id: T1, status: "served", source: "staff", created_at: "2026-12-13T10:05:00Z" });
    h.state.tables.order_items.push({ id: id(44), venue_id: VA, order_id: id(33), name_en: "Karak", name_ar: null, price_fils: 500, qty: 2, note: null, created_at: "2026-12-13T10:05:00Z" });
    h.state.tables.order_items[0].created_at = "2026-12-13T10:01:00Z";
    await adjustPOST(post({ kind: "void", tabId: TAB, itemName: "Karak", priceFils: 500, qty: 3, reason: "Wrong order" }));
    const r = await json(await adjustPOST(post({ kind: "void", tabId: TAB, itemName: "Karak", priceFils: 500, qty: 2, reason: "Spilt" })));
    expect(r.status).toBe(200);
    const voids = h.state.tables.tab_adjustments.map((a) => [a.order_item_id, a.qty]);
    expect(voids).toEqual([[id(41), 3], [id(41), 1], [id(44), 1]]);
    expect((await adjustPOST(post({ kind: "void", tabId: TAB, itemName: "Karak", priceFils: 500, qty: 2, reason: "Too many" }))).status).toBe(409);
    // 4 + 2 Karak + grill = 11000; 5 voided = 8500. The second round is cancelled: its Karak and its 1 void go together.
    h.state.tables.orders.find((o) => o.id === id(33))!.status = "cancelled";
    const after = await json(await boardGET());
    expect(tabOf(after.body).bill.voidFils).toBe(2000);
    expect(tabOf(after.body).totalFils).toBe(8000);
  });
  it("never reaches another venue's bill", async () => {
    h.staff = who(95, "manager");
    expect((await adjustPOST(post({ kind: "discount", tabId: TAB_B, amountFils: 500, reason: "Regular guest" }))).status).toBe(404);
    expect(h.state.tables.tab_adjustments ?? []).toHaveLength(0);
  });
  it("is refused when the owner switched it off", async () => {
    h.staff = who(95, "manager");
    h.state.tables.venues[0].till_features = { discounts: false };
    expect((await adjustPOST(post({ kind: "discount", tabId: TAB, amountFils: 500, reason: "Regular guest" }))).status).toBe(403);
  });
});

describe("split payments, change and the receipt number", () => {
  // The till takes money only in an open shift (0064).
  beforeEach(() => { h.state.tables.shifts = [{ id: "dddddddd-dddd-4ddd-8ddd-000000000001", venue_id: VA, z_no: 1, opened_at: "2026-12-01T08:00:00Z", opened_by: null, float_fils: 0, closed_at: null, closed_by: null, counted_cash_fils: null, note: null }]; });
  it("takes part of the bill, then closes it with the rest, numbering the receipt", async () => {
    const one = await json(await payPOST(post({ tabId: TAB, method: "card", amountFils: 4000 })));
    expect(one.status).toBe(200);
    expect(tabOf(one.body)).toMatchObject({ paidFils: 4000, balanceFils: 6000 });
    expect((await payPOST(post({ tabId: TAB, method: "cash", amountFils: 7000 }))).status).toBe(409);
    expect((await payPOST(post({ tabId: TAB, method: "cash", amountFils: 6000, tenderedFils: 5000 }))).status).toBe(400);
    const two = await json(await payPOST(post({ tabId: TAB, method: "cash", amountFils: 6000, tenderedFils: 10000 })));
    expect(two.body).toMatchObject({ changeFils: 4000, closed: TAB });
    const tab = h.state.tables.tabs.find((t) => t.id === TAB)!;
    expect(tab).toMatchObject({ status: "paid", paid_method: "mixed", receipt_no: 1, total_fils: 10000 });
    expect(h.state.tables.till_payments.map((p) => p.method)).toEqual(["card", "cash"]);
  });
  it("gives the next receipt number to the next bill closed with Paid", async () => {
    h.state.tables.tabs.push({ id: id(23), venue_id: VA, table_id: T1, status: "paid", receipt_no: 41, opened_at: "2026-12-12T10:00:00Z" });
    expect((await closePOST(post({ tabId: TAB, method: "benefit" }))).status).toBe(200);
    expect(h.state.tables.tabs.find((t) => t.id === TAB)).toMatchObject({ receipt_no: 42, paid_method: "benefit" });
    expect(h.state.tables.till_payments[0]).toMatchObject({ method: "benefit", amount_fils: 10000 });
  });
  it("prices VAT into the bill when the venue has a rate", async () => {
    h.state.tables.venues[0].vat_rate_bp = 1000;
    h.state.tables.venues[0].prices_include_vat = false;
    const r = await json(await boardGET());
    expect(tabOf(r.body)).toMatchObject({ totalFils: 11000, bill: { vatFils: 1000 } });
    expect(r.body.till).toMatchObject({ vatRateBp: 1000, pricesIncludeVat: false });
  });
});

describe("shifts", () => {
  it("opens with a float, counts cash in and out, and closes with a Z report (manager)", async () => {
    expect((await json(await shiftPOST(post({ action: "open", floatFils: 20000 })))).status).toBe(200);
    expect((await shiftPOST(post({ action: "open", floatFils: 0 }))).status).toBe(409);
    await shiftPOST(post({ action: "cash", kind: "out", amountFils: 3000, reason: "Ice supplier" }));
    await payPOST(post({ tabId: TAB, method: "cash", amountFils: 10000, tenderedFils: 10000 }));
    const x = await json(await shiftGET(new Request("http://x/api/staff/shift")));
    expect(x.body.report.totals).toMatchObject({ expectedCashFils: 27000, bills: 1, salesFils: 10000 });
    expect(x.body.settled[0]).toMatchObject({ id: TAB, receiptNo: 1 });
    expect((await shiftPOST(post({ action: "close", countedCashFils: 26500 }))).status).toBe(403);
    h.pinStaff = who(93, "owner");
    const z = await json(await shiftPOST(post({ action: "close", countedCashFils: 26500, pin: "123456" })));
    expect(z.body.report.totals).toMatchObject({ overShortFils: -500, countedCashFils: 26500 });
    expect(z.body.report.shift.closedAt).toBeTruthy();
    expect((await shiftPOST(post({ action: "cash", kind: "in", amountFils: 100, reason: "Change" }))).status).toBe(409);
  });

  it("several shifts a day; a shift cannot close while a bill is open (Saad, 22 Dec 2026)", async () => {
    h.state.tables.shifts = [];
    h.pinStaff = who(93, "owner");
    expect((await shiftPOST(post({ action: "open", floatFils: 0 }))).status).toBe(200);
    // TAB is still open: closing is refused and the open table is named.
    const refused = await shiftPOST(post({ action: "close", countedCashFils: 0, pin: "123456" }));
    expect(refused.status).toBe(409);
    expect((await refused.json()).openBills).toEqual(["1"]);
    expect((await json(await shiftGET(new Request("http://x/api/staff/shift")))).body.openBills).toEqual(["1"]);
    h.state.tables.tabs.find((x) => x.id === TAB)!.status = "closed";
    expect((await shiftPOST(post({ action: "close", countedCashFils: 0, pin: "123456" }))).status).toBe(200);
    // The second shift of the same day.
    expect((await shiftPOST(post({ action: "open", floatFils: 0 }))).status).toBe(200);
    expect(h.state.tables.shifts.map((x) => x.z_no)).toEqual([1, 2]);
  });
});

describe("money the owner can trust (0054)", () => {
  // The till takes money only in an open shift (0064).
  beforeEach(() => { h.state.tables.shifts = [{ id: "dddddddd-dddd-4ddd-8ddd-000000000001", venue_id: VA, z_no: 1, opened_at: "2026-12-01T08:00:00Z", opened_by: null, float_fils: 0, closed_at: null, closed_by: null, counted_cash_fils: null, note: null }]; });
  const tab = () => h.state.tables.tabs.find((t) => t.id === TAB)!;
  it("a double tap on Paid records the cash once", async () => {
    const [a, b] = await Promise.all([closePOST(post({ tabId: TAB, method: "cash" })), closePOST(post({ tabId: TAB, method: "cash" }))]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(h.state.tables.till_payments).toHaveLength(1);
    expect(tab()).toMatchObject({ status: "paid", money_lock_at: null });
  });
  it("two part payments at the same moment can never take more than the bill", async () => {
    const [a, b] = await Promise.all([
      payPOST(post({ tabId: TAB, method: "card", amountFils: 6000 })),
      payPOST(post({ tabId: TAB, method: "cash", amountFils: 6000 })),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(h.state.tables.till_payments.reduce((s, p) => s + Number(p.amount_fils), 0)).toBe(6000);
    expect(tab().money_lock_at).toBeNull();
  });
  it("takes over a lock left by a till that went silent, but not a fresh one", async () => {
    tab().money_lock_at = new Date(Date.now() - 5_000).toISOString();
    expect((await closePOST(post({ tabId: TAB, method: "cash" }))).status).toBe(409);
    tab().money_lock_at = new Date(Date.now() - 60_000).toISOString();
    expect((await closePOST(post({ tabId: TAB, method: "cash" }))).status).toBe(200);
    expect(h.state.tables.till_payments).toHaveLength(1);
  });
  it("a reprinted receipt keeps the VAT it was closed with", async () => {
    h.state.tables.venues[0].vat_rate_bp = 1000;
    h.state.tables.venues[0].prices_include_vat = true;
    expect((await closePOST(post({ tabId: TAB, method: "card" }))).status).toBe(200);
    expect(tab()).toMatchObject({ vat_rate_bp: 1000, prices_include_vat: true, vat_fils: 909 });
    h.state.tables.venues[0].vat_rate_bp = null;
    const { receiptData } = await import("../src/lib/till/store");
    expect((await receiptData(VA, TAB))!.bill).toMatchObject({ totalFils: 10000, vatFils: 909, rateBp: 1000 });
  });
  it("never used shifts: money is taken as before (Roshinah has no shift yet)", async () => {
    h.state.tables.shifts = [];
    expect((await payPOST(post({ tabId: TAB, method: "cash", amountFils: 4000 }))).status).toBe(200);
  });

  it("takes no money while no shift is open (it would be on no X or Z report), then takes it in the shift", async () => {
    // A venue that has used shifts: yesterday's is closed.
    h.state.tables.shifts = [{ id: "dddddddd-dddd-4ddd-8ddd-000000000009", venue_id: VA, z_no: 1, opened_at: "2026-12-01T08:00:00Z", opened_by: null, float_fils: 0, closed_at: "2026-12-01T23:00:00Z", closed_by: null, counted_cash_fils: 0, note: null }];
    const refused = await closePOST(post({ tabId: TAB, method: "cash" }));
    expect(refused.status).toBe(409);
    expect((await refused.json()).noShift).toBe(true);
    expect((await payPOST(post({ tabId: TAB, method: "cash", amountFils: 4000 }))).status).toBe(409);
    expect(h.state.tables.till_payments ?? []).toHaveLength(0);
    expect(tab().status).toBe("open");
    expect((await shiftPOST(post({ action: "open", floatFils: 0 }))).status).toBe(200);
    const shift = h.state.tables.shifts.find((x) => !x.closed_at)!;
    expect((await closePOST(post({ tabId: TAB, method: "cash" }))).status).toBe(200);
    expect(h.state.tables.till_payments[0].shift_id).toBe(shift.id);
    expect(tab().shift_id).toBe(shift.id);
    const x = await json(await shiftGET(new Request("http://x/api/staff/shift")));
    expect(x.body.report.totals).toMatchObject({ expectedCashFils: 10000, bills: 1 });
  });
});

describe("allocateVoid (0055)", () => {
  it("fills the oldest line first and spills into the next", async () => {
    const { allocateVoid } = await import("../src/lib/till/store");
    const lines = [{ id: "a", qty: 2 }, { id: "b", qty: 3 }];
    expect(allocateVoid(lines, [], 3)).toEqual([{ orderItemId: "a", qty: 2 }, { orderItemId: "b", qty: 1 }]);
    expect(allocateVoid(lines, [{ orderItemId: "a", qty: 2 }], 3)).toEqual([{ orderItemId: "b", qty: 3 }]);
    expect(allocateVoid(lines, [{ orderItemId: "b", qty: 3 }], 3)).toBeNull();
  });
  it("counts old voids with no line (before 0055) against the oldest lines", async () => {
    const { allocateVoid } = await import("../src/lib/till/store");
    expect(allocateVoid([{ id: "a", qty: 2 }, { id: "b", qty: 2 }], [{ orderItemId: null, qty: 3 }], 1)).toEqual([{ orderItemId: "b", qty: 1 }]);
    expect(allocateVoid([{ id: "a", qty: 2 }], [{ orderItemId: null, qty: 2 }], 1)).toBeNull();
    expect(allocateVoid([], [], 1)).toBeNull();
  });
});
