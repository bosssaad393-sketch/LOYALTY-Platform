import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FakeState } from "./helpers/fakeDb";
import type { Staff } from "../src/lib/staffAuth";
import { fromBalance, payPreview, shiftTotals } from "../src/lib/till/money";
import { cleanCode, payMethodSwitches } from "../src/lib/till/payMethods";

// The payment screen (0064): the money maths with no database, then vouchers, gift cards, debt, tips and the
// "no shift, no money" rule through the real route handlers against the in-memory database. Invented data.

describe("payment maths", () => {
  it("change covers the amount and the tip; short cash is refused", () => {
    expect(payPreview({ balanceFils: 8000, amountFils: 8000, tenderedFils: 10000, cash: true })).toEqual({ leftFils: 0, changeFils: 2000, error: null });
    expect(payPreview({ balanceFils: 8000, amountFils: 8000, tipFils: 500, tenderedFils: 10000, cash: true }).changeFils).toBe(1500);
    expect(payPreview({ balanceFils: 8000, amountFils: 8000, tipFils: 500, tenderedFils: 8000, cash: true }).error).toBe("short");
    // No cash handed over typed = exact.
    expect(payPreview({ balanceFils: 8000, amountFils: 8000, cash: true })).toMatchObject({ changeFils: 0, error: null });
  });
  it("a part payment leaves the rest; more than the bill or nothing is refused", () => {
    expect(payPreview({ balanceFils: 10000, amountFils: 3334, cash: false })).toEqual({ leftFils: 6666, changeFils: 0, error: null });
    expect(payPreview({ balanceFils: 10000, amountFils: 10001, cash: false }).error).toBe("over");
    expect(payPreview({ balanceFils: 10000, amountFils: 0, cash: false }).error).toBe("amount");
  });
  it("a voucher pays all of the bill when it can, else what is on it", () => {
    expect(fromBalance(5000, 8000)).toBe(5000);
    expect(fromBalance(20000, 8000)).toBe(8000);
    expect(fromBalance(0, 8000)).toBe(0);
  });
  it("the shift report keeps tips and debts paid back apart from sales, and counts cash ones in the drawer", () => {
    const x = shiftTotals({
      floatFils: 20000,
      payments: [{ method: "cash", amountFils: 8000, tipFils: 1000 }, { method: "card", amountFils: 12000, tipFils: 500 }, { method: "voucher", amountFils: 5000 }, { method: "debt", amountFils: 7000 }, { method: "cheque", amountFils: 3000 }],
      debtPaid: [{ method: "cash", amountFils: 4000 }, { method: "card", amountFils: 2000 }],
      moves: [{ kind: "out", amountFils: 1500 }],
      bills: [{ totalFils: 35000, discountFils: 0, voidFils: 0, vatFils: 3182 }],
    });
    expect(x.byMethod).toMatchObject({ cash: 8000, card: 12000, voucher: 5000, debt: 7000, cheque: 3000, gift: 0, wallet: 0 });
    expect(x).toMatchObject({ tipsFils: 1500, tipsByMethod: { cash: 1000, card: 500 }, debtPaidFils: 6000, debtPaidByMethod: { cash: 4000, card: 2000 }, salesFils: 35000 });
    // float 20 + cash sales 8 + cash tip 1 + debt paid in cash 4 - cash out 1.5
    expect(x.expectedCashFils).toBe(31500);
  });
  it("ways to pay: cash, card and Benefit until the owner sets them; cash can never be off", () => {
    expect(payMethodSwitches(null)).toMatchObject({ cash: true, card: true, benefit: true, voucher: false, gift: false, debt: false, cheque: false, wallet: false });
    expect(payMethodSwitches({ cash: false, card: false, voucher: true })).toMatchObject({ cash: true, card: false, benefit: false, voucher: true });
    expect(cleanCode(" vab-12 cd ")).toBe("VAB12CD");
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
import { POST as payPOST } from "../src/app/api/staff/board/pay/route";
import { POST as tenderPOST } from "../src/app/api/staff/board/tender/route";
import { GET as shiftGET } from "../src/app/api/staff/shift/route";

const id = (n: number) => `eeeeeeee-eeee-4eee-8eee-${String(n).padStart(12, "0")}`;
const V = id(1), T1 = id(11), TAB = id(21), SHIFT = id(5), GIFT = id(61), ACC = id(71);
const who = (n: number, role: Staff["role"]): Staff => ({ id: id(n), name: "S", role, venueId: V, venueSlug: "a", venueName: "A" });
const post = (body: unknown) => new Request("http://x/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const tab = () => h.state.tables.tabs.find((t) => t.id === TAB)!;

beforeEach(() => {
  h.staff = who(90, "staff");
  h.pinStaff = null;
  h.state = newState({
    venues: [{ id: V, slug: "a", name: "A", active: true, pay_methods: { cash: true, card: true, voucher: true, gift: true, debt: true, cheque: true } }],
    venue_tables: [{ id: T1, venue_id: V, label: "1", token: "t1", active: true }],
    menu_categories: [], menu_items: [],
    tabs: [{ id: TAB, venue_id: V, table_id: T1, status: "open", opened_at: "2026-12-22T10:00:00Z", card_id: null }],
    orders: [{ id: id(31), venue_id: V, tab_id: TAB, table_id: T1, status: "served", source: "staff", created_at: "2026-12-22T10:01:00Z" }],
    order_items: [{ id: id(41), venue_id: V, order_id: id(31), name_en: "Mixed grill", name_ar: null, price_fils: 10000, qty: 1, note: null }],
    shifts: [{ id: SHIFT, venue_id: V, z_no: 1, opened_at: "2026-12-22T08:00:00Z", opened_by: null, float_fils: 0, closed_at: null, closed_by: null, counted_cash_fils: null, note: null }],
    till_cards: [{ id: GIFT, venue_id: V, kind: "gift", code: "GABCD234", issued_fils: 6000, balance_fils: 6000, note: null, active: true, created_at: "2026-12-20T10:00:00Z" }],
    till_accounts: [{ id: ACC, venue_id: V, name: "Abu Ali", phone: null, balance_fils: 0, limit_fils: 20000, note: null, active: true }],
    table_requests: [], payments: [], audit_log: [], away_orders: [],
  });
});

describe("the payment screen's money (0064)", () => {
  it("a gift card pays what is on it, the rest by card with a tip; the X report keeps the tip apart", async () => {
    expect((await (await tenderPOST(post({ action: "check", kind: "gift", code: "gabcd-234" }))).json()).balanceFils).toBe(6000);
    expect((await payPOST(post({ tabId: TAB, method: "gift", amountFils: 7000, code: "GABCD234" }))).status).toBe(409);
    expect((await payPOST(post({ tabId: TAB, method: "gift", amountFils: 6000, code: "GABCD234" }))).status).toBe(200);
    expect(h.state.tables.till_cards[0].balance_fils).toBe(0);
    const r = await payPOST(post({ tabId: TAB, method: "card", amountFils: 4000, tipFils: 500, note: "Regular guest" }));
    expect(r.status).toBe(200);
    expect((await r.json()).closed).toBe(TAB);
    expect(tab()).toMatchObject({ status: "paid", paid_method: "mixed" });
    expect(h.state.tables.till_payments.map((p) => [p.method, p.amount_fils, p.tip_fils ?? 0, p.ref_id ?? null])).toEqual([["gift", 6000, 0, GIFT], ["card", 4000, 500, null]]);
    const x = await (await shiftGET(new Request("http://x/api/staff/shift"))).json();
    expect(x.report.totals).toMatchObject({ salesFils: 10000, tipsFils: 500, byMethod: { gift: 6000, card: 4000 } });
  });
  it("debt needs a manager's PIN, stays within the limit, and is paid back into the shift", async () => {
    expect((await payPOST(post({ tabId: TAB, method: "debt", amountFils: 10000, accountId: ACC }))).status).toBe(403);
    h.pinStaff = who(93, "manager");
    expect((await payPOST(post({ tabId: TAB, method: "debt", amountFils: 10000, accountId: ACC, pin: "1234" }))).status).toBe(200);
    expect(h.state.tables.till_accounts[0].balance_fils).toBe(10000);
    expect(tab()).toMatchObject({ status: "paid", paid_method: "debt" });
    expect((await tenderPOST(post({ action: "settle", accountId: ACC, method: "cash", amountFils: 12000 }))).status).toBe(409);
    expect((await tenderPOST(post({ action: "settle", accountId: ACC, method: "cash", amountFils: 4000 }))).status).toBe(200);
    expect(h.state.tables.till_accounts[0].balance_fils).toBe(6000);
    const x = await (await shiftGET(new Request("http://x/api/staff/shift"))).json();
    expect(x.report.totals).toMatchObject({ byMethod: { debt: 10000 }, debtPaidFils: 4000, expectedCashFils: 4000 });
  });
  it("a failed close gives the voucher's money back, and a switched-off way to pay is refused", async () => {
    h.state.tables.orders[0].status = "new";
    expect((await payPOST(post({ tabId: TAB, method: "gift", amountFils: 6000, code: "GABCD234" }))).status).toBe(200); // part pay is fine with a round open
    h.state.tables.till_cards[0].balance_fils = 10000;
    expect((await payPOST(post({ tabId: TAB, method: "gift", amountFils: 4000, code: "GABCD234" }))).status).toBe(409); // closing needs the round done
    expect(h.state.tables.till_cards[0].balance_fils).toBe(10000);
    expect((await payPOST(post({ tabId: TAB, method: "wallet", amountFils: 1000 }))).status).toBe(403);
  });
  it("no shift open: no money is taken and the card keeps its balance", async () => {
    h.state.tables.shifts = [{ id: SHIFT, venue_id: V, z_no: 1, opened_at: "2026-12-21T08:00:00Z", opened_by: null, float_fils: 0, closed_at: "2026-12-21T23:00:00Z", closed_by: null, counted_cash_fils: 0, note: null }];
    const r = await payPOST(post({ tabId: TAB, method: "gift", amountFils: 6000, code: "GABCD234" }));
    expect(r.status).toBe(409);
    expect((await r.json()).noShift).toBe(true);
    expect(h.state.tables.till_cards[0].balance_fils).toBe(6000);
    expect(h.state.tables.till_payments ?? []).toHaveLength(0);
    expect((await tenderPOST(post({ action: "settle", accountId: ACC, method: "cash", amountFils: 1 }))).status).toBe(409);
  });
});
