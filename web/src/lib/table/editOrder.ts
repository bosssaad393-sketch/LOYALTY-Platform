import "server-only";
import { db } from "../supabase";
import { recordNotice } from "./notice";

// Staff change a round that is not served yet: a dish's quantity up or down (up to 20, the order_items limit), or a dish
// taken off (Saad, 22 Dec 2026: staff must be able to add to an order that came in). Other dishes = a new round. The kitchen gets a CHANGED slip with only what differs. Venue-filtered throughout.

export type Edit = { lineId: string; qty: number }; // qty 0 = take the dish off
const MAX_QTY = 20;

export async function editOrder(venueId: string, staffId: string, orderId: string, edits: Edit[]): Promise<"ok" | "not_found" | "closed" | "nothing"> {
  const o = ((await db().from("orders").select("id, table_id, tab_id, status, created_at").eq("id", orderId).eq("venue_id", venueId).maybeSingle()).data ?? null) as { id: string; table_id: string; tab_id: string; status: string; created_at: string } | null;
  if (!o) return "not_found";
  if (o.status !== "new" && o.status !== "accepted") return "closed";
  const tab = ((await db().from("tabs").select("status").eq("id", o.tab_id).eq("venue_id", venueId).maybeSingle()).data ?? null) as { status: string } | null;
  if (!tab || tab.status !== "open") return "closed";
  const lines = ((await db().from("order_items").select("id, name_en, name_ar, qty").eq("order_id", orderId).eq("venue_id", venueId)).data ?? []) as { id: string; name_en: string; name_ar: string | null; qty: number }[];
  const byId = new Map(lines.map((l) => [l.id, l]));
  const removed: { name: string; nameAr: string | null; qty: number }[] = [];
  const changed: { name: string; nameAr: string | null; from: number; to: number }[] = [];
  for (const e of edits) {
    const l = byId.get(e.lineId);
    if (!l || !Number.isInteger(e.qty) || e.qty < 0 || e.qty === l.qty) continue;
    if (e.qty > MAX_QTY) continue;
    if (e.qty === 0) {
      if ((await db().from("order_items").delete().eq("id", l.id).eq("venue_id", venueId).eq("order_id", orderId)).error) continue;
      removed.push({ name: l.name_en, nameAr: l.name_ar, qty: l.qty });
    } else {
      if ((await db().from("order_items").update({ qty: e.qty }).eq("id", l.id).eq("venue_id", venueId).eq("order_id", orderId)).error) continue;
      changed.push({ name: l.name_en, nameAr: l.name_ar, from: l.qty, to: e.qty });
    }
  }
  if (!removed.length && !changed.length) return "nothing";
  // A round with nothing left is cancelled, like the cancel button does.
  if (removed.length === lines.length) await db().from("orders").update({ status: "cancelled" }).eq("id", orderId).eq("venue_id", venueId);
  const label = ((await db().from("venue_tables").select("label").eq("id", o.table_id).eq("venue_id", venueId).maybeSingle()).data ?? null) as { label: string } | null;
  await recordNotice(venueId, staffId, { kind: "changed", table: label?.label ?? "?", round: null, added: [], removed, changed });
  return "ok";
}
