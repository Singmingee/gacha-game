/* =============================================================================
 *  js/imprint.js  ·  ✦ v209 별빛 각인 (전 캐릭터 스킬·능력치 노드 트리)
 * -----------------------------------------------------------------------------
 *  · 모든 카드(코드 · cardOverrides · customCards · specialCharacters)가
 *    역할(딜러/섭딜/서포터/힐러) · 속성 · 성흔에 맞춘 고유 트리를 자동 보유
 *  · 트리 구성 (총 10노드)
 *      - 핵심 스킬 4종 : 기본 공격 · 전술 스킬 · 필살기 · 고유 특성 (각 Lv.1 → Lv.6)
 *      - 능력치 소노드 4개 : 역할 맞춤 스탯 (Lv.1 → Lv.5)
 *      - 대형 패시브 2개 : 조건 개방 (전투 시작 보호막 · 첫 턴 피해 · 매 턴 기 등)
 *  · 재화: 성운 크레딧 + 유물 파편 (+ 고레벨 유물 강화핵)
 *  · state.imprints[cardId] = { [nodeId]: lv }  (v207 ETag 보호 유지)
 *  · 실제 전투: cardStats → btteam (기본/스킬/필살기 배율 · 첫 턴 피해 · 시작 보호막 등)
 * ========================================================================== */
(function (global) {
  'use strict';

  function BR() { return global.GachaBattleBridge || null; }
  function NC() { return global.NebulaNewContent || null; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmt(n) { try { return Number(n || 0).toLocaleString('ko-KR'); } catch (e) { return String(n || 0); } }
  function hash(s) { var h = 2166136261, str = String(s || ''); for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function ico(name) { return (typeof global.ico === 'function') ? global.ico(name) : ''; }
  function cardById(id) { try { if (global.GachaEngine && GachaEngine.BY_ID) return GachaEngine.BY_ID[id] || null; } catch (e) {} var br = BR(); return br && br.card ? br.card(id) : null; }
  function roleOf(card) { try { return (global.GachaParty && GachaParty.of) ? GachaParty.of(card) : ((card && card.position) || 'dealer'); } catch (e) { return 'dealer'; } }
  function elemOf(card) { try { var nc = NC(); return (nc && nc.elementOf) ? nc.elementOf(card) : null; } catch (e) { return null; } }
  function destinyOf(card) { try { var nc = NC(); return (nc && nc.destinyOf) ? nc.destinyOf(card) : null; } catch (e) { return null; } }

  var MAX_SKILL_LV = 6;
  var MAX_STAT_LV = 5;

  /* ── 역할별 능력치 소노드 설정 ───────────────────────────────────────── */
  var STAT_SETS = {
    dealer: [
      { id: 's_atk', k: 'atkp', name: '공격력', per: 1.5, unit: '%' },
      { id: 's_cr', k: 'cr', name: '치명타 확률', per: 1.0, unit: '%' },
      { id: 's_cd', k: 'cd', name: '치명타 피해', per: 2.5, unit: '%' },
      { id: 's_hp', k: 'hpp', name: '체력', per: 1.2, unit: '%' }
    ],
    sub: [
      { id: 's_atk', k: 'atkp', name: '공격력', per: 1.2, unit: '%' },
      { id: 's_cd', k: 'cd', name: '치명타 피해', per: 2.0, unit: '%' },
      { id: 's_spd', k: 'spd', name: '속도', per: 1.5, unit: '' },
      { id: 's_brk', k: 'brk', name: '격파 효율', per: 1.5, unit: '%' }
    ],
    support: [
      { id: 's_spd', k: 'spd', name: '속도', per: 2.0, unit: '' },
      { id: 's_hp', k: 'hpp', name: '체력', per: 1.2, unit: '%' },
      { id: 's_sps', k: 'spStart', name: '시작 기', per: 3.0, unit: '' },
      { id: 's_spt', k: 'spPerTurn', name: '매 턴 기', per: 1.0, unit: '' }
    ],
    healer: [
      { id: 's_heal', k: 'heal', name: '치유량', per: 2.0, unit: '%' },
      { id: 's_hp', k: 'hpp', name: '체력', per: 1.5, unit: '%' },
      { id: 's_def', k: 'defp', name: '방어력', per: 1.2, unit: '%' },
      { id: 's_spd', k: 'spd', name: '속도', per: 1.5, unit: '' }
    ]
  };
  /* ── 역할별 대형 패시브 2종 ──────────────────────────────────────────── */
  var PASSIVES = {
    dealer: [
      { id: 'p_first', name: '첫 일격', desc: '첫 턴 피해 +12%', need: { 'c_skill': 3, statTotal: 4 }, fx: { firstTurnDmg: 12 } },
      { id: 'p_crit', name: '결정타', desc: '치명타 확률 +8% · 치명타 피해 +15%', need: { statTotal: 8, coreTotal: 8 }, fx: { cr: 8, cd: 15 } }
    ],
    sub: [
      { id: 'p_first', name: '선제 추격', desc: '첫 턴 피해 +10% · 속도 +10', need: { 'c_skill': 3, statTotal: 4 }, fx: { firstTurnDmg: 10, spd: 10 } },
      { id: 'p_brk', name: '파쇄의 표적', desc: '약점 피해 +10% · 격파 효율 +10%', need: { statTotal: 8, coreTotal: 8 }, fx: { weakDmg: 10, brk: 10 } }
    ],
    support: [
      { id: 'p_shield', name: '개전의 축복', desc: '전투 시작 시 아군 전체 보호막 +8%', need: { 'c_skill': 3, statTotal: 4 }, fx: { shieldPct: 8 } },
      { id: 'p_haste', name: '가속의 합창', desc: '매 턴 기 +4 · 전투 시작 기 +10', need: { statTotal: 8, coreTotal: 8 }, fx: { spPerTurn: 4, spStart: 10 } }
    ],
    healer: [
      { id: 'p_shield', name: '생명의 씨앗', desc: '전투 시작 시 아군 전체 보호막 +6%', need: { 'c_skill': 3, statTotal: 4 }, fx: { shieldPct: 6 } },
      { id: 'p_cycle', name: '회복의 순환', desc: '매 라운드 아군 회복 +2% · 치유량 +10%', need: { statTotal: 8, coreTotal: 8 }, fx: { regen: 2, healBonus: 10 } }
    ]
  };
  function coreDefs(role) {
    var isSupp = role === 'support' || role === 'healer';
    return [
      { id: 'c_basic', name: role === 'dealer' ? '별빛 강타' : (role === 'sub' ? '별빛 연격' : (role === 'support' ? '별빛 지원' : '별빛 치유')), kind: 'core', max: MAX_SKILL_LV,
        desc: '기본 공격 피해 +4% / Lv' + (isSupp ? ' · 치유량 +1% / Lv' : ''), fx: isSupp ? { basicDmg: 4, healBonus: 1 } : { basicDmg: 4 } },
      { id: 'c_skill', name: '전술 강화', kind: 'core', max: MAX_SKILL_LV,
        desc: isSupp ? '치유·보호막 효과 +4% / Lv' : '전술 스킬 피해 +5% / Lv', fx: isSupp ? { healBonus: 4 } : { skillDmg: 5 } },
      { id: 'c_special', name: '필살기 각성', kind: 'core', max: MAX_SKILL_LV,
        desc: isSupp ? '치유·보호막 효과 +4% / Lv · 체력 +0.8% / Lv' : '필살기 피해 +6% / Lv', fx: isSupp ? { healBonus: 4, hpp: 0.8 } : { specialDmg: 6 } },
      { id: 'c_trait', name: '고유 특성', kind: 'core', max: MAX_SKILL_LV,
        desc: '공격력 +1% / Lv · 체력 +1% / Lv', fx: { atkp: 1, hpp: 1 } }
    ];
  }
  /** 카드 1장의 고유 트리 (결정론적 · 모든 카드 누락 0) */
  function treeFor(cardOrId) {
    var card = (typeof cardOrId === 'string') ? cardById(cardOrId) : cardOrId;
    if (!card) card = { id: String(cardOrId || 'unknown'), grade: 'E' };
    var role = roleOf(card);
    if (!STAT_SETS[role]) role = 'dealer';
    var el = elemOf(card), dz = destinyOf(card);
    var elemName = el ? el.name : '성광', dzName = dz ? dz.name : '성흔';
    var cores = coreDefs(role);
    cores.forEach(function (c) { c.flavor = (c.id === 'c_basic' ? elemName + '의 빛' : (c.id === 'c_skill' ? dzName + '의 파문' : (c.id === 'c_special' ? elemName + ' 초월' : dzName + '의 각인'))); });
    var stats = (STAT_SETS[role] || STAT_SETS.dealer).map(function (s) {
      return { id: s.id, kind: 'stat', name: s.name, k: s.k, per: s.per, unit: s.unit, max: MAX_STAT_LV, desc: s.name + ' +' + s.per + (s.unit || '') + ' / Lv' };
    });
    var passives = (PASSIVES[role] || PASSIVES.dealer).map(function (p) { return { id: p.id, kind: 'passive', name: p.name, desc: p.desc, need: p.need, fx: p.fx, max: 1 }; });
    return { cardId: card.id, role: role, elem: el ? el.key : '', elemName: elemName, destiny: dz ? dz.key : '', dzName: dzName, cores: cores, stats: stats, passives: passives };
  }
  function allNodes(tree) {
    return tree.cores.concat(tree.stats, tree.passives.map(function (p) { return p; }));
  }
  function nodeById(tree, id) {
    var all = allNodes(tree);
    for (var i = 0; i < all.length; i++) if (all[i].id === id) return all[i];
    return null;
  }

  /* ── 상태 ────────────────────────────────────────────────────────────── */
  function IMP(state) {
    var st = state || (BR() ? BR().state : null);
    if (!st) return {};
    if (!st.imprints || typeof st.imprints !== 'object' || Array.isArray(st.imprints)) st.imprints = {};
    return st.imprints;
  }
  function lvMap(state, cardId) {
    var imp = IMP(state);
    var m = imp[cardId];
    if (!m || typeof m !== 'object' || Array.isArray(m)) m = imp[cardId] = {};
    return m;
  }
  function lvOf(state, cardId, nodeId) { return Math.max(0, Math.floor(Number(lvMap(state, cardId)[nodeId]) || 0)); }

  /* ── 비용 / 강화 ─────────────────────────────────────────────────────── */
  function costFor(node, nextLv) {
    var isCore = node.kind === 'core';
    var isPassive = node.kind === 'passive';
    if (isPassive) return { credits: 400, shards: 30, cores: 2 };
    if (isCore) return { credits: Math.round(70 + (nextLv - 1) * 55), shards: Math.round(4 + (nextLv - 1) * 3), cores: nextLv >= 5 ? 1 : 0 };
    return { credits: Math.round(50 + (nextLv - 1) * 45), shards: Math.round(3 + (nextLv - 1) * 2), cores: nextLv >= 5 ? 1 : 0 };
  }
  function canAfford(state, cost) {
    var st = state || BR().state;
    var credits = Math.max(0, Math.floor(Number(st.credits) || 0));
    var shards = 0; try { shards = Number(global.NebulaRelics ? global.NebulaRelics.R(st).shards : (st.relics && st.relics.shards) || 0) || 0; } catch (e) { shards = 0; }
    var cores = Math.max(0, Math.floor(Number((st.items || {}).relic_core) || 0));
    return { ok: credits >= cost.credits && shards >= cost.shards && cores >= (cost.cores || 0), credits: credits, shards: shards, cores: cores, lackCredits: Math.max(0, cost.credits - credits), lackShards: Math.max(0, cost.shards - shards), lackCores: Math.max(0, (cost.cores || 0) - cores) };
  }
  function prereqOk(tree, state, cardId, node) {
    if (node.kind !== 'passive') return { ok: true };
    var m = lvMap(state, cardId), need = node.need || {};
    var statTotal = 0, coreTotal = 0;
    tree.stats.forEach(function (s) { statTotal += lvOf(state, cardId, s.id); });
    tree.cores.forEach(function (c) { coreTotal += lvOf(state, cardId, c.id); });
    if (need.statTotal && statTotal < need.statTotal) return { ok: false, why: '능력치 노드 합계 Lv.' + need.statTotal + ' 필요 (현재 ' + statTotal + ')' };
    if (need.coreTotal && coreTotal < need.coreTotal) return { ok: false, why: '핵심 스킬 합계 Lv.' + need.coreTotal + ' 필요 (현재 ' + coreTotal + ')' };
    for (var k in need) {
      if (k === 'statTotal' || k === 'coreTotal') continue;
      if (lvOf(state, cardId, k) < need[k]) { var nn = nodeById(tree, k); return { ok: false, why: (nn ? nn.name : k) + ' Lv.' + need[k] + ' 필요 (현재 ' + lvOf(state, cardId, k) + ')' }; }
    }
    return { ok: true };
  }
  /** 노드 1회 강화 */
  function upgrade(cardId, nodeId) {
    var br = BR(); var st = br ? br.state : null; if (!st) return { ok: false, msg: '상태 없음' };
    var card = cardById(cardId); if (!card) return { ok: false, msg: '카드를 찾을 수 없어요.' };
    var tree = treeFor(card); var node = nodeById(tree, nodeId); if (!node) return { ok: false, msg: '알 수 없는 노드예요.' };
    var cur = lvOf(st, cardId, nodeId);
    if (cur >= node.max) return { ok: false, msg: '이미 최대 레벨이에요.' };
    var pre = prereqOk(tree, st, cardId, node);
    if (!pre.ok) return { ok: false, msg: pre.why };
    var cost = costFor(node, cur + 1);
    var aff = canAfford(st, cost);
    if (!aff.ok) {
      var lacks = [];
      if (aff.lackCredits) lacks.push('크레딧 ' + fmt(aff.lackCredits));
      if (aff.lackShards) lacks.push('유물 파편 ' + fmt(aff.lackShards));
      if (aff.lackCores) lacks.push('유물 강화핵 ' + fmt(aff.lackCores));
      return { ok: false, msg: '재화가 부족해요 — ' + lacks.join(' · ') + ' 더 필요', lack: lacks };
    }
    st.credits = Math.max(0, Math.floor((Number(st.credits) || 0) - cost.credits));
    var r = global.NebulaRelics ? global.NebulaRelics.R(st) : null;
    if (r) r.shards = Math.max(0, Math.floor(r.shards - cost.shards));
    if (cost.cores) { var have = Math.floor(Number((st.items || {}).relic_core) || 0) - cost.cores; if (have <= 0) delete st.items.relic_core; else st.items.relic_core = have; }
    lvMap(st, cardId)[nodeId] = cur + 1;
    try { br.saveState({ immediate: true }); } catch (e) {}
    try { if (br.renderStatus) br.renderStatus(); } catch (e) {}
    return { ok: true, nodeId: nodeId, lv: cur + 1, cost: cost };
  }
  /** 추천 일괄 개방 — 우선순위 순서로 가능한 만큼 강화, 부족분 안내 */
  function autoUpgrade(cardId) {
    var br = BR(); var st = br ? br.state : null; if (!st) return { ok: false, count: 0 };
    var card = cardById(cardId); if (!card) return { ok: false, count: 0 };
    var tree = treeFor(card);
    var order = ['c_basic', 'c_skill', 'c_special', 'c_trait', 's_atk', 's_hp', 's_cr', 's_cd', 's_spd', 's_brk', 's_heal', 's_def', 's_sps', 's_spt', 'p_first', 'p_shield', 'p_brk', 'p_crit', 'p_haste', 'p_cycle'];
    var done = 0, guard = 0, lastMsg = '';
    while (guard < 200) {
      guard += 1;
      var progressed = false;
      for (var i = 0; i < order.length && !progressed; i++) {
        var node = nodeById(tree, order[i]); if (!node) continue;
        var cur = lvOf(st, cardId, node.id); if (cur >= node.max) continue;
        var pre = prereqOk(tree, st, cardId, node); if (!pre.ok) { lastMsg = pre.why; continue; }
        var res = upgrade(cardId, node.id);
        if (res.ok) { done += 1; progressed = true; }
        else { lastMsg = res.msg || lastMsg; }
      }
      if (!progressed) break;
    }
    if (done) { try { br.logActivity('imprint', '✦ 별빛 각인 ' + card.name + ' — ' + done + '단계 개방', { card: card.name, count: done }); } catch (e) {} }
    return { ok: done > 0, count: done, msg: lastMsg };
  }

  /* ── 보너스 집계 (실제 전투 스탯 반영용) ─────────────────────────────── */
  function bonusFor(state, cardId) {
    var st = state || (BR() ? BR().state : null);
    var out = { hpPct: 0, atkp: 0, defp: 0, cr: 0, cd: 0, spd: 0, heal: 0, brk: 0, spStart: 0, spPerTurn: 0, regen: 0, basicDmg: 0, skillDmg: 0, specialDmg: 0, firstTurnDmg: 0, shieldPct: 0, weakDmg: 0, total: 0 };
    if (!st || !cardId) return out;
    var card = cardById(cardId); if (!card) return out;
    var tree = treeFor(card); var m = (st.imprints && st.imprints[cardId]) || null;
    if (!m || typeof m !== 'object') return out;
    function addFx(fx, lv) {
      if (!fx || !lv) return;
      Object.keys(fx).forEach(function (k) {
        var v = (fx[k] || 0) * lv;
        if (k === 'hpp') out.hpPct += v;
        else if (k === 'atkp') out.atkp += v;
        else if (k === 'defp') out.defp += v;
        else if (k === 'healBonus') out.heal += v;
        else if (k === 'breakEff') out.brk += v;
        else if (k === 'weakDmg') out.weakDmg += v;
        else if (k === 'basicDmg') out.basicDmg += v;
        else if (k === 'skillDmg') out.skillDmg += v;
        else if (k === 'specialDmg') out.specialDmg += v;
        else if (k === 'firstTurnDmg') out.firstTurnDmg += v;
        else if (k === 'shieldPct') out.shieldPct += v;
        else if (k in out) out[k] += v;
        out.total += 1;
      });
    }
    tree.cores.forEach(function (c) { addFx(c.fx, Math.min(c.max, Number(m[c.id]) || 0)); });
    tree.stats.forEach(function (s) { var lv = Math.min(s.max, Number(m[s.id]) || 0); if (lv > 0) { var v = s.per * lv; if (s.k === 'hpp') out.hpPct += v; else if (s.k === 'atkp') out.atkp += v; else if (s.k === 'defp') out.defp += v; else if (s.k === 'spStart') out.spStart += v; else if (s.k === 'spPerTurn') out.spPerTurn += v; else if (s.k === 'heal') out.heal += v; else if (s.k === 'brk') out.brk += v; else if (s.k in out) out[s.k] += v; out.total += 1; } });
    tree.passives.forEach(function (p) { if ((Number(m[p.id]) || 0) >= 1) addFx(p.fx, 1); });
    Object.keys(out).forEach(function (k) { if (k !== 'total') out[k] = Math.round(out[k] * 10) / 10; });
    return out;
  }
  function totalLevel(state, cardId) {
    var st = state || BR().state; var m = (st.imprints && st.imprints[cardId]) || {};
    var n = 0; Object.keys(m).forEach(function (k) { n += Math.max(0, Number(m[k]) || 0); }); return n;
  }

  /* ── UI ──────────────────────────────────────────────────────────────── */
  var UI = { sel: {}, last: null };
  function nodeState(tree, st, cardId, node) {
    var lv = lvOf(st, cardId, node.id);
    if (lv >= node.max) return 'max';
    var pre = prereqOk(tree, st, cardId, node);
    if (!pre.ok) return 'locked';
    var cost = costFor(node, lv + 1);
    var aff = canAfford(st, cost);
    return aff.ok ? 'ready' : 'need';
  }
  function nodePips(node, lv) {
    var out = '';
    for (var i = 1; i <= node.max; i++) out += '<i class="' + (i <= lv ? 'on' : '') + '"></i>';
    return out;
  }
  function nextEffectText(node, lv) {
    if (node.kind === 'passive') return (lv >= 1) ? '개방 완료 — ' + node.desc : node.desc;
    if (node.kind === 'stat') return (lv >= node.max) ? '최대 — ' + node.name + ' +' + ((node.per * lv).toFixed(1)) + (node.unit || '') : 'Lv.' + lv + ' → ' + (lv + 1) + ' : ' + node.name + ' +' + (node.per * (lv + 1)).toFixed(1) + (node.unit || '') + ' (총 +' + (node.per * (lv + 1)).toFixed(1) + (node.unit || '') + ')';
    var fx = node.fx || {}; var keys = Object.keys(fx);
    var parts = keys.map(function (k) {
      var lbl = { basicDmg: '기본 공격 피해', skillDmg: '전술 스킬 피해', specialDmg: '필살기 피해', healBonus: '치유·보호막 효과', atkp: '공격력', hpp: '체력' }[k] || k;
      var unit = (k === 'atkp' || k === 'hpp' || k === 'healBonus' || k === 'basicDmg' || k === 'skillDmg' || k === 'specialDmg') ? '%' : '';
      return lbl + ' +' + (fx[k] * lv) + unit + (lv < node.max ? ' → +' + (fx[k] * (lv + 1)) + unit : '');
    });
    return (lv >= node.max ? '최대 — ' : 'Lv.' + lv + ' → ' + (lv + 1) + ' : ') + parts.join(' · ');
  }

  /** 카드 상세 「별빛 각인」 탭 패널 HTML */
  function panelHtml(card) {
    var br = BR(); var st = br.state;
    var tree = treeFor(card);
    var total = totalLevel(st, card.id);
    if (!UI.sel[card.id]) UI.sel[card.id] = 'c_basic';
    var selId = UI.sel[card.id];
    var selNode = nodeById(tree, selId) || tree.cores[0];
    var selLv = lvOf(st, card.id, selNode.id);
    var selState = nodeState(tree, st, card.id, selNode);
    var selCost = selLv >= selNode.max ? null : costFor(selNode, selLv + 1);
    var selAff = selCost ? canAfford(st, selCost) : null;
    var selPre = prereqOk(tree, st, card.id, selNode);
    var selNext = nextEffectText(selNode, selLv);

    function nodeBtn(node, cls) {
      var lv = lvOf(st, card.id, node.id);
      var ns = nodeState(tree, st, card.id, node);
      return '<button class="imp-node ' + node.kind + ' is-' + ns + (UI.sel[card.id] === node.id ? ' is-sel' : '') + '" type="button" data-impnode="' + node.id + '">' +
        '<span class="in-ic">' + ico(node.kind === 'core' ? (node.id === 'c_basic' ? 'sword' : (node.id === 'c_skill' ? 'swirl' : (node.id === 'c_special' ? 'sparkle' : 'crown'))) : (node.kind === 'stat' ? 'chart' : 'puzzle')) + '</span>' +
        '<b class="in-name">' + esc(node.name) + '</b>' +
        (node.kind === 'passive'
          ? '<em class="in-lv">' + (lv >= 1 ? '개방' : (ns === 'locked' ? '잠김' : '개방 가능')) + '</em>'
          : '<em class="in-lv">Lv.' + lv + ' <small>/ ' + node.max + '</small></em>') +
        '<span class="in-pips">' + (node.kind === 'passive' ? '<i class="' + (lv >= 1 ? 'on' : '') + '"></i>' : nodePips(node, lv)) + '</span>' +
        (node.kind === 'passive' ? '<span class="in-need">' + esc(passiveNeedText(tree, st, card.id, node)) + '</span>' : '') +
      '</button>';
    }
    var c0 = tree.cores[0], c1 = tree.cores[1], c2 = tree.cores[2], c3 = tree.cores[3];
    var s0 = tree.stats[0], s1 = tree.stats[1], s2 = tree.stats[2], s3 = tree.stats[3];
    var p0 = tree.passives[0], p1 = tree.passives[1];
    /* SVG 연결선 — 600×260 좌표계 (4열) */
    var cols = [75, 225, 375, 525];
    var lines = '';
    [0, 1, 2, 3].forEach(function (i) {
      lines += '<line x1="' + cols[i] + '" y1="72" x2="' + cols[i] + '" y2="118" class="imp-line' + (lvOf(st, card.id, tree.cores[i].id) > 0 ? ' is-on' : '') + '"/>';
    });
    lines += '<line x1="' + cols[0] + '" y1="182" x2="150" y2="222" class="imp-line' + (lvOf(st, card.id, s0.id) > 0 ? ' is-on' : '') + '"/>';
    lines += '<line x1="' + cols[1] + '" y1="182" x2="150" y2="222" class="imp-line' + (lvOf(st, card.id, s1.id) > 0 ? ' is-on' : '') + '"/>';
    lines += '<line x1="' + cols[2] + '" y1="182" x2="450" y2="222" class="imp-line' + (lvOf(st, card.id, s2.id) > 0 ? ' is-on' : '') + '"/>';
    lines += '<line x1="' + cols[3] + '" y1="182" x2="450" y2="222" class="imp-line' + (lvOf(st, card.id, s3.id) > 0 ? ' is-on' : '') + '"/>';

    var actHtml = '';
    if (selLv >= selNode.max) {
      actHtml = '<span class="imp-maxed">' + ico('sparkle') + ' 최대 개방 완료</span>';
    } else if (!selPre.ok) {
      actHtml = '<span class="imp-locked-why">' + ico('lock') + ' 개방 조건 — ' + esc(selPre.why) + '</span>';
    } else {
      actHtml = '<span class="imp-cost">' + ico('credit') + ' <b>' + fmt(selCost.credits) + '</b>' + (selAff.lackCredits ? ' <em>부족 ' + fmt(selAff.lackCredits) + '</em>' : '') +
        ' · ' + ico('gem') + ' <b>' + fmt(selCost.shards) + '</b>' + (selAff.lackShards ? ' <em>부족 ' + fmt(selAff.lackShards) + '</em>' : '') +
        (selCost.cores ? ' · ' + ico('gem') + ' 강화핵 <b>' + selCost.cores + '</b>' + (selAff.lackCores ? ' <em>부족 ' + selAff.lackCores + '</em>' : '') : '') + '</span>' +
        '<button class="solid-btn sm" type="button" id="impUp"' + (selAff.ok ? '' : ' disabled') + '>' + ico('sparkle') + ' 강화</button>';
    }
    var lastMsg = UI.last && UI.last.cardId === card.id && UI.last.msg ? '<p class="imp-msg">' + ico('bulb') + ' ' + esc(UI.last.msg) + '</p>' : '';
    return '<div class="imp-panel">' +
      '<div class="imp-head">' +
        '<div class="imp-head-tx"><b>' + ico('sparkle') + ' 별빛 각인 <span class="imp-tot">합계 Lv.' + total + '</span></b>' +
          '<i>' + esc(tree.elemName) + ' · ' + esc(tree.dzName) + ' · ' + esc({ dealer: '딜러', sub: '섭딜', support: '서포터', healer: '힐러' }[tree.role] || tree.role) + ' 맞춤 트리 — 핵심 스킬 4종 · 능력치 4종 · 대형 패시브 2종</i></div>' +
        '<button class="solid-btn sm" type="button" id="impAuto">' + ico('sparkle') + ' 추천 일괄 개방</button>' +
      '</div>' +
      lastMsg +
      '<div class="imp-tree" role="group" aria-label="별빛 각인 트리">' +
        '<svg class="imp-lines" viewBox="0 0 600 260" preserveAspectRatio="none" aria-hidden="true">' + lines + '</svg>' +
        '<div class="imp-row cores">' + nodeBtn(c0) + nodeBtn(c1) + nodeBtn(c2) + nodeBtn(c3) + '</div>' +
        '<div class="imp-row stats">' + nodeBtn(s0) + nodeBtn(s1) + nodeBtn(s2) + nodeBtn(s3) + '</div>' +
        '<div class="imp-row passives">' + nodeBtn(p0) + nodeBtn(p1) + '</div>' +
      '</div>' +
      '<div class="imp-detail ' + (selState === 'max' ? 'is-max' : selState) + '">' +
        '<div class="impd-head"><span class="impd-kind">' + (selNode.kind === 'core' ? '핵심 스킬' : (selNode.kind === 'stat' ? '능력치 노드' : '대형 패시브')) + '</span><b>' + esc(selNode.name) + '</b>' +
          '<em>' + (selNode.kind === 'passive' ? (selLv >= 1 ? '개방 완료' : '최대 1단계') : 'Lv.' + selLv + ' / ' + selNode.max) + '</em></div>' +
        (selNode.flavor ? '<p class="impd-flavor">' + esc(selNode.flavor) + '</p>' : '') +
        '<p class="impd-desc">' + esc(selNode.desc) + '</p>' +
        '<p class="impd-next"><b>다음 단계</b> ' + esc(selNext) + '</p>' +
        '<div class="impd-acts">' + actHtml + '</div>' +
      '</div>' +
      '<p class="imp-note">' + ico('bulb') + ' 별빛 각인 보너스는 <b>카드 상세 스탯 · 파티 · 실제 전투(기본 공격 · 전술 스킬 · 필살기 · 패시브)</b>에 그대로 반영됩니다. 재화는 <b>성운 크레딧 + 유물 파편</b>(고레벨은 <b>유물 강화핵</b>)을 사용해요.</p>' +
    '</div>';
  }
  function passiveNeedText(tree, st, cardId, node) {
    var need = node.need || {}; var parts = [];
    var statTotal = 0, coreTotal = 0;
    tree.stats.forEach(function (s) { statTotal += lvOf(st, cardId, s.id); });
    tree.cores.forEach(function (c) { coreTotal += lvOf(st, cardId, c.id); });
    for (var k in need) {
      if (k === 'statTotal') parts.push('능력치 합 ' + statTotal + '/' + need[k]);
      else if (k === 'coreTotal') parts.push('핵심 합 ' + coreTotal + '/' + need[k]);
      else { var nn = nodeById(tree, k); parts.push((nn ? nn.name : k) + ' ' + lvOf(st, cardId, k) + '/' + need[k]); }
    }
    return parts.join(' · ');
  }
  /** 카드 상세 렌더 후 패널 이벤트 연결. refreshFn 은 cd2Refresh */
  function bindPanel(body, card, refreshFn) {
    if (!body || !card) return;
    var br = BR(); if (!br) return;
    body.querySelectorAll('[data-impnode]').forEach(function (b) {
      b.addEventListener('click', function () { UI.sel[card.id] = b.getAttribute('data-impnode'); if (window.Sound) window.Sound.ui('tap'); refreshFn(); });
    });
    var up = body.querySelector('#impUp');
    if (up) up.addEventListener('click', function () {
      var res = upgrade(card.id, UI.sel[card.id]);
      if (res.ok) { UI.last = { cardId: card.id, msg: '각인 강화 완료 — Lv.' + res.lv }; try { if (window.Sound && window.Sound.ui) window.Sound.ui('gold'); } catch (e) {} try { br.toast('✦ 별빛 각인 강화 — ' + (nodeById(treeFor(card), res.nodeId) || {}).name + ' Lv.' + res.lv, 'gold'); } catch (e) {} }
      else { UI.last = { cardId: card.id, msg: res.msg || '강화할 수 없어요.' }; if (br.toast) br.toast(res.msg || '강화할 수 없어요.', 'warn'); refreshFn(); return; }
      refreshFn();
    });
    var au = body.querySelector('#impAuto');
    if (au) au.addEventListener('click', function () {
      var res = autoUpgrade(card.id);
      UI.last = { cardId: card.id, msg: res.count ? (res.count + '단계 일괄 개방 완료!' + (res.msg ? ' (' + res.msg + ')' : '')) : (res.msg || '더 개방할 수 있는 노드가 없어요.') };
      if (br.toast) br.toast(res.count ? '✦ 별빛 각인 ' + res.count + '단계 일괄 개방 완료!' : (res.msg || '개방할 수 있는 노드가 없어요.'), res.count ? 'gold' : 'warn');
      refreshFn();
    });
  }

  /* ── 모달 (단독 열기용) ──────────────────────────────────────────────── */
  function open(cardId) {
    var br = BR(); if (!br) return;
    if (cardId && global.GachaDebug && global.GachaDebug.openCardDetail) { try { global.GachaDebug.openCardDetail(cardId, 'imprint'); return; } catch (e) {} }
    br.toast('카드 상세의 [별빛 각인] 탭에서 확인할 수 있어요.', 'gold');
  }

  /* ── 검증 API ────────────────────────────────────────────────────────── */
  function debugApi() {
    return {
      treeFor: treeFor, bonusFor: bonusFor, upgrade: upgrade, autoUpgrade: autoUpgrade, lvOf: lvOf, totalLevel: totalLevel, costFor: costFor, prereqOk: prereqOk,
      coverage: function () {
        var pool = []; try { pool = (global.GachaEngine ? GachaEngine.POOL : []).filter(function (c) { return c && !c.deleted; }); } catch (e) {}
        var miss = [], nodes = 0;
        pool.forEach(function (c) { var t = treeFor(c); var n = t.cores.length + t.stats.length + t.passives.length; if (n !== 10) miss.push(c.id); else nodes += n; });
        return { total: pool.length, covered: pool.length - miss.length, missing: miss, nodes: nodes };
      },
      panelHtml: panelHtml, setSel: function (cardId, nodeId) { UI.sel[cardId] = nodeId; },
      stateOf: function (cardId) { return JSON.parse(JSON.stringify((BR().state.imprints || {})[cardId] || {})); }
    };
  }

  global.NebulaImprint = {
    MAX_SKILL_LV: MAX_SKILL_LV, MAX_STAT_LV: MAX_STAT_LV, STAT_SETS: STAT_SETS, PASSIVES: PASSIVES,
    treeFor: treeFor, bonusFor: bonusFor, upgrade: upgrade, autoUpgrade: autoUpgrade, lvOf: lvOf, lvMap: lvMap, totalLevel: totalLevel, costFor: costFor,
    panelHtml: panelHtml, bindPanel: bindPanel, open: open,
    debug: debugApi()
  };
})(window);
