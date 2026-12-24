// The customer's page: their number, how it is going, and a way to be told when it is ready. Arabic first.
import { $, bhd, call, h } from "./lib.js";
import { about } from "./about.js";

const app = $("#app"), token = location.pathname.split("/").pop();
const canPush = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
let order = null, looked = false, offline = false, asked = "", sound = null, lock = null, was = "";

const both = (ar, en) => [h("p", { class: "ar", lang: "ar" }, ar), h("p", { class: "en", lang: "en", dir: "ltr" }, en)];

async function ring() {
  navigator.vibrate?.([400, 200, 400, 200, 800]);
  if (!sound) return;
  try { await sound.resume(); } catch { return; } // a phone call or a locked screen puts it to sleep
  for (let i = 0; i < 6; i++) {
    const o = sound.createOscillator(), g = sound.createGain(), t = sound.currentTime + i * 0.45;
    o.frequency.value = i % 2 ? 880 : 1175;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.38);
    o.connect(g).connect(sound.destination); o.start(t); o.stop(t + 0.4);
  }
}
const awake = async () => { try { lock = await navigator.wakeLock?.request("screen"); } catch { /* the phone may say no */ } };

/** One tap: the page may ring from now on, and where the phone allows it a real alert is set up too. */
async function wakeMe() {
  // Without this an iPhone on silent makes no sound at all.
  try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch { /* older iPhones */ }
  try { sound ??= new (window.AudioContext ?? window.webkitAudioContext)(); await sound.resume(); } catch { sound = null; }
  asked = "page"; awake(); render();
  if (!canPush) return;
  try {
    if ((await Notification.requestPermission()) !== "granted") return;
    await navigator.serviceWorker.register("/sw.js");
    const reg = await navigator.serviceWorker.ready, { key } = await call("alertkey");
    const raw = Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
    const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: raw }));
    const box = await caches.open("orbyn-guest"), old = await box.match("/orders").then((r) => (r ? r.json() : [])).catch(() => []);
    await box.put("/orders", new Response(JSON.stringify([...old.filter((x) => x !== token), token].slice(-5))));
    if ((await call("alert", { o: token, endpoint: sub.endpoint })).ok) { asked = "push"; try { localStorage.setItem(`told-${token}`, "1"); } catch { /* private window */ } render(); }
  } catch { /* the page still rings while it is open */ }
}

function render() {
  const st = order?.status ?? "", sig = JSON.stringify([order, looked, offline, asked]);
  if (sig === was) return;
  was = sig;
  document.body.className = `guest${st === "ready" ? " is-ready" : ""}`;
  const logo = h("img", { class: "logo", src: "/logo.png", width: "725", height: "218", alt: "Al Roshinah" }), foot = h("p", { class: "foot", dir: "ltr" }, "Powered by Orbyn");
  const page = (...kids) => app.replaceChildren(logo, ...kids.flat(3).filter(Boolean), about(), foot);
  if (!order) return page(looked ? both("سيظهر طلبك هنا خلال لحظات", "Your order will show here in a moment. Your number is on your receipt.") : both("لحظة من فضلك", "One moment"), offline ? both("لا يوجد اتصال. نحاول مرة أخرى.", "No connection. Trying again.") : null);
  const no = h("p", { class: "no num", dir: "ltr" }, order.number);
  if (st === "new") return page(both("رقمك", "Your number"), no,
    h("div", { class: "say" }, both("قل هذا الرقم عند الكشك وادفع", "Say this number at the stall and pay"), h("p", { class: "due num", dir: "ltr" }, `BHD ${bhd(order.total)}`)),
    both("نبدأ بتحضير طلبك بعد الدفع", "We start making it when you pay"), offline ? both("لا يوجد اتصال. نحاول مرة أخرى.", "No connection. Trying again.") : null);
  if (st === "dropped") return page(both("أُغلق هذا الطلب لأنه لم يُدفع", "This order closed because it was not paid"), h("a", { class: "main wake", href: "/" }, h("span", {}, "اطلب من جديد"), h("br"), h("span", { lang: "en", dir: "ltr" }, "Order again")));
  if (st === "ready") return page(both("طلبك جاهز", "Your order is ready. Please come and pick it up."), no);
  if (st === "done") return page(both("تم استلام الطلب. بالعافية!", "Collected. Enjoy!"), no);
  if (st === "cancelled") return page(both("تم إلغاء هذا الطلب", "This order was cancelled. Please ask at the stall."), no);
  const ahead = Number(order.ahead);
  page(
    both("رقم طلبك", "Your order number"), no,
    h("ol", { class: "steps", role: "list" }, h("li", { class: "on" }, "نحضّر طلبك", h("span", { lang: "en" }, "Being made")), h("li", {}, "جاهز للاستلام", h("span", { lang: "en" }, "Ready to pick up"))),
    ahead ? both(ahead === 1 ? "طلب واحد قبلك" : ahead === 2 ? "طلبان قبلك" : `الطلبات قبلك: ${ahead}`, ahead === 1 ? "1 order before yours" : `${ahead} orders before yours`) : both("طلبك هو التالي", "Yours is next"),
    asked === "push" ? h("div", { class: "say" }, both("سنرسل لك تنبيهاً عندما يجهز. يمكنك التجول الآن.", "We'll alert your phone when it's ready. You can walk around now."))
      : asked === "page" ? h("div", { class: "say" }, both("اترك هذه الصفحة مفتوحة وارفع الصوت وانظر إليها من وقت لآخر. ستتغير عندما يجهز طلبك.", "Keep this page open, turn your sound up and look at it now and then. It changes when your order is ready."))
      : h("button", { type: "button", class: "main wake", onclick: wakeMe }, h("span", { lang: "ar" }, "نبّهني عندما يجهز"), h("br"), h("span", { lang: "en", dir: "ltr" }, "Tell me when it's ready")),
    offline ? both("لا يوجد اتصال. نحاول مرة أخرى.", "No connection. Trying again.") : null);
}

let timer = null;
async function look() {
  clearTimeout(timer);
  const before = order?.status;
  try { const r = await call("track", { o: token }); order = r.order ?? order; looked = true; offline = false; } catch { offline = true; }
  render();
  const says = { making: "نحضّر طلبك. Being made.", ready: `طلبك رقم ${order?.number} جاهز. Order ${order?.number} is ready.`, cancelled: "تم إلغاء الطلب. Cancelled." }[order?.status];
  if (before && before !== order.status && says) $("#said").textContent = says; // for a customer who listens to the page
  if (order?.status === "ready" && before && before !== "ready") { ring(); document.title = "جاهز · Ready"; }
  const end = ["done", "cancelled", "dropped"].includes(order?.status);
  if (end) lock?.release?.();
  clearTimeout(timer);
  timer = setTimeout(look, end ? 60_000 : document.hidden ? 15_000 : 5000);
}
try { if (canPush && Notification.permission === "granted" && localStorage.getItem(`told-${token}`)) asked = "push"; } catch { /* private window */ }
document.addEventListener("visibilitychange", () => { if (document.hidden) return; sound?.resume().catch(() => {}); look(); if (asked) awake(); });
render(); look();
