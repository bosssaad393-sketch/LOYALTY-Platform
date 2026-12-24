// Table service rules. Pure functions, no database, so every rule can be tested on its own.
// Money is integer fils everywhere (BHD 1.500 = 1500). Prices always come from the menu on the server, never from the browser.
import { z } from "zod";

export const REQUEST_KINDS = ["coal", "waiter", "bill", "cash", "machine"] as const;
export type RequestKind = (typeof REQUEST_KINDS)[number];
/** Made by the table page's Redeem button once the points are spent: it tells staff what to bring. */
export const REWARD_KIND = "reward";
/** The call buttons on the table page. The bill is asked for from the Pay sheet (cash), so it has no button of its own. */

export const READY_MINUTES = [10, 20] as const;

export type OrderStatus = "new" | "accepted" | "ready" | "served" | "cancelled";
export type OrderAction = "accept" | "ready" | "serve" | "cancel";

export const CartInput = z.object({
  items: z
    .array(z.object({
      id: z.uuid(), qty: z.number().int().min(1).max(20), note: z.string().trim().max(120).optional(),
      // Indexes into the dish's options (its own, then its shared groups, 0063). An index twice = that extra twice.
      opts: z.array(z.number().int().min(0).max(199)).max(40).optional(),
      /** 0063: the seat at the table (staff), and the course (1 now, 2 later: Hold & Fire). */
      seat: z.number().int().min(1).max(30).optional(),
      /** Hold & Fire (0063): kept back in its own round until staff fire it (mains while starters go). Staff only. */
      hold: z.boolean().optional(),
    }))
    .min(1)
    .max(30),
});
export type Cart = z.infer<typeof CartInput>;

/**
 * One option the owner put on a dish (0043, grown in 0063). `extra` = an add-on the guest may add (any number of
 * them, up to the group's limit); otherwise it is one answer to a "choose one" question (`g` numbers the questions).
 * `fils` = added to the dish price; for a `size` it IS the dish price (Small 0.800 / Medium 1.200).
 */
export type Choice = {
  en: string; ar: string | null; fils?: number; extra?: boolean; g?: number;
  /** A size: its fils replaces the dish price. */
  size?: boolean;
  /** A free removal ("No onion"): printed as NO for the kitchen. */
  no?: boolean;
  /** An extra can be had up to this many times (double cheese = 2). Default 1. */
  max?: number;
  /** The question this option belongs to and its rules, carried on its options. min 0 = optional, max = most picks (extras). */
  q?: { en: string; ar?: string | null; min?: number; max?: number };
  /** The menu section (station) that makes this extra, when not the dish's own (a drink add-on goes to the bar). */
  cat?: string;
  /** Stock it uses each time (stock item id, amount). */
  use?: { s: string; q: number }[];
  /** Sold out now (its stock ran out): set when the menu is read, never stored. */
  out?: boolean;
  /** The shared group it came from (0063). */
  sg?: string;
};
/** Which "choose one" question an option belongs to (a dish can ask two: how spicy, and how the egg is done). */
export const choiceGroup = (c: Choice) => c.g ?? 0;
/** A question or extras group: choose-one questions and extra groups never share a key. */
export const groupKey = (c: Choice) => `${c.extra ? "x" : "o"}${choiceGroup(c)}`;
export type GroupRule = { key: string; multi: boolean; min: number; max: number; en: string | null; ar: string | null };
/** The rules of every group a dish has, in the order its options come: choose-one = exactly one (or none when optional). */
export function groupRules(choices: Choice[] | null | undefined): GroupRule[] {
  const out = new Map<string, GroupRule>();
  for (const c of choices ?? []) {
    const key = groupKey(c);
    const had = out.get(key);
    if (had) { if (!had.en && c.q) Object.assign(had, ruleOf(c, key)); continue; }
    out.set(key, ruleOf(c, key));
  }
  return [...out.values()];
}
function ruleOf(c: Choice, key: string): GroupRule {
  const multi = Boolean(c.extra);
  const min = Math.max(0, c.q?.min ?? (multi ? 0 : 1));
  const max = multi ? Math.max(min, c.q?.max ?? 99) : 1;
  return { key, multi, min: multi ? min : Math.min(min, 1), max, en: c.q?.en ?? null, ar: c.q?.ar ?? null };
}
export type MenuRow = { id: string; name_en: string; name_ar: string | null; price_fils: number; available: boolean; active: boolean; choices?: Choice[] | null };

/**
 * The options a line asked for, checked against the dish: an extra up to its own limit and its group's, at most one
 * answer to each "choose one" question, nothing sold out. An extra taken twice is in the list twice.
 */
export function chosenOptions(choices: Choice[] | null | undefined, opts: readonly number[] | undefined): Choice[] {
  const rules = new Map(groupRules(choices).map((r) => [r.key, r]));
  const perGroup = new Map<string, number>();
  const perOpt = new Map<number, number>();
  const out: Choice[] = [];
  for (const k of opts ?? []) {
    const c = choices?.[k];
    if (!c || c.out) continue;
    const key = groupKey(c);
    const inGroup = perGroup.get(key) ?? 0;
    if (inGroup >= (rules.get(key)?.max ?? 1)) continue;
    const mine = perOpt.get(k) ?? 0;
    if (mine >= (c.extra ? Math.max(1, c.max ?? 1) : 1)) continue;
    perGroup.set(key, inGroup + 1);
    perOpt.set(k, mine + 1);
    out.push(c);
  }
  return out;
}
/** What the options add to the dish (a size counts as the dish price, so it is not added here). */
export const optionsFils = (chosen: Choice[]) => chosen.reduce((sum, c) => sum + (c.size ? 0 : (c.fils ?? 0)), 0);
/** One dish with its options: the size's price (or the dish's), plus every extra. */
export const unitPrice = (base: number, chosen: Choice[]) => (chosen.find((c) => c.size)?.fils ?? base) + optionsFils(chosen);
/** The groups that still need a pick (a required question with no answer, or "choose 2 dips" with one). */
export function missingGroups(choices: Choice[] | null | undefined, opts: readonly number[] | undefined): GroupRule[] {
  const chosen = chosenOptions(choices, opts);
  return groupRules(choices).filter((r) => chosen.filter((c) => groupKey(c) === r.key).length < r.min);
}
/** A saved line's options as words, the same way as optionWords. */
export const savedOptionWords = (options: LineOption[] | null | undefined, ar = true): string[] =>
  (options ?? []).map((o) => `${o.qty > 1 ? `${o.qty}× ` : ""}${o.no ? (ar && o.ar ? `بدون ${o.ar}` : `NO ${o.en}`) : (ar && o.ar) || o.en}`);
/** The most an order line's note holds (order_items.note). */
const NOTE_MAX = 120;
const CUT = "… · ";
/** The words in a kitchen note are in the staff's language: Arabic unless STAFF_LANGUAGE=en. */
const arabicNote = () => process.env.STAFF_LANGUAGE?.trim().toLowerCase() !== "en";
/** The option words and the typed note in one line. Too long = the words are cut, never the note: it may be an allergy. */
function kitchenNote(words: string, note: string): string {
  const all = [words, note].filter(Boolean).join(" · ");
  if (!note || all.length <= NOTE_MAX) return all.slice(0, NOTE_MAX);
  const room = NOTE_MAX - note.length - CUT.length;
  return (room > 0 ? words.slice(0, room) + CUT + note : note).slice(0, NOTE_MAX);
}
/** The note staff typed, without the option words written in front of it for older screens. */
export function ownNote(note: string | null | undefined, options: LineOption[] | null | undefined): string | null {
  const n = (note ?? "").trim();
  if (!options?.length) return n || null;
  const words = savedOptionWords(options, arabicNote()).join(" · ");
  if (!n.startsWith(words)) {
    // The words were cut to leave room for the note (kitchenNote), or, on older rounds, to 120 with no note left.
    let same = 0;
    while (same < n.length && n[same] === words[same]) same++;
    if (n.startsWith(CUT, same)) return n.slice(same + CUT.length).trim() || null;
    return (words.length > NOTE_MAX && words.startsWith(n) ? "" : n) || null;
  }
  return n.slice(words.length).replace(/^\s*·\s*/, "").trim() || null;
}
/** "2× Halloumi", "NO onion": the chosen options as words, the same option counted once. */
export function optionWords(chosen: Choice[], ar = true): string[] {
  const seen = new Map<Choice, number>();
  for (const c of chosen) seen.set(c, (seen.get(c) ?? 0) + 1);
  return [...seen].map(([c, n]) => {
    const word = c.no ? (ar && c.ar ? `بدون ${c.ar}` : `NO ${c.en}`) : (ar && c.ar) || c.en;
    return `${n > 1 ? `${n}× ` : ""}${word}`;
  });
}
/** An option as saved on the order line (0063): what reports, receipts, stock and the kitchen read. */
export type LineOption = { en: string; ar: string | null; fils: number; qty: number; no?: boolean; size?: boolean; cat?: string; use?: { s: string; q: number }[]; group?: string };
export function lineOptions(chosen: Choice[]): LineOption[] {
  const seen = new Map<Choice, number>();
  for (const c of chosen) seen.set(c, (seen.get(c) ?? 0) + 1);
  return [...seen].map(([c, qty]) => ({
    en: c.en, ar: c.ar, fils: c.size ? 0 : (c.fils ?? 0), qty,
    ...(c.no ? { no: true } : {}), ...(c.size ? { size: true } : {}), ...(c.cat ? { cat: c.cat } : {}), ...(c.use?.length ? { use: c.use } : {}), ...(c.q?.en ? { group: c.q.en } : {}),
  }));
}
export type PricedLine = { item_id: string | null; name_en: string; name_ar: string | null; price_fils: number; qty: number; note: string | null; options?: LineOption[]; seat?: number; hold?: boolean };

/** Turns a cart into order lines using the server's own menu. Anything missing, removed or sold out stops the whole order. */
export function priceCart(cart: Cart, menu: MenuRow[]): { ok: true; lines: PricedLine[]; totalFils: number } | { ok: false; unavailable: string[] } {
  const byId = new Map(menu.map((m) => [m.id, m]));
  const unavailable = [...new Set(cart.items.map((i) => i.id).filter((id) => { const m = byId.get(id); return !m || !m.active || !m.available; }))];
  if (unavailable.length) return { ok: false, unavailable };
  const lines = cart.items.flatMap((i): PricedLine[] => {
    const m = byId.get(i.id)!;
    // The options are priced here, from the server's menu. They are saved as data (0063) and written into the
    // kitchen note too, so screens that only read the note still show them.
    const all = chosenOptions(m.choices, i.opts);
    // An extra made at another station (a karak with a breakfast) becomes its own line there, with its own price and tick.
    const routed = all.filter((c) => c.cat && !c.size);
    const chosen = all.filter((c) => !routed.includes(c));
    const note = kitchenNote(optionWords(chosen, arabicNote()).join(" · "), i.note ?? "");
    const seat = { ...(i.seat ? { seat: i.seat } : {}), ...(i.hold ? { hold: true } : {}) };
    return [
      {
        item_id: m.id, name_en: m.name_en, name_ar: m.name_ar, price_fils: unitPrice(m.price_fils, chosen), qty: i.qty, note: note || null,
        ...(chosen.length ? { options: lineOptions(chosen) } : {}), ...seat,
      },
      ...lineOptions(routed).map((o): PricedLine => ({
        item_id: null, name_en: `+ ${o.en}`, name_ar: o.ar ? `+ ${o.ar}` : null, price_fils: o.fils, qty: i.qty * o.qty,
        note: `${m.name_ar || m.name_en}`.slice(0, 120), options: [{ ...o, qty: 1 }], ...seat,
      })),
    ];
  });
  return { ok: true, lines, totalFils: linesTotal(lines) };
}

export const linesTotal = (lines: { price_fils: number; qty: number }[]) => lines.reduce((sum, l) => sum + l.price_fils * l.qty, 0);

/** "1.500" -> 1500 fils. Null when it is not a price with up to 3 decimals. */
export function parsePriceFils(text: string): number | null {
  const t = text.trim();
  if (!/^\d{1,5}(\.\d{1,3})?$/.test(t)) return null;
  const [whole, dec = ""] = t.split(".");
  return Number(whole) * 1000 + Number(dec.padEnd(3, "0"));
}

export const filsText = (fils: number) => (fils / 1000).toFixed(3);

const NEXT: Record<OrderStatus, Partial<Record<OrderAction, OrderStatus>>> = {
  // "serve" straight from new or accepted (Saad, 2026-12-01): the board has one step, Served, with no time promise.
  new: { accept: "accepted", serve: "served", cancel: "cancelled" },
  accepted: { ready: "ready", serve: "served", cancel: "cancelled" },
  ready: { serve: "served" },
  served: {},
  cancelled: {},
};

/**
 * The database change for a staff action, or null when the action is not allowed from this status.
 * With `staffId` it also notes WHO pressed the button (0035), for the owner's response times per staff member.
 */
export function orderPatch(current: OrderStatus, action: OrderAction, minutes: number | undefined, nowIso: string, staffId?: string): Record<string, unknown> | null {
  const status = NEXT[current]?.[action];
  if (!status) return null;
  const by = (column: string) => (staffId ? { [column]: staffId } : {});
  if (action === "accept") {
    if (!READY_MINUTES.includes(minutes as (typeof READY_MINUTES)[number])) return null;
    return { status, accepted_at: nowIso, ready_minutes: minutes, ...by("accepted_by") };
  }
  if (action === "ready") return { status, ready_at: nowIso, ...by("ready_by") };
  if (action === "serve") return { status, served_at: nowIso, ...by("served_by") };
  return { status, cancelled_at: nowIso };
}

/** The columns orderPatch adds for `staffId`. A database without 0035 does not have them. */
export const ORDER_STAFF_COLUMNS = ["accepted_by", "ready_by", "served_by"] as const;

/** A tab can be closed only when no round is still waiting or being made. */
export const tabCanClose = (orders: { status: string }[]) => !orders.some((o) => o.status === "new" || o.status === "accepted");

// ---- reports ----------------------------------------------------------------------------------------------------

const bahrain = (iso: string) => new Date(new Date(iso).getTime() + 3 * 3600_000);
export const bahrainHour = (iso: string) => bahrain(iso).getUTCHours();

export const DAY_PARTS = ["morning", "afternoon", "evening", "late"] as const;
export type DayPart = (typeof DAY_PARTS)[number];

/** Bahrain time: morning 6 to 12, afternoon 12 to 18, evening 18 to 24, late 0 to 6. */
export function dayPart(iso: string): DayPart {
  const h = bahrainHour(iso);
  if (h < 6) return "late";
  if (h < 12) return "morning";
  return h < 18 ? "afternoon" : "evening";
}

export const minutesBetween = (from: string, to: string) => (new Date(to).getTime() - new Date(from).getTime()) / 60_000;

type Avg = { count: number; avgMinutes: number | null };
const avg = (values: number[]): Avg => ({
  count: values.length,
  avgMinutes: values.length ? Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10 : null,
});

export const WAIT_MEASURES = ["accept", "ready", "coal", "waiter", "bill"] as const;
export type WaitMeasure = (typeof WAIT_MEASURES)[number];
export type WaitRow = { part: DayPart } & Record<WaitMeasure, Avg>;

type ReportOrder = { created_at: string; accepted_at?: string | null; ready_at?: string | null };
type ReportRequest = { kind: string; created_at: string; handled_at?: string | null };

/** Average waits per part of the day. A wait counts only once it has ended, so open requests never skew the numbers. */
export function waitTable(orders: ReportOrder[], requests: ReportRequest[]): WaitRow[] {
  return DAY_PARTS.map((part) => {
    const os = orders.filter((o) => dayPart(o.created_at) === part);
    const rs = requests.filter((r) => dayPart(r.created_at) === part && r.handled_at);
    const req = (...kinds: RequestKind[]) => avg(rs.filter((r) => kinds.includes(r.kind as RequestKind)).map((r) => minutesBetween(r.created_at, r.handled_at!)));
    return {
      part,
      accept: avg(os.filter((o) => o.accepted_at).map((o) => minutesBetween(o.created_at, o.accepted_at!))),
      ready: avg(os.filter((o) => o.ready_at).map((o) => minutesBetween(o.created_at, o.ready_at!))),
      coal: req("coal"),
      waiter: req("waiter"),
      bill: req("bill", "cash", "machine"),
    };
  });
}

/** A count, its average and its longest wait, in minutes. */
export type Timed = Avg & { longestMinutes: number | null };
const timed = (values: number[]): Timed => ({ ...avg(values), longestMinutes: values.length ? Math.round(Math.max(...values) * 10) / 10 : null });

export type StaffRow = {
  staffId: string;
  /** Null when the person is no longer on the team list. */
  name: string | null;
  /** Rounds this person entered for a table themselves. */
  taken: number;
  /** Guests' rounds this person accepted: the wait from the guest sending it to the tap on Accept. */
  accept: Timed;
  /** Calls this person answered (waiter, bill, cash, coal): the wait from the guest's tap to "done". */
  calls: Timed;
};

type StaffOrder = ReportOrder & { source?: string | null; created_by?: string | null; accepted_by?: string | null };
type StaffRequest = ReportRequest & { handled_by?: string | null };

/**
 * Response times per staff member, busiest first. A round a waiter entered themselves is counted as "taken" and
 * left out of the accept time: nobody was waiting for an answer. Only people with something to show are listed.
 */
export function staffTable(orders: StaffOrder[], requests: StaffRequest[], names: Map<string, string>): StaffRow[] {
  const work = new Map<string, { taken: number; accept: number[]; calls: number[] }>();
  const of = (id: string) => work.get(id) ?? work.set(id, { taken: 0, accept: [], calls: [] }).get(id)!;
  for (const o of orders) {
    if (o.source === "staff") { if (o.created_by) of(o.created_by).taken += 1; continue; }
    if (o.accepted_by && o.accepted_at) of(o.accepted_by).accept.push(minutesBetween(o.created_at, o.accepted_at));
  }
  for (const r of requests) {
    if (r.handled_by && r.handled_at && (REQUEST_KINDS as readonly string[]).includes(r.kind)) of(r.handled_by).calls.push(minutesBetween(r.created_at, r.handled_at));
  }
  return [...work.entries()]
    .map(([staffId, w]) => ({ staffId, name: names.get(staffId) ?? null, taken: w.taken, accept: timed(w.accept), calls: timed(w.calls) }))
    .sort((a, b) => b.taken + b.accept.count + b.calls.count - (a.taken + a.accept.count + a.calls.count) || (a.name ?? "").localeCompare(b.name ?? ""));
}

type SaleLine = { order_id: string; name_en: string; price_fils: number; qty: number; created_at: string };

/** Sales from lines of orders that were not cancelled. Ordered value, not money received. */
export function salesReport(lines: SaleLine[], cancelledOrderIds: Set<string>) {
  const live = lines.filter((l) => !cancelledOrderIds.has(l.order_id));
  const perHour = Array.from({ length: 24 }, (_, hour) => ({ hour, fils: 0 }));
  const items = new Map<string, { name: string; qty: number; fils: number }>();
  for (const l of live) {
    const fils = l.price_fils * l.qty;
    perHour[bahrainHour(l.created_at)].fils += fils;
    const it = items.get(l.name_en) ?? { name: l.name_en, qty: 0, fils: 0 };
    it.qty += l.qty;
    it.fils += fils;
    items.set(l.name_en, it);
  }
  return { totalFils: linesTotal(live), perHour, items: [...items.values()].sort((a, b) => b.fils - a.fils) };
}

// ---- shared extra groups and the dish's set-up (0063) ---------------------------------------------------------

/** A group of options the owner builds once ("Breakfast add-ons") and puts on many dishes. */
export type SharedGroup = { id: string; name_en: string; name_ar: string | null; multi: boolean; min_pick: number; max_pick: number | null; options: Choice[]; active?: boolean };
/** A dish's extra set-up (menu_items.setup, 0063): its shared groups, the "add a drink?" prompt, its allergens. */
export type DishSetup = { groups?: string[]; prompt?: { en: string; ar?: string | null; ids: string[] }; allergens?: string[] };
export const ALLERGENS = ["gluten", "dairy", "egg", "nuts", "peanuts", "sesame", "fish", "shellfish", "soy", "mustard", "celery"] as const;
/** First shared group's question number: the dish's own questions are 0 to 3. */
export const SHARED_G = 100;

/**
 * The dish's own options followed by its shared groups' options, each stamped with its group's question and rules,
 * and anything whose stock ran out marked `out`. Every screen and the pricing use this list, so indexes agree.
 */
export function expandChoices(own: Choice[] | null | undefined, setup: DishSetup | null | undefined, shared: ReadonlyMap<string, SharedGroup>, outStock: ReadonlySet<string> = new Set()): Choice[] | null {
  const groups = (setup?.groups ?? []).map((id) => shared.get(id)).filter((g): g is SharedGroup => Boolean(g && g.active !== false));
  const list: Choice[] = [
    ...(own ?? []),
    ...groups.flatMap((sg, i) => (sg.options ?? []).map((o): Choice => ({
      ...o, extra: sg.multi, g: SHARED_G + i, sg: sg.id,
      q: { en: sg.name_en, ar: sg.name_ar, min: sg.min_pick, ...(sg.multi && sg.max_pick ? { max: sg.max_pick } : {}) },
    }))),
  ].map((c) => (c.use?.some((u) => outStock.has(u.s)) ? { ...c, out: true } : c));
  return list.length ? list : null;
}

/** Reads menu_items.setup as stored; anything malformed is dropped. */
export function readSetup(raw: unknown): DishSetup {
  const s = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const ids = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && /^[0-9a-f-]{36}$/i.test(x)).slice(0, 12) : []);
  const p = s.prompt as Record<string, unknown> | undefined;
  return {
    ...(ids(s.groups).length ? { groups: ids(s.groups) } : {}),
    ...(p && typeof p.en === "string" && p.en.trim() && ids(p.ids).length ? { prompt: { en: p.en.trim().slice(0, 60), ar: typeof p.ar === "string" ? p.ar.trim().slice(0, 60) || null : null, ids: ids(p.ids).slice(0, 8) } } : {}),
    ...(Array.isArray(s.allergens) ? { allergens: (s.allergens as unknown[]).filter((a): a is string => (ALLERGENS as readonly string[]).includes(a as string)) } : {}),
  };
}

/** Stock each option of the lines uses (amount × option count × line quantity), added up per stock item. */
export function optionUsage(lines: { qty: number; options?: LineOption[] | null }[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const l of lines) for (const o of l.options ?? []) for (const u of o.use ?? []) out.set(u.s, (out.get(u.s) ?? 0) + u.q * o.qty * l.qty);
  return out;
}
