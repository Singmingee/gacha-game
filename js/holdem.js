/* =============================================================================
 *  js/holdem.js  ·  ♠️ 텍사스 홀덤 — 💰 돈 벌기 모달 전용 미니 토너먼트 테이블
 * -----------------------------------------------------------------------------
 *  · 실제 텍사스 홀덤 규칙: 블라인드 · 프리플랍/플랍/턴/리버 베팅 라운드 ·
 *    체크 · 콜 · 레이즈 · 폴드 · 올인 · 사이드 팟 · 쇼다운(7장 중 최고 5장)
 *    · 스플릿 팟(동률) · 딜러 버튼 회전 · 헤즈업(블라인드 자리) 규칙
 *  · 🤖 AI 2~5명 — 타이트/루즈/공격형 성향 + 몬테카를로 승률 & 팟 오즈 판단
 *  · 무료 입장 테이블(칩 소모·입금·출금·상점 없음) — 우승 시 💎 보석 보상
 *      클래식 테이블 +50💎 · 헤즈업 1:1 +30💎 · 하이 스테이크 +100💎
 *  · 무료 재도전 가능 · 보상은 테이블 1회 우승당 1번
 *
 *  의존: GachaEarnBridge (js/app.js 가 주입), window.Sound (js/sound.js)
 * ========================================================================== */
(function () {
  'use strict';

  var B = null;                  // EarnBridge (app.js)
  var M = {
    root: null, view: 'lobby', T: null,
    timers: [], posSig: '', eq: null, raiseTo: 0, ranksOpen: false,
    handSeq: 0, logSeq: 0, awarded: {}
  };

  /* ══════════════════ 공용 유틸 ══════════════════ */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmt(n) {
    var v = Number(n || 0);
    if (!isFinite(v)) v = 0;
    return v.toLocaleString('ko-KR');
  }
  function $(sel, root) { return (root || M.root || document).querySelector(sel); }
  function $$(sel, root) {
    return Array.prototype.slice.call((root || M.root || document).querySelectorAll(sel));
  }
  function rand(n) { return Math.floor(Math.random() * n); }
  function pick(arr) { return arr[rand(arr.length)]; }
  function toast(m, k) { if (B && B.toast) B.toast(m, k); }
  function gems() { return (B && B.gems) ? B.gems() : 0; }
  function uid() { return (B && B.uid) ? B.uid() : ''; }
  function nick() { return (B && B.nick) ? B.nick() : '나'; }
  function sfx(fn) { try { if (window.Sound && typeof fn === 'function') fn(); } catch (e) {} }

  function timer(fn, ms) {
    var id = setTimeout(function () {
      var i = M.timers.indexOf(id);
      if (i >= 0) M.timers.splice(i, 1);
      try { fn(); } catch (e) { console.warn('[holdem]', e); }
    }, ms);
    M.timers.push(id);
    return id;
  }
  function clearTimers() {
    M.timers.forEach(function (id) { clearTimeout(id); });
    M.timers = [];
  }

  /* ══════════════════ 카드 · 족보 판정 ══════════════════ */
  var SUIT = ['♠', '♥', '♦', '♣'];
  var SUIT_NAME = ['스페이드', '하트', '다이아', '클럽'];
  var RANK = { 2: '2', 3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8', 9: '9', 10: '10', 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };
  var HAND_NAMES = ['하이카드', '원페어', '투페어', '트리플', '스트레이트', '플러시', '풀하우스', '포카드', '스트레이트 플러시'];

  function isRed(c) { return c.s === 1 || c.s === 2; }
  function cardKey(c) { return c.r * 4 + c.s; }
  function cardTxt(c) { return RANK[c.r] + SUIT[c.s]; }

  function newDeck() {
    var d = [];
    for (var s = 0; s < 4; s++) for (var r = 2; r <= 14; r++) d.push({ r: r, s: s });
    for (var i = d.length - 1; i > 0; i--) {
      var j = rand(i + 1), t = d[i]; d[i] = d[j]; d[j] = t;
    }
    return d;
  }

  /* 5~7장에서 스트레이트 최고값 (A-2-3-4-5 = 5) */
  function straightHigh(rk) {
    var have = {};
    for (var i = 0; i < rk.length; i++) have[rk[i]] = 1;
    for (var top = 14; top >= 5; top--) {
      if (have[top] && have[top - 1] && have[top - 2] && have[top - 3] && have[top - 4]) return top;
    }
    if (have[14] && have[5] && have[4] && have[3] && have[2]) return 5;
    return 0;
  }

  /* 7장(또는 5~6장) 직접 판정 — cat 0(하이) ~ 8(스트레이트 플러시) */
  function eval7(cs) {
    var rc = new Uint8Array(15), sc = [0, 0, 0, 0];
    var i, r;
    for (i = 0; i < cs.length; i++) { rc[cs[i].r]++; sc[cs[i].s]++; }

    var fs = -1;
    for (var s = 0; s < 4; s++) if (sc[s] >= 5) fs = s;

    var rk = [];
    if (fs >= 0) {
      for (i = 0; i < cs.length; i++) if (cs[i].s === fs) rk.push(cs[i].r);
      rk.sort(function (a, b) { return b - a; });
      var stf = straightHigh(rk);
      if (stf) return { cat: 8, k: [stf] };
    }

    var rl = [];
    for (r = 14; r >= 2; r--) if (rc[r]) rl.push(r);
    var st = straightHigh(rl);

    var quad = 0, trips = [], pairs = [], singles = [];
    for (r = 14; r >= 2; r--) {
      var c = rc[r];
      if (!c) continue;
      if (c === 4) quad = r;
      else if (c === 3) trips.push(r);
      else if (c === 2) pairs.push(r);
      else singles.push(r);
    }

    if (quad) {
      var kick = singles.concat(trips, pairs).sort(function (a, b) { return b - a; });
      return { cat: 7, k: [quad, kick[0] || 0] };
    }
    if (trips.length && (pairs.length || trips.length > 1)) {
      var three = trips[0];
      var pr = trips.length > 1 ? Math.max(trips[1], pairs[0] || 0) : pairs[0];
      if (pr) return { cat: 6, k: [three, pr] };
    }
    if (fs >= 0) return { cat: 5, k: rk.slice(0, 5) };
    if (st) return { cat: 4, k: [st] };
    if (trips.length) {
      var k2 = singles.concat(pairs).sort(function (a, b) { return b - a; }).slice(0, 2);
      return { cat: 3, k: [trips[0], k2[0] || 0, k2[1] || 0] };
    }
    if (pairs.length >= 2) {
      var k3 = pairs.slice(2).concat(singles).sort(function (a, b) { return b - a; });
      return { cat: 2, k: [pairs[0], pairs[1], k3[0] || 0] };
    }
    if (pairs.length === 1) return { cat: 1, k: [pairs[0]].concat(singles.slice(0, 3)) };
    return { cat: 0, k: singles.slice(0, 5) };
  }

  function cmp(a, b) {
    if (!b) return 1;
    if (!a) return -1;
    if (a.cat !== b.cat) return a.cat - b.cat;
    var n = Math.max(a.k.length, b.k.length);
    for (var i = 0; i < n; i++) {
      var x = a.k[i] || 0, y = b.k[i] || 0;
      if (x !== y) return x - y;
    }
    return 0;
  }

  /* 7장 중 최고의 5장 (강조 표시용 — 실제 카드 조합까지 돌려준다) */
  function bestOf(cards) {
    var n = cards.length;
    if (n <= 5) {
      var ev0 = eval7(cards);
      return { ev: ev0, cards: cards.slice(0), name: handName(ev0) };
    }
    var best = null, bestCards = null;
    var idx = [0, 1, 2, 3, 4];
    while (true) {
      var combo = [cards[idx[0]], cards[idx[1]], cards[idx[2]], cards[idx[3]], cards[idx[4]]];
      var ev = eval7(combo);
      if (!best || cmp(ev, best) > 0) { best = ev; bestCards = combo; }
      var i = 4;
      while (i >= 0 && idx[i] === n - 5 + i) i--;
      if (i < 0) break;
      idx[i]++;
      for (var j = i + 1; j < 5; j++) idx[j] = idx[j - 1] + 1;
    }
    return { ev: best, cards: bestCards, name: handName(best) };
  }

  function handName(ev) {
    if (!ev) return '—';
    var c = ev.cat;
    if (c === 8) return ev.k[0] === 14 ? '로열 스트레이트 플러시' : '스트레이트 플러시';
    if (c === 7) return RANK[ev.k[0]] + ' 포카드';
    if (c === 6) return RANK[ev.k[0]] + ' 풀하우스';
    if (c === 5) return RANK[ev.k[0]] + ' 플러시';
    if (c === 4) return RANK[ev.k[0]] + ' 스트레이트';
    if (c === 3) return RANK[ev.k[0]] + ' 트리플';
    if (c === 2) return RANK[ev.k[0]] + '·' + RANK[ev.k[1]] + ' 투페어';
    if (c === 1) return RANK[ev.k[0]] + ' 원페어';
    return RANK[ev.k[0]] + ' 하이카드';
  }

  /* 몬테카를로 승률 — 남은 보드 + 상대 핸드를 무작위로 돌려 기대 승률 계산 */
  function equityOf(hole, board, nOpp, iters) {
    var dead = {};
    var i, j;
    for (i = 0; i < hole.length; i++) dead[cardKey(hole[i])] = 1;
    for (i = 0; i < board.length; i++) dead[cardKey(board[i])] = 1;
    var rest = [];
    for (var s = 0; s < 4; s++) for (var r = 2; r <= 14; r++) {
      if (!dead[r * 4 + s]) rest.push({ r: r, s: s });
    }
    var needBoard = 5 - board.length;
    var need = needBoard + 2 * nOpp;
    if (need > rest.length) return 0.5;

    var win = 0, tie = 0;
    for (var it = 0; it < iters; it++) {
      for (i = 0; i < need; i++) {
        j = i + rand(rest.length - i);
        var t = rest[i]; rest[i] = rest[j]; rest[j] = t;
      }
      var full = board.slice(0);
      for (i = 0; i < needBoard; i++) full.push(rest[i]);
      var mine = eval7(hole.concat(full));
      var foe = null;
      for (var o = 0; o < nOpp; o++) {
        var off = needBoard + o * 2;
        var oh = [rest[off], rest[off + 1]];
        var ov = eval7(oh.concat(full));
        if (!foe || cmp(ov, foe) > 0) foe = ov;
      }
      var cc = cmp(mine, foe);
      if (cc > 0) win++;
      else if (cc === 0) tie++;
    }
    return (win + tie * 0.5) / iters;
  }

  /* ══════════════════ 테이블 설정 ══════════════════ */
  var TABLES = [
    {
      id: 'classic', emoji: '🎲', name: '클래식 테이블', sub: 'AI 5명과 편안하게 한 판',
      players: 6, stack: 1000, sb: 10, bb: 20, hands: 10, reward: 50
    },
    {
      id: 'high', emoji: '🔥', name: '하이 스테이크', sub: 'AI 5명 · 큰 칩 승부',
      players: 6, stack: 3000, sb: 50, bb: 100, hands: 12, reward: 100
    },
    {
      id: 'headsup', emoji: '⚡', name: '헤즈업 1:1', sub: 'AI 1명과 빠른 승부',
      players: 2, stack: 500, sb: 5, bb: 10, hands: 12, reward: 30
    }
  ];
  function tableById(id) {
    for (var i = 0; i < TABLES.length; i++) if (TABLES[i].id === id) return TABLES[i];
    return TABLES[0];
  }

  var AI_POOL = [
    { name: '레오', aggr: 0.72, bluff: 0.16, note: '공격형' },
    { name: '미나', aggr: 0.36, bluff: 0.05, note: '타이트' },
    { name: '하진', aggr: 0.55, bluff: 0.10, note: '균형' },
    { name: '도윤', aggr: 0.86, bluff: 0.22, note: '루즈' },
    { name: '유리', aggr: 0.46, bluff: 0.12, note: '계산형' },
    { name: '태오', aggr: 0.64, bluff: 0.18, note: '세미 블러프' },
    { name: '서연', aggr: 0.40, bluff: 0.07, note: '신중' },
    { name: '지우', aggr: 0.60, bluff: 0.13, note: '밸런스' }
  ];

  /* ══════════════════ 엔진 ══════════════════ */
  function seatName(s) { return s.human ? nick() : s.name; }
  function liveSeats() { return M.T ? M.T.seats : []; }
  function inHand(s) { return !s.folded && !s.out; }
  function canAct(s) { return inHand(s) && !s.allIn && s.chips > 0; }
  function nextIdx(from, pred) {
    var n = M.T.seats.length;
    for (var k = 1; k <= n; k++) {
      var j = (from + k) % n;
      if (pred(M.T.seats[j])) return j;
    }
    return -1;
  }
  function aliveIdxFrom(from) { return nextIdx(from, function (s) { return !s.out && s.chips > 0; }); }
  function canActIdx(from) { return nextIdx(from, function (s) { return canAct(s); }); }

  function postChips(seat, amt) {
    amt = Math.max(0, Math.min(Math.round(amt), seat.chips));
    if (!amt) {
      if (seat.chips <= 0) seat.allIn = true;
      return 0;
    }
    seat.chips -= amt;
    seat.bet += amt;
    seat.total += amt;
    M.T.pot += amt;
    if (seat.chips <= 0) { seat.chips = 0; seat.allIn = true; }
    return amt;
  }

  function startMatch(cfg) {
    clearTimers();
    M.posSig = '';
    var seats = [];
    var used = {};
    for (var i = 0; i < cfg.players; i++) {
      if (i === 0) {
        seats.push({
          idx: 0, human: true, name: nick(), chips: cfg.stack, cards: [],
          folded: false, allIn: false, bet: 0, total: 0, acted: false, out: false,
          revealed: false, win: 0, lastAct: '', aggr: 0.6, bluff: 0.12, note: '나'
        });
      } else {
        var a = null;
        for (var k = 0; k < 30; k++) {
          var cand = AI_POOL[rand(AI_POOL.length)];
          if (!used[cand.name]) { a = cand; break; }
        }
        if (!a) a = AI_POOL[i % AI_POOL.length];
        used[a.name] = 1;
        seats.push({
          idx: i, human: false, name: a.name, chips: cfg.stack, cards: [],
          folded: false, allIn: false, bet: 0, total: 0, acted: false, out: false,
          revealed: false, win: 0, lastAct: '', aggr: a.aggr, bluff: a.bluff, note: a.note
        });
      }
    }
    M.T = {
      cfg: cfg, seats: seats, button: rand(cfg.players), sbSeat: -1, bbSeat: -1,
      deck: [], community: [], pot: 0, street: 'preflop', currentBet: 0, minRaise: cfg.bb,
      turn: -1, handNo: 0, phase: 'idle', log: [], winners: [], result: null,
      gid: 'hm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
      revealQueue: [], fresh: {}, animDeal: false, think: '', matchOver: false
    };
    M.raiseTo = 0;
    M.eq = null;
    M.view = 'table';
    render();
    timer(startHand, 420);
  }

  function startHand() {
    var T = M.T;
    if (!T || T.matchOver) return;
    clearTimers();
    if (T.handNo >= T.cfg.hands) return endMatch('hands');

    T.seats.forEach(function (s) {
      if (s.chips <= 0) s.out = true;
    });
    var alive = T.seats.filter(function (s) { return !s.out; });
    if (alive.length < 2) return endMatch('bust');
    if (T.seats[0].out) return endMatch('bust');

    T.handNo++;
    M.handSeq++;
    T.deck = newDeck();
    T.community = [];
    T.pot = 0;
    T.street = 'preflop';
    T.currentBet = 0;
    T.minRaise = T.cfg.bb;
    T.winners = [];
    T.result = null;
    T.phase = 'betting';
    T.think = '';
    T.fresh = {};
    T.animDeal = true;
    T.revealQueue = [];

    T.seats.forEach(function (s) {
      s.cards = [];
      s.bet = 0;
      s.total = 0;
      s.folded = !!s.out;
      s.allIn = false;
      s.acted = false;
      s.revealed = false;
      s.win = 0;
      s.lastAct = '';
    });
    T.log = [];
    M.eq = null;

    /* 버튼 · 블라인드 */
    T.button = aliveIdxFrom(T.button);
    if (alive.length === 2) {
      T.sbSeat = T.button;
      T.bbSeat = aliveIdxFrom(T.sbSeat);
    } else {
      T.sbSeat = aliveIdxFrom(T.button);
      T.bbSeat = aliveIdxFrom(T.sbSeat);
    }

    /* 딜 — SB 부터 한 장씩 두 번 */
    var order = [];
    var cur = T.sbSeat;
    for (var i = 0; i < alive.length; i++) {
      order.push(cur);
      cur = aliveIdxFrom(cur);
    }
    for (var round = 0; round < 2; round++) {
      order.forEach(function (si) { T.seats[si].cards.push(T.deck.pop()); });
    }
    T.seats.forEach(function (s, si) {
      if (order.indexOf(si) >= 0) T.fresh['h' + si] = 1;
      else if (s.human) s.cards = [];
    });

    postChips(T.seats[T.sbSeat], T.cfg.sb);
    postChips(T.seats[T.bbSeat], T.cfg.bb);
    T.currentBet = T.cfg.bb;

    T.turn = canActIdx(T.bbSeat);
    if (T.turn < 0) return runout();

    log('— ' + T.handNo + '번째 핸드 · 블라인드 ' + fmt(T.cfg.sb) + '/' + fmt(T.cfg.bb) + ' —');
    sfx(function () { window.Sound.uno.draw(); });
    paint();
    if (!T.seats[T.turn].human) scheduleAI();
  }

  function log(txt) {
    var T = M.T;
    if (!T) return;
    T.log.push({ t: txt, id: ++M.logSeq });
    if (T.log.length > 40) T.log.shift();
  }

  function toCallOf(s) { return Math.max(0, M.T.currentBet - s.bet); }
  function minRaiseTo() {
    var T = M.T;
    return Math.min(T.currentBet + T.minRaise, T.currentBet + Math.max(T.minRaise, T.cfg.bb));
  }
  function maxRaiseTo() {
    var T = M.T;
    var s = T.seats[0];
    return s.chips + s.bet;
  }

  /* ── 액션 ─────────────────────────────────────────────── */
  function actFold(s) {
    s.folded = true;
    s.acted = true;
    s.lastAct = 'fold';
    log(seatName(s) + ' 폴드');
    sfx(function () { window.Sound.ui('tap'); });
  }
  function actCheckCall(s) {
    var need = toCallOf(s);
    if (need <= 0) {
      s.acted = true;
      s.lastAct = 'check';
      log(seatName(s) + ' 체크');
      sfx(function () { window.Sound.ui('tap'); });
      return;
    }
    var paid = postChips(s, need);
    s.acted = true;
    s.lastAct = s.allIn ? 'allin' : 'call';
    log(seatName(s) + (s.allIn ? ' 콜 올인 ' : ' 콜 ') + fmt(paid));
    sfx(function () { window.Sound.ui('tap'); });
  }
  function actRaise(s, to) {
    var T = M.T;
    var target = Math.round(to);
    var maxTo = s.chips + s.bet;
    target = Math.max(Math.min(target, maxTo), Math.min(minRaiseTo(), maxTo));
    var paid = postChips(s, target - s.bet);
    var isBet = T.currentBet === 0;
    if (s.bet > T.currentBet) {
      var raiseSize = s.bet - T.currentBet;
      if (raiseSize >= T.minRaise) T.minRaise = raiseSize;
      T.currentBet = s.bet;
      T.seats.forEach(function (o) { if (o !== s && canAct(o)) o.acted = false; });
    }
    s.acted = true;
    s.lastAct = s.allIn ? 'allin' : (isBet ? 'bet' : 'raise');
    log(seatName(s) + (s.allIn ? ' 올인 ' : (isBet ? ' 벳 ' : ' 레이즈 ')) + fmt(s.bet));
    sfx(function () { window.Sound.uno.play({ r: 13, s: 0 }); });
  }

  function liveCount() {
    return M.T.seats.filter(inHand).length;
  }

  function roundDone() {
    var T = M.T;
    var need = T.seats.filter(function (s) { return inHand(s) && !s.allIn; });
    if (!need.length) return true;
    return need.every(function (s) { return s.acted && s.bet === T.currentBet; });
  }

  function step() {
    var T = M.T;
    if (!T || T.matchOver || T.phase !== 'betting') return;
    if (liveCount() <= 1) return endHandUncontested();

    if (roundDone()) return nextStreet();

    var from = T.turn >= 0 ? T.turn : T.bbSeat;
    var nxt = -1;
    for (var k = 1; k <= T.seats.length; k++) {
      var j = (from + k) % T.seats.length;
      var s = T.seats[j];
      if (canAct(s) && !(s.acted && s.bet === T.currentBet)) { nxt = j; break; }
    }
    if (nxt < 0) return nextStreet();
    T.turn = nxt;
    M.raiseTo = Math.min(minRaiseTo(), maxRaiseTo());
    paint();
    if (!T.seats[nxt].human) scheduleAI();
  }

  function nextStreet() {
    var T = M.T;
    if (!T) return;
    T.seats.forEach(function (s) {
      s.bet = 0;
      s.acted = false;
      s.lastAct = s.folded ? 'fold' : '';
    });
    T.currentBet = 0;
    T.minRaise = T.cfg.bb;

    if (T.street === 'river') return showdown();

    T.street = T.street === 'preflop' ? 'flop' : (T.street === 'flop' ? 'turn' : 'river');
    var drawN = T.street === 'flop' ? 3 : 1;
    for (var i = 0; i < drawN; i++) {
      T.community.push(T.deck.pop());
      T.fresh['c' + (T.community.length - 1)] = 1;
    }
    log('— ' + streetName() + ' — ' + T.community.map(cardTxt).join(' '));
    sfx(function () { window.Sound.uno.play(null); });

    var first = canActIdx(T.button);
    if (first < 0) return runout();
    T.turn = first;
    M.raiseTo = Math.min(minRaiseTo(), maxRaiseTo());
    computeEq();
    paint();
    if (!T.seats[first].human) scheduleAI();
    else sfx(function () { window.Sound.ui('tab'); });
  }

  function runout() {
    var T = M.T;
    if (!T || T.matchOver) return;
    T.phase = 'street';
    paint();
    timer(function () {
      if (!M.T || M.T.matchOver) return;
      var st = M.T.street;
      if (st === 'river') return showdown();
      M.T.street = st === 'preflop' ? 'flop' : (st === 'flop' ? 'turn' : 'river');
      var drawN = M.T.street === 'flop' ? 3 : 1;
      for (var i = 0; i < drawN; i++) {
        M.T.community.push(M.T.deck.pop());
        M.T.fresh['c' + (M.T.community.length - 1)] = 1;
      }
      sfx(function () { window.Sound.uno.play(null); });
      paint();
      if (M.T.street === 'river') timer(showdown, 780);
      else timer(function () { M.T && (M.T.phase = 'betting', runout()); }, 720);
    }, 620);
  }

  function streetName() {
    var T = M.T;
    if (!T) return '';
    return { preflop: '프리플랍', flop: '플랍', turn: '턴', river: '리버' }[T.street] || '';
  }

  /* ── 팟 · 사이드 팟 ───────────────────────────────────── */
  function buildPots() {
    var T = M.T;
    var contrib = T.seats.map(function (s) { return { s: s, amt: s.total || 0 }; });
    var levels = [];
    contrib.forEach(function (c) { if (c.amt > 0) levels.push(c.amt); });
    levels = levels.filter(function (v, i, a) { return a.indexOf(v) === i; }).sort(function (a, b) { return a - b; });
    var pots = [], prev = 0;
    levels.forEach(function (lv) {
      var amount = 0;
      contrib.forEach(function (c) { amount += Math.max(0, Math.min(c.amt, lv) - prev); });
      var eligible = T.seats.filter(function (s) { return inHand(s) && (s.total || 0) >= lv; });
      if (amount > 0) pots.push({ amount: amount, eligible: eligible });
      prev = lv;
    });
    return pots;
  }

  /* ── 핸드 종료 ────────────────────────────────────────── */
  function endHandUncontested() {
    var T = M.T;
    if (!T) return;
    T.phase = 'showdown';
    var winner = T.seats.filter(inHand)[0];
    var pot = T.pot;
    if (winner) {
      winner.chips += pot;
      winner.win = pot;
      T.winners = [winner.idx];
      log(seatName(winner) + ' 승리 (모두 폴드) +' + fmt(pot));
    }
    T.pot = 0;
    sfx(function () { window.Sound.uno.win(); });
    paint();
    timer(afterHand, 1500);
  }

  function showdown() {
    var T = M.T;
    if (!T || T.phase === 'over') return;
    T.phase = 'showdown';
    T.turn = -1;
    var pots = buildPots();

    T.seats.forEach(function (s) {
      if (inHand(s)) {
        s.best = s.cards.length ? bestOf(s.cards.concat(T.community)) : null;
      }
    });

    var results = [];
    var remaining = pots.map(function (p) { return { amount: p.amount, eligible: p.eligible.slice(0) }; });
    remaining.forEach(function (p) {
      var best = null;
      p.eligible.forEach(function (s) {
        if (s.best && (!best || cmp(s.best.ev, best) > 0)) best = s.best.ev;
      });
      var winners = p.eligible.filter(function (s) { return s.best && cmp(s.best.ev, best) === 0; });
      if (!winners.length) return;
      var share = Math.floor(p.amount / winners.length);
      var rem = p.amount - share * winners.length;
      winners.forEach(function (s, i) {
        var got = share + (i === 0 ? rem : 0);
        s.chips += got;
        s.win = (s.win || 0) + got;
        results.push({ s: s, got: got, name: handName(s.best.ev) });
      });
    });

    T.winners = [];
    T.seats.forEach(function (s) { if (s.win > 0) T.winners.push(s.idx); });
    T.pot = 0;
    T.pots = pots;
    T.phase = 'over';

    /* 순차 공개 연출 */
    var order = T.seats.filter(function (s) { return inHand(s); });
    var i = 0;
    paint();
    var stepReveal = function () {
      if (!M.T || M.T !== T) return;
      if (i >= order.length) {
        T.phase = 'pay';
        T.think = '';
        sfx(function () {
          if (T.winners.indexOf(0) >= 0) window.Sound.uno.win();
          else window.Sound.uno.lose();
        });
        var w0 = T.seats.filter(function (s) { return s.win > 0; })
          .map(function (s) { return seatName(s) + ' +' + fmt(s.win); });
        log('🏆 ' + (w0.join(' · ') || '—'));
        paint();
        timer(afterHand, 1900);
        return;
      }
      var s = order[i++];
      s.revealed = true;
      T.think = seatName(s) + ' — ' + (s.best ? s.best.name : '—') + (s.folded ? ' (폴드)' : '');
      sfx(function () { window.Sound.uno.play(s.cards[0] || null); });
      paint();
      timer(stepReveal, 560);
    };
    stepReveal();
  }

  function afterHand() {
    var T = M.T;
    if (!T || T.matchOver) return;
    T.seats.forEach(function (s) { if (s.chips <= 0) s.out = true; });
    var alive = T.seats.filter(function (s) { return !s.out; });
    if (T.seats[0].out) return endMatch('bust');
    if (alive.length < 2) return endMatch('win');
    if (T.handNo >= T.cfg.hands) return endMatch('hands');

    T.phase = 'handover';
    T.think = '다음 핸드 준비 중…';
    paint();
    timer(startHand, 900);
  }

  /* ── 매치 종료 · 보상 ─────────────────────────────────── */
  function endMatch(reason) {
    var T = M.T;
    if (!T || T.matchOver) return;
    clearTimers();
    T.matchOver = true;
    T.phase = 'over';

    var ranked = T.seats.slice(0).sort(function (a, b) {
      if (b.chips !== a.chips) return b.chips - a.chips;
      return a.idx - b.idx;
    });
    var place = 1;
    ranked.forEach(function (s, i) {
      if (i > 0 && ranked[i - 1].chips === s.chips) s.place = ranked[i - 1].place;
      else s.place = i + 1;
    });
    var me = T.seats[0];
    var won = me.place === 1;
    var reward = 0;
    if (won) {
      var key = T.cfg.id + ':' + T.gid;
      if (!M.awarded[key]) {
        M.awarded[key] = 1;
        var lock = 'nebulaGacha.holdem.awards.v2';
        var list = [];
        try { list = JSON.parse(localStorage.getItem(lock) || '[]') || []; } catch (e) { list = []; }
        if (list.indexOf(key) < 0) {
          list.push(key);
          if (list.length > 60) list = list.slice(-60);
          try { localStorage.setItem(lock, JSON.stringify(list)); } catch (e) {}
          reward = T.cfg.reward;
          if (B && B.addGems) B.addGems(reward);
          var summary = '♠️ 텍사스 홀덤 ' + T.cfg.name + ' 우승 💎 +' + reward;
          if (B && B.log) B.log('holdem', summary, null);
          else if (window.GachaLog) {
            window.GachaLog('holdem', summary, null, {
              table: T.cfg.name, hands: T.handNo, gems: reward, place: me.place
            });
          }
          toast('🏆 ' + T.cfg.name + ' 우승! 💎 +' + fmt(reward) + ' 보석을 받았습니다', 'gold');
        }
      }
    }
    if (B && B.recordResult) {
      B.recordResult('holdem', { win: won, mode: T.cfg.name, reward: reward });
    }
    T.result = {
      won: won, reason: reason, reward: reward, place: me.place,
      chips: me.chips, start: T.cfg.stack, hands: T.handNo, ranked: ranked
    };
    sfx(function () {
      if (won) window.Sound.uno.win();
      else window.Sound.uno.lose();
    });
    M.view = 'result';
    render();
  }

  /* ══════════════════ AI ══════════════════ */
  function liveOpponents() {
    var T = M.T;
    return T.seats.filter(function (s) { return inHand(s) && !s.human; }).length;
  }

  function scheduleAI() {
    var T = M.T;
    if (!T) return;
    T.think = seatName(T.seats[T.turn]) + ' 생각 중…';
    paint();
    var delay = 520 + rand(430);
    timer(function () {
      var TT = M.T;
      if (!TT || TT.matchOver || TT.phase !== 'betting') return;
      var s = TT.seats[TT.turn];
      if (!s || s.human || !canAct(s)) return step();
      aiAct(s);
    }, delay);
  }

  function aiAct(s) {
    var T = M.T;
    var need = toCallOf(s);
    var effOpp = Math.max(1, T.seats.filter(function (o) { return inHand(o) && o !== s; }).length);
    var iters = effOpp >= 4 ? 90 : (effOpp >= 2 ? 130 : 170);
    var eq = equityOf(s.cards, T.community, effOpp, iters);
    var pot = T.pot;
    var potOdds = need > 0 ? need / (pot + need) : 0;
    var aggr = s.aggr || 0.5;
    var bluff = s.bluff || 0.1;
    var r = Math.random();
    var isPre = T.street === 'preflop';

    /* 헤즈업 프리플랍은 조금 더 넓게 */
    var callBar = potOdds * (0.92 - aggr * 0.18) + (isPre ? 0.015 : 0.03);
    var raiseBar = 0.62 - aggr * 0.10 + (isPre ? 0.04 : 0);

    var choose = 'fold';
    if (need <= 0) {
      if (eq > raiseBar && r < 0.86) choose = 'raise';
      else if (r < bluff && eq < 0.42) choose = 'raise';
      else choose = 'check';
    } else {
      if (eq >= raiseBar && r < 0.62) choose = 'raise';
      else if (eq >= callBar) choose = 'call';
      else if (eq >= callBar * 0.72 && r < 0.28) choose = 'call';
      else choose = 'fold';
    }

    /* 올인 압박: 콜 금액이 스택의 큰 비중이면 승률 낮을 때 접는다 */
    if (choose === 'call' && need >= s.chips && eq < potOdds + 0.08) choose = 'fold';

    if (choose === 'fold') return applyAi(s, 'fold');
    if (choose === 'check' || choose === 'call') return applyAi(s, need <= 0 ? 'check' : 'call');

    /* 레이즈 사이즈 */
    var base = pot > 0 ? pot : T.cfg.bb * 2;
    var frac = isPre ? (0.9 + aggr * 0.7) : (0.5 + aggr * 0.45);
    if (eq > 0.86 && Math.random() < 0.35) frac = 1.4;
    var target = Math.round((T.currentBet + base * frac) / T.cfg.bb) * T.cfg.bb;
    var maxTo = s.chips + s.bet;
    target = Math.min(target, maxTo);
    if (target < minRaiseTo()) {
      if (maxTo >= minRaiseTo()) target = minRaiseTo();
      else return applyAi(s, need <= 0 ? 'check' : 'call');
    }
    var allin = target >= maxTo;
    applyAi(s, 'raise', target, allin);
  }

  function applyAi(s, kind, to, allin) {
    var T = M.T;
    if (!T || T.matchOver) return;
    if (kind === 'fold') actFold(s);
    else if (kind === 'check' || kind === 'call') actCheckCall(s);
    else actRaise(s, to);
    if (allin) s.allIn = true;
    if (T.phase !== 'betting') return;
    paint();
    step();
  }

  /* ══════════════════ 내 턴 · 승률 ══════════════════ */
  function myTurn() {
    var T = M.T;
    return !!(T && T.phase === 'betting' && T.turn === 0 && canAct(T.seats[0]));
  }

  function computeEq() {
    var T = M.T;
    if (!T || M.view !== 'table') return;
    var me = T.seats[0];
    if (!me.cards.length) { M.eq = null; return; }
    if (!T.community.length && T.phase === 'betting' && T.street === 'preflop') {
      /* 프리플랍은 상대 전원 가정으로 가볍게 */
    }
    var opp = Math.max(1, T.seats.filter(function (s) { return inHand(s) && !s.human; }).length);
    M.eq = equityOf(me.cards, T.community, opp, 220);
  }

  /* ══════════════════ 렌더 ══════════════════ */
  function render() {
    if (!M.root) return;
    if (M.view === 'result') renderResult();
    else if (M.view === 'table' && M.T) renderTable();
    else renderLobby();
  }

  function cardHtml(c, cls) {
    if (!c) return '<span class="hm-card hm-empty' + (cls ? ' ' + cls : '') + '"></span>';
    return '<span class="hm-card ' + (isRed(c) ? 'red' : 'black') + (cls ? ' ' + cls : '') + '">' +
      '<b>' + RANK[c.r] + '</b><i>' + SUIT[c.s] + '</i></span>';
  }
  function backHtml(cls) {
    return '<span class="hm-card hm-back' + (cls ? ' ' + cls : '') + '"><i>♠</i></span>';
  }

  function rankList() {
    return [
      ['로열 스트레이트 플러시', '같은 무늬 10·J·Q·K·A'],
      ['스트레이트 플러시', '같은 무늬 5장 연속'],
      ['포카드', '같은 숫자 4장'],
      ['풀하우스', '트리플 + 원페어'],
      ['플러시', '같은 무늬 5장'],
      ['스트레이트', '숫자 5장 연속'],
      ['트리플', '같은 숫자 3장'],
      ['투페어', '원페어 2개'],
      ['원페어', '같은 숫자 2장'],
      ['하이카드', '아무것도 없을 때 (Top 5)']
    ];
  }

  function renderLobby() {
    var root = M.root;
    root.innerHTML =
      '<div class="hm hm-lobby">' +
        '<div class="hm-hero">' +
          '<div class="hm-hero-top"><span class="hm-hero-sp">♠</span><span class="hm-hero-tx">TEXAS HOLD\'EM</span></div>' +
          '<p class="hm-hero-sub">무료 입장 토너먼트 · 실제 홀덤 규칙 그대로 · 우승하면 💎 보석</p>' +
          '<div class="hm-hero-gems">💎 <b>' + fmt(gems()) + '</b></div>' +
        '</div>' +
        (B && B.statsHtml ? B.statsHtml('holdem') : '') +
        '<div class="hm-tables">' +
          TABLES.map(function (c) {
            return '<div class="hm-tablecard" data-table="' + c.id + '">' +
              '<div class="hm-tc-head"><span class="hm-tc-emoji">' + c.emoji + '</span>' +
                '<span class="hm-tc-name">' + esc(c.name) + '</span></div>' +
              '<p class="hm-tc-sub">' + esc(c.sub) + '</p>' +
              '<ul class="hm-tc-spec">' +
                '<li>👥 <b>' + c.players + '</b>명</li>' +
                '<li>🪙 <b>' + fmt(c.stack) + '</b>칩</li>' +
                '<li>🎯 <b>' + c.sb + '/' + c.bb + '</b> 블라인드</li>' +
                '<li>🃏 <b>' + c.hands + '</b>핸드</li>' +
              '</ul>' +
              '<div class="hm-tc-foot"><span class="hm-tc-reward">🏆 우승 +' + c.reward + '💎</span>' +
                '<button class="hm-sit" type="button" data-table="' + c.id + '">앉기</button></div>' +
            '</div>';
          }).join('') +
        '</div>' +
        '<div class="hm-note">💡 입장료 없이 무제한 재도전! 칩을 모두 잃어도 부담 없이 다시 앉을 수 있어요. ' +
          '우승 보상은 테이블 우승 1회당 한 번 지급됩니다.</div>' +
        '<div class="hm-guide">' +
          '<button class="hm-guide-toggle" type="button" data-act="ranks">' +
            (M.ranksOpen ? '▼' : '▶') + ' ♠ 족보표 보기</button>' +
          (M.ranksOpen ? '<div class="hm-ranklist">' + rankList().map(function (r, i) {
            return '<div class="hm-rankrow"><span class="hm-rk">' + (i + 1) + '</span><b>' + r[0] + '</b><i>' + r[1] + '</i></div>';
          }).join('') + '<p class="hm-ranknote">같은 족보는 숫자(키커)가 높은 쪽이 이겨요. 스트레이트에서는 A-2-3-4-5가 가장 낮습니다.</p></div>' : '') +
        '</div>' +
        '<div class="hm-note hm-note-dim">입금 · 출금 · 상점 기능은 없어요. 순수하게 게임만 즐기는 테이블입니다.</div>' +
      '</div>';

    $$('.hm-tablecard', root).forEach(function (el) {
      el.addEventListener('click', function () {
        var id = el.getAttribute('data-table');
        if (!id) return;
        if (!uid()) toast('로그인하면 우승 보상이 계정에 저장돼요', 'warn');
        sfx(function () { window.Sound.ui('tab'); });
        startMatch(tableById(id));
      });
    });
    var gt = $('[data-act="ranks"]', root);
    if (gt) gt.addEventListener('click', function () {
      M.ranksOpen = !M.ranksOpen;
      renderLobby();
    });
  }

  /* 좌석 배치 — 타원(내 자리는 아래쪽) · 실제 좌석/스테이지 크기를 재서 잘리지 않게 */
  function layoutSeats(root) {
    var T = M.T;
    if (!T) return;
    var n = T.seats.length;
    var stage = root.querySelector('.hm-stage');
    var W = (stage && stage.clientWidth) || 700;
    var Hh = (stage && stage.clientHeight) || 380;
    var maxW = 96, maxH = 86;
    var prev = root.querySelector('.hm-seat');
    if (prev && prev.offsetWidth) {
      maxW = prev.offsetWidth;
      maxH = prev.offsetHeight || maxH;
    }
    var RX = Math.max(20, 50 - ((maxW / 2 + 3) / W) * 100);
    var RY = Math.max(14, 50 - ((maxH / 2 + 4) / Hh) * 100);
    var no = {};
    for (var i = 0; i < n; i++) {
      var th = (90 + i * (360 / n)) * Math.PI / 180;
      var x = 50 + RX * Math.cos(th);
      var y = 50 + RY * Math.sin(th);
      no[i] = { x: x, y: y };
    }
    T.pos = no;
  }

  function seatHtml(s, si) {
    var T = M.T;
    var isMe = s.human;
    var show = isMe || s.revealed || (T.phase === 'over' && inHand(s)) || (T.phase === 'pay' && inHand(s));
    var cls = ['hm-seat'];
    if (isMe) cls.push('me');
    if (s.folded || s.out) cls.push('folded');
    if (s.out) cls.push('out');
    if (T.phase === 'betting' && T.turn === si) cls.push('active');
    if (T.winners.indexOf(si) >= 0 && (T.phase === 'over' || T.phase === 'pay')) cls.push('winner');
    if (!isMe && s.revealed && T.phase === 'over') cls.push('revealing');

    var pos = T.pos[si] || { x: 50, y: 50 };

    var hole = '';
    if (s.out || (!s.cards.length && !s.human)) {
      hole = '<span class="hm-hole hm-hole-empty"></span>';
    } else if (show) {
      hole = s.cards.map(function (c) {
        var hl = '';
        if (s.best && s.best.cards && (T.phase === 'pay' || T.phase === 'over' || s.revealed)) {
          var on = s.best.cards.some(function (k) { return k.r === c.r && k.s === c.s; });
          if (on && T.winners.indexOf(si) >= 0) hl = ' hm-hl';
        }
        return cardHtml(c, (M.T.fresh['h' + si] ? 'hm-deal' : '') + hl);
      }).join('');
    } else {
      hole = backHtml(M.T.fresh['h' + si] ? 'hm-deal' : '') + backHtml(M.T.fresh['h' + si] ? 'hm-deal hm-deal2' : '');
    }

    var tag = '';
    if (s.revealed && s.best) tag = '<span class="hm-tag' + (s.best.name.length > 8 ? ' hm-tag-long' : '') + '">' + esc(s.best.name) + '</span>';
    if (s.lastAct && !s.revealed && T.phase === 'betting' && !s.folded) {
      var actTxt = { check: '체크', call: '콜', raise: '레이즈', bet: '벳', allin: '올인' }[s.lastAct];
      if (actTxt) tag = '<span class="hm-act">' + actTxt + '</span>';
    }

    return '<div class="' + cls.join(' ') + '" style="left:' + pos.x.toFixed(2) + '%;top:' + pos.y.toFixed(2) + '%">' +
      '<span class="hm-dealer' + (T.button === si && T.phase !== 'idle' ? ' on' : '') + '">D</span>' +
      '<span class="hm-hole">' + hole + '</span>' +
      '<span class="hm-plate">' +
        '<b class="hm-av' + (isMe ? ' me' : '') + '">' + esc(seatName(s).slice(0, 1)) + '</b>' +
        '<span class="hm-meta"><b class="hm-nm">' + esc(seatName(s)) + '</b>' +
          '<i class="hm-ch">' + fmt(s.chips) + '</i></span>' +
      '</span>' +
      (s.bet > 0 ? '<span class="hm-bet">🪙 ' + fmt(s.bet) + '</span>' : '') +
      (s.win > 0 ? '<span class="hm-win">+' + fmt(s.win) + '</span>' : '') +
      tag +
      (T.sbSeat === si ? '<span class="hm-blind">SB</span>' : '') +
      (T.bbSeat === si ? '<span class="hm-blind hm-blind-bb">BB</span>' : '') +
    '</div>';
  }

  function renderTable() {
    var T = M.T;
    var root = M.root;
    if (!T || !root) return;
    var n = T.seats.length;
    layoutSeats(root);

    var me = T.seats[0];
    var need = toCallOf(me);
    var myTurnNow = myTurn();
    var eq = M.eq;
    var potTxt = fmt(T.pot);
    var callTxt = need > 0 ? '콜 ' + fmt(Math.min(need, me.chips)) : '체크';
    var raiseLabel = T.currentBet === 0 ? '벳' : '레이즈';
    var rangeMin = Math.min(minRaiseTo(), me.chips + me.bet);
    var rangeMax = Math.max(rangeMin, me.chips + me.bet);
    if (M.raiseTo < rangeMin || M.raiseTo > rangeMax) M.raiseTo = rangeMin;
    var amt = myTurnNow ? M.raiseTo : rangeMin;
    var quick = [
      ['min', '최소'], ['2x', '2배'], ['3x', '3배'], ['half', '½팟'], ['pot', '팟'], ['allin', '올인']
    ];

    var phaseTxt = T.think ? T.think : (T.phase === 'pay' ? '쇼다운 결과' : (T.phase === 'handover' ? '다음 핸드 준비 중…' : streetName()));
    if (T.phase === 'idle') phaseTxt = '딜링…';

    var myHandTxt = me.cards.length
      ? me.cards.map(cardTxt).join(' ')
      : '—';
    var myBest = null;
    if (me.cards.length && T.community.length >= 3 && !me.folded) {
      myBest = bestOf(me.cards.concat(T.community));
    }
    var eqPct = eq == null ? null : Math.round(eq * 100);

    var rankHtml = T.seats.slice(0).sort(function (a, b) { return b.chips - a.chips; }).map(function (s) {
      return '<li class="' + (s.human ? 'me' : '') + (s.folded ? ' folded' : '') + '">' +
        '<span class="hm-rk-nm">' + esc(seatName(s)) + '</span>' +
        '<b>' + fmt(s.chips) + '</b></li>';
    }).join('');

    var logHtml = T.log.slice(-7).reverse().map(function (l) {
      return '<li class="' + (l.t.charAt(0) === '—' ? 'sep' : '') + '">' + esc(l.t) + '</li>';
    }).join('');

    root.innerHTML =
      '<div class="hm hm-tv">' +
        '<div class="hm-bar">' +
          '<button class="hm-backbtn" type="button" data-act="leave">◀ 나가기</button>' +
          '<span class="hm-bt">' + T.cfg.emoji + ' ' + esc(T.cfg.name) + '</span>' +
          '<span class="hm-bi">핸드 <b>' + T.handNo + '</b>/' + T.cfg.hands + ' · 블라인드 ' + T.cfg.sb + '/' + T.cfg.bb + '</span>' +
          '<span class="hm-br">🏆 우승 +' + T.cfg.reward + '💎</span>' +
        '</div>' +
        '<div class="hm-main">' +
          '<div class="hm-left">' +
            '<div class="hm-stage">' +
              '<div class="hm-felt">' +
                '<div class="hm-felt-line"></div>' +
                '<div class="hm-mark"><span>♠</span><i>TEXAS HOLD\'EM</i></div>' +
                '<div class="hm-seats">' + T.seats.map(seatHtml).join('') + '</div>' +
                '<div class="hm-center">' +
                  '<div class="hm-pot">🪙 팟 <b>' + potTxt + '</b></div>' +
                  '<div class="hm-community">' +
                    [0, 1, 2, 3, 4].map(function (i) {
                      var c = T.community[i];
                      return c
                        ? cardHtml(c, 'hm-big' + (T.fresh['c' + i] ? ' hm-flip' : ''))
                        : '<span class="hm-card hm-slot hm-big"></span>';
                    }).join('') +
                  '</div>' +
                  '<div class="hm-phase">' + esc(phaseTxt) + '</div>' +
                '</div>' +
              '</div>' +
            '</div>' +
            '<div class="hm-controls">' +
              '<div class="hm-handline">' +
                '<span class="hm-myhand">내 패 <b>' + esc(myHandTxt) + '</b>' +
                  (myBest ? ' <i class="hm-hb">' + esc(myBest.name) + '</i>' : '') + '</span>' +
                (eqPct != null ? '<span class="hm-eq"><span class="hm-eqbar"><i style="width:' + eqPct + '%"></i></span>승률 <b>' + eqPct + '%</b></span>' : '') +
                '<span class="hm-hint">' + (myTurnNow
                  ? (need > 0 ? '팟 오즈 ' + Math.round(need / (T.pot + need) * 100) + '%' : '체크 가능')
                  : esc(T.think || '상대 차례를 기다리는 중이에요')) + '</span>' +
              '</div>' +
              '<div class="hm-quick">' + quick.map(function (q) {
                return '<button type="button" data-q="' + q[0] + '"' + (myTurnNow ? '' : ' disabled') + '>' + q[1] + '</button>';
              }).join('') + '</div>' +
              '<div class="hm-amt">' +
                '<button type="button" data-d="-100"' + (myTurnNow ? '' : ' disabled') + '>−100</button>' +
                '<button type="button" data-d="-20"' + (myTurnNow ? '' : ' disabled') + '>−20</button>' +
                '<input class="hm-range" id="hmRange" type="range" min="' + rangeMin + '" max="' + rangeMax + '" step="' + Math.max(1, Math.round(T.cfg.bb / 10)) + '" value="' + amt + '"' + (myTurnNow ? '' : ' disabled') + ' />' +
                '<output class="hm-out" id="hmAmt">' + fmt(amt) + '</output>' +
                '<button type="button" data-d="20"' + (myTurnNow ? '' : ' disabled') + '>+20</button>' +
                '<button type="button" data-d="100"' + (myTurnNow ? '' : ' disabled') + '>+100</button>' +
              '</div>' +
              '<div class="hm-btns">' +
                '<button class="hm-fold" type="button" data-act="fold"' + (myTurnNow ? '' : ' disabled') + '>폴드</button>' +
                '<button class="hm-call" type="button" data-act="call"' + (myTurnNow ? '' : ' disabled') + '>' + callTxt + '</button>' +
                '<button class="hm-raise" type="button" data-act="raise"' + (myTurnNow ? '' : ' disabled') + '>' +
                  (myTurnNow && amt >= me.chips + me.bet ? '올인' : raiseLabel) + ' <i>' + fmt(amt) + '</i></button>' +
              '</div>' +
            '</div>' +
          '</div>' +
          '<div class="hm-right">' +
            '<div class="hm-panel">' +
              '<div class="hm-ph">🃏 내 패 vs 족보</div>' +
              '<div class="hm-pbody">' +
                '<div class="hm-phand">' + (me.cards.length ? me.cards.map(function (c) { return cardHtml(c, 'hm-mini'); }).join('') : '<span class="hm-dim">딜링 대기</span>') + '</div>' +
                '<div class="hm-pname">' + (me.folded ? '폴드' : (myBest ? esc(myBest.name) : (me.cards.length ? '프리플랍' : '—'))) + '</div>' +
                '<div class="hm-peq">' + (eqPct != null ? '승률 <b>' + eqPct + '%</b>' : '<span class="hm-dim">—</span>') + '</div>' +
                '<button class="hm-rankbtn" type="button" data-act="ranks">♠ 족보표</button>' +
              '</div>' +
            '</div>' +
            '<div class="hm-panel">' +
              '<div class="hm-ph">🏆 칩 순위</div>' +
              '<ol class="hm-ranklist-mini">' + rankHtml + '</ol>' +
            '</div>' +
            '<div class="hm-panel hm-logpanel">' +
              '<div class="hm-ph">📝 진행</div>' +
              '<ul class="hm-log">' + logHtml + '</ul>' +
            '</div>' +
          '</div>' +
        '</div>' +
        (M.ranksOpen ? '<div class="hm-modal2" data-act="ranks-close"><div class="hm-modal2-in"><div class="hm-ph">♠ 족보표 (높은 순)</div>' +
          '<div class="hm-ranklist">' + rankList().map(function (r, i) {
            return '<div class="hm-rankrow"><span class="hm-rk">' + (i + 1) + '</span><b>' + r[0] + '</b><i>' + r[1] + '</i></div>';
          }).join('') + '</div><button class="hm-close2" type="button" data-act="ranks-close">닫기</button></div></div>' : '') +
      '</div>';

    T.fresh = {};
    T.animDeal = false;
    bindTable();
    if (myTurnNow) timer(computeEq, 30);
  }

  function bindTable() {
    var root = M.root;
    var T = M.T;
    if (!T) return;

    $$('[data-act]', root).forEach(function (el) {
      el.addEventListener('click', function (ev) {
        var a = el.getAttribute('data-act');
        if (a === 'leave') return leaveTable();
        if (a === 'ranks') { M.ranksOpen = true; renderTable(); return; }
        if (a === 'ranks-close') { M.ranksOpen = false; renderTable(); return; }
        if (!myTurn()) return;
        if (a === 'fold') { doHuman('fold'); return; }
        if (a === 'call') { doHuman('call'); return; }
        if (a === 'raise') { doHuman('raise', M.raiseTo); return; }
      });
    });

    $$('[data-q]', root).forEach(function (el) {
      el.addEventListener('click', function () {
        if (!myTurn()) return;
        var me = T.seats[0];
        var q = el.getAttribute('data-q');
        var to = M.raiseTo;
        var bb = T.cfg.bb;
        var potAfter = T.pot + toCallOf(me);
        if (q === 'min') to = minRaiseTo();
        else if (q === '2x') to = Math.max(T.currentBet * 2, minRaiseTo());
        else if (q === '3x') to = Math.max(T.currentBet * 3, minRaiseTo());
        else if (q === 'half') to = Math.round((T.currentBet + potAfter * 0.5) / bb) * bb;
        else if (q === 'pot') to = Math.round((T.currentBet + potAfter) / bb) * bb;
        else if (q === 'allin') to = me.chips + me.bet;
        M.raiseTo = Math.max(Math.min(to, me.chips + me.bet), Math.min(minRaiseTo(), me.chips + me.bet));
        sfx(function () { window.Sound.ui('tap'); });
        renderTable();
      });
    });

    $$('[data-d]', root).forEach(function (el) {
      el.addEventListener('click', function () {
        if (!myTurn()) return;
        var me = T.seats[0];
        var d = Number(el.getAttribute('data-d')) || 0;
        var stepAmt = Math.max(1, Math.abs(d));
        var to = M.raiseTo + Math.sign(d) * stepAmt;
        M.raiseTo = Math.max(Math.min(to, me.chips + me.bet), Math.min(minRaiseTo(), me.chips + me.bet));
        renderTable();
      });
    });

    var rng = $('#hmRange', root);
    if (rng) {
      rng.addEventListener('input', function () {
        M.raiseTo = Number(rng.value) || 0;
        var out = $('#hmAmt', root);
        if (out) out.textContent = fmt(M.raiseTo);
        var rb = $('.hm-raise i', root);
        if (rb) rb.textContent = fmt(M.raiseTo);
        var me2 = T.seats[0];
        var lab = $('.hm-raise', root);
        if (lab && myTurn()) {
          var isAllin = M.raiseTo >= me2.chips + me2.bet;
          lab.childNodes[0].nodeValue = (isAllin ? '올인 ' : (T.currentBet === 0 ? '벳 ' : '레이즈 '));
        }
      });
    }
  }

  function doHuman(kind, to) {
    var T = M.T;
    if (!T || !myTurn()) return;
    var me = T.seats[0];
    if (kind === 'fold') actFold(me);
    else if (kind === 'call') actCheckCall(me);
    else actRaise(me, to);
    paint();
    step();
  }

  /* 좌석 · 중앙만 다시 그린다 (컨트롤 입력 상태 유지) */
  function paint() {
    var T = M.T;
    if (!T || M.view !== 'table') return;
    renderTable();
  }

  function renderResult() {
    var T = M.T;
    if (!M.root) return;
    var r = T && T.result;
    if (!r) { renderLobby(); return; }
    var ranked = r.ranked || [];
    M.root.innerHTML =
      '<div class="hm hm-result">' +
        '<div class="hm-res-hero ' + (r.won ? 'win' : 'lose') + '">' +
          '<div class="hm-res-emoji">' + (r.won ? '🏆' : '💀') + '</div>' +
          '<h3>' + (r.won ? '테이블 우승!' : (r.reason === 'bust' ? '탈락했어요' : '아쉽게 ' + r.place + '위')) + '</h3>' +
          '<p class="hm-res-sub">' + T.cfg.emoji + ' ' + esc(T.cfg.name) + ' · ' + r.hands + '핸드 · 최종 <b>' + fmt(r.chips) + '</b>칩</p>' +
          (r.reward > 0
            ? '<div class="hm-res-reward">💎 +' + fmt(r.reward) + ' 보석 획득!</div>'
            : '<div class="hm-res-noreward">' + (r.won ? '이미 이 테이블의 우승 보상을 받았어요' : '우승하면 💎 보석을 받아요') + '</div>') +
          '<div class="hm-res-delta">시작 ' + fmt(r.start) + '칩 → ' + fmt(r.chips) + '칩 (' + (r.chips - r.start >= 0 ? '+' : '') + fmt(r.chips - r.start) + ')</div>' +
        '</div>' +
        '<ol class="hm-res-rank">' + ranked.map(function (s) {
          return '<li class="' + (s.human ? 'me' : '') + '">' +
            '<span class="hm-rp">' + (s.place === 1 ? '🥇' : s.place === 2 ? '🥈' : s.place === 3 ? '🥉' : s.place) + '</span>' +
            '<span class="hm-rn">' + esc(seatName(s)) + (s.human ? ' <i>(나)</i>' : '') + '</span>' +
            '<b class="hm-rc">' + fmt(s.chips) + '</b></li>';
        }).join('') + '</ol>' +
        '<div class="hm-res-btns">' +
          '<button class="hm-again" type="button" data-act="again">🔁 다시 도전 (무료)</button>' +
          '<button class="hm-lobby-btn" type="button" data-act="lobby">🏠 테이블 목록</button>' +
        '</div>' +
      '</div>';

    $$('[data-act]', M.root).forEach(function (el) {
      el.addEventListener('click', function () {
        var a = el.getAttribute('data-act');
        if (a === 'again' && T.cfg) return startMatch(T.cfg);
        if (a === 'lobby') return goLobby();
      });
    });
  }

  function goLobby() {
    clearTimers();
    M.view = 'lobby';
    M.T = null;
    M.eq = null;
    M.posSig = '';
    render();
  }

  function leaveTable() {
    var T = M.T;
    if (T && !T.matchOver && T.handNo > 0 && T.phase !== 'over') {
      /* 진행 중 나가기는 확인 없이 목록으로 (칩·보상은 사라짐) */
    }
    goLobby();
  }

  /* ══════════════════ 공개 API ══════════════════ */
  function mount(container, bridge) {
    B = bridge || window.GachaEarnBridge || null;
    M.root = container || null;
    M.view = 'lobby';
    M.T = null;
    M.eq = null;
    M.posSig = '';
    M.ranksOpen = false;
    clearTimers();
    render();
  }
  function teardown() {
    clearTimers();
    M.root = null;
    M.T = null;
    M.view = 'lobby';
    M.eq = null;
  }

  window.GachaHoldem = {
    mount: mount,
    teardown: teardown,
    isActive: function () { return !!M.root; },
    /* 검증용 — 규칙 엔진 단위 테스트 · 상태 열람 */
    debug: function () {
      return {
        view: M.view,
        handNo: M.T ? M.T.handNo : 0,
        street: M.T ? M.T.street : '',
        pot: M.T ? M.T.pot : 0,
        phase: M.T ? M.T.phase : '',
        seats: M.T ? M.T.seats.map(function (s) {
          return { n: seatName(s), chips: s.chips, bet: s.bet, folded: s.folded, cards: s.cards.map(cardTxt) };
        }) : []
      };
    },
    _engine: {
      newDeck: newDeck, eval7: eval7, bestOf: bestOf, cmp: cmp,
      handName: handName, equityOf: equityOf, cardTxt: cardTxt,
      /* 헤드리스 검증용 (게임 규칙 시뮬레이션) */
      _sim: {
        startMatch: startMatch,
        startHand: startHand,
        actFold: actFold, actCheckCall: actCheckCall, actRaise: actRaise,
        step: step, buildPots: buildPots, T: function () { return M.T; },
        minRaiseTo: minRaiseTo, toCallOf: toCallOf, goLobby: goLobby,
        endMatch: endMatch, showdown: showdown
      },
      parse: function (str) {
        /* 'A♠' · 'AS' · '10h' 어느 표기도 허용 */
        return String(str).trim().split(/\s+/).map(function (t) {
          var up = t.toUpperCase();
          var sch = up.replace(/[^SHDC♠♥♦♣]/g, '').slice(0, 1);
          var rr = up.replace(/[SHDC♠♥♦♣]/g, '');
          var sIdx = sch ? '♠♥♦♣'.indexOf(sch) : -1;
          if (sIdx < 0 && sch) sIdx = 'SHDC'.indexOf(sch);
          var rv = rr === 'A' ? 14 : rr === 'K' ? 13 : rr === 'Q' ? 12 : rr === 'J' ? 11 : rr === 'T' ? 10 : Number(rr);
          return { r: rv, s: sIdx };
        });
      }
    }
  };
})();
