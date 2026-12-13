import { describe, expect, it } from "vitest";
import { billFor, changeFor, shiftTotals, splitEven, vatInside, type Adjustment } from "../src/lib/till/money";
import { FEATURE_KEYS, featureFlags } from "../src/lib/till/features";
import { FEATURE_LABELS } from "../src/app/owner/TillSettings";

// The till's money rules (0048): bills with voids, discounts and VAT, change, splits and the shift report. Invented numbers.

const disc = (x: Partial<Adjustment>): Adjustment => ({ id: "d", kind: "discount", amountFils: null, percentBp: null, itemName: null, priceFils: null, qty: null, reason: "Regular guest", removed: false, ...x });
const voided = (fils: number, qty = 1): Adjustment => ({ id: "v", kind: "void", amountFils: fils * qty, percentBp: null, itemName: "Karak", priceFils: fils, qty, reason: "Wrong order", removed: false });

describe("the bill", () => {
  it("is just the dishes without VAT or adjustments", () => {
    expect(billFor(12500, [])).toMatchObject({ subtotalFils: 12500, totalFils: 12500, vatFils: 0, rateBp: null });
  });
  it("takes VAT out of prices that include it (Bahrain 10% = 1/11)", () => {
    const b = billFor(11000, [], { rateBp: 1000, inclusive: true });
    expect(b).toMatchObject({ totalFils: 11000, vatFils: 1000, netFils: 10000 });
    expect(vatInside(1500, 1000)).toBe(136);
  });
  it("adds VAT on top when prices are without it", () => {
    expect(billFor(10000, [], { rateBp: 1000, inclusive: false })).toMatchObject({ totalFils: 11000, vatFils: 1000, netFils: 10000 });
  });
  it("takes voids off first, then percent and amount discounts, never below zero", () => {
    const b = billFor(10000, [voided(2000), disc({ percentBp: 1000 }), disc({ amountFils: 500 })]);
    expect(b).toMatchObject({ voidFils: 2000, discountFils: 1300, totalFils: 6700 });
    expect(billFor(1000, [disc({ amountFils: 5000 })]).totalFils).toBe(0);
    expect(billFor(1000, [voided(800, 3)]).totalFils).toBe(0);
  });
  it("ignores adjustments that were taken back", () => {
    expect(billFor(5000, [disc({ amountFils: 1000, removed: true })]).totalFils).toBe(5000);
  });
  it("works VAT out on the discounted bill", () => {
    expect(billFor(11000, [disc({ percentBp: 5000 })], { rateBp: 1000, inclusive: true })).toMatchObject({ totalFils: 5500, vatFils: 500 });
  });
});

describe("paying", () => {
  it("gives change for cash, and refuses too little", () => {
    expect(changeFor(3500, 5000)).toBe(1500);
    expect(changeFor(3500, 3500)).toBe(0);
    expect(changeFor(3500, 3000)).toBeNull();
    expect(changeFor(3500, null)).toBe(0);
  });
  it("splits a bill into parts that add up exactly", () => {
    expect(splitEven(10000, 3)).toEqual([3334, 3333, 3333]);
    expect(splitEven(7, 2)).toEqual([4, 3]);
    expect(splitEven(10000, 3).reduce((a, b) => a + b, 0)).toBe(10000);
    expect(splitEven(500, 0)).toEqual([500]);
  });
});

describe("the shift report", () => {
  it("counts the drawer: float + cash taken + cash in - cash out, and the over or short", () => {
    const x = shiftTotals({
      floatFils: 20000,
      payments: [{ method: "cash", amountFils: 15000 }, { method: "card", amountFils: 9000 }, { method: "cash", amountFils: 3000 }, { method: "talabat", amountFils: 4000 }],
      onlineFils: 2500,
      moves: [{ kind: "out", amountFils: 5000 }, { kind: "in", amountFils: 1000 }],
      bills: [{ totalFils: 18000, discountFils: 1000, voidFils: 0, vatFils: 1636 }, { totalFils: 13000, discountFils: 0, voidFils: 0, vatFils: 1182 }],
      countedCashFils: 33500,
    });
    expect(x.byMethod).toMatchObject({ cash: 18000, card: 9000, talabat: 4000, online: 2500 });
    expect(x.expectedCashFils).toBe(34000);
    expect(x.overShortFils).toBe(-500);
    expect(x).toMatchObject({ bills: 2, salesFils: 31000, discountFils: 1000, vatFils: 2818 });
  });
  it("has no over or short until the cash is counted", () => {
    expect(shiftTotals({ floatFils: 0, payments: [], moves: [], bills: [] }).overShortFils).toBeNull();
  });
});

describe("till modules", () => {
  it("are all on unless the venue switched one off", () => {
    expect(Object.values(featureFlags(null)).every(Boolean)).toBe(true);
    expect(featureFlags({ discounts: false }).discounts).toBe(false);
    expect(featureFlags({ discounts: false }).voids).toBe(true);
    expect(featureFlags(["x"]).split).toBe(true);
  });
  it("the owner screen lists exactly the modules the server knows", () => {
    expect(FEATURE_LABELS.map(([k]) => k).sort()).toEqual([...FEATURE_KEYS].sort());
  });
});
