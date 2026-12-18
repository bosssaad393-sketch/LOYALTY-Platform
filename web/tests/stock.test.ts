import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FakeState } from "./helpers/fakeDb";
import type { Staff } from "../src/lib/staffAuth";
import { isLow, isOut, moveDelta, qtyText, soldOutDishes, StockAction, usageOf } from "../src/lib/till/stock";

// Stock and recipes (0051): usage of a served round, moves, auto sold out, and tenant safety. Invented data.
describe("stock rules", () => {
  const recipes = [{ itemId: "shak", stockId: "egg", qty: 3 }, { itemId: "shak", stockId: "tom", qty: 100 }, { itemId: "omel", stockId: "egg", qty: 2 }];
  it("adds up what a round uses", () => {
    const use = usageOf([{ itemId: "shak", qty: 2 }, { itemId: "omel", qty: 1 }, { itemId: null, qty: 4 }, { itemId: "tea", qty: 3 }], recipes);
    expect(Object.fromEntries(use)).toEqual({ egg: 8, tom: 200 });
  });
  it("knows low, out, and each move's change", () => {
    expect(isLow({ onHand: 5, lowAt: 6, active: true })).toBe(true);
    expect(isLow({ onHand: 5, lowAt: null, active: true })).toBe(false);
    expect(isOut({ onHand: 0, active: true })).toBe(true);
    expect(isOut({ onHand: 0, active: false })).toBe(false);
    expect(moveDelta("receive", 30, 4)).toBe(30);
    expect(moveDelta("waste", 2.5, 4)).toBe(-2.5);
    expect(moveDelta("count", 10, 12.25)).toBe(-2.25);
  });
  it("sells out only dishes whose item ran out and is set to", () => {
    const items = [{ id: "egg", name: "Eggs", unit: "pcs" as const, onHand: 0, lowAt: 10, autoSoldOut: true, active: true }, { id: "tom", name: "Tomato", unit: "g" as const, onHand: -50, lowAt: null, autoSoldOut: false, active: true }];
    expect(soldOutDishes(items, recipes).sort()).toEqual(["omel", "shak"]);
    expect(soldOutDishes([{ ...items[0], onHand: 1 }, items[1]], recipes)).toEqual([]);
  });
  it("checks what staff send", () => {
    expect(StockAction.safeParse({ action: "receive", stockId: "eeeeeeee-eeee-4eee-8eee-000000000001", qty: 0 }).success).toBe(false);
    expect(StockAction.safeParse({ action: "item", name: "Eggs", unit: "dozen" }).success).toBe(false);
    expect(StockAction.safeParse({ action: "count", stockId: "eeeeeeee-eeee-4eee-8eee-000000000001", counted: 0 }).success).toBe(true);
    expect(qtyText(1250.5, "g")).toBe("1,250.5 g");
  });
});

const h = vi.hoisted(() => ({ state: undefined as unknown as FakeState, staff: null as Staff | null, pinStaff: null as Staff | null }));
vi.mock("server-only", () => ({}));
vi.mock("../src/lib/supabase", async () => {
  const { makeDb } = await import("./helpers/fakeDb");
  return { db: () => makeDb(h.state) };
});
vi.mock("../src/lib/staffAuth", () => ({ currentStaff: async () => h.staff }));
vi.mock("../src/lib/pin", () => ({ signInWithPin: async () => (h.pinStaff ? { ok: true, staff: h.pinStaff } : { ok: false, reason: "wrong" }) }));
vi.mock("next/headers", async () => (await import("./helpers/tablesUnlocked")).tablesUnlockedHeaders(() => h.staff?.id));

import { newState } from "./helpers/fakeDb";
import { GET, POST } from "../src/app/api/staff/stock/route";
import { actOnOrder } from "../src/lib/table/db";

const id = (n: number) => `eeeeeeee-eeee-4eee-8eee-${String(n).padStart(12, "0")}`;
const VA = id(1), VB = id(2), EGG = id(31), EGG_B = id(32), SHAK = id(41), OMEL = id(42), DISH_B = id(43), ORD = id(51), T1 = id(11), TAB = id(21);
const who = (n: number, role: Staff["role"], venueId = VA): Staff => ({ id: id(n), name: "S", role, venueId, venueSlug: "a", venueName: "A" });
const post = (body: unknown) => new Request("http://x/api/staff/stock", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

beforeEach(() => {
  h.staff = who(90, "staff");
  h.pinStaff = null;
  h.state = newState({
    venues: [{ id: VA, slug: "a", name: "A", active: true }, { id: VB, slug: "b", name: "B", active: true }],
    venue_tables: [{ id: T1, venue_id: VA, label: "1", token: "t1", active: true }],
    tabs: [{ id: TAB, venue_id: VA, table_id: T1, status: "open", opened_at: new Date().toISOString() }],
    menu_items: [
      { id: SHAK, venue_id: VA, name_en: "Shakshooka", available: true, active: true, sort: 1 },
      { id: OMEL, venue_id: VA, name_en: "Omelette", available: true, active: true, sort: 2 },
      { id: DISH_B, venue_id: VB, name_en: "Other", available: true, active: true, sort: 1 },
    ],
    stock_items: [
      { id: EGG, venue_id: VA, name: "Eggs", unit: "pcs", on_hand: 7, low_at: 6, auto_sold_out: true, active: true },
      { id: EGG_B, venue_id: VB, name: "Eggs", unit: "pcs", on_hand: 50, low_at: null, auto_sold_out: true, active: true },
    ],
    recipe_lines: [{ id: id(61), venue_id: VA, item_id: SHAK, stock_id: EGG, qty: 3 }, { id: id(62), venue_id: VA, item_id: OMEL, stock_id: EGG, qty: 2 }],
    stock_moves: [],
    orders: [{ id: ORD, venue_id: VA, table_id: T1, tab_id: TAB, status: "new", source: "staff", created_at: new Date().toISOString() }],
    order_items: [{ order_id: ORD, venue_id: VA, item_id: SHAK, name_en: "Shakshooka", price_fils: 2000, qty: 2 }],
    audit_log: [],
  });
});

const egg = () => h.state.tables.stock_items.find((s) => s.id === EGG)!;

describe("stock on the till", () => {
  it("takes a served round off stock once, then sells out the dishes when eggs run out", async () => {
    expect(await actOnOrder(VA, ORD, "serve", undefined, id(90))).toBe("ok");
    expect(egg().on_hand).toBe(1);
    expect(h.state.tables.stock_moves).toHaveLength(1);
    expect(h.state.tables.stock_moves[0]).toMatchObject({ kind: "sale", delta: -6, order_id: ORD });
    // A second serve of the same round is refused by the order's own state and changes no stock.
    expect(await actOnOrder(VA, ORD, "serve")).toBe("not_allowed");
    expect(egg().on_hand).toBe(1);
    // Two more eggs thrown away: out, so both egg dishes are sold out; the other venue's dish is untouched.
    expect((await POST(post({ action: "waste", stockId: EGG, qty: 1 }))).status).toBe(200);
    expect(h.state.tables.menu_items.filter((m) => m.available === false).map((m) => m.id).sort()).toEqual([SHAK, OMEL].sort());
    expect(h.state.tables.menu_items.find((m) => m.id === DISH_B)!.available).toBe(true);
  });
  it("works the same on a database without 0055's stock_move (the old two-step path)", async () => {
    h.state.failing.add("missing:stock_move");
    expect(await actOnOrder(VA, ORD, "serve", undefined, id(90))).toBe("ok");
    expect(egg().on_hand).toBe(1);
    expect(h.state.tables.stock_moves).toHaveLength(1);
    expect((await POST(post({ action: "receive", stockId: EGG, qty: 5 }))).status).toBe(200);
    expect(egg().on_hand).toBe(6);
    expect(h.state.tables.stock_moves).toHaveLength(2);
  });
  it("lets any staff receive, but counts, items and recipes need a manager", async () => {
    const r = await POST(post({ action: "receive", stockId: EGG, qty: 30, note: "Morning delivery" }));
    expect(r.status).toBe(200);
    expect(egg().on_hand).toBe(37);
    expect((await POST(post({ action: "count", stockId: EGG, counted: 35 }))).status).toBe(403);
    h.pinStaff = who(91, "manager");
    expect((await POST(post({ action: "count", stockId: EGG, counted: 35, pin: "1234" }))).status).toBe(200);
    expect(egg().on_hand).toBe(35);
    expect(h.state.tables.stock_moves.map((m) => [m.kind, m.delta])).toEqual([["receive", 30], ["count", -2]]);
    const items = await POST(post({ action: "item", name: "Milk", unit: "ml", lowAt: 2000, pin: "1234" }));
    expect(items.status).toBe(200);
    expect((await items.json()).items.map((i: { name: string }) => i.name)).toContain("Milk");
  });
  it("never touches another venue's stock or dishes", async () => {
    h.staff = who(95, "owner");
    expect((await POST(post({ action: "receive", stockId: EGG_B, qty: 5 }))).status).toBe(404);
    expect((await POST(post({ action: "recipe", itemId: DISH_B, lines: [{ stockId: EGG, qty: 1 }] }))).status).toBe(404);
    expect((await POST(post({ action: "recipe", itemId: SHAK, lines: [{ stockId: EGG_B, qty: 1 }] }))).status).toBe(404);
    const body = await (await GET()).json();
    expect(body.items.map((i: { id: string }) => i.id)).toEqual([EGG]);
    expect(h.state.tables.stock_items.find((s) => s.id === EGG_B)!.on_hand).toBe(50);
  });
  it("saves a recipe in place of the old one", async () => {
    h.staff = who(95, "owner");
    expect((await POST(post({ action: "recipe", itemId: SHAK, lines: [{ stockId: EGG, qty: 4 }] }))).status).toBe(200);
    expect(h.state.tables.recipe_lines.filter((r) => r.item_id === SHAK).map((r) => r.qty)).toEqual([4]);
  });
  it("answers 403 when the venue switched stock off, and serving still works", async () => {
    h.state.tables.venues[0].till_features = { stock: false };
    expect((await GET()).status).toBe(403);
    expect(await actOnOrder(VA, ORD, "serve")).toBe("ok");
    expect(egg().on_hand).toBe(7);
  });
});
