import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FakeState } from "./helpers/fakeDb";

// The venue hub (0056): the steps it took while the venue had no internet are applied once, in order, only on its own
// venue, and a switched-off key gets nothing. Invented data.
const h = vi.hoisted(() => ({ state: undefined as unknown as FakeState, refError: null as { code?: string; message: string } | null }));
vi.mock("server-only", () => ({}));
vi.mock("../src/lib/supabase", async () => {
  const { makeDb } = await import("./helpers/fakeDb");
  return {
    db: () => {
      const d = makeDb(h.state);
      // Only the read of the rounds' references fails, the way a short database fault would.
      const failed = { eq: () => failed, in: async () => ({ data: null, error: h.refError }) };
      return { ...d, from: (table: string) => { const q = d.from(table); return h.refError && table === "orders" ? { ...q, select: (c?: string) => (c === "id, client_ref" ? failed : q.select(c)) } : q; } };
    },
  };
});

import { newState } from "./helpers/fakeDb";
import { POST as sync } from "../src/app/api/hub/sync/route";
import { GET as board } from "../src/app/api/hub/board/route";

const id = (n: number) => `abababab-abab-4bab-8bab-${String(n).padStart(12, "0")}`;
const VA = id(1), VB = id(2), T1 = id(11), TB = id(12), DISH = id(41), OWNER = id(90), HUB = id(70);
const KEY = "hub_" + "k".repeat(43);
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const req = (body: unknown, key = KEY) => new Request("http://x/api/hub/sync", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${key}` }, body: JSON.stringify(body) });
const at = "2026-12-18T20:00:00+03:00";

beforeEach(() => {
  h.refError = null;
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
