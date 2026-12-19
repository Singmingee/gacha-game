/* =============================================================================
 *  js/relics.js  ·  💎 v209 유물 — 파밍 던전 · 장착 · 강화 · 분해
 * -----------------------------------------------------------------------------
 *  · 4부위 슬롯 : 관(head · HP 주옵 고정) / 수(hand · ATK 주옵 고정) /
 *                  의(body · HP%/ATK%/DEF%/치확/치피/치유량) / 각(feet · 속도/HP%/ATK%/DEF%)
 *  · 독창적 유물 세트 8종 (2세트 / 4세트 효과 · 고유 SVG 아이콘 · 테마 컬러)
 *  · 전 캐릭터 맞춤 추천 세트(getRecommendedRelicSet) → 보유 카드 전원에게
 *    스타터(R/SR) 4부위를 멱등 마이그레이션으로 자동 지급·장착 (빈 슬롯만 채움)
 *  · 실제 전투 스탯(ATK·HP·DEF·치명타 확률/피해·속도·치유량·격파 효율·받는 피해 감소 등)에 반영
 *  · 파밍 던전(성운 유물 구역) : 세트별 난이도 I~IV · ⚡ 번개 15~25 소모 · R~UR / 극악 ASTRA
 *  · +0 → +15 강화 (+3/+6/+9/+12/+15 마다 랜덤 부옵션 추가/강화) · 잠금 · 일괄 분해
 *  · 상태: state.relics = { seq, items:{id:{...}}, eq:{cardId:{head,hand,body,feet}}, shards, dungeon:{day,runs,total} }
 *
 *  의존: window.GachaBattleBridge · window.NebulaNewContent · window.GachaTeamBattle · window.GachaParty
 * ========================================================================== */
(function (global) {
  'use strict';

  function BR() { return global.GachaBattleBridge || null; }
  function NC() { return global.NebulaNewContent || null; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmt(n) { try { return Number(n || 0).toLocaleString('ko-KR'); } catch (e) { return String(n || 0); } }
  function two(n) { return (n < 10 ? '0' : '') + n; }
  function hash(s) { var h = 2166136261, str = String(s || ''); for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function kstDayKey(ts) { var d = new Date((ts == null ? Date.now() : ts) + 9 * 3600 * 1000); return d.getUTCFullYear() + '-' + two(d.getUTCMonth() + 1) + '-' + two(d.getUTCDate()); }

  var CAP = 240;                 // 보관함 상한 (장착 중 유물 제외)
  var MAX_LV = 15;

  /* ── 4부위 슬롯 ──────────────────────────────────────────────────────── */
  var SLOT_ORDER = ['head', 'hand', 'body', 'feet'];
  var SLOT_META = {
    head: { key: 'head', name: '관', part: '머리', ico: 'heart',  mainDesc: 'HP 주옵 고정' },
    hand: { key: 'hand', name: '수', part: '장갑', ico: 'sword',  mainDesc: 'ATK 주옵 고정' },
    body: { key: 'body', name: '의', part: '갑옷', ico: 'shield', mainDesc: 'HP% · ATK% · DEF% · 치확 · 치피 · 치유량' },
    feet: { key: 'feet', name: '각', part: '신발', ico: 'next',   mainDesc: '속도 · ATK% · HP% · DEF%' }
  };
  var SLOT_MAIN_POOL = {
    head: ['hp'], hand: ['atk'],
    body: ['hpp', 'atkp', 'defp', 'cr', 'cd', 'heal'],
    feet: ['spd', 'atkp', 'hpp', 'defp']
  };

  /* ── 등급 ────────────────────────────────────────────────────────────── */
  var GRADES = ['R', 'SR', 'SSR', 'UR', 'ASTRA'];
  var GRADE = {
    R:     { label: 'R',     color: '#7fb4ff', rank: 0, f: 1.00, subs: 1, shard: 2,  enhCred: 40,  enhShard: 1 },
    SR:    { label: 'SR',    color: '#a98bff', rank: 1, f: 1.35, subs: 2, shard: 4,  enhCred: 80,  enhShard: 2 },
    SSR:   { label: 'SSR',   color: '#ffd166', rank: 2, f: 1.80, subs: 2, shard: 8,  enhCred: 150, enhShard: 4 },
    UR:    { label: 'UR',    color: '#ff8a5c', rank: 3, f: 2.35, subs: 3, shard: 16, enhCred: 260, enhShard: 8 },
    ASTRA: { label: 'ASTRA', color: '#ff5fd2', rank: 4, f: 3.00, subs: 3, shard: 32, enhCred: 420, enhShard: 14 }
  };

  /* ── 주옵션 / 부옵션 ─────────────────────────────────────────────────── */
  var MAIN_BASE = {
    hp:   { R: 140, SR: 240, SSR: 380, UR: 560, ASTRA: 780 },
    atk:  { R: 26,  SR: 44,  SSR: 70,  UR: 104, ASTRA: 146 },
    hpp:  { R: 7,   SR: 11,  SSR: 16,  UR: 23,  ASTRA: 32 },
    atkp: { R: 7,   SR: 11,  SSR: 16,  UR: 23,  ASTRA: 32 },
    defp: { R: 7,   SR: 11,  SSR: 16,  UR: 23,  ASTRA: 32 },
    cr:   { R: 4.5, SR: 6.5, SSR: 9,   UR: 12.5, ASTRA: 17 },
    cd:   { R: 9,   SR: 13,  SSR: 18,  UR: 25,  ASTRA: 34 },
    heal: { R: 7,   SR: 11,  SSR: 16,  UR: 23,  ASTRA: 32 },
    spd:  { R: 4,   SR: 6,   SSR: 8,   UR: 11,  ASTRA: 15 }
  };
  var MAIN_BASE_FEET_PCT = { atkp: { R: 5, SR: 8, SSR: 12, UR: 17, ASTRA: 24 }, hpp: { R: 5, SR: 8, SSR: 12, UR: 17, ASTRA: 24 }, defp: { R: 5, SR: 8, SSR: 12, UR: 17, ASTRA: 24 } };
  var MAIN_GROW = 0.10;          // +1 레벨당 주옵 +10% (×1.0 → +15에서 ×2.5)

  var SUB_POOL = ['hp', 'atk', 'def', 'hpp', 'atkp', 'defp', 'cr', 'cd', 'spd', 'heal', 'brk'];
  var SUB_RANGE = {
    hp: [40, 70], atk: [6, 11], def: [5, 9],
    hpp: [2.4, 4.0], atkp: [2.4, 4.0], defp: [2.4, 4.0],
    cr: [1.4, 2.4], cd: [2.8, 4.8], spd: [1, 2], heal: [2.4, 4.0], brk: [2.0, 3.6]
  };
  var STAT_NAME = {
    hp: '체력', hpp: '체력', atk: '공격', atkp: '공격', def: '방어', defp: '방어',
    cr: '치명타 확률', cd: '치명타 피해', spd: '속도', heal: '치유량', brk: '격파 효율',
    dr: '받는 피해 감소', spStart: '시작 기', spPerTurn: '매 턴 기', regen: '턴 회복',
    weakDmg: '약점 피해', skillDmg: '스킬 피해', followDmg: '추격 피해', shieldPct: '보호막'
  };
  var PCT_STATS = { hpp: 1, atkp: 1, defp: 1, cr: 1, cd: 1, heal: 1, brk: 1, dr: 1, weakDmg: 1, skillDmg: 1, followDmg: 1, regen: 1, shieldPct: 1 };
  function statLabel(k) { return STAT_NAME[k] || k; }
  function statValTxt(k, v) {
    var n = Number(v) || 0;
    if (PCT_STATS[k]) return (Math.round(n * 10) / 10) + '%';
    return fmt(Math.round(n));
  }
  function statLine(k, v) { return statLabel(k) + ' +' + statValTxt(k, v); }

  /* ── 독창적 유물 세트 8종 (고유 SVG 아이콘 · 테마 컬러) ─────────────── */
  var SET_ORDER = ['starblade', 'gale', 'bulwark', 'bloom', 'echo', 'rupture', 'pyre', 'aegis'];
  var SETS = {
    starblade: {
      id: 'starblade', name: '성진의 검의', tag: '딜러 · 치명', color: '#ff8f6b', elem: 'fire',
      desc: '별이 부서진 검의 잔재 — 주력 딜러의 공격과 치명타를 끌어올린다.',
      fx2: { atkp: 12 }, fx4: { cr: 12, cd: 25 },
      fx2Text: '공격 +12%', fx4Text: '치명타 확률 +12% · 치명타 피해 +25%',
      guard: '검의 수호기 · 성진',
      svg: '<path d="M12 2.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 15.9 6.8 18.6l1-5.8L3.5 8.7l5.9-.9z" fill="currentColor" opacity=".2"/><path d="M12 2.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 15.9 6.8 18.6l1-5.8L3.5 8.7l5.9-.9z"/><path d="M12 7.2v9.4M8.6 21.5h6.8" stroke-width="1.6"/>'
    },
    gale: {
      id: 'gale', name: '질풍의 추적자', tag: '속공 · 추격', color: '#7ff0b0', elem: 'wind',
      desc: '바람보다 빠른 사냥꾼의 깃 — 속도와 치명타 피해, 추격타를 강화한다.',
      fx2: { spd: 10 }, fx4: { cd: 20, spd: 6, followDmg: 20 },
      fx2Text: '속도 +10', fx4Text: '치명타 피해 +20% · 속도 +6 · 추격타 피해 +20%',
      guard: '질풍의 추적자 · 돌풍',
      svg: '<path d="M3 8.5c4-3.8 9.5-3.8 13.5-.5s8 3.3 4.5 7.5" fill="none" stroke-width="1.8"/><path d="M2.5 13.2c4-3.4 8.6-3.2 12.2-.2 2.4 2 5.8 2.2 8.3.6" fill="none" stroke-width="1.6" opacity=".8"/><path d="M17.2 4.2l3.3 1.2-1.4 3.3" fill="none" stroke-width="1.6"/><circle cx="6.2" cy="17.6" r="1.4" fill="currentColor"/><circle cx="11.2" cy="19.4" r="1.1" fill="currentColor" opacity=".7"/>'
    },
    bulwark: {
      id: 'bulwark', name: '빙결의 성벽', tag: '탱커 · 수호', color: '#8fd4ff', elem: 'ice',
      desc: '영원히 녹지 않는 얼음 방벽 — 방어와 체력, 받는 피해 감소로 버틴다.',
      fx2: { defp: 15 }, fx4: { hpp: 15, dr: 10 },
      fx2Text: '방어 +15%', fx4Text: '체력 +15% · 받는 피해 -10%',
      guard: '성벽의 수호기 · 결빙',
      svg: '<path d="M12 2.8l7.4 3v6.4c0 4.4-3 7.8-7.4 9.5-4.4-1.7-7.4-5.1-7.4-9.5V5.8z" fill="currentColor" opacity=".18"/><path d="M12 2.8l7.4 3v6.4c0 4.4-3 7.8-7.4 9.5-4.4-1.7-7.4-5.1-7.4-9.5V5.8z" stroke-width="1.6"/><path d="M12 5.6v13M7.2 9.2l9.6 6M16.8 9.2l-9.6 6" stroke-width="1.2"/>'
    },
    bloom: {
      id: 'bloom', name: '개화의 성소', tag: '힐러 · 치유', color: '#ffd166', elem: 'imaginary',
      desc: '생명이 피어나는 성소의 꽃잎 — 치유량과 체력, 라운드 회복을 높인다.',
      fx2: { heal: 15 }, fx4: { hpp: 12, regen: 4 },
      fx2Text: '치유량 +15%', fx4Text: '체력 +12% · 매 라운드 아군 회복 +4%',
      guard: '성소의 수호기 · 개화',
      svg: '<path d="M12 2.6c2.4 2.9 2 5.7.4 7.5-1.9-1.6-2.6-4.4-.4-7.5zM12 21.4c-2.4-2.9-2-5.7-.4-7.5 1.9 1.6 2.6 4.4.4 7.5zM2.6 12c2.9-2.4 5.7-2 7.5-.4-1.6 1.9-4.4 2.6-7.5.4zM21.4 12c-2.9 2.4-5.7 2-7.5.4 1.6-1.9 4.4-2.6 7.5-.4z" fill="currentColor" opacity=".24"/><path d="M12 2.6c2.4 2.9 2 5.7.4 7.5-1.9-1.6-2.6-4.4-.4-7.5zM12 21.4c-2.4-2.9-2-5.7-.4-7.5 1.9 1.6 2.6 4.4.4 7.5zM2.6 12c2.9-2.4 5.7-2 7.5-.4-1.6 1.9-4.4 2.6-7.5.4zM21.4 12c-2.9 2.4-5.7 2-7.5.4 1.6-1.9 4.4-2.6 7.5-.4z" stroke-width="1.4"/><circle cx="12" cy="12" r="2.6" fill="currentColor"/>'
    },
    echo: {
      id: 'echo', name: '잔향의 성가', tag: '서포터 · 에너지', color: '#cbb8ff', elem: 'lightning',
      desc: '메아리처럼 번지는 성가 — 속도와 시작 기, 매 턴 기 회복을 더한다.',
      fx2: { spd: 8 }, fx4: { spStart: 15, spPerTurn: 6 },
      fx2Text: '속도 +8', fx4Text: '전투 시작 기 +15 · 매 턴 기 +6',
      guard: '성가의 수호기 · 잔향',
      svg: '<circle cx="12" cy="12" r="2.4" fill="currentColor"/><path d="M7.6 7.6a6.2 6.2 0 0 0 0 8.8M16.4 7.6a6.2 6.2 0 0 1 0 8.8" fill="none" stroke-width="1.7"/><path d="M4.6 4.6a10.4 10.4 0 0 0 0 14.8M19.4 4.6a10.4 10.4 0 0 1 0 14.8" fill="none" stroke-width="1.4" opacity=".7"/><path d="M12 2.2v2.2M12 19.6v2.2" stroke-width="1.5"/>'
    },
    rupture: {
      id: 'rupture', name: '균열의 파쇄자', tag: '약점 격파 · 속성', color: '#6c7dff', elem: 'quantum',
      desc: '경계를 갈라놓는 균열의 파편 — 격파 효율과 약점 피해를 높인다.',
      fx2: { brk: 20 }, fx4: { brk: 20, weakDmg: 12 },
      fx2Text: '격파 효율 +20%', fx4Text: '격파 효율 +20% · 약점 속성 피해 +12%',
      guard: '파쇄의 수호기 · 균열',
      svg: '<path d="M12 2.2l2 6.2 5.6-2.4-3.4 5.2 5 3.4-6.2 1 1.8 5.6-4.8-4-4.8 4 1.8-5.6-6.2-1 5-3.4-3.4-5.2L9.8 8.4z" fill="currentColor" opacity=".2"/><path d="M12 2.2l2 6.2 5.6-2.4-3.4 5.2 5 3.4-6.2 1 1.8 5.6-4.8-4-4.8 4 1.8-5.6-6.2-1 5-3.4-3.4-5.2L9.8 8.4z" stroke-width="1.4"/><path d="M12 8.2l-1.6 3.8 3.2 0L12 16" fill="none" stroke-width="1.4"/>'
    },
    pyre: {
      id: 'pyre', name: '작열의 화광', tag: '광역 · 스킬', color: '#ff6b4a', elem: 'fire',
      desc: '꺼지지 않는 불꽃의 잔광 — 스킬 피해와 치명타 확률로 광역을 태운다.',
      fx2: { atkp: 10 }, fx4: { skillDmg: 20, cr: 8 },
      fx2Text: '공격 +10%', fx4Text: '스킬 피해 +20% · 치명타 확률 +8%',
      guard: '화광의 수호기 · 작열',
      svg: '<path d="M12 2.4c1.2 3.6 6 5.8 6 11.2a6 6 0 0 1-12 0c0-2.6 1.3-4.2 2.4-5.4.4 1.8 1.3 2.7 2.1 3C11 8.2 10.4 5.2 12 2.4z" fill="currentColor" opacity=".22"/><path d="M12 2.4c1.2 3.6 6 5.8 6 11.2a6 6 0 0 1-12 0c0-2.6 1.3-4.2 2.4-5.4.4 1.8 1.3 2.7 2.1 3C11 8.2 10.4 5.2 12 2.4z" stroke-width="1.5"/><path d="M12 12.8c1.1 1.4 2 2.2 2 3.5a2 2 0 0 1-4 0c0-1.3.9-2.1 2-3.5z" fill="currentColor"/>'
    },
    aegis: {
      id: 'aegis', name: '성광의 수호', tag: '균형 · 범용', color: '#ffd35c', elem: 'physical',
      desc: '모든 빛을 품는 균형의 성광 — 능력치 전반을 고르게 끌어올린다.',
      fx2: { hpp: 8, atkp: 8, defp: 8 }, fx4: { hpp: 8, atkp: 8, defp: 8, cr: 6, heal: 6, brk: 6 },
      fx2Text: '체력 +8% · 공격 +8% · 방어 +8%', fx4Text: '체력·공격·방어 +8% · 치명타 확률 +6% · 치유량 +6% · 격파 효율 +6%',
      guard: '성광의 수호기 · 균형',
      svg: '<path d="M12 2.8l7.4 3v6.4c0 4.4-3 7.8-7.4 9.5-4.4-1.7-7.4-5.1-7.4-9.5V5.8z" fill="currentColor" opacity=".16"/><path d="M12 2.8l7.4 3v6.4c0 4.4-3 7.8-7.4 9.5-4.4-1.7-7.4-5.1-7.4-9.5V5.8z" stroke-width="1.5"/><circle cx="12" cy="11.4" r="2.6" fill="currentColor"/><path d="M12 5.8v1.6M12 15.6v2.4M6.6 11.4h2M15.4 11.4h2M8.2 7.6l1.2 1.2M15.8 7.6l-1.2 1.2" stroke-width="1.4"/>'
    }
  };
  function setIcon(id, cls) {
    var s = SETS[id]; if (!s) return '';
    return '<svg class="rl-seticon' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + s.svg + '</svg>';
  }

  /* ── 상태 보장 ───────────────────────────────────────────────────────── */
  function R(state) {
    var st = state || (BR() ? BR().state : null);
    if (!st) return null;
    if (!st.relics || typeof st.relics !== 'object' || Array.isArray(st.relics)) st.relics = {};
    var r = st.relics;
    if (typeof r.seq !== 'number' || !isFinite(r.seq) || r.seq < 1) r.seq = 1;
    if (!r.items || typeof r.items !== 'object' || Array.isArray(r.items)) r.items = {};
    if (!r.eq || typeof r.eq !== 'object' || Array.isArray(r.eq)) r.eq = {};
    if (typeof r.shards !== 'number' || !isFinite(r.shards) || r.shards < 0) r.shards = 0;
    if (!r.dungeon || typeof r.dungeon !== 'object' || Array.isArray(r.dungeon)) r.dungeon = { day: '', runs: 0, total: 0 };
    /* 사용자가 직접 비우거나 바꾼 슬롯 — 자동 스타터 마이그레이션이 다시 채우지 않음 */
    if (!r.noAuto || typeof r.noAuto !== 'object' || Array.isArray(r.noAuto)) r.noAuto = {};
    return r;
  }
  function itemOf(id, r) {
    r = r || R(); if (!r) return null;
    return r.items[id] || null;
  }
  function eqOf(cardId, r) {
    r = r || R(); if (!r) return {};
    var e = r.eq[cardId];
    return (e && typeof e === 'object' && !Array.isArray(e)) ? e : {};
  }
  function isEquipped(id, r) {
    r = r || R(); if (!r) return false;
    var keys = Object.keys(r.eq);
    for (var i = 0; i < keys.length; i++) {
      var e = r.eq[keys[i]];
      if (e && typeof e === 'object') {
        for (var k in SLOT_META) if (e[k] === id) return keys[i];
      }
    }
    return false;
  }
  function equippedCount(r) {
    r = r || R(); if (!r) return 0;
    var n = 0;
    Object.keys(r.eq).forEach(function (cid) {
      var e = r.eq[cid]; if (!e) return;
      for (var k in SLOT_META) if (e[k] && r.items[e[k]]) n += 1;
    });
    return n;
  }
  function inventoryCount(r) {
    r = r || R(); if (!r) return 0;
    var total = Object.keys(r.items).length;
    return Math.max(0, total - equippedCount(r));
  }
  function totalCount(r) { r = r || R(); return r ? Object.keys(r.items).length : 0; }

  /* ── 생성 / 스탯 롤 ──────────────────────────────────────────────────── */
  function rand(a, b) { return a + Math.random() * (b - a); }
  function pick(arr, rnd) { return arr[Math.floor((rnd == null ? Math.random() : rnd) * arr.length) % arr.length]; }
  function mainBase(slot, k, grade) {
    if (slot === 'feet' && MAIN_BASE_FEET_PCT[k]) return MAIN_BASE_FEET_PCT[k][grade];
    return (MAIN_BASE[k] && MAIN_BASE[k][grade]) || 10;
  }
  function mainValue(slot, k, grade, lv) {
    var base = mainBase(slot, k, grade);
    var v = base * (1 + Math.max(0, lv || 0) * MAIN_GROW);
    return PCT_STATS[k] ? Math.round(v * 10) / 10 : Math.round(v);
  }
  function rollSubValue(k, grade) {
    var rng = SUB_RANGE[k] || [1, 2];
    var g = GRADE[grade] || GRADE.R;
    var v = rand(rng[0], rng[1]) * g.f;
    if (k === 'spd') return Math.max(1, Math.round(v));
    if (PCT_STATS[k]) return Math.round(v * 10) / 10;
    return Math.round(v);
  }
  function nextId(r) {
    r.seq = Math.max(1, Math.floor(Number(r.seq) || 1));
    var id = 'r' + r.seq.toString(36);
    while (r.items[id]) { r.seq += 1; id = 'r' + r.seq.toString(36); }
    r.seq += 1;
    return id;
  }
  /** 결정론적 난수(스타터 멱등 생성용) */
  function detRng(seed) { var s = hash(seed) % 2147483647; return function () { s = (s * 48271) % 2147483647; return (s - 1) / 2147483646; }; }
  function makeRelic(setKey, slot, grade, opt) {
    opt = opt || {};
    var rnd = opt.rnd || Math.random;
    var pool = SLOT_MAIN_POOL[slot] || ['hp'];
    var mk = opt.mainKey && pool.indexOf(opt.mainKey) >= 0 ? opt.mainKey : pool[Math.floor(rnd() * pool.length) % pool.length];
    var subs = [], used = {};
    used[mk] = 1;
    var count = (GRADE[grade] || GRADE.R).subs;
    var guard = 0;
    while (subs.length < count && guard < 40) {
      guard += 1;
      var sk = SUB_POOL[Math.floor(rnd() * SUB_POOL.length) % SUB_POOL.length];
      if (used[sk]) continue;
      /* 같은 계열(예: hp 와 hpp)은 함께 못 쓰게 — 과한 중첩 방지 */
      if (statFamily(sk) === statFamily(mk) && statFamily(sk) !== '') continue;
      used[sk] = 1;
      var rng = SUB_RANGE[sk] || [1, 2];
      var g = GRADE[grade] || GRADE.R;
      var v = (rng[0] + rnd() * (rng[1] - rng[0])) * g.f;
      v = sk === 'spd' ? Math.max(1, Math.round(v)) : (PCT_STATS[sk] ? Math.round(v * 10) / 10 : Math.round(v));
      subs.push([sk, v]);
    }
    return { id: opt.id || null, set: setKey, slot: slot, grade: grade, lv: 0, lock: 0, main: [mk, mainValue(slot, mk, grade, 0)], subs: subs };
  }
  function statFamily(k) {
    if (k === 'hp' || k === 'hpp') return 'hp';
    if (k === 'atk' || k === 'atkp') return 'atk';
    if (k === 'def' || k === 'defp') return 'def';
    return '';
  }
  /** 새 유물을 state.relics.items 에 등록 (보관함 상한 체크) */
  function grantRelic(state, setKey, grade, opt) {
    var r = R(state); if (!r) return null;
    if (inventoryCount(r) >= CAP) return null;
    var it = makeRelic(setKey, opt && opt.slot ? opt.slot : pick(SLOT_ORDER), grade, opt);
    it.id = nextId(r);
    it.main = [it.main[0], mainValue(it.slot, it.main[0], it.grade, 0)];
    r.items[it.id] = it;
    return it;
  }
  function removeRelic(id) {
    var r = R(); if (!r || !r.items[id]) return false;
    if (isEquipped(id, r)) return false;
    delete r.items[id];
    return true;
  }

  /* ── 전 캐릭터 맞춤 추천 세트 매핑 ──────────────────────────────────── */
  function cardById(id) {
    try { if (global.GachaEngine && GachaEngine.BY_ID) return GachaEngine.BY_ID[id] || null; } catch (e) {}
    var br = BR(); if (br && br.card) return br.card(id);
    return null;
  }
  function roleOf(card) {
    try { if (global.GachaParty && global.GachaParty.of) return global.GachaParty.of(card); } catch (e) {}
    if (card && card.position) return card.position;
    return 'dealer';
  }
  function skillTypeOf(card) {
    try { if (global.GachaSkills && global.GachaSkills.spec) { var sp = global.GachaSkills.spec(card); return (sp && sp.type) || ''; } } catch (e) {}
    return '';
  }
  function elemOf(card) {
    try { var nc = NC(); if (nc && nc.elementOf) return nc.elementOf(card).key; } catch (e) {}
    return '';
  }
  function destinyKeyOf(card) {
    try { var nc = NC(); if (nc && nc.destinyKeyOf) return nc.destinyKeyOf(card); } catch (e) {}
    return '';
  }
  /** 💎 카드 1:1 추천 유물 세트 — 역할 · 속성 · 성흔 · 스킬 타입을 모두 분석 (누락 0 · 항상 1개 반환) */
  function getRecommendedRelicSet(cardOrId) {
    var card = (typeof cardOrId === 'string') ? cardById(cardOrId) : cardOrId;
    if (!card) return 'aegis';
    var role = roleOf(card);
    var dz = destinyKeyOf(card);
    var el = elemOf(card);
    var st = skillTypeOf(card);
    var aoe = st === 'burn' || st === 'poison' || st === 'bleed' || st === 'vuln';
    if (role === 'healer') return (dz === 'abundance' || el === 'imaginary') ? 'bloom' : 'bloom';
    if (role === 'support') return (dz === 'preserve' || el === 'ice') ? 'bulwark' : 'echo';
    if (dz === 'preserve') return 'bulwark';
    if (dz === 'abundance') return 'bloom';
    if (role === 'sub') {
      if (dz === 'void' || el === 'quantum' || st === 'weaken' || st === 'vuln') return 'rupture';
      if (dz === 'knowledge' || dz === 'harmony') return 'echo';
      return 'gale';
    }
    /* dealer */
    if (aoe || el === 'fire' || dz === 'elation') return 'pyre';
    if (dz === 'void' || el === 'quantum') return 'rupture';
    if (dz === 'hunt' || el === 'wind') return 'gale';
    if (el === 'physical' && dz === 'knowledge') return 'aegis';
    if (dz === 'harmony' || dz === 'knowledge' || dz === 'memory') return 'starblade';
    return 'starblade';
  }
  function recommendedSetId(cardOrId) { return getRecommendedRelicSet(cardOrId); }
  function starterGradeFor(card) {
    var g = (card && card.grade) || 'E';
    var rk = 0;
    try { if (global.GachaEngine && GachaEngine.gradeRank) rk = GachaEngine.gradeRank(g); } catch (e) { rk = 0; }
    /* E(N) · D(R) · C(HR) → R 스타터 / 그 외(SR 이상 등급) → SR 스타터 */
    return rk <= 2 ? 'R' : 'SR';
  }
  function ownedCardIds(state) {
    var st = state || (BR() ? BR().state : null); if (!st) return [];
    var owned = st.owned || {};
    var out = [];
    Object.keys(owned).forEach(function (id) {
      if (!(owned[id] > 0)) return;
      try { if (global.GachaParty && GachaParty.isSupporterId && GachaParty.isSupporterId(BR(), id)) return; } catch (e) {}
      out.push(id);
    });
    return out;
  }
  /** 🛡️ 멱등 마이그레이션 — 보유 카드의 '빈 슬롯'에만 맞춤 스타터 4부위를 자동 지급·장착.
   *  이미 유물이 있는 슬롯은 절대 덮어쓰지 않습니다. */
  function ensureStarters(state, opt) {
    var st = state || (BR() ? BR().state : null); if (!st) return 0;
    var r = R(st); if (!r) return 0;
    var created = 0;
    ownedCardIds(st).forEach(function (id) {
      var card = cardById(id) || { id: id, name: id, grade: 'E' };
      var setKey = getRecommendedRelicSet(card);
      var grade = starterGradeFor(card);
      var eq = r.eq[id];
      if (!eq || typeof eq !== 'object' || Array.isArray(eq)) eq = r.eq[id] = {};
      SLOT_ORDER.forEach(function (slot) {
        var cur = eq[slot];
        if (cur && r.items[cur]) return;                 // 이미 장착된 슬롯은 절대 유지
        if (r.noAuto[id] && r.noAuto[id][slot]) return; // 사용자가 비우거나 바꾼 슬롯은 건드리지 않음
        if (cur && !r.items[cur]) { delete eq[slot]; cur = null; }
        /* 빈 슬롯 — 결정론 스타터 생성 (카드+슬롯 시드) */
        var rnd = detRng(id + ':' + slot + ':' + setKey);
        var it = makeRelic(setKey, slot, grade, { rnd: rnd });
        it.id = nextId(r);
        it.starter = 1;
        r.items[it.id] = it;
        eq[slot] = it.id;
        created += 1;
      });
    });
    return created;
  }

  /* ── 장착 / 해제 / 추천 자동 장착 ───────────────────────────────────── */
  function equip(cardId, slot, relicId) {
    var r = R(); if (!r) return false;
    var it = r.items[relicId];
    if (!it || it.slot !== slot) return false;
    if (r.noAuto[cardId]) delete r.noAuto[cardId][slot];
    var eq = r.eq[cardId] && typeof r.eq[cardId] === 'object' ? r.eq[cardId] : (r.eq[cardId] = {});
    /* 다른 카드가 입고 있던 유물이면 그 카드에서 해제 */
    var prevOwner = isEquipped(relicId, r);
    if (prevOwner && prevOwner !== cardId) {
      var pe = r.eq[prevOwner];
      SLOT_ORDER.forEach(function (k) { if (pe && pe[k] === relicId) delete pe[k]; });
    }
    eq[slot] = relicId;
    return true;
  }
  function unequip(cardId, slot) {
    var r = R(); if (!r) return false;
    var eq = r.eq[cardId]; if (!eq || !eq[slot]) return false;
    delete eq[slot];
    if (!r.noAuto[cardId] || typeof r.noAuto[cardId] !== 'object') r.noAuto[cardId] = {};
    r.noAuto[cardId][slot] = 1;      // 사용자가 직접 비운 슬롯 — 자동으로 다시 채우지 않음
    return true;
  }
  /** [추천 유물 자동 장착] — 보유 유물 중 추천 세트(없으면 세트 무관 최고 등급) 4부위 장착 */
  function autoEquipRecommended(cardId) {
    var br = BR(); var st = br ? br.state : null; var r = R(st); if (!r) return { ok: false, changed: 0 };
    var card = cardById(cardId); if (!card) return { ok: false, changed: 0 };
    var setKey = getRecommendedRelicSet(card);
    var eq = r.eq[cardId] && typeof r.eq[cardId] === 'object' ? r.eq[cardId] : (r.eq[cardId] = {});
    var changed = 0;
    SLOT_ORDER.forEach(function (slot) {
      var curId = eq[slot];
      var cur = curId ? r.items[curId] : null;
      if (cur && cur.set === setKey) return;              // 이미 추천 세트 장착 중
      /* 후보 : 같은 세트 · 같은 슬롯 · 보관함(미장착) 우선, 등급 높은 순 → 레벨 높은 순 */
      var cands = Object.keys(r.items).map(function (id) { return r.items[id]; }).filter(function (it) {
        return it && it.slot === slot && it.set === setKey && !isEquipped(it.id, r);
      }).sort(function (a, b) { return (GRADE[b.grade].rank - GRADE[a.grade].rank) || (b.lv - a.lv) || (b.subs.length - a.subs.length); });
      if (cands.length) {
        var prevOwner = isEquipped(cands[0].id, r);
        if (prevOwner && prevOwner !== cardId) { var pe = r.eq[prevOwner]; SLOT_ORDER.forEach(function (k) { if (pe && pe[k] === cands[0].id) delete pe[k]; }); }
        eq[slot] = cands[0].id; changed += 1;
        return;
      }
      /* 후보 없음 → 보유 유물 중 아무거나 없으면 새 스타터 */
      if (!cur) {
        var it = grantRelic(st, setKey, starterGradeFor(card), { slot: slot });
        if (it) { eq[slot] = it.id; changed += 1; }
      }
    });
    if (changed) { try { br.saveState({ immediate: true }); } catch (e) {} }
    return { ok: true, changed: changed, setKey: setKey };
  }
  /** 카드가 장착한 유물 요약 (UI/알림용) */
  function summaryFor(state, cardId) {
    var r = R(state); if (!r) return null;
    var eq = eqOf(cardId, r);
    var sets = {}, pieces = 0, list = [];
    SLOT_ORDER.forEach(function (slot) {
      var it = eq[slot] && r.items[eq[slot]];
      if (!it) return;
      pieces += 1;
      sets[it.set] = (sets[it.set] || 0) + 1;
      list.push(it);
    });
    var setRows = Object.keys(sets).map(function (k) { var s = SETS[k]; return { id: k, name: s ? s.name : k, color: s ? s.color : '#fff', count: sets[k], lv: sets[k] >= 4 ? 4 : (sets[k] >= 2 ? 2 : 0) }; });
    return { pieces: pieces, sets: setRows, items: list };
  }

  /* ── 스탯 집계 (주옵 + 부옵 + 2/4세트 + 성흔 공명) ───────────────────── */
  function addStat(acc, k, v) {
    if (!v) return;
    if (k === 'hp' || k === 'atk' || k === 'def') acc.flat[k] += v;
    else if (k === 'hpp' || k === 'atkp' || k === 'defp') acc.pct[k] += v;
    else acc[k] = (acc[k] || 0) + v;
  }
  function setFxText(s) {
    return { '2세트': s.fx2Text, '4세트': s.fx4Text };
  }
  /** 장착 유물 전체 보너스 (실제 전투 스탯 반영용) */
  function statBonus(state, cardId, card) {
    var r = R(state);
    var acc = { flat: { hp: 0, atk: 0, def: 0 }, pct: { hpp: 0, atkp: 0, defp: 0 }, cr: 0, cd: 0, spd: 0, heal: 0, brk: 0, dr: 0, spStart: 0, spPerTurn: 0, regen: 0, weakDmg: 0, skillDmg: 0, followDmg: 0, shieldPct: 0, resonance: 0, resonanceSet: null, sets: [] };
    if (!r) return acc;
    var eq = eqOf(cardId, r);
    var setCounts = {};
    SLOT_ORDER.forEach(function (slot) {
      var it = eq[slot] && r.items[eq[slot]];
      if (!it) return;
      addStat(acc, it.main[0], Number(it.main[1]) || 0);
      (it.subs || []).forEach(function (s) { if (s && s[0]) addStat(acc, s[0], Number(s[1]) || 0); });
      setCounts[it.set] = (setCounts[it.set] || 0) + 1;
    });
    Object.keys(setCounts).forEach(function (setId) {
      var s = SETS[setId]; if (!s) return;
      var n = setCounts[setId];
      if (n >= 2) { Object.keys(s.fx2).forEach(function (k) { addStat(acc, k, s.fx2[k]); }); }
      if (n >= 4) { Object.keys(s.fx4).forEach(function (k) { addStat(acc, k, s.fx4[k]); }); }
      acc.sets.push({ id: setId, name: s.name, color: s.color, count: n, lv: n >= 4 ? 4 : (n >= 2 ? 2 : 0) });
    });
    /* ★ 성흔 공명! — 카드 성흔과 궁합인 유물 세트를 2세트 이상 장착하면 추가 보너스 */
    try {
      var c = card || cardById(cardId);
      var nc = NC();
      var aff = (nc && nc.relicAffinityOf) ? nc.relicAffinityOf(c) : null;
      if (aff && setCounts[aff] >= 2) {
        var lv = setCounts[aff] >= 4 ? 4 : 2;
        acc.resonance = lv; acc.resonanceSet = aff;
        addStat(acc, 'atkp', lv >= 4 ? 6 : 4);
        if (lv >= 4) { addStat(acc, 'cr', 5); addStat(acc, 'cd', 10); addStat(acc, 'spd', 4); }
      }
    } catch (e) {}
    /* 반올림 정리 */
    ['cr', 'cd', 'heal', 'brk', 'dr', 'weakDmg', 'skillDmg', 'followDmg', 'regen', 'shieldPct'].forEach(function (k) { acc[k] = Math.round((acc[k] || 0) * 10) / 10; });
    ['pct'].forEach(function (k) { Object.keys(acc.pct).forEach(function (kk) { acc.pct[kk] = Math.round(acc.pct[kk] * 10) / 10; }); });
    return acc;
  }

  /* ── 강화 (+0 → +15 · +3/+6/+9/+12/+15 마다 부옵션 추가/강화) ───────── */
  function enhanceCost(it) {
    var g = GRADE[it.grade] || GRADE.R;
    var lv = Number(it.lv) || 0;
    var mul = 1 + lv * 0.08;
    return { credits: Math.round(g.enhCred * mul), shards: Math.max(1, Math.round(g.enhShard * (1 + lv * 0.06))) };
  }
  function rollEnhanceStep(it, lv) {
    /* lv 은 방금 도달한 레벨(+3/+6/...). 새 부옵 추가 또는 기존 부옵 강화 */
    it.subs = Array.isArray(it.subs) ? it.subs : [];
    var info = null;
    var MAX_SUB = 4;
    if (it.subs.length >= MAX_SUB) {
      var idx = Math.floor(Math.random() * it.subs.length);
      var k = it.subs[idx][0];
      var rng = SUB_RANGE[k] || [1, 2];
      var g = GRADE[it.grade] || GRADE.R;
      var gain = rand(rng[0], rng[1]) * g.f * 0.75;
      gain = k === 'spd' ? Math.max(1, Math.round(gain)) : (PCT_STATS[k] ? Math.round(gain * 10) / 10 : Math.round(gain));
      it.subs[idx][1] = Math.round((Number(it.subs[idx][1]) + gain) * 10) / 10;
      info = { kind: 'upgrade', k: k, gain: gain, value: it.subs[idx][1] };
    } else {
      var used = {}; used[it.main[0]] = 1;
      it.subs.forEach(function (s) { used[s[0]] = 1; });
      var cands = SUB_POOL.filter(function (k) { return !used[k] && statFamily(k) !== statFamily(it.main[0]); });
      if (!cands.length) cands = SUB_POOL.filter(function (k) { return !used[k]; });
      if (!cands.length) return null;
      var nk = cands[Math.floor(Math.random() * cands.length)];
      var v = rollSubValue(nk, it.grade);
      it.subs.push([nk, v]);
      info = { kind: 'new', k: nk, gain: v, value: v };
    }
    return info;
  }
  /** 강화 1회 — 성운 크레딧 + 유물 파편 소모 · 결과 반환 */
  function enhanceOnce(itemId) {
    var br = BR(); var st = br ? br.state : null; var r = R(st); if (!r) return { ok: false, msg: '상태 없음' };
    var it = r.items[itemId]; if (!it) return { ok: false, msg: '유물을 찾을 수 없어요.' };
    if ((Number(it.lv) || 0) >= MAX_LV) return { ok: false, msg: '이미 +' + MAX_LV + ' 최대 강화예요.' };
    var cost = enhanceCost(it);
    if ((Number(st.credits) || 0) < cost.credits) return { ok: false, msg: '성운 크레딧이 부족해요 (필요 ' + fmt(cost.credits) + ')' };
    if ((Number(r.shards) || 0) < cost.shards) return { ok: false, msg: '유물 파편이 부족해요 (필요 ' + fmt(cost.shards) + ')' };
    st.credits = Math.max(0, Math.floor((Number(st.credits) || 0) - cost.credits));
    r.shards = Math.max(0, Math.floor(r.shards - cost.shards));
    var oldLv = Number(it.lv) || 0;
    it.lv = oldLv + 1;
    /* 주옵 재계산 */
    it.main = [it.main[0], mainValue(it.slot, it.main[0], it.grade, it.lv)];
    var milestone = (it.lv % 3 === 0);
    var info = milestone ? rollEnhanceStep(it, it.lv) : null;
    try { br.saveState({ immediate: true }); } catch (e) {}
    try { if (br.renderStatus) br.renderStatus(); } catch (e) {}
    return { ok: true, lv: it.lv, cost: cost, milestone: milestone, info: info, item: it };
  }
  function enhanceMax(itemId) {
    var res = { ok: false, steps: 0, infos: [], lv: 0, msg: '' };
    for (var i = 0; i < 30; i++) {
      var r = enhanceOnce(itemId);
      if (!r.ok) { res.msg = r.msg; break; }
      res.steps += 1; res.lv = r.lv;
      if (r.info) res.infos.push({ lv: r.lv, info: r.info });
      res.ok = true;
    }
    return res;
  }
  /** 무료 강화 (+1) — 성운 탐사 휴식 등 · 비용 없이 레벨 +1 & 주옵 재계산 */
  function freeUpgrade(itemId) {
    var r = R(); if (!r || !r.items[itemId]) return null;
    var it = r.items[itemId];
    if ((Number(it.lv) || 0) >= MAX_LV) return null;
    it.lv = (Number(it.lv) || 0) + 1;
    it.main = [it.main[0], mainValue(it.slot, it.main[0], it.grade, it.lv)];
    return it;
  }
  function toggleLock(itemId) {
    var r = R(); if (!r || !r.items[itemId]) return false;
    r.items[itemId].lock = r.items[itemId].lock ? 0 : 1;
    try { BR().saveState({ immediate: true }); } catch (e) {}
    return !!r.items[itemId].lock;
  }

  /* ── 분해 ────────────────────────────────────────────────────────────── */
  function dismantleShards(it) {
    var g = GRADE[it.grade] || GRADE.R;
    return g.shard + Math.floor((Number(it.lv) || 0) / 3);
  }
  function dismantleOne(itemId) {
    var br = BR(); var r = R(br ? br.state : null); if (!r) return { ok: false, msg: '상태 없음' };
    var it = r.items[itemId]; if (!it) return { ok: false, msg: '유물을 찾을 수 없어요.' };
    if (it.lock) return { ok: false, msg: '잠긴 유물은 분해할 수 없어요.' };
    if (isEquipped(itemId, r)) return { ok: false, msg: '장착 중인 유물은 분해할 수 없어요.' };
    var got = dismantleShards(it);
    delete r.items[itemId];
    r.shards += got;
    try { br.saveState({ immediate: true }); } catch (e) {}
    return { ok: true, shards: got };
  }
  /** 일괄 분해 — 등급 필터 · 잠금/장착 중 유물은 절대 제외 */
  function batchDismantle(grades) {
    var br = BR(); var r = R(br ? br.state : null); if (!r) return { count: 0, shards: 0 };
    var want = {}; (grades && grades.length ? grades : ['R', 'SR']).forEach(function (g) { want[g] = 1; });
    var ids = [], shards = 0;
    Object.keys(r.items).forEach(function (id) {
      var it = r.items[id]; if (!it) return;
      if (!want[it.grade]) return;
      if (it.lock) return;
      if (isEquipped(id, r)) return;
      if (it.starter && it.grade === 'SR' && want.SR && false) return;
      ids.push(id); shards += dismantleShards(it);
    });
    ids.forEach(function (id) { delete r.items[id]; });
    r.shards += shards;
    if (ids.length) try { br.saveState({ immediate: true }); } catch (e) {}
    return { count: ids.length, shards: shards, ids: ids };
  }
  function batchPreview(grades) {
    var r = R(); if (!r) return { count: 0, shards: 0 };
    var want = {}; (grades && grades.length ? grades : ['R', 'SR']).forEach(function (g) { want[g] = 1; });
    var count = 0, shards = 0;
    Object.keys(r.items).forEach(function (id) {
      var it = r.items[id]; if (!it || !want[it.grade] || it.lock || isEquipped(id, r)) return;
      count += 1; shards += dismantleShards(it);
    });
    return { count: count, shards: shards };
  }
  /** 강화핵(item: relic_core) → 유물 파편 변환 */
  function convertCores(n) {
    var br = BR(); var st = br ? br.state : null; var r = R(st); if (!r) return { ok: false };
    var have = Math.max(0, Math.floor(Number((st.items || {}).relic_core) || 0));
    var use = Math.min(have, Math.max(1, Math.floor(Number(n) || 1)));
    if (use <= 0) return { ok: false, msg: '보유한 유물 강화핵이 없어요.' };
    st.items.relic_core = have - use; if (st.items.relic_core <= 0) delete st.items.relic_core;
    r.shards += use * 8;
    try { br.saveState({ immediate: true }); } catch (e) {}
    return { ok: true, used: use, shards: use * 8 };
  }

  /* ── 파밍 던전 설정 ─────────────────────────────────────────────────── */
  var DIFFS = [
    { key: 'I',    label: 'I',    name: '난이도 I',    cost: 15, hpMul: 2.2, atkMul: 0.62, defMul: 0.9,  dropN: 1, credits: 60,  shards: 4,  table: [['R', 0.70], ['SR', 0.28], ['SSR', 0.02]], foes: 2 },
    { key: 'II',   label: 'II',   name: '난이도 II',   cost: 18, hpMul: 3.4, atkMul: 0.78, defMul: 1.0,  dropN: 2, credits: 100, shards: 8,  table: [['SR', 0.64], ['SSR', 0.33], ['UR', 0.03]], foes: 2 },
    { key: 'III',  label: 'III',  name: '난이도 III',  cost: 22, hpMul: 5.0, atkMul: 0.95, defMul: 1.1,  dropN: 2, credits: 150, shards: 14, table: [['SSR', 0.64], ['UR', 0.31], ['ASTRA', 0.05]], foes: 3 },
    { key: 'IV',   label: 'IV',   name: '난이도 IV',   cost: 25, hpMul: 7.2, atkMul: 1.12, defMul: 1.2,  dropN: 3, credits: 220, shards: 22, table: [['UR', 0.88], ['ASTRA', 0.12]], foes: 3 }
  ];
  function rollGrade(table, rnd) {
    var r = rnd == null ? Math.random() : rnd, acc = 0;
    for (var i = 0; i < table.length; i++) { acc += table[i][1]; if (r < acc) return table[i][0]; }
    return table[table.length - 1][0];
  }

  /* ── UI 상태 ─────────────────────────────────────────────────────────── */
  var BRIDGE = null, root = null, mounted = false;
  var UI = { tab: 'dungeon', set: 'starblade', diff: 1, sel: null, invGrade: 'all', invSet: 'all', eqCard: '', batch: { R: 1, SR: 1, SSR: 0, UR: 0, ASTRA: 0 }, lastEnh: null, flash: '', toastMsg: '', dungeonTab: 'dungeon' };
  var bindBR = function () { BRIDGE = BR(); return BRIDGE; };
  function q(sel) { return root ? root.querySelector(sel) : null; }
  function qa(sel) { return root ? Array.prototype.slice.call(root.querySelectorAll(sel)) : []; }

  function creditIco() { return '<i class="ni-credit" style="display:inline-block;width:1em;height:1em;background:currentColor;-webkit-mask:var(--x)" aria-hidden="true"></i>'; }

  /* ── 렌더: 공통 헤더/탭 ──────────────────────────────────────────────── */
  function render() {
    if (!root) return;
    var br = bindBR(); if (!br) return;
    ensureStarters(br.state, { silent: true });
    var st = br.state, r = R(st);
    var tabs = [
      ['dungeon', 'gem', '성운 유물 구역'],
      ['inventory', 'box', '유물 보관함'],
      ['equip', 'card', '카드 장착 · 추천']
    ];
    var head =
      '<div class="rl-head">' +
        '<div class="rl-res">' +
          '<span class="rl-res-chip shard">' + ico('gem') + ' 유물 파편 <b id="rlShards">' + fmt(r.shards) + '</b></span>' +
          '<span class="rl-res-chip cred">' + ico('credit') + ' 성운 크레딧 <b>' + fmt(st.credits || 0) + '</b></span>' +
          '<span class="rl-res-chip cap">' + ico('box') + ' 보관함 <b>' + fmt(inventoryCount(r)) + ' / ' + CAP + '</b><small>장착 제외</small></span>' +
        '</div>' +
        '<div class="rl-tabs" role="tablist" aria-label="유물 메뉴">' +
          tabs.map(function (t) { return '<button class="rl-tab' + (UI.tab === t[0] ? ' is-on' : '') + '" type="button" role="tab" aria-selected="' + (UI.tab === t[0]) + '" data-rltab="' + t[0] + '">' + ico(t[1]) + ' ' + t[2] + '</button>'; }).join('') +
        '</div>' +
      '</div>';
    var body = UI.tab === 'dungeon' ? dungeonHtml() : (UI.tab === 'inventory' ? inventoryHtml() : equipHtml());
    root.innerHTML = '<div class="rl-wrap">' + head + '<div class="rlc-body">' + body + '</div></div>';
    bind();
  }

  /* ── 렌더: 파밍 던전 ─────────────────────────────────────────────────── */
  function dungeonHtml() {
    var br = bindBR(); var st = br.state;
    var set = SETS[UI.set] || SETS.starblade;
    var setTabs = SET_ORDER.map(function (k) {
      var s = SETS[k];
      return '<button class="rl-set-tab' + (UI.set === k ? ' is-on' : '') + '" type="button" data-rlset="' + k + '" style="--sc:' + s.color + '" aria-pressed="' + (UI.set === k) + '">' +
        '<span class="rst-ic">' + setIcon(k) + '</span><span class="rst-tx"><b>' + esc(s.name) + '</b><i>' + esc(s.tag) + '</i></span></button>';
    }).join('');
    var diffs = DIFFS.map(function (d, idx) {
      var table = d.table.map(function (t) { return '<span class="rl-drop g-' + t[0] + '" style="--gc:' + GRADE[t[0]].color + '">' + t[0] + ' <b>' + Math.round(t[1] * 100) + '%</b></span>'; }).join('');
      return '<div class="rl-diff' + (UI.diff === idx ? ' is-on' : '') + '" data-rldiff="' + idx + '" style="--sc:' + set.color + '">' +
        '<div class="rld-top"><span class="rld-roman">' + d.label + '</span><b>' + d.name + '</b><em>' + ico('stamina') + ' -' + d.cost + '</em></div>' +
        '<div class="rld-drops"><small>유물 드롭</small>' + table + '<span class="rld-cnt">×' + d.dropN + '</span></div>' +
        '<div class="rld-extra">' + ico('credit') + ' +' + fmt(d.credits) + ' · ' + ico('gem') + ' +' + fmt(d.shards) + ' · 적 ' + d.foes + '명</div>' +
        '<button class="solid-btn sm rld-go" type="button" data-rlgo="' + idx + '">' + ico('sword') + ' 입장</button>' +
      '</div>';
    }).join('');
    var recCount = 0, aff = (NC() && NC().DESTINY_RELIC_AFFINITY) ? Object.keys(NC().DESTINY_RELIC_AFFINITY).filter(function (k) { return NC().DESTINY_RELIC_AFFINITY[k] === UI.set; }) : [];
    return '<div class="rl-dungeon">' +
      '<div class="rl-set-tabs" role="tablist" aria-label="유물 세트 선택">' + setTabs + '</div>' +
      '<div class="rl-setcard" style="--sc:' + set.color + '">' +
        '<div class="rl-sc-ico">' + setIcon(UI.set) + '</div>' +
        '<div class="rl-sc-tx">' +
          '<div class="rl-sc-head"><h3>' + esc(set.name) + '</h3><span class="rl-sc-tag">' + esc(set.tag) + '</span></div>' +
          '<p>' + esc(set.desc) + '</p>' +
          '<div class="rl-sc-fx">' +
            '<span class="fx2"><b>2세트</b> ' + esc(set.fx2Text) + '</span>' +
            '<span class="fx4"><b>4세트</b> ' + esc(set.fx4Text) + '</span>' +
          '</div>' +
          (aff.length ? '<p class="rl-sc-res">' + ico('sparkle') + ' 궁합 성흔 — ' + aff.map(function (k) { return esc(NC().DESTINIES[k].name); }).join(' · ') + ' <b>★ 성흔 공명!</b> (이 세트 2개 이상 장착 시 추가 보너스)</p>' : '') +
        '</div>' +
      '</div>' +
      '<div class="rl-diffs">' + diffs + '</div>' +
      '<p class="rl-note">' + ico('bulb') + ' 입장 시 <b>번개 에너지</b>를 소모하고, 승리하면 선택한 세트의 유물이 떨어져요. 보관함이 가득 차면 유물 대신 <b>유물 파편</b>으로 환급됩니다. (보관함 ' + CAP + '개 · 장착 중 유물 제외)</p>' +
      '</div>';
  }

  /* ── 렌더: 보관함(인벤토리 + 강화/분해) ─────────────────────────────── */
  function invList() {
    var r = R(); if (!r) return [];
    return Object.keys(r.items).map(function (id) { return r.items[id]; }).filter(Boolean)
      .filter(function (it) { return UI.invGrade === 'all' || it.grade === UI.invGrade; })
      .filter(function (it) { return UI.invSet === 'all' || it.set === UI.invSet; })
      .sort(function (a, b) {
        var eqA = isEquipped(a.id, r) ? 0 : 1, eqB = isEquipped(b.id, r) ? 0 : 1;
        if (eqA !== eqB) return eqA - eqB;
        return (GRADE[b.grade].rank - GRADE[a.grade].rank) || (b.lv - a.lv) || (SLOT_ORDER.indexOf(a.slot) - SLOT_ORDER.indexOf(b.slot));
      });
  }
  function relicCardHtml(it, opt) {
    var r = R(); var eqBy = isEquipped(it.id, r); var s = SETS[it.set] || { name: it.set, color: '#aaa' };
    var g = GRADE[it.grade] || GRADE.R;
    return '<button class="rl-item' + (UI.sel === it.id ? ' is-sel' : '') + (eqBy ? ' is-eq' : '') + (it.lock ? ' is-lock' : '') + '" type="button" data-rlitem="' + esc(it.id) + '" style="--sc:' + s.color + ';--gc:' + g.color + '">' +
      '<span class="rli-top"><span class="rli-slot">' + ico(SLOT_META[it.slot].ico) + ' ' + SLOT_META[it.slot].name + '</span><em class="rli-grade">' + it.grade + '</em></span>' +
      '<span class="rli-set">' + setIcon(it.set, 'sm') + esc(s.name) + '</span>' +
      '<span class="rli-main">' + esc(statLine(it.main[0], it.main[1])) + '</span>' +
      '<span class="rli-lv">' + ico('bolt') + ' +' + it.lv + (it.subs && it.subs.length ? ' · 부옵 ' + it.subs.length : '') + '</span>' +
      '<span class="rli-flags">' + (eqBy ? '<i class="eq">장착 중</i>' : '') + (it.lock ? '<i class="lk">' + ico('lock') + '</i>' : '') + '</span>' +
    '</button>';
  }
  function invDetailHtml() {
    var r = R(); var it = UI.sel ? r.items[UI.sel] : null;
    if (!it) return '<div class="rl-detail is-empty"><p>' + ico('gem') + ' 왼쪽에서 유물을 고르면 강화 · 잠금 · 분해를 할 수 있어요.</p></div>';
    var s = SETS[it.set] || { name: it.set, color: '#aaa', fx2Text: '', fx4Text: '' };
    var g = GRADE[it.grade] || GRADE.R;
    var cost = enhanceCost(it);
    var eqBy = isEquipped(it.id, r);
    var max = it.lv >= MAX_LV;
    var can = !max && (Number(BR() ? BR().state.credits : 0) || 0) >= cost.credits && r.shards >= cost.shards;
    var nextMilestone = Math.min(MAX_LV, Math.ceil((it.lv + 1) / 3) * 3);
    var subsHtml = (it.subs || []).map(function (sb, i) {
      var isNew = UI.lastEnh && UI.lastEnh.id === it.id && UI.lastEnh.lv === it.lv && UI.lastEnh.info && UI.lastEnh.info.kind === 'new' && UI.lastEnh.info.k === sb[0];
      var isUp = UI.lastEnh && UI.lastEnh.id === it.id && UI.lastEnh.lv === it.lv && UI.lastEnh.info && UI.lastEnh.info.kind === 'upgrade' && UI.lastEnh.info.k === sb[0];
      return '<li class="' + (isNew ? 'is-new' : '') + (isUp ? 'is-up' : '') + '"><i>' + (isNew ? 'NEW ' : (isUp ? '▲ ' : '')) + esc(statLabel(sb[0])) + '</i><b>+' + statValTxt(sb[0], sb[1]) + '</b></li>';
    }).join('') || '<li class="rl-nosub"><i>부옵션 없음</i><b>+3 강화 시 추가</b></li>';
    var enhInfo = '';
    if (UI.lastEnh && UI.lastEnh.id === it.id && UI.lastEnh.info) {
      var inf = UI.lastEnh.info;
      enhInfo = '<div class="rl-enh-res ' + (inf.kind === 'new' ? 'new' : 'up') + '">' + ico('sparkle') + ' +' + UI.lastEnh.lv + ' 달성 — ' +
        (inf.kind === 'new' ? '새 부옵션 <b>' + esc(statLabel(inf.k) + ' +' + statValTxt(inf.k, inf.value)) + '</b> 적중!' : '<b>' + esc(statLabel(inf.k)) + ' +' + statValTxt(inf.k, inf.gain) + '</b> 강화! (→ +' + statValTxt(inf.k, inf.value) + ')') + '</div>';
    } else if (UI.lastEnh && UI.lastEnh.id === it.id && UI.lastEnh.done) {
      enhInfo = '';
    }
    return '<div class="rl-detail" style="--sc:' + s.color + ';--gc:' + g.color + '">' +
      '<div class="rld-head"><span class="rld-ico">' + setIcon(it.set) + '</span><div class="rld-tx"><em class="rld-grade">' + it.grade + ' · ' + SLOT_META[it.slot].part + ' (' + SLOT_META[it.slot].name + ')</em><b>' + esc(s.name) + '</b><i>' + esc(s.tag) + (eqBy ? ' · ' + ico('check') + ' 장착 중' : '') + (it.lock ? ' · ' + ico('lock') + ' 잠금' : '') + '</i></div></div>' +
      '<div class="rl-enh-bar"><div class="rleb-lv">' + ico('bolt') + ' +<b>' + it.lv + '</b><span>/ ' + MAX_LV + '</span></div><div class="rleb-pips">' + (function () { var p = ''; for (var i = 1; i <= MAX_LV; i++) p += '<i class="' + (i <= it.lv ? 'on' : '') + (i % 3 === 0 ? ' ms' : '') + '"></i>'; return p; })() + '</div><small>+3 · +6 · +9 · +12 · +15 마다 부옵션 추가/강화</small></div>' +
      '<ul class="rl-stats"><li class="main"><i>주옵션 · ' + esc(statLabel(it.main[0])) + '</i><b>+' + statValTxt(it.main[0], it.main[1]) + '</b></li>' + subsHtml + '</ul>' +
      enhInfo +
      '<div class="rl-cost"><span>' + ico('credit') + ' <b>' + fmt(cost.credits) + '</b> 크레딧</span><span>' + ico('gem') + ' <b>' + fmt(cost.shards) + '</b> 파편</span>' + (nextMilestone > it.lv ? '<em>다음 단계 +' + nextMilestone + ' — 부옵션 ' + (nextMilestone === 15 ? '강화' : ((it.subs || []).length >= 4 ? '강화' : '추가')) + '</em>' : '') + '</div>' +
      '<div class="rl-acts">' +
        (max ? '<span class="rl-max">' + ico('sparkle') + ' MAX +' + MAX_LV + '</span>' :
          '<button class="solid-btn sm" type="button" id="rlEnh1"' + (can ? '' : ' disabled') + '>' + ico('bolt') + ' +1 강화</button>' +
          '<button class="ghost-btn sm" type="button" id="rlEnhMax"' + (can ? '' : ' disabled') + '>' + ico('sparkle') + ' 최대 강화</button>') +
        '<button class="ghost-btn sm" type="button" id="rlLock">' + ico(it.lock ? 'lock' : 'unlock') + ' ' + (it.lock ? '잠금 해제' : '잠금') + '</button>' +
        (eqBy ? '' : '<button class="ghost-btn sm danger" type="button" id="rlDis">' + ico('recycle') + ' 분해 (+' + fmt(dismantleShards(it)) + ' 파편)</button>') +
      '</div>' +
      (eqBy ? '<p class="rl-eqnote">' + ico('lock') + ' 다른 카드에 장착 중이에요 — 분해하려면 먼저 해제하세요.</p>' : (it.lock ? '<p class="rl-eqnote">' + ico('lock') + ' 잠금 상태 — 분해할 수 없어요.</p>' : '')) +
    '</div>';
  }
  function inventoryHtml() {
    var br = bindBR(); var st = br.state; var r = R(st);
    var list = invList();
    var grades = ['all'].concat(GRADES);
    var gradeChips = grades.map(function (g) {
      var lbl = g === 'all' ? '전체' : g, col = g === 'all' ? '#b9c6ff' : GRADE[g].color;
      return '<button class="rl-fchip' + (UI.invGrade === g ? ' is-on' : '') + '" type="button" data-rlinvg="' + g + '" style="--gc:' + col + '">' + lbl + '</button>';
    }).join('');
    var setChips = '<button class="rl-fchip' + (UI.invSet === 'all' ? ' is-on' : '') + '" type="button" data-rlinvs="all">전체 세트</button>' + SET_ORDER.map(function (k) {
      var s = SETS[k];
      return '<button class="rl-fchip' + (UI.invSet === k ? ' is-on' : '') + '" type="button" data-rlinvs="' + k + '" style="--gc:' + s.color + '">' + esc(s.name) + '</button>';
    }).join('');
    var grid = list.length ? '<div class="rl-grid">' + list.slice(0, 200).map(function (it) { return relicCardHtml(it); }).join('') + '</div>' : '<p class="empty-note">조건에 맞는 유물이 없어요. 성운 유물 구역에서 파밍해 보세요!</p>';
    var bp = batchPreview(Object.keys(UI.batch).filter(function (k) { return UI.batch[k]; }));
    var batchBox = '<div class="rl-batch"><b>' + ico('recycle') + ' 일괄 분해</b>' +
      '<div class="rlb-grades">' + GRADES.map(function (g) {
        return '<label class="rlb-g" style="--gc:' + GRADE[g].color + '"><input type="checkbox" data-rlbatch="' + g + '"' + (UI.batch[g] ? ' checked' : '') + ' /> ' + g + '</label>';
      }).join('') + '</div>' +
      '<span class="rlb-prev">선택 등급 중 <b>' + bp.count + '개</b> → ' + ico('gem') + ' <b>' + fmt(bp.shards) + ' 파편</b> <em>(잠금 · 장착 중 유물은 제외)</em></span>' +
      '<button class="ghost-btn sm danger" type="button" id="rlBatchGo"' + (bp.count ? '' : ' disabled') + '>일괄 분해</button></div>';
    var cores = Math.max(0, Math.floor(Number((st.items || {}).relic_core) || 0));
    var coreBox = cores > 0 ? '<button class="ghost-btn sm" type="button" id="rlCoreUse">' + ico('gem') + ' 유물 강화핵 ' + fmt(cores) + '개 → 파편 +' + fmt(cores * 8) + '</button>' : '';
    return '<div class="rl-inv">' +
      '<div class="rl-filters"><div class="rlf-row"><small>등급</small>' + gradeChips + '</div><div class="rlf-row"><small>세트</small>' + setChips + '</div></div>' +
      '<div class="rl-inv-grid">' +
        '<div class="rl-listwrap">' + grid + (list.length > 200 ? '<p class="rl-more">앞 200개만 표시 — 필터로 좁혀 보세요.</p>' : '') + '</div>' +
        '<div class="rl-side">' + invDetailHtml() + batchBox + coreBox + '</div>' +
      '</div>' +
    '</div>';
  }

  /* ── 렌더: 카드 장착 · 추천 ──────────────────────────────────────────── */
  function equipHtml() {
    var br = bindBR(); var st = br.state;
    var ids = ownedCardIds(st);
    if (!UI.eqCard || ids.indexOf(UI.eqCard) < 0) {
      var pt = [];
      try { pt = global.GachaParty ? GachaParty.ids(st) : []; } catch (e) { pt = []; }
      UI.eqCard = pt.length ? pt[0] : (ids[0] || '');
    }
    var card = UI.eqCard ? cardById(UI.eqCard) : null;
    var listHtml = ids.map(function (id) {
      var c = cardById(id) || { name: id, grade: 'E' };
      var sm = summaryFor(st, id);
      var pieces = sm ? sm.pieces : 0;
      return '<button class="rl-cardpick' + (UI.eqCard === id ? ' is-on' : '') + '" type="button" data-rlcard="' + esc(id) + '">' +
        '<b>' + esc(c.name) + '</b><i>' + esc(gradeName(c.grade)) + ' · 유물 ' + pieces + '/4</i></button>';
    }).join('') || '<p class="empty-note">보유한 카드가 없어요.</p>';
    var detail = '';
    if (card) {
      var recKey = getRecommendedRelicSet(card);
      var rec = SETS[recKey];
      var eq = eqOf(UI.eqCard, R(st));
      var bonus = statBonus(st, UI.eqCard, card);
      var setRows = (bonus.sets || []).map(function (s) {
        var def = SETS[s.id];
        return '<span class="rl-eq-set" style="--sc:' + s.color + '">' + setIcon(s.id, 'sm') + '<b>' + esc(s.name) + '</b> <em>' + s.count + '개</em>' + (s.lv >= 4 ? '<i class="l4">4세트</i>' : (s.lv >= 2 ? '<i class="l2">2세트</i>' : '')) + '</span>';
      }).join('');
      var slotsHtml = SLOT_ORDER.map(function (slot) {
        var it = eq[slot] ? R(st).items[eq[slot]] : null;
        if (!it) return '<div class="rl-slot is-empty"><span class="rls-lb">' + ico(SLOT_META[slot].ico) + ' ' + SLOT_META[slot].name + ' · ' + SLOT_META[slot].part + '</span><b>비어 있음</b><i>추천 자동 장착으로 채우기</i></div>';
        var s = SETS[it.set] || { name: it.set, color: '#aaa' };
        return '<div class="rl-slot" style="--sc:' + s.color + '"><span class="rls-lb">' + ico(SLOT_META[slot].ico) + ' ' + SLOT_META[slot].name + ' · ' + SLOT_META[slot].part + '</span>' +
          '<span class="rls-main">' + setIcon(it.set, 'sm') + '<b>' + esc(statLine(it.main[0], it.main[1])) + '</b></span>' +
          '<span class="rls-sub"><em>' + it.grade + ' +' + it.lv + '</em> ' + (it.subs || []).map(function (sb) { return esc(statLabel(sb[0])) + ' +' + statValTxt(sb[0], sb[1]); }).join(' · ') + '</span>' +
          '<button class="ghost-btn xs" type="button" data-rlunequip="' + slot + '">해제</button></div>';
      }).join('');
      var statRows = '';
      var addLine = function (label, v) { if (v) statRows += '<li><i>' + label + '</i><b>+' + (PCT_STATS[label] || v % 1 ? v : Math.round(v)) + '</b></li>'; };
      var flatTxt = [];
      if (bonus.flat.hp) flatTxt.push('체력 +' + fmt(bonus.flat.hp));
      if (bonus.pct.hpp) flatTxt.push('체력 +' + bonus.pct.hpp + '%');
      if (bonus.flat.atk) flatTxt.push('공격 +' + fmt(bonus.flat.atk));
      if (bonus.pct.atkp) flatTxt.push('공격 +' + bonus.pct.atkp + '%');
      if (bonus.flat.def) flatTxt.push('방어 +' + fmt(bonus.flat.def));
      if (bonus.pct.defp) flatTxt.push('방어 +' + bonus.pct.defp + '%');
      if (bonus.cr) flatTxt.push('치명타 확률 +' + bonus.cr + '%');
      if (bonus.cd) flatTxt.push('치명타 피해 +' + bonus.cd + '%');
      if (bonus.spd) flatTxt.push('속도 +' + bonus.spd);
      if (bonus.heal) flatTxt.push('치유량 +' + bonus.heal + '%');
      if (bonus.brk) flatTxt.push('격파 효율 +' + bonus.brk + '%');
      if (bonus.dr) flatTxt.push('받는 피해 -' + bonus.dr + '%');
      if (bonus.skillDmg) flatTxt.push('스킬 피해 +' + bonus.skillDmg + '%');
      if (bonus.weakDmg) flatTxt.push('약점 피해 +' + bonus.weakDmg + '%');
      if (bonus.followDmg) flatTxt.push('추격 피해 +' + bonus.followDmg + '%');
      if (bonus.spStart) flatTxt.push('시작 기 +' + bonus.spStart);
      if (bonus.spPerTurn) flatTxt.push('매 턴 기 +' + bonus.spPerTurn);
      if (bonus.regen) flatTxt.push('턴 회복 +' + bonus.regen + '%');
      statRows = flatTxt.length ? flatTxt.map(function (t) { return '<li><b>' + esc(t) + '</b></li>'; }).join('') : '<li class="empty">장착한 유물이 없어요</li>';
      detail = '<div class="rl-eqdetail" style="--sc:' + rec.color + '">' +
        '<div class="rl-eqd-head"><h3>' + esc(card.name) + '</h3>' +
          '<span class="rl-recbadge" style="--sc:' + rec.color + '">' + ico('sparkle') + ' 추천 세트 · ' + setIcon(recKey, 'sm') + ' ' + esc(rec.name) + '</span>' +
          (bonus.resonance ? '<span class="rl-resbadge">★ 성흔 공명! <small>' + esc((SETS[bonus.resonanceSet] || {}).name || '') + ' ' + bonus.resonance + '세트</small></span>' : '') +
        '</div>' +
        '<div class="rl-eqd-sets">' + (setRows || '<span class="rl-no-set">장착 세트 없음</span>') + '</div>' +
        '<div class="rl-slots">' + slotsHtml + '</div>' +
        '<div class="rl-total"><small>' + ico('gem') + ' 장착 유물이 더해지는 실제 전투 스탯</small><ul>' + statRows + '</ul></div>' +
        '<div class="rl-eqd-acts">' +
          '<button class="solid-btn sm" type="button" id="rlAuto">' + ico('sparkle') + ' 추천 유물 자동 장착</button>' +
          '<button class="ghost-btn sm" type="button" id="rlGoInv">' + ico('box') + ' 보관함에서 직접 고르기</button>' +
        '</div>' +
        '<p class="rl-note">' + ico('bulb') + ' <b>[추천 유물 자동 장착]</b>은 이 카드의 역할 · 속성 · 성흔에 맞는 세트(현재 추천: ' + esc(rec.name) + ')를 4부위에 맞춰 장착해요. 보관함에 있는 같은 세트 유물을 우선 사용하고, 없으면 스타터를 지급합니다.</p>' +
      '</div>';
    }
    return '<div class="rl-equip">' +
      '<div class="rl-cardpicks"><p class="rl-pick-lb">' + ico('card') + ' 보유 카드 (' + ids.length + '종) — 전원에게 맞춤 스타터 유물이 자동 적용돼 있어요</p><div class="rl-cardlist">' + listHtml + '</div></div>' +
      detail +
    '</div>';
  }
  function gradeName(g) { try { return global.gradeLabel ? global.gradeLabel(g) : g; } catch (e) { return g; } }

  /* ── 렌더: 선택 카드의 장착 유물(다른 화면에서 선택할 카드) ─────────── */
  function openPickForCard(cardId) {
    UI.tab = 'inventory'; UI.sel = null;
    openTip('보관함에서 장착할 유물을 고르세요');
  }
  function openTip(msg) { UI.toastMsg = msg || ''; }

  /* ── 바인딩 ──────────────────────────────────────────────────────────── */
  function bind() {
    var br = bindBR(); if (!root || !br) return;
    qa('[data-rltab]').forEach(function (b) { b.addEventListener('click', function () { UI.tab = b.getAttribute('data-rltab'); UI.lastEnh = null; if (window.Sound) window.Sound.ui('tab'); render(); }); });
    qa('[data-rlset]').forEach(function (b) { b.addEventListener('click', function () { UI.set = b.getAttribute('data-rlset'); if (window.Sound) window.Sound.ui('tap'); render(); }); });
    qa('[data-rldiff]').forEach(function (b) { b.addEventListener('click', function (ev) { if (ev.target.closest('[data-rlgo]')) return; UI.diff = Number(b.getAttribute('data-rldiff')) || 0; render(); }); });
    qa('[data-rlgo]').forEach(function (b) { b.addEventListener('click', function (ev) { ev.stopPropagation(); startDungeon(UI.set, Number(b.getAttribute('data-rlgo')) || 0); }); });
    qa('[data-rlinvg]').forEach(function (b) { b.addEventListener('click', function () { UI.invGrade = b.getAttribute('data-rlinvg'); render(); }); });
    qa('[data-rlinvs]').forEach(function (b) { b.addEventListener('click', function () { UI.invSet = b.getAttribute('data-rlinvs'); render(); }); });
    qa('[data-rlitem]').forEach(function (b) { b.addEventListener('click', function () { UI.sel = b.getAttribute('data-rlitem'); UI.lastEnh = null; if (window.Sound) window.Sound.ui('tap'); render(); }); });
    qa('[data-rlbatch]').forEach(function (b) { b.addEventListener('change', function () { UI.batch[b.getAttribute('data-rlbatch')] = b.checked ? 1 : 0; render(); }); });
    qa('[data-rlcard]').forEach(function (b) { b.addEventListener('click', function () { UI.eqCard = b.getAttribute('data-rlcard'); if (window.Sound) window.Sound.ui('tap'); render(); }); });
    qa('[data-rlunequip]').forEach(function (b) { b.addEventListener('click', function () { unequip(UI.eqCard, b.getAttribute('data-rlunequip')); br.saveState({ immediate: true }); render(); }); });
    var e1 = q('#rlEnh1'); if (e1) e1.addEventListener('click', function () { doEnhance(1); });
    var eM = q('#rlEnhMax'); if (eM) eM.addEventListener('click', function () { doEnhance(99); });
    var lk = q('#rlLock'); if (lk) lk.addEventListener('click', function () { toggleLock(UI.sel); render(); });
    var dis = q('#rlDis'); if (dis) dis.addEventListener('click', function () { doDismantleSelected(); });
    var bg = q('#rlBatchGo'); if (bg) bg.addEventListener('click', function () { doBatch(); });
    var cu = q('#rlCoreUse'); if (cu) cu.addEventListener('click', function () { var res = convertCores(999); if (br.toast) br.toast(res.ok ? '유물 강화핵 ' + res.used + '개 → 유물 파편 +' + res.shards : (res.msg || '변환 실패'), res.ok ? 'gold' : 'warn'); render(); });
    var au = q('#rlAuto'); if (au) au.addEventListener('click', function () {
      var res = autoEquipRecommended(UI.eqCard);
      if (br.toast) br.toast(res.ok ? '추천 유물 자동 장착 완료 — ' + SETS[res.setKey].name + (res.changed ? ' (' + res.changed + '부위 변경)' : ' (이미 장착 중)') : '카드를 찾을 수 없어요.', res.ok ? 'gold' : 'warn');
      try { if (window.Sound && window.Sound.ui) window.Sound.ui('gold'); } catch (e) {}
      render();
    });
    var gi = q('#rlGoInv'); if (gi) gi.addEventListener('click', function () { UI.tab = 'inventory'; UI.invSet = getRecommendedRelicSet(UI.eqCard); render(); });
  }
  function doEnhance(steps) {
    var br = bindBR(); if (!UI.sel) return;
    var last = null;
    for (var i = 0; i < steps; i++) {
      var res = enhanceOnce(UI.sel);
      if (!res.ok) { if (br.toast) br.toast(res.msg || '강화할 수 없어요.', 'warn'); break; }
      last = res; UI.lastEnh = { id: UI.sel, lv: res.lv, info: res.info };
      /* ＋3 배수 고등급 부옵 적중 — 반짝임 연출 */
      if (res.info) {
        UI.flash = 'rl-flash';
        try { if (window.Sound && window.Sound.ui) window.Sound.ui('gold'); } catch (e) {}
      }
    }
    if (last) {
      var it = R().items[UI.sel];
      if (it && it.grade === 'ASTRA' && it.lv >= MAX_LV && last.lv === MAX_LV) {
        if (br.toast) br.toast('★ ASTRA 신급 유물 +15 완성 — ' + SETS[it.set].name + ' ' + SLOT_META[it.slot].part + '!', 'gold');
        UI.flash = 'rl-flash big';
      }
      try { br.logActivity('relic', '💎 유물 강화 — ' + (it ? SETS[it.set].name + ' ' + SLOT_META[it.slot].part + ' +' + it.lv : ''), { id: UI.sel }); } catch (e) {}
    }
    render();
    if (UI.flash) {
      var _fl = UI.flash; UI.flash = '';
      var d = q('.rl-detail'); if (d) { d.classList.add(_fl); setTimeout(function () { if (d) d.classList.remove(_fl, 'big'); }, 900); }
    }
  }
  function doDismantleSelected() {
    var br = bindBR(); if (!UI.sel) return;
    var it = R().items[UI.sel]; if (!it) return;
    var res = dismantleOne(UI.sel);
    if (!res.ok) { if (br.toast) br.toast(res.msg, 'warn'); return; }
    if (br.toast) br.toast('유물 분해 — 유물 파편 +' + fmt(res.shards), 'gold');
    UI.sel = null; UI.lastEnh = null; render();
  }
  function doBatch() {
    var br = bindBR();
    var grades = Object.keys(UI.batch).filter(function (k) { return UI.batch[k]; });
    if (!grades.length) { if (br.toast) br.toast('분해할 등급을 하나 이상 선택해 주세요.', 'warn'); return; }
    var res = batchDismantle(grades);
    if (br.toast) br.toast(res.count ? '유물 ' + res.count + '개 분해 — 유물 파편 +' + fmt(res.shards) + ' (잠금·장착 중 제외)' : '분해할 유물이 없어요 (잠금·장착 중 제외).', res.count ? 'gold' : 'warn');
    if (res.count) { try { br.logActivity('relic', '♻️ 유물 일괄 분해 ' + res.count + '개 · 유물 파편 +' + res.shards, { count: res.count, shards: res.shards }); } catch (e) {} }
    if (UI.sel && !R().items[UI.sel]) UI.sel = null;
    render();
  }

  /* ── 파밍 던전 전투 ──────────────────────────────────────────────────── */
  function enemyCardFor(setKey) {
    var s = SETS[setKey];
    var pool = [];
    try { pool = (global.GachaEngine ? GachaEngine.POOL : []).filter(function (c) { return c && !c.deleted && /^SSS\+?$/.test(c.grade); }); } catch (e) { pool = []; }
    if (!pool.length) { try { pool = (global.GachaEngine ? GachaEngine.POOL : []).filter(function (c) { return c && !c.deleted; }); } catch (e) { pool = []; } }
    var nc = NC();
    var same = [];
    if (nc && nc.elementOf) { try { same = pool.filter(function (c) { return nc.elementOf(c).key === s.elem; }); } catch (e) { same = []; } }
    var arr = same.length ? same : pool;
    return arr[hash(setKey) % arr.length] || { id: 'enemy', name: '유물 수호자', grade: 'S', img: '' };
  }
  var battleOn = false;
  function startDungeon(setKey, diffIdx) {
    var br = bindBR(); if (!br || !root) return;
    var set = SETS[setKey]; var diff = DIFFS[diffIdx];
    if (!set || !diff) return;
    if (!global.GachaTeamBattle) { if (br.toast) br.toast('배틀 모듈을 불러오지 못했어요.', 'warn'); return; }
    var host = root;   // 이 패널 자체에 GachaTeamBattle 이 아레나를 그립니다
    var ec = enemyCardFor(setKey);
    var hpm = diff.hpMul, atkm = diff.atkMul, dm = diff.defMul;
    var foes = [];
    for (var i = 0; i < diff.foes; i++) {
      foes.push({
        card: ec, name: (i === 0 ? set.guard : set.guard + ' · 파편 ' + (i + 1)),
        hpMul: hpm * (i === 0 ? 1.15 : 0.72), atkMul: atkm * (i === 0 ? 1.05 : 0.85), defMul: dm,
        boss: i === 0, spGain: 12, skillCd: 1, grade: i === 0 ? 'SSS+' : 'SSS'
      });
    }
    var state = { spent: false, drops: [], lines: [] };
    var cfg = {
      label: ico('gem') + ' ' + set.name + ' · ' + diff.name,
      icon: ico('gem'),
      phases: [{ foes: foes, label: set.name }],
      foeMul: 1.0, skillMul: 0.9 + diffIdx * 0.08,
      rewardText: ico('gem') + ' 유물 드롭 ×' + diff.dropN + ' · ' + ico('stamina') + ' -' + diff.cost,
      tip: '',
      beforeStart: function () {
        /* 첫 입장은 입장 버튼에서 이미 차감 · '다시 하기' 는 여기서 차감 확인 */
        if (state.spent) return true;
        if (br.staminaInfinite && br.staminaInfinite()) { state.spent = true; return true; }
        if (br.spendStamina && !br.spendStamina(diff.cost)) { return false; }
        state.spent = true;
        return true;
      },
      onWin: function (S) {
        var st = br.state; var r = R(st);
        var lines = [];
        st.credits = Math.max(0, Math.floor((Number(st.credits) || 0) + diff.credits));
        r.shards += diff.shards;
        r.dungeon.day = kstDayKey();
        r.dungeon.runs = (r.dungeon.runs || 0) + 1; r.dungeon.total = (r.dungeon.total || 0) + 1;
        lines.push(ico('credit') + ' 성운 크레딧 <b>+' + fmt(diff.credits) + '</b>');
        lines.push(ico('gem') + ' 유물 파편 <b>+' + fmt(diff.shards) + '</b>');
        var drops = [];
        for (var k = 0; k < diff.dropN; k++) {
          var gr = rollGrade(diff.table);
          var it = grantRelic(st, setKey, gr);
          if (it) { drops.push(it); lines.push(setIcon(setKey, 'sm') + ' <b class="drop g-' + gr + '" style="color:' + GRADE[gr].color + '">' + gr + '</b> ' + esc(set.name) + ' · ' + SLOT_META[it.slot].name + '(' + SLOT_META[it.slot].part + ') — ' + esc(statLine(it.main[0], it.main[1]))); }
          else { r.shards += GRADE[gr].shard; lines.push(ico('box') + ' 보관함이 가득 차 <b>' + gr + '</b> 유물 → 유물 파편 <b>+' + GRADE[gr].shard + '</b> 환급'); }
        }
        state.drops = drops;
        try { br.saveState({ immediate: true }); } catch (e) {}
        try { if (br.logActivity) br.logActivity('relic', '💎 성운 유물 구역 — ' + set.name + ' ' + diff.name + ' 클리어 · 유물 ' + drops.length + '개', { set: setKey, diff: diff.key }); } catch (e) {}
        return {
          title: ico('gem') + ' 유물 파밍 승리!', lines: lines,
          epilogue: '획득한 유물은 <b>유물 보관함</b>에서 강화·장착할 수 있어요.',
          nextLabel: ico('rerun') + ' 같은 구역 다시 도전',
          onNext: function () { state.spent = false; retryDungeon(); },
          onBack: function () { battleOn = false; try { GachaTeamBattle.teardown(); } catch (e) {} render(); }
        };
      },
      onLose: function () { try { br.saveState({ immediate: true }); } catch (e) {} },
      onBack: function () { battleOn = false; try { GachaTeamBattle.teardown(); } catch (e) {} render(); }
    };
    function retryDungeon() {
      try { GachaTeamBattle.teardown(); } catch (e) {}
      startDungeon(setKey, diffIdx);
    }
    battleOn = true;
    try { GachaTeamBattle.mount(host, br); } catch (e) { battleOn = false; if (br.toast) br.toast('전투를 시작하지 못했어요.', 'warn'); render(); return; }
    var ok = GachaTeamBattle.startCustom(cfg);
    if (!ok) { battleOn = false; try { GachaTeamBattle.teardown(); } catch (e) {} render(); return; }
    if (global.GachaTeamBattle.setAuto) { try { GachaTeamBattle.setAuto(true); } catch (e) {} }
  }

  /* ── 모달 열기 / 마운트 ──────────────────────────────────────────────── */
  function open(tab) {
    var br = BR(); if (!br) return;
    if (tab) UI.tab = tab;
    UI.lastEnh = null;
    br.openModal('relic', ico('gem') + ' 유물 — 성운 유물 구역 · 보관함 · 장착', function (body) {
      var panel = document.createElement('div');
      panel.className = 'v209-panel'; panel.id = 'v209Panel';
      body.appendChild(panel);
      mount(panel, br);
    }, { full: true });
  }
  function mount(panel, bridge) {
    BRIDGE = bridge || BR();
    root = panel; mounted = true;
    render();
  }
  function teardown() {
    if (battleOn) { try { if (global.GachaTeamBattle) GachaTeamBattle.teardown(); } catch (e) {} battleOn = false; }
    mounted = false; root = null;
  }

  /* ── 카드 상세 화면 통합 (app.js 가 호출) ────────────────────────────── */
  function cardDetailHtml(card) {
    if (!card || !card.id) return '';
    var br = BR(); var st = br ? br.state : null; if (!st) return '';
    ensureStarters(st, { silent: true });
    var r = R(st); var eq = eqOf(card.id, r);
    var bonus = statBonus(st, card.id, card);
    var recKey = getRecommendedRelicSet(card); var rec = SETS[recKey];
    var pieces = SLOT_ORDER.filter(function (s) { return eq[s] && r.items[eq[s]]; }).length;
    var setTxt = (bonus.sets || []).map(function (s) { return '<span class="cd2-rlset" style="--sc:' + s.color + '">' + setIcon(s.id, 'xs') + esc(s.name) + ' <em>' + s.count + '</em>' + (s.lv >= 4 ? '<i>4</i>' : (s.lv >= 2 ? '<i>2</i>' : '')) + '</span>'; }).join('');
    var slots = SLOT_ORDER.map(function (slot) {
      var it = eq[slot] ? r.items[eq[slot]] : null;
      var s = it ? SETS[it.set] : null;
      return '<span class="cd2-rlslot' + (it ? '' : ' is-empty') + '"' + (s ? ' style="--sc:' + s.color + '"' : '') + ' title="' + esc(it ? (s.name + ' ' + SLOT_META[slot].part + ' — ' + statLine(it.main[0], it.main[1]) + (it.subs || []).map(function (sb) { return ' / ' + statLine(sb[0], sb[1]); }).join('')) : '비어 있음') + '">' +
        '<i>' + ico(SLOT_META[slot].ico) + '</i>' + (it ? setIcon(it.set, 'xs') + '<b>+' + it.lv + '</b>' : '<b>—</b>') + '</span>';
    }).join('');
    var sum = [];
    if (bonus.flat.hp) sum.push('체력 +' + fmt(bonus.flat.hp));
    if (bonus.pct.hpp) sum.push('체력 +' + bonus.pct.hpp + '%');
    if (bonus.flat.atk) sum.push('공격 +' + fmt(bonus.flat.atk));
    if (bonus.pct.atkp) sum.push('공격 +' + bonus.pct.atkp + '%');
    if (bonus.flat.def) sum.push('방어 +' + fmt(bonus.flat.def));
    if (bonus.pct.defp) sum.push('방어 +' + bonus.pct.defp + '%');
    if (bonus.cr) sum.push('치확 +' + bonus.cr + '%');
    if (bonus.cd) sum.push('치피 +' + bonus.cd + '%');
    if (bonus.spd) sum.push('속도 +' + bonus.spd);
    if (bonus.heal) sum.push('치유 +' + bonus.heal + '%');
    if (bonus.brk) sum.push('격파 +' + bonus.brk + '%');
    if (bonus.dr) sum.push('받피해 -' + bonus.dr + '%');
    return '<div class="cd2-relics" id="cd2Relics">' +
      '<div class="cd2-rl-head"><b>' + ico('gem') + ' 장착 유물 <span class="cd2-rl-pc">' + pieces + '/4</span></b>' +
        (bonus.resonance ? '<span class="cd2-rl-res">★ 성흔 공명!</span>' : '<span class="cd2-rl-rec">추천 · ' + esc(rec.name) + '</span>') + '</div>' +
      '<div class="cd2-rl-slots">' + slots + '</div>' +
      '<div class="cd2-rl-sets">' + (setTxt || '<span class="cd2-rl-noset">추천 세트: ' + esc(rec.name) + '</span>') + '</div>' +
      '<p class="cd2-rl-sum">' + (sum.length ? esc(sum.join(' · ')) : '장착 유물 없음') + '</p>' +
      '<div class="cd2-rl-acts">' +
        '<button class="solid-btn sm" type="button" id="cd2RelicAuto">' + ico('sparkle') + ' 추천 유물 자동 장착</button>' +
        '<button class="ghost-btn sm" type="button" id="cd2RelicOpen">' + ico('gem') + ' 유물 관리</button>' +
      '</div>' +
    '</div>';
  }
  function bindCardDetail(body, cardId) {
    if (!body) return;
    var au = body.querySelector('#cd2RelicAuto');
    if (au) au.addEventListener('click', function () {
      var br = BR(); var res = autoEquipRecommended(cardId);
      if (br && br.toast) br.toast(res.ok ? '추천 유물 자동 장착 — ' + SETS[res.setKey].name + (res.changed ? ' (' + res.changed + '부위 변경)' : ' (이미 장착 중)') : '카드를 찾을 수 없어요.', res.ok ? 'gold' : 'warn');
      try { if (window.GachaSound || (window.Sound && window.Sound.ui)) window.Sound.ui('gold'); } catch (e) {}
      if (global.GachaDebug && global.GachaDebug._cd2Refresh) { try { global.GachaDebug._cd2Refresh(); } catch (e) {} }
    });
    var op = body.querySelector('#cd2RelicOpen');
    if (op) op.addEventListener('click', function () { open('equip'); UI.eqCard = cardId; });
  }
  /** 파티 슬롯 미니 배지 (세트명 · 공명 별) */
  function miniBadge(card, cardId) {
    try {
      var br = BR(); var st = br ? br.state : null; if (!st || !card) return '';
      var sm = summaryFor(st, card && card.id != null ? card.id : cardId);
      if (!sm || !sm.sets.length) return '';
      var main = sm.sets.slice().sort(function (a, b) { return b.count - a.count; })[0];
      var res = (sm.sets.some(function (s) { var aff = NC() && NC().relicAffinityOf ? NC().relicAffinityOf(card) : null; return aff === s.id && s.count >= 2; }));
      return '<span class="pp-rlmini" style="--sc:' + main.color + '" title="' + esc('유물 — ' + sm.sets.map(function (s) { return s.name + ' ' + s.count; }).join(' · ')) + '">' + setIcon(main.id, 'xs') + esc(main.name) + (res ? ' ★' : '') + '</span>';
    } catch (e) { return ''; }
  }

  /* ── 디버그/검증 API ─────────────────────────────────────────────────── */
  function debugApi() {
    return {
      SETS: SETS, SET_ORDER: SET_ORDER, SLOTS: SLOT_META, GRADES: GRADES, DIFFS: DIFFS, CAP: CAP,
      recommendedSet: function (id) { return getRecommendedRelicSet(id); },
      mappingCoverage: function () {
        var pool = [];
        try { pool = (global.GachaEngine ? GachaEngine.POOL : []).filter(function (c) { return c && !c.deleted; }); } catch (e) {}
        var miss = [], dist = {};
        pool.forEach(function (c) { var k = getRecommendedRelicSet(c); if (!SETS[k]) miss.push(c.id); else dist[k] = (dist[k] || 0) + 1; });
        return { total: pool.length, mapped: pool.length - miss.length, missing: miss, dist: dist };
      },
      ensureStarters: function () { var n = ensureStarters(BR().state, { silent: true }); try { BR().saveState({ immediate: true }); } catch (e) {} return n; },
      summary: function (cardId) { return summaryFor(BR().state, cardId); },
      statBonus: function (cardId) { return statBonus(BR().state, cardId, cardById(cardId)); },
      items: function () { return Object.keys(R().items).length; },
      eq: function (cardId) { return JSON.parse(JSON.stringify(eqOf(cardId, R()))); },
      shards: function () { return R().shards; },
      grant: function (setKey, grade, opt) { var it = grantRelic(BR().state, setKey || 'starblade', grade || 'SSR', opt || {}); try { BR().saveState({ immediate: true }); } catch (e) {} return it; },
      grantRaw: function (setKey, grade, n) { var out = []; for (var i = 0; i < (n || 1); i++) out.push(grantRelic(BR().state, setKey || 'starblade', grade || 'SSR')); try { BR().saveState({ immediate: true }); } catch (e) {} return out; },
      enhanceOnce: enhanceOnce, enhanceMax: enhanceMax, toggleLock: toggleLock, dismantleOne: dismantleOne, batchDismantle: batchDismantle,
      autoEquip: autoEquipRecommended, equip: function (cid, slot, id) { var ok = equip(cid, slot, id); try { BR().saveState({ immediate: true }); } catch (e) {} return ok; }, unequip: unequip,
      setSel: function (id) { UI.sel = id; }, setTab: function (t) { UI.tab = t; }, setSet: function (s) { UI.set = s; }, setCard: function (c) { UI.eqCard = c; },
      render: render, open: open, startDungeon: startDungeon, isActive: function () { return mounted; },
      resetUI: function () { UI.sel = null; UI.lastEnh = null; },
      __setRoot: function (p) { root = p; BRIDGE = BR(); mounted = true; }
    };
  }

  global.NebulaRelics = {
    CAP: CAP, MAX_LV: MAX_LV, SLOT_ORDER: SLOT_ORDER, SLOT_META: SLOT_META, SET_ORDER: SET_ORDER, SETS: SETS, GRADES: GRADES, GRADE: GRADE, DIFFS: DIFFS,
    R: R, itemOf: itemOf, eqOf: eqOf, isEquipped: isEquipped, inventoryCount: inventoryCount, totalCount: totalCount,
    getRecommendedRelicSet: getRecommendedRelicSet, recommendedSetId: recommendedSetId,
    ensureStarters: ensureStarters, equip: equip, unequip: unequip, autoEquipRecommended: autoEquipRecommended,
    summaryFor: summaryFor, statBonus: statBonus, enhanceCost: enhanceCost, enhanceOnce: enhanceOnce, enhanceMax: enhanceMax, freeUpgrade: freeUpgrade, toggleLock: toggleLock,
    dismantleOne: dismantleOne, batchDismantle: batchDismantle, batchPreview: batchPreview, dismantleShards: dismantleShards, convertCores: convertCores,
    generateRelic: function (setKey, grade, opt) { return makeRelic(setKey || 'starblade', (opt && opt.slot) || pick(SLOT_ORDER), grade || 'SSR', opt || {}); },
    setIcon: setIcon, statLabel: statLabel, statValTxt: statValTxt, statLine: statLine,
    open: open, mount: mount, teardown: teardown, isActive: function () { return mounted; },
    cardDetailHtml: cardDetailHtml, bindCardDetail: bindCardDetail, miniBadge: miniBadge,
    debug: debugApi()
  };
})(window);
