// The owner's Stock overview (GET /api/owner/stock): pure, no database. Stock items have no cost yet (0051), so the
// stock value is null ("add costs"), never estimated.
import { isLow, isOut, type MoveKind, type StockItem } from "./till/stock";

export type StockNotice = { id: string; name: string; unit: string; onHand: number; lowAt: number | null; out: boolean };
export type StockMoveRow = { id: string; name: string; unit: string; kind: MoveKind; delta: number; note: string | null; at: string };
export type StockOverview = {
  ready: boolean;
  active: number;
  low: number;
  out: number;
  valueFils: null;
  /** Out of stock first, then the lowest against its warning level. */
  notices: StockNotice[];
  moves: StockMoveRow[];
};

export function stockOverview(items: StockItem[] | null, moves: { id: string; stockId: string; kind: MoveKind; delta: number; note: string | null; at: string }[]): StockOverview {
  if (!items) return { ready: false, active: 0, low: 0, out: 0, valueFils: null, notices: [], moves: [] };
  const active = items.filter((s) => s.active);
  const out = active.filter(isOut);
  const low = active.filter((s) => isLow(s) && !isOut(s));
  const ratio = (s: StockItem) => (s.lowAt ? s.onHand / s.lowAt : 0);
  const notices = [...out, ...low.sort((a, b) => ratio(a) - ratio(b) || a.name.localeCompare(b.name))]
    .map((s) => ({ id: s.id, name: s.name, unit: s.unit, onHand: s.onHand, lowAt: s.lowAt, out: isOut(s) }));
  const byId = new Map(items.map((s) => [s.id, s]));
  return {
    ready: true,
    active: active.length,
    low: low.length,
    out: out.length,
    valueFils: null,
    notices,
    moves: moves.map((m) => ({ id: m.id, name: byId.get(m.stockId)?.name ?? "?", unit: byId.get(m.stockId)?.unit ?? "", kind: m.kind, delta: m.delta, note: m.note, at: m.at })),
  };
}
