/* =============================================================================
 *  js/onecard.js  ·  🃏 원카드 — AI 대결 + 온라인 친구 대결 (Firebase RTDB 릴레이)
 * -----------------------------------------------------------------------------
 *  · 표준 원카드: 같은 무늬 / 같은 숫자, 7 = 무늬 변경(선택), J = 점프,
 *    Q = 방향 전환, K = 한 번 더, 공격 카드(2 +2 · A +3 · ♠A +5 · 조커 +5/+7)
 *    누적 및 방어, 🃏 원카드! 선언(미선언 시 +2장 페널티), 손패 0장 = 승리
 *  · 🤖 AI 2/3/4인전 — 승리 보상 +20 / +30 / +45 <i class="jade" aria-hidden="true"></i>
 *  · 🌐 온라인 대결 — /gacha/onecardRooms/{code} 방 · 방장 권위 릴레이
 *    2인 이상 1등 승리 +50 <i class="jade" aria-hidden="true"></i> (saveState immediate 로 즉시 서버 저장)
 *  · 📍 방 만들 때 위치 공개(선택) → 5km 안의 친구가 주변 방 목록에서 바로 입장
 *
 *  의존: window.GachaFB (js/fb.js), GachaEarnBridge (js/app.js 가 주입)
 * ========================================================================== */
(function () {
  'use strict';

  /* ══════════════════ 공용 유틸 ══════════════════ */
  var FB = window.GachaFB || null;
  var ROOT = '/onecardRooms';

  var ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  function rndCode(n) {
    var s = '';
    for (var i = 0; i < (n || 6); i++) s += ALPHA.charAt(Math.floor(Math.random() * ALPHA.length));
    return s;
  }
  function uid() { return 'p' + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-3); }
  function key() { return ('0000000000000' + Date.now()).slice(-13) + '-' + Math.random().toString(36).slice(2, 6); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmt(n) { return Number(n || 0).toLocaleString('ko-KR'); }
  function rand(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

  /* Firebase REST — 폴링이 밀리지 않도록 모든 요청에 타임아웃(AbortController)을 둡니다 */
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
    var timer = setTimeout(function () { if (ctl) { try { ctl.abort(); } catch (e) {} } }, ms || 9000);
    return fetch(fbUrl(path, query), opt).then(function (r) {
      clearTimeout(timer);
      if (!r.ok) throw new Error('firebase ' + r.status);
      return r.text().then(function (t) { return t ? JSON.parse(t) : null; });
    }, function (err) {
      clearTimeout(timer);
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

  /* ══════════════════ 카드 ══════════════════ */
  var SUITS = {
    S: { sym: '♠', red: false, name: '스페이드' },
    H: { sym: '♥', red: true, name: '하트' },
    D: { sym: '♦', red: true, name: '다이아' },
    C: { sym: '♣', red: false, name: '클럽' },
    BJ: { sym: '★', red: false, name: '흑백 조커', joker: true },
    CJ: { sym: '★', red: true, name: '컬러 조커', joker: true }
  };
  var RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  var HAND_LIMIT = 15;
  /* 승리 보상 — 인원수 기준(AI·온라인 공통): 2인 +50 · 3인 +100 · 4인 +200 */
  var AI_REWARD = { 2: 50, 3: 100, 4: 200 };
  function rewardFor(n) { return AI_REWARD[n] || AI_REWARD[2]; }

  var cardSeq = 0;
  function makeDeck() {
    var deck = [];
    ['S', 'H', 'D', 'C'].forEach(function (s) {
      RANKS.forEach(function (r) { deck.push({ id: 'k' + (++cardSeq), suit: s, rank: r }); });
    });
    deck.push({ id: 'k' + (++cardSeq), suit: 'BJ', rank: 'JK' });
    deck.push({ id: 'k' + (++cardSeq), suit: 'CJ', rank: 'JK' });
    return deck;
  }
  function shuffle(a) {
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function cardName(c) {
    if (!c) return '';
    if (c.suit === 'BJ') return '흑백 조커';
    if (c.suit === 'CJ') return '컬러 조커';
    return SUITS[c.suit].name + ' ' + c.rank;
  }
  function attackOf(c) {
    if (!c) return 0;
    if (c.suit === 'BJ') return 5;
    if (c.suit === 'CJ') return 7;
    if (c.rank === '2') return 2;
    if (c.rank === 'A') return c.suit === 'S' ? 5 : 3;
    return 0;                     // K 는 공격이 아니라 '한 번 더'
  }
  function needsSuit(c) { return c.rank === '7' || c.suit === 'BJ' || c.suit === 'CJ'; }

  /* ── 🎨 카드 배경: 내가 뽑은 카드(계정 저장) ──────────────────── */
  function bgInfo() {
    var b = M.bridge;
    if (!b || !b.bgId || !b.bgCard) return null;
    var id = b.bgId();
    if (!id) return null;
    return b.bgCard(id);
  }
  function bgVar(bg) {
    if (!bg || !bg.src) return '';
    var u = String(bg.src);
    /* CSS 변수 안의 상대경로는 css/ 기준으로 풀리므로 절대 URL 로 바꿔 둡니다 */
    if (!/^(https?:|data:|blob:|\/)/i.test(u)) {
      try { u = new URL(u, document.baseURI).href; } catch (e) {}
    }
    u = u.replace(/"/g, '%22').replace(/'/g, '%27');
    return ' style="--ocbg:url(\'' + u + '\')"';
  }
  function bgLabel() {
    var bg = bgInfo();
    if (bg) return esc(bg.name) + ' <i>(' + esc(bg.grade) + ')</i>';
    return '기본 네온 트럼프';
  }

  /* ── 🎨 상대 스킨: 플레이어가 장착한 카드 id → 배경 정보 ──────────── */
  /* 카드 풀(data/pool.js)은 모든 접속자가 같은 데이터를 받으므로
   *  id 만 주고받아도 상대 스킨 그림을 그대로 그릴 수 있습니다. */
  function mySkinId() {
    var b = M.bridge;
    if (!b || !b.bgId) return '';
    try { return b.bgId() || ''; } catch (e) { return ''; }
  }
  function skinBg(id) {
    var b = M.bridge;
    if (!b || !b.bgCard || !id) return null;
    var bg = null;
    try { bg = b.bgCard(String(id)); } catch (e) { bg = null; }
    return (bg && bg.src) ? bg : null;
  }
  /* AI 스킨 후보: 카드 풀 전체에서 정적 이미지 카드만 (동영상 스킨 제외) */
  var SKIN_POOL = null;
  function skinPool() {
    if (SKIN_POOL && SKIN_POOL.length) return SKIN_POOL;
    var E = window.GachaEngine, out = [];
    if (E && E.POOL && E.POOL.length) {
      E.POOL.forEach(function (c) {
        if (!c || !c.id || c.deleted) return;
        if (c.mediaType === 'video') return;
        out.push(c.id);
      });
    }
    if (out.length) SKIN_POOL = out;
    return out;
  }
  function pickSkin(pool, used) {
    if (!pool || !pool.length) return '';
    var cand = pool.filter(function (id) { return !used[id]; });
    if (!cand.length) cand = pool;
    var id = rand(cand);
    used[id] = 1;
    return id;
  }
  function skinChip(bg) {
    if (!bg) return '';
    return '<span class="ocg-skin-chip" style="--sc:' + esc(bg.color || '#8b7dff') + '"' +
      ' title="카드 스킨 · ' + esc(bg.name) + ' (' + esc(bg.grade) + ')">' + esc(bg.grade) + '</span>';
  }
  /* 좌석에 보여 줄 상대 스킨 카드 뒷면 썸네일 (동영상 스킨은 등급 배지로만) */
  function skinPrev(bg) {
    if (!bg || bg.video) return '';
    return '<span class="ocg-skin-prev"' + bgVar(bg) + ' title="장착 스킨 · ' + esc(bg.name) + ' (' + esc(bg.grade) + ')"></span>';
  }

  function cardEl(card, opt) {
    opt = opt || {};
    var s = SUITS[card.suit] || SUITS.S;
    /* opt.bg 를 넘기면 그 스킨으로 그립니다(상대가 낸 카드 = 상대 스킨) */
    var bg = (opt.bg !== undefined) ? opt.bg : (opt.noBg ? null : bgInfo());
    var hasBg = !!(bg && bg.src);
    var cls = 'ocg-card' + (s.red ? ' red' : '') + (s.joker ? ' joker' : '');
    if (hasBg) cls += ' has-bg' + (bg.video ? (opt.live ? ' has-vid' : ' vid-fallback') : '');
    if (opt.cls) cls += ' ' + opt.cls;
    if (opt.play) cls += ' is-play';
    if (opt.dead) cls += ' is-dead';
    var layer = '';
    if (hasBg) {
      layer = (bg.video && opt.live)
        ? '<video class="ocg-bg" muted autoplay loop playsinline preload="metadata" src="' + esc(bg.src) + '"></video>'
        : '<span class="ocg-bg"></span>';
    }
    var inner;
    if (s.joker) {
      inner = '<span class="ocg-jtag">JOKER</span>' +
        '<span class="ocg-pip">★</span>' +
        '<span class="ocg-jval">+' + (card.suit === 'BJ' ? 5 : 7) + '</span>';
    } else {
      inner = '<span class="ocg-corner tl"><b>' + card.rank + '</b><i>' + s.sym + '</i></span>' +
        '<span class="ocg-pip">' + s.sym + '</span>' +
        '<span class="ocg-corner br"><b>' + card.rank + '</b><i>' + s.sym + '</i></span>';
    }
    return '<div class="' + cls + '"' + (opt.attr || '') + (hasBg ? bgVar(bg) : '') + '>' + layer + inner + '</div>';
  }
  function cardBack(cls, bgOpt) {
    var bg = (bgOpt !== undefined) ? bgOpt : bgInfo();
    var hasBg = !!(bg && bg.src && !bg.video);
    return '<div class="ocg-card back ' + (cls || '') + (hasBg ? ' back-bg' : '') + '"' +
      (hasBg ? bgVar(bg) : '') + '></div>';
  }

  /* ══════════════════ AI 캐릭터 ══════════════════ */
  var CHARS = [
    {
      id: 'youngjun', name: '영준', initial: '영', tag: '공격형', style: 'aggressive', hue: 340,
      lines: {
        play: ['간다!', '이걸로 가자', '한 장 갈게'],
        attack: ['{n}장 받아가!', '공격이다!', '이건 좀 아플걸?'],
        defend: ['막아보지!', '안 받아!'],
        hit: ['크윽…', '받지 뭐'],
        onecard: ['원카드!', '한 장 남았다!'],
        win: ['이겼다!', '오늘은 내가 이긴다'],
        lose: ['다음엔 안 봐준다', '한 판 더!'],
        skip: ['점프!', '건너뛰고'],
        reverse: ['방향 바꾼다!'],
        again: ['한 번 더!', '한 장 더 간다']
      }
    },
    {
      id: 'junyoung', name: '준영', initial: '준', tag: '신중형', style: 'cautious', hue: 158,
      lines: {
        play: ['음… 이걸로', '차분히 갈게요', '이 카드요'],
        attack: ['죄송해요, {n}장이요', '{n}장 드릴게요'],
        defend: ['이걸로 막을게요', '아직 여유 있어요'],
        hit: ['아이코…', '많이 아프네요'],
        onecard: ['원카드요', '한 장 남았어요'],
        win: ['감사합니다', '차분하게 이겼네요'],
        lose: ['다음엔 더 차분히', '아쉬워요'],
        skip: ['한 분 쉬세요'],
        reverse: ['방향 바꿀게요'],
        again: ['한 번 더 갈게요']
      }
    },
    {
      id: 'bojun', name: '보준', initial: '보', tag: '눈치형', style: 'sharp', hue: 210,
      lines: {
        play: ['읽혔네요', '이쪽이겠죠', '한 수'],
        attack: ['{n}장 드릴게요', '계산된 공격이에요'],
        defend: ['예상했어요', '막을 수 있어요'],
        hit: ['계산 밖이네…', '받겠습니다'],
        onecard: ['원카드!', '한 장 남았습니다'],
        win: ['읽었습니다', '예상대로네요'],
        lose: ['한 수 배웠어요', '이번엔 넘어가죠'],
        skip: ['먼저 가세요'],
        reverse: ['방향을 바꿉니다'],
        again: ['한 번 더 두죠']
      }
    }
  ];
  /** 🤖 AI 캐릭터 순서 — 내 닉네임과 같은 이름은 맨 뒤로 (본인과 겹치지 않게) */
  function aiCharIds() {
    var my = String(nick() || '').trim();
    var list = M.aiChars.slice();
    if (!my) return list;
    var other = list.filter(function (id) { return charById(id).name !== my; });
    var same = list.filter(function (id) { return charById(id).name === my; });
    return other.concat(same);
  }
  function charById(id) {
    for (var i = 0; i < CHARS.length; i++) if (CHARS[i].id === id) return CHARS[i];
    return CHARS[0];
  }

  /* ══════════════════ 모듈 상태 ══════════════════ */
  var M = {
    root: null, bridge: null, view: 'home',
    aiCount: 2, aiChars: ['youngjun', 'junyoung', 'bojun'],
    G: null,                 // 로컬 세션(AI) · 방장 세션(온라인)
    net: null,
    timer: null, sayTimers: [],
    seen: { top: null, hand: 0, pending: 0 },
    onlineNick: '',
    lastTableSig: '', handFit: null
  };
  function net() {
    if (!M.net) {
      M.net = {
        mode: 'idle',           // idle | host | guest
        pid: '', code: '', hostPid: '', myName: '', myIndex: 0, max: 4,
        players: [], status: 'entry', gid: 0, seq: 0, state: null, hand: [],
        poll: null, beat: null, miss: 0, tick: 0,
        geo: null, publish: true, nearby: [], nearbyState: 'idle', nearbyMsg: '',
        onlyNear: true, lastHandKey: '',
        joining: false, busy: false
      };
    }
    return M.net;
  }

  function toast(msg, kind) {
    if (M.bridge && M.bridge.toast) M.bridge.toast(msg, kind);
  }
  function gems() { return M.bridge && M.bridge.gems ? M.bridge.gems() : 0; }
  function addGems(n) { if (M.bridge && M.bridge.addGems) M.bridge.addGems(n); }
  /* ⚔️🃏 전적 — app.js 브리지 (직전 판 · 통산 승패) */
  function recordPlayResult(info) { if (M.bridge && M.bridge.recordResult) M.bridge.recordResult('onecard', info); }
  function playStatHtml() { return (M.bridge && M.bridge.statsHtml) ? M.bridge.statsHtml('onecard') : ''; }
  function modeLabel(online, players) { return (online ? '온라인 ' : 'AI ') + Math.max(2, players || 2) + '인전'; }
  function nick() {
    if (onlineNick()) return onlineNick();
    if (M.bridge && M.bridge.nick) return M.bridge.nick() || '플레이어';
    return '플레이어';
  }
  function onlineNick() { return (M.onlineNick || '').trim().slice(0, 10); }

  /* ══════════════════ 원카드 엔진 (AI · 방장 공용) ══════════════════ */
  function gAliveIdx(g) {
    var a = [];
    for (var i = 0; i < g.players.length; i++) if (!g.players[i].out) a.push(i);
    return a;
  }
  function gAlive(g) { return gAliveIdx(g).length; }
  function gLog(g, t) {
    g.log.push(t);
    if (g.log.length > 40) g.log.shift();
  }
  function gStep(g, from, steps) {
    var total = g.players.length, i = from;
    for (var s = 0; s < steps; s++) {
      for (var guard = 0; guard < total; guard++) {
        i = (i + g.dir + total) % total;
        if (!g.players[i].out) break;
      }
    }
    return i;
  }
  function gNeighbor(g, pi, fwd) {
    var dir = fwd ? g.dir : -g.dir;
    var total = g.players.length, i = pi;
    for (var n = 0; n < total; n++) {
      i = (i + dir + total) % total;
      if (!g.players[i].out) return g.players[i];
    }
    return g.players[pi];
  }
  function gSuitCount(g, pi, suit) {
    if (!suit || suit === 'BJ' || suit === 'CJ') return 0;
    var n = 0;
    g.players[pi].hand.forEach(function (c) { if (c.suit === suit) n++; });
    return n;
  }
  function gMajority(g, pi) {
    /* 7·조커는 무늬를 바꾸는 카드라 세지 않고, 실제로 들고 있는 일반 카드가 많은 무늬로 */
    var cnt = { S: 0, H: 0, D: 0, C: 0 }, total = 0;
    g.players[pi].hand.forEach(function (c) {
      if (!cnt.hasOwnProperty(c.suit) || c.rank === '7') return;
      cnt[c.suit]++;
      total++;
    });
    var best = 'S', max = -1;
    ['S', 'H', 'D', 'C'].forEach(function (s) {
      if (cnt[s] > max) { max = cnt[s]; best = s; }
    });
    if (max > 0 || total > 0) return best;
    /* 남은 카드가 7·조커뿐이면 전체 기준 */
    var best2 = 'S', max2 = -1;
    ['S', 'H', 'D', 'C'].forEach(function (s) {
      var n = gSuitCount(g, pi, s);
      if (n > max2) { max2 = n; best2 = s; }
    });
    return best2;
  }
  function gReshuffle(g) {
    if (g.discard.length <= 1) return false;
    var top = g.discard.pop();
    var rest = g.discard.splice(0, g.discard.length);
    g.deck = shuffle(g.deck.concat(rest));
    g.discard = [top];
    gLog(g, '덱이 떨어져 버린 카드를 다시 섞었어요');
    return true;
  }
  function gDraw(g, pi, n) {
    var p = g.players[pi], got = 0;
    for (var i = 0; i < n; i++) {
      if (!g.deck.length && !gReshuffle(g)) break;
      var c = g.deck.pop();
      if (!c) break;
      p.hand.push(c); got++;
    }
    if (p.hand.length > 1) p.declared = false;
    if (got && window.Sound) window.Sound.uno.draw();
    return got;
  }
  function gBust(g, pi) {
    var p = g.players[pi];
    if (p.hand.length >= HAND_LIMIT && !p.out) {
      p.out = true;
      gLog(g, (p.human ? '나' : p.name) + ' 파산! (' + HAND_LIMIT + '장 이상)');
      return true;
    }
    return false;
  }
  function gRanking(g) {
    var rows = g.players.map(function (p, i) { return { i: i, name: p.name, human: !!p.human, count: p.hand.length, out: !!p.out }; });
    rows.sort(function (a, b) {
      if (a.out !== b.out) return a.out ? 1 : -1;
      return a.count - b.count;
    });
    return rows;
  }
  function gEnd(g, winner) {
    g.status = 'over';
    g.winner = winner == null ? null : winner;
    g.awaitDeclare = null;
    g.ranking = gRanking(g);
    if (winner != null) {
      var p = g.players[winner];
      gLog(g, (p.human ? '나' : p.name) + ' 승리!');
    } else {
      gLog(g, '게임 종료');
    }
    if (window.Sound) window.Sound.uno.result(winner != null && !!g.players[winner].human);
    var w = winner != null ? g.players[winner] : null;
    var meWin = !!(w && w.human);
    var myReward = meWin ? rewardFor(g.players.length) : 0;
    if (window.GachaLog) {
      var me = g.players[0] || {};
      window.GachaLog('onecard',
        '🃏 원카드 ' + g.players.length + '인 ' + (g.online ? '온라인' : 'AI') + ' · ' +
          (meWin ? '🏆 나 승리' : (w ? '💀 패배 (' + w.name + ' 승리)' : '🤝 무승부')) +
          (myReward ? ' · <i class="jade" aria-hidden="true"></i> +' + myReward : ''),
        {
          mode: g.online ? 'online' : 'ai', players: g.players.length,
          modeLabel: modeLabel(g.online, g.players.length),
          code: g.online ? ((net() && net().code) || '') : '',
          won: meWin, winner: w ? (w.human ? '나' : w.name) : null,
          gems: myReward, skin: me.skin || ''
        });
    }
    /* 전적: 한 판당 1번만 기록 (승리·패배 모두) */
    if (!g.statDone) {
      g.statDone = true;
      recordPlayResult({ win: meWin, mode: modeLabel(g.online, g.players.length), reward: myReward });
    }
  }
  function gCanPlay(g, card) {
    if (!card) return false;
    var top = g.discard[g.discard.length - 1];
    if (card.suit === 'BJ' || card.suit === 'CJ') return true;
    if (card.suit === g.activeSuit) return true;
    if (top && top.rank !== 'JK' && card.rank === top.rank) return true;
    return false;
  }
  function gAdvance(g, pi, card) {
    var step = 1;
    if (card.rank === 'J') step = 2;
    else if (card.rank === 'Q') {
      g.dir *= -1;
      if (gAlive(g) === 2) step = 0;
    } else if (card.rank === 'K') step = 0;       // 한 번 더
    g.turn = step === 0 ? pi : gStep(g, pi, step);
  }
  function gInfoCard(card) {
    if (card.rank === 'J') return ' · 점프';
    if (card.rank === 'Q') return ' · 방향 전환';
    if (card.rank === 'K') return ' · 한 번 더';
    return '';
  }
  function say(g, pi, kind, n) {
    var p = g.players[pi];
    if (!p || p.human || !p.char) return;
    var arr = p.char.lines[kind];
    if (!arr || !arr.length) return;
    p.say = rand(arr).replace('{n}', n == null ? '' : n);
    clearTimeout(p.sayTimer);
    p.sayTimer = setTimeout(function () {
      if (p) p.say = null;
      if (M.view === 'table' && M.G === g) renderTable();
    }, 2600);
  }

  /** 카드 내기 — 'illegal' | 'end' | 'await' | 'ok' */
  function gPlay(g, pi, card, suit) {
    var p = g.players[pi];
    if (!p || p.out) return 'illegal';
    var idx = -1;
    for (var i = 0; i < p.hand.length; i++) if (p.hand[i].id === card.id) { idx = i; break; }
    if (idx < 0) return 'illegal';
    if (!gCanPlay(g, card)) return 'illegal';
    if (g.pending > 0 && attackOf(card) === 0) return 'illegal';
    if (needsSuit(card) && ['S', 'H', 'D', 'C'].indexOf(suit) < 0) suit = gMajority(g, pi);

    p.hand.splice(idx, 1);
    g.discard.push(card);
    g.lastPlayed = card;
    g.lastPlayedBy = pi;          // 🎨 버림 더미 카드에 '낸 사람' 스킨을 입히기 위해 기록
    var atk = attackOf(card);
    if (atk > 0) g.pending += atk;
    g.activeSuit = needsSuit(card) ? suit : card.suit;
    gLog(g, (p.human ? '나' : p.name) + ' → ' + cardName(card) +
      (needsSuit(card) ? ' (' + SUITS[g.activeSuit].name + ')' : '') +
      (atk ? ' · 공격 +' + atk : '') + gInfoCard(card));
    if (window.Sound) window.Sound.uno.play(card);

    if (!p.human && !needsSuit(card) && Math.random() < 0.45) say(g, pi, 'play');

    if (p.hand.length === 0) { gEnd(g, pi); return 'end'; }

    if (p.hand.length === 1 && !p.declared) {
      if (p.human) {
        g.awaitDeclare = { pi: pi, card: card, until: g.online ? Date.now() + 9000 : 0 };
        return 'await';
      }
      if (Math.random() < 0.97) {
        p.declared = true;
        gLog(g, p.name + ': 원카드!');
        say(g, pi, 'onecard');
      } else {
        gLog(g, p.name + ': 원카드를 외치지 못해 2장');
        gDraw(g, pi, 2);
        if (gBust(g, pi)) {
          if (gAlive(g) <= 1) { var a = gAliveIdx(g); gEnd(g, a.length ? a[0] : null); return 'end'; }
        }
      }
    }

    gAdvance(g, pi, card);
    return 'ok';
  }

  /** 원카드 선언 처리 — shout=false 면 +2장 */
  function gResolveDeclare(g, shout) {
    var a = g.awaitDeclare;
    if (!a) return 'ok';
    g.awaitDeclare = null;
    var p = g.players[a.pi];
    if (shout) {
      p.declared = true;
      gLog(g, (p.human ? '나' : p.name) + ': 원카드!');
      if (window.Sound) window.Sound.uno.shout();
    } else {
      gLog(g, (p.human ? '나' : p.name) + ' 원카드 미선언 → 2장');
      gDraw(g, a.pi, 2);
      if (gBust(g, a.pi)) {
        if (gAlive(g) <= 1) { var al = gAliveIdx(g); gEnd(g, al.length ? al[0] : null); return 'end'; }
      }
    }
    gAdvance(g, a.pi, a.card);
    return 'ok';
  }

  function newGame(names, opts) {
    opts = opts || {};
    var deck = shuffle(makeDeck());
    /* 🎨 카드 스킨: 사람은 각자 장착한 스킨, AI 는 카드 풀에서 무작위로 한 벌 */
    var pool = skinPool();
    var used = {};
    var players = names.map(function (n) {
      var skin = n.skin || '';
      if (!skin) skin = n.human ? mySkinId() : pickSkin(pool, used);
      return {
        name: n.name, human: !!n.human, char: n.char || null, style: n.style || 'cautious',
        skin: skin, hand: [], out: false, declared: false, say: null, id: n.id || null
      };
    });
    for (var r = 0; r < 7; r++) {
      for (var i = 0; i < players.length; i++) players[i].hand.push(deck.pop());
    }
    var top = null;
    for (var t = 0; t < deck.length; t++) {
      var c = deck.pop();
      if (['3', '4', '5', '6', '8', '9', '10'].indexOf(c.rank) >= 0) { top = c; break; }
      deck.unshift(c);
    }
    if (!top) top = deck.pop();
    var g = {
      gid: opts.gid || Date.now(),
      online: !!opts.online,
      players: players, deck: deck, discard: [top],
      turn: 0, dir: 1, activeSuit: top.suit, pending: 0,
      status: 'playing', lastPlayed: top, lastPlayedBy: null, awaitDeclare: null,
      winner: null, ranking: null, log: [], awarded: false
    };
    gLog(g, '게임 시작 · ' + players.length + '명 · ' + cardName(top) + '부터');
    if (opts.online) gLog(g, '방 코드 ' + opts.code + ' · 실시간 동기화');
    return g;
  }

  /* ══════════════════ AI 사고 ══════════════════ */
  /** 공격 방어 — 필요한 만큼만 쓰고 큰 공격 카드는 반격용으로 아낀다 */
  function pickDefense(g, pi, defs) {
    var p = g.players[pi];
    var sorted = defs.slice().sort(function (a, b) {
      var d = attackOf(a) - attackOf(b);
      if (d) return d;
      return gSuitCount(g, pi, b.suit) - gSuitCount(g, pi, a.suit);
    });
    var next = gNeighbor(g, pi, true);
    var nextN = next.hand.length;
    /* 다음 사람이 1~2장이면 확실하게 끊는다 (큰 공격 카드로 마무리) */
    if (nextN <= 2) return sorted[sorted.length - 1];
    if (p.style === 'aggressive' && nextN <= 4) return sorted[sorted.length - 1];
    /* 그 외에는 가장 약한 방어 카드로 막고, ♠A·조커 같은 강한 카드는 아껴둔다 */
    return sorted[0];
  }

  /** 낼 카드 선택 — ① 공격 타이밍 ② K/Q 연속 콤보 ③ 점프 ④ 7 무늬 전환 ⑤ 무늬 유지 */
  function pickPlay(g, pi, plays) {
    var p = g.players[pi];
    var next = gNeighbor(g, pi, true), prev = gNeighbor(g, pi, false);
    var nextN = next.hand.length, prevN = prev.hand.length;
    var alive = gAlive(g);
    var myN = p.hand.length;
    var majority = gMajority(g, pi);
    var majCount = gSuitCount(g, pi, majority);
    var urgent = nextN <= 2, threat = nextN <= 3;          // 다음 사람 손패가 1~2 / 1~3장
    var atkCount = p.hand.filter(function (x) { return attackOf(x) > 0; }).length;
    var scout = p.style === 'sharp' ? 1.2 : (p.style === 'cautious' ? 0.9 : 1.05);
    var best = null, bestScore = -1e9;

    plays.forEach(function (c) {
      var sc = Math.random() * 4;                            // 약간의 변칙성
      var atk = attackOf(c);
      var joker = (c.suit === 'BJ' || c.suit === 'CJ');

      /* ① 공격 카드 — 다음 사람이 적을수록 강하게 날린다 */
      if (atk > 0) {
        var base = 16 + atk * 2.6;
        if (urgent) base += 96 * scout;
        else if (threat) base += 54 * scout;
        else base += atkCount >= 3 ? 12 : -4;                // 많이 들고 있으면 털어내기
        if (joker) base -= 24;                               // 조커는 아껴둔다
        if (p.style === 'aggressive') base += 14;
        else if (p.style === 'cautious') base -= 8;
        sc += base;
      }

      /* ② K (한 번 더) — 연속으로 털어낼 수 있으면 최우선 */
      if (c.rank === 'K') {
        sc += 36 + (myN <= 4 ? 26 : 0) + (myN <= 2 ? 24 : 0);
      }

      /* ② Q (방향 전환) — 2인전에서는 '한 번 더', 3인 이상은 위험한 다음 사람을 피한다 */
      if (c.rank === 'Q') {
        if (alive === 2) sc += 36 + (myN <= 4 ? 26 : 0);
        else sc += (prevN >= 4 ? 16 : 2) + (urgent ? 10 : 0);
      }

      /* ③ 점프(J) — 다음 사람이 적으면 확실하게 끊는다 */
      if (c.rank === 'J') sc += urgent ? 90 * scout : (threat ? 42 * scout : 4);

      /* ④ 7 — 내 손패에서 가장 많은 무늬로 바꿔 다음 턴을 이어간다 */
      if (c.rank === '7') {
        sc += 10 + majCount * 4 + (myN <= 3 ? 10 : 0);
        if (majCount <= 1) sc -= 14;
      }

      /* ⑤ 조커 — 무늬·숫자 어디에나 붙는 만능이라 아껴둔다 */
      if (joker) sc -= 14;

      /* ⑥ 무늬 유지 — 같은 무늬를 이어서 낼 수 있는 카드 우선 */
      if (!joker && c.rank !== '7') {
        var same = gSuitCount(g, pi, c.suit) - 1;            // 이 카드를 빼고 남는 같은 무늬
        sc += same * 7;
        if (c.suit === majority) sc += 6;
        if (same === 0 && myN > 2) sc -= 5;                  // 무늬가 끊기는 수는 손해
      }

      if (sc > bestScore) { bestScore = sc; best = c; }
    });
    return best;
  }

  function aiTurn() {
    var g = M.G;
    if (!g || g.status !== 'playing' || g.awaitDeclare) return;
    var pi = g.turn;
    var p = g.players[pi];
    if (!p || p.human || p.out) return;

    var plays = p.hand.filter(function (c) { return gCanPlay(g, c); });
    var r;

    /* ① 공격 방어 */
    if (g.pending > 0) {
      var defs = plays.filter(function (c) { return attackOf(c) > 0; });
      if (defs.length) {
        var d = pickDefense(g, pi, defs);
        say(g, pi, 'defend');
        r = gPlay(g, pi, d, gMajority(g, pi));
        if (r === 'await') gResolveDeclare(g, true);
        return afterLocal();
      }
      var n = g.pending;
      g.pending = 0;
      gDraw(g, pi, n);
      gLog(g, p.name + ' ' + n + '장 받음');
      say(g, pi, 'hit');
      if (gBust(g, pi) && gAlive(g) <= 1) { var al = gAliveIdx(g); gEnd(g, al.length ? al[0] : null); return afterLocal(); }
      g.turn = gStep(g, pi, 1);
      return afterLocal();
    }

    /* ② 낼 카드 없음 → 1장 받고 턴 넘김 */
    if (!plays.length) {
      var got = gDraw(g, pi, 1);
      gLog(g, p.name + ' 카드 1장 받음');
      if (gBust(g, pi) && gAlive(g) <= 1) { var a2 = gAliveIdx(g); gEnd(g, a2.length ? a2[0] : null); return afterLocal(); }
      if (!got) { g.turn = gStep(g, pi, 1); return afterLocal(); }
      g.turn = gStep(g, pi, 1);
      return afterLocal();
    }

    /* ③ 카드 내기 */
    var choice = pickPlay(g, pi, plays);
    if (needsSuit(choice)) {
      say(g, pi, 'play');
      r = gPlay(g, pi, choice, gMajority(g, pi));
    } else {
      if (attackOf(choice) > 0) say(g, pi, 'attack', attackOf(choice));
      if (choice.rank === 'J') say(g, pi, 'skip');
      if (choice.rank === 'Q') say(g, pi, 'reverse');
      if (choice.rank === 'K') say(g, pi, 'again');
      r = gPlay(g, pi, choice);
    }
    if (r === 'await') gResolveDeclare(g, true);
    afterLocal();
  }

  function scheduleAI() {
    clearTimeout(M.timer);
    M.timer = setTimeout(aiTurn, 1000 + Math.random() * 350);   // 🐢 AI 턴 텀 상향
  }

  function afterLocal() {
    var g = M.G;
    if (!g) return;
    if (g.status === 'over') awardLocal();
    if (net().mode === 'host') hostBroadcast();
    if (M.view === 'table') renderTable();
    if (!g || g.status !== 'playing') return;
    if (g.awaitDeclare) { if (g.online) scheduleDeclareTimeout(); return; }
    if (!g.players[g.turn].human) scheduleAI();
  }

  /* ══════════════════ 보상 ══════════════════ */
  var AWARD_KEY = 'nebulaGacha.onecard.awards.v2';
  function awardOnce(id, amount) {
    var list = [];
    try { list = JSON.parse(localStorage.getItem(AWARD_KEY) || '[]') || []; } catch (e) { list = []; }
    if (list.indexOf(id) >= 0) return false;
    list.push(id);
    if (list.length > 40) list = list.slice(-40);
    try { localStorage.setItem(AWARD_KEY, JSON.stringify(list)); } catch (e) {}
    addGems(amount);
    return true;
  }
  function awardLocal() {
    var g = M.G;
    if (!g || g.awarded || g.status !== 'over') return;
    g.awarded = true;
    var isMe = g.winner === 0;
    if (!isMe) return;
    var amount = rewardFor(g.players.length);
    if (awardOnce(g.online ? 'on:' + net().code + ':' + g.gid : 'ai:' + g.gid, amount)) {
      g.rewardGot = amount;
      toast('🏆 원카드 승리! +' + fmt(amount) + ' 은하옥을 받았습니다', 'gold');
    }
  }

  /* ══════════════════ 렌더 ══════════════════ */
  function shell(inner, cls) {
    return '<div class="ocg ' + (cls || '') + '">' + inner + '</div>';
  }
  function gemsBadge() { return '<span class="ocg-gems"><i class="jade" aria-hidden="true"></i> <b>' + fmt(gems()) + '</b></span>'; }

  function render() {
    if (!M.root) return;
    if (M.view === 'home') renderHome();
    else if (M.view === 'online') renderOnline();
    else if (M.view === 'room') renderRoom();
    else if (M.view === 'table') renderTable();
  }

  /* ── 홈: 모드 선택 ───────────────────────────────────────────── */
  function renderHome() {
    var counts = [2, 3, 4].map(function (n) {
      return '<button class="ocg-chip' + (M.aiCount === n ? ' is-on' : '') + '" data-count="' + n + '" type="button">' +
        n + '인전<em>+' + AI_REWARD[n] + '<i class="jade" aria-hidden="true"></i></em></button>';
    }).join('');
    var roster = aiCharIds().slice(0, M.aiCount - 1).map(function (id) {
      var c = charById(id);
      return '<span class="ocg-foe" style="--h:' + c.hue + '"><i>' + c.initial + '</i>' + c.name +
        '<small>' + c.tag + '</small></span>';
    }).join('');

    M.root.innerHTML = shell(
      '<div class="ocg-head">' +
        '<span class="ocg-head-icon">🃏</span>' +
        '<div class="ocg-head-txt"><h3>원카드로 은하옥 벌기</h3>' +
        '<p>한 장 남기 전에 <b>원카드!</b> · 손패를 모두 내면 승리! 승리하면 <b><i class="jade" aria-hidden="true"></i> 은하옥</b>이 즉시 들어옵니다.</p></div>' +
        gemsBadge() +
      '</div>' +
      (playStatHtml() ? '<div class="ocg-playstat">' + playStatHtml() + '</div>' : '') +
      bgBarHTML() +

      '<div class="ocg-box">' +
        '<div class="ocg-box-head"><b>🤖 AI 플레이어 대결</b><span>승리 보상 <i class="jade" aria-hidden="true"></i></span></div>' +
        '<div class="ocg-chips">' + counts + '</div>' +
        '<div class="ocg-roster">' + roster + '<span class="ocg-foe me"><i>나</i>플레이어<small>도전자</small></span></div>' +
        '<button class="ocg-btn gold" id="ocgAiStart" type="button">🤖 AI와 대결 시작</button>' +
        '<p class="ocg-note">AI는 <b>영준(공격형) · 준영(신중형) · 보준(눈치형)</b>. 인원이 많을수록 보상이 커요.</p>' +
      '</div>' +

      '<button class="ocg-mode online" id="ocgGoOnline" type="button">' +
        '<span class="ocg-mode-emoji">🌐</span>' +
        '<span class="ocg-mode-body"><b>온라인 친구 대결</b><em>방 코드 · 5km 주변 방 · 1등 승리 +50~200<i class="jade" aria-hidden="true"></i></em></span>' +
        '<span class="ocg-mode-go">→</span>' +
      '</button>' +

      '<details class="ocg-rules">' +
        '<summary>📖 원카드 규칙 보기</summary>' +
        '<ul>' +
          '<li><b>내기</b> — 위 카드와 <b>같은 무늬</b> 또는 <b>같은 숫자</b>면 낼 수 있어요. 조커는 언제나 낼 수 있습니다.</li>' +
          '<li><b>7</b> — 무늬를 바꿉니다(4무늬 중 선택). <b>조커</b>도 무늬를 바꿉니다.</li>' +
          '<li><b>J</b> — 다음 사람 <b>점프</b> · <b>Q</b> — <b>방향 전환</b> · <b>K</b> — <b>한 번 더</b></li>' +
          '<li><b>공격</b> — 2 = +2 · A = +3 · ♠A = +5 · 흑백 조커 = +5 · 컬러 조커 = +7.<br>공격은 <b>누적</b>되며, 공격 카드로 <b>막거나</b> 모인 장수를 <b>모두 받아야</b> 해요.</li>' +
          '<li><b>원카드!</b> — 손에 1장이 남으면 <b>원카드!</b>를 외쳐야 해요. 잊으면 <b>2장 페널티</b>! (2장일 때 미리 외칠 수도 있어요)</li>' +
          '<li><b>승리</b> — 손패를 <b>0장</b>으로 만들면 승리! 15장이 넘으면 <b>파산</b>입니다.</li>' +
        '</ul>' +
      '</details>' +
      '<p class="ocg-foot"><i class="jade" aria-hidden="true"></i> 160 = 🎫 티켓 1장 · 보상은 서버에 즉시 저장됩니다</p>'
    );
    wire();
  }

  /* ── 온라인 로비 ─────────────────────────────────────────────── */
  function renderOnline() {
    var n = net();
    var counts = [2, 3, 4].map(function (v) {
      return '<button class="ocg-chip' + (n.max === v ? ' is-on' : '') + '" data-max="' + v + '" type="button">' + v + '인</button>';
    }).join('');

    M.root.innerHTML = shell(
      '<div class="ocg-backbar"><button class="ocg-back" id="ocgBackHome" type="button">← 처음으로</button>' + gemsBadge() + '</div>' +
      bgBarHTML() +

      '<div class="ocg-box">' +
        '<div class="ocg-box-head"><b>🌐 온라인 친구 대결</b><span>1등 승리 +' + rewardFor(n.max) + '<i class="jade" aria-hidden="true"></i> (' + n.max + '인)</span></div>' +
        '<label class="ocg-field">닉네임' +
          '<input class="ocg-input" id="ocgName" maxlength="10" placeholder="친구에게 보일 이름" value="' + esc(onlineNick() || nick()) + '" />' +
        '</label>' +
      '</div>' +

      '<div class="ocg-box">' +
        '<div class="ocg-box-head"><b>방 만들기</b><span>방 코드 6자리</span></div>' +
        '<div class="ocg-chips">' + counts + '</div>' +
        '<label class="ocg-check"><input type="checkbox" id="ocgPublish"' + (n.publish ? ' checked' : '') + ' />' +
          '<span>📍 주변(5km) 공개 방으로 열기</span></label>' +
        '<p class="ocg-note">위치 권한을 허용하면 <b>5km 안의 친구</b>가 주변 방 목록에서 이 방을 보고 바로 들어올 수 있어요. (거부해도 코드로 입장 가능)</p>' +
        '<button class="ocg-btn gold" id="ocgCreate" type="button"' + (n.busy ? ' disabled' : '') + '>방 만들기</button>' +
      '</div>' +

      '<div class="ocg-box">' +
        '<div class="ocg-box-head"><b>방 코드로 입장</b><span>6자리</span></div>' +
        '<div class="ocg-join">' +
          '<input class="ocg-input code" id="ocgCode" maxlength="6" placeholder="예: 7K2PQM" value="' + esc(n.codeInput || '') + '" />' +
          '<button class="ocg-btn" id="ocgJoin" type="button"' + (n.busy ? ' disabled' : '') + '>입장</button>' +
        '</div>' +
      '</div>' +

      '<div class="ocg-box" id="ocgNearbyBox">' + nearbyBoxHTML() + '</div>' +

      (n.busy ? '<p class="ocg-badge">연결 중…</p>' : '') +
      '<p class="ocg-foot">같은 방 코드를 가진 친구끼리 실시간으로 대결합니다 · 2인 이상 시작</p>'
    );
    wire();
  }

  /* 주변/대기방 목록 박스 (부분 갱신) */
  function nearbyBoxHTML() {
    var n = net();
    var head = '<div class="ocg-box-head"><b>📍 대기방 목록</b><span>' +
      (n.geo && n.onlyNear ? '5km 이내' : '열린 방') + '</span></div>';
    if (n.nearbyState === 'loading') return head + '<p class="ocg-note">주변 방을 찾는 중…</p>';
    if (n.nearbyState === 'error') {
      return head + '<p class="ocg-note">' + esc(n.nearbyMsg || '방 목록을 불러오지 못했어요.') + '</p>' +
        '<button class="ocg-btn" id="ocgNearby" type="button">다시 찾기</button>';
    }
    if (n.nearbyState !== 'done') {
      return head +
        '<button class="ocg-btn" id="ocgNearby" type="button">📍 내 위치로 5km 주변 방 찾기</button>' +
        '<p class="ocg-note">위치 권한을 허용하면 <b>5km 안</b>에서 대기 중인 친구의 방을 찾아 바로 들어갈 수 있어요.</p>';
    }
    var list;
    if (!n.nearby.length) {
      list = '<p class="ocg-note">' + (n.geo && n.onlyNear
        ? '지금 5km 안에 열린 방이 없어요. 방을 만들거나 방 코드로 들어가세요.'
        : '지금 열려 있는 방이 없어요. 방을 만들어 친구를 기다려 보세요.') + '</p>';
    } else {
      list = n.nearby.map(function (r) {
        return '<button class="ocg-room-item" data-join="' + esc(r.code) + '" type="button">' +
          '<span class="ocg-room-emoji">🃏</span>' +
          '<span class="ocg-room-body"><b>' + esc(r.hostName) + '의 방</b>' +
          '<em>' + r.playerCount + '/' + r.max + '명 대기 중 · ' + esc(r.code) + '</em></span>' +
          '<span class="ocg-room-dist">' + (r.dist != null ? fmtDist(r.dist) : '거리 정보 없음') + '</span>' +
        '</button>';
      }).join('');
    }
    return head + list +
      '<div class="ocg-nearby-foot">' +
        '<label class="ocg-check"><input type="checkbox" id="ocgOnlyNear"' + (n.onlyNear ? ' checked' : '') + ' />' +
        '<span>5km 이내만 보기</span></label>' +
        '<button class="ocg-mini" id="ocgNearby" type="button">새로고침</button>' +
      '</div>';
  }
  function fillNearbyBox() {
    if (!M.root) return;
    var box = M.root.querySelector('#ocgNearbyBox');
    if (!box) return;
    box.innerHTML = nearbyBoxHTML();
    wireNearby();
  }
  function wireNearby() {
    var n = net();
    if (!M.root) return;
    M.root.querySelectorAll('[data-join]').forEach(function (b) {
      b.addEventListener('click', function () {
        M.onlineNick = (M.root.querySelector('#ocgName') || {}).value || M.onlineNick;
        if (!onlineNick()) { toast('닉네임을 입력해 주세요', 'warn'); return; }
        guestJoin(b.getAttribute('data-join'));
      });
    });
    var nearby = M.root.querySelector('#ocgNearby');
    if (nearby) nearby.addEventListener('click', function () { loadNearby(true); });
    var onlyNear = M.root.querySelector('#ocgOnlyNear');
    if (onlyNear) onlyNear.addEventListener('change', function () {
      n.onlyNear = onlyNear.checked;
      loadNearby();
    });
  }

  /* ── 대기실 ─────────────────────────────────────────────────── */
  function renderRoom() {
    var n = net();
    var seats = '';
    for (var i = 0; i < n.max; i++) {
      var p = n.players[i];
      var pbg = p ? skinBg(p.skin) : null;
      seats += '<div class="ocg-seat' + (p ? ' is-on' : '') + (p && p.id === n.pid ? ' is-me' : '') + '">' +
        (p ? skinPrev(pbg) + '<b>' + esc(p.name) + '</b><span>' + (p.host ? '방장' : '참가자') + '</span>' + skinChip(pbg)
           : '<b>빈 자리</b><span>' + (i + 1) + '번</span>') +
        '</div>';
    }
    var isHost = n.mode === 'host';
    var ready = n.players.length >= 2;
    M.root.innerHTML = shell(
      '<div class="ocg-backbar"><span class="ocg-code">방 코드 <b>' + esc(n.code) + '</b></span>' +
        '<button class="ocg-mini" id="ocgCopy" type="button">📋 코드 복사</button>' +
        '<button class="ocg-back" id="ocgLeave" type="button">나가기</button></div>' +
      '<div class="ocg-box">' +
        '<div class="ocg-box-head"><b>🃏 원카드 대기실</b><span>' + n.players.length + '/' + n.max + '명</span></div>' +
        '<div class="ocg-seats">' + seats + '</div>' +
        (isHost
          ? '<button class="ocg-btn gold" id="ocgStart" type="button"' + (ready ? '' : ' disabled') + '>' +
              (ready ? '게임 시작' : '2명부터 시작할 수 있어요') + '</button>' +
            '<p class="ocg-note">친구에게 <b>방 코드 ' + esc(n.code) + '</b>를 알려 주거나, 5km 공개 방으로 열었다면 친구가 주변 방 목록에서 바로 들어올 수 있어요.</p>'
          : '<p class="ocg-note">방장이 게임을 시작하면 자동으로 입장합니다. 잠시만 기다려 주세요…</p>') +
      '</div>' +
      '<p class="ocg-foot"><i class="jade" aria-hidden="true"></i> 1등 승리 +' + rewardFor(n.players.length) + ' (' + Math.max(2, n.players.length) + '인 기준 · 2인 +50 / 3인 +100 / 4인 +200)</p>'
    );
    wire();
  }

  /* ── 테이블 ─────────────────────────────────────────────────── */
  function tableView() {
    var n = net();
    if (n.mode === 'guest') {
      var s = n.state;
      if (!s) return null;
      return {
        mode: 'guest',
        players: (s.players || []).map(function (p, i) {
          return { name: p.name, count: p.count || 0, declared: !!p.declared, out: !!p.out, turn: s.status === 'playing' && s.turn === i, me: i === n.myIndex, skin: p.skin || '' };
        }),
        top: s.top, activeSuit: s.activeSuit, pending: s.pending || 0, dir: s.dir || 1,
        deckCount: s.deckCount || 0, status: s.status, winner: s.winner,
        lastPlayedBy: (typeof s.lastPlayedBy === 'number') ? s.lastPlayedBy : null,
        log: s.log || [], myHand: n.hand || [], myIndex: n.myIndex, turn: s.turn,
        awaitDeclare: s.awaitDeclare && s.awaitDeclare.pi === n.myIndex ? s : null,
        online: true, code: n.code, isHost: false
      };
    }
    var g = M.G;
    if (!g) return null;
    return {
      mode: g.online ? 'host' : 'ai',
      players: g.players.map(function (p, i) {
        return { name: p.name, count: p.hand.length, declared: !!p.declared, out: !!p.out, turn: g.status === 'playing' && g.turn === i, me: i === 0, say: p.say, skin: p.skin || '' };
      }),
      top: g.discard[g.discard.length - 1], activeSuit: g.activeSuit, pending: g.pending, dir: g.dir,
      deckCount: g.deck.length, status: g.status, winner: g.winner,
      lastPlayedBy: (g.lastPlayedBy == null ? null : g.lastPlayedBy),
      log: g.log, myHand: g.players[0].hand, myIndex: 0, turn: g.turn,
      awaitDeclare: g.awaitDeclare && g.awaitDeclare.pi === 0 ? g : null,
      online: g.online, code: net().code, isHost: !g.online || net().mode === 'host',
      reward: g.rewardGot || 0
    };
  }

  /* ── 🎴 카드 내기·가져오기 애니메이션 ──────────────────────────── */
  function toRect(r) {
    if (!r || !r.width || !r.height) return null;
    return { left: r.left, top: r.top, width: r.width, height: r.height };
  }
  function rectOf(sel) {
    if (!M.root) return null;
    var el = M.root.querySelector(sel);
    return el ? toRect(el.getBoundingClientRect()) : null;
  }
  function captureRects() {
    var opps = {};
    if (M.root) {
      var list = M.root.querySelectorAll('[data-opp]');
      for (var i = 0; i < list.length; i++) {
        var r = toRect(list[i].getBoundingClientRect());
        if (r) opps[list[i].getAttribute('data-opp')] = r;
      }
    }
    return {
      deck: rectOf('.ocg-deck'), pile: rectOf('.ocg-pile'), hand: rectOf('.ocg-hand'),
      handCard: rectOf('.ocg-hand .ocg-card'), opps: opps
    };
  }
  function snap(v) {
    return {
      topId: v.top ? v.top.id : null,
      turn: v.turn,
      counts: v.players.map(function (p) { return p.count; }),
      hand: (v.myHand || []).map(function (c) { return c.id; })
    };
  }
  function flyCard(html, from, to, ms, w) {
    if (!from || !to) return;
    var el = document.createElement('div');
    el.className = 'ocg-fly';
    el.style.left = from.left + 'px';
    el.style.top = from.top + 'px';
    el.style.setProperty('--w', Math.round(w || 54) + 'px');
    el.innerHTML = html;
    document.body.appendChild(el);
    var dx = (to.left + to.width / 2) - (from.left + from.width / 2);
    var dy = (to.top + to.height / 2) - (from.top + from.height / 2);
    var rot = Math.random() * 12 - 6;
    var tilt = Math.random() * 8 - 4;
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        el.style.transform = 'translate(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px) rotate(' + rot.toFixed(1) + 'deg) scale(.94)';
        el.style.opacity = '0.08';
      });
    });
    void tilt;
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, (ms || 300) + 90);
  }
  function fxBadge(text) {
    var host = M.root && (M.root.querySelector('.ocg-middle') || M.root.querySelector('.ocg'));
    if (!host) return;
    var b = document.createElement('span');
    b.className = 'ocg-fx';
    b.textContent = text;
    host.appendChild(b);
    setTimeout(function () { if (b.parentNode) b.parentNode.removeChild(b); }, 1700);
  }
  function specialFx(card) {
    if (!card) return '';
    var atk = attackOf(card);
    if (card.suit === 'BJ' || card.suit === 'CJ') return '🃏 조커 · 공격 +' + atk;
    if (card.rank === '7') return '7 · 무늬 변경';
    if (card.rank === 'J') return 'J · 점프';
    if (card.rank === 'Q') return 'Q · 방향 전환';
    if (card.rank === 'K') return 'K · 한 번 더';
    if (atk > 0) return '⚔️ 공격 +' + atk;
    return '';
  }
  function playTransitions(prev, v, old) {
    if (!old) return;
    /* ① 카드 내기: 낸 사람 자리 → 버림 더미 (날아가는 카드도 낸 사람 스킨) */
    if (v.top && prev.topId && prev.topId !== v.top.id) {
      var actor = prev.turn;
      var fromHand = old.handCard || old.hand;
      var from = (actor === v.myIndex) ? fromHand : old.opps[actor];
      var sBg = (actor === v.myIndex) ? bgInfo() : (v.players[actor] ? skinBg(v.players[actor].skin) : null);
      flyCard(cardEl(v.top, { bg: sBg }), from, old.pile, 300, fromHand ? fromHand.width : 54);
      var fx = specialFx(v.top);
      if (fx) setTimeout(function () { fxBadge(fx); }, 260);
    }
    /* ② 카드 가져오기: 덱 → 내 손패 / 상대 좌석 */
    var myGain = (v.myHand || []).length - prev.hand.length;
    var i;
    for (i = 0; i < Math.min(4, Math.max(0, myGain)); i++) flyCard(cardBack(), old.deck, old.hand, 320, 44);
    v.players.forEach(function (p, idx) {
      if (idx === v.myIndex) return;
      var d = p.count - (prev.counts[idx] || 0);
      var obg = skinBg(p.skin);
      for (var k = 0; k < Math.min(4, Math.max(0, d)); k++) flyCard(cardBack('', obg || null), old.deck, old.opps[idx], 320, 40);
    });
  }

  /* 🎨 버림 더미 맨 위 카드를 낸 사람의 스킨 (내가 냈으면 내 스킨을 실시간으로) */
  function topSkinBg(v) {
    var pi = v.lastPlayedBy;
    if (pi == null) return null;
    if (pi === v.myIndex) return bgInfo();
    var p = v.players[pi];
    return p ? skinBg(p.skin) : null;
  }

  /* ⚡ 렌더 서명 — 게임 상태가 그대로면 DOM 전체를 다시 그리지 않습니다 */
  function tableSig(v) {
    var parts = [
      v.online ? 1 : 0, v.code || '', v.mode, v.status || '', v.turn, v.myIndex,
      v.top ? v.top.id : '', v.activeSuit || '', v.pending || 0, v.dir || 1, v.deckCount || 0,
      v.lastPlayedBy == null ? '' : v.lastPlayedBy, v.awaitDeclare ? 1 : 0,
      v.winner == null ? '' : v.winner, v.isHost ? 1 : 0, mySkinId()
    ];
    for (var i = 0; i < v.players.length; i++) {
      var p = v.players[i];
      parts.push([p.name, p.count, p.declared ? 1 : 0, p.out ? 1 : 0, p.turn ? 1 : 0, p.say || '', p.skin || ''].join('~'));
    }
    parts.push((v.myHand || []).map(function (c) { return c.id; }).join(','));
    parts.push((v.log && v.log.length) ? v.log[v.log.length - 1] : '');
    parts.push(M.G ? M.G.gid : ((M.net && M.net.state && M.net.state.gid) || ''));
    return parts.join('|');
  }

  function renderTable() {
    var v = tableView();
    if (!v) { M.root.innerHTML = shell('<p class="ocg-note">게임을 준비하는 중…</p>'); M.lastTableSig = ''; return; }
    var sig = tableSig(v);
    if (sig === M.lastTableSig && M.root.querySelector('.ocg-hand')) return;   // ⚡ 변화 없음 → 스킵
    M.lastTableSig = sig;
    var n = net();
    var me = v.players[v.myIndex] || { count: 0 };
    var canAct = v.status === 'playing' && v.turn === v.myIndex && !v.awaitDeclare;
    var myHand = v.myHand || [];

    /* 🎴 애니메이션: 이전 상태와 비교해 '낸 카드 / 받은 카드'가 있을 때만 위치를 잽니다 (강제 리플로우 방지) */
    var prev = M.prev;
    var topChanged = !!(prev && v.top && prev.topId && prev.topId !== v.top.id);
    var countChanged = !!(prev && v.players.some(function (p, idx) {
      return idx !== v.myIndex && p.count !== (prev.counts[idx] || 0);
    }));
    var handGrew = !!(prev && myHand.length > prev.hand.length);
    var oldRects = (topChanged || countChanged || handGrew) ? captureRects() : null;
    var prevHand = {};
    if (prev) prev.hand.forEach(function (id) { prevHand[id] = 1; });

    /* 상대 */
    var opps = '';
    v.players.forEach(function (p, i) {
      if (i === v.myIndex) return;
      var sbg = skinBg(p.skin);
      var backs = '';
      var shown = Math.min(p.count, 4);
      for (var b = 0; b < shown; b++) backs += '<span class="ocg-mini-back' + (sbg ? ' has-skin' : '') + '"' + (sbg ? bgVar(sbg) : '') + '></span>';
      opps += '<div class="ocg-opp' + (p.turn ? ' is-turn' : '') + (p.out ? ' is-out' : '') + '" data-opp="' + i + '">' +
        (p.say ? '<span class="ocg-say">' + esc(p.say) + '</span>' : '') +
        '<div class="ocg-opp-top"><span class="ocg-avatar">' + esc(p.name.slice(0, 1)) + '</span>' +
        '<span class="ocg-opp-name">' + esc(p.name) + '</span>' + skinChip(sbg) + '</div>' +
        '<div class="ocg-opp-cards">' + skinPrev(sbg) + backs + '<b>' + p.count + '</b></div>' +
        (p.out ? '<span class="ocg-tag out">파산</span>' : (p.count === 1 && p.declared ? '<span class="ocg-tag shout">원카드</span>' : '')) +
        '</div>';
    });

    /* 중앙 */
    var suitInfo = SUITS[v.activeSuit] || null;
    var openSuit = v.top && needsSuit(v.top);
    var topBg = topSkinBg(v);
    var logLine = (v.log && v.log.length) ? v.log[v.log.length - 1] : '';

    /* 손패 */
    var handHtml = '';
    myHand.forEach(function (c, i) {
      var playable = false;
      if (canAct) {
        var okRule = v.mode === 'guest' ? guestCanPlay(c, v) : gCanPlay(M.G, c);
        playable = v.pending > 0 ? (okRule && attackOf(c) > 0) : okRule;
      }
      handHtml += cardEl(c, {
        play: playable, dead: canAct && !playable,
        cls: (prev && !prevHand[c.id]) ? 'deal-in' : '',
        attr: ' data-card="' + i + '"'
      });
    });

    /* 하단 상태 · 버튼 */
    var statusLine = '';
    var takeLabel = '';
    if (v.status === 'over') {
      statusLine = '<b class="win">게임 종료</b>';
    } else if (v.awaitDeclare) {
      statusLine = '<b class="warn">원카드!</b> 를 외치세요 — 외치지 않으면 <b>2장</b>을 받습니다' + (v.online ? ' (9초)' : '');
    } else if (v.turn !== v.myIndex) {
      var cur = v.players[v.turn];
      statusLine = '<b>' + esc(cur ? cur.name : '') + '</b> 차례를 기다리는 중' + (v.pending > 0 ? ' · <b class="warn">공격 +' + v.pending + '</b>' : '');
    } else if (v.pending > 0) {
      statusLine = '<b class="warn">공격 +' + v.pending + '</b> · 공격 카드로 막거나 <b>' + v.pending + '장</b> 받으세요';
      takeLabel = v.pending + '장 받기';
    } else if (canAct) {
      var any = myHand.some(function (c) { return gCanPlayLike(v, c); });
      statusLine = any ? '낼 카드를 고르세요 · 덱을 누르면 1장 받고 턴이 넘어갑니다'
                       : '낼 카드가 없어요 · 덱에서 <b>1장</b> 받으세요';
      takeLabel = '1장 받기';
    }

    var shoutOn = v.status === 'playing' && !!(v.awaitDeclare || (me.count > 0 && me.count <= 2));

    M.root.innerHTML = shell(
      '<div class="ocg-bar">' +
        '<span class="ocg-pill mode">' + (v.online ? '🌐 ' + esc(v.code || '') + ' · ' + v.players.length + '인' : '🤖 AI ' + v.players.length + '인전') + '</span>' +
        '<span class="ocg-pill reward">승리 +' + rewardFor(v.players.length) + '<i class="jade" aria-hidden="true"></i></span>' +
        '<button class="ocg-quit icon" id="ocgBg" type="button" title="카드 배경 커스텀">🎨</button>' +
        '<button class="ocg-quit" id="ocgQuit" type="button">나가기</button>' +
      '</div>' +

      '<div class="ocg-opps">' + opps + '</div>' +

      '<div class="ocg-middle">' +
        '<button class="ocg-deck" id="ocgDeck" type="button"' + (canAct || v.awaitDeclare ? '' : ' disabled') + '>' +
          cardBack() + '<b>' + v.deckCount + '</b></button>' +
        '<div class="ocg-pile">' +
          (v.top ? cardEl(v.top, { cls: 'top' + (topChanged ? ' slam' : ''), live: true, bg: topBg }) : '') +
          (openSuit && suitInfo ? '<span class="ocg-suited ' + (suitInfo.red ? 'red' : '') + '">' + suitInfo.sym + '<small>지정</small></span>' : '') +
        '</div>' +
        '<div class="ocg-flags">' +
          (v.pending > 0 ? '<span class="ocg-flag atk">공격 <b>+' + v.pending + '</b></span>' : '') +
          '<span class="ocg-flag dir">' + (v.dir === 1 ? '↻ 시계' : '↺ 반시계') + '</span>' +
        '</div>' +
      '</div>' +

      '<p class="ocg-log">' + esc(logLine) + '</p>' +

      '<div class="ocg-me">' +
        '<span class="ocg-me-name">나</span><span class="ocg-me-count">' + me.count + '장</span>' +
        '<span class="ocg-turnflag' + (v.turn === v.myIndex ? ' is-on' : '') + '">' + (v.turn === v.myIndex ? '내 차례' : '대기') + '</span>' +
      '</div>' +
      '<div class="ocg-hand" id="ocgHand">' + (handHtml || '<span class="ocg-note">카드가 없습니다</span>') + '</div>' +

      '<div class="ocg-actions">' +
        '<button class="ocg-btn shout' + (v.awaitDeclare ? ' urgent' : '') + '" id="ocgShout" type="button"' + (shoutOn ? '' : ' disabled') + '>🃏 원카드!</button>' +
        '<button class="ocg-btn take" id="ocgTake" type="button"' + (takeLabel && (canAct || v.awaitDeclare) ? '' : ' disabled') + '>' + (takeLabel || '받기') + '</button>' +
      '</div>' +
      '<p class="ocg-status">' + statusLine + '</p>' +

      (v.status === 'over' ? resultHTML(v) : '') +
      '<div class="ocg-picker-host"></div>'
    );

    M.seen.top = v.top ? v.top.id : null;
    M.seen.hand = myHand.length;
    M.seen.pending = v.pending;
    fitHand();
    wireTable();
    if (prev) playTransitions(prev, v, oldRects);
    M.prev = snap(v);
  }

  function gCanPlayLike(v, c) {
    if (v.mode === 'guest') return guestCanPlay(c, v);
    return gCanPlay(M.G, c);
  }
  function guestCanPlay(card, v) {
    if (card.suit === 'BJ' || card.suit === 'CJ') return true;
    if (card.suit === v.activeSuit) return true;
    var top = v.top;
    if (top && top.rank !== 'JK' && card.rank === top.rank) return true;
    return false;
  }

  function resultHTML(v) {
    var win = v.winner === v.myIndex;
    var rows = '';
    (v.online ? (M.net.state && M.net.state.ranking) || [] : (M.G && M.G.ranking) || []).forEach(function (r, i) {
      rows += '<div class="ocg-rank-row' + (r.i === v.myIndex ? ' me' : '') + (r.out ? ' out' : '') + '">' +
        '<span class="n">' + (i + 1) + '</span>' +
        '<span class="nm">' + esc(r.name) + (r.out ? ' (파산)' : '') + '</span>' +
        '<span class="v">' + r.count + '장</span></div>';
    });
    var reward = rewardFor(v.players.length);
    return '<div class="ocg-over ' + (win ? 'win' : 'lose') + '">' +
      '<span class="ocg-over-emoji">' + (win ? '🏆' : '💀') + '</span>' +
      '<h4>' + (win ? '승리!' : '아쉬워요') + '</h4>' +
      '<p class="ocg-over-reward">' + (win ? '<i class="jade" aria-hidden="true"></i> +' + fmt(reward) + ' 은하옥 획득!' : '이번엔 보상이 없어요') + '</p>' +
      '<p class="ocg-over-sub">' + (win ? '계정에 바로 저장됐어요 · 보유 <i class="jade" aria-hidden="true"></i> ' + fmt(gems()) : '한 판 더 도전해 보세요!') + '</p>' +
      '<div class="ocg-rank">' + rows + '</div>' +
      (v.online && !v.isHost ? '<p class="ocg-over-sub">방장이 다음 판을 준비하고 있어요 · 대기실로 돌아갑니다</p>' : '') +
      '<div class="ocg-over-actions">' +
        (v.online
          ? (v.isHost ? '<button class="ocg-btn gold" id="ocgBackRoom" type="button">대기실로</button>' : '')
          : '<button class="ocg-btn gold" id="ocgAgain" type="button">한 판 더</button>') +
        '<button class="ocg-btn" id="ocgToHome" type="button">' + (v.online && !v.isHost ? '방 나가기' : '처음으로') + '</button>' +
      '</div>' +
    '</div>';
  }

  function fitHand() {
    var hand = M.root && M.root.querySelector('.ocg-hand');
    if (!hand) return;
    var cards = hand.querySelectorAll('.ocg-card');
    var n = cards.length;
    if (!n) return;
    /* ⚡ 손패 장수·화면 폭이 그대로면 레이아웃을 다시 읽지 않고 캐시된 간격을 적용 */
    var vw = window.innerWidth || 0;
    var fit = M.handFit;
    if (!fit || fit.n !== n || fit.vw !== vw) {
      var cw = cards[0].offsetWidth || 58;
      var avail = (hand.clientWidth || 340) - 4;
      var step = n > 1 ? (avail - cw) / (n - 1) : cw;
      var overlap = (n > 1 && step < cw) ? Math.min(cw - 12, cw - step) : 0;
      fit = M.handFit = { n: n, vw: vw, ov: Math.round(Math.max(0, overlap)) };
    }
    hand.style.setProperty('--ov', fit.ov + 'px');
  }

  /* ── 🎨 카드 배경 커스텀 (내가 뽑은 카드) ──────────────────────── */
  function bgBarHTML() {
    return '<div class="ocg-bgbar">' +
      '<span>🎨 카드 배경 <b>' + bgLabel() + '</b></span>' +
      '<button class="ocg-mini" id="ocgBg" type="button">변경</button>' +
    '</div>';
  }
  function openBgPicker() {
    if (!M.root) return;
    var host = M.root.querySelector('.ocg') || M.root;
    var b = M.bridge;
    if (!b || !b.bgCards) { toast('카드 목록을 불러오지 못했어요', 'warn'); return; }
    var cards = [];
    try { cards = b.bgCards() || []; } catch (e) { cards = []; }
    var cur = b.bgId ? (b.bgId() || '') : '';

    var grid = cards.map(function (c) {
      var art = c.video
        ? '<video muted autoplay loop playsinline preload="metadata" src="' + esc(c.src || '') + '"></video>'
        : (c.src ? '<img src="' + esc(c.src) + '" alt="' + esc(c.name) + '" loading="lazy" />'
                 : '<span class="ocg-bgc-ph">' + esc(c.grade) + '</span>');
      return '<button class="ocg-bgc' + (cur === c.id ? ' is-on' : '') + '" data-bg="' + esc(c.id) + '" type="button" style="--g:' + esc(c.color || '#8b7dff') + '">' +
        '<span class="ocg-bgc-art">' + art + '</span>' +
        '<span class="ocg-bgc-txt"><b>' + esc(c.name) + '</b><i>' + esc(c.grade) + '</i></span>' +
      '</button>';
    }).join('');

    var layer = document.createElement('div');
    layer.className = 'ocg-picker';
    layer.innerHTML = '<div class="ocg-picker-box wide">' +
      '<div class="ocg-picker-head"><b>🎨 카드 배경 커스텀</b>' +
        '<button class="ocg-x" id="ocgBgClose" type="button" aria-label="닫기">✕</button></div>' +
      '<p class="ocg-note">내가 뽑은 카드의 일러스트를 원카드 <b>앞면 배경</b>으로 깔아요. 숫자·무늬는 어두운 배지 위에 올려 <b>한눈에 읽히게</b> 유지하고, <b>뒷면</b>에도 은은하게 비칩니다. 선택은 계정에 저장되고 <b>온라인 대전 상대에게도 내 스킨으로 보입니다</b>.</p>' +
      '<button class="ocg-bgc basic' + (cur ? '' : ' is-on') + '" data-bg="" type="button">' +
        '<span class="ocg-bgc-art basic-art">✦</span>' +
        '<span class="ocg-bgc-txt"><b>기본 네온 트럼프</b><i>배경 없음</i></span></button>' +
      (cards.length
        ? '<div class="ocg-bg-grid">' + grid + '</div>'
        : '<p class="ocg-note">아직 뽑은 카드가 없어요. 🎫 뽑기로 카드를 모으면 그 일러스트를 배경으로 쓸 수 있어요.</p>') +
    '</div>';

    layer.querySelectorAll('.ocg-bgc-art img, .ocg-bgc-art video').forEach(function (m) {
      m.addEventListener('error', function () {
        if (m.parentNode) m.parentNode.innerHTML = '<span class="ocg-bgc-ph">🖼</span>';
      });
    });
    layer.addEventListener('click', function (e) {
      if (e.target === layer) { close(); return; }
      if (e.target.closest && e.target.closest('#ocgBgClose')) { close(); return; }
      var btn = e.target.closest ? e.target.closest('[data-bg]') : null;
      if (!btn) return;
      var id = btn.getAttribute('data-bg') || '';
      close();
      if (b.setBg) b.setBg(id);
      syncMySkin();                       // 🎨 온라인 상대에게 내 스킨 즉시 반영
      render();
      toast(id ? '🎨 카드 배경을 바꿨어요' : '🎨 기본 카드 배경으로 돌아갔어요', 'gold');
    });
    function close() { if (layer.parentNode) layer.parentNode.removeChild(layer); }
    host.appendChild(layer);
  }

  /* ── 무늬 선택 ──────────────────────────────────────────────── */
  function myHandCards() {
    var v = tableView();
    return v ? (v.myHand || []) : [];
  }
  function suitPicker(card, cb) {
    var host = M.root.querySelector('.ocg') || M.root;
    var mine = { S: 0, H: 0, D: 0, C: 0 };
    myHandCards().forEach(function (c) { if (mine[c.suit] != null) mine[c.suit]++; });
    var layer = document.createElement('div');
    layer.className = 'ocg-picker';
    layer.innerHTML = '<div class="ocg-picker-box">' +
      '<p>' + (card.rank === '7' ? '7 — 이어갈 <b>무늬</b>를 고르세요' : '조커 — 이어갈 <b>무늬</b>를 고르세요') + '</p>' +
      '<div class="ocg-suits">' +
        ['S', 'H', 'D', 'C'].map(function (s) {
          return '<button class="ocg-suit-btn ' + (SUITS[s].red ? 'red' : '') + '" data-suit="' + s + '" type="button">' +
            '<b>' + SUITS[s].sym + '</b><small>' + SUITS[s].name + (mine[s] ? ' · ' + mine[s] + '장' : '') + '</small></button>';
        }).join('') +
      '</div></div>';
    layer.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-suit]') : null;
      if (!b) { if (e.target === layer) close(); return; }
      var s = b.getAttribute('data-suit');
      close();
      cb(s);
    });
    function close() { if (layer.parentNode) layer.parentNode.removeChild(layer); }
    host.appendChild(layer);
  }

  /* ══════════════════ 입력 처리 ══════════════════ */
  function wire() {
    if (!M.root) return;
    var n = net();

    var bgBtn = M.root.querySelector('#ocgBg');
    if (bgBtn) bgBtn.addEventListener('click', openBgPicker);

    var aiStart = M.root.querySelector('#ocgAiStart');
    if (aiStart) aiStart.addEventListener('click', function () { startAI(); });
    var goOnline = M.root.querySelector('#ocgGoOnline');
    if (goOnline) goOnline.addEventListener('click', function () {
      M.view = 'online';
      renderOnline();
      loadNearby();
    });
    var back = M.root.querySelector('#ocgBackHome');
    if (back) back.addEventListener('click', function () { M.view = 'home'; render(); });

    /* 홈: 인원 선택 */
    M.root.querySelectorAll('[data-count]').forEach(function (b) {
      b.addEventListener('click', function () {
        M.aiCount = Number(b.getAttribute('data-count')) || 2;
        renderHome();
      });
    });

    /* 온라인: 인원 */
    M.root.querySelectorAll('[data-max]').forEach(function (b) {
      b.addEventListener('click', function () {
        n.max = Number(b.getAttribute('data-max')) || 4;
        renderOnline();
      });
    });

    var nameInput = M.root.querySelector('#ocgName');
    if (nameInput) {
      nameInput.addEventListener('input', function () {
        M.onlineNick = nameInput.value.slice(0, 10);
      });
      nameInput.addEventListener('blur', function () { M.onlineNick = nameInput.value.slice(0, 10); });
    }
    var codeInput = M.root.querySelector('#ocgCode');
    if (codeInput) {
      codeInput.addEventListener('input', function () {
        var v = codeInput.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
        codeInput.value = v;
        n.codeInput = v;
      });
    }
    var pub = M.root.querySelector('#ocgPublish');
    if (pub) pub.addEventListener('change', function () { n.publish = pub.checked; });

    var create = M.root.querySelector('#ocgCreate');
    if (create) create.addEventListener('click', function () {
      M.onlineNick = (M.root.querySelector('#ocgName') || {}).value || M.onlineNick;
      if (!onlineNick()) { toast('닉네임을 입력해 주세요', 'warn'); return; }
      hostCreate(n.max);
    });
    var join = M.root.querySelector('#ocgJoin');
    if (join) join.addEventListener('click', function () {
      M.onlineNick = (M.root.querySelector('#ocgName') || {}).value || M.onlineNick;
      if (!onlineNick()) { toast('닉네임을 입력해 주세요', 'warn'); return; }
      var code = ((M.root.querySelector('#ocgCode') || {}).value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (code.length !== 6) { toast('방 코드 6자리를 입력해 주세요', 'warn'); return; }
      guestJoin(code);
    });
    wireNearby();

    var copy = M.root.querySelector('#ocgCopy');
    if (copy) copy.addEventListener('click', function () {
      var text = n.code;
      var done = function () { toast('방 코드 ' + text + ' 를 복사했어요', 'gold'); };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done, function () { toast('방 코드: ' + text); });
      } else {
        var ta = document.createElement('textarea');
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand('copy'); done(); } catch (e) { toast('방 코드: ' + text); }
        document.body.removeChild(ta);
      }
    });
    var startBtn = M.root.querySelector('#ocgStart');
    if (startBtn) startBtn.addEventListener('click', hostStart);
    var leave = M.root.querySelector('#ocgLeave');
    if (leave) leave.addEventListener('click', function () { leaveRoom(true); });
  }

  function wireTable() {
    if (!M.root) return;
    var v = tableView();
    if (!v) return;

    M.root.querySelectorAll('[data-card]').forEach(function (el) {
      el.addEventListener('click', function () {
        var i = Number(el.getAttribute('data-card'));
        tapCard(i);
      });
    });
    var deck = M.root.querySelector('#ocgDeck');
    if (deck) deck.addEventListener('click', function () { doTake(); });
    var take = M.root.querySelector('#ocgTake');
    if (take) take.addEventListener('click', function () { doTake(); });
    var shout = M.root.querySelector('#ocgShout');
    if (shout) shout.addEventListener('click', function () { doShout(); });
    var bg2 = M.root.querySelector('#ocgBg');
    if (bg2) bg2.addEventListener('click', openBgPicker);
    var quit = M.root.querySelector('#ocgQuit');
    if (quit) quit.addEventListener('click', function () {
      if (confirm('게임을 나갈까요? 진행 중인 판은 사라집니다.')) leaveRoom(true);
    });
    var again = M.root.querySelector('#ocgAgain');
    if (again) again.addEventListener('click', function () { startAI(); });
    var home = M.root.querySelector('#ocgToHome');
    if (home) home.addEventListener('click', function () {
      if (net().mode !== 'idle') leaveRoom(true); else { M.view = 'home'; M.G = null; render(); }
    });
    var backRoom = M.root.querySelector('#ocgBackRoom');
    if (backRoom) backRoom.addEventListener('click', function () { hostBackToRoom(); });
  }

  function tapCard(i) {
    var v = tableView();
    if (!v || v.status !== 'playing' || v.turn !== v.myIndex || v.awaitDeclare) return;
    var card = (v.myHand || [])[i];
    if (!card) return;
    var canPlay = v.mode === 'guest' ? guestCanPlay(card, v) : gCanPlay(M.G, card);
    if (v.pending > 0) {
      if (attackOf(card) === 0) { toast('공격 중에는 공격 카드로 막거나 받아야 해요', 'warn'); return; }
      if (!canPlay) { toast('무늬나 숫자가 맞지 않아 막을 수 없어요', 'warn'); return; }
    } else if (!canPlay) {
      toast('이 카드는 지금 낼 수 없어요', 'warn');
      return;
    }
    if (needsSuit(card)) {
      suitPicker(card, function (suit) { playLocal(card, suit); });
      return;
    }
    playLocal(card);
  }

  function playLocal(card, suit) {
    var n = net();
    if (n.mode === 'guest') {
      guestSend({ t: 'play', cardId: card.id, suit: suit || null });
      return;
    }
    var g = M.G;
    if (!g) return;
    var r = gPlay(g, 0, card, suit);
    if (r === 'illegal') { toast('지금은 낼 수 없는 카드예요', 'warn'); return; }
    afterLocal();
  }

  function doTake() {
    var v = tableView();
    if (!v) return;
    var n = net();
    if (v.awaitDeclare) {   /* 원카드 미선언 → 포기(+2장) */
      if (n.mode === 'guest') { guestSend({ t: 'forfeit' }); }
      else if (M.G) { gResolveDeclare(M.G, false); afterLocal(); }
      return;
    }
    if (v.status !== 'playing' || v.turn !== v.myIndex) return;
    if (n.mode === 'guest') { guestSend({ t: v.pending > 0 ? 'take' : 'draw' }); return; }
    var g = M.G;
    if (!g) return;
    if (g.pending > 0) {
      var k = g.pending;
      g.pending = 0;
      gDraw(g, 0, k);
      gLog(g, '나 ' + k + '장 받음');
      if (gBust(g, 0) && gAlive(g) <= 1) { var al = gAliveIdx(g); gEnd(g, al.length ? al[0] : null); return afterLocal(); }
      g.turn = gStep(g, 0, 1);
    } else {
      gDraw(g, 0, 1);
      gLog(g, '나 카드 1장 받음');
      if (gBust(g, 0) && gAlive(g) <= 1) { var a2 = gAliveIdx(g); gEnd(g, a2.length ? a2[0] : null); return afterLocal(); }
      g.turn = gStep(g, 0, 1);
    }
    afterLocal();
  }

  function doShout() {
    var v = tableView();
    if (!v) return;
    var n = net();
    if (v.awaitDeclare) {
      if (n.mode === 'guest') { guestSend({ t: 'declare' }); return; }
      if (M.G) { gResolveDeclare(M.G, true); afterLocal(); }
      return;
    }
    var me = v.players[v.myIndex];
    if (!me || me.count < 1 || me.count > 2) return;
    if (n.mode === 'guest') { guestSend({ t: 'declare' }); }
    else if (M.G) {
      M.G.players[0].declared = true;
      gLog(M.G, '나: 원카드! (미리 선언)');
      if (window.Sound) window.Sound.uno.shout();
      toast('원카드를 외쳤습니다', 'gold');
      if (net().mode === 'host') hostBroadcast();
      renderTable();
    }
  }

  /* ══════════════════ AI 게임 시작 ══════════════════ */
  function startAI() {
    clearTimeout(M.timer);
    M.lastTableSig = ''; M.handFit = null; M.prev = null;
    if (net().mode !== 'idle') leaveRoom(false);
    var need = M.aiCount - 1;
    var ids = aiCharIds().slice(0, need);
    var names = ids.map(function (id) {
      var c = charById(id);
      return { name: c.name, char: c, style: c.style, human: false };
    });
    names.unshift({ name: '나', human: true });
    M.G = newGame(names, { online: false, gid: Date.now() });
    M.prev = null;
    M.view = 'table';
    renderTable();
    if (!M.G.players[0].human) scheduleAI();
  }

  /* ══════════════════ 온라인: 방장 ══════════════════ */
  function roomPath(code) { return ROOT + '/' + code; }

  /* 🎨 내 스킨(내가 뽑은 카드)을 방 정보 · 대결 상태에 즉시 동기화 */
  function syncMySkin() {
    var n = net();
    if (!n || !n.code || n.mode === 'idle') return;
    var sid = mySkinId();
    if (n.mode === 'host') {
      var mine = n.players[0];
      if (mine) mine.skin = sid;
      fbPut(roomPath(n.code) + '/players/' + n.pid, { name: mine ? mine.name : onlineNick(), host: true, skin: sid }).catch(function () {});
      fbPut(roomPath(n.code) + '/meta', hostMeta(n.status, n.gid)).catch(function () {});
      if (M.G && M.G.players[0]) M.G.players[0].skin = sid;
      if (M.G && M.G.status === 'playing') hostBroadcast();
      if (M.view === 'table') renderTable();
      else if (M.view === 'room') renderRoom();
    } else if (n.mode === 'guest') {
      var me2 = n.players[n.myIndex];
      if (me2) me2.skin = sid;
      fbPut(roomPath(n.code) + '/players/' + n.pid, { name: n.myName, host: false, skin: sid }).catch(function () {});
      guestSend({ t: 'skin', skin: sid });
      if (M.view === 'table') renderTable();
      else if (M.view === 'room') renderRoom();
    }
  }
  function hostCreate(max) {
    var n = net();
    if (!FB) { toast('서버 연결을 사용할 수 없어요', 'warn'); return; }
    n.busy = true;
    renderOnline();
    var go = function (geo) {
      n.mode = 'host';
      n.code = rndCode(6);
      n.pid = uid();
      n.hostPid = n.pid;
      n.max = max || 4;
      n.status = 'room';
      n.gid = 0;
      n.geo = geo || null;
      n.players = [{ id: n.pid, name: onlineNick(), host: true, skin: mySkinId() }];
      n.myIndex = 0;
      var meta = hostMeta('room', 0);
      fbPut(roomPath(n.code) + '/meta', meta).then(function () {
        n.busy = false;
        M.view = 'room';
        renderRoom();
        startHostLoops();
        if (n.geo) toast('📍 5km 공개 방으로 열었어요 · 코드 ' + n.code, 'gold');
        else toast('방을 열었어요 · 코드 ' + n.code + (n.publish ? ' (위치 미허용 → 주변 공개 없음)' : ''), 'gold');
      }, function () {
        n.mode = 'idle'; n.busy = false;
        renderOnline();
        toast('방을 만들지 못했어요. 잠시 후 다시 시도해 주세요.', 'warn');
      });
    };
    if (n.publish) ensureGeo(function (geo) { go(geo); });
    else go(null);
  }
  function hostMeta(status, gid) {
    var n = net();
    return {
      code: n.code, hostName: n.players[0] ? n.players[0].name : onlineNick(),
      max: n.max, status: status || n.status, gid: gid || n.gid || 0,
      createdAt: n.createdAt || (n.createdAt = Date.now()), updatedAt: Date.now(),
      playerCount: n.players.length, players: n.players,
      lat: n.geo ? n.geo.lat : null, lng: n.geo ? n.geo.lng : null,
      publish: !!n.geo
    };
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
        var keys = Object.keys(msgs).sort();
        keys.forEach(function (k) {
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
          if (t != null && now - Number(t) > 60000) hostDrop(p.id, '연결이 끊겨 방에서 나갔어요');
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
      if (n.players.length >= n.max) return;            // 가득 참 → 손님이 메타에서 확인 후 안내
      if (n.status !== 'room') return;                // 이미 시작한 방 → 거절
      n.players.push({ id: pid, name: String(msg.name || '친구').slice(0, 10), host: false, skin: String(msg.skin || '').slice(0, 48) });
      n.myIndex = 0;
      fbPut(roomPath(n.code) + '/meta', hostMeta('room', 0)).catch(function () {});
      if (M.view === 'room') renderRoom();
      toast(n.players[n.players.length - 1].name + ' 님이 들어왔어요', 'gold');
      return;
    }
    if (msg.t === 'leave') { if (pi > 0) hostDrop(pid, '방에서 나갔어요'); return; }
    if (pi <= 0) return;

    /* 🎨 스킨 변경 — 방/대결 중 모두 반영 (판 상태 · 방 메타 갱신) */
    if (msg.t === 'skin') {
      var sk = String(msg.skin || '').slice(0, 48);
      if (n.players[pi]) n.players[pi].skin = sk;
      if (M.G && M.G.players[pi]) M.G.players[pi].skin = sk;
      fbPut(roomPath(n.code) + '/meta', hostMeta(n.status, n.gid)).catch(function () {});
      if (M.G && M.G.status === 'playing') hostBroadcast();
      if (M.view === 'room') renderRoom();
      else if (M.view === 'table') renderTable();
      return;
    }

    var g = M.G;
    if (!g || g.status !== 'playing') return;

    if (msg.t === 'declare') {
      if (g.awaitDeclare && g.awaitDeclare.pi === pi) { gResolveDeclare(g, true); }
      else if (g.players[pi].hand.length >= 1 && g.players[pi].hand.length <= 2 && g.turn === pi) {
        g.players[pi].declared = true;
        gLog(g, g.players[pi].name + ': 원카드!');
      }
      afterLocal();
      return;
    }
    if (msg.t === 'forfeit') {
      if (g.awaitDeclare && g.awaitDeclare.pi === pi) { gResolveDeclare(g, false); afterLocal(); }
      return;
    }
    if (g.awaitDeclare) return;
    if (g.turn !== pi) return;
    if (msg.t === 'draw') {
      if (g.pending > 0) return;
      gDraw(g, pi, 1);
      gLog(g, g.players[pi].name + ' 카드 1장 받음');
      if (gBust(g, pi) && gAlive(g) <= 1) { var a = gAliveIdx(g); gEnd(g, a.length ? a[0] : null); return afterLocal(); }
      g.turn = gStep(g, pi, 1);
      afterLocal();
      return;
    }
    if (msg.t === 'take') {
      if (g.pending <= 0) return;
      var k = g.pending;
      g.pending = 0;
      gDraw(g, pi, k);
      gLog(g, g.players[pi].name + ' ' + k + '장 받음');
      if (gBust(g, pi) && gAlive(g) <= 1) { var a2 = gAliveIdx(g); gEnd(g, a2.length ? a2[0] : null); return afterLocal(); }
      g.turn = gStep(g, pi, 1);
      afterLocal();
      return;
    }
    if (msg.t === 'play') {
      var p = g.players[pi];
      var card = null;
      for (var c = 0; c < p.hand.length; c++) if (p.hand[c].id === msg.cardId) { card = p.hand[c]; break; }
      if (!card) return;
      var r = gPlay(g, pi, card, msg.suit);
      if (r === 'illegal') return;
      if (r === 'await') { /* 사람이 선언할 때까지 대기 */ }
      afterLocal();
    }
  }
  function hostTell(pid, msg) {
    var n = net();
    fbPut(roomPath(n.code) + '/outbox/' + pid + '/' + key(), msg).catch(function () {});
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
    if (M.G && M.G.status === 'playing') {
      if (M.G.players[i]) M.G.players[i].out = true;
      hostBackToRoom();
      toast(nm + ' 님이 나가서 판이 종료됐어요', 'warn');
    } else {
      fbPut(roomPath(n.code) + '/meta', hostMeta('room', 0)).catch(function () {});
      if (M.view === 'room') renderRoom();
    }
  }
  function hostBackToRoom() {
    var n = net();
    if (n.mode !== 'host') { M.view = 'online'; renderOnline(); return; }
    M.G = null;
    n.status = 'room';
    n.gid = 0;
    n.state = null;
    n.hand = [];
    stopDeclareTimer();
    fbDel(roomPath(n.code) + '/state').catch(function () {});
    fbPut(roomPath(n.code) + '/meta', hostMeta('room', 0)).catch(function () {});
    M.view = 'room';
    renderRoom();
  }

  function hostStart() {
    var n = net();
    if (n.mode !== 'host' || n.players.length < 2) return;
    var gid = Date.now();
    n.gid = gid;
    n.status = 'playing';
    var names = n.players.map(function (p) {
      return { name: p.name, human: true, id: p.id, skin: p.skin || '' };
    });
    M.G = newGame(names, { online: true, gid: gid, code: n.code });
    M.prev = null; M.lastTableSig = ''; M.handFit = null;
    M.G.players.forEach(function (p, i) { p.id = n.players[i].id; });
    fbPut(roomPath(n.code) + '/meta', hostMeta('playing', gid)).catch(function () {});
    M.view = 'table';
    hostBroadcast();
    renderTable();
  }
  function hostBroadcast() {
    var n = net();
    var g = M.G;
    if (n.mode !== 'host' || !g) return;
    var pub = {
      gid: g.gid, status: g.status, turn: g.turn, dir: g.dir,
      top: g.discard[g.discard.length - 1], activeSuit: g.activeSuit, pending: g.pending,
      deckCount: g.deck.length,
      players: g.players.map(function (p) {
        return { name: p.name, count: p.hand.length, declared: !!p.declared, out: !!p.out, skin: p.skin || '' };
      }),
      winner: g.winner, ranking: g.ranking, log: g.log.slice(-5),
      lastPlayedBy: (g.lastPlayedBy == null ? null : g.lastPlayedBy),
      awaitDeclare: g.awaitDeclare ? { pi: g.awaitDeclare.pi, until: g.awaitDeclare.until } : null,
      seq: (n.seq = (n.seq || 0) + 1), updatedAt: Date.now()
    };
    n.state = pub;
    n.hand = g.players[0].hand;
    fbPut(roomPath(n.code) + '/state', pub).catch(function () {});
    for (var i = 1; i < g.players.length; i++) {
      fbPut(roomPath(n.code) + '/hands/' + g.players[i].id, g.players[i].hand).catch(function () {});
    }
  }
  var declareTimer = null;
  function stopDeclareTimer() { clearTimeout(declareTimer); declareTimer = null; }
  function scheduleDeclareTimeout() {
    var g = M.G;
    if (!g || !g.awaitDeclare || !g.awaitDeclare.until) return;
    stopDeclareTimer();
    var wait = Math.max(200, g.awaitDeclare.until - Date.now());
    declareTimer = setTimeout(function () {
      var gg = M.G;
      if (!gg || !gg.awaitDeclare) return;
      if (net().mode === 'host') {
        gResolveDeclare(gg, false);
        afterLocal();
      }
    }, wait + 60);
  }

  /* ══════════════════ 온라인: 손님 ══════════════════ */
  function guestJoin(code) {
    var n = net();
    if (!FB) { toast('서버 연결을 사용할 수 없어요', 'warn'); return; }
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
      n.pid = uid();
      n.hostPid = list[0] ? list[0].id : '';
      n.myName = onlineNick();
      n.players = list.concat([{ id: n.pid, name: n.myName, host: false, skin: mySkinId() }]);
      n.myIndex = n.players.length - 1;
      n.joinedAt = Date.now();
      n.status = 'room';
      n.gid = meta.gid || 0;
      n.state = null;
      n.hand = [];
      n.lastHandKey = '';
      n.miss = 0;
      fbPut(roomPath(code) + '/players/' + n.pid, { name: n.myName, host: false, skin: mySkinId() }).catch(function () {});
      return fbPut(roomPath(code) + '/inbox/' + n.pid + '/' + key(), { t: 'join', name: n.myName, skin: mySkinId() });
    }).then(function () {
      n.busy = false;
      M.view = 'room';
      renderRoom();
      startGuestLoops();
      toast('방 ' + n.code + ' 에 입장했어요', 'gold');
    }).catch(function (err) {
      n.busy = false;
      if (n.mode === 'guest') { n.mode = 'idle'; }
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
        n.status = st.status === 'over' ? 'over' : 'playing';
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
        var changed = list.length !== n.players.length;
        n.players = list;
        n.max = meta.max || n.max;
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
          renderRoom();
          toast('판이 종료되어 대기실로 돌아왔어요', 'warn');
        } else if (changed && M.view === 'room') {
          renderRoom();
        }
      }).catch(function () {});
      setTimeout(function () { n.pollBusy = false; }, 400);
    } else {
      setTimeout(function () { n.pollBusy = false; }, 400);
    }
  }
  function onGuestState(st) {
    var n = net();
    if (st.status === 'over' && n.statGid !== st.gid) {
      n.statGid = st.gid;
      var myWin = st.winner === n.myIndex;
      recordPlayResult({ win: myWin, mode: modeLabel(true, (st.players || []).length), reward: myWin ? rewardFor((st.players || []).length) : 0 });
    }
    if (st.status === 'over' && st.winner === n.myIndex && !n.awardedGid) {
      n.awardedGid = st.gid;
      var rw = rewardFor((st.players || []).length);
      if (awardOnce('on:' + n.code + ':' + st.gid, rw)) {
        toast('🏆 원카드 1등! +' + rw + ' 은하옥을 받았습니다', 'gold');
      }
    }
    if (M.view !== 'table') { M.view = 'table'; }
    renderTable();
  }
  function guestSend(msg) {
    var n = net();
    if (n.mode !== 'guest' || !n.code || !n.pid) return;
    fbPut(roomPath(n.code) + '/inbox/' + n.pid + '/' + key(), msg).catch(function () {
      toast('서버에 전달하지 못했어요. 잠시 후 다시 시도해 주세요.', 'warn');
    });
  }
  function guestKicked(msg) {
    var n = net();
    stopLoops();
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

  /* ══════════════════ 방 나가기 / 정리 ══════════════════ */
  function leaveRoom(goOnline) {
    var n = net();
    clearTimeout(M.timer);
    stopDeclareTimer();
    stopLoops();
    if (n.mode === 'host' && n.code) {
      fbDelBeacon(roomPath(n.code));
    } else if (n.mode === 'guest' && n.code) {
      fbPut(roomPath(n.code) + '/inbox/' + n.pid + '/' + key(), { t: 'leave' }).catch(function () {});
      fbDelBeacon(roomPath(n.code) + '/players/' + n.pid);
      fbDelBeacon(roomPath(n.code) + '/hands/' + n.pid);
      fbDelBeacon(roomPath(n.code) + '/seen/' + n.pid);
    }
    var geo = n.geo, publish = n.publish, onlyNear = n.onlyNear, nickName = M.onlineNick;
    M.net = null;
    net();
    net().geo = geo;
    net().publish = publish;
    net().onlyNear = onlyNear;
    M.onlineNick = nickName;
    M.G = null; M.prev = null; M.lastTableSig = ''; M.handFit = null;
    M.view = goOnline === false ? 'home' : 'online';
    if (goOnline === false) { M.view = 'home'; render(); return; }
    renderOnline();
    loadNearby();
  }
  function stopLoops() {
    var n = M.net;
    if (!n) return;
    if (n.poll) { clearInterval(n.poll); n.poll = null; }
    if (n.beat) { clearInterval(n.beat); n.beat = null; }
  }

  /* ══════════════════ 5km 주변 방 ══════════════════ */
  function ensureGeo(cb) {
    var n = net();
    if (n.geo) { cb(n.geo); return; }
    if (!navigator.geolocation) { cb(null); return; }
    navigator.geolocation.getCurrentPosition(
      function (pos) {
        n.geo = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        cb(n.geo);
      },
      function () { cb(null); },
      { timeout: 8000, maximumAge: 60000, enableHighAccuracy: false }
    );
  }
  function distanceM(lat1, lng1, lat2, lng2) {
    var R = 6371000;
    var toRad = function (d) { return d * Math.PI / 180; };
    var dLat = toRad(lat2 - lat1), dLng = toRad(lng2 - lng1);
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }
  function fmtDist(m) {
    if (m == null) return '';
    if (m < 1000) return Math.round(m / 10) * 10 + 'm';
    return (m / 1000).toFixed(1) + 'km';
  }
  function loadNearby(askGeo) {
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
          return fbGet(ROOT + '/' + c + '/meta').then(function (meta) { return { code: c, meta: meta }; }, function () { return null; });
        }));
      }).then(function (rooms) {
        var now = Date.now();
        var out = [];
        (rooms || []).forEach(function (r) {
          if (!r || !r.meta) return;
          var m = r.meta;
          if (m.status !== 'room') return;
          if (n.mode === 'host' && (m.code === n.code || r.code === n.code)) return;
          if (!m.updatedAt || now - m.updatedAt > 90000) return;
          var d = (geo && m.lat != null && m.lng != null) ? distanceM(geo.lat, geo.lng, m.lat, m.lng) : null;
          if (d != null && d > 5000) return;
          if (n.onlyNear && geo && d == null) return;   // 위치 공개 안 한 방은 '주변' 목록에서 제외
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
        n.nearby = out;
        n.nearbyState = 'done';
      }).catch(function () {
        n.nearbyState = 'error';
        n.nearbyMsg = '방 목록을 불러오지 못했어요.';
      }).then(function () {
        fillNearbyBox();
      });
    });
  }

  /* ══════════════════ 공개 API ══════════════════ */
  function mount(container, bridge) {
    M.root = container || null;
    M.bridge = bridge || window.GachaEarnBridge || null;
    M.view = 'home';
    M.G = null;
    M.timer = null;
    M.net = null;
    M.prev = null; M.lastTableSig = ''; M.handFit = null;
    net();
    if (!M.root) return;
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('beforeunload', onPageHide);
    render();
  }
  function onPageHide() {
    var n = M.net;
    if (!n || !n.code) return;
    if (n.mode === 'host') fbDelBeacon(roomPath(n.code));
    else if (n.mode === 'guest') {
      fbDelBeacon(roomPath(n.code) + '/players/' + n.pid);
      fbDelBeacon(roomPath(n.code) + '/hands/' + n.pid);
      fbDelBeacon(roomPath(n.code) + '/seen/' + n.pid);
    }
  }
  function teardown() {
    window.removeEventListener('pagehide', onPageHide);
    window.removeEventListener('beforeunload', onPageHide);
    clearTimeout(M.timer);
    if (M.G && M.G.players) M.G.players.forEach(function (p) { if (p.sayTimer) { clearTimeout(p.sayTimer); p.sayTimer = null; } });
    M.prev = null; M.lastTableSig = ''; M.handFit = null;
    stopDeclareTimer();
    var n = M.net;
    if (n && n.code) {
      if (n.mode === 'host') fbDelBeacon(roomPath(n.code));
      else if (n.mode === 'guest') {
        try {
          fetch(fbUrl(roomPath(n.code) + '/inbox/' + n.pid + '/' + key()), {
            method: 'PUT', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ t: 'leave' }), keepalive: true
          }).catch(function () {});
        } catch (e) {}
        fbDelBeacon(roomPath(n.code) + '/players/' + n.pid);
        fbDelBeacon(roomPath(n.code) + '/hands/' + n.pid);
        fbDelBeacon(roomPath(n.code) + '/seen/' + n.pid);
      }
    }
    stopLoops();
    M.net = null;
    M.G = null;
    M.root = null;
    M.view = 'home';
  }

  window.GachaOneCard = {
    mount: mount,
    teardown: teardown,
    isActive: function () { return !!M.root; },
    reset: function () { if (M.root) mount(M.root, M.bridge); },
    /* 검증용 */
    debug: function () {
      return {
        view: M.view, aiCount: M.aiCount,
        game: M.G ? { status: M.G.status, turn: M.G.turn, pending: M.G.pending, players: M.G.players.map(function (p) { return p.name + ':' + p.hand.length; }), discard: M.G.discard[M.G.discard.length - 1] } : null,
        net: M.net ? { mode: M.net.mode, code: M.net.code, status: M.net.status, players: M.net.players.length, myIndex: M.net.myIndex } : null
      };
    },
    sui: function (s) { return s; } // reserved
  };
})();
