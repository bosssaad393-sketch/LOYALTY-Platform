import { describe, expect, it } from "vitest";
import { shoppingList, type StockItem } from "../src/lib/till/stock";

const item = (o: Partial<StockItem>): StockItem => ({ id: o.name ?? "x", name: "x", unit: "pcs", onHand: 0, lowAt: null, autoSoldOut: true, active: true, ...o });

describe("supplies shopping list (0065)", () => {
  it("asks for the difference up to 'order up to', grouped by supplier, with the cost", () => {
    const g = shoppingList([
      item({ name: "Eggs", onHand: 10, par: 60, supplier: "Farm", costFils: 60 }),
      item({ name: "Milk", unit: "ml", onHand: 500, par: 2500, supplier: "Farm", costFils: 800 }),
      item({ name: "Cups", onHand: 5, lowAt: 10 }),
      item({ name: "Full", onHand: 99, par: 50, supplier: "Farm" }),
      item({ name: "Off", onHand: 0, par: 10, active: false }),
    ]);
    expect(g.map((x) => x.supplier)).toEqual(["Farm", null]);
    expect(g[0].lines.map((l) => [l.item.name, l.need, l.costFils])).toEqual([["Eggs", 50, 3000], ["Milk", 2000, 1600]]);
    expect(g[0].totalFils).toBe(4600);
    expect(g[1].lines[0].need).toBeNull();
    expect(g[1].totalFils).toBeNull();
  });
});

describe("supplies overview (0065)", () => {
  it("adds up today's use, waste and deliveries, with cost only where set", async () => {
    const { suppliesSummary } = await import("../src/lib/till/stock");
    const items = [item({ id: "e", name: "Eggs", onHand: 0, lowAt: 5, costFils: 60 }), item({ id: "c", name: "Cups", onHand: 3, lowAt: 5 })];
    const s = suppliesSummary(items, [{ stockId: "e", kind: "sale", delta: -6 }, { stockId: "e", kind: "sale", delta: -4 }, { stockId: "c", kind: "waste", delta: -2 }], [{ itemId: "d", stockId: "e", qty: 2 }]);
    expect([s.out, s.low, s.noRecipe, s.noCost]).toEqual([1, 1, 1, 1]);
    expect(s.used.lines[0].qty).toBe(10);
    expect(s.used.costFils).toBe(600);
    expect(s.wasted.costKnown).toBe(false);
  });
});
