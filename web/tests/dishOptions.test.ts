import { describe, expect, it } from "vitest";
import { priceCart } from "@/lib/table/rules";

const ID = "11111111-1111-4111-8111-111111111111";
const menu = [{ id: ID, name_en: "Fries", name_ar: null, price_fils: 1000, available: true, active: true, choices: [
  { en: "Crispy", ar: "مقرمش" }, { en: "Not crispy", ar: null }, { en: "Cheese", ar: null, fils: 300, extra: true }, { en: "Spicy", ar: null, extra: true },
] }];

describe("dish options", () => {
  it("adds the extra price and writes the options into the kitchen note", () => {
    const r = priceCart({ items: [{ id: ID, qty: 2, note: "no salt", opts: [0, 2, 3] }] }, menu);
    expect(r.ok && r.lines[0]).toMatchObject({ price_fils: 1300, qty: 2, note: "مقرمش · Cheese · Spicy · no salt" });
    expect(r.ok && r.totalFils).toBe(2600);
  });
  it("keeps one of the choose-one set and ignores options the dish does not have", () => {
    const r = priceCart({ items: [{ id: ID, qty: 1, opts: [0, 1, 9, 2, 2] }] }, menu);
    expect(r.ok && r.lines[0]).toMatchObject({ price_fils: 1300, note: "مقرمش · Cheese" });
  });
  it("takes one answer to each question when a dish asks two", () => {
    const two = [{ ...menu[0], choices: [{ en: "Spicy", ar: null }, { en: "Not spicy", ar: null }, { en: "Scrambled", ar: null, g: 1 }, { en: "Bullseye", ar: null, g: 1 }] }];
    const r = priceCart({ items: [{ id: ID, qty: 1, opts: [1, 0, 3, 2] }] }, two);
    expect(r.ok && r.lines[0]).toMatchObject({ price_fils: 1000, note: "Not spicy · Bullseye" });
  });
  it("leaves a dish with no options as it was", () => {
    const r = priceCart({ items: [{ id: ID, qty: 1 }] }, [{ ...menu[0], choices: null }]);
    expect(r.ok && r.lines[0]).toMatchObject({ price_fils: 1000, note: null });
  });
});
