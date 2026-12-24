import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

// The Orbyn showcase (lib/showcase.ts): the money adds up, no screen says "sample", and the room moves by itself.
type Row = Record<string, unknown>;
type Store = Record<string, Row[]>;
const NOW = Date.parse("2026-12-24T18:10:00.000Z"); // 21:10 in Bahrain
const sum = (rows: Row[], key: string) => rows.reduce((n, r) => n + Number(r[key] ?? 0), 0);

let store: Store;
let show: typeof import("@/lib/showcase");
beforeAll(async () => {
  Object.assign(process.env, { ORBYN_DEMO: "1", SAMPLE_MENU: "orbyn", SAMPLE_CARD_MODE: "visits", BRAND_DEFAULT_VENUE: "orbyn", BRAND_NAME: "Orbyn", SAMPLE_BRANCHES: "Seef,Riffa", SAMPLE_PARTNER: "Orbyn Coffee" });
  vi.useFakeTimers({ now: NOW });
  await import("@/lib/fakeDb");
  show = await import("@/lib/showcase");
  store = (globalThis as unknown as { __fakeDb: Store }).__fakeDb;
});

describe("the showcase", () => {
  it("never says it is a sample, and names no real restaurant or person", () => {
    const text = JSON.stringify(store);
    expect(text.match(/sample|demo|roshin|روشن|sanad|zallaq|asmak|noura|نورة|hajar|هاجر|waleed|وليد|calabos|saad\b/gi)).toBeNull();
  });

  it("has two months of paid bills whose money adds up", () => {
    const paid = store.tabs.filter((t) => t.status === "paid");
    expect(paid.length).toBeGreaterThan(2000);
    expect(sum(store.till_payments, "amount_fils")).toBe(sum(paid, "total_fils"));
    expect(new Set(paid.map((t) => t.receipt_no)).size).toBe(paid.length);
    expect(paid.every((t) => Date.parse(String(t.closed_at)) <= NOW)).toBe(true);
    // Counted cash is never far from what the shift took.
    for (const sh of store.shifts.filter((x) => x.closed_at)) {
      const cash = store.till_payments.filter((p) => p.shift_id === sh.id && p.method === "cash");
      const out = store.cash_moves.filter((m) => m.shift_id === sh.id);
      expect(Math.abs(50_000 + sum(cash, "amount_fils") + sum(cash, "tip_fils") - sum(out, "amount_fils") - Number(sh.counted_cash_fils))).toBeLessThanOrEqual(1000);
    }
  });

  it("starts with nine tables open, one shift open and nobody at the visitors' tables", () => {
    const open = store.tabs.filter((t) => t.status === "open");
    expect(open.length).toBe(9);
    expect(new Set(open.map((t) => t.table_id)).size).toBe(9);
    expect(store.shifts.filter((x) => !x.closed_at).length).toBe(1);
    expect([1, 2, 3].map(() => show.freeTable(store).label)).toEqual(["1", "2", "3"]);
  });

  it("counts a guest's visits as the bills on their card", () => {
    for (const c of store.cards) expect(store.ledger.filter((l) => l.card_id === c.id).length).toBe(c.visits);
    expect(store.receipts.length).toBeGreaterThan(200);
  });

  it("keeps the room moving for four hours, and clears what people leave behind", () => {
    const before = store.tabs.filter((t) => t.status === "paid").length;
    const table = store.venue_tables.find((t) => t.label === "4")!;
    store.tabs.push({ id: "left", venue_id: show.VENUE, table_id: table.id, status: "open", opened_at: new Date(NOW).toISOString(), card_id: null });
    store.orders.push({ id: "left-1", venue_id: show.VENUE, tab_id: "left", table_id: table.id, status: "new", source: "guest", created_at: new Date(NOW).toISOString() });
    store.order_items.push({ id: "left-1-1", venue_id: show.VENUE, order_id: "left-1", item_id: null, name_en: "Karak", price_fils: 600, qty: 2, note: null, created_at: new Date(NOW).toISOString() });
    let least = 99, most = 0, oldest = 0;
    for (let t = NOW; t < NOW + 4 * 3_600_000; t += 15_000) {
      vi.setSystemTime(t);
      show.tick(store, t);
      const open = store.tabs.filter((x) => x.status === "open");
      least = Math.min(least, open.length); most = Math.max(most, open.length);
      for (const o of store.orders.slice(-60)) if (o.status === "new" || o.status === "accepted" || o.status === "ready") oldest = Math.max(oldest, t - Date.parse(String(o.created_at)));
    }
    expect(least).toBeGreaterThanOrEqual(4);
    expect(most).toBeLessThanOrEqual(11);
    expect(oldest).toBeLessThan(25 * 60_000);
    expect(store.tabs.filter((t) => t.status === "paid").length - before).toBeGreaterThan(25);
    const left = store.tabs.find((t) => t.id === "left")!;
    expect([left.status, left.total_fils]).toEqual(["paid", 1200]);
    expect(sum(store.till_payments, "amount_fils")).toBe(sum(store.tabs.filter((t) => t.status === "paid"), "total_fils"));
  });

  it("does not let one visitor lock the others out", async () => {
    const { fakeDb } = await import("@/lib/fakeDb");
    const owner = store.staff_users.find((s) => s.role === "owner")!, pin = owner.pin_lookup;
    await fakeDb().from("staff_users").update({ pin_lookup: "x", active: false, name: "Changed" }).eq("id", owner.id);
    expect([owner.pin_lookup, owner.active, owner.name]).toEqual([pin, true, "Changed"]);
    await fakeDb().from("staff_users").delete().eq("id", owner.id);
    expect(store.staff_users.includes(owner)).toBe(true);
  });

  it("puts a visitor's changes to the set-up back after 20 quiet minutes, and never keeps a phone or email", async () => {
    const { fakeDb } = await import("@/lib/fakeDb");
    const at = Date.now(), dish = store.menu_items[0], was = { ...dish }, dishes = store.menu_items.length;
    await fakeDb().from("menu_items").update({ price_fils: 1 }).eq("id", dish.id);
    await fakeDb().from("menu_items").insert({ venue_id: show.VENUE, name_en: "Try-out" });
    show.tick(store, at + 10 * 60_000);
    expect([dish.price_fils, store.menu_items.length]).toEqual([1, dishes + 1]);
    show.tick(store, at + 21 * 60_000);
    expect([dish, store.menu_items.length]).toEqual([was, dishes]);
    expect(show.withoutContacts({ full_name: "Maryam", phone: "+97336123456", email: "m@example.com" })).toEqual({ full_name: "Maryam", phone: expect.stringMatching(/^\+9733000\d{4}$/), email: null });
  });

  it("does not pause PIN sign-in for every viewer when one of them types wrong PINs", async () => {
    const { signInWithPin } = await import("@/lib/pin");
    for (let i = 0; i < 6; i++) expect(await signInWithPin("000001", "1.1.1.1", "orbyn")).toEqual({ ok: false, reason: "wrong" });
    expect((await signInWithPin("482615", "1.1.1.1", "orbyn")).ok).toBe(true);
  });
});
