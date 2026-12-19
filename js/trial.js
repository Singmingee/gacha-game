/* =============================================================================
 *  js/trial.js  ·  ⏳ v209 성운의 시련 (2파티 기믹 보스전 + 점수 랭킹전)
 * -----------------------------------------------------------------------------
 *  · 1파티(전반전) + 2파티(후반전) — 같은 캐릭터 중복 편성 불가
 *  · 주간(시즌) 로테이션 보스 3종 — 고유 약점 + 페이즈 기믹
 *      · frost  (서리 거신) : 빙결 충전 — 3라운드마다 충전 경고 → 약점 격파로 차단!
 *      · magma  (용암 폭군) : 용암 파편 소환 — 소환물 제거 시 보스 보호막 해제!
 *      · void   (공허의 눈) : 균열 노출 — 약점 격파 시 행동 게이지 대폭 후퇴 + 받는 피해 ↑
 *  · 행동 게이지 · 남은 턴 · 격파 · 무사망 · 남은 HP 점수제 (전반 + 후반 = 총점)
 *  · 난이도 I ~ IV · 랭크 C ~ SSS / ASTRA
 *  · 친구 랭킹보드 — RTDB /gacha/trialRank/{seasonId}/{uid} 에 최고 기록만 저장
 *  · 점수 구간별 첫 클리어 1회 보상 (크레딧 · 유물 파편 · EXP 물약 · 소량 은하옥)
 * ========================================================================== */
(function (global) {
  'use strict';

  function BR() { return global.GachaBattleBridge || null; }
  function FB() { return global.GachaFB || null; }
  function NC() { return global.NebulaNewContent || null; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmt(n) { try { return Number(n || 0).toLocaleString('ko-KR'); } catch (e) { return String(n || 0); } }
  function two(n) { return (n < 10 ? '0' : '') + n; }
  function hash(s) { var h = 2166136261, str = String(s || ''); for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function cardById(id) { try { if (global.GachaEngine && GachaEngine.BY_ID) return GachaEngine.BY_ID[id] || null; } catch (e) {} var br = BR(); return br && br.card ? br.card(id) : null; }
  function roleOf(card) { try { return (global.GachaParty && GachaParty.of) ? GachaParty.of(card) : ((card && card.position) || 'dealer'); } catch (e) { return 'dealer'; } }
  function roleName(card) { try { return (global.GachaParty && GachaParty.meta) ? GachaParty.meta(roleOf(card)).name : '딜러'; } catch (e) { return '딜러'; } }
  function elemOf(card) { try { var nc = NC(); return (nc && nc.elementOf) ? nc.elementOf(card) : null; } catch (e) { return null; } }
  function kstWeekKey(ts) {
    var d = new Date((ts == null ? Date.now() : ts) + 9 * 3600 * 1000);
    var day = d.getUTCDay() || 7; d.setUTCDate(d.getUTCDate() + 4 - day);
    var yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    var week = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
    return d.getUTCFullYear() + '-W' + two(week);
  }
  function seasonId() { return 'S' + kstWeekKey(); }
  function weekNum() { var d = new Date(Date.now() + 9 * 3600 * 1000); return Math.ceil((((d - new Date(Date.UTC(d.getUTCFullYear(), 0, 1))) / 86400000) + 1) / 7); }

  var LIMIT = 12;          // 반별 최대 라운드 (초과 시 실패)
  var GAUGE_MAX = 6;

  /* ── 보스 로테이션 3종 ───────────────────────────────────────────────── */
  var BOSSES = [
    {
      id: 'frost', name: '서리 거신 · 빙하의 파수', short: '서리 거신', color: '#8fd4ff', elem: 'ice',
      weaknesses: ['fire', 'lightning', 'imaginary'],
      gimmick: 'charge', gimmickName: '빙결 충전', chargeEvery: 3,
      gimmickDesc: '3라운드마다 빙결 충전을 시작합니다 — 그 라운드 안에 약점 격파로 차단하면 큰 점수 보너스(+600)!',
      tip: '충전 경고가 뜨면 약점 속성으로 강인성을 깎아 격파하세요.'
    },
    {
      id: 'magma', name: '용암 폭군 · 화산의 심장', short: '용암 폭군', color: '#ff7a5c', elem: 'fire',
      weaknesses: ['ice', 'wind', 'quantum'],
      gimmick: 'summon', gimmickName: '용암 파편', summon: 2,
      gimmickDesc: '보스가 보호막을 두르고 용암 파편 2체를 소환합니다 — 파편을 모두 제거하면 보호막이 해제됩니다.',
      tip: '먼저 용암 파편을 정리해 보스의 보호막을 벗기세요.'
    },
    {
      id: 'void', name: '공허의 눈 · 균열의 군주', short: '공허의 눈', color: '#a48cff', elem: 'quantum',
      weaknesses: ['imaginary', 'physical', 'wind'],
      gimmick: 'break', gimmickName: '균열 노출',
      gimmickDesc: '약점 격파 시 행동 게이지가 크게 후퇴(+3)하고 보스가 받는 피해가 +35% 증가합니다.',
      tip: '약점 격파를 반복해 행동 게이지를 밀어내세요.'
    }
  ];
  function bossesForSeason() {
    var idx = weekNum() % BOSSES.length;
    return [BOSSES[idx], BOSSES[(idx + 1) % BOSSES.length]];
  }

  var DIFFS = [
    { key: 'I',   label: '난이도 I',   hpMul: 1.00, atkMul: 0.78, defMul: 1.00, scoreMul: 1.00 },
    { key: 'II',  label: '난이도 II',  hpMul: 1.30, atkMul: 0.90, defMul: 1.05, scoreMul: 1.20 },
    { key: 'III', label: '난이도 III', hpMul: 1.65, atkMul: 1.02, defMul: 1.10, scoreMul: 1.45 },
    { key: 'IV',  label: '난이도 IV',  hpMul: 2.05, atkMul: 1.15, defMul: 1.18, scoreMul: 1.75 }
  ];
  var RANK_TIERS = [
    { key: 'C',     min: 5000,  color: '#9fb4d8' },
    { key: 'B',     min: 8000,  color: '#7fb4ff' },
    { key: 'A',     min: 10500, color: '#8ff0b8' },
    { key: 'S',     min: 13000, color: '#ffd166' },
    { key: 'SS',    min: 16000, color: '#ff9f6b' },
    { key: 'SSS',   min: 19000, color: '#ff6b9e' },
    { key: 'ASTRA', min: 22000, color: '#ff5fd2' }
  ];
  function rankOf(score) {
    var r = RANK_TIERS[0];
    RANK_TIERS.forEach(function (t) { if ((score || 0) >= t.min) r = t; });
    return r;
  }
  var REWARD_TIERS = [
    { id: 't1', min: 8000,  rank: 'B',     rw: { credits: 150, shards: 10, items: { lvup_s: 2 } } },
    { id: 't2', min: 13000, rank: 'S',     rw: { credits: 260, shards: 18, items: { lvup_m: 1 }, gems: 15 } },
    { id: 't3', min: 19000, rank: 'SSS',   rw: { credits: 420, shards: 30, items: { lvup_m: 2 }, gems: 35 } },
    { id: 't4', min: 22000, rank: 'ASTRA', rw: { credits: 600, shards: 45, items: { lvup_l: 1 }, gems: 60 } }
  ];
  function rewardPlain(rw) {
    var out = [];
    if (rw.credits) out.push('성운 크레딧 +' + fmt(rw.credits));
    if (rw.gems) out.push('은하옥 +' + fmt(rw.gems));
    if (rw.shards) out.push('유물 파편 +' + fmt(rw.shards));
    if (rw.items) Object.keys(rw.items).forEach(function (k) { out.push((k === 'lvup_s' ? '하급 물약' : (k === 'lvup_m' ? '중급 물약' : (k === 'lvup_l' ? '상급 물약' : k))) + ' +' + fmt(rw.items[k])); });
    return out.join(' · ');
  }

  /* ── 상태 ────────────────────────────────────────────────────────────── */
  function T(state) {
    var st = state || (BR() ? BR().state : null);
    if (!st) return null;
    if (!st.nebulaTrial || typeof st.nebulaTrial !== 'object' || Array.isArray(st.nebulaTrial)) st.nebulaTrial = {};
    var t = st.nebulaTrial;
    if (typeof t.season !== 'string') t.season = '';
    if (!('best' in t)) t.best = null;
    if (!t.claimed || typeof t.claimed !== 'object' || Array.isArray(t.claimed)) t.claimed = {};
    if (!t.stats || typeof t.stats !== 'object') t.stats = { runs: 0, clears: 0 };
    if (!t.parties || typeof t.parties !== 'object' || Array.isArray(t.parties)) t.parties = { p1: [], p2: [] };
    if (!Array.isArray(t.parties.p1)) t.parties.p1 = [];
    if (!Array.isArray(t.parties.p2)) t.parties.p2 = [];
    if (!('pending' in t)) t.pending = null;
    var sid = seasonId();
    if (t.season !== sid) { t.season = sid; t.best = null; t.pending = null; }
    return t;
  }
  function bestOfSeason() { var t = T(); return (t && t.best && t.best.season === seasonId()) ? t.best : null; }

  /* ── 파티 편성 ───────────────────────────────────────────────────────── */
  function ownedIds(state) {
    var st = state || BR().state; var owned = st.owned || {}; var out = [];
    Object.keys(owned).forEach(function (id) { if (owned[id] > 0) out.push(id); });
    return out;
  }
  function defaultParties() {
    var br = BR(); var st = br.state; var t = T(st);
    var p1 = t.parties.p1.filter(function (id) { return (st.owned || {})[id]; });
    var p2 = t.parties.p2.filter(function (id) { return (st.owned || {})[id]; });
    if (!p1.length) { try { p1 = (global.GachaParty ? GachaParty.ids(st) : []).slice(0, 4); } catch (e) { p1 = []; } }
    if (!p1.length) p1 = ownedIds(st).slice(0, 4);
    /* 추천 자동 편성 — 남은 카드 중 등급순 4장 */
    if (!p2.length) {
      var all = [];
      try { all = (global.GachaParty && GachaParty.ownedList) ? GachaParty.ownedList(br) : []; } catch (e) { all = []; }
      all.forEach(function (x) { if (p2.length < 4 && p1.indexOf(x.id) < 0) p2.push(x.id); });
    }
    t.parties.p1 = p1.slice(0, 4); t.parties.p2 = p2.slice(0, 4);
    return t.parties;
  }
  function autoParties() {
    var br = BR(); var st = br.state; var t = T(st);
    var all = [];
    try { all = (global.GachaParty && GachaParty.ownedList) ? GachaParty.ownedList(br) : []; } catch (e) { all = []; }
    if (!all.length) return false;
    var p1 = [], p2 = [];
    /* 두 파티 모두 포지션 균형(딜러·섭딜·서포터·힐러)을 고르게 */
    var keys = ['dealer', 'sub', 'support', 'healer'];
    function pickFor(target, used) {
      keys.forEach(function (k) {
        if (target.length >= 4) return;
        var found = all.filter(function (x) { return x.position === k && used.indexOf(x.id) < 0 && target.indexOf(x.id) < 0; })[0];
        if (found) { target.push(found.id); used.push(found.id); }
      });
      all.forEach(function (x) { if (target.length < 4 && used.indexOf(x.id) < 0 && target.indexOf(x.id) < 0) { target.push(x.id); used.push(x.id); } });
    }
    pickFor(p1, []);
    pickFor(p2, p1.slice());
    t.parties.p1 = p1.slice(0, 4); t.parties.p2 = p2.slice(0, 4);
    try { br.saveState({ immediate: true }); } catch (e) {}
    return p1.length === 4 && p2.length === 4;
  }
  function validateParties() {
    var t = T(); var p1 = t.parties.p1, p2 = t.parties.p2;
    if (p1.length !== 4) return '1파티 4인을 모두 편성해 주세요.';
    if (p2.length !== 4) return '2파티 4인을 모두 편성해 주세요.';
    for (var i = 0; i < p1.length; i++) if (p2.indexOf(p1[i]) >= 0) return '같은 캐릭터를 두 파티에 중복 편성할 수 없어요.';
    var all = p1.concat(p2), seen = {};
    for (var j = 0; j < all.length; j++) { if (seen[all[j]]) return '중복된 카드가 있어요.'; seen[all[j]] = 1; }
    return '';
  }
  function setPartyCard(partyKey, slot, cardId) {
    var br = BR(); var st = br.state; var t = T(st);
    var other = partyKey === 'p1' ? 'p2' : 'p1';
    var arr = t.parties[partyKey].slice();
    if (cardId) {
      if (t.parties[other].indexOf(cardId) >= 0) {
        if (br.toast) br.toast('그 카드는 이미 ' + (other === 'p1' ? '1파티' : '2파티') + '에 편성 중이에요 — 같은 캐릭터는 두 파티에 넣을 수 없어요.', 'warn');
        return false;
      }
      var at = arr.indexOf(cardId);
      if (at >= 0) arr.splice(at, 1);
      else { if (slot < arr.length) arr[slot] = cardId; else arr.push(cardId); }
    } else if (slot < arr.length) arr.splice(slot, 1);
    arr = arr.filter(function (x, i, a) { return typeof x === 'string' && x && a.indexOf(x) === i; }).slice(0, 4);
    t.parties[partyKey] = arr;
    try { br.saveState({ immediate: true }); } catch (e) {}
    return true;
  }

  /* ── 전투 구성 ───────────────────────────────────────────────────────── */
  function bossCardFor(tpl) {
    var pool = [];
    try { pool = (global.GachaEngine ? GachaEngine.POOL : []).filter(function (c) { return c && !c.deleted && /^SSS\+?$/.test(c.grade); }); } catch (e) { pool = []; }
    if (!pool.length) pool = (global.GachaEngine ? GachaEngine.POOL : []).filter(function (c) { return c && !c.deleted; });
    var nc = NC(); var same = [];
    if (nc && nc.elementOf) { try { same = pool.filter(function (c) { return nc.elementOf(c).key === tpl.elem; }); } catch (e) { same = []; } }
    var arr = same.length ? same : pool;
    return arr[hash(tpl.id) % arr.length] || { id: 'trial_boss', name: tpl.name, grade: 'SSS+', img: '' };
  }
  function buildCfg(tpl, diffIdx, partyIds, halfNo) {
    var br = BR(); var st = br.state; var diff = DIFFS[diffIdx] || DIFFS[0];
    br.setPartyOverride && br.setPartyOverride(partyIds);
    var allies = partyIds.map(function (id) {
      var c = cardById(id); if (!c) return null;
      var own = (st.owned || {})[id] || 1, enh = br.enhLevel ? br.enhLevel(id) : 0;
      var stats = br.stats(c, own, 1, enh, c);
      return { id: id, card: c, owned: own, enh: enh, position: roleOf(c), stats: stats };
    }).filter(Boolean);
    br.clearPartyOverride && br.clearPartyOverride();
    var bc = bossCardFor(tpl);
    var foes = [{
      card: bc, name: tpl.name, grade: 'SSS+',
      hpMul: 8.4 * diff.hpMul, atkMul: 0.92 * diff.atkMul, defMul: diff.defMul,
      boss: true, spGain: 15, skillCd: 2,
      weaknesses: tpl.weaknesses.slice(), toughness: 96,
      gimmick: tpl.gimmick, shieldPct: tpl.gimmick === 'summon' ? 28 : 0
    }];
    if (tpl.gimmick === 'summon') {
      for (var i = 0; i < (tpl.summon || 2); i++) {
        foes.push({
          card: bc, name: '용암 파편 ' + (i + 1), grade: 'SS',
          hpMul: 2.3 * diff.hpMul, atkMul: 0.52 * diff.atkMul, defMul: 0.9 * diff.defMul,
          boss: false, spGain: 10, skillCd: 3
        });
      }
    }
    var gst = { gauge: GAUGE_MAX, breaks: 0, chargeWarn: 0, chargeFired: 0, summonBroken: false, enraged: false, gaugeZero: false };
    var cfg = {
      label: ico('hourglass') + ' 성운의 시련 · ' + tpl.short + ' (' + (halfNo === 1 ? '전반' : '후반') + '전)',
      icon: ico('hourglass'),
      phases: [{ foes: foes }],
      foeMul: 0.95 + diffIdx * 0.02,
      skillMul: 1.0 + diffIdx * 0.05,
      rewardText: ico('hourglass') + ' ' + (halfNo === 1 ? '전반' : '후반') + '전 · 최대 ' + LIMIT + '라운드',
      allies: allies, battleBonus: null, hideAgain: true,
      beforeStart: function () { return true; },
      stripHtml: function (S) {
        var boss = S.enemies[0];
        var weakHtml = '';
        try { var nc = NC(); if (nc && nc.elementBadgeKey) weakHtml = tpl.weaknesses.map(function (k) { return nc.elementBadgeKey(k, 'xs'); }).join(''); } catch (e) {}
        var pips = '';
        for (var i = 1; i <= GAUGE_MAX; i++) pips += '<i class="' + (i <= gst.gauge ? 'on' : '') + '"></i>';
        var stTxt = '';
        if (tpl.gimmick === 'charge') stTxt = gst.chargeWarn ? '<b class="tr-warn">' + ico('bolt') + ' 빙결 충전 경고 — 약점 격파로 차단!</b>' : '<span class="tr-gm">' + ico('snow') + ' ' + esc(tpl.gimmickName) + ' — 3라운드마다 충전</span>';
        else if (tpl.gimmick === 'summon') stTxt = gst.summonBroken ? '<b class="tr-ok">' + ico('check') + ' 보호막 해제 — 받는 피해 정상</b>' : '<span class="tr-gm">' + ico('shield') + ' ' + esc(tpl.gimmickName) + ' — 소환물을 모두 제거하면 보호막 해제</span>';
        else stTxt = '<span class="tr-gm">' + ico('impact') + ' ' + esc(tpl.gimmickName) + ' — 약점 격파 시 게이지 후퇴 + 받는 피해 ↑</span>';
        return '<span class="tr-strip-boss" style="--bc:' + tpl.color + '">' + ico('crown') + ' ' + esc(tpl.short) + '</span>' +
          '<span class="tr-strip-weak">' + ico('bolt') + ' 약점 ' + weakHtml + '</span>' +
          '<span class="tr-strip-gauge"><em>행동 게이지</em><span class="tr-pips">' + pips + '</span><b>' + gst.gauge + '/' + GAUGE_MAX + '</b></span>' +
          '<span class="tr-strip-break">격파 <b>' + gst.breaks + '</b></span>' + stTxt +
          '<span class="tr-strip-round">라운드 <b>' + S.round + '</b> / ' + LIMIT + '</span>';
      },
      onBreak: function (S, target, attacker) {
        if (!target || !target.boss) return;
        gst.breaks += 1;
        if (tpl.gimmick === 'break') { gst.gauge = Math.min(GAUGE_MAX, gst.gauge + 3); target.vuln = { p: Math.max(35, target.vuln ? target.vuln.p : 0), t: 2 }; }
        else { gst.gauge = Math.min(GAUGE_MAX, gst.gauge + 2); target.vuln = { p: Math.max(25, target.vuln ? target.vuln.p : 0), t: 2 }; }
        if (gst.chargeWarn) { gst.chargeWarn = 0; gst.chargeFired = 0; if (target) target.forceSkill = false; gst.chargeCanceled = (gst.chargeCanceled || 0) + 1; try { BR().toast('빙결 충전 차단 성공! (+600점)', 'gold'); } catch (e) {} }
      },
      onAfterAllyAction: function (S, ally, kind) {
        if (tpl.gimmick === 'summon' && !gst.summonBroken) {
          var boss = S.enemies.filter(function (f) { return f.boss; })[0];
          var others = S.enemies.filter(function (f) { return !f.boss && f.alive; });
          if (boss && boss.alive && !others.length && (boss.shield || 0) > 0) {
            boss.shield = 0; boss.shieldT = 0; gst.summonBroken = true;
            try { S.log.push({ kind: 'crit', text: ico('impact') + ' 소환물 전멸 — <b>' + esc(boss.name) + '</b> 보호막 해제!' }); } catch (e) {}
          }
        }
      },
      onBeforeFoeTurn: function (S, f, i) {
        if (f && f.forceSkill && gst.chargeWarn) { gst.chargeFired = 1; gst.chargeWarn = 0; }
      },
      onRoundEnd: function (S) {
        /* 행동 게이지 : 라운드마다 -1 · 0이 되면 격노 */
        gst.gauge = Math.max(0, gst.gauge - 1);
        if (gst.gauge <= 0 && !gst.gaugeZero) {
          gst.gaugeZero = true; gst.enraged = true;
          S.enemies.forEach(function (f) { if (f.alive && f.boss) f.atkUp = { p: Math.max(30, f.atkUp ? f.atkUp.p : 0), t: 99 }; });
          try { S.log.push({ kind: 'warn', text: ico('warn') + ' 행동 게이지 소진 — 보스가 격노합니다! (공격 +30%)' }); } catch (e) {}
        }
        if (tpl.gimmick === 'charge' && S.round % tpl.chargeEvery === 0 && !gst.chargeWarn && S.enemies[0] && S.enemies[0].alive) {
          gst.chargeWarn = S.round;
          var boss = S.enemies[0];
          if (boss) boss.forceSkill = true;
          try { S.log.push({ kind: 'skill', text: ico('bolt') + ' <b>' + esc(boss ? boss.name : '보스') + '</b> 「빙결 충전」 경고! 약점 격파로 차단하세요!' }); } catch (e) {}
        }
        /* 라운드 제한 초과 → 실패 */
        if (S.round > LIMIT && !S.over) { try { GachaTeamBattle.forceLose(); } catch (e) {} }
      },
      onWin: function (S) { return handleWin(S, gst, tpl, diffIdx, partyIds, halfNo); },
      onLose: function (S) { return handleLose(S, gst, tpl, halfNo); },
      onBack: function () { endBattle(); }
    };
    return { cfg: cfg, gst: gst };
  }

  /* ── 점수 ────────────────────────────────────────────────────────────── */
  function computeHalfScore(S, gst, diffIdx) {
    var round = S.round || 1;
    var remaining = Math.max(0, LIMIT - round);
    var breaks = gst.breaks || 0;
    var aliveN = S.allies.filter(function (a) { return a.alive; }).length;
    var allN = S.allies.length || 1;
    var noDeath = aliveN === allN ? 1 : 0;
    var gauge = Math.max(0, Math.min(GAUGE_MAX, gst.gauge));
    var avgHp = S.allies.reduce(function (s, a) { return s + Math.max(0, a.hp) / Math.max(1, a.maxHp); }, 0) / allN;
    var chargeBonus = (gst.chargeCanceled || 0) * 600;
    var raw = 6000 + remaining * 180 + breaks * 450 + (noDeath ? 1800 : aliveN * 150) + gauge * 220 + Math.round(avgHp * 1200) + chargeBonus;
    var mul = (DIFFS[diffIdx] || DIFFS[0]).scoreMul;
    var total = Math.round(raw * mul);
    return {
      raw: raw, total: total, mul: mul, round: round, remaining: remaining, breaks: breaks, noDeath: !!noDeath, gauge: gauge,
      avgHp: Math.round(avgHp * 100), chargeCanceled: gst.chargeCanceled || 0,
      breakdown: [
        { label: '클리어', v: 6000 },
        { label: '남은 턴 ' + remaining, v: remaining * 180 },
        { label: '약점 격파 ' + breaks, v: breaks * 450 },
        { label: noDeath ? '무사망' : '생존 ' + aliveN + '/' + allN, v: noDeath ? 1800 : aliveN * 150 },
        { label: '행동 게이지 ' + gauge, v: gauge * 220 },
        { label: '남은 HP ' + Math.round(avgHp * 100) + '%', v: Math.round(avgHp * 1200) },
        { label: '난이도 보정 ×' + mul, v: total - raw }
      ]
    };
  }

  /* ── 진행 상태 / 결과 ────────────────────────────────────────────────── */
  var BRIDGE = null, root = null, mounted = false, battleOn = false;
  var UI = { tab: 'lobby', diff: 0, pick: null, result: null, rankList: null, rankLoading: null, rankErr: '', rankFresh: false, lastHalf1: null, msg: '' };

  function grantRewards(total) {
    var br = BR(); var st = br.state; var t = T(st);
    var gained = [];
    REWARD_TIERS.forEach(function (tw) {
      var key = seasonId() + ':' + tw.id;
      if (total >= tw.min && !t.claimed[key]) {
        t.claimed[key] = Date.now();
        if (tw.rw.credits) st.credits = Math.max(0, Math.floor((Number(st.credits) || 0) + tw.rw.credits));
        if (tw.rw.gems) st.gems = Math.max(0, (Number(st.gems) || 0) + tw.rw.gems);
        if (tw.rw.shards) { try { global.NebulaRelics.R(st).shards += tw.rw.shards; } catch (e) { st.relics = st.relics || {}; st.relics.shards = (st.relics.shards || 0) + tw.rw.shards; } }
        if (tw.rw.items) Object.keys(tw.rw.items).forEach(function (k) { if (br.addItem) br.addItem(k, tw.rw.items[k]); });
        gained.push({ rank: tw.rank, text: rewardPlain(tw.rw) });
      }
    });
    return gained;
  }
  function publishRank(rec) {
    var fb = FB(); var br = BR(); var me = br && br.me ? br.me() : null; if (!fb || !me) return Promise.resolve(false);
    return fb.put('/trialRank/' + encodeURIComponent(seasonId()) + '/' + encodeURIComponent(me.id), rec).then(function () { return true; }, function () { return false; });
  }
  function handleWin(S, gst, tpl, diffIdx, partyIds, halfNo) {
    var br = BR(); var st = br.state; var t = T(st);
    var hs = computeHalfScore(S, gst, diffIdx);
    var lines = [ico('trophy') + ' <b>' + tpl.short + '</b> ' + (halfNo === 1 ? '전반전' : '후반전') + ' 점수 <b>' + fmt(hs.total) + '점</b>'];
    if (halfNo === 1) {
      /* 전반 완료 — 후반전을 위해 저장 */
      t.pending = { season: seasonId(), diff: diffIdx, p1: t.parties.p1.slice(), p2: t.parties.p2.slice(), half1: hs, tpl1: tpl.id };
      try { br.saveState({ immediate: true }); } catch (e) {}
      return {
        title: ico('hourglass') + ' 전반전 클리어!', lines: lines,
        epilogue: '전반 점수 <b>' + fmt(hs.total) + '점</b> — 이제 <b>2파티</b>로 후반전에 나섭니다. (8인 중복 편성 불가)',
        nextLabel: ico('sword') + ' 후반전 시작 →',
        onNext: function () { startHalf(2); },
        onBack: function () { endBattle(); render(); }
      };
    }
    /* 후반 완료 → 총점 · 랭크 · 보상 · 랭킹 등록 */
    var pend = t.pending && t.pending.season === seasonId() ? t.pending : null;
    var h1 = pend ? pend.half1 : { total: 0, breakdown: [] };
    var total = h1.total + hs.total;
    var rk = rankOf(total);
    var gained = grantRewards(total);
    t.stats.clears = (t.stats.clears || 0) + 1;
    var prevBest = t.best && t.best.season === seasonId() ? t.best : null;
    var isNewBest = !prevBest || total > (prevBest.score || 0);
    var verdict = validateParties();
    var all = (pend ? pend.p1 : []).concat(pend ? pend.p2 : []);
    if (isNewBest) {
      var me = (br && br.me && br.me()) || null;
      var myId = (me && me.id) || (global.GachaDebug && GachaDebug.me && GachaDebug.me() ? GachaDebug.me().id : '') || '';
      var rec = {
        uid: myId, nick: (br.nick ? br.nick() : (me && me.nick)) || myId, score: total, rank: rk.key, diff: DIFFS[diffIdx].key,
        half1: h1.total, half2: hs.total, tpl1: (pend ? pend.tpl1 : tpl.id),
        parties: [(pend ? pend.p1 : []).map(function (id) { return (cardById(id) || {}).name || id; }), (pend ? pend.p2 : []).map(function (id) { return (cardById(id) || {}).name || id; })],
        at: Date.now(), season: seasonId()
      };
      t.best = { season: seasonId(), score: total, rank: rk.key, diff: DIFFS[diffIdx].key, half1: h1.total, half2: hs.total, at: Date.now(), date: kstWeekKey() };
      publishRank(rec);
    }
    t.pending = null;
    try { br.saveState({ immediate: true }); } catch (e) {}
    UI.result = { half1: h1, half2: hs, total: total, rank: rk, gained: gained, isNewBest: isNewBest, best: t.best, tpl1: pend ? pend.tpl1 : null, tpl2: tpl.id, diff: diffIdx };
    UI.tab = 'result';
    try { br.logActivity('trial', '⏳ 성운의 시련 ' + DIFFS[diffIdx].label + ' 완료 — ' + fmt(total) + '점 (' + rk.key + ')', { total: total, rank: rk.key, diff: DIFFS[diffIdx].key }); } catch (e) {}
    lines.push(ico('sparkle') + ' 총점 <b>' + fmt(total) + '점</b> · 랭크 <b>' + rk.key + '</b>');
    if (gained.length) lines.push(ico('gift') + ' 첫 클리어 보상 — ' + gained.map(function (g) { return g.rank + ' ' + g.text; }).join(' / '));
    if (isNewBest) lines.push(ico('trophy') + ' <b>시즌 최고 기록 갱신!</b> 랭킹보드에 등록됩니다.');
    return {
      title: ico('crown') + ' 시련 클리어! ' + rk.key, lines: lines,
      epilogue: '전반 ' + fmt(h1.total) + ' + 후반 ' + fmt(hs.total) + ' = <b>' + fmt(total) + '점</b>',
      nextLabel: ico('trophy') + ' 결과 · 순위표 보기',
      onNext: function () { endBattle(); render(); },
      onBack: function () { endBattle(); render(); }
    };
  }
  function handleLose(S, gst, tpl, halfNo) {
    var br = BR(); var st = br.state; var t = T(st);
    if (halfNo === 1) t.pending = null;
    try { br.saveState({ immediate: true }); } catch (e) {}
    return { loseText: ico('skull') + ' ' + (halfNo === 1 ? '전반전' : '후반전') + '에서 쓰러졌어요… (라운드 ' + (S.round || 1) + ' / ' + LIMIT + ') 최고 기록은 그대로 유지됩니다. 다시 도전해 보세요!', lines: [] };
  }
  function endBattle() {
    battleOn = false;
    try { if (global.GachaTeamBattle) GachaTeamBattle.teardown(); } catch (e) {}
    var br = BR(); if (br && br.clearPartyOverride) br.clearPartyOverride();
    try { if (br && br.saveState) br.saveState({ immediate: true }); } catch (e) {}
    render(); refreshHome();
  }

  var CUR_RUN = null;
  function startHalf(halfNo) {
    var br = BR(); var st = br.state; var t = T(st);
    var sid = seasonId();
    var diffIdx, partyIds, tpl;
    if (halfNo === 1) {
      var err = validateParties();
      if (err) { if (br.toast) br.toast(err, 'warn'); return false; }
      diffIdx = UI.diff; partyIds = t.parties.p1.slice();
      tpl = bossesForSeason()[0];
      t.stats.runs = (t.stats.runs || 0) + 1;
      try { br.saveState({ immediate: true }); } catch (e) {}
    } else {
      var pend = t.pending && t.pending.season === sid ? t.pending : null;
      if (!pend) { if (br.toast) br.toast('전반전 기록이 없어요 — 처음부터 다시 도전해 주세요.', 'warn'); return false; }
      diffIdx = pend.diff; partyIds = pend.p2.slice();
      var b2 = bossesForSeason();
      tpl = pend.tpl1 === b2[1].id ? b2[1] : (pend.tpl1 === b2[0].id ? b2[0] : b2[1]);
      /* 두 번째 보스는 전반 보스의 다음 로테이션 */
      tpl = bossesForSeason()[1];
      if (pend.tpl1 === tpl.id) tpl = bossesForSeason()[0];
    }
    if (!root || !global.GachaTeamBattle) { if (br.toast) br.toast('배틀 모듈을 불러오지 못했어요.', 'warn'); return false; }
    var built = buildCfg(tpl, diffIdx, partyIds, halfNo);
    CUR_RUN = { half: halfNo, tpl: tpl, diff: diffIdx, gst: built.gst, party: partyIds };
    battleOn = true;
    try { GachaTeamBattle.mount(root, br); } catch (e) { battleOn = false; render(); return false; }
    var ok = GachaTeamBattle.startCustom(built.cfg);
    if (!ok) { battleOn = false; try { GachaTeamBattle.teardown(); } catch (e) {} render(); return false; }
    try { if (GachaTeamBattle.setAuto) GachaTeamBattle.setAuto(true); } catch (e) {}
    return true;
  }

  /* ── 랭킹 ────────────────────────────────────────────────────────────── */
  function loadRank(force) {
    if (UI.rankList && !force && UI.rankFresh) return Promise.resolve(UI.rankList);
    if (UI.rankLoading && !force) return UI.rankLoading;
    var fb = FB(); if (!fb) { UI.rankList = {}; return Promise.resolve({}); }
    UI.rankLoading = Promise.resolve().then(function () { return fb.get('/trialRank/' + encodeURIComponent(seasonId())); }).then(function (raw) {
      UI.rankList = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
      UI.rankLoading = null; UI.rankFresh = true; UI.rankErr = '';
      return UI.rankList;
    }, function () { UI.rankLoading = null; UI.rankErr = '순위표를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.'; return UI.rankList || {}; });
    return UI.rankLoading;
  }
  function rankRows() {
    var map = UI.rankList || {};
    var rows = Object.keys(map).map(function (uid) { var r = map[uid] || {}; return { uid: uid, nick: r.nick || uid, score: Number(r.score) || 0, rank: r.rank || rankOf(Number(r.score) || 0).key, diff: r.diff || 'I', half1: Number(r.half1) || 0, half2: Number(r.half2) || 0, parties: r.parties || [[], []], at: Number(r.at) || 0 }; });
    rows.sort(function (a, b) { return (b.score - a.score) || ((a.at || 0) - (b.at || 0)); });
    return rows;
  }

  /* ── 렌더 ────────────────────────────────────────────────────────────── */
  var BRIDGE = null;
  function q(sel) { return root ? root.querySelector(sel) : null; }
  function qa(sel) { return root ? Array.prototype.slice.call(root.querySelectorAll(sel)) : []; }
  function ico(name) { return (typeof global.ico === 'function') ? global.ico(name) : ''; }

  /* ── 🖼️ v210 — 카드 썸네일 · 등급/역할/속성 칩 헬퍼 ─────────────────── */
  var _byName = null;
  function cardByName(name) {
    if (!name) return null;
    try {
      if (!_byName) {
        _byName = {};
        ((global.GachaEngine && GachaEngine.POOL) || []).forEach(function (c) { if (c && c.name && !_byName[c.name]) _byName[c.name] = c; });
      }
      return _byName[name] || null;
    } catch (e) { return null; }
  }
  function gradeInfoOf(card) {
    var g = card && card.grade;
    var meta = null;
    try { var br = BR(); meta = (br && br.META && br.META[g]) || null; } catch (e) { meta = null; }
    var label = (typeof global.gradeLabel === 'function') ? global.gradeLabel(g) : g;
    return { label: label || '', color: (meta && meta.color) || '#aab6da' };
  }
  function roleInfoOf(card) {
    try {
      if (global.GachaParty && GachaParty.meta) { var m = GachaParty.meta(roleOf(card)); return { name: m.name || roleName(card), color: m.color || '#8fd4ff' }; }
    } catch (e) {}
    return { name: roleName(card), color: '#8fd4ff' };
  }
  function artUrlOf(card) {
    if (!card || card.mediaType === 'video') return '';
    if (card.img) return card.img;
    return 'assets/cards/' + card.id + '.jpg';
  }
  /** 실제 카드 이미지 썸네일(object-cover) + 이미지 로드 실패·동영상 카드용 등급 이니셜 폴백 */
  function cardThumbHtml(card, extraCls) {
    var gi = gradeInfoOf(card);
    var src = artUrlOf(card);
    var fb = String(gi.label || '?').replace(/[^A-Za-z0-9+]/g, '') || '?';
    if (fb.length > 3) fb = fb.slice(0, 2) + '+';   /* ASTRA → AS+ · CELESTIA → CE+ (작은 썸네일에서도 한 줄) */
    return '<span class="tr-thumb' + (extraCls ? ' ' + extraCls : '') + '" style="--gc:' + gi.color + '">' +
      '<b class="tr-thumb-fb">' + esc(fb) + '</b>' +
      (src ? '<img class="tr-thumb-img" src="' + esc(src) + '" alt="" loading="lazy" decoding="async" draggable="false" />' : '') +
      '<em class="tr-thumb-grade">' + esc(gi.label) + '</em>' +
    '</span>';
  }
  function bindThumbErrors() {
    if (!root || root.__trThumbErr) return;
    root.__trThumbErr = true;
    root.addEventListener('error', function (ev) {
      var t = ev.target;
      if (t && t.classList && t.classList.contains('tr-thumb-img')) {
        var host = t.parentNode;
        try { t.style.display = 'none'; } catch (e) {}
        if (host && host.classList) host.classList.add('is-noart');
      }
    }, true);
  }

  function render() {
    if (!root) return;
    var br = BR(); if (!br) return;
    if (battleOn) return;
    var t = T(br.state);
    ensureDefaultParties();
    /* 🧹 v210 — 모달 제목과 겹치던 중복 「성운의 시련」 제목 제거: 시즌 부제 + 탭만 */
    var head = '<div class="tr-head">' +
      '<div class="tr-season"><span class="tr-season-lb">' + ico('hourglass') + ' 시즌 <b>' + esc(seasonId()) + '</b> · 매주 월요일 KST 로테이션</span></div>' +
      '<div class="tr-tabs" role="tablist">' +
        [['lobby', 'sword', '도전 · 편성'], ['rank', 'trophy', '순위표'], ['reward', 'gift', '보상']].map(function (tb) {
          var on = (UI.tab === tb[0]) || (tb[0] === 'lobby' && (UI.tab === 'result' || UI.tab === 'play'));
          return '<button class="tr-tab' + (on ? ' is-on' : '') + '" type="button" role="tab" aria-selected="' + (on ? 'true' : 'false') + '" data-trtab="' + tb[0] + '">' + ico(tb[1]) + ' ' + tb[2] + '</button>';
        }).join('') +
      '</div></div>';
    var body = '';
    if (UI.tab === 'rank') body = renderRank();
    else if (UI.tab === 'reward') body = renderRewardTab();
    else if (UI.tab === 'result' && UI.result) body = renderResult();
    else body = renderLobby();
    root.innerHTML = '<div class="tr-wrap">' + head + '<div class="tr-body">' + body + '</div></div>';
    bindThumbErrors();
    bind();
  }
  function ensureDefaultParties() { try { defaultParties(); } catch (e) {} }

  function slotHtml(key, i, id) {
    var c = id ? cardById(id) : null;
    if (!c) {
      return '<button class="tr-slot is-empty" type="button" data-trslot="' + key + ':' + i + '">' +
        '<span class="ts-no">' + (i + 1) + '</span>' +
        '<span class="tr-slot-add" aria-hidden="true">＋</span>' +
        '<b class="tr-slot-name">카드 선택</b>' +
      '</button>';
    }
    var ri = roleInfoOf(c);
    var el = elemOf(c);
    return '<button class="tr-slot is-filled" type="button" data-trslot="' + key + ':' + i + '" title="' + esc(c.name) + ' — 눌러서 다른 카드로 교체">' +
      '<span class="ts-no">' + (i + 1) + '</span>' +
      cardThumbHtml(c, 'tr-slot-thumb') +
      '<span class="tr-slot-info">' +
        '<b class="tr-slot-name">' + esc(c.name) + '</b>' +
        '<span class="tr-slot-chips">' +
          '<em class="tr-chip role" style="--pc:' + ri.color + '">' + esc(ri.name) + '</em>' +
          (el ? '<em class="tr-chip elem" style="--ec:' + (el.color || '#9fb0dc') + '">' + esc(el.name) + '</em>' : '') +
        '</span>' +
      '</span>' +
      '<span class="tr-slot-replace">' + ico('rerun') + ' 교체</span>' +
    '</button>';
  }

  function partyEditorHtml(key, t) {
    var label = key === 'p1' ? '1파티 · 전반전' : '2파티 · 후반전';
    var arr = t.parties[key].slice();
    var slots = '';
    for (var i = 0; i < 4; i++) slots += slotHtml(key, i, arr[i]);
    return '<section class="tr-party ' + key + '">' +
      '<div class="tr-party-head"><b>' + ico('users') + ' ' + label + '</b><span class="tr-party-count' + (arr.length === 4 ? ' is-full' : '') + '">' + arr.length + ' / 4</span></div>' +
      '<div class="tr-slots">' + slots + '</div>' +
      (UI.pick === key ? pickerHtml(key, t) : '') +
    '</section>';
  }
  function pickerHtml(key, t) {
    var br = BR(); var st = br.state;
    var other = key === 'p1' ? 'p2' : 'p1';
    var all = [];
    try { all = (global.GachaParty && GachaParty.ownedList) ? GachaParty.ownedList(br) : []; } catch (e) { all = []; }
    var cur = t.parties[key];
    var grid = all.map(function (x) {
      var inOther = t.parties[other].indexOf(x.id) >= 0;
      var picked = cur.indexOf(x.id) >= 0;
      var el = elemOf(x.card);
      var ri = roleInfoOf(x.card);
      return '<button class="tr-cpick' + (picked ? ' is-picked' : '') + (inOther ? ' is-other' : '') + '" type="button" data-trcard="' + key + ':' + esc(x.id) + '">' +
        cardThumbHtml(x.card, 'tr-cpick-thumb') +
        '<span class="tr-cpick-info">' +
          '<b>' + esc(x.card.name) + '</b>' +
          '<span class="tr-cpick-chips"><em class="tr-chip role" style="--pc:' + ri.color + '">' + esc(ri.name) + '</em>' +
          (el ? '<em class="tr-chip elem" style="--ec:' + (el.color || '#9fb0dc') + '">' + esc(el.name) + '</em>' : '') + '</span>' +
          (picked ? '<em class="pc-picked">' + ico('check') + ' 편성됨</em>' : '') +
          (inOther ? '<em class="pc-other">' + (other === 'p1' ? '1파티' : '2파티') + ' 편성 중</em>' : '') +
        '</span>' +
      '</button>';
    }).join('');
    return '<div class="tr-picker"><div class="tr-pick-head"><b>카드 선택 — ' + (key === 'p1' ? '1파티' : '2파티') + '</b><button class="ghost-btn sm" type="button" id="trPickClose">닫기</button></div><div class="tr-cpicks">' + (grid || '<p class="empty-note">보유한 카드가 없어요.</p>') + '</div></div>';
  }
  function renderLobby() {
    var br = BR(); var t = T(br.state);
    var bs = bossesForSeason();
    var best = bestOfSeason();
    var pend = t.pending && t.pending.season === seasonId() ? t.pending : null;
    var bossHtml = bs.map(function (b, i) {
      var weak = '';
      try { var nc = NC(); if (nc && nc.elementBadgeKey) weak = b.weaknesses.map(function (k) { return nc.elementBadgeKey(k, 'sm'); }).join(''); } catch (e) {}
      var elemName = '';
      try { var nc2 = NC(); elemName = (nc2 && nc2.ELEMENTS && nc2.ELEMENTS[b.elem] && nc2.ELEMENTS[b.elem].name) || ''; } catch (e) {}
      return '<div class="tr-boss ' + (i === 0 ? 'half1' : 'half2') + '" style="--bc:' + (i === 0 ? '#7ddcff' : '#ff8a5c') + '">' +
        '<div class="trb-top"><span class="trb-half">' + (i === 0 ? '전반전 · 1파티' : '후반전 · 2파티') + '</span>' + (elemName ? '<em class="trb-attr">' + esc(elemName) + ' 보스</em>' : '') + '</div>' +
        '<h4>' + ico('crown') + ' <span>' + esc(b.name) + '</span></h4>' +
        '<div class="trb-weak"><span class="trb-weak-lb">' + ico('bolt') + ' 약점 속성</span><span class="trb-weak-list">' + weak + '</span></div>' +
        '<p class="trb-gm"><b>' + ico('warn') + ' 기믹 · ' + esc(b.gimmickName) + '</b><i>' + esc(b.gimmickDesc) + '</i></p>' +
        '<p class="trb-tip">' + ico('bulb') + ' ' + esc(b.tip) + '</p>' +
      '</div>';
    }).join('');
    var diffBtns = DIFFS.map(function (d, i) {
      return '<button class="tr-diff' + (UI.diff === i ? ' is-on' : '') + '" type="button" data-trdiff="' + i + '" aria-pressed="' + (UI.diff === i ? 'true' : 'false') + '">' +
        '<b class="trd-key">' + d.key + '</b>' +
        '<span class="trd-lab">' + d.label + '</span>' +
        '<i class="trd-mul">점수 ×' + d.scoreMul + ' · 적 HP ×' + d.hpMul + '</i>' +
      '</button>';
    }).join('');
    var errTxt = validateParties();
    var canGo = !errTxt;
    return '<div class="tr-lobby">' +
      (pend ? '<div class="tr-pending">' + ico('hourglass') + ' <b>' + DIFFS[pend.diff].label + ' 전반전 완료 (' + fmt(pend.half1.total) + '점)</b> — 후반전이 남아 있어요! <button class="solid-btn sm" type="button" id="trResume">' + ico('sword') + ' 후반전 이어서 도전</button></div>' : '') +
      '<div class="tr-bosses">' + bossHtml + '</div>' +
      '<div class="tr-rulebar">' + ico('bulb') + ' <b>전반 점수 + 후반 점수 = 총점</b> · 남은 턴 · 약점 격파 · 무사망 · 남은 행동 게이지 · 남은 HP 로 고득점! (반별 ' + LIMIT + '라운드 제한) · 같은 캐릭터 중복 편성 불가 · <b>랭크 ' + RANK_TIERS.map(function (r) { return r.key; }).join(' / ') + '</b></div>' +
      '<div class="tr-diffs"><span class="tr-lb">' + ico('fire') + ' 난이도</span><div class="tr-diffgrid">' + diffBtns + '</div></div>' +
      '<div class="tr-parties">' + partyEditorHtml('p1', t) + partyEditorHtml('p2', t) + '</div>' +
      '<div class="tr-lobby-acts">' +
        '<button class="ghost-btn sm" type="button" id="trAuto">' + ico('sparkle') + ' 추천 자동 편성</button>' +
        '<span class="tr-best">' + ico('trophy') + ' 시즌 최고 <b>' + (best ? fmt(best.score) + '점 · ' + best.rank : '—') + '</b>' + (best ? ' <small>' + (best.diff ? '난이도 ' + best.diff : '') + '</small>' : '') + '</span>' +
        '<button class="solid-btn tr-start" type="button" id="trStart"' + (canGo ? '' : ' disabled') + '>' + ico('hourglass') + ' 성운의 시련 도전 시작</button>' +
      '</div>' +
      (canGo ? '<p class="tr-oknote">' + ico('check') + ' 두 파티 8인이 서로 겹치지 않게 편성됐어요 — 전반전 1파티 → 후반전 2파티 순서로 싸웁니다.</p>'
             : '<p class="tr-err">' + ico('warn') + ' ' + esc(errTxt) + '</p>') +
    '</div>';
  }
  function renderResult() {
    var r = UI.result; if (!r) return '<p class="empty-note">결과가 없어요.</p>';
    var bs = bossesForSeason();
    function halfHtml(title, h, tplId) {
      var tpl = null; bs.forEach(function (b) { if (b.id === tplId) tpl = b; });
      var bd = (h.breakdown || []).map(function (b) { return '<li><i>' + esc(b.label) + '</i><b>' + (b.v > 0 ? '+' : '') + fmt(b.v) + '</b></li>'; }).join('');
      return '<section class="tr-halfres"><div class="thr-head"><b>' + title + (tpl ? ' · ' + esc(tpl.short) : '') + '</b><em>' + fmt(h.total) + '점</em></div><ul class="thr-bd">' + bd + '</ul></section>';
    }
    return '<div class="tr-result">' +
      '<div class="tr-res-top">' +
        '<span class="tr-rank-badge" style="--rc:' + r.rank.color + '">' + esc(r.rank.key) + '</span>' +
        '<div class="tr-res-total"><small>' + ico('trophy') + ' 총점</small><b>' + fmt(r.total) + '점</b>' +
          '<span>전반 ' + fmt(r.half1.total) + ' + 후반 ' + fmt(r.half2.total) + ' · ' + DIFFS[r.diff].label + '</span></div>' +
        (r.isNewBest ? '<span class="tr-newbest">' + ico('sparkle') + ' 시즌 최고 기록 갱신!</span>' : '<span class="tr-keepbest">' + ico('trophy') + ' 시즌 최고 ' + fmt((r.best && r.best.score) || r.total) + '점</span>') +
      '</div>' +
      (r.gained && r.gained.length ? '<div class="tr-gained"><b>' + ico('gift') + ' 첫 클리어 보상</b>' + r.gained.map(function (g) { return '<span><em>' + esc(g.rank) + '</em> ' + esc(g.text) + '</span>'; }).join('') + '</div>' : '') +
      '<div class="tr-halfgrid">' + halfHtml('전반전', r.half1, r.tpl1) + halfHtml('후반전', r.half2, r.tpl2) + '</div>' +
      '<div class="tr-res-acts">' +
        '<button class="solid-btn" type="button" id="trResRank">' + ico('trophy') + ' 순위표 보기</button>' +
        '<button class="ghost-btn" type="button" id="trResAgain">' + ico('rerun') + ' 다시 도전</button>' +
        '<button class="ghost-btn" type="button" id="trResLobby">' + ico('users') + ' 로비로</button>' +
      '</div>' +
    '</div>';
  }

  /* ── 🏆 v210 — 순위표: TOP 3 메달 카드 + 등급 배지 + 큰 점수 + 1·2파티 미니 썸네일 ── */
  function rankColorOf(key, score) {
    var t = RANK_TIERS.filter(function (x) { return x.key === key; })[0] || rankOf(score);
    return t.color;
  }
  function miniPartiesHtml(parties, who) {
    var out = '';
    for (var pi = 0; pi < 2; pi++) {
      var arr = (parties && parties[pi]) || [];
      var cells = '';
      for (var i = 0; i < 4; i++) {
        var nm = arr[i] || '';
        var c = nm ? cardByName(nm) : null;
        if (c) cells += cardThumbHtml(c, 'tr-mini-thumb');
        else if (nm) cells += '<span class="tr-mini-thumb is-empty" title="' + esc(nm) + '"><b>' + esc(String(nm).slice(0, 1)) + '</b></span>';
      }
      if (!cells) continue;
      out += '<span class="tr-rk-party ' + (pi === 0 ? 'p1' : 'p2') + '" aria-label="' + (pi === 0 ? '1파티' : '2파티') + '"><em>' + (pi === 0 ? '1파티' : '2파티') + '</em>' + cells + '</span>';
    }
    return out ? '<div class="tr-rk-parties">' + out + '</div>' : '';
  }
  function renderRank() {
    if (!UI.rankList && !UI.rankLoading) { loadRank(false).then(function () { if (mounted && UI.tab === 'rank') render(); }); }
    var rows = rankRows();
    var me = BR().me ? BR().me() : null;
    var friends = []; try { friends = BR().friendIds ? BR().friendIds() : []; } catch (e) { friends = []; }
    var myRow = null;
    if (me) for (var mi = 0; mi < rows.length; mi++) { if (rows[mi].uid === me.id) { myRow = rows[mi]; break; } }
    var best = bestOfSeason();
    var myScore = myRow ? myRow.score : (best ? Number(best.score) || 0 : 0);
    var myRankKey = myRow ? myRow.rank : (best ? best.rank : null);
    var myInfo = '<div class="tr-mybest' + (myRow ? ' has-rec' : '') + '">' +
      '<span class="trmb-lb">' + ico('trophy') + ' 내 최고 기록</span>' +
      (myRow || best
        ? '<span class="tr-rk-badge" style="--rc:' + rankColorOf(myRankKey, myScore) + '">' + esc(myRankKey || rankOf(myScore).key) + '</span>' +
          '<b class="trmb-score">' + fmt(myScore) + '<small>점</small></b>' +
          '<span class="trmb-sub">' + (myRow ? ('난이도 ' + esc(myRow.diff) + ' · 전반 ' + fmt(myRow.half1) + ' + 후반 ' + fmt(myRow.half2)) : ('시즌 최고 · 난이도 ' + esc((best && best.diff) || 'I'))) + '</span>'
        : '<span class="trmb-none">이번 시즌 아직 기록이 없어요</span>') +
      '<button class="solid-btn sm trmb-go" type="button" data-trtab="lobby">' + ico('sword') + ' 도전하러 가기</button>' +
    '</div>';
    function rowMain(r, i, top) {
      var isMe = me && r.uid === me.id;
      var isFriend = friends.indexOf(r.uid) >= 0;
      var rc = rankColorOf(r.rank, r.score);
      var medal = top ? ('<span class="tr-medal m' + (i + 1) + '" aria-hidden="true">' + ico(i === 0 ? 'crown' : (i === 1 ? 'medal' : 'medal')) + '<b>' + (i + 1) + '</b></span>') : '';
      return '<li class="tr-rank' + (top ? ' tr-top tr-top' + (i + 1) : '') + (isMe ? ' is-me' : '') + '">' +
        (top ? medal : '<span class="tr-rk-no">' + (i + 1) + '</span>') +
        '<div class="tr-rk-main">' +
          '<div class="tr-rk-line">' +
            '<b class="tr-rk-nick">' + esc(r.nick) + '</b>' +
            (isMe ? '<em class="tr-rk-tag me">나</em>' : '') + (isFriend ? '<em class="tr-rk-tag fr">친구</em>' : '') +
            '<span class="tr-rk-badge" style="--rc:' + rc + '">' + esc(r.rank) + '</span>' +
            '<span class="tr-rk-diff">난이도 ' + esc(r.diff) + '</span>' +
          '</div>' +
          miniPartiesHtml(r.parties, r.uid) +
        '</div>' +
        '<div class="tr-rk-score"><b>' + fmt(r.score) + '</b><small>전반 ' + fmt(r.half1) + ' + 후반 ' + fmt(r.half2) + '</small></div>' +
      '</li>';
    }
    var listHtml;
    if (!rows.length) {
      listHtml = '<div class="tr-rank-empty">' +
        '<span class="trre-ic" aria-hidden="true">' + ico('trophy') + '</span>' +
        '<b>' + (UI.rankLoading ? '순위표를 불러오는 중…' : '이번 시즌 첫 기록을 남겨 보세요!') + '</b>' +
        (UI.rankLoading ? '' : '<p>전반전 1파티 · 후반전 2파티로 기믹 보스를 잡고 높은 점수를 내면 이곳에 이름이 올라갑니다.</p>' +
        '<button class="solid-btn" type="button" data-trtab="lobby">' + ico('sword') + ' 도전하러 가기</button>') +
      '</div>';
    } else {
      var top3 = rows.slice(0, 3).map(function (r, i) { return rowMain(r, i, true); }).join('');
      var rest = rows.slice(3).map(function (r, i) { return rowMain(r, i + 3, false); }).join('');
      listHtml = '<ol class="tr-ranklist tr-toplist">' + top3 + '</ol>' + (rest ? '<ol class="tr-ranklist tr-restlist">' + rest + '</ol>' : '');
    }
    return '<div class="tr-rankwrap">' +
      '<div class="tr-rank-head"><b>' + ico('trophy') + ' ' + esc(seasonId()) + ' 순위표</b><span>총점 기준 · 최고 기록만 등록 · 1·2파티 미리보기</span>' +
        '<button class="ghost-btn sm" type="button" id="trRankReload">' + ico('refresh') + ' 새로고침</button></div>' +
      myInfo +
      (UI.rankErr ? '<p class="tr-err">' + ico('warn') + ' ' + esc(UI.rankErr) + '</p>' : '') +
      listHtml +
      '<p class="rog-note">' + ico('bulb') + ' 내 기록은 완주(전반+후반) 점수가 이전 최고보다 높을 때만 순위표에 반영됩니다.</p>' +
    '</div>';
  }

  /* ── 🎁 v210 — 보상 탭: 다음 구간 진행 바 + 고대비 보상 티어 카드 ───────── */
  function rewardChipsHtml(rw) {
    var out = [];
    if (rw.credits) out.push({ ic: ico('credit'), nm: '성운 크레딧', q: '+' + fmt(rw.credits), c: '#ffd166' });
    if (rw.gems) out.push({ ic: ico('jade'), nm: '은하옥', q: '+' + fmt(rw.gems), c: '#7ff0b0' });
    if (rw.shards) out.push({ ic: ico('gem'), nm: '유물 파편', q: '+' + fmt(rw.shards), c: '#cbb8ff' });
    if (rw.items) Object.keys(rw.items).forEach(function (k) {
      var nm = k === 'lvup_s' ? '하급 물약' : (k === 'lvup_m' ? '중급 물약' : (k === 'lvup_l' ? '상급 물약' : k));
      out.push({ ic: ico('potion'), nm: nm, q: '+' + fmt(rw.items[k]), c: '#8fd4ff' });
    });
    return out.map(function (x) {
      return '<span class="tr-rwchip" style="--wc:' + x.c + '"><i aria-hidden="true">' + x.ic + '</i><span><em>' + esc(x.nm) + '</em><b>' + esc(x.q) + '</b></span></span>';
    }).join('');
  }
  function renderRewardTab() {
    var t = T();
    var best = bestOfSeason();
    var myScore = best ? (Number(best.score) || 0) : 0;
    /* 다음 목표 구간 — 내 최고 점수보다 높은 첫 구간 */
    var prevMin = 0, nextTier = null;
    REWARD_TIERS.forEach(function (tw) {
      if (myScore >= tw.min) prevMin = tw.min;
      else if (!nextTier) nextTier = tw;
    });
    var pct, progHead, progSub;
    if (nextTier) {
      var span = Math.max(1, nextTier.min - prevMin);
      pct = Math.max(0, Math.min(100, ((myScore - prevMin) / span) * 100));
      var left = Math.max(0, nextTier.min - myScore);
      progHead = '내 최고 <b>' + fmt(myScore) + '점</b> <span>→</span> 다음 보상 <b style="color:' + nextTier.color + '">' + esc(nextTier.rank) + ' · ' + fmt(nextTier.min) + '점</b>';
      progSub = '<b>' + fmt(left) + '점</b> 더 모으면 다음 구간 달성!';
    } else {
      pct = 100;
      progHead = '내 최고 <b>' + fmt(myScore) + '점</b> <span>→</span> <b style="color:#ffd166">모든 보상 구간 달성!</b>';
      progSub = myScore ? '이번 시즌 보상을 모두 받을 수 있어요.' : '첫 클리어로 보상을 받아 보세요.';
    }
    var prog = '<div class="tr-rwprog">' +
      '<div class="tr-rwp-head"><span class="tr-rwp-lb">' + ico('gift') + ' 보상 진행</span><span class="tr-rwp-score">' + progHead + '</span></div>' +
      '<div class="tr-rwp-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.round(pct) + '"><i style="width:' + pct.toFixed(1) + '%"></i><em>' + Math.round(pct) + '%</em></div>' +
      '<p class="tr-rwp-sub">' + ico('sparkle') + ' ' + progSub + ' <small>· 점수 구간은 이번 시즌 1회 한정</small></p>' +
    '</div>';
    var rows = REWARD_TIERS.map(function (tw) {
      var key = seasonId() + ':' + tw.id;
      var got = !!t.claimed[key];
      var reached = myScore >= tw.min;
      var cls = got ? ' is-got' : (reached ? ' is-reach' : ' is-lock');
      var stateTxt = got ? (ico('check') + ' 수령 완료') : (reached ? (ico('sparkle') + ' 달성!') : '미달성');
      var foot;
      if (got) foot = '<span class="tr-rwc-foot done">' + ico('check') + ' 보상이 지급되었어요</span>';
      else if (reached) foot = '<button class="solid-btn sm tr-rwc-claim" type="button" data-trclaim="' + tw.id + '">' + ico('gift') + ' 보상 받기</button>';
      else foot = '<span class="tr-rwc-foot">' + (tw.min - myScore) + '점 더 필요 · 도달 시 자동 지급</span>';
      return '<li class="tr-rwcard' + cls + '" style="--rc:' + tw.color + '">' +
        '<div class="tr-rwc-head">' +
          '<span class="tr-rwc-rank">' + esc(tw.rank) + '</span>' +
          '<b class="tr-rwc-goal">' + fmt(tw.min) + '점 <small>이상</small></b>' +
          '<em class="tr-rwc-state">' + stateTxt + '</em>' +
        '</div>' +
        '<div class="tr-rwc-items">' + rewardChipsHtml(tw.rw) + '</div>' +
        '<div class="tr-rwc-footrow">' + foot + '</div>' +
      '</li>';
    }).join('');
    return '<div class="tr-rewards">' + prog +
      '<ul class="tr-rwcards">' + rows + '</ul>' +
      '<p class="rog-note">' + ico('bulb') + ' 보상은 총점이 구간에 도달하면 결산 화면에서 자동으로 지급됩니다. 난이도를 높이면 점수 보정(×1.0 ~ ×1.75)이 붙어 더 높은 구간에 닿기 쉬워요.</p></div>';
  }
  /** 달성했지만 아직 받지 않은 보상 수령 (보상 탭 [보상 받기] 버튼) */
  function claimTier(tierId) {
    var br = BR(); if (!br) return 0;
    var best = bestOfSeason();
    var total = best ? (Number(best.score) || 0) : 0;
    var tw = REWARD_TIERS.filter(function (x) { return x.id === tierId; })[0];
    if (!tw || total < tw.min) return 0;
    var gained = grantRewards(total);
    try { br.saveState({ immediate: true }); } catch (e) {}
    if (br.toast) { try { br.toast(gained.length ? '보상을 수령했어요 — ' + gained.map(function (g) { return g.rank + ' ' + g.text; }).join(' / ') : '이미 수령한 보상이에요.', gained.length ? 'gold' : 'warn'); } catch (e) {} }
    render();
    return gained.length;
  }

  function bind() {
    var br = BR(); if (!root || !br) return;
    qa('[data-trtab]').forEach(function (b) { b.addEventListener('click', function () { UI.tab = b.getAttribute('data-trtab'); if (window.Sound) window.Sound.ui('tab'); if (UI.tab === 'rank') loadRank(true).then(function () { if (mounted) render(); }); render(); }); });
    qa('[data-trdiff]').forEach(function (b) { b.addEventListener('click', function () { UI.diff = Number(b.getAttribute('data-trdiff')) || 0; render(); }); });
    qa('[data-trslot]').forEach(function (b) { b.addEventListener('click', function () { var p = b.getAttribute('data-trslot').split(':'); UI.pick = p[0]; render(); }); });
    qa('[data-trcard]').forEach(function (b) {
      b.addEventListener('click', function () {
        var p = b.getAttribute('data-trcard').split(':');
        var key = p[0], cid = p[1];
        var t = T(br.state); var other = key === 'p1' ? 'p2' : 'p1';
        if (t.parties[other].indexOf(cid) >= 0) { if (br.toast) br.toast('그 카드는 이미 ' + (other === 'p1' ? '1파티' : '2파티') + ' 편성 중이에요 — 같은 캐릭터는 두 파티에 넣을 수 없어요.', 'warn'); return; }
        var arr = t.parties[key];
        if (arr.indexOf(cid) >= 0) setPartyCard(key, arr.indexOf(cid), null);
        else setPartyCard(key, arr.length >= 4 ? 3 : arr.length, cid);
        render();
      });
    });
    var pc = q('#trPickClose'); if (pc) pc.addEventListener('click', function () { UI.pick = null; render(); });
    qa('[data-trclaim]').forEach(function (b) { b.addEventListener('click', function () { claimTier(b.getAttribute('data-trclaim')); }); });
    var auto = q('#trAuto'); if (auto) auto.addEventListener('click', function () { if (autoParties()) { if (br.toast) br.toast('두 파티를 포지션 균형으로 자동 편성했어요!', 'gold'); } render(); });
    var st = q('#trStart'); if (st) st.addEventListener('click', function () { UI.result = null; UI.tab = 'lobby'; startHalf(1); });
    var res = q('#trResume'); if (res) res.addEventListener('click', function () { startHalf(2); });
    var rr = q('#trRankReload'); if (rr) rr.addEventListener('click', function () { UI.rankFresh = false; loadRank(true).then(function () { if (mounted) render(); }); });
    var r1 = q('#trResRank'); if (r1) r1.addEventListener('click', function () { UI.tab = 'rank'; loadRank(true).then(function () { if (mounted && UI.tab === 'rank') render(); }); render(); });
    var r2 = q('#trResAgain'); if (r2) r2.addEventListener('click', function () { UI.result = null; UI.tab = 'lobby'; render(); });
    var r3 = q('#trResLobby'); if (r3) r3.addEventListener('click', function () { UI.result = null; UI.tab = 'lobby'; render(); });
  }

  /* ── 모달 ────────────────────────────────────────────────────────────── */
  function open(tab) {
    var br = BR(); if (!br) return;
    if (tab) UI.tab = tab;
    UI.pick = null;
    br.openModal('trial', ico('hourglass') + ' 성운의 시련', function (body) {
      var panel = document.createElement('div');
      panel.className = 'v209-panel'; panel.id = 'v209Panel';
      body.appendChild(panel);
      mount(panel, br);
    }, { full: true });
  }
  var BRIDGE2 = null;
  function mount(panel, bridge) {
    BRIDGE = bridge || BR(); root = panel; mounted = true; battleOn = false;
    if (UI.tab === 'rank') loadRank(true).then(function () { if (mounted) render(); });
    render();
  }
  function teardown() {
    if (battleOn) { try { if (global.GachaTeamBattle) GachaTeamBattle.teardown(); } catch (e) {} battleOn = false; }
    try { if (BR() && BR().clearPartyOverride) BR().clearPartyOverride(); } catch (e) {}
    mounted = false; root = null;
  }
  function refreshHome() {
    var dot = document.getElementById('trialDot');
    if (!dot) return;
    var best = bestOfSeason();
    dot.hidden = !!best;   // 이번 시즌 참가 기록이 없으면 NEW 표시
  }

  /* ── 검증 API ────────────────────────────────────────────────────────── */
  function debugApi() {
    return {
      BOSSES: BOSSES, DIFFS: DIFFS, RANK_TIERS: RANK_TIERS, REWARD_TIERS: REWARD_TIERS, LIMIT: LIMIT, GAUGE_MAX: GAUGE_MAX,
      seasonId: seasonId, bossesForSeason: bossesForSeason, rankOf: rankOf,
      T: T, defaultParties: defaultParties, autoParties: autoParties, validateParties: validateParties,
      setPartyCard: setPartyCard, setParty: function (key, ids) { var t = T(); t.parties[key] = (ids || []).slice(0, 4); try { BR().saveState({ immediate: true }); } catch (e) {} },
      setDiff: function (i) { UI.diff = Math.max(0, Math.min(DIFFS.length - 1, Number(i) || 0)); },
      startHalf: startHalf, startTrial: function () { return startHalf(1); }, resumeHalf2: function () { return startHalf(2); },
      computeHalfScore: computeHalfScore, grantRewards: grantRewards, publishRank: publishRank,
      loadRank: loadRank, rankRows: rankRows,
      curRun: function () { return CUR_RUN ? { half: CUR_RUN.half, tpl: CUR_RUN.tpl.id, gst: JSON.parse(JSON.stringify(CUR_RUN.gst)), party: CUR_RUN.party.slice() } : null; },
      forceWin: function () { try { GachaTeamBattle.force({ killPhase: true }); } catch (e) {} },
      forceLose: function () { try { GachaTeamBattle.forceLose(); } catch (e) {} },
      session: function () { return global.GachaTeamBattle ? GachaTeamBattle.session() : null; },
      state: function () { return JSON.parse(JSON.stringify(T())); },
      setTab: function (t) { UI.tab = t; }, setResult: function (r) { UI.result = r; },
      getResult: function () { return UI.result; }, nextBtn: function () { var b = document.querySelector('#tbNext'); if (b) { b.click(); return true; } return false; },
      backBtn: function () { var b = document.querySelector('#tbBack'); if (b) { b.click(); return true; } return false; },
      render: render, isActive: function () { return mounted; }, isBattle: function () { return battleOn; },
      __testSetGauge: function (g) { if (CUR_RUN && CUR_RUN.gst) CUR_RUN.gst.gauge = g; }
    };
  }

  global.NebulaTrial = {
    BOSSES: BOSSES, DIFFS: DIFFS, RANK_TIERS: RANK_TIERS, REWARD_TIERS: REWARD_TIERS, LIMIT: LIMIT,
    seasonId: seasonId, bossesForSeason: bossesForSeason, rankOf: rankOf, T: T, validateParties: validateParties,
    open: open, mount: mount, teardown: teardown, refreshHome: refreshHome, isActive: function () { return mounted; },
    debug: debugApi()
  };
})(window);
