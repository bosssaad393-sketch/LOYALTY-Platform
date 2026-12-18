// The till's new round (the ticket staff build in Take order), with dish options and combo picks (0043). Pure, safe in
// the browser. The server prices everything again from its own menu (rules.priceCart); these numbers are for the screen.
import { choiceGroup, chosenOptions, optionsFils, type Choice } from "./rules";

export type TicketDish = { id: string; priceFils: number; choices?: Choice[] | null };
export type TicketLine = { key: string; id: string; opts: number[]; qty: number; note: string };

/** One line per dish AND set of options: two "Burger, no onion" join, "Burger, extra cheese" is its own line. */
export const lineKey = (id: string, opts: readonly number[]) => `${id}|${[...opts].sort((a, b) => a - b).join(",")}`;

/** The "choose one" questions a dish asks, in order (group numbers). */
export const groupsOf = (choices: Choice[] | null | undefined): number[] =>
  [...new Set((choices ?? []).filter((c) => !c.extra).map(choiceGroup))].sort((a, b) => a - b);

/** The questions not answered yet: the line cannot go on the ticket until this is empty. */
export function unanswered(choices: Choice[] | null | undefined, opts: readonly number[]): number[] {
  const answered = new Set(opts.map((k) => choices?.[k]).filter((c): c is Choice => !!c && !c.extra).map(choiceGroup));
  return groupsOf(choices).filter((g) => !answered.has(g));
}

/** Tapping option k: an extra switches on or off; a "choose one" answer replaces the other answer to its question. */
export function toggleOpt(choices: Choice[] | null | undefined, opts: readonly number[], k: number): number[] {
  const c = choices?.[k];
  if (!c) return [...opts];
  if (opts.includes(k)) return opts.filter((n) => n !== k);
  if (c.extra) return [...opts, k];
  return [...opts.filter((n) => { const o = choices?.[n]; return o && (o.extra || choiceGroup(o) !== choiceGroup(c)); }), k];
}

export const unitFils = (dish: TicketDish, opts: readonly number[]) => dish.priceFils + optionsFils(chosenOptions(dish.choices, [...opts]));

/** Adds qty of a dish with these options, joining an equal line. Lines stay in the order they were first added. */
export function addLine(lines: readonly TicketLine[], id: string, opts: readonly number[], qty = 1, max = 20): TicketLine[] {
  const key = lineKey(id, opts);
  const at = lines.findIndex((l) => l.key === key);
  if (at < 0) return [...lines, { key, id, opts: [...opts].sort((a, b) => a - b), qty: Math.min(max, qty), note: "" }];
  return lines.map((l, i) => (i === at ? { ...l, qty: Math.min(max, l.qty + qty) } : l));
}

/** Changes a line's quantity; at zero the line goes. */
export const bumpLine = (lines: readonly TicketLine[], key: string, by: number, max = 20): TicketLine[] =>
  lines.map((l) => (l.key === key ? { ...l, qty: Math.max(0, Math.min(max, l.qty + by)) } : l)).filter((l) => l.qty > 0);

export function ticketTotal(lines: readonly TicketLine[], dishes: ReadonlyMap<string, TicketDish>): number {
  return lines.reduce((sum, l) => { const d = dishes.get(l.id); return sum + (d ? unitFils(d, l.opts) * l.qty : 0); }, 0);
}

/** What POST /api/staff/board/add (and away) take. */
export const ticketItems = (lines: readonly TicketLine[]) =>
  lines.map((l) => ({ id: l.id, qty: l.qty, ...(l.opts.length ? { opts: l.opts } : {}), ...(l.note.trim() ? { note: l.note.trim() } : {}) }));
