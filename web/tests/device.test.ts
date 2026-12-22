import { describe, expect, it } from "vitest";
import { forArea, fromQr, waiting } from "../src/app/device/deviceState";
import type { BoardData, BoardOrder } from "../src/app/staff/till/tillState";

// The Staff Device app's Orders list (Sunmi V2s, 2026-12-22): oldest first, minutes waiting, the table each opens. Invented data.

const order = (id: string, table: string, at: string, source = "guest"): BoardOrder => ({ id, table, status: "new", source, at, acceptedAt: null, readyMinutes: null, lines: [] });
const NOW = "2026-12-22T20:30:00Z";

describe("device orders list", () => {
  it("oldest first, minutes waiting, late from 15 minutes, the table id found", () => {
    const r = waiting({
      tables: [{ id: "t4", label: "4" }, { id: "t9", label: "9" }],
      away: [],
      calls: [{ id: "c1", table: "9", kind: "bill", at: "2026-12-22T20:24:00Z" }],
      orders: [order("b", "4", "2026-12-22T20:20:00Z", "staff"), order("a", "9", "2026-12-22T20:10:00Z"), order("c", "gone", "2026-12-22T20:29:30Z")],
    }, NOW);
    expect(r.orders.map((o) => [o.id, o.tableId, o.minutes, o.late])).toEqual([["a", "t9", 20, true], ["b", "t4", 10, false], ["c", null, 0, false]]);
    expect(r.calls).toMatchObject([{ id: "c1", tableId: "t9", minutes: 6, late: true }]);
  });
  it("tells a QR round from one staff typed", () => {
    expect(fromQr(order("a", "1", NOW))).toBe(true);
    expect(fromQr(order("a", "1", NOW, "staff"))).toBe(false);
  });
});

describe("device area (one Sunmi inside, one outside)", () => {
  it("keeps only that area's tables, calls, rounds and bills", () => {
    const tb = (label: string) => ({ id: label, label }) as BoardData["tables"][number];
    const data = {
      tables: [tb("1"), tb("2"), tb("O-1")],
      away: [tb("P-1")],
      calls: [{ id: "c1", table: "O-1", kind: "waiter", at: NOW }, { id: "c2", table: "2", kind: "bill", at: NOW }],
      orders: [order("a", "1", NOW), order("b", "O-1", NOW)],
      tabs: [{ table: "O-1" }, { table: "1" }],
    } as unknown as BoardData;
    const out = forArea(data, "outside");
    expect(out.tables.map((t) => t.label)).toEqual(["O-1"]);
    expect(out.calls.map((c) => c.id)).toEqual(["c1"]);
    expect(out.orders.map((o) => o.id)).toEqual(["b"]);
    expect(out.tabs).toHaveLength(1);
    expect(out.away).toEqual([]);
    const ins = forArea(data, "inside");
    expect(ins.tables.map((t) => t.label)).toEqual(["1", "2"]);
    expect(ins.orders.map((o) => o.id)).toEqual(["a"]);
  });
});
