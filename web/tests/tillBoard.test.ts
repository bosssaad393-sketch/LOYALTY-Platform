import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FakeState } from "./helpers/fakeDb";
import type { Staff } from "../src/lib/staffAuth";

// GET /api/staff/board as the till screen reads it: every table (free ones too) and the rounds already served on open tabs,
// added next to the board's own fields without changing them. Real route handler against the in-memory database. Invented data.

const h = vi.hoisted(() => ({ state: undefined as unknown as FakeState, staff: null as Staff | null }));

vi.mock("server-only", () => ({}));
vi.mock("../src/lib/supabase", async () => {
  const { makeDb } = await import("./helpers/fakeDb");
  return { db: () => makeDb(h.state) };
});
vi.mock("../src/lib/staffAuth", () => ({ currentStaff: async () => h.staff }));
// These screens need the tables PIN too (boardLock.ts); here it has been typed.
vi.mock("next/headers", async () => (await import("./helpers/tablesUnlocked")).tablesUnlockedHeaders(() => h.staff?.id));

import { newState } from "./helpers/fakeDb";
import { GET as boardGET } from "../src/app/api/staff/board/route";

const id = (n: number) => `bbbbbbbb-bbbb-4bbb-8bbb-${String(n).padStart(12, "0")}`;
const VA = id(1), VB = id(2);
const T1 = id(11), TO1 = id(12), T2 = id(13), TB = id(14);
const TAB1 = id(21), TABB = id(22);
const SERVED = id(31), FRESH = id(32), CANCELLED = id(33), SERVED_B = id(34);
const AT = "2026-12-01T17:00:00Z";
const staffOf = (venueId: string): Staff => ({ id: "s", name: "S", role: "staff", venueId, venueSlug: "a", venueName: "A" });
const line = (n: number, order: string, venue: string, name: string, qty: number) => ({ id: id(n), venue_id: venue, order_id: order, name_en: name, name_ar: null, price_fils: 1500, qty, note: null, created_at: AT });

beforeEach(() => {
  h.staff = staffOf(VA);
  h.state = newState({
    venues: [{ id: VA, slug: "a", name: "A", active: true }, { id: VB, slug: "b", name: "B", active: true }],
    venue_tables: [
      { id: T1, venue_id: VA, label: "1", token: "tok-a-1", active: true },
      { id: TO1, venue_id: VA, label: "O-1", token: "tok-a-o1", active: true },
      { id: T2, venue_id: VA, label: "2", token: "tok-a-2", active: true },
      { id: TB, venue_id: VB, label: "9", token: "tok-b-9", active: true },
    ],
    menu_categories: [],
    menu_items: [],
    tabs: [
      { id: TAB1, venue_id: VA, table_id: T1, status: "open", opened_at: AT },
      { id: TABB, venue_id: VB, table_id: TB, status: "open", opened_at: AT },
    ],
    orders: [
      { id: SERVED, venue_id: VA, tab_id: TAB1, table_id: T1, status: "served", source: "guest", created_at: AT },
      { id: FRESH, venue_id: VA, tab_id: TAB1, table_id: T1, status: "new", source: "guest", created_at: AT },
      { id: CANCELLED, venue_id: VA, tab_id: TAB1, table_id: T1, status: "cancelled", source: "guest", created_at: AT },
      { id: SERVED_B, venue_id: VB, tab_id: TABB, table_id: TB, status: "served", source: "guest", created_at: AT },
    ],
    order_items: [line(41, SERVED, VA, "Karak", 2), line(42, FRESH, VA, "Mint tea", 1), line(43, CANCELLED, VA, "Water", 1), line(44, SERVED_B, VB, "B secret", 1)],
    table_requests: [],
    payments: [],
    audit_log: [],
  });
});

describe("board data for the till", () => {
  it("lists every table of the venue, free ones included, and no other venue's", async () => {
    const b = await (await boardGET()).json();
    expect(b.tables.map((t: { label: string }) => t.label).sort()).toEqual(["1", "2", "O-1"]);
  });
  it("adds the served rounds of open tabs, with their dishes, and leaves the board's live rounds as they were", async () => {
    const b = await (await boardGET()).json();
    expect(b.served).toEqual([{ id: SERVED, table: "1", at: AT, lines: [{ name: "Karak", nameAr: null, qty: 2, note: null }] }]);
    expect(b.orders.map((o: { id: string }) => o.id)).toEqual([FRESH]);
    expect(JSON.stringify(b)).not.toContain("B secret");
  });
});
