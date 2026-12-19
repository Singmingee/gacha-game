/* =============================================================================
 *  js/nebularogue.js  ·  🌌 v209 성운 탐사 (로그라이크 미로)
 * -----------------------------------------------------------------------------
 *  · 1회 탐사 = 5층 분기 맵 + 최종 보스 (총 13노드)
 *  · 노드: ⚔️ 전투 · 💀 정예 · 📜 사건(선택지) · 🛒 상점(탐사 코인) · 🏕️ 휴식(회복·부활·유물 강화) · 👑 보스
 *  · 축복(Blessing) 5테마 — 검광(치명/공격) · 성벽(실드/생존) · 질풍(속도/재행동) · 균열(약점/격파) · 은총(회복/버프)
 *      → 같은 테마 3개 / 6개 시너지 증폭, 성흔이 맞으면 ★ 성흔 공명! (+25% · 표시)
 *  · 기물(Curio) 12종 — 코인 +50%, 첫 턴 실드, 치명 피해 +25%, 전투 후 회복 등
 *  · 파티 4인 입장(장착 유물 스탯 반영) · 방 이동 시 남은 HP 비율 유지
 *  · 중도 포기 확인 모달(보스 클리어 보상 미지급) · state.nebulaRogue 저장 → 새로고침 이어하기
 *  · 보상(타이트): 주간 첫 클리어 보너스 + 일반 완주 보상 · 최고 기록
 * ========================================================================== */
(function (global) {
  'use strict';

  function BR() { return global.GachaBattleBridge || null; }
  function NC() { return global.NebulaNewContent || null; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmt(n) { try { return Number(n || 0).toLocaleString('ko-KR'); } catch (e) { return String(n || 0); } }
  function two(n) { return (n < 10 ? '0' : '') + n; }
  function hash(s) { var h = 2166136261, str = String(s || ''); for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function mulberry(seed) { var a = (seed >>> 0) || 1; return function () { a = (a + 0x6D2B79F5) | 0; var t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function cardById(id) { try { if (global.GachaEngine && GachaEngine.BY_ID) return GachaEngine.BY_ID[id] || null; } catch (e) {} var br = BR(); return br && br.card ? br.card(id) : null; }
  function roleOf(card) { try { return (global.GachaParty && GachaParty.of) ? GachaParty.of(card) : ((card && card.position) || 'dealer'); } catch (e) { return 'dealer'; } }
  function elemOf(card) { try { var nc = NC(); return (nc && nc.elementOf) ? nc.elementOf(card) : null; } catch (e) { return null; } }
  function kstWeekKey(ts) {
    var d = new Date((ts == null ? Date.now() : ts) + 9 * 3600 * 1000);
    var day = d.getUTCDay() || 7; d.setUTCDate(d.getUTCDate() + 4 - day);
    var yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    var week = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
    return d.getUTCFullYear() + '-W' + two(week);
  }
  function kstDayKey(ts) { var d = new Date((ts == null ? Date.now() : ts) + 9 * 3600 * 1000); return d.getUTCFullYear() + '-' + two(d.getUTCMonth() + 1) + '-' + two(d.getUTCDate()); }

  /* ── 축복 5테마 ──────────────────────────────────────────────────────── */
  var THEMES = {
    blade:   { id: 'blade',   name: '검광', tag: '치명 · 공격', color: '#ff7a6b', ico: 'sword',  svg: 'M4.5 19.5l2.8-.6L19.6 6.6 17.4 4.4 5.1 16.7zM19.5 19.5l-2.8-.6L4.4 6.6 6.6 4.4l12.3 12.3z' },
    bastion: { id: 'bastion', name: '성벽', tag: '실드 · 생존', color: '#8fd4ff', ico: 'shield', svg: 'M12 3l7.5 3v6c0 4.5-3 7.8-7.5 9.5C7.5 19.8 4.5 16.5 4.5 12V6z' },
    gale:    { id: 'gale',    name: '질풍', tag: '속도 · 재행동', color: '#7ff0b0', ico: 'swirl',  svg: 'M4 9c4-3.5 9-3.5 13-.5s7 3 3.5 7M3.5 13.5c4-3 8-3 11.5 0' },
    rift:    { id: 'rift',    name: '균열', tag: '약점 · 격파', color: '#a48cff', ico: 'bolt',   svg: 'M13.5 2.5L5.5 13.5h5l-1.5 8 8.5-11.5h-5z' },
    grace:   { id: 'grace',   name: '은총', tag: '회복 · 버프', color: '#ffd166', ico: 'heal',   svg: 'M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20zM12 9.8v5M9.5 12.3h5' }
  };
  var THEME_ORDER = ['blade', 'bastion', 'gale', 'rift', 'grace'];
  var THEME_SYNERGY = {
    blade:   { 3: { atkPct: 10 }, 6: { critDmg: 30, crit: 8 } },
    bastion: { 3: { defPct: 12, dr: 4 }, 6: { hpPct: 15, shieldPct: 10 } },
    gale:    { 3: { spd: 10 }, 6: { spStart: 20, spPerTurn: 4 } },
    rift:    { 3: { breakEff: 15 }, 6: { weakDmg: 15, crit: 6 } },
    grace:   { 3: { healBonus: 15 }, 6: { regen: 4, spPerTurn: 3 } }
  };
  var SYNERGY_TEXT = {
    blade: { 3: '공격 +10%', 6: '치명타 피해 +30% · 치명타 확률 +8%' },
    bastion: { 3: '방어 +12% · 받는 피해 -4%', 6: '체력 +15% · 시작 보호막 +10%' },
    gale: { 3: '속도 +10', 6: '시작 기 +20 · 매 턴 기 +4' },
    rift: { 3: '격파 효율 +15%', 6: '약점 피해 +15% · 치명타 확률 +6%' },
    grace: { 3: '치유량 +15%', 6: '매 라운드 회복 +4% · 매 턴 기 +3' }
  };
  /* 축복 목록 — mods 키는 btteam.battleBonus 키와 동일 */
  var BLESSINGS = [
    { id: 'b_blade_1', theme: 'blade', name: '검날', desc: '공격 +8%', mods: { atkPct: 8 } },
    { id: 'b_blade_2', theme: 'blade', name: '예리한 감각', desc: '치명타 확률 +6%', mods: { crit: 6 } },
    { id: 'b_blade_3', theme: 'blade', name: '일격', desc: '치명타 피해 +18%', mods: { critDmg: 18 } },
    { id: 'b_blade_4', theme: 'blade', name: '폭주', desc: '공격 +10% · 치명타 확률 +4%', mods: { atkPct: 10, crit: 4 } },
    { id: 'b_blade_5', theme: 'blade', name: '검광의 정점', desc: '치명타 피해 +25% · 치명타 확률 +5%', mods: { critDmg: 25, crit: 5 } },
    { id: 'b_bastion_1', theme: 'bastion', name: '철벽', desc: '방어 +10%', mods: { defPct: 10 } },
    { id: 'b_bastion_2', theme: 'bastion', name: '수호막', desc: '전투 시작 보호막 +8%', mods: { shieldPct: 8 } },
    { id: 'b_bastion_3', theme: 'bastion', name: '생명력', desc: '체력 +10%', mods: { hpPct: 10 } },
    { id: 'b_bastion_4', theme: 'bastion', name: '불굴', desc: '받는 피해 -6%', mods: { dr: 6 } },
    { id: 'b_bastion_5', theme: 'bastion', name: '성벽의 가호', desc: '체력 +12% · 받는 피해 -6%', mods: { hpPct: 12, dr: 6 } },
    { id: 'b_gale_1', theme: 'gale', name: '가속', desc: '속도 +8', mods: { spd: 8 } },
    { id: 'b_gale_2', theme: 'gale', name: '선제', desc: '전투 시작 기 +12', mods: { spStart: 12 } },
    { id: 'b_gale_3', theme: 'gale', name: '연타', desc: '추격타 피해 +15%', mods: { followDmg: 15 } },
    { id: 'b_gale_4', theme: 'gale', name: '질풍', desc: '매 턴 기 +4 · 속도 +6', mods: { spPerTurn: 4, spd: 6 } },
    { id: 'b_gale_5', theme: 'gale', name: '폭풍', desc: '속도 +12 · 전투 시작 기 +20', mods: { spd: 12, spStart: 20 } },
    { id: 'b_rift_1', theme: 'rift', name: '파쇄', desc: '격파 효율 +15%', mods: { breakEff: 15 } },
    { id: 'b_rift_2', theme: 'rift', name: '약점 간파', desc: '약점 속성 피해 +10%', mods: { weakDmg: 10 } },
    { id: 'b_rift_3', theme: 'rift', name: '균열', desc: '격파 효율 +15% · 치명타 확률 +4%', mods: { breakEff: 15, crit: 4 } },
    { id: 'b_rift_4', theme: 'rift', name: '균열의 틈', desc: '약점 속성 피해 +12% · 격파 효율 +10%', mods: { weakDmg: 12, breakEff: 10 } },
    { id: 'b_rift_5', theme: 'rift', name: '균열의 정점', desc: '격파 효율 +20% · 약점 속성 피해 +15%', mods: { breakEff: 20, weakDmg: 15 } },
    { id: 'b_grace_1', theme: 'grace', name: '치유', desc: '치유량 +12%', mods: { healBonus: 12 } },
    { id: 'b_grace_2', theme: 'grace', name: '생기', desc: '매 라운드 아군 회복 +2%', mods: { regen: 2 } },
    { id: 'b_grace_3', theme: 'grace', name: '축복', desc: '전투 시작 기 +10 · 매 턴 기 +2', mods: { spStart: 10, spPerTurn: 2 } },
    { id: 'b_grace_4', theme: 'grace', name: '은총', desc: '치유량 +15% · 체력 +6%', mods: { healBonus: 15, hpPct: 6 } },
    { id: 'b_grace_5', theme: 'grace', name: '대은총', desc: '치유량 +20% · 매 라운드 회복 +3%', mods: { healBonus: 20, regen: 3 } }
  ];
  var BLESS_BY_ID = {}; BLESSINGS.forEach(function (b) { BLESS_BY_ID[b.id] = b; });

  /* ── 기물(Curio) 12종 ────────────────────────────────────────────────── */
  var CURIOS = [
    { id: 'c_coin', name: '탐사 주화 주머니', ico: 'coin', desc: '전투 승리 시 탐사 코인 +50%', coinPct: 50 },
    { id: 'c_aegis', name: '첫 수호 파편', ico: 'shield', desc: '전투 시작 시 아군 전체 보호막 +12%', mods: { shieldPct: 12 } },
    { id: 'c_assassin', name: '자객의 눈', ico: 'target', desc: '치명타 피해 +25%', mods: { critDmg: 25 } },
    { id: 'c_leech', name: '흡혈 반지', ico: 'blood', desc: '전투 승리 후 아군 전체 HP 8% 회복', postHealPct: 8 },
    { id: 'c_battery', name: '성운 전지', ico: 'bolt', desc: '전투 시작 기 +20', mods: { spStart: 20 } },
    { id: 'c_ward', name: '수호 부적', ico: 'wall', desc: '받는 피해 -8%', mods: { dr: 8 } },
    { id: 'c_whetstone', name: '숫돌', ico: 'sword', desc: '공격 +8%', mods: { atkPct: 8 } },
    { id: 'c_vital', name: '생명의 열매', ico: 'heart', desc: '체력 +10%', mods: { hpPct: 10 } },
    { id: 'c_hourglass', name: '모래시계', ico: 'hourglass', desc: '매 턴 기 +3', mods: { spPerTurn: 3 } },
    { id: 'c_lens', name: '약점 렌즈', ico: 'sparkle', desc: '약점 속성 피해 +12%', mods: { weakDmg: 12 } },
    { id: 'c_merchant', name: '상인의 인장', ico: 'shop', desc: '상점 가격 -20%', shopDisc: 20 },
    { id: 'c_feather', name: '불사조 깃털', ico: 'flame', desc: '전투 시작 기 +15 · 치명타 확률 +5%', mods: { spStart: 15, crit: 5 } }
  ];
  var CURIO_BY_ID = {}; CURIOS.forEach(function (c) { CURIO_BY_ID[c.id] = c; });

  /* ── 상태 ────────────────────────────────────────────────────────────── */
  function G(state) {
    var st = state || (BR() ? BR().state : null);
    if (!st) return null;
    if (!st.nebulaRogue || typeof st.nebulaRogue !== 'object' || Array.isArray(st.nebulaRogue)) st.nebulaRogue = {};
    var g = st.nebulaRogue;
    if (!('run' in g)) g.run = null;
    if (!g.weekly || typeof g.weekly !== 'object') g.weekly = { week: '', cleared: 0, bonusClaimed: false };
    if (typeof g.runs !== 'number') g.runs = 0;
    var wk = kstWeekKey();
    if (g.weekly.week !== wk) { g.weekly = { week: wk, cleared: 0, bonusClaimed: false }; }
    return g;
  }

  /* ── 맵 생성 (5층 분기 + 보스 = 13노드) ─────────────────────────────── */
  function genMap(seed) {
    var rnd = mulberry(seed);
    var layout = [
      ['battle', 'event'],
      ['battle', 'elite', 'event'],
      ['shop', 'battle', 'rest'],
      ['elite', 'battle', 'event'],
      ['rest', 'shop'],
      ['boss']
    ];
    var layers = [], n = 0;
    layout.forEach(function (types, li) {
      var arr = types.map(function (t, ci) {
        return { id: 'n' + (n++), layer: li, idx: ci, type: t };
      });
      /* 층 내부 순서를 시드로 섞어 매 판 다른 배치 */
      for (var i = arr.length - 1; i > 0; i--) { var j = Math.floor(rnd() * (i + 1)); var tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp; }
      arr.forEach(function (x, i) { x.idx = i; });
      layers.push(arr);
    });
    return { seed: seed, layers: layers, total: n };
  }
  function nodeTypeMeta(t) {
    return {
      battle: { name: '전투', ico: 'sword', color: '#ff9aa8', desc: '적과 싸우고 탐사 코인 + 축복을 얻습니다' },
      elite:  { name: '정예', ico: 'ogre', color: '#ff7a5c', desc: '강한 정예 — 승리하면 기물(Curio)을 얻습니다' },
      event:  { name: '사건', ico: 'scroll', color: '#8fd4ff', desc: '선택지로 보상/위험을 고릅니다' },
      shop:   { name: '상점', ico: 'shop', color: '#ffd166', desc: '탐사 코인으로 축복 · 기물 · 회복을 삽니다' },
      rest:   { name: '휴식', ico: 'moon', color: '#7ff0b0', desc: '회복 · 부활 · 유물 강화 중 하나를 고릅니다' },
      boss:   { name: '보스', ico: 'crown', color: '#ff5fd2', desc: '최종 보스 — 클리어 시 탐사 완료!' }
    }[t] || { name: t, ico: 'sparkle', color: '#fff', desc: '' };
  }
  function icoOr(name, fallback) { return (typeof ico === 'function') ? ico(name) : ''; }
  function SETS_NAME(setId) { try { return (global.NebulaRelics && NebulaRelics.SETS[setId]) ? NebulaRelics.SETS[setId].name : setId; } catch (e) { return setId; } }
  function slotName(slot) { try { return (global.NebulaRelics && NebulaRelics.SLOT_META[slot]) ? NebulaRelics.SLOT_META[slot].name : slot; } catch (e) { return slot; } }

  /* ── 보너스 집계 (축복 + 기물 + 테마 시너지 + ★성흔 공명) ─────────────── */
  function blessingCounts(run) {
    var c = {}; THEME_ORDER.forEach(function (t) { c[t] = 0; });
    (run.blessings || []).forEach(function (id) { var b = BLESS_BY_ID[id]; if (b) c[b.theme] = (c[b.theme] || 0) + 1; });
    return c;
  }
  function resonanceThemes(run) {
    var out = {};
    var nc = NC(); if (!nc || !nc.blessingAffinityOf) return out;
    (run.party || []).forEach(function (id) {
      var c = cardById(id); if (!c) return;
      (nc.blessingAffinityOf(c) || []).forEach(function (t) { out[t] = true; });
    });
    return out;
  }
  function aggregateBonus(run) {
    var bb = {};
    function add(m, mul) { if (!m) return; Object.keys(m).forEach(function (k) { bb[k] = (bb[k] || 0) + m[k] * (mul == null ? 1 : mul); }); }
    (run.blessings || []).forEach(function (id) { var b = BLESS_BY_ID[id]; if (b) add(b.mods, 1); });
    (run.curios || []).forEach(function (id) { var c = CURIO_BY_ID[id]; if (c && c.mods) add(c.mods, 1); });
    var counts = blessingCounts(run);
    var res = resonanceThemes(run);
    var synergy = [];
    THEME_ORDER.forEach(function (t) {
      var n = counts[t] || 0;
      [3, 6].forEach(function (need) {
        if (n < need) return;
        var mult = res[t] ? 1.25 : 1;
        add(THEME_SYNERGY[t][need], mult);
        synergy.push({ theme: t, need: need, resonance: !!res[t], mult: mult });
      });
    });
    var postHeal = 0, coinPct = 0, shopDisc = 0;
    (run.curios || []).forEach(function (id) {
      var c = CURIO_BY_ID[id]; if (!c) return;
      if (c.postHealPct) postHeal += c.postHealPct;
      if (c.coinPct) coinPct += c.coinPct;
      if (c.shopDisc) shopDisc += c.shopDisc;
    });
    Object.keys(bb).forEach(function (k) { bb[k] = Math.round(bb[k] * 10) / 10; });
    return { bb: bb, postHealPct: postHeal, coinPct: coinPct, shopDisc: shopDisc, synergy: synergy, resonanceThemes: res, themeCounts: counts };
  }

  /* ── 시작 / 진행 ─────────────────────────────────────────────────────── */
  function startRun(partyIds) {
    var br = BR(); var st = br ? br.state : null; var g = G(st); if (!g) return { ok: false, msg: '상태 없음' };
    if (g.run) return { ok: false, msg: '이미 진행 중인 탐사가 있어요 — 이어서 하거나 중도 포기하세요.' };
    var ids = (partyIds || []).filter(function (x, i, a) { return typeof x === 'string' && x && a.indexOf(x) === i; });
    if (ids.length !== 4) return { ok: false, msg: '파티 4인을 모두 편성해야 탐사를 시작할 수 있어요.' };
    var owned = st.owned || {};
    for (var i = 0; i < ids.length; i++) if (!owned[ids[i]]) return { ok: false, msg: '보유하지 않은 카드가 있어요.' };
    var seed = (hash('rogue:' + Date.now() + ':' + Math.random()) % 1000000007) || 1;
    var map = genMap(seed);
    var hp = {}; ids.forEach(function (id) { hp[id] = 1; });
    g.run = {
      id: 'rg' + Date.now().toString(36), seed: seed, party: ids, hp: hp,
      layer: 0, at: null, path: [], coins: 20, blessings: [], curios: [],
      score: 0, stats: { battles: 0, elites: 0, breaks: 0, deaths: 0, turns: 0 },
      pendingBless: null, pendingCurio: null, event: null, shop: null, rest: null,
      startedAt: Date.now(), over: false, map: map
    };
    g.runs = (g.runs || 0) + 1;
    try { br.saveState({ immediate: true }); } catch (e) {}
    return { ok: true, run: g.run };
  }
  function abandonRun() {
    var br = BR(); var g = G(); if (!g || !g.run) return false;
    g.run = null;
    try { br.saveState({ immediate: true }); } catch (e) {}
    return true;
  }
  function currentLayerNodes(run) {
    if (!run || run.layer >= run.map.layers.length) return [];
    return run.map.layers[run.layer] || [];
  }
  function determineFoeCard(seed, i) {
    var pool = [];
    try { pool = (global.GachaEngine ? GachaEngine.POOL : []).filter(function (c) { return c && !c.deleted && /^(SS|SSS|SSS\+)$/.test(c.grade); }); } catch (e) { pool = []; }
    if (!pool.length) pool = (global.GachaEngine ? GachaEngine.POOL : []).filter(function (c) { return c && !c.deleted; });
    return pool[hash(seed + ':' + i) % pool.length] || { id: 'rg_enemy', name: '성운 괴물', grade: 'S', img: '' };
  }
  function buildFoesFor(run, node) {
    var seed = run.seed + ':' + node.layer + ':' + node.idx;
    var layer = node.layer;
    var scale = 1 + layer * 0.42;
    var list = [];
    if (node.type === 'elite') {
      var ec = determineFoeCard(seed, 0);
      list.push({ card: ec, name: '정예 · ' + ec.name, grade: 'SSS', hpMul: 5.6 * scale, atkMul: 0.82 + layer * 0.05, defMul: 1.0 + layer * 0.05, boss: true, spGain: 14, skillCd: 1 });
      var g1 = determineFoeCard(seed, 1);
      list.push({ card: g1, name: '수하 · ' + g1.name, grade: 'SS', hpMul: 2.4 * scale, atkMul: 0.62 + layer * 0.04, defMul: 0.95, boss: false, spGain: 11, skillCd: 2 });
    } else if (node.type === 'boss') {
      var bc = determineFoeCard(seed, 0);
      list.push({ card: bc, name: '탐사 보스 · ' + bc.name, grade: 'SSS+', hpMul: 10.5, atkMul: 1.0, defMul: 1.15, boss: true, spGain: 16, skillCd: 1 });
      var b2 = determineFoeCard(seed, 1);
      list.push({ card: b2, name: '보스의 그림자', grade: 'SSS', hpMul: 3.6, atkMul: 0.78, defMul: 1.0, boss: false, spGain: 12, skillCd: 2 });
    } else {
      var n = node.layer <= 1 ? 2 : 2;
      for (var i = 0; i < n; i++) {
        var c = determineFoeCard(seed, i);
        list.push({ card: c, name: c.name, grade: 'SS', hpMul: 2.6 * scale, atkMul: 0.58 + layer * 0.045, defMul: 0.9 + layer * 0.04, boss: i === 0 && layer >= 3, spGain: 11, skillCd: 1 + i });
      }
    }
    return list;
  }
  function partyMembersFor(run) {
    var br = BR(); var st = br.state;
    br.setPartyOverride && br.setPartyOverride(run.party);
    var out = [];
    run.party.forEach(function (id) {
      var c = cardById(id); if (!c) return;
      var own = (st.owned || {})[id] || 1, enh = br.enhLevel ? br.enhLevel(id) : 0;
      var stats = br.stats(c, own, 1, enh, c);
      out.push({ id: id, card: c, owned: own, enh: enh, position: roleOf(c), stats: stats });
    });
    br.clearPartyOverride && br.clearPartyOverride();
    return out;
  }

  /* ── 파견/보상 지갑 ──────────────────────────────────────────────────── */
  function grantClearReward(run) {
    var br = BR(); var st = br.state; var g = G(st);
    var wk = kstWeekKey();
    if (g.weekly.week !== wk) g.weekly = { week: wk, cleared: 0, bonusClaimed: false };
    var first = !g.weekly.bonusClaimed;
    var rw = { credits: 260, shards: 18, items: { lvup_s: 4 }, gems: 12 };
    if (first) { rw.credits += 520; rw.shards += 28; rw.items.lvup_m = 2; rw.gems += 48; g.weekly.bonusClaimed = true; }
    g.weekly.cleared = (g.weekly.cleared || 0) + 1;
    if (rw.credits) st.credits = Math.max(0, Math.floor((Number(st.credits) || 0) + rw.credits));
    if (rw.gems) st.gems = Math.max(0, (Number(st.gems) || 0) + rw.gems);
    if (rw.shards) { try { global.NebulaRelics.R(st).shards += rw.shards; } catch (e) { st.relics = st.relics || {}; st.relics.shards = (st.relics.shards || 0) + rw.shards; } }
    if (rw.items) Object.keys(rw.items).forEach(function (k) { if (br.addItem) br.addItem(k, rw.items[k]); });
    var best = g.best;
    var rec = { score: run.score, floor: 6, at: Date.now(), party: run.party.slice(), blessings: run.blessings.length, curios: run.curios.length };
    if (!best || rec.score > (best.score || 0)) g.best = rec;
    return { first: first, rw: rw, best: g.best };
  }
  function rewardPlain(rw) {
    var out = [];
    if (rw.credits) out.push('성운 크레딧 +' + fmt(rw.credits));
    if (rw.gems) out.push('은하옥 +' + fmt(rw.gems));
    if (rw.shards) out.push('유물 파편 +' + fmt(rw.shards));
    if (rw.items) Object.keys(rw.items).forEach(function (k) { out.push((k === 'lvup_s' ? '하급 레벨업 물약' : (k === 'lvup_m' ? '중급 레벨업 물약' : k)) + ' +' + fmt(rw.items[k])); });
    return out.join(' · ');
  }

  /* ── 노드 해석 ───────────────────────────────────────────────────────── */
  function rollBlessingChoices(run, n) {
    var have = {}; (run.blessings || []).forEach(function (id) { have[id] = 1; });
    var counts = blessingCounts(run);
    var pool = BLESSINGS.filter(function (b) { return !have[b.id]; });
    if (pool.length < 3) pool = BLESSINGS.slice();
    /* 같은 테마가 적은 것 우선 + 무작위 */
    pool.sort(function (a, b) { return ((counts[a.theme] || 0) - (counts[b.theme] || 0)) || (hash(run.seed + a.id) - hash(run.seed + b.id)); });
    var out = [];
    while (out.length < n && pool.length) { var i = Math.floor(Math.random() * pool.length); var b = pool.splice(i, 1)[0]; if (out.indexOf(b) < 0) out.push(b); }
    return out.map(function (b) { return b.id; });
  }
  function rollCurioChoices(run, n) {
    var have = {}; (run.curios || []).forEach(function (id) { have[id] = 1; });
    var pool = CURIOS.filter(function (c) { return !have[c.id]; });
    if (!pool.length) return [];
    var out = [];
    while (out.length < n && pool.length) out.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0].id);
    return out;
  }
  function pickBlessing(id) {
    var br = BR(); var g = G(); var run = g && g.run; if (!run) return false;
    if ((run.blessings || []).indexOf(id) >= 0) return false;
    run.blessings.push(id);
    run.pendingBless = null;
    if (!run.pendingCurio && !run.event && !run.shop && !run.rest && run.at && run.at.layer === run.layer) advanceLayer(run);
    var b = BLESS_BY_ID[id];
    var counts = blessingCounts(run);
    var n = counts[b.theme] || 0;
    var res = resonanceThemes(run)[b.theme];
    if (br.toast) {
      var msg = '축복 획득 — ' + THEMES[b.theme].name + ' · ' + b.name + ' (' + b.desc + ')';
      if (n === 3) msg += ' ✦ ' + THEMES[b.theme].name + ' 3시너지 발동! [' + SYNERGY_TEXT[b.theme][3] + ']' + (res ? ' ★ 성흔 공명!' : '');
      if (n === 6) msg += ' ✦ ' + THEMES[b.theme].name + ' 6시너지 발동! [' + SYNERGY_TEXT[b.theme][6] + ']' + (res ? ' ★ 성흔 공명!' : '');
      br.toast(msg, 'gold');
    }
    try { if (window.Sound && window.Sound.ui) window.Sound.ui(n === 3 || n === 6 ? 'gold' : 'tap'); } catch (e) {}
    try { br.saveState({ immediate: true }); } catch (e) {}
    return true;
  }
  function pickCurio(id) {
    var br = BR(); var g = G(); var run = g && g.run; if (!run) return false;
    if ((run.curios || []).indexOf(id) >= 0) return false;
    run.curios.push(id); run.pendingCurio = null;
    var c = CURIO_BY_ID[id];
    if (br.toast && c) br.toast('기물 획득 — ' + c.name + ' (' + c.desc + ')', 'gold');
    try { br.saveState({ immediate: true }); } catch (e) {}
    return true;
  }
  function advanceLayer(run) {
    run.layer = (run.layer || 0) + 1;
    run.at = null;
    if (run.layer >= run.map.layers.length) run.layer = run.map.layers.length - 1;
  }
  function healPartyPct(run, pct) {
    var ids = run.party || [];
    ids.forEach(function (id) { var h = Number(run.hp[id]); if (!isFinite(h)) h = 1; if (h <= 0) return; run.hp[id] = Math.min(1, h + pct / 100); });
  }
  function revivesAvailable(run) { return (run.party || []).filter(function (id) { return (Number(run.hp[id]) || 0) <= 0; }).length; }

  /* ── 사건 / 상점 / 휴식 선택지 ───────────────────────────────────────── */
  var EVENT_TEMPLATES = [
    {
      title: '떠도는 성운 상인', text: '뒤틀린 시공에서 수상한 상인을 만났다. 뭔가 거래를 제안한다.',
      choices: [
        { label: '탐사 코인 40을 주고 축복을 산다', needCoins: 40, run: function (run) { run.coins -= 40; return { blessing: 1, text: '상인이 축복 하나를 건넸다!' }; } },
        { label: '코인 25를 받고 지름길을 탄다', run: function (run) { run.coins += 25; return { text: '상인이 길잡이 대가로 코인 25를 주었다.' }; } },
        { label: '그냥 지나친다', run: function () { return { text: '아무 일도 없었다.' }; } }
      ]
    },
    {
      title: '샘솟는 별빛 샘', text: '은은한 별빛이 흐르는 샘을 발견했다.',
      choices: [
        { label: '샘물을 마신다 — 아군 전체 HP 25% 회복', run: function (run) { healPartyPct(run, 25); return { text: '상쾌한 기운이 팀 전체에 퍼졌다. (+25% 회복)' }; } },
        { label: '샘 속 유물을 건진다 — 유물 파편 +14 · HP -10%', run: function (run) { healPartyPct(run, -10); run.fragments = (run.fragments || 0) + 14; return { text: '유물 파편을 건졌지만 흐름에 휩쓸렸다. (HP -10%)' }; } },
        { label: '조용히 돌아간다', run: function () { return { text: '별빛 샘은 잔잔했다.' }; } }
      ]
    },
    {
      title: '부서진 제단', text: '고대의 제단 위에 무언가 반짝인다.',
      choices: [
        { label: '제단을 해체한다 — 탐사 코인 +35', run: function (run) { run.coins += 35; return { text: '제단 조각에서 코인 35를 챙겼다.' }; } },
        { label: '기도한다 — 다음 전투 시작 기 +20 (1회)', run: function (run) { run.eventBuff = { spStart: 20 }; return { text: '다음 전투에서 기 +20으로 시작한다.' }; } },
        { label: '손을 댄다 — 아군 전체 HP -12% · 축복 1개', run: function (run) { healPartyPct(run, -12); return { blessing: 1, text: '제단이 빛나며 축복을 내렸다! (HP -12%)' }; } }
      ]
    }
  ];
  function startNode(run, idx) {
    var nodes = currentLayerNodes(run);
    var node = nodes[idx]; if (!node) return false;
    run.at = { layer: run.layer, idx: idx };
    if (run.path.indexOf(node.id) < 0) run.path.push(node.id);
    run.event = null; run.shop = null; run.rest = null;
    if (node.type === 'event') {
      var tpl = EVENT_TEMPLATES[hash(run.seed + ':' + node.id) % EVENT_TEMPLATES.length];
      run.event = { template: hash(run.seed + ':' + node.id) % EVENT_TEMPLATES.length, title: tpl.title, text: tpl.text, chosen: -1, result: '' };
      try { BR().saveState({ immediate: true }); } catch (e) {}
      return 'event';
    }
    if (node.type === 'shop') {
      var rnd = mulberry(hash(run.seed + ':shop:' + node.id));
      var offers = [];
      var bCh = rollBlessingChoices(run, 2);
      bCh.forEach(function (id) { offers.push({ kind: 'bless', id: id, price: 35, bought: false }); });
      var cCh = rollCurioChoices(run, 2);
      if (cCh.length) offers.push({ kind: 'curio', id: cCh[0], price: 55, bought: false });
      offers.push({ kind: 'heal', id: 'heal', price: 25, bought: false });
      offers.push({ kind: 'core', id: 'core', price: 30, bought: false });
      run.shop = { offers: offers };
      try { BR().saveState({ immediate: true }); } catch (e) {}
      return 'shop';
    }
    if (node.type === 'rest') { run.rest = { chosen: '' }; try { BR().saveState({ immediate: true }); } catch (e) {} return 'rest'; }
    return 'battle';
  }
  function chooseEvent(choiceIdx) {
    var br = BR(); var g = G(); var run = g && g.run; if (!run || !run.event || run.event.chosen >= 0) return false;
    var tpl = EVENT_TEMPLATES[run.event.template]; var ch = tpl.choices[choiceIdx]; if (!ch) return false;
    if (ch.needCoins && (run.coins || 0) < ch.needCoins) { if (br.toast) br.toast('탐사 코인이 부족해요 (필요 ' + ch.needCoins + ')', 'warn'); return false; }
    var out = ch.run(run) || {};
    run.event.chosen = choiceIdx; run.event.result = out.text || '';
    if (out.blessing) run.pendingBless = rollBlessingChoices(run, 3);
    run.score += 40;
    try { br.saveState({ immediate: true }); } catch (e) {}
    return true;
  }
  function shopPrice(run, price) {
    var agg = aggregateBonus(run);
    return Math.max(5, Math.round(price * (1 - Math.min(60, agg.shopDisc) / 100)));
  }
  function buyShop(idx) {
    var br = BR(); var g = G(); var run = g && g.run; if (!run || !run.shop) return { ok: false };
    var of = run.shop.offers[idx]; if (!of || of.bought) return { ok: false, msg: '이미 구매했어요.' };
    var price = shopPrice(run, of.price);
    if ((run.coins || 0) < price) { if (br.toast) br.toast('탐사 코인이 부족해요 (필요 ' + price + ')', 'warn'); return { ok: false, msg: '코인 부족' }; }
    if (of.kind === 'bless') { if ((run.blessings || []).indexOf(of.id) >= 0) { if (br.toast) br.toast('이미 가진 축복이에요.', 'warn'); return { ok: false }; } run.blessings.push(of.id); }
    else if (of.kind === 'curio') { if ((run.curios || []).indexOf(of.id) >= 0) { if (br.toast) br.toast('이미 가진 기물이에요.', 'warn'); return { ok: false }; } run.curios.push(of.id); }
    else if (of.kind === 'heal') { healPartyPct(run, 30); }
    else if (of.kind === 'core') { run.fragments = (run.fragments || 0) + 18; }
    run.coins -= price; of.bought = true; of.paid = price;
    try { br.saveState({ immediate: true }); } catch (e) {}
    if (br.toast) br.toast('구매 완료 — ' + (of.kind === 'bless' ? '축복 ' + BLESS_BY_ID[of.id].name : (of.kind === 'curio' ? '기물 ' + CURIO_BY_ID[of.id].name : (of.kind === 'heal' ? '아군 전체 HP 30% 회복' : '유물 파편 +18'))) + ' (-' + price + ' 코인)', 'gold');
    return { ok: true };
  }
  function chooseRest(kind) {
    var br = BR(); var g = G(); var run = g && g.run; if (!run || !run.rest || run.rest.chosen) return false;
    if (kind === 'heal') { healPartyPct(run, 30); run.rest.chosen = 'heal'; run.rest.result = '아군 전체 HP 30% 회복'; }
    else if (kind === 'revive') {
      var dead = (run.party || []).filter(function (id) { return (Number(run.hp[id]) || 0) <= 0; })[0];
      if (!dead) { if (br.toast) br.toast('쓰러진 아군이 없어요.', 'warn'); return false; }
      run.hp[dead] = 0.4; run.rest.chosen = 'revive'; run.rest.result = (cardById(dead) || {}).name + ' 부활 (HP 40%)';
    } else if (kind === 'upgrade') {
      /* 파티 장착 유물 1개 +1 무료 강화 (주옵 재계산 포함) */
      var relics = global.NebulaRelics; if (!relics || !relics.freeUpgrade) return false;
      var r = relics.R(br.state); var upName = '';
      run.party.forEach(function (cid) {
        if (upName) return;
        var eq = relics.eqOf(cid, r);
        ['head', 'hand', 'body', 'feet'].forEach(function (slot) {
          if (upName) return;
          var it = eq[slot] ? r.items[eq[slot]] : null;
          if (it && it.lv < relics.MAX_LV) {
            relics.freeUpgrade(it.id);
            upName = (SETS_NAME(it.set) + ' ' + slotName(it.slot) + ' +' + it.lv);
          }
        });
      });
      if (!upName) { if (br.toast) br.toast('강화할 수 있는 장착 유물이 없어요.', 'warn'); return false; }
      run.rest.chosen = 'upgrade'; run.rest.result = '유물 무료 강화 — ' + upName;
    } else return false;
    run.pendingBless = null;
    try { br.saveState({ immediate: true }); } catch (e) {}
    return true;
  }
  function continueAfterNode() {
    var br = BR(); var g = G(); var run = g && g.run; if (!run) return;
    run.event = null; run.shop = null; run.rest = null;
    if (run.at && run.at.layer === run.layer) advanceLayer(run);
    if (run.layer >= run.map.layers.length - 1 && run.at == null) run.layer = run.map.layers.length - 1;
    try { br.saveState({ immediate: true }); } catch (e) {}
  }

  /* ── 전투 ────────────────────────────────────────────────────────────── */
  var BRIDGE = null, root = null, mounted = false, battleOn = false, lastWon = false, lastLoseOut = null;
  var UI = { picker: 0, overlay: '' };
  function q(sel) { return root ? root.querySelector(sel) : null; }
  function qa(sel) { return root ? Array.prototype.slice.call(root.querySelectorAll(sel)) : []; }

  function playNode(nodeIdx) {
    var br = BR(); var g = G(); var run = g && g.run; if (!run || !root) return;
    if (run.pendingBless || run.pendingCurio) return;
    if (run.at) return;
    var kind = startNode(run, nodeIdx);
    if (kind !== 'battle') { render(); return; }
    var node = currentLayerNodes(run)[nodeIdx];
    var foes = buildFoesFor(run, node);
    var agg = aggregateBonus(run);
    var bb = JSON.parse(JSON.stringify(agg.bb));
    if (run.eventBuff && run.eventBuff.spStart) { bb.spStart = (bb.spStart || 0) + run.eventBuff.spStart; }
    var allies = partyMembersFor(run);
    var startHp = {}; (run.party || []).forEach(function (id) { startHp[id] = (run.hp[id] == null ? 1 : run.hp[id]); });
    var isElite = node.type === 'elite', isBoss = node.type === 'boss';
    var cfg = {
      label: icoOr('compass') + ' 성운 탐사 ' + (node.layer + 1) + '층 · ' + nodeTypeMeta(node.type).name,
      icon: icoOr('compass'),
      phases: [{ foes: foes }],
      foeMul: 0.92 + node.layer * 0.03,
      skillMul: 0.85 + node.layer * 0.06,
      rewardText: icoOr('coin') + ' 탐사 코인 · ' + (isBoss ? '탐사 완료 보상' : '축복'),
      allies: allies, startHpPct: startHp, battleBonus: bb,
      hideAgain: true,
      beforeStart: function () { return true; },
      stripHtml: function (S) {
        var cc = blessingCounts(run);
        var chips = THEME_ORDER.filter(function (t) { return cc[t] > 0; }).map(function (t) {
          var th = THEMES[t]; var res = agg.resonanceThemes[t];
          return '<span class="rog-strip-chip" style="--tc:' + th.color + '">' + esc(th.name) + ' ' + cc[t] + (res ? ' ★' : '') + '</span>';
        }).join('');
        return '<span class="rog-strip-lb">' + icoOr('compass') + ' 탐사 ' + (node.layer + 1) + '층 ' + esc(nodeTypeMeta(node.type).name) + '</span>' + (chips || '<span class="rog-strip-chip">축복 없음</span>') +
          (agg.synergy.length ? '<span class="rog-strip-syn">' + icoOr('sparkle') + ' 테마 시너지 ' + agg.synergy.length + '</span>' : '') +
          '<span class="rog-strip-coin">' + icoOr('coin') + ' ' + fmt(run.coins) + '</span>';
      },
      onWin: function (S) {
        lastWon = true;
        /* 남은 HP 비율 저장 (쓰러진 아군 = 0) */
        S.allies.forEach(function (a) { run.hp[a.card.id] = a.alive ? Math.max(0.01, a.hp / Math.max(1, a.maxHp)) : 0; });
        /* 기물 회복 */
        if (agg.postHealPct) healPartyPct(run, agg.postHealPct);
        if (run.eventBuff) run.eventBuff = null;
        var baseCoins = isBoss ? 60 : (isElite ? 55 : 28 + node.layer * 4);
        var coins = Math.round(baseCoins * (1 + agg.coinPct / 100));
        run.coins += coins;
        var addScore = (isBoss ? 800 : (isElite ? 320 : 140)) + node.layer * 50;
        run.score += addScore;
        run.stats.battles += 1; if (isElite) run.stats.elites += 1;
        var lines = [icoOr('coin') + ' 탐사 코인 <b>+' + coins + '</b>', icoOr('trophy') + ' 탐사 점수 <b>+' + addScore + '</b>'];
        run.pendingBless = isBoss ? null : rollBlessingChoices(run, 3);
        if (isElite) run.pendingCurio = rollCurioChoices(run, 1);
        if (run.fragments) { try { global.NebulaRelics.R(br.state).shards += run.fragments; lines.push(icoOr('gem') + ' 유물 파편 <b>+' + run.fragments + '</b>'); run.fragments = 0; } catch (e) {} }
        if (isBoss) {
          var cr = grantClearReward(run);
          lines.push(icoOr('crown') + ' <b>탐사 완료!</b> ' + rewardPlain(cr.rw));
          if (cr.first) lines.push(icoOr('sparkle') + ' <b>주간 첫 클리어 보너스</b> 포함!');
          lines.push(icoOr('chart') + ' 최고 기록 <b>' + fmt(cr.best.score) + '점</b>');
          run.completed = true;
          try { br.logActivity('rogue', '🌌 성운 탐사 완료 — 점수 ' + run.score + ' · 축복 ' + run.blessings.length + ' · 기물 ' + run.curios.length, { score: run.score }); } catch (e) {}
        }
        try { br.saveState({ immediate: true }); } catch (e) {}
        return {
          title: isBoss ? icoOr('crown') + ' 탐사 완료!' : (isElite ? icoOr('ogre') + ' 정예 격파!' : icoOr('sword') + ' 전투 승리!'),
          lines: lines,
          epilogue: isBoss ? '보상을 챙기고 성운 탐사를 마쳤습니다.' : '계속을 누르면 축복을 고르고 다음 길로 이어집니다.',
          nextLabel: icoOr('check') + (isBoss ? ' 결과 보기' : ' 계속 — 축복 선택'),
          onNext: function () { endBattleAndReturn(true); },
          onBack: br.closeModal
        };
      },
      onLose: function (S) {
        lastWon = false;
        S.allies.forEach(function (a) { run.hp[a.card.id] = a.alive ? Math.max(0.01, a.hp / Math.max(1, a.maxHp)) : 0; });
        var g2 = G(br.state);
        if (run.score > 0 && (!g2.best || run.score > g2.best.score)) g2.best = { score: run.score, floor: node.layer + 1, at: Date.now(), failed: true };
        g2.run = null;
        try { br.saveState({ immediate: true }); } catch (e) {}
        return { loseText: icoOr('skull') + ' 탐사 실패… ' + (node.layer + 1) + '층에서 쓰러졌어요. 클리어 보상은 없어요. 다시 도전해 보세요!', lines: [] };
      },
      onBack: function () { endBattleAndReturn(lastWon); }
    };
    battleOn = true;
    try { GachaTeamBattle.mount(root, br); } catch (e) { battleOn = false; render(); return; }
    var ok = GachaTeamBattle.startCustom(cfg);
    if (!ok) { battleOn = false; try { GachaTeamBattle.teardown(); } catch (e) {} render(); return; }
    try { if (GachaTeamBattle.setAuto) GachaTeamBattle.setAuto(true); } catch (e) {}
  }
  function endBattleAndReturn(won) {
    battleOn = false;
    try { if (global.GachaTeamBattle) GachaTeamBattle.teardown(); } catch (e) {}
    var g = G(); var run = g && g.run;
    if (won && run) {
      if (run.completed) {
        /* 보스 클리어 — 런 종료 */
        g.run = null;
        try { BR().saveState({ immediate: true }); } catch (e) {}
      } else if (run.at && run.at.layer === run.layer) {
        advanceLayer(run);
      }
      try { BR().saveState({ immediate: true }); } catch (e) {}
    }
    render();
  }

  /* ── 렌더 ────────────────────────────────────────────────────────────── */
  function themeIconHtml(t, cls) {
    var th = THEMES[t];
    return '<span class="rog-theme-ic' + (cls ? ' ' + cls : '') + '" style="--tc:' + th.color + '" aria-hidden="true">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="' + th.svg + '"/></svg></span>';
  }
  function render() {
    if (!root) return;
    var br = BR(); if (!br) return;
    var g = G(br.state);
    var run = g.run;
    if (battleOn) return;
    if (!run) { renderLobby(g); return; }
    if (run.pendingBless) { renderBlessOverlay(run); return; }
    if (run.pendingCurio) { renderCurioOverlay(run); return; }
    if (run.event && run.event.chosen >= 0) { renderEventResult(run); return; }
    if (run.event) { renderEvent(run); return; }
    if (run.shop) { renderShop(run); return; }
    if (run.rest) { renderRest(run); return; }
    renderMap(run);
  }

  function renderLobby(g) {
    var br = BR(); var st = br.state;
    var all = [];
    try { all = (global.GachaParty && GachaParty.ownedList) ? GachaParty.ownedList(br) : []; } catch (e) { all = []; }
    var party = [];
    try { party = global.GachaParty ? GachaParty.ids(st).slice() : []; } catch (e) { party = []; }
    if (UI.selParty && UI.selParty.length === 4 && UI.selParty.every(function (id) { return (st.owned || {})[id]; })) party = UI.selParty.slice();
    else UI.selParty = party.slice();
    party = UI.selParty.slice();
    var slots = '';
    for (var i = 0; i < 4; i++) {
      var id = party[i]; var c = id ? cardById(id) : null;
      slots += c ? '<button class="rog-slot is-filled" type="button" data-rogslot="' + i + '"><b>' + esc(c.name) + '</b><i>' + esc(roleLabel(c)) + ' · ' + esc(elemOf(c) ? elemOf(c).name : '') + '</i><span>변경</span></button>'
        : '<button class="rog-slot is-empty" type="button" data-rogslot="' + i + '"><b>＋</b><i>카드 선택</i></button>';
    }
    var picker = '';
    if (UI.picker >= 0 && UI.picker !== -1) {
      picker = '<div class="rog-picker"><div class="rog-pick-head"><b>카드 선택 (' + (UI.picker + 1) + '번 슬롯)</b><button class="ghost-btn sm" type="button" id="rogPickClose">닫기</button></div><div class="rog-picks">' +
        all.map(function (x) {
          var picked = party.indexOf(x.id) >= 0;
          return '<button class="rog-cpick' + (picked ? ' is-picked' : '') + '" type="button" data-rogcard="' + esc(x.id) + '"><b>' + esc(x.card.name) + '</b><i>' + esc(roleLabel(x.card)) + (elemOf(x.card) ? ' · ' + esc(elemOf(x.card).name) : '') + '</i>' + (picked ? '<span>편성됨</span>' : '') + '</button>';
        }).join('') + '</div></div>';
    }
    var best = g.best;
    var wk = g.weekly || { cleared: 0, bonusClaimed: false };
    var fresh = (Date.now() - (Number(g._seenV209) || 0)) < 86400000;
    root.innerHTML = '<div class="rog-wrap">' +
      '<div class="rog-lobby-head">' +
        '<div><h3 class="rog-lead-h">' + icoOr('compass') + ' <span class="rog-tag">로그라이크 미로</span> <em>5층 분기 맵 · 최종 보스</em></h3>' +
          '<p>5층 분기 맵 + 최종 보스 — 전투 · 정예 · 사건 · 상점 · 휴식을 골라 나아가며 <b>축복</b>과 <b>기물</b>로 빌드를 완성하세요. <b>방 이동 시 남은 HP 비율이 그대로 유지</b>됩니다.</p></div>' +
        '<div class="rog-lobby-stats">' +
          '<span>' + icoOr('trophy') + ' 최고 기록 <b>' + (best ? fmt(best.score) + '점' : '—') + '</b>' + (best ? ' <small>' + (best.floor || 0) + '층</small>' : '') + '</span>' +
          '<span>' + icoOr('gift') + ' 주간 첫 클리어 보너스 <b>' + (wk.bonusClaimed ? '수령 완료' : '대기 중') + '</b></span>' +
          '<span>' + icoOr('rerun') + ' 이번 주 완주 <b>' + fmt(wk.cleared || 0) + '</b></span>' +
        '</div>' +
      '</div>' +
      '<div class="rog-lobby-grid">' +
        '<section class="rog-lobby-party">' +
          '<h4>' + icoOr('users') + ' 탐사 파티 4인</h4>' +
          '<div class="rog-slots">' + slots + '</div>' +
          (picker || '') +
          '<div class="rog-party-acts">' +
            '<button class="ghost-btn sm" type="button" id="rogPartyUse">' + icoOr('shield') + ' 현재 파티 불러오기</button>' +
            '<button class="solid-btn" type="button" id="rogStart"' + (party.length === 4 ? '' : ' disabled') + '>' + icoOr('compass') + ' 성운 탐사 시작</button>' +
          '</div>' +
          '<p class="rog-lobby-note">' + icoOr('bulb') + ' 장착한 <b>유물</b>과 <b>성흔 시너지</b>가 그대로 반영됩니다. 축복 테마가 파티 성흔과 맞으면 <b>★ 성흔 공명!</b> (+25%)</p>' +
        '</section>' +
        '<section class="rog-lobby-codex">' +
          '<h4>' + icoOr('sparkle') + ' 축복 5테마 — 같은 테마 3개 / 6개 시너지</h4>' +
          '<div class="rog-themes">' + THEME_ORDER.map(function (t) {
            var th = THEMES[t];
            return '<div class="rog-theme-card" style="--tc:' + th.color + '">' + themeIconHtml(t) +
              '<div><b>' + esc(th.name) + ' <em>' + esc(th.tag) + '</em></b>' +
              '<i>3개 · ' + esc(SYNERGY_TEXT[t][3]) + '</i><i>6개 · ' + esc(SYNERGY_TEXT[t][6]) + '</i></div></div>';
          }).join('') + '</div>' +
          '<h4>' + icoOr('box') + ' 기물(Curio) ' + CURIOS.length + '종</h4>' +
          '<div class="rog-curios">' + CURIOS.map(function (c) {
            return '<span class="rog-curio" title="' + esc(c.desc) + '">' + icoOr(c.ico) + ' <b>' + esc(c.name) + '</b> <i>' + esc(c.desc) + '</i></span>';
          }).join('') + '</div>' +
        '</section>' +
      '</div>' +
      '<p class="rog-note">' + icoOr('warn') + ' 진행 중 <b>중도 포기</b>하면 보스 클리어 보상을 받지 못합니다. 중간에 새로고침해도 이어서 탐사할 수 있어요.</p>' +
    '</div>';
    bindLobby();
  }
  function roleLabel(card) { try { return (global.GachaParty && GachaParty.meta) ? GachaParty.meta(roleOf(card)).name : '딜러'; } catch (e) { return '딜러'; } }

  function renderMap(run) {
    var br = BR();
    var layers = run.map.layers;
    var W = 720, H = 380;
    var colW = W / layers.length;
    var pos = {};
    layers.forEach(function (arr, li) {
      arr.forEach(function (node, ni) {
        var n = arr.length;
        var y = H * (ni + 1) / (n + 1);
        pos[node.id] = { x: colW * li + colW / 2, y: y };
      });
    });
    var lines = '';
    layers.forEach(function (arr, li) {
      if (li >= layers.length - 1) return;
      var nxt = layers[li + 1];
      arr.forEach(function (a) {
        nxt.forEach(function (b) {
          var pa = pos[a.id], pb = pos[b.id];
          lines += '<line x1="' + pa.x.toFixed(1) + '" y1="' + pa.y.toFixed(1) + '" x2="' + pb.x.toFixed(1) + '" y2="' + pb.y.toFixed(1) + '" class="rog-edge" />';
        });
      });
    });
    var pathSet = {};
    (run.path || []).forEach(function (pid) { pathSet[pid] = 1; });
    var curId = run.at ? (layers[run.at.layer] && layers[run.at.layer][run.at.idx] || {}).id : null;
    var nodesHtml = '';
    layers.forEach(function (arr, li) {
      arr.forEach(function (node) {
        var p = pos[node.id]; var m = nodeTypeMeta(node.type);
        var isCur = curId === node.id;
        var visited = !!pathSet[node.id];
        var canPick = (li === run.layer && !run.at);
        var cls = 'rog-node ' + node.type + (isCur ? ' is-cur' : '') + (visited ? ' is-visited' : '') + (canPick ? ' is-pick' : '');
        nodesHtml += '<button class="' + cls + '" type="button" data-rognode="' + (canPick ? node.idx : -1) + '" style="left:' + (p.x / W * 100).toFixed(2) + '%;top:' + (p.y / H * 100).toFixed(2) + '%;--nc:' + m.color + '"' + (canPick ? '' : ' disabled') + ' title="' + esc(m.name + ' — ' + m.desc) + '">' +
          '<span class="rn-ic">' + icoOr(m.ico) + '</span><span class="rn-name">' + esc(m.name) + '</span></button>';
      });
    });
    /* 층 라벨 */
    var floorsH = layers.map(function (arr, li) { return '<span class="rog-floor-lb" style="left:' + ((colW * li + colW / 2) / W * 100).toFixed(2) + '%">' + (li === layers.length - 1 ? 'BOSS' : (li + 1) + '층') + '</span>'; }).join('');
    var chp = (run.party || []).map(function (id) {
      var c = cardById(id) || { name: id }; var h = Math.max(0, Math.min(1, Number(run.hp[id] == null ? 1 : run.hp[id])));
      return '<span class="rog-hp' + (h <= 0 ? ' is-dead' : '') + '"><b>' + esc(c.name) + '</b><span class="tb-hp"><i style="width:' + Math.round(h * 100) + '%"></i></span><em>' + Math.round(h * 100) + '%</em></span>';
    }).join('');
    var agg = aggregateBonus(run);
    var counts = agg.themeCounts;
    var bChips = Object.keys(counts).filter(function (t) { return counts[t] > 0; }).map(function (t) {
      var th = THEMES[t];
      return '<span class="rog-bchip' + (counts[t] >= 3 ? ' is-syn' : '') + '" style="--tc:' + th.color + '">' + themeIconHtml(t) + '<b>' + esc(th.name) + '</b> ' + counts[t] + (agg.resonanceThemes[t] ? ' <em>★공명</em>' : '') + '</span>';
    }).join('') || '<span class="rog-none">아직 축복이 없어요</span>';
    var cChips = (run.curios || []).map(function (id) { var c = CURIO_BY_ID[id]; return c ? '<span class="rog-cchip" title="' + esc(c.desc) + '">' + icoOr(c.ico) + ' ' + esc(c.name) + '</span>' : ''; }).join('');
    var synChips = agg.synergy.map(function (s) {
      return '<span class="rog-syn-chip' + (s.resonance ? ' is-res' : '') + '" style="--tc:' + THEMES[s.theme].color + '">' + icoOr('sparkle') + ' ' + esc(THEMES[s.theme].name) + ' ' + s.need + '시너지' + (s.resonance ? ' ★ 성흔 공명!' : '') + '</span>';
    }).join('');
    root.innerHTML = '<div class="rog-wrap rog-mapwrap">' +
      '<div class="rog-top">' +
        '<div class="rog-top-row"><b>' + icoOr('compass') + ' 성운 탐사</b><span class="rog-prog">' + Math.min(run.layer + 1, layers.length) + '층 / ' + layers.length + '층</span>' +
          '<span class="rog-coin">' + icoOr('coin') + ' 탐사 코인 <b>' + fmt(run.coins) + '</b></span><span class="rog-score">' + icoOr('trophy') + ' 점수 <b>' + fmt(run.score) + '</b></span>' +
          '<button class="ghost-btn sm danger" type="button" id="rogAbandon">' + icoOr('ban') + ' 중도 포기</button></div>' +
        '<div class="rog-partyhp">' + chp + '</div>' +
        '<div class="rog-buildrow"><span class="rog-blb">축복</span>' + bChips + (synChips ? '<span class="rog-synrow">' + synChips + '</span>' : '') + '</div>' +
        (cChips ? '<div class="rog-buildrow"><span class="rog-blb">기물</span>' + cChips + '</div>' : '') +
      '</div>' +
      '<div class="rog-map" id="rogMap">' +
        '<svg class="rog-lines" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" aria-hidden="true">' + lines + '</svg>' +
        floorsH + nodesHtml +
      '</div>' +
      '<p class="rog-map-note">' + icoOr('tap') + ' <b>' + Math.min(run.layer + 1, layers.length) + '층</b>에서 다음에 갈 노드를 고르세요. 연결된 선을 따라 다음 층으로 이어집니다.</p>' +
    '</div>';
    bindMap(run);
  }
  function bindMap(run) {
    var br = BR();
    qa('[data-rognode]').forEach(function (b) {
      b.addEventListener('click', function () {
        var idx = Number(b.getAttribute('data-rognode')); if (idx < 0) return;
        if (window.Sound) window.Sound.ui('tap');
        playNode(idx);
      });
    });
    var ab = q('#rogAbandon'); if (ab) ab.addEventListener('click', function () { askAbandon(); });
  }
  function askAbandon() {
    var br = BR(); var g = G(); var run = g && g.run; if (!run) return;
    var msg = '성운 탐사를 중도 포기할까요?\n\n· 지금까지 모은 축복·기물은 사라져요\n· 보스 클리어 보상(주간 첫 클리어 포함)을 받지 못해요\n· 최고 기록은 남지 않아요';
    var dlg = global.GachaDialog;
    if (dlg && dlg.ask) {
      dlg.ask({ title: '중도 포기', icon: icoOr('warn'), tone: 'danger', message: msg, confirmLabel: '중도 포기', cancelLabel: '계속 탐사' }).then(function (ok) {
        if (ok) { abandonRun(); if (br.toast) br.toast('성운 탐사를 중도 포기했어요 — 보스 클리어 보상 미지급.', 'warn'); render(); }
      });
      return;
    }
    if (global.confirm && global.confirm(msg)) { abandonRun(); render(); }
  }
  function renderBlessOverlay(run) {
    var ids = run.pendingBless || [];
    root.innerHTML = '<div class="rog-overlay rog-bless">' +
      '<div class="rog-bless-head"><p class="rog-kicker">' + icoOr('sparkle') + ' BLESSING · 축복 3택 1</p><h3>축복 하나를 고르세요</h3>' +
        '<p>같은 테마 <b>3개</b> / <b>6개</b>를 모으면 시너지가 폭발합니다. 파티 성흔과 맞는 테마는 <b>★ 성흔 공명!</b> +25%.</p></div>' +
      '<div class="rog-bless-cards">' + ids.map(function (id) {
        var b = BLESS_BY_ID[id]; if (!b) return '';
        var th = THEMES[b.theme]; var counts = blessingCounts(run); var cur = counts[b.theme] || 0;
        var res = resonanceThemes(run)[b.theme];
        var nextSyn = cur + 1 >= 6 ? 6 : (cur + 1 >= 3 ? 3 : 0);
        var afterSyn = cur < 3 && cur + 1 >= 3 ? 3 : (cur < 6 && cur + 1 >= 6 ? 6 : 0);
        return '<button class="rog-bcard" type="button" data-rogbless="' + id + '" style="--tc:' + th.color + '">' +
          '<span class="rbc-theme">' + themeIconHtml(b.theme) + '<b>' + esc(th.name) + '</b><em>' + esc(th.tag) + '</em>' + (res ? '<i class="rbc-res">★ 성흔 공명!</i>' : '') + '</span>' +
          '<span class="rbc-name">' + esc(b.name) + '</span>' +
          '<span class="rbc-desc">' + esc(b.desc) + '</span>' +
          '<span class="rbc-now">현재 ' + esc(th.name) + ' <b>' + cur + '개</b>' + (afterSyn ? ' → <b class="is-syn">' + afterSyn + '시너지 발동!</b> ' + esc(SYNERGY_TEXT[b.theme][afterSyn]) : (cur >= 3 ? ' · 3시너지 유지' : '')) + '</span>' +
          '<span class="rbc-pick">' + icoOr('check') + ' 선택</span>' +
        '</button>';
      }).join('') + '</div>' +
      '<p class="rog-note">' + icoOr('bulb') + ' 축복은 이번 탐사에서만 유지됩니다.</p>' +
    '</div>';
    qa('[data-rogbless]').forEach(function (b) { b.addEventListener('click', function () { pickBlessing(b.getAttribute('data-rogbless')); render(); }); });
  }
  function renderCurioOverlay(run) {
    var ids = run.pendingCurio || [];
    var c = CURIO_BY_ID[ids[0]];
    if (!c) { run.pendingCurio = null; render(); return; }
    root.innerHTML = '<div class="rog-overlay rog-curio-ov">' +
      '<div class="rog-bless-head"><p class="rog-kicker">' + icoOr('box') + ' CURIO · 기물 획득</p><h3>정예를 쓰러뜨리고 기물을 얻었습니다!</h3></div>' +
      '<div class="rog-curio-card"><span class="rcc-ic">' + icoOr(c.ico) + '</span><b>' + esc(c.name) + '</b><i>' + esc(c.desc) + '</i>' +
        '<button class="solid-btn" type="button" id="rogCurioTake">' + icoOr('check') + ' 받기</button></div>' +
    '</div>';
    var t = q('#rogCurioTake'); if (t) t.addEventListener('click', function () {
      pickCurio(c.id);
      var g = G(); var r2 = g && g.run;
      if (r2 && r2.pendingBless) { render(); return; }
      if (r2 && r2.at && r2.at.layer === r2.layer) advanceLayer(r2);
      try { BR().saveState({ immediate: true }); } catch (e) {}
      render();
    });
  }
  function renderEvent(run) {
    var tpl = EVENT_TEMPLATES[run.event.template];
    root.innerHTML = '<div class="rog-overlay rog-event">' +
      '<div class="rog-bless-head"><p class="rog-kicker">' + icoOr('scroll') + ' EVENT · 사건 (' + (run.layer + 1) + '층)</p><h3>' + esc(tpl.title) + '</h3><p>' + esc(tpl.text) + '</p></div>' +
      '<div class="rog-event-choices">' + tpl.choices.map(function (ch, i) {
        return '<button class="rog-echoice" type="button" data-rogevent="' + i + '"' + (ch.needCoins && (run.coins || 0) < ch.needCoins ? ' disabled' : '') + '>' +
          '<b>' + (i + 1) + '</b><span>' + esc(ch.label) + '</span>' + (ch.needCoins ? '<em>보유 코인 ' + fmt(run.coins || 0) + ' / 필요 ' + ch.needCoins + '</em>' : '') + '</button>';
      }).join('') + '</div>' +
      '<p class="rog-note">' + icoOr('coin') + ' 탐사 코인 <b>' + fmt(run.coins || 0) + '</b></p>' +
    '</div>';
    qa('[data-rogevent]').forEach(function (b) { b.addEventListener('click', function () { if (chooseEvent(Number(b.getAttribute('data-rogevent')))) render(); }); });
  }
  function renderEventResult(run) {
    root.innerHTML = '<div class="rog-overlay rog-event">' +
      '<div class="rog-bless-head"><p class="rog-kicker">' + icoOr('scroll') + ' EVENT</p><h3>' + esc(run.event.title) + '</h3><p class="rog-evres">' + esc(run.event.result || '') + '</p></div>' +
      (run.pendingBless ? '' : '<div class="rog-ovacts"><button class="solid-btn" type="button" id="rogEvGo">' + icoOr('check') + ' 계속</button></div>') +
    '</div>';
    var go = q('#rogEvGo');
    if (go) go.addEventListener('click', function () { continueAfterNode(); render(); });
  }
  function renderShop(run) {
    var offers = run.shop.offers || [];
    root.innerHTML = '<div class="rog-overlay rog-shop">' +
      '<div class="rog-bless-head"><p class="rog-kicker">' + icoOr('shop') + ' SHOP · 상점 (' + (run.layer + 1) + '층)</p><h3>탐사 코인으로 거래하세요 <span class="rog-coin">' + icoOr('coin') + ' <b>' + fmt(run.coins) + '</b></span></h3></div>' +
      '<div class="rog-shop-grid">' + offers.map(function (of, i) {
        var price = shopPrice(run, of.price);
        var title = '', desc = '', th = null, icoN = 'sparkle';
        if (of.kind === 'bless') { var b = BLESS_BY_ID[of.id]; th = THEMES[b.theme]; title = th.name + ' · ' + b.name; desc = b.desc; icoN = th.ico; }
        else if (of.kind === 'curio') { var c = CURIO_BY_ID[of.id]; title = '기물 · ' + c.name; desc = c.desc; icoN = c.ico; }
        else if (of.kind === 'heal') { title = '성운의 이슬'; desc = '아군 전체 HP 30% 회복'; icoN = 'heal'; }
        else if (of.kind === 'core') { title = '유물 파편 주머니'; desc = '유물 파편 +18'; icoN = 'gem'; }
        var can = !of.bought && (run.coins || 0) >= price;
        return '<div class="rog-soffer' + (of.bought ? ' is-bought' : '') + '"' + (th ? ' style="--tc:' + th.color + '"' : '') + '>' +
          '<span class="rso-ic">' + icoOr(icoN) + '</span><b>' + esc(title) + '</b><i>' + esc(desc) + '</i>' +
          '<button class="' + (can ? 'solid-btn' : 'ghost-btn') + ' sm" type="button" data-rogbuy="' + i + '"' + (can ? '' : ' disabled') + '>' +
            (of.bought ? '구매 완료' : icoOr('coin') + ' ' + fmt(price)) + '</button>' +
        '</div>';
      }).join('') + '</div>' +
      '<div class="rog-ovacts"><button class="solid-btn" type="button" id="rogShopGo">' + icoOr('check') + ' 떠나기</button></div>' +
    '</div>';
    qa('[data-rogbuy]').forEach(function (b) { b.addEventListener('click', function () { if (buyShop(Number(b.getAttribute('data-rogbuy'))).ok) render(); }); });
    var go = q('#rogShopGo'); if (go) go.addEventListener('click', function () { continueAfterNode(); render(); });
  }
  function renderRest(run) {
    var deadN = revivesAvailable(run);
    root.innerHTML = '<div class="rog-overlay rog-rest">' +
      '<div class="rog-bless-head"><p class="rog-kicker">' + icoOr('camp') + ' REST · 휴식 (' + (run.layer + 1) + '층)</p><h3>잠시 숨을 고릅니다 — 하나를 고르세요</h3></div>' +
      '<div class="rog-rest-grid">' +
        '<button class="rog-rchoice" type="button" data-rogrest="heal"><span>' + icoOr('heal') + '</span><b>회복</b><i>아군 전체 HP 30% 회복</i></button>' +
        '<button class="rog-rchoice" type="button" data-rogrest="revive"' + (deadN ? '' : ' disabled') + '><span>' + icoOr('sparkle') + '</span><b>부활</b><i>' + (deadN ? '쓰러진 아군 1명을 HP 40%로 부활' : '쓰러진 아군이 없어요') + '</i></button>' +
        '<button class="rog-rchoice" type="button" data-rogrest="upgrade"><span>' + icoOr('gem') + '</span><b>유물 강화</b><i>장착 유물 1개의 레벨 +1 (무료)</i></button>' +
      '</div>' +
    '</div>';
    qa('[data-rogrest]').forEach(function (b) { b.addEventListener('click', function () { if (chooseRest(b.getAttribute('data-rogrest'))) render(); }); });
  }
  function bindLobby() {
    var br = BR(); var st = br.state;
    qa('[data-rogslot]').forEach(function (b) {
      b.addEventListener('click', function () { UI.picker = Number(b.getAttribute('data-rogslot')) || 0; render(); });
    });
    qa('[data-rogcard]').forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-rogcard');
        var arr = (UI.selParty || []).slice();
        var at = arr.indexOf(id);
        if (at >= 0) arr.splice(at, 1);
        else { if (arr.length >= 4) arr[3] = id; else arr.push(id); }
        UI.selParty = arr.filter(Boolean).slice(0, 4);
        UI.picker = -1;
        render();
      });
    });
    var pc = q('#rogPickClose'); if (pc) pc.addEventListener('click', function () { UI.picker = -1; render(); });
    var pu = q('#rogPartyUse'); if (pu) pu.addEventListener('click', function () { try { UI.selParty = (global.GachaParty.ids(st) || []).slice(0, 4); } catch (e) {} UI.picker = -1; render(); });
    var sb = q('#rogStart'); if (sb) sb.addEventListener('click', function () {
      var res = startRun(UI.selParty);
      if (!res.ok) { if (br.toast) br.toast(res.msg, 'warn'); return; }
      try { br.logActivity('rogue', '🌌 성운 탐사 시작 — 파티 ' + UI.selParty.length + '인', { seed: res.run.seed }); } catch (e) {}
      render();
    });
  }

  /* ── 모달 ────────────────────────────────────────────────────────────── */
  function open() {
    var br = BR(); if (!br) return;
    UI.picker = -1;
    br.openModal('rogue', ico('compass') + ' 성운 탐사', function (body) {
      var panel = document.createElement('div');
      panel.className = 'v209-panel'; panel.id = 'v209Panel';
      body.appendChild(panel);
      mount(panel, br);
    }, { full: true });
  }
  function mount(panel, bridge) {
    BRIDGE = bridge || BR(); root = panel; mounted = true; battleOn = false;
    render();
  }
  function teardown() {
    if (battleOn) { try { if (global.GachaTeamBattle) GachaTeamBattle.teardown(); } catch (e) {} battleOn = false; }
    try { if (window.__rogRerender) window.__rogRerender = null; } catch (e) {}
    mounted = false; root = null;
  }
  function refreshHome() {
    var dot = document.getElementById('rogDot');
    if (!dot) return;
    var g = G(); var run = g && g.run;
    dot.hidden = !run; if (run) dot.textContent = '진행 중';
  }

  /* ── 검증 API ────────────────────────────────────────────────────────── */
  function debugApi() {
    return {
      THEMES: THEMES, THEME_ORDER: THEME_ORDER, SYNERGY_TEXT: SYNERGY_TEXT, BLESSINGS: BLESSINGS, CURIOS: CURIOS, EVENT_TEMPLATES: EVENT_TEMPLATES,
      genMap: genMap, nodeTypeMeta: nodeTypeMeta,
      blessingCounts: blessingCounts, resonanceThemes: resonanceThemes, aggregateBonus: aggregateBonus,
      startRun: startRun, abandonRun: abandonRun, run: function () { var g = G(); return g.run ? JSON.parse(JSON.stringify(g.run)) : null; },
      G: G, pickBlessing: pickBlessing, pickCurio: pickCurio, rollBlessingChoices: rollBlessingChoices,
      playNode: playNode, startNode: startNode, chooseEvent: chooseEvent, buyShop: buyShop, chooseRest: chooseRest, continueAfterNode: continueAfterNode,
      shopPrice: shopPrice, grantClearReward: grantClearReward, advanceLayer: advanceLayer,
      nodeAt: function (idx) { var g = G(); var r = g && g.run; if (!r) return null; return currentLayerNodes(r)[idx] || null; },
      setAt: function (layer, idx) { var g = G(); var r = g && g.run; if (!r) return; r.at = { layer: layer, idx: idx }; r.layer = layer; },
      setPendingBless: function (ids) { var r = G().run; if (r) r.pendingBless = ids; },
      forceWinBattle: function () { try { GachaTeamBattle.force({ killPhase: true }); } catch (e) {} },
      forceLoseBattle: function () { try { GachaTeamBattle.forceLose(); } catch (e) {} },
      session: function () { return global.GachaTeamBattle ? GachaTeamBattle.session() : null; },
      setCoins: function (n) { var r = G().run; if (r) r.coins = n; },
      setHp: function (id, p) { var r = G().run; if (r) r.hp[id] = p; },
      render: render, isActive: function () { return mounted; }, isBattle: function () { return battleOn; },
      setSelParty: function (ids) { UI.selParty = (ids || []).slice(); }
    };
  }

  global.NebulaRogue = {
    THEMES: THEMES, THEME_ORDER: THEME_ORDER, BLESSINGS: BLESSINGS, CURIOS: CURIOS,
    G: G, startRun: startRun, abandonRun: abandonRun, pickBlessing: pickBlessing, pickCurio: pickCurio,
    aggregateBonus: aggregateBonus, blessingCounts: blessingCounts, resonanceThemes: resonanceThemes, kstWeekKey: kstWeekKey,
    open: open, mount: mount, teardown: teardown, refreshHome: refreshHome, isActive: function () { return mounted; },
    debug: debugApi()
  };
})(window);
