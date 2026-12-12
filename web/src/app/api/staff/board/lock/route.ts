import { clearBoardCookie } from "@/lib/boardLock";

/** Locks the tables board and the till on this browser at once (the Lock button). The staff sign-in stays. */
export async function POST() {
  const res = Response.json({ ok: true }, { headers: { "cache-control": "no-store" } });
  res.headers.append("set-cookie", clearBoardCookie());
  return res;
}
