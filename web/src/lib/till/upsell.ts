// Upsell at order and the kitchen wait (Saad, 18 Dec 2026). Both come from the venue's own orders, so there is nothing
// to set up and nothing is made up: a pair is suggested only after guests ordered the two together several times, and a
// wait is shown only when enough rounds were made ready recently. Pure functions; the database part is in upsellDb.ts.

/** Dishes ordered together this many times before one is suggested with the other. */
export const MIN_TOGETHER = 3;
/** Rounds made ready in the window before a wait is shown. */
export const MIN_SAMPLES = 3;
export const WAIT_WINDOW_MIN = 180;

/** For each dish, up to two dishes most often ordered in the same round with it. */
export function pairsFrom(lines: { order_id: string; item_id: string | null }[], max = 2): Record<string, string[]> {
  const byOrder = new Map<string, Set<string>>();
  for (const l of lines) {
    if (!l.item_id) continue;
    const s = byOrder.get(l.order_id) ?? new Set<string>();
    s.add(l.item_id);
    byOrder.set(l.order_id, s);
  }
  const counts = new Map<string, Map<string, number>>();
  for (const items of byOrder.values()) {
    const list = [...items];
    for (const a of list) for (const b of list) {
      if (a === b) continue;
      const m = counts.get(a) ?? new Map<string, number>();
      m.set(b, (m.get(b) ?? 0) + 1);
      counts.set(a, m);
    }
  }
  const out: Record<string, string[]> = {};
  for (const [a, m] of counts) {
    const best = [...m].filter(([, n]) => n >= MIN_TOGETHER).sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0])).slice(0, max).map(([b]) => b);
    if (best.length) out[a] = best;
  }
  return out;
}

/** Suggestions for a ticket: paired dishes not already on it and still available, best first, at most `max`. */
export function suggestFor(ticketIds: string[], pairs: Record<string, string[]>, available: Set<string>, max = 3): string[] {
  const on = new Set(ticketIds);
  const out: string[] = [];
  for (const id of [...ticketIds].reverse()) for (const p of pairs[id] ?? []) {
    if (!on.has(p) && available.has(p) && !out.includes(p)) out.push(p);
  }
  return out.slice(0, max);
}

export type KitchenWait = { minutes: number | null; queue: number };

/** Typical minutes from a round being placed to ready, over the recent window (median), and rounds waiting now. */
export function kitchenWait(orders: { created_at: string; ready_at: string | null; status: string }[], now: Date): KitchenWait {
  const since = now.getTime() - WAIT_WINDOW_MIN * 60_000;
  const took = orders
    .filter((o) => o.ready_at && Date.parse(o.ready_at) >= since)
    .map((o) => (Date.parse(o.ready_at!) - Date.parse(o.created_at)) / 60_000)
    .filter((m) => m >= 0 && m < 180)
    .sort((a, b) => a - b);
  const queue = orders.filter((o) => o.status === "new" || o.status === "accepted").length;
  if (took.length < MIN_SAMPLES) return { minutes: null, queue };
  const mid = took.length % 2 ? took[(took.length - 1) / 2] : (took[took.length / 2 - 1] + took[took.length / 2]) / 2;
  return { minutes: Math.max(1, Math.round(mid)), queue };
}
