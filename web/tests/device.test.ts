import { describe, expect, it } from "vitest";
import { fromQr, waiting } from "../src/app/device/deviceState";
import type { BoardOrder } from "../src/app/staff/till/tillState";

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
