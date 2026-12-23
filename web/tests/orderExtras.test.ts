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

import { kitchenView } from "@/lib/table/kitchen";
import { ownNote } from "@/lib/table/rules";

describe("extras in the kitchen (0063)", () => {
  const BAR = "bar", FOOD = "food";
  const routedMenu = [{ id: ID, name_en: "Shakshooka", name_ar: null, price_fils: 2000, available: true, active: true,
    choices: [{ en: "Karak", ar: "كرك", fils: 300, extra: true, cat: BAR }, { en: "Onion", ar: null, extra: true, no: true }] as Choice[] }];
  it("an extra made at another station becomes its own priced line there; holds travel on the lines", () => {
    const r = priceCart({ items: [{ id: ID, qty: 2, opts: [0, 1], hold: true }] }, routedMenu);
    expect(r.ok && r.lines.map((l) => [l.name_en, l.price_fils, l.qty, l.hold])).toEqual([["Shakshooka", 2000, 2, true], ["+ Karak", 300, 2, true]]);
    expect(r.ok && r.totalFils).toBe(4600);
    expect(r.ok && r.lines[1].options?.[0].cat).toBe(BAR);
  });
  it("keeps only the staff's own note next to the option lines", () => {
    expect(ownNote("NO Onion · well done please", [{ en: "Onion", ar: null, fils: 0, qty: 1, no: true }])).toBe("well done please");
    expect(ownNote("NO Onion", [{ en: "Onion", ar: null, fils: 0, qty: 1, no: true }])).toBeNull();
    expect(ownNote("hot", null)).toBe("hot");
  });
  it("cuts the option words, never the typed note, when both do not fit", () => {
    const names = ["Grilled halloumi slices", "Sun dried tomatoes", "Caramelised mushrooms", "Smoked beef bacon strips", "Spicy garlic mayonnaise"];
    const long = [{ ...routedMenu[0], choices: names.map((en) => ({ en, ar: null, fils: 100, extra: true })) as Choice[] }];
    const line = (note: string | undefined, opts: number[]) => { const r = priceCart({ items: [{ id: ID, qty: 1, opts, ...(note ? { note } : {}) }] }, long); if (!r.ok) throw new Error("not priced"); return r.lines[0]; };
    for (const opts of [[0], [0, 1, 2], [0, 1, 2, 3, 4]]) for (const note of ["NUT ALLERGY - no nuts at all", "x".repeat(110), "y".repeat(120), undefined]) {
      const l = line(note, opts);
      expect((l.note ?? "").length).toBeLessThanOrEqual(120);
      expect(ownNote(l.note, l.options)).toBe(note ?? null);
      if (note) expect(l.note).toContain(note);
    }
    // A round from before this rule: the words alone filled the note.
    const l = line(undefined, [0, 1, 2, 3, 4]);
    expect(ownNote(names.join(" · ").slice(0, 120), l.options)).toBeNull();
  });
  it("held rounds wait apart and the same dish with other extras is its own line", () => {
    const line = (id: string, en: string) => ({ id, name: "Burger", qty: 1, note: null, cat: FOOD, done: false, options: [{ en, ar: null, fils: 0, qty: 1 }] });
    const order = (id: string, held: boolean) => ({ id, table: "4", status: "new" as const, source: "staff", at: "2026-12-22T10:00:00Z", acceptedAt: null, readyAt: null, no: 1, held, lines: [line(`${id}a`, "Cheese"), line(`${id}b`, "Egg")] });
    const v = kitchenView([order("o1", false), order("o2", true)], [FOOD, BAR], [], "2026-12-22T10:01:00Z");
    expect(v.active.map((x) => x.id)).toEqual(["o1"]);
    expect(v.held.map((x) => x.id)).toEqual(["o2"]);
    expect(v.active[0].sections[0].dishes).toHaveLength(2);
  });
});

import { readDishSetup, readOptions } from "@/lib/table/optionInput";

describe("the owner's option input (0063)", () => {
  const CAT = "44444444-4444-4444-8444-444444444444";
  it("turns kinds into stored options; sizes ask first and push the other questions down", () => {
    const out = readOptions([
      { en: "Small", ar: null, kind: "size", price: "0.800" }, { en: "Runny", ar: null, kind: "one" },
      { en: "Cheese", ar: null, kind: "extra", price: "0.300", max: 3, cat: CAT, use: [{ s: S, q: 20 }] }, { en: "Onion", ar: null, kind: "no", price: "1" },
    ], { cats: new Set([CAT]), stock: new Set([S]) });
    expect(out).toEqual([
      { en: "Small", ar: null, fils: 800, size: true }, { en: "Runny", ar: null, g: 1 },
      { en: "Cheese", ar: null, fils: 300, extra: true, max: 3, cat: CAT, use: [{ s: S, q: 20 }] }, { en: "Onion", ar: null, extra: true, no: true },
    ]);
  });
  it("refuses a size with no price and drops another venue's section or stock", () => {
    expect(readOptions([{ en: "Small", ar: null, kind: "size" }])).toBeNull();
    expect(readOptions([{ en: "Cheese", ar: null, kind: "extra", cat: CAT, use: [{ s: S, q: 1 }] }])).toEqual([{ en: "Cheese", ar: null, extra: true }]);
    expect(readOptions([{ en: "Old", ar: null, extra: true }])).toEqual([{ en: "Old", ar: null, extra: true }]);
  });
  it("keeps only this venue's groups and dishes in the set-up", () => {
    expect(readDishSetup({ groups: [G, CAT], prompt: { en: "Add a drink?", ar: null, ids: [ID, CAT] }, allergens: ["nuts"] }, { groups: new Set([G]), items: new Set([ID]) }))
      .toEqual({ groups: [G], prompt: { en: "Add a drink?", ar: null, ids: [ID] }, allergens: ["nuts"] });
    expect(readDishSetup({ prompt: { en: "Add?", ar: null, ids: [CAT] } }, { groups: new Set(), items: new Set() })).toEqual({});
  });
});
