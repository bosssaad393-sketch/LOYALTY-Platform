import { z } from "zod";
import { fail } from "@/lib/staffApi";
import { withBoard } from "@/lib/boardLock";
import { featureOn } from "@/lib/till/store";
import { managerApproval } from "@/lib/till/manager";
import { UNITS } from "@/lib/till/stock";
import { listStock, moveStock, saveStockItem } from "@/lib/till/stockDb";

const Row = z.object({ name: z.string().trim().min(1).max(60), unit: z.enum(UNITS), onHand: z.number().finite().min(0).max(1_000_000).nullable(), lowAt: z.number().finite().min(0).max(1_000_000).nullable() });
const Input = z.object({ rows: z.array(Row).min(1).max(400), pin: z.string().regex(/^\d{4,8}$/).optional() });

/**
 * Import the stock sheet: new names become stock items (with their low level), names that already exist are left as
 * they are, and every given quantity becomes a counted move so the history shows where it came from.
 * Needs a manager or owner (or their PIN), like adding an item. Only this venue's stock is read or written.
 */
export async function POST(request: Request) {
  return withBoard(async (staff) => {
    const parsed = Input.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail("Check the sheet: a name is needed on every row, amounts are numbers.");
    if (!(await featureOn(staff.venueId, "stock"))) return fail("Stock is switched off for the venue.", 403);
    const ok = await managerApproval(staff, parsed.data.pin, request);
    if (!ok.ok) return fail(ok.error, ok.status);
    const before = await listStock(staff.venueId);
    if (!before) return fail("Stock needs the update on the database first (migration 0051).", 409);
    const have = new Set(before.items.map((i) => i.name.toLowerCase()));
    let added = 0, existing = 0, counted = 0;
    for (const r of parsed.data.rows) {
      if (have.has(r.name.toLowerCase())) { existing++; continue; }
      const s = await saveStockItem(staff.venueId, { name: r.name, unit: r.unit, lowAt: r.lowAt, autoSoldOut: false });
      if (s === "ok") added++; else if (s === "duplicate") existing++;
    }
    const after = await listStock(staff.venueId);
    const byName = new Map((after?.items ?? []).map((i) => [i.name.toLowerCase(), i.id]));
    for (const r of parsed.data.rows) {
      const id = byName.get(r.name.toLowerCase());
      if (!id || r.onHand === null || have.has(r.name.toLowerCase())) continue;
      const m = await moveStock(staff.venueId, staff.id, id, "count", r.onHand, "Imported from the stock sheet");
      if (m.ok) counted++;
    }
    return Response.json({ added, existing, counted });
  });
}
