// The Orbyn app on a handheld (sunmi-app) prints a round itself, at the tap, with or without internet. The page hands
// it the ticket through window.OrbynApp; every other browser has no such object and nothing here changes for it.
//
// Who prints a round is in its reference, made at the tap and never changed: "dp-..." = the handheld that took it, and
// nobody else ever; anything else = the one program that prints for the venue (the hub, or one handheld set to do so).
// So "dp-" is used only after the app has answered that the ticket is saved on it.
import { canQueue, enqueue, newRef, readOutbox, type Queued, type Store } from "@/app/staff/till/outbox";
import type { BoardMenuSection } from "@/app/staff/till/tillState";
import { ownNote, priceCart, type Cart } from "./rules";

type Bridge = { print(json: string, offline: boolean): boolean; closed(ref: string): void; kept(): string; waiting(): number };
export type PaperLine = { qty: number; name: string; note: string | null; options: { en: string; qty: number; no: boolean }[]; cat: string | null };
type Ticket = { table: string; lines: PaperLine[] };

/** null in a browser, and in an app that lacks any of the methods. */
function app(): Bridge | null {
  const b = (globalThis as { OrbynApp?: Partial<Bridge> }).OrbynApp;
  return b && (["print", "closed", "kept", "waiting"] as const).every((m) => typeof b[m] === "function") ? (b as Bridge) : null;
}
/** True only when the app says so: a broken bridge must never stop an order. */
function print(b: Bridge, job: Record<string, unknown>, offline: boolean): boolean {
  try { return b.print(JSON.stringify(job), offline) === true; } catch { return false; }
}

/** A cart as the kitchen's paper shows it, in English (the printers have no Arabic). Held lines wait for Fire. */
export function kitchenLines(items: Cart["items"], menu: readonly BoardMenuSection[]): PaperLine[] {
  const now = items.filter((i) => !i.hold);
  const wanted = new Set(now.map((i) => i.id));
  const dishes = menu.flatMap((s) => s.items.filter((i) => wanted.has(i.id)).map((i) => ({ ...i, cat: s.id })));
  const catOf = new Map(dishes.map((d) => [d.id, d.cat]));
  const priced = priceCart({ items: now }, dishes.map((d) => ({ id: d.id, name_en: d.name, name_ar: null, price_fils: d.priceFils, available: d.available, active: true, choices: d.choices?.map((c) => ({ ...c, ar: null })) ?? null })));
  if (!priced.ok) return [];
  return priced.lines.map((l) => ({
    qty: l.qty, name: l.name_en, note: ownNote(l.note, l.options),
    options: (l.options ?? []).map((o) => ({ en: o.en, qty: o.qty, no: Boolean(o.no) })),
    cat: (l.item_id && catOf.get(l.item_id)) || l.options?.find((o) => o.cat)?.cat || null,
  }));
}

/** The queue entry for a new round, with its reference. Prints the round on this handheld when it is in the Orbyn app. */
export function sendRef({ body, label, table, menu, venue, offline }: { body: { tableId: string; items: Cart["items"] }; label: string; /** The table's name on the paper. */ table: string; menu: readonly BoardMenuSection[]; venue: string; offline: boolean }): Queued {
  const at = new Date().toISOString();
  const lines = kitchenLines(body.items, menu);
  // The hub prints from `ticket`; the cloud ignores it and works the round out from its own menu.
  const entry = (ref: string): Queued => ({ ref, path: "add", body: { ...body, clientRef: ref, ...(lines.length ? { ticket: { table, lines } satisfies Ticket } : {}) }, at, label });
  const b = app();
  // Only held lines = a plain reference, or the round would never print after Fire.
  if (b && lines.length) {
    const mine = entry(`dp-${newRef()}`);
    if (print(b, { key: mine.ref, q: mine, venue, order: { table, at, lines }, sections: menu.map((s) => ({ id: s.id, name: s.name })) }, offline)) return mine;
  }
  const plain = entry(newRef());
  // Nothing to print here, but the app still keeps the order (restoreKept).
  if (b) print(b, { key: plain.ref, q: plain }, offline);
  return plain;
}

/** The server refused a round this handheld already printed: the kitchen gets a CANCEL slip. */
function stopTicket(b: Bridge, venue: string, q: Queued): void {
  const t = q.body.ticket as Ticket | undefined;
  if (!q.ref.startsWith("dp-") || !t?.lines.length) return;
  const at = new Date().toISOString();
  const notice = { kind: "changed", table: t.table, at, removed: t.lines.map((l) => ({ qty: l.qty, name: l.name })), changed: [] };
  // offline = true: the first ticket is this app's, so the slip must be too, even while the printer is out of reach.
  print(b, { key: `stop-${q.ref}`, venue, notice }, true);
}

/** The server answered a queue entry (placed or refused): the app need not keep it any longer. */
export function roundDone(venue: string, q: Queued, refused: boolean): void {
  const b = app();
  if (!b) return;
  if (refused && q.path === "add") stopTicket(b, venue, q);
  try { b.closed(q.ref); } catch { /* sent again after a restart, and placed once by its reference */ }
}

/** The queue at start, with any round the app kept that the browser lost (it writes localStorage late, so a kill right after Send can drop it). */
export function restoreKept(store: Store, venue: string): Queued[] {
  try {
    const kept: unknown = JSON.parse(app()?.kept() ?? "[]");
    for (const q of Array.isArray(kept) ? (kept as Queued[]) : []) if (typeof q?.ref === "string" && q.body && canQueue(q.path, q.body)) enqueue(store, venue, q);
  } catch { /* nothing readable: the queue as it is */ }
  return readOutbox(store, venue);
}

/** Tickets this handheld has not got onto paper yet. */
export function unprinted(): number {
  try { return Number(app()?.waiting()) || 0; } catch { return 0; }
}
