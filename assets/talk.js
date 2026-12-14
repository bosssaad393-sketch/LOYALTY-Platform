// The call with Noorah on /talk.
// Noorah is an ElevenLabs agent (id on #talk). The ElevenLabs client is self-hosted in /assets/el/.
// The visitor picks Arabic (default) or English before the call; the agent speaks that one language.
// The page sets no time limit; the agent itself ends the demo after a few minutes (its own max duration).
(function () {
  "use strict";
  var WHATSAPP = "97333956787";
  var box = document.getElementById("talk");
  if (!box) return;
  // The ElevenLabs client (about 1 MB) is fetched only when the call button is pressed, so the page itself stays light.
  var CLIENT = "/assets/el/elevenlabs-client.js" + ((document.currentScript && document.currentScript.src.indexOf("?") > -1) ? "?" + document.currentScript.src.split("?")[1] : "");
  var clientLoad = null;
  function loadClient() {
    if (window.ElevenLabsClient && window.ElevenLabsClient.Conversation) return Promise.resolve();
    if (!clientLoad) clientLoad = new Promise(function (ok, no) {
      var s = document.createElement("script"); s.src = CLIENT; s.async = true;
      s.onload = function () { (window.ElevenLabsClient && window.ElevenLabsClient.Conversation) ? ok() : no(new Error("client")); };
      s.onerror = function () { clientLoad = null; no(new Error("client")); };
      document.head.appendChild(s);
    });
    return clientLoad;
  }
  var $ = function (id) { return document.getElementById(id); };
  var status = $("talk-status"), lines = $("talk-lines"), secs = $("talk-secs"), liveTxt = $("talk-live-txt");
  var tele = $("talk-tele"), hudSig = $("hud-sig"), hudMic = $("hud-mic"), hudOut = $("hud-out"), hudLink = $("hud-link");
  var start = $("talk-start"), stop = $("talk-stop"), wa = $("talk-wa"), again = $("talk-again"), hudLang = $("hud-lang");
  var langBtns = [].slice.call(box.querySelectorAll(".talk-lang button")), lang = "ar";
  var cv = $("talk-cv"), cx = cv.getContext("2d");
  var conv = null, t0 = 0, ended = false, spoke = false, mode = "listening";
  var lvlOut = 0, lvlIn = 0, freq = null, raf = null, lastHud = 0, spokeOnce = false;

  wa.href = "https://wa.me/" + WHATSAPP + "?text=" + encodeURIComponent("Hello Orbyn, I just talked to Noorah on your website. I'd like an AI voice assistant like her for my business.");

  function st() { return box.getAttribute("data-state"); }
  function state(s) {
    box.setAttribute("data-state", s);
    liveTxt.textContent = s === "live" ? "Live call" : s === "connecting" ? "Connecting" : s === "done" ? "Call ended" : "Ready";
    hudLink.textContent = s === "live" ? "OPEN" : s === "connecting" ? "SYNC" : s === "done" ? "CLOSED" : "IDLE";
  }
  function say(t) { status.textContent = t; }
  function show(el, on) { el.hidden = !on; }
  function line(role, text) {
    if (!text) return;
    var p = document.createElement("p"); p.className = role; p.textContent = text;
    lines.appendChild(p);
    while (lines.children.length > 4) lines.removeChild(lines.firstChild);
  }
  var tEnd = 0;
  // Elapsed seconds of the call (frozen once it ends).
  function elapsed() { return st() === "live" && t0 ? (performance.now() - t0) / 1000 : st() === "done" ? tEnd : 0; }
  function setLang(l) {
    lang = l === "en" ? "en" : "ar";
    langBtns.forEach(function (b) { b.setAttribute("aria-pressed", b.getAttribute("data-lang") === lang ? "true" : "false"); });
    hudLang.textContent = lang.toUpperCase();
  }
  function pad(n, w) { n = String(n); while (n.length < w) n = "0" + n; return n; }
  function meter(v) { var n = Math.round(Math.min(1, v) * 5), s = ""; for (var i = 0; i < 5; i++) s += i < n ? "▮" : "▯"; return s; }

  // ---------- The instrument: countdown ticks, radar sweep, oscilloscope ----------
  var dpr = Math.min(2, window.devicePixelRatio || 1), S = 360;
  function fit() {
    var w = cv.clientWidth || 360; S = w;
    cv.width = Math.round(w * dpr); cv.height = Math.round(w * dpr);
    cx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  var noise = []; for (var i = 0; i < 64; i++) noise.push(Math.random());
  function draw(now) {
    var s = st(), live = s === "live", busy = live || s === "connecting";
    var c = S / 2, R = S / 2 - 14, el = elapsed(), frac = (el % 60) / 60;
    cx.clearRect(0, 0, S, S);
    cx.lineCap = "butt";
    // concentric guide rings + crosshair
    cx.strokeStyle = "rgba(234,246,244,.08)"; cx.lineWidth = 1;
    [R - 26, R - 60].forEach(function (r) { cx.beginPath(); cx.arc(c, c, r, 0, Math.PI * 2); cx.stroke(); });
    cx.setLineDash([2, 6]); cx.strokeStyle = "rgba(20,241,233,.28)";
    cx.beginPath(); cx.arc(c, c, R - 42, 0, Math.PI * 2); cx.stroke(); cx.setLineDash([]);
    cx.strokeStyle = "rgba(234,246,244,.06)";
    cx.beginPath(); cx.moveTo(c - R + 30, c); cx.lineTo(c + R - 30, c); cx.moveTo(c, c - R + 30); cx.lineTo(c, c + R - 30); cx.stroke();
    // 60 ticks, one per second of the current minute; the elapsed ones light up
    for (var i = 0; i < 60; i++) {
      var a = -Math.PI / 2 + (i / 60) * Math.PI * 2, big = i % 5 === 0, len = big ? 12 : 6;
      var on = i / 60 < frac;
      cx.strokeStyle = on ? (live ? "#17F695" : "rgba(20,241,233,.75)") : "rgba(234,246,244,.12)";
      cx.lineWidth = big ? 2 : 1;
      cx.beginPath(); cx.moveTo(c + Math.cos(a) * R, c + Math.sin(a) * R); cx.lineTo(c + Math.cos(a) * (R - len), c + Math.sin(a) * (R - len)); cx.stroke();
    }
    // the elapsed-time arc, sharp
    cx.strokeStyle = live ? "#14F1E9" : "rgba(20,241,233,.35)"; cx.lineWidth = 2;
    cx.beginPath(); cx.arc(c, c, R - 18, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2); cx.stroke();
    // radar sweep while busy
    if (busy) {
      var sa = (now / 2600) * Math.PI * 2;
      for (var k = 0; k < 14; k++) {
        var aa = sa - k * 0.035;
        cx.strokeStyle = "rgba(20,241,233," + (0.5 - k * 0.035) + ")"; cx.lineWidth = 1;
        cx.beginPath(); cx.moveTo(c + Math.cos(aa) * (R - 62), c + Math.sin(aa) * (R - 62)); cx.lineTo(c + Math.cos(aa) * (R - 24), c + Math.sin(aa) * (R - 24)); cx.stroke();
      }
    }
    // oscilloscope across the centre
    var W = (R - 70) * 2, x0 = c - W / 2, amp = live ? (mode === "speaking" ? lvlOut : lvlIn) : 0;
    var h = 6 + amp * (R - 110);
    cx.strokeStyle = "rgba(234,246,244,.1)"; cx.lineWidth = 1;
    cx.beginPath(); cx.moveTo(x0, c); cx.lineTo(x0 + W, c); cx.stroke();
    cx.strokeStyle = live ? (mode === "speaking" ? "#17F695" : "#14F1E9") : busy ? "#14F1E9" : "rgba(234,246,244,.35)"; cx.lineWidth = 1.5; cx.lineJoin = "round";
    cx.beginPath();
    var N = 96;
    for (var j = 0; j <= N; j++) {
      var u = j / N, x = x0 + u * W, env = Math.sin(u * Math.PI);
      var bin = freq && freq.length ? freq[Math.floor(u * Math.min(freq.length, 48))] / 255 : 0;
      var y;
      if (live) y = c + Math.sin(u * 28 + now / 55) * env * h * (0.35 + bin) + Math.sin(u * 9 - now / 170) * env * h * 0.3;
      else if (busy) y = c + Math.sin(u * 18 + now / 90) * env * 10;
      else y = c + (noise[j % 64] - 0.5) * 2.5 * env + Math.sin(u * 12 + now / 900) * env * 2;
      if (j === 0) cx.moveTo(x, y); else cx.lineTo(x, y);
    }
    cx.stroke();
    // centre readout
    cx.fillStyle = live ? "#EAF6F4" : "rgba(234,246,244,.5)";
    cx.font = "500 " + Math.round(S * 0.11) + "px Outfit, system-ui, sans-serif"; cx.textAlign = "center"; cx.textBaseline = "alphabetic";
    cx.fillText(Math.floor(el), c, c + R - 44);
    cx.fillStyle = "rgba(159,185,182,.8)"; cx.font = "10px ui-monospace, Menlo, Consolas, monospace";
    cx.fillText(live ? (mode === "speaking" ? "NOORAH" : "LISTENING") : s === "connecting" ? "SYNCING" : s === "done" ? "ENDED" : "STANDBY", c, c - R + 54);
  }
  function tick(now) {
    if (conv) {
      try { lvlOut = conv.getOutputVolume(); lvlIn = conv.getInputVolume(); freq = conv.getOutputByteFrequencyData(); } catch (e) {}
    } else { lvlOut = lvlIn = 0; freq = null; }
    var el = elapsed();
    draw(now);
    if (now - lastHud > 90) {
      lastHud = now;
      secs.textContent = String(Math.floor(el));
      tele.textContent = "T+" + pad(Math.floor(el / 60), 2) + ":" + pad(Math.floor(el % 60), 2) + "." + pad(Math.floor((el % 1) * 1000), 3);
      hudMic.textContent = meter(lvlIn * 1.6); hudOut.textContent = meter(lvlOut * 1.4);
      hudSig.textContent = st() === "live" ? "OK" : st() === "connecting" ? "..." : "--";
    }
    raf = requestAnimationFrame(tick);
  }
  function reset() {
    lines.textContent = ""; spoke = false; ended = false; t0 = 0; tEnd = 0; mode = "listening"; box.removeAttribute("data-mode");
    show(start, true); show(stop, false); show(wa, false); show(again, false);
    langBtns.forEach(function (b) { b.disabled = false; });
    state("idle"); say("Pick her language, then press the button.");
  }
  function finish(why) {
    if (ended) return;
    ended = true;
    tEnd = elapsed();
    var c = conv; conv = null;
    if (c) { try { c.endSession(); } catch (e) {} }
    state("done");
    show(start, false); show(stop, false); show(wa, true); show(again, true);
    say(why === "time" ? "Noorah ended the demo. Want one like her for your business?"
      : why === "user" ? "Call ended. Want one like her for your business?"
      : why === "busy" ? "Noorah is on other calls right now. Try again in a minute, or message us on WhatsApp."
      : why === "mic" ? "Your browser did not allow the microphone, so the call could not start. Allow it and press again, or message us on WhatsApp."
      : "The call dropped. Press again, or message us on WhatsApp.");
  }
  function begin() {
    if (conv || st() === "connecting") return;
    lines.textContent = ""; ended = false; spoke = false; spokeOnce = false;
    state("connecting"); say("Connecting to Noorah. Allow the microphone when your browser asks.");
    show(start, false); show(stop, true); show(wa, false); show(again, false);
    langBtns.forEach(function (b) { b.disabled = true; });
    var hadMic = false, p;
    try { p = navigator.mediaDevices.getUserMedia({ audio: true }); } catch (e) { finish("mic"); return; }
    p = p.then(function (stream) { return loadClient().then(function () { return stream; }, function () { stream.getTracks().forEach(function (t) { t.stop(); }); hadMic = true; throw new Error("client"); }); });
    p.then(function (stream) {
      hadMic = true;
      stream.getTracks().forEach(function (t) { t.stop(); });
      return window.ElevenLabsClient.Conversation.startSession({
        agentId: box.getAttribute("data-agent"),
        connectionType: "websocket",
        // One language per call: the agent's Arabic default, or its English preset.
        overrides: { agent: { language: lang } },
        workletPaths: { rawAudioProcessor: "/assets/el/rawAudioProcessor.js", audioConcatProcessor: "/assets/el/audioConcatProcessor.js" },
        libsampleratePath: "/assets/el/libsamplerate.worklet.js",
        onConnect: function () {
          if (ended) return;
          t0 = performance.now();
          state("live"); say(lang === "en" ? "Noorah is introducing herself." : "Noorah is introducing herself, in Arabic.");
        },
        onDisconnect: function (d) {
          if (ended) return;
          var r = d && d.reason;
          finish(r === "user" ? "user" : spoke ? "time" : "drop");
        },
        onModeChange: function (m) {
          if (ended) return;
          var was = mode;
          mode = (m && m.mode) || "listening";
          box.setAttribute("data-mode", mode);
          if (was === "speaking" && mode === "listening" && !spokeOnce) { spokeOnce = true; say("Your turn. Tell her what business you run."); return; }
          say(mode === "speaking" ? "Noorah is speaking." : "Noorah is listening.");
        },
        onMessage: function (m) {
          if (!m || ended) return;
          if (m.source === "ai") spoke = true;
          line(m.source === "ai" ? "ai" : "me", m.message);
        },
        onError: function (msg) {
          if (ended) return;
          var t = String(msg || "");
          finish(/limit|concurren|busy|quota|credit/i.test(t) ? "busy" : "drop");
        }
      });
    }).then(function (c) {
      if (ended) { try { c.endSession(); } catch (e) {} return; }
      conv = c;
    }).catch(function () { finish(hadMic ? "drop" : "mic"); });
  }
  langBtns.forEach(function (b) { b.addEventListener("click", function () { if (!conv && st() !== "connecting") setLang(b.getAttribute("data-lang")); }); });
  start.addEventListener("click", begin);
  stop.addEventListener("click", function () { finish("user"); });
  again.addEventListener("click", function () { reset(); begin(); });
  addEventListener("pagehide", function () { if (conv) finish("user"); });
  addEventListener("resize", fit);
  document.addEventListener("visibilitychange", function () {
    if (document.hidden) { if (raf) { cancelAnimationFrame(raf); raf = null; } }
    else if (!raf) raf = requestAnimationFrame(tick);
  });
  fit(); setLang("ar"); reset(); raf = requestAnimationFrame(tick);
})();
