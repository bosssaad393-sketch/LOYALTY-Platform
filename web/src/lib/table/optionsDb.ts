import "server-only";
import { db } from "../supabase";
import { missing } from "../till/store";
import { expandChoices, readSetup, type Choice, type DishSetup, type SharedGroup } from "./rules";

// Shared extra groups and each dish's set-up (0063). Every read is venue-scoped. On a database without 0063 the menu
// reads as before: own options only, no shared groups, no prompt, no allergens.

type Raw = Record<string, unknown>;

/**
 * Reads menu_items with these columns, plus `setup` when the database has it (0063). One helper, so every menu read
 * keeps working on a database that has not had the migration yet.
 */
export async function selectItems<T>(columns: string, run: (columns: string) => PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }>): Promise<T[]> {
  let r = await run(`${columns}, setup`);
  if (r.error && missing(r.error)) r = await run(columns);
  if (r.error) throw new Error(r.error.message ?? "database error");
  return (r.data ?? []) as T[];
}

/** The venue's shared groups by id (active and not), or an empty map on a database without 0063. */
export async function sharedGroups(venueId: string): Promise<Map<string, SharedGroup>> {
  const r = await db().from("option_groups").select("id, name_en, name_ar, multi, min_pick, max_pick, options, active, sort").eq("venue_id", venueId).order("sort");
  if (r.error) { if (missing(r.error)) return new Map(); throw new Error(r.error.message); }
  return new Map(((r.data ?? []) as Raw[]).map((g) => [String(g.id), groupOf(g)]));
}
const groupOf = (g: Raw): SharedGroup => ({
  id: String(g.id), name_en: String(g.name_en ?? ""), name_ar: (g.name_ar as string | null) ?? null, multi: Boolean(g.multi),
  min_pick: Number(g.min_pick) || 0, max_pick: g.max_pick == null ? null : Number(g.max_pick), options: Array.isArray(g.options) ? (g.options as Choice[]) : [], active: g.active !== false,
});

/** Stock items that ran out and sell out by themselves: an extra using one is shown sold out (0051). */
async function outStock(venueId: string): Promise<Set<string>> {
  const r = await db().from("stock_items").select("id, on_hand, auto_sold_out, active").eq("venue_id", venueId).eq("active", true);
  if (r.error) return new Set();
  return new Set(((r.data ?? []) as Raw[]).filter((s) => s.auto_sold_out && Number(s.on_hand) <= 0).map((s) => String(s.id)));
}

/**
 * Rows with their `choices` replaced by the full option list (own + shared groups, sold-out marked) and their set-up
 * read. `own_choices` keeps what the owner typed on the dish itself, for the owner's editor.
 */
export async function withOptions<T extends { choices?: Choice[] | null; setup?: unknown }>(venueId: string, rows: T[]): Promise<(T & { own_choices: Choice[] | null; dishSetup: DishSetup })[]> {
  const needShared = rows.some((r) => readSetup(r.setup).groups?.length);
  const needStock = rows.some((r) => (r.choices ?? []).some((c) => c.use?.length)) || needShared;
  const [shared, out] = await Promise.all([needShared ? sharedGroups(venueId) : new Map<string, SharedGroup>(), needStock ? outStock(venueId) : new Set<string>()]);
  return rows.map((r) => {
    const dishSetup = readSetup(r.setup);
    return { ...r, own_choices: r.choices ?? null, dishSetup, choices: expandChoices(r.choices, dishSetup, shared, out) };
  });
}

export type GroupInput = { id?: string; nameEn: string; nameAr: string | null; multi: boolean; min: number; max: number | null; options: Choice[]; active?: boolean };

/** Adds or changes a shared group. "not_ready" on a database without 0063. */
export async function saveGroup(venueId: string, g: GroupInput): Promise<"ok" | "not_found" | "not_ready"> {
  const fields = { name_en: g.nameEn, name_ar: g.nameAr, multi: g.multi, min_pick: g.min, max_pick: g.max, options: g.options, ...(g.active !== undefined ? { active: g.active } : {}) };
  const r = g.id
    ? await db().from("option_groups").update(fields).eq("id", g.id).eq("venue_id", venueId).select("id")
    : await db().from("option_groups").insert({ ...fields, venue_id: venueId, sort: Date.now() % 2_000_000_000 }).select("id");
  if (r.error) { if (missing(r.error)) return "not_ready"; throw new Error(r.error.message); }
  return ((r.data ?? []) as unknown[]).length ? "ok" : "not_found";
}

/** Saves a dish's set-up (shared groups, prompt, allergens). False when the dish is not this venue's or 0063 is missing. */
export async function saveSetup(venueId: string, itemId: string, setup: DishSetup): Promise<boolean> {
  const r = await db().from("menu_items").update({ setup }).eq("id", itemId).eq("venue_id", venueId).eq("active", true).select("id");
  if (r.error) { if (missing(r.error)) return false; throw new Error(r.error.message); }
  return ((r.data ?? []) as unknown[]).length > 0;
}

/** This venue's section, stock and dish ids: options and set-ups may only point at these. */
export async function venueIds(venueId: string): Promise<{ cats: Set<string>; stock: Set<string>; items: Set<string> }> {
  const [cats, stock, items] = await Promise.all([
    db().from("menu_categories").select("id").eq("venue_id", venueId).eq("active", true),
    db().from("stock_items").select("id").eq("venue_id", venueId).eq("active", true),
    db().from("menu_items").select("id").eq("venue_id", venueId).eq("active", true),
  ]);
  const ids = (r: { data: unknown }) => new Set(((r.data ?? []) as Raw[]).map((x) => String(x.id)));
  return { cats: ids(cats), stock: stock.error ? new Set() : ids(stock), items: ids(items) };
}
