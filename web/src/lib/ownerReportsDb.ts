import "server-only";
import { db } from "./supabase";
import { must } from "./must";
import { allRows, inChunks } from "./ownerOrdersDb";
import { buildHr, buildInventory, buildRange, buildReports, type HrBill, type HrCall, type HrOrder, type HrPerson, type RBill, type RLine, type RShift, type RStaff } from "./ownerReports";
import { billFor, type Tax } from "./till/money";
import { costPer } from "./till/stock";
import { listStock } from "./till/stockDb";
import { adjustmentsOf, missing, venueTax } from "./till/store";

// Reads for the owner's Reports and HR pages. Reads only, every query scoped to the signed-in venue.

type Raw = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : null);
/** Midnight in Bahrain (UTC+3, no summer time) of a YYYY-MM-DD day, as an ISO time. */
export const dayIso = (day: string) => `${day}T00:00:00+03:00`;
export const isDay = (v: string | null): v is string => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

async function staffOf(venueId: string): Promise<(RStaff & { joinedAt: string; pinSetAt: string | null })[]> {
  const r = (must(await db().from("staff_users").select("id, name, role, active, created_at, pin_set_at").eq("venue_id", venueId).order("name")) ?? []) as Raw[];
  return r.map((s) => ({ id: String(s.id), name: String(s.name ?? "?"), role: String(s.role ?? "?"), active: s.active !== false, joinedAt: String(s.created_at), pinSetAt: str(s.pin_set_at) }));
}

async function shiftsIn(venueId: string, fromIso: string, toIso: string): Promise<RShift[]> {
  const r = await db().from("shifts").select("id, z_no, opened_at, closed_at, opened_by, closed_by, float_fils, counted_cash_fils").eq("venue_id", venueId).gte("opened_at", fromIso).lt("opened_at", toIso).order("opened_at");
  if (r.error) { if (missing(r.error)) return []; throw new Error(r.error.message); }
  return ((r.data ?? []) as Raw[]).map((s) => ({ id: String(s.id), zNo: Number(s.z_no), openedAt: String(s.opened_at), closedAt: str(s.closed_at), openedBy: str(s.opened_by), closedBy: str(s.closed_by), floatFils: Number(s.float_fils ?? 0), countedCashFils: s.counted_cash_fils == null ? null : Number(s.counted_cash_fils) }));
}

/** Paid bills closed in [from, to) with their dish lines (who entered and served each round) and their totals. */
async function billsIn(venueId: string, fromIso: string, toIso: string): Promise<{ bills: RBill[]; lines: RLine[] }> {
  const d = () => db();
  const tabs = await allRows<Raw>((f, t) => d().from("tabs").select("id, closed_at, closed_by, paid_method, covers, shift_id, card_id, vat_rate_bp, prices_include_vat").eq("venue_id", venueId).eq("status", "paid").gte("closed_at", fromIso).lt("closed_at", toIso).order("closed_at").range(f, t));
  const tabIds = tabs.map((x) => String(x.id));
  const orders = await inChunks(tabIds, (chunk) => allRows<Raw>((f, t) => d().from("orders").select("id, tab_id, status, created_by, served_by").eq("venue_id", venueId).in("tab_id", chunk).order("id").range(f, t)));
  const live = new Map(orders.filter((o) => o.status !== "cancelled").map((o) => [String(o.id), o]));
  const items = await inChunks([...live.keys()], (chunk) => allRows<Raw>((f, t) => d().from("order_items").select("order_id, item_id, name_en, name_ar, price_fils, qty").eq("venue_id", venueId).in("order_id", chunk).order("id").range(f, t)));
  const itemIds = [...new Set(items.map((i) => i.item_id).filter((x): x is string => typeof x === "string"))];
  const menu = await inChunks(itemIds, async (chunk) => (must(await d().from("menu_items").select("id, category_id").eq("venue_id", venueId).in("id", chunk)) ?? []) as Raw[]);
  const cats = new Map(((must(await d().from("menu_categories").select("id, name_en, name_ar").eq("venue_id", venueId)) ?? []) as Raw[]).map((c) => [String(c.id), c]));
  const sectionOf = new Map(menu.map((m) => [String(m.id), cats.get(String(m.category_id))]));
  const [adjustments, tax] = await Promise.all([inChunks(tabIds, (chunk) => adjustmentsOf(venueId, chunk)), venueTax(venueId)]);

  const linesFils = new Map<string, number>();
  const lines: RLine[] = items.map((i) => {
    const o = live.get(String(i.order_id))!;
    const tabId = String(o.tab_id), fils = Number(i.price_fils) * Number(i.qty);
    linesFils.set(tabId, (linesFils.get(tabId) ?? 0) + fils);
    const sec = typeof i.item_id === "string" ? sectionOf.get(i.item_id) : undefined;
    return { tabId, orderId: String(o.id), createdBy: str(o.created_by), servedBy: str(o.served_by), name: String(i.name_en), nameAr: str(i.name_ar), qty: Number(i.qty), fils, section: sec ? String(sec.name_en) : null, sectionAr: sec ? str(sec.name_ar) : null };
  });
  const bills: RBill[] = tabs.map((x) => {
    const id = String(x.id);
    const frozen: Tax = x.prices_include_vat === true || x.prices_include_vat === false ? { rateBp: (x.vat_rate_bp as number | null) ?? null, inclusive: x.prices_include_vat } : tax;
    const b = billFor(linesFils.get(id) ?? 0, adjustments.filter((a) => a.tabId === id && !a.removed), frozen);
    return { id, closedAt: String(x.closed_at), shiftId: str(x.shift_id), closedBy: str(x.closed_by), method: String(x.paid_method ?? "unknown"), covers: typeof x.covers === "number" ? x.covers : null, cardId: str(x.card_id), subtotalFils: b.subtotalFils, discountFils: b.discountFils, voidFils: b.voidFils, vatFils: b.vatFils, totalFils: b.totalFils };
  });
  return { bills, lines };
}

/** Names of the loyalty members behind these cards. Names only: no phone or e-mail leaves the database here. */
async function memberNames(venueId: string, cardIds: string[]): Promise<Map<string, string>> {
  const cards = await inChunks(cardIds, async (chunk) => (must(await db().from("cards").select("id, member_id").eq("venue_id", venueId).in("id", chunk)) ?? []) as Raw[]);
  const members = await inChunks([...new Set(cards.map((c) => String(c.member_id)))], async (chunk) => (must(await db().from("members").select("id, name").in("id", chunk)) ?? []) as Raw[]);
  const name = new Map(members.map((m) => [String(m.id), String(m.name ?? "?")]));
  return new Map(cards.map((c) => [String(c.id), name.get(String(c.member_id)) ?? "?"]));
}

async function inventoryIn(venueId: string, fromIso: string, toIso: string) {
  const stock = await listStock(venueId);
  if (!stock) return [];
  const r = await db().from("stock_moves").select("stock_id, kind, delta").eq("venue_id", venueId).gte("created_at", fromIso).lt("created_at", toIso).limit(20000);
  if (r.error) { if (missing(r.error)) return []; throw new Error(r.error.message); }
  return buildInventory(
    stock.items.filter((i) => i.active).map((i) => ({ id: i.id, name: i.name, unit: i.unit, onHand: i.onHand, costFils: i.costFils ?? null, per: costPer(i.unit) })),
    ((r.data ?? []) as Raw[]).map((m) => ({ stockId: String(m.stock_id), kind: String(m.kind), delta: Number(m.delta) })),
  );
}

export async function readReports(venueId: string, from: string, to: string) {
  const fromIso = dayIso(from), toIso = new Date(Date.parse(dayIso(to)) + 86_400_000).toISOString();
  const [{ bills, lines }, shifts, staff, inventory] = await Promise.all([billsIn(venueId, fromIso, toIso), shiftsIn(venueId, fromIso, toIso), staffOf(venueId), inventoryIn(venueId, fromIso, toIso)]);
  const names = await memberNames(venueId, [...new Set(bills.map((b) => b.cardId).filter((x): x is string => !!x))]);
  return { from, to, days: buildReports(bills, lines, shifts, staff), range: buildRange(bills, lines, staff, names), inventory };
}

export async function readHr(venueId: string, from: string, to: string) {
  const d = () => db();
  const fromIso = dayIso(from), toIso = new Date(Date.parse(dayIso(to)) + 86_400_000).toISOString();
  const [people, shifts, { bills }, orders, callsRaw] = await Promise.all([
    staffOf(venueId),
    shiftsIn(venueId, fromIso, toIso),
    billsIn(venueId, fromIso, toIso),
    allRows<Raw>((f, t) => d().from("orders").select("id, created_by, served_by, created_at, served_at, status").eq("venue_id", venueId).gte("created_at", fromIso).lt("created_at", toIso).order("id").range(f, t)),
    allRows<Raw>((f, t) => d().from("table_requests").select("handled_by, created_at, handled_at").eq("venue_id", venueId).gte("created_at", fromIso).lt("created_at", toIso).order("id").range(f, t)),
  ]);
  const live = orders.filter((o) => o.status !== "cancelled");
  const value = new Map<string, number>();
  const items = await inChunks(live.map((o) => String(o.id)), (chunk) => allRows<Raw>((f, t) => d().from("order_items").select("order_id, price_fils, qty").eq("venue_id", venueId).in("order_id", chunk).order("id").range(f, t)));
  for (const i of items) value.set(String(i.order_id), (value.get(String(i.order_id)) ?? 0) + Number(i.price_fils) * Number(i.qty));
  const hrOrders: HrOrder[] = live.map((o) => ({ id: String(o.id), createdBy: str(o.created_by), servedBy: str(o.served_by), createdAt: String(o.created_at), servedAt: str(o.served_at), fils: value.get(String(o.id)) ?? 0 }));
  const calls: HrCall[] = callsRaw.map((c) => ({ handledBy: str(c.handled_by), createdAt: String(c.created_at), handledAt: str(c.handled_at) }));
  const hrBills: HrBill[] = bills.map((b) => ({ closedBy: b.closedBy, closedAt: b.closedAt, totalFils: b.totalFils }));
  return { from, to, rows: buildHr(people as HrPerson[], hrOrders, calls, hrBills, shifts) };
}
