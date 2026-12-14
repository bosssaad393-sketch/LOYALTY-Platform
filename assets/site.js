// Orbyn site behaviour, shared by every page. Without this file every page still reads and works.
// The two contact details live here and nowhere else.
var WHATSAPP = "97333956787";   // Orbyn's WhatsApp number, digits only
var INSTAGRAM = "orbyn.bh";     // Orbyn's Instagram handle, without the @

(function () {
  var doc = document, root = doc.documentElement, body = doc.body;
  var still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  var fine = matchMedia("(hover: hover) and (pointer: fine)").matches;
  function $(s, c) { return (c || doc).querySelector(s); }
  function each(sel, fn, c) { [].forEach.call((c || doc).querySelectorAll(sel), fn); }
  function store(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }

  // Visitors who arrive from a client's guest page (orbyn.co/?from=spaloon).
  var FROM = { spaloon: "Spaloon", roshinah: "Al Roshinah" };
  var from = FROM[store("orbyn-from")] || "";

  // ---------- Contact links ----------
  var wa = "https://wa.me/" + WHATSAPP;
  function hello() {
    return from ? "Hello Orbyn, I saw your work at " + from + " and I'd like the same for my business."
                : "Hello Orbyn, I'd like to talk about my business.";
  }
  each("[data-wa]", function (a) {
    if (a.id === "send") return;
    a.href = wa + "?text=" + encodeURIComponent(hello()); a.target = "_blank"; a.rel = "noopener";
  });
  each("[data-ig]", function (a) { a.href = "https://www.instagram.com/" + INSTAGRAM + "/"; a.target = "_blank"; a.rel = "noopener"; });

  if (from) {
    var w = $("#welcome");
    if (w) { $("[data-from]", w).textContent = from; w.hidden = false; }
  }

  // ---------- The brief on the contact page ----------
  var form = $("#brief");
  if (form) {
    var preview = $("#preview"), biz = $("#biz"), send = $("#send");
    var want = (location.search.match(/[?&]want=([a-z]+)/) || [])[1];
    if (want) { var box = form.querySelector('[data-key="' + want + '"]'); if (box) box.checked = true; }
    var message = function () {
      var picked = [].map.call(form.querySelectorAll("input[type=checkbox]:checked"), function (i) { return i.value; });
      var what = picked.length === 0 ? "what Orbyn can do for my business"
        : picked.length === 1 ? picked[0]
        : picked.slice(0, -1).join(", ") + " and " + picked[picked.length - 1];
      var who = biz.value.trim();
      return "Hello Orbyn, I'm interested in " + what + (who ? " for " + who : "") + "." + (from ? " I found you through " + from + "." : "");
    };
    var draw = function () { var t = message(); preview.textContent = t; send.href = wa + "?text=" + encodeURIComponent(t); };
    form.addEventListener("input", draw);
    form.addEventListener("submit", function (e) { e.preventDefault(); });
    send.target = "_blank"; send.rel = "noopener";
    draw();
  }

  // ---------- Header ----------
  var header = $("header");
  function onScrollHead() { header.classList.toggle("scrolled", scrollY > 8); }

  // Nav: a soft pill follows the pointer and rests on the current page.
  var nav = $("nav.main"), ind = nav && $(".pill-ind", nav);
  function moveInd(a) {
    if (!ind) return;
    if (!a) { ind.style.opacity = 0; return; }
    ind.style.opacity = 1; ind.style.width = a.offsetWidth + "px"; ind.style.transform = "translateX(" + a.offsetLeft + "px)";
  }
  if (nav) {
    var here = $("a[aria-current=page]", nav);
    each("a", function (a) { a.addEventListener("mouseenter", function () { moveInd(a); }); a.addEventListener("focus", function () { moveInd(a); }); }, nav);
    nav.addEventListener("mouseleave", function () { moveInd(here); });
    addEventListener("load", function () { moveInd(here); });
    moveInd(here);
  }

  // Phone menu: the three lines turn into a cross.
  var mb = $(".menu-btn");
  if (mb) mb.addEventListener("click", function () {
    var open = !body.classList.contains("menu-open");
    body.classList.toggle("menu-open", open); mb.setAttribute("aria-expanded", open ? "true" : "false");
    mb.setAttribute("aria-label", open ? "Close the menu" : "Open the menu");
  });
  addEventListener("keydown", function (e) { if (e.key === "Escape" && body.classList.contains("menu-open")) mb.click(); });

  // ---------- Page arrival and departure ----------
  var intro = $("#intro"), introShown = intro && !root.classList.contains("seen") && !still;
  function ready() { root.classList.add("ready"); setTimeout(function () { root.classList.add("settled"); }, 1800); }
  if (still) ready();
  else if (introShown) {
    var done = false, finish = function () { if (!done) { done = true; ready(); } };
    intro.addEventListener("click", function () { intro.classList.add("skip"); setTimeout(finish, 650); });
    intro.addEventListener("animationend", function (e) { if (e.animationName === "introOut") finish(); });
    setTimeout(finish, 3200);
  } else setTimeout(ready, 120);

  // Leaving: the curtain rises over the page, then the next page opens with its own.
  if (!still) doc.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("a[href]");
    if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (a.target || a.hasAttribute("download")) return;
    var url = new URL(a.href, location.href);
    if (url.origin !== location.origin || (url.pathname === location.pathname && url.hash)) return;
    if (url.pathname === location.pathname && url.search === location.search) { e.preventDefault(); return; }
    e.preventDefault();
    body.classList.remove("menu-open");
    root.classList.add("leaving");
    setTimeout(function () { location.href = url.href; }, 300);
  });
  // The next page is fetched the moment a link is hovered or touched, so it opens from cache.
  var fetched = {};
  function warm(a) {
    var url = new URL(a.href, location.href);
    if (url.origin !== location.origin || url.pathname === location.pathname || fetched[url.pathname]) return;
    fetched[url.pathname] = 1;
    var l = doc.createElement("link"); l.rel = "prefetch"; l.href = url.pathname; l.as = "document"; doc.head.appendChild(l);
  }
  doc.addEventListener("pointerover", function (e) { var a = e.target.closest && e.target.closest("a[href]"); if (a && !a.target) warm(a); }, { passive: true });
  doc.addEventListener("touchstart", function (e) { var a = e.target.closest && e.target.closest("a[href]"); if (a && !a.target) warm(a); }, { passive: true });
  addEventListener("pageshow", function (e) { if (e.persisted) { root.classList.remove("leaving"); ready(); } });

  // ---------- Pointer: background light, card spotlight, magnetic buttons, hero tilt ----------
  if (fine && !still) {
    var px = 0, py = 0, queued = false, stage = $(".stage-in");
    var frame = function () {
      queued = false;
      if (stage && root.classList.contains("settled")) {
        var rx = 8 - (py / innerHeight - .5) * 8, ry = -16 + (px / innerWidth - .5) * 14;
        stage.style.setProperty("--rx", rx.toFixed(2) + "deg"); stage.style.setProperty("--ry", ry.toFixed(2) + "deg");
      }
    };
    if (stage) addEventListener("pointermove", function (e) { px = e.clientX; py = e.clientY; if (!queued) { queued = true; requestAnimationFrame(frame); } }, { passive: true });

    each(".spot", function (el) {
      el.addEventListener("pointermove", function (e) {
        var r = el.getBoundingClientRect();
        el.style.setProperty("--sx", (e.clientX - r.left) + "px"); el.style.setProperty("--sy", (e.clientY - r.top) + "px");
      });
    });

    each(".t-flip", function (c) {
      function flip() { var on = c.classList.toggle("is-flipped"); c.setAttribute("aria-pressed", on ? "true" : "false"); }
      c.addEventListener("click", function (e) { if (e.target.closest("a")) return; flip(); });
      c.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); flip(); } });
    });

    each(".mag", function (b) {
      b.addEventListener("pointermove", function (e) {
        var r = b.getBoundingClientRect();
        var dx = (e.clientX - r.left - r.width / 2) * .28, dy = (e.clientY - r.top - r.height / 2) * .38;
        b.style.setProperty("--bx", dx.toFixed(1) + "px"); b.style.setProperty("--by", dy.toFixed(1) + "px");
      });
      b.addEventListener("pointerleave", function () { b.style.setProperty("--bx", "0px"); b.style.setProperty("--by", "0px"); });
    });
  }

  // ---------- The word that changes under the hero ----------
  var swap = $(".swap");
  if (swap && !still) {
    var words = swap.querySelectorAll("span"), wi = 0;
    setInterval(function () {
      if (doc.hidden) return;
      var cur = words[wi]; wi = (wi + 1) % words.length; var nxt = words[wi];
      cur.classList.remove("on"); cur.classList.add("out");
      nxt.classList.remove("out"); nxt.classList.add("on");
      setTimeout(function () { cur.classList.remove("out"); }, 700);
    }, 2200);
  }

  // ---------- Expanding cards ----------
  each(".xcards", function (group) {
    var cards = group.querySelectorAll(".xcard");
    function open(c) { [].forEach.call(cards, function (x) { x.classList.toggle("open", x === c); x.setAttribute("aria-expanded", x === c ? "true" : "false"); }); }
    [].forEach.call(cards, function (c) {
      if (fine) c.addEventListener("mouseenter", function () { open(c); });
      c.addEventListener("focus", function () { open(c); });
      c.addEventListener("click", function (e) { if (!c.classList.contains("open")) { e.preventDefault(); open(c); } });
    });
  });

  // ---------- Tabs with a sliding indicator ----------
  each("[data-tabs]", function (wrap) {
    var bar = $(".tabs", wrap), tabs = bar.querySelectorAll("button"), mark = $(".ind", bar), cur = 0;
    function place(t) { mark.style.width = t.offsetWidth + "px"; mark.style.height = t.offsetHeight + "px"; mark.style.transform = "translate(" + (t.offsetLeft - 5) + "px," + (t.offsetTop - 5) + "px)"; }
    function pick(i, focus) {
      var dir = i < cur ? "from-left" : "";
      [].forEach.call(tabs, function (t, j) {
        var on = j === i, p = doc.getElementById(t.getAttribute("aria-controls"));
        t.setAttribute("aria-selected", on ? "true" : "false"); t.tabIndex = on ? 0 : -1;
        p.hidden = !on;
        if (on && i !== cur) { p.classList.remove("enter", "from-left"); void p.offsetWidth; p.classList.add("enter"); if (dir) p.classList.add(dir); }
      });
      cur = i; place(tabs[i]); if (focus) tabs[i].focus();
      if (wrap.hasAttribute("data-hash")) history.replaceState(null, "", "#" + tabs[i].getAttribute("aria-controls"));
    }
    bar.hidden = false;
    [].forEach.call(tabs, function (t, i) {
      t.addEventListener("click", function () { pick(i); });
      t.addEventListener("keydown", function (e) {
        var d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
        if (d) { e.preventDefault(); pick((i + d + tabs.length) % tabs.length, true); }
      });
    });
    var start = 0, h = location.hash.slice(1);
    [].forEach.call(tabs, function (t, i) { if (h && t.getAttribute("aria-controls") === h) start = i; });
    cur = start; pick(start);
    addEventListener("resize", function () { place(tabs[cur]); });
    addEventListener("load", function () { place(tabs[cur]); });
  });

  // ---------- Number counters (true numbers only) ----------
  function count(el) {
    var to = +el.getAttribute("data-count"), out = $("span", el) || el;
    if (still) { out.textContent = to; return; }
    var t0 = 0, dur = 1400;
    function step(t) { if (!t0) t0 = t; var k = Math.min(1, (t - t0) / dur); k = 1 - Math.pow(1 - k, 4); out.textContent = Math.round(to * k); if (k < 1) requestAnimationFrame(step); }
    requestAnimationFrame(step);
  }

  // ---------- The sample ID's code: a fixed pattern that only looks like a QR code. It encodes nothing. ----------
  var qr = $("#qr");
  if (qr) {
    var seed = 417, cells = "";
    for (var y = 0; y < 11; y++) for (var x = 0; x < 11; x++) {
      var corner = (x < 3 && y < 3) || (x > 7 && y < 3) || (x < 3 && y > 7);
      var ring = corner && !((x % 8 === 1 || x === 9) && (y % 8 === 1 || y === 9));
      seed = (seed * 9301 + 49297) % 233280;
      cells += '<i class="' + ((corner ? ring : seed / 233280 > 0.5) ? "" : "o") + '"></i>';
    }
    qr.innerHTML = cells;
  }

  // ---------- Reveal on scroll ----------
  each("[data-stagger]", function (g) { [].forEach.call(g.children, function (el, i) { el.style.setProperty("--s", i % 6); }); });
  var seen = doc.querySelectorAll(".rv, .rv-img, [data-count]");
  function show(el) { el.classList.add("in"); if (el.hasAttribute("data-count")) count(el); }
  if (!("IntersectionObserver" in window)) [].forEach.call(seen, show);
  else {
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (en) { if (en.isIntersecting) { show(en.target); io.unobserve(en.target); } });
    }, { rootMargin: "0px 0px -8% 0px" });
    [].forEach.call(seen, function (el) { io.observe(el); });
  }

  // ---------- Process line fills as you read ----------
  var tl = $(".timeline"), steps = tl ? tl.querySelectorAll(":scope > li") : [];
  function onScrollTl() {
    if (!tl) return;
    var r = tl.getBoundingClientRect(), mid = innerHeight * .6;
    var k = Math.max(0, Math.min(1, (mid - r.top) / r.height));
    tl.style.setProperty("--tl", k.toFixed(4));
    [].forEach.call(steps, function (li) { li.classList.toggle("lit", li.getBoundingClientRect().top < mid); });
  }

  // ---------- Floating WhatsApp on phones ----------
  var fw = $(".float-wa");
  function onScrollFw() { if (fw) fw.classList.toggle("show", scrollY > 520); }

  var tick = false;
  function onScroll() { tick = false; onScrollHead(); onScrollTl(); onScrollFw(); }
  addEventListener("scroll", function () { if (!tick) { tick = true; requestAnimationFrame(onScroll); } }, { passive: true });
  onScroll();
})();
