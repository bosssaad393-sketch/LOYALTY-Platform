// The offline till (0052): what the till could not send while the internet was down, kept on the tablet and sent in
// order when it is back. Only steps that are safe to send twice are kept: a new round (it carries clientRef, so the
// server places it once) and "served" (a second serve is refused by the round's own state). Closing a bill needs the
// connection. No React and no fetch here, so tests/outbox.test.ts can check it with a stand-in storage.

export type Queued = { ref: string; path: "add" | "order"; body: Record<string, unknown>; at: string; label: string };
export type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** Steps the till may keep offline. */
export const QUEUEABLE = new Set(["add", "order"]);
export const canQueue = (path: string, body: unknown) =>
  QUEUEABLE.has(path) && (path !== "order" || (body as { action?: string } | null)?.action === "serve");

const key = (venue: string) => `till-outbox:${venue}`;

export function readOutbox(store: Store, venue: string): Queued[] {
  try {
    const v = JSON.parse(store.getItem(key(venue)) ?? "[]");
    return Array.isArray(v) ? v.filter((q) => q && typeof q.ref === "string" && QUEUEABLE.has(q.path)) : [];
  } catch {
    return [];
  }
}

export function writeOutbox(store: Store, venue: string, list: Queued[]): void {
  if (list.length) store.setItem(key(venue), JSON.stringify(list));
  else store.removeItem(key(venue));
}

/** Adds a step to the end (once per ref). */
export function enqueue(store: Store, venue: string, q: Queued): Queued[] {
  const list = readOutbox(store, venue);
  if (!list.some((x) => x.ref === q.ref)) list.push(q);
  writeOutbox(store, venue, list);
  return list;
}

export type SendResult = "sent" | "refused" | "offline";

/**
 * Sends the queue in order. A step the server took (2xx) or refused for good (4xx: sold out, table gone) leaves the
 * queue; the refused ones are answered so the till can say which. The first network failure or server error (5xx)
 * stops, and the rest stays for next time.
 */
export async function flush(store: Store, venue: string, send: (q: Queued) => Promise<SendResult>): Promise<{ sent: number; refused: Queued[]; left: number }> {
  let list = readOutbox(store, venue);
  let sent = 0;
  const refused: Queued[] = [];
  while (list.length) {
    const r = await send(list[0]);
    if (r === "offline") break;
    if (r === "sent") sent++;
    else refused.push(list[0]);
    // Read again: another tab of the till may have added to the queue meanwhile.
    list = readOutbox(store, venue).filter((x) => x.ref !== list[0].ref);
    writeOutbox(store, venue, list);
  }
  return { sent, refused, left: list.length };
}

/** A fresh reference for a round (crypto.randomUUID where the browser has it). */
export function newRef(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  return c?.randomUUID ? c.randomUUID() : `r${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}
