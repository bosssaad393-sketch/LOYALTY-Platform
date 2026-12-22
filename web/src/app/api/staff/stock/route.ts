import { fail } from "@/lib/staffApi";
import { withBoard } from "@/lib/boardLock";
import { db } from "@/lib/supabase";
import { featureOn } from "@/lib/till/store";
import { managerApproval } from "@/lib/till/manager";
import { StockAction } from "@/lib/till/stock";
import { listStock, moveStock, recentMoves, saveRecipe, saveStockItem, todaysMoves } from "@/lib/till/stockDb";

/** The stock page's data: items, recipes, the venue's dishes to give recipes to, and the last changes. */
async function view(venueId: string) {
  const stock = await listStock(venueId);
  if (!stock) return { ready: false, items: [], recipes: [], dishes: [], moves: [], today: [] };
  const dishes = ((await db().from("menu_items").select("id, name_en, name_ar, available").eq("venue_id", venueId).eq("active", true).order("sort")).data ?? []) as { id: string; name_en: string; name_ar: string | null; available: boolean }[];
  return { ready: true, ...stock, dishes: dishes.map((d) => ({ id: d.id, name: d.name_en, nameAr: d.name_ar, available: d.available })), moves: await recentMoves(venueId), today: await todaysMoves(venueId) };
}

export async function GET() {
  return withBoard(async (staff) => {
    if (!(await featureOn(staff.venueId, "stock"))) return fail("Stock is switched off for the venue.", 403);
    return Response.json(await view(staff.venueId), { headers: { "cache-control": "no-store" } });
  });
}

const NOT_READY = "Stock needs the update on the database first (migration 0051).";

/**
 * Receive a delivery or write off waste (any staff); add or change an item, set a dish's recipe or count the shelf
 * (a manager or owner, or their PIN). Every change is kept in stock_moves.
 */
export async function POST(request: Request) {
  return withBoard(async (staff) => {
    const parsed = StockAction.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail("Check the name, unit and amounts.");
    if (!(await featureOn(staff.venueId, "stock"))) return fail("Stock is switched off for the venue.", 403);
    const a = parsed.data;
    if (a.action === "item" || a.action === "recipe" || a.action === "count") {
      const ok = await managerApproval(staff, a.pin, request);
      if (!ok.ok) return fail(ok.error, ok.status);
    }
    if (a.action === "item") {
      const { action: _a, pin: _p, ...input } = a;
      void _a; void _p;
      const r = await saveStockItem(staff.venueId, input);
      if (r === "duplicate") return fail("There is already an item with that name.", 409);
      if (r === "not_found") return fail("Item not found.", 404);
      if (r === "not_ready") return fail(NOT_READY, 409);
    } else if (a.action === "recipe") {
      const r = await saveRecipe(staff.venueId, a.itemId, a.lines);
      if (r === "not_found") return fail("Dish not found.", 404);
      if (r === "bad_stock") return fail("Item not found.", 404);
      if (r === "not_ready") return fail(NOT_READY, 409);
    } else {
      const qty = a.action === "count" ? a.counted : a.qty;
      const r = await moveStock(staff.venueId, staff.id, a.stockId, a.action, qty, a.note ?? null);
      if (!r.ok) return r.reason === "not_ready" ? fail(NOT_READY, 409) : fail("Item not found.", 404);
    }
    return Response.json(await view(staff.venueId));
  });
}
