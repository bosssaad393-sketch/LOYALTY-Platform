/* Intro particles: light dust gathers into the Orbyn mark, then settles (Saad's reference, 13 Dec). */
(function () {
  var root = document.documentElement, intro = document.getElementById("intro");
  if (!intro || root.classList.contains("seen")) return;
  if (!matchMedia("(prefers-reduced-motion: no-preference)").matches) return;
  var cv = document.createElement("canvas"); cv.className = "intro-fx"; intro.insertBefore(cv, intro.firstChild);
  var ctx = cv.getContext("2d"), dpr = Math.min(devicePixelRatio || 1, 2), W, H;
  function size() { W = innerWidth; H = innerHeight; cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + "px"; cv.style.height = H + "px"; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); }
  size();
  var pieces = intro.querySelectorAll(".intro-logo > svg .pc"); if (!pieces.length) return;
  // Where the mark sits on screen once it has landed: path geometry mapped through the group's matrix (CSS fly-in transforms are ignored).
  var r = null; pieces.forEach(function (p) {
    var b = p.getBBox(), m = p.parentNode.getScreenCTM(); if (!m) return;
    [[b.x, b.y], [b.x + b.width, b.y], [b.x, b.y + b.height], [b.x + b.width, b.y + b.height]].forEach(function (c) {
      var x = m.a * c[0] + m.c * c[1] + m.e, y = m.b * c[0] + m.d * c[1] + m.f;
      r = r ? { l: Math.min(r.l, x), t: Math.min(r.t, y), r: Math.max(r.r, x), b: Math.max(r.b, y) } : { l: x, t: y, r: x, b: y };
    });
  });
  if (!r) return;
  var bw = r.r - r.l, bh = r.b - r.t; if (bw < 10) return;
  var img = new Image(); img.src = "/assets/orbyn-mark.svg";
  var targets = [], parts = [], t0 = 0, raf, done = false;
  var COLORS = ["#17F695", "#14F1E9", "#8CFFD9", "#FFFFFF", "#0FB7B0"];
  img.onload = function () {
    var oc = document.createElement("canvas"), s = 2; oc.width = Math.round(bw / s); oc.height = Math.round(bh / s);
    var o = oc.getContext("2d"); o.drawImage(img, 0, 0, oc.width, oc.height);
    var d = o.getImageData(0, 0, oc.width, oc.height).data;
    for (var y = 0; y < oc.height; y++) for (var x = 0; x < oc.width; x++) if (d[(y * oc.width + x) * 4 + 3] > 120) targets.push([r.l + x * s + s / 2, r.t + y * s + s / 2]);
    if (!targets.length) return;
    var N = Math.min(targets.length, W < 700 ? 420 : 900);
    for (var i = 0; i < N; i++) {
      var tg = targets[(Math.random() * targets.length) | 0], a = Math.random() * Math.PI * 2, dist = 160 + Math.random() * Math.max(W, H) * 0.55;
      parts.push({ x: tg[0] + Math.cos(a) * dist, y: tg[1] + Math.sin(a) * dist * 0.7, tx: tg[0], ty: tg[1], c: COLORS[(Math.random() * COLORS.length) | 0], sz: 0.6 + Math.random() * 1.6, d: Math.random() * 0.55, sp: 0.75 + Math.random() * 0.5, ox: 0, oy: 0 });
    }
    t0 = performance.now(); raf = requestAnimationFrame(tick);
  };
  function ease(t) { return 1 - Math.pow(1 - t, 3); }
  function tick(now) {
    var t = (now - t0) / 1000; ctx.clearRect(0, 0, W, H); ctx.globalCompositeOperation = "lighter";
    var alive = 0;
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i], u = (t - p.d) / (1.5 * p.sp); if (u < 0) { alive++; continue; }
      var k = ease(Math.min(u, 1)), swirl = Math.sin(u * 6 + i) * (1 - k) * 18;
      var x = p.x + (p.tx - p.x) * k + swirl, y = p.y + (p.ty - p.y) * k - swirl * 0.4;
      var fade = u < 1 ? Math.min(1, u * 3) : Math.max(0, 1 - (u - 1) / 0.9);
      if (fade <= 0) continue; alive++;
      ctx.globalAlpha = fade * (u < 1 ? 0.9 : 0.55); ctx.fillStyle = p.c;
      ctx.beginPath(); ctx.arc(x, y, p.sz * (u < 1 ? 1 : 0.7), 0, 6.283); ctx.fill();
      if (u < 1 && u > 0.05) { ctx.globalAlpha = fade * 0.35; ctx.strokeStyle = p.c; ctx.lineWidth = p.sz * 0.8; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - (p.tx - p.x) * 0.03 * (1 - k), y - (p.ty - p.y) * 0.03 * (1 - k)); ctx.stroke(); }
    }
    if (alive && t < 3 && !done) raf = requestAnimationFrame(tick); else ctx.clearRect(0, 0, W, H);
  }
  intro.addEventListener("click", function () { done = true; cancelAnimationFrame(raf); ctx.clearRect(0, 0, W, H); });
  addEventListener("resize", size);
})();
