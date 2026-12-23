/**
 * The kitchen screen (/staff/kitchen, Saad 2026-12-12: "start working on the kitchen dashboard"). A tablet or TV in the
 * kitchen, or at the bar, shows every round still being made as a ticket, oldest first, with a timer that turns amber
 * and then red. The cook taps Start (the round is "accepted": the waiters see Preparing), ticks each dish as it is made,
 * and when every dish of a round is ticked the round is "ready" and the waiters' board says so.
 *
 * A screen can be set to a station: only the menu sections it makes (the bar: drinks). It then sees only its own dishes,
 * and a ticket leaves its screen once its own dishes are done, even while the kitchen is still on the rest of the round.
 * Pure: the screen's data in, what to draw out.
 */

import type { LineOption } from "./rules";

export type KitchenLine = { id: string; name: string; nameAr?: string | null; qty: number; note: string | null; /** Menu section id. */ cat: string | null; done: boolean;
  /** 0063: the options as data (each drawn on its own line, removals marked) and the seat. */
  options?: LineOption[]; seat?: number };
export type KitchenOrder = {
  id: string;
  table: string;
  status: "new" | "accepted" | "ready";
  source: string;
  at: string;
  acceptedAt: string | null;
  readyAt: string | null;
  /** 1 for the table's first round of the visit. */
  no: number;
  /** Kept back until staff press Fire (Hold & Fire, 0063). */
  held?: boolean;
  lines: KitchenLine[];
};
/** One dish line as drawn: the same dish with the same note is one line, `ids` are every order line behind it. */
export type KitchenDish = { ids: string[]; name: string; nameAr: string | null; qty: number; note: string | null; done: boolean; options?: LineOption[]; seat?: number };
export type KitchenSection = { cat: string | null; dishes: KitchenDish[] };
export type KitchenTicket = {
  id: string;
  table: string;
  no: number;
  status: KitchenOrder["status"];
  source: string;
  at: string;
  sections: KitchenSection[];
  /** Dishes (by quantity) on this screen, and how many are still to make. */
  items: number;
  left: number;
  /** The order lines this screen still has to make: what "Ready" ticks. */
  open: string[];
  /** Every order line this screen made: what "Undo" unticks. */
  mine: string[];
  held?: boolean;
};

/** How long a round has waited before its timer turns amber, then red (minutes). */
export const KITCHEN_WARN_MIN = 8;
export const KITCHEN_LATE_MIN = 15;
/** A finished round stays in the "Just done" row this long, so a mistaken tap can be undone. */
export const KITCHEN_RECALL_MIN = 15;

export type WaitTone = "fresh" | "warn" | "late";
export const waitTone = (minutes: number): WaitTone => (minutes >= KITCHEN_LATE_MIN ? "late" : minutes >= KITCHEN_WARN_MIN ? "warn" : "fresh");

/** Whole minutes from one time to another, never below zero. */
export const minutesSince = (from: string, now: string) => Math.max(0, Math.floor((Date.parse(now) - Date.parse(from)) / 60_000));

/** "m:ss" for the big timer on a ticket. */
export function clockText(from: string, now: string): string {
  const s = Math.max(0, Math.floor((Date.parse(now) - Date.parse(from)) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Does this line belong on a screen set to these sections? No sections chosen = the whole menu. */
export const onStation = (cat: string | null, station: string[]) => station.length === 0 || (cat !== null && station.includes(cat));

/** The lines under their menu section, sections in menu order (unknown last), the same dish and note made one line. */
export function kitchenSections(lines: KitchenLine[], catOrder: string[]): KitchenSection[] {
  const rank = (cat: string | null) => {
    const i = cat ? catOrder.indexOf(cat) : -1;
    return i === -1 ? catOrder.length : i;
  };
  const dishes = new Map<string, KitchenDish & { cat: string | null }>();
  for (const l of lines) {
    const note = l.note?.trim() || null;
    const cat = l.cat && catOrder.includes(l.cat) ? l.cat : null;
    // Done and not-done halves of the same dish stay apart, so a half-made pair is not shown as all made or none.
    const opts = l.options?.length ? JSON.stringify(l.options.map((o) => [o.en, o.qty, o.no ? 1 : 0])) : "";
    const key = `${cat ?? ""}|${l.name}|${note ?? ""}|${opts}|${l.seat ?? ""}|${l.done ? 1 : 0}`;
    const had = dishes.get(key);
    if (had) { had.ids.push(l.id); had.qty += l.qty; }
    else dishes.set(key, { ids: [l.id], name: l.name, nameAr: l.nameAr ?? null, qty: l.qty, note, done: l.done, cat, ...(l.options?.length ? { options: l.options } : {}), ...(l.seat ? { seat: l.seat } : {}) });
  }
  const out = new Map<string, KitchenSection>();
  for (const d of dishes.values()) {
    const sec = out.get(d.cat ?? "") ?? { cat: d.cat, dishes: [] };
    const { cat: _cat, ...dish } = d;
    void _cat;
    sec.dishes.push(dish);
    out.set(d.cat ?? "", sec);
  }
  for (const s of out.values()) s.dishes.sort((a, b) => Number(a.done) - Number(b.done));
  return [...out.values()].sort((a, b) => rank(a.cat) - rank(b.cat));
}

function ticketOf(o: KitchenOrder, lines: KitchenLine[], catOrder: string[]): KitchenTicket {
  return {
    id: o.id, table: o.table, no: o.no, status: o.status, source: o.source, at: o.at, ...(o.held ? { held: true } : {}),
    sections: kitchenSections(lines, catOrder),
    items: lines.reduce((n, l) => n + l.qty, 0),
    left: lines.filter((l) => !l.done).reduce((n, l) => n + l.qty, 0),
    open: lines.filter((l) => !l.done).map((l) => l.id),
    mine: lines.map((l) => l.id),
  };
}

/**
 * What a screen shows. `active` = rounds with dishes this station still has to make, oldest first (new ones and ones
 * being made alike: the oldest is always the next to cook). `done` = rounds this station finished in the last
 * KITCHEN_RECALL_MIN minutes, newest first, for Undo. Rounds with nothing for this station are left out.
 */
export function kitchenView(orders: KitchenOrder[], catOrder: string[], station: string[], now: string): { active: KitchenTicket[]; done: KitchenTicket[]; held: KitchenTicket[] } {
  const active: KitchenTicket[] = [];
  const held: KitchenTicket[] = [];
  const done: (KitchenTicket & { finished: string })[] = [];
  for (const o of orders) {
    const mine = o.lines.filter((l) => onStation(l.cat, station));
    if (!mine.length) continue;
    const t = ticketOf(o, mine, catOrder);
    // Held (Hold & Fire): shown greyed apart, not cooked until staff fire it.
    if (o.held && o.status !== "ready") { held.push(t); continue; }
    if (o.status !== "ready" && t.left > 0) { active.push(t); continue; }
    // Finished here: the round is ready, or this station's part is (the rest is still being made elsewhere).
    const finished = o.readyAt ?? o.acceptedAt ?? o.at;
    if (minutesSince(finished, now) < KITCHEN_RECALL_MIN) done.push({ ...t, finished });
  }
  active.sort((a, b) => a.at.localeCompare(b.at) || a.table.localeCompare(b.table));
  done.sort((a, b) => b.finished.localeCompare(a.finished));
  held.sort((a, b) => a.at.localeCompare(b.at));
  return { active, held, done: done.slice(0, 8).map((t) => { const { finished, ...rest } = t; void finished; return rest; }) };
}

/** Round numbers per table: each open bill's rounds in the order they came, cancelled ones not counted. */
export function roundNumbers(orders: { id: string; tab: string; at: string; status: string }[]): Map<string, number> {
  const byTab = new Map<string, { id: string; at: string }[]>();
  for (const o of orders) {
    if (o.status === "cancelled") continue;
    const list = byTab.get(o.tab) ?? [];
    list.push(o);
    byTab.set(o.tab, list);
  }
  const out = new Map<string, number>();
  for (const list of byTab.values()) list.sort((a, b) => a.at.localeCompare(b.at)).forEach((o, i) => out.set(o.id, i + 1));
  return out;
}

/** The station a screen remembers: only section ids the menu still has. */
export function cleanStation(saved: unknown, catIds: string[]): string[] {
  if (!Array.isArray(saved)) return [];
  return [...new Set(saved.filter((x): x is string => typeof x === "string" && catIds.includes(x)))];
}

/** Round ids on screen that are new since the last look: what makes the chime. */
export function freshRounds(seen: Set<string>, tickets: { id: string }[]): string[] {
  return tickets.map((t) => t.id).filter((id) => !seen.has(id));
}
