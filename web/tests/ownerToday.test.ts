import { describe, expect, it } from "vitest";
import { countToday } from "../src/lib/ownerToday";

const H = 3600_000;
const dayStart = Date.parse("2026-12-10T21:00:00Z"); // 11 Dec 2026, 00:00 Bahrain
const now = dayStart + 14 * H;
const at = (h: number) => new Date(dayStart + h * H).toISOString();

describe("owner overview for table service", () => {
  const d = countToday({
    now, dayStart, tables: 12,
    tabs: [
      { id: "a", status: "open", opened_at: at(13), closed_at: null },
      { id: "b", status: "paid", opened_at: at(10), closed_at: at(11) },
      { id: "c", status: "paid", opened_at: at(-20), closed_at: at(-19) },
    ],
    orders: [
      { id: "o1", status: "served", created_at: at(10.2) },
      { id: "o2", status: "accepted", created_at: at(13.5) },
      { id: "o3", status: "cancelled", created_at: at(13.6) },
    ],
    items: [
      { order_id: "o1", name_en: "Lava", name_ar: "لافا", qty: 2, price_fils: 2500, created_at: at(10.2) },
      { order_id: "o2", name_en: "Tea", name_ar: null, qty: 1, price_fils: 800, created_at: at(13.5) },
      { order_id: "o3", name_en: "Lava", name_ar: "لافا", qty: 5, price_fils: 2500, created_at: at(13.6) },
    ],
    requests: [
      { kind: "waiter", created_at: at(10), handled_at: at(10.05) },
      { kind: "waiter", created_at: at(13.9), handled_at: null },
      { kind: "bill", created_at: at(13.95), handled_at: null },
      { kind: "waiter", created_at: at(-30), handled_at: null },
    ],
    feedback: [
      { rating: 1, message: "waited", table_label: "O-8", created_at: at(11) },
      { rating: 5, message: null, table_label: null, created_at: at(12) },
    ],
  });

  it("counts the floor now, leaving old shifts out", () => {
    expect(d.now).toEqual({ openTables: 1, tables: 12, callsWaiting: 1, billsWaiting: 1, ordersInProgress: 1 });
  });
  it("counts today's sales without cancelled orders", () => {
    expect(d.today.salesFils).toBe(5800);
    expect(d.today.orders).toBe(2);
    expect(d.today.tables).toBe(2);
    expect(d.today.responseMin).toBe(3);
  });
  it("ranks sellers, rates the week and lists the newest review first", () => {
    expect(d.sellers[0]).toEqual({ en: "Lava", ar: "لافا", qty: 2, fils: 5000 });
    expect(d.rating).toEqual({ avg: 3, count: 2 });
    expect(d.reviews[0].rating).toBe(5);
    expect(d.perDay).toHaveLength(14);
    expect(d.perDay[13]).toEqual({ day: "2026-12-11", visits: 2 });
    expect(d.perDay[12].visits).toBe(1);
  });
});
