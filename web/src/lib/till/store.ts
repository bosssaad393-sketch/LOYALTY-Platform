import "server-only";
import { must } from "../must";
import { db } from "../supabase";
import { featureFlags, type FeatureFlags } from "./features";
import { billFor, shiftTotals, type Adjustment, type Bill, type Tax } from "./money";

// The till's money in the database (migration 0048). Every read and write is scoped to the venue of the signed-in staff.
// A database without 0048 answers "missing table / column": the till then works exactly as before (no VAT, no
// discounts, no split payments, no shifts) instead of breaking.

type DbError = { code?: string; message?: string } | null;
export const missing = (e: DbError) =>
  !!e && (e.code === "42P01" || e.code === "42703" || e.code === "PGRST204" || e.code === "PGRST205" || /does not exist|schema cache/i.test(e.message ?? ""));

/** Rows, or [] when the table is not there yet. Any other error is thrown. */
async function rows<T>(q: PromiseLike<{ data: unknown; error: DbError }>): Promise<T[]> {
  const r = await q;
  if (r.error) {
    if (missing(r.error)) return [];
    throw new Error(r.error.message ?? "database error");
  }
  return (r.data ?? []) as T[];
}

export type VenueTax = Tax & { vatNumber: string | null; header: string | null; footer: string | null; features: FeatureFlags };

/** Bahrain VAT, 10%: used until the owner sets a rate (a rate of 0 set on purpose still means none). */
export const DEFAULT_VAT_BP = 1000;

export async function venueTax(venueId: string): Promise<VenueTax> {
  const [v] = await rows<{ vat_rate_bp: number | null; prices_include_vat: boolean | null; vat_number: string | null; receipt_header: string | null; receipt_footer: string | null; till_features: unknown }>(
    db().from("venues").select("vat_rate_bp, prices_include_vat, vat_number, receipt_header, receipt_footer, till_features").eq("id", venueId),
  );
  const features = featureFlags(v?.till_features);
  return {
    features,
    // VAT switched off = bills without VAT, whatever rate is stored.
    rateBp: features.vat ? v?.vat_rate_bp ?? DEFAULT_VAT_BP : null,
    inclusive: v?.prices_include_vat ?? true,
    vatNumber: v?.vat_number ?? null,
    header: v?.receipt_header ?? null,
    footer: v?.receipt_footer ?? null,
  };
}

/** Is this till module switched on for the venue (lib/till/features.ts)? */
export async function featureOn(venueId: string, key: keyof FeatureFlags): Promise<boolean> {
  return (await venueTax(venueId)).features[key];
}

type AdjRow = { id: string; tab_id: string; kind: "discount" | "void"; amount_fils: number | null; percent_bp: number | null; item_name: string | null; price_fils: number | null; qty: number | null; reason: string; removed_at: string | null; created_at: string; approved_by: string | null; order_item_id?: string | null };
const toAdj = (r: AdjRow, lapsed = false): Adjustment & { tabId: string; at: string; orderItemId: string | null } => ({
  id: r.id, tabId: r.tab_id, kind: r.kind, amountFils: r.amount_fils, percentBp: r.percent_bp, itemName: r.item_name, priceFils: r.price_fils, qty: r.qty, reason: r.reason, removed: !!r.removed_at || lapsed, at: r.created_at,
  orderItemId: r.order_item_id ?? null,
});

const ADJ_COLUMNS = "id, tab_id, kind, amount_fils, percent_bp, item_name, price_fils, qty, reason, removed_at, created_at, approved_by";

/**
 * The voids and discounts of some tabs. A void that names its dish line (0055) stops counting once that line's round is
 * cancelled: the dish is no longer on the bill, so taking it off again would undercharge.
 */
export async function adjustmentsOf(venueId: string, tabIds: string[]) {
  if (!tabIds.length) return [];
  const q = (cols: string) => db().from("tab_adjustments").select(cols).eq("venue_id", venueId).in("tab_id", tabIds).order("created_at");
  let r = await q(`${ADJ_COLUMNS}, order_item_id`);
  if (r.error && missing(r.error)) r = await q(ADJ_COLUMNS);
  if (r.error && !missing(r.error)) throw new Error(r.error.message ?? "database error");
  const list = r.error ? [] : ((r.data ?? []) as unknown as AdjRow[]);
  const linked = [...new Set(list.map((a) => a.order_item_id).filter((x): x is string => !!x))];
  const gone = new Set<string>();
  if (linked.length) {
    const items = must(await db().from("order_items").select("id, order_id").eq("venue_id", venueId).in("id", linked)) as { id: string; order_id: string }[];
    const orders = items.length ? (must(await db().from("orders").select("id, status").eq("venue_id", venueId).in("id", [...new Set(items.map((i) => i.order_id))])) as { id: string; status: string }[]) : [];
    const cancelled = new Set(orders.filter((o) => o.status === "cancelled").map((o) => o.id));
    for (const i of items) if (cancelled.has(i.order_id)) gone.add(i.id);
  }
  return list.map((a) => toAdj(a, a.kind === "void" && !!a.order_item_id && gone.has(a.order_item_id)));
}

export type TillPayment = { id: string; tabId: string; method: string; amountFils: number; tenderedFils: number | null; at: string; shiftId: string | null; tipFils: number; note: string | null };
type PayRow = { id: string; tab_id: string; method: string; amount_fils: number; tendered_fils: number | null; created_at: string; shift_id: string | null; tip_fils?: number | null; note?: string | null };
const PAY_COLUMNS = "id, tab_id, method, amount_fils, tendered_fils, created_at, shift_id";
export async function tillPaymentsOf(venueId: string, tabIds: string[]): Promise<TillPayment[]> {
  if (!tabIds.length) return [];
  const q = (cols: string) => db().from("till_payments").select(cols).eq("venue_id", venueId).in("tab_id", tabIds).order("created_at");
  // Tips and notes came with 0064: a database without them still gets the payments.
  let r = await q(`${PAY_COLUMNS}, tip_fils, note`);
  if (r.error && missing(r.error)) r = await q(PAY_COLUMNS);
  if (r.error && !missing(r.error)) throw new Error(r.error.message ?? "database error");
  const list = r.error ? [] : ((r.data ?? []) as unknown as PayRow[]);
  return list.map((p) => ({ id: p.id, tabId: p.tab_id, method: p.method, amountFils: p.amount_fils, tenderedFils: p.tendered_fils, at: p.created_at, shiftId: p.shift_id, tipFils: p.tip_fils ?? 0, note: p.note ?? null }));
}

/**
 * Should the till refuse to take money now? Yes when the venue uses shifts and none is open: X and Z reports count
 * only payments in a shift, so money taken now would be on no report (A to Z test, 22 Dec 2026).
 */
export async function payNeedsShift(venueId: string): Promise<boolean> {
  if (!(await featureOn(venueId, "shifts")) || !(await tillReady(venueId))) return false;
  // A venue that has never opened a shift keeps taking money as before (Roshinah, 22 Dec 2026: 22 payments, no shift yet).
  // The rule starts the day the venue opens its first shift.
  const ever = await db().from("shifts").select("id").eq("venue_id", venueId).limit(1);
  if (!ever.error && !(ever.data ?? []).length) return false;
  return !(await openShiftOf(venueId));
}

/** The bill of one tab from its live dish total, with its voids, discounts and the venue's VAT. */
export async function billOf(venueId: string, tabId: string, linesFils: number, tax?: Tax): Promise<{ bill: Bill; adjustments: Awaited<ReturnType<typeof adjustmentsOf>>; tillPaidFils: number }> {
  const [adjustments, paid, t] = await Promise.all([adjustmentsOf(venueId, [tabId]), tillPaymentsOf(venueId, [tabId]), tax ? Promise.resolve(tax) : venueTax(venueId)]);
  return { bill: billFor(linesFils, adjustments, t), adjustments, tillPaidFils: paid.reduce((s, p) => s + p.amountFils, 0) };
}

// ---- shifts ---------------------------------------------------------------------------------------------------------

export type ShiftRow = { id: string; z_no: number; opened_at: string; opened_by: string | null; float_fils: number; closed_at: string | null; closed_by: string | null; counted_cash_fils: number | null; note: string | null };
const SHIFT_COLUMNS = "id, z_no, opened_at, opened_by, float_fils, closed_at, closed_by, counted_cash_fils, note";

export async function openShiftOf(venueId: string): Promise<ShiftRow | null> {
  const [s] = await rows<ShiftRow>(db().from("shifts").select(SHIFT_COLUMNS).eq("venue_id", venueId).is("closed_at", null));
  return s ?? null;
}

/** False when the database has no shifts table yet (0048 not applied). */
export async function tillReady(venueId: string): Promise<boolean> {
  const r = await db().from("shifts").select("id").eq("venue_id", venueId).limit(1);
  return !r.error;
}

export async function openShift(venueId: string, staffId: string, floatFils: number): Promise<{ ok: true; shift: ShiftRow } | { ok: false; reason: "open" | "not_ready" }> {
  if (!(await tillReady(venueId))) return { ok: false, reason: "not_ready" };
  if (await openShiftOf(venueId)) return { ok: false, reason: "open" };
  const last = must(await db().from("shifts").select("z_no").eq("venue_id", venueId).order("z_no", { ascending: false }).limit(1)) as { z_no: number }[];
  const r = await db().from("shifts").insert({ venue_id: venueId, z_no: (last[0]?.z_no ?? 0) + 1, opened_by: staffId, float_fils: floatFils, opened_at: new Date().toISOString(), closed_at: null }).select(SHIFT_COLUMNS).single();
  // Another till opened one at the same moment (one open shift per venue).
  if (r.error?.code === "23505") return { ok: false, reason: "open" };
  const shift = must(r) as ShiftRow;
  // Money taken while no shift was open (a guest paid by card on their phone after closing time, or a till that never
  // opened one) goes into this shift, so every payment ends up in a Z report.
  must(await db().from("till_payments").update({ shift_id: shift.id }).eq("venue_id", venueId).is("shift_id", null).select("id"));
  must(await db().from("tabs").update({ shift_id: shift.id }).eq("venue_id", venueId).neq("status", "open").is("shift_id", null).not("receipt_no", "is", null).select("id"));
  return { ok: true, shift };
}

export async function cashMove(venueId: string, staffId: string, kind: "in" | "out", amountFils: number, reason: string): Promise<"ok" | "no_shift"> {
  const shift = await openShiftOf(venueId);
  if (!shift) return "no_shift";
  must(await db().from("cash_moves").insert({ venue_id: venueId, shift_id: shift.id, kind, amount_fils: amountFils, reason, staff_id: staffId, created_at: new Date().toISOString() }).select("id"));
  return "ok";
}

/** The X report (open shift) or Z report (closed shift). */
export async function shiftReport(venueId: string, shift: ShiftRow) {
  const payCols = (cols: string) => db().from("till_payments").select(cols).eq("venue_id", venueId).eq("shift_id", shift.id);
  let payQ = await payCols("method, amount_fils, tip_fils");
  if (payQ.error && missing(payQ.error)) payQ = await payCols("method, amount_fils");
  if (payQ.error && !missing(payQ.error)) throw new Error(payQ.error.message ?? "database error");
  const payments = (payQ.error ? [] : payQ.data ?? []) as unknown as { method: string; amount_fils: number; tip_fils?: number | null }[];
  // Debts paid back in this shift (0064); [] on a database without it.
  const debtPaid = await rows<{ method: string; amount_fils: number }>(db().from("till_account_payments").select("method, amount_fils").eq("venue_id", venueId).eq("shift_id", shift.id));
  const moves = await rows<{ kind: "in" | "out"; amount_fils: number; reason: string; created_at: string }>(db().from("cash_moves").select("kind, amount_fils, reason, created_at").eq("venue_id", venueId).eq("shift_id", shift.id).order("created_at"));
  const bills = await rows<{ id: string; total_fils: number | null; discount_fils: number | null; vat_fils: number | null }>(db().from("tabs").select("id, total_fils, discount_fils, vat_fils").eq("venue_id", venueId).eq("shift_id", shift.id));
  const voids = bills.length
    ? await rows<{ amount_fils: number | null }>(db().from("tab_adjustments").select("amount_fils").eq("venue_id", venueId).eq("kind", "void").is("removed_at", null).in("tab_id", bills.map((b) => b.id)))
    : [];
  // Card and BenefitPay paid by the guest on their phone (Tap) for bills closed in this shift.
  const online = bills.length
    ? await rows<{ amount_fils: number }>(db().from("payments").select("amount_fils").eq("venue_id", venueId).eq("status", "captured").in("tab_id", bills.map((b) => b.id)))
    : [];
  const totals = shiftTotals({
    floatFils: shift.float_fils,
    payments: payments.map((p) => ({ method: p.method, amountFils: p.amount_fils, tipFils: p.tip_fils ?? 0 })),
    debtPaid: debtPaid.map((d) => ({ method: d.method, amountFils: d.amount_fils })),
    onlineFils: online.reduce((s, p) => s + p.amount_fils, 0),
    moves: moves.map((m) => ({ kind: m.kind, amountFils: m.amount_fils })),
    bills: bills.map((b) => ({ totalFils: b.total_fils ?? 0, discountFils: b.discount_fils ?? 0, voidFils: 0, vatFils: b.vat_fils ?? 0 })),
    countedCashFils: shift.counted_cash_fils,
  });
  totals.voidFils = voids.reduce((s, v) => s + (v.amount_fils ?? 0), 0);
  return {
    shift: { id: shift.id, zNo: shift.z_no, openedAt: shift.opened_at, closedAt: shift.closed_at, note: shift.note },
    totals,
    moves: moves.map((m) => ({ kind: m.kind, amountFils: m.amount_fils, reason: m.reason, at: m.created_at })),
  };
}

/** Tables with a bill still open: a shift cannot close until every one is paid or closed (Saad, 22 Dec 2026). */
export async function openBillTables(venueId: string): Promise<string[]> {
  const tabs = await rows<{ table_id: string | null }>(db().from("tabs").select("table_id").eq("venue_id", venueId).eq("status", "open"));
  if (!tabs.length) return [];
  const ids = [...new Set(tabs.map((x) => x.table_id).filter((x): x is string => !!x))];
  const labels = ids.length ? await rows<{ id: string; label: string }>(db().from("venue_tables").select("id, label").eq("venue_id", venueId).in("id", ids)) : [];
  const name = new Map(labels.map((l) => [l.id, l.label]));
  return tabs.map((x) => (x.table_id ? name.get(x.table_id) ?? "?" : "?")).sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
}

export async function closeShift(venueId: string, staffId: string, countedCashFils: number, note: string | null): Promise<{ ok: true; report: Awaited<ReturnType<typeof shiftReport>> } | { ok: false; reason: "no_shift" } | { ok: false; reason: "open_bills"; tables: string[] }> {
  const shift = await openShiftOf(venueId);
  if (!shift) return { ok: false, reason: "no_shift" };
  const open = await openBillTables(venueId);
  if (open.length) return { ok: false, reason: "open_bills", tables: open };
  const now = new Date().toISOString();
  const closed = must(await db().from("shifts").update({ closed_at: now, closed_by: staffId, counted_cash_fils: countedCashFils, note }).eq("id", shift.id).eq("venue_id", venueId).is("closed_at", null).select(SHIFT_COLUMNS)) as ShiftRow[];
  if (!closed.length) return { ok: false, reason: "no_shift" };
  await db().from("audit_log").insert({ venue_id: venueId, actor: staffId, action: "shift_closed", detail: { z_no: shift.z_no, counted_cash_fils: countedCashFils } });
  return { ok: true, report: await shiftReport(venueId, closed[0]) };
}

export async function lastShifts(venueId: string, n = 10): Promise<ShiftRow[]> {
  return rows<ShiftRow>(db().from("shifts").select(SHIFT_COLUMNS).eq("venue_id", venueId).order("z_no", { ascending: false }).limit(n));
}

export async function shiftById(venueId: string, id: string): Promise<ShiftRow | null> {
  const [s] = await rows<ShiftRow>(db().from("shifts").select(SHIFT_COLUMNS).eq("venue_id", venueId).eq("id", id));
  return s ?? null;
}

// ---- adjustments ----------------------------------------------------------------------------------------------------

export type NewAdjustment =
  | { kind: "discount"; amountFils?: number; percentBp?: number; reason: string }
  | { kind: "void"; itemName: string; priceFils: number; qty: number; reason: string };

export async function addAdjustment(venueId: string, tabId: string, a: NewAdjustment, staffId: string, approvedBy: string): Promise<"ok" | "not_found" | "not_ready" | "too_many"> {
  const tab = must(await db().from("tabs").select("id").eq("id", tabId).eq("venue_id", venueId).eq("status", "open").maybeSingle());
  if (!tab) return "not_found";
  if (!(await tillReady(venueId))) return "not_ready";
  const row =
    a.kind === "discount"
      ? { kind: "discount", amount_fils: a.amountFils ?? null, percent_bp: a.percentBp ?? null, item_name: null, price_fils: null, qty: null }
      : { kind: "void", amount_fils: a.priceFils * a.qty, percent_bp: null, item_name: a.itemName, price_fils: a.priceFils, qty: a.qty };
  if (a.kind === "void") {
    // A dish can only be voided as many times as it is on the bill. The void is pinned to the exact dish lines it takes
    // off (0055), so two lines with the same name and price are never mixed up and a cancelled round drops its voids.
    const lines = (await dishesOnTab(venueId, tabId)).filter((l) => l.name === a.itemName && l.priceFils === a.priceFils);
    const earlier = (await adjustmentsOf(venueId, [tabId])).filter((x) => x.kind === "void" && !x.removed && x.itemName === a.itemName && x.priceFils === a.priceFils);
    const parts = allocateVoid(lines, earlier, a.qty);
    if (!parts) return "too_many";
    const base = { venue_id: venueId, tab_id: tabId, reason: a.reason, staff_id: staffId, approved_by: approvedBy, created_at: new Date().toISOString() };
    const pinned = parts.map((p) => ({ ...base, ...row, amount_fils: a.priceFils * p.qty, qty: p.qty, order_item_id: p.orderItemId }));
    const ins = await db().from("tab_adjustments").insert(pinned).select("id");
    // A database without 0055: one void row, matched by name and price as before.
    if (ins.error && missing(ins.error)) must(await db().from("tab_adjustments").insert({ ...base, ...row }).select("id"));
    else if (ins.error) throw new Error(ins.error.message);
  } else {
    must(await db().from("tab_adjustments").insert({ venue_id: venueId, tab_id: tabId, ...row, reason: a.reason, staff_id: staffId, approved_by: approvedBy, created_at: new Date().toISOString() }).select("id"));
  }
  await db().from("audit_log").insert({ venue_id: venueId, actor: approvedBy, action: a.kind === "void" ? "bill_void" : "bill_discount", detail: { tab: tabId, ...row, reason: a.reason, by: staffId } });
  return "ok";
}

/**
 * Splits a void of `qty` over the dish lines it can come off: lines with room left first, oldest first. Earlier voids
 * pinned to a line use up that line; older voids with no line (before 0055) use up room from the oldest lines.
 * null = not enough of the dish left on the bill.
 */
export function allocateVoid(
  lines: readonly { id: string; qty: number }[],
  earlier: readonly { orderItemId: string | null; qty: number | null }[],
  qty: number,
): { orderItemId: string; qty: number }[] | null {
  const room = new Map(lines.map((l) => [l.id, l.qty]));
  for (const v of earlier) if (v.orderItemId && room.has(v.orderItemId)) room.set(v.orderItemId, room.get(v.orderItemId)! - (v.qty ?? 0));
  let loose = earlier.filter((v) => !v.orderItemId || !room.has(v.orderItemId)).reduce((s, v) => s + (v.qty ?? 0), 0);
  for (const l of lines) {
    const take = Math.min(loose, Math.max(0, room.get(l.id)!));
    room.set(l.id, room.get(l.id)! - take);
    loose -= take;
  }
  if (loose > 0) return null;
  const out: { orderItemId: string; qty: number }[] = [];
  let left = qty;
  for (const l of lines) {
    if (!left) break;
    const take = Math.min(left, Math.max(0, room.get(l.id)!));
    if (take > 0) out.push({ orderItemId: l.id, qty: take });
    left -= take;
  }
  return left > 0 ? null : out;
}

export async function removeAdjustment(venueId: string, adjustmentId: string, staffId: string): Promise<boolean> {
  const done = must(await db().from("tab_adjustments").update({ removed_at: new Date().toISOString(), removed_by: staffId }).eq("id", adjustmentId).eq("venue_id", venueId).is("removed_at", null).select("id, tab_id")) as { tab_id: string }[];
  if (!done.length) return false;
  // Only on a bill that is still open: a closed bill's receipt stays as it was printed.
  const tab = must(await db().from("tabs").select("status").eq("id", done[0].tab_id).eq("venue_id", venueId).maybeSingle()) as { status: string } | null;
  if (tab?.status !== "open") {
    must(await db().from("tab_adjustments").update({ removed_at: null, removed_by: null }).eq("id", adjustmentId).eq("venue_id", venueId).select("id"));
    return false;
  }
  await db().from("audit_log").insert({ venue_id: venueId, actor: staffId, action: "bill_adjustment_removed", detail: { adjustment: adjustmentId } });
  return true;
}

/** The dishes on a tab (cancelled rounds left out), with name and price as on the bill. */
async function dishesOnTab(venueId: string, tabId: string) {
  const orders = must(await db().from("orders").select("id, status").eq("tab_id", tabId).eq("venue_id", venueId)) as { id: string; status: string }[];
  const live = orders.filter((o) => o.status !== "cancelled").map((o) => o.id);
  if (!live.length) return [];
  const lines = must(await db().from("order_items").select("id, name_en, price_fils, qty, created_at").eq("venue_id", venueId).in("order_id", live).order("created_at")) as { id: string; name_en: string; price_fils: number; qty: number }[];
  return lines.map((l) => ({ id: l.id, name: l.name_en, priceFils: l.price_fils, qty: l.qty }));
}

// ---- payments and closing -------------------------------------------------------------------------------------------

/** How long a bill stays locked by a till that took it and then went silent (lost connection mid-payment). */
export const MONEY_LOCK_MS = 30_000;

/**
 * Runs `fn` while this till holds the bill's money lock (0054), so a double tap or two tablets at once cannot record the
 * same cash twice or take more than the bill: the second one gets "busy". A lock older than MONEY_LOCK_MS is taken over.
 * On a database without 0054 `fn` runs without a lock, as before.
 */
export async function withMoneyLock<T>(venueId: string, tabId: string, fn: () => Promise<T>): Promise<T | "busy"> {
  const at = new Date().toISOString();
  const take = async (stale: boolean) => {
    let q = db().from("tabs").update({ money_lock_at: at }).eq("id", tabId).eq("venue_id", venueId).eq("status", "open");
    q = stale ? q.lt("money_lock_at", new Date(Date.now() - MONEY_LOCK_MS).toISOString()) : q.is("money_lock_at", null);
    return q.select("id");
  };
  let r = await take(false);
  if (r.error && missing(r.error)) return fn();
  if (r.error) throw new Error(r.error.message);
  if (!(r.data ?? []).length) {
    r = await take(true);
    if (r.error) throw new Error(r.error.message);
    // Not open any more (another till closed it), or locked by a till that is paying right now.
    if (!(r.data ?? []).length) return "busy";
  }
  try {
    return await fn();
  } finally {
    await db().from("tabs").update({ money_lock_at: null }).eq("id", tabId).eq("venue_id", venueId).eq("money_lock_at", at);
  }
}


/** What a payment can carry besides its amount (0064): a tip (not a sale), a short note, the voucher / gift card / debt account it used. */
export type PaymentExtra = { tipFils?: number; note?: string | null; refId?: string | null };

export async function recordTillPayment(venueId: string, tabId: string, method: string, amountFils: number, tenderedFils: number | null, staffId: string, extra?: PaymentExtra): Promise<boolean> {
  const shift = await openShiftOf(venueId);
  // Only the 0064 columns that are used, so a plain payment still works on a database without 0064.
  const more = { ...(extra?.tipFils ? { tip_fils: extra.tipFils } : {}), ...(extra?.note ? { note: extra.note } : {}), ...(extra?.refId ? { ref_id: extra.refId } : {}) };
  const r = await db().from("till_payments").insert({ venue_id: venueId, tab_id: tabId, shift_id: shift?.id ?? null, method, amount_fils: amountFils, tendered_fils: tenderedFils, staff_id: staffId, created_at: new Date().toISOString(), ...more }).select("id");
  if (r.error) {
    if (missing(r.error)) return false;
    throw new Error(r.error.message);
  }
  return true;
}

/**
 * Gives a just-closed tab its receipt number (running per venue) and keeps the bill as it was when closed, with the
 * shift it was closed in. Best effort on a database without 0048. Retries when two tills close at the same moment.
 */
export async function stampReceipt(venueId: string, tabId: string, bill: Bill, tax?: Tax): Promise<number | null> {
  const shift = await openShiftOf(venueId);
  // The VAT rule the bill was closed with (0054), so a reprint never changes. Best effort on a database without 0054.
  if (tax) {
    const f = await db().from("tabs").update({ vat_rate_bp: tax.rateBp, prices_include_vat: tax.inclusive }).eq("id", tabId).eq("venue_id", venueId).select("id");
    if (f.error && !missing(f.error)) throw new Error(f.error.message);
  }
  for (let i = 0; i < 5; i++) {
    const last = await rows<{ receipt_no: number | null }>(db().from("tabs").select("receipt_no").eq("venue_id", venueId).not("receipt_no", "is", null).order("receipt_no", { ascending: false }).limit(1));
    const next = (last[0]?.receipt_no ?? 0) + 1;
    const r = await db().from("tabs").update({ receipt_no: next, total_fils: bill.totalFils, discount_fils: bill.discountFils, vat_fils: bill.vatFils, shift_id: shift?.id ?? null }).eq("id", tabId).eq("venue_id", venueId).select("id");
    if (!r.error) return next;
    if (missing(r.error)) return null;
    if (r.error.code !== "23505") throw new Error(r.error.message);
  }
  return null;
}

// ---- receipts -------------------------------------------------------------------------------------------------------

/**
 * Everything a printed bill or receipt shows, for one tab of the venue (open = the pre-bill, closed = the receipt).
 * Dish prices are the ones saved with each order, so a later menu price change never alters an old receipt.
 */
export async function receiptData(venueId: string, tabId: string) {
  const tab = must(await db().from("tabs").select("id, table_id, status, opened_at, closed_at, paid_method").eq("id", tabId).eq("venue_id", venueId).maybeSingle()) as { id: string; table_id: string; status: string; opened_at: string; closed_at: string | null; paid_method: string | null } | null;
  if (!tab) return null;
  const [extra] = await rows<{ receipt_no: number | null; total_fils: number | null }>(db().from("tabs").select("receipt_no, total_fils").eq("id", tabId).eq("venue_id", venueId));
  const venue = must(await db().from("venues").select("name").eq("id", venueId).maybeSingle()) as { name: string } | null;
  const table = must(await db().from("venue_tables").select("label").eq("id", tab.table_id).eq("venue_id", venueId).maybeSingle()) as { label: string } | null;
  const orders = must(await db().from("orders").select("id, status").eq("tab_id", tabId).eq("venue_id", venueId)) as { id: string; status: string }[];
  const live = orders.filter((o) => o.status !== "cancelled").map((o) => o.id);
  const lines = live.length ? (must(await db().from("order_items").select("name_en, name_ar, price_fils, qty").eq("venue_id", venueId).in("order_id", live)) as { name_en: string; name_ar: string | null; price_fils: number; qty: number }[]) : [];
  const grouped = new Map<string, { name: string; nameAr: string | null; qty: number; priceFils: number }>();
  for (const l of lines) {
    const k = `${l.name_en}|${l.price_fils}`;
    const g = grouped.get(k) ?? { name: l.name_en, nameAr: l.name_ar, qty: 0, priceFils: l.price_fils };
    g.qty += l.qty;
    grouped.set(k, g);
  }
  const tax = await venueTax(venueId);
  // A closed bill is shown with the VAT it was closed with (0054), not today's settings.
  const [frozen] = tab.status !== "open" ? await rows<{ vat_rate_bp: number | null; prices_include_vat: boolean | null }>(db().from("tabs").select("vat_rate_bp, prices_include_vat").eq("id", tabId).eq("venue_id", venueId)) : [];
  const billTax: Tax = frozen && frozen.prices_include_vat !== null && frozen.prices_include_vat !== undefined ? { rateBp: frozen.vat_rate_bp, inclusive: frozen.prices_include_vat } : tax;
  const adjustments = (await adjustmentsOf(venueId, [tabId])).filter((a) => !a.removed);
  const bill = billFor(lines.reduce((s, l) => s + l.price_fils * l.qty, 0), adjustments, billTax);
  const till = await tillPaymentsOf(venueId, [tabId]);
  const online = must(await db().from("payments").select("amount_fils, method, paid_at").eq("tab_id", tabId).eq("venue_id", venueId).eq("status", "captured")) as { amount_fils: number; method: string | null; paid_at: string | null }[];
  return {
    venueName: venue?.name ?? "",
    header: tax.header,
    footer: tax.footer,
    vatNumber: tax.vatNumber,
    table: table?.label ?? "",
    closed: tab.status !== "open",
    receiptNo: extra?.receipt_no ?? null,
    openedAt: tab.opened_at,
    closedAt: tab.closed_at,
    paidMethod: tab.paid_method,
    lines: [...grouped.values()],
    adjustments: adjustments.map((a) => ({ kind: a.kind, itemName: a.itemName, qty: a.qty, amountFils: a.amountFils, percentBp: a.percentBp, reason: a.reason })),
    bill,
    payments: [
      ...online.map((p) => ({ method: p.method ? `online ${p.method.toLowerCase()}` : "online", amountFils: p.amount_fils, tenderedFils: null as number | null, tipFils: 0 })),
      ...till.map((p) => ({ method: p.method, amountFils: p.amountFils, tenderedFils: p.tenderedFils, tipFils: p.tipFils })),
    ],
  };
}

/** Bills closed since a time (newest first), for reprinting a receipt: INVO's "Settled orders". */
export async function closedBills(venueId: string, sinceIso: string) {
  const tabs = must(await db().from("tabs").select("id, table_id, closed_at, paid_method").eq("venue_id", venueId).neq("status", "open").gte("closed_at", sinceIso).order("closed_at", { ascending: false }).limit(200)) as { id: string; table_id: string; closed_at: string; paid_method: string | null }[];
  if (!tabs.length) return [];
  const extra = await rows<{ id: string; receipt_no: number | null; total_fils: number | null }>(db().from("tabs").select("id, receipt_no, total_fils").eq("venue_id", venueId).in("id", tabs.map((t) => t.id)));
  const ex = new Map(extra.map((e) => [e.id, e]));
  const labels = must(await db().from("venue_tables").select("id, label").eq("venue_id", venueId).in("id", [...new Set(tabs.map((t) => t.table_id))])) as { id: string; label: string }[];
  const lab = new Map(labels.map((l) => [l.id, l.label]));
  return tabs.map((t) => ({ id: t.id, table: lab.get(t.table_id) ?? "?", closedAt: t.closed_at, method: t.paid_method, receiptNo: ex.get(t.id)?.receipt_no ?? null, totalFils: ex.get(t.id)?.total_fils ?? null }));
}
