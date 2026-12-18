import { afterEach, describe, expect, it, vi } from "vitest";
import { practiceUrl, sampleKind } from "../src/lib/practice";

// Practice mode: only ever on a sample deployment (which cannot reach a real database), and "Start again" refuses to
// run anywhere else.

vi.mock("server-only", () => ({}));
const staffSession = vi.hoisted(() => ({ on: true }));
vi.mock("../src/lib/staffAuth", () => ({ currentStaff: async () => (staffSession.on ? { id: "s", name: "S", role: "staff", venueId: "v", venueSlug: "orbyn", venueName: "A" } : null) }));

afterEach(() => vi.unstubAllEnvs());

describe("practice mode", () => {
  it("is practice only on a sample deployment with PRACTICE_MODE=1", () => {
    expect(sampleKind({ ORBYN_DEMO: "1", PRACTICE_MODE: "1" })).toBe("practice");
    expect(sampleKind({ ORBYN_DEMO: "1" })).toBe("demo");
    expect(sampleKind({ PRACTICE_MODE: "1", NODE_ENV: "production" })).toBeNull();
    expect(sampleKind({ LOYALTY_FAKE_DB: "1", PRACTICE_MODE: "1", NODE_ENV: "production" })).toBeNull();
  });

  it("links the real deployment to an https training till only", () => {
    expect(practiceUrl({ PRACTICE_URL: "https://roshinah-demo.orbyn.co/" })).toBe("https://roshinah-demo.orbyn.co");
    expect(practiceUrl({ PRACTICE_URL: "http://x.test" })).toBeNull();
    expect(practiceUrl({ PRACTICE_URL: "javascript:alert(1)" })).toBeNull();
    expect(practiceUrl({})).toBeNull();
  });

  it("Start again refuses on a real deployment and resets the sample on a practice one", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("ORBYN_DEMO", "");
    vi.stubEnv("LOYALTY_FAKE_DB", "");
    const { POST } = await import("../src/app/api/staff/practice/reset/route");
    expect((await POST()).status).toBe(404);

    vi.stubEnv("ORBYN_DEMO", "1");
    vi.stubEnv("PRACTICE_MODE", "1");
    const { fakeDb, resetSampleData } = await import("../src/lib/fakeDb");
    const db = fakeDb();
    await db.from("venue_tables").delete().eq("label", "1");
    expect((await db.from("venue_tables").select("id").eq("label", "1")).data).toHaveLength(0);
    staffSession.on = false;
    expect((await POST()).status).toBe(401);
    staffSession.on = true;
    expect((await POST()).status).toBe(200);
    expect((await db.from("venue_tables").select("id").eq("label", "1")).data).toHaveLength(1);
    resetSampleData();
  });
});
