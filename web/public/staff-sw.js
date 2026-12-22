// Staff alerts. The push carries no text: it wakes this worker, which asks the server what is waiting (with the
// device's own sign-in) and shows it. A device that is no longer signed in shows a plain line instead.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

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

// The offline till (2026-12-13): the till page and the app's own files are kept on the staff device, so a reload with no
// internet still opens the till (its last board and the orders kept on the tablet come from the page itself). Only
// these requests are touched; everything else (every API call included) goes to the network as before.
const TILL_CACHE = "till-v1";
self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/_next/static/")) {
    // Built files never change under the same name: the kept copy first.
    event.respondWith(caches.open(TILL_CACHE).then(async (c) => (await c.match(req)) || fetch(req).then((res) => { if (res.ok) c.put(req, res.clone()); return res; })));
    return;
  }
  if (req.mode === "navigate" && (url.pathname === "/staff/till" || url.pathname === "/staff/waiter" || url.pathname === "/device")) {
    // The page (the till, waiter mode or the Staff Device app on a handheld): the network first (always fresh when online), the kept copy only when offline.
    const page = url.pathname;
    event.respondWith(fetch(req).then((res) => { if (res.ok) { const copy = res.clone(); event.waitUntil(caches.open(TILL_CACHE).then((c) => c.put(page, copy))); } return res; }).catch(async () => (await caches.match(page)) || Response.error()));
  }
});
