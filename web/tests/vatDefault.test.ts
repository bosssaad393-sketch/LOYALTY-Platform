import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FakeState } from "./helpers/fakeDb";

// A venue that never set a VAT rate gets Bahrain's 10% on every bill and receipt; a rate set to 0 on purpose stays 0. Invented data.
const h = vi.hoisted(() => ({ state: undefined as unknown as FakeState }));
vi.mock("server-only", () => ({}));
vi.mock("../src/lib/supabase", async () => {
  const { makeDb } = await import("./helpers/fakeDb");
  return { db: () => makeDb(h.state) };
});
import { newState } from "./helpers/fakeDb";
import { venueTax } from "../src/lib/till/store";
import { billFor } from "../src/lib/till/money";

const V = "dddddddd-dddd-4ddd-8ddd-000000000001";
const set = (row: Record<string, unknown>) => { h.state = newState({ venues: [{ id: V, slug: "a", name: "A", active: true, ...row }] }); };

describe("VAT default", () => {
  beforeEach(() => set({}));
  it("is 10% when the owner never set a rate, and an inclusive 11.000 bill carries 1.000 VAT", async () => {
    const t = await venueTax(V);
    expect(t.rateBp).toBe(1000);
    expect(billFor(11000, [], t).vatFils).toBe(1000);
  });
  it("keeps a rate the owner chose, even 0", async () => {
    set({ vat_rate_bp: 0 });
    expect((await venueTax(V)).rateBp).toBe(0);
    set({ vat_rate_bp: 500 });
    expect((await venueTax(V)).rateBp).toBe(500);
  });
  it("is off when the VAT module is switched off", async () => {
    set({ till_features: { vat: false } });
    expect((await venueTax(V)).rateBp).toBeNull();
  });
});
