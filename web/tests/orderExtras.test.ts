import { describe, expect, it } from "vitest";
import { chosenOptions, expandChoices, missingGroups, optionUsage, priceCart, readSetup, SHARED_G, unitPrice, type Choice, type SharedGroup } from "@/lib/table/rules";
import { addLine, bumpOpt, fromFils, ticketItems, toggleOpt, unanswered, unitFils } from "@/lib/table/ticket";

const ID = "11111111-1111-4111-8111-111111111111";
const G = "22222222-2222-4222-8222-222222222222";
const S = "33333333-3333-4333-8333-333333333333";
const sizes: Choice[] = [{ en: "Small", ar: "صغير", fils: 800, size: true }, { en: "Medium", ar: "وسط", fils: 1200, size: true }];
const addons: SharedGroup = { id: G, name_en: "Breakfast add-ons", name_ar: null, multi: true, min_pick: 0, max_pick: 3, options: [
  { en: "Halloumi", ar: "حلوم", fils: 300, max: 2, use: [{ s: S, q: 40 }] }, { en: "Honey", ar: null, fils: 200 }, { en: "Onion", ar: "بصل", no: true },
] };
const shared = new Map([[G, addons]]);
const own: Choice[] = [...sizes, { en: "No sugar", ar: null, g: 1, q: { en: "Sugar", min: 0 } }, { en: "Less sugar", ar: null, g: 1 }];
const choices = expandChoices(own, { groups: [G] }, shared)!;
const menu = [{ id: ID, name_en: "Karak", name_ar: null, price_fils: 999, available: true, active: true, choices }];
// indexes: 0 Small, 1 Medium, 2 No sugar, 3 Less sugar, 4 Halloumi, 5 Honey, 6 Onion (removal)

describe("order extras (0063)", () => {
  it("puts shared groups after the dish's own options with their rules", () => {
    expect(choices).toHaveLength(7);
    expect(choices[4]).toMatchObject({ en: "Halloumi", extra: true, g: SHARED_G, sg: G, q: { en: "Breakfast add-ons", min: 0, max: 3 } });
  });
  it("a size is the dish price; extras add, a removal is free", () => {
    const chosen = chosenOptions(choices, [1, 4, 4, 6]);
    expect(unitPrice(999, chosen)).toBe(1200 + 600);
    expect(unitFils({ id: ID, priceFils: 999, choices }, [0])).toBe(800);
    expect(fromFils({ id: ID, priceFils: 999, choices })).toBe(800);
  });
  it("keeps each extra under its own limit and the group's", () => {
    expect(chosenOptions(choices, [0, 4, 4, 4]).filter((c) => c.en === "Halloumi")).toHaveLength(2);
    expect(chosenOptions(choices, [0, 4, 4, 5, 6]).filter((c) => c.extra)).toHaveLength(3);
    expect(bumpOpt(choices, [4, 4], 4, 1)).toEqual([4, 4]);
    expect(bumpOpt(choices, [4, 4], 4, -1)).toEqual([4]);
  });
  it("sizes are required, an optional question is not", () => {
    expect(missingGroups(choices, []).map((r) => r.key)).toEqual(["o0"]);
    expect(unanswered(choices, [1])).toEqual([]);
    expect(toggleOpt(choices, [2], 2)).toEqual([]);
  });
  it("'choose exactly 2' needs two picks", () => {
    const dips = expandChoices(null, { groups: [G] }, new Map([[G, { ...addons, min_pick: 2, max_pick: 2 }]]))!;
    expect(unanswered(dips, [1])).toEqual([`x${SHARED_G}`]);
    expect(unanswered(dips, [1, 2])).toEqual([]);
  });
  it("prices on the server, saves options as data and keeps the note", () => {
    const r = priceCart({ items: [{ id: ID, qty: 2, opts: [1, 4, 4, 6], seat: 3 }] }, menu);
    expect(r.ok && r.lines[0]).toMatchObject({ price_fils: 1800, qty: 2, seat: 3, note: "وسط · 2× حلوم · بدون بصل" });
    expect(r.ok && r.lines[0].options).toEqual([
      { en: "Medium", ar: "وسط", fils: 0, qty: 1, size: true },
      { en: "Halloumi", ar: "حلوم", fils: 300, qty: 2, use: [{ s: S, q: 40 }], group: "Breakfast add-ons" },
      { en: "Onion", ar: "بصل", fils: 0, qty: 1, no: true, group: "Breakfast add-ons" },
    ]);
    expect(r.ok && optionUsage(r.lines)).toEqual(new Map([[S, 160]]));
  });
  it("an extra whose stock ran out is sold out and never charged", () => {
    const out = expandChoices(own, { groups: [G] }, shared, new Set([S]))!;
    expect(out[4].out).toBe(true);
    expect(chosenOptions(out, [0, 4]).map((c) => c.en)).toEqual(["Small"]);
  });
  it("reads the set-up safely and ticket lines carry the seat", () => {
    expect(readSetup({ groups: [G, "x"], allergens: ["nuts", "glitter"], prompt: { en: "Add a drink?", ids: [ID] } })).toEqual({ groups: [G], allergens: ["nuts"], prompt: { en: "Add a drink?", ar: null, ids: [ID] } });
    expect(readSetup(null)).toEqual({});
    const lines = addLine(addLine([], ID, [1], 1, 20, 2), ID, [1], 1, 20);
    expect(lines).toHaveLength(2);
    expect(ticketItems(lines)[0]).toEqual({ id: ID, qty: 1, opts: [1], seat: 2 });
  });
});
