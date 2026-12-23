// Staff alerts. The push carries no text: it wakes this worker, which asks the server what is waiting (with the
// device's own sign-in) and shows it. A device that is no longer signed in shows a plain line instead.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim().then(() => {
  // Not waited for: until this event ends, every call of the open page would stand still.
  void keepOpenPages();
})));

self.addEventListener("push", (event) => {
  event.waitUntil((async () => {
    let alert = { title: "Staff", body: "Something needs you. Open the table board.", url: "/staff/board" };
    try {
      const res = await fetch("/api/staff/alerts", { credentials: "include", cache: "no-store" });
      if (res.ok) alert = await res.json();
    } catch (e) { /* offline: the plain line */ }
    await self.registration.showNotification(alert.title, { body: alert.body, tag: "staff-alert", renotify: true, data: { url: alert.url }, icon: "/staff-icon-192.png", badge: "/staff-icon-192.png" });
  })());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/staff/board";
  event.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of open) { if (new URL(c.url).pathname === url && "focus" in c) return c.focus(); }
    return self.clients.openWindow(url);
  })());
});

// The offline till (2026-12-13): the till page, the app's own files and the dish photos are kept on the staff device, so
// the till opens with no internet, after a restart too (its last board and the orders kept on the tablet come from the
// page itself). Only these requests are touched; everything else (every API call included) goes to the network as before.
const TILL_CACHE = "till-v1";
const PHOTO_CACHE = "photos-v1"; // photos keep their names: count up when some are replaced
const PAGES = ["/staff/till", "/staff/waiter", "/device"]; // the till, waiter mode, the Staff Device app on a handheld
const SLOW_MS = 2000;

/** Built files never change under the same name: the kept copy first. */
async function keptFirst(cache, req) {
  const c = await caches.open(cache);
  const kept = await c.match(req, { ignoreVary: true });
  if (kept) return kept;
  const res = await fetch(req);
  if (res.ok) c.put(req, res.clone()).catch(() => {});
  return res;
}

/** Next answers "go and sign in" and "not found" as an ordinary 200 page that says so in its HTML: that is no till. */
const isScreen = (html) => !/NEXT_REDIRECT|NEXT_HTTP_ERROR|id="__next_error__"/.test(html);

async function keptPage(page) {
  const res = await caches.match(page, { ignoreVary: true });
  return res && isScreen(await res.clone().text()) ? res : null;
}

/**
 * Keeps a page only once every file it names is kept, so it never opens half built. A page that only sends staff to
 * sign in is not kept: it would take the place of the till.
 * shortcut: old build files are kept, prune when the cache passes about 50 MB.
 */
async function keepPage(page, res) {
  if (res.status !== 200 || res.redirected) return;
  const html = await res.clone().text();
  if (!isScreen(html)) return;
  const c = await caches.open(TILL_CACHE);
  const files = new Set(html.match(/\/_next\/static\/[^"'\\\s<>()?]+\.[a-z0-9]+(?:\?[^"'\\\s<>()&]*)?/gi));
  await Promise.all([...files].map(async (f) => {
    if (await c.match(f, { ignoreVary: true })) return;
    const file = await fetch(f);
    if (!file.ok) throw new Error(`${file.status} ${f}`);
    await c.put(f, file);
  }));
  await c.put(page, res);
}

// The very first visit is not seen by this worker, so the page that is open then is kept here.
async function keepOpenPages() {
  for (const w of await self.clients.matchAll({ type: "window" })) {
    const page = new URL(w.url).pathname;
    if (PAGES.includes(page)) await fetch(page).then((res) => keepPage(page, res)).catch(() => {});
  }
}

// Signing in moves to the till without loading its page, so this worker never sees it: the screen itself asks.
self.addEventListener("message", (event) => {
  const page = event.data && event.data.keep;
  if (PAGES.includes(page)) event.waitUntil(keptPage(page).then((k) => k || fetch(page).then((res) => keepPage(page, res))).catch(() => {}));
});

/** The network first (always fresh when online); the kept page when it fails or takes more than two seconds. */
async function openPage(page, net) {
  // The whole page, not its first bytes: on weak Wi-Fi one that stalls half way must not win over the kept page.
  net = net.then(async (r) => (r.status === 200 && !r.redirected ? new Response(await r.blob(), { status: 200, headers: r.headers }) : r));
  const kept = () => keptPage(page);
  const late = new Promise((r) => setTimeout(r, SLOW_MS)).then(kept).then((k) => k || net);
  try {
    const res = await Promise.race([net, late]);
    return res.status >= 500 ? (await kept()) || res : res;
  } catch (e) {
    return (await kept()) || Response.error();
  }
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/_next/static/")) event.respondWith(keptFirst(TILL_CACHE, req));
  else if (/^\/venues\/[^/]+\/menu\/[^/]+\.webp$/.test(url.pathname)) event.respondWith(keptFirst(PHOTO_CACHE, req));
  else if (req.mode === "navigate" && PAGES.includes(url.pathname)) {
    const net = fetch(req);
    event.waitUntil(net.then((res) => keepPage(url.pathname, res.clone())).catch(() => {}));
    event.respondWith(openPage(url.pathname, net));
  }
});
