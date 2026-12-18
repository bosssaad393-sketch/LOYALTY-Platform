import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FakeState } from "./helpers/fakeDb";

// The kitchen ticket's data: one round, only the station's dishes, never another venue's round. Invented data.
const h = vi.hoisted(() => ({ state: undefined as unknown as FakeState }));
vi.mock("server-only", () => ({}));
vi.mock("../src/lib/supabase", async () => {
  const { makeDb } = await import("./helpers/fakeDb");
  return { db: () => makeDb(h.state) };
});

import { newState } from "./helpers/fakeDb";
import { kitchenTicket } from "../src/lib/table/ticketDb";

const id = (n: number) => `eeeeeeee-eeee-4eee-8eee-${String(n).padStart(12, "0")}`;
const VA = id(1), VB = id(2), T1 = id(11), TAB = id(21), O1 = id(31), O2 = id(32), GRILL = id(41), DRINK = id(42), KEBAB = id(51), TEA = id(52);

beforeEach(() => {
  h.state = newState({
    venue_tables: [{ id: T1, venue_id: VA, label: "7" }],
    orders: [
      { id: O1, venue_id: VA, table_id: T1, tab_id: TAB, source: "staff", created_at: "2026-12-13T17:00:00Z" },
      { id: O2, venue_id: VA, table_id: T1, tab_id: TAB, source: "guest", created_at: "2026-12-13T17:20:00Z" },
    ],
    order_items: [
      { order_id: O2, venue_id: VA, item_id: KEBAB, name_en: "Kebab", name_ar: "كباب", qty: 2, note: "No onion" },
      { order_id: O2, venue_id: VA, item_id: TEA, name_en: "Tea", name_ar: null, qty: 3, note: null },
    ],
    menu_items: [{ id: KEBAB, venue_id: VA, category_id: GRILL }, { id: TEA, venue_id: VA, category_id: DRINK }],
  });
});

describe("kitchen ticket", () => {
  it("prints the round with its table, number and notes", async () => {
    const tk = await kitchenTicket(VA, O2);
    expect(tk).toMatchObject({ table: "7", round: 2, source: "guest" });
    expect(tk!.lines.map((l) => `${l.qty} ${l.name} ${l.note ?? ""}`.trim())).toEqual(["2 Kebab No onion", "3 Tea"]);
  });
  it("prints only the station's dishes", async () => {
    expect((await kitchenTicket(VA, O2, [DRINK]))!.lines.map((l) => l.name)).toEqual(["Tea"]);
    expect((await kitchenTicket(VA, O2, [id(99)]))!.lines).toEqual([]);
  });
  it("never prints another venue's round", async () => {
    expect(await kitchenTicket(VB, O2)).toBeNull();
  });
});
