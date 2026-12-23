// The staff screens ask for the board every few seconds. This keeps the menu and the last board on the device, so a
// poll downloads only what changed, and nothing at all when nothing did (lib/boardWire.ts on the server).
// The last board is also kept in localStorage, so a screen started with no internet still shows its tables and menu,
// but only after a PIN (offlinePin.ts): `opened` lives in memory, so every cold start is locked.
import { roundDone } from "@/lib/table/localPrint";
import { forgetPin, rememberPin } from "./offlinePin";
import type { Queued, SendResult } from "./till/outbox";

type Wire = { menu?: unknown; menuTag?: string; tables?: unknown; offline?: boolean };
let etag = "";
let menuTag = "";
let menu: unknown = null;
let last: unknown = null;

const MENU_KEY = "board-menu";
const LIVE_KEY = "board-live";
const POLL_WAIT = 8000;
const SEND_WAIT = 15_000;
const IDLE_MS = 15 * 60_000;
/** A kept board older than this is no use at the tables: it is thrown away. */
const KEPT_MS = 24 * 60 * 60_000;

/** A request that gives up after `ms`: a line that hangs counts as no connection (null). */
export function quick(url: string, init: RequestInit, ms: number): Promise<Response | null> {
  // Not AbortSignal.timeout: the old handhelds' WebView does not have it.
  const c = new AbortController();
  // Left running past the headers on purpose, so an answer that stalls half way ends too.
  setTimeout(() => c.abort(), ms);
  return fetch(url, { ...init, signal: c.signal }).catch(() => null);
}

/** The page as staff see it now is kept for a start with no internet, also when the app moved here without loading it. */
export function keepScreen(): void {
  const sw = navigator.serviceWorker;
  void sw?.register("/staff-sw.js").then(() => sw.ready).then((r) => r.active?.postMessage({ keep: window.location.pathname })).catch(() => {});
}

// ---- open or locked with no internet --------------------------------------------------------------------------------

/** The tables were opened on this page: by the cloud, or by a PIN with no internet. */
let opened = false;
/** The PIN that opened them, in memory only: used when the internet is back and the cloud's own unlock has run out. */
let openPin = "";
/** No cloud since its last answer. */
let away = false;
/** The last touch, or the last answer from the cloud. */
let touched = 0;
/** Locks a screen nobody used for 15 minutes. Always asked BEFORE `touched` moves, or one tap would hide hours away. */
function idle(): void { if (opened && Date.now() - touched > IDLE_MS) closeBoard(); }
if (typeof window !== "undefined") for (const e of ["pointerdown", "keydown"]) window.addEventListener(e, () => { idle(); touched = Date.now(); }, true);

export function markOpen(pin: string): void { opened = true; openPin = pin; touched = Date.now(); }
/** The tag goes too: a screen that locks drops its board, so the next poll must bring a whole one and not "no change". */
export function closeBoard(): void { opened = false; openPin = ""; etag = ""; }

/** Asks the server to open the tables, and keeps the PIN for offline use only once the server has taken it. */
export async function unlockTables(pin: string): Promise<Response | null> {
  const res = await quick("/api/staff/board/unlock", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ pin }) }, POLL_WAIT);
  if (res?.ok) await rememberPin(pin);
  if (res?.status === 403) await forgetPin(pin);
  return res;
}

const LOCKED = { status: 423, board: null };
/** With no cloud the server cannot guard the tables, so this page does: true = the PIN screen. */
function lockedOffline(): boolean {
  away = true;
  return !opened;
}

// ---- the board ------------------------------------------------------------------------------------------------------

/** Headers for any call that answers with the board: says which menu this device already holds. */
export const boardHeaders = (): Record<string, string> => (menu && menuTag ? { "x-board-menu": menuTag } : {});

function keep(d: Wire) {
  try {
    const { menu: m, ...live } = d as Wire & { away?: object[]; tabs?: object[]; calls?: object[] };
    const start = `{"tag":${JSON.stringify(menuTag)},`;
    if (!localStorage.getItem(MENU_KEY)?.startsWith(start)) localStorage.setItem(MENU_KEY, `${start}"menu":${JSON.stringify(m)}}`);
    // Whatever says who a guest is stays off the device: names, phones, notes with an address, cards, bookings.
    localStorage.setItem(LIVE_KEY, JSON.stringify({
      ...live, keptAt: Date.now(), reservations: [],
      ...(live.away ? { away: live.away.map((a) => ({ ...a, name: null, phone: null, note: null })) } : {}),
      ...(live.tabs ? { tabs: live.tabs.map((x) => ({ ...x, name: null, pointsTo: null, guests: [] })) } : {}),
      ...(live.calls ? { calls: live.calls.map((c) => ({ ...c, guest: null })) } : {}),
    }));
  } catch { /* full or blocked storage: no copy */ }
}

/** Signing out takes the last board off the device. */
export function dropBoard(): void { try { localStorage.removeItem(LIVE_KEY); } catch { /* blocked storage: nothing was kept */ } }

/** The last board this device saw, from an earlier start too. Show it only once the tables are open. */
export function keptBoard<T>(): T | null {
  try {
    const m = JSON.parse(localStorage.getItem(MENU_KEY) ?? "null");
    const live = JSON.parse(localStorage.getItem(LIVE_KEY) ?? "null");
    if (live && !(Date.now() - live.keptAt < KEPT_MS)) { dropBoard(); return null; }
    return m?.menu && Array.isArray(live?.tables) ? { ...live, menu: m.menu } : null;
  } catch { return null; }
}

/** A board answer made whole again (the menu put back when the server left it out). Anything else passes through. */
export function wholeBoard<T>(d: T): T {
  const w = d as Wire | null;
  if (!w || typeof w !== "object" || !Array.isArray(w.tables)) return d;
  if (w.menu !== undefined) { menu = w.menu; menuTag = w.menuTag ?? ""; }
  else if (menu && w.menuTag === menuTag) w.menu = menu;
  else return d; // should not happen: the caller sees a board with no menu and loads again
  last = d;
  if (!w.offline) keep(w);
  return d;
}

/**
 * The board poll. `board` is the very same object as last time when nothing changed, so React skips the redraw.
 * null = no connection; otherwise the status, and the board when the status is 200 (`same` when it did not change).
 * 423 also with no connection, when nobody opened the tables on this page yet.
 */
export async function loadBoard<T>(): Promise<{ status: number; board: T | null; same?: boolean } | null> {
  idle();
  const ask = () => quick("/api/staff/board", { headers: { ...boardHeaders(), ...(last && etag ? { "if-none-match": etag } : {}) } }, POLL_WAIT);
  let res = await ask();
  if (res?.status === 423 && away && openPin) {
    // Back online after the cloud's 15 minutes ran out: the PIN already typed here opens it, so kept orders go by themselves.
    const r = await unlockTables(openPin);
    if (!r || r.status >= 500) res = null;
    else if (r.ok) res = await ask();
  }
  if (!res || res.status >= 500) return lockedOffline() ? LOCKED : null;
  if (res.status !== 304 && !res.ok) { if (res.status === 423) closeBoard(); return { status: res.status, board: null }; }
  const same = res.status === 304 && last;
  const d = (same || wholeBoard((await res.json().catch(() => null)) as T | null)) as T | null;
  if (!d || (d as Wire).menu === undefined) { etag = ""; return { status: 200, board: null }; }
  if ((d as Wire).offline) { if (lockedOffline()) return LOCKED; }
  else { opened = true; away = false; touched = Date.now(); }
  if (same) return { status: 200, board: d, same: true };
  etag = res.headers.get("etag") ?? "";
  return { status: 200, board: d };
}

/** Sends one step of the device's queue (till/outbox.ts). `board` = the server's fresh board, when it answered with one. */
export async function sendKept<T>(venue: string, q: Queued): Promise<{ result: SendResult; board: T | null }> {
  const res = await quick(`/api/staff/board/${q.path}`, { method: "POST", headers: { "content-type": "application/json", ...boardHeaders() }, body: JSON.stringify(q.body) }, SEND_WAIT);
  if (!res || res.status >= 500 || res.status === 423 || res.status === 401) return { result: "offline", board: null };
  roundDone(venue, q, !res.ok);
  if (!res.ok) return { result: "refused", board: null };
  const d = wholeBoard((await res.json().catch(() => null)) as Wire | null);
  return { result: "sent", board: d && Array.isArray(d.tables) && d.menu ? (d as T) : null };
}
