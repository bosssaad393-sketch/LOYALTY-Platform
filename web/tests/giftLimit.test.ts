import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FakeState, Row } from "./helpers/fakeDb";
import type { Staff } from "../src/lib/staffAuth";

// Gifts: at most MAX_GIFTS per venue, and the owner can delete one for good. Against the in-memory database;
// nothing here touches a network, a real database, Apple or Google. Invented data only.

const h = vi.hoisted(() => ({ state: undefined as unknown as FakeState, staff: null as Staff | null, refreshed: 0 }));
vi.mock("server-only", () => ({}));
vi.mock("../src/lib/supabase", async () => {
  const { makeDb } = await import("./helpers/fakeDb");
  return { db: () => makeDb(h.state) };
});
vi.mock("../src/lib/staffAuth", () => ({ currentStaff: async () => h.staff }));
vi.mock("../src/lib/cardDesign", () => ({ sendCardDesign: async () => { h.refreshed++; } }));

import { newState } from "./helpers/fakeDb";
import { MAX_GIFTS } from "../src/lib/vouchers";
import { DELETE, POST } from "../src/app/api/owner/vouchers/route";

const VENUE = "venue-sample";
const OTHER = "venue-other";
const G = (n: number) => `aaaaaaaa-aaaa-4aaa-8aaa-00000000000${n}`;
const as = (role: Staff["role"]): Staff => ({ id: `staff-${role}`, name: role, role, venueId: VENUE, venueSlug: "sample", venueName: "Sample" });
const json = (body: unknown, method = "POST") => new Request("http://test.local/api", { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const gift = (id: string, extra: Row = {}): Row => ({ id, venue_id: VENUE, title: `Gift ${id.slice(-1)}`, title_ar: null, detail: null, detail_ar: null, trigger: "manual", redeem_branch_id: null, valid_days: null, active: true, at_visit: null, image_url: null, created_at: "2026-11-01T00:00:00Z", ...extra });
const fresh = { title: "A new gift", titleAr: "", detail: "", detailAr: "", trigger: "manual", atVisit: null, redeemBranchId: null, validDays: null, active: true };
const rows = (t: string) => h.state.tables[t] ?? [];

beforeEach(() => {
  h.refreshed = 0;
  h.staff = as("owner");
  h.state = newState({
    vouchers: [gift(G(1)), gift(G(2)), gift(G(9), { venue_id: OTHER, title: "Other venue's gift" })],
    card_vouchers: [
      { id: "cv1", venue_id: VENUE, voucher_id: G(1), card_id: "c1", status: "issued", expires_at: null },
      { id: "cv2", venue_id: VENUE, voucher_id: G(2), card_id: "c1", status: "redeemed", expires_at: null },
    ],
    branches: [],
    audit_log: [],
  });
});

describe("at most three gifts", () => {
  it("is three", () => expect(MAX_GIFTS).toBe(3));

  it("adds the third, refuses the fourth, and another venue's gifts do not count", async () => {
    expect((await POST(json(fresh))).status).toBe(200);
    expect(rows("vouchers").filter((v) => v.venue_id === VENUE)).toHaveLength(3);
    const res = await POST(json({ ...fresh, title: "One too many" }));
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toMatch(/3 gifts at most/);
    expect(rows("vouchers").filter((v) => v.venue_id === VENUE)).toHaveLength(3);
  });

  it("still lets the owner change a gift when the list is full", async () => {
    await POST(json(fresh));
    expect((await POST(json({ ...fresh, id: G(1), title: "Renamed" }))).status).toBe(200);
    expect(rows("vouchers").find((v) => v.id === G(1))!.title).toBe("Renamed");
  });

  it("makes room again after a delete", async () => {
    await POST(json(fresh));
    expect((await DELETE(json({ id: G(2) }, "DELETE"))).status).toBe(200);
    expect((await POST(json({ ...fresh, title: "Fits now" }))).status).toBe(200);
  });
});

describe("deleting a gift", () => {
  it("removes it, says how many guests held it, refreshes their cards and writes the log", async () => {
    const res = await DELETE(json({ id: G(1) }, "DELETE"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ deleted: true, title: "Gift 1", waiting: 1 });
    expect(rows("vouchers").map((v) => v.id)).toEqual([G(2), G(9)]);
    expect(h.refreshed).toBe(1);
    expect(rows("audit_log").find((r) => r.action === "voucher_deleted")).toMatchObject({ actor: "staff-owner", detail: { voucher: G(1), waiting: 1 } });
  });

  it("does not refresh cards when nobody was holding it", async () => {
    expect((await DELETE(json({ id: G(2) }, "DELETE"))).status).toBe(200);
    expect(h.refreshed).toBe(0);
  });

  it("is owner only, and never touches another venue's gift", async () => {
    expect((await DELETE(json({ id: G(9) }, "DELETE"))).status).toBe(404);
    expect((await DELETE(json({ id: "not-an-id" }, "DELETE"))).status).toBe(400);
    h.staff = as("manager");
    expect((await DELETE(json({ id: G(1) }, "DELETE"))).status).toBe(403);
    h.staff = null;
    expect((await DELETE(json({ id: G(1) }, "DELETE"))).status).toBe(401);
    expect(rows("vouchers")).toHaveLength(3);
  });
});
