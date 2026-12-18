/* =============================================================================
 *  js/special.js  ·  🌟 Special Warp & Special Equipment 엔진 (★★★★★ 만 스페셜)
 * -----------------------------------------------------------------------------
 *  · 일반 뽑기와 완전히 분리된 전용 배너 · 전용 티켓(스페셜 티켓) · 전용 스택.
 *  · 장비 뽑기와 같은 구조 — 최고 등급인 ★★★★★ 만 스페셜 캐릭터(또는 스페셜
 *    장비) 풀에서 나오고, 그 아래 등급은 일반 카드 풀이 일반 뽑기와 같은 비율로
 *    그대로 나옵니다 — SSS+ 카드도 픽뚫로 등장합니다 (게임에 있는 모든 SSS+ 카드).
 *  · 천장: 1~179뽑 ★5 0.005% → 180뽑째부터 1뽑마다 +4.76%p (소프트 피티)
 *          → 200뽑째 100% 확정 (하드 천장 · 199뽑 95.2%).
 *  · ★5 등장 시 매번 50% 픽업 / 50% 픽뚫(offPool) — 픽뚫 뒤에도 확천 없이 다음 ★5도 항상 50:50.
 *  · Special Warp = 스페셜 캐릭터(/gacha/specialCharacters) → 보유 카드(state.owned)로 지급
 *    → 도감 · 강화 · 레벨업 · 파티 · 배틀 · 자랑 피드에 그대로 연결됩니다.
 *  · Special Equipment = /gacha/specialPartners → state.specialPartnerInv 로 보유
 *    → 광추(장비)처럼 카드에 장착해 HP · 공격력 · 방어력 보너스를 줍니다.
 *  · 관리자가 1개 이상 추가하면 그 즉시 배너 활성화 (0개면 잠금/준비 중).
 * ========================================================================== */
(function (global) {
  'use strict';

  var CFG = {
    baseRate5: 0.005,     // ★5 기본 확률 (%) — 극극극악: 0.05% → 0.005% (180뽑 전에는 사실상 아무도 못 봄)
    softStart: 180,       // 180뽑째부터 확률 UP 시작
    softStepPct: 4.76166, // 소프트 피티 1뽑당 상승폭 (%p) — 180뽑 4.77% · 199뽑 95.2% · 200뽑 100% 확정
    hardPity: 200,        // 200뽑 확정 (하드 천장)
    fiftyFifty: 0.5,      // ★5 등장 시 픽업 확률
    costSingle: 1,        // 1회 뽑기 스페셜 티켓
    costTen: 10           // 10회 뽑기 스페셜 티켓
  };

  /* ★5 아래 등급은 일반 카드 풀 — data/pool.js 의 RATES(SSS+ 포함)를 그대로 씁니다 */
  var NORMAL_FALLBACK = { 'SSS+': 0.01, 'SSS': 0.4, 'SS': 0.9, 'S': 2.0, 'A': 10.4, 'B': 0, 'C': 24.0, 'D': 30.0, 'E': 32.29 };
  var NORMAL_CACHE = null;

  /** 일반 등급 확률표 (높은 등급 → 낮은 등급) — ★5 제외 · SSS+ 포함(픽뚫) */
  function normalWeights() {
    if (NORMAL_CACHE) return NORMAL_CACHE;
    var rateMap = {};
    if (Array.isArray(global.RATES)) {
      global.RATES.forEach(function (r) { if (r && r.grade) rateMap[r.grade] = Number(r.rate) || 0; });
    }
    var order = Array.isArray(global.GRADE_ORDER)
      ? global.GRADE_ORDER.slice().reverse()
      : ['SSS+', 'SSS', 'SS', 'S', 'A', 'B', 'C', 'D', 'E'];
    var out = [];
    order.forEach(function (g) {
      var rate = rateMap.hasOwnProperty(g) ? rateMap[g] : (NORMAL_FALLBACK[g] || 0);
      if (rate > 0) out.push({ grade: g, rate: rate });
    });
    if (!out.length) {
      ['SSS', 'SS', 'S', 'A', 'C', 'D', 'E'].forEach(function (g) {
        if (NORMAL_FALLBACK[g] > 0) out.push({ grade: g, rate: NORMAL_FALLBACK[g] });
      });
    }
    NORMAL_CACHE = out;
    return out;
  }

  function isPullable(c) { return !!(c && !c.deleted && c.inGacha !== false); }
  function normalCardsOf(grade) {
    var E = global.GachaEngine;
    if (!E || typeof E.cardsByGrade !== 'function') return [];
    return (E.cardsByGrade(grade) || []).filter(isPullable);
  }
  /** 일반 카드 풀에서 해당 등급 뽑기 — 카드가 없으면 가까운 활성 등급 → 전체 일반 풀 순서로 대체
   *  · ★5 스페셜 카드는 절대로 이 대체에 쓰지 않습니다 (예전 '산타 카리나 10장' 버그 방지) */
  function pickNormal(grade, rng) {
    var list = normalCardsOf(grade);
    if (list.length) return rngPick(list, rng);
    var w = normalWeights();
    var idx = -1;
    for (var i = 0; i < w.length; i++) { if (w[i].grade === grade) { idx = i; break; } }
    /* 가까운 등급부터 (한 단계 위 → 한 단계 아래 → …) */
    for (var d = 1; d < w.length; d++) {
      var up = idx - d, dn = idx + d;
      if (up >= 0) { list = normalCardsOf(w[up].grade); if (list.length) return rngPick(list, rng); }
      if (dn >= 0 && dn < w.length) { list = normalCardsOf(w[dn].grade); if (list.length) return rngPick(list, rng); }
    }
    /* 마지막 안전망 — 원본 카드 풀에서 일반 등급(SSS+ · 별 등급 제외) 아무거나 */
    var pool = Array.isArray(global.CARD_POOL) ? global.CARD_POOL : [];
    list = pool.filter(function (c) {
      return isPullable(c) && c.grade && c.grade !== 'SSS+' && !/^★/.test(String(c.grade));
    });
    return list.length ? rngPick(list, rng) : null;
  }

  /** 🎲 SSS+ 픽뚫 풀 — 게임에 있는 모든 SSS+ 등급 카드(일반 · 한정 · 상시/픽뚫 · 영상 · 융합 …)
   *  · 스페셜 뽑기에서 ★5가 나오지 않았을 때, 이 풀에서도 SSS+ 카드가 픽뚫로 등장합니다.
   *  · 특정 픽업 카드를 빼지 않고 SSS+ 전원을 넣습니다 (관리자가 뽑기 OFF 한 카드만 제외). */
  function sssPlusPool() {
    var E = global.GachaEngine;
    if (!E || typeof E.cardsByGrade !== 'function') return [];
    return (E.cardsByGrade('SSS+') || []).filter(isPullable);
  }
  /** 🪙 v188 — ★5 픽뚫(50:50) 보조 풀: 상시(픽뚫) SSS+ 풀 우선, 비어 있으면 전체 SSS+ 풀
   *  · ★5 스페셜 캐릭터가 픽업 1명뿐이라 ★5 픽뚫 풀이 비어도, 50% 픽뚫은 SSS+ 카드로 실제 등장합니다. */
  function sssPlusOffPool() {
    var E = global.GachaEngine, list = [];
    try { if (E && typeof E.offBannerList === 'function') list = (E.offBannerList() || []).filter(isPullable); } catch (e) { list = []; }
    if (!list.length) list = sssPlusPool();
    return list;
  }

  /* ── 별 등급 메타 — GRADE_META 에 그대로 합쳐서 카드 컴포넌트가 인식합니다 ── */
  var STAR_META = {
    '★5': { grade: '★5', stars: 5, color: '#ffd166', color2: '#ff6fb5', glow: 'rgba(255, 209, 102, .95)', holo: true, label: '별의 정점' },
    '★4': { grade: '★4', stars: 4, color: '#ffa93d', color2: '#b5600a', glow: 'rgba(255, 169, 61, .8)', holo: true, label: '찬란한 별' },
    '★3': { grade: '★3', stars: 3, color: '#c061ff', color2: '#6d21b0', glow: 'rgba(192, 97, 255, .7)', holo: true, label: '빛나는 별' },
    '★2': { grade: '★2', stars: 2, color: '#4b9cff', color2: '#2350b8', glow: 'rgba(75, 156, 255, .6)', holo: false, label: '작은 별' },
    '★1': { grade: '★1', stars: 1, color: '#8a94a6', color2: '#4d5668', glow: 'rgba(138, 148, 166, .45)', holo: false, label: '티끌 별' }
  };
  if (global.GRADE_META) {
    Object.keys(STAR_META).forEach(function (g) { global.GRADE_META[g] = STAR_META[g]; });
  }

  function clampStar(n) {
    var v = Math.round(Number(n) || 0);
    if (v < 1) v = 1;
    if (v > 5) v = 5;
    return v;
  }
  function starGrade(n) { return '★' + clampStar(n); }
  function starOf(g) {
    var m = /^★([1-5])$/.exec(String(g == null ? '' : g));
    return m ? Number(m[1]) : 0;
  }
  function num(v, max) {
    var n = Math.round(Number(v) || 0);
    if (!isFinite(n) || n < 0) n = 0;
    return Math.min(max || 99999, n);
  }
  function txt(v, len) {
    return typeof v === 'string' ? v.trim().slice(0, len || 60) : '';
  }
  function rngPick(list, rng) {
    if (!list || !list.length) return null;
    var i = Math.floor((rng || Math.random)() * list.length) % list.length;
    return list[i];
  }

  /* ── 레지스트리 ─────────────────────────────────────────────────────── */
  var CHARS = [];          // 스페셜 캐릭터 (카드 객체 포함)
  var CHAR_BY_ID = {};
  var CHAR_PICKUP_ID = null;

  var PARTNERS = [];       // Special Equipment (광추 형태)
  var PARTNER_BY_ID = {};
  var PARTNER_PICKUP_ID = null;

  var POS_KEYS = { dealer: 1, sub: 1, support: 1, healer: 1 };

  /** 관리자 레코드 → 뽑기/도감/배틀이 함께 쓰는 카드 객체 */
  function toCharacterCard(id, rec) {
    var star = clampStar(rec.stars);
    var stats = (rec.stats && typeof rec.stats === 'object') ? {
      hp: num(rec.stats.hp), atk: num(rec.stats.atk), def: num(rec.stats.def)
    } : null;
    if (stats && (!stats.hp || !stats.atk || !stats.def)) stats = null;
    return {
      id: id,
      name: txt(rec.name, 30) || id,
      title: txt(rec.title, 60),
      desc: txt(rec.desc, 240),
      grade: starGrade(star),
      stars: star,
      special: true,
      specialCharacter: true,
      img: typeof rec.img === 'string' ? rec.img : '',
      mediaType: rec.mediaType === 'video' ? 'video' : 'image',
      fit: rec.fit === 'contain' ? 'contain' : null,
      position: POS_KEYS[rec.position] ? rec.position : null,
      element: (typeof rec.element === 'string' && rec.element) ? rec.element : null,
      stats: stats,
      skillName: txt(rec.skillName, 24),
      skillType: txt(rec.skillType, 16),
      inGacha: rec.inGacha !== false,
      offBanner: rec.offBanner !== false,
      featured: false,
      ts: Number(rec.ts) || 0
    };
  }

  function toPartner(id, rec) {
    var star = clampStar(rec.stars);
    var b = (rec.bonus && typeof rec.bonus === 'object') ? rec.bonus : {};
    return {
      id: id,
      name: txt(rec.name, 30) || id,
      sub: txt(rec.sub, 60),
      desc: txt(rec.desc, 240),
      img: typeof rec.img === 'string' ? rec.img : '',
      grade: starGrade(star),
      stars: star,
      special: true,
      specialPartner: true,
      bonus: { hp: num(b.hp), atk: num(b.atk), def: num(b.def) },
      effect: txt(rec.effect, 240),
      targetCardId: typeof rec.targetCardId === 'string' ? rec.targetCardId.trim() : '',
      inGacha: rec.inGacha !== false,
      offBanner: rec.offBanner !== false,
      ts: Number(rec.ts) || 0
    };
  }

  /** /gacha/specialCharacters 응답 → 레지스트리 재구축 */
  function setCharacters(map) {
    var list = [];
    if (map && typeof map === 'object' && !Array.isArray(map)) {
      Object.keys(map).forEach(function (id) {
        var rec = map[id];
        if (!rec || typeof rec !== 'object' || Array.isArray(rec)) return;
        if (!txt(rec.name)) return;
        list.push(toCharacterCard(id, rec));
      });
    }
    list.sort(function (a, b) {
      return (b.stars - a.stars) || ((a.ts || 0) - (b.ts || 0)) || a.name.localeCompare(b.name);
    });
    CHARS = list;
    CHAR_BY_ID = {};
    list.forEach(function (c) { CHAR_BY_ID[c.id] = c; });
    if (CHAR_PICKUP_ID && !CHAR_BY_ID[CHAR_PICKUP_ID]) CHAR_PICKUP_ID = null;
    markFeatures();
    return CHARS;
  }

  function setPartners(map) {
    var list = [];
    if (map && typeof map === 'object' && !Array.isArray(map)) {
      Object.keys(map).forEach(function (id) {
        var rec = map[id];
        if (!rec || typeof rec !== 'object' || Array.isArray(rec)) return;
        if (!txt(rec.name)) return;
        list.push(toPartner(id, rec));
      });
    }
    list.sort(function (a, b) {
      return (b.stars - a.stars) || ((a.ts || 0) - (b.ts || 0)) || a.name.localeCompare(b.name);
    });
    PARTNERS = list;
    PARTNER_BY_ID = {};
    list.forEach(function (p) { PARTNER_BY_ID[p.id] = p; });
    if (PARTNER_PICKUP_ID && !PARTNER_BY_ID[PARTNER_PICKUP_ID]) PARTNER_PICKUP_ID = null;
    markFeatures();
    return PARTNERS;
  }

  function markFeatures() {
    var pc = charPickup();
    CHARS.forEach(function (c) { c.featured = !!(pc && c.id === pc.id); });
    var pp = partnerPickup();
    PARTNERS.forEach(function (p) { p.featured = !!(pp && p.id === pp.id); });
  }

  function characters() { return CHARS; }
  function charById(id) { return (id && CHAR_BY_ID[id]) ? CHAR_BY_ID[id] : null; }
  function partners() { return PARTNERS; }
  function partnerById(id) { return (id && PARTNER_BY_ID[id]) ? PARTNER_BY_ID[id] : null; }

  function charPool() { return CHARS.filter(function (c) { return c.inGacha !== false; }); }
  function partnerPool() { return PARTNERS.filter(function (p) { return p.inGacha !== false; }); }
  /** 뽑기 대상 풀 — 등록된 ★5 가 있으면 ★5 만 (그 아래 별은 도감·보관함 표시용) */
  function charDropPool() {
    var p = charPool();
    var five = p.filter(function (c) { return c.stars === 5; });
    return five.length ? five : p;
  }
  function partnerDropPool() {
    var p = partnerPool();
    var five = p.filter(function (x) { return x.stars === 5; });
    return five.length ? five : p;
  }
  function charactersOpen() { return CHARS.length > 0; }
  function partnersOpen() { return PARTNERS.length > 0; }

  var EMPTY_CHAR = { id: '__empty_char__', name: '스페셜 캐릭터', title: '관리자가 추가하면 열립니다', grade: '★5', stars: 5, special: true, stats: { hp: 1200, atk: 260, def: 120 } };

  /** 현재 픽업 스페셜 캐릭터 — 관리자 지정 → 없으면 가장 높은 별 중 첫 번째 */
  function charPickup() {
    var c = charById(CHAR_PICKUP_ID);
    if (c && c.inGacha !== false) return c;
    var pool = charPool();
    for (var i = 0; i < pool.length; i++) { if (pool[i].stars === 5) return pool[i]; }
    return pool[0] || null;
  }
  function setCharPickup(id) {
    CHAR_PICKUP_ID = (typeof id === 'string' && CHAR_BY_ID[id]) ? id : null;
    markFeatures();
    return CHAR_PICKUP_ID;
  }
  function partnerPickup() {
    var p = partnerById(PARTNER_PICKUP_ID);
    if (p && p.inGacha !== false) return p;
    var pool = partnerPool();
    for (var i = 0; i < pool.length; i++) { if (pool[i].stars === 5) return pool[i]; }
    return pool[0] || null;
  }
  function setPartnerPickup(id) {
    PARTNER_PICKUP_ID = (typeof id === 'string' && PARTNER_BY_ID[id]) ? id : null;
    markFeatures();
    return PARTNER_PICKUP_ID;
  }

  /** ★5 픽뚫(off) 풀 — 관리자가 픽뚫 제외(OFF)하지 않은 ★5 중 현재 픽업 제외 */
  function charOffList() {
    var pc = charPickup();
    return charPool().filter(function (c) {
      return c.stars === 5 && c.offBanner !== false && (!pc || c.id !== pc.id);
    });
  }
  function partnerOffList() {
    var pp = partnerPickup();
    return partnerPool().filter(function (p) {
      return p.stars === 5 && p.offBanner !== false && (!pp || p.id !== pp.id);
    });
  }

  /* ── 확률 ─────────────────────────────────────────────────────────────── */

  /** 이번 뽑기 직전까지 쌓인 스택(pity)에서 ★5 등장 확률(%) */
  function rate5(pity) {
    var n = Math.max(0, Math.floor(Number(pity) || 0)) + 1;   // 이번이 몇 뽑째인지
    if (n >= CFG.hardPity) return 100;
    if (n < CFG.softStart) return CFG.baseRate5;
    var p = CFG.baseRate5 + (n - CFG.softStart + 1) * CFG.softStepPct;
    return Math.max(CFG.baseRate5, Math.min(100, p));
  }

  /** 소프트 피티 구간 전체 표 — 확률표/검증용 */
  function rateCurve() {
    var out = [];
    for (var n = 1; n <= CFG.hardPity; n++) out.push({ pull: n, p5: rate5(n - 1) });
    return out;
  }

  /** 이번 뽑기의 등급 추첨 — '★5'(스페셜 풀) 또는 일반 등급('SSS'~'E') 문자열 */
  function rollGrade(pity, rng) {
    rng = rng || Math.random;
    var p5 = rate5(pity);
    var r = rng() * 100;
    if (r < p5) return '★5';
    var rest = 100 - p5;
    if (rest <= 0) return '★5';
    var w = normalWeights();
    var totalW = 0;
    for (var i = 0; i < w.length; i++) totalW += w[i].rate;
    var u = (r - p5) / rest * totalW;
    var acc = 0;
    for (var j = 0; j < w.length; j++) {
      acc += w[j].rate;
      if (u < acc) return w[j].grade;
    }
    return w.length ? w[w.length - 1].grade : '★5';
  }
  /** (하위 호환) 예전 별 등급 추첨 — ★5 만 숫자 5, 그 아래는 일반 등급 문자열 */
  function rollStar(pity, rng) {
    var g = rollGrade(pity, rng);
    return g === '★5' ? 5 : g;
  }

  function hardOf() { return CFG.hardPity; }
  function ticketBalance(state) { return Math.max(0, Math.floor(Number(state && state.specialTickets) || 0)); }

  function stateKeys(kind) {
    return kind === 'partner'
      ? { pity: 'spPartnerPity', guar: 'spPartnerGuaranteed', total: 'spPartnerTotalPulls', counts: 'spPartnerStarCounts', hist: 'spPartnerHistory', inv: 'specialPartnerInv' }
      : { pity: 'specialPity', guar: 'specialGuaranteed', total: 'specialTotalPulls', counts: 'specialStarCounts', hist: 'specialHistory', inv: null };
  }

  function ensureState(state, kind) {
    var k = stateKeys(kind);
    if (typeof state[k.pity] !== 'number' || !isFinite(state[k.pity]) || state[k.pity] < 0) state[k.pity] = 0;
    if (typeof state[k.guar] !== 'boolean') state[k.guar] = !!state[k.guar];
    if (typeof state[k.total] !== 'number' || !isFinite(state[k.total]) || state[k.total] < 0) state[k.total] = 0;
    if (!state[k.counts] || typeof state[k.counts] !== 'object' || Array.isArray(state[k.counts])) state[k.counts] = {};
    for (var n = 1; n <= 5; n++) {
      if (typeof state[k.counts][n] !== 'number') state[k.counts][n] = 0;
    }
    if (!Array.isArray(state[k.hist])) state[k.hist] = [];
    if (k.inv && (!state[k.inv] || typeof state[k.inv] !== 'object' || Array.isArray(state[k.inv]))) state[k.inv] = {};
    return state;
  }

  /* ── 뽑기 1회 ───────────────────────────────────────────────────────── */
  function pullOnce(state, rng, kind, prepaid) {
    rng = rng || Math.random;
    var isPartner = kind === 'partner';
    var pool = isPartner ? partnerDropPool() : charDropPool();
    if (!pool.length) return { error: isPartner ? 'SPECIAL_PARTNER_LOCKED' : 'SPECIAL_LOCKED' };
    if (!state) return { error: 'NO_TICKET' };
    ensureState(state, kind);
    var k = stateKeys(kind);
    if (!prepaid) {
      if (ticketBalance(state) < CFG.costSingle) return { error: 'NO_TICKET' };
      state.specialTickets -= CFG.costSingle;
    }

    state[k.pity] += 1;
    var pityBefore = state[k.pity] - 1;
    var forced = (pityBefore + 1) >= CFG.hardPity;
    var grade = forced ? '★5' : rollGrade(pityBefore, rng);

    var target = null;
    var featured = false;
    var guaranteedUsed = false;
    var star = 0;

    /* ★5 — 스페셜 풀에서 픽업/픽뚫 추첨
     * ⭐ Special Warp · Special Equipment 는 픽뚫 뒤 확천이 없습니다.
     *    매 ★5 가 나올 때마다 항상 50:50 (픽업 50% / 픽뚫 50%) — 예전에 저장된 guaranteed 값도 무시하고 지웁니다. */
    function drawFive() {
      var pickup = isPartner ? partnerPickup() : charPickup();
      var offList = isPartner ? partnerOffList() : charOffList();
      state[k.guar] = false;
      guaranteedUsed = false;
      state[k.pity] = 0;
      /* ★5 50:50 — rng() < 0.5 → 픽업 · rng() >= 0.5 → 픽뚫 */
      if (rng() >= CFG.fiftyFifty) {
        if (offList.length) {                       // ★5 픽뚫 풀이 있으면 그 ★5 중에서
          star = 5;
          target = rngPick(offList, rng);
          featured = false;
          return;
        }
        /* 🪙 v188 픽뚫 버그 수정: 등록된 ★5가 픽업 1명뿐이라 픽뚫 풀이 비어 있던 문제 →
         *  픽뚫 50%는 SSS+(상시/픽뚫 풀 우선) 카드로 실제 지급합니다. (100% 픽업만 나오던 문제 해결) */
        var fallbackOff = sssPlusOffPool();
        if (fallbackOff.length) {
          star = 0;                                 // ★5 아님 — SSS+ 카드
          target = rngPick(fallbackOff, rng);
          featured = false;
          offDrop = true;
          return;
        }
      }
      star = 5;
      target = pickup || rngPick(pool, rng);
      featured = !!pickup;
    }

    var offDrop = false;
    if (grade === '★5') {
      drawFive();
    } else if (grade === 'SSS+') {
      /* ✨ SSS+ 픽뚫 — 게임에 있는 모든 SSS+ 카드가 스페셜 뽑기에서도 나옵니다 */
      target = rngPick(sssPlusPool(), rng) || pickNormal(grade, rng);
      if (!target) return { error: 'NO_NORMAL_POOL' };   // ★5 스페셜로 대체하지 않음
      offDrop = true;
      featured = false;
    } else {
      /* ★5 아래 — 반드시 일반 카드 풀(SSS · SS · S · A · C · D · E)에서만 뽑습니다 */
      target = pickNormal(grade, rng);
      if (!target) return { error: 'NO_NORMAL_POOL' };   // ★5 스페셜로 대체하지 않음
    }
    if (!target) return { error: isPartner ? 'SPECIAL_PARTNER_LOCKED' : 'SPECIAL_LOCKED' };

    var gradeStr = star === 5 ? '★5' : (target.grade || grade);
    var cycle = star === 5 ? (pityBefore + 1) : 0;
    state[k.total] += 1;
    var cntKey = star === 5 ? 5 : gradeStr;
    state[k.counts][cntKey] = (Number(state[k.counts][cntKey]) || 0) + 1;

    var isNew = false;
    if (isPartner) {
      var inv = state[k.inv];
      var prev = Number(inv[target.id]) || 0;
      inv[target.id] = prev + 1;
      isNew = prev === 0;
    } else {
      var owned = state.owned || (state.owned = {});
      var prevC = Number(owned[target.id]) || 0;
      owned[target.id] = prevC + 1;
      isNew = prevC === 0;
      if (!state.gradeCounts) state.gradeCounts = {};
      state.gradeCounts[target.grade] = (Number(state.gradeCounts[target.grade]) || 0) + 1;
    }

    var entry = {
      i: state[k.total],
      id: target.id,
      name: target.name,
      g: gradeStr,
      st: star,
      f: !!featured,
      off: offDrop,
      gtd: !!guaranteedUsed,
      cyc: cycle,
      t: Date.now(),
      b: isPartner ? 'specialpartner' : 'special',
      kind: isPartner ? 'partner' : 'character',
      nw: isNew
    };
    state[k.hist].push(entry);
    if (state[k.hist].length > 300) state[k.hist] = state[k.hist].slice(-300);
    state.updatedAt = Date.now();

    var isPartnerFive = isPartner && star === 5;
    return {
      kind: isPartner ? 'partner' : 'character',
      banner: isPartner ? 'specialpartner' : 'special',
      card: isPartnerFive ? null : target,
      cardId: target.id,
      partner: isPartnerFive ? target : null,
      name: target.name,
      grade: entry.g,
      stars: star,
      featured: !!featured,
      offBanner: offDrop,
      guaranteed: !!guaranteedUsed,
      fromPity: !!forced,
      cycle: cycle,
      isNew: isNew,
      index: entry.i,
      t: entry.t
    };
    /* 장비 배너에서도 ★5 만 장비 — 그 아래 등급은 일반 카드로 지급 */

  }

  /** n회 뽑기 — 스페셜 티켓 1회 1장 · 10회 10장 · 200장 상한은 캐릭터만 적용 */
  function pullMany(state, n, rng, kind, opts) {
    rng = rng || Math.random;
    var count = (n >= 10) ? 10 : Math.max(1, Math.floor(n || 1));
    var isPartner = kind === 'partner';
    var results = [];
    if (!(isPartner ? partnersOpen() : charactersOpen())) {
      return { error: isPartner ? 'SPECIAL_PARTNER_LOCKED' : 'SPECIAL_LOCKED', results: results };
    }
    var cost = count >= 10 ? CFG.costTen : CFG.costSingle;
    var bal = ticketBalance(state);
    if (bal < cost) return { error: 'NO_TICKET', results: results };
    /* 📦 보유 카드 상한 — 스페셜 캐릭터도 카드로 지급되므로 같은 상한을 씁니다 (관리자 면제) */
    var ignoreCap = !!(opts && opts.ignoreCap);
    if (!isPartner && !ignoreCap) {
      var cap = (global.GAME_CONFIG && global.GAME_CONFIG.cardCap) || 200;
      var totalOwned = 0;
      Object.keys(state.owned || {}).forEach(function (id) { totalOwned += Math.max(0, Number(state.owned[id]) || 0); });
      if (totalOwned >= cap || totalOwned + count > cap) {
        return { error: 'CARD_CAP', results: results, total: totalOwned, cap: cap };
      }
    }
    state.specialTickets = bal - cost;
    for (var i = 0; i < count; i++) {
      var r = pullOnce(state, rng, kind, true);
      if (r.error) break;
      results.push(r);
    }
    if (!results.length) {
      state.specialTickets = bal;
      return { error: 'NO_TICKET', results: results };
    }
    return { results: results, cost: cost };
  }

  function historyOf(state, kind) {
    ensureState(state, kind);
    return state[stateKeys(kind).hist] || [];
  }
  function pityOf(state, kind) {
    ensureState(state, kind);
    return Math.max(0, Number(state[stateKeys(kind).pity]) || 0);
  }
  /** ⭐ 스페셜 배너는 확천이 없다 — 매 ★5 마다 항상 50:50 (저장된 guar 값이 있어도 무시) */
  function guaranteedOf(state, kind) {
    return false;
  }
  function totalsOf(state, kind) {
    ensureState(state, kind);
    return {
      total: Number(state[stateKeys(kind).total]) || 0,
      counts: state[stateKeys(kind).counts] || {},
      pity: pityOf(state, kind),
      rate: rate5(pityOf(state, kind)),
      guaranteed: guaranteedOf(state, kind)
    };
  }
  function invOf(state, id) {
    return Math.max(0, Math.floor(Number((state && state.specialPartnerInv || {})[id]) || 0));
  }
  /** 장비 레코드 → 결과 카드(광추 카드 형태로 그리기 위한 가짜 카드) */
  function partnerCard(p) {
    if (!p) return null;
    return {
      __supporter: true,
      id: p.id,
      name: p.name,
      title: p.sub || '',
      sub: p.sub || '',
      grade: p.grade,
      stars: p.stars,
      img: p.img || '',
      bonus: p.bonus || { hp: 0, atk: 0, def: 0 },
      effect: p.effect || '',
      targetCardId: p.targetCardId || '',
      special: true,
      specialPartner: true,
      skills: []
    };
  }

  global.SpecialEngine = {
    CONFIG: CFG,
    NORMAL_FALLBACK: NORMAL_FALLBACK,
    normalWeights: normalWeights,
    STAR_META: STAR_META,
    starGrade: starGrade,
    starOf: starOf,
    rate5: rate5,
    rateCurve: rateCurve,
    rollGrade: rollGrade,
    rollStar: rollStar,
    hardOf: hardOf,
    ticketBalance: ticketBalance,
    setCharacters: setCharacters,
    characters: characters,
    charById: charById,
    charPool: charPool,
    charDropPool: charDropPool,
    partnerDropPool: partnerDropPool,
    charactersOpen: charactersOpen,
    charPickup: charPickup,
    setCharPickup: setCharPickup,
    charOffList: charOffList,
    sssPlusPool: sssPlusPool,
    setPartners: setPartners,
    partners: partners,
    partnerById: partnerById,
    partnerPool: partnerPool,
    partnersOpen: partnersOpen,
    partnerPickup: partnerPickup,
    setPartnerPickup: setPartnerPickup,
    partnerOffList: partnerOffList,
    toCharacterCard: toCharacterCard,
    partnerCard: partnerCard,
    ensureState: ensureState,
    pullOnce: pullOnce,
    pullMany: pullMany,
    historyOf: historyOf,
    pityOf: pityOf,
    guaranteedOf: guaranteedOf,
    totalsOf: totalsOf,
    invOf: invOf,
    EMPTY_CHAR: EMPTY_CHAR
  };
})(typeof window !== 'undefined' ? window : globalThis);
