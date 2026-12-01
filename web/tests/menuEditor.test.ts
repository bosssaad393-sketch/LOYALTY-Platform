import { describe, expect, it } from "vitest";
import { addedDish, countDishes, dishMatches, filterMenu, findDish, fold, menuSummary, narrowing } from "../src/lib/menuEditor";
import type { MenuView } from "../src/lib/table/db";

// Sample menu, invented for the test.
const dish = (id: string, nameEn: string, nameAr: string | null, imageUrl: string | null = null, available = true) =>
  ({ id, nameEn, nameAr, noteEn: null, noteAr: null, imageUrl, priceFils: 1500, available });

const MENU: MenuView = [
  { id: "c1", nameEn: "Grills", nameAr: "مشاوي", items: [dish("a", "Chicken tikka", "دجاج تكا", "/a.webp"), dish("b", "Lamb chops", null), dish("c", "Mixed grill", "مشاوي مشكلة", null, false)] },
  { id: "c2", nameEn: "Fish", nameAr: "أسماك", items: [dish("d", "Hammour", "هامور", "/d.webp"), dish("e", "Safi", "صافي")] },
  { id: "c3", nameEn: "Drinks", nameAr: null, items: [] },
];

describe("menu editor counts", () => {
  it("counts one category", () => {
    expect(countDishes(MENU[0].items)).toEqual({ dishes: 3, noPhoto: 2, noArabic: 1, soldOut: 1 });
    expect(countDishes([])).toEqual({ dishes: 0, noPhoto: 0, noArabic: 0, soldOut: 0 });
  });
  it("sums the whole menu", () => {
    expect(menuSummary(MENU)).toEqual({ categories: 3, dishes: 5, noPhoto: 3, noArabic: 1, soldOut: 1 });
  });
  it("treats a blank Arabic name or photo as missing", () => {
    expect(countDishes([dish("x", "Tea", "  ", " ")])).toMatchObject({ noPhoto: 1, noArabic: 1 });
  });
});

describe("menu editor search", () => {
  it("folds case, Arabic vowels and letter forms", () => {
    expect(fold("  Chicken  TIKKA ")).toBe("chicken tikka");
    expect(fold("دَجاج")).toBe("دجاج");
    expect(fold("أسماك")).toBe(fold("اسماك"));
    expect(fold("مشكلة")).toBe(fold("مشكله"));
  });
  it("matches the English or the Arabic name", () => {
    expect(dishMatches(MENU[0].items[0], "tikka")).toBe(true);
    expect(dishMatches(MENU[0].items[0], "دجاج")).toBe(true);
    expect(dishMatches(MENU[0].items[1], "لحم")).toBe(false);
    expect(dishMatches(MENU[0].items[1], "")).toBe(true);
  });
});

describe("menu editor filter", () => {
  it("shows every category, empty ones too, when nothing narrows it", () => {
    const rows = filterMenu(MENU, " ", null);
    expect(narrowing(" ", null)).toBe(false);
    expect(rows.map((r) => [r.category.id, r.dishes.length])).toEqual([["c1", 3], ["c2", 2], ["c3", 0]]);
  });
  it("keeps only the categories with a match", () => {
    expect(filterMenu(MENU, "hammour", null).map((r) => [r.category.id, r.dishes.map((d) => d.id)])).toEqual([["c2", ["d"]]]);
    expect(filterMenu(MENU, "مشاوي", null).map((r) => r.dishes.map((d) => d.id))).toEqual([["c"]]);
    expect(filterMenu(MENU, "pizza", null)).toEqual([]);
  });
  it("shows what is missing", () => {
    expect(filterMenu(MENU, "", "photo").map((r) => r.dishes.map((d) => d.id))).toEqual([["b", "c"], ["e"]]);
    expect(filterMenu(MENU, "", "arabic").map((r) => r.dishes.map((d) => d.id))).toEqual([["b"]]);
    expect(filterMenu(MENU, "safi", "photo").map((r) => r.dishes.map((d) => d.id))).toEqual([["e"]]);
  });
});

describe("menu editor lookups", () => {
  it("finds the dish a save added", () => {
    const after: MenuView = [{ ...MENU[0], items: [...MENU[0].items, dish("n", "Kebab", null)] }, MENU[1], MENU[2]];
    expect(addedDish(MENU, after, "c1")?.id).toBe("n");
    expect(addedDish(MENU, after, "c2")).toBeNull();
    expect(addedDish(MENU, MENU, "c1")).toBeNull();
  });
  it("finds a dish and its category", () => {
    expect(findDish(MENU, "e")?.category.id).toBe("c2");
    expect(findDish(MENU, "zz")).toBeNull();
  });
});
