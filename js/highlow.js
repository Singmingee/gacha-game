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
 *  의존: window.GachaBattleBridge (js/app.js) · GachaEngine (data/pool.js)
 *        window.Sound.hl (js/sound.js) · window.gradeLabel / GRADE_META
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

  var root = null, panelEl = null, bridge = null;
  var anim = null;             // { out, card, stage:'suspense'|'reveal' }
  var animTimer = null, settleTimer = null, fxTimer = null;
  var speed = 1;               // 검증용 배속(기본 1 = 실제 0.65초)
  var forcedQueue = [];        // 검증용 다음 카드 강제 지정 큐
  var busy = false;            // 전환 중 중복 클릭 방지

  /* ══════════════════════════════════════════════════════════════════════
   *  공용 유틸
   * ==================================================================== */
  function BR() { return bridge || global.GachaBattleBridge || null; }
  function ST() { var b = BR(); return b ? b.state : null; }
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
        day: '', dailyCount: 0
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
    if (h.active && (typeof h.active !== 'object' || !h.active.baseId)) h.active = null;
    if (h.active) {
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
   *  게임 진행
   * ==================================================================== */
  function startRound(bet) {
    var st = ST(); if (!st) { toast('로그인이 필요해요.', 'warn'); return false; }
    if (busy) return false;
    var h = hlState(true);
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
    var base = drawBaseCard(dist);
    if (!base) { toast('카드 풀을 불러오지 못했어요.', 'warn'); return false; }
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
    saveNow();
    renderStatus();
    anim = null;
    render();
    sfx('start');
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
    var card = drawNextCard();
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
    if (result === 'push') {
      h.pushes = (h.pushes || 0) + 1;
      a.last = { type: 'push', cardId: card.id, cardRank: nr, ts: Date.now() };
      saveNow();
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
      } else {
        a.phase = 'continue';
        saveNow();
      }
    } else {
      h.losses = (h.losses || 0) + 1;
      h.bestStreak = Math.max(h.bestStreak || 0, a.streak || 0);
      h.last = {
        type: 'lose', bet: a.bet, pot: 0, lost: prevPot, cardId: card.id, cardRank: nr,
        side: side, streak: a.streak || 0, baseGrade: a.baseGrade, ts: Date.now()
      };
      h.active = null;
      saveNow();
    }

    /* 🎬 서스펜스 0.65초 → 3D 플립 → 결과 */
    anim = { out: out, card: card, stage: 'suspense' };
    busy = true;
    render();
    sfx('suspense');
    clearTimeout(animTimer); clearTimeout(settleTimer);
    animTimer = setTimeout(function () { revealAnim(card, out); }, reduced() ? ms(60) : ms(SUSPENSE_MS));
    return true;
  }

  function revealAnim(card, out) {
    if (!anim || !root) return;
    anim.stage = 'reveal';
    var nc = root.querySelector('.hl-card-next');
    if (nc) {
      nc.classList.remove('is-suspense');
      nc.classList.remove('is-down');        /* 3D 플립 — 뒷면 → 앞면 */
    }
    var st = root.querySelector('[data-hl="stamp"]');
    if (st) {
      st.textContent = out.push ? 'PUSH' : (out.win ? '적중!' : '실패');
      st.className = 'hl-stamp is-on ' + (out.push ? 'push' : (out.win ? 'win' : 'lose'));
    }
    if (out.win) {
      var potEl = root.querySelector('[data-hl="pot"]');
      countUpPot(potEl, out.prevPot, out.pot);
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
    settleRound(st, h, h.active.pot, 'cash', h.active.streak);
    anim = null;
    render();
    sfx('cash');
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
    h.active = null;
    saveNow();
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
    if (!st || !h) { return; }
    var a = h.active;
    var dist = distribution();
    /* 🎬 연출 중에는 기준 카드를 '직전 기준 카드'로 유지해 결과를 미리 노출하지 않습니다 */
    var baseIdShown = (anim && anim.out.prevBaseId) ? anim.out.prevBaseId : (a ? a.baseId : null);
    var baseCard = baseIdShown ? cardOf(baseIdShown) : null;
    var baseRank = baseCard ? rankOf(baseCard.grade) : -1;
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
    var trackNote = a ? ((a.streak || 0) + '연승 진행 중') : '최대 상한 1,600 은하옥';
    var wl = (h.wins || 0) + '승 ' + (h.losses || 0) + '패' + (h.pushes ? ' · PUSH ' + h.pushes : '');
    var dailyLeftTop = Math.max(0, DAILY_LIMIT - Math.max(0, Math.floor(Number(h.dailyCount) || 0)));

    root.innerHTML =
      '<div class="hl-bg" aria-hidden="true"><i></i><i></i><i></i></div>' +
      '<header class="hl-top">' +
        '<button class="hl-exit" type="button" data-hl="exit" aria-label="나가기">✕ <span>나가기</span></button>' +
        '<div class="hl-title"><span class="hl-tico" aria-hidden="true">🎲</span><b>성운 하이로우</b><span class="cw-new-badge hl-new-badge">NEW</span></div>' +
        '<div class="hl-topr">' +
          '<span class="hl-wallet" title="보유 은하옥">' + ico('galaxy') + ' <b data-hl="gems">' + fmt(gemsOf(st)) + '</b></span>' +
          '<button class="hl-helpbtn" type="button" data-hl="help">? 규칙</button>' +
        '</div>' +
      '</header>' +
      '<main class="hl-main">' +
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
      '</main>' +
      '<div class="hl-fx" aria-hidden="true"><i class="hl-fx-gold"></i><i class="hl-fx-prism"></i><i class="hl-fx-red"></i></div>' +
      '<div class="hl-help" data-hl="helpbox" hidden></div>';

    bind();
    if (anim) {
      /* 서스펜스 시작 직후 첫 렌더 — 카운트업 없음 */
    }
  }

  /** 결과 연출 — 골드/프리즘 플래시 · 실패 붉은 암전 · 잭팟 대형 연출 */
  function paintFx(out) {
    if (!root) return;
    root.classList.remove('fx-win', 'fx-big', 'fx-lose', 'fx-push');
    if (out.push) { root.classList.add('fx-push'); }
    else if (out.win) {
      root.classList.add('fx-win');
      if (out.streak >= 3 || out.settled) root.classList.add('fx-big');
    } else root.classList.add('fx-lose');
    clearTimeout(fxTimer);
    fxTimer = setTimeout(function () { if (root) root.classList.remove('fx-win', 'fx-big', 'fx-lose', 'fx-push'); }, lite() ? 400 : 1100);
  }

  /** 누적 당첨금 카운트업 (rAF · 절전/저사양은 즉시) */
  function countUpPot(el, from, to) {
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
    var actions = root.querySelector('[data-hl="actions"]');
    if (actions) {
      actions.addEventListener('click', function (ev) {
        var b = ev.target && ev.target.closest ? ev.target.closest('[data-hl]') : null;
        if (!b) return;
        var act = b.getAttribute('data-hl');
        if (act.indexOf('bet:') === 0) {
          var v = Number(act.slice(4)) || 10;
          var h = hlState(true); if (!h) return;
          if (h.active) return;
          h.bet = v;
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
      });
    }
    var exit = root.querySelector('[data-hl="exit"]');
    if (exit) exit.addEventListener('click', function () { exitToHome(); });
    var help = root.querySelector('[data-hl="help"]');
    if (help) help.addEventListener('click', function () { openHelp(); });
    var hb = root.querySelector('[data-hl="helpbox"]');
    if (hb) hb.addEventListener('click', function (ev) {
      if (ev.target && ev.target.closest && ev.target.closest('[data-hl="helpclose"]')) { closeHelp(); return; }
      if (ev.target === hb) closeHelp();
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
    root = document.createElement('div');
    root.className = 'hl is-full';
    root.id = 'hlRoot';
    panel.innerHTML = '';
    (document.body || panel).appendChild(root);
    try { document.documentElement.classList.add('hl-open'); if (document.body) document.body.classList.add('hl-open'); } catch (e) {}
    var modal = root.closest ? root.closest('.modal') : null;
    if (modal) modal.classList.add('is-battle');
    busy = false; anim = null;
    render();
  }

  function teardown() {
    clearTimeout(animTimer); clearTimeout(settleTimer); clearTimeout(fxTimer);
    animTimer = null; settleTimer = null; fxTimer = null;
    anim = null; busy = false;
    try { if (global.Sound && global.Sound.hl && global.Sound.hl.stop) global.Sound.hl.stop(); } catch (e) {}
    if (root) {
      var modal = root.closest ? root.closest('.modal') : null;
      if (modal) modal.classList.remove('is-battle');
      if (root.parentNode) root.parentNode.removeChild(root);
    }
    root = null; panelEl = null;
    try { document.documentElement.classList.remove('hl-open'); if (document.body) document.body.classList.remove('hl-open'); } catch (e) {}
  }

  function isActive() { return !!root && !!root.parentNode; }
  function summaryLine() {
    var h = hlState(false);
    if (h && h.active) return '진행 중 · ' + fmt(h.active.pot) + ' 은하옥 · ' + (h.active.streak || 0) + '연승';
    if (h && (h.bestStreak || h.bestWin)) return '최고 ' + (h.bestStreak || 0) + '연승 · 최고 ' + fmt(h.bestWin || 0) + ' 은하옥';
    return '은하옥 베팅 · 최대 1,600 잭팟';
  }

  global.NebulaHighLow = {
    mount: mount, teardown: teardown, isActive: isActive, summaryLine: summaryLine,
    rules: function () {
      return { presets: PRESETS.slice(), minBet: MIN_BET, maxBet: MAX_BET, cap: CAP, maxStreak: MAX_STREAK, rtp: RTP, maxMult: MAX_MULT, decay: DECAY, suspenseMs: SUSPENSE_MS, grades: ORDER.slice(), dailyLimit: DAILY_LIMIT, energyCost: ENERGY_COST };
    },
    debug: {
      state: function () { var h = hlState(false); return h ? JSON.parse(JSON.stringify(h)) : null; },
      daily: function () { var h = hlState(true); return { day: h.day, dailyCount: h.dailyCount, left: Math.max(0, DAILY_LIMIT - (h.dailyCount || 0)), limit: DAILY_LIMIT, energyCost: ENERGY_COST, kstDay: kstDay() }; },
      active: function () { var h = hlState(false); return h && h.active ? JSON.parse(JSON.stringify(h.active)) : null; },
      gems: function () { return gemsOf(ST()); },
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
