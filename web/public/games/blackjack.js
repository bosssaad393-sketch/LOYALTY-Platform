/* Blackjack for points only: 6-deck shoe, dealer stands on soft 17, blackjack pays 3:2, double on any two, one split. */
var Blackjack = (function () {
  var SUITS = ["S", "H", "D", "C"], RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
  function shuffle(a, rnd) { rnd = rnd || Math.random; for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(rnd() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
  function shoe(rnd) { var d = []; for (var k = 0; k < 6; k++) SUITS.forEach(function (s) { RANKS.forEach(function (r) { d.push({ s: s, r: r }); }); }); return shuffle(d, rnd); }
  function value(cards) {
    var v = 0, aces = 0;
    cards.forEach(function (c) { if (c.r === "A") { aces++; v += 11; } else v += ["J", "Q", "K"].indexOf(c.r) >= 0 ? 10 : +c.r; });
    while (v > 21 && aces) { v -= 10; aces--; }
    return { total: v, soft: aces > 0 };
  }
  function isBJ(cards) { return cards.length === 2 && value(cards).total === 21; }

  function newTable(tokens) { return { tokens: tokens == null ? 1000 : tokens, shoe: shoe(), R: null }; }
  function draw(T) { if (T.shoe.length < 60) T.shoe = shoe(); return T.shoe.pop(); }

  function deal(T, bet) {
    if (bet > T.tokens || bet <= 0) throw new Error("bet");
    T.tokens -= bet;
    var R = { hands: [{ cards: [draw(T), draw(T)], bet: bet, done: false }], dealer: [draw(T), draw(T)], active: 0, over: false, results: null };
    T.R = R;
    if (isBJ(R.dealer) || isBJ(R.hands[0].cards)) settle(T);
    return R;
  }
  function hand(T) { return T.R.hands[T.R.active]; }
  function canDouble(T) { var h = hand(T); return h.cards.length === 2 && T.tokens >= h.bet; }
  function canSplit(T) { var h = hand(T); return T.R.hands.length === 1 && h.cards.length === 2 && value([h.cards[0]]).total === value([h.cards[1]]).total && T.tokens >= h.bet; }
  function nextHand(T) {
    var R = T.R; hand(T).done = true;
    if (R.active < R.hands.length - 1) { R.active++; var h = hand(T); if (h.cards.length < 2) h.cards.push(draw(T)); }
    else settle(T);
  }
  function hit(T) { var h = hand(T); h.cards.push(draw(T)); if (value(h.cards).total >= 21) nextHand(T); }
  function stand(T) { nextHand(T); }
  function dbl(T) { var h = hand(T); T.tokens -= h.bet; h.bet *= 2; h.cards.push(draw(T)); h.doubled = true; nextHand(T); }
  function split(T) {
    var R = T.R, h = hand(T); T.tokens -= h.bet;
    var b = { cards: [h.cards.pop()], bet: h.bet, done: false, split: true };
    h.split = true; h.cards.push(draw(T)); R.hands.push(b);
    if (h.cards[0].r === "A") { b.cards.push(draw(T)); R.hands.forEach(function (x) { x.done = true; }); settle(T); }
  }
  function settle(T) {
    var R = T.R, anyLive = R.hands.some(function (h) { return value(h.cards).total <= 21; });
    var dealerBJ = isBJ(R.dealer);
    if (anyLive && !dealerBJ && !(R.hands.length === 1 && isBJ(R.hands[0].cards))) {
      while (value(R.dealer).total < 17) R.dealer.push(draw(T));
    }
    var d = value(R.dealer).total;
    R.results = R.hands.map(function (h) {
      var p = value(h.cards).total, bj = isBJ(h.cards) && !h.split, pay = 0, out;
      if (p > 21) out = "bust";
      else if (dealerBJ && bj) { out = "push"; pay = h.bet; }
      else if (dealerBJ) out = "lose";
      else if (bj) { out = "blackjack"; pay = h.bet + Math.floor(h.bet * 1.5); }
      else if (d > 21 || p > d) { out = "win"; pay = h.bet * 2; }
      else if (p === d) { out = "push"; pay = h.bet; }
      else out = "lose";
      T.tokens += pay;
      return { out: out, pay: pay, bet: h.bet };
    });
    R.over = true;
  }
  return { newTable: newTable, deal: deal, hit: hit, stand: stand, dbl: dbl, split: split, canDouble: canDouble, canSplit: canSplit, value: value, isBJ: isBJ };
})();
if (typeof module !== "undefined") module.exports = Blackjack;
