import { hasZones, zonesOf } from "@/lib/table/floor";
import { isOutside, sortTables, type BoardData, type BoardTable } from "../till/tillState";

/**
 * Waiter mode (Saad, 2026-12-18: Al Roshinah's waiters take orders on small INVO handhelds that send straight to the
 * kitchen). The handheld's view of GET /api/staff/board: tables by area, each with what the waiter must do now.
 * Pure functions only (no fetch, no React), so tests/waiter.test.ts can check them.
 */

export type WaiterTile = {
  id: string;
  label: string;
  /** free: no bill. open: a bill with nothing waiting. busy: rounds in the kitchen. ready: food to carry out. call: a guest called. */
  state: "free" | "open" | "busy" | "ready" | "call";
  totalFils: number | null;
  ready: number;
  cooking: number;
  calls: number;
  name: string | null;
};

/** What matters most wins the tile's colour: a call, then food waiting, then rounds cooking, then an open bill. */
export function waiterTile(table: BoardTable, data: Pick<BoardData, "orders" | "calls" | "tabs">): WaiterTile {
  const mine = data.orders.filter((o) => o.table === table.label);
  const ready = mine.filter((o) => o.status === "ready").length;
  const cooking = mine.length - ready;
  const calls = data.calls.filter((c) => c.table === table.label).length;
  const tab = data.tabs.find((t) => t.table === table.label);
  const state: WaiterTile["state"] = calls ? "call" : ready ? "ready" : cooking ? "busy" : tab ? "open" : "free";
  return { id: table.id, label: table.label, state, totalFils: tab ? tab.totalFils : null, ready, cooking, calls, name: tab?.name ?? null };
}

/** The areas a waiter flicks between: the venue's own zones (0049), or Inside / Outside like the till. */
export function waiterAreas(tables: readonly BoardTable[]): { key: string; label: string; tables: BoardTable[] }[] {
  const sorted = sortTables(tables);
  if (hasZones(tables)) {
    const zones = zonesOf(tables).map((z) => ({ key: `z:${z.toLowerCase()}`, label: z, tables: sorted.filter((t) => t.zone?.trim().toLowerCase() === z.toLowerCase()) }));
    const loose = sorted.filter((t) => !t.zone?.trim());
    return loose.length ? [...zones, { key: "z:", label: "Other", tables: loose }] : zones;
  }
  const inside = sorted.filter((t) => !isOutside(t.label));
  const outside = sorted.filter((t) => isOutside(t.label));
  if (!inside.length || !outside.length) return [{ key: "all", label: "All tables", tables: sorted }];
  return [{ key: "in", label: "Inside", tables: inside }, { key: "out", label: "Outside", tables: outside }];
}

/** "Mine": tables with something for a waiter to do, most urgent first (calls, then food ready, then longest cooking). */
export function needsMe(tiles: readonly WaiterTile[]): WaiterTile[] {
  const rank = { call: 0, ready: 1, busy: 2, open: 3, free: 4 } as const;
  return tiles.filter((t) => t.state === "call" || t.state === "ready").sort((a, b) => rank[a.state] - rank[b.state]);
}
