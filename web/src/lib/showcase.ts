import "server-only";
import menuFile from "@/data/menus/orbyn.json";
import { SAMPLE_OWNER_PIN, SAMPLE_PARTNER_PIN, SAMPLE_STAFF_PIN, SAMPLE_WAITER_PIN } from "./demo";
import { filsMoney } from "./format";
import { pinLookup } from "./pinHash";
import { billFor, type Adjustment } from "./till/money";

/**
 * The Orbyn showcase (SAMPLE_MENU=orbyn): one invented restaurant, busy right now. Two months of bills, a shift that is
 * open, a team with HR files, stock, bookings, and a room that keeps moving while people look at it (`tick`).
 * Every person, number and order here is invented. Nothing is ever read from or written to a real database.
 */

type Row = Record<string, unknown>;
export type Store = Record<string, Row[]>;

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const VENUE = id(1);
const MIN = 60_000, HOUR = 3_600_000, DAY = 86_400_000, BAHRAIN = 3 * HOUR;
const iso = (t: number) => new Date(t).toISOString();
const dayOf = (t: number) => iso(t + BAHRAIN).slice(0, 10);
/** Midnight in Bahrain of the day `t` falls on. */
const midnight = (t: number) => Math.floor((t + BAHRAIN) / DAY) * DAY - BAHRAIN;

function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
type Rnd = () => number;
const pick = <T,>(r: Rnd, xs: readonly T[]) => xs[Math.floor(r() * xs.length)];
const span = (r: Rnd, a: number, b: number) => a + r() * (b - a);

// ---- the menu -------------------------------------------------------------------------------------------------------

type MenuItem = { en: string; ar: string | null; noteEn: string | null; noteAr: string | null; fils: number; photo: string | null };
const MENU = menuFile.categories as { en: string; ar: string | null; meal: string; items: MenuItem[] }[];
const catId = (ci: number) => id(40_000 + ci);
const dishId = (ci: number, i: number) => id(41_000 + ci * 100 + i);
const BREADS = id(47_001), ADDONS = id(47_002), SIDES = id(47_003), SUGAR = id(47_004), SAUCES = id(47_005);
const SOLD_OUT = new Set(["Karkade Rose", "French Coffee"]);

const OPTION_GROUPS: Row[] = [
  { id: BREADS, name_en: "Choose your bread", name_ar: "اختر الخبز", multi: false, min_pick: 1, max_pick: 1, options: [{ en: "Tanoor bread", ar: "خبز تنور" }, { en: "Saj bread", ar: "خبز صاج" }, { en: "Brown bread", ar: "خبز أسمر" }] },
  { id: ADDONS, name_en: "Add to it", name_ar: "إضافات", multi: true, min_pick: 0, max_pick: 4, options: [{ en: "Halloumi", ar: "حلوم", fils: 600, max: 2 }, { en: "Extra egg", ar: "بيضة إضافية", fils: 300, max: 2 }, { en: "Cheddar", ar: "شيدر", fils: 400 }, { en: "No onion", ar: "بدون بصل", no: true }] },
  { id: SIDES, name_en: "Choose your side", name_ar: "اختر الطبق الجانبي", multi: false, min_pick: 1, max_pick: 1, options: [{ en: "White rice", ar: "أرز أبيض" }, { en: "Muhammer rice", ar: "أرز محمر", fils: 500 }, { en: "French fries", ar: "بطاطس مقلية" }] },
  { id: SAUCES, name_en: "Sauces", name_ar: "الصلصات", multi: true, min_pick: 0, max_pick: 3, options: [{ en: "Garlic", ar: "ثوم", fils: 200 }, { en: "Tahini", ar: "طحينة", fils: 200 }, { en: "Hot sauce", ar: "صلصة حارة" }] },
  { id: SUGAR, name_en: "Sugar", name_ar: "السكر", multi: false, min_pick: 1, max_pick: 1, options: [{ en: "Normal", ar: "عادي" }, { en: "Less sugar", ar: "سكر قليل" }, { en: "No sugar", ar: "بدون سكر" }] },
].map((g, i) => ({ ...g, venue_id: VENUE, sort: i, active: true }));

/** Groups and allergens by section, so every dish that has choices opens the options sheet. */
const SETUP: Record<string, { groups?: string[]; allergens?: string[] }> = {
  "Chef Specials": { groups: [BREADS, ADDONS], allergens: ["dairy", "sesame", "gluten"] },
  "In the Pan": { groups: [BREADS, ADDONS], allergens: ["egg", "dairy"] },
  "Omelette Lovers": { groups: [BREADS, ADDONS], allergens: ["egg"] },
  Hamsaat: { groups: [BREADS], allergens: ["dairy"] },
  Khaleeji: { groups: [BREADS] },
  Fish: { groups: [SIDES, SAUCES], allergens: ["fish"] },
  "Grilled Seafood": { groups: [SIDES, SAUCES], allergens: ["fish", "shellfish", "dairy"] },
  "Fried Seafood": { groups: [SIDES, SAUCES], allergens: ["shellfish", "gluten", "egg"] },
  "Drinks: Traditional Hot": { groups: [SUGAR] },
};
const itemByName = (en: string) => { for (const [ci, c] of MENU.entries()) { const i = c.items.findIndex((x) => x.en === en); if (i >= 0) return dishId(ci, i); } return ""; };
const SOFT = [["Cola", "كولا"], ["Diet cola", "كولا دايت"], ["Lemon", "ليمون"], ["Orange", "برتقال"]].map(([en, ar], i) => ({ en, ar, g: 0, ...(i ? {} : { q: { en: "Which one?", ar: "أي نوع؟", min: 1 } }) }));

const menuRows = (): Pick<Store, "menu_categories" | "menu_items" | "option_groups"> => ({
  option_groups: OPTION_GROUPS,
  menu_categories: MENU.map((c, ci) => ({ id: catId(ci), venue_id: VENUE, name_en: c.en, name_ar: c.ar, sort: ci, active: true, meal: c.meal })),
  menu_items: MENU.flatMap((c, ci) => c.items.map((it, i) => {
    const drinksPrompt = c.meal === "breakfast" && SETUP[c.en] ? { en: "Something to drink?", ar: "شيء تشربه؟", ids: [itemByName("Karak Tea Pot"), itemByName("Lemon & Mint Juice")] }
      : SETUP[c.en]?.groups?.includes(SIDES) ? { en: "Goes well with", ar: "يناسبه", ids: [itemByName("Rocca Salad"), itemByName("Lemon & Mint Juice")] } : null;
    return {
      id: dishId(ci, i), venue_id: VENUE, category_id: catId(ci), name_en: it.en, name_ar: it.ar, note_en: it.noteEn, note_ar: it.noteAr,
      image_url: it.photo ? `/venues/orbyn/menu/${it.photo}.webp` : it.en === "Lemon & Mint Juice" ? "/venues/orbyn/menu/lemon-mint.webp" : null,
      price_fils: it.fils, available: !SOLD_OUT.has(it.en), active: true, sort: i, choices: it.en === "Soft Drink" ? SOFT : null,
      ...(SETUP[c.en] ? { setup: { ...SETUP[c.en], ...(drinksPrompt ? { prompt: drinksPrompt } : {}) } } : {}),
    };
  })),
});

// ---- what a table orders --------------------------------------------------------------------------------------------

type Dish = { id: string; en: string; ar: string | null; fils: number; w: number };
/** What sells best; everything else is ordered now and then. */
const HITS: Record<string, number> = {
  "Turkish Platter": 7, "Khaleeji Platter": 4, Shakshooka: 11, "Spicy Tikka Tacos": 9, "Chef's Special Chicken Liver": 6, "Mama's Egg": 5, "Balaleet & Eggs": 7, "Eggs & Tomato": 5, "Greek Eggs": 4, "Hamsaat Haloumi": 5, "Cheese Omelette": 5, "Felafel Special": 4,
  "Cheese Khoboz": 10, "Cheese & Zaater Khoboz": 8, Hummus: 9, "Samoosa Cheese": 6, "Cream & Honey": 4, "Fried Halloumi": 5, "French Fries": 5,
  "Shrimp Machboos": 11, "Machboos Hamour": 8, "Grilled Shrimp": 6, "Saloona Hamour": 4, "Grilled Salmon": 6, "Shrimp Tempura": 5, "Lemon Butter Shrimp Spaghetti": 6, "Fried Safi": 4, "Rocca Salad": 5, "Sherazi Salad": 4, "White Rice (Medium)": 5, "Mushroom Seafood Soup": 5,
  "Karak Tea Pot": 14, "Karak Tea Cup": 9, "Moroccan Tea Pot (Small)": 5, "Lemon & Mint Juice": 10, "Soft Drink": 9, Vimto: 4, "Saffron Drink": 3, "Orange Juice": 4,
};
const DRINK = /^Drinks/, SIDE = /^(Sides|Hot Appetizers|Cold Appetizers|Salads|Soups|Saj Bread|From the Tanoor|Rice)$/;
const dishes = (want: (c: (typeof MENU)[number]) => boolean): Dish[] => MENU.flatMap((c, ci) => want(c) ? c.items.map((it, i) => ({ id: dishId(ci, i), en: it.en, ar: it.ar, fils: it.fils, w: SOLD_OUT.has(it.en) ? 0 : HITS[it.en] ?? 1 })) : []);
const POOL = {
  drinks: dishes((c) => DRINK.test(c.en)),
  breakfast: { mains: dishes((c) => c.meal === "breakfast" && !SIDE.test(c.en)), sides: dishes((c) => c.meal === "breakfast" && SIDE.test(c.en)) },
  lunch: { mains: dishes((c) => c.meal === "lunch" && !SIDE.test(c.en)), sides: dishes((c) => c.meal === "lunch" && SIDE.test(c.en)) },
};
function weighted(r: Rnd, xs: Dish[]): Dish {
  let n = r() * xs.reduce((s, x) => s + x.w, 0);
  for (const x of xs) if ((n -= x.w) <= 0) return x;
  return xs[0];
}
const NOTES = ["No onion", "Extra spicy", "Sauce on the side", "No garlic"], MAINS = new Set([...POOL.breakfast.mains, ...POOL.lunch.mains].map((d) => d.id));
/** A note that makes sense for the dish: nobody orders a juice without onion. */
const noteFor = (r: Rnd, d: Dish): string | null => r() >= 0.12 ? null : MAINS.has(d.id) ? pick(r, NOTES) : /Karak|Tea|Juice/.test(d.en) ? "Less sugar" : null;

type Line = { d: Dish; qty: number; note: string | null };
function lines(r: Rnd, wanted: Dish[]): Line[] {
  const out: Line[] = [];
  for (const d of wanted) { const had = out.find((l) => l.d === d); if (had) had.qty++; else out.push({ d, qty: 1, note: noteFor(r, d) }); }
  return out;
}

// ---- one table's visit, from sitting down to paying -----------------------------------------------------------------

type Round = { at: number; accept: number; ready: number; serve: number; lines: Line[]; guest: boolean; order?: Row };
type Visit = { table: string; label: string; covers: number; name: string | null; waiter: string; cashier: string; rounds: Round[]; call: { at: number; done: number; kind: string } | null; bill: number; pay: number; method: string; tip: number; off: { kind: "void" | "discount"; reason: string } | null; away: boolean; tab?: Row; callRow?: Row; billRow?: Row };

const WAITERS = [id(904), id(905), id(906), id(907)], CASHIERS = [id(902), id(908)], OWNER = id(900), MANAGER = id(909);
const METHODS = ["card", "card", "benefit", "cash", "card", "benefit", "cash", "wallet"];

function plan(r: Rnd, start: number, table: { id: string; label: string }, away: "pickup" | "talabat" | "keeta" | null): Visit {
  const hour = new Date(start + BAHRAIN).getUTCHours();
  const food = hour >= 5 && hour < 12 ? POOL.breakfast : POOL.lunch;
  const covers = away ? 0 : pick(r, [2, 2, 2, 3, 3, 4, 4, 5, 6]);
  const people = covers || 2;
  const drinks = lines(r, Array.from({ length: Math.max(1, Math.round(people * 0.75)) }, () => weighted(r, POOL.drinks)));
  const sides = lines(r, Array.from({ length: Math.max(1, Math.round(people * 0.5)) }, () => weighted(r, food.sides)));
  const mains = lines(r, Array.from({ length: Math.max(1, Math.round(people * 0.7)) }, () => weighted(r, food.mains)));
  const rounds: Round[] = [];
  const round = (at: number, l: Line[]) => {
    const accept = at + span(r, 0.6, 2.2) * MIN, ready = accept + span(r, 6, 13) * MIN, serve = ready + span(r, 0.6, 2.4) * MIN;
    rounds.push({ at, accept, ready, serve, lines: l, guest: !away && r() < 0.42 });
    return serve;
  };
  let last: number;
  if (away) last = round(start, [...mains, ...sides, ...drinks]);
  else {
    last = round(start, [...drinks, ...sides]);
    last = Math.max(last, round(start + span(r, 3, 8) * MIN, mains));
    if (r() < 0.38) last = Math.max(last, round(last + span(r, 9, 18) * MIN, lines(r, [weighted(r, POOL.drinks), ...(r() < 0.4 ? [weighted(r, food.sides)] : [])])));
  }
  const pay = last + (away ? span(r, 2, 5) : span(r, 14, 30)) * MIN;
  const callAt = start + span(r, 14, 26) * MIN;
  return {
    table: table.id, label: table.label, covers, name: null, waiter: pick(r, WAITERS), cashier: pick(r, CASHIERS), rounds,
    call: !away && r() < 0.3 && callAt < pay - 6 * MIN ? { at: callAt, done: callAt + span(r, 0.5, 3) * MIN, kind: "waiter" } : null,
    bill: away ? pay : pay - span(r, 2, 4.5) * MIN, pay, method: away === "talabat" || away === "keeta" ? away : pick(r, METHODS), tip: !away && r() < 0.12 ? pick(r, [500, 1000, 1000, 2000]) : 0,
    off: r() < 0.035 ? { kind: "void", reason: pick(r, ["Guest changed their mind", "Sent by mistake", "Took too long"]) } : r() < 0.05 ? { kind: "discount", reason: pick(r, ["Regular guest", "Birthday table", "Late order"]) } : null,
    away: Boolean(away),
  };
}

let seq = 0;
/** A new row's id: history and live rows share one counter, far above the fixed ids of the seed. */
const next = () => id(1_000_000 + ++seq);
const log = (s: Store, t: number, actor: string, action: string, detail: Row) => s.audit_log.push({ id: next(), venue_id: VENUE, actor, action, detail, branch_id: null, created_at: iso(t) });

function shiftAt(s: Store, t: number): Row | undefined {
  for (let i = s.shifts.length - 1; i >= 0; i--) { const x = s.shifts[i]; if (String(x.opened_at) <= iso(t) && (!x.closed_at || String(x.closed_at) > iso(t))) return x; }
}

/** Closes a tab the way the till does: payment, receipt number, totals with VAT, the open calls answered. */
function settle(s: Store, tab: Row, t: number, method: string, cashier: string, tip = 0): void {
  const orders = s.orders.filter((o) => o.tab_id === tab.id && o.status !== "cancelled");
  const mine = new Set(orders.map((o) => o.id));
  settleWith(s, tab, t, method, cashier, tip, s.order_items.filter((l) => mine.has(l.order_id)));
}
function settleWith(s: Store, tab: Row, t: number, method: string, cashier: string, tip: number, items: Row[]): void {
  const adj = s.tab_adjustments.filter((a) => a.tab_id === tab.id && !a.removed_at).map((a) => ({ kind: a.kind, amountFils: a.amount_fils, percentBp: a.percent_bp, removed: false }) as Adjustment);
  const bill = billFor(items.reduce((n, l) => n + Number(l.price_fils) * Number(l.qty), 0), adj, { rateBp: 1000, inclusive: true });
  const taken = s.till_payments.filter((p) => p.tab_id === tab.id);
  const left = Math.max(0, bill.totalFils - taken.reduce((n, p) => n + Number(p.amount_fils), 0));
  const shift = shiftAt(s, t)?.id ?? null;
  if (left) s.till_payments.push({ id: next(), venue_id: VENUE, tab_id: tab.id, shift_id: shift, method, amount_fils: left, tendered_fils: method === "cash" ? Math.ceil(left / 1000) * 1000 : null, staff_id: cashier, created_at: iso(t), tip_fils: tip, note: null });
  const receipt = s.tabs.reduce((n, x) => Math.max(n, Number(x.receipt_no ?? 0)), 0) + 1;
  Object.assign(tab, { status: "paid", closed_at: iso(t), closed_by: cashier, paid_method: taken.some((p) => p.method !== method) && left ? "mixed" : left ? method : taken[0]?.method ?? method, receipt_no: receipt, total_fils: bill.totalFils, discount_fils: bill.discountFils, vat_fils: bill.vatFils, vat_rate_bp: 1000, prices_include_vat: true, shift_id: shift });
  const table = s.venue_tables.find((x) => x.id === tab.table_id);
  log(s, t, cashier, "bill_closed", { tab: tab.id, table: table?.label, method, total: filsMoney(items.reduce((n, l) => n + Number(l.price_fils) * Number(l.qty), 0)), minutes: Math.round((t - Date.parse(String(tab.opened_at))) / MIN) });
}

const CARDS = { next: 0 };
/**
 * Brings one visit up to `now`: every step whose time has come and that nobody did by hand yet. Answers true when the
 * visit is over, or when a person took the table over (their own order on it, the bill closed, the table moved away).
 */
function advance(s: Store, v: Visit, now: number, live: boolean): boolean {
  const first = v.rounds[0].at;
  if (first > now) return false;
  if (!v.tab) {
    v.tab = { id: next(), venue_id: VENUE, table_id: v.table, status: "open", opened_at: iso(first), closed_at: null, covers: v.covers || null, card_id: null, guest_name: v.name, points_added: 0, money_lock_at: null };
    s.tabs.push(v.tab);
  } else if (live) {
    if (v.tab.status !== "open" || !s.tabs.includes(v.tab)) return true;
    const placed = v.rounds.filter((r) => r.order).length;
    if (s.orders.filter((o) => o.tab_id === v.tab!.id).length !== placed) return true;
  }
  for (const r of v.rounds) {
    if (!r.order && r.at <= now) {
      r.order = { id: next(), venue_id: VENUE, tab_id: v.tab.id, table_id: v.tab.table_id, status: "new", source: r.guest ? "guest" : "staff", created_by: r.guest ? null : v.waiter, ready_minutes: null, created_at: iso(r.at), accepted_at: null, accepted_by: null, ready_at: null, served_at: null, served_by: null, held: false, client_ref: null };
      s.orders.push(r.order);
      for (const l of r.lines) s.order_items.push({ id: next(), venue_id: VENUE, order_id: r.order.id, item_id: l.d.id, name_en: l.d.en, name_ar: l.d.ar, price_fils: l.d.fils, qty: l.qty, note: l.note, created_at: iso(r.at) });
      log(s, r.at, r.guest ? "guest" : v.waiter, r.guest ? "order_placed" : "order_taken", { table: v.label, items: r.lines.reduce((n, l) => n + l.qty, 0) });
    }
    const o = r.order;
    if (!o) continue;
    if (o.status === "new" && r.accept <= now) Object.assign(o, { status: "accepted", accepted_at: iso(r.accept), accepted_by: v.waiter, ready_minutes: r.ready - r.accept > 9 * MIN ? 20 : 10 });
    if (o.status === "accepted" && r.ready <= now) Object.assign(o, { status: "ready", ready_at: iso(r.ready) });
    if (o.status === "ready" && r.serve <= now) {
      Object.assign(o, { status: "served", served_at: iso(r.serve), served_by: v.waiter });
      log(s, r.serve, v.waiter, "order_served", { order: o.id, table: v.label, minutes: Math.round((r.serve - r.at) / MIN) });
    }
  }
  const ask = (at: number, kind: string) => { const row: Row = { id: next(), venue_id: VENUE, tab_id: v.tab!.id, table_id: v.tab!.table_id, kind, created_at: iso(at), handled_at: null, handled_by: null }; s.table_requests.push(row); return row; };
  const answer = (row: Row | undefined, at: number, by: string) => { if (row && !row.handled_at) { Object.assign(row, { handled_at: iso(at), handled_by: by }); log(s, at, by, "call_answered", { table: v.label, kind: row.kind }); } };
  if (v.call && !v.callRow && v.call.at <= now) v.callRow = ask(v.call.at, v.call.kind);
  if (v.call && v.call.done <= now) answer(v.callRow, v.call.done, v.waiter);
  if (v.rounds.some((r) => !r.order || (r.order.status !== "served" && r.order.status !== "cancelled"))) return false;
  if (!v.away && !v.billRow && v.bill <= now) v.billRow = ask(v.bill, v.method === "cash" ? "cash" : v.method === "card" ? "machine" : "bill");
  if (v.pay > now) return false;
  answer(v.billRow, v.pay, v.cashier);
  if (v.off) {
    const l = v.rounds.at(-1)!.lines[0].d;
    s.tab_adjustments.push(v.off.kind === "void"
      ? { id: next(), venue_id: VENUE, tab_id: v.tab.id, kind: "void", amount_fils: l.fils, percent_bp: null, item_name: l.en, price_fils: l.fils, qty: 1, reason: v.off.reason, removed_at: null, created_at: iso(v.pay - MIN), approved_by: MANAGER, staff_id: v.cashier }
      : { id: next(), venue_id: VENUE, tab_id: v.tab.id, kind: "discount", amount_fils: null, percent_bp: 1000, item_name: null, price_fils: null, qty: null, reason: v.off.reason, removed_at: null, created_at: iso(v.pay - MIN), approved_by: MANAGER, staff_id: v.cashier });
  }
  if (live) {
    settle(s, v.tab, v.pay, v.method, v.cashier, v.tip);
    // Two paid bills in five are on a loyalty card, and the visit is counted on it.
    if (Math.random() < 0.4) {
      const card = s.cards[(CARDS.next = (CARDS.next + 7) % s.cards.length)];
      v.tab.card_id = card.id;
      Object.assign(card, { visits: Number(card.visits) + 1, last_visit: iso(v.pay) });
      s.ledger.push({ id: s.ledger.length + 1, venue_id: VENUE, card_id: card.id, staff_id: v.cashier, kind: "earn", points: 0, bill_bhd: null, note: "visit", branch_id: id(500), created_at: iso(v.pay) });
    }
  } else history.push(v);
  return true;
}
/** History only: finished visits wait here so all their bills are numbered in the order they were paid. */
let history: Visit[] = [];

// ---- the room -------------------------------------------------------------------------------------------------------

const tableId = (n: number) => id(n <= 6 ? n + 10 : n + 12);
/** 26 tables in three zones. Twelve are left for people looking around; the rest fill up by themselves. */
const TABLES = Array.from({ length: 26 }, (_, i) => i + 1).map((n) => ({
  id: tableId(n), label: String(n), zone: n <= 12 ? "Inside" : n <= 18 ? "Family" : "Terrace",
  seats: n % 5 === 0 ? 6 : n % 3 === 0 ? 2 : 4, shape: n % 5 === 0 ? "long" : n % 3 === 0 ? "round" : "square",
}));
const FOR_VISITORS = new Set([1, 2, 3, 4, 5, 6, 8, 12, 15, 18, 22, 25]);
const VIEWER_TABLES = TABLES.filter((t) => FOR_VISITORS.has(Number(t.label))), ROOM = TABLES.filter((t) => !FOR_VISITORS.has(Number(t.label)));
const OPEN_TARGET = 9;

// On globalThis like the store: a built server can load this file more than once.
type Life = { visits: Visit[]; timer?: ReturnType<typeof setInterval>; seat?: number; changed: Map<Row, { at: number; table: string; before: Row | null }> };
const life: Life = ((globalThis as { __showLife?: Life }).__showLife ??= { visits: [], changed: new Map() });

/** A table for a person who opens the guest page: the next one in turn with no bill on it, so nobody lands on another's order. */
export function freeTable(s: Store = (globalThis as unknown as { __fakeDb: Store }).__fakeDb): { id: string; label: string; token: string } {
  const busy = new Set(s.tabs.filter((t) => t.status === "open").map((t) => t.table_id));
  const from = life.seat ?? 0, turn = [...VIEWER_TABLES.slice(from), ...VIEWER_TABLES.slice(0, from)];
  const t = turn.find((x) => !busy.has(x.id)) ?? turn[0];
  life.seat = (VIEWER_TABLES.indexOf(t) + 1) % VIEWER_TABLES.length;
  return { id: t.id, label: t.label, token: `orbyn-table-code-${t.label}` };
}

/** The start page's doors: who is signed in behind each, and where it leads. */
export const showDoors: Record<string, { staff: string; area: "staff" | "owner"; path: string }> = {
  till: { staff: id(902), area: "staff", path: "/staff/till" }, kitchen: { staff: id(902), area: "staff", path: "/staff/kitchen" }, stock: { staff: id(902), area: "staff", path: "/staff/stock" },
  waiter: { staff: id(904), area: "staff", path: "/device" }, owner: { staff: id(900), area: "owner", path: "/owner" }, hr: { staff: id(900), area: "owner", path: "/hr" },
};

/** People type their real number into a join form. It is never kept: another visitor could open the guest list. */
export const withoutContacts = (row: Row): Row => Object.fromEntries(Object.entries(row).map(([k, v]) =>
  typeof v !== "string" || !v ? [k, v] : /phone|mobile|whatsapp/.test(k) ? [k, `+9733000${Math.floor(1000 + Math.random() * 9000)}`] : /email/.test(k) ? [k, null] : [k, v]));

/**
 * What a visitor changes in the set-up (menu, prices, switches, team files) goes back after 20 quiet minutes, so one
 * person's try-out is not the next person's restaurant. `before` null = the visitor added the row.
 */
const SETUP_TABLES = new Set(["menu_categories", "menu_items", "option_groups", "venues", "branches", "vouchers", "venue_tables", "staff_users", "hr_employees", "stock_items", "recipe_lines", "offer_schedules", "auto_messages"]);
const changed = life.changed;
export function rememberChange(table: string, row: Row, before: Row | null, now = Date.now()): void {
  if (SETUP_TABLES.has(table)) changed.set(row, { at: now, table, before: changed.has(row) ? changed.get(row)!.before : before });
}
function putBack(s: Store, now: number): void {
  for (const [row, c] of changed) {
    if (now - c.at < 20 * MIN) continue;
    changed.delete(row);
    const rows = (s[c.table] ??= []);
    if (!c.before) { s[c.table] = rows.filter((r) => r !== row); continue; }
    for (const k of Object.keys(row)) if (!(k in c.before)) delete row[k];
    Object.assign(row, c.before);
    if (!rows.includes(row)) rows.push(row);
  }
}

/** Orders people sent and left behind: cooked, served and paid by themselves, so the screens never fill with old orders. */
function tidy(s: Store, now: number): void {
  const own = new Set(life.visits.map((v) => v.tab?.id));
  const age = (v: unknown) => (v ? now - Date.parse(String(v)) : Infinity);
  for (const tab of s.tabs.filter((t) => t.status === "open" && !own.has(t.id))) {
    const orders = s.orders.filter((o) => o.tab_id === tab.id);
    for (const o of orders) {
      if (o.status === "new" && !o.held && age(o.created_at) > 4 * MIN) Object.assign(o, { status: "accepted", accepted_at: iso(now), accepted_by: WAITERS[0], ready_minutes: 10 });
      else if (o.status === "accepted" && age(o.accepted_at) > 9 * MIN) Object.assign(o, { status: "ready", ready_at: iso(now) });
      else if (o.status === "ready" && age(o.ready_at) > 4 * MIN) Object.assign(o, { status: "served", served_at: iso(now), served_by: WAITERS[0] });
    }
    const quiet = Math.min(age(tab.opened_at), ...orders.flatMap((o) => [age(o.created_at), age(o.served_at)]));
    if (quiet < 35 * MIN) continue;
    for (const o of orders) if (o.status !== "cancelled" && o.status !== "served") Object.assign(o, { status: "served", held: false, served_at: iso(now), served_by: WAITERS[0] });
    if (orders.some((o) => o.status !== "cancelled")) settle(s, tab, now, "card", CASHIERS[0]);
    else s.tabs = s.tabs.filter((t) => t !== tab);
  }
  for (const q of s.table_requests) if (!q.handled_at && age(q.created_at) > 6 * MIN) Object.assign(q, { handled_at: iso(now), handled_by: WAITERS[1] });
}

/** One step of the evening. Runs every few seconds; safe to run late (a paused server simply catches up). */
export function tick(s: Store, now = Date.now()): void {
  life.visits = life.visits.filter((v) => !advance(s, v, now, true));
  tidy(s, now);
  putBack(s, now);
  const busy = new Set(s.tabs.filter((t) => t.status === "open").map((t) => t.table_id));
  const free = ROOM.filter((t) => !busy.has(t.id));
  // About one new table every three minutes until the room is as full as it should be.
  if (free.length && life.visits.length < OPEN_TARGET && Math.random() < 0.09) {
    const v = plan(Math.random, now, pick(Math.random, free), null);
    advance(s, v, now, true);
    life.visits.push(v);
  }
}

export function startLife(s: Store): void {
  if (life.timer) return;
  life.timer = setInterval(() => { try { tick(s); } catch (e) { console.error("showcase tick failed", e); } }, 15_000);
  life.timer.unref?.();
}

// ---- the team -------------------------------------------------------------------------------------------------------

type Person = [name: string, login: number | null, dept: string, position: string, nationality: string, gender: "male" | "female", wage: number, start: string, end: string, off: number, hired: string];
const TEAM: Person[] = [
  ["Khalid Mansoor", 909, "management", "Restaurant manager", "Bahraini", "male", 680, "13:00", "23:30", 0, "2024-02-11"],
  ["Samir Haddad", 910, "kitchen", "Head chef", "Lebanese", "male", 750, "12:00", "23:00", 1, "2024-02-18"],
  ["Rania Yousef", 911, "kitchen", "Sous chef", "Jordanian", "female", 460, "07:00", "16:00", 2, "2024-05-05"],
  ["Arjun Nair", null, "kitchen", "Line cook", "Indian", "male", 290, "14:00", "23:30", 3, "2024-09-01"],
  ["Tariq Mahmood", null, "kitchen", "Grill cook", "Pakistani", "male", 310, "14:00", "23:30", 1, "2025-01-12"],
  ["Amina Saleh", 902, "cashier", "Head cashier", "Bahraini", "female", 380, "15:00", "23:30", 2, "2024-03-03"],
  ["Hussain Ali", 908, "cashier", "Cashier", "Bahraini", "male", 330, "07:00", "15:30", 5, "2025-04-20"],
  ["Joseph Mathew", 904, "waiter", "Head waiter", "Indian", "male", 290, "14:30", "23:30", 3, "2024-02-25"],
  ["Maria Santos", 905, "waiter", "Waiter", "Filipino", "female", 240, "14:30", "23:30", 0, "2025-02-02"],
  ["Ravi Kumar", 906, "waiter", "Waiter", "Indian", "male", 230, "07:00", "15:30", 4, "2025-06-15"],
  ["Nadia Karimi", 907, "waiter", "Waiter", "Moroccan", "female", 240, "15:00", "23:30", 1, "2025-11-09"],
  ["Layla Hassan", null, "reception", "Host", "Bahraini", "female", 340, "15:00", "23:30", 6, "2025-08-17"],
  ["Huda Karim", 912, "hr", "HR officer", "Bahraini", "female", 450, "08:00", "16:00", 5, "2024-06-02"],
  ["Bilal Aziz", null, "supplies", "Storekeeper", "Pakistani", "male", 290, "07:00", "15:00", 5, "2025-03-09"],
  ["Rosa Delgado", null, "cleaning", "Cleaner", "Filipino", "female", 180, "14:00", "23:30", 4, "2025-10-05"],
  ["Nasser Jaber", null, "drivers", "Delivery driver", "Bahraini", "male", 270, "16:00", "23:30", 2, "2026-12-06"],
];

function hashed(pin: string): string | null {
  try { return pinLookup(pin); } catch { return null; }
}

function teamRows(now: number, r: Rnd): Pick<Store, "staff_users" | "hr_employees" | "hr_records"> {
  const clock = iso(now + BAHRAIN).slice(11, 16);
  const ago = (days: number) => dayOf(now - days * DAY);
  const login = (n: number, name: string, role: string, more: Row = {}): Row => ({ id: id(n), venue_id: VENUE, name, role, active: true, branch_id: null, created_at: iso(now - 300 * DAY), pin_set_at: iso(now - 90 * DAY), ...more });
  const PINS: Record<number, string> = { 902: SAMPLE_STAFF_PIN, 904: SAMPLE_WAITER_PIN };
  const roles: Record<number, [string, string | null]> = { 909: ["manager", null], 910: ["staff", "kitchen"], 911: ["staff", "kitchen"], 912: ["hr", null], 904: ["staff", "waiter"], 905: ["staff", "waiter"], 906: ["staff", "waiter"], 907: ["staff", "waiter"], 902: ["staff", null], 908: ["staff", "till"] };
  const staff_users: Row[] = [
    login(900, "Yousif Al-Haddad", "owner", { pin_lookup: hashed(SAMPLE_OWNER_PIN) }),
    login(901, "Support", "developer"),
    ...TEAM.filter((p) => p[1]).map((p) => login(p[1]!, p[0], roles[p[1]!][0], { home_screen: roles[p[1]!][1], branch_id: p[1] === 902 ? id(500) : null, ...(PINS[p[1]!] ? { pin_lookup: hashed(PINS[p[1]!]) } : { pin_lookup: `none-${p[1]}` }) })),
    login(903, "Orbyn Coffee till", "staff", { branch_id: id(590), pin_lookup: hashed(SAMPLE_PARTNER_PIN) }),
  ];
  const plus = (days: number) => dayOf(now + days * DAY);
  const hr_employees: Row[] = TEAM.map((p, i) => ({
    id: id(7_000 + i), venue_id: VENUE, emp_no: i + 1, staff_id: p[1] ? id(p[1]) : null, name: p[0],
    // Birth months above 12 do not exist, so none of these can be a real person's number.
    cpr: `${80 + (i % 18)}${13 + (i % 7)}${String(1000 + i * 137).slice(-4)}${i % 10}`,
    nationality: p[4], phone: `+973 3000 0${String(110 + i * 7)}`, nickname: null, email: null, location: "Seef", prior_months: 6 + ((i * 11) % 70),
    department: p[2], position: p[3], in_charge: i === 0 ? null : p[2] === "kitchen" && i !== 1 ? "Samir Haddad" : "Khalid Mansoor", hire_source: pick(r, ["Referral", "Instagram", "Walk-in", "Agency"]), interviewed_by: "Khalid Mansoor",
    hired_on: p[10], contract_type: p[10] > ago(90) ? "trial" : "permanent", contract_end: i === 14 ? plus(24) : p[10] > ago(90) ? plus(72) : null, wage_fils: p[6] * 1000, status: "active", left_on: null, gender: p[5],
    birth_date: `${1980 + (i % 18)}-0${1 + (i % 9)}-1${i % 9}`, passport_no: null, passport_expiry: plus(200 + i * 61), cpr_expiry: plus(i === 5 ? 41 : 320 + i * 37), visa_expiry: p[4] === "Bahraini" ? null : plus(i === 9 ? 17 : 260 + i * 29), permit_expiry: p[4] === "Bahraini" ? null : plus(i === 3 ? 33 : 250 + i * 31), health_expiry: plus(i === 10 ? 8 : i === 4 ? 52 : 150 + i * 19),
    iban: null, emergency_name: null, emergency_phone: null, allowance_fils: p[2] === "management" ? 120_000 : 40_000, shift_start: p[7], shift_end: p[8], day_off: p[9], leave_days: 30, notes: null, created_at: `${p[10]}T06:00:00.000Z`,
  }));
  const hr_records: Row[] = [];
  let n = 0;
  const rec = (who: number, kind: string, sub: string | null, day: string, more: Row = {}) => hr_records.push({ id: id(720_000 + n++), venue_id: VENUE, employee_id: id(7_000 + who), kind, sub, day, day_to: null, time_in: null, time_out: null, amount_fils: null, score: null, title: null, detail: null, file_path: null, source: "manual", status: "approved", created_at: `${day}T09:00:00.000Z`, created_by: id(912), ...more });
  const shift = (hhmm: string, mins: number) => { const t = (Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3)) + Math.round(mins) + 1440) % 1440; return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`; };
  const leaves: [number, string, number, number, string, string][] = [[2, "annual", 34, 27, "approved", "Family visit"], [8, "sick", 12, 11, "approved", "Doctor's note given"], [13, "annual", 20, 16, "approved", ""], [10, "annual", -9, -15, "pending", "Trip home, tickets booked"], [6, "emergency", 41, 41, "approved", ""], [3, "annual", -20, -34, "approved", "Yearly leave"]];
  TEAM.forEach((p, i) => {
    for (let d = 60; d >= 0; d--) {
      const day = ago(d);
      if (day < p[10] || new Date(`${day}T12:00:00Z`).getUTCDay() === p[9] || leaves.some((l) => l[0] === i && d <= l[2] && d >= l[3])) continue;
      const late = r() < 0.05, inAt = shift(p[7], late ? span(r, 14, 38) : span(r, -9, 5));
      if (d === 0 && inAt > clock) continue;
      if (d > 0 && r() < 0.006) { rec(i, "attendance", "absent", day); continue; }
      const out = shift(p[8], span(r, -2, 14));
      rec(i, "attendance", late ? "late" : "present", day, { time_in: inAt, time_out: d === 0 && (out > clock && out > inAt) ? null : out, source: "fingerprint" });
    }
    for (const back of [1, 2, 3]) { const m = new Date(now + BAHRAIN); m.setUTCDate(1); m.setUTCMonth(m.getUTCMonth() - back + 1, 0); const day = m.toISOString().slice(0, 10); if (day > p[10]) rec(i, "wage", "salary", day, { amount_fils: p[6] * 1000 + 40_000, title: "Monthly salary" }); }
    if (p[10] > ago(60)) for (const s of ["contract_signed", "id_copies", "uniform", "till_login"]) rec(i, "onboarding", s, ago(10));
    else for (const s of ["contract_signed", "id_copies", "health_check", "uniform", "till_login", "training_done", "bank_details"]) rec(i, "onboarding", s, p[10]);
    rec(i, "document", "contract", p[10], { title: "Employment contract" });
    if (i % 2 === 0 && p[10] < ago(120)) rec(i, "review", "quarterly", ago(3 + i), { score: 3 + (i % 3), title: "Quarterly review", detail: pick(r, ["Calm under pressure, good with families.", "Quick and careful. Ready to train others.", "Reliable. Work on greeting tables faster."]) });
  });
  for (const [who, sub, from, to, status, detail] of leaves) rec(who, "leave", sub, ago(from), { day_to: ago(to), status, detail: detail || null, created_at: iso(now - 2 * DAY) });
  rec(3, "wage", "overtime", ago(6), { amount_fils: 28_000, title: "Extra shift, Friday" });
  rec(7, "wage", "bonus", ago(9), { amount_fils: 50_000, title: "Best service in November" });
  rec(9, "wage", "advance", ago(14), { amount_fils: 60_000, title: "Advance on salary" });
  rec(14, "warning", "verbal", ago(22), { title: "Late three times in one week" });
  rec(8, "goal", "open", ago(20), { title: "Learn the lunch menu by heart", detail: "All 23 dishes with their allergens." });
  rec(10, "goal", "done", ago(33), { title: "Serve a full section alone" });
  rec(3, "training", "completed", ago(48), { title: "Food safety, level 2" });
  rec(15, "training", "planned", plus(6), { title: "Safe driving course" });
  return { staff_users, hr_employees, hr_records };
}

// ---- everything else the screens show -------------------------------------------------------------------------------

const STOCK: [string, string, number, number, string, string, number, number][] = [
  // name, unit, on hand, warn at, section, supplier, cost, par
  ["Eggs", "pcs", 460, 180, "kitchen", "Central market", 55, 600], ["Tomatoes", "g", 18_500, 6_000, "kitchen", "Central market", 450, 20_000], ["Halloumi", "g", 5_200, 3_000, "kitchen", "Dairy delivery", 4_200, 8_000],
  ["Labneh", "g", 4_100, 2_500, "kitchen", "Dairy delivery", 1_900, 6_000], ["Chicken", "g", 22_000, 9_000, "kitchen", "Butcher", 1_650, 28_000], ["Shrimp", "g", 6_800, 7_000, "kitchen", "Fish market", 5_800, 14_000],
  ["Hamour", "g", 9_400, 5_000, "kitchen", "Fish market", 5_200, 12_000], ["Salmon", "g", 7_300, 3_000, "kitchen", "Fish market", 6_400, 9_000], ["Rice", "g", 48_000, 15_000, "kitchen", "Dry goods", 700, 60_000], ["Flour", "g", 31_000, 10_000, "kitchen", "Dry goods", 260, 40_000],
  ["Milk", "ml", 26_000, 9_000, "drinks", "Dairy delivery", 480, 36_000], ["Karak tea leaves", "g", 1_150, 1_200, "drinks", "Dry goods", 3_100, 3_000], ["Mint", "g", 900, 300, "drinks", "Central market", 1_200, 1_200], ["Lemons", "pcs", 95, 40, "drinks", "Central market", 45, 150], ["Soft drink cans", "pcs", 168, 72, "drinks", "Drinks delivery", 140, 240],
];
const RECIPES: [string, number, number][] = [
  ["Shakshooka", 0, 3], ["Shakshooka", 1, 180], ["Sunny Side Up", 0, 2], ["Cheese Omelette", 0, 3], ["Plain Omelette", 0, 3], ["Turkish Omelette", 0, 3], ["Eggs & Tomato", 0, 3], ["Eggs & Tomato", 1, 140], ["Hamsaat Haloumi", 2, 160], ["Fried Halloumi", 2, 140], ["Labneh", 3, 120], ["Lebneh & Zattar", 3, 120],
  ["Chicken Hamsaat", 4, 180], ["Shrimp Machboos", 5, 180], ["Shrimp Machboos", 8, 150], ["Grilled Shrimp", 5, 260], ["Shrimp Tempura", 5, 220], ["Machboos Hamour", 6, 260], ["Machboos Hamour", 8, 150], ["Saloona Hamour", 6, 260], ["Grilled Salmon", 7, 220], ["White Rice (Medium)", 8, 220], ["Cheese Khoboz", 9, 110],
  ["Karak Tea Pot", 10, 350], ["Karak Tea Pot", 11, 12], ["Karak Tea Cup", 10, 120], ["Karak Tea Cup", 11, 4], ["Lemon & Mint Juice", 12, 8], ["Lemon & Mint Juice", 13, 2], ["Soft Drink", 14, 1],
];
const FEEDBACK: [number, string, number, string | null][] = [
  [5, "Lovely evening. The staff remembered our usual order.", 1.4, "12"], [5, "Best shrimp machboos I have had in a while.", 5, "8"], [4, "Great karak. The corner table is a little dark at night.", 20, "3"], [5, "Ordered from the phone and it came in ten minutes.", 27, "15"], [2, "Waited twenty minutes for the bill on Friday night.", 44, "9"],
  [5, "The breakfast platter is enough for four people. We will be back.", 52, "2"], [4, "The card is easy. I showed it to my brother.", 75, null], [3, "Music was loud after ten, otherwise good.", 120, "17"], [5, "My daughter loved the cheese khoboz.", 146, "11"], [4, "Good food and kind people. Parking was full.", 190, null], [5, "Thank you for the birthday surprise.", 260, "13"],
];
const NOTE_TEXT: [number, string][] = [[0, "Prefers the quiet corner, table 14."], [1, "Allergic to nuts. Tell the kitchen every time."], [2, "Comes on Fridays with the family, needs a high chair."], [4, "Likes the karak strong, no sugar."], [6, "Birthday in January. Loves the saffron drink."]];

/** Settings of the restaurant itself, on top of the ones fakeDb gives every sample venue. */
const venueRow = (): Row => ({
  join_fields: ["mobile"], table_orders_on: true, table_calls_on: true, bookings_on: true, meal_times: { breakfast: "06:00", lunch: "12:00" }, vat_rate_bp: 1000, prices_include_vat: true, vat_number: "200000000000002", receipt_header: "Seef District, Kingdom of Bahrain", receipt_footer: "Thank you. See you again soon.",
  wifi_ssid: "Orbyn Guest", wifi_password: "karak2026", bag_offer: "A free karak on your first visit", reward_text: "A dessert on the house", instagram_url: null, till_features: {},
});

/** Fills `base` (fakeDb's own start data) with the showcase. The rows it does not name stay as fakeDb made them. */
export function fillShowcase(s: Store, now = Date.now()): Store {
  seq = 0;
  history = [];
  life.visits = [];
  const r = random(20_261_224);
  Object.assign(s.venues[0], venueRow());
  Object.assign(s, menuRows(), teamRows(now, r));
  for (const t of ["orders", "order_items", "tabs", "tab_adjustments", "away_orders", "audit_log", "table_requests", "till_payments", "shifts", "cash_moves", "receipts", "receipt_items", "tab_guests", "payments"]) s[t] = [];
  s.venue_tables = TABLES.map((t) => ({ id: t.id, venue_id: VENUE, label: t.label, token: `orbyn-table-code-${t.label}`, active: true, kind: "table", zone: t.zone, seats: t.seats, shape: t.shape, pos_x: null, pos_y: null, created_at: iso(now - 300 * DAY) }));

  // Shifts: one a day, closed at night and counted; today's is open.
  const today0 = midnight(now), DAYS = 60;
  // Before opening time the restaurant is still on last night's shift.
  const openDay = now - today0 < 7 * HOUR ? 1 : 0;
  for (let d = DAYS; d >= openDay; d--) {
    const open = today0 - d * DAY + 6 * HOUR + 45 * MIN;
    s.shifts.push({ id: id(500_000 + DAYS - d), venue_id: VENUE, z_no: 241 + DAYS - d, opened_at: iso(open), opened_by: CASHIERS[1], float_fils: 50_000, closed_at: d > openDay ? iso(open + 17 * HOUR + 20 * MIN) : null, closed_by: d > openDay ? CASHIERS[0] : null, counted_cash_fils: null, note: null });
  }

  // Two months of tables, breakfast to dinner, busier from Thursday to Saturday and a little better every week.
  const BUSY = [0.82, 0.8, 0.84, 0.9, 1.12, 1.3, 1.2];
  const away = (channel: "pickup" | "talabat" | "keeta", t: number) => {
    const no = s.away_orders.filter((a) => a.channel === channel).length + 1, table = next();
    const label = `${channel === "pickup" ? "Pick-up" : channel === "talabat" ? "Talabat" : "Keeta"} ${no}`;
    s.venue_tables.push({ id: table, venue_id: VENUE, label, token: `away-${table}`, active: false, kind: "away", created_at: iso(t) });
    s.away_orders.push({ id: next(), venue_id: VENUE, table_id: table, channel, no, ref: channel === "pickup" ? null : String(48_210 + no * 7), name: channel === "pickup" ? pick(r, ["Fatima", "Hamad", "Sara", "Jassim", "Reem", "Omar"]) : null, phone: null, note: null, created_by: CASHIERS[0], created_at: iso(t) });
    return { id: table, label };
  };
  for (let d = DAYS; d >= openDay; d--) {
    const start = today0 - d * DAY, count = Math.round(46 * BUSY[new Date(start + BAHRAIN).getUTCDay()] * (1.1 - d * 0.0035) * span(r, 0.93, 1.07));
    for (let k = 0; k < count; k++) {
      const x = r();
      const at = start + (x < 0.36 ? span(r, 7.2, 11.4) : x < 0.6 ? span(r, 12.1, 15.4) : span(r, 18, 22.2)) * HOUR;
      // Anything that would still be going on now belongs to the live tables below.
      if (at > now - 100 * MIN) continue;
      const y = r(), channel = y < 0.07 ? "pickup" : y < 0.15 ? "talabat" : y < 0.19 ? "keeta" : null;
      const v = plan(r, at, pick(r, TABLES), channel);
      if (v.pay > now - 2 * MIN) continue;
      if (channel) { const a = away(channel, at); v.table = a.id; v.label = a.label; }
      advance(s, v, Math.min(now, at + 6 * HOUR), false);
    }
  }
  // Bills are numbered in the order they were paid; the lines of each are looked up once.
  const linesOf = new Map<unknown, Row[]>(), tabOf = new Map(s.orders.map((o) => [o.id, o.tab_id]));
  for (const l of s.order_items) { const t = tabOf.get(l.order_id); const had = linesOf.get(t); if (had) had.push(l); else linesOf.set(t, [l]); }
  numberBills(s, history.sort((a, b) => a.pay - b.pay), linesOf);

  // Loyalty: the guests' visits are the bills of that day, so the card, the bill and the guest's page agree.
  const byDay = new Map<string, Row[]>();
  for (const t of s.tabs) { const day = dayOf(Date.parse(String(t.closed_at))); byDay.set(day, [...(byDay.get(day) ?? []), t]); }
  for (const c of s.cards) c.last_visit = null;
  s.ledger = s.ledger.filter((l) => {
    const at = Date.parse(String(l.created_at)), list = byDay.get(dayOf(at));
    if (!list) return at < now - (DAYS + 1) * DAY && Boolean(touch(s, l));
    const i = Math.floor(r() * list.length), tab = list[i];
    if (!tab || tab.card_id || String(s.venue_tables.find((t) => t.id === tab.table_id)?.kind) === "away") return false;
    tab.card_id = l.card_id;
    Object.assign(l, { created_at: tab.closed_at, staff_id: tab.closed_by });
    const no = s.receipts.length + 1;
    s.receipts.push({ id: no, venue_id: VENUE, card_id: l.card_id, branch_id: l.branch_id, receipt: String(tab.receipt_no), total_fils: tab.total_fils, refunded_at: null, created_at: tab.closed_at });
    for (const x of linesOf.get(tab.id) ?? []) s.receipt_items.push({ id: s.receipt_items.length + 1, receipt_id: no, venue_id: VENUE, name: x.name_en, qty: x.qty, price_fils: x.price_fils });
    return Boolean(touch(s, l));
  });
  s.ledger.sort((a, b) => String(a.created_at).localeCompare(String(b.created_at))).forEach((l, i) => { l.id = i + 1; });
  const visits = new Map<unknown, number>();
  for (const l of s.ledger) visits.set(l.card_id, (visits.get(l.card_id) ?? 0) + 1);
  s.cards.forEach((c, i) => Object.assign(c, { visits: visits.get(c.id) ?? 0, wallet_platform: i % 5 === 4 ? null : i % 3 === 0 ? "google" : "apple", joined_branch: id(500 + (i % 2)), tags: i % 11 === 0 ? ["VIP"] : i % 13 === 0 ? ["Family"] : [], came_from: i % 9 === 0 ? "bag" : null }));

  // The count at the end of each shift: the cash that should be there, sometimes a little off.
  for (const sh of s.shifts) {
    const out = r() < 0.4 ? pick(r, [6_500, 12_000, 8_250, 15_000]) : 0;
    if (out && String(sh.opened_at) < iso(now - 3 * HOUR)) s.cash_moves.push({ id: next(), venue_id: VENUE, shift_id: sh.id, kind: "out", amount_fils: out, reason: pick(r, ["Mint and lemons from the market", "Ice", "Taxi for the late shift", "Cleaning supplies"]), staff_id: CASHIERS[0], created_at: iso(Date.parse(String(sh.opened_at)) + 3 * HOUR) });
    if (!sh.closed_at) continue;
    const cash = s.till_payments.filter((p) => p.shift_id === sh.id && p.method === "cash").reduce((n, p) => n + Number(p.amount_fils) + Number(p.tip_fils ?? 0), 0);
    const moved = s.cash_moves.filter((m) => m.shift_id === sh.id).reduce((n, m) => n + Number(m.amount_fils), 0);
    sh.counted_cash_fils = Math.max(0, 50_000 + cash - moved + (r() < 0.75 ? 0 : pick(r, [-500, -250, 500, 1000])));
  }

  s.branches.forEach((b) => Object.assign(b, { name_ar: b.name === "Seef" ? "السيف" : b.name === "Riffa" ? "الرفاع" : "أوربن كوفي", address: b.kind === "partner" ? "Seef, Kingdom of Bahrain" : `${b.name}, Kingdom of Bahrain`, ...(b.name === "Riffa" ? { lat: 26.13, lng: 50.555 } : { lat: 26.236, lng: 50.538 }) }));
  const gift = (n: number, title: string, title_ar: string, detail: string, detail_ar: string, trigger: string, more: Row = {}): Row => ({ id: id(600 + n), venue_id: VENUE, title, title_ar, detail, detail_ar, trigger, redeem_branch_id: null, valid_days: 60, at_visit: null, active: true, image_url: null, created_at: iso(now - 90 * DAY), ...more });
  s.vouchers = [
    gift(0, "50% off at Orbyn Coffee", "خصم ٥٠٪ في أوربن كوفي", "A thank-you for joining. One visit, one bill.", "شكراً لانضمامك. زيارة واحدة وفاتورة واحدة.", "first_visit", { redeem_branch_id: id(590) }),
    gift(1, "Free dessert", "حلى مجاني", "On your fifth visit. Pick any khoboz with halwa or nutella.", "في زيارتك الخامسة. اختر أي خبز بالحلوى أو النوتيلا.", "visit_count", { at_visit: 5, image_url: "/venues/orbyn/menu/070.webp" }),
    gift(2, "A karak pot on us", "دلة كرك علينا", "Happy birthday from all of us.", "كل عام وأنت بخير من الجميع.", "birthday", { valid_days: 14, image_url: "/venues/orbyn/menu/082.webp" }),
    gift(3, "Free appetiser", "مقبلات مجانية", "Your friend joined. Pick any cold appetiser.", "انضم صديقك. اختر أي طبق من المقبلات.", "friend", { valid_days: 30, image_url: "/venues/orbyn/menu/041.webp" }),
  ];
  const held: Row[] = [];
  s.cards.forEach((c, i) => {
    const n = Number(c.visits), last = Date.parse(String(c.last_visit ?? c.created_at));
    const give = (v: number, at: number, used: boolean, days: number) => held.push({ id: id(30_000 + held.length), card_id: c.id, venue_id: VENUE, voucher_id: id(600 + v), status: used ? "redeemed" : "issued", issued_at: iso(at), issued_by: CASHIERS[0], issued_branch: id(500), expires_at: iso(at + days * DAY), redeemed_at: used ? iso(Math.min(now - HOUR, at + 5 * DAY)) : null, redeemed_by: used ? (v ? CASHIERS[0] : id(903)) : null, redeemed_branch: used ? (v ? id(500) : id(590)) : null, voided_at: null, voided_by: null });
    if (n > 0) give(0, Date.parse(String(c.created_at)) + HOUR, i % 5 < 2, 60);
    if (n >= 5) give(1, last - (i % 6) * DAY, i % 3 > 0, 60);
    if (i % 17 === 3) give(3, last - 2 * DAY, i % 2 === 0, 30);
  });
  s.card_vouchers = held;
  s.members.forEach((m, i) => { m.phone = `+9733000${String(1000 + i * 13).slice(-4)}`; if (i % 3 !== 1) Object.assign(m, { birth_day: 1 + ((i * 5) % 28), birth_month: 1 + ((i * 7) % 12), birth_year: 1975 + (i % 32) }); });

  s.till_cards = [
    { id: id(62_001), venue_id: VENUE, kind: "voucher", code: "K7M2QX", issued_fils: 5_000, balance_fils: 5_000, note: "Late order, 21 Dec", active: true, created_at: iso(now - 3 * DAY) },
    { id: id(62_002), venue_id: VENUE, kind: "gift", code: "R4T9HN", issued_fils: 25_000, balance_fils: 14_600, note: "Gift from Reem", active: true, created_at: iso(now - 18 * DAY) },
    { id: id(62_003), venue_id: VENUE, kind: "gift", code: "P2W8LC", issued_fils: 10_000, balance_fils: 10_000, note: "National Day gift", active: true, created_at: iso(now - 8 * DAY) },
  ];
  s.till_accounts = [
    { id: id(62_101), venue_id: VENUE, name: "Mahmood, office lunches", phone: null, balance_fils: 42_800, limit_fils: 150_000, note: "Pays on the 1st", active: true, created_at: iso(now - 40 * DAY) },
    { id: id(62_102), venue_id: VENUE, name: "Dana, family account", phone: null, balance_fils: 11_500, limit_fils: 60_000, note: null, active: true, created_at: iso(now - 25 * DAY) },
  ];

  s.stock_items = STOCK.map(([name, unit, onHand, low, category, supplier, cost, par], i) => ({ id: id(45_001 + i), venue_id: VENUE, name, unit, on_hand: onHand, low_at: low, auto_sold_out: false, active: true, category, supplier, cost_fils: cost, par, created_at: iso(now - 200 * DAY) }));
  s.recipe_lines = RECIPES.map(([dish, stock, qty], i) => ({ id: id(46_000 + i), venue_id: VENUE, item_id: itemByName(dish), stock_id: id(45_001 + stock), qty }));
  s.stock_moves = STOCK.flatMap(([, , , , , , , par], i) => Array.from({ length: 21 }, (_, d) => {
    const at = now - d * DAY - (2 + (i % 5)) * HOUR, used = Math.round(par * span(r, 0.09, 0.17));
    const move = (kind: string, delta: number, note: string | null = null): Row => ({ id: next(), venue_id: VENUE, stock_id: id(45_001 + i), kind, delta, order_id: null, note, staff_id: id(904), created_at: iso(at) });
    return [move("sale", -used), ...(d % 4 === i % 4 ? [move("receive", used * 4)] : []), ...((d + i) % 11 === 0 ? [move("waste", -Math.max(1, Math.round(par * 0.008)), pick(r, ["Past its date", "Dropped", "Over-cooked"]))] : [])];
  }).flat());

  const booking = (i: number, mins: number, name: string, party: number, status: string, source: string, table: number | null, note: string | null): Row => ({
    id: id(44_000 + i), venue_id: VENUE, branch_id: id(500), card_id: i % 3 === 0 ? s.cards[i].id : null, token: `orbyn-booking-${i}`, name, phone: `+9733000${String(4100 + i * 37)}`, party,
    at: iso(Math.round((now + mins * MIN) / (15 * MIN)) * 15 * MIN), note, status, reply: null, created_at: iso(now - (3 + i) * HOUR), decided_at: status === "confirmed" ? iso(now - 2 * HOUR) : null, decided_by: status === "confirmed" ? MANAGER : null, source, table_id: table ? tableId(table) : null, seated_at: null,
  });
  s.bookings = [
    booking(0, 55, "Hessa A.", 4, "confirmed", "staff", 13, "Birthday: cake with the tea"), booking(1, 95, "Maryam K.", 2, "pending", "guest", null, null), booking(2, 140, "Faisal R.", 8, "confirmed", "staff", 15, "Terrace, away from the music"),
    booking(3, 26 * 60, "Noor S.", 6, "confirmed", "guest", 10, null), booking(4, 27 * 60, "Salman D.", 3, "pending", "guest", null, "High chair please"), booking(5, 47 * 60, "Aisha M.", 5, "confirmed", "staff", 5, null), booking(6, 50 * 60, "Omar J.", 10, "confirmed", "staff", 20, "Company dinner"),
  ];

  s.feedback = FEEDBACK.map(([rating, message, hours, table], i) => ({ id: id(700 + i), venue_id: VENUE, card_id: s.cards[(i * 9) % s.cards.length].id, rating, message, table_label: table, tab_id: null, contact_name: null, contact_phone: null, created_at: iso(now - hours * HOUR) }));
  s.guest_notes = NOTE_TEXT.map(([c, body], i) => ({ id: id(49_000 + i), venue_id: VENUE, card_id: s.cards[c].id, staff_id: MANAGER, author: i % 2 ? "Amina Saleh" : "Khalid Mansoor", body, created_at: iso(now - (4 + i * 6) * DAY) }));
  s.offers = [
    ["Thursday night: a karak pot on us with any platter.", 2, 86], ["New on the lunch menu: lemon butter shrimp spaghetti.", 9, 83], ["We open early tomorrow for breakfast, from 6:30.", 17, 81], ["Happy National Day. A dessert on the house today.", 8, 84],
  ].map(([message, days, recipients], i) => ({ id: id(48_000 + i), venue_id: VENUE, message, audience: "all", segment: "all", recipients, target_cards: null, sent_at: iso(now - Number(days) * DAY), sent_by: OWNER, withdrawn_at: null, created_at: iso(now - Number(days) * DAY) })) as Row[];
  s.offer_schedules = [{ id: id(48_100), venue_id: VENUE, message: "Tuesday: two breakfasts, one pot of karak free.", segment: "all", weekdays: [2], enabled: true, last_sent_on: dayOf(now - 2 * DAY), last_recipients: 85, created_at: iso(now - 40 * DAY) }];
  s.staff_perks = [
    { id: id(48_200), venue_id: VENUE, staff_id: id(904), title: "Dinner for two", note: "Best service in November", valid_until: dayOf(now + 30 * DAY), status: "ready", created_at: iso(now - 6 * DAY), claimed_at: null, granted_by: OWNER },
    { id: id(48_201), venue_id: VENUE, staff_id: id(902), title: "Free coffee, all week", note: null, valid_until: null, status: "claimed", created_at: iso(now - 20 * DAY), claimed_at: iso(now - 15 * DAY), granted_by: OWNER },
  ];
  s.bag_scans = Array.from({ length: 30 }, (_, d) => ({ venue_id: VENUE, day: dayOf(now - d * DAY), scans: 2 + Math.floor(r() * 9) }));
  s.message_log = s.cards.filter((_, i) => i % 9 === 2).map((c, i) => ({ id: id(48_300 + i), card_id: c.id, venue_id: VENUE, kind: i % 3 ? "winback" : "birthday", period: "2026", message: i % 3 ? "We have missed you. Your table is waiting." : "Happy birthday. Come in and celebrate with us.", sent_at: iso(now - (1 + i * 2) * DAY) }));

  // The room right now: tables at every stage, from just seated to asking for the bill.
  [3, 7, 11, 16, 22, 29, 37, 46, 54].forEach((age, i) => {
    let v = plan(r, now - age * MIN, ROOM[(i * 5 + 2) % ROOM.length], null);
    // A visit that would already be over is planned again, so all nine tables are open at the start.
    for (let k = 0; k < 40 && v.pay < now + (2 + i) * MIN; k++) v = plan(r, now - age * MIN, ROOM[(i * 5 + 2) % ROOM.length], null);
    advance(s, v, now, true);
    life.visits.push(v);
  });
  s.audit_log.sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
  return s;
}

/** The guest's last visit is the newest one on their card. */
function touch(s: Store, l: Row): boolean {
  const c = s.cards.find((x) => x.id === l.card_id);
  if (!c) return false;
  if (!c.last_visit || String(c.last_visit) < String(l.created_at)) c.last_visit = l.created_at;
  return true;
}

function numberBills(s: Store, visits: Visit[], linesOf: Map<unknown, Row[]>): void {
  const adjusted = new Map<unknown, Row[]>();
  for (const a of s.tab_adjustments) adjusted.set(a.tab_id, [...(adjusted.get(a.tab_id) ?? []), a]);
  const empty: Store = { ...s, tabs: [], tab_adjustments: [], till_payments: [] };
  visits.forEach((v, i) => {
    // Same rules as a live bill (settleWith), on a view that holds only this bill, so two months take a moment, not minutes.
    empty.tab_adjustments = adjusted.get(v.tab!.id) ?? [];
    empty.till_payments = [];
    settleWith(empty, v.tab!, v.pay, v.method, v.cashier, v.tip, linesOf.get(v.tab!.id) ?? []);
    v.tab!.receipt_no = 8_120 + i;
    s.till_payments.push(...empty.till_payments);
  });
}
