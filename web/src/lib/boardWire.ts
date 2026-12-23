import "server-only";
import { createHash } from "node:crypto";

const tagOf = (v: unknown) => createHash("sha1").update(JSON.stringify(v)).digest("base64url").slice(0, 16);

/**
 * The board as it goes to a staff screen. The menu is most of it (about 155 KB of 165 at Al Roshinah) and changes a
 * few times a day, while the screens ask every 4 seconds, so:
 *  - a screen that already holds this menu says so (`x-board-menu: <menuTag>`) and gets the board without it;
 *  - a GET whose board is exactly what the screen holds (`if-none-match`) gets an empty 304: nothing to download,
 *    parse or redraw on an old device.
 * A screen that sends neither header gets the whole board, as before.
 */
export function boardJson(request: Request, board: { menu: unknown; now: string } & Record<string, unknown>): Response {
  const { menu, now, ...live } = board;
  const menuTag = tagOf(menu);
  const etag = `"${tagOf(live)}.${menuTag}"`;
  const headers = { etag, "cache-control": "no-store" };
  if (request.method === "GET" && request.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });
  return Response.json({ now, ...live, menuTag, ...(request.headers.get("x-board-menu") === menuTag ? {} : { menu }) }, { headers });
}
