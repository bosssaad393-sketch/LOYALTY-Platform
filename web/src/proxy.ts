import { NextResponse, type NextRequest } from "next/server";

/**
 * The Orbyn showcase only (SAMPLE_MENU=orbyn): its closing time (SHOW_UNTIL, an ISO time), nothing for search engines,
 * no developer or machine addresses, and the bare link opens the start page. Every other deployment passes straight through.
 */
export function proxy(request: NextRequest) {
  if (process.env.SAMPLE_MENU?.trim().toLowerCase() !== "orbyn") return NextResponse.next();
  const hidden = { "x-robots-tag": "noindex, nofollow, noarchive", "cache-control": "no-store" };
  if (Date.now() > Date.parse(process.env.SHOW_UNTIL ?? "")) return new NextResponse("This link has closed.", { status: 410, headers: hidden });
  const { pathname } = request.nextUrl;
  if (/^\/(dev|iclock|api\/(dev|calabos|sample|cron|hub|pos|applewallet))(\/|$)/.test(pathname)) return new NextResponse("Not found.", { status: 404, headers: hidden });
  const typed = request.headers.get("sec-fetch-dest") === "document" && request.headers.get("sec-fetch-site") !== "same-origin";
  const res = pathname === "/" && typed ? NextResponse.redirect(new URL("/start", process.env.PUBLIC_BASE_URL ?? request.url)) : NextResponse.next();
  res.headers.set("x-robots-tag", hidden["x-robots-tag"]);
  return res;
}

export const config = { matcher: ["/((?!_next/|.*\\.(?:svg|png|jpg|webp|mp4|ico|woff2|css|js)$).*)"] };
