import { z } from "zod";

// The floor plan (migration 0049): zones like the old POS had (Lounge, Outdoor, Room, VIP), table seats and shape,
// and where each table stands on a grid. Pure, so tests/floor.test.ts checks it without a database.

export const SHAPES = ["square", "round", "long"] as const;
export type Shape = (typeof SHAPES)[number];
/** The plan's grid: columns by rows. A table sits in one cell (a long table spans two columns). */
export const PLAN_COLS = 8;
export const PLAN_MAX = 40;

export type FloorTable = { id: string; label: string; zone?: string | null; seats?: number | null; shape?: Shape | null; x?: number | null; y?: number | null };

/** What staff may change about a table's place on the floor (manager). null clears a value. */
export const FloorInput = z.object({
  tableId: z.uuid(),
  zone: z.string().trim().max(30).transform((v) => v || null).nullable().optional(),
  seats: z.number().int().min(1).max(99).nullable().optional(),
  shape: z.enum(SHAPES).nullable().optional(),
  x: z.number().int().min(0).max(PLAN_MAX - 1).nullable().optional(),
  y: z.number().int().min(0).max(PLAN_MAX - 1).nullable().optional(),
  pin: z.string().regex(/^\d{4,8}$/).optional(),
});

/** The bill's name and guests, any staff. Empty name = no name. */
export const TabNameInput = z.object({
  tabId: z.uuid(),
  name: z.string().trim().max(40).transform((v) => v || null).nullable().optional(),
  covers: z.number().int().min(1).max(99).nullable().optional(),
});

export const zonesOf = (tables: readonly FloorTable[]) => {
  const seen = new Map<string, string>();
  for (const t of tables) {
    const z = t.zone?.trim();
    if (z && !seen.has(z.toLowerCase())) seen.set(z.toLowerCase(), z);
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b, "en", { numeric: true, sensitivity: "base" }));
};

/** Is this venue using zones? Then the till groups by zone; otherwise it keeps its old inside/outside grouping. */
export const hasZones = (tables: readonly FloorTable[]) => tables.some((t) => !!t.zone?.trim());

/**
 * Where each table goes on the plan. Tables with a saved cell keep it; the others fill the first free cells in label
 * order, so a venue that never arranged its floor still sees a tidy plan. Two tables never share a cell: the later one
 * moves to the next free cell. Long tables take two columns.
 */
export function planCells<T extends FloorTable>(tables: readonly T[]): (T & { cx: number; cy: number; span: number })[] {
  const taken = new Set<string>();
  const key = (x: number, y: number) => `${x},${y}`;
  const spanOf = (t: T) => (t.shape === "long" ? 2 : 1);
  const fits = (x: number, y: number, span: number) => x + span <= PLAN_COLS && Array.from({ length: span }, (_, i) => key(x + i, y)).every((k) => !taken.has(k));
  const take = (x: number, y: number, span: number) => { for (let i = 0; i < span; i++) taken.add(key(x + i, y)); };
  const out: (T & { cx: number; cy: number; span: number })[] = [];
  const placed = [...tables].filter((t) => t.x != null && t.y != null);
  const rest = [...tables].filter((t) => t.x == null || t.y == null).sort((a, b) => a.label.localeCompare(b.label, "en", { numeric: true, sensitivity: "base" }));
  const free = (span: number) => {
    for (let y = 0; y < PLAN_MAX; y++) for (let x = 0; x < PLAN_COLS; x++) if (fits(x, y, span)) return [x, y] as const;
    return [0, PLAN_MAX - 1] as const;
  };
  for (const t of placed) {
    const span = spanOf(t);
    const [cx, cy] = fits(Math.min(t.x!, PLAN_COLS - span), t.y!, span) ? [Math.min(t.x!, PLAN_COLS - span), t.y!] : free(span);
    take(cx, cy, span);
    out.push({ ...t, cx, cy, span });
  }
  for (const t of rest) {
    const span = spanOf(t);
    const [cx, cy] = free(span);
    take(cx, cy, span);
    out.push({ ...t, cx, cy, span });
  }
  return out;
}

/** Whole minutes a bill has been open, for the "1 h 20" on each table as the old POS showed it. */
export const openMinutes = (fromIso: string, nowIso: string) => Math.max(0, Math.floor((Date.parse(nowIso) - Date.parse(fromIso)) / 60000));
