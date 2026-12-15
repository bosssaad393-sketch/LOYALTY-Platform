import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FakeState, Row } from "./helpers/fakeDb";
import type { Staff } from "../src/lib/staffAuth";

// Repeating offers (migration 0036): the rules, the owner's routes and the daily send, against the in-memory
// database. Nothing here touches a network, a real database, Apple or Google. Invented data only.

const h = vi.hoisted(() => ({ state: undefined as unknown as FakeState, staff: null as Staff | null, pushes: 0 }));

vi.mock("server-only", () => ({}));
vi.mock("../src/lib/supabase", async () => {
  const { makeDb } = await import("./helpers/fakeDb");
  return { db: () => makeDb(h.state) };
});
vi.mock("../src/lib/staffAuth", () => ({ currentStaff: async () => h.staff }));
vi.mock("../src/lib/appleWallet", () => ({ appleWalletConfigured: () => true }));
vi.mock("../src/lib/apns", () => ({ notifyAppleTokens: async (t: string[]) => { h.pushes += t.length; return t.length; }, notifyAppleDevices: async () => {} }));
vi.mock("../src/lib/googleWallet", () => ({ googleWalletConfigured: () => false, updatePoints: async () => {}, addOfferMessages: async () => ({ sent: 0, notSaved: 0, failed: 0 }) }));

import { newState } from "./helpers/fakeDb";
import { ScheduleInput, bahrainDay, datedMessage, isDue } from "../src/lib/offerSchedules";
import { runScheduledOffers } from "../src/lib/offerSchedulesDb";
import { GET, POST } from "../src/app/api/owner/offer-schedules/route";
import { DELETE, PATCH } from "../src/app/api/owner/offer-schedules/[id]/route";

const VENUE = "venue-sample";
const OTHER = "venue-other";
const S1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const S_OTHER = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
// Monday 7 December 2026, 09:00 in Bahrain (06:00 UTC): when the daily job runs.
const MONDAY = Date.parse("2026-12-07T06:00:00Z");
const DAY = 86_400_000;
const V = { id: VENUE, name: "Sample" };

const as = (role: Staff["role"]): Staff => ({ id: `staff-${role}`, name: role, role, venueId: VENUE, venueSlug: "sample", venueName: "Sample" });
const json = (body: unknown, method = "POST") => new Request("http://test.local/api", { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const rows = (t: string) => h.state.tables[t] ?? [];
const schedule = (id: string, extra: Row = {}): Row => ({ id, venue_id: VENUE, message: "Monday lunch: tea with every main dish.", segment: "all", weekdays: [1], enabled: true, created_at: "2026-12-01T00:00:00Z", last_sent_on: "1970-01-01", last_recipients: 0, ...extra });

beforeEach(() => {
  h.pushes = 0;
  h.staff = as("owner");
  h.state = newState({
    offer_schedules: [schedule(S1), schedule(S_OTHER, { venue_id: OTHER, message: "Other venue's offer" })],
    offers: [],
    members: [
      { id: "m1", consent_news: true, deleted_at: null },
      { id: "m2", consent_news: false, deleted_at: null }, // did not agree to offers
      { id: "m3", consent_news: true, deleted_at: null }, // guest of another venue
    ],
    cards: [
      { id: "c1", venue_id: VENUE, member_id: "m1", visits: 2, last_visit: null, created_at: "2026-11-01T00:00:00Z" },
      { id: "c2", venue_id: VENUE, member_id: "m2", visits: 9, last_visit: null, created_at: "2026-11-01T00:00:00Z" },
      { id: "c3", venue_id: OTHER, member_id: "m3", visits: 1, last_visit: null, created_at: "2026-11-01T00:00:00Z" },
    ],
    apple_registrations: [{ device_id: "d1", push_token: "t1", card_id: "c1" }, { device_id: "d2", push_token: "t2", card_id: "c2" }],
    audit_log: [],
  });
});

describe("rules", () => {
  it("knows the weekday in Bahrain, not in UTC", () => {
    expect(bahrainDay(MONDAY)).toEqual({ weekday: 1, iso: "2026-12-07" });
    // Sunday 22:30 UTC is already Monday 01:30 in Bahrain.
    expect(bahrainDay(Date.parse("2026-12-06T22:30:00Z")).weekday).toBe(1);
  });
  it("is due only on its days, when on, and once a day", () => {
    const s = { enabled: true, weekdays: [1], lastSentOn: null as string | null };
    expect(isDue(s, MONDAY)).toBe(true);
    expect(isDue(s, MONDAY + DAY)).toBe(false);
    expect(isDue({ ...s, enabled: false }, MONDAY)).toBe(false);
    expect(isDue({ ...s, lastSentOn: "2026-12-07" }, MONDAY)).toBe(false);
    expect(isDue({ ...s, lastSentOn: "2026-11-30" }, MONDAY)).toBe(true);
  });
  it("refuses an empty message, no day, or a day that does not exist", () => {
    expect(ScheduleInput.safeParse({ message: "  ", weekdays: [1] }).success).toBe(false);
    expect(ScheduleInput.safeParse({ message: "Tea", weekdays: [] }).success).toBe(false);
    expect(ScheduleInput.safeParse({ message: "Tea", weekdays: [7] }).success).toBe(false);
    expect(ScheduleInput.safeParse({ message: "x".repeat(191), weekdays: [1] }).success).toBe(false);
    expect(ScheduleInput.parse({ message: "Tea\ntoday", weekdays: [5, 1, 1] })).toEqual({ message: "Tea today", segment: "all", weekdays: [1, 5] });
  });
  it("adds the date and stays inside 200 characters", () => {
    expect(datedMessage("Tea today.", MONDAY)).toBe("Tea today. (7 Dec)");
    expect(datedMessage("x".repeat(190), MONDAY).length).toBeLessThanOrEqual(200);
  });
});

describe("owner routes", () => {
  it("401 signed out; a manager can look but not add, switch or remove", async () => {
    h.staff = null;
    expect((await GET()).status).toBe(401);
    h.staff = as("manager");
    expect((await GET()).status).toBe(200);
    expect((await POST(json({ message: "Tea", weekdays: [1] }))).status).toBe(403);
    expect((await PATCH(json({ enabled: false }, "PATCH"), ctx(S1))).status).toBe(403);
    expect((await DELETE(json({}, "DELETE"), ctx(S1))).status).toBe(403);
    expect(rows("offer_schedules")).toHaveLength(2);
  });
  it("lists only this venue's offers", async () => {
    const body = (await (await GET()).json()) as { schedules: { id: string }[] };
    expect(body.schedules.map((s) => s.id)).toEqual([S1]);
  });
  it("adds one for this venue, sends nothing now, and stops at five", async () => {
    const res = await POST(json({ message: "Tuesday: dessert on us", weekdays: [2], segment: "quiet" }));
    expect(res.status).toBe(200);
    const made = rows("offer_schedules").find((r) => r.message === "Tuesday: dessert on us")!;
    expect(made.venue_id).toBe(VENUE);
    expect(made.segment).toBe("quiet");
    expect(rows("offers")).toHaveLength(0);
    expect(h.pushes).toBe(0);
    for (let i = 0; i < 3; i++) expect((await POST(json({ message: `Offer ${i}`, weekdays: [3] }))).status).toBe(200);
    expect((await POST(json({ message: "One too many", weekdays: [3] }))).status).toBe(400);
  });
  it("refuses bad input", async () => {
    expect((await POST(json({ message: "", weekdays: [1] }))).status).toBe(400);
    expect((await POST(json({ message: "Tea", weekdays: [] }))).status).toBe(400);
    expect((await PATCH(json({ enabled: "yes" }, "PATCH"), ctx(S1))).status).toBe(400);
    expect((await PATCH(json({ enabled: false }, "PATCH"), ctx("not-an-id"))).status).toBe(400);
  });
  it("cannot switch or remove another venue's offer", async () => {
    expect((await PATCH(json({ enabled: false }, "PATCH"), ctx(S_OTHER))).status).toBe(404);
    expect((await DELETE(json({}, "DELETE"), ctx(S_OTHER))).status).toBe(404);
    expect(rows("offer_schedules").find((r) => r.id === S_OTHER)!.enabled).toBe(true);
    // Positive control: its own.
    expect((await PATCH(json({ enabled: false }, "PATCH"), ctx(S1))).status).toBe(200);
    expect(rows("offer_schedules").find((r) => r.id === S1)!.enabled).toBe(false);
    expect((await DELETE(json({}, "DELETE"), ctx(S1))).status).toBe(200);
    expect(rows("offer_schedules").map((r) => r.id)).toEqual([S_OTHER]);
  });
});

describe("daily send", () => {
  it("sends on its day to guests who agreed only, once", async () => {
    expect(await runScheduledOffers(V, MONDAY)).toBe(1);
    const sent = rows("offers");
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ venue_id: VENUE, message: "Monday lunch: tea with every main dish.", audience: "all", sent_by: null, recipients: 1 });
    expect(h.pushes).toBe(1); // c1 only: c2 did not agree
    expect(rows("offer_schedules").find((r) => r.id === S1)).toMatchObject({ last_sent_on: "2026-12-07", last_recipients: 1 });
    expect(rows("audit_log").find((r) => r.action === "offer_sent")).toMatchObject({ actor: "system" });
    // The job runs again the same day: nothing more.
    expect(await runScheduledOffers(V, MONDAY + 3_600_000)).toBe(0);
    expect(rows("offers")).toHaveLength(1);
    // Another venue's schedule was never touched.
    expect(rows("offer_schedules").find((r) => r.id === S_OTHER)!.last_sent_on).toBe("1970-01-01");
  });
  it("does nothing on another day or when switched off", async () => {
    expect(await runScheduledOffers(V, MONDAY + DAY)).toBe(0);
    rows("offer_schedules")[0].enabled = false;
    expect(await runScheduledOffers(V, MONDAY)).toBe(0);
    expect(rows("offers")).toHaveLength(0);
  });
  it("adds the date when the same words are still on the cards", async () => {
    await runScheduledOffers(V, MONDAY);
    await runScheduledOffers(V, MONDAY + 7 * DAY);
    expect(rows("offers").map((o) => o.message)).toEqual(["Monday lunch: tea with every main dish.", "Monday lunch: tea with every main dish. (14 Dec)"]);
  });
  it("sends only to the chosen group, and a day with nobody in it is not retried", async () => {
    rows("offer_schedules")[0].segment = "regulars"; // c1 has 2 visits; c2 has 9 but did not agree
    expect(await runScheduledOffers(V, MONDAY)).toBe(0);
    expect(rows("offers")).toHaveLength(0);
    expect(rows("offer_schedules")[0]).toMatchObject({ last_sent_on: "2026-12-07", last_recipients: 0 });
  });
  it("never throws when the table is missing", async () => {
    h.state.failing.add("offer_schedules");
    expect(await runScheduledOffers(V, MONDAY)).toBe(0);
  });
});
