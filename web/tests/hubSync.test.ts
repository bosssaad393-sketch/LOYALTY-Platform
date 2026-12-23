import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FakeState } from "./helpers/fakeDb";

// The venue hub (0056): the steps it took while the venue had no internet are applied once, in order, only on its own
// venue, and a switched-off key gets nothing. Invented data.
const h = vi.hoisted(() => ({ state: undefined as unknown as FakeState, refError: null as { code?: string; message: string } | null, lineError: null as { code?: string; message: string } | null }));
vi.mock("server-only", () => ({}));
vi.mock("../src/lib/supabase", async () => {
  const { makeDb } = await import("./helpers/fakeDb");
  return {
    db: () => {
      const d = makeDb(h.state);
      // Only the read of the rounds' references fails, the way a short database fault would.
      const failed = { eq: () => failed, in: async () => ({ data: null, error: h.refError }) };
      return { ...d, from: (table: string) => { const q = d.from(table); if (h.lineError && table === "order_items") return { ...q, insert: async () => ({ data: null, error: h.lineError }) }; return h.refError && table === "orders" ? { ...q, select: (c?: string) => (c === "id, client_ref" ? failed : q.select(c)) } : q; } };
    },
  };
});

import { newState } from "./helpers/fakeDb";
import { POST as sync } from "../src/app/api/hub/sync/route";
import { GET as board } from "../src/app/api/hub/board/route";
import { placeOrder } from "../src/lib/table/db";

const id = (n: number) => `abababab-abab-4bab-8bab-${String(n).padStart(12, "0")}`;
const VA = id(1), VB = id(2), T1 = id(11), TB = id(12), DISH = id(41), OWNER = id(90), HUB = id(70);
const KEY = "hub_" + "k".repeat(43);
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const req = (body: unknown, key = KEY) => new Request("http://x/api/hub/sync", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${key}` }, body: JSON.stringify(body) });
const at = "2026-12-18T20:00:00+03:00";

beforeEach(() => {
  h.refError = null; h.lineError = null;
  h.state = newState({
    venues: [{ id: VA, slug: "a", name: "Cafe A", active: true }, { id: VB, slug: "b", name: "B", active: true }],
    venue_hubs: [{ id: HUB, venue_id: VA, name: "Office PC", token_hash: sha(KEY), created_by: OWNER, revoked_at: null }],
    staff_users: [{ id: OWNER, venue_id: VA, name: "Owner", role: "owner" }],
    venue_tables: [{ id: T1, venue_id: VA, label: "1", token: "t1", active: true }, { id: TB, venue_id: VB, label: "1", token: "tb", active: true }],
    menu_items: [{ id: DISH, venue_id: VA, category_id: null, name_en: "Tea", name_ar: null, price_fils: 600, available: true, active: true, sort: 1 }],
    menu_categories: [], tabs: [], orders: [], order_items: [], table_requests: [], payments: [], audit_log: [], away_orders: [], hub_applied: [],
  });
});

const round = (ref: string, tableId = T1) => ({ kind: "round", ref, at, tableId, items: [{ id: DISH, qty: 2 }] });

describe("hub sync", () => {
  it("places a round once, serves it by the hub's reference, then closes the bill", async () => {
    const one = await sync(req({ entries: [round("hub-round-0001"), round("hub-round-0001")] }));
    expect(one.status).toBe(200);
    expect(h.state.tables.orders).toHaveLength(1);
    expect(h.state.tables.orders[0]).toMatchObject({ client_ref: "hub-round-0001", created_by: OWNER, source: "staff" });
    const r = await sync(req({ entries: [
      { kind: "serve", ref: "hub-serve-0001", at, orderRef: "hub-round-0001" },
      { kind: "close", ref: "hub-close-0001", at, tableId: T1, method: "cash", tenderedFils: 2000, totalFils: 1200 },
    ] }));
    const body = await r.json();
    expect(body.results.map((x: { result: string }) => x.result)).toEqual(["served", "closed"]);
    expect(h.state.tables.tabs[0].status).toBe("paid");
    // Sent again (the hub never heard the answer): nothing happens twice.
    const again = await (await sync(req({ entries: [{ kind: "close", ref: "hub-close-0001", at, tableId: T1, method: "cash", totalFils: 1200 }] }))).json();
    expect(again.results[0].result).toBe("closed");
    expect(h.state.tables.hub_applied).toHaveLength(4 - 1);
  });

  it("one order whichever comes first: the hub's copy of a handheld's round, or the handheld itself", async () => {
    const cart = { items: [{ id: DISH, qty: 2 }] }, by = { source: "staff", staffId: OWNER } as const, table = { id: T1, venueId: VA };
    await sync(req({ entries: [round("dp-round-0001")] }));
    expect(await placeOrder(table, cart, by, "dp-round-0001")).toMatchObject({ ok: true });
    await placeOrder(table, cart, by, "dp-round-0002");
    const r = await (await sync(req({ entries: [round("dp-round-0002"), { kind: "close", ref: "hub-close-0009", at, tableId: T1, method: "cash", totalFils: 2400 }] }))).json();
    expect(r.results[1].result).toBe("closed");
    expect(h.state.tables.orders).toHaveLength(2);
  });

  it("hold and fire: a retry after a cut in the middle makes neither half twice", async () => {
    const out = await placeOrder({ id: T1, venueId: VA }, { items: [{ id: DISH, qty: 1 }, { id: DISH, qty: 3, hold: true }] }, { source: "staff", staffId: OWNER }, "till-hold-0001");
    const [first, last] = h.state.tables.orders;
    expect(first).toMatchObject({ held: true });
    expect(first.client_ref).toBe("h-till-hold-0001");
    expect(last.client_ref).toBe("till-hold-0001");
    expect(out).toEqual({ ok: true, orderId: last.id });
    // Cut off after the held half: the second half is gone, and the till sends the round again.
    const held = h.state.tables.order_items.filter((l) => l.order_id === first.id);
    expect(held).toHaveLength(1);
  });

  describe("a table that turned over while the internet was down", () => {
    const C1 = "cccccccc-0000-4000-8000-000000000001", table = { id: T1, venueId: VA }, by = { source: "staff", staffId: OWNER } as const;
    const cart = (qty: number) => ({ items: [{ id: DISH, qty }] });
    const close = (more = {}) => ({ kind: "close", ref: C1, at, tableId: T1, method: "cash", totalFils: 1200, seenAt: new Date(Date.now() - 1000).toISOString(), refs: [], ...more });
    const bills = () => h.state.tables.tabs.map((t) => [t.status, h.state.tables.orders.filter((o) => o.tab_id === t.id).map((o) => [o.client_ref, o.status])]);
    const oldBill = async () => { await placeOrder(table, cart(2), by, "old-round-1"); h.state.tables.orders[0].created_at = "2026-12-18T10:00:00Z"; };

    it("the next guests' round reached the cloud first: it stays open and unpaid, and the paid bill takes only its own money", async () => {
      await oldBill();
      await placeOrder(table, cart(5), by, "dp-next-0001");
      const r = await (await sync(req({ entries: [close(), round("dp-next-0001")] }))).json();
      expect(r.results.map((x: { result: string }) => x.result.split(" ")[0])).toEqual(["closed", "placed"]);
      expect(bills()).toEqual([["paid", [["old-round-1", "served"]]], ["open", [["dp-next-0001", "new"]]]]);
      expect(JSON.stringify(h.state.tables.till_payments ?? h.state.tables.payments)).toContain("1200");
      expect(JSON.stringify(h.state.tables.till_payments ?? h.state.tables.payments)).not.toContain("4200");
      // The hub never heard the answer and the step was not written down: sent again, the next guests' bill is not touched.
      h.state.tables.hub_applied = [];
      expect((await (await sync(req({ entries: [close()] }))).json()).results[0].result).toBe("closed");
      expect(bills()[1][0]).toBe("open");
    });
    it("rounds that were on the paid bill are paid: taken offline, held for later, or seen by id", async () => {
      await oldBill();
      await sync(req({ entries: [{ ...round("dp-same-0001"), items: [{ id: DISH, qty: 1 }, { id: DISH, qty: 1, hold: true }] }] }));
      const other = await placeOrder(table, cart(1), by);
      const r = await (await sync(req({ entries: [close({ totalFils: 3000, refs: ["dp-same-0001", "h-dp-same-0001"], orderIds: [other.ok ? other.orderId : ""] })] }))).json();
      expect(r.results[0].result).toBe("closed");
      expect(h.state.tables.tabs).toHaveLength(1);
    });
    it("a cut in the middle is finished the next time: the money once, the next bill open", async () => {
      await oldBill();
      await placeOrder(table, cart(5), by, "dp-next-0002");
      // As it is left when the money was taken and the next bill not opened yet.
      h.state.tables.tabs[0].status = "paid"; h.state.tables.tabs[0].closed_at = at;
      h.state.tables.tabs.push({ id: C1, venue_id: VA, table_id: T1, status: "paid", closed_at: null });
      h.state.tables.orders[1].tab_id = C1;
      expect((await (await sync(req({ entries: [close()] }))).json()).results[0].result).toBe("closed");
      expect(bills().map((b) => b[0])).toEqual(["paid", "open"]);
    });
    it("two copies of the step at once: the second one changes nothing and is sent again", async () => {
      await oldBill();
      await placeOrder(table, cart(5), by, "dp-next-0004");
      // As the first copy has it half way: the next guests' round set aside, the old bill in hand.
      h.state.tables.tabs[0].money_lock_at = new Date().toISOString();
      h.state.tables.tabs.push({ id: C1, venue_id: VA, table_id: T1, status: "paid", closed_at: null });
      h.state.tables.orders[1].tab_id = C1;
      expect((await sync(req({ entries: [close()] }))).status).toBe(500);
      expect(h.state.tables.orders[1].tab_id).toBe(C1);
      expect(h.state.tables.hub_applied).toEqual([]);
      h.state.tables.tabs[0].money_lock_at = null;
      expect((await (await sync(req({ entries: [close()] }))).json()).results[0].result).toBe("closed");
      expect(bills().map((b) => b[0])).toEqual(["paid", "open"]);
    });
    it("a pick-up order's payment that was cut off is finished too", async () => {
      await oldBill();
      h.state.tables.venue_tables[0].active = false;
      h.state.tables.away_orders.push({ venue_id: VA, table_id: T1 });
      h.state.tables.tabs.push({ id: C1, venue_id: VA, table_id: T1, status: "paid", closed_at: null });
      expect((await (await sync(req({ entries: [close()] }))).json()).results[0].result).toBe("closed");
      expect(h.state.tables.tabs[0].status).toBe("paid");
    });
    it("only the next guests' bill is there (the old one was closed elsewhere): it is not paid by mistake", async () => {
      await placeOrder(table, cart(5), by, "dp-next-0003");
      expect((await (await sync(req({ entries: [close()] }))).json()).results[0].result).toMatch(/^refused: no open bill/);
      expect(bills()).toEqual([["open", [["dp-next-0003", "new"]]]]);
    });
  });

  it("food already made and paid offline is on the books even if the dish was marked sold out since", async () => {
    h.state.tables.menu_items[0].available = false;
    const r = await (await sync(req({ entries: [round("made-0001"), { kind: "close", ref: "made-close-1", at, tableId: T1, method: "cash", totalFils: 1200 }] }))).json();
    expect(r.results.map((x: { result: string }) => x.result.split(" ")[0])).toEqual(["placed", "closed"]);
    // Ordered now, with the internet on, it is refused as before.
    expect(await placeOrder({ id: T1, venueId: VA }, { items: [{ id: DISH, qty: 1 }] }, { source: "staff", staffId: OWNER })).toMatchObject({ ok: false });
  });
  it("an extra taken more than 20 times in one round is written in rows the database takes, at the same total", async () => {
    h.state.tables.menu_items[0].choices = [{ en: "Karak", ar: null, fils: 500, extra: true, max: 2, cat: id(50) }];
    await placeOrder({ id: T1, venueId: VA }, { items: [{ id: DISH, qty: 11, opts: [0, 0] }] }, { source: "staff", staffId: OWNER });
    expect(h.state.tables.order_items.map((l) => [l.qty, l.price_fils])).toEqual([[11, 600], [20, 500], [2, 500]]);
  });
  it("a round the database will never take is refused once and holds nothing up; a short fault is tried again", async () => {
    h.lineError = { code: "23514", message: "violates check constraint" };
    const r = await (await sync(req({ entries: [round("bad-round-01"), { kind: "serve", ref: "bad-serve-01", at, orderRef: "bad-round-01" }] }))).json();
    expect(r.results.map((x: { result: string }) => x.result)).toEqual(["refused: the database could not take this round", expect.stringMatching(/^refused/)]);
    h.lineError = { code: "57014", message: "timeout" };
    expect((await sync(req({ entries: [round("late-round-1")] }))).status).toBe(500);
    h.lineError = null;
    expect((await (await sync(req({ entries: [round("late-round-1")] }))).json()).results[0].result).toMatch(/^placed/);
  });

  it("closes a bill whose rounds were never marked served, and flags a total that differs", async () => {
    await sync(req({ entries: [round("hub-round-0002")] }));
    const r = await (await sync(req({ entries: [{ kind: "close", ref: "hub-close-0002", at, tableId: T1, method: "card", totalFils: 1000 }] }))).json();
    expect(r.results[0].result).toMatch(/^closed; venue bill 1000 fils, cloud bill 1200 fils/);
    expect(h.state.tables.orders[0].status).toBe("served");
  });

  it("places and closes a pick-up order's round, and refuses one whose bill is already paid", async () => {
    const AWAY = id(13);
    h.state.tables.venue_tables.push({ id: AWAY, venue_id: VA, label: "P-1", token: "aw", active: false, kind: "away" });
    h.state.tables.away_orders.push({ venue_id: VA, table_id: AWAY, channel: "pickup", no: 1 });
    const r = await (await sync(req({ entries: [round("hub-away-0001", AWAY), { kind: "close", ref: "hub-away-0002", at, tableId: AWAY, method: "cash", totalFils: 1200 }, round("hub-away-0003", AWAY)] }))).json();
    expect(r.results.map((x: { result: string }) => x.result.split(" ")[0])).toEqual(["placed", "closed", "refused:"]);
    expect(h.state.tables.orders).toHaveLength(1);
  });

  it("never reaches another venue's table, and refuses a wrong or switched-off key", async () => {
    const r = await (await sync(req({ entries: [round("hub-round-0003", TB)] }))).json();
    expect(r.results[0].result).toMatch(/^refused: table not found/);
    expect(h.state.tables.orders).toHaveLength(0);
    expect((await sync(req({ entries: [round("hub-round-0004")] }, "hub_" + "x".repeat(43)))).status).toBe(401);
    h.state.tables.venue_hubs[0].revoked_at = "2026-12-18T00:00:00Z";
    expect((await sync(req({ entries: [round("hub-round-0005")] }))).status).toBe(401);
    expect((await board(new Request("http://x/api/hub/board", { headers: { authorization: `Bearer ${KEY}` } }))).status).toBe(401);
  });

  it("gives the hub its board copy", async () => {
    const r = await board(new Request("http://x/api/hub/board", { headers: { authorization: `Bearer ${KEY}` } }));
    expect(r.status).toBe(200);
    const b = await r.json();
    expect(b).toMatchObject({ hub: { id: HUB, name: "Office PC" }, venue: "Cafe A" });
    expect(b.board.tables.map((t: { id: string }) => t.id)).toEqual([T1]);
  });

  describe("who prints a round", () => {
    const ask = (query = "") => board(new Request(`http://x/api/hub/board${query}`, { headers: { authorization: `Bearer ${KEY}` } }));
    beforeEach(() => {
      const tab = id(50);
      h.state.tables.tabs = [{ id: tab, venue_id: VA, table_id: T1, status: "open", opened_at: at }];
      h.state.tables.orders = [
        { status: "new", client_ref: "dp-handheld-01" }, { status: "accepted", client_ref: "dp-handheld-02" },
        { status: "new", client_ref: null, held: true }, { status: "new", client_ref: "till-round-001" }, { status: "new", client_ref: null },
      ].map((o, n) => ({ id: id(60 + n), venue_id: VA, tab_id: tab, table_id: T1, source: "staff", created_at: `2026-12-18T17:0${n}:00Z`, accepted_at: null, ready_at: null, ...o }));
    });

    it("gives a printing program only the rounds it should print, in both answers", async () => {
      const want = [["dp-handheld-01", "printed"], ["dp-handheld-02", "accepted"], [null, "held"], ["till-round-001", "new"], [null, "new"]];
      for (const query of ["", "?only=kitchen"]) {
        const b = await (await ask(query)).json();
        expect(b.kitchen.orders.map((o: { ref: string | null; status: string }) => [o.ref, o.status])).toEqual(want);
      }
    });

    it("gives no answer when the references cannot be read, unless the database never had them", async () => {
      h.refError = { message: "connection reset" };
      expect((await ask()).status).toBe(503);
      expect((await ask("?only=kitchen")).status).toBe(503);
      h.refError = { code: "42703", message: "column orders.client_ref does not exist" };
      expect((await ask()).status).toBe(200);
    });
  });
});
