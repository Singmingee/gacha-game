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
  var BY_GRADE = {};
  var PICKUP_ID = null;      // 현재 픽업 카드 id (SSS+ 카드만 유효, /gacha/config/pickupCardId)

  /* 현재 픽업 카드: 설정값이 (숨김 아닌) SSS+ 카드면 그 카드, 아니면 featured SSS+ → SSS+ 첫 카드 */
  function pickupCard() {
    var ss = BY_GRADE['SSS+'] || [];
    if (PICKUP_ID && BY_ID[PICKUP_ID] && !BY_ID[PICKUP_ID].deleted && BY_ID[PICKUP_ID].grade === 'SSS+') return BY_ID[PICKUP_ID];
    var f = ss.filter(function (c) { return c.featured; });
    return f.length ? f[0] : (ss[0] || null);
  }

  /* 카드 풀 인덱스 재구축 (관리자 카드 편집 · 픽업 변경 · 카드 추가/숨김 시 호출) */
  function rebuild() {
    BY_ID = {};
    POOL.forEach(function (c) { BY_ID[c.id] = c; });
    BY_GRADE = {};
    var act = POOL.filter(function (c) { return !c.deleted; });
    ORDER.forEach(function (g) { BY_GRADE[g] = act.filter(function (c) { return c.grade === g; }); });
    var pc = pickupCard();
    PICKUP_ID = pc ? pc.id : null;
    POOL.forEach(function (c) { c.featured = !!(pc && c.id === pc.id); });
    if (global.GachaEngine) {
      global.GachaEngine.BY_ID = BY_ID;
      global.GachaEngine.BY_GRADE = BY_GRADE;
      global.GachaEngine.PICKUP_ID = PICKUP_ID;
    }
    return true;
  }

  /* 픽뚫(상시) 풀: 관리자가 각 SSS+ 카드에 offBanner:true 를 지정한 카드 중 현재 픽업 제외.
   * 비어 있으면 SSS+ 는 100% 현재 픽업 카드만 등장! */
  function offBannerList() {
    var pc = pickupCard();
    return (BY_GRADE['SSS+'] || []).filter(function (c) {
      return !!c.offBanner && !c.deleted && (!pc || c.id !== pc.id);
    });
  }

  /** 현재 픽업 변경 (null 이면 풀의 featured 기본값으로) */
  function setPickup(id) {
    PICKUP_ID = id || null;
    rebuild();
    return pickupCard();
  }
  rebuild();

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
      pity: 0,                 // [픽업 배너] 마지막 SSS+ 이후 쌓인 뽑기 수
      stdPity: 0,              // [상시 배너] 마지막 SSS+ 이후 쌓인 뽑기 수 (별도 관리)
      guaranteed: false,       // [픽업 배너] 확천 상태 (다음 SSS+ 100% 픽업)
      totalPulls: 0,
      gradeCounts: counts,
      owned: {},               // { cardId: 획득 수 }
      sssPlus: [],             // SSS+ 획득 기록
      history: [],             // 최근 뽑기 기록 (최대 400)
      representative: null,    // 대표(최고) 자랑 아이템 카드 id — null 이면 자동으로 최고 등급 보유 카드
      redeemedCodes: {},       // 사용한 충전 코드 { CODE: { t, tickets, gems } }
      charges: 0,              // 무료 충전 횟수
      agg: {                   // SSS+ 누적 집계 (기록 목록이 잘려도 통계는 정확)
        sssPlus: 0, cycleSum: 0, fiftyAttempts: 0, fiftyWins: 0,
        offrate: 0, guaranteed: 0, pity: 0, best: 0, worst: 0
      },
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
    if (typeof state.pity !== 'number' || !isFinite(state.pity) || state.pity < 0) state.pity = 0;
    if (typeof state.stdPity !== 'number' || !isFinite(state.stdPity) || state.stdPity < 0) state.stdPity = 0;
    if (typeof state.guaranteed !== 'boolean') state.guaranteed = !!state.guaranteed;
    if (!state.owned || typeof state.owned !== 'object') state.owned = {};
    if (typeof state.representative !== 'string' || !BY_ID[state.representative] || !state.owned[state.representative]) state.representative = null;
    if (!state.redeemedCodes || typeof state.redeemedCodes !== 'object' || Array.isArray(state.redeemedCodes)) state.redeemedCodes = {};
    if (!state.agg || typeof state.agg !== 'object') {
      var a = { sssPlus: 0, cycleSum: 0, fiftyAttempts: 0, fiftyWins: 0, offrate: 0, guaranteed: 0, pity: 0, best: 0, worst: 0 };
      (state.sssPlus || []).forEach(function (e) {
        a.sssPlus += 1; a.cycleSum += e.cycle || 0;
        if (e.banner !== 'standard') {
          if (e.guaranteed) a.guaranteed += 1;
          else { a.fiftyAttempts += 1; if (e.featured) a.fiftyWins += 1; }
          if (!e.featured) a.offrate += 1;
        }
        if (e.fromPity) a.pity += 1;
        a.best = a.best ? Math.min(a.best, e.cycle) : e.cycle;
        a.worst = Math.max(a.worst, e.cycle || 0);
      });
      state.agg = a;
    }
    return state;
  }

  /* ── 뽑기 ────────────────────────────────────────────────────────────── */

  function pickFrom(list, rng) {
    if (!list || !list.length) return null;
    return list[Math.floor(rng() * list.length) % list.length];
  }
  /* 등급에 카드가 없으면(관리자 편집 등) 활동 중인 전체 풀에서 안전하게 선택 */
  function gradeList(grade) {
    var list = BY_GRADE[grade];
    if (list && list.length) return list;
    var act = POOL.filter(function (c) { return !c.deleted; });
    return act.length ? act : POOL;
  }

  /* 카드가 0장인 등급(예: B)이 당첨됐을 때 활성 등급으로 안전 대체 (기본 확률 비율 유지) */
  function fallbackGrade(rng) {
    var avail = OTHER_GRADES.filter(function (g) { return BY_GRADE[g] && BY_GRADE[g].length; });
    if (!avail.length) return null;
    var total = 0;
    avail.forEach(function (g) { total += BASE[g]; });
    var r = rng() * total, acc = 0;
    for (var i = 0; i < avail.length; i++) {
      acc += BASE[avail[i]];
      if (r < acc) return avail[i];
    }
    return avail[avail.length - 1];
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
  function pullOnce(state, rng, banner) {
    rng = rng || Math.random;
    var isStd = banner === 'standard';
    if (!state || state.tickets < CFG.costSingle) return { error: 'NO_TICKET' };
    // 상시 배너: 픽뚫(상시) 풀에 SSS+ 카드가 0장이면 잠금 (티켓 소모 없음)
    if (isStd && !offBannerList().length) return { error: 'STD_LOCKED' };

    state.tickets -= CFG.costSingle;
    if (isStd) state.stdPity = (state.stdPity || 0) + 1;
    else state.pity += 1;
    state.totalPulls += 1;

    var before = (isStd ? state.stdPity : state.pity) - 1;   // 이번 뽑기 전 누적 천장
    var forcedByPity = before + 1 >= CFG.hardPity;           // 80회째 강제
    var grade = forcedByPity ? 'SSS+' : rollGrade(before, rng);
    // 그 등급에 카드가 0장이면(관리자 편집 등) 활성 등급으로 안전하게 대체
    if (!BY_GRADE[grade] || !BY_GRADE[grade].length) {
      var alt = fallbackGrade(rng);
      if (alt) grade = alt;
    }
    // 상시 배너의 SSS+ 는 픽뚫(상시) 풀에서만 — 풀이 비어 있으면 SSS+ 대신 활성 일반 등급으로 대체
    if (isStd && grade === 'SSS+' && !offBannerList().length) {
      var altStd = fallbackGrade(rng);
      if (altStd) grade = altStd;
    }

    var card, featured = false, guaranteedUsed = false;

    if (grade === 'SSS+') {
      var pc = pickupCard();
      var spList = gradeList('SSS+');
      var offList = offBannerList();
      if (isStd) {
        // 🌌 상시 배너 : '픽뚫(상시) 풀 포함'으로 켠 SSS+ 카드 중에서만 (현재 픽업 카드는 절대 X)
        //   · 50:50 / 확천 없음, 픽업 배너의 확천 상태(state.guaranteed)에 영향 없음
        featured = false;
        card = pickFrom(offList, rng);
      } else if (state.guaranteed) {
        // 확천 : 무조건 현재 픽업
        guaranteedUsed = true;
        featured = true;
        card = pc || pickFrom(spList, rng);
      } else if (offList.length && rng() >= CFG.fiftyFifty) {
        // 픽뚫 : 관리자가 '픽뚫(상시) 풀 포함'으로 켠 SSS+ 카드 중에서 → 다음은 확천
        card = pickFrom(offList, rng);
        state.guaranteed = true;
      } else {
        // 픽업 : 현재 픽업 카드 (픽뚫 풀이 0장이면 SSS+ 는 100% 현재 픽업만 등장)
        featured = true;
        card = pc || pickFrom(spList, rng);
      }
      if (!isStd && featured) state.guaranteed = false;      // 픽업 획득 → 확천 해제
    } else {
      card = pickFrom(gradeList(grade), rng);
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
      banner: isStd ? 'standard' : 'pickup',
      fromPity: !!forcedByPity,
      cycle: state.pity,             // 이 SSS+ 까지 걸린 뽑기 수
      isNew: prev === 0,
      index: state.totalPulls,
      t: Date.now()
    };

    if (grade === 'SSS+') {
      var agg = state.agg;
      agg.sssPlus += 1;
      agg.cycleSum += result.cycle;
      if (!isStd) {
        if (result.guaranteed) agg.guaranteed += 1;
        else {
          agg.fiftyAttempts += 1;
          if (result.featured) agg.fiftyWins += 1;
        }
        if (!result.featured) agg.offrate += 1;
      }
      if (result.fromPity) agg.pity += 1;
      agg.best = agg.best ? Math.min(agg.best, result.cycle) : result.cycle;
      agg.worst = Math.max(agg.worst, result.cycle);
      state.sssPlus.push({
        id: card.id,
        name: card.name,
        featured: result.featured,
        guaranteed: result.guaranteed,
        banner: result.banner,
        fromPity: result.fromPity,
        cycle: result.cycle,
        index: result.index,
        t: result.t
      });
      if (state.sssPlus.length > 400) state.sssPlus = state.sssPlus.slice(-400);
      if (isStd) state.stdPity = 0;  // 상시 배너 SSS+ 획득 → 상시 천장 리셋
      else state.pity = 0;           // 픽업 배너 SSS+ 획득 → 픽업 천장 리셋
    }

    state.history.push({ i: result.index, id: card.id, g: grade, f: result.featured, b: result.banner, t: Date.now() });
    if (state.history.length > 400) state.history = state.history.slice(-400);
    state.updatedAt = Date.now();

    return result;
  }

  /** n회 뽑기 (티켓 부족하면 가능한 만큼만) */
  function pullMany(state, n, rng, banner) {
    rng = rng || Math.random;
    var results = [];
    var cost = CFG.costSingle * n;
    if (banner === 'standard' && !offBannerList().length) return { error: 'STD_LOCKED', results: results };
    if (state.tickets < cost) return { error: 'NO_TICKET', results: results };
    for (var i = 0; i < n; i++) {
      var r = pullOnce(state, rng, banner);
      if (r.error) { if (!results.length) return { error: r.error, results: results }; break; }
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
    var agg = state.agg || null;
    var hasAgg = !!(agg && agg.sssPlus > 0);
    var count = hasAgg ? agg.sssPlus : list.length;
    var avg = count ? (hasAgg ? agg.cycleSum / agg.sssPlus : list.reduce(function (a, b) { return a + (b.cycle || 0); }, 0) / list.length) : 0;
    var best = hasAgg ? agg.best : (list.length ? Math.min.apply(null, list.map(function (e) { return e.cycle; })) : 0);
    var worst = hasAgg ? agg.worst : (list.length ? Math.max.apply(null, list.map(function (e) { return e.cycle; })) : 0);
    var fiftyAttempts = hasAgg ? agg.fiftyAttempts : list.filter(function (e) { return !e.guaranteed; }).length;
    var fiftyWins = hasAgg ? agg.fiftyWins : list.filter(function (e) { return !e.guaranteed && e.featured; }).length;
    var guaranteedCount = hasAgg ? agg.guaranteed : list.filter(function (e) { return e.guaranteed; }).length;
    var offrateCount = hasAgg ? agg.offrate : list.filter(function (e) { return !e.featured; }).length;
    var pityCount = hasAgg ? agg.pity : list.filter(function (e) { return e.fromPity; }).length;

    var ownedCount = 0;
    var perGrade = {};
    var totalCards = 0;
    ORDER.forEach(function (g) {
      var total = BY_GRADE[g].length;
      var own = BY_GRADE[g].filter(function (c) { return (state.owned || {})[c.id]; }).length;
      perGrade[g] = { owned: own, total: total };
      ownedCount += own;
      totalCards += total;
    });

    return {
      totalPulls: state.totalPulls || 0,
      sssPlusCount: count,
      avgCycle: avg,
      bestCycle: best,
      worstCycle: worst,
      pickupCount: fiftyWins + guaranteedCount,
      offrateCount: offrateCount,
      guaranteedCount: guaranteedCount,
      pityCount: pityCount,
      fiftyFiftyAttempts: fiftyAttempts,
      fiftyFiftyWins: fiftyWins,
      fiftyFiftyRate: fiftyAttempts ? fiftyWins / fiftyAttempts : 0,
      ownedCount: ownedCount,
      totalCards: totalCards,
      perGrade: perGrade,
      currentPity: state.pity,
      stdPity: state.stdPity || 0,
      guaranteed: !!state.guaranteed
    };
  }

  /* ── 대표(최고) 아이템 ──────────────────────────────────────────────── */

  /** 보유 카드 중 자동으로 최고 등급 카드 선택 (동급이면 픽업 우선) */
  function autoBestCard(state) {
    var owned = (state && state.owned) || {};
    var best = null;
    POOL.forEach(function (c) {
      if (!owned[c.id] || c.deleted) return;
      if (!best) { best = c; return; }
      var d = ORDER.indexOf(c.grade) - ORDER.indexOf(best.grade);
      if (d > 0 || (d === 0 && c.featured && !best.featured)) best = c;
    });
    return best;
  }

  /** 대표 아이템 카드: 사용자가 지정한 카드(보유 중일 때) 또는 자동 최고 등급 카드 */
  function representativeCard(state) {
    var owned = (state && state.owned) || {};
    if (state && state.representative && owned[state.representative] && BY_ID[state.representative] && !BY_ID[state.representative].deleted) {
      return BY_ID[state.representative];
    }
    return autoBestCard(state);
  }

  global.GachaEngine = {
    CONFIG: CFG,
    POOL: POOL,
    BY_ID: BY_ID,
    BY_GRADE: BY_GRADE,
    ORDER: ORDER,
    createState: createState,
    normalize: normalize,
    rebuild: rebuild,
    setPickup: setPickup,
    pickupCard: pickupCard,
    offBannerList: offBannerList,
    sssPlusRate: sssPlusRate,
    rateTable: rateTable,
    rollGrade: rollGrade,
    fallbackGrade: fallbackGrade,
    pullOnce: pullOnce,
    pullMany: pullMany,
    freeCharge: freeCharge,
    exchange: exchange,
    computeStats: computeStats,
    autoBestCard: autoBestCard,
    representativeCard: representativeCard,
    cardsByGrade: function (g) { return BY_GRADE[g] || []; }
  };
})(typeof window !== 'undefined' ? window : globalThis);
