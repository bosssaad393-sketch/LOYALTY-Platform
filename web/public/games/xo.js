/* XO: 3x3 three-in-a-row, or 4x4 four-in-a-row. Computer: perfect on 3x3, depth-limited search on 4x4. */
var XO = (function () {
  function lines(n) {
    var L = [], i, j;
    for (i = 0; i < n; i++) { var r = [], c = []; for (j = 0; j < n; j++) { r.push(i * n + j); c.push(j * n + i); } L.push(r, c); }
    var d1 = [], d2 = []; for (i = 0; i < n; i++) { d1.push(i * n + i); d2.push(i * n + (n - 1 - i)); } L.push(d1, d2);
    return L;
  }
  var LINES = { 3: lines(3), 4: lines(4) };
  function newGame(n) { return { n: n, b: Array(n * n).fill(""), turn: "X", win: null, line: null }; }
  function check(b, n) {
    for (var k = 0; k < LINES[n].length; k++) { var l = LINES[n][k], v = b[l[0]]; if (v && l.every(function (i) { return b[i] === v; })) return { win: v, line: l }; }
    return b.every(Boolean) ? { win: "draw", line: null } : null;
  }
  function move(G, i) {
    if (G.win || G.b[i]) return false;
    G.b[i] = G.turn; var r = check(G.b, G.n);
    if (r) { G.win = r.win; G.line = r.line; } else G.turn = G.turn === "X" ? "O" : "X";
    return true;
  }
  function heur(b, n, me) {
    var o = me === "X" ? "O" : "X", s = 0;
    LINES[n].forEach(function (l) { var a = 0, c = 0; l.forEach(function (i) { if (b[i] === me) a++; else if (b[i] === o) c++; }); if (!c) s += a * a; if (!a) s -= c * c; });
    return s;
  }
  function search(b, n, turn, me, depth, alpha, beta) {
    var r = check(b, n);
    if (r) return r.win === "draw" ? 0 : (r.win === me ? 1000 + depth : -1000 - depth);
    if (depth === 0) return heur(b, n, me);
    var best = turn === me ? -1e9 : 1e9;
    for (var i = 0; i < b.length; i++) {
      if (b[i]) continue;
      b[i] = turn; var v = search(b, n, turn === "X" ? "O" : "X", me, depth - 1, alpha, beta); b[i] = "";
      if (turn === me) { if (v > best) best = v; if (best > alpha) alpha = best; } else { if (v < best) best = v; if (best < beta) beta = best; }
      if (beta <= alpha) break;
    }
    return best;
  }
  function bot(G, level) {
    var free = G.b.map(function (v, i) { return v ? -1 : i; }).filter(function (i) { return i >= 0; });
    if (level === "easy" && Math.random() < 0.45) return free[Math.floor(Math.random() * free.length)];
    var depth = G.n === 3 ? 9 : (free.length > 10 ? 3 : 5), best = free[0], bv = -1e9;
    free.forEach(function (i) {
      G.b[i] = G.turn; var v = search(G.b, G.n, G.turn === "X" ? "O" : "X", G.turn, depth - 1, -1e9, 1e9); G.b[i] = "";
      if (v > bv || (v === bv && Math.random() < 0.3)) { bv = v; best = i; }
    });
    return best;
  }
  return { newGame: newGame, move: move, bot: bot };
})();
if (typeof module !== "undefined") module.exports = XO;
