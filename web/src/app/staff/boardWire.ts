// The staff screens ask for the board every few seconds. This keeps the menu and the last board on the device, so a
// poll downloads only what changed, and nothing at all when nothing did (lib/boardWire.ts on the server).
type Wire = { menu?: unknown; menuTag?: string; tables?: unknown };
let etag = "";
let menuTag = "";
let menu: unknown = null;
let last: unknown = null;

/** Headers for any call that answers with the board: says which menu this device already holds. */
export const boardHeaders = (): Record<string, string> => (menu && menuTag ? { "x-board-menu": menuTag } : {});

/** A board answer made whole again (the menu put back when the server left it out). Anything else passes through. */
export function wholeBoard<T>(d: T): T {
  const w = d as Wire | null;
  if (!w || typeof w !== "object" || !Array.isArray(w.tables)) return d;
  if (w.menu !== undefined) { menu = w.menu; menuTag = w.menuTag ?? ""; }
  else if (menu && w.menuTag === menuTag) w.menu = menu;
  else return d; // should not happen: the caller sees a board with no menu and loads again
  last = d;
  return d;
}

/**
 * The board poll. `board` is the very same object as last time when nothing changed, so React skips the redraw.
 * null = no connection; otherwise the status, and the board when the status is 200 (`same` when it did not change).
 */
export async function loadBoard<T>(): Promise<{ status: number; board: T | null; same?: boolean } | null> {
  const res = await fetch("/api/staff/board", { headers: { ...boardHeaders(), ...(last && etag ? { "if-none-match": etag } : {}) } }).catch(() => null);
  if (!res) return null;
  if (res.status === 304 && last) return { status: 200, board: last as T, same: true };
  if (!res.ok) return { status: res.status, board: null };
  const d = wholeBoard((await res.json().catch(() => null)) as T | null);
  if (!d || (d as Wire).menu === undefined) { etag = ""; return { status: 200, board: null }; }
  etag = res.headers.get("etag") ?? "";
  return { status: 200, board: d };
}
