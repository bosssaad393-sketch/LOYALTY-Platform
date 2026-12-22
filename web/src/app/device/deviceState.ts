import { minutesBetween } from "@/lib/table/rules";
import type { BoardCall, BoardData, BoardOrder } from "../staff/till/tillState";
import { isOutside } from "../staff/till/tillState";

/**
 * The Staff Device app's Orders list (Saad, 22 Dec 2026: the Sunmi V2s handheld). What is waiting, oldest first, each
 * with the table it opens. Pure functions only (no fetch, no React), so tests/device.test.ts can check them.
 */

/** Waiting this long marks a round late, as on the till and the board. */
export const LATE_MIN = 15;

export type Waiting<T> = T & { tableId: string | null; minutes: number; late: boolean };

const ageOf = (at: string, now: string) => Math.max(0, Math.floor(minutesBetween(at, now)));

/** Guest calls and rounds not served yet, each oldest first. `tableId` is null when the table is gone from the board. */
export function waiting(data: Pick<BoardData, "orders" | "calls" | "tables" | "away">, now: string): { calls: Waiting<BoardCall>[]; orders: Waiting<BoardOrder>[] } {
  const ids = new Map([...data.tables, ...(data.away ?? [])].map((t) => [t.label, t.id]));
  const add = <T extends { table: string; at: string }>(x: T, lateAt: number): Waiting<T> => {
    const minutes = ageOf(x.at, now);
    return { ...x, tableId: ids.get(x.table) ?? null, minutes, late: minutes >= lateAt };
  };
  const oldest = (a: { at: string }, b: { at: string }) => a.at.localeCompare(b.at);
  return {
    calls: [...data.calls].sort(oldest).map((c) => add(c, 5)),
    orders: [...data.orders].sort(oldest).map((o) => add(o, LATE_MIN)),
  };
}

/** A round from the guest's own QR table page, or one staff typed in. */
export const fromQr = (o: Pick<BoardOrder, "source">) => o.source === "guest";

/** Which part of the venue this handheld serves (Saad, 22 Dec 2026: one Sunmi inside, one outside, each sees only its own). */
export type Area = "inside" | "outside";
export const AREA_KEY = "orbyn_device_area";

/** The board cut down to one area: its tables, and only the calls, rounds and bills of those tables. Pick-up and delivery stay off. */
export function forArea<D extends Pick<BoardData, "tables" | "calls" | "orders" | "tabs" | "away">>(data: D, area: Area): D {
  const mine = (label: string) => isOutside(label) === (area === "outside");
  const tables = data.tables.filter((t) => mine(t.label));
  const labels = new Set(tables.map((t) => t.label));
  return { ...data, tables, away: [], calls: data.calls.filter((c) => labels.has(c.table)), orders: data.orders.filter((o) => labels.has(o.table)), tabs: data.tabs.filter((t) => labels.has(t.table)) };
}
