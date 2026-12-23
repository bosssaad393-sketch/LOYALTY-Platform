import { describe, expect, it } from "vitest";
import { addLine, bumpLine, groupsOf, lineKey, ticketItems, ticketTotal, toggleOpt, unanswered, unitFils } from "../src/lib/table/ticket";
import type { Choice } from "../src/lib/table/rules";

// The till's new round with dish options and combo picks (0043 at the till). Invented dishes.
const combo: Choice[] = [
  { en: "Tea", ar: null, g: 0 }, { en: "Juice", ar: null, g: 0, fils: 300 },
  { en: "Eggs", ar: null, g: 1 }, { en: "Omelette", ar: null, g: 1 },
  { en: "Extra cheese", ar: null, extra: true, fils: 250 }, { en: "No onion", ar: null, extra: true },
];
const dish = { id: "d1", priceFils: 3500, choices: combo };

describe("the till ticket", () => {
  it("asks every choose-one question before the dish goes on", () => {
    expect(groupsOf(combo)).toEqual([0, 1]);
    expect(unanswered(combo, [])).toEqual(["o0", "o1"]);
    expect(unanswered(combo, [1, 4])).toEqual(["o1"]);
    expect(unanswered(combo, [1, 3])).toEqual([]);
    expect(unanswered(null, [])).toEqual([]);
  });
  it("swaps an answer within its question and switches extras on and off", () => {
    let o = toggleOpt(combo, [], 0);
    o = toggleOpt(combo, o, 1);
    expect(o).toEqual([1]);
    o = toggleOpt(combo, o, 4);
    o = toggleOpt(combo, o, 5);
    o = toggleOpt(combo, o, 2);
    expect(o.sort()).toEqual([1, 2, 4, 5]);
    expect(toggleOpt(combo, o, 4).sort()).toEqual([1, 2, 5]);
    expect(toggleOpt(combo, o, 99)).toEqual(o);
  });
  it("prices the options on top of the dish", () => {
    expect(unitFils(dish, [1, 2, 4])).toBe(3500 + 300 + 250);
    expect(unitFils(dish, [0, 3, 5])).toBe(3500);
  });
  it("joins equal lines, keeps different options apart, and drops a line at zero", () => {
    let t = addLine([], "d1", [3, 0]);
    t = addLine(t, "d1", [0, 3], 2);
    t = addLine(t, "d1", [1, 3]);
    expect(t.map((l) => [l.key, l.qty])).toEqual([[lineKey("d1", [0, 3]), 3], [lineKey("d1", [1, 3]), 1]]);
    expect(addLine(t, "d1", [0, 3], 50, 20)[0].qty).toBe(20);
    t = bumpLine(t, lineKey("d1", [1, 3]), -1);
    expect(t).toHaveLength(1);
    expect(ticketTotal(t, new Map([["d1", dish]]))).toBe(3500 * 3);
  });
  it("sends options and notes only when there are some", () => {
    const t = addLine(addLine([], "d1", [0, 2]), "d2", []).map((l) => (l.id === "d2" ? { ...l, note: " no ice " } : l));
    expect(ticketItems(t)).toEqual([{ id: "d1", qty: 1, opts: [0, 2] }, { id: "d2", qty: 1, note: "no ice" }]);
  });
});
