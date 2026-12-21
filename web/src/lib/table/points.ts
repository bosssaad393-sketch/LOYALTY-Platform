import "server-only";
import { must } from "../must";
import { db } from "../supabase";
import { canRedeem } from "../ledger";
import { posSale } from "../ledgerDb";
import { refreshWalletCards } from "../staffApi";
import { missing } from "../till/store";
import { mostOften } from "../guestCrm";

// Points for a table's bill, added by themselves. The guest's phone remembers their card (a cookie set when they open their
// own card page); the first card seen on a table's open tab is linked to it, and when the tab is paid the bill's points go to
// that card. The database function does the counting and refuses a second earn for the same tab ("tab:<id>").

export const GUEST_CARD_COOKIE = "orbyn_card";
import { UUID_RE as UUID } from "../ids";


/** The card id this phone remembers, from a raw Cookie header. Anything that is not a card id counts as none. */
export function guestCardFrom(cookieHeader: string | null): string | null {
  const m = /(?:^|;\s*)orbyn_card=([^;]+)/.exec(cookieHeader ?? "");
  const v = m ? decodeURIComponent(m[1]) : "";
  return UUID.test(v) ? v.toLowerCase() : null;
}

/** Whole points a bill earns at this venue: the same rule as the database (floor of BHD times the rate). */
export const pointsFor = (totalFils: number, perBhd: number) => (totalFils > 0 && perBhd > 0 ? Math.floor((totalFils / 1000) * perBhd) : 0);

type CardRow = { id: string; code: string; venue_id: string; members: { name: string; deleted_at: string | null } | null };

/** A card of this venue whose guest has not deleted their data. */
export async function venueCard(venueId: string, cardId: string): Promise<{ id: string; code: string; firstName: string } | null> {
  if (!UUID.test(cardId)) return null;
  const c = must(await db().from("cards").select("id, code, venue_id, members(name, deleted_at)").eq("id", cardId).eq("venue_id", venueId).maybeSingle()) as unknown as CardRow | null;
  if (!c || !c.members || c.members.deleted_at) return null;
  return { id: c.id, code: String(c.code).trim(), firstName: c.members.name.trim().split(/\s+/)[0] };
}

export type Reward = { points: number; goal: number; text: string; ready: boolean };

/** What this card can claim here: its points against the venue's reward. Null when the card is not this venue's. */
export async function rewardFor(venueId: string, cardId: string): Promise<Reward | null> {
  if (!UUID.test(cardId)) return null;
  const c = must(await db().from("cards").select("id, points, venue_id, members(name, deleted_at), venues(reward_goal, reward_text)").eq("id", cardId).eq("venue_id", venueId).maybeSingle()) as unknown as
    | { points: number; members: { deleted_at: string | null } | null; venues: { reward_goal: number | null; reward_text: string | null } | null }
    | null;
  if (!c || !c.members || c.members.deleted_at || !c.venues) return null;
  const points = Number(c.points ?? 0);
  const goal = Number(c.venues.reward_goal ?? 0);
  return { points, goal, text: (c.venues.reward_text ?? "").trim(), ready: canRedeem(points, goal) };
}

/**
 * Links the phone's card to the open tab: the first card on a tab keeps it (tabs.card_id). Another guest's card seen on the
 * same open tab is added beside it (tab_guests, 0053), so friends at one table each get their visit or share of the points
 * even when one of them pays for everyone ("It's on me"). Returns the tab's first card after the attempt.
 */
export async function linkCard(venueId: string, tabId: string, current: string | null, phoneCard: string | null): Promise<string | null> {
  if (!phoneCard) return current;
  if (current) {
    if (current !== phoneCard && (await venueCard(venueId, phoneCard))) await addTabGuest(venueId, tabId, phoneCard).catch(() => false);
    return current;
  }
  if (!(await venueCard(venueId, phoneCard))) return null;
  const done = must(await db().from("tabs").update({ card_id: phoneCard }).eq("id", tabId).eq("venue_id", venueId).eq("status", "open").is("card_id", null).select("card_id")) as { card_id: string }[];
  if (done.length) return phoneCard;
  const again = must(await db().from("tabs").select("card_id").eq("id", tabId).eq("venue_id", venueId).maybeSingle()) as { card_id: string | null } | null;
  if (again?.card_id && again.card_id !== phoneCard) await addTabGuest(venueId, tabId, phoneCard).catch(() => false);
  return again?.card_id ?? null;
}

/** The further guest cards on a tab (0053), oldest first. A database without 0053 has none. */
export async function tabGuests(venueId: string, tabId: string): Promise<string[]> {
  const r = await db().from("tab_guests").select("card_id, added_at").eq("venue_id", venueId).eq("tab_id", tabId).order("added_at");
  if (r.error) {
    if (missing(r.error)) return [];
    throw new Error(r.error.message);
  }
  return ((r.data ?? []) as { card_id: string }[]).map((g) => g.card_id);
}

/** Adds a card of this venue to an OPEN tab as a further guest, once. False when the tab is not open or 0053 is missing. */
export async function addTabGuest(venueId: string, tabId: string, cardId: string): Promise<boolean> {
  const tab = must(await db().from("tabs").select("card_id").eq("id", tabId).eq("venue_id", venueId).eq("status", "open").maybeSingle()) as { card_id: string | null } | null;
  if (!tab || tab.card_id === cardId) return Boolean(tab);
  const have = await tabGuests(venueId, tabId).catch(() => null);
  if (have === null) return false;
  if (have.includes(cardId)) return true;
  if (have.length >= MAX_TAB_GUESTS) return false;
  const r = await db().from("tab_guests").insert({ venue_id: venueId, tab_id: tabId, card_id: cardId });
  if (r.error) {
    // Two phones at once: the second insert hits the primary key, which means the guest is already on the bill.
    if (/duplicate|unique/i.test(r.error.message ?? "")) return true;
    if (missing(r.error)) return false;
    throw new Error(r.error.message);
  }
  return true;
}

/** One table's party has a limit, so a bill cannot be used to hand out visits to a whole list of cards. */
export const MAX_TAB_GUESTS = 11;

/** Every card on a tab: the first one, then the further guests, each once. */
export async function tabCards(venueId: string, tabId: string, first: string | null): Promise<string[]> {
  const all = [first, ...(await tabGuests(venueId, tabId))].filter((c): c is string => Boolean(c));
  return [...new Set(all)];
}

/** Each card's part of a bill shared by `cards` guests, in whole fils; the first card takes what is left over. */
export function shareOf(totalFils: number, cards: number): { first: number; each: number } {
  if (cards <= 1) return { first: totalFils, each: totalFils };
  const each = Math.floor(totalFils / cards);
  return { first: totalFils - each * (cards - 1), each };
}

async function tabTotal(venueId: string, tabId: string): Promise<number> {
  const orders = must(await db().from("orders").select("id, status").eq("tab_id", tabId).eq("venue_id", venueId)) as { id: string; status: string }[];
  const live = orders.filter((o) => o.status !== "cancelled").map((o) => o.id);
  if (!live.length) return 0;
  const lines = must(await db().from("order_items").select("price_fils, qty").eq("venue_id", venueId).in("order_id", live)) as { price_fils: number; qty: number }[];
  return lines.reduce((s, l) => s + l.price_fils * l.qty, 0);
}

/**
 * Called right after a tab is closed as paid. Adds the bill's points to the cards on it: all of it to a single card, an
 * equal share each when several guests were on the bill (0053). Never throws: a payment must not fail because of points,
 * so a problem is written to the log for the owner instead. Returns the points added in all.
 */
export async function awardTabPoints(venueId: string, tabId: string): Promise<number | null> {
  try {
    const tab = must(await db().from("tabs").select("id, status, card_id, points_added").eq("id", tabId).eq("venue_id", venueId).maybeSingle()) as { status: string; card_id: string | null; points_added: number | null } | null;
    if (!tab || tab.status !== "paid" || !tab.card_id || (tab.points_added ?? null) !== null) return null;
    const cards: { id: string; code: string }[] = [];
    for (const id of await tabCards(venueId, tabId, tab.card_id)) {
      const card = await venueCard(venueId, id);
      if (card) cards.push(card);
    }
    if (!cards.length) return null;
    const total = await tabTotal(venueId, tabId);
    if (total <= 0) return null;
    const share = shareOf(total, cards.length);
    let added = 0;
    for (const [i, card] of cards.entries()) {
      // The first card keeps the receipt it always had, so a bill paid before 0053 can never earn twice.
      const receipt = card.id === tab.card_id ? `tab:${tabId}` : `tab:${tabId}:${card.id}`;
      try {
        const r = await posSale(venueId, card.code, (i === 0 ? share.first : share.each) / 1000, receipt);
        added += r.points_added;
        if (!r.duplicate) await refreshWalletCards(card.id, r.new_balance);
      } catch (e) {
        // A share too small for one point is normal; anything else goes to the log.
        const msg = e instanceof Error ? e.message : String(e);
        if (!/too small/i.test(msg)) await db().from("audit_log").insert({ venue_id: venueId, actor: "system", action: "tab_points_failed", detail: { tab: tabId, error: msg.slice(0, 200) } });
      }
    }
    await db().from("tabs").update({ points_added: added }).eq("id", tabId).eq("venue_id", venueId);
    return added;
  } catch (e) {
    console.error("tab points failed", e instanceof Error ? e.message : e);
    return null;
  }
}

/** First names of the guests linked to these tabs, for the staff board. Never a phone or email. */
export async function cardNames(venueId: string, cardIds: string[]): Promise<Map<string, string>> {
  if (!cardIds.length) return new Map();
  const rows = must(await db().from("cards").select("id, venue_id, members(name, deleted_at)").eq("venue_id", venueId).in("id", cardIds)) as unknown as CardRow[];
  return new Map(rows.filter((c) => c.members && !c.members.deleted_at).map((c) => [c.id, c.members!.name.trim().split(/\s+/)[0]]));
}

export async function venueRate(venueId: string): Promise<number> {
  const v = must(await db().from("venues").select("points_per_bhd").eq("id", venueId).maybeSingle()) as { points_per_bhd: number } | null;
  return Number(v?.points_per_bhd ?? 0);
}

/** What staff see about a guest on a bill: first name, how often they came, what they usually order, the venue's labels. */
export type GuestBrief = { cardId: string; name: string; visits: number; favourite: string | null; tags: string[] };

/**
 * One line per guest card for the till and the board ("know the guest"). Visits = the card's counted visits, or its paid
 * bills when that is more. Favourite = the dish on their earlier paid bills most often (none until it is clear).
 * Never a phone, email or birthday.
 */
export async function guestBriefs(venueId: string, cardIds: string[]): Promise<Map<string, GuestBrief>> {
  const ids = [...new Set(cardIds)].filter((c) => UUID.test(c));
  if (!ids.length) return new Map();
  type Got = { data: unknown; error: { code?: string; message: string } | null };
  let got: Got = await db().from("cards").select("id, venue_id, visits, tags, members(name, deleted_at)").eq("venue_id", venueId).in("id", ids);
  if (missing(got.error)) got = await db().from("cards").select("id, venue_id, visits, members(name, deleted_at)").eq("venue_id", venueId).in("id", ids);
  if (got.error) throw new Error(got.error.message);
  const cards = (got.data ?? []) as unknown as { id: string; visits: number | null; tags?: string[] | null; members: { name: string; deleted_at: string | null } | null }[];
  const live = cards.filter((c) => c.members && !c.members.deleted_at);
  if (!live.length) return new Map();
  const paidTabs = must(await db().from("tabs").select("id, card_id").eq("venue_id", venueId).eq("status", "paid").in("card_id", live.map((c) => c.id)).order("closed_at", { ascending: false }).limit(300)) as { id: string; card_id: string }[];
  const orders = paidTabs.length ? (must(await db().from("orders").select("id, tab_id, status").eq("venue_id", venueId).in("tab_id", paidTabs.map((t) => t.id))) as { id: string; tab_id: string; status: string }[]).filter((o) => o.status !== "cancelled") : [];
  const items = orders.length ? (must(await db().from("order_items").select("order_id, name_en, qty").eq("venue_id", venueId).in("order_id", orders.map((o) => o.id))) as { order_id: string; name_en: string; qty: number }[]) : [];
  const cardOfTab = new Map(paidTabs.map((t) => [t.id, t.card_id]));
  const cardOfOrder = new Map(orders.map((o) => [o.id, cardOfTab.get(o.tab_id)]));
  const dishes = new Map<string, string[]>();
  for (const i of items) {
    const card = cardOfOrder.get(i.order_id);
    if (!card) continue;
    const list = dishes.get(card) ?? [];
    for (let n = 0; n < Math.min(Math.max(Number(i.qty) || 1, 1), 5); n++) list.push(i.name_en);
    dishes.set(card, list);
  }
  return new Map(live.map((c) => {
    const bills = paidTabs.filter((t) => t.card_id === c.id).length;
    return [c.id, {
      cardId: c.id,
      name: c.members!.name.trim().split(/\s+/)[0],
      visits: Math.max(Number(c.visits) || 0, bills),
      favourite: mostOften(dishes.get(c.id) ?? []),
      tags: Array.isArray(c.tags) ? c.tags.slice(0, 8) : [],
    }];
  }));
}

/** The further guest cards (0053) of several tabs at once, for the board. A database without 0053 has none. */
export async function tabGuestsMany(venueId: string, tabIds: string[]): Promise<Map<string, string[]>> {
  if (!tabIds.length) return new Map();
  const r = await db().from("tab_guests").select("tab_id, card_id, added_at").eq("venue_id", venueId).in("tab_id", tabIds).order("added_at");
  if (r.error) {
    if (missing(r.error)) return new Map();
    throw new Error(r.error.message);
  }
  const out = new Map<string, string[]>();
  for (const g of (r.data ?? []) as { tab_id: string; card_id: string }[]) out.set(g.tab_id, [...(out.get(g.tab_id) ?? []), g.card_id]);
  return out;
}
