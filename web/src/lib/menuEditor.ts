// The owner's menu editor (src/app/owner/menu): counts, the "what is missing" filters and the search. Pure, no React.

import type { MenuView } from "@/lib/table/db";

export type MenuCategory = MenuView[number];
export type MenuDish = MenuCategory["items"][number];

/** What the owner can ask to see: every dish, only dishes with no photo, or only dishes with no Arabic name. */
export type Missing = "photo" | "arabic" | null;

export type Counts = { dishes: number; noPhoto: number; noArabic: number; soldOut: number };

const blank = (s: string | null | undefined) => !s || !s.trim();
export const lacksPhoto = (d: MenuDish) => blank(d.imageUrl);
export const lacksArabic = (d: MenuDish) => blank(d.nameAr);

export function countDishes(dishes: readonly MenuDish[]): Counts {
  return {
    dishes: dishes.length,
    noPhoto: dishes.filter(lacksPhoto).length,
    noArabic: dishes.filter(lacksArabic).length,
    soldOut: dishes.filter((d) => !d.available).length,
  };
}

/** The line above the list: how many categories and dishes, and how many still need a photo or an Arabic name. */
export function menuSummary(menu: MenuView): Counts & { categories: number } {
  return { categories: menu.length, ...countDishes(menu.flatMap((c) => c.items)) };
}

/**
 * Text for matching a typed search: lower case, Arabic short vowels and the stretch mark removed, the forms of
 * alef, yaa and taa marbuta made one, so "دجاج" finds "دَجاج" and "اسماك" finds "أسماك".
 */
export function fold(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[ً-ٰٟـ]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/\s+/g, " ")
    .trim();
}

export function dishMatches(d: MenuDish, query: string): boolean {
  const q = fold(query);
  if (!q) return true;
  return fold(d.nameEn).includes(q) || (!!d.nameAr && fold(d.nameAr).includes(q));
}

/** True when a search or a "missing" filter is narrowing the list. */
export const narrowing = (query: string, missing: Missing) => !!fold(query) || missing !== null;

/**
 * The categories to show and, in each, the dishes to show. With no search and no filter: every category with all its
 * dishes. Otherwise only the dishes that match both, and only the categories that still have one.
 */
export function filterMenu(menu: MenuView, query: string, missing: Missing): { category: MenuCategory; dishes: MenuDish[] }[] {
  const keep = (d: MenuDish) => dishMatches(d, query) && (missing === "photo" ? lacksPhoto(d) : missing === "arabic" ? lacksArabic(d) : true);
  const rows = menu.map((category) => ({ category, dishes: category.items.filter(keep) }));
  return narrowing(query, missing) ? rows.filter((r) => r.dishes.length > 0) : rows;
}

/** The dish that a save just added: in that category, and not in the menu before the save. */
export function addedDish(before: MenuView, after: MenuView, categoryId: string): MenuDish | null {
  const known = new Set(before.flatMap((c) => c.items.map((i) => i.id)));
  const fresh = after.find((c) => c.id === categoryId)?.items.filter((i) => !known.has(i.id)) ?? [];
  return fresh.length === 1 ? fresh[0] : null;
}

export function findDish(menu: MenuView, id: string): { category: MenuCategory; dish: MenuDish } | null {
  for (const category of menu) {
    const dish = category.items.find((i) => i.id === id);
    if (dish) return { category, dish };
  }
  return null;
}
