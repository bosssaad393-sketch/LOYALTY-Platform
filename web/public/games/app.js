{
/* ---------- words ---------- */
const T = {
  en: {
    games: "Games", lobbyT: "Majlis games", lobbyS: "Play while your food is on its way.",
    xo: "XO", xoS: "2 players or you against the computer",
    dom: "Dominoes", domS: "Gulf partnership rules, 4 seats",
    bal: "Baloot", balS: "Sun and Hokm, to 152",
    bj: "Blackjack", bjS: "Against the dealer, points only",
    friend: "Same phone", computer: "Computer", easy: "Easy", hard: "Hard", size: "Board", play: "Play",
    opponent: "Play against", level: "Level", you: "You", draw: "Draw", newGame: "New game", wins: "wins", turnOf: "Turn",
    rules: "Rules", block: "Block (to 100)", fives: "All fives (to 150)",
    us: "Us", them: "Them", pass: "Pass", yourTurn: "Your turn", choose: "Choose an end", knock: "Knock (pass)",
    roundWon: "Round to", blocked: "Blocked", pipsLeft: "Pips left", points: "Points", next: "Next round", matchWon: "Match won by", again: "Play again",
    teamUs: "Your team", teamThem: "Other team", noScore: "No score this round",
    hokm: "Hokm", sun: "Sun", ashkal: "Ashkal", up: "Face-up card", trump: "Trump", declarer: "Bought by",
    bidNow: "Your call", round2: "Second round: pick a trump or Sun", redeal: "Nobody bought. New deal.",
    proj: { sira: "Sira", fifty: "50", hundred: "100", four00: "400" }, balootW: "Baloot",
    made: "Made it", failed: "Lost it (khasara)", kaboot: "Al-kaboot!", cards: "Card points", gp: "Game points", projects: "Projects",
    nextHand: "Next hand", total: "Total",
    tokens: "Tokens", bet: "Bet", deal: "Deal", hit: "Hit", stand: "Stand", double: "Double", split: "Split",
    out: { bust: "Bust", push: "Push", lose: "Dealer wins", win: "You win", blackjack: "Blackjack!" }, dealer: "Dealer",
    reset: "Refill tokens", pointsOnly: "Tokens are points for fun. They have no value and win no prizes.",
    suits: { S: "Spades", H: "Hearts", D: "Diamonds", C: "Clubs" },
    helpT: "How to play", gotIt: "Got it, let's play", lobbyHint: "Pick a game. Tap ? any time to see how it works.",
    how: {
      xo: ["Take turns: tap an empty square to place your mark. You are X and you go first.", "Get 3 in a row (4 on the big board) across, down or diagonally.", "Watch your opponent too: block them when they are about to win.", "Play the computer, or pick Friend and pass the phone."],
      dom: ["Two teams: you and Abu Saleh against Hamad and Noor. Everyone gets 7 tiles. No drawing.", "Tap a glowing tile to play it. It must match a number at either end of the line. If it fits both ends, choose the side.", "Nothing fits? Tap Knock to pass.", "Empty your hand first and your team scores the points left in the other team's tiles. First team to 100 wins.", "All fives: after your move, if the two open ends add up to a multiple of 5, your team scores that total. Race to 150."],
      bal: ["Four players, two teams: you and Abu Saleh against Hamad and Noor. You get 5 cards and one card is turned face up.", "Buying: say Hokm (one suit is trump), Sun (no trump) or Pass. The best call wins the bid.", "Play: tap a glowing card. Only the cards you are allowed to play glow. Follow the suit that was led when you can.", "The highest card of the suit takes the trick. In Hokm, trumps beat everything.", "Count points from the tricks you win. The team that bought must win more than half or it loses the hand. First to 152 wins."],
      bj: ["Get closer to 21 than the dealer without going over.", "Tap the tokens to place a bet, then tap Deal.", "Hit takes another card. Stand keeps your hand. Double doubles the bet for one more card. Split turns a pair into two hands.", "Number cards count their number, J Q K count 10 and an Ace counts 1 or 11. Blackjack pays 3 to 2.", "Tokens are points for fun. They have no value and win no prizes."]
    },
  },
  ar: {
    games: "الألعاب", lobbyT: "ألعاب المجلس", lobbyS: "العبوا إلى أن يصل طلبكم.",
    xo: "إكس أو", xoS: "لاعبان أو أنت ضد الكمبيوتر",
    dom: "دومينو", domS: "قوانين الخليج، أربعة لاعبين",
    bal: "بلوت", balS: "صن وحكم، إلى 152",
    bj: "بلاك جاك", bjS: "ضد الموزع، نقاط فقط",
    friend: "نفس الجوال", computer: "الكمبيوتر", easy: "سهل", hard: "صعب", size: "اللوح", play: "العب",
    opponent: "العب ضد", level: "المستوى", you: "أنت", draw: "تعادل", newGame: "لعبة جديدة", wins: "يفوز", turnOf: "الدور",
    rules: "القوانين", block: "قفل (إلى 100)", fives: "الخمسات (إلى 150)",
    us: "لنا", them: "لهم", pass: "باس", yourTurn: "دورك", choose: "اختر الطرف", knock: "دق (باس)",
    roundWon: "الجولة لـ", blocked: "قفلت", pipsLeft: "النقاط الباقية", points: "النقاط", next: "الجولة التالية", matchWon: "فاز بالمباراة", again: "العب مرة ثانية",
    teamUs: "فريقك", teamThem: "الفريق الآخر", noScore: "لا نقاط هذه الجولة",
    hokm: "حكم", sun: "صن", ashkal: "أشكل", up: "الورقة المكشوفة", trump: "الحكم", declarer: "اشتراها",
    bidNow: "دورك في الشراء", round2: "الجولة الثانية: اختر حكماً أو صن", redeal: "لم يشترِ أحد. توزيع جديد.",
    proj: { sira: "سرا", fifty: "خمسين", hundred: "مية", four00: "أربعمية" }, balootW: "بلوت",
    made: "نجحت", failed: "خسارة", kaboot: "كبوت!", cards: "نقاط الأوراق", gp: "النقاط", projects: "المشاريع",
    nextHand: "الصكة التالية", total: "المجموع",
    tokens: "الفيش", bet: "الرهان", deal: "وزّع", hit: "ورقة", stand: "اكتفي", double: "دبل", split: "قسّم",
    out: { bust: "تجاوزت", push: "تعادل", lose: "الموزع يفوز", win: "فزت", blackjack: "بلاك جاك!" }, dealer: "الموزع",
    reset: "اشحن الفيش", pointsOnly: "الفيش نقاط للمتعة فقط، بلا قيمة وبلا جوائز.",
    suits: { S: "سبيت", H: "هاص", D: "ديمن", C: "شريا" },
    helpT: "كيف تلعب", gotIt: "فهمت، نلعب", lobbyHint: "اختر لعبة. اضغط ؟ في أي وقت لتعرف طريقة اللعب.",
    how: {
      xo: ["بالدور: اضغط على مربع فارغ لتضع علامتك. أنت X وتبدأ أولاً.", "كوّن 3 علامات في صف (4 في اللوح الكبير) أفقياً أو عمودياً أو قطرياً.", "انتبه لخصمك أيضاً: امنعه عندما يقترب من الفوز.", "العب ضد الكمبيوتر، أو اختر صديق ومرّر الجوال."],
      dom: ["فريقان: أنت وأبو صالح ضد حمد ونور. لكل لاعب 7 قطع، بلا سحب.", "اضغط على قطعة مضيئة لتلعبها، ويجب أن تطابق رقماً في أحد طرفي الخط. إن صلحت على الطرفين اختر الجهة.", "لا توجد قطعة تصلح؟ اضغط دق للتمرير.", "من يخلّص قطعه أولاً يأخذ فريقه نقاط القطع الباقية عند الفريق الآخر. أول فريق يصل 100 يفوز.", "الخمسات: إذا صار مجموع الطرفين المفتوحين من مضاعفات 5 بعد لعبتك، يسجل فريقك هذا المجموع. السباق إلى 150."],
      bal: ["أربعة لاعبين وفريقان: أنت وأبو صالح ضد حمد ونور. توزع عليك 5 أوراق وتُكشف ورقة واحدة.", "الشراء: قل حكم (نوع واحد حكم) أو صن (بلا حكم) أو باس. أقوى طلب يشتري.", "اللعب: اضغط على ورقة مضيئة. الأوراق المسموح بها فقط هي التي تضيء. اتبع نوع الورقة الأولى إذا قدرت.", "أعلى ورقة من النوع تأخذ الأكلة. في الحكم، الحكم يغلب كل شيء.", "احسب نقاط الأكلات التي أخذتها. الفريق الذي اشترى يجب أن يأخذ أكثر من النصف وإلا يخسر الصكة. أول فريق يصل 152 يفوز."],
      bj: ["اقترب من 21 أكثر من الموزع بدون أن تتجاوزها.", "اضغط على الفيش لتضع رهانك ثم اضغط وزّع.", "ورقة تعطيك ورقة إضافية، اكتفي تبقي يدك، دبل يضاعف الرهان لورقة واحدة، قسّم يحوّل الزوج إلى يدين.", "الأرقام بقيمتها، J وQ وK بعشرة، والآس 1 أو 11. البلاك جاك يدفع 3 إلى 2.", "الفيش نقاط للمتعة فقط، بلا قيمة وبلا جوائز."]
    },
  }
};
const T2 = {
  en: { notReady: "Friend play is not ready yet. Use Same phone for now.", back: "Leave", online: "Friend's phone", haveCode: "Have a code?", codePh: "ABCD", joinBtn: "Join", roomCode: "Room code", sendFriend: "Send this link to your friend, or tell them the code.", shareBtn: "Share the link", copied: "Link copied", waitFriend: "Waiting for your friend…", yourTurn: "Your turn", theirTurn: "Their turn", youAre: "You are", friendN: "Friend", noRoom: "That room is gone or the code is wrong.", full: "That room already has two players.", noVenue: "Open the games from the table QR to play with a friend.", youWin: "You win", theyWin: "Friend wins", again: "Play again", offline: "Connection lost, trying again…", joinHint: "Your friend scans the same table QR, opens Table games, XO, then types the code." },
  ar: { notReady: "اللعب مع صديق غير جاهز بعد. استخدم نفس الجوال الآن.", back: "خروج", online: "جوال الصديق", haveCode: "عندك رمز؟", codePh: "ABCD", joinBtn: "انضم", roomCode: "رمز الغرفة", sendFriend: "أرسل هذا الرابط لصديقك أو أعطه الرمز.", shareBtn: "شارك الرابط", copied: "تم نسخ الرابط", waitFriend: "ننتظر صديقك…", yourTurn: "دورك", theirTurn: "دور صديقك", youAre: "أنت", friendN: "صديق", noRoom: "الغرفة غير موجودة أو الرمز خاطئ.", full: "الغرفة فيها لاعبان بالفعل.", noVenue: "افتح الألعاب من رمز QR الطاولة للعب مع صديق.", youWin: "فزت", theyWin: "صديقك فاز", again: "العب مرة أخرى", offline: "انقطع الاتصال، نحاول من جديد…", joinHint: "صديقك يمسح نفس رمز QR للطاولة، يفتح ألعاب الطاولة ثم XO ويكتب الرمز." }
};
Object.assign(T.en, T2.en); Object.assign(T.ar, T2.ar);
const S = { lang: "en", screen: "lobby" };
/* where this was opened from: the venue and table are passed on by the guest page (?v=roshinah&t=<table code>&l=ar) */
const P = new URLSearchParams(location.search);
const CTX = { v: (P.get("v") || "").replace(/[^a-z0-9-]/gi, "").slice(0, 60), t: (P.get("t") || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64) };
if (P.get("l") === "ar" || P.get("l") === "en") S.lang = P.get("l");
/* usage log: only what the owner needs to decide whether to keep the games (which game, how long, finished or left). Nothing about the guest. */
let U = null;
function track(kind, game, seconds, outcome) {
  if (!CTX.v) return;
  const body = JSON.stringify({ venue: CTX.v, table: CTX.t || undefined, kind, game, seconds: Math.round(seconds || 0), outcome, lang: S.lang });
  try { if (navigator.sendBeacon) navigator.sendBeacon("/api/games/log", new Blob([body], { type: "application/json" })); else fetch("/api/games/log", { method: "POST", headers: { "content-type": "application/json" }, body, keepalive: true }); } catch (e) {}
}
const unitStart = (game) => { U = { game, at: Date.now() }; };
function unitEnd(outcome) {
  if (!U) return; const secs = (Date.now() - U.at) / 1000, game = U.game; U = null;
  if (outcome === "left" && secs < 5) return;
  track("play", game, secs, outcome);
}
addEventListener("pagehide", () => unitEnd("left"));
const t = (k) => T[S.lang][k];
const $ = (id) => document.getElementById(id);
const app = $("app");
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const store = { get(k, d) { try { const v = localStorage.getItem("majlis-" + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem("majlis-" + k, JSON.stringify(v)); } catch (e) {} } };
let gen = 0; // bumps when the screen changes, so old bot timers stop

/* ---------- art: Higgsfield files in assets/ are used when present, drawn stand-ins otherwise ---------- */
// Files that really exist in assets/ (add a name here when its Higgsfield picture is dropped in; nothing is probed, so a
// missing picture never costs the server a 404 page).
const HAVE = [];
const ART = Object.fromEntries(HAVE.map((f) => [f, true]));
const art = (f) => (ART[f] ? "/games/assets/" + f : null);

/* ---------- sound (made in code until the Higgsfield sounds arrive) ---------- */
let actx = null;
function tone(f, d, v, type) {
  try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); const o = actx.createOscillator(), g = actx.createGain();
    o.type = type || "triangle"; o.frequency.value = f; g.gain.setValueAtTime(v || 0.06, actx.currentTime); g.gain.exponentialRampToValueAtTime(0.0001, actx.currentTime + d);
    o.connect(g).connect(actx.destination); o.start(); o.stop(actx.currentTime + d); } catch (e) {}
}
const sfx = { card: () => tone(320, 0.06, 0.05, "square"), clack: () => tone(180, 0.08, 0.09, "square"), win: () => { tone(660, 0.2); setTimeout(() => tone(880, 0.3), 150); }, soft: () => tone(240, 0.2) };

/* ---------- shared drawing ---------- */
const SUIT = { S: "♠", H: "♥", D: "♦", C: "♣" };
const RED = { H: 1, D: 1 };
function cardHTML(c, cls, data) {
  if (!c) return `<div class="card back ${cls || ""}">${art("c1-back.png") ? `<img src="${art("c1-back.png")}" alt="">` : ""}</div>`;
  const face = ["J", "Q", "K"].includes(c.r), file = face ? `c-${c.r.toLowerCase()}-${c.s.toLowerCase()}.png` : null;
  let mid;
  if (face && art(file)) mid = `<img class="art" src="${art(file)}" alt="">`;
  else if (face) mid = `<div class="mid face">${c.r}</div>`;
  else if (c.r === "A" && art("c3-ace-art.png")) mid = `<div class="mid"><img src="${art("c3-ace-art.png")}" alt="" style="width:62%"></div>`;
  else mid = `<div class="mid">${SUIT[c.s]}</div>`;
  return `<div class="card ${RED[c.s] ? "r" : ""} ${cls || ""}" ${data || ""} aria-label="${c.r} ${t("suits")[c.s]}"><div class="ix">${c.r}<i>${SUIT[c.s]}</i></div>${mid}</div>`;
}
const BOTS = [
  { n: "You", ar: "أنت", c: "var(--iv)", f: null },
  { n: "Hamad", ar: "حمد", c: "var(--au)", f: "f3-hamad.png" },
  { n: "Abu Saleh", ar: "أبو صالح", c: "#7fc2c4", f: "f1-abu-saleh.png" },
  { n: "Noor", ar: "نور", c: "#e5937a", f: "f4-noor.png" }
];
const nm = (i) => (S.lang === "ar" ? BOTS[i].ar : BOTS[i].n);
const avatar = (i) => `<div class="av" style="background:${BOTS[i].c}">${art(BOTS[i].f) ? `<img src="${art(BOTS[i].f)}" alt="">` : esc(nm(i)[0])}</div>`;
const POS = ["me", "right", "top", "left"];

function toast(msg, ms) { const e = $("toast"); e.textContent = msg; e.classList.add("on"); clearTimeout(toast.h); toast.h = setTimeout(() => e.classList.remove("on"), ms || 1600); }
function sheet(html, binds) {
  $("sheetBody").innerHTML = html; $("sheet").hidden = false;
  Object.entries(binds || {}).forEach(([id, fn]) => { const b = $(id); if (b) b.onclick = () => { $("sheet").hidden = true; fn(); }; });
}
function seg(id, opts, cur) { return `<div class="seg" id="${id}">${opts.map(([v, l]) => `<button data-v="${v}" aria-pressed="${v === cur}">${esc(l)}</button>`).join("")}</div>`; }
function bindSeg(id, fn) { $(id).onclick = (e) => { const b = e.target.closest("[data-v]"); if (b) fn(b.dataset.v); }; }

/* ---------- screens ---------- */
function go(screen) {
  unitEnd("left"); gen++; S.screen = screen; $("sheet").hidden = true;
  $("back").hidden = screen === "lobby"; $("help").hidden = screen === "lobby";
  $("crumb").textContent = screen === "lobby" ? (S.lang === "ar" ? "المجلس" : "Majlis") : t(screen);
  const start = () => ({ lobby, xo: xoSetup, dom: domSetup, bal: balStart })[screen]();
  // the first time a guest opens a game, the rules come first and the game starts when they tap the button
  if (screen !== "lobby" && !store.get("seen-" + screen, false)) { store.set("seen-" + screen, true); app.innerHTML = ""; showHow(screen, start); } else start();
}
function showHow(game, then) {
  const me = gen;
  sheet(`<h2>${esc(t(game))} · ${t("helpT")}</h2><ol class="how">${t("how")[game].map((s) => `<li>${esc(s)}</li>`).join("")}</ol><button class="btn" id="howOk">${t("gotIt")}</button>`,
    { howOk: () => { if (then && me === gen) then(); } });
}
function paintChrome() {
  document.documentElement.lang = S.lang; document.documentElement.dir = S.lang === "ar" ? "rtl" : "ltr";
  $("lang").textContent = S.lang === "ar" ? "English" : "العربية";
  $("help").textContent = S.lang === "ar" ? "؟" : "?"; $("help").setAttribute("aria-label", t("helpT"));
  document.querySelectorAll("[data-t]").forEach((e) => (e.textContent = t(e.dataset.t)));
}

function lobby() {
  const tiles = [
    ["xo", `<div style="display:flex;gap:6px;width:100%;height:60%;filter:drop-shadow(0 0 6px rgba(79,230,180,.4))"><svg viewBox="0 0 100 100" style="flex:1;fill:none;stroke:#14f1e9;stroke-width:12;stroke-linecap:round"><path d="M20 20L80 80M80 20L20 80"/></svg><svg viewBox="0 0 100 100" style="flex:1;fill:none;stroke:#fff;stroke-width:12"><circle cx="50" cy="50" r="31"/></svg></div>`],
    ["dom", `<div style="display:flex;gap:4px;transform:rotate(-12deg)">${domHTML([6, 6], "v")}${domHTML([3, 5], "v")}</div>`],
    ["bal", `<div style="display:flex;transform:rotate(-8deg)">${cardHTML({ r: "J", s: "S" }, "", 'style="--w:44px"')}${cardHTML({ r: "9", s: "H" }, "", 'style="--w:44px;margin-inline-start:-18px"')}</div>`]
  ];
  app.innerHTML = `<div class="lobby"><div class="hero" style="background-image:url(/games/assets/lobby.jpg)" role="img" aria-label=""><div class="ht"><h1>${t("lobbyT")}</h1><p>${t("lobbyS")}</p></div></div><p class="hint">${t("lobbyHint")}</p>
    <div class="tiles">${tiles.map(([k, a]) => `<button class="tile" data-g="${k}"><div class="art">${a}</div><b>${t(k)}</b><span>${t(k + "S")}</span></button>`).join("")}</div></div>`;
  app.querySelector(".tiles").onclick = (e) => { const b = e.target.closest("[data-g]"); if (b) go(b.dataset.g); };
}

/* ===== XO ===== */
const XS = { vs: "computer", level: "hard", n: 3, score: { X: 0, O: 0, draw: 0 }, G: null };
function xoSetup() {
  app.innerHTML = `<div class="opts">
    <div><div class="lab">${t("opponent")}</div>${seg("xoVs", [["computer", t("computer")], ["friend", t("friend")], ["online", t("online")]], XS.vs)}</div>
    <div id="lvl"><div class="lab">${t("level")}</div>${seg("xoLv", [["easy", t("easy")], ["hard", t("hard")]], XS.level)}</div>
    <div><div class="lab">${t("size")}</div>${seg("xoN", [["3", "3 × 3"], ["4", "4 × 4"]], String(XS.n))}</div>
    <button class="btn" id="xoGo">${t("play")}</button>
    <div class="joinbox"><div class="lab">${t("haveCode")}</div><div class="row"><input id="roomIn" class="code" maxlength="4" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="${t("codePh")}" aria-label="${t("roomCode")}"><button class="btn alt" id="roomJoin">${t("joinBtn")}</button></div><p class="mute" style="margin:6px 0 0;font-size:13px">${t("joinHint")}</p></div></div>`;
  $("roomJoin").onclick = () => olJoin($("roomIn").value);
  $("roomIn").oninput = (e) => { e.target.value = e.target.value.replace(/[^a-zA-Z]/g, "").toUpperCase(); };
  $("lvl").hidden = XS.vs !== "computer";
  bindSeg("xoVs", (v) => { XS.vs = v; xoSetup(); });
  bindSeg("xoLv", (v) => { XS.level = v; xoSetup(); });
  bindSeg("xoN", (v) => { XS.n = +v; xoSetup(); });
  $("xoGo").onclick = () => { if (XS.vs === "online") return olCreate(); XS.score = { X: 0, O: 0, draw: 0 }; xoNew(); };
}
function xoNew() { unitStart("xo"); XS.G = XO.newGame(XS.n); xoDraw(); }
// the X and the O are drawn here as light vector shapes (no pictures to download)
const SVG_X = '<svg viewBox="0 0 100 100" aria-hidden="true"><path pathLength="100" d="M20 20L80 80"/><path pathLength="100" d="M80 20L20 80"/></svg>';
const SVG_O = '<svg viewBox="0 0 100 100" aria-hidden="true"><circle pathLength="100" cx="50" cy="50" r="31"/></svg>';
function piece(v) { const f = v === "X" ? "e1-x.png" : "e2-o.png"; return art(f) ? `<img src="${art(f)}" alt="${v}">` : v === "X" ? SVG_X : SVG_O; }
function xoDraw() {
  const G = XS.G, me = gen;
  const who = (v) => (XS.vs === "computer" ? (v === "X" ? t("you") : t("computer")) : v);
  const status = G.win ? (G.win === "draw" ? t("draw") : `${who(G.win)} ${t("wins")}`) : `${t("turnOf")}: ${who(G.turn)}`;
  app.innerHTML = `<div class="score"><div>${esc(who("X"))}<b>${XS.score.X}</b></div><div>${t("draw")}<b>${XS.score.draw}</b></div><div>${esc(who("O"))}<b>${XS.score.O}</b></div></div>
    <p class="res">${esc(status)}</p>
    <div class="xo" style="grid-template-columns:repeat(${G.n},1fr)">${G.b.map((v, i) => `<button data-i="${i}" class="${v} ${G.line && G.line.includes(i) ? "win" : ""}" aria-label="${v || i + 1}">${v ? piece(v) : ""}</button>`).join("")}</div>
    <div class="row">${G.win ? `<button class="btn" id="xoAgain">${t("newGame")}</button>` : ""}<button class="btn alt" id="xoOpt">${t("rules")}</button></div>`;
  app.querySelector(".xo").onclick = (e) => {
    const b = e.target.closest("[data-i]"); if (!b || G.win) return;
    if (XS.vs === "computer" && G.turn === "O") return;
    if (XO.move(G, +b.dataset.i)) { sfx.clack(); xoAfter(me); }
  };
  if ($("xoAgain")) $("xoAgain").onclick = xoNew;
  $("xoOpt").onclick = xoSetup;
}
async function xoAfter(me) {
  const G = XS.G;
  if (G.win) { unitEnd("finished"); XS.score[G.win]++; G.win !== "draw" ? sfx.win() : sfx.soft(); return xoDraw(); }
  xoDraw();
  if (XS.vs === "computer" && G.turn === "O") {
    await wait(450); if (me !== gen) return;
    XO.move(G, XO.bot(G, XS.level)); sfx.clack(); xoAfter(me);
  }
}

/* ===== XO with a friend on their own phone (the server holds the board; phones ask for it about once a second) ===== */
const OL = { code: "", token: "", v: 0, st: null, busy: false };
async function olApi(method, body, query) {
  const r = await fetch("/api/games/room" + (query || ""), { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const j = r.status === 204 ? null : await r.json().catch(() => ({}));
  return { status: r.status, j };
}
function olSave() { store.set("room-" + OL.code, OL.token); }
async function olCreate() {
  if (!CTX.v) return toast(t("noVenue"), 2600);
  const me = gen, { status, j } = await olApi("POST", { act: "create", venue: CTX.v, n: XS.n }).catch(() => ({ status: 0 }));
  if (me !== gen) return;
  if (status !== 200) return toast(status === 503 ? t("notReady") : status === 429 ? t("offline") : t("noVenue"), 3200);
  OL.code = j.code; OL.token = j.token; OL.v = j.version; OL.st = j; olSave(); unitStart("xo"); olDraw(); olLoop(me);
}
async function olJoin(raw) {
  const code = String(raw || "").toUpperCase().replace(/[^A-Z]/g, "");
  if (code.length !== 4) return toast(t("noRoom"), 2200);
  const me = gen, saved = store.get("room-" + code, "");
  if (saved) { // same phone coming back to a room it already holds a seat in
    const { status, j } = await olApi("GET", null, `?code=${code}&token=${encodeURIComponent(saved)}`).catch(() => ({ status: 0 }));
    if (me !== gen) return;
    if (status === 200 && j.seat) { OL.code = code; OL.token = saved; OL.v = j.version; OL.st = j; unitStart("xo"); olDraw(); return olLoop(me); }
  }
  const { status, j } = await olApi("POST", { act: "join", code }).catch(() => ({ status: 0 }));
  if (me !== gen) return;
  if (status === 200) { OL.code = code; OL.token = j.token; OL.v = j.version; OL.st = j; olSave(); unitStart("xo"); sfx.win(); olDraw(); return olLoop(me); }
  toast(status === 409 ? t("full") : status === 0 ? t("offline") : t("noRoom"), 2600);
}
async function olLoop(me) {
  let fails = 0;
  while (me === gen && OL.code) {
    await wait(OL.st && OL.st.joined ? 1100 : 1500);
    if (me !== gen) return;
    const { status, j } = await olApi("GET", null, `?code=${OL.code}&token=${encodeURIComponent(OL.token)}&since=${OL.v}`).catch(() => ({ status: 0 }));
    if (me !== gen) return;
    if (status === 0 || status >= 500) { if (++fails === 3) toast(t("offline"), 2000); continue; }
    fails = 0;
    if (status === 404) { toast(t("noRoom"), 2600); OL.code = ""; return xoSetup(); }
    if (status === 200) olApply(j);
  }
}
function olApply(j) {
  const was = OL.st;
  OL.v = j.version; OL.st = j;
  if (!was || !was.joined) { if (j.joined) sfx.win(); }
  else if (j.b.join("") !== was.b.join("")) sfx.clack();
  if (j.win && !(was && was.win)) { unitEnd("finished"); j.win === j.seat ? sfx.win() : sfx.soft(); }
  if (was && was.win && !j.win) unitStart("xo");
  olDraw();
}
async function olMove(i) {
  const st = OL.st; if (OL.busy || !st || !st.joined || st.win || st.turn !== st.seat || st.b[i]) return;
  OL.busy = true; const me = gen;
  const b = st.b.slice(); b[i] = st.seat; OL.st = { ...st, b, turn: st.seat === "X" ? "O" : "X" }; sfx.clack(); olDraw(); // shows at once; the server then confirms
  const { status, j } = await olApi("POST", { act: "move", code: OL.code, token: OL.token, i }).catch(() => ({ status: 0 }));
  OL.busy = false; if (me !== gen) return;
  if (status === 200) olApply(j); else { OL.st = st; olDraw(); OL.v = 0; }
}
async function olAgain() {
  const me = gen, { status, j } = await olApi("POST", { act: "again", code: OL.code, token: OL.token }).catch(() => ({ status: 0 }));
  if (me === gen && status === 200) olApply(j);
}
function olLink() { const q = new URLSearchParams({ v: CTX.v, l: S.lang, room: OL.code }); if (CTX.t) q.set("t", CTX.t); return location.origin + "/games?" + q.toString(); }
function olDraw() {
  const G = OL.st, you = G.seat, other = you === "X" ? "O" : "X";
  if (!G.joined) {
    app.innerHTML = `<div class="waitbox"><div class="lab">${t("roomCode")}</div><div class="bigcode" dir="ltr">${esc(OL.code)}</div>
      <p class="res">${t("waitFriend")}</p><p class="mute">${t("sendFriend")}</p>
      <div class="row"><button class="btn" id="olShare">${t("shareBtn")}</button><button class="btn alt" id="olLeave">${t("back")}</button></div></div>`;
    $("olShare").onclick = async () => { const url = olLink(); try { if (navigator.share) return await navigator.share({ title: t("lobbyT"), text: "XO", url }); } catch (e) { return; } try { await navigator.clipboard.writeText(url); toast(t("copied")); } catch (e) { toast(url, 4000); } };
    $("olLeave").onclick = () => go("lobby");
    return;
  }
  const status = G.win ? (G.win === "draw" ? t("draw") : G.win === you ? t("youWin") : t("theyWin")) : G.turn === you ? t("yourTurn") : t("theirTurn");
  app.innerHTML = `<div class="score"><div>${t("you")} · ${you}<b>${G.score[you]}</b></div><div>${t("draw")}<b>${G.score.draw}</b></div><div>${t("friendN")} · ${other}<b>${G.score[other]}</b></div></div>
    <p class="res ${!G.win && G.turn === you ? "mine" : ""}">${esc(status)}</p>
    <div class="xo" style="grid-template-columns:repeat(${G.n},1fr)">${G.b.map((v, i) => `<button data-i="${i}" class="${v} ${G.line && G.line.includes(i) ? "win" : ""}" aria-label="${v || i + 1}" ${v || G.win || G.turn !== you ? "disabled" : ""}>${v ? piece(v) : ""}</button>`).join("")}</div>
    <div class="row">${G.win ? `<button class="btn" id="olAgain">${t("again")}</button>` : ""}<button class="btn alt" id="olLeave">${t("back")}</button></div>`;
  app.querySelector(".xo").onclick = (e) => { const b = e.target.closest("[data-i]"); if (b) olMove(+b.dataset.i); };
  if ($("olAgain")) $("olAgain").onclick = olAgain;
  $("olLeave").onclick = () => go("lobby");
}

/* ===== DOMINOES ===== */
const PIP = { 0: [], 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
function half(n) { return `<div class="h">${[...Array(9)].map((_, i) => `<i class="${PIP[n].includes(i) ? "on" : ""}"></i>`).join("")}</div>`; }
function domHTML(tl, dir, cls, data) { return `<div class="dom ${dir === "v" ? "v" : "h2"} ${cls || ""}" ${data || ""} aria-label="${tl[0]} ${tl[1]}">${half(tl[0])}${half(tl[1])}</div>`; }
const DS = { mode: "block", M: null, sel: null };
function domSetup() {
  app.innerHTML = `<div class="opts"><div><div class="lab">${t("rules")}</div>${seg("dMode", [["block", t("block")], ["fives", t("fives")]], DS.mode)}</div>
    <p class="mute" style="margin:0;font-size:14px">${S.lang === "ar" ? "أنت وأبو صالح فريق، وحمد ونور فريق. 7 قطع لكل لاعب، بلا سحب. من لا يستطيع اللعب يدق." : "You and Abu Saleh against Hamad and Noor. 7 tiles each, no drawing: if you can't play, you knock."}</p>
    <button class="btn" id="dGo">${t("play")}</button></div>`;
  bindSeg("dMode", (v) => { DS.mode = v; domSetup(); });
  $("dGo").onclick = () => { DS.M = Domino.newMatch(DS.mode); domRound(); };
}
function domRound() { unitStart("dom"); Domino.newRound(DS.M); DS.sel = null; DS.says = ["", "", "", ""]; domDraw(); domLoop(gen); }
function domDraw() {
  const M = DS.M, R = M.R, mv = Domino.moves(R, 0);
  const seatHTML = (s) => s === 0 ? "" : `<div class="seat ${POS[s]} ${R.turn === s && !R.done ? "turn" : ""}">${avatar(s)}<span class="nm">${esc(nm(s))}</span>
     <div class="mini">${R.hands[s].map(() => `<div class="dom back v" style="--s:7px">${half(0)}${half(0)}</div>`).join("")}</div><span class="say">${esc(DS.says[s] || "")}</span></div>`;
  const ends = R.ends && DS.sel ? mv.filter((m) => m.tile === DS.sel) : [];
  const endBtn = (side) => ends.some((m) => m.side === side) ? `<button class="end" data-side="${side}">${side === "L" ? R.ends[0] : R.ends[1]}</button>` : "";
  app.innerHTML = `<div class="info"><span>${t("teamUs")} <b>${M.scores[0]}</b></span><span class="tags"><span class="pill">${DS.mode === "fives" ? t("fives") : t("block")}</span></span><span>${t("teamThem")} <b>${M.scores[1]}</b></span></div>
    <div class="table4">${seatHTML(2)}${seatHTML(3)}${seatHTML(1)}
     <div class="centre"><div class="line">${endBtn("L")}${R.line.map((p, i) => domHTML([p.a, p.b], p.a === p.b ? "v" : "h", (R.last && !R.last.pass && ((R.last.side === "L" && i === 0) || (R.last.side === "R" && i === R.line.length - 1))) ? "new" : "")).join("")}${endBtn("R")}</div></div>
     <div class="seat me ${R.turn === 0 && !R.done ? "turn" : ""}"><span class="say">${R.turn === 0 && !R.done ? (DS.sel ? t("choose") : t("yourTurn")) : esc(DS.says[0] || "")}</span>
      <div class="domhand">${R.hands[0].map((tl) => { const id = tl[0] + "-" + tl[1], ok = mv.some((m) => m.tile === id); return domHTML(tl, "v", (DS.sel === id ? "sel" : ok ? "ok" : R.turn === 0 ? "no" : ""), `data-t="${id}"`); }).join("")}</div>
      ${R.turn === 0 && !R.done && !mv.length ? `<button class="btn gold" id="knock">${t("knock")}</button>` : ""}</div></div>`;
  app.querySelector(".domhand").onclick = (e) => {
    const b = e.target.closest("[data-t]"); if (!b || R.turn !== 0) return;
    const opts = mv.filter((m) => m.tile === b.dataset.t); if (!opts.length) return;
    const sides = [...new Set(opts.map((m) => m.side))];
    if (sides.length === 1) domPlay(opts[0]); else { DS.sel = b.dataset.t; domDraw(); }
  };
  app.querySelectorAll(".end").forEach((b) => (b.onclick = () => domPlay({ tile: DS.sel, side: b.dataset.side })));
  if ($("knock")) $("knock").onclick = () => { Domino.pass(DS.M, 0); DS.says[0] = t("pass"); sfx.soft(); domNext(); };
}
function domPlay(m) { const r = Domino.play(DS.M, 0, m.tile, m.side); DS.sel = null; DS.says[0] = ""; sfx.clack(); if (r.scored) toast(`+${r.scored}`); domNext(); }
function domNext() { domDraw(); if (DS.M.R.done) return domEnd(); domLoop(gen); }
async function domLoop(me) {
  const M = DS.M, R = M.R;
  while (!R.done && R.turn !== 0) {
    await wait(750); if (me !== gen) return;
    const s = R.turn, m = Domino.bot(M, s);
    if (m) { const r = Domino.play(M, s, m.tile, m.side); DS.says[s] = r.scored ? `+${r.scored}` : ""; sfx.clack(); }
    else { Domino.pass(M, s); DS.says[s] = t("pass"); sfx.soft(); }
    domDraw();
  }
  if (R.done) domEnd();
}
async function domEnd() {
  unitEnd("finished"); const me = gen; await wait(900); if (me !== gen) return;
  const M = DS.M, d = M.R.done, w = d.winner === null ? null : Domino.team(d.winner);
  const head = w === null ? t("noScore") : `${t("roundWon")} ${w === 0 ? t("teamUs") : t("teamThem")}`;
  w === 0 ? sfx.win() : sfx.soft();
  const over = M.over !== false;
  sheet(`<h2>${over ? `${t("matchWon")} ${M.over === 0 ? t("teamUs") : t("teamThem")}` : esc(head)}</h2>${d.blocked ? `<p>${t("blocked")}</p>` : ""}
    <table><tr><th></th><th>${t("pipsLeft")}</th><th>${t("points")}</th></tr>
    <tr><td>${t("teamUs")}</td><td>${d.pips[0]}</td><td>+${d.add[0] + M.R.gained[0]}</td></tr>
    <tr><td>${t("teamThem")}</td><td>${d.pips[1]}</td><td>+${d.add[1] + M.R.gained[1]}</td></tr>
    <tr><th>${t("total")}</th><th>${M.scores[0]}</th><th>${M.scores[1]}</th></tr></table>
    <button class="btn" id="dNext">${over ? t("again") : t("next")}</button>`, { dNext: () => { if (over) DS.M = Domino.newMatch(DS.mode); domRound(); } });
}

/* ===== BALOOT ===== */
const BS = { M: null, says: ["", "", "", ""], lastTrick: null };
function balStart() { BS.M = Baloot.newMatch(); balHand(); }
function balHand() {
  unitStart("bal"); const M = BS.M; Baloot.newHand(M); BS.says = ["", "", "", ""]; BS.shown = false;
  balDraw(); balLoop(gen);
}
const bidLabel = (b) => b === "pass" ? t("pass") : b === "sun" ? t("sun") : b === "ashkal" ? t("ashkal") : b === "hokm" ? t("hokm") : `${t("hokm")} ${SUIT[b.slice(5)]}`;
function balDraw() {
  const M = BS.M, H = M.H, bidding = H.phase === "bid1" || H.phase === "bid2";
  const legal = H.phase === "play" ? Baloot.legal(H, 0).map(Baloot.id) : [];
  const seat = (s) => s === 0 ? "" : `<div class="seat ${POS[s]} ${H.turn === s && H.phase !== "done" ? "turn" : ""}">${avatar(s)}<span class="nm">${esc(nm(s))}${s === H.declarer ? " ★" : ""}</span>
     <div class="mini">${H.hands[s].map(() => cardHTML(null)).join("")}</div><span class="say">${esc(BS.says[s] || "")}</span></div>`;
  const off = { 0: [0, 52], 1: [56, 0], 2: [0, -52], 3: [-56, 0] };
  const trick = (H.trick.length ? H.trick : BS.lastTrick || []).map((p) => cardHTML(p.card, "", `style="transform:translate(calc(-50% + ${off[p.seat][0]}px),calc(-50% + ${off[p.seat][1]}px))"`)).join("");
  const mode = H.mode ? `<span class="pill">${H.mode === "sun" ? t("sun") : `${t("hokm")} ${SUIT[H.trump]}`}</span>` : "";
  const centre = bidding ? `<div style="text-align:center"><div class="lab">${t("up")}</div>${cardHTML(H.up, "", 'style="--w:70px;margin:auto"')}<p class="mute" style="font-size:13px">${H.phase === "bid2" ? t("round2") : ""}</p></div>` : `<div class="trick">${trick}</div>`;
  const myBids = bidding && H.turn === 0 ? Baloot.bidOptions(H, 0) : [];
  app.innerHTML = `<div class="info"><span>${t("us")} <b>${M.scores[0]}</b></span><span class="tags">${mode}<span class="mute" style="font-size:12px">/ 152</span></span><span>${t("them")} <b>${M.scores[1]}</b></span></div>
   <div class="table4">${seat(2)}${seat(3)}${seat(1)}<div class="centre">${centre}</div>
    <div class="seat me ${H.turn === 0 ? "turn" : ""}"><span class="say">${myBids.length ? t("bidNow") : H.phase === "play" && H.turn === 0 && !BS.busy ? t("yourTurn") : esc(BS.says[0] || "")}</span>
     <div class="hand">${H.hands[0].map((c) => { const id = Baloot.id(c), ok = legal.includes(id) && !BS.busy; return cardHTML(c, ok ? "ok" : H.phase === "play" && H.turn === 0 ? "no" : "", `data-c="${id}"`); }).join("")}</div>
     ${myBids.length ? `<div class="bids">${myBids.map((b) => `<button class="btn ${b === "pass" ? "alt" : ""}" data-b="${b}">${esc(bidLabel(b))}</button>`).join("")}</div>` : ""}</div></div>`;
  app.querySelector(".hand").onclick = (e) => {
    const b = e.target.closest("[data-c]"); if (!b || BS.busy || H.turn !== 0 || !legal.includes(b.dataset.c)) return;
    balPlay(0, b.dataset.c);
  };
  app.querySelectorAll("[data-b]").forEach((b) => (b.onclick = () => { BS.says[0] = bidLabel(b.dataset.b); balBid(0, b.dataset.b); }));
}
function balBid(s, b) {
  const M = BS.M; Baloot.bid(M, s, b);
  if (M.H.phase === "void") { toast(t("redeal"), 1800); M.dealer = (M.dealer + 1) % 4; const me = gen; return setTimeout(() => { if (me === gen) balHand(); }, 1800); }
  if (M.H.phase === "play") { BS.says = ["", "", "", ""]; BS.says[M.H.declarer] = M.H.mode === "sun" ? t("sun") : `${t("hokm")} ${SUIT[M.H.trump]}`; }
  balDraw(); balLoop(gen);
}
async function balPlay(s, id) {
  const M = BS.M, H = M.H, first = H.trickNo === 0 && H.trick.length === 0 && !BS.shown;
  if (H.trick.length === 0) BS.lastTrick = null;
  const r = Baloot.play(M, s, id); sfx.card();
  if (H.trickNo === 0 && !BS.shown) balAnnounce();
  if (r.done) {
    BS.lastTrick = r.trick; BS.busy = true; balDraw();
    const me = gen; await wait(1000); if (me !== gen) return;
    BS.busy = false; BS.lastTrick = null; BS.says = ["", "", "", ""];
    if (r.hand) return balScore(r.hand);
  }
  balDraw(); balLoop(gen);
}
function balAnnounce() {
  const H = BS.M.H; BS.shown = true; const bits = [];
  for (let s = 0; s < 4; s++) if (H.projects[s].length) { BS.says[s] = H.projects[s].map((p) => t("proj")[p.type]).join(" + "); bits.push(`${nm(s)}: ${BS.says[s]}`); }
  if (H.baloot !== null) bits.push(`${nm(H.baloot)}: ${t("balootW")}`);
  if (bits.length) toast(bits.join(" · "), 2600);
}
async function balLoop(me) {
  const M = BS.M, H = M.H;
  while (H.turn !== 0 && (H.phase === "bid1" || H.phase === "bid2" || H.phase === "play") && !BS.busy) {
    await wait(H.phase === "play" ? 650 : 800); if (me !== gen) return;
    const s = H.turn;
    if (H.phase === "play") return balPlay(s, Baloot.botPlay(H, s));
    const b = Baloot.botBid(H, s); BS.says[s] = bidLabel(b); return balBid(s, b);
  }
}
function balScore(res) {
  unitEnd("finished");
  const M = BS.M, H = M.H, dec = res.declarerTeam;
  const head = res.note === "kaboot" ? t("kaboot") : res.note === "made" ? `${dec === 0 ? t("teamUs") : t("teamThem")}: ${t("made")}` : `${dec === 0 ? t("teamUs") : t("teamThem")}: ${t("failed")}`;
  (res.add[0] > res.add[1]) ? sfx.win() : sfx.soft();
  const over = M.over !== false;
  sheet(`<h2>${over ? `${t("matchWon")} ${M.over === 0 ? t("teamUs") : t("teamThem")}` : esc(head)}</h2>
   <p style="margin:0">${H.mode === "sun" ? t("sun") : `${t("hokm")} ${SUIT[H.trump]}`} · ${t("declarer")} ${esc(nm(H.declarer))}</p>
   <table><tr><th></th><th>${t("us")}</th><th>${t("them")}</th></tr>
    <tr><td>${t("cards")}</td><td>${res.raw[0]}</td><td>${res.raw[1]}</td></tr>
    <tr><td>${t("projects")}</td><td>${res.proj[0]}</td><td>${res.proj[1]}</td></tr>
    <tr><td>${t("balootW")}</td><td>${res.baloot[0]}</td><td>${res.baloot[1]}</td></tr>
    <tr><td>${t("gp")}</td><td>+${res.add[0]}</td><td>+${res.add[1]}</td></tr>
    <tr><th>${t("total")}</th><th>${M.scores[0]}</th><th>${M.scores[1]}</th></tr></table>
   <button class="btn" id="bNext">${over ? t("again") : t("nextHand")}</button>`, { bNext: () => { if (over) BS.M = Baloot.newMatch(); balHand(); } });
}

/* ===== BLACKJACK (points only) ===== */
const JS = { T: null, bet: 0, last: 25 };
function bjStart() { JS.T = Blackjack.newTable(store.get("tokens", 1000)); JS.bet = 0; bjDraw(); }
function bjDraw() {
  const T = JS.T, R = T.R, live = R && !R.over;
  const dealerCards = R ? R.dealer.map((c, i) => cardHTML(live && i === 1 ? null : c)).join("") : "";
  const dTot = R ? (live ? Blackjack.value([R.dealer[0]]).total : Blackjack.value(R.dealer).total) : "";
  const hands = R ? R.hands.map((h, i) => `<div class="bjrow ${live && i === R.active ? "on" : ""}"><div class="bjcards">${h.cards.map((c) => cardHTML(c)).join("")}</div>
      <div class="tot">${Blackjack.value(h.cards).total}${R.results ? " · " + t("out")[R.results[i].out] : ""}</div><span class="mute">${t("bet")} ${h.bet}</span></div>`).join("") : "";
  store.set("tokens", T.tokens);
  app.innerHTML = `<div class="info"><span>${t("tokens")} <b>${T.tokens}</b></span><span class="mute" style="font-size:12px">${t("pointsOnly")}</span></div>
   <div class="bj"><div class="bjrow"><div class="av" style="background:var(--iv)">${art("f5-dealer.png") ? `<img src="${art("f5-dealer.png")}" alt="">` : esc(t("dealer")[0])}</div><span class="nm">${t("dealer")}</span><div class="bjcards">${dealerCards}</div><div class="tot">${dTot}</div></div>
    <div class="hands2">${hands}</div>
    <div>${live ? `<div class="row"><button class="btn" id="hit">${t("hit")}</button><button class="btn alt" id="stand">${t("stand")}</button>
        <button class="btn alt" id="dbl" ${Blackjack.canDouble(T) ? "" : "disabled"}>${t("double")}</button><button class="btn alt" id="spl" ${Blackjack.canSplit(T) ? "" : "disabled"}>${t("split")}</button></div>`
      : `<p class="res">${t("bet")}: ${JS.bet}</p><div class="chips">${[10, 25, 50, 100].map((v) => `<button class="chip c${v}" data-v="${v}" ${JS.bet + v > T.tokens ? "disabled" : ""}>${v}</button>`).join("")}</div>
        <div class="row" style="margin-top:12px"><button class="btn" id="deal" ${JS.bet ? "" : "disabled"}>${t("deal")}</button>${T.tokens < 10 && !JS.bet ? `<button class="btn alt" id="refill">${t("reset")}</button>` : ""}</div>`}</div></div>`;
  const on = (id, fn) => { const b = $(id); if (b) b.onclick = () => { fn(); sfx.card(); bjAfter(); }; };
  on("hit", () => Blackjack.hit(T)); on("stand", () => Blackjack.stand(T)); on("dbl", () => Blackjack.dbl(T)); on("spl", () => Blackjack.split(T));
  on("deal", () => { unitStart("bj"); Blackjack.deal(T, JS.bet); JS.last = JS.bet; });
  if ($("refill")) $("refill").onclick = () => { T.tokens = 1000; bjDraw(); };
  const ch = app.querySelector(".chips"); if (ch) ch.onclick = (e) => { const b = e.target.closest("[data-v]"); if (b && !b.disabled) { JS.bet += +b.dataset.v; sfx.card(); bjDraw(); } };
}
function bjAfter() {
  const R = JS.T.R;
  if (R && R.over) { unitEnd("finished"); JS.bet = Math.min(JS.last, JS.T.tokens); const good = R.results.some((r) => r.out === "win" || r.out === "blackjack"); good ? sfx.win() : sfx.soft(); }
  bjDraw();
}

/* ---------- chrome ---------- */
$("back").onclick = () => go("lobby");
$("help").onclick = () => showHow(S.screen);
$("lang").onclick = () => { S.lang = S.lang === "en" ? "ar" : "en"; paintChrome(); go(S.screen === "lobby" ? "lobby" : S.screen); };
const boot = () => {
  paintChrome(); track("open", "lobby", 0, "open"); go("lobby");
  // a friend's link (?room=ABCD) goes straight into their game
  const room = (P.get("room") || "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4);
  if (room.length === 4) { store.set("seen-xo", true); go("xo"); XS.vs = "online"; olJoin(room); }
};
boot();
}
