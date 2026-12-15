import { describe, expect, it } from "vitest";
import { guestHabits, sortProfiles } from "../src/lib/guestProfiles";

// Profiles: each guest's habits from the venue's visits and bills in one pass. Invented data only.

const day = (d: number) => new Date(Date.UTC(2026, 10, d, 10)).toISOString(); // November 2026, 13:00 in Bahrain

describe("guest habits", () => {
  const visits = [
    { card_id: "a", created_at: day(2) }, { card_id: "a", created_at: day(9) }, { card_id: "a", created_at: day(16) }, // Mondays, a week apart
    { card_id: "b", created_at: day(5) },
  ];
  const bills = [
    { id: 1, card_id: "a", total_fils: 4500, refunded_at: null },
    { id: 2, card_id: "a", total_fils: 3000, refunded_at: null },
    { id: 3, card_id: "a", total_fils: 9000, refunded_at: day(10) }, // refunded: not counted
    { id: 4, card_id: null, total_fils: 2000, refunded_at: null }, // a walk-in with no card
    { id: 5, card_id: "c", total_fils: 1200, refunded_at: null }, // a bill but no visit row
  ];
  const lines = [
    { receipt_id: 1, name: "Machboos", qty: 2 }, { receipt_id: 1, name: "Karak", qty: 1 },
    { receipt_id: 2, name: "Machboos", qty: 1 },
    { receipt_id: 3, name: "Lobster", qty: 5 }, // on the refunded bill
    { receipt_id: 4, name: "Karak", qty: 9 }, // on the walk-in's bill
    { receipt_id: 5, name: "Tea", qty: 1 },
  ];
  const habits = guestHabits(visits, bills, lines);

  it("works out how often, the usual day, the favourite and the spend for each guest", () => {
    expect(habits.get("a")).toEqual({ everyDays: 7, usualWeekday: 1, favourite: "Machboos", spentFils: 7500, bills: 2 });
  });
  it("says nothing it cannot know: one visit has no rhythm, one dish once is no favourite", () => {
    expect(habits.get("b")).toEqual({ everyDays: null, usualWeekday: null, favourite: null, spentFils: 0, bills: 0 });
    expect(habits.get("c")).toEqual({ everyDays: null, usualWeekday: null, favourite: null, spentFils: 1200, bills: 1 });
  });
  it("leaves out refunded bills and bills with no card, and never mixes two guests", () => {
    expect(habits.get("a")!.favourite).not.toBe("Lobster");
    expect([...habits.keys()].sort()).toEqual(["a", "b", "c"]);
  });
  it("gives nothing for a venue with no visits or bills", () => {
    expect(guestHabits([], [], []).size).toBe(0);
  });
});

describe("sorting profiles", () => {
  const g = [
    { id: 1, visits: 2, lastVisit: day(3), spentFils: 100 },
    { id: 2, visits: 9, lastVisit: null, spentFils: 0 },
    { id: 3, visits: 5, lastVisit: day(20), spentFils: 900 },
    { id: 4, visits: 5, lastVisit: day(1) },
  ];
  it("sorts by last seen, visits or spend, and keeps the order of ties", () => {
    expect(sortProfiles(g, "recent").map((x) => x.id)).toEqual([3, 1, 4, 2]);
    expect(sortProfiles(g, "visits").map((x) => x.id)).toEqual([2, 3, 4, 1]);
    expect(sortProfiles(g, "spent").map((x) => x.id)).toEqual([3, 1, 2, 4]);
    expect(g.map((x) => x.id)).toEqual([1, 2, 3, 4]); // the list given is not changed
  });
});
