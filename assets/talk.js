// The 30-second call with Noorah on /talk.
// Noorah is an ElevenLabs agent (id on #talk). The ElevenLabs client is self-hosted in /assets/el/.
// The page ends the call at exactly 30 s from the moment it connects; the agent itself also stops at 60 s as a backstop.
(function () {
  "use strict";
  var LIMIT = 30;
  var WHATSAPP = "97333956787";
  var box = document.getElementById("talk");
  if (!box || !window.ElevenLabsClient || !window.ElevenLabsClient.Conversation) {
    if (box) { box.setAttribute("data-state", "broken"); var s0 = document.getElementById("talk-status"); if (s0) s0.textContent = "The call cannot load in this browser. Message us on WhatsApp instead."; }
    return;
  }
  var $ = function (id) { return document.getElementById(id); };
  var status = $("talk-status"), lines = $("talk-lines"), secs = $("talk-secs"), liveTxt = $("talk-live-txt");
  var start = $("talk-start"), stop = $("talk-stop"), wa = $("talk-wa"), again = $("talk-again");
  var ring = box.querySelector(".talk-ring .left"), orb = box.querySelector(".talk-orb");
  var conv = null, timer = null, tick = null, t0 = 0, ended = false, spoke = false;

  wa.href = "https://wa.me/" + WHATSAPP + "?text=" + encodeURIComponent("Hello Orbyn, I just talked to Noorah on your website. I'd like an AI voice assistant like her for my business.");

  function state(s) { box.setAttribute("data-state", s); liveTxt.textContent = s === "live" ? "Live call" : s === "connecting" ? "Connecting" : s === "done" ? "Call ended" : "Ready"; }
  function say(t) { status.textContent = t; }
  function show(el, on) { el.hidden = !on; }
  function line(role, text) {
    if (!text) return;
    var p = document.createElement("p"); p.className = role; p.textContent = text;
    lines.appendChild(p);
    while (lines.children.length > 4) lines.removeChild(lines.firstChild);
  }
  function setLeft(left) {
    secs.textContent = String(Math.max(0, Math.ceil(left)));
    if (ring) ring.style.strokeDashoffset = String(100 - (Math.max(0, left) / LIMIT) * 100);
  }
  function reset() {
    lines.textContent = ""; setLeft(LIMIT); spoke = false; ended = false;
    show(start, true); show(stop, false); show(wa, false); show(again, false);
    orb.style.setProperty("--lvl", "0");
    state("idle"); say("One press, one call.");
  }
  function clear() {
    if (timer) { clearTimeout(timer); timer = null; }
    if (tick) { cancelAnimationFrame(tick); tick = null; }
  }
  function frame() {
    var left = LIMIT - (performance.now() - t0) / 1000;
    setLeft(left);
    if (conv) {
      var out = 0, inp = 0;
      try { out = conv.getOutputVolume(); inp = conv.getInputVolume(); } catch (e) {}
      orb.style.setProperty("--lvl", String(Math.min(1, Math.max(out, inp * 0.8))));
    }
    if (left > 0) tick = requestAnimationFrame(frame);
  }
  function finish(why) {
    if (ended) return;
    ended = true; clear();
    var c = conv; conv = null;
    if (c) { try { c.endSession(); } catch (e) {} }
    setLeft(0);
    orb.style.setProperty("--lvl", "0");
    state("done");
    show(start, false); show(stop, false); show(wa, true); show(again, true);
    say(why === "time" ? "That was her thirty seconds. Want one like her for your business?"
      : why === "user" ? "Call ended. Want one like her for your business?"
      : why === "busy" ? "Noorah is on other calls right now. Try again in a minute, or message us on WhatsApp."
      : why === "mic" ? "Your browser did not allow the microphone, so the call could not start. Allow it and press again, or message us on WhatsApp."
      : "The call dropped. Press again, or message us on WhatsApp.");
  }
  function begin() {
    if (conv || box.getAttribute("data-state") === "connecting") return;
    lines.textContent = ""; ended = false; spoke = false; setLeft(LIMIT);
    state("connecting"); say("Connecting to Noorah. Allow the microphone when your browser asks.");
    show(start, false); show(stop, true); show(wa, false); show(again, false);
    var hadMic = false;
    var p;
    try {
      p = navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e) { finish("mic"); return; }
    p.then(function (stream) {
      hadMic = true;
      stream.getTracks().forEach(function (t) { t.stop(); });
      return window.ElevenLabsClient.Conversation.startSession({
        agentId: box.getAttribute("data-agent"),
        connectionType: "websocket",
        workletPaths: { rawAudioProcessor: "/assets/el/rawAudioProcessor.js", audioConcatProcessor: "/assets/el/audioConcatProcessor.js" },
        libsampleratePath: "/assets/el/libsamplerate.worklet.js",
        onConnect: function () {
          if (ended) return;
          t0 = performance.now();
          state("live"); say("Noorah is listening. Tell her what business you run.");
          timer = setTimeout(function () { finish("time"); }, LIMIT * 1000);
          tick = requestAnimationFrame(frame);
        },
        onDisconnect: function (d) {
          if (ended) return;
          var r = d && d.reason;
          finish(r === "user" ? "user" : spoke ? "time" : "drop");
        },
        onModeChange: function (m) {
          if (ended) return;
          box.setAttribute("data-mode", m && m.mode);
          say(m && m.mode === "speaking" ? "Noorah is speaking." : "Noorah is listening.");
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
    }).catch(function () {
      finish(hadMic ? "drop" : "mic");
    });
  }
  start.addEventListener("click", begin);
  stop.addEventListener("click", function () { finish("user"); });
  again.addEventListener("click", function () { reset(); begin(); });
  addEventListener("pagehide", function () { if (conv) finish("user"); });
  reset();
})();
