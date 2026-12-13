import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FakeState } from "./helpers/fakeDb";
import type { Staff } from "../src/lib/staffAuth";
import { bahrainDay, clashOn, dayRange, dayTotals, isLate, ReserveAction, shiftDay, tableHolds, type Reservation } from "../src/lib/table/reservations";

// Reservations on the till (0050): the diary, held tables, seating, and tenant safety. Invented data.
const at = (iso: string) => Date.parse(iso);
const r = (p: Partial<Reservation>): Reservation => ({ id: "x", name: "N", phone: "+97333000000", party: 2, at: "2026-12-13T17:00:00Z", note: null, status: "confirmed", tableId: null, seatedAt: null, source: "staff", member: false, ...p });

describe("reservation rules", () => {
  it("knows the Bahrain day and its range", () => {
    expect(bahrainDay("2026-12-13T22:30:00Z")).toBe("2026-12-14");
    expect(dayRange("2026-12-14")).toEqual({ from: "2026-12-13T21:00:00.000Z", to: "2026-12-14T21:00:00.000Z" });
    expect(dayRange("2026-02-31")).toBeNull();
    expect(shiftDay("2026-12-31", 1)).toBe("2027-01-01");
    expect(shiftDay("2026-12-01", -1)).toBe("2026-11-30");
  });
  it("holds a table from three hours before to 45 minutes after, the soonest booking first", () => {
    const list = [r({ id: "b", tableId: "t1", at: "2026-12-13T18:00:00Z" }), r({ id: "a", tableId: "t1", at: "2026-12-13T17:00:00Z" }), r({ id: "c", tableId: "t2", at: "2026-12-13T21:00:00Z" }), r({ id: "d", tableId: "t3", status: "seated" })];
    const holds = tableHolds(list, at("2026-12-13T16:00:00Z"));
    expect(holds.get("t1")?.id).toBe("a");
    expect(holds.has("t2")).toBe(false); // five hours away
    expect(holds.has("t3")).toBe(false); // already seated
    expect(tableHolds(list, at("2026-12-13T17:50:00Z")).get("t1")?.id).toBe("b"); // a is 50 min past: let go
  });
  it("marks a confirmed booking late after 15 minutes", () => {
    expect(isLate(r({}), at("2026-12-13T17:10:00Z"))).toBe(false);
    expect(isLate(r({}), at("2026-12-13T17:20:00Z"))).toBe(true);
    expect(isLate(r({ status: "pending" }), at("2026-12-13T17:20:00Z"))).toBe(false);
  });
  it("finds a clash on the same table within two hours", () => {
    const list = [r({ id: "a", tableId: "t1" }), r({ id: "z", tableId: "t1", status: "cancelled", at: "2026-12-13T18:00:00Z" })];
    expect(clashOn(list, "t1", "2026-12-13T18:30:00Z")?.id).toBe("a");
    expect(clashOn(list, "t1", "2026-12-13T19:00:00Z")).toBeNull();
    expect(clashOn(list, "t1", "2026-12-13T17:00:00Z", "a")).toBeNull();
    expect(clashOn(list, "t2", "2026-12-13T17:00:00Z")).toBeNull();
  });
  it("counts the day without cancelled or declined bookings", () => {
    expect(dayTotals([r({ party: 4 }), r({ party: 2, status: "seated" }), r({ party: 9, status: "cancelled" }), r({ party: 3, status: "pending" })])).toEqual({ bookings: 3, guests: 9, seated: 1 });
  });
  it("checks what staff send", () => {
    expect(ReserveAction.safeParse({ action: "create", name: "Ali", phone: "+973 3300 0000", party: 4, date: "2026-12-13", time: "20:00" }).success).toBe(true);
    expect(ReserveAction.safeParse({ action: "create", name: "Ali", phone: "12", party: 4, date: "2026-12-13", time: "20:00" }).success).toBe(false);
    expect(ReserveAction.safeParse({ action: "create", name: "Ali", phone: "+97333000000", party: 31, date: "2026-12-13", time: "20:00" }).success).toBe(false);
    expect(ReserveAction.safeParse({ action: "drop", id: "eeeeeeee-eeee-4eee-8eee-000000000001" }).success).toBe(false);
  });
});

const h = vi.hoisted(() => ({ state: undefined as unknown as FakeState, staff: null as Staff | null }));
vi.mock("server-only", () => ({}));
vi.mock("../src/lib/supabase", async () => {
  const { makeDb } = await import("./helpers/fakeDb");
  return { db: () => makeDb(h.state) };
});
vi.mock("../src/lib/staffAuth", () => ({ currentStaff: async () => h.staff }));
vi.mock("next/headers", async () => (await import("./helpers/tablesUnlocked")).tablesUnlockedHeaders(() => h.staff?.id));

import { newState } from "./helpers/fakeDb";
import { GET, POST } from "../src/app/api/staff/board/reservations/route";

const id = (n: number) => `eeeeeeee-eeee-4eee-8eee-${String(n).padStart(12, "0")}`;
const VA = id(1), VB = id(2), T1 = id(11), T2 = id(13), TB = id(12), TAB = id(21), BK = id(31), BKB = id(32);
const who = (n: number, venueId = VA): Staff => ({ id: id(n), name: "S", role: "staff", venueId, venueSlug: "a", venueName: "A" });
const post = (body: unknown) => new Request("http://x/api/staff/board/reservations", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const soon = () => new Date(Date.now() + 60 * 60_000);
const ymd = (d: Date) => bahrainDay(d);
const hm = (d: Date) => new Date(d.getTime() + 3 * 3_600_000).toISOString().slice(11, 16);

beforeEach(() => {
  h.staff = who(90);
  h.state = newState({
    venues: [{ id: VA, slug: "a", name: "A", active: true }, { id: VB, slug: "b", name: "B", active: true }],
    venue_tables: [{ id: T1, venue_id: VA, label: "1", token: "t1", active: true }, { id: T2, venue_id: VA, label: "2", token: "t2", active: true }, { id: TB, venue_id: VB, label: "1", token: "tb", active: true }],
    tabs: [{ id: TAB, venue_id: VA, table_id: T2, status: "open", opened_at: new Date().toISOString(), guest_name: null }],
    bookings: [
      { id: BK, venue_id: VA, token: "a".repeat(20), name: "Request", phone: "+97333000001", party: 3, at: soon().toISOString(), status: "pending", source: "guest", created_at: new Date().toISOString() },
      { id: BKB, venue_id: VB, token: "b".repeat(20), name: "Other", phone: "+97333000002", party: 2, at: soon().toISOString(), status: "confirmed", source: "guest", created_at: new Date().toISOString() },
    ],
    audit_log: [],
  });
});

describe("the till's diary", () => {
  it("shows only the signed-in venue's bookings for the day", async () => {
    const res = await GET(new Request(`http://x/api?day=${ymd(soon())}`));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.reservations.map((x: Reservation) => x.name)).toEqual(["Request"]);
  });
  it("takes a phone booking, confirmed, holding a table, and refuses a clash", async () => {
    const d = soon();
    const res = await POST(post({ action: "create", name: "Hashem", phone: "+973 3300 0003", party: 4, date: ymd(d), time: hm(d), tableId: T1 }));
    expect(res.status).toBe(200);
    const made = h.state.tables.bookings.find((b) => b.name === "Hashem")!;
    expect(made).toMatchObject({ venue_id: VA, status: "confirmed", source: "staff", table_id: T1, phone: "+97333000003", decided_by: id(90) });
    const again = await POST(post({ action: "create", name: "Second", phone: "+97333000004", party: 2, date: ymd(d), time: hm(d), tableId: T1 }));
    expect(again.status).toBe(409);
    expect((await POST(post({ action: "create", name: "X", phone: "+97333000004", party: 2, date: ymd(d), time: hm(d), tableId: TB }))).status).toBe(404);
  });
  it("confirms a request, seats it and names the open bill on that table", async () => {
    expect((await POST(post({ action: "confirm", id: BK }))).status).toBe(200);
    expect((await POST(post({ action: "seat", id: BK, tableId: T2 }))).status).toBe(200);
    const b = h.state.tables.bookings.find((x) => x.id === BK)!;
    expect(b).toMatchObject({ status: "seated", table_id: T2 });
    expect(b.seated_at).toBeTruthy();
    expect(h.state.tables.tabs[0]).toMatchObject({ guest_name: "Request", covers: 3 });
    // Seated cannot be seated again or marked a no-show.
    expect((await POST(post({ action: "no_show", id: BK }))).status).toBe(404);
  });
  it("never touches another venue's booking or table", async () => {
    expect((await POST(post({ action: "cancel", id: BKB }))).status).toBe(404);
    expect((await POST(post({ action: "table", id: BK, tableId: TB }))).status).toBe(404);
    expect(h.state.tables.bookings.find((x) => x.id === BKB)!.status).toBe("confirmed");
  });
  it("answers 403 when the venue switched reservations off", async () => {
    h.state.tables.venues[0].till_features = { reservations: false };
    expect((await GET(new Request("http://x/api"))).status).toBe(403);
    expect((await POST(post({ action: "confirm", id: BK }))).status).toBe(403);
  });
});
