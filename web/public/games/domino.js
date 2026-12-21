/* Gulf partnership dominoes: double-six, 4 players, 7 tiles each, no drawing, pass if you can't play.
   Seats 0-3 in play order; partners 0+2 and 1+3. Options: "block" (pips left go to the winners, first to 100)
   or "fives" (Azneef: score when the open ends add to a multiple of 5, first to 150). */
var Domino = (function () {
  function shuffle(a, rnd) { rnd = rnd || Math.random; for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(rnd() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
  function set() { var s = []; for (var a = 0; a <= 6; a++) for (var b = a; b <= 6; b++) s.push([a, b]); return s; }
  function pips(h) { return h.reduce(function (n, t) { return n + t[0] + t[1]; }, 0); }
  function tid(t) { return t[0] + "-" + t[1]; }
  function team(s) { return s % 2; }

  function newMatch(mode) { return { mode: mode || "block", target: mode === "fives" ? 150 : 100, scores: [0, 0], leader: null, R: null, over: false, rounds: 0 }; }

  function newRound(M, rnd) {
    var tiles = shuffle(set(), rnd), hands = [[], [], [], []];
    tiles.forEach(function (t, i) { hands[i % 4].push(t); });
    hands.forEach(function (h) { h.sort(function (x, y) { return (y[0] + y[1]) - (x[0] + x[1]); }); });
    var first = M.leader, opening = null;
    if (first === null) { for (var s = 0; s < 4; s++) if (hands[s].some(function (t) { return t[0] === 6 && t[1] === 6; })) first = s; opening = "6-6"; }
    M.R = { hands: hands, line: [], ends: null, turn: first, opening: opening, passes: 0, last: null, done: null, gained: [0, 0] };
    return M.R;
  }

  /* moves: [{tile, side:"L"|"R"}] */
  function moves(R, seat) {
    if (R.done || R.turn !== seat) return [];
    var out = [];
    R.hands[seat].forEach(function (t) {
      if (!R.ends) { if (!R.opening || tid(t) === R.opening) out.push({ tile: tid(t), side: "R" }); return; }
      if (t[0] === R.ends[0] || t[1] === R.ends[0]) out.push({ tile: tid(t), side: "L" });
      if ((t[0] === R.ends[1] || t[1] === R.ends[1]) && !(R.ends[0] === R.ends[1] && out.some(function (m) { return m.tile === tid(t); }))) out.push({ tile: tid(t), side: "R" });
    });
    return out;
  }

  function endsSum(R) {
    if (!R.ends) return 0;
    var L = R.line[0], Rt = R.line[R.line.length - 1];
    if (R.line.length === 1) return L.a + L.b;
    var l = L.a === L.b ? L.a * 2 : R.ends[0], r = Rt.a === Rt.b ? Rt.a * 2 : R.ends[1];
    return l + r;
  }

  function play(M, seat, tile, side) {
    var R = M.R;
    var mv = moves(R, seat).filter(function (m) { return m.tile === tile && m.side === side; })[0];
    if (!mv) throw new Error("illegal " + tile + side);
    var idx = R.hands[seat].findIndex(function (t) { return tid(t) === tile; }), t = R.hands[seat].splice(idx, 1)[0];
    var piece;
    if (!R.ends) { piece = { a: t[0], b: t[1], seat: seat }; R.line.push(piece); R.ends = [t[0], t[1]]; }
    else if (side === "L") { var e = R.ends[0], o = t[0] === e ? t[1] : t[0]; piece = { a: o, b: e, seat: seat }; R.line.unshift(piece); R.ends[0] = o; }
    else { var e2 = R.ends[1], o2 = t[0] === e2 ? t[1] : t[0]; piece = { a: e2, b: o2, seat: seat }; R.line.push(piece); R.ends[1] = o2; }
    R.opening = null; R.passes = 0; R.last = { seat: seat, tile: tile, side: side };
    var scored = 0;
    if (M.mode === "fives") { var s = endsSum(R); if (s > 0 && s % 5 === 0) { scored = s; R.gained[team(seat)] += s; M.scores[team(seat)] += s; } }
    if (!R.hands[seat].length) return finish(M, seat, false, scored);
    R.turn = (seat + 1) % 4;
    return { scored: scored };
  }

  function pass(M, seat) {
    var R = M.R;
    if (moves(R, seat).length) throw new Error("must play");
    R.passes++; R.last = { seat: seat, pass: true };
    if (R.passes >= 4) {   // blocked: lower team pips wins
      var p = [pips(R.hands[0]) + pips(R.hands[2]), pips(R.hands[1]) + pips(R.hands[3])];
      if (p[0] === p[1]) return finish(M, null, true, 0);
      var w = p[0] < p[1] ? 0 : 1, best = [w, w + 2].sort(function (a, b) { return pips(R.hands[a]) - pips(R.hands[b]); })[0];
      return finish(M, best, true, 0);
    }
    R.turn = (seat + 1) % 4;
    return { passed: true };
  }

  function finish(M, seat, blocked, scored) {
    var R = M.R, p = [pips(R.hands[0]) + pips(R.hands[2]), pips(R.hands[1]) + pips(R.hands[3])], add = [0, 0];
    if (seat !== null) {
      var w = team(seat), got = M.mode === "fives" ? Math.round((blocked ? p[1 - w] - p[w] : p[1 - w]) / 5) * 5 : p[1 - w];
      add[w] = got; M.scores[w] += got; M.leader = seat;
    }
    R.done = { winner: seat, blocked: blocked, pips: p, add: add, scored: scored };
    M.rounds++;
    if (M.scores[0] >= M.target || M.scores[1] >= M.target) { if (M.scores[0] !== M.scores[1]) M.over = M.scores[0] > M.scores[1] ? 0 : 1; }
    return { scored: scored, done: R.done };
  }

  /* computer: score in fives, otherwise dump heavy tiles and keep ends the others can't match */
  function bot(M, seat) {
    var R = M.R, mv = moves(R, seat);
    if (!mv.length) return null;
    var hand = R.hands[seat], best = null, bv = -1e9;
    mv.forEach(function (m) {
      var t = m.tile.split("-").map(Number), v = t[0] + t[1];
      if (t[0] === t[1]) v += 6;
      var e = R.ends ? (m.side === "L" ? R.ends[0] : R.ends[1]) : t[0], open = t[0] === e ? t[1] : t[0];
      v += hand.filter(function (h) { return (h[0] === open || h[1] === open) && tid(h) !== m.tile; }).length * 2;
      if (M.mode === "fives" && R.ends) {
        var other = m.side === "L" ? R.ends[1] : R.ends[0], s = open + other;
        if (s % 5 === 0) v += s * 2;
      }
      if (v > bv) { bv = v; best = m; }
    });
    return best;
  }

  return { newMatch: newMatch, newRound: newRound, moves: moves, play: play, pass: pass, bot: bot, pips: pips, team: team, endsSum: endsSum };
})();
if (typeof module !== "undefined") module.exports = Domino;
