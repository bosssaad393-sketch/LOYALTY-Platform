// Profiles (the owner's guest list): each guest's habits worked out in one pass over the venue's visits and bills,
// so the list can show them without opening every record. Pure: no database, the same rules as the single record
// (guestCrm.ts), so a figure on the list and the same figure inside the record always agree.
import { bahrainWeekday, daysBetweenVisits, mostOften } from "./guestCrm";

export type VisitRow = { card_id: string; created_at: string };
export type BillRow = { id: number | string; card_id: string | null; total_fils: number | null; refunded_at: string | null };
export type LineRow = { receipt_id: number | string; name: string; qty: number | null };

export type Habits = {
  /** Days between visits on average. Null until there are two visits. */
  everyDays: number | null;
  /** 0 = Sunday, in Bahrain. Null = no clear habit yet. */
  usualWeekday: number | null;
  /** The dish on their paid bills most often. Null = no bills, or no clear favourite. */
  favourite: string | null;
  spentFils: number;
  bills: number;
};

export const NO_HABITS: Habits = { everyDays: null, usualWeekday: null, favourite: null, spentFils: 0, bills: 0 };

/** One entry per card that has a visit or a paid bill. Refunded bills and bills without a card are left out. */
export function guestHabits(visits: VisitRow[], bills: BillRow[], lines: LineRow[]): Map<string, Habits> {
  const times = new Map<string, string[]>();
  for (const v of visits) {
    const list = times.get(v.card_id);
    if (list) list.push(v.created_at); else times.set(v.card_id, [v.created_at]);
  }
  const paid = bills.filter((b) => b.card_id && !b.refunded_at);
  const owner = new Map(paid.map((b) => [String(b.id), b.card_id as string]));
  const names = new Map<string, string[]>();
  for (const l of lines) {
    const card = owner.get(String(l.receipt_id));
    if (!card) continue;
    const list = names.get(card) ?? [];
    const qty = Math.min(Math.max(Number(l.qty) || 1, 1), 20);
    for (let i = 0; i < qty; i++) list.push(String(l.name));
    names.set(card, list);
  }
  const out = new Map<string, Habits>();
  const at = (card: string) => {
    let h = out.get(card);
    if (!h) { h = { ...NO_HABITS }; out.set(card, h); }
    return h;
  };
  for (const [card, list] of times) {
    const h = at(card);
    h.everyDays = daysBetweenVisits(list);
    h.usualWeekday = mostOften(list.map(bahrainWeekday));
  }
  for (const b of paid) {
    const h = at(b.card_id as string);
    h.spentFils += Number(b.total_fils) || 0;
    h.bills += 1;
  }
  for (const [card, list] of names) at(card).favourite = mostOften(list);
  return out;
}

export const PROFILE_SORTS = ["recent", "visits", "spent"] as const;
export type ProfileSort = (typeof PROFILE_SORTS)[number];

type Sortable = { visits: number; lastVisit: string | null; spentFils?: number };

/** recent: last seen first (never seen last). visits: most visits first. spent: biggest total first. Ties keep their order. */
export function sortProfiles<T extends Sortable>(guests: T[], by: ProfileSort): T[] {
  const seen = (g: Sortable) => (g.lastVisit ? Date.parse(g.lastVisit) : 0);
  const key = by === "visits" ? (g: Sortable) => g.visits : by === "spent" ? (g: Sortable) => g.spentFils ?? 0 : seen;
  return guests.map((g, i) => ({ g, i })).sort((a, b) => key(b.g) - key(a.g) || a.i - b.i).map((x) => x.g);
}
