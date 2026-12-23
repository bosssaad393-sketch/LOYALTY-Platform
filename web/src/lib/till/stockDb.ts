import "server-only";
import { optionUsage, type LineOption } from "../table/rules";
import { db } from "../supabase";
import { featureOn, missing } from "./store";
import { isLow, moveDelta, round3, soldOutDishes, usageOf, type MoveKind, type RecipeLine, type StockItem, type StockItemInput, type Unit } from "./stock";

// Stock and recipes in the database (0051). Every read and write is filtered by the signed-in staff member's venue.
// On a database without 0051 the reads answer "not ready" / nothing and serving a round works exactly as before.

type Raw = Record<string, unknown>;
type DbError = { code?: string; message?: string } | null;
const num = (v: unknown) => round3(Number(v ?? 0) || 0);

const itemOf = (r: Raw): StockItem => ({
  id: String(r.id), name: String(r.name), unit: String(r.unit) as Unit, onHand: num(r.on_hand), lowAt: r.low_at === null || r.low_at === undefined ? null : num(r.low_at),
  autoSoldOut: r.auto_sold_out !== false, active: r.active !== false,
  category: (r.category as StockItem["category"]) ?? null, supplier: (r.supplier as string | null) ?? null,
  costFils: r.cost_fils === null || r.cost_fils === undefined ? null : Number(r.cost_fils), par: r.par === null || r.par === undefined ? null : num(r.par),
});
const BASE_COLS = "id, name, unit, on_hand, low_at, auto_sold_out, active";
const recipeOf = (r: Raw): RecipeLine => ({ itemId: String(r.item_id), stockId: String(r.stock_id), qty: num(r.qty) });

function rowsOr(r: { data: unknown; error: DbError }): Raw[] | null {
  if (r.error) {
    if (missing(r.error)) return null;
    throw new Error(r.error.message ?? "database error");
  }
  return (r.data ?? []) as Raw[];
}

/** The venue's stock and every dish's recipe, or null on a database without 0051. */
export async function listStock(venueId: string): Promise<{ items: StockItem[]; recipes: RecipeLine[] } | null> {
  // 0065's columns when the database has them, else the 0051 ones.
  const full = await db().from("stock_items").select(`${BASE_COLS}, category, supplier, cost_fils, par`).eq("venue_id", venueId).order("name");
  const items = full.error && missing(full.error) ? rowsOr(await db().from("stock_items").select(BASE_COLS).eq("venue_id", venueId).order("name")) : rowsOr(full);
  if (!items) return null;
  const recipes = rowsOr(await db().from("recipe_lines").select("item_id, stock_id, qty").eq("venue_id", venueId)) ?? [];
  return { items: items.map(itemOf), recipes: recipes.map(recipeOf) };
}

/** How many items are at or under their low level (the till's warning). 0 when stock is off or not set up. */
export async function lowStockCount(venueId: string): Promise<number> {
  try {
    const r = await db().from("stock_items").select("on_hand, low_at, active").eq("venue_id", venueId).eq("active", true);
    if (r.error) return 0;
    return ((r.data ?? []) as Raw[]).map((x) => itemOf({ ...x, id: "", name: "", unit: "pcs" })).filter(isLow).length;
  } catch {
    return 0;
  }
}

/** Adds an item or changes one (name, unit, low level, sells out by itself, active). */
export async function saveStockItem(venueId: string, input: StockItemInput): Promise<"ok" | "not_found" | "duplicate" | "not_ready"> {
  const fields: Raw = { name: input.name, unit: input.unit };
  if (input.lowAt !== undefined) fields.low_at = input.lowAt;
  if (input.autoSoldOut !== undefined) fields.auto_sold_out = input.autoSoldOut;
  if (input.active !== undefined) fields.active = input.active;
  if (input.category !== undefined) fields.category = input.category;
  if (input.supplier !== undefined) fields.supplier = input.supplier;
  if (input.costFils !== undefined) fields.cost_fils = input.costFils;
  if (input.par !== undefined) fields.par = input.par;
  const r = input.id
    ? await db().from("stock_items").update(fields).eq("id", input.id).eq("venue_id", venueId).select("id")
    : await db().from("stock_items").insert({ ...fields, venue_id: venueId }).select("id");
  if (r.error) {
    if (missing(r.error)) return "not_ready";
    if (r.error.code === "23505") return "duplicate";
    throw new Error(r.error.message);
  }
  return ((r.data ?? []) as unknown[]).length ? "ok" : "not_found";
}

/** Replaces one dish's recipe. The dish and every stock item must be the venue's own. */
export async function saveRecipe(venueId: string, itemId: string, lines: { stockId: string; qty: number }[]): Promise<"ok" | "not_found" | "bad_stock" | "not_ready"> {
  const dish = await db().from("menu_items").select("id").eq("id", itemId).eq("venue_id", venueId).maybeSingle();
  if (!dish.data) return "not_found";
  const wanted = [...new Map(lines.map((l) => [l.stockId, l])).values()];
  if (wanted.length) {
    const own = rowsOr(await db().from("stock_items").select("id").eq("venue_id", venueId).in("id", wanted.map((l) => l.stockId)));
    if (!own) return "not_ready";
    if (own.length !== wanted.length) return "bad_stock";
  }
  const del = await db().from("recipe_lines").delete().eq("venue_id", venueId).eq("item_id", itemId);
  if (del.error) {
    if (missing(del.error)) return "not_ready";
    throw new Error(del.error.message);
  }
  if (wanted.length) {
    const ins = await db().from("recipe_lines").insert(wanted.map((l) => ({ venue_id: venueId, item_id: itemId, stock_id: l.stockId, qty: l.qty })));
    if (ins.error) throw new Error(ins.error.message);
  }
  return "ok";
}

/**
 * Changes what is on hand by delta, safely when two tills do it at once: the update only lands if nobody changed the
 * row since it was read, else it reads again (a few times). Answers the new amount, or null for an unknown item.
 */
async function applyDelta(venueId: string, stockId: string, delta: number): Promise<number | null> {
  for (let i = 0; i < 6; i++) {
    const cur = await db().from("stock_items").select("on_hand").eq("id", stockId).eq("venue_id", venueId).maybeSingle();
    if (cur.error || !cur.data) return null;
    const raw = (cur.data as Raw).on_hand;
    const next = round3(num(raw) + delta);
    const up = await db().from("stock_items").update({ on_hand: next }).eq("id", stockId).eq("venue_id", venueId).eq("on_hand", raw as string).select("id");
    if (up.error) throw new Error(up.error.message);
    if (((up.data ?? []) as unknown[]).length) return next;
  }
  throw new Error("stock is busy, try again");
}

/**
 * One stock move through the database function (0055): on_hand and the log change together with the row locked, so two
 * tills at once cannot leave them apart. "old" = a database without 0055 (the caller then does it the old way).
 */
async function stockMoveRpc(venueId: string, stockId: string, kind: MoveKind, qty: number, orderId: string | null, note: string | null, staffId: string | null): Promise<number | null | "old"> {
  const r = await db().rpc("stock_move", { p_venue: venueId, p_stock: stockId, p_kind: kind, p_qty: qty, p_order: orderId, p_note: note, p_staff: staffId });
  if (r.error) {
    if (r.error.code === "42883" || r.error.code === "PGRST202" || /could not find the function/i.test(r.error.message ?? "")) return "old";
    if (missing(r.error)) return "old";
    throw new Error(r.error.message);
  }
  return r.data === null || r.data === undefined ? null : num(r.data);
}

/** A delivery received, waste written off, or a shelf count. Logged with who did it. */
export async function moveStock(venueId: string, staffId: string, stockId: string, kind: Exclude<MoveKind, "sale">, qty: number, note: string | null): Promise<{ ok: true; onHand: number } | { ok: false; reason: "not_found" | "not_ready" }> {
  const fast = await stockMoveRpc(venueId, stockId, kind, qty, null, note || null, staffId);
  if (fast === null) return { ok: false, reason: "not_found" };
  if (fast !== "old") {
    if (fast <= 0) await autoSoldOut(venueId);
    return { ok: true, onHand: fast };
  }
  const cur = await db().from("stock_items").select("on_hand").eq("id", stockId).eq("venue_id", venueId).maybeSingle();
  if (cur.error) return { ok: false, reason: missing(cur.error) ? "not_ready" : "not_found" };
  if (!cur.data) return { ok: false, reason: "not_found" };
  const delta = moveDelta(kind, qty, num((cur.data as Raw).on_hand));
  const onHand = await applyDelta(venueId, stockId, delta);
  if (onHand === null) return { ok: false, reason: "not_found" };
  await db().from("stock_moves").insert({ venue_id: venueId, stock_id: stockId, kind, delta, note: note || null, staff_id: staffId });
  if (onHand <= 0) await autoSoldOut(venueId);
  return { ok: true, onHand };
}

/** Marks sold out the dishes whose recipe uses an item that ran out (only items set to do that). */
async function autoSoldOut(venueId: string): Promise<void> {
  const all = await listStock(venueId);
  if (!all) return;
  const dishes = soldOutDishes(all.items, all.recipes);
  if (dishes.length) await db().from("menu_items").update({ available: false }).eq("venue_id", venueId).in("id", dishes);
}

/**
 * A round was served: its dishes' recipes come off stock, once per round (a second serve, or the same round served from
 * two screens, changes nothing). Best effort: stock never stops a round being served.
 */
export async function serveStock(venueId: string, orderId: string, staffId: string | null): Promise<void> {
  try {
    if (!(await featureOn(venueId, "stock"))) return;
    const recipes = rowsOr(await db().from("recipe_lines").select("item_id, stock_id, qty").eq("venue_id", venueId)) ?? [];
    // With options as data (0063), extras that use stock (a Halloumi extra = 40 g) come off too.
    const withOpts = await db().from("order_items").select("item_id, qty, options").eq("venue_id", venueId).eq("order_id", orderId);
    const lines = ((withOpts.error ? (await db().from("order_items").select("item_id, qty").eq("venue_id", venueId).eq("order_id", orderId)).data : withOpts.data) ?? []) as Raw[];
    const use = usageOf(lines.map((l) => ({ itemId: (l.item_id as string | null) ?? null, qty: Number(l.qty) || 0 })), recipes.map(recipeOf));
    for (const [stockId, qty] of optionUsage(lines.map((l) => ({ qty: Number(l.qty) || 0, options: (l.options as LineOption[] | null) ?? null })))) use.set(stockId, (use.get(stockId) ?? 0) + qty);
    if (!use.size) return;
    const done = new Set((((await db().from("stock_moves").select("stock_id").eq("venue_id", venueId).eq("order_id", orderId).eq("kind", "sale")).data ?? []) as Raw[]).map((m) => String(m.stock_id)));
    let ranOut = false;
    for (const [stockId, qty] of use) {
      if (done.has(stockId)) continue;
      const fast = await stockMoveRpc(venueId, stockId, "sale", qty, orderId, null, staffId);
      if (fast !== "old") {
        if (fast !== null && fast <= 0) ranOut = true;
        continue;
      }
      // The move first: the unique index lets only one screen take this round off this item.
      const mv = await db().from("stock_moves").insert({ venue_id: venueId, stock_id: stockId, kind: "sale", delta: -qty, order_id: orderId, staff_id: staffId });
      if (mv.error) continue;
      const left = await applyDelta(venueId, stockId, -qty);
      if (left !== null && left <= 0) ranOut = true;
    }
    if (ranOut) await autoSoldOut(venueId);
  } catch (e) {
    console.error("stock after serve failed", e instanceof Error ? e.message : String(e));
  }
}

export type StockMoveView = { id: string; stockId: string; kind: MoveKind; delta: number; note: string | null; at: string };

/** The last changes, newest first, for the stock page. */
export async function recentMoves(venueId: string, limit = 60): Promise<StockMoveView[]> {
  const r = rowsOr(await db().from("stock_moves").select("id, stock_id, kind, delta, note, created_at").eq("venue_id", venueId).order("created_at", { ascending: false }).limit(limit)) ?? [];
  return r.map((m) => ({ id: String(m.id), stockId: String(m.stock_id), kind: m.kind as MoveKind, delta: num(m.delta), note: (m.note as string | null) ?? null, at: String(m.created_at) }));
}

/** Every stock change since midnight in Bahrain (UTC+3, no summer time): the supplies overview adds them up. */
export async function todaysMoves(venueId: string, now = new Date()): Promise<StockMoveView[]> {
  const day = now.toLocaleDateString("en-CA", { timeZone: "Asia/Bahrain" });
  const r = rowsOr(await db().from("stock_moves").select("id, stock_id, kind, delta, note, created_at").eq("venue_id", venueId).gte("created_at", `${day}T00:00:00+03:00`).order("created_at", { ascending: false }).limit(5000)) ?? [];
  return r.map((m) => ({ id: String(m.id), stockId: String(m.stock_id), kind: m.kind as MoveKind, delta: num(m.delta), note: (m.note as string | null) ?? null, at: String(m.created_at) }));
}
