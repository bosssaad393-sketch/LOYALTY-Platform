// Passing a till's request on to the cloud, and its answer back, as if the till talked to the cloud itself.
// The hub is reached over the venue's own network (http), so the cloud's cookies lose "Secure" and their domain.

export function rewriteSetCookie(value) {
  return value
    .split(/;\s*/)
    .filter((p) => !/^secure$/i.test(p) && !/^domain=/i.test(p))
    .join("; ");
}

const HOP = new Set(["connection", "keep-alive", "transfer-encoding", "upgrade", "proxy-connection", "te", "trailer", "host", "content-length", "accept-encoding"]);

/** `cloudOrigin`: "https://roshinah.orbyn.co". */
export function forwardHeaders(incoming, cloudOrigin) {
  const out = {};
  for (const [k, v] of Object.entries(incoming)) {
    if (HOP.has(k.toLowerCase()) || v == null) continue;
    out[k] = Array.isArray(v) ? v.join(", ") : v;
  }
  // The cloud checks where a POST came from: tell it the request is for itself.
  if (out.origin) out.origin = cloudOrigin;
  if (out.referer) out.referer = out.referer.replace(/^https?:\/\/[^/]+/, cloudOrigin);
  return out;
}

/** The hub speaks http: a page told to ask for its files over https would load none of them. */
export const plainCsp = (value) => value.split(/;\s*/).filter((p) => p && !/^upgrade-insecure-requests$/i.test(p)).join("; ");

/**
 * Is this answer a real screen? Signed out, the cloud answers a till's address with an ordinary 200 page that only says
 * "go and sign in", and a move inside the app with the page's data alone: neither may take the place of the kept till.
 */
export const isScreen = (type, body) => /^text\/html/i.test(type ?? "") && !/NEXT_REDIRECT|NEXT_HTTP_ERROR|id="__next_error__"/.test(body.toString("utf8"));

/** Pages and files the hub keeps so a till can still open with no internet. */
export const keepable = (path) => path === "/staff/till" || path === "/staff/waiter" || path === "/device" || path.startsWith("/_next/static/") || path === "/staff-sw.js" || /\.(png|webp|svg|ico|woff2?)$/.test(path);
