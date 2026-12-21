/* Baloot engine: rules only, no screen code. Seats 0-3 anticlockwise; team = seat % 2 (0 and 2 are partners). */
var Baloot = (function () {
  var SUITS = ["S", "H", "D", "C"];
  var RANKS = ["7", "8", "9", "10", "J", "Q", "K", "A"];
  var TRUMP_ORDER = ["J", "9", "A", "10", "K", "Q", "8", "7"];   // high to low
  var PLAIN_ORDER = ["A", "10", "K", "Q", "J", "9", "8", "7"];
  var SEQ_ORDER = ["A", "K", "Q", "J", "10", "9", "8", "7"];      // for projects
  var PTS_TRUMP = { J: 20, "9": 14, A: 11, "10": 10, K: 4, Q: 3, "8": 0, "7": 0 };
  var PTS_PLAIN = { A: 11, "10": 10, K: 4, Q: 3, J: 2, "9": 0, "8": 0, "7": 0 };
  var PROJ = { hokm: { sira: 2, fifty: 5, hundred: 10, four00: 10 }, sun: { sira: 4, fifty: 10, hundred: 20, four00: 40 } };
  var PROJ_RANK = { sira: 1, fifty: 2, hundred: 3, four00: 4 };

  function shuffle(a, rnd) { rnd = rnd || Math.random; for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(rnd() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
  function deck() { var d = []; SUITS.forEach(function (s) { RANKS.forEach(function (r) { d.push({ s: s, r: r }); }); }); return d; }
  function id(c) { return c.r + c.s; }
  function team(seat) { return seat % 2; }
  function next(seat) { return (seat + 1) % 4; }
  function points(c, H) { return H.mode === "hokm" && c.s === H.trump ? PTS_TRUMP[c.r] : PTS_PLAIN[c.r]; }
  function power(c, H, led) {               // bigger wins; 0 means cannot win
    if (H.mode === "hokm" && c.s === H.trump) return 100 + (8 - TRUMP_ORDER.indexOf(c.r));
    if (c.s === led) return 10 + (8 - PLAIN_ORDER.indexOf(c.r));
    return 0;
  }

  function newMatch() { return { scores: [0, 0], dealer: 3, hands: 0, H: null, over: false }; }

  function newHand(M, rnd) {
    var d = shuffle(deck(), rnd);
    var hands = [[], [], [], []];
    for (var i = 0; i < 20; i++) hands[(M.dealer + 1 + i) % 4].push(d[i]);
    var H = {
      hands: hands, up: d[20], rest: d.slice(21), dealer: M.dealer,
      phase: "bid1", turn: next(M.dealer), bidsMade: 0, bid: null,
      mode: null, trump: null, declarer: null,
      trick: [], leader: null, won: [[], []], tricksWon: [0, 0], trickNo: 0, lastWinner: null,
      projects: [[], [], [], []], projTeam: null, baloot: null, log: []
    };
    M.H = H; return H;
  }

  /* ---------- bidding ---------- */
  function bidOptions(H, seat) {
    if (H.turn !== seat) return [];
    if (H.phase === "bid1") {
      var o = ["pass"];
      if (!H.bid) o.push("hokm");
      o.push("sun");
      if (H.bidsMade >= 2 && !H.bid) o.push("ashkal");
      return o;
    }
    if (H.phase === "bid2") {
      var o2 = ["pass", "sun"];
      SUITS.forEach(function (s) { if (s !== H.up.s) o2.push("hokm-" + s); });
      return o2;
    }
    return [];
  }

  function bid(M, seat, b) {
    var H = M.H;
    if (bidOptions(H, seat).indexOf(b) < 0) throw new Error("bad bid " + b);
    H.log.push({ seat: seat, bid: b });
    if (H.phase === "bid1") {
      if (b === "sun") return finishBid(M, { seat: seat, mode: "sun", trump: null });
      if (b === "ashkal") return finishBid(M, { seat: (seat + 2) % 4, mode: "sun", trump: null, ashkal: seat });
      if (b === "hokm") H.bid = { seat: seat, mode: "hokm", trump: H.up.s };
      H.bidsMade++; H.turn = next(H.turn);
      if (H.bidsMade === 4) {
        if (H.bid) return finishBid(M, H.bid);
        H.phase = "bid2"; H.bidsMade = 0; H.turn = next(H.dealer);
      }
      return H;
    }
    if (b === "sun") return finishBid(M, { seat: seat, mode: "sun", trump: null });
    if (b.indexOf("hokm-") === 0) return finishBid(M, { seat: seat, mode: "hokm", trump: b.slice(5) });
    H.bidsMade++; H.turn = next(H.turn);
    if (H.bidsMade === 4) { H.phase = "void"; }   // nobody bid: redeal
    return H;
  }

  function finishBid(M, b) {
    var H = M.H;
    H.bid = b; H.mode = b.mode; H.trump = b.trump; H.declarer = b.seat;
    H.hands[b.seat].push(H.up);
    var r = H.rest.slice(), s = next(H.dealer);
    for (var k = 0; k < 4; k++, s = next(s)) {
      var n = s === b.seat ? 2 : 3;
      for (var i = 0; i < n; i++) H.hands[s].push(r.shift());
    }
    H.hands.forEach(function (h) { sortHand(h, H); });
    findProjects(H);
    H.phase = "play"; H.leader = next(H.dealer); H.turn = H.leader;
    return H;
  }

  function sortHand(h, H) {
    var so = { S: 0, H: 1, C: 2, D: 3 };
    h.sort(function (a, b) {
      if (a.s !== b.s) return so[a.s] - so[b.s];
      var ord = H && H.mode === "hokm" && a.s === H.trump ? TRUMP_ORDER : PLAIN_ORDER;
      return ord.indexOf(a.r) - ord.indexOf(b.r);
    });
  }

  /* ---------- projects (declared at the first trick; only the team with the best one scores) ---------- */
  function projectsOf(hand, mode) {
    var used = {}, out = [];
    ["A", "K", "Q", "J", "10"].forEach(function (r) {
      var four = hand.filter(function (c) { return c.r === r; });
      if (four.length === 4) {
        if (r === "A") out.push({ type: mode === "sun" ? "four00" : "hundred", top: 8, cards: four.map(id) });
        else out.push({ type: "hundred", top: 8 - SEQ_ORDER.indexOf(r), cards: four.map(id) });
        four.forEach(function (c) { used[id(c)] = 1; });
      }
    });
    SUITS.forEach(function (s) {
      var have = SEQ_ORDER.map(function (r) { return hand.some(function (c) { return c.s === s && c.r === r && !used[id(c)]; }); });
      var i = 0;
      while (i < 8) {
        if (!have[i]) { i++; continue; }
        var j = i; while (j < 8 && have[j]) j++;
        var len = j - i;
        if (len >= 3) {
          var type = len >= 5 ? "hundred" : len === 4 ? "fifty" : "sira";
          out.push({ type: type, top: 8 - i, cards: SEQ_ORDER.slice(i, j).map(function (r) { return r + s; }) });
        }
        i = j;
      }
    });
    return out;
  }

  function findProjects(H) {
    var best = [null, null];
    for (var s = 0; s < 4; s++) {
      H.projects[s] = projectsOf(H.hands[s], H.mode);
      H.projects[s].forEach(function (p) {
        var t = team(s), b = best[t];
        if (!b || PROJ_RANK[p.type] > PROJ_RANK[b.type] || (PROJ_RANK[p.type] === PROJ_RANK[b.type] && p.top > b.top)) best[t] = { type: p.type, top: p.top, seat: s };
      });
    }
    if (best[0] && best[1]) {
      var a = best[0], b = best[1];
      if (PROJ_RANK[a.type] !== PROJ_RANK[b.type]) H.projTeam = PROJ_RANK[a.type] > PROJ_RANK[b.type] ? 0 : 1;
      else if (a.top !== b.top) H.projTeam = a.top > b.top ? 0 : 1;
      else { // same: the one nearer the first lead wins
        var s0 = next(H.dealer);
        for (var k = 0; k < 4; k++, s0 = next(s0)) if (s0 === a.seat || s0 === b.seat) { H.projTeam = team(s0); break; }
      }
    } else H.projTeam = best[0] ? 0 : best[1] ? 1 : null;
    if (H.mode === "hokm") {
      for (var x = 0; x < 4; x++) {
        var hk = H.hands[x].some(function (c) { return c.s === H.trump && c.r === "K"; });
        var hq = H.hands[x].some(function (c) { return c.s === H.trump && c.r === "Q"; });
        if (hk && hq) H.baloot = x;
      }
    }
  }

  function projectPoints(H, t) {
    if (H.projTeam !== t) return 0;
    var sum = 0;
    [t, t + 2].forEach(function (s) { H.projects[s].forEach(function (p) { sum += PROJ[H.mode][p.type]; }); });
    return sum;
  }

  /* ---------- play ---------- */
  function winning(H) {
    if (!H.trick.length) return null;
    var led = H.trick[0].card.s, best = H.trick[0];
    H.trick.forEach(function (p) { if (power(p.card, H, led) > power(best.card, H, led)) best = p; });
    return best;
  }

  function legal(H, seat) {
    var hand = H.hands[seat];
    if (H.phase !== "play" || H.turn !== seat) return [];
    if (!H.trick.length) return hand.slice();
    var led = H.trick[0].card.s, win = winning(H);
    var follow = hand.filter(function (c) { return c.s === led; });
    var beats = function (c) { return power(c, H, led) > power(win.card, H, led); };
    if (follow.length) {
      if (H.mode === "hokm" && led === H.trump) {          // trump led: go higher if you can
        var up = follow.filter(beats); return up.length ? up : follow;
      }
      return follow;
    }
    if (H.mode !== "hokm") return hand.slice();
    var trumps = hand.filter(function (c) { return c.s === H.trump; });
    if (!trumps.length || team(win.seat) === team(seat)) return hand.slice();  // partner winning: free
    var over = trumps.filter(beats);
    if (over.length) return over;
    if (power(win.card, H, led) >= 100) return hand.slice(); // opponent trumped higher than you can: free
    return trumps;
  }

  function play(M, seat, cardId) {
    var H = M.H;
    var ok = legal(H, seat).filter(function (c) { return id(c) === cardId; })[0];
    if (!ok) throw new Error("illegal " + cardId + " by " + seat);
    H.hands[seat] = H.hands[seat].filter(function (c) { return id(c) !== cardId; });
    H.trick.push({ seat: seat, card: ok });
    if (H.trick.length < 4) { H.turn = next(seat); return { done: false }; }
    var w = winning(H), t = team(w.seat);
    H.trick.forEach(function (p) { H.won[t].push(p.card); });
    H.tricksWon[t]++; H.trickNo++; H.lastWinner = w.seat;
    var trick = H.trick; H.trick = []; H.leader = w.seat; H.turn = w.seat;
    var res = { done: true, winner: w.seat, trick: trick };
    if (H.trickNo === 8) { res.hand = scoreHand(M); }
    return res;
  }

  function convert(raw, mode) {
    if (mode === "hokm") { var r = Math.floor(raw / 10) * 10 + (raw % 10 > 5 ? 10 : 0); return r / 10; }
    if (raw % 10 === 5) return raw / 5;
    return Math.round(raw / 10) * 10 / 5;
  }

  function scoreHand(M) {
    var H = M.H, dec = team(H.declarer), opp = 1 - dec;
    var raw = [0, 0];
    [0, 1].forEach(function (t) { H.won[t].forEach(function (c) { raw[t] += points(c, H); }); });
    raw[team(H.lastWinner)] += 10;
    var total = H.mode === "hokm" ? 16 : 26;
    var gp = [0, 0];
    gp[opp] = convert(raw[opp], H.mode); gp[dec] = total - gp[opp];
    var proj = [projectPoints(H, 0), projectPoints(H, 1)];
    var bal = [0, 0]; if (H.baloot !== null) bal[team(H.baloot)] = 2;
    var add = [0, 0], note;
    if (H.tricksWon[dec] === 8 || H.tricksWon[opp] === 8) {
      var k = H.tricksWon[dec] === 8 ? dec : opp;
      add[k] = (H.mode === "hokm" ? 25 : 44) + proj[k]; add[1 - k] = 0;
      add[0] += bal[0]; add[1] += bal[1]; note = "kaboot";
    } else if (gp[dec] + proj[dec] + bal[dec] > gp[opp] + proj[opp] + bal[opp]) {
      add = [gp[0] + proj[0] + bal[0], gp[1] + proj[1] + bal[1]]; note = "made";
    } else {
      add[opp] = total + proj[0] + proj[1] + bal[opp]; add[dec] = bal[dec]; note = "failed";
    }
    M.scores[0] += add[0]; M.scores[1] += add[1]; M.hands++;
    M.dealer = next(M.dealer);
    if ((M.scores[0] >= 152 || M.scores[1] >= 152) && M.scores[0] !== M.scores[1]) M.over = M.scores[0] > M.scores[1] ? 0 : 1;
    H.phase = "done";
    return { raw: raw, gp: gp, proj: proj, baloot: bal, add: add, note: note, declarerTeam: dec };
  }

  /* ---------- computer players ---------- */
  function strength(hand, mode, trump) {
    var v = 0;
    hand.forEach(function (c) {
      if (mode === "hokm" && c.s === trump) v += { J: 7, "9": 5, A: 3, "10": 2.5, K: 1.5, Q: 1.2, "8": 1, "7": 1 }[c.r];
      else v += { A: mode === "sun" ? 4 : 2.5, "10": mode === "sun" ? 2 : 1, K: 0.6 }[c.r] || 0;
    });
    return v;
  }
  function botBid(H, seat) {
    var o = bidOptions(H, seat), hand = H.hands[seat];
    if (H.phase === "bid1") {
      var withUp = hand.concat([H.up]);
      if (o.indexOf("sun") >= 0 && strength(withUp, "sun") >= 11) return "sun";
      if (o.indexOf("hokm") >= 0) {
        var tr = withUp.filter(function (c) { return c.s === H.up.s; });
        if (strength(withUp, "hokm", H.up.s) >= 9 && tr.length >= 3) return "hokm";
      }
      return "pass";
    }
    var best = "pass", bv = 8;
    SUITS.forEach(function (s) {
      if (s === H.up.s) return;
      var tr = hand.filter(function (c) { return c.s === s; });
      var v = strength(hand, "hokm", s);
      if (tr.length >= 3 && v > bv) { best = "hokm-" + s; bv = v; }
    });
    if (strength(hand, "sun") >= 10) best = "sun";
    return best;
  }
  function botPlay(H, seat) {
    var L = legal(H, seat), led = H.trick.length ? H.trick[0].card.s : null;
    var val = function (c) { return points(c, H) + (H.mode === "hokm" && c.s === H.trump ? 8 : 0); };
    var low = function (arr) { return arr.slice().sort(function (a, b) { return val(a) - val(b) || power(a, H, a.s) - power(b, H, b.s); })[0]; };
    var high = function (arr) { return arr.slice().sort(function (a, b) { return points(b, H) - points(a, H); })[0]; };
    if (!led) {
      var aces = L.filter(function (c) { return c.r === "A" && !(H.mode === "hokm" && c.s === H.trump); });
      if (H.mode === "hokm" && team(seat) === team(H.declarer)) {
        var tj = L.filter(function (c) { return c.s === H.trump && (c.r === "J" || c.r === "9"); });
        if (tj.length) return id(tj[0]);
      }
      if (aces.length) return id(aces[0]);
      return id(low(L));
    }
    var win = winning(H);
    if (team(win.seat) === team(seat)) {
      var safe = L.filter(function (c) { return !(H.mode === "hokm" && c.s === H.trump); });
      return id(H.trick.length === 3 || power(win.card, H, led) >= 17 ? high(safe.length ? safe : L) : low(L));
    }
    var beat = L.filter(function (c) { return power(c, H, led) > power(win.card, H, led); });
    if (beat.length) return id(beat.sort(function (a, b) { return power(a, H, led) - power(b, H, led); })[0]);
    return id(low(L));
  }

  return { SUITS: SUITS, RANKS: RANKS, newMatch: newMatch, newHand: newHand, bidOptions: bidOptions, bid: bid, legal: legal, play: play,
    winning: winning, points: points, id: id, team: team, projectsOf: projectsOf, projectPoints: projectPoints, convert: convert,
    botBid: botBid, botPlay: botPlay, sortHand: sortHand, PROJ: PROJ };
})();
if (typeof module !== "undefined") module.exports = Baloot;
