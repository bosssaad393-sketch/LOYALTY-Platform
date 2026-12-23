import { describe, expect, it } from "vitest";
import { buildHr, buildInventory, buildRange, buildReports, rangeFix, type RBill, type RLine, type RShift } from "./ownerReportsFixtures";

describe("owner reports", () => {
  it("days newest first; shifts on the day they opened; bills outside a shift grouped apart; staff, sections and summary", () => {
    const { bills, lines, shifts, staff } = rangeFix();
    const days = buildReports(bills, lines, shifts, staff);
    expect(days.map((d) => d.day)).toEqual(["2026-12-22", "2026-12-21"]);
    const d22 = days[0];
    expect(d22.groups.map((g) => g.shift?.zNo ?? null)).toEqual([2, 1, null]);
    expect(d22.totals).toMatchObject({ bills: 3, salesFils: 9000 });
    const z1 = d22.groups[1];
    expect(z1.shift?.openedByName).toBe("Ali");
    expect(z1.totals).toMatchObject({ bills: 1, salesFils: 3000, avgBillFils: 3000 });
    expect(z1.sections).toEqual([{ name: "Drinks", nameAr: "مشروبات", qty: 2, fils: 2000 }, { name: "Food", nameAr: null, qty: 1, fils: 1000 }]);
    expect(z1.staff.map((s) => [s.name, s.role, s.ordersTaken, s.takenFils, s.roundsServed, s.billsClosed])).toEqual([["Ali", "manager", 1, 2000, 0, 1], ["Sara", "staff", 0, 0, 2, 0], ["Guest QR", "guest", 1, 1000, 0, 0]]);
    // The second shift of the day has no bills yet but is still listed.
    expect(d22.groups[0].totals.bills).toBe(0);
  });

  it("HR counts what the till saw each person do, with average times", () => {
    const people = [{ id: "a", name: "Ali", role: "manager", active: true, joinedAt: "2026-12-01T00:00:00Z", pinSetAt: null }, { id: "z", name: "Zed", role: "staff", active: false, joinedAt: "2026-12-01T00:00:00Z", pinSetAt: null }];
    const rows = buildHr(people,
      [{ id: "o1", createdBy: "a", servedBy: "a", createdAt: "2026-12-22T05:00:00Z", servedAt: "2026-12-22T05:10:00Z", fils: 2500 }],
      [{ handledBy: "a", createdAt: "2026-12-21T05:00:00Z", handledAt: "2026-12-21T05:02:00Z" }],
      [{ closedBy: "a", closedAt: "2026-12-22T06:00:00Z", totalFils: 2500 }], []);
    expect(rows[0]).toMatchObject({ name: "Ali", ordersTaken: 1, takenFils: 2500, roundsServed: 1, avgServeMinutes: 10, callsHandled: 1, avgCallMinutes: 2, billsClosed: 1, daysActive: 2 });
    expect(rows[1]).toMatchObject({ name: "Zed", daysActive: 0, lastActive: null });
  });

  it("the period summary: every dish, Bahrain hours, members against walk-ins; supplies with cost only where entered", () => {
    const { bills, lines, staff } = rangeFix();
    bills[0].cardId = "c1"; bills[3].cardId = "c1";
    const r = buildRange(bills, lines, staff, new Map([["c1", "Noor"]]));
    expect(r.totals).toMatchObject({ bills: 4, salesFils: 10000 });
    expect(r.hourly).toEqual([{ hour: 11, bills: 1, fils: 3000 }, { hour: 12, bills: 2, fils: 5000 }, { hour: 22, bills: 1, fils: 2000 }]);
    expect(r.members).toEqual({ bills: 2, fils: 4000 });
    expect(r.customers).toEqual([{ cardId: "c1", name: "Noor", bills: 2, fils: 4000 }]);
    const inv = buildInventory([{ id: "s", name: "Rice", unit: "g", onHand: 5000, costFils: 800, per: 1000 }, { id: "x", name: "Lids", unit: "pcs", onHand: 10, costFils: null, per: 1 }],
      [{ stockId: "s", kind: "sale", delta: -500 }, { stockId: "s", kind: "waste", delta: -250 }, { stockId: "s", kind: "receive", delta: 2000 }]);
    expect(inv[0]).toMatchObject({ name: "Rice", used: 500, wasted: 250, received: 2000, usedFils: 400, wastedFils: 200, valueFils: 4000 });
    expect(inv[1]).toMatchObject({ name: "Lids", valueFils: null, used: 0 });
  });
});
