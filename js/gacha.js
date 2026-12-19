/* =============================================================================
 *  js/gacha.js  ·  뽑기 엔진 (UI와 분리된 순수 로직)
 * -----------------------------------------------------------------------------
 *  · 소프트 천장       : 74뽑째부터 SSS+ 확률 상승 (74뽑 0.6% → 80뽑 7.2% → 100뽑 ~28% → 159뽑 ~89%) — 100%가 아님
 *  · 160뽑 확정 천장   : 하드 천장은 160회째 — 운이 나쁘면 80~159뽑까지도 SSS+ 없이 갈 수 있음
 *  · 50% 픽뚫         : SSS+ 등장 시 50% 픽업 / 50% 상시(픽뚫) → 픽뚫 시 다음 SSS+ 100% 픽업
 *  · 최대 스택 160뽑   : 픽뚫 스택(확천)까지 합쳐 최악의 경우 160뽑 안에 픽업 SSS+ 확보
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
  var PICKUP_IDS = [];       // ⭐⭐ 더블 픽업 — 메인 픽업 최대 2명 (/gacha/config/pickupCardIds)
  var PICKUP_TARGET = null;  // 유저가 배너에서 고른 메인 픽업 대상 id (state.pickupPick)
  var RERUN_ID = null;       // 🔁 복각 픽업 카드 id (기존 단일 설정 · 하위 호환)
  var RERUN_IDS = [];        // 🔁 복각 캐릭터 최대 3명 (/gacha/config/rerunCardIds)
  var RERUN_TARGET = null;   // 유저가 복각 배너에서 고른 대상 카드 id (state.rerunPick)
  var SUPPORTERS = [];       // 🌠 전용 장비 목록 (/gacha/supporters)
  var SUPP_PICKUP_ID = null; // 🌠 현재 장비 픽업 id (/gacha/config/supporterPickupId)

  /* ⭐⭐ 메인 픽업 목록 — 관리자가 지정한 1~2명 (pickupCardIds), 없으면 단일 pickupCardId → featured → 첫 SSS+
   *  · 비공개(hidden) 카드라도 관리자가 픽업으로 직접 지정했다면 그대로 등장합니다 (지정이 우선) */
  function pickupList() {
    var out = [];
    PICKUP_IDS.forEach(function (id) {
      var c = BY_ID[id];
      if (c && !c.deleted && c.grade === 'SSS+' && out.indexOf(c) < 0) out.push(c);
    });
    if (out.length) return out.slice(0, 2);
    var one = PICKUP_ID && BY_ID[PICKUP_ID];
    if (one && !one.deleted && one.grade === 'SSS+') return [one];
    var ss = BY_GRADE['SSS+'] || [];
    var f = ss.filter(function (c) { return c.featured; });
    return f.length ? [f[0]] : (ss[0] ? [ss[0]] : []);
  }
  /* 현재 픽업 카드 — 유저가 고른 대상(state.pickupPick)이 목록에 있으면 그 카드, 없으면 첫 번째 */
  function pickupCard() {
    var list = pickupList();
    if (!list.length) return null;
    if (PICKUP_TARGET) {
      for (var i = 0; i < list.length; i++) { if (list[i].id === PICKUP_TARGET) return list[i]; }
    }
    return list[0];
  }

  /* 🔁 복각 캐릭터 — 관리자가 지정한 복각 SSS+ 카드 (최대 3명). 없으면 null → 복각 배너 잠김 */
  function rerunList() {
    var out = [];
    /* 🔁 관리자가 '복각'으로 지정한 카드는 🎰 뽑기 OFF 여도 복각 배너에 그대로 등장합니다
     *  · 예전에는 inGacha:false 카드가 조용히 빠져 '3명 설정 → 1명만 표시' 되던 원인 */
    RERUN_IDS.forEach(function (id) {
      var c = BY_ID[id];
      if (c && !c.deleted && c.grade === 'SSS+' && out.indexOf(c) < 0) out.push(c);
    });
    if (!out.length) {
      var one = RERUN_ID && BY_ID[RERUN_ID];
      if (one && !one.deleted && one.grade === 'SSS+') out.push(one);
    }
    return out.slice(0, 3);
  }
  /** 현재 복각 대상 — 유저가 고른 카드가 있으면 그 카드, 없으면 첫 번째 복각 캐릭터 */
  function rerunCard() {
    var list = rerunList();
    if (!list.length) return null;
    if (RERUN_TARGET) {
      for (var i = 0; i < list.length; i++) { if (list[i].id === RERUN_TARGET) return list[i]; }
    }
    return list[0];
  }
  /** 관리자: 복각 캐릭터 목록 설정 (최대 3명 · 기존 setRerun 단일 API 와 호환) */
  function setRerunList(ids, target) {
    var arr = [];
    (Array.isArray(ids) ? ids : (ids ? [ids] : [])).forEach(function (id) {
      var c = (typeof id === 'string') ? BY_ID[id] : null;
      if (c && !c.deleted && c.grade === 'SSS+' && arr.indexOf(id) < 0) arr.push(id);
    });
    RERUN_IDS = arr.slice(0, 3);
    RERUN_ID = RERUN_IDS[0] || null;
    RERUN_TARGET = (typeof target === 'string' && RERUN_IDS.indexOf(target) >= 0) ? target : (RERUN_IDS[0] || null);
    if (global.GachaEngine) {
      global.GachaEngine.RERUN_ID = RERUN_ID;
      global.GachaEngine.RERUN_IDS = RERUN_IDS;
      global.GachaEngine.RERUN_TARGET = RERUN_TARGET;
    }
    return RERUN_IDS;
  }
  function setRerun(id) { return setRerunList(id ? [id] : [], null); }
  /** 유저: 복각 타겟 선택 */
  function setRerunTarget(id) {
    RERUN_TARGET = (typeof id === 'string' && rerunList().some(function (c) { return c.id === id; })) ? id : RERUN_TARGET;
    if (global.GachaEngine) global.GachaEngine.RERUN_TARGET = RERUN_TARGET;
    return rerunCard();
  }

  /* 🌟 등급 순위 — E~SSS+ 는 ORDER 순서, 별 등급(★1~★5)은 SSS+ 보다 위 */
  function gradeRank(g) {
    var i = ORDER.indexOf(g);
    if (i >= 0) return i;
    var m = /^★([1-5])$/.exec(String(g == null ? '' : g));
    return m ? (ORDER.length + Number(m[1]) - 1) : -1;
  }

  /* 카드 풀 인덱스 재구축 (관리자 카드 편집 · 픽업 변경 · 카드 추가/숨김 시 호출) */
  function rebuild() {
    BY_ID = {};
    POOL.forEach(function (c) { BY_ID[c.id] = c; });
    BY_GRADE = {};
    var act = POOL.filter(function (c) { return !c.deleted && !c.hidden; });
    ORDER.forEach(function (g) { BY_GRADE[g] = act.filter(function (c) { return c.grade === g; }); });
    /* 🌟 별 등급(★1~★5) 카드도 등급별로 묶어 둡니다 — 도감/강화/파티가 그대로 찾을 수 있게
     *   (ORDER 는 건드리지 않아 일반 뽑기 확률/천장 계산은 완전히 그대로입니다) */
    act.forEach(function (c) {
      if (ORDER.indexOf(c.grade) >= 0) return;
      if (!BY_GRADE[c.grade]) BY_GRADE[c.grade] = [];
      BY_GRADE[c.grade].push(c);
    });
    var plist = pickupList();
    var pids = plist.map(function (c) { return c.id; });
    var pc = pickupCard();
    PICKUP_ID = pc ? pc.id : null;
    POOL.forEach(function (c) { c.featured = pids.indexOf(c.id) >= 0; });
    if (global.GachaEngine) {
      global.GachaEngine.BY_ID = BY_ID;
      global.GachaEngine.BY_GRADE = BY_GRADE;
      global.GachaEngine.PICKUP_ID = PICKUP_ID;
      global.GachaEngine.PICKUP_IDS = PICKUP_IDS.slice();
      global.GachaEngine.PICKUP_TARGET = PICKUP_TARGET;
    }
    return true;
  }

  /* 픽뚫(상시) 풀: 각 SSS+ 카드가 offBanner 로 지정된 카드 중 현재 픽업 제외.
   *  · 카드 자체의 c.offBanner === true  또는
   *  · 관리자 오버라이드(/gacha/cardOverrides/{id}).offBanner === true  → 포함
   *  · 오버라이드에 명시적 false 가 있으면 제외, 값이 없으면 카드 기본값 유지
   * 비어 있으면 SSS+ 는 100% 현재 픽업 카드만 등장! */
  var OVERRIDE_LOOKUP = null;
  /* 🎯 픽뚫(상시) 풀 — 관리자가 👑 편집에서 직접 체크한 SSS+ 카드 id 목록
   *  · null  → 아직 설정 전 (카드 기본값 offBanner 로 동작 · 하위 호환)
   *  · []    → 관리자가 '픽뚫 없음' 으로 저장 (SSS+ 는 100% 현재 픽업만 등장)
   *  · [ids] → 이 카드들만 픽뚫로 등장 (그 밖의 카드는 메인 픽업에서 절대 나오지 않음) */
  var OFFBANNER_IDS = null;
  function setOffBannerIds(ids) {
    if (ids == null) OFFBANNER_IDS = null;
    else OFFBANNER_IDS = (Array.isArray(ids) ? ids : []).filter(function (id) {
      return typeof id === 'string' && !!BY_ID[id];
    }).slice(0, 100);
    if (global.GachaEngine) global.GachaEngine.OFFBANNER_IDS = OFFBANNER_IDS;
    return OFFBANNER_IDS;
  }

  /** 관리자 오버라이드 조회 함수 등록 (app.js 가 /gacha/cardOverrides 를 연결) */
  function setOverrideLookup(fn) {
    OVERRIDE_LOOKUP = (typeof fn === 'function') ? fn : null;
    rebuild();
    return true;
  }

  function overrideOf(id) {
    if (!OVERRIDE_LOOKUP) return null;
    try { var o = OVERRIDE_LOOKUP(id); return (o && typeof o === 'object') ? o : null; }
    catch (e) { return null; }
  }

  /** 이 카드가 픽뚫(상시) 풀에 포함되는가 — 카드 기본값 + 관리자 오버라이드 */
  function offBannerFor(c) {
    if (!c) return false;
    /* 🎯 관리자가 픽뚫 풀을 한 번이라도 저장했다면 **그 카드들만** 픽뚫로 등장합니다
     *  (카드 기본값·오버라이드·동영상 예외 같은 다른 규칙이 끼어들지 못하게 엄격 적용) */
    if (OFFBANNER_IDS !== null) return OFFBANNER_IDS.indexOf(c.id) >= 0;
    if (c.mediaType === 'video') return false;       // 🎬 동영상 카드(예: A2O Gay — sssp_vid_01)는 픽업 전용 · 픽뚫(상시) 풀 제외
    var o = overrideOf(c.id);
    if (o && o.offBanner === false) return false;   // 명시적 제외
    if (o && o.offBanner === true) return true;     // 명시적 포함
    return c.offBanner === true;                   // 카드 기본값 유지
  }

  function offBannerList() {
    /* ⭐⭐ 더블 픽업 — 메인 픽업 두 명 모두 픽뚫(상시) 풀에서 제외합니다
     * 🔁 v208 — 복각 대상(rerunList)도 제외: 복각 카드가 off_01~07 처럼 픽뚫 풀에 함께 들어 있어도
     *    복각 배너의 50% 픽뚫에서 복각 카드 자신이 featured:false(픽뚫)로 나오지 않게 합니다. */
    var pids = pickupList().map(function (c) { return c.id; });
    var rids = rerunList().map(function (c) { return c.id; });
    return (BY_GRADE['SSS+'] || []).filter(function (c) {
      /* 🎯 관리자가 픽뚫으로 체크한 카드는 🎰 뽑기 OFF 여도 픽뚫 풀에 남깁니다 (지정이 우선) */
      return offBannerFor(c) && !c.deleted && pids.indexOf(c.id) < 0 && rids.indexOf(c.id) < 0;
    });
  }

  /** 현재 픽업 변경 (null 이면 풀의 featured 기본값으로) — 단일 지정 (기존 API 호환) */
  function setPickup(id) {
    return setPickupList(id ? [id] : [], null);
  }
  /** ⭐⭐ 메인 픽업 1~2명 설정 — 관리자 저장값(pickupCardIds)을 엔진에 반영 */
  function setPickupList(ids, target) {
    var arr = [];
    (Array.isArray(ids) ? ids : (ids ? [ids] : [])).forEach(function (id) {
      var c = (typeof id === 'string') ? BY_ID[id] : null;
      if (c && !c.deleted && c.grade === 'SSS+' && arr.indexOf(id) < 0) arr.push(id);
    });
    PICKUP_IDS = arr.slice(0, 2);
    PICKUP_ID = PICKUP_IDS[0] || null;
    PICKUP_TARGET = (typeof target === 'string' && PICKUP_IDS.indexOf(target) >= 0) ? target : (PICKUP_IDS[0] || null);
    rebuild();
    return pickupList();
  }
  /** 유저: 더블 픽업 배너에서 대상 선택 (state.pickupPick) */
  function setPickupTarget(id) {
    var list = pickupList();
    var ok = typeof id === 'string' && list.some(function (c) { return c.id === id; });
    PICKUP_TARGET = ok ? id : ((list[0] && list[0].id) || null);
    if (global.GachaEngine) global.GachaEngine.PICKUP_TARGET = PICKUP_TARGET;
    return pickupCard();
  }
  rebuild();

  var BASE = {};
  RATES.forEach(function (r) { BASE[r.grade] = r.rate; });

  /* 🔥 1~73뽑 기본 SSS+ 확률 — GAME_CONFIG.baseSssPlusRate(0.01% = 0.0001)가 있으면 그 값을 씁니다.
   *    (표시용 RATES['SSS+'] 도 0.01로 동기화되어 있음 · 소프트 천장 상승 곡선은 그대로 유지) */
  var BASE_SSSP = (CFG.baseSssPlusRate != null && isFinite(CFG.baseSssPlusRate))
    ? CFG.baseSssPlusRate
    : BASE['SSS+'];

  var OTHER_GRADES = ORDER.filter(function (g) { return g !== 'SSS+'; });
  var OTHER_TOTAL = OTHER_GRADES.reduce(function (s, g) { return s + BASE[g]; }, 0);

  /* ── 확률 계산 ───────────────────────────────────────────────────────── */

  /** 이번 뽑기 직전까지 쌓인 천장 수(pity)에서 SSS+ 등장 확률(%)
   *  · 기본 0.01% → 74뽑 6%부터 1뽑마다 +6%p (74뽑 6% · 75뽑 12% · 89뽑 96%) → 90뽑 100%
   *  · 상시 초보(50뽑) 천장은 기존처럼 42뽑째부터 직선 상승(+4%p) 후 50뽑 확정
   */
  function sssPlusRate(pity, hard) {
    hard = hard || CFG.hardPity;
    if (pity + 1 >= hard) return 100;                     // 하드 천장 도달 = 확정
    var base = BASE_SSSP;                                 // 기본 0.01% (1~73뽑 · 사실상 0%에 수렴)
    if (hard < CFG.hardPity) {                            // 🌱 상시 초보 50뽑 천장 (기존 규칙 유지)
      var s0 = Math.max(1, hard - 8);                     // 50 → 42
      if (pity >= s0) return Math.min(99, base + (CFG.softPityStep || 4) * (pity - s0 + 1));
      return base;
    }
    var softStart = Math.max(1, CFG.softPityStart || 74); // 74회째부터
    var pullNo = pity + 1;
    if (pullNo < softStart) return base;
    /* 🎯 소프트 천장 — 74뽑째부터 1뽑마다 +6%p (74뽑 6% → 75뽑 12% → 89뽑 96% → 90뽑 100%) */
    var stepPct = (CFG.softPityStepPct != null ? CFG.softPityStepPct : 6);
    var startPct = (CFG.softPityStartPct != null ? CFG.softPityStartPct : 6);
    var p = startPct + (pullNo - softStart) * stepPct;    // 74뽑 6% → 75뽑 12% → 89뽑 96% → 90뽑 100%
    return Math.max(base, Math.min(100, p));
  }

  /** 상시 배너 천장: 첫 SSS+ 획득 전에는 50뽑, 이후 160뽑 */
  function stdHardPity(state) {
    return (!state || state.stdGotFirstSssPlus) ? CFG.hardPity : (CFG.stdPityBeginner || 50);
  }

  /** 🌱 상시 초보 10연차 7장 할인 — 1회 사용하면 영구 잠금 (beginnerDealUsed) */
  function beginnerDealOn(state) {
    return !!(state && !state.stdGotFirstSssPlus && !state.beginnerDealUsed);
  }

  /** 이번 뽑기의 티켓 비용 (상시 배너 첫 10연차 1회 7장 초보 할인) */
  function pullCost(state, n, banner) {
    if (banner === 'standard' && n >= 10 && beginnerDealOn(state)) {
      return CFG.stdCostTenBeginner || 7;
    }
    return n >= 10 ? CFG.costTen : CFG.costSingle;
  }

  /** 배너별 티켓 잔액 */
  function ticketBalance(state, banner) {
    if (banner === 'supporter') return (state && state.suppTickets) || 0;
    return banner === 'standard' ? ((state && state.stdTickets) || 0) : ((state && state.tickets) || 0);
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
      tickets: CFG.startTickets,                                // ⭐ 픽업 티켓
      stdTickets: (CFG.startStdTickets != null ? CFG.startStdTickets : 30), // 🌌 상시 티켓
      suppTickets: (CFG.startSuppTickets != null ? CFG.startSuppTickets : 0), // 🌠 장비(광휘) 뽑기 티켓
      gems: CFG.startGems,
      stamina: (CFG.staminaMax != null ? CFG.staminaMax : 100), // ⚡ 번개 에너지 — 카드 배틀 소모 · 10분마다 1 자동 충전 (자동 상한 100 · 보상 최대 300)
      staminaUpdatedAt: Date.now(),   // ⚡ 번개 에너지 자동 충전 기준 시각 (ms) — 100 이상이면 현재 시각으로 갱신해 충전 정지
      embers: 0,               // ✨ 별빛 잔광 — 뽑기마다 등급별로 쌓이는 환급 재화 (상점 교환용)
      credits: (CFG.startCredits != null ? CFG.startCredits : 800),  // 🪙 v188 성운 크레딧 — 육성(물약)·번개 충전·칭호/테두리 전용 재화 (전투·스토리·출석·분해로 획득)
      starlight: 0,            // 🌟 찬란한 별빛 — S급 이상 뽑기에서만 쌓이는 영구 재화 (20개 = 티켓 1장 무제한)
      shopCycleStart: Date.now(),  // 🛍️ 상점 교환 15일 리셋 기준 시각
      shopBought: { pickup: 0, standard: 0 },  // 이번 주기에 교환한 티켓 수 (각 최대 7)
      pity: 0,                 // [픽업 배너] 마지막 SSS+ 이후 쌓인 뽑기 수
      stdPity: 0,              // [상시 배너] 마지막 SSS+ 이후 쌓인 뽑기 수 (별도 관리)
      stdGotFirstSssPlus: false, // 상시 배너에서 SSS+ 를 한 번도 못 얻었으면 true 가 되기 전까지 초보 50뽑 천장
      /* 🌱 초보 7장 할인 — 상시 10연차 1회 사용 완료 시 영구 잠금 (되돌림·재접속·동기화로도 풀리지 않음) */
      beginnerDealUsed: false,
      beginnerDealAt: 0,
      guaranteed: false,       // [픽업 배너] 확천 상태 (다음 SSS+ 100% 픽업)
      tutorialDone: false,     // 신규 유저 상시 뽑기 튜토리얼 완료 여부
      totalPulls: 0,
      gradeCounts: counts,
      owned: {},               // { cardId: 획득 수 }
      enhances: {},            // ⚡ 카드 강화 레벨 { cardId: 0~10 } — 같은 카드 중복 1장을 소모해 +1
      sssPlus: [],             // SSS+ 획득 기록
      history: [],             // 최근 뽑기 기록 (최대 400)
      representative: null,    // 대표(최고) 자랑 아이템 카드 id — null 이면 자동으로 최고 등급 보유 카드
      redeemedCodes: {},       // 사용한 충전 코드 { CODE: { t, tickets, gems } }
      readMails: {},           // 📬 우편함 — 읽은 우편 { mailId: true }
      claimedMails: {},        // 📬 우편함 — 선물을 받은 우편 { mailId: true }
      seenMailNotifs: {},      // 📬 우편함 — 도착 알림을 이미 띄운 우편 { mailId: true } (중복 알림 방지)
      supporterInv: {},        // 🌠 보유 장비 { supporterId: 획득 수 }
      equippedSupporters: {},  // 🌠 카드별 장착 장비 { cardId: supporterId }
      supPity: 0,              // [🌠 장비 배너] 마지막 최고 등급 이후 쌓인 뽑기 수 (메인 픽업과 완전 분리)
      supTotalPulls: 0,        // 🌠 장비 뽑기 누적 횟수 (메인 픽업 기록과 섞이지 않음)
      supGradeCounts: { 'E': 0, 'D': 0, 'C': 0, 'B': 0, 'A': 0, 'S': 0, 'SS': 0, 'SSS': 0, 'SSS+': 0 },
      supGuaranteed: false,    // [🌠 장비 배너] 확천 상태 (다음 최고 등급 100% 픽업 장비)
      /* 🌟 Special Warp · Special Equipment — 일반/장비와 완전히 분리된 전용 티켓·스택·기록 */
      specialTickets: (CFG.startSpecTickets != null ? CFG.startSpecTickets : 0), // 🌟 스페셜 티켓
      specialPity: 0,          // [Special Warp] 마지막 ★5 이후 쌓인 뽑기 수
      specialGuaranteed: false, // [Special Warp] 확천 (다음 ★5 100% 픽업)
      specialTotalPulls: 0,
      specialStarCounts: { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 },
      specialHistory: [],
      spPartnerPity: 0,        // [Special Equipment] 마지막 ★5 이후 쌓인 뽑기 수
      spPartnerGuaranteed: false,
      spPartnerTotalPulls: 0,
      spPartnerStarCounts: { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 },
      spPartnerHistory: [],
      specialPartnerInv: {},   // 🌟 보유 Special Equipment { partnerId: 개수 }
      suppRerunPick: null,     // ♻️ 유저가 고른 복각 장비 id (관리자가 설정한 복각 1~3명 중 선택)
      supHistory: [],          // 🌠 장비 뽑기 기록 (최대 200)
      battleStats: { wins: 0, losses: 0, last: null },   // ⚔️ 카드 배틀 전적 (last: { win, mode, reward, ts })
      adventureStats: { wins: 0, losses: 0, last: null }, // 🗺️ 모험(스토리·던전·레이드) 전적
      /* 🗺️ 모험 — 📖 스토리 최초 클리어 · 🗼 던전 일일 횟수 · 🐉 보스 레이드 단계/쿨타임
       *   · storyCleared: { '1-1': ts } · dungeonDaily: { day:'YYYY-MM-DD'(KST), used }
       *   · bossRaids: { bossId: { level, clearedAt } }  (level = 다음 도전 단계 · clearedAt + 7일 뒤 재도전) */
      adventure: {
        storyCleared: {}, dungeonDaily: { day: '', used: 0 }, bossRaids: {},
        stats: { storyWins: 0, dungeonWins: 0, raidWins: 0, raidMaxLevel: 0 }
      },
      /* 📅 은하옥 출석 보상 — KST 날짜 기준 하루 1회 · 7일 보드 순환 */
      attendance: { last: '', streak: 0, total: 0 },   // last: 마지막 수령 KST 날짜(YYYY-MM-DD) · streak: 연속 출석 일수 · total: 누적 수령 횟수
      /* 🎄 크리스마스 기념 이벤트 — 미션 진행(done: 문자열 id 키) · 수령 기록(claimed: 'C1'~'C8' 문자 키 → Firebase 배열 변환 방지) */
      xmas: { done: {}, claimed: {}, joinedAt: 0 },
      /* 🧪 상점 아이템 인벤토리 — { itemId: 개수 } (레벨업 물약 · 랜덤 카드 상자 등) */
      items: {},
      /* 📈 카드 레벨 (Lv.1 ~ Lv.60) — { cardId: 레벨 } · { cardId: 다음 레벨까지 쌓인 경험치 } */
      cardLevels: {},
      cardExp: {},
      /* 🔥 오늘의 특가 — { day: 'YYYY-MM-DD', bought: { itemId: 개수 } } */
      deals: { day: '', bought: {} },
      /* 🎖️ 배틀패스(시즌 패스) — 미션으로 EXP를 모아 Lv.1~30 무료/프리미엄 보상 수령
       *   · seasonId: 진행도가 속한 시즌 (관리자가 새 시즌을 열면 자동 초기화)
       *   · daily.week: KST 날짜/주(월요일 시작) 키 — 자정·월요일 00:00 에 리셋 */
      battlePass: {
        seasonId: '', xp: 0, premium: false,
        claimedFree: {}, claimedPrem: {},
        daily: { day: '', done: {}, claimed: {} },
        weekly: { week: '', done: {}, claimed: {} }
      },
      /* 👤 내 프로필 — 유저가 직접 편집하는 닉네임 · 아바타 · 한줄 소개
       *   · avatar: { type: 'initial' | 'card', cardId, color } (initial → 이니셜 + 색)
       *   · 서버 /gacha/profiles/{id} 로도 동기화되어 친구 목록 · 자랑 피드에 반영됩니다 */
      profile: { nick: '', avatar: { type: 'initial', cardId: '', color: '' }, bio: '', updatedAt: 0, theme: '', nickGrad: '', cardAura: '' },
      /* 🎨 v204 꾸미기 상점 — 구매한 테마 · 닉네임 그라데이션 · 카드 오로라 보관 { 'theme:aurora': ts } */
      unlockedDecos: {},
      /* 🖼️ 프로필 사진 — 보유 카드 id ('' = 기본 글자 아이콘) · profile.avatar.cardId 와 자동 동기화 */
      avatarCardId: '',
      /* 🔁 유저가 복각 배너에서 고른 복각 대상 카드 id (복각 캐릭터 1~3명 중 선택) */
      rerunPick: null,
      /* ⭐⭐ 유저가 더블 픽업 배너에서 고른 메인 픽업 대상 카드 id (픽업 1~2명 중 선택) */
      pickupPick: null,
      /* 🎬 신규 픽업 등장 PV 를 본 픽업 조합 키 (유저당 픽업당 1회) */
      pickupPvSeen: null,
      /* 💎 v209 유물 — { seq, items:{id:{...}}, eq:{cardId:{head,hand,body,feet}}, shards, dungeon:{day,runs,total} } */
      relics: { seq: 1, items: {}, eq: {}, shards: 0, dungeon: { day: '', runs: 0, total: 0 } },
      /* 🚀 v209 원정 파견 — { zones:{zoneId:{cards:[],startedAt,durationMs,bonusPct}}, last:{zoneId:{...}}, seenAt } */
      expeditions: { zones: {}, last: {}, seenAt: 0 },
      /* 🌌 v209 성운 탐사 — 진행 중 런 · 주간 보상 · 최고 기록 */
      nebulaRogue: { run: null, weekly: { week: '', cleared: 0, bonusClaimed: false }, best: null, runs: 0 },
      /* ⏳ v209 성운의 시련 — 시즌별 최고 기록 · 첫 클리어 보상 */
      nebulaTrial: { season: '', best: null, claimed: {}, stats: { runs: 0, clears: 0 }, parties: { p1: [], p2: [] }, pending: null },
      /* ✦ v209 별빛 각인 — { cardId: { nodeId: lv } } */
      imprints: {},
      /* 🆕 신규 픽업 캐릭터 소개 팝업을 본 키 (픽업 조합 + pickupUpdatedAt · 유저당 1회) */
      pickupIntroSeen: null,
      charges: 0,              // 무료 충전 횟수
      pullByBanner: { pickup: 0, standard: 0, rerun: 0 },  // 배너별 누적 뽑기 횟수 (📊 기록 표시용)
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
    /* 🪙 v188 — 기존 계정(저장 상태에 credits 필드가 아예 없음) 판별: fresh 채우기 전에 확인해야 합니다 */
    var _legacyNoCredits = !(typeof state.credits === 'number' && isFinite(state.credits) && state.credits >= 0);
    /* 배너별 누적 뽑기 수 — 기존 계정은 남아 있는 뽑기 기록(최대 400회)에서 복원하고 추정치로 표시 */
    if (!state.pullByBanner || typeof state.pullByBanner !== 'object' || Array.isArray(state.pullByBanner)) {
      var pb = { pickup: 0, standard: 0, rerun: 0, estimated: !!state.totalPulls };
      (Array.isArray(state.history) ? state.history : []).forEach(function (h) {
        if (h && h.b === 'standard') pb.standard += 1;
        else if (h && h.b === 'rerun') pb.rerun += 1;
        else pb.pickup += 1;
      });
      state.pullByBanner = pb;
    }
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
    if (typeof state.stdTickets !== 'number' || !isFinite(state.stdTickets) || state.stdTickets < 0) state.stdTickets = 0;
    if (typeof state.tickets !== 'number' || !isFinite(state.tickets) || state.tickets < 0) state.tickets = 0;
    if (typeof state.suppTickets !== 'number' || !isFinite(state.suppTickets) || state.suppTickets < 0) state.suppTickets = 0;
    if (typeof state.gems !== 'number' || !isFinite(state.gems) || state.gems < 0) state.gems = 0;
    if (typeof state.embers !== 'number' || !isFinite(state.embers) || state.embers < 0) state.embers = 0;
    /* 🪙 v188 성운 크레딧 — 기존 유저에게는 처음 한 번 넉넉한 환영 크레딧(3,000)을 적립(이후엔 보유량 유지) */
    if (_legacyNoCredits) {
      state.credits = Math.max(3000, Number(state.credits) || 0);
      if (state.creditsWelcome !== true) { state.creditsWelcome = true; state.creditsWelcomeAt = Date.now(); }
    }
    if (typeof state.credits !== 'number' || !isFinite(state.credits) || state.credits < 0) state.credits = 0;
    state.credits = Math.floor(state.credits);
    if (typeof state.starlight !== 'number' || !isFinite(state.starlight) || state.starlight < 0) state.starlight = 0;
    /* ⚡ 번개 에너지 — 신규/기존 계정 모두 기본 100 으로 시작, 보상 적립 포함 최대 300 */
    var stMax = (CFG.staminaMax != null ? CFG.staminaMax : 100);
    var stCap = (CFG.staminaCap != null ? CFG.staminaCap : 300);
    if (typeof state.stamina !== 'number' || !isFinite(state.stamina) || state.stamina < 0) state.stamina = stMax;
    state.stamina = Math.max(0, Math.min(stCap, Math.floor(state.stamina)));
    if (typeof state.staminaUpdatedAt !== 'number' || !isFinite(state.staminaUpdatedAt) || state.staminaUpdatedAt <= 0) state.staminaUpdatedAt = Date.now();
    if (typeof state.shopCycleStart !== 'number' || !isFinite(state.shopCycleStart) || state.shopCycleStart <= 0) state.shopCycleStart = Date.now();
    if (!state.shopBought || typeof state.shopBought !== 'object' || Array.isArray(state.shopBought)) state.shopBought = { pickup: 0, standard: 0 };
    state.shopBought.pickup = Math.max(0, Math.floor(Number(state.shopBought.pickup) || 0));
    state.shopBought.standard = Math.max(0, Math.floor(Number(state.shopBought.standard) || 0));
    if (typeof state.stdGotFirstSssPlus !== 'boolean') state.stdGotFirstSssPlus = false;
    /* 🌱 초보 7장 할인 영구 잠금 — 한 번이라도 쓰면(또는 이미 상시 SSS+ 를 얻었거나 상시 10연차를 돌렸으면) 다시 풀리지 않습니다 */
    if (state.beginnerDealUsed !== true) {
      var _stdPullN = Math.max(0, Math.floor(Number(state.pullByBanner && state.pullByBanner.standard) || 0));
      if (state.stdGotFirstSssPlus === true || _stdPullN >= 10 || (Number(state.beginnerDealAt) || 0) > 0) state.beginnerDealUsed = true;
      else state.beginnerDealUsed = false;
    } else state.beginnerDealUsed = true;
    if (typeof state.beginnerDealAt !== 'number' || !isFinite(state.beginnerDealAt) || state.beginnerDealAt < 0) state.beginnerDealAt = 0;
    /* 🎄 크리스마스 이벤트 상태 — 진행도/수령 기록을 문자열 키 객체로 정규화 */
    if (!state.xmas || typeof state.xmas !== 'object' || Array.isArray(state.xmas)) state.xmas = { done: {}, claimed: {}, joinedAt: 0 };
    var _xm = state.xmas;
    if (!_xm.done || typeof _xm.done !== 'object' || Array.isArray(_xm.done)) _xm.done = {};
    Object.keys(_xm.done).forEach(function (k) {
      var v = Math.floor(Number(_xm.done[k]) || 0);
      if (v <= 0) delete _xm.done[k]; else _xm.done[k] = Math.min(9999, v);
    });
    var _xcRaw = _xm.claimed, _xcOut = {};
    if (Array.isArray(_xcRaw)) {
      _xcRaw.forEach(function (v, i) { if (v) _xcOut['C' + i] = true; });
    } else if (_xcRaw && typeof _xcRaw === 'object') {
      Object.keys(_xcRaw).forEach(function (key) {
        if (!_xcRaw[key]) return;
        var _mm = String(key).match(/^C?(\d+)$/);
        if (!_mm) return;
        var _ci = Math.floor(Number(_mm[1]));
        if (_ci >= 1 && _ci <= 16) _xcOut['C' + _ci] = true;
      });
    }
    _xm.claimed = _xcOut;
    if (typeof _xm.joinedAt !== 'number' || !isFinite(_xm.joinedAt) || _xm.joinedAt < 0) _xm.joinedAt = 0;
    if (typeof state.tutorialDone !== 'boolean') state.tutorialDone = false;
    if (typeof state.guaranteed !== 'boolean') state.guaranteed = !!state.guaranteed;
    if (!state.owned || typeof state.owned !== 'object') state.owned = {};
    /* 🌠 장비 — 보유/장착 (레지스트리가 아직 로드되지 않았을 수 있으므로 여기서는 id 유효성만 정리) */
    if (!state.supporterInv || typeof state.supporterInv !== 'object' || Array.isArray(state.supporterInv)) state.supporterInv = {};
    Object.keys(state.supporterInv).forEach(function (id) {
      var v = Math.floor(Number(state.supporterInv[id]) || 0);
      if (v <= 0) delete state.supporterInv[id]; else state.supporterInv[id] = v;
    });
    if (!state.equippedSupporters || typeof state.equippedSupporters !== 'object' || Array.isArray(state.equippedSupporters)) state.equippedSupporters = {};
    Object.keys(state.equippedSupporters).forEach(function (cid) {
      var sid = state.equippedSupporters[cid];
      if (typeof sid !== 'string' || !sid) { delete state.equippedSupporters[cid]; return; }
      /* 🛡️ 안전장치 — 전용 카드가 아닌 곳에 저장돼 있던 장비(예: WE ARE THE Aespa)는 자동 해제 */
      var _sup = supporterById(sid);
      if (_sup && !canEquipSupporter(_sup, cid)) delete state.equippedSupporters[cid];
    });
    if (typeof state.supPity !== 'number' || !isFinite(state.supPity) || state.supPity < 0) state.supPity = 0;
    if (typeof state.supTotalPulls !== 'number' || !isFinite(state.supTotalPulls) || state.supTotalPulls < 0) state.supTotalPulls = 0;
    if (!state.supGradeCounts || typeof state.supGradeCounts !== 'object') state.supGradeCounts = {};
    ORDER.forEach(function (g) { if (typeof state.supGradeCounts[g] !== 'number') state.supGradeCounts[g] = 0; });
    if (typeof state.supGuaranteed !== 'boolean') state.supGuaranteed = !!state.supGuaranteed;
    /* 🌟 Special Warp · Special Equipment — 전용 티켓/스택/기록/보유 검증 */
    if (typeof state.specialTickets !== 'number' || !isFinite(state.specialTickets) || state.specialTickets < 0) state.specialTickets = 0;
    if (typeof state.specialPity !== 'number' || !isFinite(state.specialPity) || state.specialPity < 0) state.specialPity = 0;
    if (typeof state.specialGuaranteed !== 'boolean') state.specialGuaranteed = !!state.specialGuaranteed;
    if (typeof state.specialTotalPulls !== 'number' || !isFinite(state.specialTotalPulls) || state.specialTotalPulls < 0) state.specialTotalPulls = 0;
    if (!state.specialStarCounts || typeof state.specialStarCounts !== 'object' || Array.isArray(state.specialStarCounts)) state.specialStarCounts = {};
    ['1', '2', '3', '4', '5'].forEach(function (k) { if (typeof state.specialStarCounts[k] !== 'number') state.specialStarCounts[k] = 0; });
    if (!Array.isArray(state.specialHistory)) state.specialHistory = [];
    if (typeof state.spPartnerPity !== 'number' || !isFinite(state.spPartnerPity) || state.spPartnerPity < 0) state.spPartnerPity = 0;
    if (typeof state.spPartnerGuaranteed !== 'boolean') state.spPartnerGuaranteed = !!state.spPartnerGuaranteed;
    if (typeof state.spPartnerTotalPulls !== 'number' || !isFinite(state.spPartnerTotalPulls) || state.spPartnerTotalPulls < 0) state.spPartnerTotalPulls = 0;
    if (!state.spPartnerStarCounts || typeof state.spPartnerStarCounts !== 'object' || Array.isArray(state.spPartnerStarCounts)) state.spPartnerStarCounts = {};
    ['1', '2', '3', '4', '5'].forEach(function (k) { if (typeof state.spPartnerStarCounts[k] !== 'number') state.spPartnerStarCounts[k] = 0; });
    if (!Array.isArray(state.spPartnerHistory)) state.spPartnerHistory = [];
    if (!state.specialPartnerInv || typeof state.specialPartnerInv !== 'object' || Array.isArray(state.specialPartnerInv)) state.specialPartnerInv = {};
    Object.keys(state.specialPartnerInv).forEach(function (id) {
      var v = Math.floor(Number(state.specialPartnerInv[id]) || 0);
      if (v <= 0) delete state.specialPartnerInv[id]; else state.specialPartnerInv[id] = v;
    });
    if (!Array.isArray(state.supHistory)) state.supHistory = [];
    if (!state.enhances || typeof state.enhances !== 'object' || Array.isArray(state.enhances)) state.enhances = {};
    Object.keys(state.enhances).forEach(function (id) {
      var lv = Math.floor(Number(state.enhances[id]) || 0);
      if (!(state.owned[id] > 0) || lv <= 0) delete state.enhances[id];   // 미보유 카드 · 0레벨은 정리
      else state.enhances[id] = Math.min(CFG.enhanceMax || 10, lv);
    });
    if (typeof CFG.enhanceMax !== 'number') CFG.enhanceMax = 10;
    if (typeof CFG.cardLevelMax !== 'number') CFG.cardLevelMax = 60;   // 📈 카드 레벨 최대 Lv.60
    /* 📅 출석 · 🧪 아이템 · 📈 카드 레벨 · 🔥 오늘의 특가 */
    if (!state.attendance || typeof state.attendance !== 'object' || Array.isArray(state.attendance)) state.attendance = { last: '', streak: 0, total: 0 };
    if (typeof state.attendance.last !== 'string') state.attendance.last = '';
    state.attendance.streak = Math.max(0, Math.floor(Number(state.attendance.streak) || 0));
    state.attendance.total = Math.max(0, Math.floor(Number(state.attendance.total) || 0));
    if (!state.items || typeof state.items !== 'object' || Array.isArray(state.items)) state.items = {};
    Object.keys(state.items).forEach(function (k) {
      var v = Math.floor(Number(state.items[k]) || 0);
      if (v <= 0) delete state.items[k]; else state.items[k] = Math.min(9999, v);
    });
    if (!state.cardLevels || typeof state.cardLevels !== 'object' || Array.isArray(state.cardLevels)) state.cardLevels = {};
    Object.keys(state.cardLevels).forEach(function (id) {
      var lv = Math.floor(Number(state.cardLevels[id]) || 0);
      if (!(state.owned[id] > 0) || lv < 1) delete state.cardLevels[id];   // 미보유 카드 · 1레벨 미만 정리
      else state.cardLevels[id] = Math.min(CFG.cardLevelMax, lv);
    });
    if (!state.cardExp || typeof state.cardExp !== 'object' || Array.isArray(state.cardExp)) state.cardExp = {};
    Object.keys(state.cardExp).forEach(function (id) {
      var v = Math.floor(Number(state.cardExp[id]) || 0);
      if (!(state.owned[id] > 0) || v <= 0) delete state.cardExp[id]; else state.cardExp[id] = v;
    });
    /* 🛍️ 15일 주기 구매 한도 — 티켓 외 아이템(box_a · box_s · gem_pouch · lvup_x)도 같은 통에 쌓입니다 */
    Object.keys(state.shopBought).forEach(function (k) {
      if (k === 'pickup' || k === 'standard') return;
      var n = Math.floor(Number(state.shopBought[k]) || 0);
      if (n <= 0) delete state.shopBought[k]; else state.shopBought[k] = Math.min(99, n);
    });
    /* 👤 내 프로필 — 값 검증 (닉네임 1~12자 · 아바타 형식 · 소개 60자) */
    if (!state.profile || typeof state.profile !== 'object' || Array.isArray(state.profile)) state.profile = fresh.profile;
    var pf = state.profile;
    pf.nick = (typeof pf.nick === 'string') ? pf.nick.trim().slice(0, 12) : '';
    pf.bio = (typeof pf.bio === 'string') ? pf.bio.trim().slice(0, 60) : '';
    if (!pf.avatar || typeof pf.avatar !== 'object' || Array.isArray(pf.avatar)) pf.avatar = { type: 'initial', cardId: '', color: '' };
    if (pf.avatar.type !== 'card') pf.avatar.type = 'initial';
    pf.avatar.cardId = (typeof pf.avatar.cardId === 'string') ? pf.avatar.cardId.slice(0, 60) : '';
    pf.avatar.color = (typeof pf.avatar.color === 'string') ? pf.avatar.color.slice(0, 24) : '';
    if (typeof pf.avatar.type !== 'string') pf.avatar.type = 'initial';
    /* 🖼️ avatarCardId — 최상위 필드와 profile.avatar 를 양방향으로 맞춥니다 (기존 데이터도 자동 호환) */
    var _avc = (typeof state.avatarCardId === 'string') ? state.avatarCardId.trim().slice(0, 60) : '';
    if (_avc) {
      state.avatarCardId = _avc;
      pf.avatar.type = 'card'; pf.avatar.cardId = _avc;
    } else if (pf.avatar.type === 'card' && pf.avatar.cardId) {
      state.avatarCardId = pf.avatar.cardId;
    } else {
      state.avatarCardId = '';
      pf.avatar.type = 'initial'; pf.avatar.cardId = '';
    }
    if (typeof pf.updatedAt !== 'number' || !isFinite(pf.updatedAt) || pf.updatedAt < 0) pf.updatedAt = 0;
    /* 🎨 v204 꾸미기 — 장착값 검증 */
    if (typeof pf.theme !== 'string') pf.theme = '';
    if (typeof pf.nickGrad !== 'string') pf.nickGrad = '';
    if (typeof pf.cardAura !== 'string') pf.cardAura = '';
    if (!state.unlockedDecos || typeof state.unlockedDecos !== 'object' || Array.isArray(state.unlockedDecos)) state.unlockedDecos = {};
    if (!state.deals || typeof state.deals !== 'object' || Array.isArray(state.deals)) state.deals = { day: '', bought: {} };
    if (typeof state.deals.day !== 'string') state.deals.day = '';
    if (!state.deals.bought || typeof state.deals.bought !== 'object' || Array.isArray(state.deals.bought)) state.deals.bought = {};
    Object.keys(state.deals.bought).forEach(function (k) {
      var v = Math.floor(Number(state.deals.bought[k]) || 0);
      if (v <= 0) delete state.deals.bought[k]; else state.deals.bought[k] = Math.min(99, v);
    });
    if (typeof state.representative !== 'string' || !BY_ID[state.representative] || !state.owned[state.representative]) state.representative = null;
    /* 🎖️ 배틀패스 — 미션 · 보상 수령 기록 검증 */
    if (!state.battlePass || typeof state.battlePass !== 'object' || Array.isArray(state.battlePass)) state.battlePass = fresh.battlePass;
    var bp = state.battlePass;
    if (typeof bp.seasonId !== 'string') bp.seasonId = '';
    bp.xp = Math.max(0, Math.floor(Number(bp.xp) || 0));
    bp.premium = !!bp.premium;
    /* 🎁 보상 수령 기록 — 숫자 키는 Firebase 가 배열로 바꾸므로 'L5' 형태로 저장합니다.
     *   · 배열로 저장된 예전 값([null,true,true])도 여기서 'L1'·'L2' 로 옮겨 보존합니다. */
    ['claimedFree', 'claimedPrem'].forEach(function (k) {
      var raw = bp[k], out = {};
      if (Array.isArray(raw)) {
        raw.forEach(function (v, i) { if (v) out['L' + i] = true; });
      } else if (raw && typeof raw === 'object') {
        Object.keys(raw).forEach(function (key) {
          if (!raw[key]) return;
          var m = String(key).match(/^L?(\d+)$/);
          if (!m) return;
          var n = Math.floor(Number(m[1]));
          if (n >= 1 && n <= 30) out['L' + n] = true;
        });
      }
      bp[k] = out;
    });
    [['daily', 'day'], ['weekly', 'week']].forEach(function (pair) {
      var box = bp[pair[0]];
      if (!box || typeof box !== 'object' || Array.isArray(box)) box = bp[pair[0]] = {};
      if (typeof box[pair[1]] !== 'string') box[pair[1]] = '';
      ['done', 'claimed'].forEach(function (k) {
        if (!box[k] || typeof box[k] !== 'object' || Array.isArray(box[k])) box[k] = {};
        Object.keys(box[k]).forEach(function (id) {
          if (k === 'claimed') { if (!box[k][id]) delete box[k][id]; return; }
          var v = Math.floor(Number(box[k][id]) || 0);
          if (v <= 0) delete box[k][id]; else box[k][id] = Math.min(999, v);
        });
      });
    });
    if (typeof state.rerunPick !== 'string' || !BY_ID[state.rerunPick]) state.rerunPick = null;
    if (typeof state.pickupPick !== 'string' || !BY_ID[state.pickupPick]) state.pickupPick = null;
    if (typeof state.pickupPvSeen !== 'string') state.pickupPvSeen = null;
    if (typeof state.pickupIntroSeen !== 'string') state.pickupIntroSeen = null;
    if (typeof state.suppRerunPick !== 'string') state.suppRerunPick = null;
    if (!state.redeemedCodes || typeof state.redeemedCodes !== 'object' || Array.isArray(state.redeemedCodes)) state.redeemedCodes = {};
    ['readMails', 'claimedMails', 'seenMailNotifs'].forEach(function (k) {
      if (!state[k] || typeof state[k] !== 'object' || Array.isArray(state[k])) state[k] = {};
    });
    ['battleStats', 'adventureStats'].forEach(function (k) {
      var s = state[k];
      if (!s || typeof s !== 'object' || Array.isArray(s)) s = state[k] = { wins: 0, losses: 0, last: null };
      if (typeof s.wins !== 'number' || !isFinite(s.wins) || s.wins < 0) s.wins = 0;
      if (typeof s.losses !== 'number' || !isFinite(s.losses) || s.losses < 0) s.losses = 0;
      s.wins = Math.floor(s.wins); s.losses = Math.floor(s.losses);
      if (!s.last || typeof s.last !== 'object' || Array.isArray(s.last)) s.last = null;
      else s.last = {
        win: !!s.last.win,
        mode: String(s.last.mode == null ? '' : s.last.mode).slice(0, 24),
        reward: Math.max(0, Math.floor(Number(s.last.reward) || 0)),
        ts: Number(s.last.ts) || 0
      };
    });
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


  /* ── ⚡ 번개 에너지(스태미나) — 카드 배틀 제한 · 10분당 +1 자동 충전 ─────────
   *  · 자동 충전 상한 100: 100 이상이면 온라인·오프라인 모두 충전 정지, staminaUpdatedAt 을 현재 시각으로 갱신
   *  · 100 미만일 때만 (now - staminaUpdatedAt) / 10분 만큼 충전하되 100 을 넘기지 않고,
   *    남은 나머지 ms 는 staminaUpdatedAt 에 보존해 10분 주기가 어긋나지 않게 합니다.
   *  · 보상 적립(staminaGain)은 100 을 넘겨도 최대 300 까지 그대로 더해집니다 (예: 123/100).
   * ========================================================================== */
  function staminaMax() { return CFG.staminaMax != null ? CFG.staminaMax : 100; }
  function staminaCap() { return CFG.staminaCap != null ? CFG.staminaCap : 300; }
  function staminaInterval() { return CFG.staminaIntervalMs || 600000; }

  /** ⏱ 자동 충전 진행 — 지난 시간만큼(+10분당 1) 채우고 기준 시각을 조정. 채운 개수를 반환 */
  function staminaTick(state, now) {
    if (!state) return 0;
    now = (now == null) ? Date.now() : Number(now);
    if (!isFinite(now)) now = Date.now();
    var max = staminaMax(), cap = staminaCap(), iv = staminaInterval();
    var cur = Number(state.stamina);
    if (!isFinite(cur)) cur = max;
    cur = Math.max(0, Math.min(cap, Math.floor(cur)));
    var anchor = Number(state.staminaUpdatedAt);
    if (!isFinite(anchor) || anchor <= 0) anchor = now;
    if (cur >= max) {
      /* 100 이상 — 온라인·오프라인 모두 충전 정지. 기준 시각을 지금으로 갱신해
       *  나중에 100 미만으로 내려갔을 때 그 시점부터 새로 10분이 시작되게 합니다. */
      state.stamina = cur;
      state.staminaUpdatedAt = now;
      return 0;
    }
    if (anchor > now) anchor = now;                 // 기기 시계가 뒤로 갔을 때 보호
    var steps = Math.floor((now - anchor) / iv);
    var gained = 0;
    if (steps > 0) {
      gained = Math.min(steps, max - cur);          // 자동 충전은 최대 100 까지만
      cur += gained;
      if (cur >= max) {
        state.stamina = max;
        state.staminaUpdatedAt = now;               // 상한 도달 → 정지, 새 기준 시각
      } else {
        state.stamina = cur;
        state.staminaUpdatedAt = anchor + steps * iv; // 남은 나머지 ms 보존 (10분 주기 유지)
      }
    } else {
      state.stamina = cur;
      state.staminaUpdatedAt = anchor;
    }
    return gained;
  }

  /** 🎁 보상 적립 — 자동 충전을 먼저 정산한 뒤 100 을 넘겨도 최대 300 까지 더함. 실제 증가량 반환 */
  function staminaGain(state, n, now) {
    if (!state) return 0;
    now = (now == null) ? Date.now() : Number(now);
    if (!isFinite(now)) now = Date.now();
    staminaTick(state, now);
    n = Math.max(0, Math.floor(Number(n) || 0));
    if (!n) return 0;
    var max = staminaMax(), cap = staminaCap();
    var before = Math.max(0, Math.min(cap, Math.floor(Number(state.stamina) || 0)));
    var after = Math.min(cap, before + n);
    state.stamina = after;
    if (after >= max) state.staminaUpdatedAt = now;   // 100 이상이면 충전 정지 · 기준 시각 갱신
    return after - before;
  }

  /** ⚔️ 카드 배틀 진입 시 소모 — 부족하면 false. 100 이상에서 내려오면 그 시점부터 새로 10분 카운트 */
  function staminaSpend(state, n, now) {
    if (!state) return false;
    now = (now == null) ? Date.now() : Number(now);
    if (!isFinite(now)) now = Date.now();
    staminaTick(state, now);
    n = Math.max(0, Math.ceil(Number(n) || 0));
    if (!n) return true;
    var max = staminaMax();
    var cur = Math.max(0, Math.floor(Number(state.stamina) || 0));
    if (cur < n) return false;
    var wasFull = cur >= max;
    state.stamina = cur - n;
    if (wasFull || state.stamina >= max) state.staminaUpdatedAt = now;
    return true;
  }

  /** ⏳ 다음 +1 충전까지 남은 ms (100 이상이면 0) */
  function staminaNextMs(state, now) {
    if (!state) return 0;
    now = (now == null) ? Date.now() : Number(now);
    if (!isFinite(now)) now = Date.now();
    var max = staminaMax(), iv = staminaInterval();
    var cur = Math.max(0, Math.floor(Number(state.stamina) || 0));
    if (cur >= max) return 0;
    var anchor = Number(state.staminaUpdatedAt);
    if (!isFinite(anchor) || anchor <= 0 || anchor > now) anchor = now;
    return Math.max(0, Math.min(iv, anchor + iv - now));
  }

  /* ── 뽑기 ────────────────────────────────────────────────────────────── */

  /* 🎰 뽑기 등장 ON 인 카드만 대상 (관리자 카드 편집에서 OFF 가능) */
  /* 🌟 스페셜(별 등급) 카드는 일반/상시/복각/장비 뽑기에서 절대 나오지 않습니다 — 전용 엔진만 뽑습니다 */
  function pullable(c) { return !!c && !c.deleted && c.inGacha !== false && !c.special; }
  function gachaCount(grade) {
    var list = BY_GRADE[grade] || [];
    var n = 0;
    for (var i = 0; i < list.length; i++) { if (pullable(list[i])) n += 1; }
    return n;
  }
  function pickFrom(list, rng) {
    if (!list || !list.length) return null;
    return list[Math.floor(rng() * list.length) % list.length];
  }
  /* 등급에 카드가 없으면(관리자 편집 등) 활동 중인 전체 풀에서 안전하게 선택 */
  function gradeList(grade) {
    var list = (BY_GRADE[grade] || []).filter(pullable);
    if (list.length) return list;
    var act = POOL.filter(pullable);
    if (act.length) return act;
    var any = POOL.filter(function (c) { return !c.deleted; });
    return any.length ? any : POOL;
  }

  /* 카드가 0장인 등급(예: B)이 당첨됐을 때 활성 등급으로 안전 대체 (기본 확률 비율 유지) */
  function fallbackGrade(rng) {
    var avail = OTHER_GRADES.filter(function (g) { return gachaCount(g) > 0; });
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

  function rollGrade(pity, rng, hard) {
    var pPlus = sssPlusRate(pity, hard);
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
  function pullOnce(state, rng, banner, prepaid) {
    rng = rng || Math.random;
    var isStd = banner === 'standard';
    var isRerun = banner === 'rerun';
    if (!state) return { error: 'NO_TICKET' };
    // 상시 배너: 픽뚫(상시) 풀에 SSS+ 카드가 0장이면 잠금 (티켓 소모 없음)
    if (isStd && !offBannerList().length) return { error: 'STD_LOCKED' };
    // 🔁 복각 배너: 관리자가 복각 캐릭터를 지정하지 않으면 잠금 (티켓 소모 없음)
    if (isRerun && !rerunCard()) return { error: 'RERUN_LOCKED' };
    if (!prepaid) {
      var bal = isStd ? (state.stdTickets || 0) : state.tickets;
      if (bal < CFG.costSingle) return { error: 'NO_TICKET' };
      if (isStd) state.stdTickets = bal - CFG.costSingle;
      else state.tickets = bal - CFG.costSingle;
    }

    if (isStd) state.stdPity = (state.stdPity || 0) + 1;
    else state.pity += 1;
    state.totalPulls += 1;
    if (!state.pullByBanner || typeof state.pullByBanner !== 'object') state.pullByBanner = { pickup: 0, standard: 0, rerun: 0 };
    if (isStd) state.pullByBanner.standard = (Number(state.pullByBanner.standard) || 0) + 1;
    else if (isRerun) state.pullByBanner.rerun = (Number(state.pullByBanner.rerun) || 0) + 1;
    else state.pullByBanner.pickup = (Number(state.pullByBanner.pickup) || 0) + 1;

    var hard = isStd ? stdHardPity(state) : CFG.hardPity;    // 상시: 첫 SSS+ 전 50뽑 / 이후 160뽑
    var before = (isStd ? state.stdPity : state.pity) - 1;   // 이번 뽑기 전 누적 천장
    var forcedByPity = before + 1 >= hard;                   // 천장 도달 = 강제
    var grade = forcedByPity ? 'SSS+' : rollGrade(before, rng, hard);
    // 그 등급에 카드가 0장이면(관리자 편집 · 🎰 뽑기 OFF) 활성 등급으로 안전하게 대체
    if (!gachaCount(grade)) {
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
      var pcRaw = pickupCard();
      /* 👑 관리자가 지정한 '현재 픽업'은 🎰 뽑기 OFF 와 무관하게 픽업 슬롯에서 등장합니다
       *  · 예전에는 픽업 카드가 inGacha:false 면 pc=null 이 되어 아무 SSS+나 '픽업'으로 나갔어요 */
      var pc = (pcRaw && !pcRaw.deleted) ? pcRaw : null;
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
        card = (isRerun ? rerunCard() : pc) || pickFrom(spList, rng);
      } else if (offList.length && rng() >= CFG.fiftyFifty) {
        // 픽뚫 : 관리자가 '픽뚫(상시) 풀 포함'으로 켠 SSS+ 카드 중에서 → 다음은 확천
        card = pickFrom(offList, rng);
        state.guaranteed = true;
      } else {
        // 픽업 : 현재 픽업 카드 (픽뚫 풀이 0장이면 SSS+ 는 100% 현재 픽업만 등장)
        featured = true;
        card = (isRerun ? rerunCard() : pc) || pickFrom(spList, rng);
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
      banner: isStd ? 'standard' : (isRerun ? 'rerun' : 'pickup'),
      fromPity: !!forcedByPity,
      cycle: isStd ? (state.stdPity || 0) : state.pity,   // 이 SSS+ 까지 걸린 뽑기 수 (배너별 스택)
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
      if (isStd) { state.stdPity = 0; state.stdGotFirstSssPlus = true; }  // 상시 SSS+ 획득 → 상시 천장 리셋 + 초보 혜택 종료
      else state.pity = 0;           // 픽업 배너 SSS+ 획득 → 픽업 천장 리셋
    }

    state.history.push({
      i: result.index, id: card.id, g: grade, f: result.featured, b: result.banner, t: Date.now(),
      p: grade === 'SSS+' ? result.cycle : (isStd ? (state.stdPity || 0) : state.pity),   // 이 뽑기 시점의 배너 스택(몇 뽑째)
      s: grade === 'SSS+' ? result.cycle : 0                 // SSS+ 획득 시 몇 뽑 만에 나왔는지
    });
    if (state.history.length > 400) state.history = state.history.slice(-400);
    state.updatedAt = Date.now();

    return result;
  }

  /** 📦 보유 카드 총 장수 (중복 포함) */
  function ownedTotal(state) {
    var o = (state && state.owned && typeof state.owned === 'object') ? state.owned : {};
    var n = 0;
    Object.keys(o).forEach(function (k) { var v = Number(o[k]) || 0; if (v > 0) n += v; });
    return n;
  }

  /** n회 뽑기 (티켓 부족하면 가능한 만큼만 · opts.ignoreCap: 👑 관리자 600장 상한 면제) */
  function pullMany(state, n, rng, banner, opts) {
    rng = rng || Math.random;
    var results = [];
    if (banner === 'standard' && !offBannerList().length) return { error: 'STD_LOCKED', results: results };
    if (banner === 'rerun' && !rerunCard()) return { error: 'RERUN_LOCKED', results: results };
    // 📦 보유 카드 600장 상한 (v205) — 뽑기로 600장을 넘길 수 없습니다 (엔진에서도 차단 · 관리자는 면제)
    var ignoreCap = !!(opts && opts.ignoreCap);
    var cap = CFG.cardCap || 600;
    var total = ownedTotal(state);
    if (!ignoreCap && (total >= cap || total + n > cap)) return { error: 'CARD_CAP', results: results, total: total, cap: cap };
    var safeN = ignoreCap ? n : Math.min(n, cap - total);
    var isStd = banner === 'standard';
    var usedBeginnerDeal = isStd && n >= 10 && beginnerDealOn(state);   // 🌱 이번 10연차에 초보 7장 할인이 적용되는가
    var cost = pullCost(state, n, banner);
    var bal = isStd ? (state.stdTickets || 0) : state.tickets;
    if (bal < cost) return { error: 'NO_TICKET', results: results };
    if (isStd) state.stdTickets = bal - cost; else state.tickets = bal - cost;
    for (var i = 0; i < safeN; i++) {
      var r = pullOnce(state, rng, banner, true);
      if (r.error) break;
      results.push(r);
    }
    if (!results.length) {
      if (isStd) state.stdTickets = bal; else state.tickets = bal;   // 실패 시 전액 환불
      return { error: 'NO_TICKET', results: results };
    }
    /* 🌱 초보 7장 할인은 1회뿐 — 할인으로 뽑기가 성사된 순간 영구 잠금 */
    if (usedBeginnerDeal) { state.beginnerDealUsed = true; state.beginnerDealAt = Date.now(); }
    return { results: results, cost: cost, beginnerDealUsed: usedBeginnerDeal };
  }

  /** 무료 충전 */
  function freeCharge(state) {
    state.tickets = (state.tickets || 0) + CFG.freeChargeTickets;
    state.stdTickets = (state.stdTickets || 0) + (CFG.freeChargeStdTickets != null ? CFG.freeChargeStdTickets : CFG.freeChargeTickets);
    state.suppTickets = (state.suppTickets || 0) + (CFG.freeChargeStdTickets != null ? CFG.freeChargeStdTickets : CFG.freeChargeTickets);
    state.specialTickets = (state.specialTickets || 0) + (CFG.freeChargeSpecTickets != null ? CFG.freeChargeSpecTickets : CFG.freeChargeTickets);
    state.gems = (state.gems || 0) + CFG.freeChargeGems;
    state.charges += 1;
    state.updatedAt = Date.now();
    return state;
  }

  /** 은하옥 → 티켓 교환 (kind: 'pickup' | 'standard' | 'supporter' | 'special') */
  function exchange(state, tickets, kind) {
    var per = (kind === 'supporter') ? (CFG.gemPerSuppTicket || CFG.gemPerTicket)
      : (kind === 'special' ? (CFG.gemPerSpecTicket || CFG.gemPerTicket) : CFG.gemPerTicket);
    var need = tickets * per;
    if (state.gems < need) return { error: 'NO_GEM' };
    state.gems -= need;
    if (kind === 'supporter') state.suppTickets = (state.suppTickets || 0) + tickets;
    else if (kind === 'special') state.specialTickets = (state.specialTickets || 0) + tickets;
    else if (kind === 'standard') state.stdTickets = (state.stdTickets || 0) + tickets;
    else state.tickets = (state.tickets || 0) + tickets;
    state.updatedAt = Date.now();
    return { ok: true, spent: need };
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
    /* 🌟 별 등급(★1~★5) 스페셜 캐릭터도 도감 집계에 포함 */
    ['★5', '★4', '★3', '★2', '★1'].forEach(function (g) {
      var list2 = BY_GRADE[g] || [];
      if (!list2.length) return;
      var own2 = list2.filter(function (c) { return (state.owned || {})[c.id]; }).length;
      perGrade[g] = { owned: own2, total: list2.length };
      ownedCount += own2;
      totalCards += list2.length;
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
      stdTickets: state.stdTickets || 0,
      stdGotFirstSssPlus: !!state.stdGotFirstSssPlus,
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
      var d = gradeRank(c.grade) - gradeRank(best.grade);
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

  /* ═════════════════════════════════════════════════════════════════════
   *  🌠 전용 장비 — 등록/픽업/뽑기/장착 보너스
   * -------------------------------------------------------------------
   *  · 관리자가 /gacha/supporters 에 1개 이상 등록하면 도약 배너 잠금이 풀립니다.
   *  · 뽑기는 ⭐ 픽업 티켓을 쓰고, 카드와 같은 소프트 천장(74뽑~) · 하드 천장(160뽑)을
   *    장비 배너 전용 스택(state.supPity)으로 따로 쌓습니다.
   *  · 최고 등급 장비가 나올 때 현재 픽업 장비가 있으면 50:50 → 픽뚫 시 다음은 확천.
   *  · 장착 보너스는 카드 배틀 스탯에 그대로 합산되고, 전용 대상 카드에 장착하면 1.25배.
   * ================================================================== */
  var SUPPORTER_GRADE_MIN = 'A';          // 장비는 A 이상 등급만
  var SUPPORTER_MATCH_MUL = 1.25;         // 전용 대상 카드 일치 보너스 ×1.25
  var SUPP_BY_ID = {};
  var SUPP_RERUN_IDS = [];                // ♻️ 장비 복각 (최대 3명, /gacha/config/supporterRerunIds)

  function supNum(v) {
    var n = Math.round(Number(v));
    return (isFinite(n) && n > 0) ? Math.min(99999, n) : 0;
  }

  /** 장비 레코드 정규화 */
  function normSupporter(id, rec) {
    if (!rec || typeof rec !== 'object') return null;
    var minIdx = ORDER.indexOf(SUPPORTER_GRADE_MIN);
    var grade = (ORDER.indexOf(rec.grade) >= minIdx) ? rec.grade : SUPPORTER_GRADE_MIN;
    var b = (rec.bonus && typeof rec.bonus === 'object') ? rec.bonus : {};
    return {
      id: id,
      name: (typeof rec.name === 'string' && rec.name.trim()) ? rec.name.trim().slice(0, 30) : id,
      sub: typeof rec.sub === 'string' ? rec.sub.trim().slice(0, 60) : '',
      desc: typeof rec.desc === 'string' ? rec.desc.trim().slice(0, 240) : '',
      img: typeof rec.img === 'string' ? rec.img : '',
      grade: grade,
      bonus: { hp: supNum(b.hp), atk: supNum(b.atk), def: supNum(b.def) },
      effect: typeof rec.effect === 'string' ? rec.effect.trim().slice(0, 240) : '',
      targetCardId: typeof rec.targetCardId === 'string' ? rec.targetCardId.trim() : '',
      /* 🔒 전용 장비 — exclusiveCardId / exclusiveLabel 로 특정 카드 전용 제한 (targetCardId 와 같은 규칙) */
      exclusiveCardId: typeof rec.exclusiveCardId === 'string' ? rec.exclusiveCardId.trim() : '',
      exclusiveLabel: typeof rec.exclusiveLabel === 'string' ? rec.exclusiveLabel.trim().slice(0, 40) : '',
      /* 🙈 비공개 — 관리자가 공개로 바꾸기 전까지 뽑기 · 유저 화면에 나오지 않음 */
      hidden: rec.hidden === true,
      /* 👑 관리자 설정 — 뽑기 등장 ON/OFF · 픽뚫(상시) 풀 포함 ON/OFF · 복각 후보 */
      inGacha: (rec.inGacha !== false) && (rec.inPool !== false),   // inPool:false 도 뽑기 제외로 호환
      offBanner: rec.offBanner !== false,
      ts: Number(rec.ts) || 0
    };
  }

  /** /gacha/supporters 응답 → 레지스트리 재구축 */
  function setSupporters(map) {
    var list = [];
    if (map && typeof map === 'object' && !Array.isArray(map)) {
      Object.keys(map).forEach(function (id) {
        var s = normSupporter(id, map[id]);
        if (s) list.push(s);
      });
    }
    list.sort(function (a, b) {
      var d = ORDER.indexOf(b.grade) - ORDER.indexOf(a.grade);
      if (d) return d;
      return (a.ts || 0) - (b.ts || 0) || a.name.localeCompare(b.name);
    });
    SUPPORTERS = list;
    SUPP_BY_ID = {};
    list.forEach(function (s) { SUPP_BY_ID[s.id] = s; });
    if (SUPP_PICKUP_ID && !SUPP_BY_ID[SUPP_PICKUP_ID]) SUPP_PICKUP_ID = null;
    SUPP_RERUN_IDS = SUPP_RERUN_IDS.filter(function (id) { return !!SUPP_BY_ID[id]; }).slice(0, 3);
    if (global.GachaEngine) {
      global.GachaEngine.SUPPORTERS = SUPPORTERS;
      global.GachaEngine.SUPP_BY_ID = SUPP_BY_ID;
      global.GachaEngine.SUPP_PICKUP_ID = SUPP_PICKUP_ID;
    }
    return SUPPORTERS;
  }

  /** 유저 화면용 — 비공개(hidden) 장비 제외 */
  function supportersPublic() {
    return SUPPORTERS.filter(function (s) { return !s.hidden; });
  }
  /** 🌐 공개 전용 장비 목록 (유저 화면 · 뽑기 · 도감 · 장비함) */
  function supporters() { return supportersPublic(); }
  /** 👑 관리자 편집용 — 비공개 장비까지 전부 */
  function supportersAll() { return SUPPORTERS; }
  /* 🌟 Special Equipment — /gacha/specialPartners (별 등급) · 장착은 일반 장비와 같은 슬롯 */
  var SPECIAL_SUPP = [];
  var SPECIAL_SUPP_BY_ID = {};
  function setSpecialPartners(list) {
    SPECIAL_SUPP = Array.isArray(list) ? list.slice() : [];
    SPECIAL_SUPP_BY_ID = {};
    SPECIAL_SUPP.forEach(function (p) { if (p && p.id) SPECIAL_SUPP_BY_ID[p.id] = p; });
    if (global.GachaEngine) global.GachaEngine.SPECIAL_SUPP = SPECIAL_SUPP;
    return SPECIAL_SUPP;
  }
  function supporterById(id) {
    if (!id) return null;
    if (SUPP_BY_ID[id]) return SUPP_BY_ID[id];
    return SPECIAL_SUPP_BY_ID[id] || null;
  }
  function specialPartners() { return SPECIAL_SUPP; }
  /** 등록된(공개된) 장비가 1개 이상이면 도약 배너 잠금 해제 */
  function supportersOpen() { return supportersPublic().length > 0; }

  /** 🎰 뽑기에 실제로 등장하는 장비 (비공개 · 관리자가 뽑기 등장 OFF 한 장비는 제외) */
  function supporterPool() {
    return SUPPORTERS.filter(function (s) { return !s.hidden && s.inGacha !== false; });
  }
  /** 🌠 현재 픽업 장비 — 지정값이 없으면 목록 첫 번째(가장 높은 등급) */
  function supporterPickup() {
    if (SUPP_PICKUP_ID && SUPP_BY_ID[SUPP_PICKUP_ID] && !SUPP_BY_ID[SUPP_PICKUP_ID].hidden && SUPP_BY_ID[SUPP_PICKUP_ID].inGacha !== false) return SUPP_BY_ID[SUPP_PICKUP_ID];
    var pool = supporterPool();
    return pool.length ? pool[0] : null;
  }
  /** 관리자: 장비 픽업 지정 (null/'' → 자동) */
  function setSupporterPickup(id) {
    SUPP_PICKUP_ID = (typeof id === 'string' && SUPP_BY_ID[id]) ? id : null;
    if (global.GachaEngine) global.GachaEngine.SUPP_PICKUP_ID = SUPP_PICKUP_ID;
    return SUPP_PICKUP_ID;
  }

  /** ♻️ 장비 복각 목록 (최대 3명) — 비공개 장비는 복각 배너에도 나오지 않습니다 */
  function supporterRerun() {
    /* ♻️ 관리자가 복각으로 지정한 장비도 🎰 뽑기 OFF 여도 복각 배너에 등장합니다 */
    return SUPP_RERUN_IDS.map(function (id) { return SUPP_BY_ID[id]; }).filter(function (s) { return !!s && !s.hidden; });
  }
  /** 관리자: 장비 복각 목록 지정 */
  function setSupporterRerun(ids) {
    var arr = Array.isArray(ids) ? ids : [];
    var out = [];
    arr.forEach(function (id) {
      if (typeof id === 'string' && SUPP_BY_ID[id] && out.indexOf(id) < 0 && out.length < 3) out.push(id);
    });
    SUPP_RERUN_IDS = out;
    if (global.GachaEngine) global.GachaEngine.SUPP_RERUN_IDS = SUPP_RERUN_IDS;
    return SUPP_RERUN_IDS;
  }
  /** 유저: 복각 장비 선택 (state.suppRerunPick) */
  function setSupporterRerunPick(state, id) {
    var list = supporterRerun();
    var ok = list.some(function (s) { return s.id === id; });
    state.suppRerunPick = ok ? id : (list[0] ? list[0].id : null);
    return state.suppRerunPick;
  }

  /** 등록된 장비 등급만 (낮은 → 높은) — 뽑기 등장 ON 인 장비 기준 */
  function supporterGrades() {
    var seen = {};
    supporterPool().forEach(function (s) { seen[s.grade] = true; });
    return ORDER.filter(function (g) { return seen[g]; });
  }
  function supportersOfGrade(g) {
    return supporterPool().filter(function (s) { return s.grade === g; });
  }

  /** 🌠 장비 배너 등급 추첨 — 카드와 같은 확률/천장 곡선을 장비 배너 전용 스택(state.supPity)으로 씁니다.
   *  · SSS+ 이면 장비, 그 아래 등급이면 일반 카드가 나옵니다. */
  function rollSupporterBannerGrade(pity, rng) {
    if (pity + 1 >= CFG.hardPity) return 'SSS+';                 // 160뽑 하드 천장 = SSS+ 확정
    var pTop = sssPlusRate(pity, CFG.hardPity);
    if (rng() * 100 < pTop) return 'SSS+';
    var lower = ORDER.filter(function (g) { return g !== 'SSS+'; });
    var total = 0;
    lower.forEach(function (g) { total += (BASE[g] || 0); });
    if (total <= 0) return lower[lower.length - 1];
    var u = rng() * total, acc = 0;
    for (var i = 0; i < lower.length; i++) {
      acc += (BASE[lower[i]] || 0);
      if (u < acc) return lower[i];
    }
    return lower[lower.length - 1];
  }

  /** SSS+ 아래 등급에서 뽑힐 일반 카드 (뽑기 등장 ON · 삭제 안 된 카드) */
  function rollBannerCard(grade, rng) {
    var list = (BY_GRADE[grade] || []).filter(function (c) { return !c.deleted && pullable(c); });
    if (!list.length) list = POOL.filter(function (c) { return !c.deleted && pullable(c) && c.grade === grade; });
    if (!list.length) list = POOL.filter(function (c) { return !c.deleted && pullable(c); });
    if (!list.length) return null;
    var pick = list[Math.floor(rng() * list.length) % list.length];
    return pick || null;
  }

  /** 🌠 장비 배너 1회 뽑기 — SSS+ 는 장비, 그 아래 등급은 일반 카드 (티켓은 pullSupporters 에서 처리)
   *  · mode: 'pickup' (장비 픽업 배너 · 기본) | 'rerun' (장비 복각 배너)
   *    복각 선택값(state.suppRerunPick)은 'rerun' 모드에서만 픽업 대상으로 씁니다. */
  function pullSupporterOnce(state, rng, mode) {
    rng = rng || Math.random;
    if (!supporterPool().length) return { error: 'SUPPORTER_LOCKED' };
    if (!state.supporterInv || typeof state.supporterInv !== 'object') state.supporterInv = {};
    state.supPity = Math.max(0, Number(state.supPity) || 0) + 1;
    var pity = state.supPity - 1;
    var grade = rollSupporterBannerGrade(pity, rng);

    /* ── SSS+ 아래 등급 → 일반 카드 ─────────────────────────────── */
    if (grade !== 'SSS+') {
      var card = rollBannerCard(grade, rng);
      if (card) {
        var ownedBefore = state.owned[card.id] || 0;
        state.owned[card.id] = ownedBefore + 1;
        /* 🌠 장비 뽑기 기록은 메인 픽업과 완전히 분리 (누적·등급 집계·내역 모두 sup* 필드 사용) */
        if (!Array.isArray(state.supHistory)) state.supHistory = [];
        state.supTotalPulls = (Number(state.supTotalPulls) || 0) + 1;
        if (!state.supGradeCounts || typeof state.supGradeCounts !== 'object') state.supGradeCounts = {};
        state.supGradeCounts[grade] = (Number(state.supGradeCounts[grade]) || 0) + 1;
        state.supHistory.push({ id: card.id, g: grade, f: false, cyc: 0, t: Date.now(), b: 'supporter', kind: 'card', i: state.supTotalPulls });
        if (state.supHistory.length > 300) state.supHistory = state.supHistory.slice(-300);
        state.updatedAt = Date.now();
        return {
          kind: 'card',
          card: card,
          cardId: card.id,
          name: card.name,
          grade: grade,
          banner: 'supporter',
          isNew: ownedBefore === 0,
          cycle: 0,
          t: Date.now()
        };
      }
      /* 카드 풀이 비었으면 장비로 대체 */
      grade = 'SSS+';
    }

    /* ── SSS+ → 장비 ─────────────────────────────────────── */
    var avail = supporterGrades();
    var top = avail.length ? avail[avail.length - 1] : 'SSS+';
    var pool = supportersOfGrade(top);
    if (!pool.length) { pool = supporterPool().slice(); top = pool[0].grade; }

    /* 🎯 픽업 대상
     *  · mode === 'rerun' (장비 복각 배너) → 유저가 고른 복각 장비
     *  · 그 외(장비 픽업 배너) → 현재 장비 픽업(관리자 지정)
     *  ⚠️ 복각 선택값(state.suppRerunPick)은 장비 복각 배너에서만 씁니다.
     *     장비 픽업 배너에 복각 선택값이 새어 들어가 엉뚱한 장비가 나오던 버그 수정. */
    var rerunMode = (mode === 'rerun');
    var pickup = null;
    if (rerunMode) {
      var rerunList = supporterRerun();
      if (rerunList.length) {
        for (var ri = 0; ri < rerunList.length; ri++) {
          if (rerunList[ri].id === state.suppRerunPick) { pickup = rerunList[ri]; break; }
        }
        if (!pickup) pickup = rerunList[0];
      }
    }
    if (!pickup) pickup = supporterPickup();
    var sup = null, featured = false, guaranteedUsed = false;
    /* 픽뚫(상시) 풀 — 관리자가 픽뚫 풀 제외(offBanner OFF)한 장비는 제외 */
    var offPool = pool.filter(function (s) { return s.offBanner !== false; });
    var tops = supportersOfGrade(top);
    if (pickup && pickup.grade === top && tops.length > 1) {
      if (state.supGuaranteed) {
        /* ✦ 확천 — 픽뚫 뒤 다음 SSS+ 는 100% 현재 픽업(또는 선택한 복각) 장비 */
        sup = pickup; featured = true; guaranteedUsed = true; state.supGuaranteed = false;
      } else if (rng() < (CFG.suppFiftyFifty == null ? 0.75 : CFG.suppFiftyFifty)) {
        sup = pickup; featured = true; state.supGuaranteed = false;
      } else {
        /* 픽뚫 — 픽뚫 풀에 포함된(offBanner ON) 장비 중에서만 (74뽑 소프트피티 구간에서도 25% 그대로) */
        var others = tops.filter(function (s) { return s.id !== pickup.id && s.offBanner !== false; });
        if (!others.length) {
          sup = pickup; featured = true; state.supGuaranteed = false;
        } else {
          sup = pickFrom(others, rng) || pickup;
          featured = false; state.supGuaranteed = true;
        }
      }
    } else if (pickup && pickup.grade === top) {
      guaranteedUsed = !!state.supGuaranteed;
      sup = pickup; featured = true; state.supGuaranteed = false;
    } else {
      sup = pickFrom(offPool.length ? offPool : tops, rng);
      if (state.supGuaranteed) { guaranteedUsed = true; state.supGuaranteed = false; }
    }
    if (!sup) sup = pickup || tops[0] || supporterPool()[0] || SUPPORTERS[0];

    var cycle = state.supPity;
    state.supPity = 0;                                   // SSS+ 획득 → 장비 천장 리셋
    var prev = state.supporterInv[sup.id] || 0;
    state.supporterInv[sup.id] = prev + 1;
    state.supTotalPulls = (Number(state.supTotalPulls) || 0) + 1;
    if (!state.supGradeCounts || typeof state.supGradeCounts !== 'object') state.supGradeCounts = {};
    state.supGradeCounts[sup.grade] = (Number(state.supGradeCounts[sup.grade]) || 0) + 1;
    if (!Array.isArray(state.supHistory)) state.supHistory = [];
    state.supHistory.push({ id: sup.id, g: sup.grade, f: !!featured, cyc: cycle, t: Date.now(), b: 'supporter', kind: 'partner', name: sup.name, i: state.supTotalPulls });
    if (state.supHistory.length > 200) state.supHistory = state.supHistory.slice(-200);
    state.updatedAt = Date.now();
    return {
      kind: 'supporter',
      supporter: sup,
      supporterId: sup.id,
      name: sup.name,
      grade: sup.grade,
      featured: !!featured,
      guaranteed: !!guaranteedUsed,
      banner: 'supporter',
      isTop: true,
      cycle: cycle,
      isNew: prev === 0,
      t: Date.now()
    };
  }

  /** 🌠 장비 n회 뽑기 — 🌠 장비(광휘) 티켓 사용 (1회 1장 · 10회 10장)
   *  · mode: 'pickup' (장비 픽업 · 기본) | 'rerun' (장비 복각) */
  function pullSupporters(state, n, rng, mode) {
    rng = rng || Math.random;
    var results = [];
    if (!SUPPORTERS.length) return { error: 'SUPPORTER_LOCKED', results: results };
    var cost = (n >= 10) ? CFG.costTen : CFG.costSingle;
    var bal = Number(state.suppTickets) || 0;
    if (bal < cost) return { error: 'NO_TICKET', results: results };
    state.suppTickets = bal - cost;
    for (var i = 0; i < n; i++) {
      var r = pullSupporterOnce(state, rng, mode);
      if (r.error) break;
      results.push(r);
    }
    if (!results.length) { state.suppTickets = bal; return { error: 'NO_TICKET', results: results }; }
    /* 🛡️ 안전장치 — 장비 배너에서 SSS+ 가 카드로 나오는 일이 없도록 보정 */
    results.forEach(function (r, idx) {
      if (r && r.kind === 'card' && r.grade === 'SSS+') {
        var fix = pullSupporterOnce(state, rng, mode);
        if (fix && fix.kind === 'supporter') results[idx] = fix;
      }
    });
    return { results: results, cost: cost };
  }

  /** 🌠 카드에 장착된 장비 */
  function equippedSupporter(state, cardId) {
    var eq = (state && state.equippedSupporters) || {};
    var id = cardId ? eq[cardId] : null;
    return id ? supporterById(id) : null;
  }
  /** 🌠 장착 보너스 스탯 — 전용 대상 카드가 일치하면 ×1.25 */
  function supporterBonus(sup, cardId) {
    if (!sup) return null;
    var match = !!(sup.targetCardId && cardId && sup.targetCardId === cardId);
    var m = match ? SUPPORTER_MATCH_MUL : 1;
    return {
      hp: Math.round(sup.bonus.hp * m),
      atk: Math.round(sup.bonus.atk * m),
      def: Math.round(sup.bonus.def * m),
      match: match
    };
  }
  function equippedBonus(state, cardId) {
    return supporterBonus(equippedSupporter(state, cardId), cardId);
  }
  /* 🎤 WE ARE THE Aespa — '산타 카리나' 전용 장비 (이름 기준 매칭 · áspa/æspa 표기 모두 허용) */
  var AESPA_RE = /we\s*are\s*the\s*(?:a|æ)e?spa|aespa|æspa/i;
  var SANTA_RE = /산타\s*카리나/;
  function isAespaPartner(sup) {
    if (!sup) return false;
    var t = String(sup.name || '') + ' ' + String(sup.id || '') + ' ' + String(sup.sub || '') + ' ' + String(sup.effect || '');
    return AESPA_RE.test(t);
  }
  function isSantaKarinaCard(card) {
    if (!card) return false;
    return SANTA_RE.test(String(card.name || '') + ' ' + String(card.title || ''));
  }
  /** 이 장비가 전용으로 묶인 카드 id (없으면 '' = 전체 카드 공용) */
  function exclusiveCardIdOf(sup) {
    if (!sup) return '';
    if (sup.exclusiveCardId) return sup.exclusiveCardId;
    if (sup.targetCardId) return sup.targetCardId;
    if (isAespaPartner(sup)) {
      var ids = Object.keys(BY_ID);
      for (var i = 0; i < ids.length; i++) { if (isSantaKarinaCard(BY_ID[ids[i]])) return ids[i]; }
      return '__santa_karina__';
    }
    return '';
  }
  function isExclusiveSupporter(sup) { return !!exclusiveCardIdOf(sup); }
  /** 이 장비가 요구하는 카드 안내 문구 (없으면 '전체 카드') */
  function supporterRequireLabel(sup) {
    if (!sup) return '전체 카드';
    if (sup.exclusiveLabel) return sup.exclusiveLabel;
    if (isAespaPartner(sup)) return '산타 카리나 전용';
    var cid = sup.exclusiveCardId || sup.targetCardId;
    if (cid) {
      var c = BY_ID[cid];
      return (c ? c.name : '전용 카드') + ' 전용';
    }
    return '전체 카드';
  }
  /** 이 장비를 이 카드에 장착할 수 있는가 (전용 대상 카드 · exclusiveCardId · Aespa 전용 제한) */
  function canEquipSupporter(sup, cardId) {
    if (!sup || !cardId) return false;
    if (sup.exclusiveCardId && sup.exclusiveCardId !== cardId) return false;
    if (sup.targetCardId && sup.targetCardId !== cardId) return false;
    if (isAespaPartner(sup)) return isSantaKarinaCard(BY_ID[cardId]);
    return true;
  }
  /** 🌠 장착 등급 제한 — S · SS · SSS · SSS+ 카드에만 장착할 수 있습니다 */
  var SUPPORTER_EQUIP_MIN = 'S';
  function canEquipSupporterOn(card) {
    if (!card) return false;
    return gradeRank(card.grade) >= gradeRank(SUPPORTER_EQUIP_MIN);   // 🌟 별 등급 카드도 장착 가능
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
    setOverrideLookup: setOverrideLookup,
    offBannerFor: offBannerFor,
    pickupCard: pickupCard,
    pickupList: pickupList,
    setPickupList: setPickupList,
    setPickupTarget: setPickupTarget,
    rerunCard: rerunCard,
    rerunList: rerunList,
    gachaCount: gachaCount,
    gradeList: gradeList,
    pullable: pullable,
    setRerunList: setRerunList,
    setRerunTarget: setRerunTarget,
    setRerun: setRerun,
    offBannerList: offBannerList,
    setOffBannerIds: setOffBannerIds,
    offBannerIds: function () { return OFFBANNER_IDS ? OFFBANNER_IDS.slice() : null; },
    stdHardPity: stdHardPity,
    beginnerDealOn: beginnerDealOn,
    pullCost: pullCost,
    ticketBalance: ticketBalance,
    sssPlusRate: sssPlusRate,
    rateTable: rateTable,
    rollGrade: rollGrade,
    fallbackGrade: fallbackGrade,
    pullOnce: pullOnce,
    pullMany: pullMany,
    /* 🌠 전용 장비 */
    setSupporters: setSupporters,
    setSpecialPartners: setSpecialPartners,
    specialPartners: specialPartners,
    supporters: supporters,
    supportersPublic: supportersPublic,
    supportersAll: supportersAll,
    supporterById: supporterById,
    supportersOpen: supportersOpen,
    supporterPickup: supporterPickup,
    setSupporterPickup: setSupporterPickup,
    supporterPool: supporterPool,
    supporterRerun: supporterRerun,
    setSupporterRerun: setSupporterRerun,
    setSupporterRerunPick: setSupporterRerunPick,
    supporterGrades: supporterGrades,
    supportersOfGrade: supportersOfGrade,
    rollSupporterGrade: rollSupporterBannerGrade,
    rollSupporterBannerGrade: rollSupporterBannerGrade,
    pullSupporterOnce: pullSupporterOnce,
    pullSupporters: pullSupporters,
    equippedSupporter: equippedSupporter,
    supporterBonus: supporterBonus,
    equippedBonus: equippedBonus,
    canEquipSupporter: canEquipSupporter,
    canEquipSupporterOn: canEquipSupporterOn,
    exclusiveCardIdOf: exclusiveCardIdOf,
    isExclusiveSupporter: isExclusiveSupporter,
    isAespaPartner: isAespaPartner, isSantaKarinaCard: isSantaKarinaCard, supporterRequireLabel: supporterRequireLabel,
    SUPPORTER_EQUIP_MIN: SUPPORTER_EQUIP_MIN,
    SUPPORTER_MATCH_MUL: SUPPORTER_MATCH_MUL,
    SUPPORTER_GRADE_MIN: SUPPORTER_GRADE_MIN,
    staminaTick: staminaTick,
    staminaGain: staminaGain,
    staminaSpend: staminaSpend,
    staminaNextMs: staminaNextMs,
    freeCharge: freeCharge,
    exchange: exchange,
    computeStats: computeStats,
    ownedTotal: ownedTotal,
    autoBestCard: autoBestCard,
    representativeCard: representativeCard,
    gradeRank: gradeRank,
    cardsByGrade: function (g) { return BY_GRADE[g] || []; }
  };
})(typeof window !== 'undefined' ? window : globalThis);
