import { describe, expect, it } from "vitest";
import { needsMe, waiterAreas, waiterTile } from "../src/app/staff/waiter/waiterState";
import type { BoardData, BoardOrder, BoardTab } from "../src/app/staff/till/tillState";

// Waiter mode on the handheld (2026-12-18): what each table tile says, the areas, and "Needs me". Invented data.

const order = (table: string, status: BoardOrder["status"], id = `${table}-${status}`): BoardOrder => ({ id, table, status, source: "staff", at: "2026-12-18T10:00:00Z", acceptedAt: null, readyMinutes: null, lines: [] });
const tab = (table: string, totalFils: number): BoardTab => ({ id: `tab-${table}`, table, openedAt: "2026-12-18T09:00:00Z", totalFils, paidFils: 0, balanceFils: totalFils, paying: false, pointsTo: null, canClose: true });
const data = (over: Partial<BoardData> = {}): Pick<BoardData, "orders" | "calls" | "tabs"> => ({ orders: [], calls: [], tabs: [], ...over });

describe("waiter table tiles", () => {
  it("free, open, in kitchen, food ready, calling: the most urgent wins", () => {
    const t = { id: "1", label: "5" };
    expect(waiterTile(t, data()).state).toBe("free");
    expect(waiterTile(t, data({ tabs: [tab("5", 4500)] }))).toMatchObject({ state: "open", totalFils: 4500 });
    expect(waiterTile(t, data({ tabs: [tab("5", 4500)], orders: [order("5", "accepted")] }))).toMatchObject({ state: "busy", cooking: 1 });
    expect(waiterTile(t, data({ orders: [order("5", "accepted"), order("5", "ready")] }))).toMatchObject({ state: "ready", ready: 1, cooking: 1 });
    expect(waiterTile(t, data({ orders: [order("5", "ready")], calls: [{ id: "c", table: "5", kind: "bill", at: "2026-12-18T10:00:00Z" }] })).state).toBe("call");
    // Another table's food does not light this one.
    expect(waiterTile(t, data({ orders: [order("6", "ready")] })).state).toBe("free");
  });

  it("Needs me: calls first, then food ready; quiet tables left out", () => {
    const d = data({ orders: [order("2", "ready")], calls: [{ id: "c", table: "3", kind: "waiter", at: "2026-12-18T10:00:00Z" }], tabs: [tab("1", 100)] });
    const tiles = ["1", "2", "3", "4"].map((l) => waiterTile({ id: l, label: l }, d));
    expect(needsMe(tiles).map((x) => x.label)).toEqual(["3", "2"]);
  });
});

describe("waiter areas", () => {
  it("uses the venue's zones, with unzoned tables under Other", () => {
    const a = waiterAreas([{ id: "1", label: "1", zone: "VIP" }, { id: "2", label: "10", zone: "Lounge" }, { id: "3", label: "2", zone: "Lounge" }, { id: "4", label: "9" }]);
    expect(a.map((x) => [x.label, x.tables.map((t) => t.label)])).toEqual([["Lounge", ["2", "10"]], ["VIP", ["1"]], ["Other", ["9"]]]);
  });
  it("falls back to Inside and Outside, or one list", () => {
    expect(waiterAreas([{ id: "1", label: "1" }, { id: "2", label: "O-1" }]).map((x) => x.label)).toEqual(["Inside", "Outside"]);
    expect(waiterAreas([{ id: "1", label: "2" }, { id: "2", label: "1" }])).toEqual([{ key: "all", label: "All tables", tables: [{ id: "2", label: "1" }, { id: "1", label: "2" }] }]);
  });
});
