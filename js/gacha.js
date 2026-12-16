/* =============================================================================
 *  js/gacha.js  ·  뽑기 엔진 (UI와 분리된 순수 로직)
 * -----------------------------------------------------------------------------
 *  · 80뽑 천장(반천장) : 80회째 SSS+ 확정
 *  · 50% 픽뚫         : SSS+ 등장 시 50% 픽업 / 50% 상시(픽뚫)
 *  · 160뽑 확천        : 픽뚫 1회 → 다음 SSS+ 100% 픽업 (최대 160뽑)
 *  · SSS+ 획득 시 천장 카운터 리셋, 픽업 획득 시 확천 상태도 리셋
 * ========================================================================== */
(function (global) {
  'use strict';

  var CFG = global.GAME_CONFIG;
  var POOL = global.CARD_POOL;
  var RATES = global.RATES;
  var ORDER = global.GRADE_ORDER;

  var BY_ID = {};
  POOL.forEach(function (c) { BY_ID[c.id] = c; });

  var BY_GRADE = {};
  ORDER.forEach(function (g) { BY_GRADE[g] = POOL.filter(function (c) { return c.grade === g; }); });

  var BASE = {};
  RATES.forEach(function (r) { BASE[r.grade] = r.rate; });

  var OTHER_GRADES = ORDER.filter(function (g) { return g !== 'SSS+'; });
  var OTHER_TOTAL = OTHER_GRADES.reduce(function (s, g) { return s + BASE[g]; }, 0);

  /* ── 확률 계산 ───────────────────────────────────────────────────────── */

  /** 이번 뽑기 직전까지 쌓인 천장 수(pity)에서 SSS+ 등장 확률(%) */
  function sssPlusRate(pity) {
    if (pity + 1 >= CFG.hardPity) return 100;              // 80회째 = 확정
    if (pity >= CFG.softPityStart) {                       // 소프트 천장
      var steps = pity - CFG.softPityStart + 1;
      return Math.min(99, BASE['SSS+'] + CFG.softPityStep * steps);
    }
    return BASE['SSS+'];
  }

  /** 확률표(모달)용: 기본 확률 + 천장 구간별 SSS+ 확률 */
  function rateTable() {
    return RATES.map(function (r) {
      return { grade: r.grade, rate: r.rate, desc: r.desc, meta: global.GRADE_META[r.grade] };
    });
  }

  /* ── 상태 ────────────────────────────────────────────────────────────── */

  function createState() {
    var counts = {};
    ORDER.forEach(function (g) { counts[g] = 0; });
    return {
      version: 1,
      tickets: CFG.startTickets,
      gems: CFG.startGems,
      pity: 0,                 // 마지막 SSS+ 이후 쌓인 뽑기 수
      guaranteed: false,       // 확천 상태 (다음 SSS+ 100% 픽업)
      totalPulls: 0,
      gradeCounts: counts,
      owned: {},               // { cardId: 획득 수 }
      sssPlus: [],             // SSS+ 획득 기록
      history: [],             // 최근 뽑기 기록 (최대 400)
      charges: 0,              // 무료 충전 횟수
      createdAt: Date.now(),
      updatedAt: Date.now()
    };
  }

  function normalize(state) {
    var fresh = createState();
    if (!state || typeof state !== 'object') return fresh;
    Object.keys(fresh).forEach(function (k) {
      if (state[k] === undefined) state[k] = fresh[k];
    });
    ORDER.forEach(function (g) {
      if (!state.gradeCounts) state.gradeCounts = {};
      if (typeof state.gradeCounts[g] !== 'number') state.gradeCounts[g] = 0;
    });
    if (!Array.isArray(state.sssPlus)) state.sssPlus = [];
    if (!Array.isArray(state.history)) state.history = [];
    if (!state.owned || typeof state.owned !== 'object') state.owned = {};
    return state;
  }

  /* ── 뽑기 ────────────────────────────────────────────────────────────── */

  function pickFrom(list, rng) {
    return list[Math.floor(rng() * list.length) % list.length];
  }

  function rollGrade(pity, rng) {
    var pPlus = sssPlusRate(pity);
    var r = rng() * 100;
    if (r < pPlus) return 'SSS+';
    // 남은 확률을 나머지 등급에 기본 비율대로 배분
    var restTotal = 100 - pPlus;
    if (restTotal <= 0) return 'SSS+';
    var u = (r - pPlus) / restTotal * OTHER_TOTAL;
    var acc = 0;
    for (var i = 0; i < OTHER_GRADES.length; i++) {
      acc += BASE[OTHER_GRADES[i]];
      if (u < acc) return OTHER_GRADES[i];
    }
    return OTHER_GRADES[OTHER_GRADES.length - 1];
  }

  /**
   * 1회 뽑기.
   * @returns {object} 결과 카드 정보
   */
  function pullOnce(state, rng) {
    rng = rng || Math.random;
    if (state.tickets < CFG.costSingle) return { error: 'NO_TICKET' };

    state.tickets -= CFG.costSingle;
    state.pity += 1;
    state.totalPulls += 1;

    var before = state.pity - 1;                   // 이번 뽑기 전 누적 천장
    var forcedByPity = before + 1 >= CFG.hardPity; // 80회째 강제
    var grade = forcedByPity ? 'SSS+' : rollGrade(before, rng);

    var card, featured = false, guaranteedUsed = false;

    if (grade === 'SSS+') {
      if (state.guaranteed) {
        // 확천 : 무조건 픽업
        guaranteedUsed = true;
        featured = true;
        var pick = BY_GRADE['SSS+'].filter(function (c) { return c.featured; });
        card = pickFrom(pick.length ? pick : BY_GRADE['SSS+'], rng);
      } else if (rng() < CFG.fiftyFifty) {
        // 반천장 승리 : 픽업
        featured = true;
        var win = BY_GRADE['SSS+'].filter(function (c) { return c.featured; });
        card = pickFrom(win.length ? win : BY_GRADE['SSS+'], rng);
      } else {
        // 픽뚫 : 상시 SSS+ → 다음은 확천
        var off = BY_GRADE['SSS+'].filter(function (c) { return !c.featured; });
        card = pickFrom(off.length ? off : BY_GRADE['SSS+'], rng);
        state.guaranteed = true;
      }
      if (featured) state.guaranteed = false;      // 픽업 획득 → 확천 해제
    } else {
      card = pickFrom(BY_GRADE[grade], rng);
    }

    // 보유/도감
    var prev = state.owned[card.id] || 0;
    state.owned[card.id] = prev + 1;
    state.gradeCounts[grade] = (state.gradeCounts[grade] || 0) + 1;

    var result = {
      card: card,
      cardId: card.id,
      name: card.name,
      title: card.title,
      grade: grade,
      featured: !!featured,
      guaranteed: !!guaranteedUsed,
      fromPity: !!forcedByPity,
      cycle: state.pity,             // 이 SSS+ 까지 걸린 뽑기 수
      isNew: prev === 0,
      index: state.totalPulls,
      t: Date.now()
    };

    if (grade === 'SSS+') {
      state.sssPlus.push({
        id: card.id,
        name: card.name,
        featured: result.featured,
        guaranteed: result.guaranteed,
        fromPity: result.fromPity,
        cycle: result.cycle,
        index: result.index,
        t: result.t
      });
      if (state.sssPlus.length > 400) state.sssPlus = state.sssPlus.slice(-400);
      state.pity = 0;                // SSS+ 획득 → 천장 리셋
    }

    state.history.push({ i: result.index, id: card.id, g: grade, f: result.featured, t: Date.now() });
    if (state.history.length > 400) state.history = state.history.slice(-400);
    state.updatedAt = Date.now();

    return result;
  }

  /** n회 뽑기 (티켓 부족하면 가능한 만큼만) */
  function pullMany(state, n, rng) {
    rng = rng || Math.random;
    var results = [];
    var cost = CFG.costSingle * n;
    if (state.tickets < cost) return { error: 'NO_TICKET', results: results };
    for (var i = 0; i < n; i++) {
      var r = pullOnce(state, rng);
      if (r.error) break;
      results.push(r);
    }
    return { results: results };
  }

  /** 무료 충전 */
  function freeCharge(state) {
    state.tickets += CFG.freeChargeTickets;
    state.gems += CFG.freeChargeGems;
    state.charges += 1;
    state.updatedAt = Date.now();
    return state;
  }

  /** 보석 → 티켓 교환 */
  function exchange(state, tickets) {
    var need = tickets * CFG.gemPerTicket;
    if (state.gems < need) return { error: 'NO_GEM' };
    state.gems -= need;
    state.tickets += tickets;
    state.updatedAt = Date.now();
    return { ok: true };
  }

  /* ── 통계 ────────────────────────────────────────────────────────────── */

  function computeStats(state) {
    var list = state.sssPlus || [];
    var cycles = list.map(function (e) { return e.cycle; });
    var sum = cycles.reduce(function (a, b) { return a + b; }, 0);
    var avg = cycles.length ? sum / cycles.length : 0;

    var fifty = list.filter(function (e) { return !e.guaranteed; });
    var wins = fifty.filter(function (e) { return e.featured; });
    var off = fifty.filter(function (e) { return !e.featured; });

    var ownedCount = Object.keys(state.owned || {}).length;
    var perGrade = {};
    ORDER.forEach(function (g) {
      var total = BY_GRADE[g].length;
      var own = BY_GRADE[g].filter(function (c) { return (state.owned || {})[c.id]; }).length;
      perGrade[g] = { owned: own, total: total };
    });

    return {
      totalPulls: state.totalPulls || 0,
      sssPlusCount: list.length,
      avgCycle: avg,
      bestCycle: cycles.length ? Math.min.apply(null, cycles) : 0,
      worstCycle: cycles.length ? Math.max.apply(null, cycles) : 0,
      pickupCount: list.filter(function (e) { return e.featured; }).length,
      offrateCount: list.filter(function (e) { return !e.featured; }).length,
      guaranteedCount: list.filter(function (e) { return e.guaranteed; }).length,
      pityCount: list.filter(function (e) { return e.fromPity; }).length,
      fiftyFiftyAttempts: fifty.length,
      fiftyFiftyWins: wins.length,
      fiftyFiftyRate: fifty.length ? wins.length / fifty.length : 0,
      ownedCount: ownedCount,
      totalCards: POOL.length,
      perGrade: perGrade,
      currentPity: state.pity,
      guaranteed: !!state.guaranteed
    };
  }

  global.GachaEngine = {
    CONFIG: CFG,
    POOL: POOL,
    BY_ID: BY_ID,
    BY_GRADE: BY_GRADE,
    ORDER: ORDER,
    createState: createState,
    normalize: normalize,
    sssPlusRate: sssPlusRate,
    rateTable: rateTable,
    rollGrade: rollGrade,
    pullOnce: pullOnce,
    pullMany: pullMany,
    freeCharge: freeCharge,
    exchange: exchange,
    computeStats: computeStats,
    cardsByGrade: function (g) { return BY_GRADE[g] || []; }
  };
})(typeof window !== 'undefined' ? window : globalThis);
