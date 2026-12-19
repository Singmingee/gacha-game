/* =============================================================================
 *  js/highlow.js  ·  🎲 성운 하이로우 — 은하옥 더블 오어 낫싱 (v200)
 * -----------------------------------------------------------------------------
 *  · 돈 벌기 모달의 4번째 탭 / 홈의 [🎲 성운 하이로우] 칩에서 바로 열립니다.
 *  · 베팅 재화: 은하옥 (프리셋 10 · 20 · 50 · 100, 1회 최대 100).
 *  · 카드 등급 서열 9단계: N < R < HR < SR < SSR < UR < MYTH < CELESTIA < ASTRA.
 *    실제 활성 카드 풀(GachaEngine.POOL · hidden/deleted/뽑기 OFF/스페셜 제외)에서
 *    균등 추출 — 카드가 0장인 등급(예: SR)은 풀에서 자동 제외되어 확률·배당에 반영.
 *  · 동적 배당: HIGH / LOW 각각의 조건부 성공 확률(PUSH 제외) q 로
 *      m = 1 + (RTP / q - 1) * DECAY^연승   (RTP 0.92 · 최대 ×5 · 소수 2자리 내림)
 *    → 첫 판 기대 환원율 92% 이하(하우스 엣지), 연승이 길어질수록 초과 배당이 줄어
 *      1,600 잭팟 도달 확률을 극악으로 억제.
 *  · 하드 캡 1,600 은하옥: 누적 당첨금이 1,600 에 닿는 즉시 잭팟 자동 정산.
 *  · 최대 7연승: 7연승째에 1,600 미만이어도 잭팟 자동 정산.
 *  · 같은 등급 = PUSH (연승 · 판돈 유지, 다시 도전).
 *  · [도전 시작]을 누르는 즉시 은하옥 차감 + state 저장(즉시 RTDB PUT) —
 *    새로고침으로 판돈을 되돌리는 리세마라 차단. HIGH/LOW 선택 결과도 플립 연출 전에
 *    먼저 state 에 확정 저장합니다.
 *  · 0.65초 서스펜스(카드 떨림 + 빛 스캔 + 심장박동 lub-dub) → 3D 플립 공개.
 *
 *  · v205: 👥 친구 방 멀티플레이(/gacha/hlRooms/{code}) — 6자리 코드 · 열린 방 목록 ·
 *    공용 결정적 카드 시드(deckSeed) · 실시간 현황판 · 최종 순위표 · [한 판 더] · 👁️ 관전
 *  · v205: 🎲 전용 서스펜스 BGM(Sound.hlBgm) · 연승 텐션(1~3 → 4~5 → 6~7) · 드럼롤/오로라
 *    서스펜스 → 3D 플립 → 성공 차임·스파크·배율 팡 / 실패 셰이크·붉은 균열 / 정산 카운트업
 *
 *  의존: window.GachaBattleBridge (js/app.js) · GachaEngine (data/pool.js)
 *        window.Sound.hl · window.Sound.hlBgm (js/sound.js) · window.gradeLabel / GRADE_META
 * ========================================================================== */
(function (global) {
  'use strict';

  var ORDER = ['E', 'D', 'C', 'B', 'A', 'S', 'SS', 'SSS', 'SSS+'];   // N → ASTRA
  var PRESETS = [10, 20, 50, 100];
  var MIN_BET = 10;
  var MAX_BET = 100;
  var CAP = 1600;              // 판당 최대 당첨 상한 (하드 캡)
  var MAX_STREAK = 7;          // 최대 7연승 자동 정산
  var RTP = 0.92;              // 기본 환원율 92% (하우스 엣지 8%)
  var MAX_MULT = 5.0;          // 1회 최대 배당 ×5
  var DECAY = 0.65;            // 연승마다 초과 배당 ×0.65 (잭팟 격리)
  var SUSPENSE_MS = 650;       // 서스펜스 카드 떨림 0.65초
  /* ⚖️ v204 밸런스 — 하루 도전 제한 + 번개 에너지 소모 (돈이 너무 빨리 모이는 문제 방지) */
  var DAILY_LIMIT = 10;        // 하루 최대 10판 (KST 자정 초기화)
  var ENERGY_COST = 10;        // 판당 ⚡ 번개 에너지 10 소모

  /* 👥 v205 친구 방 — /gacha/hlRooms/{code} · 거리 제한 없음 */
  var ROOM_MAX = 6;
  var ROOM_POLL_MS = 1500;
  var ROOM_TTL_MS = 2 * 60 * 60 * 1000;
  var ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

  var root = null, panelEl = null, bridge = null;
  var anim = null;             // { out, card, stage:'suspense'|'reveal' }
  var animTimer = null, settleTimer = null, fxTimer = null;
  var speed = 1;               // 검증용 배속(기본 1 = 실제 0.65초)
  var forcedQueue = [];        // 검증용 다음 카드 강제 지정 큐 (솔로 전용)
  var busy = false;            // 전환 중 중복 클릭 방지

  /* 👥 v205 친구 방 상태 */
  var view = 'solo';           // 'solo' | 'room'
  var roomCode = null, room = null;
  var roomPollTimer = null, roomPollBusy = false;
  var roomPollFail = 0, roomPollNextAt = 0;   // ⚡ v208 — 실패 백오프(+지터) · 숨긴 탭 일시정지
  var roomNear = null, roomNearMsg = '';
  var roomCreatePublic = true;
  var roomViewKey = '';
  var roomWaitSig = '';
  var roomResultMin = false;
  var roomSyncT = null;
  var deckCache = { seed: 0, blocks: {} };
  var specState = null;        // 👁️ 관전 { code, el, room, busy, timer }

  /* ══════════════════════════════════════════════════════════════════════
   *  공용 유틸
   * ==================================================================== */
  function BR() { return bridge || global.GachaBattleBridge || null; }
  function ST() { var b = BR(); return b ? b.state : null; }
  function fb() { return global.GachaFB || null; }
  function enc(s) { return encodeURIComponent(String(s)); }
  function meInfo() {
    var b = BR();
    var me = b && b.me ? b.me() : null;
    if (!me) return null;
    return { id: me.id, nick: (b.nick && b.nick()) || me.nick || me.id };
  }
  function gl(g) { return global.gradeLabel ? global.gradeLabel(g) : g; }
  function ico(n) { try { if (typeof global.ico === 'function') return global.ico(n); } catch (e) {} return ''; }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmt(n) { try { return Number(n || 0).toLocaleString('ko-KR'); } catch (e) { return String(n || 0); } }
  function toast(m, k) { var b = BR(); if (b && b.toast) { try { b.toast(m, k); } catch (e) {} } }
  function saveNow() { var b = BR(); if (b && b.saveState) { try { b.saveState({ immediate: true }); } catch (e) {} } }
  function renderStatus() { var b = BR(); if (b && b.renderStatus) { try { b.renderStatus(); } catch (e) {} } }
  function logActivity(type, summary, detail) { var b = BR(); if (b && b.logActivity) { try { b.logActivity(type, summary, detail); } catch (e) {} } }
  function sfx(name, arg) {
    try {
      var S = global.Sound && global.Sound.hl;
      if (S && typeof S[name] === 'function') S[name](arg);
    } catch (e) {}
  }
  function uiSfx(kind) { try { if (global.Sound && global.Sound.ui) global.Sound.ui(kind || 'tap'); } catch (e) {} }
  function lite() { try { return !!(global.NebulaPerf && global.NebulaPerf.lite && global.NebulaPerf.lite()); } catch (e) { return false; } }
  function reduced() {
    try { if (global.NebulaPerf && global.NebulaPerf.reduced) return !!global.NebulaPerf.reduced; } catch (e) {}
    try { return !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return false; }
  }
  function ms(v) { return Math.max(1, Math.round(v * speed)); }

  /* ══════════════════════════════════════════════════════════════════════
   *  등급 · 카드 풀 · 동적 배당
   * ==================================================================== */
  function rankOf(g) { return ORDER.indexOf(g); }
  function labelOfRank(r) { return gl(ORDER[r]); }

  /** 활성 카드 풀 — 실제 등장 가능한 카드만 (삭제/비공개/뽑기 OFF/스페셜 제외) */
  function activePool() {
    var E = global.GachaEngine;
    if (!E || !Array.isArray(E.POOL)) return [];
    return E.POOL.filter(function (c) {
      return c && !c.deleted && !c.hidden && c.inGacha !== false && !c.special && rankOf(c.grade) >= 0;
    });
  }
  /** 등급별 확률 분포 — 0장 등급은 자동으로 0 */
  function distribution() {
    var pool = activePool();
    var counts = [0, 0, 0, 0, 0, 0, 0, 0, 0], byRank = [[], [], [], [], [], [], [], [], []];
    pool.forEach(function (c) { var r = rankOf(c.grade); counts[r] += 1; byRank[r].push(c); });
    return { counts: counts, byRank: byRank, total: pool.length };
  }
  function hasBothSides(r, counts) {
    var lo = 0, hi = 0;
    for (var i = 0; i < counts.length; i++) { if (i < r) lo += counts[i]; else if (i > r) hi += counts[i]; }
    return lo > 0 && hi > 0;
  }
  /**
   * HIGH / LOW 배당 — 기준 등급(baseRank) · 현재 연승(streak) 기준
   *  q = count / (higher + lower)  ← PUSH 제외 조건부 성공 확률
   *  m = 1 + (RTP / q - 1) * DECAY^streak, clamp [1.00, MAX_MULT], 소수 2자리 내림
   */
  function sidesFor(baseRank, streak, dist) {
    dist = dist || distribution();
    var counts = dist.counts, total = dist.total;
    var same = counts[baseRank] || 0, hiCount = 0, loCount = 0;
    for (var i = 0; i < 9; i++) { if (i > baseRank) hiCount += counts[i]; else if (i < baseRank) loCount += counts[i]; }
    function mk(count, other) {
      if (!count) return null;
      var resolved = count + other;
      var q = other === 0 ? 1 : count / resolved;
      var raw = RTP / q;
      var m = 1 + (raw - 1) * Math.pow(DECAY, streak);
      if (m > MAX_MULT) m = MAX_MULT;
      m = Math.floor(m * 100 + 1e-9) / 100;
      if (m < 1) m = 1;
      return {
        prob: q,                   // 조건부 성공 확률 (0~1)
        mult: m,                   // 이번에 맞히면 곱해지는 배당
        count: count,
        multCap: m === MAX_MULT,
        ev: q * m                  // 이번 베팅의 기대 환원율 (≤ 0.92)
      };
    }
    return {
      high: mk(hiCount, loCount),
      low: mk(loCount, hiCount),
      pushProb: total ? same / total : 0,
      total: total,
      counts: counts
    };
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  state.highlow — 기록 · 진행 중인 판 (즉시 저장으로 새로고침 리세마라 차단)
   * ==================================================================== */
  function two(n) { return (n < 10 ? '0' : '') + n; }
  /** KST 날짜 키 (YYYY-MM-DD) — 하루 도전 횟수 초기화 기준 */
  function kstDay(ts) {
    var d = new Date((ts == null ? Date.now() : ts) + 9 * 3600 * 1000);
    return d.getUTCFullYear() + '-' + two(d.getUTCMonth() + 1) + '-' + two(d.getUTCDate());
  }
  function hlState(create) {
    var st = ST();
    if (!st) return null;
    if (!st.highlow || typeof st.highlow !== 'object' || Array.isArray(st.highlow)) {
      if (!create) return null;
      st.highlow = {
        bestStreak: 0, bestWin: 0, plays: 0, wins: 0, losses: 0, pushes: 0, jackpots: 0,
        bet: 10, active: null, last: null,
        day: '', dailyCount: 0,
        room: { code: '', roundNo: 0, seed: 0, finished: false, resultType: '', gained: 0, streak: 0 }
      };
    }
    var h = st.highlow;
    ['bestStreak', 'bestWin', 'plays', 'wins', 'losses', 'pushes', 'jackpots'].forEach(function (k) {
      h[k] = Math.max(0, Math.floor(Number(h[k]) || 0));
    });
    /* 📅 v204 하루 도전 횟수 — KST 날짜가 바뀌면 자동으로 0 으로 초기화 */
    if (typeof h.day !== 'string') h.day = '';
    h.dailyCount = Math.max(0, Math.floor(Number(h.dailyCount) || 0));
    var today = kstDay();
    if (h.day !== today) { h.day = today; h.dailyCount = 0; }
    if (PRESETS.indexOf(Number(h.bet)) < 0) h.bet = 10;
    /* 👥 v205 친구 방 라운드 상태 정규화 */
    if (!h.room || typeof h.room !== 'object') h.room = { code: '', roundNo: 0, seed: 0, finished: false, resultType: '', gained: 0, streak: 0 };
    h.room.code = typeof h.room.code === 'string' ? h.room.code : '';
    h.room.roundNo = Math.max(0, Math.floor(Number(h.room.roundNo) || 0));
    h.room.seed = Math.max(0, Math.floor(Number(h.room.seed) || 0));
    h.room.finished = !!h.room.finished;
    h.room.resultType = typeof h.room.resultType === 'string' ? h.room.resultType : '';
    h.room.gained = Math.max(0, Math.floor(Number(h.room.gained) || 0));
    h.room.streak = Math.max(0, Math.floor(Number(h.room.streak) || 0));
    if (h.active && (typeof h.active !== 'object' || !h.active.baseId)) h.active = null;
    if (h.active) {
      h.active.inRoom = !!h.active.inRoom;
      h.active.deckSeed = Math.max(0, Math.floor(Number(h.active.deckSeed) || 0));
      h.active.deckPos = Math.max(0, Math.floor(Number(h.active.deckPos) || 0));
      h.active.roundNo = Math.max(0, Math.floor(Number(h.active.roundNo) || 0));
      var a = h.active;
      a.bet = Math.max(MIN_BET, Math.min(MAX_BET, Math.floor(Number(a.bet) || MIN_BET)));
      a.pot = Math.max(0, Math.min(CAP, Math.floor(Number(a.pot) || 0)));
      a.streak = Math.max(0, Math.min(MAX_STREAK - 1, Math.floor(Number(a.streak) || 0)));
      a.baseRank = rankOf(a.baseGrade || '');
      if (a.baseRank < 0) {
        var bc = global.GachaEngine && global.GachaEngine.BY_ID ? global.GachaEngine.BY_ID[a.baseId] : null;
        a.baseRank = bc ? rankOf(bc.grade) : 0;
      }
      a.baseGrade = ORDER[a.baseRank];
      if (a.phase !== 'continue') a.phase = 'choose';
      if (!Array.isArray(a.history)) a.history = [];
      if (a.last && typeof a.last !== 'object') a.last = null;
    }
    if (h.last && typeof h.last !== 'object') h.last = null;
    return h;
  }
  function gemsOf(st) { return Math.max(0, Math.floor(Number(st && st.gems) || 0)); }
  function cardOf(id) {
    var E = global.GachaEngine;
    return (E && E.BY_ID && E.BY_ID[id]) || null;
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  카드 추출 (활성 풀 균등 · 기준 카드는 양방향이 가능한 카드로 재추첨)
   * ==================================================================== */
  function drawBaseCard(dist) {
    dist = dist || distribution();
    if (forcedQueue.length) {
      var fid = forcedQueue.shift();
      var fc = cardOf(fid);
      if (fc) return fc;
    }
    var pool = activePool();
    if (!pool.length) return null;
    var valid = pool.filter(function (c) { return hasBothSides(rankOf(c.grade), dist.counts); });
    var src = valid.length ? valid : pool;
    return src[Math.floor(Math.random() * src.length)] || null;
  }
  function drawNextCard() {
    if (forcedQueue.length) {
      var fid = forcedQueue.shift();
      var fc = cardOf(fid);
      if (fc) return fc;
    }
    var pool = activePool();
    if (!pool.length) return null;
    return pool[Math.floor(Math.random() * pool.length)] || null;
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  👥 v205 친구 방 — 공용 결정적 카드 시드(deckSeed) · 방 관리 · 실시간 동기
   * ==================================================================== */
  function rngFrom(seed) {
    var a = (Number(seed) || 1) >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  /** 시드 + 블록 번호로 활성 카드 풀을 결정적으로 셔플한 카드 ID 배열 */
  function deckBlockIds(seed, block) {
    seed = (Number(seed) || 1) >>> 0;
    if (!deckCache || deckCache.seed !== seed) deckCache = { seed: seed, blocks: {} };
    if (deckCache.blocks[block]) return deckCache.blocks[block];
    var pool = activePool();
    var ids = pool.map(function (c) { return c.id; });
    var rnd = rngFrom((seed + block * 7919 + 1337) >>> 0);
    for (var i = ids.length - 1; i > 0; i--) {
      var j = Math.floor(rnd() * (i + 1));
      var tmp = ids[i]; ids[i] = ids[j]; ids[j] = tmp;
    }
    deckCache.blocks[block] = ids;
    return ids;
  }
  /** 공용 덱의 pos 번째 카드 — 방 안의 모든 참가자가 같은 시드 → 같은 순서를 봅니다 */
  function deckCardAt(seed, pos) {
    var pool = activePool();
    if (!pool.length || !seed) return null;
    pos = Math.max(0, Math.floor(Number(pos) || 0));
    var blockLen = pool.length;
    var ids = deckBlockIds(seed, Math.floor(pos / blockLen));
    var id = ids[pos % blockLen];
    var card = cardOf(id);
    if (card) return card;
    /* 풀이 바뀐 경우를 대비한 안전 폴백 — 같은 시드면 같은 카드 */
    var sorted = pool.map(function (c) { return c.id; }).sort();
    return cardOf(sorted[pos % sorted.length]) || pool[pos % pool.length] || null;
  }

  function normCode(v) { return String(v == null ? '' : v).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6); }
  function genRoomCode() {
    var c = '';
    for (var i = 0; i < 6; i++) c += ROOM_CODE_CHARS[Math.floor(Math.random() * ROOM_CODE_CHARS.length)];
    return c;
  }
  function roomPlayerRec(me, isHost) {
    return {
      uid: me.id, nick: me.nick, host: !!isHost, joinedAt: Date.now(), left: false,
      finished: false, state: 'idle', streak: 0, pot: 0, bet: 10, gained: 0, resultType: '', updatedAt: Date.now()
    };
  }
  function roomPlayersOf(r) {
    if (!r || !r.players) return [];
    return Object.keys(r.players).map(function (k) {
      var p = r.players[k]; if (!p || typeof p !== 'object') return null;
      if (!p.uid) p.uid = k; if (!p.nick) p.nick = k;
      return p;
    }).filter(Boolean);
  }
  function otherRoomPlayers(r, myId) {
    return roomPlayersOf(r).filter(function (p) { return p.uid !== myId && !p.left; });
  }
  function roomAllDone(r) {
    if (!r || !r.players) return false;
    var list = roomPlayersOf(r).filter(function (p) { return !p.left; });
    if (!list.length) return false;
    return list.every(function (p) { return !!p.finished; });
  }
  /** 최종 순위 — 획득 은하옥 ↓ · 연승 ↓ · 먼저 참가한 순 */
  function roomRankList(r) {
    var list = roomPlayersOf(r).filter(function (p) { return !p.left; });
    list.sort(function (a, b) {
      if ((b.gained || 0) !== (a.gained || 0)) return (b.gained || 0) - (a.gained || 0);
      if ((b.streak || 0) !== (a.streak || 0)) return (b.streak || 0) - (a.streak || 0);
      return (a.joinedAt || 0) - (b.joinedAt || 0);
    });
    return list;
  }
  /** 실시간 현황판 순서 — 정산 완료(획득↓) → 진행 중(누적↓) → 대기 → 나감 */
  function roomBoardList(r) {
    function grp(p) { return p.left ? 3 : (p.finished ? 0 : (p.state === 'playing' ? 1 : 2)); }
    var list = roomPlayersOf(r);
    list.sort(function (a, b) {
      var ga = grp(a), gb = grp(b);
      if (ga !== gb) return ga - gb;
      if (ga === 0) {
        if ((b.gained || 0) !== (a.gained || 0)) return (b.gained || 0) - (a.gained || 0);
        return (b.streak || 0) - (a.streak || 0);
      }
      if (ga === 1) {
        if ((b.pot || 0) !== (a.pot || 0)) return (b.pot || 0) - (a.pot || 0);
        return (b.streak || 0) - (a.streak || 0);
      }
      return (a.joinedAt || 0) - (b.joinedAt || 0);
    });
    return list;
  }
  function roomStatusInfo(p) {
    if (!p) return { cls: 'wait', txt: '대기 중' };
    if (p.left) return { cls: 'left', txt: '🚪 나감' };
    if (p.finished) {
      if (p.resultType === 'lose') return { cls: 'lose', txt: '💀 탈락' };
      if (p.resultType === 'streak7') return { cls: 'jack', txt: '🏆 7연승 잭팟' };
      if (p.resultType === 'jackpot') return { cls: 'jack', txt: '🏆 1,600 잭팟' };
      if (p.resultType === 'cash') return { cls: 'cash', txt: '💰 정산 완료 +' + fmt(p.gained) + ' 은하옥' };
      return { cls: 'wait', txt: '대기 중' };
    }
    if (p.state === 'playing') return { cls: 'play', txt: '진행 중 ' + (p.streak || 0) + '연승' };
    return { cls: 'wait', txt: '대기 중' };
  }
  /** 지금 친구 방 게임 화면인가 (대기실·메뉴 제외) */
  function isRoomGame() {
    return !!(view === 'room' && roomCode && room && room.players && (room.status === 'playing' || room.status === 'result'));
  }
  /** 현재 방 라운드와 일치하는 내 로컬 방 상태 (없으면 null) */
  function currentRoomRound(h) {
    h = h || hlState(false);
    if (!h || !h.room || !room || !roomCode) return null;
    if (h.room.code !== roomCode || h.room.roundNo !== room.roundNo || h.room.seed !== room.deckSeed) return null;
    return h.room;
  }
  /** 방 라운드가 바뀜(새 시드) → 로컬 방 상태·이전 라운드 진행 판 정리 */
  function ensureRoomRound() {
    if (!roomCode || !room || !room.players) return false;
    if (room.status !== 'playing' && room.status !== 'result') return false;
    var h = hlState(true);
    var changed = false;
    if (!h.room || h.room.code !== roomCode || h.room.roundNo !== room.roundNo || h.room.seed !== room.deckSeed) {
      h.room = { code: roomCode, roundNo: room.roundNo, seed: room.deckSeed, finished: false, resultType: '', gained: 0, streak: 0 };
      changed = true;
    }
    if (h.active && h.active.inRoom && (h.active.roundNo || 0) !== room.roundNo) { h.active = null; changed = true; }
    if (changed) saveNow();
    return changed;
  }
  function myRoomRec() {
    var me = meInfo(), h = hlState(false);
    if (!me || !room || !room.players) return null;
    var base = room.players[me.id] || { joinedAt: Date.now() };
    var rr = currentRoomRound(h);
    var a = (h && h.active && h.active.inRoom && h.active.roundNo === room.roundNo) ? h.active : null;
    var finished = !!(rr && rr.finished);
    var state = finished ? (rr.resultType === 'lose' ? 'bust' : 'settled') : (a ? 'playing' : 'idle');
    return {
      uid: me.id, nick: me.nick, host: room.host === me.id, joinedAt: base.joinedAt || Date.now(),
      left: false, finished: finished, state: state,
      streak: finished ? (rr.streak || 0) : (rr ? (rr.streak || 0) : 0),
      pot: finished ? 0 : (a ? a.pot : 0),
      bet: a ? a.bet : ((h && h.bet) || base.bet || 10),
      gained: finished ? (rr.gained || 0) : 0,
      resultType: finished ? (rr.resultType || '') : '',
      updatedAt: Date.now()
    };
  }
  function roomSyncNow() {
    if (!isRoomGame()) return;
    var me = meInfo(), G = fb(), rec = myRoomRec();
    if (!me || !G || !rec) return;
    if (!room.players) room.players = {};
    room.players[me.id] = rec;
    G.patch('/hlRooms/' + enc(roomCode) + '/players/' + enc(me.id), rec).catch(function () {});
    updateRoomPanel();
    setTimeout(function () { roomPollOnce(); }, 260);
  }
  function roomSyncSoon() {
    if (roomSyncT) return;
    roomSyncT = setTimeout(function () { roomSyncT = null; roomSyncNow(); }, 140);
  }
  function bumpPresence() {
    try { var b = BR(); if (b && b.presenceBeat) b.presenceBeat(); } catch (e) {}
  }
  function bumpTension() {
    try {
      var h = hlState(false); var a = h && h.active;
      var streak = a ? (a.streak || 0) : 0;
      if (global.Sound && global.Sound.hlBgm && global.Sound.hlBgm.tension) global.Sound.hlBgm.tension(streak);
    } catch (e) {}
  }
  /** 👁️ 접속자 상태 — 친구 방에 있으면 관전 가능 */
  function activity() {
    try {
      if (isActive() && roomCode && room && view === 'room' && room.status) {
        return { kind: 'hl', code: roomCode, phase: room.status };
      }
    } catch (e) {}
    return null;
  }

  /* ── 친구 방 — 열린 방 목록 ──────────────────────────────────────────── */
  function refreshOpenRooms() {
    var G = fb(); if (!G) return;
    roomNear = null; roomNearMsg = '열린 친구 방을 찾는 중…';
    if (view === 'room' && !roomCode) render();
    G.get('/hlRooms').then(function (all) {
      var me = meInfo(), out = [], now = Date.now();
      Object.keys(all || {}).forEach(function (code) {
        var r = all[code];
        if (!r || typeof r !== 'object' || !r.host) return;
        if (r.isPublic === false) return;
        if (r.host === (me && me.id)) return;
        if (r.createdAt && now - r.createdAt > ROOM_TTL_MS) return;
        var cnt = 0;
        Object.keys(r.players || {}).forEach(function (k) { if (r.players[k] && !r.players[k].left) cnt++; });
        if (r.status === 'waiting' && cnt >= ROOM_MAX) return;
        out.push({ code: code, hostNick: r.hostNick || '친구', count: cnt, status: r.status || 'waiting', createdAt: r.createdAt || 0, roundNo: r.roundNo || 0 });
      });
      var ord = { waiting: 0, result: 1, playing: 2 };
      out.sort(function (a, b) {
        var oa = ord[a.status] == null ? 3 : ord[a.status], ob = ord[b.status] == null ? 3 : ord[b.status];
        if (oa !== ob) return oa - ob;
        return (b.createdAt || 0) - (a.createdAt || 0);
      });
      roomNear = out;
      roomNearMsg = out.length ? '' : '지금 열려 있는 친구 방이 없어요 — 방을 만들거나 방 코드로 입장해 보세요.';
      if (view === 'room' && !roomCode) render();
    }, function () {
      roomNear = []; roomNearMsg = '열린 친구 방 목록을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.';
      if (view === 'room' && !roomCode) render();
    });
  }

  /* ── 친구 방 — 만들기 · 코드 입장 ──────────────────────────────────── */
  function createRoomNow() {
    var me = meInfo(), G = fb();
    if (!me || !G || roomCode) return;
    var attempt = 0;
    var tryOne = function () {
      var code = genRoomCode();
      G.get('/hlRooms/' + enc(code)).then(function (ex) {
        if (ex && (ex.host || ex.players)) { if (attempt++ < 5) tryOne(); else toast('방 코드를 만들지 못했어요 — 다시 시도해 주세요', 'warn'); return; }
        var now = Date.now();
        var payload = {
          code: code, host: me.id, hostNick: me.nick, createdAt: now, status: 'waiting',
          isPublic: !!roomCreatePublic, maxPlayers: ROOM_MAX, roundNo: 0, deckSeed: 0, players: {}
        };
        payload.players[me.id] = roomPlayerRec(me, true);
        return G.put('/hlRooms/' + enc(code), payload).then(function () {
          roomCode = code; room = payload; view = 'room'; roomViewKey = ''; roomResultMin = false;
          startRoomPoll(); bumpPresence();
          uiSfx('gold'); toast('친구 방을 만들었어요 — 코드 ' + code, 'gold');
          render();
        });
      }).catch(function () { toast('방을 만들지 못했어요 — 연결을 확인해 주세요', 'warn'); });
    };
    tryOne();
  }
  function joinRoomByCode(raw) {
    var code = normCode(raw), me = meInfo(), G = fb();
    if (!me || !G) return;
    if (code.length !== 6) { toast('6자리 방 코드를 입력해 주세요', 'warn'); uiSfx('off'); return; }
    G.get('/hlRooms/' + enc(code)).then(function (r) {
      if (!r || (!r.host && !r.players)) { toast('그 코드의 방을 찾을 수 없어요', 'warn'); return; }
      if (r.players && r.players[me.id] && !r.players[me.id].left) { enterRoom(code, r); return; }
      if (r.status === 'playing') { toast('이미 게임 중인 방이에요 — 관전하거나 끝난 뒤에 입장해 주세요', 'warn'); return; }
      var cnt = 0;
      Object.keys(r.players || {}).forEach(function (k) { if (r.players[k] && !r.players[k].left) cnt++; });
      if (cnt >= ROOM_MAX) { toast('방이 가득 찼어요 (최대 ' + ROOM_MAX + '명)', 'warn'); return; }
      var rec = roomPlayerRec(me, false);
      if (r.status === 'result') { rec.finished = true; rec.state = 'idle'; }   /* 다음 판 대기 참가 */
      return G.patch('/hlRooms/' + enc(code) + '/players/' + enc(me.id), rec).then(function () {
        return G.get('/hlRooms/' + enc(code));
      }).then(function (r2) {
        var rr = (r2 && r2.host) ? r2 : r;
        if (!rr.players) rr.players = {};
        if (!rr.players[me.id]) rr.players[me.id] = rec;
        enterRoom(code, rr);
        uiSfx('gold'); toast('친구 방에 참가했어요 — 코드 ' + code, 'gold');
      });
    }).catch(function () { toast('방에 참가하지 못했어요 — 연결을 확인해 주세요', 'warn'); });
  }
  function enterRoom(code, r) {
    roomCode = code; room = r; view = 'room'; roomViewKey = ''; roomResultMin = false; roomWaitSig = '';
    startRoomPoll();
    ensureRoomRound();
    bumpPresence(); bumpTension();
    render();
    if (r && (r.status === 'playing' || r.status === 'result')) setTimeout(function () { roomPollOnce(); }, 400);
  }
  function roomCopyCode() {
    var code = roomCode || '';
    if (!code) return;
    var done = function () { uiSfx('on'); toast('방 코드를 복사했어요 — ' + code + ' · 친구에게 보내 주세요', 'gold'); };
    var fallback = function () {
      try {
        var ta = document.createElement('textarea');
        ta.value = code; ta.setAttribute('readonly', '');
        ta.style.position = 'fixed'; ta.style.left = '-9999px'; ta.style.top = '0';
        document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, code.length);
        var ok = false; try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
        document.body.removeChild(ta);
        if (ok) { done(); return; }
      } catch (e) {}
      toast('방 코드: ' + code + ' — 길게 눌러 복사해 주세요', 'gold');
    };
    try {
      if (global.navigator && navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(code).then(done, fallback);
        return;
      }
    } catch (e) {}
    fallback();
  }
  /** 방장 [게임 시작] / [한 판 더] — 새 공용 카드 시드로 라운드 시작 */
  function roomHostStart() {
    var me = meInfo(), G = fb();
    if (!me || !G || !roomCode || !room) return;
    if (room.host !== me.id) { toast('방장만 시작할 수 있어요', 'warn'); return; }
    if (room.status === 'playing') return;
    var seed = Math.floor(Math.random() * 2147483000) + 1;
    var roundNo = (room.status === 'waiting' && !room.roundNo) ? 1 : Math.max(1, (Number(room.roundNo) || 0) + 1);
    var now = Date.now();
    var reset = {};
    Object.keys(room.players || {}).forEach(function (k) {
      var p = room.players[k]; if (!p) return;
      if (p.left) { reset[k] = null; return; }
      reset[k] = {
        uid: p.uid || k, nick: p.nick || k, host: k === room.host, joinedAt: p.joinedAt || now,
        left: false, finished: false, state: 'idle', streak: 0, pot: 0, bet: p.bet || 10, gained: 0, resultType: '', updatedAt: now
      };
    });
    var patch = { status: 'playing', deckSeed: seed, roundNo: roundNo, startedAt: now, finishedAt: 0, players: reset };
    room.status = 'playing'; room.deckSeed = seed; room.roundNo = roundNo; room.startedAt = now; room.finishedAt = 0;
    if (!room.players) room.players = {};
    Object.keys(reset).forEach(function (k) { if (reset[k]) room.players[k] = reset[k]; else delete room.players[k]; });
    G.patch('/hlRooms/' + enc(roomCode), patch).catch(function () {});
    var h = hlState(true);
    h.room = { code: roomCode, roundNo: roundNo, seed: seed, finished: false, resultType: '', gained: 0, streak: 0 };
    if (h.active && h.active.inRoom && h.active.roundNo !== roundNo) h.active = null;
    saveNow();
    roomViewKey = room.status + '|' + roundNo + '|' + seed;
    roomResultMin = false;
    uiSfx('gold'); sfx('start');
    toast('라운드 ' + roundNo + ' 시작! 모두 같은 카드 순서로 플레이합니다 — 베팅을 고르고 도전하세요', 'gold');
    bumpPresence(); bumpTension();
    render();
  }
  function leaveRoom(showToast) {
    var me = meInfo(), G = fb(), code = roomCode, r = room;
    stopRoomPoll();
    var forfeited = false;
    var h = hlState(false);
    if (h && h.active && h.active.inRoom) forfeited = true;
    if (code && G && me && r) {
      var others = otherRoomPlayers(r, me.id);
      if (!others.length) {
        G.del('/hlRooms/' + enc(code)).catch(function () {});
      } else if (r.status === 'waiting' || r.status === 'result') {
        if (r.host === me.id) {
          var next = others[0];
          G.patch('/hlRooms/' + enc(code), { host: next.uid, hostNick: next.nick }).catch(function () {});
          G.patch('/hlRooms/' + enc(code) + '/players/' + enc(next.uid), { host: true }).catch(function () {});
        }
        G.del('/hlRooms/' + enc(code) + '/players/' + enc(me.id)).catch(function () {});
      } else {
        G.patch('/hlRooms/' + enc(code) + '/players/' + enc(me.id), { left: true, finished: true, state: 'left', resultType: '', gained: 0, updatedAt: Date.now() }).catch(function () {});
        if (r.host === me.id) {
          var nx = others[0];
          G.patch('/hlRooms/' + enc(code), { host: nx.uid, hostNick: nx.nick }).catch(function () {});
          G.patch('/hlRooms/' + enc(code) + '/players/' + enc(nx.uid), { host: true }).catch(function () {});
        }
      }
    }
    if (h && h.active && h.active.inRoom) { h.active = null; h.last = null; saveNow(); }
    if (h && h.room && h.room.code === code) { h.room = { code: '', roundNo: 0, seed: 0, finished: false, resultType: '', gained: 0, streak: 0 }; saveNow(); }
    roomCode = null; room = null; view = 'room'; roomViewKey = ''; roomResultMin = false;
    bumpPresence(); bumpTension();
    if (showToast !== false) toast(forfeited ? '친구 방에서 나왔어요 — 진행 중이던 판은 포기 처리됐어요' : '친구 방에서 나왔어요', forfeited ? 'warn' : 'tap');
    if (root) render();
  }
  function onRoomClosed() {
    stopRoomPoll();
    var code = roomCode;
    var h = hlState(false);
    if (h && h.active && h.active.inRoom) { h.active = null; h.last = null; saveNow(); }
    if (h && h.room && h.room.code === code) { h.room = { code: '', roundNo: 0, seed: 0, finished: false, resultType: '', gained: 0, streak: 0 }; saveNow(); }
    roomCode = null; room = null; roomViewKey = ''; view = 'room';
    bumpPresence(); bumpTension();
    if (root) render();
    toast('친구 방이 닫혔어요', 'warn');
  }
  function stopRoomPoll() {
    if (roomPollTimer) { clearInterval(roomPollTimer); roomPollTimer = null; }
    roomPollBusy = false;
    if (roomSyncT) { clearTimeout(roomSyncT); roomSyncT = null; }
  }
  function startRoomPoll() {
    stopRoomPoll();
    if (!roomCode) return;
    roomPollTimer = setInterval(roomPollOnce, ROOM_POLL_MS);
  }
  function roomPollOnce() {
    if (!roomCode || roomPollBusy) return;
    if (document.hidden) return;                       // ⚡ v208 — 가려진 탭에서는 방 폴링 정지
    if (Date.now() < roomPollNextAt) return;
    var G = fb(); if (!G) return;
    roomPollBusy = true;
    G.get('/hlRooms/' + enc(roomCode)).then(function (r) {
      roomPollBusy = false; roomPollFail = 0; roomPollNextAt = 0;
      if (!roomCode) return;
      if (!r || (!r.host && !r.players)) { onRoomClosed(); return; }
      room = r;
      if (view === 'room' && room.status === 'waiting') {
        var sig = JSON.stringify(r.players || {}) + '|' + (r.host || '') + '|' + room.status;
        if (sig !== roomWaitSig) { roomWaitSig = sig; render(); }
        return;
      }
      if (room.status === 'playing' || room.status === 'result') {
        ensureRoomRound();
        if (room.status === 'playing' && roomAllDone(room)) {
          room.status = 'result'; room.finishedAt = room.finishedAt || Date.now();
          G.patch('/hlRooms/' + enc(roomCode), { status: 'result', finishedAt: room.finishedAt }).catch(function () {});
        }
        var key = room.status + '|' + room.roundNo + '|' + room.deckSeed;
        if (key !== roomViewKey) {
          if (anim || busy) return;            /* 연출이 끝나면 finishAnim 의 render() 가 반영 */
          roomViewKey = key; roomResultMin = false; bumpTension(); render();
        } else {
          updateRoomPanel();
        }
      } else if (view === 'room') {
        render();
      }
    }, function () {
      roomPollBusy = false;
      roomPollFail = Math.min(4, roomPollFail + 1);
      roomPollNextAt = Date.now() + Math.round(Math.min(30000, ROOM_POLL_MS * Math.pow(2, roomPollFail)) * (0.8 + Math.random() * 0.4));
    });
  }
  function roomOpenFromLobby() {
    view = 'room'; render(); refreshOpenRooms();
  }
  function roomSoloBack() {
    if (roomCode) leaveRoom(false);
    view = 'solo'; render();
  }

  /* ── 👁️ v205 하이로우 친구 방 관전 ──────────────────────────────────── */
  function stopSpectate() {
    if (specState) {
      if (specState.timer) clearInterval(specState.timer);
      if (specState.overlay && specState.el && specState.el.parentNode) specState.el.parentNode.removeChild(specState.el);
      specState = null;
    }
  }
  function specLoad() {
    var sp = specState; if (!sp || sp.busy) return;
    if (document.hidden) return;                       // ⚡ v208 — 숨긴 탭에서는 관전 폴링 정지
    if (sp.nextAt && Date.now() < sp.nextAt) return;
    var G = fb(); if (!G) return;
    if (!sp.el || !document.body.contains(sp.el)) { stopSpectate(); return; }
    sp.busy = true;
    G.get('/hlRooms/' + enc(sp.code)).then(function (r) {
      if (specState !== sp) return;
      sp.busy = false; sp.fail = 0; sp.nextAt = 0; sp.room = r; specPaint();
    }, function () {
      if (specState !== sp) return;
      sp.busy = false;
      sp.fail = Math.min(4, (sp.fail || 0) + 1);
      sp.nextAt = Date.now() + Math.round(Math.min(15000, 1500 * Math.pow(2, sp.fail)) * (0.8 + Math.random() * 0.4));
    });
  }
  function specPaint() {
    var sp = specState; if (!sp || !sp.el) return;
    if (!document.body.contains(sp.el)) { stopSpectate(); return; }
    var host = sp.el.querySelector('.hl-spec') || sp.el;
    var r = sp.room;
    var me = meInfo();
    if (!r || (!r.host && !r.players)) {
      host.innerHTML = '<div class="hl-spec-msg">👁️ 방을 찾을 수 없어요 — 이미 닫혔거나 끝났을 수 있어요.</div>' +
        '<div class="hl-spec-actions"><button type="button" class="hl-x" data-close="1" data-hl="specClose">닫기</button></div>';
      return;
    }
    var list = roomBoardList(r);
    var rows = list.map(function (p, i) {
      var si = roomStatusInfo(p);
      var mine = me && p.uid === me.id;
      return '<div class="hl-spec-row ' + si.cls + (mine ? ' me' : '') + '">' +
        '<span class="rk">' + (p.left ? '-' : (i + 1)) + '</span>' +
        '<span class="nick">' + esc(p.nick || p.uid) + (mine ? ' (나)' : '') + (p.uid === r.host ? ' 👑' : '') + '</span>' +
        '<span class="stt ' + si.cls + '">' + si.txt + '</span>' +
        '<span class="meta">' + (p.state === 'playing' && p.pot ? ('누적 ' + fmt(p.pot) + ' 은하옥 · ') : '') + '연승 ' + (p.streak || 0) + '</span>' +
        '<span class="gn">' + (p.finished ? ((p.gained ? '+' + fmt(p.gained) : '0') + ' 은하옥') : (p.pot ? fmt(p.pot) + ' 은하옥' : '-')) + '</span>' +
      '</div>';
    }).join('');
    var isPlay = r.status === 'playing', isRes = r.status === 'result' || roomAllDone(r);
    host.innerHTML = '<div class="hl-spec-head">' +
        '<span class="hl-spec-tag ' + (isPlay && !isRes ? 'live' : (isRes ? 'done' : 'wait')) + '">' + (isRes ? '🏆 라운드 종료 — 최종 순위' : (isPlay ? '● LIVE — 플레이 중' : '대기실 — 곧 시작')) + '</span>' +
        '<span>방 코드 <b>' + esc(sp.code) + '</b></span><span>방장 ' + esc(r.hostNick || r.host || '') + '</span>' +
        '<span>라운드 ' + (r.roundNo || 1) + '</span><span>' + list.length + ' / ' + ROOM_MAX + '명</span></div>' +
      '<div class="hl-spec-list">' + (rows || '<p class="hl-spec-msg">아직 참가자가 없어요.</p>') + '</div>' +
      '<p class="hl-spec-note">💡 관전 전용 화면 — 실시간 현황을 1.5초마다 새로고침해요. 나가거나 점수에 영향을 주지 않아요.</p>' +
      '<div class="hl-spec-actions"><button type="button" class="hl-x" data-close="1" data-hl="specClose">닫기</button></div>';
  }
  /** 👁️ 관전 (모달) — 접속자 목록·친구 목록에서 부를 때 */
  function spectate(code, meta) {
    var b = BR(); if (!b || !b.openModal) return;
    code = normCode(code);
    if (code.length !== 6) { toast('방 코드가 올바르지 않아요', 'warn'); return; }
    b.openModal('hlSpectate', '👁️ 관전 — 성운 하이로우 친구 방 ' + code, function (el) {
      stopSpectate();
      el.innerHTML = '<div class="hl-spec"></div>';
      var sp = { code: code, el: el, room: null, busy: false, timer: null, meta: meta || {} };
      specState = sp;
      sp.timer = setInterval(function () { if (!document.hidden) specLoad(); }, 1500);
      specLoad();
    });
  }
  /** 👁️ 관전 (하이로우 친구 방 목록 → 하이로우 화면 위 오버레이) */
  function openRoomSpectate(code) {
    if (!root) { spectate(code); return; }
    code = normCode(code);
    if (code.length !== 6) return;
    stopSpectate();
    var ov = document.createElement('div');
    ov.className = 'hl-specov';
    ov.setAttribute('data-hl', 'specov');
    ov.innerHTML = '<div class="hl-spec"></div>';
    root.appendChild(ov);
    var sp = { code: code, el: ov, room: null, busy: false, timer: null, overlay: true };
    specState = sp;
    sp.timer = setInterval(function () { if (!document.hidden) specLoad(); }, 1500);
    specLoad();
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  게임 진행
   * ==================================================================== */
  function startRound(bet) {
    var st = ST(); if (!st) { toast('로그인이 필요해요.', 'warn'); return false; }
    if (busy) return false;
    var h = hlState(true);
    var inRoom = isRoomGame();
    if (inRoom) {
      var rrNow = currentRoomRound(h);
      if (room.status !== 'playing') { toast('이번 라운드가 끝났어요 — 방장이 [한 판 더]를 누르면 다음 라운드가 열려요', 'warn'); return false; }
      if (rrNow && rrNow.finished) { toast('이번 라운드는 이미 정산했어요 — 다른 친구를 기다려 주세요', 'warn'); return false; }
      if (!room.players || !meInfo() || !room.players[meInfo().id]) { toast('방 참가 정보를 확인하지 못했어요', 'warn'); return false; }
    }
    if (h.active) { toast('진행 중인 판이 있어요 — 먼저 판을 마무리해 주세요.', 'warn'); return false; }
    /* 📅 v204 하루 최대 10판 — KST 자정에 초기화 */
    if ((h.dailyCount || 0) >= DAILY_LIMIT) {
      toast('오늘의 하이로우 도전을 모두 사용했어요 (' + DAILY_LIMIT + '/' + DAILY_LIMIT + '판) — 내일 자정에 초기화돼요.', 'warn');
      return false;
    }
    bet = Math.floor(Number(bet) || 0);
    if (PRESETS.indexOf(bet) < 0) { toast('베팅 금액은 10 · 20 · 50 · 100 은하옥 중에서 골라 주세요.', 'warn'); return false; }
    if (gemsOf(st) < bet) { toast('은하옥이 부족해요 — 도전하려면 ' + bet + ' 은하옥이 필요해요.', 'warn'); return false; }
    /* ⚡ v204 번개 에너지 10 소모 — 관리자 무한 번개(isOwner)면 소모 없이 통과 */
    var b = BR();
    var infused = false;
    try { infused = !!(b && b.staminaInfinite && b.staminaInfinite()); } catch (e) { infused = false; }
    if (!infused) {
      var haveE = 0;
      try { haveE = b && b.stamina ? Math.floor(Number(b.stamina()) || 0) : 0; } catch (e) { haveE = 0; }
      if (haveE < ENERGY_COST) {
        toast('⚡ 번개 에너지가 부족해요 — 하이로우 도전에는 ' + ENERGY_COST + '개가 필요해요 (보유 ' + haveE + ' · 10분마다 +1 자동 충전)', 'warn');
        return false;
      }
    }
    var dist = distribution();
    var base = null, deckSeed = 0, deckPos = 0;
    if (inRoom) {
      /* 🎲 친구 방 — 방의 공용 카드 시드로 모두가 같은 기준 카드·다음 카드 순서를 봅니다 */
      deckSeed = Number(room.deckSeed) || 0;
      if (!deckSeed) { toast('방의 공용 카드 시드를 확인하지 못했어요.', 'warn'); return false; }
      var pos = 0;
      while (pos < 2000) {
        var dc = deckCardAt(deckSeed, pos++);
        if (!dc) break;
        if (hasBothSides(rankOf(dc.grade), dist.counts)) { base = dc; break; }
      }
      deckPos = pos;
      if (!base) { toast('카드 풀을 불러오지 못했어요.', 'warn'); return false; }
    } else {
      base = drawBaseCard(dist);
      if (!base) { toast('카드 풀을 불러오지 못했어요.', 'warn'); return false; }
    }
    if (!infused) {
      var paid = true;
      try { paid = b && b.spendStamina ? b.spendStamina(ENERGY_COST) : true; } catch (e) { paid = false; }
      if (paid === false) return false;
    }
    /* ⚡ 도전 시작 즉시 판돈 차감 · 도전 횟수 +1 + 서버 저장 (새로고침 리세마라 차단) */
    st.gems = gemsOf(st) - bet;
    h.plays = (h.plays || 0) + 1;
    h.dailyCount = Math.min(DAILY_LIMIT, (h.dailyCount || 0) + 1);
    h.day = kstDay();
    /* 🎯 v203 오늘의 현상금 — 하이로우 도전 · 은하옥 사용 */
    try { if (global.NebulaBounty) { global.NebulaBounty.bump('highlow', 1); global.NebulaBounty.bump('spend', bet); } } catch (e) {}
    h.bet = bet;
    h.last = null;
    h.active = {
      bet: bet, pot: bet, streak: 0,
      baseId: base.id, baseGrade: base.grade, baseRank: rankOf(base.grade),
      phase: 'choose', history: [], last: null, startedAt: Date.now()
    };
    if (inRoom) {
      h.active.inRoom = true; h.active.deckSeed = deckSeed; h.active.deckPos = deckPos; h.active.roundNo = room.roundNo;
      h.room = { code: roomCode, roundNo: room.roundNo, seed: deckSeed, finished: false, resultType: '', gained: 0, streak: 0 };
    }
    saveNow();
    renderStatus();
    anim = null;
    render();
    if (inRoom) { roomSyncNow(); bumpPresence(); }
    sfx('start');
    bumpTension();
    return true;
  }

  function chooseSide(side) {
    var st = ST(); var h = hlState(true);
    if (!st || !h || !h.active || h.active.phase !== 'choose' || busy) return false;
    if (side !== 'high' && side !== 'low') return false;
    var a = h.active;
    var dist = distribution();
    var sides = sidesFor(a.baseRank, a.streak, dist);
    var sd = side === 'high' ? sides.high : sides.low;
    if (!sd) { toast('그 방향은 이 기준 카드에서 나올 수 없어요.', 'warn'); return false; }
    var inRoomRound = !!(a.inRoom && a.deckSeed);
    var card;
    if (inRoomRound) {
      /* 🎲 친구 방 — 공용 시드 덱에서 다음 카드 (방 안 모두 같은 순서) */
      card = deckCardAt(a.deckSeed, a.deckPos || 0);
      if (card) a.deckPos = (a.deckPos || 0) + 1;
    } else {
      card = drawNextCard();
    }
    if (!card) { toast('카드 풀을 불러오지 못했어요.', 'warn'); return false; }
    var nr = rankOf(card.grade);
    var result = nr > a.baseRank ? 'high' : (nr < a.baseRank ? 'low' : 'push');
    var win = result === side;
    var prevPot = a.pot;
    var out = {
      side: side, result: result, win: win, push: result === 'push',
      cardId: card.id, cardRank: nr, mult: sd.mult, prevPot: prevPot,
      pot: prevPot, streak: a.streak, settled: null, amount: 0,
      prevBaseId: a.baseId, prevBaseGrade: a.baseGrade, prevBaseRank: a.baseRank
    };

    /* ⚡ 결과를 연출 전에 먼저 state 에 확정 저장 (플립 중 새로고침해도 결과 고정) */
    out.prevGems = gemsOf(st); out.newGems = out.prevGems;
    if (result === 'push') {
      h.pushes = (h.pushes || 0) + 1;
      a.last = { type: 'push', cardId: card.id, cardRank: nr, ts: Date.now() };
      if (inRoomRound) h.room.streak = a.streak || 0;
      saveNow();
      if (inRoomRound) roomSyncSoon();
    } else if (win) {
      var newPot = Math.min(CAP, Math.floor(prevPot * sd.mult + 1e-6));
      var newStreak = a.streak + 1;
      a.pot = newPot;
      a.streak = newStreak;
      a.baseId = card.id;
      a.baseGrade = card.grade;
      a.baseRank = nr;
      a.history.push({ mult: sd.mult, pot: newPot, cardId: card.id, rank: nr });
      a.last = { type: 'win', cardId: card.id, cardRank: nr, mult: sd.mult, prevPot: prevPot, pot: newPot, streak: newStreak, side: side, ts: Date.now() };
      out.pot = newPot; out.streak = newStreak;
      if (newPot >= CAP || newStreak >= MAX_STREAK) {
        var jack = newPot >= CAP;
        settleRound(st, h, newPot, jack ? 'jackpot' : 'streak7', newStreak);
        out.settled = jack ? 'jackpot' : 'streak7';
        out.amount = newPot;
        out.newGems = gemsOf(st);
      } else {
        a.phase = 'continue';
        if (inRoomRound) h.room.streak = newStreak;
        saveNow();
        if (inRoomRound) roomSyncSoon();
      }
    } else {
      h.losses = (h.losses || 0) + 1;
      h.bestStreak = Math.max(h.bestStreak || 0, a.streak || 0);
      h.last = {
        type: 'lose', bet: a.bet, pot: 0, lost: prevPot, cardId: card.id, cardRank: nr,
        side: side, streak: a.streak || 0, baseGrade: a.baseGrade, ts: Date.now()
      };
      h.active = null;
      if (inRoomRound) { h.room.finished = true; h.room.resultType = 'lose'; h.room.gained = 0; h.room.streak = h.last.streak; }
      saveNow();
      if (inRoomRound) roomSyncSoon();
    }

    /* 🎬 v205 — 연승 텐션 서스펜스(드럼롤 · 오로라 맥동) 0.65초 → 3D 플립 → 결과 */
    anim = { out: out, card: card, stage: 'suspense' };
    busy = true;
    render();
    sfx('suspense', (a.streak || 0) + 1);
    try { if (global.Sound && global.Sound.hlBgm) global.Sound.hlBgm.tension((a.streak || 0) + 1); } catch (e) {}
    clearTimeout(animTimer); clearTimeout(settleTimer);
    animTimer = setTimeout(function () { revealAnim(card, out); }, reduced() ? ms(60) : ms(SUSPENSE_MS));
    return true;
  }

  function revealAnim(card, out) {
    if (!anim || !root) return;
    anim.stage = 'reveal';
    root.classList.remove('is-suspense');
    root.setAttribute('data-tension', String(Math.min(3, Math.max(0, out.streak || 0))));
    var nc = root.querySelector('.hl-card-next');
    if (nc) {
      nc.classList.remove('is-suspense');
      nc.classList.remove('is-down');        /* 3D 플립 — 뒷면 → 앞면 */
      if (out.push) nc.classList.add('is-push');
      else if (out.win) nc.classList.add('is-hit');
      else nc.classList.add('is-miss');
    }
    var st = root.querySelector('[data-hl="stamp"]');
    if (st) {
      st.textContent = out.push ? 'PUSH' : (out.win ? '적중!' : '실패');
      st.className = 'hl-stamp is-on ' + (out.push ? 'push' : (out.win ? 'win' : 'lose'));
    }
    if (out.win) {
      var potEl = root.querySelector('[data-hl="pot"]');
      countUpPot(potEl, out.prevPot, out.pot);
      /* v205 — 배율 뱃지 팡! · 금빛/별빛 파편 스파크 */
      var mp = root.querySelector('[data-hl="multpop"]');
      if (mp) {
        mp.textContent = '×' + Number(out.mult || 1).toFixed(2) + (out.settled ? ' 정산!' : '');
        mp.className = 'hl-multpop is-on' + (out.streak >= 4 ? ' big' : '') + (out.settled ? ' jack' : '');
        setTimeout(function () { if (mp && mp.parentNode) mp.className = 'hl-multpop'; }, reduced() ? 200 : 1000);
      }
      spawnSparks(out);
      if (out.settled) {
        var gemEl = root.querySelector('[data-hl="gems"]');
        if (gemEl && typeof out.newGems === 'number') countUpEl(gemEl, out.prevGems, out.newGems);
      }
    }
    if (out.push) sfx('push');
    else if (out.win) sfx(out.settled ? 'jackpot' : 'win', out.streak);
    else sfx('lose');
    paintFx(out);
    /* 결과에 맞춰 카운트업·버튼 갱신 — 플립이 끝나면 최종 화면 */
    var after = out.push ? 900 : 950;
    clearTimeout(settleTimer);
    settleTimer = setTimeout(function () { finishAnim(out); }, reduced() ? ms(Math.min(120, after)) : ms(after));
  }

  function finishAnim(out) {
    busy = false;
    anim = null;
    if (!root) return;
    render();
    bumpTension();
    if (out.push) toast('PUSH — 같은 등급! 판돈 유지 · 다시 도전', 'gold');
    else if (out.win && !out.settled) toast('적중! 누적 ' + fmt(out.pot) + ' 은하옥 — 한 번 더 갈지 챙길지 고르세요!', 'gold');
    else if (out.settled === 'jackpot') toast('🎉 1,600 은하옥 잭팟 달성! 자동 정산되었어요!', 'gold');
    else if (out.settled === 'streak7') toast('🔥 7연승 잭팟! ' + fmt(out.amount) + ' 은하옥 자동 정산!', 'gold');
    else if (!out.win) toast('아쉽다! 판돈과 누적 당첨금이 0이 되었어요.', 'warn');
  }

  function continueRound() {
    var st = ST(); var h = hlState(true);
    if (!st || !h || !h.active || h.active.phase !== 'continue' || busy) return false;
    h.active.phase = 'choose';
    h.active.last = null;
    saveNow();
    render();
    uiSfx('tab');
    return true;
  }

  function cashOut() {
    var st = ST(); var h = hlState(true);
    if (!st || !h || !h.active || h.active.phase !== 'continue' || busy) return false;
    var prevGems = gemsOf(st);
    settleRound(st, h, h.active.pot, 'cash', h.active.streak);
    anim = null; busy = false;
    render();
    sfx('cash');
    var gemEl = root && root.querySelector('[data-hl="gems"]');
    if (gemEl) countUpEl(gemEl, prevGems, gemsOf(st));
    if (root) {
      root.classList.add('fx-cash');
      clearTimeout(fxTimer);
      fxTimer = setTimeout(function () { if (root) root.classList.remove('fx-cash'); }, lite() ? 500 : 1200);
      spawnSparks({ win: true, streak: h.last ? h.last.streak : 0, settled: false, cash: true });
    }
    bumpTension();
    toast('💰 ' + fmt(h.last.amount) + ' 은하옥을 챙겼어요!', 'gold');
    return true;
  }

  /** 정산 — 은하옥 지급 · 기록 갱신 · 즉시 저장 */
  function settleRound(st, h, amount, type, streak) {
    amount = Math.max(0, Math.min(CAP, Math.floor(Number(amount) || 0)));
    st.gems = gemsOf(st) + amount;
    h.wins = (h.wins || 0) + 1;
    h.bestWin = Math.max(h.bestWin || 0, amount);
    h.bestStreak = Math.max(h.bestStreak || 0, streak || 0);
    if (type === 'jackpot' || type === 'streak7') h.jackpots = (h.jackpots || 0) + 1;
    h.last = { type: type, amount: amount, streak: streak || 0, ts: Date.now() };
    var act = h.active;
    var wasRoom = !!(act && act.inRoom);
    if (wasRoom && h.room && h.room.code && h.room.roundNo === act.roundNo) {
      h.room.finished = true; h.room.resultType = type; h.room.gained = amount; h.room.streak = streak || 0;
    }
    h.active = null;
    saveNow();
    if (wasRoom) roomSyncSoon();
    renderStatus();
    var label = type === 'cash' ? '정산' : (type === 'jackpot' ? '1,600 잭팟' : '7연승 잭팟');
    logActivity('highlow', '🎲 성운 하이로우 ' + label + ' · +' + amount + ' 은하옥 (' + (streak || 0) + '연승)', { amount: amount, streak: streak || 0, type: type });
    /* 🎯 v203 오늘의 현상금 — 하이로우 정산 승리 */
    try { if (global.NebulaBounty) global.NebulaBounty.bump('highlowWin', 1); } catch (e) {}
    /* 📢 v202 실시간 전광판 — 5연승 이상 챙기기 또는 1,600 은하옥 잭팟 */
    try { if (global.GachaTicker) global.GachaTicker.announceHighLow({ amount: amount, streak: streak || 0, type: type }); } catch (e) {}
  }

  function backToIdle() {
    var h = hlState(false);
    if (h && !h.active) h.last = null;
    saveNow();
    render();
    uiSfx('tab');
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  검증용 계산 — 1,600 도달 확률(최적 선택 가정) · 스텝 기대값
   * ==================================================================== */
  function capProbability(bet) {
    bet = Math.max(1, Math.floor(Number(bet) || 100));
    if (bet >= CAP) return 0;
    var dist = distribution(), counts = dist.counts;
    var memo = {};
    function sideAt(r, hi, streak) {
      var cnt = 0, other = 0;
      for (var i = 0; i < 9; i++) {
        if (hi) { if (i > r) cnt += counts[i]; else if (i < r) other += counts[i]; }
        else { if (i < r) cnt += counts[i]; else if (i > r) other += counts[i]; }
      }
      if (!cnt) return null;
      var q = other === 0 ? 1 : cnt / (cnt + other);
      var m = 1 + (RTP / q - 1) * Math.pow(DECAY, streak);
      if (m > MAX_MULT) m = MAX_MULT;
      m = Math.floor(m * 100 + 1e-9) / 100;
      if (m < 1) m = 1;
      return { q: q, m: m };
    }
    function F(streak, pot, r) {
      if (pot >= CAP) return 1;
      if (streak >= MAX_STREAK) return 0;
      var key = streak + '|' + pot + '|' + r;
      if (memo[key] !== undefined) return memo[key];
      var best = 0;
      for (var s = 0; s < 2; s++) {
        var hi = s === 0;
        var sd = sideAt(r, hi, streak);
        if (!sd) continue;
        var npot = Math.min(CAP, Math.floor(pot * sd.m + 1e-6));
        var val;
        if (npot >= CAP) val = sd.q;
        else if (streak + 1 >= MAX_STREAK) val = 0;
        else {
          var tot = 0, acc = 0;
          for (var j = 0; j < 9; j++) {
            if (!counts[j]) continue;
            if ((hi && j > r) || (!hi && j < r)) { tot += counts[j]; acc += counts[j] * F(streak + 1, npot, j); }
          }
          val = tot ? sd.q * acc / tot : 0;
        }
        if (val > best) best = val;
      }
      memo[key] = best;
      return best;
    }
    var valid = [], totW = 0;
    for (var r = 0; r < 9; r++) {
      if (counts[r] > 0 && hasBothSides(r, counts)) { valid.push(r); totW += counts[r]; }
    }
    if (!totW) return 0;
    var p = 0;
    for (var k = 0; k < valid.length; k++) p += counts[valid[k]] * F(0, bet, valid[k]);
    return p / totW;
  }

  /** 등급별 · 연승별 · 방향별 배당/확률/기대값 표 (검증용) */
  function evTable() {
    var dist = distribution(), out = [];
    for (var r = 0; r < 9; r++) {
      if (!dist.counts[r] || !hasBothSides(r, dist.counts)) continue;
      var row = { rank: r, grade: ORDER[r], label: labelOfRank(r), count: dist.counts[r], sides: {} };
      ['high', 'low'].forEach(function (dir) {
        var sd = sidesFor(r, 0, dist)[dir];
        if (sd) row.sides[dir] = { prob: sd.prob, mult: sd.mult, ev: sd.ev };
      });
      out.push(row);
    }
    return out;
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  렌더링
   * ==================================================================== */
  function cardFaceHtml(card, extraCls) {
    if (!card) return '';
    var meta = (global.GRADE_META && global.GRADE_META[card.grade]) || { color: '#8f9cff' };
    var art = (card.img && card.mediaType !== 'video')
      ? '<img class="hl-art" src="' + esc(card.img) + '" alt="" loading="lazy" decoding="async" onerror="this.style.display=\'none\'">'
      : '';
    return '<div class="hl-face-in ' + (extraCls || '') + '" style="--g:' + meta.color + '">' +
      art + '<span class="hl-face-shade"></span>' +
      '<span class="hl-grade">' + esc(gl(card.grade)) + '</span>' +
      '<span class="hl-rank">Lv.' + (rankOf(card.grade) + 1) + '</span>' +
      '<div class="hl-face-tx"><b>' + esc(card.name || '') + '</b><i>' + esc(card.title || '') + '</i></div>' +
    '</div>';
  }

  function pipsHtml(h, a) {
    var hist = (a && Array.isArray(a.history)) ? a.history : [];
    var made = a ? a.streak : 0;
    var out = '';
    for (var i = 1; i <= MAX_STREAK; i++) {
      var done = i <= made;
      var mTxt = done && hist[i - 1] ? ('×' + Number(hist[i - 1].mult).toFixed(2)) : '';
      out += '<i class="hl-pip' + (done ? ' is-done' : '') + (i === made + 1 && a ? ' is-next' : '') + (i === MAX_STREAK ? ' is-last' : '') + '">' +
        '<b>' + i + '</b><em>' + (mTxt || (i === MAX_STREAK ? '잭팟' : '연승')) + '</em></i>';
    }
    return out;
  }

  function lastBannerHtml(h) {
    var l = h && h.last;
    if (!l || (h && h.active)) return '';
    if (l.type === 'lose') {
      return '<div class="hl-last lose">' + ico('skull') + ' <b>판돈 ' + fmt(l.bet) + ' 은하옥 소멸</b> — ' + fmt(l.lost || 0) + ' 누적 당첨금이 0이 되었어요 · ' + (l.streak || 0) + '연승에서 아쉽게 실패</div>';
    }
    if (l.type === 'cash') {
      return '<div class="hl-last win">' + ico('coin') + ' <b>+' + fmt(l.amount) + ' 은하옥 정산 완료!</b> — ' + (l.streak || 0) + '연승 · 지금 챙기기 성공</div>';
    }
    if (l.type === 'jackpot') {
      return '<div class="hl-last jackpot">✨ <b>JACKPOT! +1,600 은하옥 (상한 도달!)</b> — ' + (l.streak || 0) + '연승 · ' + fmt(l.amount) + ' 은하옥 자동 정산</div>';
    }
    if (l.type === 'streak7') {
      return '<div class="hl-last jackpot">🔥 <b>7연승 잭팟! +' + fmt(l.amount) + ' 은하옥</b> — 최대 연승 달성 · 자동 정산 완료</div>';
    }
    return '';
  }

  function actionsHtml(st, h, a) {
    if (anim) {
      return '<div class="hl-wait">' + (anim.stage === 'suspense'
        ? '<b class="hl-wait-big">💓 심장이 뛴다…</b><span>다음 카드가 뒤집히고 있어요!</span>'
        : '<b class="hl-wait-big">카드 공개!</b><span>결과를 확인하는 중…</span>') + '</div>';
    }
    if (!a) {
      /* 👥 v205 친구 방 — 이번 라운드를 이미 마쳤거나 라운드가 끝난 상태 */
      if (isRoomGame() && room) {
        var rrh = currentRoomRound(h);
        var roundDone = room.status !== 'playing';
        if (roundDone || (rrh && rrh.finished)) {
          var resLine = '';
          if (rrh && rrh.finished) {
            if (rrh.resultType === 'lose') resLine = '💀 탈락 — 판돈과 누적 당첨금이 0이 되었어요 (' + (rrh.streak || 0) + '연승에서 실패)';
            else if (rrh.resultType === 'streak7') resLine = '🏆 7연승 잭팟! +' + fmt(rrh.gained) + ' 은하옥 자동 정산';
            else if (rrh.resultType === 'jackpot') resLine = '🏆 1,600 잭팟! +' + fmt(rrh.gained) + ' 은하옥 자동 정산';
            else resLine = '💰 정산 완료 +' + fmt(rrh.gained) + ' 은하옥 (' + (rrh.streak || 0) + '연승)';
          } else {
            resLine = '🏁 이번 라운드가 끝났어요 — 방장이 [한 판 더]를 누르면 다음 라운드가 열려요';
          }
          var dLeft = Math.max(0, DAILY_LIMIT - Math.max(0, Math.floor(Number(h && h.dailyCount) || 0)));
          return lastBannerHtml(h) +
            '<div class="hl-roomwait' + (rrh && rrh.resultType === 'lose' ? ' lose' : (rrh && rrh.finished ? ' win' : '')) + '" data-hl="roomwait">' +
              '<b class="hl-rw-line">' + resLine + '</b>' +
              '<span class="hl-rw-sub">오늘 남은 도전 ' + dLeft + '/' + DAILY_LIMIT + '판 · 라운드 ' + (room.roundNo || 1) + '</span>' +
            '</div>' +
            '<button class="hl-start hl-rw-resultbtn" type="button" data-hl="roomResultShow">🏆 최종 순위표 보기</button>' +
            '<p class="hl-note">' + ico('users') + ' 친구들이 모두 정산하면 <b>최종 방 순위표</b>가 뜨고, 방장이 <b>[한 판 더]</b>로 다음 판을 열 수 있어요.</p>';
        }
      }
      var sel = Number(h && h.bet) || 10;
      var betBtns = PRESETS.map(function (v, i) {
        return '<button class="hl-bet' + (sel === v ? ' is-on' : '') + '" type="button" data-hl="bet:' + v + '" data-bet="' + v + '" aria-pressed="' + (sel === v) + '">' +
          '<span>' + fmt(v) + '</span><i>은하옥</i>' + (i === PRESETS.length - 1 ? '<em>최대</em>' : '') + '</button>';
      }).join('');
      /* ⚖️ v204 — 오늘 남은 도전 N/10판 · ⚡ -10 표시 · 소진 시 잠금 */
      var dailyCount = Math.max(0, Math.floor(Number(h && h.dailyCount) || 0));
      var dailyLeft = Math.max(0, DAILY_LIMIT - dailyCount);
      var dailyDone = dailyLeft <= 0;
      var infused = false, haveE = 0;
      var bb = BR();
      try { infused = !!(bb && bb.staminaInfinite && bb.staminaInfinite()); } catch (e) { infused = false; }
      try { haveE = (bb && bb.stamina) ? Math.floor(Number(bb.stamina()) || 0) : 0; } catch (e) { haveE = 0; }
      var canGems = gemsOf(st) >= sel;
      var canEnergy = infused || haveE >= ENERGY_COST;
      var can = canGems && canEnergy && !dailyDone;
      var startInner = dailyDone
        ? (ico('clock') + ' 오늘 도전 완료 (내일 자정 초기화)')
        : (ico('dice') + ' 도전 시작 — <b>' + fmt(sel) + ' 은하옥</b> · ⚡ -' + ENERGY_COST);
      return lastBannerHtml(h) +
        '<div class="hl-daily' + (dailyDone ? ' is-done' : '') + '" data-hl="daily">' +
          '<span class="hl-daily-txt">오늘 남은 도전 <b>' + dailyLeft + '/' + DAILY_LIMIT + '판</b></span>' +
          '<span class="hl-daily-en">⚡ <b>-' + ENERGY_COST + '</b> 번개 에너지</span>' +
          (infused ? '<span class="hl-daily-inf">∞ 무한 번개</span>' : '<span class="hl-daily-have">보유 ⚡ ' + fmt(haveE) + '</span>') +
        '</div>' +
        '<div class="hl-bethead"><b>베팅 금액</b><span>보유 은하옥 <b>' + fmt(gemsOf(st)) + '</b> · 최대 상한 <b>1,600 은하옥</b> · 1회 최대 베팅 100</span></div>' +
        '<div class="hl-bets">' + betBtns + '</div>' +
        '<button class="hl-start" type="button" data-hl="start"' + (can ? '' : ' disabled') + '>' + startInner + '</button>' +
        (dailyDone
          ? '<p class="hl-note hl-done-note">' + ico('clock') + ' 오늘의 도전 ' + DAILY_LIMIT + '판을 모두 사용했어요 — <b>매일 자정(KST)</b>에 자동으로 다시 충전됩니다.</p>'
          : '<p class="hl-note">' + ico('bolt') + ' 도전 시작을 누르면 판돈과 <b>⚡ 번개 에너지 ' + ENERGY_COST + '</b>이 즉시 차감되고 서버에 저장돼요 (새로고침으로 되돌릴 수 없어요).</p>' +
            (!canEnergy ? '<p class="hl-note hl-warn">⚡ 번개 에너지가 부족해요 — 도전에는 <b>' + ENERGY_COST + '개</b>가 필요해요 (보유 ' + fmt(haveE) + ' · 10분마다 +1 자동 충전)</p>' : ''));
    }
    var dist = distribution();
    var sides = sidesFor(a.baseRank, a.streak, dist);
    if (a.phase === 'choose') {
      function sideBtn(dir, sd) {
        if (!sd) return '<button class="hl-choice ' + dir + '" type="button" disabled><span class="hlc-dir">' + (dir === 'high' ? '▲ HIGH' : '▼ LOW') + '</span><b>불가</b><i>이 기준 카드에서는 나올 수 없어요</i></button>';
        var nextVal = Math.min(CAP, Math.floor(a.pot * sd.mult + 1e-6));
        var pct = Math.round(sd.prob * 1000) / 10;
        var capped = Math.min(CAP, Math.floor(a.pot * sd.mult)) >= CAP;
        return '<button class="hl-choice ' + dir + '" type="button" data-hl="side:' + dir + '" data-side="' + dir + '">' +
          '<span class="hlc-dir">' + (dir === 'high' ? '▲ HIGH' : '▼ LOW') + '</span>' +
          '<b class="hlc-mult">×' + sd.mult.toFixed(2) + '</b>' +
          '<i class="hlc-next">' + (capped ? '1,600 상한 도달' : '예상 당첨 ' + fmt(nextVal) + ' 은하옥') + '</i>' +
          '<small class="hlc-prob">성공 확률 ' + pct.toFixed(1) + '% · 같은 등급 PUSH ' + Math.round(sides.pushProb * 1000) / 10 + '%</small>' +
        '</button>';
      }
      return '<div class="hl-choose-head"><span>기준 <b>' + esc(labelOfRank(a.baseRank)) + '</b>보다 ' + (a.streak + 1) + '번째 도전 · <b>' + (a.streak + 1) + '연승 도전</b></span>' +
          '<span>PUSH 확률 ' + (Math.round(sides.pushProb * 1000) / 10).toFixed(1) + '%</span></div>' +
        '<div class="hl-choices">' + sideBtn('high', sides.high) + sideBtn('low', sides.low) + '</div>' +
        '<p class="hl-note">' + ico('bolt') + ' 맞히면 누적 당첨금에 배당이 곱해져요 · 틀리면 판돈과 누적 당첨금이 즉시 <b>0</b>!</p>';
    }
    if (a.phase === 'continue') {
      var last = a.last || {};
      var remainMult = a.pot > 0 ? (CAP / a.pot) : 0;
      return '<div class="hl-result win">' + ico('fire') + ' <b>적중! ×' + Number(last.mult || 1).toFixed(2) + '</b> → 누적 <b>' + fmt(a.pot) + ' 은하옥</b>' +
          (a.pot >= CAP * 0.6 ? ' · 1,600 상한까지 ×' + remainMult.toFixed(2) : '') + '</div>' +
        '<div class="hl-continue-btns">' +
          '<button class="hl-more" type="button" data-hl="more">' + ico('fire') + ' 한 번 더 도전</button>' +
          '<button class="hl-cash" type="button" data-hl="cash">' + ico('coin') + ' 지금 ' + fmt(a.pot) + ' 은하옥 챙기기</button>' +
        '</div>' +
        '<p class="hl-note">' + ico('bolt') + ' 7연승 또는 1,600 도달 시 잭팟 자동 정산! · 한 번 더 도전하면 다음 배당으로 이어져요.</p>';
    }
    return '';
  }

  function render() {
    if (!root) return;
    var st = ST(); var h = hlState(true);
    if (!st || !h) return;
    if (view === 'room') {
      if (!roomCode || !room) { paintRoomMenu(st, h); return; }
      if (room.status === 'waiting') { paintWaitingRoom(st, h); return; }
      if (room.status === 'playing' || room.status === 'result') { paintGame(st, h); return; }
      paintRoomMenu(st, h); return;
    }
    paintGame(st, h);
  }

  function headHtml(st, h, opts) {
    opts = opts || {};
    return '<header class="hl-top">' +
        '<button class="hl-exit" type="button" data-hl="exit" aria-label="나가기">✕ <span>나가기</span></button>' +
        '<div class="hl-title"><span class="hl-tico" aria-hidden="true">' + (opts.ico || '🎲') + '</span><b>' + (opts.title || '성운 하이로우') + '</b>' +
          (opts.badge === false ? '' : '<span class="cw-new-badge hl-new-badge">NEW</span>') +
          (opts.roomCode ? '<span class="hl-roomcode" data-hl="roomcode">👥 ' + esc(opts.roomCode) + '</span>' : '') +
        '</div>' +
        '<div class="hl-topr">' +
          '<span class="hl-wallet" title="보유 은하옥">' + ico('galaxy') + ' <b data-hl="gems">' + fmt(gemsOf(st)) + '</b></span>' +
          (opts.right || '') +
          (opts.help === false ? '' : '<button class="hl-helpbtn" type="button" data-hl="help">? 규칙</button>') +
        '</div>' +
      '</header>';
  }

  function paintGame(st, h) {
    var a = h.active;
    var inRoom = isRoomGame();
    var me = meInfo();
    var dist = distribution();
    /* 🎬 연출 중에는 기준 카드를 '직전 기준 카드'로 유지해 결과를 미리 노출하지 않습니다 */
    var baseIdShown = (anim && anim.out.prevBaseId) ? anim.out.prevBaseId : (a ? a.baseId : null);
    var baseCard = baseIdShown ? cardOf(baseIdShown) : null;
    var sides = a && a.phase === 'choose' ? sidesFor(a.baseRank, a.streak, dist) : null;

    /* 카드 무대 */
    var baseHtml, nextHtml, nextCls = 'hl-card hl-card-next';
    if (baseCard) {
      baseHtml = cardFaceHtml(baseCard);
      if (anim) {
        if (anim.stage === 'suspense') nextCls += ' is-down is-suspense';
        else nextCls += (reduced() ? '' : ' is-revealed');
      } else {
        nextCls += ' is-down';
      }
      nextHtml = '<div class="hl-card-inner">' +
          '<div class="hl-face hl-face-front">' + (anim && anim.card ? cardFaceHtml(anim.card) : '') + '</div>' +
          '<div class="hl-face hl-face-back"><span class="hl-back-mark">?</span><i class="hl-back-ring"></i></div>' +
        '</div>' +
        '<div class="hl-scan" aria-hidden="true"></div>' +
        '<div class="hl-stamp" data-hl="stamp"></div>';
    } else {
      baseHtml = '<div class="hl-face-blank"><b>?</b><span>도전 시작을 누르면<br>기준 카드가 깔려요</span></div>';
      nextHtml = '<div class="hl-card-inner"><div class="hl-face hl-face-front"></div><div class="hl-face hl-face-back"><span class="hl-back-mark">?</span><i class="hl-back-ring"></i></div></div><div class="hl-scan" aria-hidden="true"></div><div class="hl-stamp" data-hl="stamp"></div>';
      nextCls += ' is-down';
    }

    /* 🎬 서스펜스 중에는 직전 판돈, 플립 후에는 새 누적 당첨금 */
    var pot = anim ? anim.out.prevPot : (a ? a.pot : 0);
    var remain = a && a.pot > 0 && (a.phase === 'continue' || (anim && anim.stage === 'reveal' && anim.out.win)) ? ('남은 배수 ×' + (CAP / a.pot).toFixed(2)) : ('최대 ×' + (CAP / (Number(h.bet) || PRESETS[0])).toFixed(1) + ' 까지');
    var trackNote = a ? ((a.streak || 0) + '연승 진행 중') : (inRoom ? '친구 방 · 라운드 ' + (room.roundNo || 1) : '최대 상한 1,600 은하옥');
    var wl = (h.wins || 0) + '승 ' + (h.losses || 0) + '패' + (h.pushes ? ' · PUSH ' + h.pushes : '');
    var dailyLeftTop = Math.max(0, DAILY_LIMIT - Math.max(0, Math.floor(Number(h.dailyCount) || 0)));
    var tension = anim ? Math.min(3, Math.max(0, (anim.out.streak || 0) + (anim.stage === 'suspense' ? 1 : 0))) : Math.min(3, Math.max(0, a ? (a.streak || 0) : 0));
    try {
      root.classList.toggle('is-suspense', !!(anim && anim.stage === 'suspense'));
      root.setAttribute('data-tension', String(tension));
      root.style.setProperty('--tension', String(tension));
    } catch (e) {}

    var friendBtn = inRoom ? '' :
      '<button class="hl-friendbtn" type="button" data-hl="roomOpen" title="친구랑 같이하기 — 친구 방 만들기 · 열린 방 · 코드 입장">👥 <span>친구랑<span class="hl-fb-rest"> 같이하기</span></span></button>';

    root.innerHTML =
      '<div class="hl-bg" aria-hidden="true"><i></i><i></i><i></i></div>' +
      headHtml(st, h, { roomCode: inRoom ? roomCode : '', right: friendBtn }) +
      '<main class="hl-main' + (inRoom ? ' has-room' : '') + '">' +
        (inRoom ? '<aside class="hl-roompanel" data-hl="roompanel">' + roomPanelInner() + '</aside>' : '') +
        '<div class="hl-maincol">' +
          '<section class="hl-track" aria-label="연승 트랙">' +
            '<div class="hl-track-top">' +
              '<div class="hl-potbox"><span class="hl-potlbl">누적 당첨금</span><b class="hl-pot" data-hl="pot" data-pot="' + pot + '">' + fmt(pot) + '</b><span class="hl-unit">은하옥</span></div>' +
              '<div class="hl-chips">' +
                '<span class="hl-chip cap" data-hl="cap">최대 상한 1,600 은하옥</span>' +
                '<span class="hl-chip remain" data-hl="remain">' + remain + '</span>' +
                '<span class="hl-chip state" data-hl="statetxt">' + trackNote + '</span>' +
                '<span class="hl-chip daily" data-hl="dailychip">오늘 남은 도전 ' + dailyLeftTop + '/' + DAILY_LIMIT + '판 · ⚡ -' + ENERGY_COST + '</span>' +
              '</div>' +
            '</div>' +
            '<div class="hl-pips" data-hl="pips">' + pipsHtml(h, a) + '</div>' +
            '<div class="hl-records">' +
              '<span>최고 연승 <b data-hl="bestStreak">' + (h.bestStreak || 0) + '</b></span>' +
              '<span>최고 당첨 <b data-hl="bestWin">' + fmt(h.bestWin || 0) + '</b> 은하옥</span>' +
              '<span>전적 <b data-hl="wl">' + wl + '</b></span>' +
              '<span>잭팟 <b data-hl="jackpots">' + (h.jackpots || 0) + '</b>회</span>' +
            '</div>' +
          '</section>' +
          '<section class="hl-stage" aria-label="카드 무대">' +
            '<div class="hl-card hl-card-base' + (baseCard ? '' : ' is-empty') + '" data-hl="basecard" style="--g:' + (baseCard && global.GRADE_META[baseCard.grade] ? global.GRADE_META[baseCard.grade].color : '#8f9cff') + '">' +
              '<div class="hl-card-inner"><div class="hl-face hl-face-front">' + baseHtml + '</div></div>' +
              '<span class="hl-card-tag">기준 카드' + (baseCard ? ' · ' + esc(gl(baseCard.grade)) : '') + '</span>' +
            '</div>' +
            '<div class="hl-mid" aria-hidden="true">' +
              '<span class="hl-arrow high' + (sides && sides.high ? ' is-on' : '') + '">▲ HIGH</span>' +
              '<span class="hl-vs">VS</span>' +
              '<span class="hl-arrow low' + (sides && sides.low ? ' is-on' : '') + '">▼ LOW</span>' +
            '</div>' +
            '<div class="' + nextCls + '" data-hl="nextcard">' + nextHtml + '<span class="hl-card-tag">다음 카드</span></div>' +
          '</section>' +
          '<section class="hl-actions" data-hl="actions" aria-label="베팅 · 선택">' + actionsHtml(st, h, a) + '</section>' +
        '</div>' +
      '</main>' +
      '<div class="hl-fx" aria-hidden="true">' +
        '<i class="hl-fx-gold"></i><i class="hl-fx-prism"></i><i class="hl-fx-red"></i>' +
        '<i class="hl-fx-aura"></i><i class="hl-fx-crack"></i><i class="hl-fx-spark"></i>' +
        '<div class="hl-fx-sparks" data-hl="sparks"></div>' +
        '<div class="hl-multpop" data-hl="multpop"></div>' +
      '</div>' +
      '<div class="hl-roomresult" data-hl="roomresult" hidden></div>' +
      '<div class="hl-help" data-hl="helpbox" hidden></div>';

    if (inRoom) roomViewKey = room.status + '|' + (room.roundNo || 0) + '|' + (room.deckSeed || 0);
    bind();
    if (inRoom) updateRoomResult();
    if (anim) {
      /* 서스펜스 시작 직후 첫 렌더 — 카운트업 없음 */
    }
  }

  /* ── 👥 v205 친구 방 화면들 ─────────────────────────────────────────── */
  function roomMenuListHtml() {
    if (roomNear === null) return '<p class="hl-rmmsg">📡 ' + esc(roomNearMsg || '열린 친구 방을 찾는 중…') + '</p>';
    if (!roomNear.length) return '<p class="hl-rmmsg">📡 ' + esc(roomNearMsg || '지금 열려 있는 친구 방이 없어요.') + '</p>';
    return '<ul class="hl-rmlist">' + roomNear.map(function (r) {
      var stt = r.status === 'playing' ? '플레이 중' : (r.status === 'result' ? '결과' : '대기 중');
      var joinBtn = r.status === 'playing' ? '' :
        '<button type="button" class="hl-x on" data-hl="roomJoin:' + esc(r.code) + '">입장</button>';
      return '<li class="hl-rmrow">' +
        '<span class="cd">' + esc(r.code) + '</span><b>' + esc(r.hostNick) + '</b>' +
        '<em>' + r.count + '/' + ROOM_MAX + '명</em>' +
        '<span class="stt ' + esc(r.status) + '">' + stt + '</span>' +
        '<span class="btns">' + joinBtn +
          '<button type="button" class="hl-x" data-hl="spectate:' + esc(r.code) + '">👁️ 관전</button></span></li>';
    }).join('') + '</ul>';
  }
  function paintRoomMenu(st, h) {
    root.innerHTML =
      '<div class="hl-bg" aria-hidden="true"><i></i><i></i><i></i></div>' +
      headHtml(st, h, { ico: '👥', title: '하이로우 친구 방', badge: false,
        right: '<button class="hl-friendbtn is-on" type="button" data-hl="roomSolo">🎲 <span>솔로로 돌아가기</span></button>' }) +
      '<main class="hl-roommenu">' +
        '<div class="hl-rmgrid">' +
          '<section class="hl-rmcard hl-rmcreate">' +
            '<h3>➕ 방 만들기</h3>' +
            '<p class="hl-rmdesc">6자리 방 코드가 만들어지고 열린 친구 방 목록에 바로 표시돼요. 최대 ' + ROOM_MAX + '명까지 함께 플레이합니다. <b>위치 권한 없이 어디서든</b> 열 수 있어요.</p>' +
            '<label class="hl-rmtoggle"><input type="checkbox" data-hl="roomPublicToggle"' + (roomCreatePublic ? ' checked' : '') + ' /> <span><b>공개 방</b> — 열린 친구 방 목록에 보여요 (끄면 코드로만 입장)</span></label>' +
            '<button class="hl-start hl-rmcreatebtn" type="button" data-hl="roomCreate">👥 방 만들기 — 6자리 코드 생성</button>' +
            '<p class="hl-rmnote">💡 방장이 [게임 시작]을 누르면 방에 <b>공용 카드 시드</b>가 깔려 모두가 <b>같은 기준 카드 · 다음 카드 순서</b>로 플레이합니다. 각자 베팅(10·20·50·100 은하옥)을 고르고 겨뤄요!</p>' +
          '</section>' +
          '<section class="hl-rmcard hl-rmfind">' +
            '<div class="hl-rmhead"><h3>🔍 열린 친구 방 — 어디서든 입장</h3><button class="hl-x" type="button" data-hl="roomRefresh">⟳ 새로고침</button></div>' +
            roomMenuListHtml() +
            '<div class="hl-rmcodebox">' +
              '<input id="hlRoomCodeInput" class="hl-rmcodein" type="text" inputmode="text" autocomplete="off" autocapitalize="characters" maxlength="6" placeholder="6자리 방 코드" aria-label="방 코드" />' +
              '<button class="hl-x on" type="button" data-hl="roomJoinCode">코드로 입장</button>' +
            '</div>' +
            '<p class="hl-rmnote">💡 <b>거리 제한 없이</b> 어디서든 열린 공개 방 목록에서 바로 입장하거나, <b>방 코드</b>만 알면 비공개 방에도 들어갈 수 있어요. (위치 권한 필요 없음) 플레이 중인 방은 <b>👁️ 관전</b>으로 실시간 현황을 구경할 수 있어요.</p>' +
          '</section>' +
        '</div>' +
      '</main>' +
      '<div class="hl-help" data-hl="helpbox" hidden></div>';
    bind();
  }
  function paintWaitingRoom(st, h) {
    var me = meInfo();
    var isHost = !!(me && room.host === me.id);
    var list = roomBoardList(room);
    var rows = list.map(function (p) {
      var mine = me && p.uid === me.id;
      return '<li class="' + (p.uid === room.host ? 'host ' : '') + (mine ? 'me' : '') + '">' +
        '<span class="av">' + esc(String(p.nick || p.uid).slice(0, 1)) + '</span>' +
        '<b>' + esc(p.nick || p.uid) + (mine ? ' <i>(나)</i>' : '') + '</b>' +
        (p.uid === room.host ? '<em class="tag host">👑 방장</em>' : '<em class="tag">참가자</em>') +
      '</li>';
    }).join('');
    var hostName = (room.players && room.players[room.host] && room.players[room.host].nick) || room.hostNick || '방장';
    root.innerHTML =
      '<div class="hl-bg" aria-hidden="true"><i></i><i></i><i></i></div>' +
      headHtml(st, h, { ico: '👥', title: '친구 방 대기실', badge: false, roomCode: roomCode }) +
      '<main class="hl-waitmain">' +
        '<section class="hl-rmcard hl-waitcard">' +
          '<div class="hl-waitcode"><em>친구에게 알려 줄 방 코드</em><b data-hl="waitcode">' + esc(roomCode) + '</b>' +
            '<button class="hl-x on hl-waitcopy" type="button" data-hl="roomCopy">📋 방 코드 복사</button>' +
            '<span>같은 코드를 입력하거나, 열린 친구 방 목록에서도 입장할 수 있어요' + (room.isPublic === false ? ' (비공개 방 — 코드로만 입장)' : '') + '</span></div>' +
          '<h3 class="hl-waithead">👥 참가자 <em>' + list.length + ' / ' + ROOM_MAX + '</em></h3>' +
          '<ul class="hl-waitlist">' + rows + '</ul>' +
          '<div class="hl-waitacts">' +
            (isHost
              ? '<button class="hl-start hl-waitstart" type="button" data-hl="roomStart">🎮 게임 시작 — 모두 같은 카드 순서로!</button>'
              : '<div class="hl-waitmsg">👑 방장 <b>' + esc(hostName) + '</b> 님이 [게임 시작]을 누르기를 기다리는 중…</div>') +
            '<button class="hl-x hl-waitleave" type="button" data-hl="roomLeave">← 방 나가기</button>' +
          '</div>' +
          '<p class="hl-rmnote">💡 방장이 [게임 시작]을 누르면 방에 <b>공용 카드 시드</b>가 깔려 모두가 <b>같은 기준 카드 · 다음 카드 순서</b>로 플레이합니다. 각자 베팅 금액(10·20·50·100 은하옥)을 고르고 도전하세요. 하루 10판 · ⚡ -10 · 판당 최대 1,600 은하옥 상한은 그대로!</p>' +
        '</section>' +
      '</main>' +
      '<div class="hl-help" data-hl="helpbox" hidden></div>';
    bind();
  }
  function roomPanelInner() {
    if (!room || !roomCode) return '';
    var me = meInfo();
    var list = roomBoardList(room);
    var rows = list.map(function (p, i) {
      var si = roomStatusInfo(p);
      var mine = me && p.uid === me.id;
      var sub = (!p.finished && !p.left && p.state === 'playing' && p.pot > 0) ? ('누적 ' + fmt(p.pot) + ' 은하옥 · 베팅 ' + fmt(p.bet || 0))
        : (!p.finished && !p.left && p.streak ? ('연승 ' + (p.streak || 0)) : '');
      return '<li class="hl-rp-p ' + si.cls + (mine ? ' me' : '') + (p.uid === room.host ? ' host' : '') + '" data-uid="' + esc(p.uid) + '">' +
        '<em class="rk">' + (p.left ? '-' : (i + 1)) + '</em>' +
        '<span class="tx"><b class="nk">' + esc(p.nick || p.uid) + (mine ? ' <i>(나)</i>' : '') + (p.uid === room.host ? ' 👑' : '') + '</b>' +
        '<span class="st ' + si.cls + '">' + si.txt + '</span>' + (sub ? '<i class="sub">' + sub + '</i>' : '') + '</span>' +
      '</li>';
    }).join('');
    return '<div class="hl-rp-head"><span class="hl-rp-tag">👥 친구 방</span><b class="hl-rp-code">' + esc(roomCode) + '</b>' +
        '<button class="hl-x hl-rp-copy" type="button" data-hl="roomCopy">📋 복사</button></div>' +
      '<div class="hl-rp-sub">라운드 ' + (room.roundNo || 1) + ' · ' + (room.status === 'result' ? '🏆 결과' : '📡 실시간 현황') + ' · 공용 시드 공유</div>' +
      '<ul class="hl-rp-list">' + rows + '</ul>' +
      '<div class="hl-rp-foot"><button class="hl-x" type="button" data-hl="roomLeave">🚪 방 나가기</button></div>';
  }
  function updateRoomPanel() {
    var el = root && root.querySelector('[data-hl="roompanel"]');
    if (!el) return;
    el.innerHTML = roomPanelInner();
    updateRoomResult();
  }
  function roomResultInner() {
    var me = meInfo();
    var list = roomRankList(room);
    var hostId = room.host;
    var isHost = !!(me && hostId === me.id);
    var rows = list.map(function (p, i) {
      var si = roomStatusInfo(p);
      var medal = i === 0 ? '🥇' : (i === 1 ? '🥈' : (i === 2 ? '🥉' : (i + 1) + '위'));
      return '<li class="' + (me && p.uid === me.id ? 'me ' : '') + (p.finished ? 'done ' : '') + si.cls + '">' +
        '<em class="rk">' + medal + '</em>' +
        '<b class="nk">' + esc(p.nick || p.uid) + (me && p.uid === me.id ? ' <i>(나)</i>' : '') + (p.uid === hostId ? ' 👑' : '') + '</b>' +
        '<span class="stt ' + si.cls + '">' + si.txt + '</span>' +
        '<span class="stk">' + (p.finished && p.resultType ? ('최고 ' + (p.streak || 0) + '연승') : '-') + '</span>' +
        '<span class="gn">' + (p.finished && p.resultType ? ('+' + fmt(p.gained || 0) + ' 은하옥') : '다음 판 대기') + '</span>' +
      '</li>';
    }).join('');
    return '<div class="hl-rres-card" role="dialog" aria-label="친구 방 최종 순위">' +
      '<div class="hl-rres-head"><h3>🏆 친구 방 최종 순위</h3><span class="cd">👥 ' + esc(roomCode) + ' · 라운드 ' + (room.roundNo || 1) + '</span></div>' +
      '<ol class="hl-rres-list">' + rows + '</ol>' +
      '<div class="hl-rres-foot">' +
        (isHost
          ? '<button class="hl-start hl-rres-again" type="button" data-hl="roomAgain">🔄 한 판 더</button>'
          : '<div class="hl-rres-wait">👑 방장이 [한 판 더]를 누르면 다음 라운드가 열려요…</div>') +
        '<button class="hl-x" type="button" data-hl="roomLeave">방 나가기</button>' +
      '</div>' +
      '<p class="hl-rres-note">💡 다음 판도 같은 친구들과 <b>새 공용 카드 시드</b>로 다시 겨룹니다.</p>' +
    '</div>';
  }
  function updateRoomResult() {
    if (!root) return;
    var el = root.querySelector('[data-hl="roomresult"]');
    if (!el) return;
    if (!isRoomGame() || !roomAllDone(room)) { el.hidden = true; el.innerHTML = ''; el.__html = ''; return; }
    if (anim || busy) return;             /* 내 카드 플립 연출이 끝나야 순위표를 띄웁니다 */
    if (roomResultMin) { el.hidden = true; return; }
    var html = roomResultInner();
    el.hidden = false;
    if (el.__html === html) return;
    el.__html = html;
    el.innerHTML = html;
  }

  /** 결과 연출 — 골드/프리즘 플래시 · 실패 붉은 암전 · 잭팟 대형 연출 */
  function paintFx(out) {
    if (!root) return;
    root.classList.remove('fx-win', 'fx-big', 'fx-lose', 'fx-push', 'fx-cash');
    if (out.cash) { root.classList.add('fx-cash'); }
    else if (out.push) { root.classList.add('fx-push'); }
    else if (out.win) {
      root.classList.add('fx-win');
      if (out.streak >= 3 || out.settled) root.classList.add('fx-big');
    } else root.classList.add('fx-lose');
    clearTimeout(fxTimer);
    fxTimer = setTimeout(function () { if (root) root.classList.remove('fx-win', 'fx-big', 'fx-lose', 'fx-push', 'fx-cash'); }, lite() ? 400 : 1200);
  }

  /** v205 — 성공 시 금빛/별빛 파편 스파크 (DOM 파티클 · transform/opacity 만) */
  function spawnSparks(out) {
    if (!root || lite() || reduced()) return;
    var box = root.querySelector('[data-hl="sparks"]');
    if (!box) return;
    box.innerHTML = '';
    var n = (out && out.settled) ? 20 : ((out && out.streak >= 3) ? 14 : 10);
    var cols = ['#ffe08a', '#ffd166', '#fff3c4', '#9ef7ff', '#c9b8ff', '#ff9db0'];
    for (var i = 0; i < n; i++) {
      var ang = (Math.PI * 2 * i / n) + (Math.random() * 0.5);
      var dist = 120 + Math.random() * ((out && out.settled) ? 240 : 140);
      var el = document.createElement('i');
      el.style.setProperty('--dx', Math.round(Math.cos(ang) * dist) + 'px');
      el.style.setProperty('--dy', Math.round(Math.sin(ang) * dist * 0.82) + 'px');
      el.style.setProperty('--c', cols[i % cols.length]);
      el.style.setProperty('--d', (Math.random() * 0.12).toFixed(2) + 's');
      box.appendChild(el);
    }
    box.classList.remove('is-on');
    try { void box.offsetWidth; } catch (e) {}
    box.classList.add('is-on');
    setTimeout(function () { if (box && box.parentNode) box.classList.remove('is-on'); }, 1300);
  }

  /** 누적 당첨금 카운트업 (rAF · 절전/저사양은 즉시) */
  function countUpPot(el, from, to) { countUpEl(el, from, to); }
  function countUpEl(el, from, to) {
    if (!el) return;
    if (lite() || reduced()) { el.textContent = fmt(to); return; }
    var t0 = (global.performance && performance.now) ? performance.now() : Date.now();
    var dur = Math.max(160, ms(480));
    function step(now) {
      if (!el.isConnected) return;
      var p = Math.min(1, (now - t0) / dur);
      var e = 1 - Math.pow(1 - p, 3);
      el.textContent = fmt(Math.round(from + (to - from) * e));
      if (p < 1) requestAnimationFrame(step);
      else el.textContent = fmt(to);
    }
    requestAnimationFrame(step);
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  이벤트 · 도움말
   * ==================================================================== */
  function helpHtml() {
    var dist = distribution();
    var rows = ORDER.map(function (g, i) {
      var n = dist.counts[i] || 0;
      var pct = dist.total ? (n / dist.total * 100) : 0;
      return '<span class="hl-hd-row' + (n ? '' : ' is-off') + '"><b>' + esc(gl(g)) + '</b><i>Lv.' + (i + 1) + '</i><em>' + n + '장</em><u>' + pct.toFixed(1) + '%</u></span>';
    }).join('');
    return '<div class="hl-help-card" role="dialog" aria-label="성운 하이로우 규칙">' +
      '<div class="hl-help-head"><h3>🎲 성운 하이로우 — 규칙</h3><button class="hl-x" type="button" data-hl="helpclose">✕ 닫기</button></div>' +
      '<div class="hl-help-body">' +
        '<p><b>1. 베팅</b> — 은하옥 <b>10 · 20 · 50 · 100</b> 중 골라 [도전 시작]. 누르는 <b>즉시 차감·저장</b>되어 새로고침으로 되돌릴 수 없어요.</p>' +
        '<p><b>2. HIGH / LOW</b> — 기준 카드보다 다음 카드가 <b>높은 등급(HIGH)</b>일지 <b>낮은 등급(LOW)</b>일지 맞히세요. 같은 등급은 <b>PUSH</b>(연승·판돈 유지, 다시 도전).</p>' +
        '<p><b>3. 동적 배당</b> — 활성 카드 풀의 실제 등급 확률로 <b>성공 확률이 낮은 쪽일수록 배당이 커요</b> (최대 ×5). 기본 환원율 92% · 연승이 이어질수록 초과 배당에 ×0.65가 적용되어 긴 연승일수록 잭팟이 어려워집니다.</p>' +
        '<p><b>4. 더블 오어 낫싱</b> — 맞히면 누적 당첨금에 배당이 곱해지고 <b>[🔥 한 번 더 도전]</b> vs <b>[💰 지금 챙기기]</b>를 선택! 틀리면 판돈과 누적 당첨금은 <b>즉시 0</b>.</p>' +
        '<p><b>5. 잭팟 · 상한</b> — 누적 당첨금이 <b>1,600 은하옥</b>에 닿거나 <b>7연승</b>을 달성하면 자동 정산됩니다. 판당 최대 당첨은 <b>1,600 은하옥</b> (하드 캡).</p>' +
        '<p><b>6. 👥 친구 방</b> — [👥 친구랑 같이하기]에서 6자리 코드 방을 만들거나 열린 방 · 코드로 입장하면, 방장이 [게임 시작]할 때 깔리는 <b>공용 카드 시드</b>로 모두가 같은 기준 카드·다음 카드 순서로 플레이합니다. 각자 베팅(10·20·50·100) 후 도전하고, 하루 10판·⚡-10·상한 1,600 규칙은 그대로 적용돼요.</p>' +
        '<div class="hl-help-dist"><b>현재 활성 카드 풀 등급 분포 (' + dist.total + '장 · 0장 등급은 제외)</b>' + rows + '</div>' +
      '</div>' +
    '</div>';
  }
  function openHelp() {
    if (!root) return;
    var box = root.querySelector('[data-hl="helpbox"]');
    if (!box) return;
    box.innerHTML = helpHtml();
    box.hidden = false;
    uiSfx('open');
  }
  function closeHelp() {
    if (!root) return;
    var box = root.querySelector('[data-hl="helpbox"]');
    if (box) { box.hidden = true; box.innerHTML = ''; }
    uiSfx('close');
  }

  function bind() {
    if (!root) return;
    root.onclick = function (ev) {
      var b = ev.target && ev.target.closest ? ev.target.closest('[data-hl]') : null;
      if (!b) return;
      var act = b.getAttribute('data-hl');
      if (act === 'helpbox') { if (ev.target === b) closeHelp(); return; }
      if (act === 'helpclose') { closeHelp(); return; }
      if (act === 'help') { openHelp(); return; }
      if (act === 'exit') { exitToHome(); return; }
      if (act.indexOf('bet:') === 0) {
        var v = Number(act.slice(4)) || 10;
        var h0 = hlState(true); if (!h0) return;
        if (h0.active) return;
        h0.bet = v;
        saveNow();
        uiSfx('tab');
        render();
        return;
      }
      if (act === 'start') { startRound((hlState(false) || {}).bet || 10); return; }
      if (act === 'side:high') { chooseSide('high'); return; }
      if (act === 'side:low') { chooseSide('low'); return; }
      if (act === 'more') { continueRound(); return; }
      if (act === 'cash') { cashOut(); return; }
      /* 👥 v205 친구 방 */
      if (act === 'roomOpen') { uiSfx('tab'); roomOpenFromLobby(); return; }
      if (act === 'roomSolo') { uiSfx('tab'); roomSoloBack(); return; }
      if (act === 'roomRefresh') { uiSfx('tap'); refreshOpenRooms(); return; }
      if (act === 'roomCreate') { uiSfx('gold'); createRoomNow(); return; }
      if (act === 'roomPublicToggle') { roomCreatePublic = !!b.checked; uiSfx(b.checked ? 'on' : 'off'); return; }
      if (act === 'roomJoinCode') {
        var inp = document.getElementById('hlRoomCodeInput');
        joinRoomByCode(inp ? inp.value : '');
        return;
      }
      if (act.indexOf('roomJoin:') === 0) { uiSfx('tab'); joinRoomByCode(act.slice(9)); return; }
      if (act.indexOf('spectate:') === 0) { uiSfx('open'); openRoomSpectate(act.slice(9)); return; }
      if (act === 'specClose') { uiSfx('close'); stopSpectate(); return; }
      if (act === 'specov') { if (ev.target === b) { uiSfx('close'); stopSpectate(); } return; }
      if (act === 'roomCopy') { roomCopyCode(); return; }
      if (act === 'roomStart' || act === 'roomAgain') { roomHostStart(); return; }
      if (act === 'roomLeave') { uiSfx('tab'); leaveRoom(true); return; }
      if (act === 'roomResultShow') { roomResultMin = false; updateRoomResult(); uiSfx('open'); return; }
      if (act === 'roomResultMin') { roomResultMin = true; updateRoomResult(); uiSfx('close'); return; }
    };
    var inp = root.querySelector('#hlRoomCodeInput');
    if (inp) inp.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') { ev.preventDefault(); joinRoomByCode(inp.value); }
    });
  }

  function exitToHome() {
    var b = BR();
    teardown();
    if (b && b.closeModal) { try { b.closeModal(); } catch (e) {} }
    if (b && b.renderHome) { try { b.renderHome(); } catch (e) {} }
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  모듈 API
   * ==================================================================== */
  function mount(panel, br) {
    panelEl = panel; bridge = br || global.GachaBattleBridge || null;
    if (!ST()) { panel.innerHTML = '<p class="rate-note">로그인이 필요해요.</p>'; return; }
    hlState(true);
    view = 'solo'; roomCode = null; room = null; roomViewKey = ''; roomResultMin = false; roomNear = null; roomNearMsg = ''; roomWaitSig = '';
    stopSpectate();
    root = document.createElement('div');
    root.className = 'hl is-full';
    root.id = 'hlRoot';
    panel.innerHTML = '';
    (document.body || panel).appendChild(root);
    try { document.documentElement.classList.add('hl-open'); if (document.body) document.body.classList.add('hl-open'); } catch (e) {}
    var modal = root.closest ? root.closest('.modal') : null;
    if (modal) modal.classList.add('is-battle');
    busy = false; anim = null;
    /* 🎲 v205 — 하이로우 전용 서스펜스 BGM 재생 (홈·다른 BGM 은 정지) */
    try {
      if (global.Sound) {
        if (global.Sound.titleBgm) global.Sound.titleBgm.stop(0.35);
        if (global.Sound.bgmStop) { try { global.Sound.bgmStop('home', 0.35); } catch (e) {} }
        if (global.Sound.mainBgm) global.Sound.mainBgm.stop(0.3);
        if (global.Sound.specialBgm) global.Sound.specialBgm.stop(0.3);
        if (global.Sound.cwBgm) global.Sound.cwBgm.stop(0.3);
        if (global.Sound.hlBgm) { global.Sound.hlBgm.start(); global.Sound.hlBgm.tension(0); }
      }
    } catch (e) {}
    render();
    bumpTension();
  }

  function teardown() {
    clearTimeout(animTimer); clearTimeout(settleTimer); clearTimeout(fxTimer);
    animTimer = null; settleTimer = null; fxTimer = null;
    anim = null; busy = false;
    stopSpectate();
    if (roomCode) { try { leaveRoom(false); } catch (e) {} }
    stopRoomPoll();
    try { if (global.Sound && global.Sound.hl && global.Sound.hl.stop) global.Sound.hl.stop(); } catch (e) {}
    /* 🎲 v205 — 하이로우 BGM 정지 (홈 BGM 복귀는 app.js 의 syncMainBgm 이 맡습니다) */
    try { if (global.Sound && global.Sound.hlBgm) global.Sound.hlBgm.stop(0.7); } catch (e) {}
    if (root) {
      var modal = root.closest ? root.closest('.modal') : null;
      if (modal) modal.classList.remove('is-battle');
      root.onclick = null;
      if (root.parentNode) root.parentNode.removeChild(root);
    }
    root = null; panelEl = null; view = 'solo'; roomCode = null; room = null; roomNear = null;
    try { document.documentElement.classList.remove('hl-open'); if (document.body) document.body.classList.remove('hl-open'); } catch (e) {}
  }

  function isActive() { return !!root && !!root.parentNode; }
  function summaryLine() {
    var h = hlState(false);
    if (isActive() && roomCode && room) return '친구 방 ' + roomCode + ' · ' + (room.status === 'waiting' ? '대기실' : '진행 중');
    if (h && h.active) return '진행 중 · ' + fmt(h.active.pot) + ' 은하옥 · ' + (h.active.streak || 0) + '연승';
    if (h && (h.bestStreak || h.bestWin)) return '최고 ' + (h.bestStreak || 0) + '연승 · 최고 ' + fmt(h.bestWin || 0) + ' 은하옥';
    return '은하옥 베팅 · 최대 1,600 잭팟';
  }

  global.NebulaHighLow = {
    mount: mount, teardown: teardown, isActive: isActive, summaryLine: summaryLine,
    activity: activity, spectate: spectate, stopSpectate: stopSpectate, openRoomSpectate: openRoomSpectate,
    rules: function () {
      return { presets: PRESETS.slice(), minBet: MIN_BET, maxBet: MAX_BET, cap: CAP, maxStreak: MAX_STREAK, rtp: RTP, maxMult: MAX_MULT, decay: DECAY, suspenseMs: SUSPENSE_MS, grades: ORDER.slice(), dailyLimit: DAILY_LIMIT, energyCost: ENERGY_COST, roomMax: ROOM_MAX };
    },
    debug: {
      state: function () { var h = hlState(false); return h ? JSON.parse(JSON.stringify(h)) : null; },
      daily: function () { var h = hlState(true); return { day: h.day, dailyCount: h.dailyCount, left: Math.max(0, DAILY_LIMIT - (h.dailyCount || 0)), limit: DAILY_LIMIT, energyCost: ENERGY_COST, kstDay: kstDay() }; },
      active: function () { var h = hlState(false); return h && h.active ? JSON.parse(JSON.stringify(h.active)) : null; },
      gems: function () { return gemsOf(ST()); },
      room: function () { return { view: view, code: roomCode, room: room ? JSON.parse(JSON.stringify(room)) : null, near: roomNear, msg: roomNearMsg, spec: specState ? { code: specState.code, room: specState.room ? JSON.parse(JSON.stringify(specState.room)) : null } : null, viewKey: roomViewKey }; },
      deck: function (seed, pos) { var c = deckCardAt(Number(seed) || (room && room.deckSeed), pos || 0); return c ? { id: c.id, name: c.name, grade: c.grade } : null; },
      deckIds: function (seed, n) { var out = []; for (var i = 0; i < (n || 10); i++) { var c = deckCardAt(Number(seed) || (room && room.deckSeed), i); out.push(c ? c.id : null); } return out; },
      tension: function () { try { return { level: global.Sound && global.Sound.hlBgm ? global.Sound.hlBgm.tensionLevel() : -1, attr: root ? root.getAttribute('data-tension') : null, suspense: !!(root && root.classList.contains('is-suspense')) }; } catch (e) { return { level: -1 }; } },
      bgm: function () { try { return { on: !!(global.Sound && global.Sound.hlBgm && global.Sound.hlBgm.isOn()), level: global.Sound && global.Sound.hlBgm ? global.Sound.hlBgm.level() : 0, tension: global.Sound && global.Sound.hlBgm ? global.Sound.hlBgm.tensionLevel() : 0, status: global.Sound && global.Sound.status ? global.Sound.status() : null }; } catch (e) { return null; } },
      roomStart: function () { roomHostStart(); return true; },
      roomSync: function () { roomSyncNow(); return true; },
      roomPoll: function () { roomPollOnce(); return true; },
      roomJoin: function (code) { joinRoomByCode(code); return true; },
      openRooms: function () { refreshOpenRooms(); return true; },
      roomLeave: function () { leaveRoom(true); return true; },
      dist: function () { var d = distribution(); return { total: d.total, counts: d.counts, grades: ORDER.slice(), labels: ORDER.map(gl) }; },
      sides: function () {
        var h = hlState(false); var a = h && h.active;
        if (!a) return null;
        var s = sidesFor(a.baseRank, a.streak, distribution());
        return { baseRank: a.baseRank, baseGrade: a.baseGrade, streak: a.streak, phase: a.phase, high: s.high, low: s.low, pushProb: s.pushProb };
      },
      sidesAt: function (baseRank, streak) {
        var s = sidesFor(Math.max(0, Math.min(8, baseRank | 0)), Math.max(0, streak | 0), distribution());
        return { high: s.high, low: s.low, pushProb: s.pushProb };
      },
      multAt: function (baseRank, streak, dir) {
        var s = sidesFor(Math.max(0, Math.min(8, baseRank | 0)), Math.max(0, streak | 0), distribution());
        var sd = dir === 'low' ? s.low : s.high;
        return sd ? sd.mult : null;
      },
      evTable: function () { return evTable(); },
      capProbability: function (bet) { return capProbability(bet); },
      queue: function (ids) { forcedQueue = Array.isArray(ids) ? ids.slice() : []; return forcedQueue.length; },
      clearQueue: function () { forcedQueue = []; return true; },
      setSpeed: function (k) { speed = Math.max(0.02, Math.min(2, Number(k) || 1)); return speed; },
      start: function (bet) { return startRound(bet); },
      choose: function (dir) { return chooseSide(dir); },
      more: function () { return continueRound(); },
      cash: function () { return cashOut(); },
      idle: function () { return backToIdle(); },
      busy: function () { return busy; },
      anim: function () { return anim ? { stage: anim.stage, out: JSON.parse(JSON.stringify(anim.out)) } : null; }
    },
    /* 테스트에서 직접 수치를 확인하는 순수 함수 */
    _sidesFor: sidesFor,
    _distribution: distribution,
    _capProbability: capProbability
  };
})(window);
