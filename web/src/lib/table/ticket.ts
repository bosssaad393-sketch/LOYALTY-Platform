// The till's new round (the ticket staff build in Take order), with dish options and combo picks (0043). Pure, safe in
// the browser. The server prices everything again from its own menu (rules.priceCart); these numbers are for the screen.
import { choiceGroup, chosenOptions, groupKey, missingGroups, unitPrice, type Choice } from "./rules";

export type TicketDish = { id: string; priceFils: number; choices?: Choice[] | null };
export type TicketLine = { key: string; id: string; opts: number[]; qty: number; note: string; seat?: number; /** Hold & Fire: sent as a held round. */ hold?: boolean };

/** One line per dish AND set of options: two "Burger, no onion" join, "Burger, extra cheese" is its own line. */
export const lineKey = (id: string, opts: readonly number[], seat?: number) => `${id}|${[...opts].sort((a, b) => a - b).join(",")}${seat ? `|s${seat}` : ""}`;

/** The "choose one" questions a dish asks, in order (group numbers). */
export const groupsOf = (choices: Choice[] | null | undefined): number[] =>
  [...new Set((choices ?? []).filter((c) => !c.extra).map(choiceGroup))].sort((a, b) => a - b);

/** The groups not answered yet (required questions, "choose 2"): the line cannot go on the ticket until this is empty. */
export const unanswered = (choices: Choice[] | null | undefined, opts: readonly number[]): string[] => missingGroups(choices, opts).map((r) => r.key);

/** Tapping option k: an extra switches on or off; a "choose one" answer replaces the other answer to its question (tap again = none, for optional ones). */
export function toggleOpt(choices: Choice[] | null | undefined, opts: readonly number[], k: number): number[] {
  const c = choices?.[k];
  if (!c || c.out) return [...opts];
  if (opts.includes(k)) return opts.filter((n) => n !== k);
  if (c.extra) return clean(choices, [...opts, k]);
  return [...opts.filter((n) => { const o = choices?.[n]; return o && groupKey(o) !== groupKey(c); }), k];
}

/** One more (by 1) or one less (by -1) of extra k, within its own limit and its group's. */
export function bumpOpt(choices: Choice[] | null | undefined, opts: readonly number[], k: number, by: 1 | -1): number[] {
  if (by < 0) { const at = opts.lastIndexOf(k); return at < 0 ? [...opts] : opts.filter((_, i) => i !== at); }
  return clean(choices, [...opts, k]);
}
/** Only what the dish allows (a pick past a limit is dropped). */
const clean = (choices: Choice[] | null | undefined, opts: number[]) => {
  const kept = chosenOptions(choices, opts);
  const out: number[] = [];
  const left = [...kept];
  for (const k of opts) { const at = left.indexOf(choices![k]); if (at >= 0) { out.push(k); left.splice(at, 1); } }
  return out;
};
/** How many times option k is on the line. */
export const optCount = (opts: readonly number[], k: number) => opts.filter((n) => n === k).length;

export const unitFils = (dish: TicketDish, opts: readonly number[]) => unitPrice(dish.priceFils, chosenOptions(dish.choices, [...opts]));

/** A dish's lowest price on the tile: its smallest size when it has sizes. */
export const fromFils = (dish: TicketDish) => {
  const sizes = (dish.choices ?? []).filter((c) => c.size && !c.out).map((c) => c.fils ?? 0);
  return sizes.length ? Math.min(...sizes) : dish.priceFils;
};

/** Adds qty of a dish with these options, joining an equal line. Lines stay in the order they were first added. */
export function addLine(lines: readonly TicketLine[], id: string, opts: readonly number[], qty = 1, max = 20, seat?: number): TicketLine[] {
  const key = lineKey(id, opts, seat);
  const at = lines.findIndex((l) => l.key === key);
  if (at < 0) return [...lines, { key, id, opts: [...opts].sort((a, b) => a - b), qty: Math.min(max, qty), note: "", ...(seat ? { seat } : {}) }];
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
  lines.map((l) => ({ id: l.id, qty: l.qty, ...(l.opts.length ? { opts: l.opts } : {}), ...(l.note.trim() ? { note: l.note.trim() } : {}), ...(l.seat ? { seat: l.seat } : {}), ...(l.hold ? { hold: true } : {}) }));

/** Repeat: the same dish with the same options (and seat) once more. */
export const repeatLine = (lines: readonly TicketLine[], key: string, max = 20): TicketLine[] => bumpLine(lines, key, 1, max);
