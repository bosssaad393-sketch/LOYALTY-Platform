// The two contact details live here and nowhere else.
var WHATSAPP = "97333956787";   // Orbyn's WhatsApp number, digits only
var INSTAGRAM = "orbyn.bh";     // Orbyn's Instagram handle, without the @

(function () {
  var doc = document, root = doc.documentElement;
  root.classList.add("js");
  function each(sel, fn) { [].forEach.call(doc.querySelectorAll(sel), fn); }

  // Contact: one message, built from what the visitor ticks.
  var base = "https://wa.me/" + WHATSAPP;
  var form = doc.getElementById("brief"), preview = doc.getElementById("preview"), biz = doc.getElementById("biz"), send = doc.getElementById("send");
  function message() {
    var picked = [].map.call(form.querySelectorAll("input[type=checkbox]:checked"), function (i) { return i.value; });
    var what = picked.length === 0 ? "what Orbyn can do for my business"
      : picked.length === 1 ? picked[0]
      : picked.slice(0, -1).join(", ") + " and " + picked[picked.length - 1];
    var who = biz.value.trim();
    return "Hello Orbyn, I'm interested in " + what + (who ? " for " + who : "") + ".";
  }
  function draw() { var text = message(); preview.textContent = text; send.href = base + "?text=" + encodeURIComponent(text); }
  form.addEventListener("input", draw);
  form.addEventListener("submit", function (e) { e.preventDefault(); });
  draw();
  each("[data-wa]", function (a) {
    if (a !== send) { a.href = base + "?text=" + encodeURIComponent("Hello Orbyn, I'd like to talk about my business."); a.target = "_blank"; a.rel = "noopener"; }
  });
  each("#ig, #ig2", function (a) {
    if (INSTAGRAM) { a.href = "https://www.instagram.com/" + INSTAGRAM + "/"; a.target = "_blank"; a.rel = "noopener"; }
  });
  // "Ask about ..." ticks that package in the form before the page moves there.
  each("[data-pick]", function (a) {
    a.addEventListener("click", function () {
      var box = form.querySelector('[data-key="' + a.getAttribute("data-pick") + '"]');
      if (box) { box.checked = true; draw(); }
    });
  });

  // How our apps look: three views, one at a time. Without this script all three simply follow each other.
  var tabs = doc.querySelectorAll(".tabs button"), bar = doc.querySelector(".tabs");
  function pick(tab) {
    [].forEach.call(tabs, function (t) {
      var on = t === tab;
      t.setAttribute("aria-selected", on ? "true" : "false");
      t.tabIndex = on ? 0 : -1;
      doc.getElementById(t.getAttribute("aria-controls")).hidden = !on;
    });
  }
  bar.hidden = false;
  [].forEach.call(tabs, function (t, i) {
    t.addEventListener("click", function () { pick(t); });
    t.addEventListener("keydown", function (e) {
      var d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
      if (d) { var n = tabs[(i + d + tabs.length) % tabs.length]; pick(n); n.focus(); }
    });
  });
  pick(tabs[0]);

  // The sample ID's code: a fixed pattern that only looks like a QR code. It encodes nothing.
  var qr = doc.getElementById("qr"), seed = 417, cells = "";
  for (var y = 0; y < 11; y++) for (var x = 0; x < 11; x++) {
    var corner = (x < 3 && y < 3) || (x > 7 && y < 3) || (x < 3 && y > 7);
    var ring = corner && !((x % 8 === 1 || x === 9) && (y % 8 === 1 || y === 9));
    seed = (seed * 9301 + 49297) % 233280;
    cells += '<i class="' + ((corner ? ring : seed / 233280 > 0.5) ? "" : "o") + '"></i>';
  }
  if (qr) qr.innerHTML = cells;

  // A tap on the logo reveal skips it.
  var intro = doc.getElementById("intro");
  if (intro) intro.addEventListener("click", function () { intro.classList.add("skip"); root.style.setProperty("--d", ".15s"); });

  // Children of a group arrive one after another.
  each("[data-stagger]", function (g) { [].forEach.call(g.children, function (el, i) { el.style.setProperty("--s", i % 6); }); });

  // Reveal on scroll.
  var items = doc.querySelectorAll(".rv");
  function show(el) { el.classList.add("in"); }
  if (!("IntersectionObserver" in window)) { [].forEach.call(items, show); }
  else {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) { if (en.isIntersecting) { show(en.target); io.unobserve(en.target); } });
    }, { rootMargin: "0px 0px -8% 0px" });
    [].forEach.call(items, function (el) { io.observe(el); });
  }

  // The progress line under the header.
  var tick = false;
  function onScroll() { tick = false; var h = root.scrollHeight - innerHeight; root.style.setProperty("--scroll", h > 0 ? (scrollY / h).toFixed(4) : 0); }
  addEventListener("scroll", function () { if (!tick) { tick = true; requestAnimationFrame(onScroll); } }, { passive: true });
  onScroll();
})();
