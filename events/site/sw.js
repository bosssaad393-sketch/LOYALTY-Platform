// Two jobs: open the Sunmi's selling page with no internet, and tell a customer's phone that the order is ready.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || u.pathname.startsWith("/api/")) return;
  if (e.request.cache === "reload") return; // the page asking for a newer version of itself (keep() in sell.js)
  // Only the selling page is answered with what it put aside itself; every other page always gets today's files.
  e.respondWith((async () => {
    const page = e.request.mode === "navigate" ? u.pathname : new URL((await self.clients.get(e.clientId))?.url ?? "/", location.origin).pathname;
    return (page === "/sell" && await (await caches.open("orbyn-events-1")).match(e.request, { ignoreSearch: true })) || fetch(e.request);
  })());
});

const mine = async () => { const r = await (await caches.open("orbyn-guest")).match("/orders"); return r ? r.json() : []; };

// The alert carries no text: this asks which of this phone's orders is ready.
self.addEventListener("push", (e) => e.waitUntil((async () => {
  let ready = null;
  const list = await mine().catch(() => []);
  for (const o of [...list].reverse()) {
    try {
      const { order } = await (await fetch("/api/track", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ o }) })).json();
      if (order?.status === "ready") { ready = { o, number: order.number }; break; }
    } catch { /* the plain words below still say it */ }
  }
  await self.registration.showNotification(ready ? `طلبك رقم ${ready.number} جاهز · Order ${ready.number} is ready` : "طلبك جاهز · Your order is ready", { body: "تفضل لاستلامه · Please come and pick it up", icon: "/icon.png", tag: ready?.o ?? "order", renotify: true, requireInteraction: true, vibrate: [300, 150, 300, 150, 600], data: ready?.o ?? list.at(-1) ?? "" });
})()));

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  if (!e.notification.data) return;
  const url = `/o/${e.notification.data}`;
  e.waitUntil(self.clients.matchAll({ type: "window" }).then((w) => { const o = w.find((c) => new URL(c.url).pathname === url); return o ? o.focus() : self.clients.openWindow(url); }));
});
