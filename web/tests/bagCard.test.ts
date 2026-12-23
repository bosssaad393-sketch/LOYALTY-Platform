import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FakeState } from "./helpers/fakeDb";
import type { Staff } from "../src/lib/staffAuth";

// The delivery-bag card (0058): the QR counts a scan and opens the join page marked as from a bag; the owner sees scans,
// guests who joined from a bag and how many came back, for their own venue only. Invented data.

const h = vi.hoisted(() => ({ state: undefined as unknown as FakeState, staff: null as Staff | null }));

vi.mock("server-only", () => ({}));
vi.mock("../src/lib/supabase", async (orig) => {
  const { makeDb } = await import("./helpers/fakeDb");
  const real = await orig<typeof import("../src/lib/supabase")>();
  return { ...real, db: () => makeDb(h.state), getVenue: async (slug: string) => (h.state.tables.venues.find((v) => v.slug === slug) ?? null) };
});
vi.mock("../src/lib/staffAuth", () => ({ currentStaff: async () => h.staff }));

import { newState } from "./helpers/fakeDb";
import { GET as bagGET } from "../src/app/bag/[venue]/route";
import { GET as statsGET, POST as statsPOST } from "../src/app/api/owner/bag/route";
import { markBagCard } from "../src/lib/bag";

const id = (n: number) => `abababab-abab-4bab-8bab-${String(n).padStart(12, "0")}`;
const VA = id(1), VB = id(2);
const who = (role: Staff["role"], venueId = VA): Staff => ({ id: id(90), name: "S", role, venueId, venueSlug: "a", venueName: "A" });
const ctx = (venue: string) => ({ params: Promise.resolve({ venue }) }) as never;
const post = (body: unknown) => new Request("http://x/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

beforeEach(() => {
  h.staff = who("owner");
  h.state = newState({
    venues: [{ id: VA, slug: "roshinah", name: "A", active: true, bag_offer: null }, { id: VB, slug: "other", name: "B", active: true, bag_offer: null }],
    cards: [
      { id: id(11), venue_id: VA, came_from: null, visits: 3 },
      { id: id(12), venue_id: VA, came_from: null, visits: 0 },
      { id: id(13), venue_id: VA, came_from: null, visits: 1 },
      { id: id(14), venue_id: VB, came_from: "bag", visits: 5 },
    ],
    bag_scans: [], audit_log: [],
  });
});

describe("delivery-bag card", () => {
  it("counts the scan and opens the join page marked as from a bag", async () => {
    const r = await bagGET(new Request("https://demo.test/bag/roshinah"), ctx("roshinah"));
    expect(r.status).toBe(302);
    expect(r.headers.get("location")).toBe("https://demo.test/join/roshinah?src=bag");
    await bagGET(new Request("https://demo.test/bag/roshinah"), ctx("roshinah"));
    expect(h.state.tables.bag_scans).toEqual([expect.objectContaining({ venue_id: VA, scans: 2 })]);
    expect((await bagGET(new Request("https://demo.test/bag/nope"), ctx("nope"))).status).toBe(404);
    expect((await bagGET(new Request("https://demo.test/bag/x"), ctx("../x"))).status).toBe(404);
  });

  it("still opens the join page on a database without 0058", async () => {
    h.state.failing.add("rpc:bag_scan");
    expect((await bagGET(new Request("https://demo.test/bag/roshinah"), ctx("roshinah"))).status).toBe(302);
  });

  it("shows the owner their own venue's numbers: joined from a bag, and who came back", async () => {
    await bagGET(new Request("https://demo.test/bag/roshinah"), ctx("roshinah"));
    await markBagCard(VA, id(11));
    await markBagCard(VA, id(12));
    await markBagCard(VB, id(13)); // another venue's id never marks this venue's card
    const s = await (await statsGET()).json();
    expect(s).toMatchObject({ ready: true, scans30: 1, joined: 2, cameBack: 1, offer: null });
  });

  it("only the owner sets the line on the card", async () => {
    h.staff = who("manager");
    expect((await statsPOST(post({ offer: "10% off your first visit" }))).status).toBe(403);
    h.staff = who("owner");
    const r = await statsPOST(post({ offer: "10% off your first visit" }));
    expect(r.status).toBe(200);
    expect((await r.json()).offer).toBe("10% off your first visit");
    expect(h.state.tables.venues.find((v) => v.id === VB)!.bag_offer).toBeNull();
    expect((await statsPOST(post({ offer: "x".repeat(121) }))).status).toBe(400);
  });
});
