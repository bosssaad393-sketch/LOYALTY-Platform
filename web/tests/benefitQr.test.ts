import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FakeState } from "./helpers/fakeDb";
import type { Staff } from "../src/lib/staffAuth";

// BenefitPay without an API (0057): the owner uploads the venue's own merchant QR, the till's board carries it, and
// it never reaches another venue. Invented data.

const h = vi.hoisted(() => ({ state: undefined as unknown as FakeState, staff: null as Staff | null }));

vi.mock("server-only", () => ({}));
vi.mock("../src/lib/supabase", async () => {
  const { makeDb } = await import("./helpers/fakeDb");
  return { db: () => makeDb(h.state) };
});
vi.mock("../src/lib/staffAuth", () => ({ currentStaff: async () => h.staff }));
vi.mock("next/headers", async () => (await import("./helpers/tablesUnlocked")).tablesUnlockedHeaders(() => h.staff?.id));
vi.mock("../src/lib/table/photo", async (orig) => ({ ...(await orig<typeof import("../src/lib/table/photo")>()), storePhoto: async (venueId: string, name: string) => `https://cdn.test/${venueId}/${name}.jpg` }));

import { newState } from "./helpers/fakeDb";
import { DELETE, GET, POST } from "../src/app/api/owner/till/benefit-qr/route";
import { GET as boardGET } from "../src/app/api/staff/board/route";

const id = (n: number) => `eeeeeeee-eeee-4eee-8eee-${String(n).padStart(12, "0")}`;
const VA = id(1), VB = id(2);
const who = (role: Staff["role"], venueId = VA): Staff => ({ id: id(90), name: "S", role, venueId, venueSlug: "a", venueName: "A" });
const JPEG = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70]).toString("base64")}`;
const req = (method: string, body?: unknown) => new Request("http://x/api", { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
const venue = (v: string) => h.state.tables.venues.find((r) => r.id === v) as { benefit_qr_url?: string | null };

beforeEach(() => {
  h.staff = who("owner");
  h.state = newState({
    venues: [{ id: VA, slug: "a", name: "A", active: true, benefit_qr_url: null }, { id: VB, slug: "b", name: "B", active: true, benefit_qr_url: null }],
    venue_tables: [], menu_categories: [], menu_items: [], tabs: [], orders: [], order_items: [], table_requests: [], payments: [], audit_log: [], away_orders: [],
  });
});

describe("BenefitPay QR (0057)", () => {
  it("the owner uploads it for their own venue only, and the till board carries it", async () => {
    const r = await POST(req("POST", { image: JPEG }));
    expect(r.status).toBe(200);
    expect((await r.json()).url).toBe(`https://cdn.test/${VA}/benefit-qr.jpg`);
    expect(venue(VA).benefit_qr_url).toContain(VA);
    expect(venue(VB).benefit_qr_url).toBeNull();
    expect(h.state.tables.audit_log.some((a) => (a as { action: string }).action === "benefit_qr_set")).toBe(true);

    h.staff = who("staff");
    const board = await (await boardGET()).json();
    expect(board.till?.benefitQr).toContain(VA);
  });

  it("refuses managers, staff and pictures that are not JPEG or WebP", async () => {
    h.staff = who("manager");
    expect((await POST(req("POST", { image: JPEG }))).status).toBe(403);
    h.staff = who("owner");
    expect((await POST(req("POST", { image: "data:image/png;base64,iVBORw0KGgo=" }))).status).toBe(400);
    expect(venue(VA).benefit_qr_url).toBeNull();
  });

  it("removes it, and reads null on a database without 0057", async () => {
    await POST(req("POST", { image: JPEG }));
    expect((await DELETE()).status).toBe(200);
    expect(venue(VA).benefit_qr_url).toBeNull();
    await POST(req("POST", { image: JPEG }));
    h.state.failing.add("venues");
    expect(await (await GET()).json()).toEqual({ url: null });
  });
});
