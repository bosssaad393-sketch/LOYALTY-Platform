import type { AwayRow } from "../away";
import type { Reservation } from "@/lib/table/reservations";
import type { Choice } from "@/lib/table/rules";

/**
 * The till screen's view of GET /api/staff/board: every table as a tile, in floor order, with its state at a glance.
 * Pure functions only (no fetch, no React), so tests/tillScreen.test.ts can check them.
 */

export type BoardLine = { id?: string; name: string; nameAr?: string | null; qty: number; note: string | null; pos?: string; posGroup?: string | null };
export type BoardOrder = { id: string; table: string; status: "new" | "accepted" | "ready"; source: string; at: string; acceptedAt: string | null; readyMinutes: number | null; lines: BoardLine[]; /** Kept back until staff press Fire (0063). */ held?: boolean };
export type BoardCall = { id: string; table: string; kind: string; at: string; reward?: string; guest?: string | null };
export type BoardTab = { id: string; table: string; openedAt: string; name?: string | null; covers?: number | null; totalFils: number; paidFils: number; balanceFils: number; paying: boolean; pointsTo: string | null; /** Every guest card on the bill (0053): first name, visits, usual dish, labels. */ guests?: { name: string; visits: number; favourite: string | null; tags: string[] }[]; canClose: boolean; lines?: { name: string; nameAr?: string | null; qty: number; priceFils: number }[];
  /** The bill after voids, discounts and VAT (0048); older servers leave these out. */
  bill?: { subtotalFils: number; voidFils: number; discountFils: number; vatFils: number; totalFils: number; netFils: number; rateBp: number | null; inclusive: boolean } | null;
  onlineFils?: number;
  tillPaid?: { id: string; method: string; amountFils: number; tenderedFils: number | null; at: string }[];
  adjustments?: { id: string; kind: "discount" | "void"; amountFils: number | null; percentBp: number | null; itemName: string | null; qty: number | null; reason: string }[] };
export type BoardCardPaid = { id: string; table: string; amountFils: number; method: string | null; at: string; closed: boolean };
export type BoardServed = { id: string; table: string; at: string; lines: BoardLine[] };
/** zone, seats, shape and plan cell come from 0049; older servers leave them out. */
export type BoardTable = { id: string; label: string; zone?: string | null; seats?: number | null; shape?: "square" | "round" | "long" | null; x?: number | null; y?: number | null };
export type { AwayRow };
export type BoardData = {
  now: string;
  /** Set by the venue hub (hub/) when it answers with no internet: the board is its copy plus what it took since. */
  offline?: boolean;
  tables: BoardTable[];
  /** Pick-up and delivery-app orders with an open bill (0046), each on its own hidden table. Older servers leave it out. */
  away?: AwayRow[];
  calls: BoardCall[];
  orders: BoardOrder[];
  tabs: BoardTab[];
  cardPaid: BoardCardPaid[];
  guestCancelled?: { id: string; table: string; at: string; lines: { name: string; nameAr?: string | null; qty: number }[] }[];
  /** Rounds already served on open tabs (added for the till; older servers leave it out). */
  served?: BoardServed[];
  /** The menu, for taking an order at the till. Sold-out dishes come with available: false. */
  menu?: BoardMenuSection[];
  /** The till's money settings and the open shift (0048). Older servers leave it out: the bill tools then stay hidden. */
  till?: { shift: { id: string; zNo: number; openedAt: string } | null; vatRateBp: number | null; pricesIncludeVat: boolean; features: Record<"vat" | "receipts" | "discounts" | "voids" | "split" | "shifts" | "floor" | "reservations" | "stock", boolean>; /** Stock items at or under their low level (0051). */ lowStock?: number; /** The venue's own BenefitPay QR picture (0057). */ benefitQr?: string | null; /** Ways to pay switched on (0064). */ payMethods?: Partial<Record<"cash" | "card" | "benefit" | "voucher" | "gift" | "debt" | "cheque" | "wallet", boolean>> };
  /** Bookings that hold a table now and guest requests still waiting (0050). Older servers leave it out. */
  reservations?: Reservation[];
};
/** `choices`: the dish's options and combo picks (0043), the same the guest sees on the table page. */
export type BoardMenuItem = { id: string; name: string; nameAr?: string | null; priceFils: number; available: boolean; choices?: Choice[] | null;
  /** 0063: the dish photo, the "add a drink?" prompt after it, its allergens. */
  imageUrl?: string; /** What is in the dish, as the guest menu describes it. */ note?: string; noteAr?: string; prompt?: { en: string; ar?: string | null; ids: string[] }; allergens?: string[] };
export type BoardMenuSection = { id: string; name: string; nameAr?: string | null; items: BoardMenuItem[] };

/** A label starting with "O-" is an outside table (Al Roshinah: "O-1".."O-30"). */
export const isOutside = (label: string) => /^o-/i.test(label.trim());

/** 1, 2, 10 (not 1, 10, 2); then letters. Same order for "O-2" and "O-10". */
const byLabel = (a: string, b: string) => a.localeCompare(b, "en", { numeric: true, sensitivity: "base" });

/** Inside tables first, then outside, each in numeric order. */
export function sortTables<T extends { label: string }>(tables: readonly T[]): T[] {
  return [...tables].sort((a, b) => Number(isOutside(a.label)) - Number(isOutside(b.label)) || byLabel(a.label, b.label));
}

export type TableGroup<T> = { key: "inside" | "outside" | "all" | "away"; tables: T[] };

/**
 * Inside and Outside when the venue has "O-" tables; otherwise one group ("all") with every table, so a venue that names
 * its tables differently never sees an empty or wrong heading. Empty groups are left out.
 */
export function groupTables<T extends { label: string }>(tables: readonly T[]): TableGroup<T>[] {
  const sorted = sortTables(tables);
  const outside = sorted.filter((t) => isOutside(t.label));
  if (outside.length === 0) return sorted.length ? [{ key: "all", tables: sorted }] : [];
  const inside = sorted.filter((t) => !isOutside(t.label));
  return [...(inside.length ? [{ key: "inside" as const, tables: inside }] : []), { key: "outside" as const, tables: outside }];
}

/**
 * The loudest thing on the table wins: a round not served yet, then an open bill, then free. The till has no accept or
 * ready step (owner's choice, 2026-12-01): a round is new until it is served or cancelled.
 */
export type TileState = "new" | "open" | "free";

export type Tile = {
  id: string;
  label: string;
  state: TileState;
  /** Rounds sent and not served yet (any of new, accepted, ready: older rounds may still carry those steps). */
  newRounds: number;
  /** Open calls on the table, oldest first (waiter, bill, coal, cash, reward). */
  calls: string[];
  /** The open tab's total, or null when nothing is open. */
  totalFils: number | null;
  /** Something staff should do now: a round to serve or a call. */
  attention: boolean;
  /** The open bill's name, guests and when it opened (0049), for the tile. */
  name?: string | null;
  covers?: number | null;
  openedAt?: string | null;
};

export function tileFor(table: BoardTable, data: Pick<BoardData, "orders" | "calls" | "tabs">): Tile {
  const newRounds = data.orders.filter((o) => o.table === table.label).length;
  const calls = data.calls.filter((c) => c.table === table.label).map((c) => c.kind);
  const tab = data.tabs.find((t) => t.table === table.label);
  const state: TileState = newRounds > 0 ? "new" : tab ? "open" : "free";
  return { id: table.id, label: table.label, state, newRounds, calls, totalFils: tab ? tab.totalFils : null, attention: newRounds > 0 || calls.length > 0, name: tab?.name ?? null, covers: tab?.covers ?? null, openedAt: tab?.openedAt ?? null };
}

export type TillFilter = "all" | "attention" | "open";

export const matchesFilter = (tile: Tile, filter: TillFilter) =>
  filter === "all" ? true : filter === "attention" ? tile.attention : tile.totalFils !== null;

export function filterCounts(tiles: readonly Tile[]): Record<TillFilter, number> {
  return { all: tiles.length, attention: tiles.filter((t) => t.attention).length, open: tiles.filter((t) => t.totalFils !== null).length };
}

/** Every alert the till rings for, by id (same set as the board): calls, new rounds, card payments, rounds a guest took back. */
export function alertIds(data: BoardData): string[] {
  return [
    ...data.calls.map((c) => c.id),
    ...data.orders.filter((o) => o.status === "new").map((o) => o.id),
    ...(data.cardPaid ?? []).map((p) => p.id),
    ...(data.guestCancelled ?? []).map((c) => `x:${c.id}`),
  ];
}

/** The ids in `now` that were not in `seen`. */
export const freshIds = (seen: ReadonlySet<string>, now: readonly string[]) => now.filter((id) => !seen.has(id));

/** The floor's groups, then the open pick-up and delivery orders (0046) as their own group, oldest number first. */
export function tillGroups<T extends { id: string; label: string }>(tables: readonly T[], away: readonly (T & { no: number })[] = []): TableGroup<T>[] {
  const groups = groupTables(tables);
  return away.length ? [...groups, { key: "away", tables: [...away].sort((a, b) => a.no - b.no) }] : groups;
}
