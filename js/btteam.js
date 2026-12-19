/* =============================================================================
 *  js/btteam.js  ·  ⚔️ 카드 배틀 — 4인 파티 vs 다수 적 · 난이도별 멀티 페이즈
 * -----------------------------------------------------------------------------
 *  · 🎮 포켓몬식 배틀 스테이지 — 적 상태창/플랫폼 · 아군 HUD · 대형 대사창 · 2×2 패드
 *  · 🌱 쉬움 = 1페이즈 (적 2명 · 조금 단단해짐)   🔥 보통 = 2페이즈 (2명 → 보스+부하 3명)
 *    ⚡ 어려움 = 4페이즈 (정예 3 → 3 → 4 → 최종 보스+호위 3 = 13명)
 *  · 🤖 AUTO 자동전투 — 포지션(힐러·서포터·딜러·섭딜)에 맞춰 알아서 행동
 *  · 아군은 👥 4인 파티(딜러 · 섭딜 · 서포터 · 힐러) — 포지션 시너지가 실제 전투에 적용
 *  · 적을 눌러 타겟 지정 · 화상/중독/출혈 계열 고유 스킬은 광역 피해
 *  · 기존 배틀과 같은 규칙: ⚔️공격(+14) · 🛡️막기(+10 · 피해 50~60%↓ · 연속 불가) ·
 *    🌀고유 스킬(기 소모) · ✨필살기(기 100% · 방어 관통) · 도트 · 보호막 · 반격 · 부활
 *  · 무거운 blur/그림자를 쓰지 않고 transform·opacity 연출만 사용합니다 (쾌적 최적화)
 *
 *  의존: window.GachaBattleBridge (js/app.js) · window.GachaParty (js/party.js)
 * ========================================================================== */
(function () {
  'use strict';
  function gl(g) { return (window.gradeLabel ? window.gradeLabel(g) : g); }

  var DIFFS = {
    /* 🌱 쉬움 — 너무 빨리 끝나지 않게 적 체력을 올리고, 스킬·막기를 써 볼 여유는 남깁니다 */
    easy: {
      key: 'easy', label: ico('sprout') + ' 쉬움', icon: ico('sprout'), reward: 12, cost: 10,
      phases: [{ n: 2, grades: ['E', 'D', 'C'] }],
      hpMul: 1.30, atkMul: 1.00, bossHp: 1, bossAtk: 1, skillMul: 1.05, foeMul: 1.12,
      tip: '입문용 · 적 2명 · 2~3라운드는 싸워야 이겨요 (스킬·막기 연습)'
    },
    /* 🔥 보통 — 표준 난이도 · 2페이즈(3명 → 보스+호위 4명) · 적이 더 많이 몰려옵니다 */
    normal: {
      key: 'normal', label: ico('wave') + ' 보통', icon: ico('wave'), reward: 110, cost: 15,
      phases: [{ n: 3, grades: ['C', 'A', 'S'] }, { n: 4, grades: ['S', 'SS', 'SSS'] }],
      hpMul: 1.15, atkMul: 1.00, bossHp: 1.65, bossAtk: 1.25, skillMul: 1.15, foeMul: 1.05,
      tip: '표준 난이도 · Phase 1 적 3명 → Phase 2 보스 + 호위 4명 — 힐·막기 타이밍이 핵심'
    },
    /* ⚡ 어려움 — 도전 난이도 · 4페이즈 18명(4 → 4 → 5 → 보스+호위 5) */
    hard: {
      key: 'hard', label: ico('fire') + ' 어려움', icon: ico('fire'), reward: 300, cost: 20,
      phases: [
        { n: 4, grades: ['S', 'SS'] },
        { n: 4, grades: ['SS', 'SSS'] },
        { n: 5, grades: ['SSS', 'SSS+'] },
        { n: 5, grades: ['SSS', 'SSS+'], boss: true }
      ],
      hpMul: 1.95, atkMul: 1.30, bossHp: 2.65, bossAtk: 1.75, skillMul: 1.55, foeMul: 1.22,
      tip: '도전 난이도 · 4페이즈 총 18명 · 보스가 확실히 강해요 — 보호막·회복·필살기 타이밍이 승부처'
    }
  };

  var AOE_TYPES = { burn: 1, poison: 1, bleed: 1 };

  /* ⏱️ v184 — 전투 템포: 선언 → 타격/이펙트/숫자 → 다음 턴 사이의 호흡 (ms)
     너무 빠르지도 느리지도 않게, 누가 누구를 때렸는지 읽을 틈을 줍니다 */
  var TEMPO = {
    allyDeclare: 460, allyAfter: 640, allyNext: 280, autoWait: 380,
    foeDeclare: 480, foeAfter: 580, foeNext: 420,
    aoeChain: 140, multiHit: 170, popupMs: 1350
  };

  /* ⚔️🎯✨💚 포지션별 전용 액션 — 모두 공격만 하지 않도록 역할을 나눕니다 */
  var POS_ACTION = {
    dealer:  { atk: ico('sword') + ' 강타',   sub: '단일 강타 · 방어 20% 관통 · 기 +14' },
    sub:     { atk: ico('target') + ' 연격',   sub: '2연타 · 적 방어 -12%(2턴) · 아군 기 +4' },
    support: { atk: ico('shield') + ' 지원',   sub: '약한 피해 · 아군 전체 기 +6' },
    healer:  { atk: ico('heal') + ' 응급',   sub: '약한 피해 · 자신 HP 6% 회복' }
  };
  var POS_KIT = {
    support: { atk: ico('shield') + ' 성운 수호', sub: '아군 보호막 · 공격 +8% · 기 +1', guard: ico('target') + ' 전술 수비', guardSub: '최저 HP 아군 피해 감소 · 보호막' },
    healer:  { atk: ico('heal') + ' 응급 치료', sub: '최저 HP 아군 회복 · 기 +1', guard: ico('heal') + ' 수호 기도', guardSub: '전체 지속 회복 · 피해 감소' }
  };
  function posOf(a) { return (a && POS_ACTION[a.position]) ? a.position : 'dealer'; }
  function posLabel(a) {
    var k = posOf(a);
    return { dealer: '딜러', sub: '섭딜', support: '서포터', healer: '힐러' }[k];
  }
  /** 🛡️ 서포터 전용 키트 — 공격/막기 대신 지원 행동 */
  function actSupport(a, kind) {
    var lowest = S.allies.filter(function (x) { return x.alive; }).sort(function (x, y) { return x.hp / x.maxHp - y.hp / y.maxHp; })[0] || a;
    if (kind === 'guard') {
      /* 🎯 전술 수비 — 최저 체력 아군 + 본인 피해 감소 · 보호막 */
      a.guarding = true; a.guardedThisAction = true; a.guardCd = 1; a.guardCd = 1;
      [lowest, a].filter(function (v, i, arr) { return arr.indexOf(v) === i && v.alive; }).forEach(function (x) {
        x.defUp = { p: Math.max(30, x.defUp ? x.defUp.p : 0), t: 2 };
        addShield(x, Math.max(1, Math.round(x.maxHp * 0.10))); x.shieldT = Math.max(x.shieldT || 0, 2);
      });
      spAll(1);
      banner(ico('target') + ' 전술 수비!', 'guard');
      log(ico('target') + ' <b>' + esc(a.name) + '</b> 전술 수비 — <b>' + esc(lowest.name) + '</b>·본인 피해 30% 감소 · 보호막 10% (2턴)', 'guard');
      sfx('buff');
      refresh();
      T(function () { a.acted = true; finishAlly(); }, 760);
      return;
    }
    if (kind === 'skill') {
      var sk = a.skill;
      a.sp = Math.max(0, a.sp - (sk ? sk.cost : 40));
      var sh = 0;
      S.allies.forEach(function (x) {
        if (!x.alive) return;
        x.atkUp = { p: Math.max(25, x.atkUp ? x.atkUp.p : 0), t: 2 };
        var v = Math.max(1, Math.round(x.maxHp * 0.18));
        addShield(x, v); x.shieldT = Math.max(x.shieldT || 0, 2); sh += v;
      });
      spAll(6);
      banner(ico('sparkle') + ' ' + esc(sk ? sk.name : '광휘의 축복'), 'skill');
      log(ico('sparkle') + ' <b>' + esc(a.name) + '</b> 「' + esc(sk ? sk.name : '광휘의 축복') + '」 — 아군 공격력 +25% · 보호막 <b>' + fmt(sh) + '</b> (2턴) · 기 +6', 'buff');
      sfx('buff');
      refresh();
      T(function () { a.acted = true; finishAlly(); }, 840);
      return;
    }
    if (kind === 'special') {
      a.sp = 0;
      var sh2 = 0;
      S.allies.forEach(function (x) {
        if (!x.alive) return;
        x.atkUp = { p: Math.max(40, x.atkUp ? x.atkUp.p : 0), t: 3 };
        x.defUp = { p: Math.max(20, x.defUp ? x.defUp.p : 0), t: 3 };
        var v = Math.max(1, Math.round(x.maxHp * 0.30));
        addShield(x, v); x.shieldT = Math.max(x.shieldT || 0, 3); sh2 += v;
      });
      spAll(25);
      banner(ico('brightstar') + ' 성운 축복!!', 'special');
      log(ico('brightstar') + ' <b>' + esc(a.name) + '</b> 성운 축복 — 공격력 +40% · 방어 +20% · 보호막 <b>' + fmt(sh2) + '</b> · 기 +25 (3턴)', 'buff');
      sfx('special');
      refresh();
      T(function () { a.acted = true; finishAlly(); }, 920);
      return;
    }
    /* 기본 — 성운 수호 */
    var sh3 = 0;
    S.allies.forEach(function (x) {
      if (!x.alive) return;
      x.atkUp = { p: Math.max(8, x.atkUp ? x.atkUp.p : 0), t: 1 };
      var v = Math.max(1, Math.round(x.maxHp * 0.06));
      addShield(x, v); x.shieldT = Math.max(x.shieldT || 0, 2); sh3 += v;
    });
    spAll(1);
    banner(ico('shield') + ' 성운 수호');
    log(ico('shield') + ' <b>' + esc(a.name) + '</b> 성운 수호 — 아군 보호막 <b>' + fmt(sh3) + '</b> · 다음 공격 +8% · 기 +1', 'shield');
    sfx('buff');
    refresh();
    T(function () { a.acted = true; finishAlly(); }, 760);
  }

  /** 💚 힐러 전용 키트 — 공격/막기 대신 치료 행동 */
  function actHealer(a, kind) {
    var lowest = S.allies.filter(function (x) { return x.alive; }).sort(function (x, y) { return x.hp / x.maxHp - y.hp / y.maxHp; })[0] || a;
    if (kind === 'guard') {
      a.guarding = true; a.guardedThisAction = true; a.guardCd = 1;
      S.allies.forEach(function (x) { if (x.alive) { x.defUp = { p: Math.max(25, x.defUp ? x.defUp.p : 0), t: 1 }; } });
      var hg = healAll(5, { cleanse: false });
      banner(ico('heal') + ' 수호 기도', 'guard');
      log(ico('heal') + ' <b>' + esc(a.name) + '</b> 수호 기도 — 아군 전체 피해 25% 감소(1턴) · 회복 <b>' + fmt(hg) + '</b>', 'heal');
      sfx('heal');
      refresh();
      T(function () { a.acted = true; finishAlly(); }, 780);
      return;
    }
    if (kind === 'skill') {
      var sk = a.skill;
      a.sp = Math.max(0, a.sp - (sk ? sk.cost : 40));
      var h1 = healUnit(lowest, lowest.maxHp * 0.16);
      var h2 = healAll(7, { cleanse: true });
      banner(ico('leaf') + ' ' + esc(sk ? sk.name : '집중 회복'), 'skill');
      log(ico('leaf') + ' <b>' + esc(a.name) + '</b> 집중 회복 — <b>' + esc(lowest.name) + '</b> +' + fmt(h1) + ' · 아군 전체 +' + fmt(h2) + ' · 약화 해제', 'heal');
      sfx('heal');
      refresh();
      T(function () { a.acted = true; finishAlly(); }, 840);
      return;
    }
    if (kind === 'special') {
      a.sp = 0;
      var dead = S.allies.filter(function (x) { return !x.alive; })[0];
      if (dead) {
        dead.alive = true; dead.hp = Math.max(1, Math.round(dead.maxHp * 0.35)); dead.shield = 0; dead.dots = [];
        dead.revived = true;
        log(ico('sparkle') + ' <b>' + esc(a.name) + '</b> 생명의 기적 — <b>' + esc(dead.name) + '</b> 부활! (HP 35%)', 'heal');
      }
      var hv = healAll(12, { cleanse: true, shieldPct: 8, shieldTurns: 2 });
      banner(ico('sparkle') + ' 생명의 기적!!', 'special');
      log(ico('sparkle') + ' 생명의 기적 — 아군 전체 <b>' + fmt(hv) + '</b> 회복 · 약화 해제 · 보호막 12%', 'heal');
      sfx('special');
      refresh();
      T(function () { a.acted = true; finishAlly(); }, 920);
      return;
    }
    /* 기본 — 응급 치료 */
    var h0 = healUnit(lowest, lowest.maxHp * (lowest === a ? 0.08 : 0.10));
    spAll(1);
    banner(ico('heal') + ' 응급 치료');
    log(ico('heal') + ' <b>' + esc(a.name) + '</b> 응급 치료 — <b>' + esc(lowest.name) + '</b> +' + fmt(h0) + ' · 기 +1', 'heal');
    sfx('heal');
    refresh();
    T(function () { a.acted = true; finishAlly(); }, 760);
  }

  function sfx(name) {
    try { if (window.Sound && window.Sound.battle && window.Sound.battle[name]) window.Sound.battle[name](); } catch (e) {}
  }

  function healAll(pct, opt) {
    var healed = 0;
    S.allies.forEach(function (x) {
      if (!x.alive) return;
      healed += healUnit(x, x.maxHp * pct / 100);
      if (opt && opt.cleanse) { x.weak = null; x.vuln = null; }
      if (opt && opt.shieldPct) {
        addShield(x, Math.max(1, Math.round(x.maxHp * opt.shieldPct / 100)));
        x.shieldT = Math.max(x.shieldT || 0, opt.shieldTurns || 2);
      }
    });
    return healed;
  }
  function buffAll(pct, turns) {
    S.allies.forEach(function (x) { if (x.alive) x.atkUp = { p: Math.max(pct, x.atkUp ? x.atkUp.p : 0), t: turns }; });
  }
  /** 🛡 보호막 상한 — 최대 HP의 30%까지만 쌓여, 매 턴 다시 차올라도 피해가 0 이 되지 않습니다 */
  function shot(v, u) { return Math.min(Math.round(u.maxHp * 0.12), v); }
  function addShield(u, v) {
    if (!u) return 0;
    var before = u.shield || 0;
    u.shield = Math.min(Math.round(u.maxHp * 0.12), before + Math.max(0, Math.round(v)));
    return u.shield - before;
  }
  function spAll(n) {
    S.allies.forEach(function (x) { if (x.alive) x.sp = Math.min(100, x.sp + n); });
  }

  var BR = null;                    // GachaBattleBridge
  var S = null;                     // 전투 세션
  var root = null;                  // 마운트된 패널
  var mounted = false;
  var TIMERS = [];
  var pickDiff = 'easy';

  function T(fn, ms) { var id = setTimeout(fn, ms); TIMERS.push(id); return id; }
  function clearTimers() { TIMERS.forEach(clearTimeout); TIMERS = []; }
  function q(sel) { return root ? root.querySelector(sel) : null; }
  function qa(sel) { return root ? Array.prototype.slice.call(root.querySelectorAll(sel)) : []; }
  function B() { return BR; }
  function esc(s) { return B().esc(s); }
  function fmt(n) { return B().fmt(n); }
  function rnd(a, b) { return a + Math.random() * (b - a); }

  /* ── ⚡ 속성 & 약점 격파 (관리자/플래그 활성 시에만) ─────────────────── */
  function NC() { return window.NebulaNewContent || null; }
  function breakOn() { return !!(NC() && NC().isEnabled && NC().isEnabled('weaknessBreak')); }
  function decorateBreak(u) {
    if (!breakOn() || !u) return u;
    var nc = NC();
    u.weaknesses = nc.weaknessesFor(u.card, u.idx, 0, !!u.boss);
    u.maxToughness = Math.max(40, Math.min(160, (u.boss ? 86 : 56) + Math.round((Number(u.maxHp) || 100) / 18)));
    u.toughness = u.maxToughness;
    u.broken = false;
    return u;
  }
  /* ⚡ 내 카드 속성 · 적 약점 일치 판정 — 전투 UI 강조(깜빡임)에 사용 */
  function elemKeyOf(u) { try { return (NC() && u && u.card) ? NC().elementOf(u.card).key : ''; } catch (e) { return ''; } }
  function allyElemHtml(u, cls) { if (!breakOn() || !u) return ''; var k = elemKeyOf(u); return k ? NC().elementBadgeKey(k, cls || '') : ''; }
  function activeAlly() { return (S && S.allies) ? S.allies[S.active] : null; }
  function weakMatchFoe(f) {
    if (!breakOn() || !f || !f.weaknesses || !f.alive || f.broken) return false;
    var a = activeAlly(); if (!a || !a.alive) return false;
    var k = elemKeyOf(a);
    return !!k && f.weaknesses.indexOf(k) >= 0;
  }
  function weakMatchOn() {
    var t = currentTarget();
    return !!(t && S && S.target === S.enemies.indexOf(t) && weakMatchFoe(t));
  }

  /* ── 파티 (편성된 파티 → 없으면 보유 카드 상위 4장으로 자동 출전) ──────── */
  function partyMembers() {
    var list = window.GachaParty ? GachaParty.members(B().state, B()) : [];
    if (list.length) return list;
    var owned = B().state.owned || {};
    var auto = (window.GachaParty && GachaParty.ownedList ? GachaParty.ownedList(B()) : [])
      .filter(function (x) { return x && x.card && owned[x.id]; })
      .sort(function (a, b) { return B().rank(b.card.grade) - B().rank(a.card.grade) || (owned[b.id] || 0) - (owned[a.id] || 0); })
      .slice(0, 4)
      .map(function (x) {
        return {
          id: x.id, card: x.card, owned: x.owned || 1, enh: x.enh || B().enhLevel(x.id),
          position: x.position || (window.GachaParty ? GachaParty.of(x.card) : 'dealer'),
          stats: B().stats(x.card, x.owned || 1, 1, x.enh || B().enhLevel(x.id), x.card), auto: true
        };
      });
    return auto;
  }
  function partyBonus() {
    return window.GachaParty ? GachaParty.bonus(B().state, B()) : {
      count: 0, atkPct: 0, followPct: 0, defDownPct: 0, spStart: 0, spPerTurn: 0, shieldPct: 0, healPct: 0,
      counts: { dealer: 0, sub: 0, support: 0, healer: 0 }, members: []
    };
  }

  /* ── 단위(유닛) 생성 ─────────────────────────────────────────────────── */
  function makeAlly(m, i, bonus) {
    var st = m.stats || B().stats(m.card, m.owned || 1, 1, m.enh || 0, m.card);
    var maxHp = Math.max(1, st.hp);
    return {
      side: 'ally', uid: 'a' + i, idx: i, card: m.card, name: m.card.name, grade: m.card.grade,
      level: (st.cardLv != null ? st.cardLv : st.level), enhance: st.enhance != null ? st.enhance : (m.enh || 0),
      position: m.position || 'dealer',
      hp: maxHp, maxHp: maxHp,
      atk: Math.round(st.atk * (1 + (bonus.atkPct || 0) / 100)),
      def: st.def,
      sp: 0, shield: 0, shieldT: 0, dodge: 0,
      atkUp: null, defUp: null, weak: null, vuln: null, counter: null, dots: [],
      /* 💎 v209 — 유물 + 성흔 시너지 확장 스탯 */
      crit: Number(st.cr != null ? st.cr : 5), critDmg: Number(st.cd != null ? st.cd : 150),
      healBonus: Number(st.heal) || 0, breakEff: Number(st.brk) || 0, dr: Math.min(60, Number(st.dr) || 0),
      weakDmg: Number(st.weakDmg) || 0, skillDmg: Number(st.skillDmg) || 0, followDmg: Number(st.followDmg) || 0,
      spStart: Number(st.spStart) || 0, spPerTurn: Number(st.spPerTurn) || 0, regen: Number(st.regen) || 0,
      spd: Number(st.spd) || 100,
      /* ✦ v209 — 별빛 각인 배율·패시브 */
      basicDmg: Number(st.basicDmg) || 0, specialDmg: Number(st.specialDmg) || 0,
      firstTurnDmg: Number(st.firstTurnDmg) || 0, shieldPct: Number(st.shieldPct) || 0,
      skill: B().skillOf(m.card, m.enh || 0), perk: B().perkOf(m.card), dupe: m.enh || 0,
      alive: true, acted: false, guarding: false, guardCd: 0, guardedThisAction: false,
      revived: false, usedSkill: false
    };
  }
  /** ✦ v209 — 별빛 각인 : 기본 공격 · 필살기 · 첫 턴 배율 */
  function basicMul(a, S) {
    var m = 1 + Math.max(0, a && a.basicDmg ? a.basicDmg : 0) / 100;
    if (S && S.round === 1 && a && a.firstTurnDmg) m *= 1 + a.firstTurnDmg / 100;
    return m;
  }
  function specialMul(a, S) {
    var m = 1 + Math.max(0, a && a.specialDmg ? a.specialDmg : 0) / 100;
    if (S && S.round === 1 && a && a.firstTurnDmg) m *= 1 + a.firstTurnDmg / 100;
    return m;
  }
  function firstTurnMul(a, S) {
    return (S && S.round === 1 && a && a.firstTurnDmg) ? (1 + a.firstTurnDmg / 100) : 1;
  }
  /** 💎 v209 — 치명타 판정 : (치명타 확률 %, 치명타 피해 %). 치명타 시 배율(>=1), 아니면 1 */
  function critRoll(a) {
    var c = Number(a && a.crit); if (!isFinite(c)) c = 5;
    c = Math.max(0, Math.min(100, c));
    if (Math.random() * 100 < c) {
      var cd = Number(a && a.critDmg); if (!isFinite(cd) || cd < 100) cd = 150;
      return Math.max(1.1, cd / 100);
    }
    return 1;
  }
  /** 🚀 v209 — 전투 전용 추가 보너스 (성운 탐사 축복·기물 / 시련 보너스) */
  function applyBattleBonus(a, bb) {
    if (!a || !bb) return;
    if (bb.hpPct) { a.maxHp = Math.max(1, Math.round(a.maxHp * (1 + bb.hpPct / 100))); a.hp = a.maxHp; }
    if (bb.atkPct) a.atk = Math.max(1, Math.round(a.atk * (1 + bb.atkPct / 100)));
    if (bb.defPct) a.def = Math.max(0, Math.round(a.def * (1 + bb.defPct / 100)));
    ['crit', 'critDmg', 'spd', 'healBonus', 'breakEff', 'weakDmg', 'skillDmg', 'followDmg', 'spStart', 'spPerTurn', 'regen'].forEach(function (k) {
      if (bb[k]) a[k] = (Number(a[k]) || 0) + Number(bb[k]);
    });
    if (bb.dr) a.dr = Math.min(60, (Number(a.dr) || 0) + Number(bb.dr));
    if (bb.shieldPct) { addShield(a, Math.max(1, Math.round(a.maxHp * bb.shieldPct / 100))); a.shieldT = Math.max(a.shieldT || 0, 3); }
  }

  function gradesPool(grades) {
    var out = [];
    grades.forEach(function (g) {
      (B().byGrade(g) || []).forEach(function (c) { if (c && !c.deleted) out.push(c); });
    });
    if (!out.length) out = (B().pool() || []).filter(function (c) { return !c.deleted; });
    return out;
  }
  function pickCard(pool, avoid) {
    var tries = 0, c = null;
    do { c = pool[Math.floor(Math.random() * pool.length)]; tries++; }
    while (avoid && avoid[c.id] && tries < 8);
    return c;
  }
  /** 📖 스토리 · 🗼 던전 · 🐉 레이드용 맞춤 적 — 카드 + 배율을 그대로 받습니다 */
  function makeCustomFoe(spec, phaseIdx, idx) {
    var card = spec && spec.card;
    if (!card) card = (B().pool() || []).filter(function (c) { return !c.deleted; })[0];
    var st = B().stats(card, 1, 1, 0, card, 1);   // 적은 내 카드 레벨의 영향을 받지 않습니다
    var hp = Math.max(1, Math.round(st.hp * (spec.hpMul || 1)));
    var atk = Math.max(1, Math.round(st.atk * (spec.atkMul || 1)));
    var f = decorateBreak({
      side: 'foe', uid: 'f' + phaseIdx + '_' + idx, idx: idx, card: card,
      name: spec.name || card.name, grade: spec.grade || card.grade,
      level: 1, hp: hp, maxHp: hp, atk: atk, def: Math.max(1, Math.round(st.def * (spec.defMul || 1))),
      sp: spec.boss ? 25 : 10, shield: 0, shieldT: 0, dodge: 0,
      atkUp: null, defUp: null, weak: null, vuln: null, counter: null, dots: [],
      skill: B().skillOf(card, 0), boss: !!spec.boss, alive: true,
      spGain: spec.spGain || (spec.boss ? 16 : 12), skillCd: (spec.skillCd == null ? 1 : spec.skillCd)
    });
    /* v209 — 맞춤 적의 고정 약점 · 시작 보호막 · 기믹 메타 */
    if (spec.weaknesses && spec.weaknesses.length) { f.weaknesses = spec.weaknesses.slice(0, 3); f.broken = false; if (!f.toughness) { f.maxToughness = f.maxToughness || 80; f.toughness = f.maxToughness; } }
    if (spec.shieldPct) { f.shield = Math.max(1, Math.round(f.maxHp * spec.shieldPct / 100)); f.shieldT = 99; }
    if (spec.toughness) { f.maxToughness = spec.toughness; f.toughness = spec.toughness; }
    f.gimmick = spec.gimmick || null; f.spec = spec;
    return f;
  }

  /** 현재 페이즈의 적 목록 — 맞춤 모드(S.custom)면 정의된 적, 아니면 난이도 풀에서 무작위 */
  function buildPhaseFoes(phaseIdx) {
    var custom = S && S.custom;
    if (custom) {
      var def = custom.phases[phaseIdx] || { foes: [] };
      return (def.foes || []).map(function (spec, i) { return makeCustomFoe(spec, phaseIdx, i); });
    }
    var cfg = S.diff.phases[phaseIdx];
    var pool = gradesPool(cfg.grades);
    var used = {};
    var list = [];
    for (var i = 0; i < cfg.n; i++) {
      var card = pickCard(pool, used);
      used[card.id] = 1;
      list.push(makeFoe(card, S.diff, i === 0 && S.diff.phases.length > 1 && phaseIdx === S.diff.phases.length - 1, phaseIdx, i));
    }
    return list;
  }

  function makeFoe(card, diff, isBoss, phaseIdx, idx) {
    var st = B().stats(card, 1, 1, 0, card, 1);   // 적은 내 카드 레벨(📈)의 영향을 받지 않습니다
    var hp = Math.max(1, Math.round(st.hp * diff.hpMul * (isBoss ? diff.bossHp : 1) * (1 + phaseIdx * 0.12)));
    var atk = Math.max(1, Math.round(st.atk * diff.atkMul * (isBoss ? diff.bossAtk : 1) * (1 + phaseIdx * 0.08)));
    return decorateBreak({
      side: 'foe', uid: 'f' + phaseIdx + '_' + idx, idx: idx, card: card, name: card.name, grade: card.grade,
      level: 1, hp: hp, maxHp: hp, atk: atk, def: Math.round(st.def * (isBoss ? 1.15 : 1)),
      sp: 10, shield: 0, shieldT: 0, dodge: 0,
      atkUp: null, defUp: null, weak: null, vuln: null, counter: null, dots: [],
      skill: B().skillOf(card, 0), boss: !!isBoss, alive: true,
      spGain: 12 + phaseIdx * 2, skillCd: 1
    });
  }

  /* ── 로그 · 연출 ─────────────────────────────────────────────────────── */
  var autoOn = false;               // 🤖 AUTO 자동전투 — 한 번 켜면 다음 판에도 기억
  var autoTimer = null;
  var hudUid = null;                // 우하단 아군 HUD 가 그리는 유닛
  var foeHudUid = null;             // 좌상단 적 HUD 가 그리는 유닛
  var benchUid = '';                // 좌하단 파티 벤치가 그리는 구성

  function log(txt, kind) {
    if (!S) return;
    S.log.push({ t: txt, k: kind || '' });
    if (S.log.length > 40) S.log = S.log.slice(-40);
    renderLog();
  }
  /** 대사창 — 최신 행동은 큼직하게(타자기 연출), 그 아래에 직전 행동 요약 */
  function renderLog() {
    var box = q('#tbLog');
    if (!box || !S) return;
    var recent = S.log.slice(-3).reverse();
    box.innerHTML = recent.map(function (l, i) {
      return '<p class="pkb-line' + (i === 0 ? ' is-last' : '') + ' ' + (l.k || '') + '">' + l.t + '</p>';
    }).join('');
  }
  var bannerTimer = null;
  function banner(msg, kind) {
    var el = q('#tbBanner');
    if (!el) return;
    el.className = 'tb-banner' + (kind ? ' ' + kind : '');
    el.innerHTML = msg || '';
    if (bannerTimer) { clearTimeout(bannerTimer); bannerTimer = null; }
    if (!msg) return;
    el.classList.remove('is-on');
    void el.offsetWidth;
    el.classList.add('is-on');
    /* v184 — 안내 배너는 잠깐만 보이고 사라져 카드·수치를 계속 가리지 않습니다 */
    bannerTimer = setTimeout(function () {
      bannerTimer = null;
      var cur = q('#tbBanner');
      if (cur) cur.classList.remove('is-on');
    }, 1350);
  }
  function popup(near, text, kind) {
    if (!near || !near.parentNode) return;
    var s = document.createElement('span');
    s.className = 'tb-pop ' + (kind || '');
    s.innerHTML = text;   /* ico() SVG 가 글자로 새지 않도록 */
    near.appendChild(s);
    setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, TEMPO.popupMs);
  }
  function shake(el) {
    if (!el) return;
    el.classList.remove('is-hit');
    void el.offsetWidth;
    el.classList.add('is-hit');
    setTimeout(function () { el.classList.remove('is-hit'); }, 480);
  }

  /* ⚡ 타격 이펙트 — 대상 카드 위에 짧게 스치는 조각 (transform/opacity 만 사용) */
  function hitFx(target, kind) {
    if (!target) return;
    var el = document.createElement('span');
    el.className = 'pkb-fx-el fx-' + (kind || 'burst');
    target.appendChild(el);
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 800);
  }
  /** 🎨 스킬 속성 · 포지션에 맞는 타격 이펙트 종류 — 화상 flame · 중독 venom · 출혈 blade · 관통 beam */
  function skillFxKind(a, sk) {
    var fx = (sk && sk.fx) || {};
    if (fx.dot) return fx.dot.k === 'burn' ? 'flame' : (fx.dot.k === 'poison' ? 'venom' : 'blade');
    if (fx.pierce) return 'beam';
    if (fx.shieldPct && !fx.dmgPct) return 'star';
    if (fx.healPct && !fx.dmgPct) return 'star';
    var pos = posOf(a);
    if (pos === 'dealer') return 'blade';
    if (pos === 'sub') return 'ring';
    if (pos === 'support') return 'star';
    return 'thunder';
  }
  /** 🌊 광역 연쇄 — 적을 한 명씩 조금씩 늦게 때리며 이펙트가 물결처럼 이어집니다 */
  function hitChain(targets, kind) {
    (targets || []).forEach(function (t, i) {
      if (i === 0) { hitFx(foeEl(t), kind); return; }
      T(function () { if (S && !S.over) hitFx(foeEl(t), kind); }, i * TEMPO.aoeChain);
    });
  }
  /** 🔥 보스 각성 연출 — 무대 가운데 오라 폭발 + 문구 */
  function awakenFx(word, sub) {
    if (!window.GachaBattleFx) return;
    window.GachaBattleFx.awaken(q('#tbStage'), word, sub);
    flash(true);
  }
  /** ⚡ 필살기 풀스크린 컷인 — 3.7초 시네마틱 후 onImpact 에서 본 무대 타격 */
  function cutinFx(opt, onImpact) {
    if (!window.GachaBattleFx) { onImpact(); return; }
    window.GachaBattleFx.cutin({
      side: opt.side, boss: !!opt.boss, card: opt.card, enhance: opt.enhance || 0,
      name: opt.name, title: opt.title, sub: opt.sub, badge: opt.badge,
      stage: q('#tbStage')
    }, onImpact);
  }
  /** 화면 섬광 — 강한 한 방에서만 (hard = 필살기·보스 급) */
  function flash(hard) {
    var st = q('#tbStage');
    if (!st) return;
    st.classList.remove('is-flash', 'is-flash-hard');
    void st.offsetWidth;
    st.classList.add(hard ? 'is-flash-hard' : 'is-flash');
    setTimeout(function () { if (st) st.classList.remove('is-flash', 'is-flash-hard'); }, 540);
  }
  /** 무대 흔들림 — 큰 피해/필살기 */
  function quake() {
    var st = q('#tbStage');
    if (!st) return;
    st.classList.remove('is-quake');
    void st.offsetWidth;
    st.classList.add('is-quake');
    setTimeout(function () { if (st) st.classList.remove('is-quake'); }, 480);
  }

  function foeEl(u) { return u && q('[data-foe="' + u.uid + '"]'); }
  function allyEl(u) {
    if (!u) return null;
    return q('.pkb-hero[data-ally="' + u.uid + '"]') || q('[data-ally="' + u.uid + '"]');
  }

  /** 전투 중에는 모달을 크게 — 아이패드 가로에서도 스크롤 없이 한 화면 */
  function setBattleModal(on) {
    var el = root && root.closest ? root.closest('.modal') : null;
    if (el) el.classList.toggle('is-battle', !!on);
  }


  /* ── 피해 계산 ───────────────────────────────────────────────────────── */
  function effAtk(u) {
    var v = u.atk;
    if (u.atkUp) v *= (1 + u.atkUp.p / 100);
    if (u.weak) v *= (1 - u.weak.p / 100);
    return Math.max(1, Math.round(v));
  }
  function effDef(u, pierce) {
    var d = u.def;
    if (u.defUp) d *= (1 + u.defUp.p / 100);
    if (u.defDown) d *= (1 - u.defDown.p / 100);
    if (pierce) d *= (1 - pierce);
    return Math.max(0, Math.round(d));
  }
  function rollDmg(atk, def) {
    var v = atk * rnd(0.9, 1.1) * (100 / (100 + Math.max(0, def)));
    return Math.max(1, Math.round(v));
  }
  /** 🛡 보호막 흡수 — 한 번의 피해 중 70%까지만 막고, 최소 1은 반드시 통과합니다.
   *  (보호막이 매 턴 다시 차올라 피해가 0이 되던 문제 방지) */
  function absorb(u, dmg) {
    /* 🧯 피해가 NaN/무한대여도 적 HP 가 멈추지 않게 항상 유한한 최소 피해로 보정
       (스탯·배율이 어떤 이유로 비어도 '상대 HP 가 안 닳는' 상태가 생기지 않습니다) */
    var n = Math.round(Number(dmg));
    if (!isFinite(n)) n = 1;
    var raw = Math.max(1, n);
    if (u.shield > 0) {
      var a = Math.min(u.shield, Math.max(0, Math.round(raw * 0.4)));
      u.shield -= a;
      if (u.shield <= 0) { u.shield = 0; u.shieldT = 0; }
      return { dmg: Math.max(1, raw - a), absorbed: a };
    }
    return { dmg: raw, absorbed: 0 };
  }
  /** 대상에게 피해 적용 (보호막 → 받피해 증가 → HP) */
  function hurt(target, raw, opts) {
    opts = opts || {};
    if (!target || !target.alive) return { dmg: 0, absorbed: 0 };
    /* 아군의 ⭐ 완전 무시(무적) */
    if (target.side === 'ally' && target.dodge > 0 && !opts.noDodge) {
      target.dodge -= 1;
      popup(allyEl(target), ico('pickup') + ' 무시', 'block');
      log(ico('pickup') + ' <b>' + esc(target.name) + '</b> 이(가) 공격을 완전히 무시했다!', 'buff');
      return { dmg: 0, absorbed: 0, dodged: true };
    }
    var inc = target.vuln ? Math.round(raw * (1 + target.vuln.p / 100)) : raw;
    /* 💎 v209 — 약점 속성 피해 증가 (균열 파쇄자 4세트) */
    if (target.side === 'foe' && opts.by && opts.by.side === 'ally' && opts.by.weakDmg && !opts.noWeakDmg && target.weaknesses && !target.broken) {
      var _ak = elemKeyOf(opts.by);
      if (_ak && target.weaknesses.indexOf(_ak) >= 0) inc = Math.round(inc * (1 + opts.by.weakDmg / 100));
    }
    /* 💎 v209 — 받는 피해 감소 (빙결의 성벽 4세트 · 시련 보너스) */
    if (target.side === 'ally' && target.dr) inc = Math.max(1, Math.round(inc * (1 - Math.min(60, target.dr) / 100)));
    var res = absorb(target, inc);
    var fatal = res.dmg > 0 && target.hp - res.dmg <= 0;
    /* ✨ +6강 불사 부활 */
    if (target.side === 'ally' && fatal && target.dupe >= 6 && !target.revived) {
      target.revived = true;
      target.shield = 0; target.shieldT = 0;
      target.hp = Math.max(1, Math.round(target.maxHp * 0.15));
      target.sp = Math.min(100, 50);
      popup(allyEl(target), ico('orb') + ' 부활', 'heal');
      log(ico('sparkle') + ' <b>' + esc(target.name) + '</b> +6강 해금 — 치명타에서 1회 부활! (HP 15% · 기 50)', 'buff');
      refresh();
      return { dmg: res.dmg, absorbed: res.absorbed, revived: true };
    }
    var dmgOut = Math.round(Number(res.dmg));
    if (!isFinite(dmgOut)) dmgOut = 1;
    res.dmg = Math.max(0, dmgOut);
    if (!isFinite(Number(target.hp))) target.hp = Math.max(1, Math.round(target.maxHp) || 1);
    var nextHp = Math.max(0, target.hp - res.dmg);
    /* 🎓 약점 격파 튜토리얼 — 격파 전에는 적이 죽지 않도록 HP를 30% 이상으로 붙잡습니다 */
    try {
      if (target.side === 'foe' && window.NebulaNewContent && NebulaNewContent.isWeaknessTutOpen && NebulaNewContent.isWeaknessTutOpen()) {
        var brokenNow = (Number(target.toughness) || 0) <= 0;
        if (!brokenNow) {
          var floorHp = Math.max(1, Math.round((Number(target.maxHp) || 1) * 0.3));
          if (nextHp < floorHp) { res.dmg = Math.max(0, target.hp - floorHp); nextHp = floorHp; }
        }
      }
    } catch (e) {}
    target.hp = nextHp;
    var el = target.side === 'foe' ? foeEl(target) : allyEl(target);
    if (res.absorbed) popup(el, ico('shield') + ' ' + res.absorbed, 'block');
    if (res.dmg) popup(el, '-' + res.dmg, opts.kind || 'dmg');
    /* 💥 큰 피해는 무대가 번쩍이고 흔들립니다 */
    if (res.dmg >= target.maxHp * 0.16) { flash(); quake(); }
    if (opts.kind === 'crit' && res.dmg > 0) flash();
    shake(el);
    if (target.side === 'ally' && res.dmg > 0 && window.Sound && window.Sound.battle) { try { window.Sound.battle.hit(); } catch (e) {} }
    /* ⚡ 약점 속성 공격 → 강인성 감소 → 0이면 약점 격파! */
    if (breakOn() && target.side === 'foe' && target.alive && target.hp > 0 && opts.by && opts.by.side === 'ally' && !opts.noBreak) {
      applyWeaknessHit(target, opts.by, opts);
    }
    if (target.hp <= 0) { target.alive = false; }
    /* 반격 태세 */
    if (target.counter && target.alive && res.dmg > 0 && opts.by && opts.by.alive) {
      var cd = Math.max(1, Math.round(effAtk(target) * target.counter.p / 100));
      hurt(opts.by, cd, { kind: 'crit', noCounter: true });
      log(ico('counter') + ' <b>' + esc(target.name) + '</b> 의 반격! ' + cd + ' 피해', 'crit');
    }
    refresh();
    return res;
  }
  function applyWeaknessHit(target, attacker, opts) {
    if (!target || !target.alive || target.broken || !target.weaknesses || !target.weaknesses.length) return;
    var nc = NC(); if (!nc) return;
    var el = nc.elementOf(attacker && attacker.card).key;
    if (target.weaknesses.indexOf(el) < 0) return;
    var cut = (opts && opts.kind === 'crit') ? 18 : 13;
    /* 💎 v209 — 격파 효율 (유물 · 성흔 시너지) */
    if (attacker && attacker.breakEff) cut = Math.round(cut * (1 + Math.max(0, attacker.breakEff) / 100) * 10) / 10;
    target.toughness = Math.max(0, (Number(target.toughness) || 0) - cut);
    tutEmit('hit', { toughness: target.toughness, max: target.maxToughness });
    if (target.toughness <= 0) triggerBreak(target, attacker);
  }
  function triggerBreak(target, attacker) {
    if (!target || !target.alive) return;
    target.broken = true;
    target.toughness = 0;
    var extra = Math.max(1, Math.round(effAtk(attacker) * 0.9 + (Number(target.maxHp) || 100) * 0.08));
    var res = absorb(target, extra);
    target.hp = Math.max(0, target.hp - res.dmg);
    if (target.hp <= 0) target.alive = false;
    popup(foeEl(target), ico('impact') + ' 약점 격파!', 'crit');
    banner(ico('bolt') + ' 약점 격파! ' + esc(target.name), 'special');
    log(ico('impact') + ' <b>' + esc(target.name) + '</b> 약점 격파! — 1턴 행동 불가 · 추가 피해 <b>' + fmt(res.dmg) + '</b> · 강인성 0', 'crit');
    flash(true); quake();
    if (S && S.tutorial) { S.tutorial.frozen = true; S.tutorial.broke = true; S.busy = true; }
    else if (window.NebulaXmas) { try { window.NebulaXmas.bump('weak', 1); } catch (e) {} }   // 🎄 크리스마스 이벤트 — 약점 격파
    if (!(S && S.tutorial) && window.NebulaBounty) { try { window.NebulaBounty.bump('weak', 1); } catch (e) {} }   // 🎯 v203 오늘의 현상금 — 약점 격파
    tutEmit('break', { dmg: res.dmg });
    /* v209 — 시련 보스 기믹 등 맞춤 전투 후크 (격파 시) */
    try { if (S && S.custom && typeof S.custom.onBreak === 'function') S.custom.onBreak(S, target, attacker); } catch (e) {}
    try {
      if (window.Sound && window.Sound.battle) { if (window.Sound.battle.counter) window.Sound.battle.counter(); else if (window.Sound.battle.special) window.Sound.battle.special(); }
      if (window.Sound && window.Sound.ui) window.Sound.ui('gold');
    } catch (e) {}
  }
  function healUnit(u, n) {
    if (!u || !u.alive) return 0;
    var before = u.hp;
    var amt = Math.max(0, Math.round(n));
    /* 💎 v209 — 치유량 보정 (유물 · 성흔 시너지) */
    if (u.side === 'ally' && u.healBonus) amt = Math.round(amt * (1 + Math.max(-50, u.healBonus) / 100));
    u.hp = Math.min(u.maxHp, u.hp + amt);
    var got = u.hp - before;
    if (got > 0) popup(u.side === 'foe' ? foeEl(u) : allyEl(u), '+' + got, 'heal');
    refresh();
    return got;
  }
  function addDot(target, dot, src) {
    if (!target || !target.alive || !dot) return;
    var per = dot.maxHp
      ? Math.max(1, Math.round(target.maxHp * dot.p / 100))
      : Math.max(1, Math.round(effAtk(src || S.allies[S.active]) * dot.p / 100));
    target.dots = target.dots || [];
    target.dots.push({ k: dot.k, dmg: per, turns: Math.max(1, dot.turns || 1) });
    refresh();
  }
  function dotIcon(k) { return k === 'burn' ? ico('fire') : (k === 'bleed' ? ico('droplet') : ico('poison')); }
  function dotName(k) { return k === 'burn' ? '화상' : (k === 'bleed' ? '출혈' : '중독'); }

  /* ── 화면: 전투 ──────────────────────────────────────────────────────── */
  function aliveFoes() { return S ? S.enemies.filter(function (e) { return e.alive; }) : []; }
  function aliveAllies() { return S ? S.allies.filter(function (a) { return a.alive; }) : []; }

  function weakBadgesInner(u) {
    if (!breakOn() || !u || !u.weaknesses) return '';
    var nc = NC();
    var akey = elemKeyOf(activeAlly());
    var live = weakMatchFoe(u);
    return u.weaknesses.map(function (k) {
      return nc.elementBadgeKey(k, 'wm' + (live && k === akey ? ' is-match' : ''));
    }).join('') + (u.broken ? '<em class="tb-broken-tag">격파</em>' : '');
  }
  /** 강인성 게이지 — 두껍고 밝은 흰색 바 + 수치 라벨(강인성 45/45). 적 카드와 적 HUD 공용. */
  function foeWeakHtml(u, hud) {
    if (!breakOn() || !u || !u.weaknesses) return '';
    var cur = Math.max(0, Math.round(Number(u.toughness) || 0));
    var max = Math.max(1, Math.round(Number(u.maxToughness) || 1));
    var tr = Math.max(0, Math.min(100, (cur / max) * 100));
    var stateTxt = u.broken ? '격파 완료 — 1턴 무력'
      : (tr <= 35 ? '격파 임박! 약점으로 한 번 더!' : '약점 속성 공격으로 강인성 감소');
    return '<span class="tb-breakbox' + (u.broken ? ' is-broken' : '') + (weakMatchFoe(u) ? ' is-match' : '') + '">' +
      '<span class="tb-breakrow">' +
        '<em class="tb-tough-lb" title="강인성 — 0이 되면 약점 격파">' + ico('shield') + ' 강인성</em>' +
        '<span class="tb-tough' + (u.broken ? ' is-broken' : '') + '" title="강인성 ' + cur + ' / ' + max + '">' +
          '<i style="width:' + tr + '%"></i></span>' +
        '<b class="tb-tough-num">' + (u.broken ? '격파!' : cur + '<small>/' + max + '</small>') + '</b>' +
      '</span>' +
      '<span class="tb-weak-row"><span class="tb-weak">' + weakBadgesInner(u) + '</span>' +
        (hud ? '<em class="tb-tough-state' + (u.broken ? ' is-broken' : (tr <= 35 ? ' is-near' : '')) + '">' + stateTxt + '</em>' : '') + '</span>' +
    '</span>';
  }
  function foeCardHtml(u) {
    var isT = S.target === indexOfFoe(u);
    var hpR = u.hp / Math.max(1, u.maxHp);
    var readySkill = !!(u.skill && u.skillCd <= 0 && u.sp >= u.skill.cost);
    return '<button class="pkb-foe' + (u.alive ? '' : ' is-dead') + (u.boss ? ' is-boss' : '') + (u.broken ? ' is-broken' : '') + (isT ? ' is-target' : '') + (isT && weakMatchFoe(u) ? ' is-weakmatch' : '') + '" data-foe="' + u.uid + '" type="button">' +
      '<span class="pkb-foe-card" data-art="' + esc(u.card.id) + '"></span>' +
      (u.boss ? '<span class="pkb-foe-crown">' + ico('crown') + '</span>' : '') +
      '<span class="pkb-target-mark">' + ico('target') + ' 조준</span>' +
      (isT && weakMatchFoe(u) ? '<span class="pkb-weakmark">' + ico('bolt') + ' 약점 일치</span>' : '') +
      '<span class="pkb-foe-info">' +
        '<b class="pkb-foe-name" title="' + esc(u.name) + '">' + esc(u.name) + '</b>' +
        '<span class="pkb-foe-meta"><i class="tb-grade">' + esc(gl(u.grade)) + '</i>' +
          '<span class="tb-hp"><i style="width:' + Math.max(0, hpR * 100) + '%" class="' + hpClass(hpR) + '"></i></span>' +
          '<em class="tb-foe-hp">' + fmt(Math.max(0, u.hp)) + '<small>/' + fmt(u.maxHp) + '</small></em></span>' +
        (breakOn() ? foeWeakHtml(u, false) : '') +
        '<span class="pkb-foe-foot">' +
          '<span class="tb-foe-intent' + (readySkill ? ' is-skill' : '') + '">' +
            (readySkill ? ico('swirl') + ' 강공격 예고' : ico('sword') + ' 공격 예고') + '</span>' +
          '<span class="tb-foe-chips">' + statusChips(u) + '</span>' +
        '</span>' +
      '</span>' +
    '</button>';
  }
  function indexOfFoe(u) { return S ? S.enemies.indexOf(u) : 0; }

  function statusChips(u) {
    var out = '';
    if (u.broken) out += '<span class="tb-chip broken">' + ico('bolt') + ' 격파</span>';
    if (u.shield > 0) out += '<span class="tb-chip shield">' + ico('shield') + u.shield + '</span>';
    if (u.atkUp) out += '<span class="tb-chip buff">' + ico('sword') + '+' + u.atkUp.p + '%</span>';
    if (u.defUp) out += '<span class="tb-chip buff">' + ico('wall') + '+' + u.defUp.p + '%</span>';
    if (u.defDown) out += '<span class="tb-chip debuff">' + ico('wall') + '-' + u.defDown.p + '%</span>';
    if (u.weak) out += '<span class="tb-chip debuff">' + ico('debuff') + '-' + u.weak.p + '%</span>';
    if (u.vuln) out += '<span class="tb-chip debuff">' + ico('target') + '+' + u.vuln.p + '%</span>';
    if (u.counter) out += '<span class="tb-chip counter">' + ico('counter') + u.counter.p + '%</span>';
    (u.dots || []).forEach(function (d) { out += '<span class="tb-chip dot">' + dotIcon(d.k) + d.turns + '</span>'; });
    return out;
  }

  function allyRowHtml(u) {
    var active = S.allies[S.active] === u;
    var m = window.GachaParty ? GachaParty.meta(posOf(u)) : { icon: ico('sword'), name: '딜러', color: '#ff9aa8' };
    return '<div class="tb-ally' + (u.alive ? '' : ' is-dead') + (active ? ' is-active' : '') + '" data-ally="' + u.uid + '" style="--p:' + m.color + '" title="' + esc(m.name) + ' · ' + esc(u.name) + '">' +
      '<span class="tb-ally-pos">' + m.icon + '</span>' +
      '<span class="tb-ally-body">' +
        '<b>' + esc(u.name) + (active ? ' <em class="tb-turn-tag">행동 중</em>' : '') + '</b>' +
        '<span class="tb-hp"><i style="width:' + Math.max(0, u.hp / u.maxHp * 100) + '%" class="' + hpClass(u.hp / u.maxHp) + '"></i></span>' +
      '</span>' +
      '<span class="tb-ally-sp"><i style="width:' + Math.max(0, Math.min(100, u.sp)) + '%"></i></span>' +
      '<span class="tb-ally-hp">' + (u.alive ? fmt(u.hp) : ico('skull')) + '</span>' +
      '</div>';
  }
  function hpClass(r) { return r <= 0.25 ? 'low' : (r <= 0.55 ? 'mid' : ''); }

  /* ── 화면: 포켓몬식 전투 스테이지 ─────────────────────────────────────── */
  function renderArena() {
    if (!root || !S) return;
    var diff = S.diff;
    setBattleModal(true);
    hudUid = null; foeHudUid = null;
    root.innerHTML =
      '<div class="pkb' + (autoOn ? ' is-auto' : '') + '" id="tbRoot">' +
        '<div class="pkb-bar">' +
          '<span class="tb-phase ' + diff.key + '">' + ico('bolt') + ' PHASE ' + (S.phase + 1) + ' / ' + diff.phases.length + '</span>' +
          '<span class="tb-round">라운드 <b>' + S.round + '</b></span>' +
          '<span class="tb-reward">' + (S.custom ? (S.custom.rewardText || '') : ('승리 +' + fmt(diff.reward) + '<i class="jade" aria-hidden="true"></i>')) + '</span>' +
          (S.custom ? '' : ('<span class="tb-stam" title="번개 에너지">' + ico('stamina') + ' <b data-stamina-cur>' + (B().staminaNum ? B().staminaNum() : (fmt(B().stamina ? B().stamina() : 0) + '/' + (B().staminaMax || 100))) + '</b></span>')) +
          '<div class="pkb-v209-strip" id="tbStrip" hidden></div>' +
          '<span class="pkb-bar-gap"></span>' +
          '<button class="pkb-auto' + (autoOn ? ' is-on' : '') + '" id="tbAuto" type="button" aria-pressed="' + (autoOn ? 'true' : 'false') + '" title="자동전투 켜기/끄기">' +
            '<i>AUTO</i><em>자동전투</em></button>' +
          '<button class="pkb-help-btn" id="tbHelpBtn" type="button">' + ico('bulb') + ' 규칙</button>' +
          '<button class="tb-quit" id="tbQuit" type="button">나가기</button>' +
        '</div>' +
        '<div class="pkb-stage" id="tbStage">' +
          '<div class="pkb-foehud" id="tbFoeHud"></div>' +
          '<div class="pkb-foezone">' +
            '<span class="pkb-zone-tag foe">' + ico('ogre') + ' 적 진영 · ENEMY</span>' +
            '<div class="pkb-foes" id="tbFoes"></div>' +
            '<span class="pkb-platform foe" aria-hidden="true"></span>' +
          '</div>' +
          '<div class="pkb-allyzone">' +
            '<span class="pkb-zone-tag ally">' + ico('users') + ' 내 파티 · ALLY</span>' +
            '<div class="pkb-allies">' +
              '<div class="pkb-active" id="tbActive"></div>' +
              '<div class="pkb-benchs" id="tbBench"></div>' +
            '</div>' +
            '<span class="pkb-platform ally" aria-hidden="true"></span>' +
          '</div>' +
          '<div class="pkb-allyhud" id="tbNow"></div>' +
          '<div class="pkb-order" id="tbOrder"></div>' +
          '<div class="tb-banner" id="tbBanner"></div>' +
          '<div class="pkb-help" id="tbHelp" hidden>' +
            '<b>조작</b> — 적 카드를 눌러 <b>타겟</b>을 바꾸고, 오른쪽 큰 버튼으로 행동해요.<br>' +
            ico('sword') + ' 공격 = 기 +14 · ' + ico('shield') + ' 막기 = 피해 50~60% 감소 + 기 +10 (연속 막기 불가)<br>' +
            ico('swirl') + ' 고유 스킬 = 기 소모 · ' + ico('sparkle') + ' 필살기 = 기 100% (공격력 ×2.25 · 막기 관통)<br>' +
            ico('fire') + ' 화상 · ' + ico('droplet') + ' 출혈 · ' + ico('poison') + ' 중독 계열 스킬은 <b>광역</b> 피해! ' +
            '<b>AUTO</b> 를 켜면 포지션에 맞춰 알아서 싸워요.'
          '</div>' +
        '</div>' +
        '<div class="pkb-footer">' +
          '<div class="pkb-dialog">' +
            '<span class="pkb-dlg-who" id="tbWho"></span>' +
            '<div class="tb-logbox" id="tbLog"></div>' +
          '</div>' +
          '<div class="pkb-pad" id="tbPad">' +
            '<button class="pkb-key atk" id="tbAtk" type="button"></button>' +
            '<button class="pkb-key guard" id="tbGuard" type="button"></button>' +
            '<button class="pkb-key skill" id="tbSkill" type="button"></button>' +
            '<button class="pkb-key sp" id="tbSp" type="button"></button>' +
          '</div>' +
        '</div>' +
      '<div class="tb-over" id="tbOver" hidden></div>' +
      '</div>';

    ensureCommandDock();
    /* 🎓 튜토리얼에서는 나가기·AUTO·규칙을 숨깁니다 (SKIP·닫기 없음) */
    if (S.tutorial) {
      var shell = q('#tbRoot');
      if (shell) shell.classList.add('is-tutorial');
      var qq = q('#tbQuit'); if (qq) qq.hidden = true;
      var au2 = q('#tbAuto'); if (au2) au2.hidden = true;
      var hb = q('#tbHelpBtn'); if (hb) hb.hidden = true;
    }
    var quit = q('#tbQuit');
    if (quit) quit.addEventListener('click', function () { leave(); });
    var au = q('#tbAuto');
    if (au) au.addEventListener('click', function () { toggleAuto(); });
    var hp = q('#tbHelpBtn');
    if (hp) hp.addEventListener('click', function () {
      var help = q('#tbHelp');
      if (help) help.hidden = !help.hidden;
    });
    bindActions();
    renderFoes();
    renderBench();
    renderNow();
    renderLog();
    refresh();
    if (B().updateStaminaUI) B().updateStaminaUI();
  }

  /** 🧯 하단 커맨드 독(대사창 + 2×2 패드) 보장 — 어떤 경우에도 절대 사라지지 않게 */
  function ensureCommandDock() {
    if (!root) return;
    var shell = q('#tbRoot');
    if (!shell) return;
    if (!shell.querySelector('.pkb-footer')) {
      var dock = document.createElement('div');
      dock.className = 'pkb-footer';
      dock.innerHTML =
        '<div class="pkb-dialog">' +
          '<span class="pkb-dlg-who" id="tbWho"></span>' +
          '<div class="tb-logbox" id="tbLog"></div>' +
        '</div>' +
        '<div class="pkb-pad" id="tbPad">' +
          '<button class="pkb-key atk" id="tbAtk" type="button"></button>' +
          '<button class="pkb-key guard" id="tbGuard" type="button"></button>' +
          '<button class="pkb-key skill" id="tbSkill" type="button"></button>' +
          '<button class="pkb-key sp" id="tbSp" type="button"></button>' +
        '</div>';
      shell.appendChild(dock);
    }
    if (!shell.querySelector('#tbOver')) {
      var ov = document.createElement('div');
      ov.className = 'tb-over';
      ov.id = 'tbOver';
      ov.hidden = true;
      shell.appendChild(ov);
    }
    if (!q('#tbAtk')) {
      var pad = document.createElement('div');
      pad.className = 'pkb-pad';
      pad.id = 'tbPad';
      pad.innerHTML = '<button class="pkb-key atk" id="tbAtk" type="button"></button>' +
        '<button class="pkb-key guard" id="tbGuard" type="button"></button>' +
        '<button class="pkb-key skill" id="tbSkill" type="button"></button>' +
        '<button class="pkb-key sp" id="tbSp" type="button"></button>';
      shell.appendChild(pad);
    }
  }

  function renderFoes() {
    var host = q('#tbFoes');
    if (!host || !S) return;
    /* 적이 많을수록 카드를 자동으로 줄여 한 줄에 들어오게 (4명 many · 5명 crowd) */
    host.className = 'pkb-foes n-' + Math.max(1, Math.min(5, (S.enemies || []).length));   /* v184 — 5명까지도 겹치지 않게 충분한 폭 · 간격으로 배치 (v197 모바일: 적 수별 폭) */
    host.innerHTML = S.enemies.map(foeCardHtml).join('');
    qa('.pkb-foe').forEach(function (el) {
      var uid = el.getAttribute('data-foe');
      var u = S.enemies.filter(function (x) { return x.uid === uid; })[0];
      if (!u) return;
      var art = el.querySelector('[data-art]');
      if (art) { art.innerHTML = ''; art.appendChild(B().buildCard(u.card, {})); }
      el.addEventListener('click', function () {
        if (!u.alive || S.over) return;
        S.target = S.enemies.indexOf(u);
        qa('.pkb-foe').forEach(function (x) { x.classList.remove('is-target'); });
        el.classList.add('is-target');
        renderFoeHud();
        syncWeakMatch();
        bindButtons();
        try { if (window.Sound && window.Sound.ui) window.Sound.ui('tap'); } catch (e) {}
      });
    });
    renderFoeHud();
  }

  /** 좌하단 — 지금 행동하는 아군은 크게, 나머지 파티원은 옆에 전부 (이름·포지션·HP·기) */
  function renderBench() {
    var host = q('#tbBench');
    if (!host || !S) return;
    var active = S.allies[S.active];
    var rest = S.allies.filter(function (x) { return x !== active; });
    host.innerHTML = rest.map(benchHtml).join('');
    qa('.pkb-bench').forEach(function (el) {
      var uid = el.getAttribute('data-ally');
      var u = S.allies.filter(function (x) { return x.uid === uid; })[0];
      if (!u) return;
      var art = el.querySelector('[data-bench-art]');
      if (art && !art.firstChild) art.appendChild(B().buildCard(u.card, { enhance: u.enhance }));
      el.addEventListener('click', function () {
        if (!S || S.over) return;
        try {
          if (window.Sound && window.Sound.ui) window.Sound.ui('tap');
        } catch (e) {}
        banner(ico('users') + ' ' + esc(u.name) + ' · ' + posLabel(u) + ' <span class="pkb-mini-hp">HP ' + fmt(Math.max(0, u.hp)) + '/' + fmt(u.maxHp) + '</span>', 'guard');
      });
    });
    renderOrder();
  }

  function benchHtml(u) {
    var m = window.GachaParty ? GachaParty.meta(posOf(u)) : { icon: ico('sword'), name: '딜러', color: '#ff9aa8' };
    var wm = !!(S && S.allies[S.active] === u) && weakMatchOn();
    return '<button class="pkb-bench' + (u.alive ? '' : ' is-dead') + (wm ? ' is-weakmatch' : '') + '" data-ally="' + u.uid + '" type="button" style="--p:' + m.color + '" title="' + esc(m.name) + ' · ' + esc(u.name) + '">' +
      '<span class="pkb-bench-art" data-bench-art="' + esc(u.card.id) + '"></span>' +
      (breakOn() ? '<span class="pkb-bench-elem">' + allyElemHtml(u, 'xs') + '</span>' : '') +
      '<b class="pkb-bench-name">' + esc(u.name) + '</b>' +
      '<span class="pkb-bench-pos">' + m.icon + ' ' + esc(m.name) + '</span>' +
      '<span class="tb-hp"><i style="width:' + Math.max(0, u.hp / Math.max(1, u.maxHp) * 100) + '%" class="' + hpClass(u.hp / Math.max(1, u.maxHp)) + '"></i></span>' +
      '<span class="pkb-bench-sp"><i style="width:' + Math.max(0, Math.min(100, u.sp)) + '%"></i></span>' +
      '</button>';
  }

  /** 행동 순서 — 아레나 왼쪽에 세로 초상화 열 (지금 턴 NOW 가 맨 위) */
  function orderArt(card) {
    var img = card && card.img ? String(card.img) : '';
    if (!img || /\.(mp4|webm|mov)$/i.test(img)) return '<span class="ph">' + esc(String((card && card.name) || '?').slice(0, 1)) + '</span>';
    return '<img src="' + esc(img) + '" alt="" loading="lazy" decoding="async" />';
  }
  function renderOrder() {
    var host = q('#tbOrder');
    if (!host || !S) return;
    var rows = [];
    var active = S.allies[S.active];
    if (active) rows.push({ side: 'ally', now: true, name: active.name, card: active.card });
    S.allies.forEach(function (x, i) {
      if (!x.alive || x.acted) return;
      if (active && i <= S.active) return;
      rows.push({ side: 'ally', name: x.name, card: x.card });
    });
    if (!active) {
      aliveFoes().forEach(function (f, i) {
        rows.push({ side: 'foe', now: (S.foeIdx || 0) === i, name: f.name, card: f.card });
      });
    } else {
      aliveFoes().forEach(function (f) { rows.push({ side: 'foe', name: f.name, card: f.card }); });
    }
    var shown = rows.slice(0, 6);
    host.innerHTML = '<span class="pkb-order-tag">' + ico('next') + ' NOW</span>' +
      '<div class="pkb-order-col">' + shown.map(function (r, i) {
        return '<span class="pkb-oc ' + r.side + (r.now ? ' now' : '') + '" title="' + esc(r.name) + (r.side === 'foe' ? ' (적)' : ' (아군)') + '">' +
          '<span class="pkb-oc-art">' + orderArt(r.card) + '</span>' +
          (r.now ? '<i class="pkb-oc-arrow">▶</i>' : '<i class="pkb-oc-num">' + (i + 1) + '</i>') +
        '</span>';
      }).join('') + (rows.length > shown.length ? '<span class="pkb-oc more">+' + (rows.length - shown.length) + '</span>' : '') + '</div>';
  }

  /** 좌하단 플랫폼 위의 현재 아군 카드 (크게) */
  function renderActive(a) {
    var host = q('#tbActive');
    if (!host) return;
    if (!a) { host.innerHTML = ''; return; }
    var wm = weakMatchOn();
    host.innerHTML = '<div class="pkb-hero' + (wm ? ' is-weakmatch' : '') + '" data-ally="' + a.uid + '">' +
      '<span class="pkb-hero-card" data-hero-art></span>' +
      (breakOn() ? '<span class="pkb-hero-elem">' + allyElemHtml(a, 'hero') + '</span>' : '') +
      '<span class="pkb-hero-plate">' + esc(a.name) + '</span>' +
      (wm ? '<span class="pkb-hero-match">' + ico('bolt') + ' 약점 공략!</span>' : '') +
      '</div>';
    var art = host.querySelector('[data-hero-art]');
    if (art) art.appendChild(B().buildCard(a.card, { enhance: a.enhance }));
  }

  /** 우하단 아군 HUD — HP 수치 · HP 바 · 기(SP) · 보호막 */
  function renderNow() {
    var host = q('#tbNow');
    if (!host || !S) return;
    var a = S.allies[S.active];
    if (!a) {
      hudUid = null;
      host.innerHTML = '<div class="pkb-hud ally">' +
        '<div class="pkb-hud-head"><b>적의 턴</b><span class="pkb-hud-lv">' + ico('hourglass') + ' 잠시 대기</span></div>' +
        '<div class="pkb-hpbar"><i style="width:0%"></i></div>' +
        '<p class="pkb-act-hint">아군이 모두 행동했어요 — 적의 공격을 지켜보세요.</p>' +
        '</div>';
      renderActive(null);
      return;
    }
    var m = window.GachaParty ? GachaParty.meta(posOf(a)) : { icon: ico('sword'), name: '딜러', color: '#ff9aa8' };
    var kit = POS_KIT[posOf(a)] || POS_ACTION[posOf(a)];
    hudUid = a.uid;
    host.innerHTML = '<div class="pkb-hud ally' + (weakMatchOn() ? ' is-weakmatch' : '') + '">' +
      '<div class="pkb-hud-head"><b><span class="pkb-side ally">' + ico('users') + ' 내 파티</span> ' + esc(a.name) + '</b>' +
        '<span class="pkb-hud-lv">' + m.icon + ' ' + esc(m.name) + ' · ' + esc(gl(a.grade)) + ' Lv.' + a.level + (a.enhance ? ' · +' + a.enhance : '') + '</span></div>' +
      ((breakOn() || weakMatchOn()) ? '<div class="pkb-hud-elemrow">' +
        (breakOn() ? '<span class="pkb-hud-elem">' + allyElemHtml(a, 'sm') + '</span>' : '') +
        (weakMatchOn() ? '<span class="pkb-match-tag">' + ico('bolt') + ' 약점 일치</span>' : '') + '</div>' : '') +
      '<div class="pkb-hpbar"><i style="width:' + Math.max(0, a.hp / a.maxHp * 100) + '%" class="' + hpClass(a.hp / a.maxHp) + '"></i></div>' +
      '<div class="pkb-hp-num"><b>' + fmt(a.hp) + '</b><span>/ ' + fmt(a.maxHp) + '</span></div>' +
      '<div class="pkb-sp-row"><span class="pkb-spbar"><i style="width:' + Math.max(0, Math.min(100, a.sp)) + '%"></i></span>' +
        '<em class="pkb-sp-txt ' + (a.sp >= 100 ? 'is-full' : '') + '">기 ' + Math.min(100, Math.floor(a.sp)) + '%</em></div>' +
      '<div class="pkb-hud-chips">' + statusChips(a) + '</div>' +
      '<p class="pkb-act-hint"><b>' + kit.atk + '</b> ' + esc(kit.sub) + '</p>' +
      '</div>';
    renderActive(a);
  }

  function syncAllyHud(a) {
    var host = q('#tbNow');
    if (!host || !a) return;
    var r = a.hp / Math.max(1, a.maxHp);
    var bar = host.querySelector('.pkb-hpbar > i');
    if (bar) { bar.style.width = Math.max(0, r * 100) + '%'; bar.className = hpClass(r); }
    var num = host.querySelector('.pkb-hp-num b');
    if (num) num.textContent = fmt(Math.max(0, a.hp)) || '0';
    var sp = host.querySelector('.pkb-spbar > i');
    if (sp) sp.style.width = Math.max(0, Math.min(100, a.sp)) + '%';
    var spt = host.querySelector('.pkb-sp-txt');
    if (spt) {
      spt.textContent = '기 ' + Math.min(100, Math.floor(a.sp)) + '%';
      spt.classList.toggle('is-full', a.sp >= 100);
    }
    var ch = host.querySelector('.pkb-hud-chips');
    if (ch) ch.innerHTML = statusChips(a);
  }

  function currentTarget() {
    if (!S) return null;
    var t = S.enemies[S.target];
    if (t && t.alive) return t;
    var alive = aliveFoes();
    return alive[0] || t || null;
  }

  /** 좌상단 적 HUD — 이름 · 등급/BOSS · HP 바 · 수치 · 다음 행동 · 디버프 */
  function renderFoeHud(force) {
    var host = q('#tbFoeHud');
    if (!host || !S) return;
    var t = currentTarget();
    if (!t) { host.innerHTML = ''; foeHudUid = null; return; }
    if (!force && foeHudUid === t.uid && host.firstChild) { syncFoeHud(t); return; }
    foeHudUid = t.uid;
    host.innerHTML = '<div class="pkb-hud foe' + (weakMatchFoe(t) ? ' is-weakmatch' : '') + '">' +
      '<div class="pkb-hud-head"><b><span class="pkb-side foe">' + ico('ogre') + ' 적</span> ' + esc(t.name) + '</b>' +
        '<span class="pkb-hud-lv">' + (t.boss ? '<i class="pkb-hud-tag">BOSS</i> ' : '') + esc(gl(t.grade)) + '</span></div>' +
      (weakMatchFoe(t) ? '<p class="pkb-hud-match">' + ico('bolt') + ' 내 속성 <b>' + esc((NC().ELEMENTS[elemKeyOf(activeAlly())] || {}).name || '') + '</b> = 적 약점! <b>약점 공략 가능</b></p>' : '') +
      '<div class="pkb-hpbar"><i style="width:0%"></i></div>' +
      '<div class="pkb-hp-num"><b>0</b><span>/ ' + fmt(t.maxHp) + '</span></div>' +
      '<div class="pkb-hud-intent"></div>' +
      '<div class="pkb-hud-break"></div>' +
      '<div class="pkb-hud-chips"></div>' +
      '<p class="pkb-act-hint">' + ico('target') + ' <b>지목 중</b> — 다른 적 카드를 누르면 대상이 바뀌어요</p>' +
    '</div>';
    syncFoeHud(t);
  }

  function syncFoeHud(t) {
    var host = q('#tbFoeHud');
    if (!host || !t) return;
    var r = t.hp / Math.max(1, t.maxHp);
    var bar = host.querySelector('.pkb-hpbar > i');
    if (bar) { bar.style.width = Math.max(0, r * 100) + '%'; bar.className = hpClass(r); }
    var num = host.querySelector('.pkb-hp-num b');
    if (num) num.textContent = fmt(Math.max(0, t.hp));
    var readySkill = !!(t.skill && t.skillCd <= 0 && t.sp >= t.skill.cost);
    var it = host.querySelector('.pkb-hud-intent');
    if (it) {
      it.className = 'pkb-hud-intent' + (readySkill ? ' is-skill' : '');
      it.innerHTML = readySkill ? ico('swirl') + ' 다음 행동 · 스킬(강공격) 예고!' : ico('sword') + ' 다음 행동 · 공격 예고';
    }
    var bk = host.querySelector('.pkb-hud-break');
    if (bk) bk.innerHTML = breakOn() ? foeWeakHtml(t, true) : '';
    var hud = host.querySelector('.pkb-hud.foe');
    if (hud) hud.classList.toggle('is-weakmatch', weakMatchFoe(t));
    var ch = host.querySelector('.pkb-hud-chips');
    if (ch) ch.innerHTML = statusChips(t);
  }

  /* ── 🎓 약점 격파 튜토리얼 브리지 — 단계·이벤트를 바깥(newcontent.js)으로 전달 ── */
  function tutEmit(kind, data) {
    if (!S || !S.tutorial) return;
    try { if (S.tutorial.onEvent) S.tutorial.onEvent(kind, data || {}); } catch (e) {}
  }
  /** ⚡ 현재 행동 아군 속성 ↔ 조준 중인 적 약점 일치 — 적 카드·HUD·아군 카드·버튼 깜빡임 갱신 */
  function syncWeakMatch() {    if (!root) return;
    var on = breakOn() && weakMatchOn();
    var akey = elemKeyOf(activeAlly());
    qa('.pkb-foe').forEach(function (el) {
      if (!S) return;
      var uid = el.getAttribute('data-foe');
      var u = S.enemies.filter(function (x) { return x.uid === uid; })[0];
      var isT = !!(u && S.enemies[S.target] === u);
      var m = !!(on && isT);
      el.classList.toggle('is-weakmatch', m);
      var mark = el.querySelector('.pkb-weakmark');
      if (m && !mark) {
        var sp = document.createElement('span');
        sp.className = 'pkb-weakmark';
        sp.innerHTML = ico('bolt') + ' 약점 일치';
        el.appendChild(sp);
      } else if (!m && mark) {
        mark.parentNode.removeChild(mark);
      }
      el.querySelectorAll('.tb-weak .nc-elem').forEach(function (b) {
        b.classList.toggle('is-match', !!(m && b.getAttribute('data-el') === akey));
      });
      var box = el.querySelector('.tb-breakbox');
      if (box) box.classList.toggle('is-match', m);
    });
    var fh = q('#tbFoeHud .pkb-hud.foe');
    if (fh) fh.classList.toggle('is-weakmatch', on);
    var fbox = q('#tbFoeHud .tb-breakbox');
    if (fbox) fbox.classList.toggle('is-match', on);
    qa('#tbFoeHud .tb-weak .nc-elem').forEach(function (b) {
      b.classList.toggle('is-match', !!(on && b.getAttribute('data-el') === akey));
    });
    var hero = q('.pkb-hero');
    if (hero) {
      hero.classList.toggle('is-weakmatch', on);
      var hm = hero.querySelector('.pkb-hero-match');
      if (on && !hm) {
        var s = document.createElement('span');
        s.className = 'pkb-hero-match';
        s.innerHTML = ico('bolt') + ' 약점 공략!';
        hero.appendChild(s);
      } else if (!on && hm) hm.parentNode.removeChild(hm);
    }
    var ah = q('#tbNow .pkb-hud.ally');
    if (ah) {
      ah.classList.toggle('is-weakmatch', on);
      var mt = ah.querySelector('.pkb-match-tag');
      if (on && !mt) {
        var row = ah.querySelector('.pkb-hud-elemrow');
        if (!row) {
          var head = ah.querySelector('.pkb-hud-head');
          if (head) head.insertAdjacentHTML('afterend', '<div class="pkb-hud-elemrow"></div>');
          row = ah.querySelector('.pkb-hud-elemrow');
        }
        if (row) row.insertAdjacentHTML('beforeend', '<span class="pkb-match-tag">' + ico('bolt') + ' 약점 일치</span>');
      } else if (!on && mt) mt.parentNode.removeChild(mt);
    }
    qa('.pkb-bench').forEach(function (el) { el.classList.remove('is-weakmatch'); });
    var act = activeAlly();
    if (on && act) {
      var bEl = q('.pkb-bench[data-ally="' + act.uid + '"]');
      if (bEl) bEl.classList.add('is-weakmatch');
    }
    /* 공격 버튼 — 약점으로 때리는 행동만 강조 */
    var posK = act ? posOf(act) : '';
    var atkBtn = q('#tbAtk'), skillBtn = q('#tbSkill'), spBtn = q('#tbSp'), guardBtn = q('#tbGuard');
    if (atkBtn) atkBtn.classList.toggle('is-weakmatch', !!(on && (posK === 'dealer' || posK === 'sub')));
    if (skillBtn) skillBtn.classList.toggle('is-weakmatch', !!(on && act && act.skill && act.skill.fx && act.skill.fx.dmgPct));
    if (spBtn) spBtn.classList.toggle('is-weakmatch', !!(on && (posK === 'dealer' || posK === 'sub')));
    if (guardBtn) guardBtn.classList.remove('is-weakmatch');
  }

  /** 체력바 · 기 · 버튼 상태만 갱신 (전체 재렌더 없이 가볍게) */
  function refresh() {
    if (!S || !root) return;
    if (benchUid !== (S.allies[S.active] ? S.allies[S.active].uid : '')) { benchUid = S.allies[S.active] ? S.allies[S.active].uid : ''; renderBench(); }
    qa('.pkb-bench').forEach(function (el) {
      var uid = el.getAttribute('data-ally');
      var u = S.allies.filter(function (x) { return x.uid === uid; })[0];
      if (!u) return;
      el.classList.toggle('is-dead', !u.alive);
      var hp = el.querySelector('.tb-hp > i');
      if (hp) { hp.style.width = Math.max(0, u.hp / u.maxHp * 100) + '%'; hp.className = hpClass(u.hp / u.maxHp); }
      var sp = el.querySelector('.pkb-bench-sp > i');
      if (sp) sp.style.width = Math.max(0, Math.min(100, u.sp)) + '%';
    });
    renderOrder();
    qa('.pkb-foe').forEach(function (el) {
      var uid = el.getAttribute('data-foe');
      var u = S.enemies.filter(function (x) { return x.uid === uid; })[0];
      if (!u) return;
      el.classList.toggle('is-dead', !u.alive);
      el.classList.toggle('is-target', S.enemies[S.target] === u);
      var hp = el.querySelector('.tb-hp > i');
      if (hp) { hp.style.width = Math.max(0, u.hp / u.maxHp * 100) + '%'; hp.className = hpClass(u.hp / u.maxHp); }
      var tx = el.querySelector('.tb-foe-hp');
      if (tx) tx.innerHTML = fmt(Math.max(0, u.hp)) + '<small>/' + fmt(u.maxHp) + '</small>';
      el.classList.toggle('is-broken', !!u.broken);
      var tb = el.querySelector('.tb-tough');
      if (tb) {
        tb.classList.toggle('is-broken', !!u.broken);
        var tbi = tb.querySelector('i');
        if (tbi) tbi.style.width = Math.max(0, Math.min(100, ((Number(u.toughness) || 0) / Math.max(1, Number(u.maxToughness) || 1)) * 100)) + '%';
      }
      var tn = el.querySelector('.tb-tough-num');
      if (tn) tn.innerHTML = u.broken ? '격파!' : (Math.max(0, Math.round(Number(u.toughness) || 0)) + '<small>/' + Math.max(1, Math.round(Number(u.maxToughness) || 1)) + '</small>');
      var bbox = el.querySelector('.tb-breakbox');
      if (bbox) bbox.classList.toggle('is-broken', !!u.broken);
      var tw = el.querySelector('.tb-weak');
      if (tw && breakOn()) tw.innerHTML = weakBadgesInner(u);
      var ch = el.querySelector('.tb-foe-chips');
      if (ch) ch.innerHTML = statusChips(u);
      var intent = el.querySelector('.tb-foe-intent');
      if (intent) {
        var rs = !!(u.skill && u.skillCd <= 0 && u.sp >= u.skill.cost);
        intent.className = 'tb-foe-intent' + (rs ? ' is-skill' : '');
        intent.innerHTML = rs ? ico('swirl') + ' 강공격 예고' : ico('sword') + ' 공격 예고';
      }
    });
    var a = S.allies[S.active];
    if (a) {
      if (hudUid !== a.uid) renderNow();
      else syncAllyHud(a);
    }
    renderFoeHud();
    var who = q('#tbWho');
    if (who) {
      if (a) {
        var mm = window.GachaParty ? GachaParty.meta(posOf(a)) : { icon: ico('sword'), name: '딜러' };
        who.className = 'pkb-dlg-who';
        who.innerHTML = ico('tap') + ' ' + esc(a.name) + ' · ' + esc(mm.name) + ' 차례';
      } else {
        who.className = 'pkb-dlg-who is-foe';
        who.innerHTML = ico('ogre') + ' 적의 턴';
      }
    }
    var rb = q('.pkb-bar .tb-round b');
    if (rb) rb.textContent = S.round;
    /* v209 — 맞춤 전투 상단 정보 스트립 (시련 기믹 · 행동 게이지 / 탐사 축복) */
    var strip = q('#tbStrip');
    if (strip) {
      var stripHtml = '';
      if (S.custom && typeof S.custom.stripHtml === 'function') { try { stripHtml = S.custom.stripHtml(S) || ''; } catch (e) { stripHtml = ''; } }
      if (strip.__h !== stripHtml) { strip.__h = stripHtml; strip.innerHTML = stripHtml; }
      strip.hidden = !stripHtml;
    }
    syncWeakMatch();
    bindButtons();
  }

  function bindActions() {
    var atk = q('#tbAtk'), guard = q('#tbGuard'), skill = q('#tbSkill'), sp = q('#tbSp');
    if (atk) atk.addEventListener('click', function () { act('attack'); });
    if (guard) guard.addEventListener('click', function () { act('guard'); });
    if (skill) skill.addEventListener('click', function () { act('skill'); });
    if (sp) sp.addEventListener('click', function () { act('special'); });
  }

  function bindButtons() {
    if (!S) return;
    var a = S.allies[S.active];
    var atk = q('#tbAtk'), guard = q('#tbGuard'), skill = q('#tbSkill'), sp = q('#tbSp');
    var lock = S.busy || S.over || !a || !a.alive;
    var tutOn = !!S.tutorial;
    var tutGate = !!(tutOn && !S.tutorial.allowAct);
    var posB = a ? posOf(a) : 'dealer';
    var KIT = POS_KIT;
    if (atk) {
      atk.disabled = lock || tutGate;
      var pa = KIT[posB] || POS_ACTION[posB] || POS_ACTION.dealer;
      atk.innerHTML = (pa.atk || ico('sword') + ' 공격') + '<small>' + esc(pa.sub || '기본 공격') + '</small>';
      atk.classList.toggle('is-ready', !lock && !tutGate);
      if (atk.disabled) atk.classList.remove('is-weakmatch');
    }
    if (guard) {
      var cd = a ? a.guardCd : 0;
      var gLabel = KIT[posB] ? KIT[posB].guard : ico('shield') + ' 막기';
      var gSub = KIT[posB] ? KIT[posB].guardSub : '피해 50~60% 감소 · 기 +10';
      guard.innerHTML = cd > 0
        ? (ico('hourglass') + ' 재정비 ' + cd + '<small>이번 턴은 막을 수 없어요</small>')
        : (gLabel + '<small>' + esc(gSub) + '</small>');
      guard.disabled = lock || cd > 0 || tutOn;
    }
    if (skill) {
      var sk = a ? a.skill : null;
      var can = !!(sk && a.sp >= sk.cost);
      var skName = sk ? sk.name : (posB === 'support' ? '광휘의 축복' : (posB === 'healer' ? '집중 회복' : '고유 스킬'));
      skill.innerHTML = (sk ? sk.icon : (posB === 'support' ? ico('sparkle') : ico('leaf'))) + ' ' + esc(skName.length > 8 ? skName.slice(0, 8) + '…' : skName) +
        '<small>기 ' + (sk ? sk.cost : 40) + (posB === 'support' ? ' · 전체 버프' : (posB === 'healer' ? ' · 전체 회복' : ' · 고유 스킬')) + '</small>';
      skill.disabled = lock || !can || tutGate;
      skill.classList.toggle('is-ready', can && !lock && !tutGate);
      skill.classList.toggle('ready', can && !lock && !tutGate);
      if (skill.disabled) skill.classList.remove('is-weakmatch');
    }
    if (sp) {
      var spName = posB === 'support' ? '성운 축복' : (posB === 'healer' ? '생명의 기적' : '필살기');
      sp.innerHTML = ico('sparkle') + ' ' + spName + '<small>기 ' + Math.min(100, Math.floor(a ? a.sp : 0)) + '% / 100%</small>';
      sp.disabled = lock || !a || a.sp < 100 || tutOn;
      sp.classList.toggle('is-ready', !!a && a.sp >= 100 && !lock && !tutOn);
      sp.classList.toggle('ready', !!a && a.sp >= 100 && !lock && !tutOn);
      if (sp.disabled) sp.classList.remove('is-weakmatch');
    }
  }

  /* ── 🤖 AUTO 자동전투 ────────────────────────────────────────────────── */
  function clearAuto() { if (autoTimer) { clearTimeout(autoTimer); autoTimer = null; } }

  function setAuto(on, silent) {
    autoOn = !!on;
    if (S) S.auto = autoOn;
    var btn = q('#tbAuto');
    if (btn) { btn.classList.toggle('is-on', autoOn); btn.setAttribute('aria-pressed', autoOn ? 'true' : 'false'); }
    var shell = q('#tbRoot');
    if (shell) shell.classList.toggle('is-auto', autoOn);
    if (!silent) {
      log(autoOn
        ? ico('robot') + ' <b>자동전투 ON</b> — 턴마다 포지션에 맞춰 알아서 싸워요 (언제든 끌 수 있어요)'
        : ico('tap') + ' <b>자동전투 OFF</b> — 직접 조작합니다', autoOn ? 'buff' : '');
    }
    if (autoOn) maybeAuto(); else clearAuto();
  }
  function toggleAuto() {
    setAuto(!autoOn);
    try { if (window.Sound && window.Sound.ui) window.Sound.ui('tap'); } catch (e) {}
  }

  /* ── 🤖 상황 판단형 AUTO — 공격만 하지 않고 막기 · 회복 · 약점 격파를 고릅니다 ── */
  /** 적이 강공격(스킬)을 예고한 상태인지 */
  function isFoeThreat(f) {
    return !!(f && f.alive && f.skill && f.skillCd <= 0 && f.sp >= f.skill.cost);
  }
  /** 내 속성과 약점이 맞는 적을 우선하되, 강인성이 낮아 격파가 가까운 적 → 약한 적 순으로 점수 */
  function smartTargetFor(a, foes) {
    if (!foes || !foes.length) return null;
    var k = elemKeyOf(a);
    var cur = S.enemies[S.target];
    var best = null, bestScore = -1e9;
    foes.forEach(function (f) {
      var sc = 0;
      var weak = !!(breakOn() && k && f.weaknesses && f.weaknesses.indexOf(k) >= 0 && !f.broken);
      if (weak) {
        sc += 3.4;                                   // 약점 속성 일치 — 최우선
        var tr = (Number(f.toughness) || 0) / Math.max(1, Number(f.maxToughness) || 1);
        sc += (1 - tr) * 1.8;                        // 강인성이 낮을수록 먼저 격파
      }
      if (f.broken) sc -= 1.4;                       // 이미 격파된 적은 뒤로
      sc += (1 - f.hp / Math.max(1, f.maxHp)) * 1.3; // 약한 적 마무리
      if (f.boss && f.hp / f.maxHp < 0.45) sc += 0.25;
      if (f === cur) sc += 0.12;                     // 비슷하면 기존 대상 유지
      if (sc > bestScore) { bestScore = sc; best = f; }
    });
    return best || foes[0];
  }

  function autoPick() {
    if (!S) return null;
    var a = S.allies[S.active];
    if (!a || !a.alive) return null;
    var foes = aliveFoes();
    if (!foes.length) return null;
    var pos = posOf(a);
    var allies = aliveAllies();
    var lowest = allies.slice().sort(function (x, y) { return x.hp / x.maxHp - y.hp / y.maxHp; })[0] || a;
    var lowR = lowest.hp / Math.max(1, lowest.maxHp);
    var selfR = a.hp / Math.max(1, a.maxHp);
    var sk = a.skill;
    var canSkill = !!(sk && a.sp >= sk.cost);
    var canSpecial = a.sp >= 100;
    var threat = foes.some(isFoeThreat);
    /* 🎯 타겟 — 약점 속성이 일치하는 적을 우선 (weakMatchFoe 가 S.target 기준이므로 먼저 지정) */
    var tgt = smartTargetFor(a, foes);
    if (tgt) S.target = S.enemies.indexOf(tgt);
    var k = elemKeyOf(a);
    var weakTgt = !!(tgt && breakOn() && k && tgt.weaknesses && tgt.weaknesses.indexOf(k) >= 0 && !tgt.broken);
    var pick = 'attack', why = '';

    if (pos === 'healer') {
      if (canSpecial) { pick = 'special'; why = '기 100% — 생명의 기적(부활·대회복)'; }
      else if (canSkill && lowR <= 0.72) { pick = 'skill'; why = '아군 체력이 줄어 집중 회복'; }
      else if (a.guardCd <= 0 && (lowR <= 0.45 || (selfR <= 0.45 && threat))) { pick = 'guard'; why = '위험 — 수호 기도로 전체 보호'; }
      else if (canSkill && lowR < 0.9) { pick = 'skill'; why = '아군 체력 보충'; }
      else { pick = 'attack'; why = '여유 — 기본 공격'; }
    } else if (pos === 'support') {
      var bare = allies.some(function (x) { return (x.shield || 0) <= 0; });
      if (canSpecial) { pick = 'special'; why = '기 100% — 성운 축복'; }
      else if (canSkill && (bare || lowR < 0.72 || threat)) { pick = 'skill'; why = '보호막·공격력 버프'; }
      else if (a.guardCd <= 0 && (selfR <= 0.38 || (selfR <= 0.5 && threat))) { pick = 'guard'; why = '위험 — 전술 수비'; }
      else if (canSkill) { pick = 'skill'; why = '보호막 지원'; }
      else { pick = 'attack'; why = '기 부족 — 지원 공격'; }
    } else {
      /* 딜러 · 섭딜 */
      if (canSpecial) { pick = 'special'; why = weakTgt ? '약점 적에게 필살기!' : '기 100% — 필살기'; }
      else if (a.guardCd <= 0 && (selfR <= 0.4 || (threat && selfR <= 0.62))) {
        /* 체력이 위험하거나 강공격 예고를 맞으면 막기로 버팀 */
        pick = 'guard';
        why = threat ? '강공격 예고 + 체력 위험 — 막기' : '체력 40% 이하 — 막기';
        if (!threat && selfR > 0.32 && canSkill && weakTgt && Math.random() < 0.45) { pick = 'skill'; why = '약점 반격 — 고유 스킬'; }
        if (threat && selfR > 0.55 && canSkill && weakTgt && Math.random() < 0.35) { pick = 'skill'; why = '약점 반격 — 고유 스킬'; }
      } else if (canSkill) {
        var aoe = !!(sk.fx && sk.fx.dot && AOE_TYPES[sk.type]);
        if (aoe && foes.length > 1) { pick = 'skill'; why = '광역 고유 스킬'; }
        else if (weakTgt || foes.length === 1 || a.sp >= Math.min(100, sk.cost + 22)) { pick = 'skill'; why = weakTgt ? '약점 일치 — 고유 스킬' : '기 충분 — 고유 스킬'; }
        else { pick = 'attack'; why = '기 아끼며 강타'; }
      } else {
        pick = 'attack'; why = weakTgt ? '약점 일치 — 강타' : '강타';
      }
    }
    S.lastAuto = { round: S.round, who: a.name, pos: pos, pick: pick, why: why, target: tgt ? tgt.name : '' };
    if (!S.autoStats) S.autoStats = { attack: 0, guard: 0, skill: 0, special: 0 };
    S.autoStats[pick] = (S.autoStats[pick] || 0) + 1;
    if (!S.autoLog) S.autoLog = [];
    S.autoLog.push({ round: S.round, who: a.name, pos: pos, pick: pick, why: why, target: tgt ? tgt.name : '', targetIdx: S.target, hpPct: Math.round(selfR * 100), lowPct: Math.round(lowR * 100) });
    if (S.autoLog.length > 120) S.autoLog = S.autoLog.slice(-120);
    return pick;
  }

  function maybeAuto() {
    clearAuto();
    if (!autoOn || !S || S.over || S.busy) return;
    var a = S.allies[S.active];
    if (!a || !a.alive) return;
    autoTimer = T(function () {
      autoTimer = null;
      if (!autoOn || !S || S.over || S.busy) return;
      var k = autoPick();
      if (k) {
        /* 고른 타겟이 화면(적 카드 · HUD · 약점 일치 강조)에도 바로 반영 */
        try { refresh(); } catch (e) {}
        act(k);
      }
    }, TEMPO.autoWait);
  }

  /* ── 전투 진행 ───────────────────────────────────────────────────────── */
  function nextAllyIdx(from) {
    for (var i = from; i < S.allies.length; i++) if (S.allies[i].alive && !S.allies[i].acted) return i;
    return -1;
  }

  function beginTurn() {
    if (!S || S.over) return;
    /* 죽은 아군은 건너뜀 */
    var idx = nextAllyIdx(S.active);
    if (idx < 0) { S.active = S.allies.length; S.busy = true; refresh(); foeTurn(0); return; }
    S.active = idx;
    S.busy = false;
    var a = S.allies[idx];
    if (a.guardCd > 0 && !a.guardedThisAction) a.guardCd -= 1;
    a.guardedThisAction = false;
    if (!a.guarding) a.guardCd = Math.max(0, a.guardCd);
    renderNow();
    refresh();
    maybeAuto();          // 🤖 AUTO 가 켜져 있으면 이번 턴 행동을 예약
  }

  function targetsFor(kind, skill) {
    var alive = aliveFoes();
    if (!alive.length) return [];
    if (kind === 'skill' && skill && AOE_TYPES[skill.type]) return alive;
    var tgt = S.enemies[S.target];
    if (tgt && tgt.alive) return [tgt];
    S.target = S.enemies.indexOf(alive[0]);
    return [alive[0]];
  }

  function act(kind) {
    if (!S || S.over || S.busy) return;
    var a = S.allies[S.active];
    if (!a || !a.alive) return;
    if (S.tutorial) {
      if (!S.tutorial.allowAct || S.tutorial.frozen) return;
      if (kind !== 'attack' && kind !== 'skill') return;
    }
    if (kind === 'special' && a.sp < 100) return;
    if (kind === 'guard' && a.guardCd > 0) return;
    if (kind === 'skill' && (!a.skill || a.sp < a.skill.cost)) return;
    S.busy = true;
    bindButtons();

    var posA = posOf(a);
    S.lastActKind = kind;
    if (posA === 'support' || posA === 'healer') {
      hitFx(allyEl(a), kind === 'guard' ? 'shield' : 'aura');
      if (posA === 'support') actSupport(a, kind);
      else actHealer(a, kind);
      return;
    }

    if (kind === 'attack') { allyAttack(a); return; }
    if (kind === 'guard') {
      a.guarding = true; a.guardedThisAction = true; a.guardCd = 1;
      a.sp = Math.min(100, a.sp + 10);
      banner(ico('shield') + ' 막기 태세!', 'guard');
      popup(allyEl(a), ico('shield') + ' 방어', 'block');
      log(ico('shield') + ' <b>' + esc(a.name) + '</b> 방어 태세 — 다음 피해 50~60% 감소 · 기 +10', 'guard');
      refresh();
      T(function () { a.acted = true; finishAlly(); }, 660);
      return;
    }
    if (kind === 'skill') { allySkill(a); return; }
    allySpecial(a);
  }

  function followUp(a, target, dmgDone) {
    if (!S) return;
    var pct = S.bonus.followPct || 0;
    if (!pct || dmgDone <= 0) return;
    var tgt = target && target.alive ? target : aliveFoes()[0];
    if (!tgt) return;
    /* 💎 v209 — 추격타 피해 보정 (질풍의 추적자 4세트) */
    var fd = Math.max(1, Math.round(effAtk(a) * pct / 100 * (1 + Math.max(0, a.followDmg || 0) / 100)));
    var r = hurt(tgt, fd, { kind: 'crit', by: a });
    log(ico('target') + ' 섭딜 시너지 — 추격타 <b>' + r.dmg + '</b> 피해', 'crit');
    /* 섭딜 시너지: 적 방어 약화 */
    if (S.bonus.defDownPct) {
      tgt.defDown = { p: Math.max(S.bonus.defDownPct, tgt.defDown ? tgt.defDown.p : 0), t: 2 };
    }
  }

  function allyAttack(a) {
    var tg = targetsFor('attack');
    var target = tg[0];
    if (!target) { a.acted = true; finishAlly(); return; }
    var pos = posOf(a);
    var act = POS_ACTION[pos];
    var guarded = target.guarding;
    banner(act.atk + ' ' + esc(a.name) + '!');
    sfx('attack');
    var el = allyEl(a);
    if (el) { el.classList.remove('tb-dash'); void el.offsetWidth; el.classList.add('tb-dash'); }
    log(act.atk + ' <b>' + esc(a.name) + '</b>(' + posLabel(a) + ') → ' + esc(target.name));
    /* ⏱️ 선언 → 타격 사이 호흡 (누가 누구를 때리는지 읽을 틈) */
    T(function () {
      if (!S || S.over) return;
      var total = 0, absorbed = 0, critAny = false;
      hitFx(foeEl(target), pos === 'dealer' ? 'slash' : (pos === 'sub' ? 'ring' : 'star'));
      if (pos === 'dealer') quake();
      else if (pos === 'sub') flash();
      function tail() {
        if (!S || S.over) return;
        log('→ <b>' + fmt(total) + '</b> 피해' + (absorbed ? ' (' + ico('shield') + ' ' + absorbed + ' 흡수)' : '') +
          (critAny ? ' · ' + ico('bolt') + ' <b>치명타!</b>' : '') +
          (pos === 'dealer' ? ' · ' + ico('dagger') + ' 방어 20% 관통' : '') +
          (pos === 'sub' ? ' · ' + ico('wall') + ' 적 방어 -12%(2턴) · 아군 기 +4' : '') +
          (pos === 'support' ? ' · 아군 전체 기 +6' : '') +
          (pos === 'healer' ? ' · 아군 기 +3' : ''), (pos === 'dealer' || critAny) ? 'crit' : 'dmg');
        followUp(a, target, total);
        refresh();
        if (checkFoesDown()) return;
        T(function () { a.acted = true; finishAlly(); }, TEMPO.allyAfter);
      }
      if (pos === 'dealer') {
        var d = rollDmg(effAtk(a) * 1.18 * basicMul(a, S), effDef(target, 0.2));
        var cm = critRoll(a); if (cm > 1) { d = Math.round(d * cm); critAny = true; }
        if (guarded) d = Math.max(1, Math.round(d * 0.5));
        var r = hurt(target, d, { kind: guarded ? 'block' : (cm > 1 ? 'crit' : 'dmg'), by: a });
        total = r.dmg; absorbed = r.absorbed;
        a.sp = Math.min(100, a.sp + 14);
        tail();
        return;
      }
      if (pos === 'sub') {
        /* 🎯 2연타 — 한 대씩 조금씩 늦게 꽂혀 숫자를 읽을 수 있는 쫀득한 연격 */
        var d2 = rollDmg(effAtk(a) * 0.62 * basicMul(a, S), effDef(target));
        var cm2 = critRoll(a); if (cm2 > 1) { d2 = Math.round(d2 * cm2); critAny = true; }
        if (guarded) d2 = Math.max(1, Math.round(d2 * 0.6));
        var r2 = hurt(target, d2, { kind: cm2 > 1 ? 'crit' : 'dmg', by: a });
        total += r2.dmg; absorbed += r2.absorbed;
        T(function () {
          if (!S || S.over) return;
          if (target.alive) hitFx(foeEl(target), 'ring');
          var d3 = rollDmg(effAtk(a) * 0.62 * basicMul(a, S), effDef(target));
          var cm3 = critRoll(a); if (cm3 > 1) { d3 = Math.round(d3 * cm3); critAny = true; }
          var r3 = target.alive ? hurt(target, d3, { kind: cm3 > 1 ? 'crit' : 'dmg', by: a }) : { dmg: 0, absorbed: 0 };
          total += r3.dmg; absorbed += r3.absorbed;
          if (target.alive) target.defDown = { p: Math.max(12, target.defDown ? target.defDown.p : 0), t: 2 };
          spAll(4);
          a.sp = Math.min(100, a.sp + 10);
          tail();
        }, TEMPO.multiHit);
        return;
      }
      if (pos === 'support') {
        var d4 = rollDmg(effAtk(a) * 0.7 * basicMul(a, S), effDef(target));
        var cm4 = critRoll(a); if (cm4 > 1) { d4 = Math.round(d4 * cm4); critAny = true; }
        var r4 = hurt(target, d4, { kind: cm4 > 1 ? 'crit' : 'dmg', by: a });
        total = r4.dmg; absorbed = r4.absorbed;
        spAll(6);
        a.sp = Math.min(100, a.sp + 12);
      } else {
        var d5 = rollDmg(effAtk(a) * 0.6 * basicMul(a, S), effDef(target));
        var cm5 = critRoll(a); if (cm5 > 1) { d5 = Math.round(d5 * cm5); critAny = true; }
        var r5 = hurt(target, d5, { kind: cm5 > 1 ? 'crit' : 'dmg', by: a });
        total = r5.dmg; absorbed = r5.absorbed;
        var hl = healUnit(a, a.maxHp * 0.06);
        if (hl) log(ico('heal') + ' <b>' + esc(a.name) + '</b> 응급 처치 — HP <b>' + hl + '</b> 회복', 'heal');
        spAll(3);
        a.sp = Math.min(100, a.sp + 10);
      }
      tail();
    }, TEMPO.allyDeclare);
  }

  function allySkill(a) {
    var sk = a.skill, fx = sk.fx;
    a.sp = Math.max(0, a.sp - sk.cost);
    a.usedSkill = true;
    banner(ico('swirl') + ' ' + esc(sk.name) + '!', 'skill');
    log(ico('swirl') + ' <b>' + esc(a.name) + '</b> 고유 스킬 「' + esc(sk.name) + '」 발동! <i>' + esc(sk.label) + '</i>', 'skill');
    var el = allyEl(a);
    if (el) { el.classList.remove('tb-dash-big'); void el.offsetWidth; el.classList.add('tb-dash-big'); }
    T(function () {
      var tgts = targetsFor('skill', sk);
      var aoe = tgts.length > 1;
      var total = 0;
      hitFx(allyEl(a), 'aura');
      if (fx.dmgPct) {
        var pp = (a.perk && a.perk.perk) || {};
        var fxKind = skillFxKind(a, sk);
        hitChain(tgts, fxKind);                      // 🌊 광역은 적마다 조금씩 늦게 연쇄 이펙트
        var skCrit = false;
        tgts.forEach(function (t) {
          var raw = effAtk(a) * fx.dmgPct / 100 * (aoe ? 0.66 : 1) * (1 + Math.max(0, a.skillDmg || 0) / 100) * firstTurnMul(a, S);
          var d = rollDmg(raw, effDef(t, (fx.pierce || 0) + (pp.pierce || 0)));
          if (pp.crit) d = Math.round(d * 1.5);
          var cm = critRoll(a); if (cm > 1) { d = Math.round(d * cm); skCrit = true; }
          if (t.guarding && !fx.pierce && !pp.pierce) d = Math.max(1, Math.round(d * 0.5));
          var r = hurt(t, d, { kind: (fx.pierce || pp.crit || cm > 1) ? 'crit' : 'dmg', by: a });
          total += r.dmg;
          if (fx.dot) addDot(t, fx.dot, a);
          if (fx.vuln) t.vuln = { p: Math.max(fx.vuln.p, t.vuln ? t.vuln.p : 0), t: fx.vuln.turns };
          if (fx.weak) t.weak = { p: Math.max(fx.weak.p, t.weak ? t.weak.p : 0), t: fx.weak.turns };
        });
        log((aoe ? ico('impact') + ' 광역 ' : ico('impact') + ' ') + '<b>' + total + '</b> 피해!' + (aoe ? ' (적 ' + tgts.length + '명)' : '') + (skCrit ? ' ' + ico('bolt') + ' <b>치명타!</b>' : '') + (fx.pierce ? ' ' + ico('dagger') + ' 방어 관통' : ''));
        if (fx.healFromDmg && total > 0) {
          var hl = healUnit(a, total * fx.healFromDmg);
          if (hl) log(ico('blood') + ' 흡혈 — <b>' + hl + '</b> HP 회복', 'heal');
        }
        followUp(a, tgts[0], total);
      }
      if (fx.healPct) {
        var hv = healUnit(a, a.maxHp * fx.healPct / 100);
        if (hv) log(ico('heal') + ' <b>' + esc(a.name) + '</b> 최대 HP의 ' + fx.healPct + '%인 <b>' + hv + '</b> HP 회복', 'heal');
      }
      if (fx.shieldPct) {
        var sv = Math.max(1, Math.round(a.maxHp * fx.shieldPct / 100));
        addShield(a, sv);
        a.shieldT = Math.max(a.shieldT || 0, fx.shieldTurns || 2);
        popup(allyEl(a), ico('shield') + ' +' + sv, 'shield');
        log(ico('shield') + ' <b>' + esc(a.name) + '</b> 보호막 ' + sv + ' 생성 (' + a.shieldT + '턴)', 'shield');
      }
      if (fx.spGain) { a.sp = Math.min(100, a.sp + fx.spGain); log(ico('swirl') + ' 기(SP) +' + fx.spGain, 'buff'); }
      if (fx.atkUp) { a.atkUp = { p: Math.max(fx.atkUp.p, a.atkUp ? a.atkUp.p : 0), t: fx.atkUp.turns }; log(ico('sword') + ' 내 공격력 +' + fx.atkUp.p + '% (' + fx.atkUp.turns + '턴)', 'buff'); }
      if (fx.defUp) { a.defUp = { p: Math.max(fx.defUp.p, a.defUp ? a.defUp.p : 0), t: fx.defUp.turns }; log(ico('wall') + ' 내 방어력 +' + fx.defUp.p + '% (' + fx.defUp.turns + '턴)', 'buff'); }
      if (fx.counter) { a.counter = { p: fx.counter.p, t: fx.counter.turns }; log(ico('counter') + ' 반격 태세 — ' + fx.counter.turns + '턴간 피격 시 ' + fx.counter.p + '% 반격', 'counter'); }
      if (fx.dot && !fx.dmgPct) {
        tgts.forEach(function (t) { addDot(t, fx.dot, a); });
      }
      if (fx.dot) log(dotIcon(fx.dot.k) + ' <b>' + dotName(fx.dot.k) + '</b> ' + fx.dot.turns + '턴 부여!', 'dot');
      /* ⚔️🎯✨💚 포지션별 스킬 추가 효과 */
      var posS = posOf(a);
      if (posS === 'support') {
        var sh = 0;
        S.allies.forEach(function (x) {
          if (!x.alive) return;
          var v = Math.max(1, Math.round(x.maxHp * 0.12));
          addShield(x, v); x.shieldT = Math.max(x.shieldT || 0, 2); sh += v;
          x.atkUp = { p: Math.max(15, x.atkUp ? x.atkUp.p : 0), t: 2 };
        });
        spAll(8);
        log(ico('shield') + ' <b>' + esc(a.name) + '</b> 지원 — 아군 전체 보호막 <b>' + fmt(sh) + '</b> · 공격력 +15% (2턴) · 기 +8', 'shield');
      } else if (posS === 'healer') {
        var hv2 = healAll(7, { cleanse: true });
        if (hv2) log(ico('heal') + ' <b>' + esc(a.name) + '</b> 전체 회복 <b>' + fmt(hv2) + '</b> · 약화 해제', 'heal');
      } else if (posS === 'sub') {
        var t2 = tgts[0];
        if (t2 && t2.alive) t2.defDown = { p: Math.max(12, t2.defDown ? t2.defDown.p : 0), t: 2 };
        spAll(3);
        log(ico('target') + ' 섭딜 지원 — 적 방어 -12% (2턴) · 아군 기 +3', 'buff');
      }
      /* ⭐ 한정 특급 · ✨ +2강 — 스킬 후 다음 공격 1회 완전 무시 */
      var ignoreNext = (a.perk && a.perk.perk && a.perk.perk.ignoreNext) || a.dupe >= 2;
      if (ignoreNext) {
        a.dodge = Math.max(a.dodge || 0, 1);
        popup(allyEl(a), ico('pickup') + ' 무적', 'buff');
        log(ico('pickup') + ' 스킬 후 무적 — 다음 공격 1회 완전 무시', 'buff');
      }
      refresh();
      if (checkFoesDown()) return;
      T(function () { a.acted = true; finishAlly(); }, TEMPO.allyAfter);
    }, TEMPO.allyDeclare);
  }

  function allySpecial(a) {
    a.sp = 0;
    var pos = posOf(a);
    var el = allyEl(a);
    if (el) { el.classList.remove('tb-dash-big'); void el.offsetWidth; el.classList.add('tb-dash-big'); }
    var skU = a.skill;
    /* ⚡ 3.7초 풀스크린 필살기 컷인 → 임팩트 순간에 본 무대 타격으로 연결 */
    cutinFx({
      side: 'ally', pos: pos, card: a.card, enhance: a.enhance,
      title: (skU && skU.name) ? skU.name : '필살기',
      sub: a.name + ' · ' + posLabel(a) + ' 필살기',
      badge: '내 파티 · ALLY ULTIMATE'
    }, function () {
      if (!S || S.over) return;
      banner(ico('sparkle') + ' ' + esc(a.name) + ' 필살기!!', 'special');
      sfx('special');
      log(ico('sparkle') + ' <b>' + esc(a.name) + '</b>(' + posLabel(a) + ') 필살기 발동!', 'special');
      T(function () {
      if (pos === 'support') {
        hitFx(allyEl(a), 'shield');
        var sh = 0;
        S.allies.forEach(function (x) {
          if (!x.alive) return;
          var v = Math.max(1, Math.round(x.maxHp * 0.25));
          addShield(x, v); x.shieldT = Math.max(x.shieldT || 0, 3); sh += v;
          x.atkUp = { p: Math.max(25, x.atkUp ? x.atkUp.p : 0), t: 3 };
          x.defUp = { p: Math.max(15, x.defUp ? x.defUp.p : 0), t: 3 };
        });
        spAll(20);
        log(ico('sparkle') + ' <b>' + esc(a.name) + '</b> 지원 — 아군 보호막 <b>' + fmt(sh) + '</b> · 공격력 +25% · 방어 +15% (3턴) · 기 +20', 'shield');
      } else if (pos === 'healer') {
        hitFx(allyEl(a), 'aura');
        var hv = healAll(12, { cleanse: true, shieldPct: 8, shieldTurns: 2 });
        log(ico('sparkle') + ' <b>' + esc(a.name) + '</b> 대회복 — 아군 전체 <b>' + fmt(hv) + '</b> 회복 · 약화 해제 · 보호막 10%', 'heal');
      } else {
        var tg = targetsFor('special');
        var target = tg[0];
        if (!target) { a.acted = true; finishAlly(); return; }
        hitFx(foeEl(target), 'burst');
        flash(true); quake();
        var total = 0, absorbed = 0;
        if (pos === 'sub') {
          for (var i = 0; i < 3; i++) {
            var d = rollDmg(effAtk(a) * 1.05 * specialMul(a, S), effDef(target, 0.1));
            var cms = critRoll(a); if (cms > 1) d = Math.round(d * cms);
            var r = hurt(target, d, { kind: 'crit', by: a });
            total += r.dmg; absorbed += r.absorbed;
          }
          if (target.alive) target.defDown = { p: Math.max(18, target.defDown ? target.defDown.p : 0), t: 2 };
          log(ico('sparkle') + ' 3연격 — <b>' + fmt(total) + '</b> 피해 · 적 방어 -18%', 'crit');
        } else {
          var dmg = rollDmg(effAtk(a) * 2.6 * specialMul(a, S), effDef(target, 0.25));
          var cmd = critRoll(a); if (cmd > 1) dmg = Math.round(dmg * cmd);
          if (target.guarding) dmg = Math.round(dmg * 1.15);
          var r1 = hurt(target, dmg, { kind: 'crit', by: a });
          total = r1.dmg; absorbed = r1.absorbed;
          log(ico('sparkle') + ' 방어를 뚫고 <b>' + fmt(total) + '</b> 피해!' + (cmd > 1 ? ' ' + ico('bolt') + ' <b>치명타!</b>' : '') + (absorbed ? ' (' + ico('shield') + ' ' + absorbed + ' 흡수)' : ''), 'crit');
        }
        followUp(a, target, total);
      }
      refresh();
      if (checkFoesDown()) return;
      T(function () { a.acted = true; finishAlly(); }, 760);
      }, 140);
    });
  }

  function finishAlly() {
    if (!S || S.over) return;
    if (checkFoesDown()) return;
    /* v209 — 시련 기믹 등 맞춤 전투 후크 (아군 행동 종료) */
    try { if (S && S.custom && typeof S.custom.onAfterAllyAction === 'function') S.custom.onAfterAllyAction(S, S.allies[S.active], S.lastActKind || ''); } catch (e) {}
    /* 🎓 튜토리얼 — 같은 아군이 계속 행동하고 적 턴이 끼어들지 않습니다 */
    if (S.tutorial) {
      S.allies.forEach(function (a) { a.acted = false; });
      S.active = 0;
      if (S.tutorial.frozen) { S.busy = true; refresh(); return; }
      S.busy = false;
      beginTurn();
      return;
    }
    S.active += 1;
    /* ⏱️ 다음 턴 전환 호흡 — 방금 일어난 일(피해·강인성 변화)을 볼 틈을 주고 넘어갑니다 */
    S.busy = true;
    refresh();
    T(function () { if (S && !S.over) beginTurn(); }, TEMPO.allyNext);
  }

  /* ── 적 처리 ─────────────────────────────────────────────────────────── */
  function checkFoesDown() {
    if (!S || S.over) return false;
    if (aliveFoes().length) return false;
    /* 페이즈 클리어 */
    S.busy = true;
    refresh();
    if (S.phase + 1 >= S.diff.phases.length) {
      T(win, 900);
      return true;
    }
    T(function () { nextPhase(); }, 1200);
    return true;
  }

  function nextPhase() {
    if (!S || S.over) return;
    var diff = S.diff;
    S.phase += 1;
    S.enemies = buildPhaseFoes(S.phase);
    S.target = 0;
    S.round = 1;
    S.allies.forEach(function (a) { a.acted = false; a.guardCd = 0; });
    banner(ico('bolt') + ' Phase ' + (S.phase + 1) + ' / ' + S.diff.phases.length + ' 돌입!', 'warn');
    log(ico('bolt') + ' <b>Phase ' + (S.phase + 1) + ' / ' + S.diff.phases.length + '</b> 돌입 — 적 <b>' + S.enemies.length + '</b>명 등장!' +
      (S.enemies[0] && S.enemies[0].boss ? ' ' + ico('crown') + ' 보스 출현!' : ''), 'warn');
    renderFoes();
    flash(true);
    /* 🔥 보스 등장 · 각성 연출 — 오라 폭발 + 문구 */
    var phDef = (S.diff.phases && S.diff.phases[S.phase]) || {};
    var hasBoss = S.enemies.some(function (u) { return u && u.boss; });
    if (hasBoss) {
      if (phDef.label === '각성') awakenFx('각 성', 'AWAKENING');
      else awakenFx('보스 등장', 'BOSS PHASE');
    }
    var phEl = q('.pkb-bar .tb-phase');
    if (phEl) niText(phEl, ico('bolt') + ' PHASE ' + (S.phase + 1) + ' / ' + S.diff.phases.length);
    S.active = 0;
    beginTurn();
  }

  /** 🎯 적의 공격 대상 — 딜러만 노리지 않고 생존한 파티원 전체에 고르게 분산.
   *  최근 맞은 아군 · 같은 공세에서 이미 맞은 아군의 가중치를 낮추고, 막기 태세는 덜 노리며,
   *  빈사(30% 이하) 아군만 약간 더 노립니다. */
  function pickFoeTarget(allies) {
    if (!allies.length) return null;
    var volley = (S && S.volleyHits) || {};
    var weights = allies.map(function (x) {
      var w = 1 / (1 + (x.foeHits || 0) * 0.9);
      if (volley[x.uid]) w *= 0.28;
      var r = x.hp / Math.max(1, x.maxHp);
      if (r <= 0.3) w *= 1.4;
      if (x.guarding) w *= 0.55;
      return Math.max(0.05, w);
    });
    var sum = 0;
    weights.forEach(function (w) { sum += w; });
    var roll = Math.random() * sum;
    for (var k = 0; k < allies.length; k++) {
      roll -= weights[k];
      if (roll <= 0) return allies[k];
    }
    return allies[allies.length - 1];
  }

  function foeTurn(i) {
    if (!S || S.over) return;
    var alive = aliveFoes();
    if (i >= alive.length) { endRound(); return; }
    if (i === 0) S.volleyHits = {};
    S.foeIdx = i;
    var f = alive[i];
    var allies = aliveAllies();
    if (!allies.length) { lose(); return; }
    /* v209 — 시련 보스 기믹 등 맞춤 전투 후크 (적 행동 전) · 'skip' 반환 시 이번 적 행동을 건넜습니다 */
    if (S.custom && typeof S.custom.onBeforeFoeTurn === 'function') {
      var _skip = false;
      try { _skip = S.custom.onBeforeFoeTurn(S, f, i) === 'skip'; } catch (e) {}
      if (_skip) { refresh(); T(function () { if (S && !S.over) foeTurn(i + 1); }, 620); return; }
    }
    /* 대상 — 생존한 아군 4명에게 골고루 분산 (최근 피격 가중치 완화) */
    var target = pickFoeTarget(allies);
    if (!target) { lose(); return; }
    if (S.volleyHits) S.volleyHits[target.uid] = (S.volleyHits[target.uid] || 0) + 1;
    target.foeHits = (target.foeHits || 0) + 1;

    /* ⚡ 약점 격파 상태 — 이번 턴 행동 불가 후 강인성 재충전 */
    if (f.broken) {
      f.broken = false;
      f.toughness = f.maxToughness || 0;
      banner(ico('hourglass') + ' ' + esc(f.name) + ' 격파 — 행동 불가!', 'warn');
      log(ico('bolt') + ' <b>' + esc(f.name) + '</b> 격파 상태 — 이번 턴 행동 불가 · 강인성 재충전 (' + Math.round(f.maxToughness || 0) + ')', 'warn');
      popup(foeEl(f), ico('refresh') + ' 강인성 재충전', 'buff');
      refresh();
      T(function () { if (S && !S.over) foeTurn(i + 1); }, 620);
      return;
    }
    f.sp = Math.min(100, (f.sp || 0) + (f.spGain || 12));
    var useSkill = !!f.forceSkill || !!(f.skill && f.skillCd <= 0 && f.sp >= f.skill.cost && Math.random() < 0.55);
    if (useSkill && f.forceSkill) f.forceSkill = false;

    /* ⚡ 적 스킬·필살기 실행 본체 — 컷인 임팩트 순간에 이어집니다 */
    function fireFoeSkill() {
      if (!S || S.over) return;
      var tgt = target.alive ? target : aliveAllies()[0];
      if (!tgt) { lose(); return; }
      var sm = S.diff.skillMul || 1;
      if (fx.dmgPct) {
        var dmg = rollDmg(effAtk(f) * fx.dmgPct * sm / 100, effDef(tgt, fx.pierce || 0));
        dmg = Math.max(dmg, Math.round(tgt.maxHp * (f.boss ? 0.20 : 0.13)));
        hitFx(allyEl(tgt), fx.dot ? 'flame' : (fx.pierce ? 'beam' : 'slash2'));
        flash(true);
        var r = hurt(tgt, dmg, { kind: fx.pierce ? 'crit' : 'dmg', by: f });
        log(ico('impact') + ' <b>' + esc(tgt.name) + '</b> 에게 <b>' + r.dmg + '</b> 피해', 'dmg');
        if (S && S.foeTargetLog) S.foeTargetLog.push({ round: S.round, foe: f.name, target: tgt.name, uid: tgt.uid, kind: 'skill' });
        if (fx.dot) addDot(tgt, { k: fx.dot.k, p: fx.dot.p, turns: fx.dot.turns, maxHp: fx.dot.maxHp }, f);
      }
      if (fx.weak) { tgt.weak = { p: Math.max(fx.weak.p, tgt.weak ? tgt.weak.p : 0), t: fx.weak.turns }; }
      if (fx.vuln) { tgt.vuln = { p: Math.max(fx.vuln.p, tgt.vuln ? tgt.vuln.p : 0), t: fx.vuln.turns }; }
      if (fx.healPct) healUnit(f, f.maxHp * fx.healPct * sm / 100);
      if (fx.shieldPct) { f.shield += Math.max(1, Math.round(f.maxHp * fx.shieldPct * sm / 100)); f.shieldT = 2; }
      if (fx.atkUp) f.atkUp = { p: fx.atkUp.p, t: fx.atkUp.turns };
      refresh();
      checkAlliesDown();
      if (S && !S.over) T(function () { foeTurn(i + 1); }, TEMPO.foeAfter + 60);
    }

    if (useSkill) {
      f.sp = 0; f.skillCd = 3;
      var fx = f.skill.fx;
      /* 적·보스 필살기 풀스크린 컷인 — 보스는 페이즈마다 1번, 일반 적은 라운드당 1번 */
      var doCut = (f.boss && !f.cutShown) || (!f.boss && S.enemyCutRound !== S.round);
      if (doCut) {
        if (f.boss) f.cutShown = true;
        S.enemyCutRound = S.round;
      }
      var runFoeSkill = function () {
        if (!S || S.over) return;
        banner(ico('swirl') + ' ' + esc(f.name) + '의 「' + esc(f.skill.name) + '」!', 'skill');
        log(ico('swirl') + ' <b>' + esc(f.name) + '</b> 「' + esc(f.skill.name) + '」 발동!', 'skill');
        T(fireFoeSkill, TEMPO.foeDeclare);
      };
      if (doCut) {
        cutinFx({
          side: 'foe', boss: !!f.boss, card: f.card, enhance: 0,
          title: f.skill.name,
          sub: f.name + ' · ' + (f.boss ? '보스 필살기' : '적 필살기'),
          badge: f.boss ? '보스 필살기 · BOSS ULTIMATE' : '적 필살기 · ENEMY ULTIMATE'
        }, runFoeSkill);
      } else {
        runFoeSkill();
      }
      return;
    }

    banner(ico('ogre') + ' ' + esc(f.name) + '의 공격!');
    T(function () {
      if (!S || S.over) return;
      var tgt = target.alive ? target : aliveAllies()[0];
      if (!tgt) { lose(); return; }
      var guarded = tgt.guarding;
      var dmg = Math.round(rollDmg(effAtk(f), effDef(tgt)) * (S.foeMul || 1.15));
      /* 💥 어떤 경우에도 아군 HP가 실제로 깎이도록 최소 피해 보장 (보스는 더 강하게) */
      var floorDmg = Math.round(tgt.maxHp * (f.boss ? 0.15 : 0.09));
      dmg = Math.max(dmg, floorDmg);
      if (guarded) dmg = Math.max(1, Math.round(dmg * 0.5));
      hitFx(allyEl(tgt), guarded ? 'shield' : 'slash2');
      if (!guarded) flash();
      var r = hurt(tgt, dmg, { kind: guarded ? 'block' : 'dmg', by: f });
      if (!r || !r.dmg) {
        /* 🧯 어떤 경로로도 피해가 0 이면 직접 HP 를 깎아 '안 아픈 적'을 막습니다 */
        var forced = Math.max(1, Math.round(tgt.maxHp * (f.boss ? 0.15 : 0.09)));
        tgt.hp = Math.max(0, tgt.hp - forced);
        if (tgt.hp <= 0) tgt.alive = false;
        popup(allyEl(tgt), '-' + forced, 'dmg');
        refresh();
      }
      log((guarded ? ico('shield') + ' 막기 성공! ' : ico('ogre') + ' ') + '<b>' + esc(tgt.name) + '</b> ' + (guarded ? '피해 ' + r.dmg + '만 (50%↓)' : '<b>' + r.dmg + '</b> 피해'), guarded ? 'guard' : 'dmg');
      if (S && S.foeTargetLog) S.foeTargetLog.push({ round: S.round, foe: f.name, target: tgt.name, uid: tgt.uid, kind: 'attack' });
      if (guarded) { tgt.sp = Math.min(100, tgt.sp + 8); }
      tgt.guarding = false;                       // 막기는 한 번만 유효
      refresh();
      checkAlliesDown();
      if (S && !S.over) T(function () { foeTurn(i + 1); }, TEMPO.foeAfter + 60);
    }, TEMPO.foeDeclare);
  }

  function checkAlliesDown() {
    if (!S || S.over) return false;
    if (aliveAllies().length) return false;
    lose();
    return true;
  }

  /** 턴 종료 — 도트 · 버프 지속 · 시너지(힐러 회복 · 서포터 기 충전) */
  function tickUnit(u) {
    if (!u.alive) return;
    if (u.shieldT > 0) { u.shieldT -= 1; if (u.shieldT <= 0) { u.shield = 0; u.shieldT = 0; } }
    ['atkUp', 'defUp', 'weak', 'vuln', 'counter', 'defDown'].forEach(function (k) {
      if (u[k]) { u[k].t -= 1; if (u[k].t <= 0) u[k] = null; }
    });
    if (u.dots && u.dots.length) {
      var total = 0;
      u.dots.forEach(function (d) {
        var r = absorb(u, d.dmg);
        u.hp = Math.max(0, u.hp - r.dmg);
        total += r.dmg;
        d.turns -= 1;
      });
      u.dots = u.dots.filter(function (d) { return d.turns > 0; });
      if (total > 0) {
        popup(u.side === 'foe' ? foeEl(u) : allyEl(u), '-' + total, 'dot');
        log(ico('fire') + ' <b>' + esc(u.name) + '</b> 지속 피해 <b>' + total + '</b>', 'dot');
        if (u.hp <= 0) u.alive = false;
      }
    }
    if (u.side === 'foe' && u.skillCd > 0) u.skillCd -= 1;
  }

  function endRound() {
    if (!S || S.over) return;
    S.allies.forEach(function (a) { if (a.alive) a.guarding = false; });
    /* 최근 피격 기록 완화 — 다음 라운드에는 다시 고르게 노려지도록 */
    S.allies.forEach(function (a) { if (a.foeHits) a.foeHits = Math.round(a.foeHits * 0.45 * 100) / 100; });
    S.volleyHits = {};
    S.allies.forEach(tickUnit);
    S.enemies.forEach(tickUnit);
    /* ✨ +4강 — 매 턴 추격 (아군) */
    S.allies.forEach(function (a) {
      if (!a.alive || a.dupe < 4) return;
      var h = healUnit(a, a.maxHp * 0.06);
      if (h) log(ico('sparkle') + ' <b>' + esc(a.name) + '</b> +4강 — HP <b>' + h + '</b> 회복', 'heal');
      var t = aliveFoes()[0];
      if (t) {
        var d = Math.max(1, Math.round(effAtk(a) * 0.12));
        t.hp = Math.max(0, t.hp - d);
        if (t.hp <= 0) t.alive = false;
        popup(foeEl(t), '-' + d, 'dmg');
      }
    });
    /* 💚 힐러 시너지 · ✨ 서포터 시너지 */
    var b = S.bonus;
    if (b.healPct) {
      var healed = 0;
      S.allies.forEach(function (a) { if (a.alive) healed += healUnit(a, a.maxHp * b.healPct / 100); });
      if (healed) log(ico('heal') + ' 힐러 시너지 — 아군 전체 <b>' + healed + '</b> HP 회복', 'heal');
    }
    if (b.spPerTurn) {
      S.allies.forEach(function (a) { if (a.alive) a.sp = Math.min(100, a.sp + b.spPerTurn); });
      log(ico('sparkle') + ' 서포터 시너지 — 아군 기 +' + b.spPerTurn, 'buff');
    }
    /* 💎 v209 — 유물 세트: 매 턴 기 회복 (잔향의 성가 4세트) · 라운드 회복 (개화의 성소 4세트) */
    var extraSp = 0, extraRegen = 0;
    S.allies.forEach(function (a) { if (!a.alive) return; if (a.spPerTurn) { a.sp = Math.min(100, a.sp + a.spPerTurn); extraSp = Math.max(extraSp, a.spPerTurn); } if (a.regen) extraRegen = Math.max(extraRegen, a.regen); });
    if (extraSp) log(ico('sparkle') + ' 유물 세트 — 아군 기 +' + extraSp, 'buff');
    if (extraRegen) { var rh = 0; S.allies.forEach(function (a) { if (a.alive) rh += healUnit(a, a.maxHp * extraRegen / 100); }); if (rh) log(ico('heal') + ' 개화의 성소 — 아군 전체 <b>' + rh + '</b> HP 회복', 'heal'); }
    /* v209 — 시련 기믹 등 맞춤 전투 후크 (라운드 종료) */
    try { if (S && S.custom && typeof S.custom.onRoundEnd === 'function') S.custom.onRoundEnd(S); } catch (e) {}
    refresh();
    if (checkAlliesDown()) return;
    if (checkFoesDown()) return;
    /* 🎡 적 진영 선공 — 맨 앞의 적 선제 턴은 라운드로 세지 않고, 바로 아군 1번 턴으로 이어집니다 */
    if (S.preFoe) {
      S.preFoe = false;
      S.allies.forEach(function (a) { a.acted = false; a.guarding = false; });
      S.active = 0;
      S.foeIdx = 0;
      refresh();
      T(function () { if (S && !S.over) beginTurn(); }, 360);
      return;
    }
    S.round += 1;
    S.allies.forEach(function (a) { a.acted = false; });
    S.active = 0;
    log('— 라운드 ' + S.round + ' —', 'round');
    T(function () { if (S && !S.over) beginTurn(); }, 380);
  }

  /* ── 승패 ────────────────────────────────────────────────────────────── */
  function win() {
    if (!S || S.over) return;
    S.over = true;
    S.busy = true;
    /* 📖 스토리 · 🗼 던전 · 🐉 레이드 — 보상은 부르는 쪽이 직접 지급 */
    if (S.custom) {
      S.won = true;
      var out = null;
      try { out = S.custom.onWin ? S.custom.onWin(S) : null; } catch (e) { console.warn('adventure reward', e); }
      banner(ico('trophy') + ' 승리!', 'win');
      log(ico('trophy') + ' 승리! ' + ((out && out.log) || ''), 'win');
      refresh();
      sfx('win');
      T(function () { showOver(true, 0, out); }, 950);
      return;
    }
    var reward = S.diff.reward;
    B().addGems(reward);
    banner(ico('trophy') + ' 승리!', 'win');
    log(ico('trophy') + ' 승리! <i class="jade" aria-hidden="true"></i> +' + fmt(reward) + ' 은하옥', 'win');
    var names = S.allies.map(function (a) { return gl(a.card.grade) + ' ' + a.name; }).join(' · ');
    B().logActivity('battle',
      '⚔️ ' + S.diff.label + ' 배틀 승리 · 은하옥 +' + fmt(reward) + ' (' + S.diff.phases.length + '페이즈 · 파티 ' + S.allies.length + '인)',
      { diff: S.diff.label, card: S.allies[0] ? S.allies[0].name : '', grade: S.allies[0] ? S.allies[0].grade : '',
        level: S.allies[0] ? S.allies[0].level : 1, won: true, gems: reward, rounds: S.round, phases: S.diff.phases.length });
    B().recordResult('battle', { win: true, mode: B().modeLabel(S.diff.key), reward: reward });
    refresh();
    sfx('win');
    T(function () { showOver(true, reward); }, 950);
  }

  function lose() {
    if (!S || S.over) return;
    S.over = true;
    S.busy = true;
    banner(ico('skull') + ' 패배…', 'lose');
    log(ico('skull') + ' 파티가 쓰러졌습니다. 파티를 바꾸거나 난이도를 낮춰 다시 도전해 보세요!', 'lose');
    if (S.custom) {
      S.won = false;
      var lout = null;
      if (S.custom.onLose) { try { lout = S.custom.onLose(S); } catch (e) {} }
      refresh();
      sfx('lose');
      T(function () { showOver(false, 0, lout); }, 850);
      return;
    }
    B().logActivity('battle',
      '⚔️ ' + S.diff.label + ' 배틀 패배 · Phase ' + (S.phase + 1) + '/' + S.diff.phases.length,
      { diff: S.diff.label, won: false, gems: 0, rounds: S.round, phases: S.diff.phases.length });
    B().recordResult('battle', { win: false, mode: B().modeLabel(S.diff.key), reward: 0 });
    refresh();
    sfx('lose');
    T(function () { showOver(false, 0); }, 850);
  }

  function showOver(won, reward, out) {
    var ov = q('#tbOver');
    if (!ov) return;
    ov.hidden = false;
    var cfg = S && S.custom;
    if (cfg) {
      var lines = (out && out.lines) || [];
      ov.innerHTML =
        '<div class="bt-over-box ' + (won ? 'win' : 'lose') + '">' +
          '<span class="bt-over-emoji">' + (won ? ico('trophy') : ico('skull')) + '</span>' +
          '<h4>' + (won ? ((out && out.title) || '승리!') : '패배…') + '</h4>' +
          (won
            ? (lines.length ? '<ul class="adv-reward-list">' + lines.map(function (l) { return '<li>' + l + '</li>'; }).join('') + '</ul>' : '') +
              (out && out.epilogue ? '<p class="adv-epilogue">' + out.epilogue + '</p>' : '')
            : ((out && out.loseText) ? '<p class="bt-over-sub">' + out.loseText + '</p>' : '<p class="bt-over-sub">Phase ' + ((S.phase + 1) || 1) + ' / ' + (S.diff.phases.length || 1) + ' 에서 쓰러졌어요. 파티 포지션을 맞추고 카드를 키우면 훨씬 강해져요!</p>')) +
          '<div class="bt-over-actions">' +
            /* ⚡ 다음 스테이지 · 다음 층 — 있으면 가장 눈에 띄는 첫 버튼으로 */
            (won && out && out.nextLabel ? '<button class="solid-btn bt-over-next" id="tbNext" type="button">' + out.nextLabel + '</button>' : '') +
            '<button class="' + (won && out && out.nextLabel ? 'ghost-btn' : 'solid-btn') + '" id="tbBack" type="button">' + ico('home') + ' ' + (won ? '나가기' : '확인') + '</button>' +
            (cfg.hideAgain ? '' : '<button class="ghost-btn" id="tbAgain" type="button">' + ico('sword') + ' 다시 하기</button>') +
            (cfg.hideAgain ? '' : '<button class="ghost-btn" id="tbPartyBtn" type="button">' + ico('users') + ' 파티 편성</button>') +
          '</div>' +
        '</div>';
      var ag = q('#tbAgain');
      if (ag) ag.addEventListener('click', function () { if (cfg && typeof cfg.onAgain === 'function') { try { cfg.onAgain(); } catch (e) {} return; } startCustom(cfg); });
      var nx = q('#tbNext');
      if (nx) nx.addEventListener('click', function () {
        if (out && typeof out.onNext === 'function') { try { window.Sound && window.Sound.ui && window.Sound.ui('open'); } catch (e) {} out.onNext(); }
      });
      var pb = q('#tbPartyBtn'); if (pb) pb.addEventListener('click', function () { if (window.GachaParty) GachaParty.open(); });
      q('#tbBack').addEventListener('click', function () { if (cfg.onBack) cfg.onBack(); else renderPick(); });
      return;
    }
    ov.innerHTML =
      '<div class="bt-over-box ' + (won ? 'win' : 'lose') + '">' +
        '<span class="bt-over-emoji">' + (won ? ico('trophy') : ico('skull')) + '</span>' +
        '<h4>' + (won ? '승리!' : '패배…') + '</h4>' +
        (won
          ? '<p class="bt-over-reward"><i class="jade" aria-hidden="true"></i> +' + fmt(reward) + ' 은하옥 획득!</p>' +
            '<p class="bt-over-sub">' + S.diff.phases.length + '페이즈 완료 · 보유 <i class="jade" aria-hidden="true"></i> ' + fmt(B().state.gems) + '</p>'
          : '<p class="bt-over-sub">Phase ' + (S.phase + 1) + ' / ' + S.diff.phases.length + ' 에서 쓰러졌어요. 파티 포지션을 맞추면 훨씬 강해져요!</p>') +
        '<div class="bt-over-actions">' +
          '<button class="solid-btn" id="tbBack" type="button">' + ico('home') + ' 나가기</button>' +
          '<button class="ghost-btn" id="tbAgain" type="button">' + ico('sword') + ' 다시 하기</button>' +
          '<button class="ghost-btn" id="tbPartyBtn" type="button">' + ico('users') + ' 파티 편성</button>' +
        '</div>' +
      '</div>';
    q('#tbAgain').addEventListener('click', function () { startBattle(S.diff.key); });
    q('#tbPartyBtn').addEventListener('click', function () { if (window.GachaParty) GachaParty.open(); });
    q('#tbBack').addEventListener('click', function () { renderPick(); });
  }

  /* ── 화면: 출전 준비 (파티 · 난이도) ─────────────────────────────────── */
  function renderPick() {
    teardownSession();
    setBattleModal(false);
    mounted = true;
    var list = partyMembers();
    var bonus = partyBonus();
    var stamCur = B().stamina ? B().stamina() : 0;
    var stamMax = B().staminaMax || 100;
    var stamInf = !!(B().staminaInfinite && B().staminaInfinite());
    var stamTimer = '10분마다 +1';
    if (B().staminaTimerMs) {
      var nextMs = B().staminaTimerMs();
      if (nextMs > 0) {
        var stT = Math.max(0, Math.ceil(nextMs / 1000));
        var stP = function (n) { return (n < 10 ? '0' : '') + n; };
        stamTimer = stP(Math.floor(stT / 60)) + ':' + stP(stT % 60) + ' 후 +1';
      } else { stamTimer = '충전 정지(최대)'; }
    } else if (stamCur >= stamMax) stamTimer = '충전 정지(최대)';
    if (stamInf) stamTimer = '무한 (관리자)';
    var stamTxt = (B().staminaNum ? B().staminaNum() : (stamCur + '/' + stamMax));
    var cards = list.map(function (m, i) {
      var md = window.GachaParty ? GachaParty.meta(m.position) : { icon: ico('sword'), name: '딜러', color: '#ff9aa8' };
      var st = m.stats || B().stats(m.card, m.owned, 1, m.enh, m.card);
      return '<div class="tb-pick-slot' + (i === 0 ? ' is-leader' : '') + '" style="--p:' + md.color + '">' +
        '<span class="tb-pick-art" data-art="' + esc(m.id) + '"></span>' +
        '<b>' + esc(m.card.name) + '</b>' +
        '<span class="tb-pick-pos">' + md.icon + ' ' + md.name + (i === 0 ? ' · 리더' : '') + '</span>' +
        '<span class="tb-pick-stat">' + ico('heart') + fmt(st.hp) + ' ' + ico('sword') + fmt(st.atk) + '</span>' +
        '</div>';
    }).join('');

    var diffs = Object.keys(DIFFS).map(function (k) {
      var d = DIFFS[k];
      return '<button class="diff-btn ' + k + (pickDiff === k ? ' is-on' : '') + ((stamCur < d.cost && !stamInf) ? ' is-short' : '') + '" data-diff="' + k + '" data-stamina-cost="' + d.cost + '" type="button">' +
        '<span class="diff-head">' +
          '<b class="diff-name">' + d.label + '</b>' +
          '<em class="diff-reward">+' + fmt(d.reward) + '<i class="jade" aria-hidden="true"></i><small>은하옥</small></em>' +
        '</span>' +
        '<span class="diff-badges">' +
          '<span class="diff-cost">' + ico('stamina') + ' <b>-' + d.cost + '</b><small>번개</small></span>' +
          '<span class="diff-foe">' + d.phases.length + '페이즈 · 적 ' + d.phases.map(function (p) { return p.n; }).join(' → ') + '명</span>' +
        '</span>' +
        '<i class="diff-tip">' + d.tip + '</i>' +
        '</button>';
    }).join('');

    root.innerHTML =
      '<div class="tb-pick">' +
        '<div class="tb-pick-head">' +
          '<span class="tb-pick-icon">' + ico('sword') + '</span>' +
          '<div><h3>4인 파티로 카드 배틀</h3>' +
          '<p>' + ico('users') + ' 편성한 파티로 <b>여러 명의 적</b>과 싸워요. 난이도에 따라 <b>페이즈</b>가 늘어납니다.</p></div>' +
        '</div>' +
        '<div class="tb-stamina' + ((stamCur >= stamMax && !stamInf) ? ' is-full' : '') + (stamInf ? ' is-infinite' : '') + '" data-stamina-bar role="status" aria-label="번개 에너지">' +
          '<span class="tbs-ic" aria-hidden="true">' + ico('stamina') + '</span>' +
          '<span class="tbs-tx"><b>번개 에너지 <strong data-stamina-cur>' + stamTxt + '</strong></b>' +
            '<i data-stamina-timer>' + stamTimer + '</i></span>' +
          '<span class="tbs-rule">쉬움 -10 · 보통 -15 · 어려움 -20 · 10분마다 +1 (자동 최대 100 · 보상 최대 300)</span>' +
        '</div>' +
        B().playStatHtml('battle') +
        '<div class="tb-pick-partyhead">' +
          '<b>내 파티 <span>' + list.length + '인</span></b>' +
          '<button class="ghost-btn sm" id="tbPartyOpen" type="button">' + ico('users') + ' 파티 편성</button>' +
        '</div>' +
        '<div class="tb-pick-party">' + (cards || '<p class="empty-note">아직 보유한 카드가 없어요. 뽑기로 카드를 모아 보세요!</p>') + '</div>' +
        (window.GachaParty ? GachaParty.summaryHtml(bonus) : '') +
        '<p class="tb-pick-sub">난이도 선택 <span>이기면 즉시 은하옥 지급</span></p>' +
        '<div class="diff-grid">' + diffs + '</div>' +
        '<p class="tb-tip">' + ico('bulb') + ' <b>Phase</b>를 모두 넘기면 승리! 적 카드를 눌러 <b>타겟</b>을 바꾸고, ' + ico('fire') + '화상 ' + ico('droplet') + '출혈 ' + ico('poison') + '중독 계열 스킬은 <b>광역</b>으로 들어갑니다.</p>' +
      '</div>';

    qa('[data-art]').forEach(function (host) {
      var id = host.getAttribute('data-art');
      var c = B().card(id);
      if (!c) return;
      host.innerHTML = '';
      host.appendChild(B().buildCard(c, { enhance: B().enhLevel(id) }));
    });
    qa('[data-diff]').forEach(function (b) {
      b.addEventListener('click', function () { pickDiff = b.getAttribute('data-diff'); startBattle(pickDiff); });
    });
    var po = q('#tbPartyOpen');
    if (po) po.addEventListener('click', function () { if (window.GachaParty) GachaParty.open(); });
    if (B().staminaTickNow) B().staminaTickNow();
    if (B().updateStaminaUI) B().updateStaminaUI();
  }

  /* ── 전투 시작 ───────────────────────────────────────────────────────── */
  function startBattle(diffKey) {
    var diff = DIFFS[diffKey] || DIFFS.easy;
    var list = partyMembers();
    if (!list.length) { B().toast('출전할 카드가 없어요. 뽑기로 카드를 먼저 모아 주세요!', 'warn'); return; }
    /* ⚡ 번개 에너지 소모 — 실제 전투 돌입 시점에 쉬움 2 · 보통 3 · 어려움 4 (부족하면 시작하지 않고 안내) */
    var cost = diff.cost || 0;
    if (cost > 0 && B().spendStamina) {
      if (!B().spendStamina(cost)) {
        if (B().updateStaminaUI) B().updateStaminaUI();
        return;
      }
    }
    var bonus = partyBonus();
    clearAuto();
    S = {
      diff: diff, phase: 0, round: 1, active: 0, target: 0,
      over: false, busy: false, log: [], bonus: bonus, custom: null, auto: autoOn,
      autoStats: { attack: 0, guard: 0, skill: 0, special: 0 }, autoLog: [], foeTargetLog: [], volleyHits: {},
      foeMul: diff.foeMul || 1.15,
      allies: list.map(function (m, i) { return makeAlly(m, i, bonus); }),
      enemies: []
    };
    /* ✨ +1강 해금 — 전투 개시 기 +25 · 최대 HP 12% 보호막 (아군 전체) */
    S.allies.forEach(function (a) {
      if (a.dupe >= 1) { a.sp = Math.min(100, 25); a.shield = Math.max(1, Math.round(a.maxHp * 0.12)); a.shieldT = 99; }
      if (bonus.spStart) a.sp = Math.min(100, a.sp + bonus.spStart);
      if (a.spStart) a.sp = Math.min(100, a.sp + a.spStart);   // 💎 v209 유물/시너지 — 시작 기
      if (bonus.shieldPct) { addShield(a, Math.max(1, Math.round(a.maxHp * bonus.shieldPct / 100))); a.shieldT = Math.max(a.shieldT, 3); }
      if (a.shieldPct) { addShield(a, Math.max(1, Math.round(a.maxHp * a.shieldPct / 100))); a.shieldT = Math.max(a.shieldT, 3); }   // ✦ 별빛 각인 패시브 시작 보호막
    });
    S.enemies = buildPhaseFoes(0);
    renderArena();
    banner(diff.label + ' 배틀 시작!');
    log(ico('sword') + ' <b>' + diff.label + '</b> · Phase 1 / ' + diff.phases.length + ' — 적 <b>' + S.enemies.length + '</b>명 등장!', 'warn');
    if (bonus.count) log(ico('users') + ' 파티 시너지 — ' + [bonus.atkPct ? '딜러 피해 +' + bonus.atkPct + '%' : '', bonus.followPct ? '섭딜 추격 +' + bonus.followPct + '%' : '', bonus.spStart ? '서포터 기 +' + bonus.spStart : '', bonus.healPct ? '힐러 회복 ' + bonus.healPct + '%' : ''].filter(Boolean).join(' · '), 'buff');
    beginFirstTurn();
  }

  /* ── 🎓 약점 격파 튜토리얼 — 실제 인게임 아레나 그대로 ─────────────────
   *  · 내 파티(없으면 풀 카드)로 시작 · 리더는 반드시 딜러(강타 버튼)
   *  · 조준 중인 적의 약점에 리더 속성을 넣고 강인성 36 (강타 2방 = 격파)
   *  · 적 턴이 끼어들지 않고, 같은 아군이 계속 행동합니다 (finishAlly 분기) */
  function tutParty() {
    function posKey(m) {
      if (m && m.position) return m.position;
      try { return window.GachaParty ? GachaParty.of(m.card) : 'dealer'; } catch (e) { return 'dealer'; }
    }
    var list = partyMembers().slice(0, 4);
    var leader = null;
    list.forEach(function (m) { if (!leader && posKey(m) === 'dealer') leader = m; });
    if (!leader) {
      var owned = [];
      try { owned = (window.GachaParty && GachaParty.ownedList) ? GachaParty.ownedList(B()) : []; } catch (e) { owned = []; }
      owned.forEach(function (x) { if (!leader && x && x.card && posKey(x) === 'dealer') leader = x; });
    }
    if (!leader && list.length) leader = { id: list[0].id, card: list[0].card, owned: list[0].owned || 1, enh: list[0].enh || 0, position: 'dealer', stats: list[0].stats };
    if (!leader) {
      /* 아직 카드가 하나도 없는 계정 — 튜토리얼용으로 풀 카드를 빌려 씁니다 */
      var pool = (B().pool() || []).filter(function (c) { return c && !c.deleted && /^SSS\+?$/.test(c.grade); });
      if (!pool.length) pool = (B().pool() || []).filter(function (c) { return c && !c.deleted; });
      if (!pool.length) return [];
      leader = { id: pool[0].id, card: pool[0], owned: 1, enh: 0, position: 'dealer' };
      list = [leader];
    }
    var out = [leader];
    list.forEach(function (m) { if (out.length < 4 && m.card && m.card.id !== leader.card.id) out.push(m); });
    return out;
  }

  function startTutorial(cfg) {
    if (!breakOn() || !cfg || !cfg.panel) return false;
    BR = cfg.bridge || BR || window.GachaBattleBridge;
    if (!BR) return false;
    root = cfg.panel;
    mounted = true;
    var list = tutParty();
    if (!list.length) return false;
    var bonus = partyBonus();
    var lead = list[0];
    var leadKey = elemKeyOf({ card: lead.card });
    var others = (NC().ELEM_ORDER || []).filter(function (k) { return k !== leadKey; });
    var pool = (B().byGrade('SSS+') || []).filter(function (c) { return c && !c.deleted; });
    if (!pool.length) pool = (B().pool() || []).filter(function (c) { return c && !c.deleted; });
    var cardA = pool[0], cardB = pool[1] || pool[0];
    if (!cardA) return false;
    var foes = [
      { card: cardA, name: cardA.name, hpMul: 5.2, atkMul: 0.9, defMul: 1.0, boss: false, spGain: 12, skillCd: 2 },
      { card: cardB, name: cardB.name, hpMul: 4.6, atkMul: 0.9, defMul: 1.0, boss: false, spGain: 12, skillCd: 2 }
    ];
    clearAuto();
    autoOn = false;
    S = {
      diff: {
        key: 'custom', label: ico('bolt') + ' 약점 격파 튜토리얼', icon: ico('bolt'), reward: 0,
        phases: [{ foes: foes, label: '약점 격파 튜토리얼' }],
        hpMul: 1, atkMul: 1, bossHp: 1, bossAtk: 1, skillMul: 1, tip: ''
      },
      phase: 0, round: 1, active: 0, target: 0,
      over: false, busy: false, log: [], bonus: bonus, auto: false, foeMul: 1,
      custom: { label: ico('bolt') + ' 약점 격파 튜토리얼', phases: [{ foes: foes, label: '약점 격파 튜토리얼' }] },
      allies: [], enemies: [], tut: true,
      tutorial: { onEvent: cfg.onEvent || null, allowAct: false, frozen: false, broke: false, step: 1 }
    };
    S.allies = list.map(function (m, i) { return makeAlly(m, i, bonus); });
    S.allies.forEach(function (a) {
      a.sp = 0; a.shield = 0; a.shieldT = 0; a.dupe = 0;
    });
    S.enemies = buildPhaseFoes(0);
    /* 약점·강인성 고정 — 1번 적은 내 리더 속성이 약점, 2번 적은 다른 속성 */
    S.enemies.forEach(function (f, i) {
      if (!f) return;
      /* 강인성 54 — 강타(18) 기준 2~3번에 걸쳐 줄어드는 과정을 눈으로 확인 */
      f.toughness = 54; f.maxToughness = 54; f.broken = false;
      f.weaknesses = (i === 0) ? [leadKey].concat(others.slice(0, 2)) : others.slice(2, 5);
      if (!f.weaknesses.length) f.weaknesses = others.slice(0, 2);
      f.skillCd = 99; f.sp = 0;
    });
    renderArena();
    banner(ico('bolt') + ' 약점 격파 튜토리얼');
    log(ico('bolt') + ' <b>약점 격파 튜토리얼</b> — 내 속성과 적 약점이 일치하면 강인성이 깎입니다!', 'warn');
    beginFirstTurn();
    return true;
  }

  function tutorialSetStep(n) {
    if (!S || !S.tutorial) return;
    S.tutorial.step = n;
    S.tutorial.allowAct = (n >= 2) && !S.tutorial.broke && !S.tutorial.frozen;
    refresh();
  }

  /* ── 📖 스토리 · 🗼 던전 · 🐉 레이드 — 맞춤 적 전투 ─────────────────────
   *  cfg = { label, icon, phases: [{ foes: [{card, name, hpMul, atkMul, defMul, boss}] }],
   *          rewardText, tip, onWin(S) -> { lines:[], banner }, onLose(S), onBack() }
   *  보상 지급은 부르는 쪽(onWin)이 직접 처리합니다. */
  /** 🚀 v209 — 전용 파티(allies)로 출전할 때의 포지션 시너지 계산 */
  function bonusFromMembers(list) {
    var b = { count: list.length, atkPct: 0, followPct: 0, defDownPct: 0, spStart: 0, spPerTurn: 0, shieldPct: 0, healPct: 0, counts: { dealer: 0, sub: 0, support: 0, healer: 0 }, members: list };
    list.forEach(function (m) {
      var p = (m && m.position && b.counts[m.position] != null) ? m.position : (m && m.card && window.GachaParty ? GachaParty.of(m.card) : 'dealer');
      if (b.counts[p] == null) p = 'dealer';
      b.counts[p] += 1;
      if (p === 'dealer') b.atkPct += 15;
      else if (p === 'sub') { b.followPct += 12; b.defDownPct += 8; }
      else if (p === 'support') { b.spStart += 15; b.spPerTurn += 9; b.shieldPct += 12; }
      else if (p === 'healer') b.healPct += 8;
    });
    b.defDownPct = Math.min(24, b.defDownPct);
    b.atkPct = Math.min(60, b.atkPct);
    return b;
  }

  function startCustom(cfg) {
    if (!cfg || !cfg.phases || !cfg.phases.length) return false;
    /* v209 — 입장 비용(번개 등) 확인/차감 후크 — false 면 시작하지 않습니다 */
    if (typeof cfg.beforeStart === 'function') {
      var can = true;
      try { can = cfg.beforeStart(); } catch (e) { can = true; }
      if (!can) return false;
    }
    var list = (cfg.allies && cfg.allies.length) ? cfg.allies : partyMembers();
    if (!list.length) { B().toast('출전할 카드가 없어요. 뽑기로 카드를 먼저 모아 주세요!', 'warn'); return false; }
    var bonus = (cfg.allies && cfg.allies.length) ? bonusFromMembers(list) : partyBonus();
    var diff = {
      key: 'custom', label: cfg.label || '모험', icon: cfg.icon || ico('sword'), reward: 0,
      phases: cfg.phases, hpMul: 1, atkMul: 1, bossHp: 1, bossAtk: 1, skillMul: cfg.skillMul || 1,
      tip: cfg.tip || ''
    };
    clearAuto();
    S = {
      diff: diff, phase: 0, round: 1, active: 0, target: 0,
      over: false, busy: false, log: [], bonus: bonus, custom: cfg, auto: autoOn,
      autoStats: { attack: 0, guard: 0, skill: 0, special: 0 }, autoLog: [], foeTargetLog: [], volleyHits: {},
      foeMul: (cfg.foeMul || 1.2),
      allies: list.map(function (m, i) { return makeAlly(m, i, bonus); }),
      enemies: []
    };
    S.allies.forEach(function (a) {
      if (a.dupe >= 1) { a.sp = Math.min(100, 25); a.shield = Math.max(1, Math.round(a.maxHp * 0.12)); a.shieldT = 99; }
      /* 🚀 v209 — 전투 전용 보너스(탐사 축복·기물 / 시련 보정) */
      if (cfg.battleBonus) applyBattleBonus(a, cfg.battleBonus);
      if (bonus.spStart) a.sp = Math.min(100, a.sp + bonus.spStart);
      if (a.spStart) a.sp = Math.min(100, a.sp + a.spStart);   // 💎 v209 유물/시너지 — 시작 기
      if (bonus.shieldPct) { addShield(a, Math.max(1, Math.round(a.maxHp * bonus.shieldPct / 100))); a.shieldT = Math.max(a.shieldT, 3); }
      if (a.shieldPct) { addShield(a, Math.max(1, Math.round(a.maxHp * a.shieldPct / 100))); a.shieldT = Math.max(a.shieldT, 3); }   // ✦ 별빛 각인 패시브 시작 보호막
    });
    /* 🚀 v209 — 방 이동 시 남은 HP 비율 유지 (성운 탐사) */
    if (cfg.startHpPct) {
      S.allies.forEach(function (a) {
        var p = cfg.startHpPct[a.card && a.card.id];
        if (p == null) return;
        if (p <= 0) { a.alive = false; a.hp = 0; }
        else a.hp = Math.max(1, Math.min(a.maxHp, Math.round(a.maxHp * Math.min(1, Number(p) || 0))));
      });
    }
    S.enemies = buildPhaseFoes(0);
    renderArena();
    banner(diff.label + ' 시작!');
    log(ico('sword') + ' <b>' + diff.label + '</b> · Phase 1 / ' + diff.phases.length + ' — 적 <b>' + S.enemies.length + '</b>명 등장!', 'warn');
    if (bonus.count) log(ico('users') + ' 파티 시너지 — ' + [bonus.atkPct ? '딜러 피해 +' + bonus.atkPct + '%' : '', bonus.followPct ? '섭딜 추격 +' + bonus.followPct + '%' : '', bonus.spStart ? '서포터 기 +' + bonus.spStart : '', bonus.healPct ? '힐러 회복 ' + bonus.healPct + '%' : ''].filter(Boolean).join(' · '), 'buff');
    beginFirstTurn();
    return true;
  }

  /* ── 🎡 선공/후공 룰렛 — 모든 배틀 시작 직전━━━━━━━━━━━━━━━━━━━━━━━━━━━━
   *  내 파티 선공 → 리더(1번)부터 턴
   *  적 진영 선공 → 적 1번부터 선제 행동(라운드는 그대로 1) → 아군 턴 */
  function beginFirstTurn() {
    if (!S || S.over) return;
    S.busy = true;
    S.active = S.allies.length;
    refresh();
    /* 🎓 튜토리얼 — 룰렛 없이 바로 내 파티 선공으로 시작합니다 */
    if (S.tutorial) {
      S.first = 'ally'; S.preFoe = false; S.busy = false; S.active = 0;
      S.allies.forEach(function (a) { a.acted = false; });
      refresh();
      T(function () { if (S && !S.over) beginTurn(); }, 240);
      tutEmit('ready');
      return;
    }

    function apply(who) {
      if (!S || S.over) return;
      if (window.Sound && window.Sound.battle) { try { window.Sound.battle.start(); } catch (e) {} }
      S.first = who;
      if (who === 'foe') {
        S.preFoe = true;                       // 선제 적 턴 — 라운드를 올리지 않습니다
        S.busy = true;
        S.active = S.allies.length;
        banner(ico('ogre') + ' 적 진영 선공!', 'warn');
        log(ico('ogre') + ' <b>적 진영 선공</b> — 적이 먼저 움직입니다! ' + ico('siren'), 'warn');
        refresh();
        T(function () { if (S && !S.over) foeTurn(0); }, 420);
        return;
      }
      S.preFoe = false;
      S.busy = false;
      S.active = 0;
      S.allies.forEach(function (a) { a.acted = false; });
      var lead = S.allies[0];
      banner(ico('users') + ' 내 파티 선공!', 'buff');
      log(ico('users') + ' <b>내 파티 선공</b> — ' + (lead ? '<b>' + esc(lead.name) + '</b>부터 시작!' : '아군부터 시작!'), 'buff');
      refresh();
      T(function () { if (S && !S.over) beginTurn(); }, 320);
    }

    if (window.GachaRoulette) {
      window.GachaRoulette.play({ host: document.body })
        .then(apply)
        .catch(function () { apply(Math.random() < 0.5 ? 'ally' : 'foe'); });
      return;
    }
    apply(Math.random() < 0.5 ? 'ally' : 'foe');
  }

  function teardownSession() {
    clearAuto();
    clearTimers();
    /* 🎡 룰렛 · ⚡ 필살기 컷인이 떠 있는 채로 나가도 화면에 남지 않게 정리 */
    if (window.GachaRoulette && window.GachaRoulette.clear) { try { window.GachaRoulette.clear(); } catch (e) {} }
    if (window.GachaBattleFx && window.GachaBattleFx.dismiss) { try { window.GachaBattleFx.dismiss(); } catch (e) {} }
    S = null;
    hudUid = null; foeHudUid = null;
  }

  function leave() {
    setBattleModal(false);
    clearAuto();
    if (S && S.custom) {
      var cfg = S.custom;
      teardownSession();
      if (cfg.onBack) cfg.onBack(); else renderPick();
      return;
    }
    if (S && !S.over && S.round > 1) {
      /* 진행 중 나가기 — 패배로 기록하지 않고 조용히 나갑니다 */
      B().toast('배틀에서 나왔어요.');
    }
    renderPick();
  }

  function mount(panel, bridge) {
    BR = bridge;
    root = panel;
    mounted = true;
    renderPick();
  }
  function teardown() {
    teardownSession();
    setBattleModal(false);
    mounted = false;
    root = null;
  }

  window.GachaTeamBattle = {
    mount: mount, teardown: teardown, isActive: function () { return mounted; },
    start: function (k) { startBattle(k || 'easy'); },
    /* 📖 스토리 · 🗼 던전 · 🐉 레이드 — 맞춤 적 전투 시작 */
    startCustom: function (cfg) { return startCustom(cfg); },
    /* 🎓 약점 격파 튜토리얼 — 실제 아레나에서 진행 */
    startTutorial: function (cfg) { return startTutorial(cfg); },
    tutorialSetStep: tutorialSetStep,
    tutorialState: function () { return (S && S.tutorial) ? S.tutorial : null; },
    isTutorial: function () { return !!(S && S.tutorial); },
    endTutorial: function () { teardownSession(); setBattleModal(false); mounted = false; root = null; },
    diff: function (k) { return DIFFS[k]; },
    session: function () { return S; },
    force: function (opt) {
      if (!S || !opt) return;
      if (opt.allyHp != null && S.allies[0]) S.allies[0].hp = opt.allyHp;
      if (opt.foeHp != null) aliveFoes().forEach(function (f) { f.hp = opt.foeHp; });
      if (opt.sp != null && S.allies[S.active]) S.allies[S.active].sp = opt.sp;
      if (opt.auto != null) setAuto(!!opt.auto, true);
      if (opt.killPhase) aliveFoes().forEach(function (f) { f.hp = 0; f.alive = false; });
      refresh();
      if (opt.killPhase && !aliveFoes().length) checkFoesDown();   // 검증용 — 페이즈 전환까지 진행
    },
    setAuto: function (on) { setAuto(!!on); },
    isAuto: function () { return autoOn; },
    partyBonus: partyBonus,
    /* v209 — 시련 · 탐사 검증용 */
    forceLose: function () { if (S && !S.over) lose(); },
    aliveAllies: function () { return S ? S.allies.filter(function (a) { return a.alive; }).map(function (a) { return { id: a.card && a.card.id, name: a.name, hp: a.hp, maxHp: a.maxHp, sp: a.sp, shield: a.shield || 0, crit: a.crit, critDmg: a.critDmg, spd: a.spd, healBonus: a.healBonus, breakEff: a.breakEff, dr: a.dr, skillDmg: a.skillDmg, weakDmg: a.weakDmg, followDmg: a.followDmg, spPerTurn: a.spPerTurn, regen: a.regen }; }) : []; },
    critRoll: critRoll
  };
})();
