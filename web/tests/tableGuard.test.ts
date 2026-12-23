import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FakeState } from "./helpers/fakeDb";

// The table's code at a visit-card restaurant: ordering from the phone only while the owner has it switched on, and
// hard caps on rounds and calls that are counted in the database. Real route handlers, in-memory database, invented data.

const h = vi.hoisted(() => ({ state: undefined as unknown as FakeState }));

vi.mock("server-only", () => ({}));
vi.mock("../src/lib/supabase", async () => {
  const { makeDb } = await import("./helpers/fakeDb");
  return {
    db: () => makeDb(h.state),
    getVenue: async (slug: string) => (h.state.tables.venues ?? []).find((v) => v.slug === slug) ?? null,
  };
});
vi.mock("../src/lib/staffPush", () => ({ notifyStaff: async () => {} }));
vi.mock("../src/lib/googleWallet", () => ({ googleWalletConfigured: () => false, updatePoints: async () => {} }));
vi.mock("../src/lib/apns", () => ({ notifyAppleDevices: async () => {} }));

import { newState } from "./helpers/fakeDb";
import { POST as orderPOST } from "../src/app/api/table/[code]/order/route";
import { POST as requestPOST } from "../src/app/api/table/[code]/request/route";

const id = (n: number) => `aaaaaaaa-aaaa-4aaa-8aaa-${String(n).padStart(12, "0")}`;
const V = id(1), T = id(11), ITEM = id(31);
const TOKEN = "token-of-the-table-0001";
const tok = { params: Promise.resolve({ code: TOKEN }) } as never;
let caller = 0;
/** Each call comes from a new address unless one is given, so only the per-table cap is being tested. */
const json = (body: unknown, ip = `10.0.${Math.floor(++caller / 250)}.${caller % 250}`) => new Request("http://test.local/x", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": ip }, body: JSON.stringify(body) });
const cart = { items: [{ id: ITEM, qty: 1 }] };
const venue = () => h.state.tables.venues[0];
const orders = () => h.state.tables.orders ?? [];

beforeEach(() => {
  h.state = newState({
    venues: [{ id: V, slug: "v", name: "V", active: true, card_mode: "visits", table_orders_on: false, table_calls_on: false }],
    venue_tables: [{ id: T, venue_id: V, label: "1", token: TOKEN, active: true }],
    menu_items: [{ id: ITEM, venue_id: V, category_id: id(21), name_en: "Tea", name_ar: null, price_fils: 1000, available: true, active: true, sort: 0 }],
    tabs: [], orders: [], order_items: [], table_requests: [],
  });
});

describe("ordering switch", () => {
  it("refuses an order sent while ordering is off, and writes nothing", async () => {
    expect((await orderPOST(json(cart), tok)).status).toBe(404);
    expect(orders()).toHaveLength(0);
    expect(h.state.tables.tabs).toHaveLength(0);
  });
  it("takes the order once the owner switches ordering on, at the menu's own price", async () => {
    venue().table_orders_on = true;
    expect((await orderPOST(json({ items: [{ id: ITEM, qty: 2, price_fils: 1 }] }), tok)).status).toBe(200);
    expect(orders()).toHaveLength(1);
    expect(h.state.tables.order_items[0]).toMatchObject({ price_fils: 1000, qty: 2 });
  });
  it("a list of tables keeps ordering to those tables, and the owner's switch still stops them all", async () => {
    venue().table_orders_on = true;
    vi.stubEnv("BRAND_ORDER_TABLES", "O-23");
    expect((await orderPOST(json(cart), tok)).status).toBe(404);
    expect(orders()).toHaveLength(0);
    h.state.tables.venue_tables[0].label = "O-23";
    expect((await orderPOST(json(cart), tok)).status).toBe(200);
    venue().table_orders_on = false;
    expect((await orderPOST(json(cart), tok)).status).toBe(404);
    expect(orders()).toHaveLength(1);
    vi.unstubAllEnvs();
  });
  it("calls are refused while both switches are off", async () => {
    expect((await requestPOST(json({ kind: "waiter" }), tok)).status).toBe(404);
    expect(h.state.tables.table_requests).toHaveLength(0);
  });
});

describe("caps counted in the database", () => {
  it("one table's code sends at most 40 rounds in ten minutes, whoever sends them", async () => {
    venue().table_orders_on = true;
    for (let i = 0; i < 40; i++) expect((await orderPOST(json(cart), tok)).status).toBe(200);
    expect((await orderPOST(json(cart), tok)).status).toBe(429);
    expect(orders()).toHaveLength(40);
  });
  it("one phone sends at most 15 rounds in ten minutes", async () => {
    venue().table_orders_on = true;
    let ok = 0, refused = 0;
    for (let i = 0; i < 20; i++) {
      // Spread over time so the per-minute smoothing in memory is not what stops it.
      vi.setSystemTime(Date.parse("2026-12-01T10:00:00Z") + i * 20_000);
      const s = (await orderPOST(json(cart, "203.0.113.9"), tok)).status;
      if (s === 200) ok++; else if (s === 429) refused++;
    }
    vi.useRealTimers();
    expect(ok).toBe(15);
    expect(refused).toBe(5);
  });
});
