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

/** Pages and files the hub keeps so a till can still open with no internet. */
export const keepable = (path) => path === "/staff/till" || path === "/staff/waiter" || path === "/device" || path.startsWith("/_next/static/") || path === "/staff-sw.js" || /\.(png|webp|svg|ico|woff2?)$/.test(path);
