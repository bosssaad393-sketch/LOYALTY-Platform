import "server-only";
import { liveReservations } from "./reservationsDb";
import { lowStockCount, serveStock } from "../till/stockDb";
import { benefitQrOf } from "../till/benefitQr";
import { must } from "../must";
import { randomBytes } from "node:crypto";
import { db } from "../supabase";
import { tapOnFor } from "../tap/client";
import { payingNow, recentCardPayments, tabMoney } from "../tap/payments";
import { PAY_METHODS } from "../till/money";
import { payMethodsOf } from "../till/tenders";
import { adjustmentsOf, missing, openShiftOf, recordTillPayment, type PaymentExtra, stampReceipt, tillPaymentsOf, venueTax, withMoneyLock } from "../till/store";
import { payState } from "../tap/rules";
import { redeemByGuest } from "../ledgerDb";
import { cardNames, guestBriefs, linkCard, pointsFor, rewardFor, shareOf, tabCards, tabGuestsMany, venueRate } from "./points";
import { rewardPaidTab } from "./visitOnPay";
import { closeMethodAllowed } from "./away";
import { awayChannelOfTab, awayRows } from "./awayDb";
import { selectItems, withOptions } from "./optionsDb";
import { mealNow, readMealTimes, showsAt, type Meal, type MealTimes } from "./meals";
export type { MealTimes } from "./meals";
import {
  linesTotal, ORDER_STAFF_COLUMNS, orderPatch, priceCart, REWARD_KIND, salesReport, staffTable, tabCanClose, waitTable,
  type Cart, type Choice, type DishSetup, type MenuRow, type OrderAction, type OrderStatus, type RequestKind,
} from "./rules";

// Every read and write here filters by venue. The venue comes from the table token (guests) or the signed-in person (staff, owner),
// never from anything else in the request.


export type TableRef = { id: string; label: string; venueId: string; venueSlug: string; venueName: string };

/** The table behind a QR code. Null for an unknown token, a removed table or an inactive venue. */
export async function findTable(token: string): Promise<TableRef | null> {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return null;
  const table = must(await db().from("venue_tables").select("id, label, venue_id, active").eq("token", token).eq("active", true).maybeSingle()) as { id: string; label: string; venue_id: string } | null;
  if (!table) return null;
  const venue = must(await db().from("venues").select("id, slug, name, active").eq("id", table.venue_id).eq("active", true).maybeSingle()) as { slug: string; name: string } | null;
  return venue ? { id: table.id, label: table.label, venueId: table.venue_id, venueSlug: venue.slug, venueName: venue.name } : null;
}

// ---- menu ---------------------------------------------------------------------------------------------------------

type CategoryRow = { id: string; name_en: string; name_ar: string | null; sort: number; meal?: Meal | null };
type ItemRow = MenuRow & { setup?: unknown; category_id: string; note_en: string | null; note_ar: string | null; image_url: string | null; sort: number; pos_name?: string | null; pos_group?: string | null };

async function menuRows(venueId: string) {
  const categories = must(await db().from("menu_categories").select("id, name_en, name_ar, sort, meal").eq("venue_id", venueId).eq("active", true).order("sort")) as CategoryRow[];
  // Each dish's options: its own and its shared groups (0063), as one list every screen and the pricing agree on.
  const items = await withOptions(venueId, await selectItems<ItemRow>("id, category_id, name_en, name_ar, note_en, note_ar, image_url, price_fils, available, active, sort, choices, pos_name, pos_group", (cols) => db().from("menu_items").select(cols).eq("venue_id", venueId).eq("active", true).order("sort")));
  return { categories, items };
}

/** The venue's breakfast and lunch times, or null when its menu does not switch. */
export async function venueMealTimes(venueId: string): Promise<MealTimes | null> {
  const row = must(await db().from("venues").select("meal_times").eq("id", venueId).maybeSingle()) as { meal_times?: unknown } | null;
  return readMealTimes(row?.meal_times);
}

export type MenuView = { id: string; nameEn: string; nameAr: string | null; meal?: Meal; items: { id: string; nameEn: string; nameAr: string | null; noteEn: string | null; noteAr: string | null; imageUrl: string | null; priceFils: number; available: boolean; choices?: Choice[] | null; posName?: string | null; posGroup?: string | null; /** 0063: the options typed on the dish itself (the owner's editor), and its set-up. */ ownChoices?: Choice[] | null; setup?: DishSetup }[] }[];

/** The venue's meal times and the meal being served now, for the guest's Breakfast / Lunch / Both switch. */
export async function menuMeals(venueId: string, now?: Date): Promise<{ times: MealTimes | null; now: "breakfast" | "lunch" | null }> {
  const times = await venueMealTimes(venueId);
  return { times, now: mealNow(times, now) };
}

/**
 * The whole menu, every section with its meal (breakfast, lunch or all day). Guests choose Breakfast, Lunch or Both on
 * the page; it opens on the meal being served now. `meal` keeps only that meal's sections (and the all-day ones).
 */
export async function readMenu(venueId: string, opts: { all?: boolean; meal?: "breakfast" | "lunch" } = {}): Promise<MenuView> {
  const { categories: allCategories, items } = await menuRows(venueId);
  const categories = opts.meal ? allCategories.filter((c) => showsAt(c.meal, opts.meal ?? null)) : allCategories;
  return categories.map((c) => ({
    id: c.id,
    nameEn: c.name_en,
    nameAr: c.name_ar,
    meal: c.meal ?? "all",
    items: items.filter((i) => i.category_id === c.id).map((i) => ({ id: i.id, nameEn: i.name_en, nameAr: i.name_ar, noteEn: i.note_en, noteAr: i.note_ar, imageUrl: i.image_url, priceFils: i.price_fils, available: i.available, choices: i.choices ?? null, posName: i.pos_name ?? null, posGroup: i.pos_group ?? null, ownChoices: i.own_choices, setup: i.dishSetup })),
  }));
}

// ---- tabs and orders ----------------------------------------------------------------------------------------------

type TabRow = { id: string; table_id: string; opened_at: string; card_id?: string | null };
type OrderRow = { id: string; tab_id: string; table_id: string; status: OrderStatus; source: string; ready_minutes: number | null; created_at: string; accepted_at: string | null; ready_at: string | null };
type LineRow = { id?: string; order_id: string; item_id?: string | null; name_en: string; name_ar: string | null; price_fils: number; qty: number; note: string | null };

const ORDER_COLUMNS = "id, tab_id, table_id, status, source, ready_minutes, created_at, accepted_at, ready_at";

const openTabOf = async (tableId: string, venueId: string) =>
  must(await db().from("tabs").select("id, table_id, opened_at, card_id").eq("table_id", tableId).eq("venue_id", venueId).eq("status", "open").maybeSingle()) as TabRow | null;

/** The table's open tab, opened now if there is none. Two phones at the same moment end up on the same tab (one open tab per table in the database). */
async function ensureTab(tableId: string, venueId: string): Promise<TabRow> {
  const found = await openTabOf(tableId, venueId);
  if (found) return found;
  const made = await db().from("tabs").insert({ venue_id: venueId, table_id: tableId }).select("id, table_id, opened_at").single();
  if (!made.error) return made.data as TabRow;
  const again = await openTabOf(tableId, venueId);
  if (again) return again;
  throw new Error(made.error.message);
}

async function linesFor(orderIds: string[], venueId: string): Promise<LineRow[]> {
  if (!orderIds.length) return [];
  return must(await db().from("order_items").select("id, order_id, item_id, name_en, name_ar, price_fils, qty, note").eq("venue_id", venueId).in("order_id", orderIds)) as LineRow[];
}

/** A tab's lines added up per dish and price, in the order they were first ordered. */
export function billLines(lines: { name_en: string; name_ar?: string | null; price_fils: number; qty: number }[]): { name: string; nameAr: string | null; qty: number; priceFils: number }[] {
  const out = new Map<string, { name: string; nameAr: string | null; qty: number; priceFils: number }>();
  for (const l of lines) {
    const key = `${l.name_en}|${l.price_fils}`;
    const row = out.get(key) ?? { name: l.name_en, nameAr: l.name_ar ?? null, qty: 0, priceFils: l.price_fils };
    row.qty += l.qty;
    out.set(key, row);
  }
  return [...out.values()];
}

const liveTotal = (orders: { id: string; status: string }[], lines: LineRow[]) => {
  const live = new Set(orders.filter((o) => o.status !== "cancelled").map((o) => o.id));
  return linesTotal(lines.filter((l) => live.has(l.order_id)));
};

export type OrderOutcome = { ok: true; orderId: string } | { ok: false; unavailable: string[] };

/** The dishes a cart names, with their full option list (own + shared groups, 0063), for pricing on the server. */
const pricingMenu = async (venueId: string, ids: string[]): Promise<MenuRow[]> =>
  withOptions(venueId, await selectItems<MenuRow & { setup?: unknown }>("id, name_en, name_ar, price_fils, available, active, choices", (cols) => db().from("menu_items").select(cols).eq("venue_id", venueId).in("id", ids)));

/** Can this cart be ordered now (every dish on this venue's menu and not sold out)? Checked before opening a pick-up or delivery order. */
export async function cartOrderable(venueId: string, cart: Cart): Promise<boolean> {
  const ids = [...new Set(cart.items.map((i) => i.id))];
  const menu = await pricingMenu(venueId, ids);
  return priceCart(cart, menu).ok;
}

/** Places one round on the table's tab. Prices and names come from the menu here on the server. */
export async function placeOrder(table: { id: string; venueId: string }, cart: Cart, by: { source: "guest" } | { source: "staff"; staffId: string; /** Already cooked, and maybe paid, while the venue had no internet: a dish sold out since is still on the bill. */ made?: boolean }, clientRef?: string): Promise<OrderOutcome> {
  // The offline till (0052): a round the tablet already sent (a retry, or its queue sent again) is placed only once.
  if (clientRef) {
    const seen = await orderByRef(table.venueId, clientRef);
    if (seen) return { ok: true, orderId: seen };
  }
  const ids = [...new Set(cart.items.map((i) => i.id))];
  let menu = await pricingMenu(table.venueId, ids);
  if (by.source === "staff" && by.made) menu = menu.map((m) => ({ ...m, active: true, available: true, choices: m.choices?.map((c) => ({ ...c, out: false })) ?? null }));
  const priced = priceCart(cart, menu);
  if (!priced.ok) return priced;

  const tab = await ensureTab(table.id, table.venueId);
  const row: Record<string, unknown> = { venue_id: table.venueId, tab_id: tab.id, table_id: table.id, source: by.source, created_by: by.source === "staff" ? by.staffId : null };
  // Hold & Fire (0063): lines marked hold go in a second round of their own, held until staff fire it.
  const now = priced.lines.filter((l) => !l.hold);
  const later = priced.lines.filter((l) => l.hold);
  // The held half goes in first and the reference last: a retry that finds the reference finds the whole round.
  const placed: string[] = [];
  let last = "";
  const undo = async () => { for (const id of placed) await db().from("orders").delete().eq("id", id).eq("venue_id", table.venueId); };
  for (const [lines, held] of [[later, true], [now, false]] as const) {
    if (!lines.length) continue;
    // The held half of a round has its own reference, so a retry after a cut in the middle finds that half too.
    const ref = !clientRef ? null : held && now.length ? heldRef(clientRef) : clientRef;
    let made = await db().from("orders").insert({ ...row, ...(ref ? { client_ref: ref } : {}), ...(held ? { held: true } : {}) }).select("id").single();
    if (made.error && ref && made.error.code === "23505") {
      const seen = await orderByRef(table.venueId, ref);
      // Two copies of the same round at once: the unique index let one in, the other answers with it. The held half
      // stays: both copies share the one there is.
      if (seen && ref === clientRef) return { ok: true, orderId: seen };
      if (seen) {
        if ((await linesFor([seen], table.venueId)).length) continue;
        // Cut off before its dishes were written: made again, whole.
        must(await db().from("orders").delete().eq("id", seen).eq("venue_id", table.venueId).select("id"));
        made = await db().from("orders").insert({ ...row, client_ref: ref, held: true }).select("id").single();
      }
    }
    // A database without 0052 or 0063: placed without the reference or the hold, as before.
    if (made.error && missingColumn(made.error)) made = await db().from("orders").insert(row).select("id").single();
    if (made.error) await undo();
    const order = must(made) as { id: string };
    placed.push(last = order.id);
    // A row holds at most 20 (0010); an extra taken twice with 11 breakfasts is 22.
    const rows = lines.flatMap(({ hold, ...l }) => { void hold; return Array.from({ length: Math.ceil(l.qty / 20) }, (_, i) => ({ ...l, qty: Math.min(20, l.qty - i * 20), venue_id: table.venueId, order_id: order.id })); });
    let { error } = await db().from("order_items").insert(rows);
    // A database without 0063: the options are in the note already, so the round goes in without the new columns.
    if (error && missingColumn(error)) ({ error } = await db().from("order_items").insert(rows.map(({ options, seat, ...rest }) => { void options; void seat; return rest; })));
    if (error) {
      // Never leave an empty round on the board, or half of one.
      await undo();
      throw Object.assign(new Error(error.message), { code: error.code });
    }
  }
  return { ok: true, orderId: last };
}

/** Fire a held round (Hold & Fire, 0063): it goes to the kitchen screens now. False when there is no such held round. */
export async function fireOrder(venueId: string, orderId: string): Promise<boolean> {
  const r = await db().from("orders").update({ held: false, created_at: new Date().toISOString() }).eq("id", orderId).eq("venue_id", venueId).eq("held", true).select("id");
  if (r.error) { if (missingColumn(r.error)) return false; throw new Error(r.error.message); }
  return ((r.data ?? []) as unknown[]).length > 0;

}

/** The reference of the held half of a round. Never "dp-": once fired it is printed like any other round. */
export const heldRef = (ref: string) => `h-${ref}`.slice(0, 64);

/** The round a tablet sent with this reference (0052), or null; null too on a database without 0052. */
async function orderByRef(venueId: string, clientRef: string): Promise<string | null> {
  const r = await db().from("orders").select("id").eq("venue_id", venueId).eq("client_ref", clientRef).maybeSingle();
  return r.error || !r.data ? null : String((r.data as { id: string }).id);
}
const missingColumn = (e: { code?: string; message?: string }) => e.code === "42703" || e.code === "PGRST204" || /client_ref|options|seat|held|schema cache/i.test(e.message ?? "");

/** Coal, waiter or bill. Answers the new call's id, or null when one was already open. A second tap while the first is still open changes nothing, so the clock keeps the first time. */
export async function addRequest(table: { id: string; venueId: string }, kind: RequestKind | typeof REWARD_KIND): Promise<string | null> {
  const tab = await ensureTab(table.id, table.venueId);
  const open = must(await db().from("table_requests").select("id").eq("tab_id", tab.id).eq("venue_id", table.venueId).eq("kind", kind).is("handled_at", null).maybeSingle());
  if (open) return null;
  const { data, error } = await db().from("table_requests").insert({ venue_id: table.venueId, tab_id: tab.id, table_id: table.id, kind }).select("id").single();
  // 23505: another tap got in first, which is the same result.
  if (error && (error as { code?: string }).code !== "23505") throw new Error(error.message);
  return error ? null : (data as { id: string }).id;
}

/** The guest takes back their own call before staff answer it. Deleted, not marked done, so it never counts as a served call. */
export async function cancelRequest(table: { id: string; venueId: string }, kinds: RequestKind[]): Promise<void> {
  const tab = await ensureTab(table.id, table.venueId);
  must(await db().from("table_requests").delete().eq("tab_id", tab.id).eq("venue_id", table.venueId).in("kind", kinds).is("handled_at", null).select("id"));
}

/**
 * The guest uses their points for the venue's reward, from their table. Only for this phone's own card, only once it has
 * reached the goal, and only when this table's bill is on that card. The points come off at once; the board then tells
 * staff what to bring. One reward at a time: while one is still to be served, a second tap spends nothing.
 */
export async function spendReward(table: { id: string; venueId: string }, phoneCard: string | null): Promise<{ ok: true; cardId: string; balance: number | null } | { ok: false; reason: "no_card" | "not_enough" | "other_card" }> {
  const reward = phoneCard ? await rewardFor(table.venueId, phoneCard) : null;
  if (!phoneCard || !reward) return { ok: false, reason: "no_card" };
  if (!reward.ready) return { ok: false, reason: "not_enough" };
  const tab = await ensureTab(table.id, table.venueId);
  if ((await linkCard(table.venueId, tab.id, tab.card_id ?? null, phoneCard)) !== phoneCard) return { ok: false, reason: "other_card" };
  // The call goes on the board first: only the tap that created it spends the points, so two taps cannot spend twice.
  const callId = await addRequest(table, REWARD_KIND);
  if (!callId) return { ok: true, cardId: phoneCard, balance: null };
  try {
    const r = await redeemByGuest(phoneCard);
    return { ok: true, cardId: phoneCard, balance: r.new_balance };
  } catch (e) {
    // Nothing was spent, so staff must not be told to bring anything.
    await db().from("table_requests").delete().eq("id", callId).eq("venue_id", table.venueId);
    if (e instanceof Error && e.message.includes("not enough")) return { ok: false, reason: "not_enough" };
    throw e;
  }
}

/** Whose card this tab's points go to, as the guest's page may show it: theirs, someone else's (no name), or nobody's yet. */
export type TabPoints = { card: "mine" | "other" | "none"; estimate: number; /** Guest cards on the bill (0053). */ guests?: number };

/**
 * What the guest's page shows: this table's current tab only. No names, no other tables.
 * `phoneCard` is the card this phone remembers; the first one seen on an open tab is linked to it for the bill's points.
 * `sent` is the rounds this phone sent: those it may still cancel (not yet accepted) say so.
 */
export async function tableView(table: TableRef, phoneCard: string | null = null, sent: Set<string> = new Set()) {
  const cardOn = tapOnFor(table.venueSlug);
  const tab = await openTabOf(table.id, table.venueId);
  const none: TabPoints = { card: "none", estimate: 0 };
  // This phone's own card against the venue's reward, for the Redeem button.
  const reward = phoneCard ? await rewardFor(table.venueId, phoneCard) : null;
  if (!tab) return { rounds: [], totalFils: 0, paidFils: 0, balanceFils: 0, pay: payState({ enabled: cardOn, balanceFils: 0, canClose: true, paying: false }), points: none, reward, calls: [] as string[] };
  const orders = must(await db().from("orders").select(ORDER_COLUMNS).eq("tab_id", tab.id).eq("venue_id", table.venueId).order("created_at")) as OrderRow[];
  const lines = await linesFor(orders.map((o) => o.id), table.venueId);
  const calls = must(await db().from("table_requests").select("kind").eq("tab_id", tab.id).eq("venue_id", table.venueId).is("handled_at", null)) as { kind: string }[];
  const money = await tabMoney(table.venueId, tab.id);
  const paying = cardOn && (await payingNow(table.venueId, tab.id));
  const linked = await linkCard(table.venueId, tab.id, tab.card_id ?? null, phoneCard);
  // This phone's card is on the bill when it is the first card or one of the further guests (0053): its share of the points.
  const onBill = linked ? await tabCards(table.venueId, tab.id, linked).catch(() => [linked]) : [];
  const mine = Boolean(phoneCard && onBill.includes(phoneCard));
  const share = shareOf(money.totalFils, onBill.length);
  const points: TabPoints = linked
    ? { card: mine ? "mine" : "other", estimate: mine ? pointsFor(linked === phoneCard ? share.first : share.each, await venueRate(table.venueId)) : 0, guests: onBill.length }
    : none;
  return {
    rounds: orders.map((o) => ({
      id: o.id,
      status: o.status,
      readyMinutes: o.ready_minutes,
      acceptedAt: o.accepted_at,
      canCancel: o.status === "new" && sent.has(o.id),
      lines: lines.filter((l) => l.order_id === o.id).map((l) => ({ nameEn: l.name_en, nameAr: l.name_ar, qty: l.qty, note: l.note })),
    })),
    totalFils: money.totalFils,
    paidFils: money.paidFils,
    balanceFils: money.balanceFils,
    pay: payState({ enabled: cardOn, balanceFils: money.balanceFils, canClose: money.canClose, paying }),
    points,
    reward,
    calls: calls.map((c) => c.kind),
  };
}

// ---- staff board --------------------------------------------------------------------------------------------------

type BoardTableRow = { id: string; label: string; zone?: string | null; seats?: number | null; shape?: "square" | "round" | "long" | null; x?: number | null; y?: number | null };

/** The venue's active tables with their zone, seats, shape and plan cell (0049); just id and label on an older database. */
async function floorTables(venueId: string): Promise<BoardTableRow[]> {
  const full = await db().from("venue_tables").select("id, label, zone, seats, shape, pos_x, pos_y").eq("venue_id", venueId).eq("active", true).order("label");
  if (!full.error) {
    return (full.data as { id: string; label: string; zone: string | null; seats: number | null; shape: BoardTableRow["shape"]; pos_x: number | null; pos_y: number | null }[])
      .map((t) => ({ id: t.id, label: t.label, zone: t.zone ?? null, seats: t.seats ?? null, shape: t.shape ?? null, x: t.pos_x ?? null, y: t.pos_y ?? null }));
  }
  if (!missing(full.error)) throw new Error(full.error.message);
  return must(await db().from("venue_tables").select("id, label").eq("venue_id", venueId).eq("active", true).order("label")) as BoardTableRow[];
}

/** Open tabs, with the bill's name and guests (0049) when the database has them. */
async function openTabsWithNames(venueId: string): Promise<(TabRow & { guest_name?: string | null; covers?: number | null })[]> {
  const full = await db().from("tabs").select("id, table_id, opened_at, card_id, guest_name, covers").eq("venue_id", venueId).eq("status", "open").order("opened_at");
  if (!full.error) return full.data as (TabRow & { guest_name: string | null; covers: number | null })[];
  if (!missing(full.error)) throw new Error(full.error.message);
  return must(await db().from("tabs").select("id, table_id, opened_at, card_id").eq("venue_id", venueId).eq("status", "open").order("opened_at")) as TabRow[];
}

export async function readBoard(venueId: string) {
  // The floor plan columns (0049) and the bill's name and guests come along when the database has them.
  // Lookups that do not wait on each other go out together: three trips to the database, not twenty-five, so a
  // poll answers in a fraction of the time (measured about 1 s per poll before, 23 Dec 2026).
  const since = new Date(Date.now() - 10 * 60_000).toISOString();
  const [tables, tabs, calls, { categories, items }, shift, tax, recent, taken, benefitQr, payMethods] = await Promise.all([
    floorTables(venueId),
    openTabsWithNames(venueId),
    db().from("table_requests").select("id, table_id, tab_id, kind, created_at").eq("venue_id", venueId).is("handled_at", null).order("created_at").then((r) => must(r) as { id: string; table_id: string; tab_id: string; kind: string; created_at: string }[]),
    menuRows(venueId),
    // The till's own payments, voids and discounts (0048), and the cashier's shift; empty on a database without them.
    openShiftOf(venueId),
    venueTax(venueId),
    // Tables that paid by card in the last 10 minutes, so staff can clear them.
    recentCardPayments(venueId, since),
    // Rounds a guest took back in the last 10 minutes, so staff who already saw one know why it went.
    db().from("audit_log").select("detail, created_at").eq("venue_id", venueId).eq("action", "order_cancelled_by_guest").gte("created_at", since).then((r) => must(r) as { detail: { order?: string } | null; created_at: string }[]),
    benefitQrOf(venueId),
    payMethodsOf(venueId),
  ]);
  const labelOf = new Map(tables.map((t) => [t.id, t.label]));
  const tabIds = tabs.map((t) => t.id);
  // Pick-up and delivery-app orders (0046) sit on hidden tables, which the floor list leaves out: their names come from here.
  const hiddenIds = [...new Set(tabs.map((t) => t.table_id).filter((id) => !labelOf.has(id)))];
  // Held rounds (Hold & Fire, 0063) come with their flag when the database has it.
  const boardOrders = async () => {
    const r = await db().from("orders").select(`${ORDER_COLUMNS}, held`).eq("venue_id", venueId).in("tab_id", tabIds).order("created_at");
    if (!r.error || !missingColumn(r.error)) return must(r) as (OrderRow & { held?: boolean })[];
    return must(await db().from("orders").select(ORDER_COLUMNS).eq("venue_id", venueId).in("tab_id", tabIds).order("created_at")) as (OrderRow & { held?: boolean })[];
  };
  const [hidden, orders, moneyRows, tillPaid, adjustments, names, extraGuests, recentTabs, rewardText, reservations, lowStock] = await Promise.all([
    hiddenIds.length ? db().from("venue_tables").select("id, label").eq("venue_id", venueId).in("id", hiddenIds).then((r) => must(r) as { id: string; label: string }[]) : [],
    tabIds.length ? boardOrders() : [],
    Promise.all(tabIds.map(async (id) => { const [m, paying] = await Promise.all([tabMoney(venueId, id), payingNow(venueId, id)]); return [id, { ...m, paying }] as const; })),
    tillPaymentsOf(venueId, tabIds),
    adjustmentsOf(venueId, tabIds),
    cardNames(venueId, [...new Set(tabs.map((t) => t.card_id).filter((c): c is string => Boolean(c)))]),
    // Every guest card on each open bill (0053).
    tabGuestsMany(venueId, tabIds),
    recent.length ? db().from("tabs").select("id, table_id, status").eq("venue_id", venueId).in("id", [...new Set(recent.map((p) => p.tab_id))]).then((r) => must(r) as { id: string; table_id: string; status: string }[]) : [],
    // A reward call says what to bring and whose points pay for it.
    calls.some((c) => c.kind === REWARD_KIND)
      ? db().from("venues").select("reward_text").eq("id", venueId).maybeSingle().then((r) => ((must(r) as { reward_text: string | null } | null)?.reward_text ?? "").trim())
      : "",
    // Bookings holding a table now and guest requests waiting (0050 over 0028), when the venue uses reservations.
    tax.features.reservations ? liveReservations(venueId).catch(() => []) : [],
    tax.features.stock ? lowStockCount(venueId) : 0,
  ]);
  for (const h of hidden) labelOf.set(h.id, h.label);
  const money = new Map(moneyRows);
  const cardsOfTab = (t: { id: string; card_id?: string | null }) => [...new Set([t.card_id, ...(extraGuests.get(t.id) ?? [])].filter((c): c is string => Boolean(c)))];
  const [away, lines, briefs] = await Promise.all([
    awayRows(venueId, hidden),
    linesFor(orders.map((o) => o.id), venueId),
    // What staff may know about each guest on a bill ("know the guest").
    guestBriefs(venueId, tabs.flatMap(cardsOfTab)).catch(() => new Map<string, import("./points").GuestBrief>()),
  ]);
  const label = (id: string) => labelOf.get(id) ?? "?";
  // The dish as the venue's own till (Invo) calls it, so staff who key the order in there find the right button.
  const posOf = new Map(items.filter((i) => i.pos_name).map((i) => [i.id, { pos: i.pos_name as string, posGroup: i.pos_group ?? null }]));
  const tillName = (id?: string | null) => (id && posOf.get(id)) || {};
  // Each dish's menu section, so the board can group a round under Drinks, Grills and so on.
  const catOf = new Map(items.map((i) => [i.id, i.category_id]));
  const tabOf = new Map(recentTabs.map((t) => [t.id, t]));
  const takenAt = new Map(taken.filter((a) => a.detail?.order).map((a) => [a.detail!.order!, a.created_at]));
  const cardOfTab = new Map(tabs.map((t) => [t.id, t.card_id ?? null]));

  return {
    now: new Date().toISOString(),
    tables,
    away,
    till: { shift: shift ? { id: shift.id, zNo: shift.z_no, openedAt: shift.opened_at } : null, vatRateBp: tax.rateBp, pricesIncludeVat: tax.inclusive, features: tax.features, lowStock, benefitQr, payMethods },
    reservations,
    calls: calls.map((c) => ({
      id: c.id, table: label(c.table_id), kind: c.kind, at: c.created_at,
      ...(c.kind === REWARD_KIND ? { reward: rewardText, guest: names.get(cardOfTab.get(c.tab_id) ?? "") ?? null } : {}),
    })),
    orders: orders
      .filter((o) => o.status === "new" || o.status === "accepted" || o.status === "ready")
      .map((o) => ({
        id: o.id,
        table: label(o.table_id),
        status: o.status,
        source: o.source,
        at: o.created_at,
        acceptedAt: o.accepted_at,
        readyMinutes: o.ready_minutes,
        ...(o.held ? { held: true } : {}),
        lines: lines.filter((l) => l.order_id === o.id).map((l) => ({ id: l.id ?? "", name: l.name_en, nameAr: l.name_ar, qty: l.qty, note: l.note, cat: (l.item_id && catOf.get(l.item_id)) || null, ...tillName(l.item_id) })),
      })),
    guestCancelled: orders
      .filter((o) => o.status === "cancelled" && takenAt.has(o.id))
      .map((o) => ({ id: o.id, table: label(o.table_id), at: takenAt.get(o.id)!, lines: lines.filter((l) => l.order_id === o.id).map((l) => ({ name: l.name_en, nameAr: l.name_ar, qty: l.qty })) })),
    // Rounds already served on open tabs, so the till screen can show a table's whole evening. The board does not read it.
    served: orders
      .filter((o) => o.status === "served")
      .map((o) => ({ id: o.id, table: label(o.table_id), at: o.created_at, lines: lines.filter((l) => l.order_id === o.id).map((l) => ({ name: l.name_en, nameAr: l.name_ar, qty: l.qty, note: l.note })) })),
    tabs: tabs.map((t) => {
      const own = orders.filter((o) => o.tab_id === t.id);
      const m = money.get(t.id);
      return {
        id: t.id,
        table: label(t.table_id),
        openedAt: t.opened_at,
        name: t.guest_name ?? null,
        covers: t.covers ?? null,
        totalFils: m?.totalFils ?? liveTotal(own, lines.filter((l) => own.some((o) => o.id === l.order_id))),
        bill: m?.bill ?? null,
        paidFils: m?.paidFils ?? 0,
        onlineFils: m?.onlineFils ?? 0,
        tillPaid: tillPaid.filter((p) => p.tabId === t.id).map((p) => ({ id: p.id, method: p.method, amountFils: p.amountFils, tenderedFils: p.tenderedFils, at: p.at })),
        adjustments: adjustments.filter((a) => a.tabId === t.id && !a.removed).map((a) => ({ id: a.id, kind: a.kind, amountFils: a.amountFils, percentBp: a.percentBp, itemName: a.itemName, qty: a.qty, reason: a.reason })),
        balanceFils: m?.balanceFils ?? 0,
        paying: m?.paying ?? false,
        pointsTo: t.card_id ? names.get(t.card_id) ?? null : null,
        guests: cardsOfTab(t).map((c) => briefs.get(c)).filter((g): g is import("./points").GuestBrief => Boolean(g)).map(({ name, visits, favourite, tags }) => ({ name, visits, favourite, tags })),
        canClose: tabCanClose(own),
        // The bill so far, one line per dish and price, cancelled rounds left out: the till's ticket shows it.
        lines: billLines(lines.filter((l) => own.some((o) => o.id === l.order_id && o.status !== "cancelled"))),
      };
    }),
    cardPaid: recent.map((p) => ({ id: p.id, table: label(tabOf.get(p.tab_id)?.table_id ?? ""), amountFils: p.amount_fils, method: p.method, at: p.paid_at, closed: tabOf.get(p.tab_id)?.status === "paid" })),
    menu: categories.map((c) => ({
      id: c.id,
      name: c.name_en,
      nameAr: c.name_ar,
      items: items.filter((i) => i.category_id === c.id).map((i) => ({ id: i.id, name: i.name_en, nameAr: i.name_ar, priceFils: i.price_fils, available: i.available, ...(i.choices?.length ? { choices: i.choices } : {}),
        // 0063: photo tiles, the "add a drink?" prompt and allergens on the till and the waiter's phone.
        ...(i.image_url ? { imageUrl: i.image_url } : {}), ...(i.note_en ? { note: i.note_en } : {}), ...(i.note_ar ? { noteAr: i.note_ar } : {}), ...(i.dishSetup.prompt ? { prompt: i.dishSetup.prompt } : {}), ...(i.dishSetup.allergens?.length ? { allergens: i.dishSetup.allergens } : {}) })),
    })),
  };
}

export type ActResult = "ok" | "not_found" | "not_allowed" | "changed";

/** A database without 0035 has no "who pressed it" columns: the same change is then saved without them. */
const noStaffColumns = (e: { message?: string } | null) => ORDER_STAFF_COLUMNS.some((c) => e?.message?.includes(c));

export async function actOnOrder(venueId: string, orderId: string, action: OrderAction, minutes?: number, staffId?: string): Promise<ActResult> {
  const order = must(await db().from("orders").select("id, status").eq("id", orderId).eq("venue_id", venueId).maybeSingle()) as { status: OrderStatus } | null;
  if (!order) return "not_found";
  const now = new Date().toISOString();
  const patch = orderPatch(order.status, action, minutes, now, staffId);
  if (!patch) return "not_allowed";
  // Only if nobody else moved it since it was read.
  const save = (p: Record<string, unknown>) => db().from("orders").update(p).eq("id", orderId).eq("venue_id", venueId).eq("status", order.status).select("id");
  let saved = await save(patch);
  if (staffId && noStaffColumns(saved.error)) saved = await save(orderPatch(order.status, action, minutes, now)!);
  const moved = must(saved) as unknown[];
  // A served round takes its dishes' recipes off stock (0051); best effort, never stops the serve.
  if (moved.length && action === "serve") await serveStock(venueId, orderId, staffId ?? null);
  return moved.length ? "ok" : "changed";
}

/**
 * A guest takes back a round they sent, before staff accept it (nothing is being made yet). The route has already checked that
 * this phone sent it. "started" when staff accepted or cancelled it first: the guest then asks a waiter.
 */
export async function guestCancelOrder(table: { id: string; venueId: string }, orderId: string): Promise<"ok" | "not_found" | "started"> {
  const order = must(await db().from("orders").select("id, status, tab_id").eq("id", orderId).eq("venue_id", table.venueId).eq("table_id", table.id).maybeSingle()) as { status: OrderStatus; tab_id: string } | null;
  if (!order) return "not_found";
  const tab = await openTabOf(table.id, table.venueId);
  if (!tab || tab.id !== order.tab_id) return "not_found";
  const patch = orderPatch(order.status, "cancel", undefined, new Date().toISOString());
  if (order.status !== "new" || !patch) return "started";
  // Only while it is still new: if staff accepted it a moment ago, it stays.
  const moved = must(await db().from("orders").update(patch).eq("id", orderId).eq("venue_id", table.venueId).eq("status", "new").select("id")) as unknown[];
  if (!moved.length) return "started";
  await db().from("audit_log").insert({ venue_id: table.venueId, actor: "guest", action: "order_cancelled_by_guest", detail: { order: orderId } });
  return "ok";
}

export async function handleRequest(venueId: string, requestId: string, staffId: string): Promise<boolean> {
  const done = must(await db().from("table_requests").update({ handled_at: new Date().toISOString(), handled_by: staffId }).eq("id", requestId).eq("venue_id", venueId).is("handled_at", null).select("id")) as unknown[];
  return done.length > 0;
}

/** How the cashier says the bill was paid at the till (0038): cash, the venue's card machine, or BenefitPay. */
export const TILL_METHODS = PAY_METHODS;
export type TillMethod = (typeof TILL_METHODS)[number];

/**
 * Marks the rest of a tab paid at the till and closes it, with any calls still open on it. `method` is what the
 * cashier chose (cash when not said). A tab already part-paid online through the guest's phone is "mixed".
 */
export async function closeTabCash(venueId: string, tabId: string, staffId: string, method: TillMethod = "cash", tenderedFils?: number | null, extra?: PaymentExtra): Promise<"ok" | "not_found" | "unfinished" | "wrong_method" | "busy"> {
  const tab = must(await db().from("tabs").select("id").eq("id", tabId).eq("venue_id", venueId).eq("status", "open").maybeSingle());
  if (!tab) return "not_found";
  // A Talabat or Keeta order is paid through the app, and only such an order may be closed that way (0046).
  if (!closeMethodAllowed(await awayChannelOfTab(venueId, tabId), method)) return "wrong_method";
  const orders = must(await db().from("orders").select("status").eq("tab_id", tabId).eq("venue_id", venueId)) as { status: string }[];
  if (!tabCanClose(orders)) return "unfinished";
  // One till at a time takes money on a bill (0054): a double tap or a second tablet gets "busy" instead of paying twice.
  const done = await withMoneyLock(venueId, tabId, async () => {
    const now = new Date().toISOString();
    const m = await tabMoney(venueId, tabId);
    // A table opened by mistake: nothing ordered, nothing paid. It is no sale, so no way of paying, no receipt number and
    // no visit for the guest, and no closing time, which is what every report counts bills by.
    if (m.paidFils <= 0 && orders.every((o) => o.status === "cancelled")) {
      const gone = must(await db().from("tabs").update({ status: "paid", paid_method: null, points_added: 0, closed_by: staffId }).eq("id", tabId).eq("venue_id", venueId).eq("status", "open").select("id")) as unknown[];
      if (!gone.length) return "not_found" as const;
      must(await db().from("table_requests").update({ handled_at: now, handled_by: staffId }).eq("tab_id", tabId).eq("venue_id", venueId).is("handled_at", null).select("id"));
      return "empty" as const;
    }
    const earlier = m.paidFils > 0 ? (await tillPaymentsOf(venueId, [tabId])).map((p) => p.method) : [];
    const methods = new Set([...earlier, ...(m.onlineFils > 0 ? ["tap"] : [])]);
    if (m.balanceFils > 0) methods.add(method);
    const paidMethod = methods.size > 1 ? "mixed" : [...methods][0] ?? method;
    // The bill is closed first and the money recorded after, so a bill closed at the same moment elsewhere (a guest's
    // card payment) is never paid a second time at the till.
    const closed = must(await db().from("tabs").update({ status: "paid", paid_method: paidMethod, closed_at: now, closed_by: staffId }).eq("id", tabId).eq("venue_id", venueId).eq("status", "open").select("id")) as unknown[];
    if (!closed.length) return "not_found" as const;
    // What is left is taken now, in the method the cashier chose, so the shift report counts it (0048).
    try {
      if (m.balanceFils > 0) await recordTillPayment(venueId, tabId, method, m.balanceFils, tenderedFils ?? null, staffId, extra);
    } catch (e) {
      await db().from("tabs").update({ status: "open", paid_method: null, closed_at: null, closed_by: null }).eq("id", tabId).eq("venue_id", venueId);
      throw e;
    }
    must(await db().from("table_requests").update({ handled_at: now, handled_by: staffId }).eq("tab_id", tabId).eq("venue_id", venueId).is("handled_at", null).select("id"));
    await stampReceipt(venueId, tabId, m.bill, await venueTax(venueId));
    return "ok" as const;
  });
  if (done === "empty") return "ok";
  if (done !== "ok") return done;
  // Points for a points venue; at a visit-card venue the paid bill counts the guest's visit by itself.
  await rewardPaidTab(venueId, tabId, staffId);
  return "ok";
}

export async function setItemAvailable(venueId: string, itemId: string, available: boolean): Promise<boolean> {
  const done = must(await db().from("menu_items").update({ available }).eq("id", itemId).eq("venue_id", venueId).eq("active", true).select("id")) as unknown[];
  return done.length > 0;
}

export async function venueTable(venueId: string, tableId: string) {
  const t = must(await db().from("venue_tables").select("id").eq("id", tableId).eq("venue_id", venueId).eq("active", true).maybeSingle());
  return t ? { id: tableId, venueId } : null;
}

// ---- owner --------------------------------------------------------------------------------------------------------

export const newTableToken = () => randomBytes(18).toString("base64url");

export async function listTables(venueId: string) {
  const rows = must(await db().from("venue_tables").select("id, label, token").eq("venue_id", venueId).eq("active", true).order("label")) as { id: string; label: string; token: string }[];
  return rows;
}

export async function addTable(venueId: string, label: string): Promise<"ok" | "duplicate"> {
  const { error } = await db().from("venue_tables").insert({ venue_id: venueId, label, token: newTableToken() });
  if (!error) return "ok";
  if ((error as { code?: string }).code === "23505") return "duplicate";
  throw new Error(error.message);
}

/** Removing a table stops its QR code working. Old orders stay for the reports. */
export async function removeTable(venueId: string, tableId: string): Promise<"ok" | "not_found" | "open_tab"> {
  if (await openTabOf(tableId, venueId)) return "open_tab";
  const done = must(await db().from("venue_tables").update({ active: false }).eq("id", tableId).eq("venue_id", venueId).select("id")) as unknown[];
  return done.length ? "ok" : "not_found";
}

export async function addCategory(venueId: string, nameEn: string, nameAr: string | null) {
  must(await db().from("menu_categories").insert({ venue_id: venueId, name_en: nameEn, name_ar: nameAr, sort: Date.now() % 2_000_000_000 }).select("id"));
}

export type ItemFields = { nameEn: string; nameAr: string | null; noteEn: string | null; noteAr: string | null; priceFils: number; choices?: Choice[]; posName?: string | null; posGroup?: string | null };
const itemColumns = (f: ItemFields) => ({ name_en: f.nameEn, name_ar: f.nameAr, note_en: f.noteEn, note_ar: f.noteAr, price_fils: f.priceFils, ...(f.posName !== undefined ? { pos_name: f.posName || null, pos_group: f.posGroup || null } : {}), ...(f.choices ? { choices: f.choices.length ? f.choices : null } : {}) });

export async function addItem(venueId: string, categoryId: string, fields: ItemFields): Promise<boolean> {
  const category = must(await db().from("menu_categories").select("id").eq("id", categoryId).eq("venue_id", venueId).eq("active", true).maybeSingle());
  if (!category) return false;
  must(await db().from("menu_items").insert({ venue_id: venueId, category_id: categoryId, ...itemColumns(fields), sort: Date.now() % 2_000_000_000 }).select("id"));
  return true;
}

/** The newest dish of this name in this section (the one just added), for saving its set-up. */
export async function addedItemId(venueId: string, categoryId: string, nameEn: string): Promise<string | null> {
  const rows = must(await db().from("menu_items").select("id, sort").eq("venue_id", venueId).eq("category_id", categoryId).eq("name_en", nameEn).eq("active", true).order("sort", { ascending: false }).limit(1)) as { id: string }[];
  return rows[0]?.id ?? null;
}

export async function editItem(venueId: string, itemId: string, fields: ItemFields): Promise<boolean> {
  const done = must(await db().from("menu_items").update(itemColumns(fields)).eq("id", itemId).eq("venue_id", venueId).eq("active", true).select("id")) as unknown[];
  return done.length > 0;
}

export async function venueItem(venueId: string, itemId: string): Promise<boolean> {
  return Boolean(must(await db().from("menu_items").select("id").eq("id", itemId).eq("venue_id", venueId).eq("active", true).maybeSingle()));
}

export async function setItemPhoto(venueId: string, itemId: string, imageUrl: string | null): Promise<boolean> {
  const done = must(await db().from("menu_items").update({ image_url: imageUrl }).eq("id", itemId).eq("venue_id", venueId).eq("active", true).select("id")) as unknown[];
  return done.length > 0;
}

export async function removeItem(venueId: string, itemId: string): Promise<boolean> {
  const done = must(await db().from("menu_items").update({ active: false }).eq("id", itemId).eq("venue_id", venueId).select("id")) as unknown[];
  return done.length > 0;
}

const PAGE = 1000;

/** All rows of a venue from a date on, a page at a time: the database hands out at most 1000 rows per call. */
async function allSince<T>(table: string, columns: string, venueId: string, since: string, dateColumn = "created_at"): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const rows = must(await db().from(table).select(columns).eq("venue_id", venueId).gte(dateColumn, since).order(dateColumn).range(from, from + PAGE - 1)) as unknown as T[];
    out.push(...rows);
    if (rows.length < PAGE) return out;
  }
}

type ReportOrderRow = { id: string; status: string; created_at: string; accepted_at: string | null; ready_at: string | null; source?: string | null; created_by?: string | null; accepted_by?: string | null };

export async function serviceReport(venueId: string, sinceIso: string) {
  const ORDER_COLUMNS = "id, status, created_at, accepted_at, ready_at, source, created_by";
  // "accepted_by" came with 0035: a database without it still gets the rest of the report.
  const orders = await allSince<ReportOrderRow>("orders", `${ORDER_COLUMNS}, accepted_by`, venueId, sinceIso)
    .catch((e: Error) => { if (!noStaffColumns(e)) throw e; return allSince<ReportOrderRow>("orders", ORDER_COLUMNS, venueId, sinceIso); });
  const lines = await allSince<{ order_id: string; name_en: string; price_fils: number; qty: number; created_at: string }>("order_items", "order_id, name_en, price_fils, qty, created_at", venueId, sinceIso);
  const requests = await allSince<{ kind: string; created_at: string; handled_at: string | null; handled_by: string | null }>("table_requests", "kind, created_at, handled_at, handled_by", venueId, sinceIso);
  const cancelled = new Set(orders.filter((o) => o.status === "cancelled").map((o) => o.id));
  const live = orders.filter((o) => !cancelled.has(o.id));
  // Names of the whole team, people since switched off included, so their past work keeps its name.
  const team = must(await db().from("staff_users").select("id, name").eq("venue_id", venueId)) as { id: string; name: string }[];
  return {
    rounds: orders.length - cancelled.size,
    waits: waitTable(live, requests),
    staff: staffTable(live, requests, new Map(team.map((s) => [s.id, s.name]))),
    sales: salesReport(lines, cancelled),
  };
}

// ---- floor plan (0049) ----------------------------------------------------------------------------------------------

/** Moves a table on the plan or changes its zone, seats or shape. Only keys given are changed. */
export async function setTableFloor(venueId: string, tableId: string, f: { zone?: string | null; seats?: number | null; shape?: string | null; x?: number | null; y?: number | null }): Promise<"ok" | "not_found" | "not_ready"> {
  const patch: Record<string, unknown> = {};
  if (f.zone !== undefined) patch.zone = f.zone;
  if (f.seats !== undefined) patch.seats = f.seats;
  if (f.shape !== undefined) patch.shape = f.shape;
  if (f.x !== undefined) patch.pos_x = f.x;
  if (f.y !== undefined) patch.pos_y = f.y;
  const r = await db().from("venue_tables").update(patch).eq("id", tableId).eq("venue_id", venueId).eq("active", true).select("id");
  if (r.error) {
    if (missing(r.error)) return "not_ready";
    throw new Error(r.error.message);
  }
  return (r.data as unknown[]).length ? "ok" : "not_found";
}

/** Names an open bill and says how many guests sit at it. */
export async function setTabName(venueId: string, tabId: string, f: { name?: string | null; covers?: number | null }): Promise<"ok" | "not_found" | "not_ready"> {
  const patch: Record<string, unknown> = {};
  if (f.name !== undefined) patch.guest_name = f.name;
  if (f.covers !== undefined) patch.covers = f.covers;
  const r = await db().from("tabs").update(patch).eq("id", tabId).eq("venue_id", venueId).eq("status", "open").select("id");
  if (r.error) {
    if (missing(r.error)) return "not_ready";
    throw new Error(r.error.message);
  }
  return (r.data as unknown[]).length ? "ok" : "not_found";
}
