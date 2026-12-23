import "server-only";
import { must } from "../must";
import { db } from "../supabase";
import { actOnOrder } from "./db";
import { recentNotices } from "./notice";
import { missing } from "../till/store";
import { ownNote, type LineOption } from "./rules";
import { KITCHEN_RECALL_MIN, roundNumbers, type KitchenOrder } from "./kitchen";

// The kitchen screen's reads and writes (lib/table/kitchen.ts says what it is for). Every query is filtered by the
// signed-in person's venue. A database without 0047 has no dish ticks: the screen then marks whole rounds ready.

type OrderRow = { id: string; tab_id: string; table_id: string; status: string; source: string; created_at: string; accepted_at: string | null; ready_at: string | null; held?: boolean | null };
type LineRow = { id: string; order_id: string; item_id: string | null; name_en: string; name_ar: string | null; qty: number; note: string | null; done_at?: string | null; options?: LineOption[] | null; seat?: number | null };

const LINE_COLUMNS = "id, order_id, item_id, name_en, name_ar, qty, note";
const noMarks = (e: { message?: string } | null) => Boolean(e?.message?.includes("done_at") || e?.message?.includes("done_by"));

/** The order lines of these rounds, and whether this database can tick dishes (0047). */
async function lines(venueId: string, orderIds: string[]): Promise<{ rows: LineRow[]; marks: boolean }> {
  if (!orderIds.length) return { rows: [], marks: true };
  // The options as data and the seat (0063) come along when the database has them.
  const extras = await db().from("order_items").select(`${LINE_COLUMNS}, done_at, options, seat`).eq("venue_id", venueId).in("order_id", orderIds);
  if (!extras.error) return { rows: extras.data as LineRow[], marks: true };
  const first = await db().from("order_items").select(`${LINE_COLUMNS}, done_at`).eq("venue_id", venueId).in("order_id", orderIds);
  if (!noMarks(first.error)) return { rows: must(first) as LineRow[], marks: true };
  return { rows: must(await db().from("order_items").select(LINE_COLUMNS).eq("venue_id", venueId).in("order_id", orderIds)) as LineRow[], marks: false };
}

export async function readKitchen(venueId: string, nowMs = Date.now()) {
  const tabs = must(await db().from("tabs").select("id").eq("venue_id", venueId).eq("status", "open")) as { id: string }[];
  const tabIds = tabs.map((t) => t.id);
  const cols = "id, tab_id, table_id, status, source, created_at, accepted_at, ready_at";
  // Held rounds (Hold & Fire, 0063) come along when the database has the column.
  const readOrders = async () => {
    const r = await db().from("orders").select(`${cols}, held`).eq("venue_id", venueId).in("tab_id", tabIds).order("created_at");
    if (!r.error || !missing(r.error)) return must(r) as OrderRow[];
    return must(await db().from("orders").select(cols).eq("venue_id", venueId).in("tab_id", tabIds).order("created_at")) as OrderRow[];
  };
  const all = tabIds.length ? await readOrders() : [];
  const since = new Date(nowMs - KITCHEN_RECALL_MIN * 60_000).toISOString();
  // Being made, and rounds made in the last few minutes (for Undo). Served and cancelled ones are the waiters' business.
  const shown = all.filter((o) => o.status === "new" || o.status === "accepted" || (o.status === "ready" && (o.ready_at ?? "") >= since));
  const tableIds = [...new Set(shown.map((o) => o.table_id))];
  // Every table these rounds came from, active or not (a pick-up or delivery order sits on a hidden one).
  const tables = tableIds.length ? (must(await db().from("venue_tables").select("id, label").eq("venue_id", venueId).in("id", tableIds)) as { id: string; label: string }[]) : [];
  const labelOf = new Map(tables.map((t) => [t.id, t.label]));
  const { rows, marks } = await lines(venueId, shown.map((o) => o.id));
  const items = must(await db().from("menu_items").select("id, category_id").eq("venue_id", venueId)) as { id: string; category_id: string }[];
  const catOf = new Map(items.map((i) => [i.id, i.category_id]));
  const categories = must(await db().from("menu_categories").select("id, name_en, name_ar, sort").eq("venue_id", venueId).eq("active", true).order("sort")) as { id: string; name_en: string; name_ar: string | null }[];
  const nos = roundNumbers(all.map((o) => ({ id: o.id, tab: o.tab_id, at: o.created_at, status: o.status })));

  const orders: KitchenOrder[] = shown.map((o) => ({
    id: o.id,
    table: labelOf.get(o.table_id) ?? "?",
    status: o.status as KitchenOrder["status"],
    source: o.source,
    at: o.created_at,
    acceptedAt: o.accepted_at,
    readyAt: o.ready_at,
    no: nos.get(o.id) ?? 1,
    ...(o.held ? { held: true } : {}),
    lines: rows.filter((l) => l.order_id === o.id).map((l) => ({
      id: l.id, name: l.name_en, nameAr: l.name_ar, qty: l.qty,
      // With options as data (0063) the note keeps only what staff typed; the options are drawn on their own lines.
      note: ownNote(l.note, l.options), ...(l.options?.length ? { options: l.options } : {}), ...(l.seat ? { seat: l.seat } : {}),
      // An extra made at another station is its own line there (rules.priceCart).
      cat: (l.item_id && catOf.get(l.item_id)) || l.options?.find((x) => x.cat)?.cat || null,
      // Without dish ticks, a ready round counts as all made.
      done: marks ? Boolean(l.done_at) : o.status === "ready",
    })),
  }));
  return { now: new Date(nowMs).toISOString(), marks, orders, notices: await recentNotices(venueId), sections: categories.map((c) => ({ id: c.id, name: c.name_en, nameAr: c.name_ar })) };
}

export type KitchenResult = "ok" | "not_found" | "not_allowed" | "changed";

/**
 * Start: the round is being made (the waiters' board shows Preparing, the guest's phone "being prepared"). Unlike the
 * board's Accept it promises the guest no time, so ready_minutes stays empty. Only from new, only in this venue.
 */
export async function kitchenStart(venueId: string, orderId: string, staffId: string): Promise<KitchenResult> {
  const order = must(await db().from("orders").select("id, status").eq("id", orderId).eq("venue_id", venueId).maybeSingle()) as { status: string } | null;
  if (!order) return "not_found";
  if (order.status !== "new") return order.status === "accepted" ? "ok" : "not_allowed";
  const save = (p: Record<string, unknown>) => db().from("orders").update(p).eq("id", orderId).eq("venue_id", venueId).eq("status", "new").select("id");
  const at = new Date().toISOString();
  let saved = await save({ status: "accepted", accepted_at: at, accepted_by: staffId });
  // A database without 0035 has no accepted_by.
  if (saved.error?.message?.includes("accepted_by")) saved = await save({ status: "accepted", accepted_at: at });
  return (must(saved) as unknown[]).length ? "ok" : "changed";
}

/** A ready round goes back to being made (a tick taken back). Only from ready, only in this venue. */
async function recall(venueId: string, orderId: string): Promise<void> {
  await db().from("orders").update({ status: "accepted", ready_at: null }).eq("id", orderId).eq("venue_id", venueId).eq("status", "ready");
}

/**
 * Ticks (or unticks) dishes of one round. A round still new is started by the first tick. When every dish of the round is
 * ticked it turns ready; an untick on a ready round sends it back to being made. Lines of other rounds are ignored.
 */
export async function kitchenMark(venueId: string, orderId: string, lineIds: string[], done: boolean, staffId: string): Promise<KitchenResult> {
  const order = must(await db().from("orders").select("id, status").eq("id", orderId).eq("venue_id", venueId).maybeSingle()) as { status: string } | null;
  if (!order) return "not_found";
  if (order.status === "served" || order.status === "cancelled") return "not_allowed";
  if (done && order.status === "new") {
    const r = await kitchenStart(venueId, orderId, staffId);
    if (r !== "ok" && r !== "changed") return r;
  }

  const patch = done ? { done_at: new Date().toISOString(), done_by: staffId } : { done_at: null, done_by: null };
  const saved = await db().from("order_items").update(patch).eq("venue_id", venueId).eq("order_id", orderId).in("id", lineIds).select("id");
  const marks = !noMarks(saved.error);
  if (marks) must(saved);

  // Without dish ticks (no 0047 yet): "Ready" readies the whole round, Undo takes it back.
  let allDone: boolean;
  if (marks) {
    const rest = must(await db().from("order_items").select("id, done_at").eq("venue_id", venueId).eq("order_id", orderId)) as { done_at: string | null }[];
    allDone = rest.length > 0 && rest.every((l) => l.done_at);
  } else allDone = done;

  if (allDone) {
    const r = await actOnOrder(venueId, orderId, "ready", undefined, staffId);
    return r === "not_allowed" ? "ok" : r; // already ready
  }
  if (!done) await recall(venueId, orderId);
  return "ok";
}
