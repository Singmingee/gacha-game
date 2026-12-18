/* =============================================================================
 *  js/currencywar.js  ·  💰 성운 화폐전쟁 — 3차원 로그라이크 오토배틀
 * -----------------------------------------------------------------------------
 *  · 돈 벌기 모달의 세 번째 탭에서 열립니다 (모달은 is-battle 로 확대).
 *  · 파티 HP 100 으로 시작 → 1차원 9 · 2차원 7 · 3차원 7 노드를 지나며
 *    전투 · 보상(수정 캡슐) · 보급 · 조우 · 보스를 통과합니다.
 *  · 금화 경제: 노드 종료마다 기본 금화 + 이자(10골드당 +1, 최대 +5) + 연승 보너스
 *  · 상점 5칸(1~5코스트) · 리롤 2골드 · 잠금 · 경험치 구매 · 카드 판매
 *  · 같은 카드 3장 → ★2, ★2 3장 → ★3 자동 합체
 *  · 전방(4) · 후방(6) · 대기석(9) + 유대(시너지) 10종
 *  · 기본 장비 5종 → 고급 유물 15종 합성 · 장착
 *  · 📖 시너지·공략 가이드 — 유대 도감 · 장비 조합표 · 추천 공략 [공략 적용]
 *  · 첫 입장 1회 튜토리얼 (❓ 다시보기)
 *  · 결산: 진도에 따라 은하옥 + 성운 크레딧, 노드마다 성운 크레딧 적립
 *
 *  의존: window.GachaBattleBridge (js/app.js) · GachaEngine(data/pool.js)
 *        NebulaNewContent.elementOf (js/newcontent.js) · GachaParty.of (js/party.js)
 * ========================================================================== */
(function (global) {
  'use strict';

  /* ══════════════════════════════════════════════════════════════════════
   *  공용 유틸
   * ==================================================================== */
  function BR() { return global.GachaBattleBridge || null; }
  function ST() { var b = BR(); return b ? b.state : null; }
  function ico(n) {
    try { if (typeof global.ico === 'function') return global.ico(n); } catch (e) {}
    return '';
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmt(n) { try { return Number(n || 0).toLocaleString('ko-KR'); } catch (e) { return String(n || 0); } }
  function toast(m, k) { var b = BR(); if (b && b.toast) { try { b.toast(m, k); } catch (e) {} } }
  function ui(kind) { try { if (global.Sound && global.Sound.ui) global.Sound.ui(kind || 'tap'); } catch (e) {} }
  function sfx(name) {
    try {
      var S = global.Sound && global.Sound.battle;
      if (S && typeof S[name] === 'function') S[name]();
    } catch (e) {}
  }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function nowId() { return 'u' + Date.now().toString(36) + Math.floor(Math.random() * 900 + 100); }

  /* 시드 난수 — 같은 판은 같은 전투 결과 (검증 · 새로고침 일관성) */
  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  데이터 — 카드 · 등급 · 속성 · 포지션
   * ==================================================================== */
  var COST_OF = { 'E': 1, 'D': 1, 'C': 2, 'B': 2, 'A': 3, 'S': 4, 'SS': 4, 'SSS': 5, 'SSS+': 5 };
  var COST_TIER_RATE = {
    low: { 1: 46, 2: 28, 3: 16, 4: 8, 5: 2 },      // Lv.1~4
    mid: { 1: 34, 2: 28, 3: 22, 4: 12, 5: 4 },     // Lv.5~6
    high: { 1: 24, 2: 25, 3: 25, 4: 17, 5: 9 }     // Lv.7+
  };
  var STAR_MUL = { 1: 1, 2: 1.85, 3: 3.25 };
  var STAR_NAME = { 1: '★1', 2: '★2', 3: '★3' };
  var HP_MAX = 100;
  var BENCH_MAX = 9, BOARD_ROWS = 3, BOARD_COLS = 6;
  var BOARD_MAX = BOARD_ROWS * BOARD_COLS;
  var ROW_NAME = ['앞줄', '중간줄', '뒷줄'];
  var FRONT_MAX = BOARD_COLS, BACK_MAX = BOARD_COLS * (BOARD_ROWS - 1);
  var LEVEL_MAX = 10;
  var XP_COST = 4, XP_GAIN = 4;
  var REROLL_COST = 2;
  var NODE_HEAL = 5;
  var NODE_CREDITS = 40;

  var ELEMENT_ICON = { fire: 'fire', ice: 'snow', lightning: 'bolt', wind: 'swirl', quantum: 'orb', imaginary: 'sparkle', physical: 'impact' };
  var ELEMENT_FALLBACK = {
    fire: { key: 'fire', name: '작열', color: '#ff6b4a' },
    ice: { key: 'ice', name: '빙결', color: '#6ee0ff' },
    lightning: { key: 'lightning', name: '뇌전', color: '#b48cff' },
    wind: { key: 'wind', name: '질풍', color: '#6cf2a4' },
    quantum: { key: 'quantum', name: '균열', color: '#6c7dff' },
    imaginary: { key: 'imaginary', name: '성광', color: '#ffd35c' },
    physical: { key: 'physical', name: '강타', color: '#d9dee8' }
  };
  var ROLE_META = {
    dealer: { key: 'dealer', name: '딜러', icon: 'sword', color: '#ff9aa8' },
    sub: { key: 'sub', name: '섭딜', icon: 'target', color: '#ffcf6b' },
    support: { key: 'support', name: '서포터', icon: 'sparkle', color: '#8fd4ff' },
    healer: { key: 'healer', name: '힐러', icon: 'heal', color: '#7ff0b0' }
  };

  function engine() { return global.GachaEngine || null; }
  function CARD(id) {
    var e = engine();
    if (!e || !e.BY_ID) return null;
    return (e.BY_ID && e.BY_ID[id]) || null;
  }
  function allCards() {
    var e = engine();
    if (!e || !e.POOL) return [];
    return e.POOL.filter(function (c) { return c && !c.deleted; });
  }
  function elementOf(card) {
    try {
      if (global.NebulaNewContent && global.NebulaNewContent.elementOf) {
        var el = global.NebulaNewContent.elementOf(card);
        if (el && el.key) return { key: el.key, name: el.name, color: el.color, ico: el.ico || ELEMENT_ICON[el.key] };
      }
    } catch (e) {}
    var k = (card && card.element) || 'physical';
    var f = ELEMENT_FALLBACK[k] || ELEMENT_FALLBACK.physical;
    return { key: f.key, name: f.name, color: f.color, ico: ELEMENT_ICON[f.key] };
  }
  function roleOf(card) {
    try {
      if (global.GachaParty && global.GachaParty.of) {
        var k = global.GachaParty.of(card);
        if (ROLE_META[k]) return ROLE_META[k];
      }
    } catch (e) {}
    return ROLE_META.dealer;
  }
  /** 카드가 잘 어울리는 자리 — front / back / both */
  function zonePref(card) {
    var r = roleOf(card).key;
    if (r === 'dealer') return 'front';
    if (r === 'sub') return 'both';
    return 'back';
  }
  function zonePrefName(z) { return z === 'front' ? '전방' : (z === 'back' ? '후방' : '전후방'); }
  function costOf(card) { return COST_OF[card && card.grade] || 1; }
  function artOf(card) {
    if (!card) return '';
    var img = card.img || '';
    if (!img) {
      var e = engine();
      var p = (e && e.CARD_ART_BASE) ? e.CARD_ART_BASE : 'assets/cards/';
      img = p + card.id + '.jpg';
    }
    if (/\.(mp4|webm)$/i.test(img)) return '';
    return img;
  }
  function gradeColor(card) {
    try {
      var m = global.GRADE_META && global.GRADE_META[card.grade];
      if (m) return m.color;
    } catch (e) {}
    return '#9aa6c8';
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  데이터 — 유대(시너지) 10종
   * ==================================================================== */
  var SYN = [
    { id: 'fire', name: '작열의 맹세', ico: 'fire', color: '#ff6b4a', kind: 'elem', key: 'fire', tiers: [2, 4, 6],
      desc: '아군 전체 공격력이 오릅니다.', tiers_desc: ['공격력 +8%', '공격력 +16%', '공격력 +26%'] },
    { id: 'ice', name: '빙결의 수호', ico: 'snow', color: '#6ee0ff', kind: 'elem', key: 'ice', tiers: [2, 4, 6],
      desc: '아군 전체가 단단해지고 받는 피해가 줄어듭니다.', tiers_desc: ['최대 HP +10% · 받는 피해 -4%', '최대 HP +18% · 받는 피해 -8%', '최대 HP +28% · 받는 피해 -12%'] },
    { id: 'lightning', name: '뇌전의 격렬', ico: 'bolt', color: '#b48cff', kind: 'elem', key: 'lightning', tiers: [2, 4, 6],
      desc: '아군 전체 행동 속도가 빨라집니다.', tiers_desc: ['속도 +8%', '속도 +16%', '속도 +26%'] },
    { id: 'wind', name: '질풍의 질주', ico: 'swirl', color: '#6cf2a4', kind: 'elem', key: 'wind', tiers: [2, 4, 6],
      desc: '후방 지원 효과가 강해집니다.', tiers_desc: ['후방 지원 +15%', '후방 지원 +25%', '후방 지원 +40%'] },
    { id: 'quantum', name: '균열의 파동', ico: 'orb', color: '#6c7dff', kind: 'elem', key: 'quantum', tiers: [2, 4, 6],
      desc: '공격할 때 적의 방어를 무시합니다.', tiers_desc: ['방어 무시 12%', '방어 무시 22%', '방어 무시 34%'] },
    { id: 'imaginary', name: '성광의 메아리', ico: 'sparkle', color: '#ffd35c', kind: 'elem', key: 'imaginary', tiers: [2, 4, 6],
      desc: '치명타 확률이 크게 오릅니다.', tiers_desc: ['치명타 +10%', '치명타 +18%', '치명타 +28%'] },
    { id: 'physical', name: '강타의 일격', ico: 'impact', color: '#d9dee8', kind: 'elem', key: 'physical', tiers: [2, 4, 6],
      desc: '기본 공격 피해가 증가합니다.', tiers_desc: ['기본 공격 +12%', '기본 공격 +22%', '기본 공격 +34%'] }
  ];
  function synById(id) { for (var i = 0; i < SYN.length; i++) if (SYN[i].id === id) return SYN[i]; return null; }

  /* ── 🌌 성흔 유대 — 카드마다 새겨진 별자리. 같은 성흔 2/4/6명 ──────── */
  var DEST_MODS = {
    ruin:      { atk: [0.10, 0.18, 0.28], desc: ['공격력 +10%', '공격력 +18%', '공격력 +28%'] },
    hunt:      { crit: [0.08, 0.15, 0.24], spd: [0.04, 0.07, 0.11], desc: ['치명타 +8% · 속도 +4%', '치명타 +15% · 속도 +7%', '치명타 +24% · 속도 +11%'] },
    knowledge: { back: [0.12, 0.20, 0.30], desc: ['지원 효과 +12%', '지원 효과 +20%', '지원 효과 +30%'] },
    harmony:   { hp: [0.10, 0.18, 0.28], desc: ['최대 HP +10%', '최대 HP +18%', '최대 HP +28%'] },
    void:      { pierce: [0.10, 0.18, 0.28], desc: ['방어 무시 +10%', '방어 무시 +18%', '방어 무시 +28%'] },
    preserve:  { dmgCut: [0.06, 0.10, 0.16], frontDef: [0.08, 0.14, 0.20], desc: ['받는 피해 -6% · 전방 방어 +8%', '받는 피해 -10% · 전방 방어 +14%', '받는 피해 -16% · 전방 방어 +20%'] },
    abundance: { heal: [0.15, 0.25, 0.40], desc: ['회복·지원 +15%', '회복·지원 +25%', '회복·지원 +40%'] },
    memory:    { spd: [0.06, 0.12, 0.20], atk: [0.04, 0.07, 0.11], desc: ['속도 +6% · 공격 +4%', '속도 +12% · 공격 +7%', '속도 +20% · 공격 +11%'] },
    elation:   { atk: [0.06, 0.11, 0.18], crit: [0.05, 0.09, 0.15], desc: ['공격 +6% · 치명타 +5%', '공격 +11% · 치명타 +9%', '공격 +18% · 치타 +15%'] }
  };
  function destinyMeta() {
    var NC = global.NebulaNewContent;
    return (NC && NC.DESTINIES) ? NC.DESTINIES : null;
  }
  function destinyOfCard(card) {
    try {
      var NC = global.NebulaNewContent;
      if (NC && NC.destinyOf) return NC.destinyOf(card);
    } catch (e) {}
    return { key: 'ruin', name: '섬멸', ico: 'd_ruin', color: '#ff7a8a', desc: '' };
  }
  var DEST_SYN = (function () {
    var meta = destinyMeta();
    var keys = (global.NebulaNewContent && global.NebulaNewContent.DESTINY_ORDER) || ['ruin', 'hunt', 'knowledge', 'harmony', 'void', 'preserve', 'abundance', 'memory', 'elation'];
    return keys.map(function (k) {
      var d = (meta && meta[k]) || { key: k, name: k, ico: 'd_ruin', color: '#b9a8ff', desc: '' };
      var m = DEST_MODS[k] || DEST_MODS.ruin;
      return { id: 'dz_' + k, kind: 'destiny', key: k, name: d.name, ico: d.ico, color: d.color, tiers: [2, 4, 6],
        desc: '성흔 유대 — ' + (d.desc || d.name), tiers_desc: m.desc, mods: m };
    });
  })();
  function allSyn() { return SYN.concat(DEST_SYN); }

  /* ══════════════════════════════════════════════════════════════════════
   *  데이터 — 기본 장비 5종 · 고급 유물 15종 (2개 합성)
   * ==================================================================== */
  var BASICS = [
    { id: 'b_edge', name: '예리한 파편', ico: 'dagger', color: '#ff9aa8', mods: { atk: 0.12 }, desc: '공격력 +12%' },
    { id: 'b_plate', name: '단단한 판금', ico: 'shield', color: '#8fd4ff', mods: { def: 0.16, hp: 0.10 }, desc: '방어력 +16% · 최대 HP +10%' },
    { id: 'b_boots', name: '가벼운 장화', ico: 'wind', color: '#6cf2a4', mods: { spd: 0.12 }, desc: '속도 +12%' },
    { id: 'b_chalice', name: '성배', ico: 'heal', color: '#7ff0b0', mods: { heal: 0.18 }, desc: '지원·회복 효과 +18%' },
    { id: 'b_core', name: '수정 코어', ico: 'orb', color: '#b48cff', mods: { crit: 0.08 }, desc: '치명타 확률 +8%' }
  ];
  var BASIC_BY_ID = {};
  BASICS.forEach(function (b) { BASIC_BY_ID[b.id] = b; });
  var RELICS = [
    { id: 'r_bloodmoon', name: '혈월의 검', a: 'b_edge', b: 'b_edge', ico: 'blood', color: '#ff6b8a', mods: { atk: 0.22, lifesteal: 0.15 }, desc: '공격력 +22% · 피해의 15% 흡혈' },
    { id: 'r_bulwark', name: '철벽의 대검', a: 'b_edge', b: 'b_plate', ico: 'wall', color: '#a8b8ff', mods: { atk: 0.14, def: 0.16 }, desc: '공격력 +14% · 방어력 +16%' },
    { id: 'r_gale', name: '질풍의 칼날', a: 'b_edge', b: 'b_boots', ico: 'sword', color: '#6cf2a4', mods: { atk: 0.16, spd: 0.14 }, desc: '공격력 +16% · 속도 +14%' },
    { id: 'r_vamp', name: '성혈의 성배', a: 'b_edge', b: 'b_chalice', ico: 'blood', color: '#ff8fa8', mods: { atk: 0.12, lifesteal: 0.10, heal: 0.10 }, desc: '공격력 +12% · 흡혈 10% · 지원 +10%' },
    { id: 'r_prism', name: '프리즘 엣지', a: 'b_edge', b: 'b_core', ico: 'brightstar', color: '#ffd166', mods: { atk: 0.18, crit: 0.12 }, desc: '공격력 +18% · 치명타 +12%' },
    { id: 'r_aegis', name: '불멸의 아이기스', a: 'b_plate', b: 'b_plate', ico: 'shield', color: '#8fd4ff', mods: { hp: 0.26, dmgCut: 0.08 }, desc: '최대 HP +26% · 받는 피해 -8%' },
    { id: 'r_bastion', name: '성벽의 보초', a: 'b_plate', b: 'b_boots', ico: 'tower', color: '#9fe8c8', mods: { def: 0.20, spd: 0.08 }, desc: '방어력 +20% · 속도 +8%' },
    { id: 'r_sanct', name: '성역의 성배', a: 'b_plate', b: 'b_chalice', ico: 'heal', color: '#7ff0b0', mods: { hp: 0.18, heal: 0.16, teamHeal: 0.10 }, desc: '최대 HP +18% · 지원 +16% · 아군 회복 +10%' },
    { id: 'r_voidplate', name: '공허의 갑주', a: 'b_plate', b: 'b_core', ico: 'orb', color: '#b48cff', mods: { def: 0.18, hp: 0.10, dmgCut: 0.05 }, desc: '방어력 +18% · HP +10% · 받는 피해 -5%' },
    { id: 'r_comet', name: '혜성의 발걸음', a: 'b_boots', b: 'b_boots', ico: 'next', color: '#6cf2a4', mods: { spd: 0.24, firstDouble: 1 }, desc: '속도 +24% · 첫 행동 2회' },
    { id: 'r_mist', name: '안개의 장막', a: 'b_boots', b: 'b_chalice', ico: 'bubble', color: '#9fe8ff', mods: { spd: 0.12, teamDef: 0.07 }, desc: '속도 +12% · 아군 전체 방어 +7%' },
    { id: 'r_phase', name: '위상 도약', a: 'b_boots', b: 'b_core', ico: 'portal', color: '#b9a8ff', mods: { spd: 0.16, crit: 0.10 }, desc: '속도 +16% · 치명타 +10%' },
    { id: 'r_grail', name: '성운의 성배', a: 'b_chalice', b: 'b_chalice', ico: 'moon', color: '#a8e8ff', mods: { heal: 0.22, teamAtk: 0.08 }, desc: '지원 +22% · 아군 전체 공격 +8%' },
    { id: 'r_stareye', name: '별의 눈', a: 'b_chalice', b: 'b_core', ico: 'brightstar', color: '#ffe9a8', mods: { heal: 0.20, crit: 0.08 }, desc: '지원 +20% · 치명타 +8%' },
    { id: 'r_singular', name: '특이점', a: 'b_core', b: 'b_core', ico: 'orb', color: '#ff9ad8', mods: { crit: 0.18, critDmg: 0.35 }, desc: '치명타 +18% · 치명타 피해 +35%' }
  ];
  var RELIC_BY_ID = {};
  RELICS.forEach(function (r) { RELIC_BY_ID[r.id] = r; });
  function relicForPair(a, b) {
    for (var i = 0; i < RELICS.length; i++) {
      var r = RELICS[i];
      if ((r.a === a && r.b === b) || (r.a === b && r.b === a)) return r;
    }
    return null;
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  데이터 — 추천 공략 6종
   * ==================================================================== */
  var STRATS = [
    {
      id: 'firestorm', name: '작열 폭격대', ico: 'fire', color: '#ff6b4a',
      tag: '전방 딜러 화력 집중', elements: ['fire'], roles: ['dealer', 'sub'],
      basics: ['b_edge', 'b_core'], relic: 'r_prism', equipOn: 'dealer', equipGoal: 2,
      summary: '작열 유대 + 딜러 화력으로 적을 3~4턴 안에 지웁니다. 앞줄은 딜러, 뒤는 작열 서포터.',
      steps: ['작열 카드 2장(가능하면 4장) 확보', '딜러는 전방, 서포터는 후방에 배치', '예리한 파편 · 수정 코어를 모아 프리즘 엣지 합성', '프리즘 엣지를 딜러 2명에게 장착']
    },
    {
      id: 'icewall', name: '빙결 수호진', ico: 'snow', color: '#6ee0ff',
      tag: '후반 안정형 탱커 조합', elements: ['ice'], roles: ['support', 'healer', 'dealer'],
      basics: ['b_plate', 'b_plate'], relic: 'r_aegis', equipOn: 'front', equipGoal: 2,
      summary: '빙결 유대의 HP·피해 감소로 오래 버티며 이자는 최대치로 굴립니다.',
      steps: ['빙결 카드 2~4장 확보', '전방에 단단한 유닛, 후방에 힐러', '판금 2개로 불멸의 아이기스 합성', '전방 유닛 2명에게 장착']
    },
    {
      id: 'thunder', name: '뇌전 추격대', ico: 'bolt', color: '#b48cff',
      tag: '속도 · 선제 압박', elements: ['lightning'], roles: ['sub', 'dealer'],
      basics: ['b_boots', 'b_core'], relic: 'r_comet', equipOn: 'sub', equipGoal: 2,
      summary: '속도 유대로 먼저 움직여 적을 정리합니다. 조우 난이도도 과감하게 올려 보세요.',
      steps: ['뇌전 카드 2~4장 확보', '섭딜은 전후방 어디든 가능 — 융통성 있게', '장화 2개로 혜성의 발걸음 합성', '섭딜 2명에게 장착']
    },
    {
      id: 'gale', name: '질풍 질주대', ico: 'swirl', color: '#6cf2a4',
      tag: '후방 지원 폭발', elements: ['wind', 'physical'], roles: ['support', 'healer'],
      basics: ['b_edge', 'b_boots'], relic: 'r_gale', equipOn: 'back', equipGoal: 2,
      summary: '질풍 유대로 후방 지원 효과를 끌어올려 매 턴 회복·추가타를 터뜨립니다.',
      steps: ['질풍·강타 카드 2장 이상', '후방에 서포터 · 힐러 집중', '파편 + 장화로 질풍의 칼날 합성', '후방 유닛 2명에게 장착']
    },
    {
      id: 'voidchoir', name: '성광 지원군', ico: 'sparkle', color: '#ffd35c',
      tag: '치명타 · 회복 하이브리드', elements: ['imaginary', 'quantum'], roles: ['support', 'dealer'],
      basics: ['b_chalice', 'b_core'], relic: 'r_stareye', equipOn: 'support', equipGoal: 1,
      summary: '성광 유대의 치명타와 성배 회복을 함께 챙기는 균형형 공략입니다.',
      steps: ['성광·균열 카드 2장 이상', '서포터는 후방, 딜러는 전방', '성배 + 코어로 별의 눈 합성', '서포터 1명에게 장착']
    },
    {
      id: 'balance', name: '균형 전술대', ico: 'crown', color: '#ffd166',
      tag: '아무 카드나 강하게', elements: ['quantum', 'wind', 'ice', 'physical'], roles: ['dealer', 'sub', 'support', 'healer'],
      basics: ['b_chalice', 'b_chalice'], relic: 'r_grail', equipOn: 'any', equipGoal: 2,
      summary: '전방 4 · 후방 4를 채워 균형의 별을 띄우는 무난하고 강한 공략입니다.',
      steps: ['전방 4명 · 후방 4명 채우기', '유대 2종 이상 자연스럽게 활성', '성배 2개로 성운의 성배 합성', '아무 유닛 2명에게 장착']
    }
  ];
  function stratById(id) { for (var i = 0; i < STRATS.length; i++) if (STRATS[i].id === id) return STRATS[i]; return null; }

  /* ══════════════════════════════════════════════════════════════════════
   *  데이터 — 증강체(실버·골드·프리즘) 3택1
   * ==================================================================== */
  /* ⚙️ 증강체 — 실버 · 골드 · 프리즘 3등급. 3택1로 골라 판의 규칙을 바꿉니다 */
  var AUG_GRADES = {
    silver: { key: 'silver', name: '실버', color: '#cfd9f2', mul: 1.0, ico: 'medal' },
    gold:   { key: 'gold',   name: '골드', color: '#ffd166', mul: 1.6, ico: 'trophy' },
    prism:  { key: 'prism',  name: '프리즘', color: '#b9a8ff', mul: 2.3, ico: 'brightstar' }
  };
  var INVEST = [
    { id: 'rate', name: '금리 상승', ico: 'coin', kind: 'interestCap', v: 2, desc: '이자 상한 +{v}' },
    { id: 'cheap', name: '성실한 상점', ico: 'shop', kind: 'rerollCut', v: 1, desc: '리롤 비용 -{v}골드' },
    { id: 'train', name: '집중 단련', ico: 'sword', kind: 'teamAtk', v: 8, desc: '아군 전체 공격력 +{v}%' },
    { id: 'guard', name: '수호 결의', ico: 'shield', kind: 'hpMax', v: 6, desc: '파티 최대 HP +{v} · HP 12 회복' },
    { id: 'compound', name: '복리 성장', ico: 'growth', kind: 'goldBonus', v: 2, desc: '라운드 종료 금화 +{v}' },
    { id: 'research', name: '합체 연구', ico: 'puzzle', kind: 'mergeGold', v: 3, desc: '2성 합체마다 금화 +{v}' },
    { id: 'resonance', name: '유대 공명', ico: 'sparkle', kind: 'synBoost', v: 20, desc: '유대 효과 +{v}%' },
    { id: 'study', name: '무료 경험치', ico: 'graduation', kind: 'xpBonus', v: 2, desc: '라운드마다 경험치 +{v}' },
    { id: 'capsule', name: '보물 개량', ico: 'box', kind: 'rewardBoost', v: 40, desc: '보물 라운드 금화 +{v}%' }
  ];
  function augValue(aug, grade) { return Math.max(1, Math.round(aug.v * (AUG_GRADES[grade] || AUG_GRADES.silver).mul)); }
  function augDesc(aug, grade) { return String(aug.desc).replace('{v}', augValue(aug, grade)); }
  function applyAugment(r, aug, grade) {
    var v = augValue(aug, grade);
    switch (aug.kind) {
      case 'interestCap': r.mods.interestCap = (r.mods.interestCap || 5) + v; break;
      case 'rerollCut': r.mods.rerollCut = (r.mods.rerollCut || 0) + v; break;
      case 'teamAtk': r.mods.teamAtk = (r.mods.teamAtk || 0) + v / 100; break;
      case 'hpMax': r.mods.hpMax = (r.mods.hpMax || 0) + v; r.hp = Math.min(HP_MAX + r.mods.hpMax, r.hp + 12); break;
      case 'goldBonus': r.mods.goldBonus = (r.mods.goldBonus || 0) + v; break;
      case 'mergeGold': r.mods.mergeGold = (r.mods.mergeGold || 0) + v; break;
      case 'synBoost': r.mods.synBoost = (r.mods.synBoost || 0) + v / 100; break;
      case 'xpBonus': r.mods.xpBonus = (r.mods.xpBonus || 0) + v; break;
      case 'rewardBoost': r.mods.rewardBoost = (r.mods.rewardBoost || 0) + v / 100; break;
    }
  }
  function investById(id) { for (var i = 0; i < INVEST.length; i++) if (INVEST[i].id === id) return INVEST[i]; return null; }

  /* ══════════════════════════════════════════════════════════════════════
   *  차원 · 노드
   * ==================================================================== */
  /* 🎯 스테이지 구성 — 초반 크립(중립 몬스터) → 증강체 → 보물/보급 → 보스
   *   1-1 ~ 1-3 크립에서 유닛·기본 장비·골드를 모으고, 2-1 증강체 3택1로 판의 규칙을 정합니다. */
  var DIMS = [
    { dim: 1, nodes: ['creep', 'creep', 'creep', 'reward', 'combat', 'boss'] },
    { dim: 2, nodes: ['augment', 'combat', 'reward', 'combat', 'supply', 'encounter', 'boss'] },
    { dim: 3, nodes: ['augment', 'combat', 'encounter', 'reward', 'supply', 'combat', 'boss'] }
  ];
  var NODE_META = {
    creep: { name: '크립', ico: 'beast', color: '#9fe8c8' },
    augment: { name: '증강체', ico: 'puzzle', color: '#ffd166' },
    combat: { name: '전투', ico: 'sword', color: '#ff9aa8' },
    pvp: { name: '전투', ico: 'sword', color: '#ff9aa8' },
    reward: { name: '보상', ico: 'box', color: '#ffd166' },
    supply: { name: '보급', ico: 'gift', color: '#8fd4ff' },
    encounter: { name: '조우', ico: 'compass', color: '#b48cff' },
    invest: { name: '증강체', ico: 'puzzle', color: '#ffd166' },
    boss: { name: '보스', ico: 'dragon', color: '#ff6b8a' }
  };
  function dimPlan(dim) { return DIMS[clamp(dim, 1, 3) - 1]; }
  function nodeTypeAt(dim, idx) {
    var p = dimPlan(dim);
    return p.nodes[clamp(idx, 1, p.nodes.length) - 1] || 'combat';
  }
  function totalNodes() { return 6 + 7 + 7; }

  /* ══════════════════════════════════════════════════════════════════════
   *  판(run) 상태
   * ==================================================================== */
  /** state.cw — 계정에 남는 기록 */
  function cwState() {
    var s = ST();
    if (!s) return { seenTut: false, runs: 0, bestDim: 0, bestNode: 0, clears: 0, last: null };
    var cw = s.cw;
    if (!cw || typeof cw !== 'object') { cw = s.cw = {}; }
    if (typeof cw.seenTut !== 'boolean') cw.seenTut = false;
    cw.runs = Math.max(0, Math.floor(Number(cw.runs) || 0));
    cw.clears = Math.max(0, Math.floor(Number(cw.clears) || 0));
    cw.bestDim = Math.max(0, Math.min(3, Math.floor(Number(cw.bestDim) || 0)));
    cw.bestNode = Math.max(0, Math.floor(Number(cw.bestNode) || 0));
    return cw;
  }
  function saveRun(immediate) {
    var s = ST();
    if (!s) return;
    var cw = cwState();
    if (run) run.savedAt = Date.now();
    cw.run = run ? run : null;
    BR().saveState({ immediate: !!immediate });
  }

  /** 예전 저장(전방/후방 분리) → 통합 보드(3×6)로 변환 */
  function migrateRun(r) {
    if (!r || !r.units) return r;
    var fi = 0, bi = 0, bc = 0;
    r.units.forEach(function (u) {
      if (u.zone === 'front') { u.zone = 'board'; u.slot = fi++; }
      else if (u.zone === 'back') { u.zone = 'board'; u.slot = BOARD_COLS + (bi++); }
      else if (u.zone === 'board') { u.slot = clamp(Number(u.slot) || 0, 0, BOARD_MAX - 1); }
      else { u.zone = 'bench'; u.slot = bc++; }
    });
    return r;
  }

  var run = null;          // 현재 판 (state.cw.run 과 동기화)

  function newRun(opts) {
    opts = opts || {};
    var tut = !!opts.tutorial;
    var seed = Math.floor(Math.random() * 1e9);
    var r = {
      v: 1, seed: seed, startedAt: Date.now(),
      dim: 1, idx: 1, hp: HP_MAX, gold: tut ? 14 : 10, level: 3, xp: 0,
      wins: 0, losses: 0, streak: 0, lossStreak: 0, bestStreak: 0,
      nodesCleared: 0, dimsCleared: 0, creditsEarned: 0,
      units: [], basics: {}, relics: {}, benchUnlockAt: 0,
      shop: [], shopLocked: false, rerolls: 0,
      strategy: null, mods: {}, investTaken: [], log: [],
      phase: 'map', tutorial: tut, tutStep: tut ? 1 : 0,
      uidSeq: 1, node: null, pending: null
    };
    if (tut) {
      /* 🎓 튜토리얼 전용 상점 — 같은 1코스트 카드 3장 + 다른 카드 2장 */
      var low = poolByCost(1);
      var X = pick(low, rngOf(r, 11));
      var others = shuffle(low.filter(function (c) { return c.id !== X.id; }), rngOf(r, 12));
      r.shop = [
        { cardId: X.id, sold: false }, { cardId: X.id, sold: false }, { cardId: X.id, sold: false },
        { cardId: (others[0] || X).id, sold: false }, { cardId: (others[1] || X).id, sold: false }
      ];
      /* 같은 속성 유닛 1명을 미리 대기석에 — 배치 단계에서 유대가 바로 뜨도록.
       *  같은 속성의 다른 카드가 없으면 같은 카드를 한 장 더 줍니다 (둘 다 같은 유대). */
      var el = elementOf(X).key;
      var mate = null;
      var pool2 = low.filter(function (c) { return c.id !== X.id && elementOf(c).key === el; });
      if (pool2.length) mate = pick(pool2, rngOf(r, 13));
      if (mate) addUnit(r, mate.id, 'bench', { free: true });
      else addUnit(r, X.id, 'bench', { free: true });
      r.shopSeed = { X: X.id, mate: mate ? mate.id : X.id };
    } else {
      r.shop = rollShop(r, 5);
      /* 시작 유닛 2명 — 첫 상점만으로는 전투가 너무 어렵습니다 */
      var starters = shuffle(poolByCost(1), rngOf(r, 7)).slice(0, 2);
      starters.forEach(function (c) { addUnit(r, c.id, 'bench', { free: true }); });
    }
    return r;
  }
  function rngOf(r, salt) { return mulberry32((r.seed >>> 0) + (salt || 0) * 7919); }
  function pick(arr, rng) { return arr[Math.floor((rng ? rng() : Math.random()) * arr.length)] || null; }
  function shuffle(arr, rng) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor((rng ? rng() : Math.random()) * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function poolByCost(cost) {
    return allCards().filter(function (c) { return !c.hidden && costOf(c) === cost; });
  }
  function tierRates(r) {
    if (r.level <= 4) return COST_TIER_RATE.low;
    if (r.level <= 6) return COST_TIER_RATE.mid;
    return COST_TIER_RATE.high;
  }
  function rollCost(r, rng) {
    var rates = tierRates(r);
    var total = 0, k;
    for (k in rates) total += rates[k];
    var roll = rng() * total;
    for (var c = 1; c <= 5; c++) {
      roll -= (rates[c] || 0);
      if (roll <= 0) return c;
    }
    return 1;
  }
  function rollShop(r, n) {
    var out = [];
    var rng = rngOf(r, (r.rerolls || 0) + 100 + r.dim * 31 + r.idx * 7);
    for (var i = 0; i < n; i++) {
      var cost = rollCost(r, rng);
      var pool = poolByCost(cost);
      if (!pool.length) pool = poolByCost(1);
      var c = pick(pool, rng);
      out.push({ cardId: c ? c.id : null, sold: false });
    }
    return out;
  }

  /* ── 유닛 ────────────────────────────────────────────────────────────── */
  function unitById(r, uid) {
    if (!uid) return null;
    for (var i = 0; i < r.units.length; i++) if (r.units[i].uid === uid) return r.units[i];
    return null;
  }
  function addUnit(r, cardId, zone, opts) {
    opts = opts || {};
    var useBoard = (zone === 'board' || zone === 'front' || zone === 'back');
    var slot = 0;
    if (useBoard) {
      for (var i = 0; i < BOARD_MAX; i++) { if (!r.units.some(function (x) { return x.zone === 'board' && x.slot === i; })) { slot = i; break; } }
    } else {
      slot = r.units.filter(function (x) { return x.zone === 'bench'; }).length;
    }
    var u = { uid: 'u' + (r.uidSeq++), cardId: cardId, star: 1, zone: useBoard ? 'board' : 'bench', slot: slot, relics: [], boughtAt: Date.now() };
    r.units.push(u);
    if (!opts.silent) {
      // 자동 합체
      maybeMerge(r, cardId);
    }
    return u;
  }
  function countOf(r, cardId, star) {
    return r.units.filter(function (u) { return u.cardId === cardId && u.star === star; }).length;
  }
  /** 같은 카드 3장 → ★2, ★2 3장 → ★3 (자동·연쇄) */
  function maybeMerge(r, cardId) {
    var merged = 0, starUp = null;
    for (var star = 1; star <= 2; star++) {
      while (countOf(r, cardId, star) >= 3) {
        var packs = r.units.filter(function (u) { return u.cardId === cardId && u.star === star; });
        packs.sort(function (a, b) {
          var za = a.zone === 'bench' ? 1 : 0, zb = b.zone === 'bench' ? 1 : 0;
          return za - zb;
        });
        var keep = packs[0];
        var other = [packs[1], packs[2]];
        r.units = r.units.filter(function (u) { return u !== other[0] && u !== other[1]; });
        /* 장비는 합체 후 유닛으로 모읍니다 (최대 2칸) */
        other.forEach(function (o) {
          (o.relics || []).forEach(function (rid) {
            if (keep.relics.length < 2) keep.relics.push(rid);
            else r.relics[rid] = (r.relics[rid] || 0) + 1;
          });
        });
        keep.star = star + 1;
        merged += 1;
        starUp = { cardId: cardId, star: keep.star, uid: keep.uid };
        if (r.mods && r.mods.mergeGold) r.gold += r.mods.mergeGold;
      }
    }
    if (starUp) {
      addLog(r, '★' + starUp.star + ' 합체! ' + cardName(cardId) + ' ' + STAR_NAME[starUp.star] + ' 승급');
      sfx('special');
      r.mergeFx = { cardId: cardId, star: starUp.star, at: Date.now() };
    }
    return merged;
  }
  function cardName(id) { var c = CARD(id); return c ? c.name : '알 수 없는 카드'; }
  function zoneUsed(r, zone) { return r.units.filter(function (u) { return u.zone === zone; }).length; }
  function deployLimit(r) { return clamp(r.level, 1, LEVEL_MAX); }
  function deployedCount(r) { return r.units.filter(function (u) { return u.zone === 'board'; }).length; }
  function zoneCap(zone) { return zone === 'bench' ? BENCH_MAX : BOARD_MAX; }
  function canPlace(r, unit) {
    if (!unit) return { ok: false, why: '유닛을 먼저 선택해 주세요' };
    return { ok: true };
  }

  /* ── 골드 · 경험치 · 이자 ──────────────────────────────────────────────── */
  function interestOf(r) {
    var cap = r.mods.interestCap || 5;
    return clamp(Math.floor(r.gold / 10), 0, cap);
  }
  function xpNeed(level) { return 4 + (level - 1) * 2; }
  function buyXp(r) {
    if (r.level >= LEVEL_MAX) { toast('이미 최대 레벨(Lv.' + LEVEL_MAX + ')이에요', 'warn'); return false; }
    if (r.gold < XP_COST) { toast('금화가 부족해요 (필요 ' + XP_COST + ')', 'warn'); return false; }
    r.gold -= XP_COST;
    addXp(r, XP_GAIN);
    ui('on');
    return true;
  }
  function addXp(r, n) {
    if (r.level >= LEVEL_MAX) return;
    r.xp += n;
    while (r.level < LEVEL_MAX && r.xp >= xpNeed(r.level)) {
      r.xp -= xpNeed(r.level);
      r.level += 1;
      addLog(r, '레벨 업! Lv.' + r.level + ' — 출전 한도 ' + r.level + '명');
      sfx('win');
    }
    if (r.level >= LEVEL_MAX) r.xp = 0;
  }
  function addLog(r, text) {
    r.log = r.log || [];
    r.log.unshift({ t: Date.now(), text: text });
    if (r.log.length > 40) r.log.length = 40;
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  유대 계산
   * ==================================================================== */
  function synergyOf(r) {
    var dep = r.units.filter(function (u) { return u.zone === 'board' || u.zone === 'front' || u.zone === 'back'; });
    var elemCount = {}, front = 0, back = 0, dzCount = {};
    dep.forEach(function (u) {
      var c = CARD(u.cardId);
      if (!c) return;
      var k = elementOf(c).key;
      elemCount[k] = (elemCount[k] || 0) + 1;
      var dk = destinyOfCard(c).key;
      dzCount[dk] = (dzCount[dk] || 0) + 1;
      var row = (u.zone === 'board') ? Math.floor((u.slot || 0) / BOARD_COLS) : (u.zone === 'front' ? 0 : 1);
      if (row === 0) front += 1; else back += 1;
    });
    var list = allSyn().map(function (s) {
      var count = 0, lv = 0;
      if (s.kind === 'elem') count = elemCount[s.key] || 0;
      else if (s.kind === 'zone') count = s.key === 'front' ? front : back;
      else if (s.kind === 'destiny') count = dzCount[s.key] || 0;
      else count = Math.min(front, back) * 2;      // 전후방 2/2 = 2 스택
      for (var i = 0; i < s.tiers.length; i++) if (count >= s.tiers[i]) lv = i + 1;
      return { syn: s, count: count, lv: lv, next: lv < s.tiers.length ? s.tiers[lv] : 0 };
    });
    var mods = { atk: 0, hp: 0, dmgCut: 0, spd: 0, back: 0, pierce: 0, crit: 0, basic: 0, frontHp: 0, frontDef: 0, all: 0, heal: 0 };
    var boost = 1 + (r.mods.synBoost || 0);
    list.forEach(function (x) {
      if (!x.lv) return;
      var k = x.lv - 1;
      if (x.syn.kind === 'destiny') {
        var dm = x.syn.mods;
        Object.keys(dm).forEach(function (key) {
          if (key === 'desc') return;
          var arr = dm[key];
          if (arr && arr[k] != null && mods[key] != null) mods[key] += arr[k] * boost;
        });
        return;
      }
      switch (x.syn.id) {
        case 'fire': mods.atk += [0.08, 0.16, 0.26][k] * boost; break;
        case 'ice': mods.hp += [0.10, 0.18, 0.28][k] * boost; mods.dmgCut += [0.04, 0.08, 0.12][k] * boost; break;
        case 'lightning': mods.spd += [0.08, 0.16, 0.26][k] * boost; break;
        case 'wind': mods.back += [0.15, 0.25, 0.40][k] * boost; break;
        case 'quantum': mods.pierce += [0.12, 0.22, 0.34][k] * boost; break;
        case 'imaginary': mods.crit += [0.10, 0.18, 0.28][k] * boost; break;
        case 'physical': mods.basic += [0.12, 0.22, 0.34][k] * boost; break;
        case 'vanguard': mods.frontHp += [0.12, 0.22][k] * boost; mods.frontDef += [0.10, 0.20][k] * boost; break;
        case 'chorus': mods.back += [0.12, 0.22, 0.35][k] * boost; break;
        case 'balance': mods.all += [0.06, 0.12][k] * boost; break;
      }
    });
    return { list: list, mods: mods, front: front, back: back };
  }
  function activeSyn(r) { return synergyOf(r).list.filter(function (x) { return x.lv > 0; }); }

  /* ══════════════════════════════════════════════════════════════════════
   *  전투 — 유닛 스탯 · 시뮬레이션
   * ==================================================================== */
  function growthOf(cardId) {
    var s = ST() || {};
    var lv = Math.max(1, Math.floor(Number((s.cardLevels || {})[cardId]) || 1));
    var enh = Math.max(0, Math.min(10, Math.floor(Number((s.enhances || {})[cardId]) || 0)));
    var owned = Math.max(0, Math.floor(Number((s.owned || {})[cardId]) || 0));
    return { lv: lv, enh: enh, owned: owned, mul: 1 + Math.min(0.34, (lv - 1) * 0.0062) + enh * 0.012 };
  }
  function unitStats(u) {
    var c = CARD(u.cardId);
    if (!c) return { atk: 1, hp: 1, def: 1, spd: 1, crit: 0.05, elem: 'physical', role: 'dealer' };
    var cost = costOf(c);
    var st = STAR_MUL[u.star] || 1;
    var g = growthOf(u.cardId);
    var el = elementOf(c), role = roleOf(c);
    /* 롤체식 통합 보드 — 자리 적합/불일치 없이 어디에나 배치 가능 */
    var atk = (46 + cost * 34) * st * g.mul;
    var hp = (240 + cost * 172) * st * g.mul;
    var def = (10 + cost * 7) * st;
    var spd = 96 + (hashStr(c.id) % 15);
    return { atk: atk, hp: hp, def: def, spd: spd, crit: 0.05, cost: cost, element: el, role: role, growth: g };
  }
  function hashStr(s) {
    var h = 2166136261, str = String(s || '');
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function relicModsOf(u) {
    var m = { atk: 0, hp: 0, def: 0, spd: 0, crit: 0, critDmg: 0, lifesteal: 0, heal: 0, dmgCut: 0, teamAtk: 0, teamDef: 0, teamHeal: 0, firstDouble: 0 };
    (u.relics || []).forEach(function (rid) {
      var rl = RELIC_BY_ID[rid];
      if (!rl) return;
      Object.keys(rl.mods).forEach(function (k) { if (m[k] != null) m[k] += rl.mods[k]; });
    });
    return m;
  }
  function buildAllies(r) {
    var syn = synergyOf(r);
    var teamMods = { atk: syn.mods.atk + (r.mods.teamAtk || 0) + syn.mods.all, hp: syn.mods.hp + syn.mods.all, def: syn.mods.all, spd: syn.mods.spd, crit: syn.mods.crit, pierce: syn.mods.pierce, basic: syn.mods.basic, dmgCut: syn.mods.dmgCut, back: syn.mods.back };
    var teamDef = 0, teamAtk = 0, teamHeal = 0;
    var list = [];
    r.units.forEach(function (u) {
      if (u.zone !== 'board' && u.zone !== 'front' && u.zone !== 'back') return;
      var t = unitStats(u);
      var rm = relicModsOf(u);
      teamDef += rm.teamDef; teamAtk += rm.teamAtk; teamHeal += rm.teamHeal;
      list.push({ u: u, t: t, rm: rm });
    });
    return list.map(function (x) {
      var u = x.u, t = x.t, rm = x.rm;
      var row = (u.zone === 'board') ? Math.floor((u.slot || 0) / BOARD_COLS) : (u.zone === 'front' ? 0 : 1);
      var frontish = row === 0;
      var hpMul = 1 + teamMods.hp + rm.hp + (frontish ? syn.mods.frontHp : 0);
      var defMul = 1 + rm.def + (frontish ? syn.mods.frontDef : 0) + teamDef;
      var atkMul = 1 + teamMods.atk + rm.atk + teamAtk;
      var spdMul = 1 + teamMods.spd + rm.spd;
      return {
        side: 'ally', uid: u.uid, cardId: u.cardId, name: cardName(u.cardId), star: u.star,
        zone: frontish ? 'front' : 'back', row: row, col: (u.slot || 0) % BOARD_COLS,
        role: t.role.key, element: t.element.key, color: t.element.color,
        maxHp: Math.round(t.hp * hpMul), hp: Math.round(t.hp * hpMul),
        atk: t.atk * atkMul, def: t.def * defMul,
        spd: t.spd * spdMul, crit: clamp(0.05 + teamMods.crit + rm.crit, 0, 0.9),
        critDmg: 1.6 + (rm.critDmg || 0), pierce: clamp(teamMods.pierce, 0, 0.8),
        dmgCut: clamp(teamMods.dmgCut + rm.dmgCut, 0, 0.6),
        backBonus: teamMods.back + (teamMods.heal || 0) + rm.heal, lifesteal: rm.lifesteal || 0,
        basicBonus: teamMods.basic, firstDouble: !!rm.firstDouble,
        alive: true, actions: 0, atkUp: 0
      };
    });
  }
  function enemyBase(dim, idx, kind) {
    var P = (dim - 1) * 7 + idx;
    var hp = 300 + P * 66;
    var atk = 30 + P * 4.1;
    var count = 2 + Math.floor(P / 9);
    if (kind === 'boss') { hp *= 2.15; atk *= 1.28; count += 1; }
    if (kind === 'encounter') { hp *= 1.15; atk *= 1.1; }
    if (kind === 'creep') { hp *= 0.72; atk *= 0.68; count = Math.max(2, count - 1); }
    return { P: P, hp: hp, atk: atk, count: clamp(count, 2, 6), def: 12 + P * 3.4 };
  }
  function buildEnemies(r, kind, extra) {
    var b = enemyBase(r.dim, r.idx, kind);
    var scale = 1 + (extra && extra.scale ? extra.scale : 0);
    var rng = rngOf(r, 500 + r.dim * 17 + r.idx * 3);
    var pool = allCards().filter(function (c) { return !c.hidden; });
    var out = [];
    for (var i = 0; i < b.count; i++) {
      var c = pick(pool, rng);
      var elite = i === 0 && (kind === 'boss' || kind === 'encounter');
      var hp = b.hp * (0.88 + rng() * 0.24) * scale * (elite ? 1.6 : 1);
      var atk = b.atk * (0.9 + rng() * 0.2) * scale * (elite ? 1.22 : 1);
      out.push({
        side: 'foe', uid: 'e' + i, cardId: c ? c.id : null, name: c ? c.name : '그림자',
        star: elite ? 2 : 1, zone: i < 3 ? 'front' : 'back', role: c ? roleOf(c).key : 'dealer',
        element: c ? elementOf(c).key : 'physical', color: c ? elementOf(c).color : '#ff6b8a',
        maxHp: Math.round(hp), hp: Math.round(hp), atk: atk, def: b.def,
        spd: 92 + Math.floor(rng() * 18), crit: elite ? 0.16 : 0.06, critDmg: 1.6,
        pierce: 0, dmgCut: 0, backBonus: 0, lifesteal: 0, basicBonus: 0,
        alive: true, actions: 0, atkUp: 0, elite: elite
      });
    }
    return out;
  }
  function turnLimit(kind) {
    if (kind === 'boss') return 14;
    if (kind === 'encounter') return 11;
    return 12;
  }

  function simulateBattle(r, kind, opts) {
    opts = opts || {};
    var allies = buildAllies(r);
    var foes = buildEnemies(r, kind, opts);
    var limit = turnLimit(kind);
    var rng = mulberry32(((r.seed >>> 0) + r.dim * 977 + r.idx * 131 + (opts.salt || 0) * 31) >>> 0);
    var ev = [];
    var round = 0;
    function alive(a) { return a.filter(function (x) { return x.alive; }); }
    function pickFoe() {
      var list = alive(foes);
      if (!list.length) return null;
      var frontish = list.filter(function (f) { return f.zone === 'front'; });
      var pool = frontish.length ? frontish : list;
      var sorted = pool.slice().sort(function (a, b) { return a.hp - b.hp; });
      return rng() < 0.72 ? sorted[0] : pool[Math.floor(rng() * pool.length)];
    }
    function pickAllyTarget() {
      var list = alive(allies);
      if (!list.length) return null;
      var frontish = list.filter(function (f) { return f.zone === 'front'; });
      var pool = frontish.length ? frontish : list;
      return pool[Math.floor(rng() * pool.length)];
    }
    function lowestAlly() {
      var list = alive(allies);
      if (!list.length) return null;
      return list.slice().sort(function (a, b) { return (a.hp / a.maxHp) - (b.hp / b.maxHp); })[0];
    }
    function manaUp(u, n) {
      if (!u || !u.alive) return;
      u.mana = Math.min(u.manaMax || 100, (u.mana || 0) + n);
    }
    function hit(src, dst, mult, flags) {
      if (!dst || !dst.alive) return 0;
      flags = flags || {};
      var atk = src.atk * (1 + (src.atkUp || 0));
      var def = dst.def * (1 - clamp(src.pierce || 0, 0, 0.85));
      var raw = atk * mult * (130 / (130 + Math.max(0, def)));
      if (flags.basic && src.basicBonus) raw *= 1 + src.basicBonus;
      var crit = rng() < (src.crit || 0.05);
      if (crit) raw *= (src.critDmg || 1.6);
      if (dst.dmgCut) raw *= (1 - dst.dmgCut);
      var dmg = Math.max(1, Math.round(raw));
      dst.hp = Math.max(0, dst.hp - dmg);
      if (src.side === 'ally' && src.lifesteal) {
        var hl = Math.round(dmg * src.lifesteal);
        if (hl > 0 && src.alive) src.hp = Math.min(src.maxHp, src.hp + hl);
      }
      var dead = dst.hp <= 0;
      if (dead) dst.alive = false;
      ev.push({ t: 'hit', s: src.side, su: src.uid, du: dst.uid, dmg: dmg, crit: crit, skill: !!flags.skill, hp: dst.hp, mhp: dst.maxHp, dead: dead, elem: dst.element });
      /* 🔵 마나 — 때리면 차고 맞아도 찹니다 (100 이 되면 스킬) */
      if (!flags.noMana) { manaUp(src, flags.skill ? 0 : 18); manaUp(dst, 9); }
      if (src.alive) ev.push({ t: 'mana', du: src.uid, mana: src.mana });
      if (dst.alive) ev.push({ t: 'mana', du: dst.uid, mana: dst.mana });
      return dmg;
    }
    function heal(src, dst, amount) {
      if (!dst || !dst.alive) return;
      var amt = Math.round(amount);
      if (amt <= 0) return;
      dst.hp = Math.min(dst.maxHp, dst.hp + amt);
      ev.push({ t: 'heal', s: src.side, su: src.uid, du: dst.uid, dmg: amt, hp: dst.hp, mhp: dst.maxHp });
    }
    function castSkill(a) {
      a.mana = 0;
      var isFront = a.zone === 'front';
      var fits = 1;
      var backPow = 1 + (a.backBonus || 0);
      ev.push({ t: 'cast', su: a.uid, s: a.side, role: a.role });
      if (a.side === 'foe') {
        var tg = pickAllyTarget();
        if (a.elite) { hit(a, tg, 1.9, { skill: true }); }
        else { hit(a, tg, 1.45, { skill: true }); }
        return;
      }
      if (!isFront) {
        if (a.role === 'healer') { var l = lowestAlly(); heal(a, l, a.atk * 1.5 * backPow * fits); }
        else if (a.role === 'support') {
          var t2 = alive(allies).slice().sort(function (x, y) { return y.atk - x.atk; })[0];
          if (t2) { t2.atkUp = clamp((t2.atkUp || 0) + 0.18 * backPow * fits, 0, 0.6); ev.push({ t: 'buff', s: 'ally', su: a.uid, du: t2.uid, up: t2.atkUp }); }
          heal(a, lowestAlly(), a.atk * 0.6 * backPow * fits);
        } else if (a.role === 'sub') { hit(a, pickFoe(), 1.35 * backPow * fits, { skill: true }); }
        else { hit(a, pickFoe(), 1.5 * backPow * fits, { skill: true }); }
        return;
      }
      if (a.role === 'dealer') {
        alive(foes).slice(0, 3).forEach(function (f) { hit(a, f, 1.35 * fits, { skill: true, noMana: true }); });
      } else if (a.role === 'sub') {
        hit(a, pickFoe(), 2.6 * fits, { skill: true, noMana: true });
      } else if (a.role === 'support') {
        alive(allies).forEach(function (x) { x.atkUp = clamp((x.atkUp || 0) + 0.08, 0, 0.6); });
        ev.push({ t: 'buff', s: 'ally', su: a.uid, du: a.uid, up: 1 });
        heal(a, lowestAlly(), a.atk * 0.7);
      } else {
        heal(a, lowestAlly(), a.atk * 1.5);
        hit(a, pickFoe(), 0.9, { skill: true, noMana: true });
      }
    }
    function allyAct(a) {
      if ((a.mana || 0) >= (a.manaMax || 100)) { castSkill(a); return; }
      var isFront = a.zone === 'front';
      var fits = 1;
      var backPow = 1 + (a.backBonus || 0);
      if (!isFront) {
        if (a.role === 'healer') heal(a, lowestAlly(), a.atk * 0.95 * backPow * fits);
        else if (a.role === 'support') {
          var tg = alive(allies).slice().sort(function (x, y) { return y.atk - x.atk; })[0];
          if (tg && (tg.atkUp || 0) < 0.45) {
            tg.atkUp = clamp((tg.atkUp || 0) + 0.10 * backPow * fits, 0, 0.6);
            ev.push({ t: 'buff', s: 'ally', su: a.uid, du: tg.uid, up: tg.atkUp });
          } else heal(a, lowestAlly(), a.atk * 0.5 * backPow * fits);
        } else if (a.role === 'sub') hit(a, pickFoe(), 0.62 * backPow * fits, { basic: true });
        else hit(a, pickFoe(), 0.78 * backPow * fits, { basic: true });
        manaUp(a, 26);
        ev.push({ t: 'mana', du: a.uid, mana: a.mana });
        return;
      }
      hit(a, pickFoe(), 1.0 * fits, { basic: true });
      manaUp(a, 24);
      ev.push({ t: 'mana', du: a.uid, mana: a.mana });
    }
    function foeAct(a) {
      if ((a.mana || 0) >= (a.manaMax || 100)) { castSkill(a); return; }
      hit(a, pickAllyTarget(), 1.0, { basic: true });
      manaUp(a, 22);
      ev.push({ t: 'mana', du: a.uid, mana: a.mana });
    }

    while (round < limit && alive(allies).length && alive(foes).length) {
      round += 1;
      ev.push({ t: 'round', n: round });
      var order = alive(allies).concat(alive(foes)).sort(function (a, b) {
        if (b.spd !== a.spd) return b.spd - a.spd;
        return a.side === 'ally' ? -1 : 1;
      });
      for (var oi = 0; oi < order.length; oi++) {
        var a = order[oi];
        if (!a.alive) continue;
        if (!alive(allies).length || !alive(foes).length) break;
        var acts = 1 + (a.firstDouble && !a.didDouble ? 1 : 0);
        a.didDouble = true;
        for (var rep = 0; rep < acts; rep++) {
          if (!a.alive) continue;
          if (a.side === 'ally') allyAct(a); else foeAct(a);
        }
      }
    }
    var win = !alive(foes).length;
    var remainHp = alive(foes).reduce(function (s2, f) { return s2 + f.hp; }, 0);
    var totalHp = foes.reduce(function (s2, f) { return s2 + f.maxHp; }, 0);
    var progress = win ? 1 : clamp(1 - remainHp / Math.max(1, totalHp), 0, 0.95);
    ev.push({ t: 'end', win: win, round: round, progress: progress });
    return { events: ev, win: win, rounds: round, limit: limit, progress: progress, allies: allies, foes: foes };
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  보상 · 결산
   * ==================================================================== */
  function nodeGold(r, kind, win) {
    var base = 4 + r.dim;
    if (kind === 'boss') base += 5;
    if (kind === 'encounter') base += 2;
    var bonus = r.mods.goldBonus || 0;
    return Math.max(1, Math.round((win ? base : Math.max(1, Math.floor(base / 2))) + bonus));
  }
  /** 🔥 연승/❄️ 연패 보너스 — 2연속 +1 · 4연속 +2 · 5연속 이상 +3 (둘 중 큰 쪽) */
  function streakStep(n) { return n >= 5 ? 3 : (n >= 4 ? 2 : (n >= 2 ? 1 : 0)); }
  function streakBonus(r) { return Math.max(streakStep(r.streak || 0), streakStep(r.lossStreak || 0)); }
  function grantCredits(r, n) {
    n = Math.max(0, Math.round(n));
    if (!n) return 0;
    var s = ST();
    if (!s) return 0;
    s.credits = Math.max(0, (Number(s.credits) || 0) + n);
    r.creditsEarned = (r.creditsEarned || 0) + n;
    return n;
  }
  function settle(r) {
    var s = ST();
    if (!s) return null;
    var cleared = r.nodesCleared;
    var dims = r.dimsCleared;
    var full = dims >= 3;
    var gems = 30 + cleared * 4 + dims * 50 + (full ? 80 : 0);
    var credits = 250 + cleared * 30 + dims * 250 + (full ? 700 : 0);
    s.gems = Math.max(0, (Number(s.gems) || 0) + gems);
    s.credits = Math.max(0, (Number(s.credits) || 0) + credits);
    r.creditsEarned = (r.creditsEarned || 0) + credits;
    var cw = cwState();
    cw.runs += 1;
    if (full) cw.clears += 1;
    if (r.dim > cw.bestDim || (r.dim === cw.bestDim && cleared > cw.bestNode)) {
      cw.bestDim = r.dim;
      cw.bestNode = Math.max(cw.bestNode, cleared);
    }
    cw.last = { dim: r.dim, idx: r.idx, cleared: cleared, gems: gems, credits: credits, at: Date.now(), clear: full };
    cw.run = null;
    try { BR().renderStatus(); } catch (e) {}
    try {
      BR().logActivity('money', '💰 성운 화폐전쟁 ' + (full ? '완전 클리어' : '결산') + ' — ' + dims + '차원 · ' + cleared + '노드 · 은하옥 +' + gems + ' · 성운 크레딧 +' + credits,
        { cw: true, dims: dims, nodes: cleared, gems: gems, credits: credits, clear: full });
    } catch (e) {}
    try { BR().recordResult('battle', { win: full, mode: '성운 화폐전쟁', reward: gems }); } catch (e) {}
    try { if (global.NebulaXmas && full) global.NebulaXmas.bump('clear', 1); } catch (e) {}
    BR().saveState({ immediate: true });
    return { gems: gems, credits: credits, full: full, cleared: cleared, dims: dims };
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  렌더링
   * ==================================================================== */
  var root = null;             // .cw 루트
  var panelEl = null;
  var overlay = null;          // #cwOverlay
  var tutEl = null;
  var selectedUid = null;
  var sellMode = false;
  var battle = null;           // 진행 중 전투 재생 상태
  var timers = [];
  var T = function (fn, ms) { var id = setTimeout(fn, ms); timers.push(id); return id; };
  function clearTimers() { timers.forEach(function (id) { clearTimeout(id); }); timers = []; }
  function $(sel) { return root ? root.querySelector(sel) : null; }
  function $$(sel) { return root ? Array.prototype.slice.call(root.querySelectorAll(sel)) : []; }

  function reloadRun() {
    var cw = cwState();
    run = (cw.run && typeof cw.run === 'object' && cw.run.v === 1) ? migrateRun(cw.run) : null;
    if (run) {
      /* 구버전 필드 보정 */
      if (!Array.isArray(run.units)) run.units = [];
      if (!run.mods) run.mods = {};
      if (!run.basics) run.basics = {};
      if (!run.relics) run.relics = {};
      if (!run.log) run.log = [];
      if (!run.uidSeq) run.uidSeq = run.units.length + 1;
    }
  }

  /* ── 작은 조각들 ─────────────────────────────────────────────────────── */
  function artHtml(card, cls) {
    var art = artOf(card);
    if (art) return '<img class="' + cls + '" src="' + esc(art) + '" alt="" loading="lazy" onerror="this.style.display=\'none\'" />';
    return '';
  }
  function unitCardHtml(u, opts) {
    opts = opts || {};
    var c = CARD(u.cardId);
    var t = unitStats(u);
    var rec = isRecUnit(u);
    var cls = 'cw-unit' + (u.star > 1 ? ' star' + u.star : '') + (selectedUid === u.uid ? ' is-sel' : '') + (u.zone === 'bench' ? ' on-bench' : '');
    if (rec) cls += ' is-rec';
    var el = t.element;
    var dz = c ? destinyOfCard(c) : null;
    return '<button type="button" class="' + cls + '" data-cw="unit" data-uid="' + esc(u.uid) + '" style="--ec:' + el.color + '" title="' + esc((c ? c.name : '') + ' · ' + (ROLE_META[t.role.key] || ROLE_META.dealer).name + ' · ' + (dz ? '성흔 ' + dz.name : '')) + '">' +
      '<span class="cw-u-art">' + artHtml(c, 'cw-u-img') + '<i class="cw-u-el" aria-hidden="true">' + ico(el.ico) + '</i>' +
      (dz ? '<i class="cw-u-dz" style="--dc:' + dz.color + '" title="' + esc('성흔 · ' + dz.name) + '">' + ico(dz.ico) + '</i>' : '') + '</span>' +
      '<span class="cw-u-cost">' + (t.cost || 1) + '</span>' +
      (u.star > 1 ? '<span class="cw-u-star">' + '★'.repeat(u.star) + '</span>' : '') +
      (u.relics && u.relics.length ? '<span class="cw-u-relics">' + u.relics.map(function (rid) { var rl = RELIC_BY_ID[rid]; return '<i title="' + esc(rl ? rl.name : rid) + '">' + ico(rl ? rl.ico : 'gem') + '</i>'; }).join('') + '</span>' : '') +
      (rec ? '<span class="cw-u-rec">추천</span>' : '') +
      '<span class="cw-u-name">' + esc(c ? c.name : '?') + '</span>' +
    '</button>';
  }
  function emptyBoardSlotHtml(slot) {
    return '<button type="button" class="cw-slot" data-cw="slot" data-slot="' + slot + '" aria-label="빈 칸"><i>' + ico('tap') + '</i></button>';
  }
  function slotUnit(slot) {
    return run.units.filter(function (u) { return u.zone === 'board' && u.slot === slot; })[0] || null;
  }
  /** 롤체식 통합 전술 보드 — 3행 × 6열 자유 배치 */
  function boardGridHtml() {
    var cells = '';
    for (var r = 0; r < BOARD_ROWS; r++) {
      cells += '<div class="cw-brow r' + r + '"><span class="cw-brow-lb">' + ROW_NAME[r] + '</span><div class="cw-rowcells">';
      for (var c = 0; c < BOARD_COLS; c++) {
        var sl = r * BOARD_COLS + c;
        var u = slotUnit(sl);
        cells += u ? unitCardHtml(u) : emptyBoardSlotHtml(sl);
      }
      cells += '</div></div>';
    }
    return '<div class="cw-board">' +
      '<div class="cw-board-head"><b>' + ico('users') + ' 전술 보드</b>' +
        '<span class="cw-deploy">출전 <b>' + deployedCount(run) + '/' + deployLimit(run) + '</b></span>' +
        '<span class="cw-board-hint">앞줄이 적을 막고, 뒷줄이 안전하게 스킬을 씁니다</span>' +
      '</div>' + cells + '</div>';
  }
  function benchHtml() {
    var list = run.units.filter(function (u) { return u.zone === 'bench'; });
    var out = '';
    for (var i = 0; i < BENCH_MAX; i++) {
      out += list[i] ? unitCardHtml(list[i])
        : '<button type="button" class="cw-slot bench" data-cw="slot" data-slot="bench-' + i + '" aria-label="대기석"><i>' + ico('plus') + '</i></button>';
    }
    return '<div class="cw-bench"><header><b>' + ico('box') + ' 대기석</b><em>' + list.length + '/' + BENCH_MAX + '</em></header>' +
      '<div class="cw-benchrow">' + out + '</div></div>';
  }

  /** 공략에 맞는 카드인지 — 상점 · 대기석 하이라이트 */
  function isRecCard(cardId) {
    if (!run || !run.strategy) return false;
    var st = stratById(run.strategy);
    if (!st) return false;
    var c = CARD(cardId);
    if (!c) return false;
    var el = elementOf(c).key, role = roleOf(c).key;
    return st.elements.indexOf(el) >= 0 || st.roles.indexOf(role) >= 0;
  }
  function isRecUnit(u) { return isRecCard(u.cardId); }
  /** 공략 체크리스트 상태 */
  function stratChecklist(r) {
    var st = stratById(r.strategy);
    if (!st) return null;
    var out = [];
    var basics = st.basics.slice();
    var haveB = basics.map(function (bid) {
      var inv = (r.basics[bid] || 0);
      var eq = 0;
      r.units.forEach(function (u) { if ((u.relics || []).indexOf(bid) >= 0) eq += 1; });
      return inv + eq;
    });
    out.push({ kind: 'basic', label: '기본 장비 모으기', items: basics.map(function (bid) { return BASIC_BY_ID[bid].name; }), have: Math.min.apply(null, haveB), need: 1, done: Math.min.apply(null, haveB) >= 1 });
    var relicId = st.relic;
    var haveRelic = 0;
    r.units.forEach(function (u) { if ((u.relics || []).indexOf(relicId) >= 0) haveRelic += 1; });
    if (r.relics && r.relics[relicId]) haveRelic += r.relics[relicId];
    out.push({ kind: 'relic', label: '고급 유물 합성', items: [RELIC_BY_ID[relicId] ? RELIC_BY_ID[relicId].name : relicId], have: haveRelic, need: 1, done: haveRelic >= 1 });
    var equipped = 0;
    r.units.forEach(function (u) { if ((u.relics || []).indexOf(relicId) >= 0) equipped += 1; });
    out.push({ kind: 'equip', label: '추천 캐릭터 장착', items: [st.equipOn === 'any' ? '아무 유닛' : (st.equipOn === 'front' ? '전방 유닛' : st.equipOn === 'back' ? '후방 유닛' : (ROLE_META[st.equipOn] ? ROLE_META[st.equipOn].name : '유닛'))], have: equipped, need: st.equipGoal || 1, done: equipped >= (st.equipGoal || 1) });
    return out;
  }
  function stratScore(r, st) {
    var dep = r.units.filter(function (u) { return u.zone !== 'bench'; });
    var score = 0;
    dep.forEach(function (u) {
      var c = CARD(u.cardId);
      if (!c) return;
      if (st.elements.indexOf(elementOf(c).key) >= 0) score += 2;
      if (st.roles.indexOf(roleOf(c).key) >= 0) score += 1;
      score += (u.star - 1);
    });
    var chk = stratChecklist(Object.assign({}, r, { strategy: st.id }));
    if (chk) chk.forEach(function (x) { if (x.done) score += 2; });
    return score;
  }

  function hudHtml() {
    var hpPct = Math.round(run.hp / (HP_MAX + (run.mods.hpMax || 0)) * 100);
    var intEl = interestOf(run);
    var kind = nodeTypeAt(run.dim, run.idx);
    var km = NODE_META[kind] || NODE_META.combat;
    return '<div class="cw-title">' +
        '<span class="cw-logo" aria-hidden="true">' + ico('coin') + '</span>' +
        '<span class="cw-title-tx"><b>성운 화폐전쟁</b><i>파티 HP ' + Math.max(0, Math.round(run.hp)) + ' · ' + (run.streak || run.lossStreak || 0) + (run.lossStreak ? '연패' : '연승') + '</i></span>' +
      '</div>' +
      '<div class="cw-stage" title="현재 라운드">' +
        '<b style="--ec:' + km.color + '">' + ico(km.ico) + ' ' + run.dim + '-' + run.idx + ' ' + km.name + '</b>' +
        '<span class="cw-dots">' + dimPlan(run.dim).nodes.map(function (k, i) {
          var on = (i + 1) < run.idx, cur = (i + 1) === run.idx;
          return '<i class="' + (on ? 'done' : (cur ? 'cur' : '')) + '"></i>';
        }).join('') + '</span>' +
      '</div>' +
      '<div class="cw-hud">' +
        '<span class="cw-hi hp" title="파티 HP"><i>파티 HP</i><b>' + Math.max(0, Math.round(run.hp)) + '</b><span class="cw-bar"><i style="width:' + clamp(hpPct, 0, 100) + '%"></i></span></span>' +
        '<span class="cw-hi gold" title="보유 골드">' + ico('coin') + '<b>' + fmt(run.gold) + '</b><i>G</i></span>' +
        '<span class="cw-hi int" title="다음 라운드에 받는 이자 (10골드당 +1, 최대 +5)">' + ico('credit') + '<i>이자</i><b>+' + intEl + '</b>' + (intEl >= (run.mods.interestCap || 5) ? '<em>MAX</em>' : '') + '</span>' +
        '<span class="cw-hi lv" title="레벨 = 출전 가능 인원">' + ico('users') + '<i>Lv.' + run.level + '</i><b>출전 ' + deployedCount(run) + '/' + deployLimit(run) + '</b>' +
          '<span class="cw-xpbar mini"><i style="width:' + (run.level >= LEVEL_MAX ? 100 : Math.round((run.xp || 0) / Math.max(1, xpNeed(run.level)) * 100)) + '%"></i></span></span>' +
        '<span class="cw-hi streak' + (run.streak ? ' on' : (run.lossStreak ? ' cold' : '')) + '" title="연승·연패 보너스 — 2연속 +1 · 4연속 +2 · 5연속 이상 +3">' +
          ico(run.lossStreak ? 'snow' : 'fire') + '<b>' + (run.streak || run.lossStreak || 0) + (run.lossStreak ? '연패' : '연승') + '</b>' +
          (streakBonus(run) ? '<em>+' + streakBonus(run) + 'G</em>' : '') + '</span>' +
      '</div>' +
      '<div class="cw-acts">' +
        '<button class="cw-btn howto" type="button" data-cw="howto">' + ico('bulb') + ' 하는 법</button>' +
        '<button class="cw-btn guide" type="button" data-cw="guide">' + ico('book') + ' 시너지·공략</button>' +
        '<button class="cw-btn gear" type="button" data-cw="gear">' + ico('shield') + ' 장비</button>' +
        '<button class="cw-btn party" type="button" disabled aria-disabled="true" title="친구 방 — 준비 중입니다">' + ico('users') + '<span>친구 방</span><em>준비 중</em></button>' +
        '<button class="cw-btn tut" type="button" data-cw="tut" title="튜토리얼 다시보기">?</button>' +
        '<button class="cw-btn exit" type="button" data-cw="exit" title="나가기 — 저장하거나 포기할 수 있어요">' + ico('home') + '<span>나가기</span></button>' +
      '</div>';
  }
  function synPanelHtml() { return synColumnHtml(); }
  function synColumnHtml() {
    var syn = synergyOf(run);
    var list = syn.list.filter(function (x) { return x.count > 0 || x.lv > 0; });
    list.sort(function (a, b) { return (b.lv - a.lv) || (b.count - a.count); });
    if (!list.length) {
      return '<aside class="cw-syncol"><h4>' + ico('sparkle') + ' 유대</h4>' +
        '<p class="cw-syncol-empty">같은 <b>성흔</b>나 <b>속성</b>을 2명 이상 모으면 유대가 켜집니다.</p></aside>';
    }
    return '<aside class="cw-syncol"><h4>' + ico('sparkle') + ' 유대 <em>' + list.filter(function (x) { return x.lv; }).length + '</em></h4>' +
      list.map(function (x) {
        var s2 = x.syn;
        return '<span class="cw-syncol-chip' + (x.lv ? ' on' : '') + '" style="--ec:' + s2.color + '" title="' + esc(s2.desc) + '">' +
          ico(s2.ico) + '<b>' + esc(s2.name.replace(/의 .*$/, '')) + '</b>' +
          '<em>' + x.count + (x.next ? '/' + x.next : '') + '</em>' +
          (x.lv ? '<i class="lv">' + x.lv + '</i>' : '') +
        '</span>';
      }).join('') + '</aside>';
  }
  function synPanelHtmlOld() {
    var syn = synergyOf(run);
    var chips = syn.list.filter(function (x) { return x.syn.kind !== 'destiny' || x.count > 0; }).map(function (x) {
      var on = x.lv > 0;
      var next = x.next ? ('다음 ' + x.next + '명') : '최대';
      return '<span class="cw-syn-chip' + (on ? ' on lv' + x.lv : '') + '" style="--ec:' + x.syn.color + '" title="' + esc(x.syn.name + ' · ' + x.syn.tiers_desc[Math.max(0, x.lv - 1)] + (on ? '' : ' / ' + next)) + '">' +
        '<i>' + ico(x.syn.ico) + '</i><b>' + esc(x.syn.name) + '</b><em>' + x.count + (on ? ' · ' + x.lv : '') + '</em></span>';
    }).join('');
    return '<div class="cw-syn" aria-label="유대 시너지">' + chips + '</div>';
  }
  function trackHtml() {
    var p = dimPlan(run.dim);
    var nodes = p.nodes.map(function (kind, i) {
      var idx = i + 1;
      var state = idx < run.idx ? 'done' : (idx === run.idx ? 'now' : 'next');
      var m = NODE_META[kind];
      return '<span class="cw-node ' + state + ' ' + kind + '" style="--nc:' + m.color + '">' +
        '<i>' + ico(m.ico) + '</i><b>' + m.name + '</b><em>' + run.dim + '-' + idx + '</em>' +
      '</span>' + (i < p.nodes.length - 1 ? '<span class="cw-link' + (idx < run.idx ? ' done' : '') + '"></span>' : '');
    }).join('');
    return '<div class="cw-track">' + nodes + '</div>';
  }
  function boardHtml() { return boardGridHtml(); }
  function shopCardHtml(s, i) {
    var c = s.cardId ? CARD(s.cardId) : null;
    if (!c) return '';
    var cost = costOf(c);
    var rec = isRecCard(c.id);
    var el = elementOf(c);
    var dz = destinyOfCard(c);
    var role = roleOf(c);
    var inUse = (run.units || []).filter(function (u) { return u.cardId === c.id; }).length;
    var sameStar1 = (run.units || []).filter(function (u) { return u.cardId === c.id && u.star === 1; }).length;
    var can = !s.sold && run.gold >= cost;
    var merge = sameStar1 === 2 ? '<span class="cw-sh-merge hot">합체 임박 2/3</span>'
      : sameStar1 === 1 ? '<span class="cw-sh-merge">보유 1장 · 합체 1/3</span>'
      : (inUse ? '<span class="cw-sh-merge">보유 ' + inUse + '장</span>' : '');
    return '<button type="button" class="cw-shop-slot c' + cost + (s.sold ? ' sold' : '') + (rec ? ' is-rec' : '') + (can ? '' : ' poor') + '" data-cw="buy" data-i="' + i + '" style="--ec:' + el.color + '">' +
      '<span class="cw-sh-art">' + artHtml(c, 'cw-sh-img') + '</span>' +
      '<span class="cw-sh-grade ' + esc(String(c.grade || '').replace(/\+/g, 'p')) + '">' + esc(c.grade || '') + '</span>' +
      '<span class="cw-sh-cost"><i>' + cost + '코</i><b>' + ico('coin') + cost + 'G</b></span>' +
      (rec ? '<span class="cw-sh-rec">추천</span>' : '') +
      merge +
      '<span class="cw-sh-name">' + esc(c.name) + '</span>' +
      '<span class="cw-sh-chips">' +
        '<i class="el" style="--ec:' + el.color + '">' + ico(el.ico) + esc(el.name) + '</i>' +
        '<i class="dz" style="--dc:' + dz.color + '">' + ico(dz.ico) + esc(dz.name) + '</i>' +
        '<i class="rl">' + esc((ROLE_META[role.key] || ROLE_META.dealer).name) + '</i>' +
      '</span>' +
      '<span class="cw-sh-buy">' + (s.sold ? '판매 완료' : (can ? ico('coin') + ' 구매' : '골드 부족')) + '</span>' +
    '</button>';
  }
  /** 상점 팝업 — 큰 카드 5장 + 확률표 + 리롤/잠금 */
  function openShop() {
    var rates = tierRates(run), total = 0, k;
    for (k in rates) total += rates[k];
    var odds = [1, 2, 3, 4, 5].map(function (c) {
      var p = Math.round((rates[c] || 0) / total * 100);
      return '<span class="cw-odd c' + c + '"><i>' + c + '코</i>' + p + '%</span>';
    }).join('');
    var rerollCost = Math.max(1, REROLL_COST - (run.mods.rerollCut || 0));
    openOverlay(
      '<div class="cw-ov-head"><h3>' + ico('shop') + ' 상점</h3>' +
        '<span class="cw-shop-hud">' + ico('coin') + '<b>' + fmt(run.gold) + 'G</b>' +
          '<em>이자 +' + interestOf(run) + '</em><em>Lv.' + run.level + ' · 출전 ' + deployedCount(run) + '/' + deployLimit(run) + '</em></span>' +
        '<button class="cw-x" type="button" data-cw="ovclose" aria-label="닫기">' + ico('close') + '</button></div>' +
      '<div class="cw-ov-body cw-shop-body">' +
        '<div class="cw-shop-top"><span class="cw-odds">' + odds + '</span>' +
          '<span class="cw-shop-btns">' +
            '<button type="button" class="cw-btn re" data-cw="reroll"' + (run.gold < rerollCost ? ' disabled' : '') + '>' + ico('refresh') + ' 리롤 <small>' + rerollCost + 'G</small></button>' +
            '<button type="button" class="cw-btn lk' + (run.shopLocked ? ' on' : '') + '" data-cw="lock">' + ico(run.shopLocked ? 'lock' : 'unlock') + ' ' + (run.shopLocked ? '잠김' : '잠금') + '</button>' +
          '</span></div>' +
        '<div class="cw-shop-grid">' + run.shop.map(shopCardHtml).join('') + '</div>' +
        '<p class="cw-ov-note">' + ico('bulb') + ' 카드를 누르면 바로 구매합니다 — 같은 카드 <b>3장</b>이 모이면 자동으로 ★2 승급! 골드가 모자라면 <b>잠금</b>으로 상점을 유지하세요.</p>' +
      '</div>', 'shop');
    /* 튜토리얼 1단계 — 지금 눌러야 할 카드를 깜빡이게 */
    if (run.tutorial && run.tutStep === 1) {
      T(function () { var b = document.querySelector('.cw-shop-grid [data-cw="buy"]:not(.sold)'); if (b) b.classList.add('cw-tut-focus'); }, 120);
    }
  }
  /** 하단 액션 바 */
  function actionBarHtml() {
    var kind = nodeTypeAt(run.dim, run.idx);
    var km = NODE_META[kind] || NODE_META.combat;
    var label = kind === 'combat' ? '전투 시작' : kind === 'boss' ? '보스 도전' : kind === 'reward' ? '보물 열기'
      : kind === 'supply' ? '보급 열기' : (kind === 'invest' || kind === 'augment') ? '증강체 3택1' : kind === 'creep' ? '크립 시작' : '전투 시작';
    return '<div class="cw-actionbar">' +
      '<button type="button" class="cw-ab shop" data-cw="shopOpen">' + ico('shop') + '<b>상점</b>' +
        '<em>' + fmt(run.gold) + 'G · Lv.' + run.level + (run.shopLocked ? ' · 잠김' : '') + '</em></button>' +
      '<button type="button" class="cw-ab xp" data-cw="xp"' + (run.gold < XP_COST || run.level >= LEVEL_MAX ? ' disabled' : '') + '>' + ico('growth') + '<b>레벨업</b><em>' + XP_COST + 'G</em></button>' +
      '<button type="button" class="cw-ab sell' + (sellMode ? ' on' : '') + '" data-cw="sellmode">' + ico('coin') + '<b>판매</b><em>유닛 환급</em></button>' +
      '<button type="button" class="cw-ab gear" data-cw="gear">' + ico('shield') + '<b>장비</b><em>' + Object.keys(run.relics || {}).filter(function (k2) { return run.relics[k2] > 0; }).length + '개 보유</em></button>' +
      '<button type="button" class="cw-ab go" data-cw="node" style="--ec:' + km.color + '">' + ico(km.ico) + '<b>' + label + '</b><em>' + run.dim + '-' + run.idx + ' ' + km.name + '</em></button>' +
    '</div>';
  }
  function shopHtml() { return actionBarHtml(); }
  function stratBarHtml() {
    var chk = stratChecklist(run);
    if (!chk) return '';
    var st = stratById(run.strategy);
    return '<div class="cw-stratbar" style="--sc:' + st.color + '">' +
      '<span class="cw-sb-tag">' + ico('book') + ' 공략 <b>' + esc(st.name) + '</b></span>' +
      '<ol>' + chk.map(function (x, i) {
        return '<li class="' + (x.done ? 'done' : '') + '"><i>' + (x.done ? ico('check') : (i + 1)) + '</i><span>' + esc(x.label) + ' <b>' + x.have + '/' + x.need + '</b><em>' + esc(x.items.join(' · ')) + '</em></span></li>';
      }).join('') + '</ol>' +
      '<button type="button" class="cw-btn sm" data-cw="guide">바꾸기</button>' +
    '</div>';
  }
  function sideInfoHtml() {
    var kind = nodeTypeAt(run.dim, run.idx);
    var m = NODE_META[kind];
    var syn = activeSyn(run);
    var dep = deployedCount(run);
    var tips = {
      creep: '중립 몬스터 라운드 — 승리하면 골드와 기본 장비를 얻습니다.',
      augment: '증강체 3택1 — 이자 상한 · 리롤 비용 · 유대 효과 같은 판의 규칙을 바꿉니다.',
      combat: '턴 제한 안에 적을 모두 쓰러뜨리면 승리 — 기본 금화 + 이자 + 연속 보너스를 받습니다.',
      boss: '차원의 마지막 관문 — 통과하면 파티 HP를 크게 회복합니다.',
      reward: '보상 라운드 — 금화 · 경험치 · 기본 장비 중 하나를 얻습니다.',
      supply: '공동 선택 — 남은 카드/장비 중 하나를 골라 무료로 받습니다.',
      invest: '증강체 3택1 — 판의 규칙을 바꿉니다.',
      encounter: '상대 덱과의 전투 — 강할수록 보상이 커집니다.'
    };
    return '<div class="cw-side">' +
      '<div class="cw-side-head"><span>' + ico(m.ico) + ' 다음 노드</span><b style="color:' + m.color + '">' + m.name + ' ' + run.dim + '-' + run.idx + '</b></div>' +
      '<p class="cw-side-tip">' + esc(tips[kind] || '') + '</p>' +
      '<div class="cw-side-grid">' +
        '<span>출전 <b>' + dep + '/' + deployLimit(run) + '</b></span>' +
        '<span>유대 <b>' + syn.length + '</b>종</span>' +
        '<span>이자 <b>+' + interestOf(run) + '</b></span>' +
        '<span>연승 <b>' + run.streak + '</b></span>' +
      '</div>' +
      (syn.length ? '<p class="cw-side-syn">' + syn.map(function (x) { return '<span style="--ec:' + x.syn.color + '">' + ico(x.syn.ico) + esc(x.syn.name) + ' ' + x.lv + '</span>'; }).join('') + '</p>' : '') +
    '</div>';
  }
  function ctaHtml() {
    var kind = nodeTypeAt(run.dim, run.idx);
    var m = NODE_META[kind];
    var label = kind === 'combat' ? '전투 시작' : kind === 'boss' ? '보스 도전' : kind === 'reward' ? '보물 상자 열기'
      : kind === 'supply' ? '보급 상자 열기' : (kind === 'invest' || kind === 'augment') ? '증강체 3택1' : kind === 'creep' ? '크립 라운드 시작' : '전투 시작';
    return '<div class="cw-cta">' +
      '<button type="button" class="cw-go" data-cw="node">' + ico(m.ico) + ' ' + run.dim + '-' + run.idx + ' · ' + label + '</button>' +
      '<span class="cw-go-sub">' + (kind === 'boss' ? '스테이지의 마지막 관문 — 파티 HP를 크게 회복합니다'
        : kind === 'creep' ? '중립 몬스터 — 가볍게 이기고 유닛·기본 장비·골드를 챙기세요'
        : (kind === 'invest' || kind === 'augment') ? '실버 · 골드 · 프리즘 3장 중 하나를 골라 판의 규칙을 바꿉니다'
        : '이 라운드를 통과하면 금화 이자와 연속 보너스를 받습니다') + '</span>' +
    '</div>';
  }
  function logHtml() {
    var list = (run.log || []).slice(0, 4);
    if (!list.length) return '<div class="cw-log"><span class="cw-log-empty">' + ico('bulb') + ' 상점에서 카드를 고용하고 전방/후방에 배치해 보세요.</span></div>';
    return '<div class="cw-log">' + list.map(function (l) { return '<span class="cw-log-li">' + esc(l.text) + '</span>'; }).join('') + '</div>';
  }

  function render() {
    if (!root || !run) return;
    /* 열려 있던 오버레이(공략·장비·유닛·보상)는 그대로 유지 — 다시 그려도 닫히지 않게 */
    var keep = null;
    var oldOv = root.querySelector('#cwOverlay');
    if (oldOv && !oldOv.hidden && oldOv.innerHTML.trim()) keep = { html: oldOv.innerHTML, cls: oldOv.className };
    root.classList.toggle('tut-on', !!(run.tutorial && run.tutStep));
    root.innerHTML =
      '<div class="cw-top">' + hudHtml() + '</div>' +
      stratBarHtml() +
      '<div class="cw-main">' +
        synColumnHtml() +
        '<div class="cw-center">' + boardHtml() + benchHtml() + '</div>' +
        '<aside class="cw-side">' + sideInfoHtml() + ctaHtml() + logHtml() + '</aside>' +
      '</div>' +
      '<div class="cw-dock">' + actionBarHtml() + '</div>' +
      '<div class="cw-overlay" id="cwOverlay" hidden></div>' +
      '<div class="cw-tut" id="cwTut" hidden></div>';
    overlay = $('#cwOverlay');
    tutEl = $('#cwTut');
    if (keep && overlay) {
      overlay.hidden = false;
      overlay.className = keep.cls;
      overlay.innerHTML = keep.html;
    }
    bindActions();
    /* 전투 중이면 아레나를 다시 붙여 둡니다 (다시 그려도 전투가 사라지지 않게) */
    if (battle && battle.running && !battle.done) renderBattle();
    renderTutorial();
    if (run.phase === 'battle' && battle) renderBattle();
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  동작 — 상점 · 배치 · 판매 · 장비
   * ==================================================================== */
  function arenaHostEl() {
    var host = document.getElementById('cwArena');
    if (!host) {
      host = document.createElement('div');
      host.id = 'cwArena';
      host.className = 'cw-arena-host';
      host.hidden = true;
      document.body.appendChild(host);
    }
    return host;
  }
  function onDelegated(ev) {
    var container = ev.currentTarget;
    var t = ev.target;
    while (t && t !== container && !t.getAttribute) t = t.parentNode;
    var btn = t && t.closest ? t.closest('[data-cw]') : null;
    if (!btn || !container.contains(btn)) return;
    handleAct(btn);
  }
  function handleAct(btn) {
      var act = btn.getAttribute('data-cw');
      if (act === 'unit') { onUnitClick(btn.getAttribute('data-uid')); return; }
      if (act === 'slot') { onSlotClick(btn.getAttribute('data-slot')); return; }
      if (act === 'buy') { onBuy(Number(btn.getAttribute('data-i'))); return; }
      if (act === 'reroll') { onReroll(); return; }
      if (act === 'lock') { run.shopLocked = !run.shopLocked; ui('tab'); saveRun(); render(); return; }
      if (act === 'xp') {
        if (buyXp(run)) {
          if (run.tutorial) { run.tutXp = true; tutAdvanceCheck(); }
          saveRun(); render();
        }
        return;
      }
      if (act === 'sellmode') { sellMode = !sellMode; ui('tab'); render(); return; }
    if (act === 'howto') { openHowto(); return; }
      if (act === 'shopOpen') { openShop(); return; }
    if (act === 'node') { enterNode(); return; }
      if (act === 'guide') { openGuide(guideTab); return; }
      if (act === 'guide-syn') { openGuide('syn'); return; }
      if (act === 'guide-gear') { openGuide('gear'); return; }
      if (act === 'guide-strat') { openGuide('strat'); return; }
      if (act === 'gear') { openGear(); return; }
      if (act === 'tut') { startTutorial(true); return; }
      if (act === 'exit') { askExit(); return; }
      if (act === 'exitStay') { exitStay(); return; }
      if (act === 'exitGiveUp') { exitGiveUp(); return; }
      if (act === 'ovclose') { closeOverlay(); return; }
      if (act.indexOf('strat:') === 0) { applyStrategy(act.slice(6)); return; }
      if (act.indexOf('craft:') === 0) { craftRelic(act.slice(6)); return; }
      if (act.indexOf('equip:') === 0) { beginEquip(act.slice(6)); return; }
      if (act.indexOf('unequip:') === 0) { unequipRelic(act.slice(8)); return; }
      if (act.indexOf('sell:') === 0) { sellUnit(act.slice(5)); return; }
      if (act === 'invReroll') { run.invRerolled = true; openInvest(true); return; }
      if (act.indexOf('invest:') === 0) { takeInvest(act.slice(7)); return; }
      if (act.indexOf('pick:') === 0) { takeSupply(act.slice(5)); return; }
      if (act === 'rewardOpen') { openRewardCapsule(); return; }
      if (act === 'encounter') { startEncounter(Number(btn.getAttribute('data-d'))); return; }
      if (act === 'battleSkip') { battleSkip(); return; }
      if (act === 'battleFast') { toggleFast(); return; }
      if (act === 'battleSpd') { setSpeed(Number(btn.getAttribute('data-spd')) || 1); return; }
      if (act === 'battleNext') { battleContinue(); return; }
      if (act === 'settleClose') { settleClose(); return; }
      if (act === 'tutNext') { tutNext(true); return; }
      if (act === 'tutSkip') { tutNext(true); return; }
      if (act === 'tutReplay') { startTutorial(true); return; }
  }
  function bindActions() {
    if (!root || root.__cwBound) return;
    root.__cwBound = true;
    root.addEventListener('click', onDelegated);
    var host = arenaHostEl();
    if (host && !host.__cwAct) { host.__cwAct = true; host.addEventListener('click', onDelegated); }
  }

  function benchFreeSlots(r) { return zoneCap('bench') - zoneUsed(r, 'bench'); }
  function onBuy(i) {
    var reopen = !!(overlay && overlay.className.indexOf('shop') >= 0);
    var s = run.shop[i];
    if (!s || s.sold || !s.cardId) return;
    var c = CARD(s.cardId);
    var cost = costOf(c);
    if (run.gold < cost) { toast('금화가 부족해요 (필요 ' + cost + ')', 'warn'); ui('off'); return; }
    var same = countOf(run, s.cardId, 1);
    if (benchFreeSlots(run) <= 0 && same < 2) { toast('대기석이 가득 찼어요 — 유닛을 팔거나 배치해 주세요', 'warn'); return; }
    run.gold -= cost;
    s.sold = true;
    addUnit(run, s.cardId);
    ui('on');
    if (run.tutorial && run.tutStep === 1 && countOf(run, s.cardId, 2) >= 1) { /* 합체 완료 */ }
    saveRun(); render();
    if (run.tutorial) tutAdvanceCheck();
    /* 상점 팝업을 열어 둔 채 샀다면 팝업을 새 상태로 다시 그립니다 */
    if (reopen && (!run.tutorial || run.tutStep === 1)) openShop();
  }
  function onReroll() {
    var cost = Math.max(1, REROLL_COST - (run.mods.rerollCut || 0));
    if (run.gold < cost) { toast('금화가 부족해요', 'warn'); return; }
    run.gold -= cost;
    run.rerolls = (run.rerolls || 0) + 1;
    run.shop = rollShop(run, 5);
    run.shopLocked = false;
    ui('tab');
    saveRun(); render();
  }
  function onUnitClick(uid) {
    var u = unitById(run, uid);
    if (!u) return;
    if (sellMode) {
      var cost = costOf(CARD(u.cardId)) || 1;
      var refund = Math.max(1, Math.round(cost * Math.pow(3, u.star - 1)) - (u.star > 1 ? 1 : 0));
      (u.relics || []).forEach(function (rid) {
        var rl = RELIC_BY_ID[rid];
        if (rl) { run.basics[rl.a] = (run.basics[rl.a] || 0) + 1; run.basics[rl.b] = (run.basics[rl.b] || 0) + 1; }
      });
      run.units = run.units.filter(function (x) { return x.uid !== uid; });
      run.gold += refund;
      addLog(run, '판매 — ' + cardName(u.cardId) + ' · +' + refund + '골드');
      toast(cardName(u.cardId) + ' 판매 · +' + refund + '골드', 'gold');
      ui('coin');
      saveRun(); render();
      return;
    }
    if (pendingEquipRelic) {
      equipRelicTo(pendingEquipRelic, uid);
      pendingEquipRelic = null;
      return;
    }
    if (selectedUid === uid) { openUnitSheet(u); return; }
    selectedUid = uid;
    ui('tap');
    render();
  }
  function onSlotClick(ref) {
    if (!selectedUid) { toast('먼저 유닛을 눌러 선택해 주세요', 'warn'); return; }
    var u = unitById(run, selectedUid);
    if (!u) return;
    var toBench = String(ref).indexOf('bench') === 0;
    if (toBench) {
      u.zone = 'bench'; u.slot = Number(String(ref).split('-')[1]) || 0;
      placeBenchSlot(u);
    } else {
      var slot = clamp(Number(ref) || 0, 0, BOARD_MAX - 1);
      if (u.zone !== 'board' && deployedCount(run) >= deployLimit(run)) {
        toast('출전 한도 Lv.' + deployLimit(run) + ' — [경험치]로 레벨을 올리면 더 많이 나갈 수 있어요', 'warn');
        return;
      }
      var occ = slotUnit(slot);
      if (occ && occ.uid !== u.uid) { occ.zone = u.zone === 'board' ? 'board' : 'bench'; occ.slot = u.slot; }
      u.zone = 'board'; u.slot = slot;
    }
    closeOverlay();
    ui('on');
    addLog(run, (toBench ? '대기석으로 이동' : '전장 ' + (Math.floor(u.slot / BOARD_COLS) + 1) + '번째 줄 배치') + ' — ' + cardName(u.cardId));
    saveRun(); render();
    if (run.tutorial) tutAdvanceCheck();
  }
  /** 대기석 슬롯 재정렬 — index 순서 유지 */
  function placeBenchSlot(unit) {
    var others = run.units.filter(function (x) { return x.zone === 'bench' && x.uid !== unit.uid; })
      .sort(function (a, b) { return (a.slot || 0) - (b.slot || 0); });
    others.splice(clamp(unit.slot || 0, 0, others.length), 0, unit);
    others.forEach(function (x, i) { x.slot = i; });
  }
  function firstFreeBoardSlot(r) {
    for (var i = 0; i < BOARD_MAX; i++) if (!slotUnit.call(null, i)) return i;
    return -1;
  }
  function sellUnit(uid) {
    var u = unitById(run, uid);
    if (!u) return;
    var cost = costOf(CARD(u.cardId)) || 1;
    var value = cost * Math.pow(3, u.star - 1);
    var refund = Math.max(1, Math.round(value) - (u.star > 1 ? 1 : 0));
    (u.relics || []).forEach(function (rid) {
      var rl = RELIC_BY_ID[rid];
      if (rl) {
        /* 유물은 분해되어 기본 장비 2개로 돌아옵니다 */
        run.basics[rl.a] = (run.basics[rl.a] || 0) + 1;
        run.basics[rl.b] = (run.basics[rl.b] || 0) + 1;
      }
    });
    run.units = run.units.filter(function (x) { return x.uid !== uid; });
    run.gold += refund;
    selectedUid = null;
    addLog(run, '판매 — ' + cardName(u.cardId) + ' · +' + refund + '골드');
    ui('close');
    closeOverlay();
    saveRun(); render();
  }
  function equipRelicTo(rid, uid) {
    var u = unitById(run, uid);
    var rl = RELIC_BY_ID[rid];
    if (!u || !rl) return;
    if ((run.relics[rid] || 0) <= 0) { toast('보유한 유물이 없어요', 'warn'); return; }
    if ((u.relics || []).length >= 2) { toast('유물은 유닛당 2개까지 장착할 수 있어요', 'warn'); return; }
    u.relics = u.relics || [];
    u.relics.push(rid);
    run.relics[rid] -= 1;
    if (run.relics[rid] <= 0) delete run.relics[rid];
    addLog(run, '장착 — ' + rl.name + ' → ' + cardName(u.cardId));
    ui('on');
    saveRun(); render();
    openGear();
    if (run.tutorial) tutAdvanceCheck();
  }
  function unequipRelic(uid) {
    var u = unitById(run, uid);
    if (!u) return;
    var rid = (u.relics || []).pop();
    if (!rid) return;
    run.relics[rid] = (run.relics[rid] || 0) + 1;
    ui('off');
    saveRun(); render();
    openUnitSheet(u);
  }
  function craftRelic(relicId) {
    var rl = RELIC_BY_ID[relicId];
    if (!rl) return;
    if ((run.basics[rl.a] || 0) < 1 || (run.basics[rl.b] || 0) < 1) {
      if (!(rl.a === rl.b && (run.basics[rl.a] || 0) >= 2)) { toast('기본 장비가 부족해요', 'warn'); return; }
    }
    if (rl.a === rl.b && (run.basics[rl.a] || 0) < 2) { toast('같은 기본 장비 2개가 필요해요', 'warn'); return; }
    run.basics[rl.a] -= 1;
    run.basics[rl.b] -= 1;
    if (run.basics[rl.a] <= 0) delete run.basics[rl.a];
    if (run.basics[rl.b] <= 0) delete run.basics[rl.b];
    run.relics[relicId] = (run.relics[relicId] || 0) + 1;
    addLog(run, '합성 — ' + rl.name + ' 완성!');
    sfx('special');
    ui('gold');
    saveRun(); render();
    openGear();
  }
  function pendingEquipBegin(rid) { beginEquip(rid); }
  var pendingEquipRelic = null;
  function beginEquip(rid) {
    if (!RELIC_BY_ID[rid]) return;
    if ((run.relics[rid] || 0) <= 0) { toast('보유한 유물이 없어요', 'warn'); return; }
    closeOverlay();
    pendingEquipRelic = rid;
    toast(RELIC_BY_ID[rid].name + ' — 장착할 캐릭터를 보드나 대기석에서 눌러 주세요', 'gold');
    markEquipTargets();
  }
  function markEquipTargets() {
    $$('.cw-unit').forEach(function (el) { el.classList.add('is-eqtarget'); });
  }
  function applyStrategy(id) {
    if (run.strategy === id) {
      run.strategy = null;
      toast('공략을 해제했어요');
    } else {
      run.strategy = id;
      var st = stratById(id);
      toast('📖 공략 적용 — ' + (st ? st.name : '') + ' · 상점 추천 카드가 반짝입니다', 'gold');
      ui('gold');
    }
    saveRun(); render();
    openGuide(guideTab);
    if (run.tutorial) tutAdvanceCheck();
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  오버레이 (공략 · 장비 · 유닛 · 보상 · 조우 · 투자 · 보급 · 결산)
   * ==================================================================== */
  function openOverlay(html, cls) {
    overlay = $('#cwOverlay') || overlay;
    if (!overlay) return;
    overlay.hidden = false;
    overlay.className = 'cw-overlay' + (cls ? ' ' + cls : '');
    overlay.innerHTML = '<div class="cw-ov-card" role="dialog" aria-modal="true">' + html + '</div>';
    overlay.scrollTop = 0;
    ui('open');
  }
  function closeArena() {
    var h = document.getElementById('cwArena');
    if (h) { h.hidden = true; h.innerHTML = ''; }
  }
  function closeOverlay() {
    pendingEquipRelic = null;
    overlay = $('#cwOverlay') || overlay;
    if (overlay) { overlay.hidden = true; overlay.innerHTML = ''; }
    /* 전투 중이 아니면 아레나 레이어도 정리 */
    if (!battle || battle.done || !battle.running) closeArena();
    overlay = $('#cwOverlay') || overlay;
  }

  /* ── ❓ 하는 법 — 처음 하는 사람을 위한 한눈 가이드 ─────────────────────── */
  function openHowto() {
    var rates = tierRates(run), total = 0, k;
    for (k in rates) total += rates[k];
    var oddRows = [1, 2, 3, 4, 5].map(function (c) {
      var pct = Math.round((rates[c] || 0) / total * 100);
      return '<li><b>' + c + '코스트</b><span class="cw-how-bar"><i style="width:' + pct + '%"></i></span><em>' + pct + '%</em></li>';
    }).join('');
    openOverlay(
      '<div class="cw-ov-head"><h3>' + ico('bulb') + ' 성운 화폐전쟁 하는 법</h3>' +
        '<button class="cw-x" type="button" data-cw="ovclose" aria-label="닫기">' + ico('close') + '</button></div>' +
      '<div class="cw-ov-body cw-how">' +
        '<section class="cw-how-sec"><h4>' + ico('target') + ' 1. 목표</h4>' +
          '<p>파티 HP <b>100</b>으로 시작해 <b>1차원 6 · 2차원 7 · 3차원 7 라운드</b>를 지나 최종 보스를 쓰러뜨리면 클리어! 전투에서 지면 HP가 줄고, <b>HP가 0이 되면 결산</b>됩니다. 진도에 따라 <b>은하옥</b>과 <b>성운 크레딧</b>을 받아요.</p></section>' +
        '<section class="cw-how-sec"><h4>' + ico('shop') + ' 2. 상점 · 골드 · 이자</h4>' +
          '<p>라운드마다 상점 5칸이 새로 열립니다. 카드를 사면 <b>대기석</b>으로 들어가고, 원하는 카드가 있는데 골드가 모자라면 <b>' + ico('lock') + ' 잠금</b>으로 다음 라운드까지 상점을 붙잡아 두세요. <b>' + ico('refresh') + ' 리롤</b>은 2골드.</p>' +
          '<ul class="cw-how-list">' +
            '<li>' + ico('coin') + ' 이자 — <b>10골드당 +1</b>, 최대 <b>+5</b> (50골드를 남기면 매 라운드 +5)</li>' +
            '<li>' + ico('fire') + ' 연승 / ' + ico('snow') + ' 연패 — 2연속 +1 · 4연속 +2 · 5연속 이상 +3</li>' +
            '<li>' + ico('growth') + ' 경험치 구매(4골드) → <b>레벨 = 전장에 올릴 수 있는 인원</b></li>' +
            '<li>' + ico('coin') + ' 판매 — 상점의 <b>판매</b> 버튼을 켜고 유닛을 누르면 즉시 골드 회수</li>' +
          '</ul></section>' +
        '<section class="cw-how-sec"><h4>' + ico('users') + ' 3. 배치 · 3장 합체</h4>' +
          '<p>전장은 <b>전방 4칸</b>(근접·탱커)과 <b>후방 6칸</b>(딜러·서포터), 아래 <b>대기석 9칸</b>입니다. 유닛을 눌러 선택하고 칸을 누르면 이동해요. 카드마다 잘 맞는 자리에 놓으면 <b>역량 강화 +18%</b>, 어긋나면 경고가 뜹니다.</p>' +
          '<p>같은 카드 <b>3장 → ★2</b>, ★2 3장 → <b>★3</b>으로 자동 합체됩니다. 능력치가 크게 오르니 자주 쓰는 카드는 3장씩 모아 보세요.</p></section>' +
        '<section class="cw-how-sec"><h4>' + ico('moon') + ' 4. 유대 — 성흔 · 속성</h4>' +
          '<p>카드마다 <b>성흔</b>와 <b>속성</b>이 하나씩 있습니다. 같은 성흔나 속성을 <b>2 / 4 / 6명</b> 모으면 유대가 켜져 파티 전체가 강해져요. 왼쪽 위 칩에서 지금 켜진 유대를 확인하세요.</p>' +
          '<p>뭘 모아야 할지 모르겠다면 상단 <b>📖 시너지·공략</b>에서 추천 공략을 <b>[공략 적용]</b> — 상점의 필요한 카드가 노랗게 반짝이고, 만들 장비와 장착할 캐릭터가 체크리스트로 표시됩니다.</p></section>' +
        '<section class="cw-how-sec"><h4>' + ico('shield') + ' 5. 장비 · 증강체</h4>' +
          '<p>크립·보물 라운드에서 얻은 <b>기본 장비 2개</b>를 합치면 <b>고급 유물</b>이 됩니다(장비 창). 유닛당 2개까지 장착되고, 공략에 맞는 조합에는 <b>추천</b> 배지가 붙어요.</p>' +
          '<p><b>2-1 · 3-1</b>의 <b>증강체</b>는 실버 · 골드 · 프리즘 3장 중 하나를 고르는 카드로, 이자 상한 · 리롤 비용 · 유대 효과 같은 판의 규칙을 바꿉니다.</p></section>' +
        '<section class="cw-how-sec"><h4>' + ico('chart') + ' 6. 레벨별 코스트 등장 확률</h4>' +
          '<ul class="cw-how-odds">' + oddRows + '</ul>' +
          '<p class="cw-how-note">레벨이 오르면 비싼 카드가 더 자주 나옵니다. 지금 Lv.' + run.level + ' 기준입니다.</p></section>' +
        '<div class="cw-how-acts">' +
          (cwState().seenTut ? '' : '<button type="button" class="cw-btn on" data-cw="tut">' + ico('graduation') + ' 튜토리얼로 직접 배우기</button>') +
          '<button type="button" class="cw-btn" data-cw="ovclose">닫기</button>' +
        '</div>' +
      '</div>', 'howto');
  }

  /* ── 📖 시너지·공략 가이드 ─────────────────────────────────────────────── */
  var guideTab = 'syn';
  function openGuide(tab) {
    if (tab) guideTab = tab;
    var best = null, bestScore = -1;
    STRATS.forEach(function (st) {
      var sc = stratScore(run, st);
      if (sc > bestScore) { bestScore = sc; best = st.id; }
    });
    var body = '';
    if (guideTab === 'syn') body = guideSynHtml();
    else if (guideTab === 'gear') body = guideGearHtml();
    else body = guideStratHtml(best);
    openOverlay(
      '<div class="cw-ov-head">' +
        '<h3>' + ico('book') + ' 시너지 · 공략 가이드</h3>' +
        '<button class="cw-x" type="button" data-cw="ovclose" aria-label="닫기">' + ico('close') + '</button>' +
      '</div>' +
      '<div class="cw-tabs">' +
        '<button type="button" class="' + (guideTab === 'syn' ? 'on' : '') + '" data-cw="guide">' + ico('sparkle') + ' 유대 도감</button>' +
        '<button type="button" class="' + (guideTab === 'gear' ? 'on' : '') + '" data-cw="guide-gear">' + ico('shield') + ' 장비 조합표</button>' +
        '<button type="button" class="' + (guideTab === 'strat' ? 'on' : '') + '" data-cw="guide-strat">' + ico('compass') + ' 추천 공략</button>' +
      '</div>' +
      '<div class="cw-ov-body">' + body + '</div>',
      'guide');
  }
  function guideSynHtml() {
    var syn = synergyOf(run);
    var dep = run.units.filter(function (u) { return u.zone !== 'bench'; });
    return '<p class="cw-ov-note">' + ico('bulb') + ' 같은 유대 유닛을 <b>2 / 4 / 6명</b> 배치하면 단계가 올라갑니다. 지금 배치된 유닛 기준으로 활성 단계가 빛납니다.</p>' +
      '<h4 class="cw-ov-h">' + ico('sparkle') + ' 속성 · 포지션 유대</h4>' +
      '<div class="cw-syn-list">' + SYN.map(function (s) {
        var x = syn.list.filter(function (y) { return y.syn.id === s.id; })[0];
        var cards = allCards().filter(function (c) {
          if (s.kind === 'elem') return elementOf(c).key === s.key;
          if (s.kind === 'zone') return (roleOf(c).key === 'dealer' || roleOf(c).key === 'sub') === (s.key === 'front');
          return true;
        });
        var names = cards.slice(0, 6).map(function (c) { return c.name; });
        return '<div class="cw-syn-card' + (x.lv ? ' on' : '') + '" style="--ec:' + s.color + '">' +
          '<div class="cw-syn-h"><i>' + ico(s.ico) + '</i><b>' + esc(s.name) + '</b><em>' + x.count + '명' + (x.lv ? ' · ' + x.lv + '단계' : (x.next ? ' / ' + x.next + '명 필요' : '')) + '</em></div>' +
          '<p>' + esc(s.desc) + '</p>' +
          '<ul class="cw-syn-tiers">' + s.tiers.map(function (t, i) {
            return '<li class="' + (x.lv > i ? 'on' : '') + '"><b>' + t + '명</b> ' + esc(s.tiers_desc[i]) + '</li>';
          }).join('') + '</ul>' +
          '<p class="cw-syn-cards">' + esc(names.join(' · ')) + (cards.length > 6 ? ' 외 ' + (cards.length - 6) + '장' : '') + '</p>' +
        '</div>';
      }).join('') + '</div>' +
      '<h4 class="cw-ov-h">' + ico('moon') + ' 성흔 유대 — 카드마다 새겨진 별자리</h4>' +
      '<div class="cw-syn-list">' + syn.list.filter(function (x) { return x.syn.kind === 'destiny'; }).map(function (x) {
        var s = x.syn;
        var cards = allCards().filter(function (c) { return destinyOfCard(c).key === s.key; });
        var names = cards.slice(0, 6).map(function (c) { return c.name; });
        return '<div class="cw-syn-card' + (x.lv ? ' on' : '') + '" style="--ec:' + s.color + '">' +
          '<div class="cw-syn-h"><i>' + ico(s.ico) + '</i><b>' + esc(s.name) + '</b><em>' + x.count + '명' + (x.lv ? ' · ' + x.lv + '단계' : (x.next ? ' / ' + x.next + '명 필요' : '')) + '</em></div>' +
          '<p>' + esc(s.desc) + '</p>' +
          '<ul class="cw-syn-tiers">' + s.tiers.map(function (t, i) {
            return '<li class="' + (x.lv > i ? 'on' : '') + '"><b>' + t + '명</b> ' + esc(s.tiers_desc[i]) + '</li>';
          }).join('') + '</ul>' +
          '<p class="cw-syn-cards">' + esc(names.join(' · ')) + (cards.length > 6 ? ' 외 ' + (cards.length - 6) + '장' : '') + '</p>' +
        '</div>';
      }).join('') + '</div>' +
      '<p class="cw-ov-note">배치된 유닛 ' + dep.length + '명 · 전방 ' + syn.front + ' / 후방 ' + syn.back + '</p>';
  }
  function guideGearHtml() {
    var inv = Object.keys(run.basics).map(function (k) { return BASIC_BY_ID[k] ? '<span class="cw-inv-chip">' + ico(BASIC_BY_ID[k].ico) + ' ' + esc(BASIC_BY_ID[k].name) + ' <b>×' + run.basics[k] + '</b></span>' : ''; }).join('');
    return '<p class="cw-ov-note">' + ico('bulb') + ' 기본 장비 2개를 합치면 고급 유물이 됩니다. 보유: ' + (inv || '<i>없음</i>') + '</p>' +
      '<div class="cw-recipes">' + RELICS.map(function (r) {
        var haveA = run.basics[r.a] || 0, haveB = run.basics[r.b] || 0;
        var can = (r.a === r.b) ? haveA >= 2 : (haveA >= 1 && haveB >= 1);
        var have = (run.relics[r.id] || 0);
        var rec = run.strategy && stratById(run.strategy) && stratById(run.strategy).relic === r.id;
        return '<div class="cw-recipe' + (rec ? ' is-rec' : '') + '">' +
          '<div class="cw-rc-top"><i style="color:' + r.color + '">' + ico(r.ico) + '</i><b>' + esc(r.name) + '</b>' + (rec ? '<em class="cw-badge">추천</em>' : '') + '</div>' +
          '<p class="cw-rc-mods">' + esc(r.desc) + '</p>' +
          '<div class="cw-rc-need">' + ico(BASIC_BY_ID[r.a].ico) + esc(BASIC_BY_ID[r.a].name) + ' ×1 + ' + ico(BASIC_BY_ID[r.b].ico) + esc(BASIC_BY_ID[r.b].name) + ' ×1</div>' +
          '<div class="cw-rc-act">' +
            '<button type="button" class="cw-btn sm" data-cw="craft:' + r.id + '"' + (can ? '' : ' disabled') + '>' + ico('puzzle') + ' 합성</button>' +
            (have ? '<button type="button" class="cw-btn sm' + (rec ? ' rec' : '') + '" data-cw="equip:' + r.id + '">' + ico('tap') + ' 장착 <b>×' + have + '</b></button>' : '') +
          '</div>' +
        '</div>';
      }).join('') + '</div>';
  }
  function guideStratHtml(bestId) {
    return '<p class="cw-ov-note">' + ico('bulb') + ' 지금 보드·대기석에 가장 잘 맞는 공략에는 <b>추천</b> 배지가 붙습니다. [공략 적용]을 켜면 상점·대기석에 필요한 카드가 반짝이고, 위 체크리스트가 실시간으로 갱신됩니다.</p>' +
      '<div class="cw-strats">' + STRATS.map(function (st) {
        var on = run.strategy === st.id;
        var rec = bestId === st.id;
        var sc = stratScore(run, st);
        var chk = stratChecklist({ units: run.units, basics: run.basics, relics: run.relics, strategy: st.id, mods: run.mods });
        return '<div class="cw-strat' + (on ? ' on' : '') + '" style="--sc:' + st.color + '">' +
          '<div class="cw-st-h"><i>' + ico(st.ico) + '</i><b>' + esc(st.name) + '</b>' + (rec ? '<em class="cw-badge rec">추천</em>' : '') + '<span class="cw-st-tag">' + esc(st.tag) + '</span></div>' +
          '<p class="cw-st-sum">' + esc(st.summary) + '</p>' +
          '<div class="cw-st-elems">' + st.elements.map(function (k) { var e = ELEMENT_FALLBACK[k]; return '<span style="--ec:' + e.color + '">' + ico(ELEMENT_ICON[k]) + e.name + '</span>'; }).join('') +
            st.roles.map(function (k) { return '<span class="role">' + ico(ROLE_META[k].icon) + ROLE_META[k].name + '</span>'; }).join('') + '</div>' +
          '<ol class="cw-st-steps">' + st.steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>' +
          '<div class="cw-st-check">' + chk.map(function (x) {
            return '<span class="' + (x.done ? 'done' : '') + '">' + (x.done ? ico('check') : ico('warn')) + ' ' + esc(x.items.join('·')) + ' <b>' + x.have + '/' + x.need + '</b></span>';
          }).join('') + '</div>' +
          '<button type="button" class="cw-btn' + (on ? ' on' : ' solid') + '" data-cw="strat:' + st.id + '">' + (on ? ico('check') + ' 공략 적용됨 · 해제' : ico('target') + ' 공략 적용') + '</button>' +
        '</div>';
      }).join('') + '</div>';
  }

  /* ── 장비(유물) 창 ─────────────────────────────────────────────────────── */
  function openGear() {
    var inv = Object.keys(run.relics).filter(function (k) { return run.relics[k] > 0; });
    var basics = Object.keys(run.basics).filter(function (k) { return run.basics[k] > 0 && BASIC_BY_ID[k]; });
    var st = run.strategy ? stratById(run.strategy) : null;
    openOverlay(
      '<div class="cw-ov-head"><h3>' + ico('shield') + ' 장비 · 유물</h3>' +
        '<button class="cw-x" type="button" data-cw="ovclose" aria-label="닫기">' + ico('close') + '</button></div>' +
      '<div class="cw-ov-body">' +
        '<div class="cw-gear-sec"><h4>' + ico('gem') + ' 기본 장비 <em>' + (basics.length ? '' : '없음') + '</em></h4>' +
          '<div class="cw-basic-row">' + (basics.length ? basics.map(function (k) {
            var b = BASIC_BY_ID[k];
            var want = st && st.basics.indexOf(k) >= 0;
            return '<span class="cw-basic' + (want ? ' is-rec' : '') + '">' + ico(b.ico) + '<b>' + esc(b.name) + '</b><em>×' + run.basics[k] + '</em><i>' + esc(b.desc) + '</i>' + (want ? '<span class="cw-badge">추천</span>' : '') + '</span>';
          }).join('') : '<span class="cw-empty">보상·보급 노드에서 기본 장비를 얻을 수 있어요</span>') + '</div>' +
        '</div>' +
        '<div class="cw-gear-sec"><h4>' + ico('brightstar') + ' 보유 유물 <em>' + (inv.length ? '' : '없음') + '</em></h4>' +
          '<div class="cw-basic-row">' + (inv.length ? inv.map(function (k) {
            var r = RELIC_BY_ID[k];
            return '<span class="cw-basic relic' + (st && st.relic === k ? ' is-rec' : '') + '">' + ico(r.ico) + '<b>' + esc(r.name) + '</b><em>×' + run.relics[k] + '</em><i>' + esc(r.desc) + '</i>' +
              '<button type="button" class="cw-btn sm" data-cw="equip:' + k + '">' + ico('tap') + ' 장착</button></span>';
          }).join('') : '<span class="cw-empty">기본 장비 2개를 합성해 유물을 만드세요</span>') + '</div>' +
        '</div>' +
        '<div class="cw-gear-sec"><h4>' + ico('puzzle') + ' 합성 조합표</h4>' + guideGearHtml() + '</div>' +
        '<div class="cw-gear-sec"><h4>' + ico('users') + ' 장착 현황</h4>' + gearEquippedHtml() + '</div>' +
      '</div>', 'gear');
  }
  function gearEquippedHtml() {
    var list = run.units.filter(function (u) { return (u.relics || []).length; });
    if (!list.length) return '<p class="cw-empty">아직 장착한 유물이 없어요 — 유물을 고르고 [장착] 후 캐릭터를 눌러 주세요.</p>';
    return '<div class="cw-eqlist">' + list.map(function (u) {
      var st = run.strategy ? stratById(run.strategy) : null;
      var rec = st && (u.relics || []).indexOf(st.relic) >= 0;
      return '<span class="cw-eqrow' + (rec ? ' is-rec' : '') + '">' + ico('user') + '<b>' + esc(cardName(u.cardId)) + '</b><em>' + (u.relics || []).map(function (rid) { return esc(RELIC_BY_ID[rid] ? RELIC_BY_ID[rid].name : rid); }).join(' · ') + '</em>' + (rec ? '<span class="cw-badge">추천 장착</span>' : '') + '</span>';
    }).join('') + '</div>';
  }

  /* ── 유닛 상세 ─────────────────────────────────────────────────────────── */
  function openUnitSheet(u) {
    var c = CARD(u.cardId);
    var t = unitStats(u);
    var el = t.element, role = t.role;
    var rowTxt = u.zone === 'bench' ? '대기석에 있어요 — 전장으로 드래그해 배치하세요'
      : (Math.floor((u.slot || 0) / BOARD_COLS) === 0 ? '앞줄 — 적의 공격을 먼저 받아냅니다'
      : (Math.floor((u.slot || 0) / BOARD_COLS) === 1 ? '중간줄 — 균형 잡힌 자리' : '뒷줄 — 안전하게 스킬을 사용합니다'));
    var grow = t.growth;
    openOverlay(
      '<div class="cw-ov-head"><h3>' + ico('card') + ' ' + esc(c ? c.name : '?') + '</h3>' +
        '<button class="cw-x" type="button" data-cw="ovclose" aria-label="닫기">' + ico('close') + '</button></div>' +
      '<div class="cw-ov-body">' +
        '<div class="cw-sheet">' +
          '<div class="cw-sheet-art">' + artHtml(c, 'cw-sheet-img') + '</div>' +
          '<div class="cw-sheet-tx">' +
            '<p class="cw-sheet-badges">' +
              '<span class="chip" style="--ec:' + el.color + '">' + ico(el.ico) + ' ' + esc(el.name) + '</span>' +
              '<span class="chip role">' + ico(role.icon) + ' ' + esc(role.name) + '</span>' +
              '<span class="chip star">' + STAR_NAME[u.star] + '</span>' +
              '<span class="chip cost">' + ico('coin') + ' ' + t.cost + '코스트</span>' +
              (c ? '<span class="chip dz" style="--ec:' + destinyOfCard(c).color + '">' + ico(destinyOfCard(c).ico) + ' 성흔 ' + esc(destinyOfCard(c).name) + '</span>' : '') +
            '</p>' +
            '<p class="cw-sheet-fit">' + ico('check') + ' ' + esc(rowTxt) + '</p>' +
            '<dl class="cw-sheet-stats">' +
              '<div><dt>공격</dt><dd>' + fmt(Math.round(t.atk)) + '</dd></div>' +
              '<div><dt>체력</dt><dd>' + fmt(Math.round(t.hp)) + '</dd></div>' +
              '<div><dt>방어</dt><dd>' + fmt(Math.round(t.def)) + '</dd></div>' +
              '<div><dt>속도</dt><dd>' + fmt(Math.round(t.spd)) + '</dd></div>' +
            '</dl>' +
            '<p class="cw-sheet-grow">' + ico('growth') + ' 육성 계승 — 카드 Lv.' + grow.lv + ' · 강화 +' + grow.enh + ' (스탯 +' + Math.round((grow.mul - 1) * 100) + '%)' + (grow.owned ? ' · 보유 ' + grow.owned + '장' : ' · 체험판') + '</p>' +
            '<div class="cw-sheet-relics"><b>' + ico('shield') + ' 유물</b>' +
              ((u.relics || []).length ? u.relics.map(function (rid) {
                var r = RELIC_BY_ID[rid];
                return '<span class="cw-basic sm">' + ico(r.ico) + esc(r.name) + '<button type="button" class="cw-x sm" data-cw="unequip:' + esc(u.uid) + '" title="해제">' + ico('minus') + '</button></span>';
              }).join('') : '<i class="cw-empty">없음 — 장비 창에서 합성 후 장착</i>') +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="cw-sheet-acts">' +
          '<button type="button" class="cw-btn" data-cw="slot" data-zone="front">' + ico('sword') + ' 전방</button>' +
          '<button type="button" class="cw-btn" data-cw="slot" data-zone="back">' + ico('shield') + ' 후방</button>' +
          '<button type="button" class="cw-btn" data-cw="slot" data-zone="bench">' + ico('users') + ' 대기석</button>' +
          '<button type="button" class="cw-btn danger" data-cw="sell:' + esc(u.uid) + '">' + ico('coin') + ' 판매</button>' +
        '</div>' +
      '</div>', 'sheet');
    selectedUid = u.uid;
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  노드 진행
   * ==================================================================== */
  function enterNode() {
    var kind = nodeTypeAt(run.dim, run.idx);
    ui('open');
    if (kind === 'reward') { openRewardCapsule(); return; }
    if (kind === 'supply') { openSupply(); return; }
    if (kind === 'invest' || kind === 'augment') { run.invRerolled = false; openInvest(); return; }
    if (kind === 'encounter') { openEncounter(); return; }
    startBattle(kind);
  }

  function openRewardCapsule() {
    openOverlay(
      '<div class="cw-ov-head"><h3>' + ico('box') + ' 수정 캡슐</h3><button class="cw-x" type="button" data-cw="ovclose">' + ico('close') + '</button></div>' +
      '<div class="cw-ov-body cw-center">' +
        '<div class="cw-capsule" id="cwCapsule">' + ico('box') + '<i></i><i></i><i></i></div>' +
        '<p class="cw-ov-note">' + ico('bulb') + ' 캡슐을 열면 <b>금화 · 경험치 · 기본 장비</b> 중 하나를 얻습니다.</p>' +
        '<button type="button" class="cw-go" data-cw="rewardOpen">' + ico('tap') + ' 캡슐 열기</button>' +
      '</div>', 'reward');
  }
  function openRewardCapsuleNow() {
    var rng = rngOf(run, 900 + run.dim * 13 + run.idx);
    var roll = rng();
    var got = [];
    var boost = 1 + (run.mods.rewardBoost || 0);
    if (roll < 0.42) {
      var g = Math.round((6 + Math.floor(rng() * 5)) * boost);
      run.gold += g; got.push({ ico: 'coin', txt: '금화 +' + g });
    } else if (roll < 0.74) {
      var xp = 4 + Math.floor(rng() * 4);
      addXp(run, xp); got.push({ ico: 'growth', txt: '경험치 +' + xp });
    } else {
      var b = BASICS[Math.floor(rng() * BASICS.length)];
      run.basics[b.id] = (run.basics[b.id] || 0) + 1;
      got.push({ ico: b.ico, txt: '기본 장비 · ' + b.name });
    }
    addLog(run, '수정 캡슐 — ' + got.map(function (x) { return x.txt; }).join(' / '));
    ui('gold');
    closeOverlay();
    finishNode(got);
  }

  function openSupply() {
    var rng = rngOf(run, 700 + run.dim * 29 + run.idx);
    var options = [];
    for (var i = 0; i < 3; i++) {
      if (i < 2) {
        var pool = allCards().filter(function (c) { return !c.hidden; });
        var c = pick(pool, rng);
        options.push({ kind: 'card', cardId: c ? c.id : null });
      } else {
        var b = pick(BASICS, rng);
        options.push({ kind: 'basic', basicId: b.id });
      }
    }
    run.pending = options;
    saveRun();
    openOverlay(
      '<div class="cw-ov-head"><h3>' + ico('gift') + ' 보급 상자 — 1개 선택</h3><button class="cw-x" type="button" data-cw="ovclose">' + ico('close') + '</button></div>' +
      '<div class="cw-ov-body">' +
        '<div class="cw-supply">' + options.map(function (o, i) {
          if (o.kind === 'card') {
            var c = CARD(o.cardId);
            var rec = c && isRecCard(c.id);
            return '<button type="button" class="cw-sup-card' + (rec ? ' is-rec' : '') + '" data-cw="pick:' + i + '" style="--ec:' + elementOf(c).color + '">' +
              '<span class="cw-sh-art">' + artHtml(c, 'cw-sh-img') + '</span>' +
              (rec ? '<span class="cw-sh-rec">추천</span>' : '') +
              '<b>' + esc(c ? c.name : '?') + '</b><em>' + ico('coin') + costOf(c) + ' · ' + esc(elementOf(c).name) + ' · ' + esc(roleOf(c).name) + '</em>' +
            '</button>';
          }
          var b = BASIC_BY_ID[o.basicId];
          return '<button type="button" class="cw-sup-card basic" data-cw="pick:' + i + '">' +
            '<span class="cw-sup-ic">' + ico(b.ico) + '</span><b>' + esc(b.name) + '</b><em>' + esc(b.desc) + '</em></button>';
        }).join('') + '</div>' +
        '<p class="cw-ov-note">' + ico('bulb') + ' 카드는 무료로 고용되고, 기본 장비는 유물 합성 재료가 됩니다.</p>' +
      '</div>', 'supply');
  }
  function takeSupply(i) {
    var opts = run.pending || [];
    var o = opts[Number(i)];
    if (!o) return;
    var txt = '';
    if (o.kind === 'card') {
      if (benchFreeSlots(run) <= 0 && countOf(run, o.cardId, 1) < 2) { toast('대기석이 가득 찼어요', 'warn'); return; }
      addUnit(run, o.cardId);
      txt = '카드 고용 · ' + cardName(o.cardId);
    } else {
      run.basics[o.basicId] = (run.basics[o.basicId] || 0) + 1;
      txt = '기본 장비 · ' + (BASIC_BY_ID[o.basicId] || {}).name;
    }
    run.pending = null;
    ui('on');
    closeOverlay();
    finishNode([{ ico: 'gift', txt: txt }]);
  }

  function openInvest(rerolled) {
    var rng = rngOf(run, 1200 + run.dim * 31 + run.idx + (rerolled ? 77 : 0));
    var avail = shuffle(INVEST.filter(function (x) { return run.investTaken.indexOf(x.id) < 0; }), rng).slice(0, 3);
    if (avail.length < 3) avail = avail.concat(shuffle(INVEST, rng).slice(0, 3 - avail.length));
    /* 3장의 등급 — 실버 1 · 골드 1 · 프리즘 1 (섞어서) */
    var grades = ['prism', 'gold', 'silver'];
    var offers = avail.slice(0, 3).map(function (a, i) { return { aug: a, grade: grades[i] }; });
    run.pending = offers.map(function (o) { return { id: o.aug.id, grade: o.grade }; });
    saveRun();
    openOverlay(
      '<div class="cw-ov-head"><h3>' + ico('puzzle') + ' 증강체 — 3택1</h3><button class="cw-x" type="button" data-cw="ovclose">' + ico('close') + '</button></div>' +
      '<div class="cw-ov-body">' +
        '<div class="cw-inv-top">' +
          '<p class="cw-ov-note">' + ico('bulb') + ' 이번 판의 <b>규칙</b>을 바꾸는 카드입니다. 하나만 고를 수 있어요 — <b>프리즘</b>이 가장 강력합니다.</p>' +
          (run.invRerolled ? '<span class="cw-inv-done">새로고침 사용함</span>'
            : '<button type="button" class="cw-btn re sm" data-cw="invReroll">' + ico('refresh') + ' 새로고침 (1회)</button>') +
        '</div>' +
        '<div class="cw-invest">' + offers.map(function (o, i) {
          var g = AUG_GRADES[o.grade];
          return '<button type="button" class="cw-inv grade-' + g.key + '" data-cw="invest:' + o.aug.id + ':' + o.grade + '" style="--gc:' + g.color + '">' +
            '<span class="cw-inv-grade">' + ico(g.ico) + ' ' + g.name + '</span>' +
            '<i>' + ico(o.aug.ico) + '</i><b>' + esc(o.aug.name) + '</b><p>' + esc(augDesc(o.aug, o.grade)) + '</p>' +
            '<span>' + ico('check') + ' 선택</span></button>';
        }).join('') + '</div>' +
      '</div>', 'invest');
  }
  function takeInvest(spec) {
    var parts = String(spec || '').split(':');
    var id = parts[0], grade = AUG_GRADES[parts[1]] ? parts[1] : 'silver';
    var v = investById(id);
    if (!v) return;
    applyAugment(run, v, grade);
    if (run.investTaken.indexOf(id) < 0) run.investTaken.push(id);
    addLog(run, '증강체 — ' + v.name + ' (' + AUG_GRADES[grade].name + ') · ' + augDesc(v, grade));
    ui('gold');
    closeOverlay();
    finishNode([{ ico: AUG_GRADES[grade].ico, txt: AUG_GRADES[grade].name + ' 증강체 · ' + v.name + ' — ' + augDesc(v, grade) }]);
  }

  function openEncounter() {
    var diffs = [1, 2, 3, 4];
    openOverlay(
      '<div class="cw-ov-head"><h3>' + ico('compass') + ' 조우 — 난이도 선택</h3><button class="cw-x" type="button" data-cw="ovclose">' + ico('close') + '</button></div>' +
      '<div class="cw-ov-body">' +
        '<p class="cw-ov-note">' + ico('warn') + ' 어려운 조우일수록 강한 적이 나오지만 <b>보상 금화와 유물</b>이 커집니다.</p>' +
        '<div class="cw-enc">' + diffs.map(function (d) {
          var scale = (d - 1) * 0.12;
          var nm = ['수월', '보통', '까다로움', '위험'][d - 1];
          var cols = ['#7ff0b0', '#8fd4ff', '#ffd166', '#ff6b8a'][d - 1];
          return '<button type="button" class="cw-enc-card" data-cw="encounter" data-d="' + d + '" style="--dc:' + cols + '">' +
            '<b>난이도 ' + d + ' · ' + nm + '</b>' +
            '<span>적 강도 +' + Math.round(scale * 100) + '%</span>' +
            '<em>' + ico('coin') + '+' + (3 + d) + ' · ' + (d >= 3 ? '기본 장비 1개' : '경험치') + '</em>' +
          '</button>';
        }).join('') + '</div>' +
      '</div>', 'encounter');
  }
  function startEncounter(d) {
    d = clamp(Number(d) || 1, 1, 4);
    closeOverlay();
    startBattle('encounter', { diff: d });
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  전투
   * ==================================================================== */
  function startBattle(kind, extra) {
    extra = extra || {};
    if (!run.units.some(function (u) { return u.zone === 'board' || u.zone === 'front' || u.zone === 'back'; })) {
      toast('전장에 유닛을 먼저 배치해 주세요 — 대기석 유닛을 눌러 보드 칸에 놓으면 됩니다', 'warn');
      return;
    }
    var sim = simulateBattle(run, kind, { scale: extra.diff ? (extra.diff - 1) * 0.12 : 0, salt: extra.diff || 0 });
    battle = {
      kind: kind, diff: extra.diff || 0, sim: sim, pos: 0, fast: false,
      hp: {}, mhp: {}, foeHp: {}, foeMhp: {},
      maxHp: {}, maxFoe: {}, alive: {}, foeAlive: {},
      running: true, done: false, result: null
    };
    sim.allies.concat(sim.foes).forEach(function (u) {
      battle.maxHp[u.uid] = u.maxHp; battle.hp[u.uid] = u.maxHp; battle.alive[u.uid] = true;
    });
    sim.foes.forEach(function (u) { battle.maxFoe[u.uid] = u.maxHp; battle.foeHp[u.uid] = u.maxHp; battle.foeAlive[u.uid] = true; });
    run.phase = 'battle';
    saveRun();
    render();
    renderBattle();
    T(function () { stepBattle(); }, 420);
    if (run.tutorial && run.tutStep) endTutorial();
  }
  function renderBattle() {
    overlay = $('#cwOverlay') || overlay;
    if (!overlay || !battle) return;
    var sim = battle.sim;
    var kindName = NODE_META[battle.kind] ? NODE_META[battle.kind].name : '전투';
    var host = arenaHostEl();
    host.hidden = false;
    host.className = 'cw-arena-host on';
    overlay = host;
    overlay.innerHTML =
      '<div class="cw-battle" role="dialog" aria-modal="true" aria-label="전투">' +
        '<div class="cw-bt-top">' +
          '<span class="cw-bt-node">' + ico(NODE_META[battle.kind] ? NODE_META[battle.kind].ico : 'sword') + ' ' + run.dim + '-' + run.idx + ' ' + kindName + (battle.diff ? ' · 난이도 ' + battle.diff : '') + '</span>' +
          '<span class="cw-bt-turn">라운드 <b id="cwTurn">0</b> / ' + sim.limit + '</span>' +
          '<span class="cw-bt-hp">' + ico('heart') + ' 파티 HP <b id="cwParty">' + Math.round(run.hp) + '</b></span>' +
          '<span class="cw-bt-btns">' +
            '<button type="button" class="cw-btn sm spd' + (battle.fast ? '' : ' on') + '" data-cw="battleSpd" data-spd="1">1×</button>' +
            '<button type="button" class="cw-btn sm spd' + (battle.fast ? ' on' : '') + '" data-cw="battleSpd" data-spd="2">2×</button>' +
            '<button type="button" class="cw-btn sm" data-cw="battleSkip">' + ico('next') + ' 결과 보기</button>' +
          '</span>' +
        '</div>' +
        '<div class="cw-bt-arena">' +
          '<div class="cw-bt-side foe"><h4>' + ico('ogre') + ' 적 진영</h4><div class="cw-bt-row" id="cwFoes">' + sim.foes.map(foeCardHtml).join('') + '</div></div>' +
          '<div class="cw-bt-mid"><span class="cw-bt-vs" aria-hidden="true">VS</span><span id="cwBtLog" aria-live="polite">전투 준비…</span></div>' +
          '<div class="cw-bt-side ally"><h4>' + ico('users') + ' 내 진영 · 전방 ' + sim.allies.filter(function (a) { return a.zone === 'front'; }).length + ' / 후방 ' + sim.allies.filter(function (a) { return a.zone === 'back'; }).length + '</h4><div class="cw-bt-row" id="cwAllies">' + sim.allies.map(allyCardHtml).join('') + '</div></div>' +
        '</div>' +
        '<div class="cw-bt-foot"><span id="cwBtMsg">자동 전투 — 마나가 100이 되면 스킬이 자동으로 발동합니다</span></div>' +
      '</div>';
  }
  function hpBarCls(pct) { return pct > 55 ? '' : (pct > 25 ? ' mid' : ' low'); }
  function foeCardHtml(f) {
    var pct = 100;
    return '<div class="cw-bt-card foe" data-foe="' + esc(f.uid) + '" style="--ec:' + f.color + '">' +
      '<span class="cw-bt-art">' + artHtml(CARD(f.cardId), 'cw-bt-img') + '</span>' +
      '<span class="cw-bt-name">' + esc(f.name) + (f.elite ? ' <b>정예</b>' : '') + '</span>' +
      '<span class="cw-bt-bar"><i style="width:' + pct + '%" data-bar="' + esc(f.uid) + '"></i></span>' +
      '<span class="cw-bt-mana"><i style="width:0%" data-mana="' + esc(f.uid) + '"></i></span>' +
      '<span class="cw-bt-hpnum" data-hpnum="' + esc(f.uid) + '">' + fmt(f.maxHp) + '</span>' +
    '</div>';
  }
  function allyCardHtml(a) {
    return '<div class="cw-bt-card ally z' + (a.zone === 'front' ? 'f' : 'b') + '" data-ally="' + esc(a.uid) + '" style="--ec:' + a.color + '">' +
      '<span class="cw-bt-art">' + artHtml(CARD(a.cardId), 'cw-bt-img') + '</span>' +
      '<span class="cw-bt-name">' + esc(a.name) + (a.star > 1 ? ' <b>★' + a.star + '</b>' : '') + '</span>' +
      '<span class="cw-bt-bar"><i style="width:100%" data-bar="' + esc(a.uid) + '"></i></span>' +
      '<span class="cw-bt-mana"><i style="width:0%" data-mana="' + esc(a.uid) + '"></i></span>' +
      '<span class="cw-bt-hpnum" data-hpnum="' + esc(a.uid) + '">' + fmt(a.maxHp) + '</span>' +
    '</div>';
  }
  function stepBattle() {
    if (!battle || !battle.running) return;
    var evs = battle.sim.events;
    var tick = battle.fast ? 95 : 205;
    /* 🎬 한 박자에 '행동 1회'씩 — 실제로 싸우는 것처럼 보이게 (마나·라운드 이벤트는 즉시 처리) */
    var budget = battle.fast ? 2 : 1;
    var acts = 0, broke = false;
    while (battle.pos < evs.length) {
      var e = evs[battle.pos++];
      applyEvent(e);
      if (e.t === 'round') { broke = !battle.fast; if (broke) break; continue; }
      if (e.t === 'hit' || e.t === 'heal' || e.t === 'cast' || e.t === 'buff') {
        acts += 1;
        if (acts >= budget) break;
      }
    }
    if (battle.pos >= evs.length) { endBattle(); return; }
    T(stepBattle, broke ? 380 : tick);
  }
  function applyEvent(e) {
    var el = null, numEl = null;
    if (e.t === 'round') {
      var turn = $('#cwTurn');
      if (turn) turn.textContent = e.n;
      return;
    }
    if (e.t === 'end') return;
    if (e.du) {
      var isFoe = !!(battle.sim.foes.filter(function (f) { return f.uid === e.du; }).length);
      if (isFoe) {
        battle.foeHp[e.du] = Math.max(0, e.hp);
        var pctF = Math.round(e.hp / Math.max(1, e.mhp) * 100);
        var barF = $('[data-bar="' + e.du + '"]');
        if (barF) { barF.style.width = pctF + '%'; barF.parentNode.className = 'cw-bt-bar' + hpBarCls(pctF); }
        var numF = $('[data-hpnum="' + e.du + '"]');
        if (numF) numF.textContent = fmt(e.hp);
        el = $('[data-foe="' + e.du + '"]');
      } else {
        battle.hp[e.du] = Math.max(0, e.hp);
        var pctA = Math.round(e.hp / Math.max(1, e.mhp) * 100);
        var barA = $('[data-bar="' + e.du + '"]');
        if (barA) { barA.style.width = pctA + '%'; barA.parentNode.className = 'cw-bt-bar' + hpBarCls(pctA); }
        var numA = $('[data-hpnum="' + e.du + '"]');
        if (numA) numA.textContent = fmt(e.hp);
        el = $('[data-ally="' + e.du + '"]');
      }
    }
    if (e.t === 'mana' && e.du) {
      var mb = $('[data-mana="' + e.du + '"]');
      if (mb) mb.style.width = Math.round((e.mana || 0)) + '%';
      if ((e.mana || 0) >= 100) { var mc = $('[data-mana="' + e.du + '"]'); if (mc) mc.parentNode.classList.add('full'); }
      else { var mc2 = $('[data-mana="' + e.du + '"]'); if (mc2) mc2.parentNode.classList.remove('full'); }
      return;
    }
    if (e.t === 'cast') {
      var caster = (e.s === 'ally') ? $('[data-ally="' + e.su + '"]') : $('[data-foe="' + e.su + '"]');
      if (caster) {
        caster.classList.remove('is-cast'); void caster.offsetWidth; caster.classList.add('is-cast');
        var tag = document.createElement('span'); tag.className = 'cw-float cast'; tag.textContent = '스킬!';
        caster.appendChild(tag);
        setTimeout(function () { if (tag.parentNode) tag.parentNode.removeChild(tag); }, 700);
      }
      var lg = $('#cwBtLog'); if (lg) lg.textContent = (e.s === 'ally' ? '내 유닛' : '적') + '의 스킬 발동!';
      return;
    }
    if (e.t === 'hit' && el) {
      el.classList.remove('is-hit'); void el.offsetWidth; el.classList.add('is-hit');
      var float = document.createElement('span');
      float.className = 'cw-float' + (e.crit ? ' crit' : '') + (e.s === 'foe' ? ' hurt' : '');
      float.textContent = (e.crit ? '치명 ' : '') + '-' + fmt(e.dmg);
      el.appendChild(float);
      setTimeout(function () { if (float.parentNode) float.parentNode.removeChild(float); }, 700);
      if (e.dead) { el.classList.add('is-dead'); }
      var log = $('#cwBtLog');
      if (log) log.textContent = (e.s === 'ally' ? '내 유닛' : '적') + '의 공격 → ' + fmt(e.dmg) + ' 피해' + (e.crit ? ' (치명타!)' : '') + (e.dead ? ' · 쓰러짐' : '');
      sfx(e.s === 'ally' ? 'attack' : 'damage');
    } else if (e.t === 'heal' && el) {
      el.classList.remove('is-heal'); void el.offsetWidth; el.classList.add('is-heal');
      var f2 = document.createElement('span');
      f2.className = 'cw-float heal';
      f2.textContent = '+' + fmt(e.dmg);
      el.appendChild(f2);
      setTimeout(function () { if (f2.parentNode) f2.parentNode.removeChild(f2); }, 700);
      var log2 = $('#cwBtLog');
      if (log2) log2.textContent = '아군 회복 +' + fmt(e.dmg);
      sfx('guard');
    } else if (e.t === 'buff') {
      var log3 = $('#cwBtLog');
      if (log3) log3.textContent = '아군 지원 효과 — 공격 강화!';
    }
  }
  function toggleFast() { setSpeed(battle && battle.fast ? 1 : 2); }
  function setSpeed(n) {
    if (!battle) return;
    battle.fast = (n === 2);
    $$('.cw-bt-btns .spd').forEach(function (b) {
      b.classList.toggle('on', String(n === 2 ? 2 : 1) === b.getAttribute('data-spd'));
    });
    ui('tab');
  }
  function battleSkip() {
    if (!battle) return;
    battle.running = false;
    var evs = battle.sim.events;
    while (battle.pos < evs.length) {
      var e = evs[battle.pos++];
      if (e.t === 'hit' || e.t === 'heal') applyEvent(e);
    }
    endBattle();
  }
  function endBattle() {
    if (!battle || battle.done) return;
    battle.done = true; battle.running = false;
    var sim = battle.sim;
    var win = sim.win;
    var kind = battle.kind;
    run.hp = Math.max(-1, run.hp);
    var goldGain = 0, credGain = 0, hpDelta = 0, extraGot = [];
    if (win) {
      run.wins += 1;
      run.streak = Math.min(9, run.streak + 1);
      run.lossStreak = 0;
      run.bestStreak = Math.max(run.bestStreak || 0, run.streak);
      goldGain = nodeGold(run, kind, true) + interestOf(run) + streakBonus(run);
      hpDelta = (kind === 'boss' ? 14 : NODE_HEAL);
      run.hp = Math.min(HP_MAX + (run.mods.hpMax || 0), run.hp + hpDelta);
      if (kind === 'creep') {
        var bc = pick(BASICS, rngOf(run, 1700 + run.idx));
        run.basics[bc.id] = (run.basics[bc.id] || 0) + 1;
        extraGot.push({ ico: bc.ico, txt: '기본 장비 · ' + bc.name });
      } else if (battle.diff >= 3) {
        var b = pick(BASICS, rngOf(run, 1500 + run.idx));
        run.basics[b.id] = (run.basics[b.id] || 0) + 1;
        extraGot.push({ ico: b.ico, txt: '기본 장비 · ' + b.name });
      } else if (battle.diff >= 1) {
        addXp(run, 3);
        extraGot.push({ ico: 'growth', txt: '경험치 +3' });
      }
    } else {
      run.losses += 1;
      run.streak = 0;
      run.lossStreak = Math.min(9, (run.lossStreak || 0) + 1);
      goldGain = nodeGold(run, kind, false);
      var dmg = Math.round((kind === 'creep' ? 4 : 8) + run.dim * 3 + (1 - sim.progress) * 14 + (kind === 'boss' ? 4 : 0));
      run.hp = Math.max(0, run.hp - dmg);
      hpDelta = -dmg;
    }
    run.gold += goldGain;
    credGain = NODE_CREDITS + run.dim * 15;
    grantCredits(run, credGain);
    var chips = [];
    chips.push({ ico: 'coin', txt: '금화 +' + goldGain });
    chips.push({ ico: 'credit', txt: '성운 크레딧 +' + fmt(credGain) });
    if (hpDelta > 0) chips.push({ ico: 'heart', txt: '파티 HP +' + hpDelta });
    if (hpDelta < 0) chips.push({ ico: 'skull', txt: '파티 HP ' + hpDelta });
    extraGot.forEach(function (x) { chips.push(x); });
    addLog(run, (win ? '승리' : '패배') + ' — ' + run.dim + '-' + run.idx + ' · 금화 +' + goldGain + (win ? ' · 연승 ' + run.streak : ''));
    battle.result = { win: win, chips: chips, kind: kind };
    run.phase = 'result';
    saveRun();
    renderBattleResult();
  }
  function renderBattleResult() {
    if (!battle || !overlay) return;
    var r = battle.result;
    if (!r) return;
    var sim = battle.sim;
    overlay.innerHTML =
      '<div class="cw-battle done' + (r.win ? ' win' : ' lose') + '">' +
        '<div class="cw-br-card">' +
          '<p class="cw-br-kick">' + (r.kind === 'boss' ? 'BOSS' : 'BATTLE') + ' RESULT</p>' +
          '<h3>' + (r.win ? ico('trophy') + ' 승리!' : ico('skull') + ' 패배') + '</h3>' +
          '<p class="cw-br-sub">' + (r.win ? '턴 ' + sim.rounds + ' / ' + sim.limit + ' 안에 적을 모두 쓰러뜨렸습니다' : '턴 ' + sim.rounds + ' / ' + sim.limit + ' — 적이 남았습니다 (진도 ' + Math.round(sim.progress * 100) + '%)') + '</p>' +
          '<div class="cw-br-chips">' + r.chips.map(function (c) { return '<span>' + ico(c.ico) + ' ' + esc(c.txt) + '</span>'; }).join('') + '</div>' +
          (run.hp <= 0
            ? '<p class="cw-br-warn">' + ico('warn') + ' 파티 HP가 0이 되었습니다 — 결산으로 이동합니다.</p>' +
              '<button type="button" class="cw-go" data-cw="settleClose">' + ico('chart') + ' 결산 보기</button>'
            : '<button type="button" class="cw-go" data-cw="battleNext">' + ico('next') + ' 계속</button>') +
        '</div>' +
      '</div>';
    sfx(r.win ? 'win' : 'lose');
  }
  function battleContinue() {
    if (!battle || !battle.result) return;
    var win = battle.result.win;
    battle = null;
    closeOverlay();
    if (run.hp <= 0) { doSettle(); return; }
    advanceNode();
  }

  /* ── 노드 종료 · 진행 ───────────────────────────────────────────────────── */
  function finishNode(chips) {
    run.nodesCleared = (run.nodesCleared || 0) + 1;
    var credGain = NODE_CREDITS;
    grantCredits(run, credGain);
    chips = (chips || []).slice();
    chips.push({ ico: 'credit', txt: '성운 크레딧 +' + fmt(credGain) });
    if (run.mods.xpBonus) addXp(run, run.mods.xpBonus);
    run.phase = 'map';
    saveRun();
    advanceNode(chips);
  }
  function advanceNode(chips) {
    var plan = dimPlan(run.dim);
    if (run.idx >= plan.nodes.length) {
      run.dimsCleared = Math.max(run.dimsCleared || 0, run.dim);
      if (run.dim >= 3) { doSettle(); return; }
      run.dim += 1; run.idx = 1;
      addLog(run, run.dim + '차원 진입!');
      refreshShop();
      run.phase = 'map';
      saveRun();
      render();
      showDimensionCard(chips);
      return;
    }
    run.idx += 1;
    refreshShop();
    run.phase = 'map';
    saveRun();
    render();
    if (chips && chips.length) showNodeResult(chips);
  }
  function refreshShop() {
    if (run.shopLocked) return;
    run.shop = rollShop(run, 5);
  }
  function showNodeResult(chips) {
    openOverlay(
      '<div class="cw-ov-head"><h3>' + ico('check') + ' 노드 통과</h3></div>' +
      '<div class="cw-ov-body cw-center">' +
        '<div class="cw-br-chips big">' + chips.map(function (c) { return '<span>' + ico(c.ico) + ' ' + esc(c.txt) + '</span>'; }).join('') + '</div>' +
        '<p class="cw-ov-note">다음 노드 — <b>' + NODE_META[nodeTypeAt(run.dim, run.idx)].name + '</b> ' + run.dim + '-' + run.idx + '</p>' +
        '<button type="button" class="cw-go" data-cw="ovclose">계속</button>' +
      '</div>', 'result');
  }
  function showDimensionCard(chips) {
    openOverlay(
      '<div class="cw-ov-head"><h3>' + ico('portal') + ' ' + run.dim + '차원 진입</h3></div>' +
      '<div class="cw-ov-body cw-center">' +
        '<div class="cw-dim-big">' + ico('galaxy') + '<b>' + run.dim + '차원</b></div>' +
        (chips && chips.length ? '<div class="cw-br-chips big">' + chips.map(function (c) { return '<span>' + ico(c.ico) + ' ' + esc(c.txt) + '</span>'; }).join('') + '</div>' : '') +
        '<p class="cw-ov-note">더 강한 적이 기다립니다 — 상점에서 전력을 정비하세요. 곧 <b>증강체</b> 3택1 라운드가 열립니다.</p>' +
        '<button type="button" class="cw-go" data-cw="ovclose">계속</button>' +
      '</div>', 'dim');
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  결산
   * ==================================================================== */
  function doSettle() {
    battle = null;
    clearTimers();
    var res = settle(run);
    if (!res) return;
    var best = cwState();
    openOverlay(
      '<div class="cw-ov-head"><h3>' + ico('chart') + ' 결산</h3></div>' +
      '<div class="cw-ov-body cw-center">' +
        '<div class="cw-settle-hero">' + (res.full ? ico('trophy') : ico('hourglass')) + '<b>' + (res.full ? '완전 클리어!' : '전투 종료') + '</b>' +
          '<em>' + (res.dims >= 1 ? res.dims + '차원' : '1차원 도전') + ' · 노드 ' + res.cleared + ' / ' + totalNodes() + ' 통과' + '</em></div>' +
        '<div class="cw-br-chips big">' +
          '<span>' + ico('jade') + ' 은하옥 +' + fmt(res.gems) + '</span>' +
          '<span>' + ico('credit') + ' 성운 크레딧 +' + fmt(res.credits) + '</span>' +
          '<span>' + ico('credit') + ' 이번 판 적립 ' + fmt(run.creditsEarned || 0) + '</span>' +
        '</div>' +
        '<p class="cw-ov-note">최고 기록 — ' + (best.bestDim || 1) + '차원 · 노드 ' + best.bestNode + ' · 클리어 ' + best.clears + '회</p>' +
        '<p class="cw-ov-note">' + ico('bulb') + ' 보상은 계정에 바로 저장됐어요. 성운 크레딧은 물약·번개 충전·칭호/테두리에 쓸 수 있습니다.</p>' +
        '<div class="cw-settle-acts">' +
          '<button type="button" class="cw-go" data-cw="settleClose">' + ico('refresh') + ' 새 전투 시작</button>' +
        '</div>' +
      '</div>', 'settle');
    try { BR().renderHome(); } catch (e) {}
  }
  function settleClose() {
    closeOverlay();
    run = newRun({ tutorial: false });
    saveRun(true);
    render();
    if (root) root.scrollTop = 0;
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  🎓 튜토리얼
   * ==================================================================== */
  var TUT_STEPS = [
    { key: 'buy', title: '① 상점 열기 → 유닛 3장 구매', focus: '[data-cw="shopOpen"]',
      text: '아래 <b>🛒 상점</b> 버튼을 누르면 카드 5장이 큰 팝업으로 열립니다. 카드를 누르면 골드를 내고 바로 고용돼요. 오늘은 <b>같은 카드가 3장</b> 있으니 3장 모두 사서 ★2로 합쳐 봅시다! 사고 싶은 카드가 있는데 골드가 모자라면 팝업의 <b>' + ico('lock') + ' 잠금</b>으로 상점을 다음 라운드까지 유지할 수 있어요.' },
    { key: 'merge', title: '② 3장 합체 → ★2 승급 · 판매', focus: '.cw-bench',
      text: '같은 카드 3장이 모이면 <b>자동으로 ★2</b>로 합체됩니다. 능력치가 크게 오르고, ★2 3장을 모으면 ★3까지 올라가요. 안 쓰는 유닛은 상점의 <b>판매</b> 버튼을 켜고 눌러 골드로 되돌릴 수 있습니다.' },
    { key: 'place', title: '③ 전술 보드에 배치 + 유대', focus: '.cw-board',
      text: '전장은 <b>3줄 × 6칸 하나의 보드</b>입니다 — 어느 칸에나 자유롭게 놓을 수 있어요. 유닛을 누르고 칸을 누르면 이동! <b>앞줄</b>에 단단한 유닛을 세우면 적의 공격을 먼저 받아 주고, <b>뒷줄</b>의 딜러·서포터가 안전하게 스킬을 씁니다. 같은 <b>성흔</b>나 <b>속성</b> 2명을 올리면 왼쪽에 <b>유대</b>가 켜집니다.' },
    { key: 'econ', title: '④ 이자 · 연승/연패 · 레벨업', focus: '[data-cw="xp"]',
      text: '골드를 <b>10개</b> 남길 때마다 매 라운드 <b>이자 +1</b>(최대 +5)을 받습니다. 이기거나 계속 지면 <b>연승/연패 보너스</b>도 붙어요. 아래 <b>경험치 +4</b> 버튼을 눌러 <b>레벨</b>을 올려 보세요 — 레벨이 곧 전장에 올릴 수 있는 인원입니다.' },
    { key: 'strat', title: '⑤ 유대 & 공략 가이드', focus: '[data-cw="guide"]',
      text: '상단 <b>시너지·공략</b>을 열어 추천 공략에 <b>[공략 적용]</b>을 눌러 보세요. 그러면 상점의 필요한 카드가 <b>추천</b>으로 반짝이고, 무엇을 사고 어떤 유물을 만들지 위쪽 체크리스트에 표시됩니다. 궁금하면 <b>' + ico('bulb') + ' 하는 법</b>을 언제든 열 수 있어요.' },
    { key: 'gear', title: '⑥ 장비 조합 · 장착', focus: '[data-cw="gear"]',
      text: '<b>장비</b> 창에서 <b>기본 장비 2개</b>를 합쳐 고급 유물을 만들고, [장착]을 누른 뒤 캐릭터를 선택하세요. 유닛당 2개까지 장착되고, 공략에 맞는 조합에는 <b>추천</b> 배지가 붙습니다.' },
    { key: 'battle', title: '⑦ 증강체 · 전투 시작', focus: '[data-cw="node"]',
      text: '준비 끝! <b>2-1 · 3-1</b>에서는 <b>증강체</b>(실버·골드·프리즘) 3장 중 하나를 골라 판의 규칙을 바꿉니다. 이제 아래 <b>전투 시작</b>을 눌러 첫 크립 라운드에 도전하세요. 전투 중에는 <b>마나가 100</b>이 되면 스킬이 자동으로 터집니다.' }
  ];
  var tutStepAt = Date.now();
  function tutStepDef() {
    if (!run || !run.tutorial) return null;
    return TUT_STEPS[clamp(run.tutStep, 1, TUT_STEPS.length) - 1] || null;
  }
  function renderTutorial() {
    if (!tutEl) tutEl = $('#cwTut');
    if (!tutEl) return;
    var step = tutStepDef();
    if (!step) {
      tutEl.hidden = true; tutEl.innerHTML = '';
      $$('.cw-tut-focus').forEach(function (el) { el.classList.remove('cw-tut-focus'); });
      root.classList.remove('tut-on');
      document.body.classList.remove('cw-tut-on');
      return;
    }
    tutEl.hidden = false;
    /* 말풍선 위치 — 지금 안내하는 대상이 가려지지 않게 단계마다 자리를 바꿉니다 */
    tutEl.className = 'cw-tut ' + (step.key === 'place' ? 'pos-top'
      : (step.key === 'econ' || step.key === 'strat' || step.key === 'gear') ? 'pos-bl' : 'pos-bc');
    var idx = run.tutStep;
    var manual = (step.key === 'merge' || step.key === 'strat' || step.key === 'gear');
    var canSkip = (Date.now() - tutStepAt) > 45000;
    tutEl.innerHTML = '<div class="cw-tut-card">' +
      '<div class="cw-tut-top"><span class="cw-tut-badge">' + idx + ' / ' + TUT_STEPS.length + '</span><b>' + esc(step.title) + '</b>' +
        (canSkip ? '<button class="cw-tut-x" type="button" data-cw="tutSkip" title="이 단계만 건너뛰기">이 단계만 건너뛰기</button>' : '') +
      '</div>' +
      '<p>' + step.text + '</p>' +
      '<div class="cw-tut-acts">' +
        (manual ? '<button type="button" class="cw-btn on" data-cw="tutNext">' + (step.key === 'merge' ? '확인 · 다음' : '다음') + '</button>' : '') +
      '</div>' +
    '</div>';
    $$('.cw-tut-focus').forEach(function (el) { el.classList.remove('cw-tut-focus'); });
    var target = null;
    try { target = root.querySelector(step.focus); } catch (e) { target = null; }
    if (target) {
      target.classList.add('cw-tut-focus');
      try { target.scrollIntoView({ block: 'center', inline: 'nearest' }); } catch (e) {}
    }
    root.classList.add('tut-on');
    document.body.classList.add('cw-tut-on');
  }
  function tutNext(manual) {
    if (!run || !run.tutorial) return;
    if (run.tutStep >= TUT_STEPS.length) { endTutorial(); return; }
    run.tutStep += 1;
    tutStepAt = Date.now();
    if (TUT_STEPS[run.tutStep - 1].key === 'gear') ensureTutGear();
    saveRun();
    renderTutorial();
    var bar = $('.cw-stratbar');
    if (bar) bar.outerHTML = stratBarHtml();
    bindActions();
  }
  function ensureTutGear() {
    var st = run.strategy ? stratById(run.strategy) : STRATS[0];
    var need = st ? st.basics.slice() : ['b_edge', 'b_core'];
    need.forEach(function (bid) {
      var have = (run.basics[bid] || 0);
      var eq = 0;
      run.units.forEach(function (u) { if ((u.relics || []).indexOf(bid) >= 0) eq += 1; });
      if (have + eq < 1) run.basics[bid] = (run.basics[bid] || 0) + 1;
    });
  }
  function tutAdvanceCheck() {
    if (!run || !run.tutorial) return;
    var step = TUT_STEPS[run.tutStep - 1];
    if (!step) return;
    var done = false;
    if (step.key === 'buy') done = run.units.some(function (u) { return u.star >= 2; });
    else if (step.key === 'place') done = deployedCount(run) >= 2 && activeSyn(run).length > 0;
    else if (step.key === 'econ') done = !!run.tutXp;
    else if (step.key === 'strat') done = !!run.strategy;
    else if (step.key === 'gear') done = run.units.some(function (u) { return (u.relics || []).length > 0; });
    if (done) tutNext(false);
  }
  function startTutorial(replay) {
    if (replay) {
      closeOverlay();
      run = newRun({ tutorial: true });
      tutStepAt = Date.now();
      saveRun();
      render();
      toast('🎓 튜토리얼을 다시 시작합니다', 'gold');
      return;
    }
    if (!run) { run = newRun({ tutorial: true }); tutStepAt = Date.now(); saveRun(); render(); }
    else if (!run.tutorial) { run.tutorial = true; run.tutStep = 1; run.tutXp = false; tutStepAt = Date.now(); saveRun(); render(); }
  }
  function endTutorial() {
    if (!run) return;
    run.tutorial = false;
    run.tutStep = 0;
    var cw = cwState();
    cw.seenTut = true;
    saveRun(true);
    render();
    toast('튜토리얼 완료 — 이제 자유롭게 전투하세요!', 'gold');
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  모듈 API
   * ==================================================================== */
  function mount(panel, bridge) {
    panelEl = panel;
    if (!ST()) { panel.innerHTML = '<p class="rate-note">로그인이 필요해요.</p>'; return; }
    root = document.createElement('div');
    root.className = 'cw is-full';
    root.id = 'cwRoot';
    panel.innerHTML = '';
    /* 🖥 전체화면 — 모달 박스에 갇히지 않고 화면을 꽉 채웁니다 */
    (document.body || panel).appendChild(root);
    var modal = root.closest ? root.closest('.modal') : null;
    if (modal) modal.classList.add('is-battle');
    reloadRun();
    if (!run) {
      run = newRun({ tutorial: !cwState().seenTut });
      tutStepAt = Date.now();
      saveRun();
    }
    render();
    if (run.tutorial && run.tutStep) {
      T(function () { if (run && run.tutorial) renderTutorial(); }, 320);
    }
  }
  function teardown() {
    clearTimers();
    battle = null;
    pendingEquipRelic = null;
    if (root) {
      var modal = root.closest ? root.closest('.modal') : null;
      if (modal) modal.classList.remove('is-battle');
      if (root.parentNode) root.parentNode.removeChild(root);
    }
    root = null; overlay = null; tutEl = null; panelEl = null;
    if (typeof document !== 'undefined' && document.body) document.body.classList.remove('cw-tut-body');
  }
  /** 🚪 중간 나가기 — 저장하고 나갈지 / 포기하고 결산할지 */
  function askExit() {
    if (!run || run.phase === 'settled') { exitMode(); return; }
    var cleared = run.nodesCleared || 0;
    var gems = 30 + cleared * 4 + (run.dimsCleared || 0) * 50;
    openOverlay(
      '<div class="cw-ov-head"><h3>' + ico('home') + ' 나가기</h3><button class="cw-x" type="button" data-cw="ovclose" aria-label="닫기">' + ico('close') + '</button></div>' +
      '<div class="cw-ov-body">' +
        '<p class="cw-ov-note">' + ico('bulb') + ' 지금 나가도 <b>진행은 그대로 저장</b>됩니다. 이어서 하려면 [잠깐 나갔다 오기]를 누르세요.</p>' +
        '<div class="cw-exit-opts">' +
          '<button type="button" class="cw-exit-opt save" data-cw="exitStay">' +
            '<i>' + ico('save') + '</i><b>잠깐 나갔다 오기</b>' +
            '<p>지금 보드 · 골드 · 장비 · 증강체를 저장하고 나갑니다. 다시 들어오면 <b>이어서</b> 진행해요.</p>' +
            '<span>진행 저장</span></button>' +
          '<button type="button" class="cw-exit-opt giveup" data-cw="exitGiveUp">' +
            '<i>' + ico('flag') + '</i><b>이번 판 포기</b>' +
            '<p>여기서 판을 끝내고 지금까지 통과한 <b>' + cleared + '라운드</b> 기준으로 결산합니다 — 은하옥 약 <b>+' + gems + '</b>.</p>' +
            '<span>즉시 결산</span></button>' +
        '</div>' +
        '<div class="cw-exit-foot"><button type="button" class="cw-btn on" data-cw="ovclose">계속 플레이</button></div>' +
      '</div>', 'exit');
  }
  function exitStay() {
    if (run) { run.phase = 'map'; saveRun(true); }
    closeOverlay();
    toast(ico('save') + ' 진행을 저장했어요 — 다시 들어오면 이어서 합니다', 'gold');
    exitMode();
  }
  function exitGiveUp() {
    closeOverlay();
    var res = run ? settle(run) : null;
    run = null;
    saveRun(true);
    if (res) {
      toast('💰 결산 — 은하옥 +' + fmt(res.gems) + ' · 성운 크레딧 +' + fmt(res.credits), 'gold');
    }
    exitMode();
  }
  function exitMode() {
    var b = BR();
    teardown();
    /* 돈 벌기 로비(탭)로 복귀 — 모달을 닫지 않아 카드 배틀·모험으로 바로 돌아갈 수 있습니다 */
    if (b && b.earnMode) { try { b.earnMode('battle'); } catch (e) {} }
    if (b && b.refreshModal) { try { b.refreshModal(); } catch (e) {} }
  }
  function isActive() { return !!root && !!root.parentNode; }

  /* 상단 안내용 한 줄 요약 — 돈 벌기 탭 카드에서 사용 */
  function summaryLine() {
    var cw = cwState();
    if (cw.run) return cw.run.dim + '차원 · ' + cw.run.idx + '노드 진행 중';
    if (cw.bestDim) return '최고 ' + cw.bestDim + '차원 · 노드 ' + cw.bestNode + ' · 클리어 ' + cw.clears;
    return '3차원 · 23노드 · 상점·합체·유대·유물';
  }

  global.NebulaCurrencyWar = {
    mount: mount, teardown: teardown, isActive: isActive, summaryLine: summaryLine,
    /* 검증용 */
    debug: {
      run: function () { return run ? JSON.parse(JSON.stringify(run)) : null; },
      state: function () { return JSON.parse(JSON.stringify(cwState())); },
      newRun: function (opts) { run = newRun(opts || {}); saveRun(); if (root) render(); return JSON.parse(JSON.stringify(run)); },
      give: function (n) { if (!run) return 0; run.gold += Math.floor(n || 0); saveRun(); if (root) render(); return run.gold; },
      grant: function (key, n) {
        if (!run) return 0;
        if (key === 'basic') { var b = BASICS[0]; run.basics[b.id] = (run.basics[b.id] || 0) + (n || 1); }
        if (key === 'relic') { run.relics[RELICS[0].id] = (run.relics[RELICS[0].id] || 0) + (n || 1); }
        if (key === 'credits') grantCredits(run, n || 0);
        saveRun(); if (root) render(); return true;
      },
      sim: function (n, opts) {
        opts = opts || {};
        var res = { runs: 0, wins: 0, clears: 0, dimReach: {}, nodeReach: {}, credits: 0, gems: 0 };
        for (var i = 0; i < (n || 100); i++) {
          var r = newRun({});
          var guard = 0;
          /* 단순 자동 플레이 — 상점에서 살 수 있는 만큼 사고, 강한 유닛을 배치 */
          while (r.dim <= 3 && guard++ < 60) {
            autoPlayNode(r);
            if (r.hp <= 0) break;
          }
          res.runs += 1;
          if (r.dimsCleared >= 3) { res.clears += 1; res.wins += 1; }
          res.dimReach[r.dim] = (res.dimReach[r.dim] || 0) + 1;
          res.nodeReach[r.nodesCleared] = (res.nodeReach[r.nodesCleared] || 0) + 1;
        }
        return res;
      },
      /* 검증용 — 특정 스테이지로 이동 */
      jump: function (dim, idx) {
        if (!run) return false;
        run.dim = clamp(Number(dim) || 1, 1, DIMS.length);
        run.idx = clamp(Number(idx) || 1, 1, DIMS[run.dim - 1].nodes.length);
        run.phase = 'map'; run.node = null; run.pending = null;
        saveRun(); if (root) render();
        return run.dim + '-' + run.idx;
      },
      /* 검증용 — 보드에 카드를 바로 배치 (같은 성흔 유대 확인 등) */
      forceUnits: function (ids, zone) {
        if (!run) return false;
        run.units = [];
        (ids || []).forEach(function (id) { if (CARD(id)) addUnit(run, id, zone || 'front'); });
        run.uidSeq = run.units.length + 1;
        saveRun(); if (root) render();
        return run.units.length;
      },
      roleOf: function (card) { return roleOf(card).key; },
      battle: function () { return battle ? { pos: battle.pos, len: (battle.sim.events || []).length, running: !!battle.running, done: !!battle.done, fast: !!battle.fast } : null; },
      skipTutorial: function () { if (run) { run.tutorial = false; run.tutStep = 0; cwState().seenTut = true; saveRun(true); if (root) render(); } },
      setStrategy: function (id) { if (run) { run.strategy = id; saveRun(); if (root) render(); } },
      setHp: function (v) { if (run) { run.hp = Math.max(0, Math.min(HP_MAX + (run.mods.hpMax || 0), Math.floor(v))); saveRun(); if (root) render(); } return run ? run.hp : 0; },
      settleNow: function () { if (!run) return null; doSettle(); return true; },
      addBasic: function (id, n) { if (!run) return false; run.basics[id] = (run.basics[id] || 0) + (n || 1); saveRun(); if (root) render(); return true; },
      addRelic: function (id, n) { if (!run) return false; run.relics[id] = (run.relics[id] || 0) + (n || 1); saveRun(); if (root) render(); return true; },
      equip: function (uid, rid) { if (!run) return false; run.relics[rid] = (run.relics[rid] || 0) + 1; equipRelicTo(rid, uid); return true; },
      battleSim: function (kind) { return run ? simulateBattle(run, kind || 'combat', {}) : null; }
    }
  };

  /** 검증용 자동 플레이 — 실제 UI 없이 판을 진행합니다 */
  function autoPlayNode(r) {
    /* 상점: 살 수 있는 카드 모두 구매 */
    var guard = 0;
    while (guard++ < 12) {
      var bought = false;
      for (var i = 0; i < r.shop.length; i++) {
        var s = r.shop[i];
        if (s.sold || !s.cardId) continue;
        var c = CARD(s.cardId), cost = costOf(c);
        if (r.gold < cost) continue;
        var same = countOf(r, s.cardId, 1);
        if (zoneUsed(r, 'bench') >= BENCH_MAX && same < 2) continue;
        r.gold -= cost; s.sold = true; addUnit(r, s.cardId);
        bought = true;
      }
      if (!bought) break;
    }
    /* 레벨업 */
    while (r.gold >= XP_COST + 6 && r.level < LEVEL_MAX) { r.gold -= XP_COST; addXp(r, XP_GAIN); }
    /* 배치: 가장 강한 유닛을 적정 위치에 */
    var units = r.units.slice().sort(function (a, b) {
      var sa = unitStats(a), sb = unitStats(b);
      return (sb.atk + sb.hp / 6) * STAR_MUL[a.star] - (sa.atk + sa.hp / 6) * STAR_MUL[b.star];
    });
    r.units.forEach(function (u) { u.zone = 'bench'; });
    units.forEach(function (u) {
      if (deployedCount(r) >= deployLimit(r)) return;
      var pref = zonePref(CARD(u.cardId));
      var z = pref === 'back' ? 'back' : (pref === 'front' ? 'front' : (zoneUsed(r, 'front') < FRONT_MAX ? 'front' : 'back'));
      if (zoneUsed(r, z) >= zoneCap(z)) z = z === 'front' ? 'back' : 'front';
      if (zoneUsed(r, z) >= zoneCap(z)) return;
      u.zone = z;
    });
    /* 장비 합성·장착 */
    Object.keys(r.basics).forEach(function (k) {
      var b = BASIC_BY_ID[k];
      if (!b) return;
      RELICS.forEach(function (rl) {
        if (rl.a !== k && rl.b !== k) return;
        if ((r.basics[rl.a] || 0) >= 1 && (r.basics[rl.b] || 0) >= 1 && (rl.a !== rl.b || (r.basics[rl.a] || 0) >= 2)) {
          r.basics[rl.a] -= 1; r.basics[rl.b] -= 1;
          if (r.basics[rl.a] <= 0) delete r.basics[rl.a];
          if (r.basics[rl.b] <= 0) delete r.basics[rl.b];
          r.relics[rl.id] = (r.relics[rl.id] || 0) + 1;
        }
      });
    });
    Object.keys(r.relics).forEach(function (rid) {
      while ((r.relics[rid] || 0) > 0) {
        var target = r.units.filter(function (u) { return u.zone !== 'bench' && (u.relics || []).length < 2; })[0];
        if (!target) break;
        target.relics = target.relics || [];
        target.relics.push(rid);
        r.relics[rid] -= 1;
      }
      if ((r.relics[rid] || 0) <= 0) delete r.relics[rid];
    });
    var kind = nodeTypeAt(r.dim, r.idx);
    if (kind === 'reward') {
      var rng = rngOf(r, 900 + r.dim * 13 + r.idx);
      var roll = rng();
      if (roll < 0.42) r.gold += 6 + Math.floor(rng() * 5);
      else if (roll < 0.74) addXp(r, 4 + Math.floor(rng() * 4));
      else { var b2 = BASICS[Math.floor(rng() * BASICS.length)]; r.basics[b2.id] = (r.basics[b2.id] || 0) + 1; }
      finishNodeQuiet(r, 1);
      return;
    }
    if (kind === 'supply') {
      var rr = rngOf(r, 700 + r.dim * 29 + r.idx);
      var pool = allCards().filter(function (c) { return !c.hidden; });
      var c2 = pick(pool, rr);
      if (c2 && (zoneUsed(r, 'bench') < BENCH_MAX || countOf(r, c2.id, 1) >= 2)) addUnit(r, c2.id);
      finishNodeQuiet(r, 1);
      return;
    }
    if (kind === 'invest' || kind === 'augment') {
      var r3 = rngOf(r, 1200 + r.dim * 31);
      var v = pick(INVEST, r3);
      if (v) { applyAugment(r, v, 'gold'); if (r.investTaken.indexOf(v.id) < 0) r.investTaken.push(v.id); }
      finishNodeQuiet(r, 1);
      return;
    }
    if (kind === 'creep') {
      var cs = simulateBattle(r, 'creep', { scale: -0.35, salt: 5 });
      if (cs.win) {
        r.streak = Math.min(9, r.streak + 1); r.lossStreak = 0;
        r.gold += nodeGold(r, 'creep', true) + interestOf(r) + streakBonus(r);
        var bq = pick(BASICS, rngOf(r, 1700 + r.idx)); r.basics[bq.id] = (r.basics[bq.id] || 0) + 1;
      } else { r.lossStreak = (r.lossStreak || 0) + 1; r.streak = 0; r.gold += nodeGold(r, 'creep', false); }
      finishNodeQuiet(r, 1);
      return;
    }
    var diff = kind === 'encounter' ? 2 : 0;
    var sim = simulateBattle(r, kind, { scale: diff ? (diff - 1) * 0.12 : 0, salt: diff });
    if (sim.win) {
      r.wins += 1; r.streak = Math.min(9, r.streak + 1);
      r.gold += nodeGold(r, kind, true) + interestOf(r) + streakBonus(r);
      r.hp = Math.min(HP_MAX + (r.mods.hpMax || 0), r.hp + (kind === 'boss' ? 14 : NODE_HEAL));
    } else {
      r.losses += 1; r.streak = 0;
      r.gold += nodeGold(r, kind, false);
      r.hp = Math.max(0, r.hp - Math.round(8 + r.dim * 3 + (1 - sim.progress) * 14));
    }
    if (r.hp <= 0) { r.dim = 4; return; }
    finishNodeQuiet(r, 1);
  }
  function finishNodeQuiet(r, n) {
    r.nodesCleared = (r.nodesCleared || 0) + n;
    grantCredits(r, NODE_CREDITS);
    var plan = dimPlan(r.dim);
    if (r.idx >= plan.nodes.length) {
      r.dimsCleared = Math.max(r.dimsCleared || 0, r.dim);
      if (r.dim >= 3) { r.dim = 4; return; }
      r.dim += 1; r.idx = 1;
    } else {
      r.idx += 1;
    }
    if (!r.shopLocked) r.shop = rollShop(r, 5);
  }
})(typeof window !== 'undefined' ? window : this);
