import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FakeState } from "./helpers/fakeDb";
import type { Staff } from "../src/lib/staffAuth";
import { cleanStation, clockText, freshRounds, kitchenSections, kitchenView, roundNumbers, waitTone, type KitchenOrder } from "../src/lib/table/kitchen";

// The kitchen screen (/staff/kitchen): the pure rules, then the real route against the in-memory database. Invented data only.

const h = vi.hoisted(() => ({ state: undefined as unknown as FakeState, staff: null as Staff | null }));
vi.mock("server-only", () => ({}));
vi.mock("../src/lib/supabase", async () => {
  const { makeDb } = await import("./helpers/fakeDb");
  return { db: () => makeDb(h.state) };
});
vi.mock("../src/lib/staffAuth", () => ({ currentStaff: async () => h.staff }));
vi.mock("next/headers", async () => (await import("./helpers/tablesUnlocked")).tablesUnlockedHeaders(() => h.staff?.id));

import { newState } from "./helpers/fakeDb";
import { GET as kitchenGET, POST as kitchenPOST } from "../src/app/api/staff/kitchen/route";
import { GET as boardGET } from "../src/app/api/staff/board/route";

const NOW = "2026-12-12T10:00:00.000Z";
const ago = (min: number) => new Date(Date.parse(NOW) - min * 60_000).toISOString();
const line = (id: string, cat: string | null, name = id, done = false, qty = 1, note: string | null = null) => ({ id, name, qty, note, cat, done });
const order = (id: string, at: string, lines: KitchenOrder["lines"], over: Partial<KitchenOrder> = {}): KitchenOrder =>
  ({ id, table: "5", status: "new", source: "guest", at, acceptedAt: null, readyAt: null, no: 1, lines, ...over });
const CATS = ["grill", "drinks"];

describe("kitchen rules", () => {
  it("colours the wait: green, amber after 8 minutes, red after 15", () => {
    expect([0, 7, 8, 14, 15, 40].map(waitTone)).toEqual(["fresh", "fresh", "warn", "warn", "late", "late"]);
    expect(clockText(ago(12.5), NOW)).toBe("12:30");
    expect(clockText(NOW, ago(1))).toBe("0:00");
  });

  it("shows rounds oldest first, with only this station's dishes", () => {
    const v = kitchenView([
      order("b", ago(2), [line("b1", "grill"), line("b2", "drinks")]),
      order("a", ago(9), [line("a1", "drinks")]),
      order("c", ago(5), [line("c1", "grill")]),
    ], CATS, ["drinks"], NOW);
    expect(v.active.map((t) => t.id)).toEqual(["a", "b"]);
    expect(v.active[1].sections.map((s) => s.cat)).toEqual(["drinks"]);
    expect(v.active[1].open).toEqual(["b2"]);
  });

  it("a station whose part is made moves the round to Just done, while the rest is still cooking", () => {
    const v = kitchenView([order("b", ago(4), [line("b1", "grill"), line("b2", "drinks", "Tea", true)], { status: "accepted", acceptedAt: ago(3) })], CATS, ["drinks"], NOW);
    expect(v.active).toEqual([]);
    expect(v.done.map((t) => [t.id, t.mine])).toEqual([["b", ["b2"]]]);
    const all = kitchenView([order("b", ago(4), [line("b1", "grill"), line("b2", "drinks", "Tea", true)], { status: "accepted", acceptedAt: ago(3) })], CATS, [], NOW);
    expect(all.active[0].left).toBe(1);
  });

  it("ready rounds drop off Just done after 15 minutes", () => {
    const v = kitchenView([
      order("r1", ago(20), [line("x", "grill", "x", true)], { status: "ready", readyAt: ago(2) }),
      order("r2", ago(40), [line("y", "grill", "y", true)], { status: "ready", readyAt: ago(16) }),
    ], CATS, [], NOW);
    expect(v.done.map((t) => t.id)).toEqual(["r1"]);
  });

  it("adds up the same dish, keeps made and unmade halves apart, notes apart", () => {
    const s = kitchenSections([
      line("1", "grill", "Kebab"), line("2", "grill", "Kebab", false, 2), line("3", "grill", "Kebab", true),
      line("4", "grill", "Kebab", false, 1, "no onion"), line("5", "drinks", "Tea"), line("6", "gone", "Old"),
    ], CATS);
    expect(s.map((x) => x.cat)).toEqual(["grill", "drinks", null]);
    expect(s[0].dishes.map((d) => [d.ids, d.qty, d.note, d.done])).toEqual([
      [["1", "2"], 3, null, false], [["4"], 1, "no onion", false], [["3"], 1, null, true],
    ]);
  });

  it("numbers rounds per bill, cancelled ones not counted", () => {
    const n = roundNumbers([
      { id: "a", tab: "t1", at: ago(30), status: "served" },
      { id: "x", tab: "t1", at: ago(20), status: "cancelled" },
      { id: "b", tab: "t1", at: ago(10), status: "new" },
      { id: "c", tab: "t2", at: ago(5), status: "new" },
    ]);
    expect([n.get("a"), n.get("b"), n.get("c"), n.get("x")]).toEqual([1, 2, 1, undefined]);
  });

  it("remembers only sections the menu still has, and rings once per new round", () => {
    expect(cleanStation(["drinks", "gone", 3, "drinks"], CATS)).toEqual(["drinks"]);
    expect(cleanStation("junk", CATS)).toEqual([]);
    expect(freshRounds(new Set(["a"]), [{ id: "a" }, { id: "b" }])).toEqual(["b"]);
  });
});

// ---- The route
const id = (n: number) => `aaaaaaaa-aaaa-4aaa-8aaa-${String(n).padStart(12, "0")}`;
const VA = id(1), VB = id(2), TA = id(11), TB = id(12), CG = id(21), CD = id(22), IG = id(31), ID = id(32);
const OA = id(51), OB = id(52);
const LG = id(61), LD = id(62), LB = id(63);
const post = (body: unknown) => kitchenPOST(new Request("http://test.local/x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
const status = (o: string) => h.state.tables.orders.find((r) => r.id === o)!.status;

beforeEach(() => {
  vi.stubEnv("STAFF_SESSION_SECRET", "test-only-secret");
  h.staff = { id: id(99), name: "Cook", role: "staff", venueId: VA, venueSlug: "a", venueName: "A" };
  const now = new Date().toISOString();
  h.state = newState({
    venues: [{ id: VA, slug: "a", name: "A" }, { id: VB, slug: "b", name: "B" }],
    venue_tables: [{ id: TA, venue_id: VA, label: "5", active: true }, { id: TB, venue_id: VB, label: "9", active: true }],
    menu_categories: [{ id: CG, venue_id: VA, name_en: "Grill", name_ar: "مشاوي", sort: 0, active: true }, { id: CD, venue_id: VA, name_en: "Drinks", name_ar: null, sort: 1, active: true }],
    menu_items: [{ id: IG, venue_id: VA, category_id: CG, name_en: "Kebab", active: true }, { id: ID, venue_id: VA, category_id: CD, name_en: "Tea", active: true }],
    tabs: [{ id: id(41), venue_id: VA, table_id: TA, status: "open", opened_at: now }, { id: id(42), venue_id: VB, table_id: TB, status: "open", opened_at: now }],
    orders: [
      { id: OA, venue_id: VA, tab_id: id(41), table_id: TA, status: "new", source: "guest", created_at: now, accepted_at: null, ready_at: null },
      { id: OB, venue_id: VB, tab_id: id(42), table_id: TB, status: "new", source: "guest", created_at: now, accepted_at: null, ready_at: null },
    ],
    order_items: [
      { id: LG, venue_id: VA, order_id: OA, item_id: IG, name_en: "Kebab", name_ar: null, price_fils: 3000, qty: 2, note: "well done", done_at: null },
      { id: LD, venue_id: VA, order_id: OA, item_id: ID, name_en: "Tea", name_ar: null, price_fils: 500, qty: 1, note: null, done_at: null },
      { id: LB, venue_id: VB, order_id: OB, item_id: null, name_en: "B dish", name_ar: null, price_fils: 500, qty: 1, note: null, done_at: null },
    ],
    table_requests: [], payments: [], audit_log: [],
  });
});
afterEach(() => vi.unstubAllEnvs());

describe("kitchen route", () => {
  it("needs a sign-in, and shows only this venue's rounds with their sections", async () => {
    h.staff = null;
    expect((await kitchenGET()).status).toBe(401);
    h.staff = { id: id(99), name: "Cook", role: "staff", venueId: VA, venueSlug: "a", venueName: "A" };
    const d = await (await kitchenGET()).json();
    expect(d.marks).toBe(true);
    expect(d.orders.map((o: KitchenOrder) => o.id)).toEqual([OA]);
    expect(d.orders[0]).toMatchObject({ table: "5", no: 1, status: "new" });
    expect(d.orders[0].lines.map((l: { cat: string }) => l.cat)).toEqual([CG, CD]);
    expect(d.sections.map((s: { id: string }) => s.id)).toEqual([CG, CD]);
  });

  it("Start, tick each dish, the round turns ready for the waiters; an untick takes it back", async () => {
    expect((await post({ action: "start", orderId: OA })).status).toBe(200);
    expect(status(OA)).toBe("accepted");
    await post({ action: "mark", orderId: OA, lineIds: [LD], done: true });
    expect(status(OA)).toBe("accepted");
    expect(h.state.tables.order_items.find((l) => l.id === LD)!.done_by).toBe(id(99));
    await post({ action: "mark", orderId: OA, lineIds: [LG], done: true });
    expect(status(OA)).toBe("ready");
    const board = await (await boardGET()).json();
    expect(board.orders.find((o: { id: string }) => o.id === OA).status).toBe("ready");
    await post({ action: "mark", orderId: OA, lineIds: [LG], done: false });
    expect(status(OA)).toBe("accepted");
    expect(h.state.tables.orders.find((r) => r.id === OA)!.ready_at).toBeNull();
  });

  it("a tick on a new round starts it first", async () => {
    const d = await (await post({ action: "mark", orderId: OA, lineIds: [LG, LD], done: true })).json();
    expect(status(OA)).toBe("ready");
    expect(d.orders[0].status).toBe("ready");
  });

  it("cannot see or touch another venue's round, or tick another round's dish", async () => {
    expect((await post({ action: "mark", orderId: OB, lineIds: [LB], done: true })).status).toBe(404);
    expect((await post({ action: "start", orderId: OB })).status).toBe(404);
    expect(status(OB)).toBe("new");
    await post({ action: "mark", orderId: OA, lineIds: [LB], done: true });
    expect(h.state.tables.order_items.find((l) => l.id === LB)!.done_at).toBeNull();
  });

  it("refuses a malformed action", async () => {
    expect((await post({ action: "mark", orderId: OA, lineIds: [], done: true })).status).toBe(400);
    expect((await post({ action: "burn", orderId: OA })).status).toBe(400);
  });
});
