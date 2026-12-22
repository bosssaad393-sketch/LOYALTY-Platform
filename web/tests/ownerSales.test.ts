import { describe, expect, it } from "vitest";
import { DAY, MAX_DAYS, hourBucket, keyStart, pctChange, periodOf, salesReport, type SalesBill, type SalesLine } from "../src/lib/ownerSales";
import { stockOverview } from "../src/lib/ownerStock";

// The owner's Sales dashboard and Stock overview: the arithmetic on its own. Invented bills only.

// 22 December 2026, 11:00 UTC = 14:00 in Bahrain (a Tuesday).
const NOW = Date.parse("2026-12-22T11:00:00Z");

const bill = (over: Partial<SalesBill>): SalesBill => ({
  id: "b", closedAt: "2026-12-22T08:00:00Z", receiptNo: 1, label: "1", channel: "dine_in", zone: null, method: "cash", covers: null, cardIds: [],
  subtotalFils: 0, voidFils: 0, discountFils: 0, vatFils: 0, totalFils: 0, voids: 0, discounts: 0, cancelledRounds: 0, ...over,
});

describe("periods", () => {
  it("today runs from Bahrain midnight to now, compared with yesterday until the same hour", () => {
    const p = periodOf("today", NOW);
    expect(p.from).toBe("2026-12-22");
    expect(p.start).toBe(Date.parse("2026-12-21T21:00:00Z"));
    expect(p.end).toBe(NOW);
    expect(p.prevStart).toBe(p.start - DAY);
    expect(p.prevEnd).toBe(NOW - DAY);
    expect(p.prevFrom).toBe("2026-12-21");
  });
  it("yesterday is a whole day, compared with the whole day before", () => {
    const p = periodOf("yesterday", NOW);
    expect([p.from, p.to, p.days]).toEqual(["2026-12-21", "2026-12-21", 1]);
    expect(p.end - p.start).toBe(DAY);
    expect(p.prevFrom).toBe("2026-12-20");
  });
  it("7 days count today; this month starts on the 1st", () => {
    expect(periodOf("7d", NOW).from).toBe("2026-12-16");
    const m = periodOf("month", NOW);
    expect([m.from, m.to, m.days]).toEqual(["2026-12-01", "2026-12-22", 22]);
    expect(m.prevFrom).toBe("2026-11-09");
  });
  it("a custom period is put in order, kept out of the future and capped", () => {
    const p = periodOf("custom", NOW, "2026-12-20", "2026-12-10");
    expect([p.from, p.to, p.days]).toEqual(["2026-12-10", "2026-12-20", 11]);
    expect(periodOf("custom", NOW, "2026-12-01", "2027-03-01").to).toBe("2026-12-22");
    expect(periodOf("custom", NOW, "2020-01-01", "2026-12-22").days).toBe(MAX_DAYS);
    expect(periodOf("custom", NOW, "nonsense", null).from).toBe("2026-12-22");
  });
});

describe("percent change", () => {
  it("handles a zero period before without dividing by zero", () => {
    expect(pctChange(150, 100)).toBe(50);
    expect(pctChange(50, 100)).toBe(-50);
    expect(pctChange(0, 0)).toBe(0);
    expect(pctChange(10, 0)).toBeNull();
    expect(pctChange(null, 5)).toBeNull();
  });
});

describe("hour buckets", () => {
  it("are in Bahrain time, across midnight UTC", () => {
    // 21:30 UTC on Monday = 00:30 Tuesday in Bahrain.
    expect(hourBucket("2026-12-21T21:30:00Z")).toEqual({ weekday: 2, hour: 0 });
    expect(hourBucket("2026-12-22T11:00:00Z")).toEqual({ weekday: 2, hour: 14 });
  });
});

describe("sales report", () => {
  const p = periodOf("today", NOW);
  const today = [
    bill({ id: "a", closedAt: "2026-12-22T06:10:00Z", subtotalFils: 11000, voidFils: 1000, discountFils: 0, vatFils: 909, totalFils: 10000, voids: 1, covers: 2, cardIds: ["new", "old"], method: "card" }),
    bill({ id: "b", closedAt: "2026-12-22T06:40:00Z", subtotalFils: 6000, discountFils: 1000, vatFils: 455, totalFils: 5000, discounts: 1, channel: "talabat", method: "talabat", cancelledRounds: 1 }),
  ];
  const yesterday = [bill({ id: "y", closedAt: "2026-12-21T07:00:00Z", subtotalFils: 5000, vatFils: 455, totalFils: 5000, covers: 3 })];
  const lines: SalesLine[] = [
    { tabId: "a", name: "Karak", nameAr: "كرك", qty: 3, fils: 600, section: "Drinks", sectionAr: null },
    { tabId: "b", name: "Shakshooka", nameAr: null, qty: 1, fils: 2500, section: "Eggs", sectionAr: null },
    { tabId: "a", name: "Shakshooka", nameAr: null, qty: 1, fils: 2500, section: "Eggs", sectionAr: null },
    { tabId: "y", name: "Old dish", nameAr: null, qty: 9, fils: 9000, section: "Eggs", sectionAr: null },
  ];
  const cardsMadeAt = new Map([["new", "2026-12-22T05:00:00Z"], ["old", "2026-01-01T00:00:00Z"]]);
  const v = salesReport({ period: p, channel: null, allBills: [...today, ...yesterday], lines, openBills: 4, cardsMadeAt });

  it("adds up the KPIs and compares them with the period before", () => {
    expect(v.kpis.sales).toMatchObject({ value: 15000, prev: 5000, change: 200 });
    expect(v.kpis.bills).toMatchObject({ value: 2, prev: 1, change: 100 });
    expect(v.kpis.avgBill.value).toBe(7500);
    expect(v.kpis.guests).toMatchObject({ value: 2, prev: 3 });
    expect(v.coversBills).toBe(1);
    expect(v.byHour).toBe(true);
    expect(v.trend[9]).toBe(15000); // both bills between 09:00 and 10:00 Bahrain
  });
  it("splits gross, voids, discounts, VAT and net; never invents profit or refunds", () => {
    expect(v.money).toEqual({ grossFils: 17000, voidFils: 1000, discountFils: 1000, vatFils: 1364, netFils: 13636, totalFils: 15000, refundsFils: null, profitFils: null });
  });
  it("ranks dishes and menu sections from this period only", () => {
    expect(v.top.map((d) => [d.name, d.qty])).toEqual([["Karak", 3], ["Shakshooka", 2]]);
    expect(v.sections.map((s) => s.name)).toEqual(["Drinks", "Eggs"]);
  });
  it("tells new cards from returning ones, and counts status and splits", () => {
    expect(v.cards).toEqual({ total: 2, new: 1, returning: 1 });
    expect(v.status).toMatchObject({ paid: 2, open: 4, cancelledRounds: 1, voids: 1, discounts: 1 });
    expect(v.methods.map((m) => m.key)).toEqual(["card", "talabat"]);
    expect(v.channels).toEqual(["dine_in", "talabat"]);
    expect(v.bills.map((b) => b.id)).toEqual(["b", "a"]);
    expect(v.heat.hours).toEqual([9]);
    expect(v.heat.rows.find((r) => r.weekday === 2)?.cells).toEqual([2]);
  });
  it("filters by channel in both periods", () => {
    const t = salesReport({ period: p, channel: "talabat", allBills: [...today, ...yesterday], lines, openBills: 0, cardsMadeAt });
    expect(t.kpis.sales).toMatchObject({ value: 5000, prev: 0, change: null });
    expect(t.channels).toEqual(["dine_in", "talabat"]);
  });
  it("is empty, not invented, with no bills", () => {
    const e = salesReport({ period: periodOf("7d", NOW), channel: null, allBills: [], lines: [], openBills: 0, cardsMadeAt: new Map() });
    expect(e.kpis.sales).toMatchObject({ value: 0, change: 0 });
    expect(e.kpis.avgBill.value).toBeNull();
    expect(e.kpis.guests.value).toBeNull();
    expect(e.days).toHaveLength(7);
    expect(e.days[0].day).toBe("2026-12-22");
    expect(e.top).toEqual([]);
    expect(keyStart("2026-12-22")).toBe(Date.parse("2026-12-21T21:00:00Z"));
  });
});

describe("stock overview", () => {
  it("counts active, low and out, lists notices worst first, and has no value without costs", () => {
    const items = [
      { id: "1", name: "Eggs", unit: "pcs" as const, onHand: 30, lowAt: 60, autoSoldOut: true, active: true },
      { id: "2", name: "Milk", unit: "ml" as const, onHand: 0, lowAt: 1000, autoSoldOut: true, active: true },
      { id: "3", name: "Tea", unit: "g" as const, onHand: 190, lowAt: 200, autoSoldOut: true, active: true },
      { id: "4", name: "Old", unit: "g" as const, onHand: 0, lowAt: null, autoSoldOut: true, active: false },
      { id: "5", name: "Coal", unit: "pack" as const, onHand: 9, lowAt: null, autoSoldOut: true, active: true },
    ];
    const s = stockOverview(items, [{ id: "m", stockId: "1", kind: "sale", delta: -3, note: null, at: "2026-12-22T08:00:00Z" }]);
    expect(s).toMatchObject({ ready: true, active: 4, low: 2, out: 1, valueFils: null });
    expect(s.notices.map((x) => x.name)).toEqual(["Milk", "Eggs", "Tea"]);
    expect(s.moves[0]).toMatchObject({ name: "Eggs", unit: "pcs", delta: -3 });
    expect(stockOverview(null, []).ready).toBe(false);
  });
});
