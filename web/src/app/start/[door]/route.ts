import { boardCookie, makeBoardUnlock } from "@/lib/boardLock";
import { showcase } from "@/lib/demo";
import { freeTable, showDoors } from "@/lib/showcase";
import { makeSessionValue, sessionCookie } from "@/lib/staffAuth";
import { db } from "@/lib/supabase";

const SEAT = "show_seat";

/** One tap from the start page: signs this browser in to the screen, or seats it at a table, and goes there. */
export async function GET(request: Request, ctx: RouteContext<"/start/[door]">) {
  const { door } = await ctx.params;
  if (!showcase()) return new Response("Not found.", { status: 404 });
  const go = (path: string, ...cookies: string[]) => {
    const headers = new Headers({ location: path, "cache-control": "no-store" });
    for (const c of cookies) headers.append("set-cookie", c);
    return new Response(null, { status: 303, headers });
  };
  const cookies = request.headers.get("cookie") ?? "";
  if (door === "card") {
    const mine = cookies.match(/(?:^|; )orbyn_card=([0-9a-f-]{36})(?:;|$)/)?.[1]; // this phone joined already: its own card
    return go(mine ? `/card/${mine}` : "/join/orbyn");
  }
  if (door === "book") return go("/book/orbyn");
  if (door === "table") {
    await db().from("venues").select("id").limit(1); // the sample store starts with its first question
    // The same phone keeps its table; a new one gets the next free table.
    const had = cookies.match(/(?:^|; )show_seat=(\d{1,2})/)?.[1];
    const token = had ? `orbyn-table-code-${had}` : freeTable().token;
    return go(`/t/${token}`, `${SEAT}=${token.split("-").pop()}; Path=/; Max-Age=14400; HttpOnly; SameSite=Lax`);
  }
  const d = showDoors[door];
  if (!d) return new Response("Not found.", { status: 404 });
  const s = makeSessionValue(d.staff, d.area);
  return go(d.path, sessionCookie(d.area, s.value, s.maxAge), ...(d.area === "staff" ? [boardCookie(makeBoardUnlock(d.staff))] : []));
}
