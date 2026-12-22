// Stock and recipes (migration 0051). Pure rules, safe in the browser.
// A served round takes its dishes' recipes off stock; staff receive deliveries, write off waste and count the shelf.
import { z } from "zod";

export const UNITS = ["pcs", "g", "kg", "ml", "l", "pack"] as const;
export type Unit = (typeof UNITS)[number];
export const CATEGORIES = ["kitchen", "drinks", "shisha", "cleaning", "packaging", "other"] as const;
export type Category = (typeof CATEGORIES)[number];
/** 0065: category, supplier, cost (per piece/pack, per kg for g/kg, per litre for ml/l) and "order up to" are optional. */
export type StockItem = { id: string; name: string; unit: Unit; onHand: number; lowAt: number | null; autoSoldOut: boolean; active: boolean;
  category?: Category | null; supplier?: string | null; costFils?: number | null; par?: number | null };
export type RecipeLine = { itemId: string; stockId: string; qty: number };
export type MoveKind = "sale" | "receive" | "waste" | "count";

const uuid = z.string().uuid();
/** Amounts to three decimals (grams, millilitres, pieces): never NaN, never absurd. */
const amount = z.number().finite().min(0).max(1_000_000).transform((n) => round3(n));
const pin = z.string().regex(/^\d{4,8}$/).optional();

export const StockItemInput = z.object({
  id: uuid.optional(),
  name: z.string().trim().min(1).max(60),
  unit: z.enum(UNITS),
  lowAt: amount.nullable().optional(),
  autoSoldOut: z.boolean().optional(),
  active: z.boolean().optional(),
  category: z.enum(CATEGORIES).nullable().optional(),
  supplier: z.string().trim().min(1).max(60).nullable().optional(),
  costFils: z.number().int().min(0).max(100_000_000).nullable().optional(),
  par: amount.nullable().optional(),
  pin,
});
export type StockItemInput = z.infer<typeof StockItemInput>;

export const StockAction = z.discriminatedUnion("action", [
  StockItemInput.extend({ action: z.literal("item") }),
  z.object({ action: z.literal("recipe"), itemId: uuid, lines: z.array(z.object({ stockId: uuid, qty: amount.refine((n) => n > 0) })).max(30), pin }),
  z.object({ action: z.enum(["receive", "waste"]), stockId: uuid, qty: amount.refine((n) => n > 0), note: z.string().trim().max(120).optional() }),
  z.object({ action: z.literal("count"), stockId: uuid, counted: amount, note: z.string().trim().max(120).optional(), pin }),
]);
export type StockAction = z.infer<typeof StockAction>;

export const round3 = (n: number) => Math.round(n * 1000) / 1000;

/** How much of each stock item a round uses: every line's quantity times its dish's recipe. */
export function usageOf(lines: readonly { itemId: string | null; qty: number }[], recipes: readonly RecipeLine[]): Map<string, number> {
  const use = new Map<string, number>();
  for (const l of lines) {
    if (!l.itemId) continue;
    for (const r of recipes) if (r.itemId === l.itemId) use.set(r.stockId, round3((use.get(r.stockId) ?? 0) + r.qty * l.qty));
  }
  return use;
}

export const isLow = (s: Pick<StockItem, "onHand" | "lowAt" | "active">) => s.active && s.lowAt !== null && s.onHand <= s.lowAt;
export const isOut = (s: Pick<StockItem, "onHand" | "active">) => s.active && s.onHand <= 0;

/** The change a move makes: receive adds, waste takes away, a count sets the shelf to what was counted. */
export function moveDelta(kind: Exclude<MoveKind, "sale">, qty: number, onHand: number): number {
  if (kind === "receive") return round3(qty);
  if (kind === "waste") return round3(-qty);
  return round3(qty - onHand);
}

/** Dishes to mark sold out: those whose recipe uses an item that ran out and is set to sell out by itself. */
export function soldOutDishes(stock: readonly StockItem[], recipes: readonly RecipeLine[]): string[] {
  const out = new Set(stock.filter((s) => s.autoSoldOut && isOut(s)).map((s) => s.id));
  return [...new Set(recipes.filter((r) => out.has(r.stockId)).map((r) => r.itemId))];
}

/** "1,250 g" / "12 pcs" / "0.5 l": up to three decimals, no trailing zeros. */
export const qtyText = (n: number, unit: string) => `${round3(n).toLocaleString("en-GB", { maximumFractionDigits: 3 })} ${unit}`;

/** How many units the cost is quoted for: a kilogram's worth of grams, a litre's worth of millilitres, else one. */
export const costPer = (unit: Unit) => (unit === "g" || unit === "ml" ? 1000 : 1);

export type BuyLine = { item: StockItem; need: number | null; costFils: number | null };
/**
 * The shopping list: active items under their "order up to" (asks for the difference), or at/under their low level
 * with no "order up to" (the amount is left to the buyer). Grouped by supplier, the unnamed group last.
 */
export function shoppingList(items: readonly StockItem[]): { supplier: string | null; lines: BuyLine[]; totalFils: number | null }[] {
  const groups = new Map<string | null, BuyLine[]>();
  for (const s of items) {
    if (!s.active) continue;
    const par = s.par ?? null;
    let need: number | null;
    if (par !== null && s.onHand < par) need = round3(par - Math.max(0, s.onHand));
    else if (par === null && (isLow(s) || isOut(s))) need = null;
    else continue;
    const costFils = need !== null && s.costFils != null ? Math.round((need / costPer(s.unit)) * s.costFils) : null;
    const key = s.supplier?.trim() || null;
    groups.set(key, [...(groups.get(key) ?? []), { item: s, need, costFils }]);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => (a === null ? 1 : b === null ? -1 : a.localeCompare(b)))
    .map(([supplier, lines]) => ({ supplier, lines, totalFils: lines.every((l) => l.costFils !== null) ? lines.reduce((n, l) => n + (l.costFils ?? 0), 0) : null }));
}

type DayMove = { stockId: string; kind: MoveKind; delta: number };
/** The supplies overview: counts, what to buy, and today's use, waste and deliveries with their cost where it is set. */
export function suppliesSummary(items: readonly StockItem[], today: readonly DayMove[], recipes: readonly RecipeLine[]) {
  const active = items.filter((s) => s.active);
  const byId = new Map(items.map((s) => [s.id, s]));
  const cost = (s: StockItem | undefined, qty: number) => (s && s.costFils != null ? Math.round((qty / costPer(s.unit)) * s.costFils) : null);
  const sum = (kind: MoveKind) => {
    const per = new Map<string, number>();
    for (const m of today) if (m.kind === kind) per.set(m.stockId, round3((per.get(m.stockId) ?? 0) + Math.abs(m.delta)));
    const lines = [...per.entries()].map(([id, qty]) => ({ item: byId.get(id), qty, costFils: cost(byId.get(id), qty) })).filter((l) => l.item) as { item: StockItem; qty: number; costFils: number | null }[];
    lines.sort((a, b) => (b.costFils ?? -1) - (a.costFils ?? -1) || b.qty - a.qty);
    const known = lines.filter((l) => l.costFils !== null);
    return { lines, costFils: known.reduce((n, l) => n + (l.costFils ?? 0), 0), costKnown: known.length === lines.length };
  };
  const buy = shoppingList(items);
  const buyLines = buy.flatMap((g) => g.lines);
  const withRecipe = new Set(recipes.map((r) => r.stockId));
  return {
    total: active.length,
    out: active.filter(isOut).length,
    low: active.filter((s) => isLow(s) && !isOut(s)).length,
    toBuy: buyLines.length,
    toBuyFils: buyLines.reduce((n, l) => n + (l.costFils ?? 0), 0),
    toBuyCostKnown: buyLines.every((l) => l.costFils !== null),
    stockValueFils: active.reduce((n, s) => n + (cost(s, Math.max(0, s.onHand)) ?? 0), 0),
    noCost: active.filter((s) => s.costFils == null).length,
    noRecipe: active.filter((s) => !withRecipe.has(s.id)).length,
    used: sum("sale"), wasted: sum("waste"), received: sum("receive"),
  };
}
