// Stock and recipes (migration 0051). Pure rules, safe in the browser.
// A served round takes its dishes' recipes off stock; staff receive deliveries, write off waste and count the shelf.
import { z } from "zod";

export const UNITS = ["pcs", "g", "kg", "ml", "l", "pack"] as const;
export type Unit = (typeof UNITS)[number];
export type StockItem = { id: string; name: string; unit: Unit; onHand: number; lowAt: number | null; autoSoldOut: boolean; active: boolean };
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
