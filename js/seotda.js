/* =============================================================================
 *  js/seotda.js  ·  🎴 섯다 — 💰 돈 벌기 모달 전용 미니게임 (AI · 온라인)
 * -----------------------------------------------------------------------------
 *  · 화투 1~10월 20장(광 1·3·8 · 열끗 · 띠) · 2장 패방
 *  · 족보: 38광땡 / 18·13광땡 / 장땡~1땡 / 알리·독사·구삥·장삥·장사·세륙 /
 *          갑오~1끗·망통 + 특수패 땡잡이(3+7) · 암행어사(4+7) ·
 *          구사(4+9) · 멍텅구리 구사(4열+9열)
 *  · 진행: 2장 배분 → 공개할 1장 선택 → 베팅 1회(체크·콜·삥·따당·하프·다이)
 *          → 순차 쇼다운(구사 성공 시 판돈 이월 재경기)
 *  · 🤖 AI 2~4인 대결 — 한 판 승리 +40 / +70 / +120 <i class="jade" aria-hidden="true"></i>
 *  · 🌐 온라인 대결 — /gacha/seotdaRooms/{code} 방 · 방장 권위 릴레이
 *    6자리 방 코드 입장 + 📍 반경 5km 주변 공개 방 목록
 *  · 입금·출금·상점 없음 — 순수하게 게임만
 *
 *  의존: window.GachaFB (js/fb.js), GachaEarnBridge (js/app.js 가 주입), Sound
 * ========================================================================== */
(function () {
  'use strict';

  var FB = window.GachaFB || null;
  var ROOT = '/seotdaRooms';                 // /gacha/seotdaRooms/{code}

  var ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  function rndCode(n) {
    var s = '';
    for (var i = 0; i < (n || 6); i++) s += ALPHA.charAt(Math.floor(Math.random() * ALPHA.length));
    return s;
  }
  function newPid() { return 'p' + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-3); }
  function msgKey() { return ('0000000000000' + Date.now()).slice(-13) + '-' + Math.random().toString(36).slice(2, 6); }

  var B = null;                              // EarnBridge (app.js)
  var M = {
    root: null, view: 'lobby', G: null, net: null,
    timers: [], turnTimer: null, aiTimer: null,
    onlineNick: '', ranksOpen: false, awarded: {}, result: null, skinOpen: false,
    tableSig: ''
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
  function num(n) { var v = Number(n); return isFinite(v) ? v : 0; }
  function $(sel, root) { return (root || M.root || document).querySelector(sel); }
  function $$(sel, root) {
    return Array.prototype.slice.call((root || M.root || document).querySelectorAll(sel));
  }
  function rnd(n) { return Math.floor(Math.random() * n); }
  function shuffle(a) {
    var b = a.slice();
    for (var i = b.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = b[i]; b[i] = b[j]; b[j] = t;
    }
    return b;
  }
  function toast(m, k) { if (B && B.toast) B.toast(m, k); }
  function gems() { return (B && B.gems) ? B.gems() : 0; }
  function uid() { return (B && B.uid) ? B.uid() : ''; }
  function nick() { return (B && B.nick) ? B.nick() : '플레이어'; }
  function sfx(fn) { try { if (window.Sound && typeof fn === 'function') fn(); } catch (e) {} }
  function ui(k) { sfx(function () { window.Sound.ui(k || 'tap'); }); }

  /* ── 🎨 내 뽑기 카드 스킨 (섯다 전용 저장 키: seotdaBgCardId) ── */
  function mySkinId() {
    try { return (B && B.sdBgId) ? (B.sdBgId() || '') : ''; } catch (e) { return ''; }
  }
  function skinCard(id) {
    if (!id) return null;
    try { return (B && B.sdBgCard) ? B.sdBgCard(id) : null; } catch (e) { return null; }
  }
  function skinList() {
    try { return (B && B.sdBgCards) ? (B.sdBgCards() || []) : []; } catch (e) { return []; }
  }
  function skinCss(id) {
    var c = skinCard(id);
    if (!c || !c.src || c.video) return '';
    return ' background-image:url(' + JSON.stringify(c.src).replace(/^"|"$/g, '') + ');';
  }
  function aiSkinFor(list, used) {
    if (!list || !list.length) return '';
    var cand = list.filter(function (c) { return c.src && !used[c.id]; });
    if (!cand.length) cand = list.filter(function (c) { return c.src; });
    if (!cand.length) return '';
    var pickId = cand[rnd(cand.length)].id;
    used[pickId] = 1;
    return pickId;
  }

  function timer(fn, ms) {
    var id = setTimeout(function () {
      var i = M.timers.indexOf(id);
      if (i >= 0) M.timers.splice(i, 1);
      try { fn(); } catch (e) { console.warn('[seotda]', e); }
    }, ms);
    M.timers.push(id);
    return id;
  }
  function clearTimers() {
    M.timers.forEach(function (id) { clearTimeout(id); });
    M.timers = [];
    clearTurnTimer();
    if (M.aiTimer) { clearTimeout(M.aiTimer); M.aiTimer = null; }
  }
  function clearTurnTimer() {
    if (M.turnTimer) { clearTimeout(M.turnTimer); M.turnTimer = null; }
  }

  /* ── Firebase REST (폴링이 밀리지 않도록 9초 타임아웃) ───────────── */
  function fbUrl(path, query) { return FB.BASE + path + '.json' + (query || ''); }
  function reqT(method, path, val, ms, query) {
    var ctl = null;
    try { ctl = new AbortController(); } catch (e) { ctl = null; }
    var opt = { method: method, cache: 'no-store' };
    if (ctl) opt.signal = ctl.signal;
    if (val !== undefined) {
      opt.headers = { 'Content-Type': 'application/json' };
      opt.body = JSON.stringify(val);
    }
    var t = setTimeout(function () { if (ctl) { try { ctl.abort(); } catch (e) {} } }, ms || 9000);
    return fetch(fbUrl(path, query), opt).then(function (r) {
      clearTimeout(t);
      if (!r.ok) throw new Error('firebase ' + r.status);
      return r.text().then(function (x) { return x ? JSON.parse(x) : null; });
    }, function (err) {
      clearTimeout(t);
      throw err || new Error('network');
    });
  }
  function fbGetRaw(path, query) { return reqT('GET', path, undefined, 9000, query); }
  function fbGet(path) { return reqT('GET', path); }
  function fbPut(path, val) { return reqT('PUT', path, val); }
  function fbPatch(path, val) { return reqT('PATCH', path, val); }
  function fbDel(path) { return reqT('DELETE', path); }
  function fbDelBeacon(path) {
    try { fetch(fbUrl(path), { method: 'DELETE', keepalive: true }).catch(function () {}); } catch (e) {}
  }

  /* ══════════════════ 화투패 (1~10월 20장) ══════════════════ */
  var MONTHS = [
    { m: 1, name: '송학', c1: '#ff6b81', c2: '#8c1026', gwang: true },
    { m: 2, name: '매조', c1: '#ff8ed4', c2: '#7c0b54' },
    { m: 3, name: '벚꽃', c1: '#c08cff', c2: '#3d0f8f', gwang: true },
    { m: 4, name: '흑싸리', c1: '#8b9bff', c2: '#232a7a' },
    { m: 5, name: '난초', c1: '#5fc9ff', c2: '#064e78' },
    { m: 6, name: '모란', c1: '#4de3c0', c2: '#04564a' },
    { m: 7, name: '홍싸리', c1: '#8ff08a', c2: '#0f5c25' },
    { m: 8, name: '공산명월', c1: '#ffd76b', c2: '#8a5c00', gwang: true },
    { m: 9, name: '국화', c1: '#ffb15e', c2: '#8f3706' },
    { m: 10, name: '단풍', c1: '#ff7a52', c2: '#7a1509' }
  ];
  function monthOf(m) { return MONTHS[Math.max(1, Math.min(10, m)) - 1]; }

  function makeDeck() {
    var deck = [];
    MONTHS.forEach(function (md) {
      deck.push({ id: md.m + 'H', month: md.m, type: md.gwang ? 'gwang' : 'yeol' });
      deck.push({ id: md.m + 'T', month: md.m, type: 'tti' });
    });
    return deck;
  }
  function isPic(c) { return !!c && c.type !== 'tti'; }

  /** 앞면 — 월별 그라데이션 + 월 숫자 + 광(1·3·8)·띠 표시 (skinId 가 있으면 배경 사진 + 고대비 오버레이) */
  function faceHtml(c, cls, skinId) {
    if (!c) return '<span class="sd-card empty' + (cls ? ' ' + cls : '') + '"></span>';
    var md = monthOf(c.month);
    var g = c.type === 'gwang';
    var sk = skinCss(skinId);
    return '<span class="sd-card face m' + c.month + (g ? ' is-gwang' : '') + (c.type === 'tti' ? ' is-tti' : '') + (sk ? ' has-skin' : '') + (cls ? ' ' + cls : '') + '"' +
      ' style="--c1:' + md.c1 + ';--c2:' + md.c2 + (sk ? ';' + sk : '') + '">' +
      '<i class="sd-sheen"></i>' +
      '<b class="sd-num">' + c.month + '</b>' +
      '<em class="sd-mname">' + md.name + '</em>' +
      (g ? '<s class="sd-g">光</s>' : '') +
      (c.type === 'tti' ? '<u class="sd-t">띠</u>' : '') +
      '</span>';
  }
  function backHtml(cls, skinId) {
    var sk = skinCss(skinId);
    return '<span class="sd-card back' + (sk ? ' has-skin' : '') + (cls ? ' ' + cls : '') + '"' +
      (sk ? ' style="' + sk + '"' : '') + '><i>섯</i><b>セ</b></span>';
  }
  function miniHtml(c) {
    var md = monthOf(c.month);
    return '<span class="sd-mini m' + c.month + (c.type === 'gwang' ? ' is-gwang' : '') + '"' +
      ' style="--c1:' + md.c1 + ';--c2:' + md.c2 + '"><b>' + c.month + '</b>' +
      (c.type === 'gwang' ? '<s>光</s>' : (c.type === 'tti' ? '<u>띠</u>' : '')) + '</span>';
  }

  /* ══════════════════ 족보 판정 ══════════════════ */
  /* 값(Value) — 큰 수가 강한 패. 특수패는 기본값을 낮게 두고
     쇼다운에서 조건(광땡·땡 존재)이 맞을 때만 값을 올립니다. */
  var V = {
    GWANG38: 2000, GWANG18: 1905, GWANG13: 1900,
    TTAENG10: 1800,
    ALRI: 1660, DOKSA: 1655, GUBING: 1650, JANGBING: 1645, JANGSA: 1640, SERYUK: 1635,
    AMHAENG_WIN: 1920, TTAENGJABI_WIN: 1795
  };
  function ttaengVal(m) { return m === 10 ? V.TTAENG10 : 1700 + m * 10; }
  function kkutVal(k) { return 1500 + k * 10; }     // 0끗(망통)=1500 … 9끗(갑오)=1590

  function hand(kind, name, sub, value, extra) {
    var h = { kind: kind, name: name, sub: sub, value: value, baseValue: value, flag: null, month: 0, gusaType: null, note: '' };
    if (extra) { for (var k in extra) if (Object.prototype.hasOwnProperty.call(extra, k)) h[k] = extra[k]; }
    return h;
  }

  /** 두 장의 족보 — 1~10월 · 20장 기준 */
  function evalPair(a, b) {
    if (!a || !b) return null;
    var m1 = a.month, m2 = b.month;
    var lo = Math.min(m1, m2), hi = Math.max(m1, m2);
    var bothPic = isPic(a) && isPic(b);

    if (m1 === m2) {
      return hand('ttaeng', m1 === 10 ? '장땡' : m1 + '땡',
        m1 === 10 ? '10월 두 장' : m1 + '월 두 장', ttaengVal(m1), { month: m1 });
    }
    if (bothPic) {
      if (lo === 3 && hi === 8) return hand('gwangttaeng', '38광땡', '3광 + 8광', V.GWANG38);
      if (lo === 1 && hi === 8) return hand('gwangttaeng', '18광땡', '1광 + 8광', V.GWANG18);
      if (lo === 1 && hi === 3) return hand('gwangttaeng', '13광땡', '1광 + 3광', V.GWANG13);
    }
    /* 특수패 — 카드 종류가 아니라 '월(숫자)'로 판정 */
    if (lo === 3 && hi === 7) {
      return hand('ttaengjabi', '땡잡이', '3월 + 7월 · 상대 1~9땡을 잡음', 1500, { flag: 'ttaengjabi' });
    }
    if (lo === 4 && hi === 7) {
      return hand('amhaeng', '암행어사', '4월 + 7월 · 상대 13·18광땡을 잡음', 1505, { flag: 'amhaeng' });
    }
    if (lo === 4 && hi === 9) {
      var kk = (m1 + m2) % 10;
      return hand('gusa', bothPic ? '멍텅구리 구사' : '구사',
        bothPic ? '4열 + 9열 · 판 뒤집기(9땡 이하)' : '4월 + 9월 · 판 뒤집기(알리 이하)',
        kkutVal(kk), { flag: 'gusa', gusaType: bothPic ? 'meong' : 'normal' });
    }
    if (lo === 1 && hi === 2) return hand('special', '알리', '1월 + 2월', V.ALRI);
    if (lo === 1 && hi === 4) return hand('special', '독사', '1월 + 4월', V.DOKSA);
    if (lo === 1 && hi === 9) return hand('special', '구삥', '1월 + 9월', V.GUBING);
    if (lo === 1 && hi === 10) return hand('special', '장삥', '1월 + 10월', V.JANGBING);
    if (lo === 4 && hi === 10) return hand('special', '장사', '4월 + 10월', V.JANGSA);
    if (lo === 4 && hi === 6) return hand('special', '세륙', '4월 + 6월', V.SERYUK);

    var k = (m1 + m2) % 10;
    var pairTxt = lo + '+' + hi;
    if (k === 0) return hand('kkut', '망통', pairTxt + ' = 0끗', kkutVal(0));
    if (k === 9) return hand('kkut', '갑오', pairTxt + ' = 9끗', kkutVal(9));
    return hand('kkut', k + '끗', pairTxt + ' = ' + k + '끗', kkutVal(k));
  }

  /** 족보 사다리 (족보표 표시용) */
  var LADDER = (function () {
    var L = [];
    L.push({ n: '38광땡', d: '3광 + 8광 · 최강' });
    L.push({ n: '18광땡', d: '1광 + 8광' });
    L.push({ n: '13광땡', d: '1광 + 3광' });
    L.push({ n: '장땡', d: '10월 두 장' });
    for (var m = 9; m >= 1; m--) L.push({ n: m + '땡', d: m + '월 두 장' });
    L.push({ n: '알리', d: '1 + 2' });
    L.push({ n: '독사', d: '1 + 4' });
    L.push({ n: '구삥', d: '1 + 9' });
    L.push({ n: '장삥', d: '1 + 10' });
    L.push({ n: '장사', d: '4 + 10' });
    L.push({ n: '세륙', d: '4 + 6' });
    L.push({ n: '갑오', d: '9끗' });
    for (var k = 8; k >= 1; k--) L.push({ n: k + '끗', d: '두 장 합의 끝수' });
    L.push({ n: '망통', d: '0끗' });
    return L;
  })();

  /** AI 판단용 세기(0~1) */
  function strengthOf(h) {
    if (!h) return 0;
    var v = h.baseValue;
    if (v >= 2000) return 1;
    if (v >= 1900) return 0.95;
    if (h.flag === 'amhaeng') return 0.52;
    if (h.flag === 'ttaengjabi') return 0.42;
    if (h.flag === 'gusa') return 0.2;
    if (v >= 1800) return 0.9;
    if (v >= 1710) return 0.62 + ((v - 1710) / 80) * 0.26;
    if (v >= 1635) return 0.5 + ((v - 1635) / 25) * 0.08;
    if (v >= 1500) return 0.12 + ((v - 1500) / 90) * 0.36;
    return 0.1;
  }

  /* ══════════════════ 게임 상태 ══════════════════ */
  var ANTE = 50;            // 선(기본 판돈) — 참가자 전원이 처음에 냅니다
  var STACK = 1000;         // 테이블 시작 칩
  var BASE = 50;            // 기준액 (삥·따당의 기준)
  var MAX_RAISE = 3;        // 한 판에서 한 사람이 올릴 수 있는 횟수
  var REWARD = { 2: 40, 3: 70, 4: 120 };
  function rewardFor(n) { return REWARD[n] || REWARD[2]; }
  var AI_NAMES = ['영준', '준영', '보준', '게이시온', '명시후(씹덕)', '승민'];

  function newGame(names, opts) {
    opts = opts || {};
    var used = {};
    var players = names.map(function (nm, i) {
      var base = String(nm && nm.name ? nm.name : nm || ('플레이어' + (i + 1))).slice(0, 10);
      if (i > 0) {                       // AI 이름 중복 방지
        var c = 1, nm2 = base;
        while (used[nm2]) { nm2 = base + (++c); }
        base = nm2;
      }
      used[base] = 1;
      return {
        idx: i,
        name: i === 0 ? nick() : base,
        id: nm && nm.id ? nm.id : '',
        skin: (nm && typeof nm === 'object' && nm.skin) ? String(nm.skin).slice(0, 120) : '',
        human: !!nm && nm.human !== undefined ? !!nm.human : i === 0,
        chips: STACK, cards: [], pick: -1, flipped: false, showAll: false,
        bet: 0, total: 0, folded: false, allIn: false, out: false,
        acted: false, raises: 0, hand: null, act: '', note: '', win: 0,
        aggr: 0.35 + Math.random() * 0.4,
        bluff: 0.05 + Math.random() * 0.2
      };
    });
    return {
      gid: opts.gid || Date.now(), online: !!opts.online, code: opts.code || '',
      players: players, phase: 'idle', pot: 0, base: BASE, currentBet: 0,
      turn: -1, startIdx: 0, handNo: 0, redealCount: 0, losers: 0,
      winners: [], log: [], seq: 0, turnUntil: 0, revealUntil: 0,
      myWins: 0, myLosses: 0, earned: 0, shout: '', potWon: 0,
      result: null, over: false, rounds: 0
    };
  }

  function gLog(G, txt) {
    if (!G) return;
    G.log.push({ t: Date.now(), s: String(txt).slice(0, 120) });
    if (G.log.length > 40) G.log = G.log.slice(-40);
  }
  function lastLog(G, n) {
    if (!G || !G.log) return [];
    return G.log.slice(-(n || 3));
  }

  function liveCount(G) {
    return G.players.filter(function (p) { return !p.folded && !p.out; }).length;
  }
  function canActNow(p) { return p && !p.folded && !p.out && !p.allIn && p.chips > 0; }
  function needOf(p) { return Math.max(0, (M.G ? M.G.currentBet : 0) - p.bet); }

  /* 다음에 행동할 자리 — from 다음부터 한 바퀴 (없으면 -1) */
  function nextActive(from) {
    var G = M.G;
    if (!G) return -1;
    var n = G.players.length;
    for (var k = 1; k <= n; k++) {
      var i = ((from + k) % n + n) % n;
      if (canActNow(G.players[i]) && !G.players[i].acted) return i;
    }
    for (var j = 1; j <= n; j++) {
      var q = ((from + j) % n + n) % n;
      if (canActNow(G.players[q])) return q;
    }
    return -1;
  }

  /* ── 칩 지불 ───────────────────────────────────────── */
  /* 선(판돈) — 베팅 누적액에는 넣지 않고 판돈만 키웁니다 */
  function payAnte(p, amt) {
    var G = M.G;
    var a = Math.max(0, Math.min(Math.round(num(amt)), p.chips));
    p.chips -= a;
    p.total += a;
    G.pot += a;
    if (p.chips <= 0) { p.chips = 0; p.allIn = true; }
    return a;
  }
  function pay(p, amt) {
    var G = M.G;
    var a = Math.max(0, Math.min(Math.round(num(amt)), p.chips));
    p.chips -= a;
    p.bet += a;
    p.total += a;
    G.pot += a;
    if (p.chips <= 0) { p.chips = 0; p.allIn = true; }
    return a;
  }

  /* ── 판 시작 ───────────────────────────────────────── */
  function startHand() {
    var G = M.G;
    if (!G) return;
    clearTimers();
    G.handNo++;
    G.redealCount = 0;
    G.phase = 'reveal';
    G.pot = 0; G.potWon = 0; G.currentBet = 0; G.winners = []; G.result = null;
    G.turn = -1; G.shout = ''; G.turnUntil = 0;
    G.startIdx = (G.handNo - 1) % G.players.length;
    var deck = shuffle(makeDeck());

    G.players.forEach(function (p) {
      p.cards = []; p.pick = -1; p.flipped = false; p.showAll = false;
      p.bet = 0; p.total = 0; p.folded = false; p.allIn = false;
      p.acted = false; p.raises = 0; p.hand = null; p.act = ''; p.note = ''; p.win = 0;
      if (p.chips < ANTE) {
        if (p.human) { p.out = true; return; }
        p.chips = STACK;                        // AI 는 조용히 칩 충전
        gLog(G, '🪙 ' + p.name + ' 칩 충전 ' + fmt(STACK));
      }
      p.out = false;
    });

    gLog(G, '🀄 ' + G.handNo + '번째 판 · 선 ' + fmt(ANTE) + '칩');
    G.players.forEach(function (p) { if (!p.out) payAnte(p, ANTE); });

    var order = [];
    for (var i = 0; i < G.players.length; i++) order.push((G.startIdx + i) % G.players.length);
    order.forEach(function (pi) {
      var p = G.players[pi];
      if (p.out) return;
      p.cards = [deck.pop(), deck.pop()];
      p.hand = evalPair(p.cards[0], p.cards[1]);
    });

    sfx(function () { window.Sound.uno.draw(); });
    if (M.view !== 'table') M.view = 'table';
    G.revealUntil = Date.now() + (G.online ? 14000 : 12000);
    paint();
    scheduleAiPicks();
    armRevealTimer();
  }

  /* ── 공개할 카드 선택 ──────────────────────────────── */
  function pickReveal(pi, idx) {
    var G = M.G;
    if (!G || G.phase !== 'reveal') return false;
    var p = G.players[pi];
    if (!p || p.out || p.pick >= 0) return false;
    if (idx !== 0 && idx !== 1) return false;
    p.pick = idx;
    ui('tap');
    maybeFlip();
    return true;
  }

  function scheduleAiPicks() {
    var G = M.G;
    if (!G) return;
    G.players.forEach(function (p) {
      if (p.out || p.human || p.pick >= 0) return;
      timer(function () {
        var GG = M.G;
        if (!GG || GG !== G || GG.phase !== 'reveal') return;
        if (GG.players[p.idx].pick >= 0) return;
        pickReveal(p.idx, aiPickReveal(GG.players[p.idx]));
      }, 420 + rnd(650));
    });
  }

  function aiPickReveal(p) {
    var h = evalPair(p.cards[0], p.cards[1]);
    var strong = !!(h && h.value >= 1710);
    var a = p.cards[0].month, b = p.cards[1].month;
    if (strong) return a <= b ? 0 : 1;               // 센 패는 낮은 월을 내보여 정보를 숨김
    if (Math.random() < 0.32) return a >= b ? 0 : 1; // 약한 패로 허세
    return Math.random() < 0.5 ? 0 : 1;
  }

  function armRevealTimer() {
    var G = M.G;
    if (!G) return;
    var wait = Math.max(600, (G.revealUntil || 0) - Date.now()) + 120;
    timer(function () {
      var GG = M.G;
      if (!GG || GG !== G || GG.phase !== 'reveal') return;
      GG.players.forEach(function (p) {
        if (p.out || p.pick >= 0) return;
        p.pick = 0;
        p.act = '자동 공개';
      });
      maybeFlip();
    }, wait);
  }

  function maybeFlip() {
    var G = M.G;
    if (!G || G.phase !== 'reveal') return;
    var waiting = G.players.filter(function (p) { return !p.out && p.pick < 0; });
    if (waiting.length) return;              // 상대의 선택은 공개 전까지 화면에 변화가 없음(재렌더 생략)

    G.players.forEach(function (p) {
      if (p.out) return;
      p.flipped = true;
      p.hand = evalPair(p.cards[0], p.cards[1]);
      if (p.act === '' ) p.act = '';
    });
    sfx(function () { window.Sound.uno.play(null); });

    var me = G.players[0];
    if (me && !me.out && me.hand && me.hand.value >= 1710) {
      G.shout = me.hand.name;
      sfx(function () { window.Sound.uno.shout(); });
      timer(function () { if (!M.G || M.G !== G) return; if (M.G.shout) { M.G.shout = ''; paint(); } }, 1800);
    }

    G.phase = 'bet';
    G.currentBet = 0;
    gLog(G, '👀 공개 완료 · 베팅 시작');
    G.turn = nextActive(G.startIdx - 1);
    paint();
    beginTurn();
  }

  /* ── 베팅 가능 여부 / 금액 ─────────────────────────── */
  function raiseTarget(kind, p) {
    var G = M.G;
    var t = 0;
    if (kind === 'bing') t = G.currentBet > 0 ? G.currentBet + G.base : G.base;
    else if (kind === 'ddadang') t = G.currentBet > 0 ? G.currentBet * 2 : G.base * 2;
    else if (kind === 'half') t = G.currentBet + Math.max(G.base, Math.floor(G.pot / 2));
    return Math.min(t, p.bet + p.chips);
  }
  function canBet(pi, kind) {
    var G = M.G;
    if (!G || G.phase !== 'bet' || G.turn !== pi) return false;
    var p = G.players[pi];
    if (!canActNow(p)) return false;
    var need = needOf(p);
    if (kind === 'check') return need <= 0;
    if (kind === 'call') return need > 0;
    if (kind === 'die') return true;
    if ((p.raises || 0) >= MAX_RAISE) return false;
    return raiseTarget(kind, p) > G.currentBet;
  }

  function doBet(pi, kind) {
    var G = M.G;
    if (!G || G.phase !== 'bet' || G.turn !== pi) return false;
    var p = G.players[pi];
    if (!canBet(pi, kind)) return false;
    var need = needOf(p);
    var G2 = G;

    if (kind === 'die') {
      p.folded = true; p.acted = true; p.act = '다이';
      gLog(G, '✋ ' + p.name + ' 다이');
      ui('tap');
    } else if (kind === 'check' || (kind === 'call' && need <= 0)) {
      p.acted = true; p.act = '체크';
      gLog(G, '· ' + p.name + ' 체크');
      ui('tap');
    } else if (kind === 'call') {
      var paid = pay(p, need);
      p.acted = true; p.act = '콜';
      gLog(G, '· ' + p.name + ' 콜 ' + fmt(paid));
      ui('tap');
    } else {
      var target = raiseTarget(kind, p);
      var payAmt = target - p.bet;
      pay(p, payAmt);
      if (p.bet > G.currentBet) G.currentBet = p.bet;
      p.raises = (p.raises || 0) + 1;
      p.acted = true;
      p.act = kind === 'bing' ? '삥' : (kind === 'ddadang' ? '따당' : '하프');
      G.players.forEach(function (o) { if (o !== p && canActNow(o)) o.acted = false; });
      gLog(G, '🔥 ' + p.name + ' ' + p.act + ' → ' + fmt(p.bet) + ' (판돈 ' + fmt(G.pot) + ')');
      sfx(function () { window.Sound.uno.play(null); });
    }

    /* 승부 종료 조건 */
    if (liveCount(G) <= 1) {
      var only = G.players.filter(function (q) { return !q.folded && !q.out; })[0];
      return endHandUncontested(only);
    }
    if (roundDone()) return showdown();
    G.turn = nextActive(pi);
    if (G.turn < 0) return showdown();
    paint();
    beginTurn();
    return true;
  }

  function roundDone() {
    var G = M.G;
    var acting = G.players.filter(function (p) { return canActNow(p); });
    if (acting.length <= 1) return true;
    return acting.every(function (p) { return p.acted && p.bet >= G.currentBet; });
  }

  function beginTurn() {
    var G = M.G;
    if (!G || G.phase !== 'bet') return;
    clearTurnTimer();
    if (M.aiTimer) { clearTimeout(M.aiTimer); M.aiTimer = null; }
    if (G.turn < 0) return;
    var p = G.players[G.turn];
    if (!p || !canActNow(p)) {
      G.turn = nextActive(G.turn);
      if (G.turn < 0) return showdown();
      return beginTurn();
    }
    var wait = p.human ? 14000 : 9000;
    G.turnUntil = Date.now() + wait;
    var who = G.turn;
    if (!p.human) {
      M.aiTimer = setTimeout(function () {
        M.aiTimer = null;
        var GG = M.G;
        if (!GG || GG !== G || GG.phase !== 'bet' || GG.turn !== who) return;
        var act = aiBet(GG.players[who]);
        doBet(who, act);
      }, 900 + rnd(420));   // 🐢 AI 베팅 템포 상향
    }
    M.turnTimer = setTimeout(function () {
      M.turnTimer = null;
      var GG = M.G;
      if (!GG || GG !== G || GG.phase !== 'bet' || GG.turn !== who) return;
      var pp = GG.players[who];
      if (!pp || !canActNow(pp)) return;
      var need = needOf(pp);
      if (pp.human) toast('⏱ 시간이 지나 자동으로 ' + (need > 0 ? '다이' : '체크') + ' 했어요', 'warn');
      doBet(who, need > 0 ? 'die' : 'check');
    }, wait + 250);
    paint();
  }

  /* ── AI 베팅 판단 ──────────────────────────────────── */
  function aiBet(p) {
    var G = M.G;
    if (!G || !p) return 'die';
    var h = p.hand || evalPair(p.cards[0], p.cards[1]);
    var s = strengthOf(h);
    /* 내가 공개한 패가 세 보이면 상대가 접을 확률 ↑ → 강하게 */
    var need = needOf(p);
    var potOdds = need > 0 ? need / (G.pot + need) : 0;
    var r = Math.random();
    var aggr = p.aggr, bluff = p.bluff;
    var stackRisk = need / Math.max(1, p.chips + need);

    if (need <= 0) {
      if (s >= 0.8 && r < 0.85) return 'ddadang';
      if (s >= 0.55 && r < 0.8) return 'bing';
      if (s >= 0.35 && r < 0.5 + aggr * 0.3) return 'bing';
      if (r < bluff) return Math.random() < 0.5 ? 'bing' : 'ddadang';
      return 'check';
    }
    var callLine = potOdds + 0.16 - aggr * 0.08;
    if (s >= 0.9 && r < 0.7) return 'ddadang';
    if (s >= 0.72 && r < 0.6) return 'bing';
    if (s >= 0.55 && r < 0.55 + aggr * 0.25) return 'bing';
    if (s >= callLine) {
      if (stackRisk > 0.45 && s < 0.8) return r < 0.5 ? 'die' : 'call';
      return 'call';
    }
    if (s >= callLine * 0.8 && r < 0.3) return 'call';
    if (r < bluff * 0.5 && stackRisk < 0.25) return 'call';
    return 'die';
  }

  /* ── 판 종료 ───────────────────────────────────────── */
  function endHandUncontested(winner) {
    var G = M.G;
    if (!G) return;
    clearTurnTimer();
    G.phase = 'over';
    G.turn = -1;
    if (winner) {
      winner.chips += G.pot;
      winner.win = G.pot;
      G.winners = [winner.idx];
      G.potWon = G.pot;
      G.pot = 0;
      gLog(G, '🏆 ' + winner.name + ' 승리 (모두 다이) +' + fmt(winner.win));
    }
    G.result = { uncontested: true, winners: G.winners.slice(0), pot: G.potWon };
    return finishHand();
  }

  function showdown() {
    var G = M.G;
    if (!G) return;
    clearTurnTimer();
    if (M.aiTimer) { clearTimeout(M.aiTimer); M.aiTimer = null; }
    G.phase = 'showdown';
    G.turn = -1;

    var entries = [];
    G.players.forEach(function (p) {
      if (p.out || p.folded) return;
      if (!p.hand) p.hand = evalPair(p.cards[0], p.cards[1]);
      p.hand.value = p.hand.baseValue;
      p.hand.note = '';
      entries.push(p);
    });

    /* 조건부 특수패 — 판 전체를 보고 값을 올립니다 */
    var hasGwang = entries.some(function (p) { return p.hand.kind === 'gwangttaeng' && p.hand.baseValue < V.GWANG38; });
    var hasTtaeng = entries.some(function (p) { return p.hand.kind === 'ttaeng'; });
    entries.forEach(function (p) {
      var hh = p.hand;
      if (hh.flag === 'amhaeng' && hasGwang) { hh.value = V.AMHAENG_WIN; hh.note = '암행어사 성공!'; }
      if (hh.flag === 'ttaengjabi' && hasTtaeng) { hh.value = V.TTAENGJABI_WIN; hh.note = '땡잡이 성공!'; }
    });

    /* 구사 — 판을 뒤집고 판돈을 이월해 재경기 */
    if (G.redealCount < 1) {
      var trig = null;
      entries.forEach(function (p) {
        if (p.hand.flag !== 'gusa') return;
        var others = entries.filter(function (o) { return o !== p; });
        var mx = others.length ? Math.max.apply(null, others.map(function (o) { return o.hand.baseValue; })) : -1;
        var lim = p.hand.gusaType === 'meong' ? 1790 : V.ALRI;
        if (mx >= 0 && mx <= lim) trig = p;
      });
      if (trig) return redeal(trig);
    }

    var best = -1, winners = [];
    entries.forEach(function (p) {
      if (p.hand.value > best) { best = p.hand.value; winners = [p]; }
      else if (p.hand.value === best) winners.push(p);
    });
    if (!winners.length) return endHandUncontested(null);

    var pot = G.pot;
    var share = Math.floor(pot / winners.length);
    var rem = pot - share * winners.length;
    winners.forEach(function (p, i) {
      var amt = share + (i === 0 ? rem : 0);
      p.chips += amt;
      p.win = amt;
    });
    G.winners = winners.map(function (p) { return p.idx; });
    G.potWon = pot;
    G.pot = 0;
    G.phase = 'over';
    gLog(G, '🏆 ' + winners.map(function (p) { return p.name + ' ' + p.hand.name; }).join(' · ') + ' +' + fmt(pot));

    /* 순차 공개 연출 */
    var order = [];
    for (var i = 0; i < G.players.length; i++) {
      var p = G.players[(G.startIdx + i) % G.players.length];
      if (p && !p.out && !p.folded) order.push(p);
    }
    var idx = 0;
    paint();
    function stepReveal() {
      if (!M.G || M.G !== G) return;
      if (idx >= order.length) {
        G.result = { uncontested: false, winners: G.winners.slice(0), pot: G.potWon };
        return finishHand();
      }
      var q = order[idx++];
      q.showAll = true;
      sfx(function () { window.Sound.uno.play(q.cards[0] || null); });
      paint();
      timer(stepReveal, 600);
    }
    timer(stepReveal, 320);
    return true;
  }

  function redeal(trig) {
    var G = M.G;
    if (!G) return;
    G.redealCount++;
    G.phase = 'redeal';
    G.shout = '구사! 판 뒤집기';
    trig.showAll = true;
    gLog(G, '🌀 ' + trig.name + ' ' + trig.hand.name + ' — 판을 뒤집습니다! 판돈 ' + fmt(G.pot) + ' 이월');
    sfx(function () { window.Sound.uno.shout(); });
    paint();
    timer(function () {
      var GG = M.G;
      if (!GG || GG !== G) return;
      var deck = shuffle(makeDeck());
      GG.players.forEach(function (p) {
        p.hand = null; p.pick = -1; p.flipped = false; p.showAll = false;
        p.acted = false; p.raises = 0; p.act = ''; p.bet = 0; p.win = 0; p.note = '';
        if (p.out || p.folded) return;
        p.cards = [deck.pop(), deck.pop()];
        p.hand = evalPair(p.cards[0], p.cards[1]);
      });
      GG.currentBet = 0;
      GG.shout = '';
      GG.phase = 'bet';
      GG.turn = nextActive(GG.startIdx - 1);
      gLog(GG, '🔥 재경기 베팅 시작 · 판돈 ' + fmt(GG.pot));
      paint();
      if (liveCount(GG) <= 1) return endHandUncontested(GG.players.filter(function (q) { return !q.folded && !q.out; })[0]);
      beginTurn();
    }, 1600);
  }

  /* ── 정산 · 보상 ───────────────────────────────────── */
  function finishHand() {
    var G = M.G;
    if (!G) return;
    clearTurnTimer();
    var me = G.players[0];
    var won = !!(me && G.winners.indexOf(0) >= 0);
    var others = G.players.filter(function (p) { return !p.human; });
    var reward = 0;
    var mode = (G.online ? '온라인 ' : 'AI ') + G.players.filter(function (p) { return !p.out; }).length + '인전';

    if (won) {
      G.myWins++;
      var lockKey = (G.online ? 'on:' : 'ai:') + (G.online ? G.code + ':' : '') + G.gid + ':' + G.handNo;
      if (!M.awarded[lockKey]) {
        M.awarded[lockKey] = 1;
        reward = rewardFor(Math.max(2, G.players.length));
        if (B && B.addGems) B.addGems(reward);
        G.earned += reward;
        var summary = '🎴 섯다 ' + mode + ' 한 판 승리 <i class="jade" aria-hidden="true"></i> +' + reward;
        if (B && B.log) B.log('seotda', summary, null, { mode: mode, players: G.players.length, gems: reward, hand: (me.hand ? me.hand.name : '') });
        else if (window.GachaLog) {
          window.GachaLog('seotda', summary, null, { mode: mode, players: G.players.length, gems: reward, hand: (me.hand ? me.hand.name : '') });
        }
        toast('🏆 섯다 승리! +' + fmt(reward) + ' 은하옥을 받았습니다', 'gold');
      }
      sfx(function () { window.Sound.uno.win(); });
    } else {
      G.myLosses++;
      sfx(function () { window.Sound.uno.lose(); });
    }

    if (B && B.recordResult) {
      B.recordResult('seotda', { win: won, mode: mode, reward: reward });
    }

    G.result = G.result || { uncontested: false, winners: G.winners.slice(0), pot: G.potWon };
    G.result.won = won;
    G.result.reward = reward;
    G.result.mode = mode;
    G.result.handNames = G.players.filter(function (p) { return !p.folded && !p.out; }).map(function (p) {
      return { name: p.name, hand: p.hand ? p.hand.name : '', note: p.hand ? p.hand.note : '', win: p.win > 0, me: !!p.human };
    });

    /* 사람이 파산 → 결과 화면 */
    if (me && me.chips < ANTE) {
      M.result = {
        bust: true, hands: G.handNo, wins: G.myWins, losses: G.myLosses,
        earned: G.earned, mode: mode, online: G.online
      };
      M.view = 'result';
      paint();
      return;
    }
    paint();
  }

  /* 판 종료 후 다음 판 */
  function nextHand() {
    var G = M.G;
    if (!G) return;
    if (G.online) return;                    // 온라인은 방장이 '다음 판'으로 진행
    startHand();
  }

  /* ══════════════════ 렌더 진입점 ══════════════════ */
  function paint() {
    if (!M.root) return;
    if (M.view === 'table') renderTable();
    else {
      M.tableSig = '';
      if (M.view === 'result') renderResult();
      else if (M.view === 'room') renderRoom();
      else if (M.view === 'online') renderOnline();
      else renderLobby();
    }
    if (isHost()) hostBroadcast();
  }

  /* ══════════════════ 온라인 상태 ══════════════════ */
  function net() {
    if (!M.net) {
      M.net = {
        mode: 'idle', code: '', pid: '', hostPid: '', myName: '', hostName: '',
        players: [], max: 4, status: 'room', gid: 0, seq: 0, state: null, hand: [],
        geo: null, publish: true, onlyNear: true, nearby: [], nearbyState: 'idle',
        nearbyMsg: '', busy: false, pollBusy: false, tick: 0, poll: null, beat: null,
        joinedAt: 0, lastHandKey: '', awardedGid: 0, statGid: 0, createdAt: 0,
        seenBusy: false
      };
    }
    return M.net;
  }
  function isHost() { var n = net(); return n.mode === 'host' && !!n.code; }
  function isGuest() { var n = net(); return n.mode === 'guest' && !!n.code; }
  function onlineNick() { return String(M.onlineNick || '').trim().slice(0, 10); }

  function awardOnce(key, amount) {
    if (M.awarded[key]) return false;
    M.awarded[key] = 1;
    if (B && B.addGems) B.addGems(amount);
    return true;
  }

  /* ══════════════════ 온라인 · 방장 ══════════════════ */
  function roomPath(code) { return ROOT + '/' + code; }

  function hostMeta(status, gid) {
    var n = net();
    return {
      code: n.code, hostName: n.hostName || onlineNick(), max: n.max,
      status: status || n.status, gid: gid || n.gid || 0,
      createdAt: n.createdAt || (n.createdAt = Date.now()), updatedAt: Date.now(),
      playerCount: n.players.length,
      players: n.players.map(function (p) { return { id: p.id, name: p.name, host: !!p.host, skin: p.skin || '' }; }),
      lat: n.geo ? n.geo.lat : null, lng: n.geo ? n.geo.lng : null,
      publish: !!n.geo
    };
  }

  function publicState(G) {
    var n = net();
    return {
      gid: G.gid, handNo: G.handNo, phase: G.phase, turn: G.turn,
      pot: G.pot, potWon: G.potWon, base: G.base, currentBet: G.currentBet,
      winners: G.winners, shout: G.shout || '', result: G.result || null,
      startIdx: G.startIdx, turnUntil: G.turnUntil || 0, revealUntil: G.revealUntil || 0,
      online: true, code: n.code,
      log: lastLog(G, 4).map(function (x) { return x.s; }),
      players: G.players.map(function (p) {
        return {
          n: p.name, c: p.chips, b: p.bet, f: p.folded, a: p.allIn, o: p.out,
          rv: p.flipped ? p.pick : -1,
          rc: p.flipped && p.pick >= 0 ? p.cards[p.pick] : null,
          cs: p.showAll ? p.cards : null,
          h: p.showAll && p.hand ? p.hand.name : '',
          note: p.showAll && p.hand ? p.hand.note : '',
          sk: p.skin || '',
          act: p.act || '', w: p.win || 0, rs: p.raises || 0
        };
      }),
      seq: (n.seq = (n.seq || 0) + 1), updatedAt: Date.now()
    };
  }

  function hostBroadcast() {
    var n = net();
    var G = M.G;
    if (n.mode !== 'host' || !n.code || !G) return;
    var pub = publicState(G);
    n.state = pub;
    fbPut(roomPath(n.code) + '/state', pub).catch(function () {});
    G.players.forEach(function (p) {
      if (p.human && p.idx === 0) return;          // 방장 본인 패는 공개 상태에 넣지 않음
      fbPut(roomPath(n.code) + '/hands/' + p.id, p.cards || []).catch(function () {});
    });
  }

  function hostCreate(max) {
    var n = net();
    if (!FB) { toast('서버 연결을 사용할 수 없어요', 'warn'); return; }
    n.busy = true;
    renderOnline();
    var go = function (geo) {
      n.mode = 'host';
      n.code = rndCode(6);
      n.pid = newPid();
      n.hostPid = n.pid;
      n.max = Math.max(2, Math.min(4, num(max) || 4));
      n.status = 'room';
      n.gid = 0;
      n.geo = geo || null;
      n.hostName = onlineNick();
      n.createdAt = Date.now();
      n.players = [{ id: n.pid, name: onlineNick(), host: true, skin: mySkinId() }];
      n.myIndex = 0;
      n.state = null;
      n.seq = 0;
      M.G = null;
      fbPut(roomPath(n.code) + '/meta', hostMeta('room', 0)).then(function () {
        n.busy = false;
        M.view = 'room';
        renderRoom();
        startHostLoops();
        if (n.geo) toast('📍 5km 공개 방으로 열었어요 · 코드 ' + n.code, 'gold');
        else toast('방을 열었어요 · 코드 ' + n.code, 'gold');
      }, function () {
        n.mode = 'idle'; n.busy = false;
        renderOnline();
        toast('방을 만들지 못했어요. 잠시 후 다시 시도해 주세요.', 'warn');
      });
    };
    if (n.publish) ensureGeo(function (geo) { go(geo); });
    else go(null);
  }

  function startHostLoops() {
    var n = net();
    stopLoops();
    n.poll = setInterval(hostPoll, 700);
    n.beat = setInterval(function () {
      if (n.mode !== 'host' || !n.code) return;
      fbPatch(roomPath(n.code) + '/meta', { updatedAt: Date.now(), playerCount: n.players.length }).catch(function () {});
      fbPut(roomPath(n.code) + '/seen/' + n.pid, Date.now()).catch(function () {});
    }, 4000);
  }

  function hostPoll() {
    var n = net();
    if (n.mode !== 'host' || !n.code || n.pollBusy) return;
    n.pollBusy = true;
    fbGet(roomPath(n.code) + '/inbox').then(function (inbox) {
      if (!inbox) return;
      Object.keys(inbox).forEach(function (pid) {
        var msgs = inbox[pid] || {};
        Object.keys(msgs).sort().forEach(function (k) {
          fbDel(roomPath(n.code) + '/inbox/' + pid + '/' + k).catch(function () {});
          if (msgs[k]) hostOnMsg(pid, msgs[k]);
        });
      });
    }).catch(function () {}).then(function () { n.pollBusy = false; });

    n.tick++;
    if (n.tick % 5 === 0 && !n.seenBusy) {
      n.seenBusy = true;
      fbGet(roomPath(n.code) + '/seen').then(function (seen) {
        if (!seen) return;
        var now = Date.now();
        n.players.slice().forEach(function (p) {
          if (p.host) return;
          var t = seen[p.id];
          if (t != null && now - num(t) > 60000) hostDrop(p.id, '연결이 끊겨 방에서 나갔어요');
        });
      }).catch(function () {}).then(function () { n.seenBusy = false; });
    }
  }

  function hostOnMsg(pid, msg) {
    var n = net();
    var pi = -1;
    for (var i = 0; i < n.players.length; i++) if (n.players[i].id === pid) { pi = i; break; }

    if (msg.t === 'join') {
      if (pi >= 0) return;
      if (n.players.length >= n.max) return;              // 가득 참 → 손님이 메타에서 확인
      if (n.status !== 'room' || (M.G && M.G.phase !== 'over')) return;
      var nm = String(msg.name || '친구').slice(0, 10);
      n.players.push({ id: pid, name: nm, host: false, skin: String(msg.skin || '').slice(0, 120) });
      fbPut(roomPath(n.code) + '/meta', hostMeta(n.status, n.gid)).catch(function () {});
      if (M.view === 'room') renderRoom();
      ui('banner');
      toast(nm + ' 님이 들어왔어요 (' + n.players.length + '/' + n.max + ')', 'gold');
      return;
    }
    if (msg.t === 'leave') { if (pi > 0) hostDrop(pid, '방에서 나갔어요'); return; }
    if (pi <= 0) return;

    if (msg.t === 'skin') {                       // 🎨 게스트가 스킨을 바꿈 → 좌석 정보·공개 상태에 반영
      n.players[pi].skin = String(msg.skin || '').slice(0, 120);
      if (M.G && M.G.players[pi]) M.G.players[pi].skin = n.players[pi].skin;
      fbPut(roomPath(n.code) + '/meta', hostMeta(n.status, n.gid)).catch(function () {});
      if (M.view === 'room') renderRoom();
      if (M.G) hostBroadcast();
      return;
    }

    var G = M.G;
    if (!G) return;
    if (msg.t === 'pick') {
      if (G.phase !== 'reveal') return;
      pickReveal(pi, num(msg.idx));
      return;
    }
    if (msg.t === 'act') {
      if (G.phase !== 'bet' || G.turn !== pi) return;
      doBet(pi, String(msg.a || ''));
      return;
    }
  }

  function hostDrop(pid, why) {
    var n = net();
    var i = -1;
    for (var k = 0; k < n.players.length; k++) if (n.players[k].id === pid) { i = k; break; }
    if (i < 0) return;
    var nm = n.players[i].name;
    n.players.splice(i, 1);
    fbDel(roomPath(n.code) + '/inbox/' + pid).catch(function () {});
    fbDel(roomPath(n.code) + '/seen/' + pid).catch(function () {});
    fbDel(roomPath(n.code) + '/hands/' + pid).catch(function () {});

    if (M.G && (M.G.phase === 'bet' || M.G.phase === 'reveal' || M.G.phase === 'showdown')) {
      var p = M.G.players[i];
      if (p) { p.folded = true; p.out = true; p.act = '나감'; }
      gLog(M.G, '👋 ' + nm + ' 님이 나가서 판에서 빠졌습니다');
      toast(nm + ' 님이 나갔어요', 'warn');
      if (liveCount(M.G) <= 1) {
        var only = M.G.players.filter(function (q) { return !q.folded && !q.out; })[0];
        endHandUncontested(only);
      } else if (M.G.phase === 'bet' && M.G.turn >= 0 && !M.G.players[M.G.turn]) {
        M.G.turn = nextActive(-1);
        beginTurn();
      } else {
        paint();
      }
      return;
    }
    fbPut(roomPath(n.code) + '/meta', hostMeta('room', 0)).catch(function () {});
    if (M.view === 'room') renderRoom();
  }

  function hostStart() {
    var n = net();
    if (n.mode !== 'host' || n.players.length < 2) return;
    var gid = Date.now();
    n.gid = gid;
    n.status = 'playing';
    var names = n.players.map(function (p, i) {
      return { name: p.name, human: true, id: p.id, skin: p.skin || (i === 0 ? mySkinId() : '') };
    });
    M.G = newGame(names, { online: true, gid: gid, code: n.code });
    M.G.players[0].human = true;
    M.G.players.forEach(function (p, i) { p.id = n.players[i].id; p.name = n.players[i].name; });
    fbPut(roomPath(n.code) + '/meta', hostMeta('playing', gid)).catch(function () {});
    M.ranksOpen = false;
    M.view = 'table';
    startHand();
  }

  function hostNextHand() {
    var n = net();
    var G = M.G;
    if (n.mode !== 'host' || !G) return;
    if (G.phase !== 'over') return;
    if (n.players.length < 2) {
      toast('상대가 없어 대기실로 돌아갑니다', 'warn');
      return hostBackToRoom();
    }
    startHand();
  }

  function hostBackToRoom() {
    var n = net();
    if (n.mode !== 'host') { M.view = 'online'; renderOnline(); return; }
    clearTimers();
    M.G = null;
    n.status = 'room';
    n.gid = 0;
    n.state = null;
    n.seq = 0;
    fbDel(roomPath(n.code) + '/state').catch(function () {});
    n.players.forEach(function (p) {
      if (!p.host) fbDel(roomPath(n.code) + '/hands/' + p.id).catch(function () {});
    });
    fbPut(roomPath(n.code) + '/meta', hostMeta('room', 0)).catch(function () {});
    M.view = 'room';
    renderRoom();
  }

  /* ══════════════════ 온라인 · 손님 ══════════════════ */
  function guestJoin(code) {
    var n = net();
    if (!FB) { toast('서버 연결을 사용할 수 없어요', 'warn'); return; }
    code = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    if (code.length !== 6) { toast('6자리 방 코드를 입력해 주세요', 'warn'); return; }
    n.busy = true;
    renderOnline();
    fbGet(roomPath(code) + '/meta').then(function (meta) {
      if (!meta) throw new Error('no-room');
      if (meta.status !== 'room') throw new Error('in-game');
      var list = meta.players || [];
      if (list.length >= (meta.max || 4)) throw new Error('full');
      n.mode = 'guest';
      n.code = code;
      n.max = meta.max || 4;
      n.pid = newPid();
      n.hostPid = list[0] ? list[0].id : '';
      n.hostName = meta.hostName || '방장';
      n.myName = onlineNick();
      n.myIndex = list.length;
      var list2 = list.map(function (p) { return { id: p.id, name: p.name, host: !!p.host, skin: p.skin || '' }; });
      n.players = list2.concat([{ id: n.pid, name: n.myName, host: false, skin: mySkinId() }]);
      n.joinedAt = Date.now();
      n.status = 'room';
      n.gid = 0;
      n.state = null;
      n.hand = [];
      n.lastHandKey = '';
      n.seq = 0;
      M.G = null;
      return fbPut(roomPath(code) + '/inbox/' + n.pid + '/' + msgKey(), { t: 'join', name: n.myName, skin: mySkinId() }).then(function () {
        return fbPut(roomPath(code) + '/seen/' + n.pid, Date.now());
      });
    }).then(function () {
      n.busy = false;
      M.view = 'room';
      renderRoom();
      startGuestLoops();
      toast('방 ' + n.code + ' 에 입장했어요', 'gold');
    }).catch(function (err) {
      n.busy = false;
      if (n.mode === 'guest') n.mode = 'idle';
      renderOnline();
      var m = err && err.message;
      toast(m === 'no-room' ? '그 코드의 방을 찾을 수 없어요'
        : m === 'in-game' ? '이미 게임이 진행 중인 방이에요'
        : m === 'full' ? '방이 가득 찼어요' : '방에 들어가지 못했어요. 잠시 후 다시 시도해 주세요.', 'warn');
    });
  }

  function startGuestLoops() {
    var n = net();
    stopLoops();
    n.poll = setInterval(guestPoll, 900);
    n.beat = setInterval(function () {
      if (n.mode !== 'guest' || !n.code) return;
      fbPut(roomPath(n.code) + '/seen/' + n.pid, Date.now()).catch(function () {});
    }, 4000);
  }

  function guestPoll() {
    var n = net();
    if (n.mode !== 'guest' || !n.code) return;
    n.tick++;
    if (n.pollBusy) return;
    n.pollBusy = true;

    fbGet(roomPath(n.code) + '/state').then(function (st) {
      if (st && st.seq !== n.seq) {
        n.seq = st.seq;
        n.state = st;
        onGuestState(st);
      }
    }).catch(function () {});

    fbGet(roomPath(n.code) + '/hands/' + n.pid).then(function (cards) {
      if (cards && Array.isArray(cards)) {
        var k = cards.map(function (c) { return c.id; }).join(',');
        if (k !== n.lastHandKey) {
          n.lastHandKey = k;
          n.hand = cards;
          if (M.view === 'table') renderTable();
        }
      }
    }).catch(function () {});

    if (n.tick % 3 === 0) {
      fbGet(roomPath(n.code) + '/meta').then(function (meta) {
        if (!meta) { guestKicked('방장이 방을 닫았어요'); return; }
        var list = meta.players || [];
        var sig = list.map(function (p) { return p.id + ':' + p.name + ':' + (p.skin || ''); }).join('|');
        var changed = sig !== n.roomSig;
        n.roomSig = sig;
        n.players = list;
        n.max = meta.max || n.max;
        n.hostName = meta.hostName || n.hostName;
        n.myIndex = -1;
        for (var i = 0; i < list.length; i++) if (list[i].id === n.pid) n.myIndex = i;
        if (n.myIndex < 0 && Date.now() - (n.joinedAt || 0) > 5000) {
          guestKicked('방에서 나갔어요 — 인원이 가득 찼거나 이미 시작한 방이에요');
          return;
        }
        if (n.myIndex < 0) n.myIndex = 0;
        if (meta.status === 'playing' && M.view !== 'table') {
          n.status = 'playing';
          M.view = 'table';
          renderTable();
        } else if (meta.status === 'room' && M.view === 'table') {
          M.view = 'room';
          n.state = null;
          n.hand = [];
          n.lastHandKey = '';
          renderRoom();
          toast('판이 끝나 대기실로 돌아왔어요', 'warn');
        } else if (changed && M.view === 'room') {
          renderRoom();
        }
      }).catch(function () {});
      setTimeout(function () { n.pollBusy = false; }, 380);
    } else {
      setTimeout(function () { n.pollBusy = false; }, 380);
    }
  }

  function onGuestState(st) {
    var n = net();
    var myIdx = n.myIndex >= 0 ? n.myIndex : 0;
    if (st.phase === 'over' && st.result && n.statGid !== st.gid + ':' + st.handNo) {
      n.statGid = st.gid + ':' + st.handNo;
      var myWin = (st.winners || []).indexOf(myIdx) >= 0;
      var cnt = Math.max(2, (st.players || []).length);
      var rw = myWin ? rewardFor(cnt) : 0;
      if (B && B.recordResult) B.recordResult('seotda', { win: myWin, mode: '온라인 ' + cnt + '인전', reward: rw });
      if (myWin && awardOnce('on:' + n.code + ':' + st.gid + ':' + st.handNo, rw)) {
        var summary = '🎴 섯다 온라인 ' + cnt + '인전 한 판 승리 <i class="jade" aria-hidden="true"></i> +' + rw;
        if (B && B.log) B.log('seotda', summary, null, { mode: '온라인 ' + cnt + '인전', players: cnt, gems: rw, code: n.code });
        else if (window.GachaLog) window.GachaLog('seotda', summary, null, { mode: '온라인 ' + cnt + '인전', players: cnt, gems: rw, code: n.code });
        toast('🏆 섯다 승리! +' + fmt(rw) + ' 은하옥을 받았습니다', 'gold');
      }
      sfx(function () { if (myWin) window.Sound.uno.win(); else window.Sound.uno.lose(); });
    }
    if (M.view !== 'table') M.view = 'table';
    renderTable();
  }

  function guestSend(msg) {
    var n = net();
    if (n.mode !== 'guest' || !n.code || !n.pid) return;
    fbPut(roomPath(n.code) + '/inbox/' + n.pid + '/' + msgKey(), msg).catch(function () {
      toast('서버에 전달하지 못했어요. 잠시 후 다시 시도해 주세요.', 'warn');
    });
  }

  function guestKicked(msg) {
    var n = net();
    stopLoops();
    clearTimers();
    n.mode = 'idle';
    n.state = null;
    n.hand = [];
    n.players = [];
    M.G = null;
    M.view = 'online';
    if (!M.root) return;
    renderOnline();
    toast(msg || '방이 닫혔어요', 'warn');
    loadNearby();
  }

  /* ══════════════════ 방 나가기 · 정리 ══════════════════ */
  function stopLoops() {
    var n = M.net;
    if (!n) return;
    if (n.poll) { clearInterval(n.poll); n.poll = null; }
    if (n.beat) { clearInterval(n.beat); n.beat = null; }
  }

  function leaveRoom(goOnline) {
    var n = net();
    clearTimers();
    stopLoops();
    if (n.mode === 'host' && n.code) {
      fbDelBeacon(roomPath(n.code));            // 방 전체 삭제
    } else if (n.mode === 'guest' && n.code) {
      fbPut(roomPath(n.code) + '/inbox/' + n.pid + '/' + msgKey(), { t: 'leave' }).catch(function () {});
      fbDelBeacon(roomPath(n.code) + '/hands/' + n.pid);
      fbDelBeacon(roomPath(n.code) + '/seen/' + n.pid);
    }
    var geo = n.geo, publish = n.publish, onlyNear = n.onlyNear;
    M.skinOpen = false;
    M.net = null;
    net().geo = geo;
    net().publish = publish;
    net().onlyNear = onlyNear;
    M.G = null;
    if (goOnline === false) { M.view = 'lobby'; renderLobby(); return; }
    M.view = 'online';
    renderOnline();
    loadNearby();
  }

  /* ══════════════════ 📍 5km 주변 방 ══════════════════ */
  function ensureGeo(cb) {
    var n = net();
    if (n.geo) { cb(n.geo); return; }
    if (!navigator.geolocation) { cb(null); return; }
    var done = false;
    var guard = setTimeout(function () { if (!done) { done = true; cb(null); } }, 9000);
    navigator.geolocation.getCurrentPosition(function (pos) {
      if (done) return;
      done = true;
      clearTimeout(guard);
      n.geo = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      cb(n.geo);
    }, function () {
      if (done) return;
      done = true;
      clearTimeout(guard);
      cb(null);
    }, { timeout: 8000, maximumAge: 60000, enableHighAccuracy: false });
  }
  function distanceM(lat1, lng1, lat2, lng2) {
    var R = 6371000;
    var rad = function (d) { return d * Math.PI / 180; };
    var dLat = rad(lat2 - lat1), dLng = rad(lng2 - lng1);
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }
  function fmtDist(m) {
    if (m == null) return '';
    if (m < 1000) return Math.round(m / 10) * 10 + 'm';
    return (m / 1000).toFixed(1) + 'km';
  }

  function loadNearby() {
    var n = net();
    if (!FB) return;
    n.nearbyState = 'loading';
    fillNearbyBox();
    ensureGeo(function (geo) {
      n.geo = geo;
      fbGetRaw(ROOT, '?shallow=true').then(function (shallow) {
        var codes = shallow ? Object.keys(shallow).slice(0, 20) : [];
        if (!codes.length) return [];
        return Promise.all(codes.map(function (c) {
          return fbGet(ROOT + '/' + c + '/meta').then(function (meta) {
            return { code: c, meta: meta };
          }, function () { return null; });
        }));
      }).then(function (rooms) {
        var now = Date.now();
        var out = [];
        (rooms || []).forEach(function (r) {
          if (!r || !r.meta) return;
          var m = r.meta;
          if (m.status !== 'room') return;
          if (n.mode === 'host' && (m.code === n.code || r.code === n.code)) return;
          if (!m.updatedAt || now - num(m.updatedAt) > 90000) return;
          var d = (geo && m.lat != null && m.lng != null)
            ? distanceM(geo.lat, geo.lng, num(m.lat), num(m.lng)) : null;
          if (d != null && d > 5000) return;                       // 5km 밖 제외
          if (n.onlyNear && geo && d == null) return;              // 위치 미공개 방 제외
          out.push({
            code: m.code || r.code, hostName: m.hostName || '방장',
            playerCount: m.playerCount || (m.players ? m.players.length : 1),
            max: m.max || 4, dist: d, updatedAt: m.updatedAt
          });
        });
        out.sort(function (a, b) {
          if (a.dist == null && b.dist == null) return b.updatedAt - a.updatedAt;
          if (a.dist == null) return 1;
          if (b.dist == null) return -1;
          return a.dist - b.dist;
        });
        n.nearby = out.slice(0, 12);
        n.nearbyState = 'done';
      }).catch(function () {
        n.nearbyState = 'error';
        n.nearbyMsg = '방 목록을 불러오지 못했어요.';
      }).then(function () {
        fillNearbyBox();
      });
    });
  }

  /* ══════════════════ 화면 ══════════════════ */
  function viewFromGame() {
    var G = M.G;
    if (!G) return null;
    return {
      online: G.online, code: G.code, gid: G.gid, handNo: G.handNo,
      phase: G.phase, turn: G.turn, pot: G.pot, potWon: G.potWon, base: G.base,
      currentBet: G.currentBet, winners: G.winners || [], shout: G.shout || '',
      result: G.result || null, startIdx: G.startIdx,
      turnUntil: G.turnUntil || 0, revealUntil: G.revealUntil || 0,
      log: lastLog(G, 4).map(function (x) { return x.s; }),
      isHost: isHost(), myIdx: 0,
      players: G.players.map(function (p, i) {
        var mine = i === 0;
        var h = p.hand;
        return {
          idx: i, name: p.name, chips: p.chips, bet: p.bet, folded: p.folded, allIn: p.allIn,
          out: p.out, acted: p.acted, act: p.act || '',
          cards: mine ? p.cards : (p.showAll ? p.cards : null),
          backCount: mine ? 0 : (p.showAll ? 0 : (p.cards.length || 2)),
          revealed: (!mine && p.flipped && p.pick >= 0) ? p.cards[p.pick] : null,
          handName: (mine || p.showAll) && h ? h.name : '',
          note: (mine || p.showAll) && h ? h.note : '',
          win: p.win || 0, mine: mine, pick: mine ? p.pick : -1, done: false,
          raises: p.raises || 0, skin: p.skin || ''
        };
      })
    };
  }

  function viewFromState() {
    var n = net();
    var st = n.state;
    if (!st) return null;
    var myIdx = n.myIndex >= 0 ? n.myIndex : 0;
    var mineCards = n.hand || [];
    var myHand = mineCards.length === 2 ? evalPair(mineCards[0], mineCards[1]) : null;
    var sent = n.pickSent === (st.gid + ':' + st.handNo);
    var stResult = st.result || null;
    if (stResult) {
      stResult = {
        uncontested: !!stResult.uncontested, winners: stResult.winners || [],
        pot: stResult.pot || 0, mode: stResult.mode || '',
        handNames: stResult.handNames || [],
        won: (st.winners || []).indexOf(myIdx) >= 0,
        reward: (st.winners || []).indexOf(myIdx) >= 0 ? rewardFor(Math.max(2, (st.players || []).length)) : 0
      };
    }
    return {
      online: true, code: n.code, gid: st.gid, handNo: st.handNo, phase: st.phase,
      turn: st.turn, pot: st.pot, potWon: st.potWon, base: st.base, currentBet: st.currentBet,
      winners: st.winners || [], shout: st.shout || '', result: stResult,
      startIdx: st.startIdx || 0, turnUntil: st.turnUntil || 0, revealUntil: st.revealUntil || 0,
      log: st.log || [], isHost: false, isGuest: true, myIdx: myIdx,
      players: (st.players || []).map(function (q, i) {
        var mine = i === myIdx;
        return {
          idx: i, name: q.n, chips: q.c, bet: q.b, folded: !!q.f, allIn: !!q.a, out: !!q.o,
          act: q.act || '', cards: mine ? mineCards : (q.cs || null),
          backCount: mine ? 0 : (q.cs ? 0 : 2), revealed: q.rc || null,
          handName: mine ? (myHand ? myHand.name : '') : (q.h || ''),
          note: q.note || '', win: q.w || 0, mine: mine,
          pick: -1, done: mine && sent, mineSent: sent,
          raises: q.rs || 0, skin: mine ? mySkinId() : (q.sk || '')
        };
      })
    };
  }

  function currentView() { return isGuest() ? viewFromState() : viewFromGame(); }

  function targetFor(kind, V, myBet, myChips) {
    var t = 0;
    if (kind === 'bing') t = V.currentBet > 0 ? V.currentBet + V.base : V.base;
    else if (kind === 'ddadang') t = V.currentBet > 0 ? V.currentBet * 2 : V.base * 2;
    else if (kind === 'half') t = V.currentBet + Math.max(V.base, Math.floor(V.pot / 2));
    return Math.min(t, myBet + myChips);
  }

  function ranksPanelHtml() {
    return '<div class="sd-ranks">' +
      '<div class="sd-rank-head"><b>🎴 족보표</b><span>위에서 아래로 강한 순서</span></div>' +
      '<div class="sd-rank-list">' +
        LADDER.map(function (r, i) {
          return '<div class="sd-rank-row"><i>' + (i + 1) + '</i><b>' + r.n + '</b><em>' + r.d + '</em></div>';
        }).join('') +
      '</div>' +
      '<div class="sd-rank-sp">' +
        '<b>특수패 — 조건이 맞으면 판을 뒤집습니다</b>' +
        '<p><b>땡잡이</b> 3월 + 7월 · 상대가 1~9땡이면 그 땡을 잡습니다 (장땡은 못 이김)</p>' +
        '<p><b>암행어사</b> 4월 + 7월 · 상대가 13·18광땡이면 그 광땡을 잡습니다 (38광땡은 못 이김)</p>' +
        '<p><b>구사</b> 4월 + 9월 · 가장 센 패가 알리 이하이면 판을 뒤집고 판돈을 이월해 재경기</p>' +
        '<p><b>멍텅구리 구사</b> 4월 열끗 + 9월 열끗 · 가장 센 패가 9땡 이하이면 판을 뒤집습니다</p>' +
        '<p class="sd-dim">특수패는 카드 종류가 아니라 월(숫자)로 판정합니다.</p>' +
      '</div>' +
      '<div class="sd-rank-sp">' +
        '<b>베팅</b>' +
        '<p><b>체크</b> 베팅 없이 넘김 · <b>콜</b> 앞사람 금액에 맞춤</p>' +
        '<p><b>삥</b> 기준액(' + fmt(BASE) + ')만큼 올림 · <b>따당</b> 앞 베팅의 2배</p>' +
        '<p><b>하프</b> 판돈의 절반을 더 걺 · <b>다이</b> 이번 판 포기(패는 공개 안 됨)</p>' +
      '</div>' +
    '</div>';
  }

  /* ── 🎨 카드 스킨 픽커 ─────────────────── */
  function skinPickerHtml() {
    var cur = mySkinId();
    var list = skinList();
    var me = skinCard(cur);
    var cells = '<button class="sd-sk-cell' + (!cur ? ' is-on' : '') + '" type="button" data-sk="">' +
        '<span class="sd-sk-thumb sd-sk-default">🎴</span><b>기본 화투패</b></button>';
    cells += list.map(function (c) {
      var on = c.id === cur;
      return '<button class="sd-sk-cell' + (on ? ' is-on' : '') + '" type="button" data-sk="' + esc(c.id) + '">' +
        '<span class="sd-sk-thumb"' + (c.src ? ' style="background-image:url(' + esc(c.src) + ')"' : '') + '>' +
          (!c.src ? esc(String(c.name || '?').slice(0, 1)) : '') + '</span>' +
        '<b class="sd-sk-g" style="--g:' + esc(c.color || '#8b7dff') + '">' + esc(c.grade || '') + '</b>' +
        '<i>' + esc(c.name || '') + '</i></button>';
    }).join('');
    return '<div class="sd-modal2" data-act="skin-close">' +
      '<div class="sd-modal2-in sd-sk-in" data-stop="1">' +
        '<div class="sd-sk-head">🎨 섯다 카드 스킨' + (me ? ' · ' + esc(me.name) : ' · 기본 화투패') + '</div>' +
        '<p class="sd-sk-note">내가 뽑은 카드를 화투패 앞면·뒷면 배경으로 쓸 수 있어요. AI·온라인 상대에게도 내 스킨이 보입니다. (영상 카드는 사용할 수 없어요)</p>' +
        '<div class="sd-sk-grid">' + (list.length ? cells : '<p class="sd-note">아직 보유한 카드가 없어요. 뽑기에서 카드를 모아 보세요!</p>') + '</div>' +
        '<button class="sd-btn sd-sk-close" type="button" data-act="skin-close">닫기</button>' +
      '</div></div>';
  }

  function onSkinPicked(id) {
    try { if (B && B.sdSetBg) B.sdSetBg(id || null); } catch (e) {}
    M.skinOpen = false;
    ui('on');
    var my = mySkinId();
    var n = net();
    if (n.mode === 'host' && n.code) {
      if (n.players[0]) n.players[0].skin = my;
      if (M.G && M.G.players[0]) M.G.players[0].skin = my;
      fbPut(roomPath(n.code) + '/meta', hostMeta(n.status, n.gid)).catch(function () {});
      if (M.G) hostBroadcast();
    } else if (n.mode === 'guest' && n.code) {
      if (n.players[n.myIndex]) n.players[n.myIndex].skin = my;
      guestSend({ t: 'skin', skin: my });
    }
    paint();
  }

  function bindSkinUi(root) {
    $$('[data-act="skin-open"]', root).forEach(function (el) {
      el.addEventListener('click', function (ev) {
        ev.preventDefault(); ev.stopPropagation();
        M.skinOpen = true; ui('tap'); paint();
      });
    });
    if (!M.skinOpen) return;
    $$('[data-sk]', root).forEach(function (el) {
      el.addEventListener('click', function (ev) {
        ev.stopPropagation();
        onSkinPicked(el.getAttribute('data-sk') || '');
      });
    });
    $$('[data-stop]', root).forEach(function (el) {
      el.addEventListener('click', function (ev) { ev.stopPropagation(); });
    });
    $$('[data-act="skin-close"]', root).forEach(function (el) {
      el.addEventListener('click', function (ev) {
        ev.stopPropagation();
        if (!M.skinOpen) return;
        M.skinOpen = false; paint();
      });
    });
  }

  /* ── 로비 ─────────────────────────────────────────── */
  function renderLobby() {
    var root = M.root;
    if (!root) return;
    root.innerHTML =
      '<div class="sd sd-lobby">' +
        '<div class="sd-hero">' +
          '<div class="sd-hero-top"><span class="sd-hero-sp">🎴</span><span class="sd-hero-tx">SEOTDA</span></div>' +
          '<p class="sd-hero-sub">화투 20장 · 2장 패방 · 공개 한 장으로 승부하는 단판 승부</p>' +
          '<div class="sd-hero-gem"><i class="jade" aria-hidden="true"></i> <b>' + fmt(gems()) + '</b></div>' +
          '<div class="sd-hero-cards">' +
            faceHtml({ month: 8, type: 'gwang' }, 'sd-hc a', mySkinId()) +
            faceHtml({ month: 3, type: 'gwang' }, 'sd-hc b', mySkinId()) +
            faceHtml({ month: 7, type: 'tti' }, 'sd-hc c', mySkinId()) +
          '</div>' +
        '</div>' +
        (B && B.statsHtml ? B.statsHtml('seotda') : '') +
        '<div class="sd-skinbar"><button class="sd-skinbtn" type="button" data-act="skin-open">🎨 카드 스킨' +
          (skinCard(mySkinId()) ? ' · ' + esc(skinCard(mySkinId()).name) : '') + '</button></div>' +
        '<div class="sd-modes">' +
          [
            { n: 2, r: REWARD[2], d: '가벼운 한 판' },
            { n: 3, r: REWARD[3], d: '새 명이 모여서' },
            { n: 4, r: REWARD[4], d: '판이 크게 벌어짐' }
          ].map(function (m) {
            return '<button class="sd-mode" data-ai="' + m.n + '" type="button">' +
              '<span class="sd-mode-em">🤖</span>' +
              '<b>' + m.n + '인 AI 대결</b><i>' + m.d + '</i>' +
              '<span class="sd-mode-rw">한 판 승리 +' + m.r + '<i class="jade" aria-hidden="true"></i></span></button>';
          }).join('') +
          '<button class="sd-mode online" id="sdGoOnline" type="button">' +
            '<span class="sd-mode-em">🌐</span>' +
            '<b>온라인 대결</b><i>방 코드 · 5km 주변 방</i>' +
            '<span class="sd-mode-rw">2~4인 · +' + REWARD[2] + '~' + REWARD[4] + '<i class="jade" aria-hidden="true"></i></span></button>' +
        '</div>' +
        '<div class="sd-guide">' +
          '<button class="sd-guide-toggle" data-act="ranks" type="button">' +
            (M.ranksOpen ? '▼' : '▶') + ' 🎴 족보표 · 베팅 용어 보기</button>' +
          (M.ranksOpen ? ranksPanelHtml() : '') +
        '</div>' +
        '<div class="sd-note">💡 입장료 없이 무제한 재도전! 칩을 모두 잃으면 다시 앉으면 됩니다. 한 판 승리 보상은 판마다 한 번씩 지급됩니다.</div>' +
        '<div class="sd-note sd-dim">입금 · 출금 · 상점 기능은 없어요. 순수하게 게임만 즐기는 테이블입니다.</div>' +
        (M.skinOpen ? skinPickerHtml() : '') +
      '</div>';

    $$('[data-ai]', root).forEach(function (b) {
      b.addEventListener('click', function () {
        ui('tab');
        startAi(num(b.getAttribute('data-ai')));
      });
    });
    var go = $('#sdGoOnline', root);
    if (go) go.addEventListener('click', function () { ui('tab'); M.view = 'online'; renderOnline(); loadNearby(); });
    var gt = $('[data-act="ranks"]', root);
    if (gt) gt.addEventListener('click', function () { M.ranksOpen = !M.ranksOpen; renderLobby(); });
    bindSkinUi(root);
  }

  function startAi(n) {
    n = Math.max(2, Math.min(4, num(n) || 2));
    if (!uid()) toast('로그인하면 승리 보상이 계정에 저장돼요', 'warn');
    var names = [{ name: nick(), human: true }];
    /* 🤖 AI 이름 — 내 닉네임과 겹치면 그 이름은 뒤로 미룹니다 */
    var myNick = String(nick() || '').trim();
    var pool = shuffle(AI_NAMES).filter(function (nm) { return nm !== myNick; });
    if (!pool.length) pool = shuffle(AI_NAMES);
    for (var i = 1; i < n; i++) names.push({ name: pool[i - 1] || ('상대' + i), human: false });
    M.lastAi = n;
    var sl = skinList(), used = {}, mySd = mySkinId();
    if (mySd) used[mySd] = 1;
    names[0].skin = mySd;
    for (var si = 1; si < names.length; si++) names[si].skin = aiSkinFor(sl, used);
    M.G = newGame(names, { online: false, gid: Date.now() });
    M.ranksOpen = false;
    M.skinOpen = false;
    M.view = 'table';
    startHand();
  }

  /* ── 온라인 로비 ──────────────────────────────────── */
  function renderOnline() {
    var root = M.root;
    if (!root) return;
    var n = net();
    root.innerHTML =
      '<div class="sd sd-online">' +
        '<div class="sd-on-top">' +
          '<button class="sd-back" data-act="back" type="button">← 로비</button>' +
          '<b class="sd-on-title">🌐 섯다 온라인 대결</b>' +
          '<button class="sd-mini sd-skinbtn" type="button" data-act="skin-open">🎨 카드 스킨</button>' +
        '</div>' +
        '<div class="sd-on-box">' +
          '<label class="sd-field"><span>친구에게 보일 이름</span>' +
            '<input class="sd-input" id="sdName" maxlength="10" placeholder="닉네임" value="' +
              esc(onlineNick() || nick()) + '" /></label>' +
          '<div class="sd-field"><span>최대 인원</span>' +
            '<div class="sd-seg" id="sdMax">' +
              [2, 3, 4].map(function (v) {
                return '<button type="button" data-max="' + v + '" class="' + (v === n.max ? 'is-on' : '') + '">' + v + '인</button>';
              }).join('') +
            '</div></div>' +
          '<label class="sd-check"><input type="checkbox" id="sdPublish"' + (n.publish ? ' checked' : '') + ' />' +
            '<span>📍 주변(5km) 공개 방으로 열기</span></label>' +
          '<p class="sd-note">위치를 허용하면 <b>5km 안의 친구</b>가 주변 방 목록에서 이 방을 보고 바로 들어올 수 있어요. 거부해도 방 코드로 입장할 수 있습니다.</p>' +
          '<button class="sd-btn gold" id="sdCreate" type="button"' + (n.busy ? ' disabled' : '') + '>' +
            (n.busy ? '방 만드는 중…' : '🎴 방 만들기') + '</button>' +
        '</div>' +
        '<div class="sd-on-box">' +
          '<b class="sd-on-sub">방 코드로 입장</b>' +
          '<div class="sd-joinrow">' +
            '<input class="sd-input code" id="sdCode" maxlength="6" inputmode="latin" placeholder="6자리 코드" />' +
            '<button class="sd-btn" id="sdJoin" type="button">입장</button>' +
          '</div>' +
        '</div>' +
        '<div class="sd-on-box">' +
          '<div class="sd-near-head"><b class="sd-on-sub">📍 내 주변 5km 공개 방</b>' +
            '<button class="sd-mini" id="sdNear" type="button">🔄 새로고침</button></div>' +
          '<div id="sdNearby" class="sd-near"></div>' +
          '<label class="sd-check"><input type="checkbox" id="sdOnlyNear"' + (n.onlyNear ? ' checked' : '') + ' />' +
            '<span>5km 이내 공개 방만 보기</span></label>' +
        '</div>' +
        (M.skinOpen ? skinPickerHtml() : '') +
      '</div>';

    var nameInput = $('#sdName', root);
    if (nameInput) {
      nameInput.addEventListener('change', function () { M.onlineNick = nameInput.value.slice(0, 10); });
      nameInput.addEventListener('blur', function () { M.onlineNick = nameInput.value.slice(0, 10); });
    }
    $$('#sdMax [data-max]', root).forEach(function (b) {
      b.addEventListener('click', function () {
        net().max = num(b.getAttribute('data-max'));
        $$('#sdMax [data-max]', root).forEach(function (x) { x.classList.toggle('is-on', x === b); });
      });
    });
    var pub = $('#sdPublish', root);
    if (pub) pub.addEventListener('change', function () { net().publish = pub.checked; });
    var only = $('#sdOnlyNear', root);
    if (only) only.addEventListener('change', function () { net().onlyNear = only.checked; loadNearby(); fillNearbyBox(); });
    var create = $('#sdCreate', root);
    if (create) create.addEventListener('click', function () {
      M.onlineNick = ($('#sdName', root) || {}).value || M.onlineNick;
      if (!onlineNick()) { toast('닉네임을 입력해 주세요', 'warn'); return; }
      ui('tab');
      hostCreate(net().max);
    });
    var join = $('#sdJoin', root);
    var codeInput = $('#sdCode', root);
    if (join && codeInput) {
      var doJoin = function () {
        M.onlineNick = ($('#sdName', root) || {}).value || M.onlineNick;
        if (!onlineNick()) { toast('닉네임을 입력해 주세요', 'warn'); return; }
        ui('tab');
        guestJoin(codeInput.value);
      };
      join.addEventListener('click', doJoin);
      codeInput.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') doJoin(); });
      codeInput.addEventListener('input', function () {
        codeInput.value = codeInput.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
      });
    }
    var near = $('#sdNear', root);
    if (near) near.addEventListener('click', function () { ui('tap'); loadNearby(); });
    var back = $('[data-act="back"]', root);
    if (back) back.addEventListener('click', function () { M.view = 'lobby'; renderLobby(); });
    bindSkinUi(root);
    fillNearbyBox();
  }

  function fillNearbyBox() {
    var box = M.root ? M.root.querySelector('#sdNearby') : null;
    if (!box) return;
    var n = net();
    if (n.nearbyState === 'loading' || n.nearbyState === 'idle') {
      box.innerHTML = '<p class="sd-note">주변 방을 찾는 중…</p>';
      return;
    }
    if (n.nearbyState === 'error') {
      box.innerHTML = '<p class="sd-note">' + esc(n.nearbyMsg || '방 목록을 불러오지 못했어요.') + '</p>';
      return;
    }
    if (!n.nearby.length) {
      box.innerHTML = '<p class="sd-note">' +
        (n.onlyNear ? '지금 5km 안에 열린 방이 없어요. 방을 만들거나 방 코드로 들어가세요.'
          : '지금 열린 방이 없어요. 첫 방을 만들어 보세요.') + '</p>';
      return;
    }
    box.innerHTML = n.nearby.map(function (r) {
      return '<button class="sd-room-item" data-join="' + esc(r.code) + '" type="button">' +
        '<span class="sd-ri-em">🎴</span>' +
        '<span class="sd-ri-body"><b>' + esc(r.hostName) + '의 방</b>' +
          '<i>' + r.playerCount + '/' + r.max + '명 · ' + esc(r.code) + '</i></span>' +
        '<span class="sd-ri-dist">' + (r.dist != null ? fmtDist(r.dist) : '거리 정보 없음') + '</span>' +
      '</button>';
    }).join('');
    $$('[data-join]', box).forEach(function (b) {
      b.addEventListener('click', function () {
        M.onlineNick = (M.root.querySelector('#sdName') || {}).value || M.onlineNick;
        if (!onlineNick()) { toast('닉네임을 입력해 주세요', 'warn'); return; }
        ui('tab');
        guestJoin(b.getAttribute('data-join'));
      });
    });
  }

  /* ── 대기방 ────────────────────────────────────────── */
  function renderRoom() {
    var root = M.root;
    if (!root) return;
    var n = net();
    var host = n.mode === 'host';
    root.innerHTML =
      '<div class="sd sd-room">' +
        '<div class="sd-on-top">' +
          '<button class="sd-back" data-act="leave" type="button">← 나가기</button>' +
          '<b class="sd-on-title">🎴 섯다 대기방</b>' +
          '<button class="sd-mini sd-skinbtn" type="button" data-act="skin-open">🎨 카드 스킨</button>' +
        '</div>' +
        '<div class="sd-code"><span>방 코드</span><b>' + esc(n.code) + '</b>' +
          '<button class="sd-mini" data-act="copy" type="button">복사</button></div>' +
        '<div class="sd-plist">' +
          n.players.map(function (p, i) {
            return '<div class="sd-prow">' +
              '<span class="sd-pav">' + esc(String(p.name || '?').slice(0, 1)) + '</span>' +
              '<b>' + esc(p.name) + '</b>' +
              (p.host ? '<i class="sd-crown">👑 방장</i>' : '<i>' + (i + 1) + '번 자리</i>') +
            '</div>';
          }).join('') +
          '<div class="sd-prow ghost"><span class="sd-pav">+</span><b>상대를 기다리는 중…</b><i>' +
            n.players.length + '/' + n.max + '명</i></div>' +
        '</div>' +
        '<p class="sd-note">' + (n.geo
          ? '📍 5km 공개 방으로 열려 있어요. 친구가 주변 방 목록에서 바로 들어올 수 있습니다.'
          : '방 코드를 친구에게 알려 주세요. (방을 만들 때 “주변 공개”를 켜면 5km 목록에도 보입니다.)') + '</p>' +
        (host
          ? '<div class="sd-room-btns">' +
              '<button class="sd-btn gold" id="sdStart" type="button"' + (n.players.length < 2 ? ' disabled' : '') + '>' +
                (n.players.length < 2 ? '상대를 기다리는 중…' : '🎴 게임 시작 (' + n.players.length + '명)') + '</button>' +
            '</div>'
          : '<div class="sd-room-btns"><p class="sd-wait">방장이 시작하기를 기다리는 중…</p></div>') +
        (M.skinOpen ? skinPickerHtml() : '') +
      '</div>';

    var copy = $('[data-act="copy"]', root);
    if (copy) copy.addEventListener('click', function () {
      var txt = n.code;
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt);
        else {
          var ta = document.createElement('textarea');
          ta.value = txt; document.body.appendChild(ta); ta.select();
          document.execCommand('copy'); document.body.removeChild(ta);
        }
        toast('방 코드 ' + txt + ' 를 복사했어요', 'gold');
      } catch (e) { toast('방 코드: ' + txt, 'gold'); }
    });
    var lv = $('[data-act="leave"]', root);
    if (lv) lv.addEventListener('click', function () { ui('tap'); leaveRoom(true); });
    var st = $('#sdStart', root);
    if (st) st.addEventListener('click', function () {
      if (net().players.length < 2) return;
      ui('tab');
      hostStart();
    });
    bindSkinUi(root);
  }

  /* ── 테이블 ────────────────────────────────────────── */
  function secsUntil(ts) {
    if (!ts) return 0;
    return Math.max(0, Math.ceil((ts - Date.now()) / 1000));
  }

  function seatHtml(p, V) {
    var skin = p.skin || '';
    var cls = ['sd-seat'];
    if (p.folded) cls.push('folded');
    if (p.out) cls.push('out');
    if (V.turn === p.idx && (V.phase === 'bet' || V.phase === 'reveal')) cls.push('active');
    if (V.winners.indexOf(p.idx) >= 0 && V.result) cls.push('winner');

    var cards = '';
    if (p.cards) {
      cards = p.cards.map(function (c, i) { return faceHtml(c, 'sm' + (V.phase === 'showdown' ? ' pop' : ''), skin); }).join('');
    } else if (p.revealed) {
      cards = faceHtml(p.revealed, 'sm', skin) + backHtml('sm', skin);
    } else {
      cards = backHtml('sm', skin) + backHtml('sm', skin);
    }

    var tag = '';
    if (p.handName && (V.phase === 'over' || p.cards)) {
      tag = '<span class="sd-tag' + (p.note ? ' sp' : '') + '">' + esc(p.handName) + (p.note ? '<i>' + esc(p.note) + '</i>' : '') + '</span>';
    } else if (p.act) {
      tag = '<span class="sd-tag act">' + esc(p.act) + '</span>';
    }

    var betBadge = p.bet > 0 ? '<span class="sd-seatbet">🪙 ' + fmt(p.bet) + '</span>' : '';
    var winBadge = (V.result && p.win > 0) ? '<span class="sd-seatwin">+' + fmt(p.win) + '</span>' : '';

    return '<div class="' + cls.join(' ') + '" data-idx="' + p.idx + '">' +
      '<div class="sd-av"><b>' + esc(String(p.name || '?').slice(0, 1)) + '</b>' + betBadge + '</div>' +
      '<div class="sd-nm">' + esc(p.name) + '</div>' +
      '<div class="sd-chips">🪙 ' + fmt(p.chips) + '</div>' +
      '<div class="sd-seatcards">' + cards + '</div>' +
      tag + winBadge +
    '</div>';
  }

  function phaseText(V) {
    if (V.phase === 'reveal') {
      var s = secsUntil(V.revealUntil);
      return '공개할 카드 1장을 고르세요' + (s ? ' · <b>' + s + '초</b>' : '');
    }
    if (V.phase === 'bet') {
      var t = V.players[V.turn];
      return (t ? esc(t.name) + ' 베팅 중' : '베팅 중') + ' · 기준 ' + fmt(V.currentBet);
    }
    if (V.phase === 'redeal') return '🌀 구사! 판을 뒤집습니다';
    if (V.phase === 'showdown') return '👀 쇼다운 — 패를 공개합니다';
    if (V.phase === 'over') return '판 종료';
    return '준비 중';
  }

  function renderTable() {
    var root = M.root;
    if (!root) return;
    var V = currentView();
    if (!V) {
      root.innerHTML = '<div class="sd sd-table"><p class="sd-note">판 정보를 기다리는 중…</p></div>';
      M.tableSig = '';
      return;
    }
    var n = net();
    var me = V.players[V.myIdx] || V.players[0] || null;
    var opps = V.players.filter(function (p) { return p.idx !== V.myIdx; });
    var myTurn = V.phase === 'bet' && V.turn === V.myIdx && me && !me.folded && !me.out;
    if (myTurn && isGuest()) {
      if (n.actSent && V.turn !== V.myIdx) n.actSent = '';
      if (n.actSent) myTurn = false;
    }
    var revealMine = V.phase === 'reveal' && me && me.pick < 0 && !me.done;
    /* ⚡ 렌더 서명 — 화면에 나올 내용이 그대로면 DOM을 다시 그리지 않습니다 */
    var sig = [M.ranksOpen ? 1 : 0, M.skinOpen ? 1 : 0, myTurn ? 1 : 0, revealMine ? 1 : 0,
      mySkinId(), n.actSent || '', JSON.stringify(V)].join('|');
    if (sig === M.tableSig && root.querySelector('.sd-table')) return;
    M.tableSig = sig;
    var need = me ? Math.max(0, V.currentBet - me.bet) : 0;
    var modeTxt = (V.online ? '🌐 온라인 ' : '🤖 AI ') + V.players.length + '인전';

    var myTag = '';
    if (me && me.handName) {
      myTag = '<span class="sd-mytag' + (me.note ? ' sp' : '') + '">' + esc(me.handName) +
        (me.note ? '<i>' + esc(me.note) + '</i>' : '') + '</span>';
    }

    var mySkin = mySkinId();
    var myCards = '';
    if (me) {
      var cs = (me.cards && me.cards.length) ? me.cards : (n.hand && n.hand.length ? n.hand : []);
      myCards = cs.map(function (c, i) {
        if (revealMine) {
          return '<button class="sd-pickbtn" data-pick="' + i + '" type="button">' + faceHtml(c, 'big', mySkin) +
            '<span class="sd-pickcover">이 카드 공개</span></button>';
        }
        var on = (me.pick === i && V.phase !== 'over') ? ' chosen' : '';
        return faceHtml(c, 'big' + on, mySkin);
      }).join('') || (backHtml('big', mySkin) + backHtml('big', mySkin));
    }

    /* 베팅 버튼 */
    var actBtns = '';
    if (myTurn && me) {
      var raisesLeft = (me.raises || 0) < MAX_RAISE;
      var bingTo = targetFor('bing', V, me.bet, me.chips);
      var ddTo = targetFor('ddadang', V, me.bet, me.chips);
      var halfTo = targetFor('half', V, me.bet, me.chips);
      var b = [];
      if (need <= 0) b.push({ k: 'check', t: '체크', a: 0, dis: false });
      if (need > 0) b.push({ k: 'call', t: '콜', a: Math.min(need, me.chips), dis: false });
      b.push({ k: 'bing', t: '삥', a: bingTo - me.bet, dis: !raisesLeft || bingTo <= V.currentBet });
      b.push({ k: 'ddadang', t: '따당', a: ddTo - me.bet, dis: !raisesLeft || ddTo <= V.currentBet });
      b.push({ k: 'half', t: '하프', a: halfTo - me.bet, dis: !raisesLeft || halfTo <= V.currentBet });
      b.push({ k: 'die', t: '다이', a: 0, dis: false });
      actBtns = b.map(function (x) {
        return '<button class="sd-act' + (x.k === 'die' ? ' die' : '') + (x.k === 'ddadang' ? ' hot' : '') + '" data-bet="' + x.k + '"' +
          (x.dis ? ' disabled' : '') + ' type="button">' + x.t +
          (x.a > 0 ? '<i>+' + fmt(x.a) + '</i>' : '') + '</button>';
      }).join('');
      var secs = secsUntil(V.turnUntil);
      var dur = secs > 0 ? (secs * 1000) : 0;
      actBtns += '<span class="sd-timer" style="--d:' + dur + 'ms"></span>';
    } else {
      var waitTxt = '';
      if (V.phase === 'reveal') waitTxt = revealMine ? '카드를 골라 주세요' : '모두의 선택을 기다리는 중…';
      else if (V.phase === 'bet') {
        var t2 = V.players[V.turn];
        waitTxt = (isGuest() && n.actSent) ? '전달 중…' : (t2 ? esc(t2.name) + ' 님 차례' : '…');
      }
      else if (V.phase === 'redeal' || V.phase === 'showdown') waitTxt = '…';
      actBtns = '<span class="sd-waitline">' + waitTxt + '</span>';
    }

    /* 결과 배너 */
    var resultBox = '';
    if (V.result) {
      var r = V.result;
      var won = !!r.won;
      var head = r.uncontested ? '🏆 ' + (won ? '승리! (모두 다이)' : '패배 (모두 다이)') : (won ? '🏆 승리!' : '💀 패배');
      var rows = (r.handNames || []).map(function (h) {
        return '<span class="' + (h.win ? 'w' : '') + (h.me ? ' me' : '') + '">' +
          esc(h.name) + ' <b>' + esc(h.hand) + '</b>' + (h.note ? ' <i>' + esc(h.note) + '</i>' : '') + '</span>';
      }).join('');
      var btns = '';
      if (V.online) {
        if (V.isHost) {
          btns = '<button class="sd-btn gold" data-act="next" type="button">다음 판 ▶</button>' +
            '<button class="sd-btn" data-act="room" type="button">대기실로</button>';
        } else {
          btns = '<button class="sd-btn" data-act="leave" type="button">방 나가기</button>';
        }
      } else {
        btns = '<button class="sd-btn gold" data-act="next" type="button">다음 판 ▶</button>' +
          '<button class="sd-btn" data-act="leave" type="button">나가기</button>';
      }
      resultBox = '<div class="sd-result ' + (won ? 'win' : 'lose') + '">' +
        '<div class="sd-rhead">' + head + '</div>' +
        (me && me.handName ? '<div class="sd-rmy">내 패 <b>' + esc(me.handName) + '</b></div>' : '') +
        '<div class="sd-rlist">' + rows + '</div>' +
        '<div class="sd-rrw">판돈 ' + fmt(r.pot || 0) + '칩' + (r.reward ? ' · <i class="jade" aria-hidden="true"></i> +' + fmt(r.reward) : '') + '</div>' +
        '<div class="sd-rbtns">' + btns + '</div>' +
      '</div>';
    }

    var logLines = (V.log || []).map(function (s) { return '<span>' + esc(s) + '</span>'; }).join('');

    root.innerHTML =
      '<div class="sd sd-table">' +
        '<div class="sd-bar">' +
          '<span class="sd-pill mode">' + modeTxt + (V.online ? ' · ' + esc(V.code) : '') + '</span>' +
          '<span class="sd-pill pot">🪙 판돈 <b>' + fmt(V.pot) + '</b></span>' +
          '<span class="sd-pill gem"><i class="jade" aria-hidden="true"></i> <b>' + fmt(gems()) + '</b></span>' +
          '<span class="sd-sp"></span>' +
          '<button class="sd-mini sd-skinbtn" type="button" data-act="skin-open">🎨 카드 스킨</button>' +
          '<button class="sd-mini" data-act="ranks" type="button">족보표</button>' +
          '<button class="sd-mini" data-act="leave" type="button">' + (V.online ? '나가기' : '나가기') + '</button>' +
        '</div>' +
        '<div class="sd-stage">' +
          '<div class="sd-felt">' +
            '<div class="sd-opps">' + opps.map(function (p) { return seatHtml(p, V); }).join('') + '</div>' +
            '<div class="sd-center">' +
              '<div class="sd-pot"><b>' + fmt(V.pot) + '</b><i>판돈</i></div>' +
              '<div class="sd-phase">' + phaseText(V) + '</div>' +
            '</div>' +
            (V.shout ? '<div class="sd-shout">섯다!<b>' + esc(V.shout) + '</b></div>' : '') +
            resultBox +
          '</div>' +
        '</div>' +
        '<div class="sd-mine' + (myTurn ? ' turn' : '') + '">' +
          '<div class="sd-mehead">' +
            '<span class="sd-mav">' + esc(String((me && me.name) || '?').slice(0, 1)) + '</span>' +
            '<span class="sd-mmeta"><b>' + esc((me && me.name) || '나') + '</b>' +
              '<i>🪙 ' + fmt(me ? me.chips : 0) + (me && me.bet ? ' · 베팅 ' + fmt(me.bet) : '') + '</i></span>' +
            myTag +
          '</div>' +
          '<div class="sd-mycards">' + myCards + '</div>' +
        '</div>' +
        '<div class="sd-acts">' + actBtns + '</div>' +
        '<div class="sd-log">' + logLines + '</div>' +
        (M.ranksOpen ? ranksPanelHtml() : '') +
        (M.skinOpen ? skinPickerHtml() : '') +
      '</div>';

    /* 이벤트 */
    $$('[data-pick]', root).forEach(function (b) {
      b.addEventListener('click', function () {
        var idx = num(b.getAttribute('data-pick'));
        if (isGuest()) {
          guestSend({ t: 'pick', idx: idx });
          net().pickSent = V.gid + ':' + V.handNo;
          ui('tap');
          renderTable();
        } else {
          pickReveal(V.myIdx, idx);
        }
      });
    });
    $$('[data-bet]', root).forEach(function (b) {
      b.addEventListener('click', function () {
        var kind = b.getAttribute('data-bet');
        if (isGuest()) {
          guestSend({ t: 'act', a: kind });
          net().actSent = V.gid + ':' + V.handNo + ':' + V.turn + ':' + V.currentBet;
          ui('tap');
          renderTable();
        } else {
          doBet(V.myIdx, kind);
        }
      });
    });
    var rk = $('[data-act="ranks"]', root);
    if (rk) rk.addEventListener('click', function () { M.ranksOpen = !M.ranksOpen; renderTable(); });
    $$('[data-act="next"]', root).forEach(function (nx) {
      nx.addEventListener('click', function () {
        ui('tab');
        if (isHost()) hostNextHand(); else nextHand();
      });
    });
    $$('[data-act="room"]', root).forEach(function (rm) {
      rm.addEventListener('click', function () { ui('tab'); hostBackToRoom(); });
    });
    $$('[data-act="leave"]', root).forEach(function (lv) {
      lv.addEventListener('click', function () {
        ui('tap');
        if (V.online) {
          if (window.confirm('방을 나갈까요? 진행 중인 판은 사라집니다.')) leaveRoom(true);
        } else if (M.G && M.G.phase !== 'over' && M.G.phase !== 'idle') {
          if (window.confirm('게임을 나갈까요? 진행 중인 판은 사라집니다.')) { clearTimers(); M.G = null; M.view = 'lobby'; renderLobby(); }
        } else {
          clearTimers(); M.G = null; M.view = 'lobby'; renderLobby();
        }
      });
    });
    bindSkinUi(root);
  }

  /* ── 결과 (칩 소진) ───────────────────────────────── */
  function renderResult() {
    var root = M.root;
    if (!root) return;
    var r = M.result || {};
    root.innerHTML =
      '<div class="sd sd-resultview">' +
        '<div class="sd-rv-hero">🪙</div>' +
        '<h3 class="sd-rv-title">칩을 모두 잃었어요</h3>' +
        '<p class="sd-rv-sub">' + esc(r.mode || '') + ' · ' + fmt(r.hands || 0) + '판 진행</p>' +
        '<div class="sd-rv-grid">' +
          '<div><b>' + fmt(r.wins || 0) + '</b><i>승리</i></div>' +
          '<div><b>' + fmt(r.losses || 0) + '</b><i>패배</i></div>' +
          '<div><b><i class="jade" aria-hidden="true"></i> ' + fmt(r.earned || 0) + '</b><i>획득 은하옥</i></div>' +
        '</div>' +
        '<div class="sd-rv-btns">' +
          (r.online ? '' : '<button class="sd-btn gold" id="sdAgain" type="button">다시 앉기</button>') +
          '<button class="sd-btn" id="sdToLobby" type="button">로비로</button>' +
        '</div>' +
      '</div>';
    var ag = $('#sdAgain', root);
    if (ag) ag.addEventListener('click', function () { ui('tab'); startAi(M.lastAi || 2); });
    var lb = $('#sdToLobby', root);
    if (lb) lb.addEventListener('click', function () {
      ui('tab');
      clearTimers();
      M.G = null;
      M.result = null;
      M.view = 'lobby';
      renderLobby();
    });
  }

  /* ══════════════════ 페이지 정리 · 공개 API ══════════════════ */
  function onPageHide() {
    var n = M.net;
    if (!n || !n.code) return;
    if (n.mode === 'host') fbDelBeacon(roomPath(n.code));
    else if (n.mode === 'guest') {
      fbDelBeacon(roomPath(n.code) + '/hands/' + n.pid);
      fbDelBeacon(roomPath(n.code) + '/seen/' + n.pid);
    }
  }

  function mount(container, bridge) {
    M.root = container || null;
    B = bridge || window.GachaEarnBridge || null;
    M.view = 'lobby';
    M.G = null;
    M.net = null;
    M.result = null;
    M.ranksOpen = false;
    M.skinOpen = false;
    M.tableSig = '';
    if (!M.root) return;
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('beforeunload', onPageHide);
    net();
    renderLobby();
  }

  function teardown() {
    window.removeEventListener('pagehide', onPageHide);
    window.removeEventListener('beforeunload', onPageHide);
    clearTimers();
    var n = M.net;
    if (n && n.code) {
      if (n.mode === 'host') fbDelBeacon(roomPath(n.code));
      else if (n.mode === 'guest') {
        try {
          fetch(fbUrl(roomPath(n.code) + '/inbox/' + n.pid + '/' + msgKey()), {
            method: 'PUT', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ t: 'leave' }), keepalive: true
          }).catch(function () {});
        } catch (e) {}
        fbDelBeacon(roomPath(n.code) + '/hands/' + n.pid);
        fbDelBeacon(roomPath(n.code) + '/seen/' + n.pid);
      }
    }
    stopLoops();
    M.net = null;
    M.G = null;
    M.root = null;
    M.skinOpen = false;
    M.view = 'lobby';
    M.tableSig = '';
  }

  window.GachaSeotda = {
    mount: mount,
    teardown: teardown,
    isActive: function () { return !!M.root; },
    /* 검증용 */
    debug: function () {
      var G = M.G;
      return {
        view: M.view,
        game: G ? {
          phase: G.phase, handNo: G.handNo, pot: G.pot, turn: G.turn,
          players: G.players.map(function (p) {
            return { n: p.name, c: p.chips, b: p.bet, f: p.folded, cards: p.cards.map(function (x) { return x.month + x.type.charAt(0); }), h: p.hand ? p.hand.name : '' };
          })
        } : null,
        net: M.net ? { mode: M.net.mode, code: M.net.code, players: M.net.players.length, myIndex: M.net.myIndex, state: !!M.net.state } : null
      };
    },
    /* 족보 판정 단독 확인 */
    judge: function (a, b) {
      return evalPair({ month: a[0], type: a[1] || 'yeol' }, { month: b[0], type: b[1] || 'yeol' });
    }
  };
})();
