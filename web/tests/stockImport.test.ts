import { describe, expect, it } from "vitest";
import { guessMapping, parseCsv, toRows, unitOf } from "@/lib/till/stockImport";

describe("stock import", () => {
  it("reads csv with semicolons and quotes", () => {
    const t = parseCsv('Item;Unit;Qty\n"Eggs, large";pcs;120\nMilk;L;8,5\n');
    expect(t).toEqual([["Item", "Unit", "Qty"], ["Eggs, large", "pcs", "120"], ["Milk", "L", "8,5"]]);
  });
  it("guesses the columns and maps the rows", () => {
    const t = parseCsv("Product,UOM,Quantity,Reorder level\nEggs,each,120,30\nMilk,Litre,8.5,\nEggs,pcs,1,1\n,pcs,3,");
    const m = guessMapping(t[0]);
    expect(m).toEqual({ name: 0, unit: 1, onHand: 2, lowAt: 3 });
    const { rows, skipped } = toRows(t, m);
    expect(rows).toEqual([{ name: "Eggs", unit: "pcs", onHand: 120, lowAt: 30 }, { name: "Milk", unit: "l", onHand: 8.5, lowAt: null }]);
    expect(skipped).toBe(2);
  });
  it("unknown units become pieces", () => { expect(unitOf("dozen")).toBe("pcs"); expect(unitOf("KG")).toBe("kg"); });
});
