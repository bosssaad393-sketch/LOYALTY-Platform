import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FakeState } from "./helpers/fakeDb";
import type { Staff } from "../src/lib/staffAuth";

// The guest's WhatsApp receipt link and rating: signed links only, closed bills only, one rating per bill, the till
// only for its own venue's bills. Invented data.

const h = vi.hoisted(() => ({ state: undefined as unknown as FakeState, staff: null as Staff | null }));

vi.mock("server-only", () => ({}));
vi.mock("../src/lib/supabase", async () => {
  const { makeDb } = await import("./helpers/fakeDb");
  return { db: () => makeDb(h.state) };
});
vi.mock("../src/lib/staffAuth", () => ({ currentStaff: async () => h.staff }));
vi.mock("next/headers", async () => (await import("./helpers/tablesUnlocked")).tablesUnlockedHeaders(() => h.staff?.id));

import { newState } from "./helpers/fakeDb";
import { receiptToken, receiptUrl, tabFromToken } from "../src/lib/receipt/link";
import { waNumber } from "../src/lib/receipt/phone";
import { POST as ratePOST } from "../src/app/api/receipt/rate/route";
import { POST as linkPOST } from "../src/app/api/staff/board/receipt-link/route";

const id = (n: number) => `ffffffff-ffff-4fff-8fff-${String(n).padStart(12, "0")}`;
const VA = id(1), VB = id(2), T1 = id(11), TB = id(12);
const CLOSED = id(21), OPEN = id(22), OTHER = id(23);
const post = (body: unknown) => new Request("http://x/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const who = (venueId = VA): Staff => ({ id: id(90), name: "S", role: "staff", venueId, venueSlug: "a", venueName: "A" });

beforeEach(() => {
  vi.stubEnv("STAFF_SESSION_SECRET", "test-secret-for-receipt-links-0123456789");
  vi.stubEnv("PUBLIC_BASE_URL", "https://demo.test/");
  h.staff = who();
  h.state = newState({
    venues: [{ id: VA, slug: "a", name: "A", active: true }, { id: VB, slug: "b", name: "B", active: true }],
    venue_tables: [{ id: T1, venue_id: VA, label: "7", token: "t1", active: true }, { id: TB, venue_id: VB, label: "1", token: "tb", active: true }],
    tabs: [
      { id: CLOSED, venue_id: VA, table_id: T1, status: "paid", card_id: null, opened_at: "2026-12-18T10:00:00Z", closed_at: "2026-12-18T11:00:00Z" },
      { id: OPEN, venue_id: VA, table_id: T1, status: "open", card_id: null, opened_at: "2026-12-18T10:00:00Z" },
      { id: OTHER, venue_id: VB, table_id: TB, status: "paid", card_id: null, opened_at: "2026-12-18T10:00:00Z" },
    ],
    feedback: [], audit_log: [],
  });
});

describe("receipt links", () => {
  it("are signed: a changed proof or bill id is refused", () => {
    const token = receiptToken(CLOSED)!;
    expect(tabFromToken(token)).toBe(CLOSED);
    expect(tabFromToken(`${OPEN}.${token.split(".")[1]}`)).toBeNull();
    expect(tabFromToken(`${CLOSED}.${"A".repeat(22)}`)).toBeNull();
    expect(receiptUrl(CLOSED)).toBe(`https://demo.test/r/${token}`);
  });

  it("turn a Bahrain mobile into a wa.me number", () => {
    expect(waNumber("3612 3456")).toBe("97336123456");
    expect(waNumber("+973 3612 3456")).toBe("97336123456");
    expect(waNumber("0097336123456")).toBe("97336123456");
    expect(waNumber("12ab")).toBeNull();
    expect(waNumber("1234")).toBeNull();
  });

  it("the till gets a link only for its own venue's closed bills", async () => {
    expect((await linkPOST(post({ tabId: CLOSED }))).status).toBe(200);
    expect((await linkPOST(post({ tabId: OPEN }))).status).toBe(409);
    expect((await linkPOST(post({ tabId: OTHER }))).status).toBe(404);
  });
});

describe("guest rating", () => {
  it("saves once per closed bill, with the table, into the venue's feedback", async () => {
    const token = receiptToken(CLOSED)!;
    expect((await ratePOST(post({ token, rating: 5, message: "Lovely karak" }))).status).toBe(200);
    expect((await ratePOST(post({ token, rating: 1 }))).status).toBe(409);
    const fb = h.state.tables.feedback as { venue_id: string; rating: number; tab_id: string; table_label: string }[];
    expect(fb).toHaveLength(1);
    expect(fb[0]).toMatchObject({ venue_id: VA, rating: 5, tab_id: CLOSED, table_label: "7" });
  });

  it("refuses open bills, unsigned links and bad ratings", async () => {
    expect((await ratePOST(post({ token: receiptToken(OPEN), rating: 4 }))).status).toBe(404);
    expect((await ratePOST(post({ token: `${CLOSED}.${"x".repeat(22)}`, rating: 4 }))).status).toBe(404);
    expect((await ratePOST(post({ token: receiptToken(CLOSED), rating: 9 }))).status).toBe(400);
    expect(h.state.tables.feedback).toHaveLength(0);
  });
});
