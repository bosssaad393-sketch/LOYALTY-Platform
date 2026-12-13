/* Orbyn background: particles with depth and the Orbyn geometry (a cube seen as the logo's hexagon, with orbits).
   One fixed canvas, no library. Also: manifesto word reveal, product showcase tabs, parallax, process line. */
(function () {
  "use strict";
  var doc = document, win = window;
  var reduce = win.matchMedia && win.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var cv = doc.getElementById("space");
  var mx = 0, my = 0, tx = 0, ty = 0;

  if (cv && cv.getContext) {
    var ctx = cv.getContext("2d"), W = 0, H = 0, dpr = 1, pts = [], t0 = performance.now(), running = true;
    var anchors = [].slice.call(doc.querySelectorAll("[data-geo]"));
    var G = [23, 246, 149], C = [20, 241, 233];
    var mix = function (k, a) { return "rgba(" + Math.round(G[0] + (C[0] - G[0]) * k) + "," + Math.round(G[1] + (C[1] - G[1]) * k) + "," + Math.round(G[2] + (C[2] - G[2]) * k) + "," + a + ")"; };
    var V = [], E = [];
    for (var i = 0; i < 8; i++) { var vx = i & 1 ? 1 : -1, vy = i & 2 ? 1 : -1, vz = i & 4 ? 1 : -1; V.push([(vx - vy) / 1.4142, (vx + vy + vz) / 1.7321, (vx + vy - 2 * vz) / 2.4495]); }
    for (var a = 0; a < 8; a++) for (var b = a + 1; b < 8; b++) { var d = a ^ b; if (d === 1 || d === 2 || d === 4) E.push([a, b]); }
    var RINGS = [{ r: 2.15, ax: 1.15, az: 0.2, sp: 0.16, ph: 0 }, { r: 2.5, ax: 1.32, az: -0.75, sp: -0.11, ph: 2.1 }, { r: 2.85, ax: 1.05, az: 0.95, sp: 0.08, ph: 4.2 }];

    var size = function () {
      W = win.innerWidth; H = win.innerHeight;
      dpr = W < 900 ? 1 : Math.min(win.devicePixelRatio || 1, 1.5);
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      var n = Math.round(Math.min(90, Math.max(28, W * H / 16000)));
      pts = [];
      for (var i = 0; i < n; i++) pts.push({ x: Math.random(), y: Math.random(), z: 0.15 + Math.random() * 0.85, p: Math.random() * 6.28, k: Math.random() });
    };

    var rot = function (p, rx, ry, rz) {
      var x = p[0], y = p[1], z = p[2], c, s, t;
      c = Math.cos(rz); s = Math.sin(rz); t = x * c - y * s; y = x * s + y * c; x = t;
      c = Math.cos(rx); s = Math.sin(rx); t = y * c - z * s; z = y * s + z * c; y = t;
      c = Math.cos(ry); s = Math.sin(ry); t = x * c + z * s; z = -x * s + z * c; x = t;
      return [x, y, z];
    };

    var geo = function (cx, cy, R, time, alpha, logo) {
      var s = R / 3.1, tiltX = 0.22 + my * 0.18, tiltY = time * 0.12 + mx * 0.25;
      var proj = function (p) { var q = rot(p, tiltX, tiltY, 0), f = 6 / (6 - q[2]); return [cx + q[0] * s * f, cy + q[1] * s * f, q[2]]; };
      /* orbits */
      RINGS.forEach(function (r, ri) {
        ctx.beginPath();
        for (var i = 0; i <= 72; i++) {
          var an = i / 72 * 6.2832, p = rot([Math.cos(an) * r.r, 0, Math.sin(an) * r.r], r.ax, 0, r.az), q = proj(p);
          if (i) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]);
        }
        ctx.strokeStyle = mix(ri / 2, 0.16 * alpha); ctx.lineWidth = 1; ctx.stroke();
        var an2 = time * r.sp * 6.2832 / 4 + r.ph, n = proj(rot([Math.cos(an2) * r.r, 0, Math.sin(an2) * r.r], r.ax, 0, r.az));
        var g = ctx.createRadialGradient(n[0], n[1], 0, n[0], n[1], 14);
        g.addColorStop(0, mix(ri / 2, 0.55 * alpha)); g.addColorStop(1, mix(ri / 2, 0));
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(n[0], n[1], 14, 0, 6.2832); ctx.fill();
        ctx.fillStyle = mix(ri / 2, alpha); ctx.beginPath(); ctx.arc(n[0], n[1], 2.6, 0, 6.2832); ctx.fill();
      });
      /* cube, outer and inner */
      (logo ? [] : [1.25, 0.62]).forEach(function (k, ci) {
        var P = V.map(function (v) { return proj(rot([v[0] * k, v[1] * k, v[2] * k], 0, ci ? -time * 0.3 : 0, 0)); });
        E.forEach(function (e) {
          var p = P[e[0]], q = P[e[1]], depth = ((p[2] + q[2]) / 2 + 2) / 4;
          var gr = ctx.createLinearGradient(p[0], p[1], q[0], q[1]);
          gr.addColorStop(0, mix(0, (0.18 + depth * 0.6) * alpha * (ci ? 0.7 : 1))); gr.addColorStop(1, mix(1, (0.18 + depth * 0.6) * alpha * (ci ? 0.7 : 1)));
          ctx.strokeStyle = gr; ctx.lineWidth = ci ? 1 : 1.4; ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); ctx.stroke();
        });
        if (!ci) P.forEach(function (p) { var d = (p[2] + 2) / 4; ctx.fillStyle = mix(d, (0.35 + d * 0.65) * alpha); ctx.beginPath(); ctx.arc(p[0], p[1], 1.6 + d * 1.6, 0, 6.2832); ctx.fill(); });
      });
      /* core light */
      var cg = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 0.75);
      cg.addColorStop(0, mix(0.3, 0.10 * alpha)); cg.addColorStop(1, mix(0.3, 0));
      ctx.fillStyle = cg; ctx.beginPath(); ctx.arc(cx, cy, R * 0.75, 0, 6.2832); ctx.fill();
    };

    var slow = 0, skip = false, last = 0;
    var frame = function (now) {
      /* Adaptive rate: when the device cannot keep 60 fps the canvas draws every second frame instead of fighting the page for time. */
      if (skip) { skip = false; if (running && !reduce) requestAnimationFrame(frame); return; }
      if (last && now - last > 24) slow = Math.min(slow + 1, 30); else if (slow) slow--;
      skip = slow > 8; last = now;
      var time = (now - t0) / 1000, sy = win.pageYOffset || 0;
      mx += (tx - mx) * 0.05; my += (ty - my) * 0.05;
      ctx.clearRect(0, 0, W, H);
      for (var i = 0; i < pts.length; i++) {
        var p = pts[i], x = (p.x * W + mx * 26 * p.z + Math.sin(time * 0.12 + p.p) * 14 * p.z), y = ((p.y * H - sy * 0.22 * p.z - time * 5 * p.z) % H + H) % H;
        var tw = 0.55 + 0.45 * Math.sin(time * 0.8 + p.p * 3);
        ctx.fillStyle = mix(p.k, (0.10 + p.z * 0.42) * tw);
        ctx.beginPath(); ctx.arc(x, y, 0.5 + p.z * 1.3, 0, 6.2832); ctx.fill();
      }
      if (anchors.length) {
        anchors.forEach(function (el) {
          var r = el.getBoundingClientRect();
          if (r.bottom < -80 || r.top > H + 80 || !r.width) return;
          var k = parseFloat(el.getAttribute("data-geo")) || 1;
          geo(r.left + r.width / 2, r.top + r.height / 2 + (r.top - H * 0.2) * -0.06, Math.min(r.width, r.height) / 2, time, k, el.getAttribute("data-core") === "logo");
        });
      } else {
        var fade = Math.max(0, 1 - sy / (H * 0.8));
        if (fade > 0.02) geo(W * (W > 900 ? 0.84 : 0.8), (W > 900 ? 300 : 200) - sy * 0.35, W > 900 ? 190 : 100, time, 0.3 * fade);
      }
      if (running && !reduce) requestAnimationFrame(frame);
    };
    size();
    addEventListener("resize", function () { size(); if (reduce) frame(performance.now()); });
    addEventListener("pointermove", function (e) { tx = e.clientX / W * 2 - 1; ty = e.clientY / H * 2 - 1; }, { passive: true });
    doc.addEventListener("visibilitychange", function () { var was = running; running = !doc.hidden; if (running && !was && !reduce) requestAnimationFrame(frame); });
    if (reduce) { frame(performance.now()); addEventListener("scroll", function () { frame(performance.now()); }, { passive: true }); }
    else requestAnimationFrame(frame);
  }

  /* manifesto: words light up as the paragraph crosses the screen */
  var man = doc.querySelector("[data-words]"), words = [];
  if (man) {
    var txt = man.textContent.trim().split(/\s+/);
    man.setAttribute("aria-label", txt.join(" "));
    man.innerHTML = txt.map(function (w) { return '<span class="w" aria-hidden="true">' + w + "</span>"; }).join(" ");
    words = man.querySelectorAll(".w");
  }
  var pars = doc.querySelectorAll("[data-par]"), line = doc.querySelector("[data-line]");
  var steps = line ? line.querySelectorAll("li") : [];
  var onScroll = function () {
    var H = win.innerHeight, r, k, i;
    if (man) {
      r = man.getBoundingClientRect(); k = (H * 0.86 - r.top) / (r.height + H * 0.36);
      var n = reduce ? words.length : Math.round(Math.max(0, Math.min(1, k)) * words.length);
      if (n !== lastN) { var lo = Math.min(n, lastN < 0 ? 0 : lastN), hi = Math.max(n, lastN); for (i = lo; i < hi; i++) words[i].classList.toggle("on", i < n); lastN = n; }
    }
    for (i = 0; i < pars.length; i++) {
      r = pars[i].getBoundingClientRect();
      if (r.bottom > 0 && r.top < H) pars[i].style.setProperty("--par", reduce ? 0 : (((r.top + r.height / 2) / H) * 2 - 1).toFixed(3));
    }
    if (line) {
      r = line.getBoundingClientRect(); k = Math.max(0, Math.min(1, (H * 0.8 - r.top) / (H * 0.45)));
      line.style.setProperty("--line", k.toFixed(3));
      for (i = 0; i < steps.length; i++) steps[i].classList.toggle("lit", k >= i / steps.length + 0.02);
    }
  };
  var tick = false, lastN = -1;
  var onScrollRaf = function () { if (!tick) { tick = true; requestAnimationFrame(function () { tick = false; onScroll(); }); } };
  if (man || pars.length || line) { addEventListener("scroll", onScrollRaf, { passive: true }); addEventListener("resize", onScroll); onScroll(); }

  /* product showcase tabs */
  [].forEach.call(doc.querySelectorAll("[data-show]"), function (wrap) {
    var tabs = [].slice.call(wrap.querySelectorAll('[role="tab"]'));
    var pick = function (i, focus) {
      tabs.forEach(function (t, j) {
        var on = i === j, pane = doc.getElementById(t.getAttribute("aria-controls"));
        t.setAttribute("aria-selected", on ? "true" : "false"); t.tabIndex = on ? 0 : -1;
        pane.hidden = !on; pane.classList.toggle("on", on);
      });
      if (focus) tabs[i].focus();
      onScroll();
    };
    tabs.forEach(function (t, i) {
      t.addEventListener("click", function () { pick(i); });
      t.addEventListener("keydown", function (e) {
        var d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
        if (d) { e.preventDefault(); pick((i + d + tabs.length) % tabs.length, true); }
      });
    });
  });
})();
