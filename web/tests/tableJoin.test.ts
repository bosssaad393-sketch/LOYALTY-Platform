import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FakeState } from "./helpers/fakeDb";

// "Your number is your card" (2026-12-15): a guest joins from the table's own page with a first name and a mobile.
// Real route against the in-memory database. Invented guests only.

const h = vi.hoisted(() => ({ state: undefined as unknown as FakeState }));

vi.mock("server-only", () => ({}));
vi.mock("../src/lib/supabase", async () => {
  const { makeDb } = await import("./helpers/fakeDb");
  return {
    db: () => makeDb(h.state),
    getVenue: async (slug: string) => h.state.tables.venues.find((v) => v.slug === slug && v.active) ?? null,
  };
});

import { newState } from "./helpers/fakeDb";
import { POST as joinPOST } from "../src/app/api/table/[code]/join/route";

const id = (n: number) => `bbbbbbbb-bbbb-4bbb-8bbb-${String(n).padStart(12, "0")}`;
const VA = id(1), TA = id(11), TABA = id(41), OLD = id(61), OLD_CARD = id(71);
const TOKEN = "token-of-venue-a-0002";
let ip = 0;
const req = (body: unknown, cookie?: string) =>
  new Request("http://test.local/x", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": `10.9.0.${++ip % 250}`, ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  });
const tok = { params: Promise.resolve({ code: TOKEN }) } as never;
const good = { name: "Noor", mobile: "33112233", dial: "+973", terms: true };

beforeEach(() => {
  h.state = newState({
    venues: [{ id: VA, slug: "a", name: "Venue A", active: true, points_per_bhd: 2, join_fields: null }],
    members: [{ id: OLD, name: "Old Guest", phone: "+97333998877", deleted_at: null }],
    cards: [{ id: OLD_CARD, venue_id: VA, member_id: OLD, code: "4444", points: 0 }],
    venue_tables: [{ id: TA, venue_id: VA, label: "1", token: TOKEN, active: true }],
    tabs: [{ id: TABA, venue_id: VA, table_id: TA, status: "open", opened_at: "2026-12-15T10:00:00Z", card_id: null, points_added: null }],
    orders: [], order_items: [], table_requests: [], payments: [], menu_categories: [], menu_items: [], audit_log: [],
  });
});

describe("joining from the table's page", () => {
  it("makes the card, remembers it on this phone and puts it on the open bill", async () => {
    const r = await joinPOST(req(good), tok);
    expect(r.status).toBe(200);
    const body = await r.json();
    const card = h.state.tables.cards.find((c) => c.id === body.cardId)!;
    expect(card.venue_id).toBe(VA);
    expect(h.state.tables.members.find((m) => m.id === card.member_id)).toMatchObject({ name: "Noor", phone: "+97333112233" });
    expect(r.headers.get("set-cookie")).toMatch(new RegExp(`^orbyn_card=${body.cardId}; Path=/; Max-Age=\\d+; HttpOnly; SameSite=Lax`));
    expect(h.state.tables.tabs[0].card_id).toBe(body.cardId);
    expect(body.tab.points.card).toBe("mine");
  });
  it("never opens an existing member's card from a typed number", async () => {
    const r = await joinPOST(req({ ...good, mobile: "33998877" }), tok);
    expect(r.status).toBe(409);
    expect((await r.json()).error).toBe("already_member");
    expect(r.headers.get("set-cookie")).toBeNull();
    expect(h.state.tables.tabs[0].card_id).toBeNull();
  });
  it("needs the terms, a real number, and a phone without a card", async () => {
    expect((await joinPOST(req({ ...good, terms: false }), tok)).status).toBe(400);
    expect((await joinPOST(req({ ...good, mobile: "12ab" }), tok)).status).toBe(400);
    expect((await joinPOST(req(good, `orbyn_card=${OLD_CARD}`), tok)).status).toBe(409);
    expect(h.state.tables.cards).toHaveLength(1);
  });
  it("sends guests of a venue that asks for more to its full sign-up page", async () => {
    h.state.tables.venues[0].join_fields = ["mobile", "email"];
    const r = await joinPOST(req(good), tok);
    expect(r.status).toBe(409);
    expect((await r.json()).error).toBe("full_form");
  });
  it("refuses an unknown table", async () => {
    expect((await joinPOST(req(good), { params: Promise.resolve({ code: "nope-nope-nope-nope" }) } as never)).status).toBe(404);
  });
});
