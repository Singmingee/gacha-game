/* =============================================================================
 *  data/breakthrough.js  ·  ✨ 전 카드 고유 돌파(강화) 효과
 * -----------------------------------------------------------------------------
 *  · 풀에 있는 모든 카드(★5 · SSS+ · SSS ~ E · 관리자 커스텀 카드)마다
 *    카드의 이름 · 속성 · 포지션 · 고유 스킬에 맞춘 돌파 효과를 만듭니다.
 *  · ★5 · SSS+ : +1강 ~ +10강 **매 단계**마다 효과가 쌓이고, +1/+3/+6/+10 에서
 *    카드만의 기믹이 열립니다 (픽업·상시 100% / 픽뚫 72%).
 *  · SSS 이하 : 매 단계 기본 성장 + +1/+3/+6/+10 주요 단계에서 고유 효과 해금.
 *  · 효과는 말로만 있는 게 아니라 실제 전투에 들어갑니다 —
 *      · 능력치(HP·공격·방어)  → Battle.stats (app.js)
 *      · 고유 스킬 수치(피해·회복·보호막·지속피해·기·관통) → GachaSkills.info
 *
 *  GachaBT.mods(card, enh)   누적 효과 수치
 *  GachaBT.stages(card)      +1 ~ +10 로드맵 (이름 · 설명 · 전투에서의 의미)
 *  GachaBT.statMul(card, enh) 능력치 배율
 *  GachaBT.applyFx(card, enh, fx)  고유 스킬 fx 에 반영
 * ========================================================================== */
(function (global) {
  'use strict';

  var ENH_MAX = 10;

  /* ── 등급 위계 ────────────────────────────────────────────────────────
   *  ★5 스페셜 > 픽업(한정)·상시 SSS+ > 픽뚫 SSS+ > SSS 이하
   *  픽뚫 SSS+ 는 기본 체급 75% + 돌파 계수 72% 로 픽업 SSS+ 를 넘지 못합니다. */
  var TIER = {
    star5:  { key: 'star5',  label: '★5 스페셜', stat: 2.2, dmg: 3.6, sig: 2.0, pierce: 0.16, every: true },
    pickup: { key: 'pickup', label: '픽업 ASTRA',  stat: 1.8, dmg: 3.0, sig: 1.7, pierce: 0.14, every: true },
    off:    { key: 'off',    label: '픽뚫 ASTRA',  stat: 1.3, dmg: 2.1, sig: 1.1, pierce: 0.09, every: true },
    normal: { key: 'normal', label: '일반',       stat: 1.0, dmg: 2.4, sig: 1.4, pierce: 0.10, every: false }
  };

  /* ── 속성별 결 ─────────────────────────────────────────────────────── */
  var ELEM = {
    fire:      { label: '화염', theme: '불꽃', ch: 'dot',    chName: '화상 피해',   what: '스킬이 남기는 화상 피해가 커져 매 턴 적을 갉아먹습니다.' },
    ice:       { label: '빙결', theme: '서리', ch: 'shield', chName: '보호막',      what: '보호막이 두꺼워져 큰 공격을 한 번 더 버팁니다.' },
    lightning: { label: '번개', theme: '번개', ch: 'sp',     chName: '기 회복',     what: '기를 더 빨리 모아 고유 스킬을 자주 씁니다.' },
    wind:      { label: '바람', theme: '질풍', ch: 'dmg',    chName: '스킬 위력',   what: '스킬 한 방의 피해가 커져 적을 더 빨리 녹입니다.' },
    quantum:   { label: '양자', theme: '양자', ch: 'vuln',   chName: '받는 피해 증가', what: '적이 받는 피해가 늘어 파티 전체 딜이 함께 오릅니다.' },
    imaginary: { label: '허수', theme: '환상', ch: 'heal',   chName: '회복량',      what: '회복량이 늘어 파티가 더 오래 버팁니다.' },
    physical:  { label: '물리', theme: '강철', ch: 'pierce', chName: '방어 관통',   what: '방어를 무시하는 피해가 늘어 단단한 적에게 강해집니다.' }
  };

  /* ── 포지션별 결 ───────────────────────────────────────────────────── */
  var POS = {
    dealer:  { label: '딜러',  ch: 'dmg',  what: '주력 딜이 올라 보스 체력을 빠르게 깎습니다.' },
    sub:     { label: '섭딜',  ch: 'dmg',  what: '보조 딜과 기 수급이 함께 올라 스킬 회전이 빨라집니다.' },
    support: { label: '서포터', ch: 'buff', what: '파티 공격·방어 강화 수치가 올라 아군 전체가 강해집니다.' },
    healer:  { label: '힐러',  ch: 'heal', what: '회복량이 올라 위기에서 파티를 살려냅니다.' }
  };

  /* ── 주요 카드 — 사람이 직접 쓴 돌파 기믹 이름 ─────────────────────── */
  var NAMED = {
    sssp_01:       { title: '천재의 각성',     keys: ['통찰의 시작', '별길 해석', '황태자급 마력', '천재의 완성'] },
    sssp_02:       { title: '반려의 맹세',     keys: ['서리의 인연', '북부의 수호', '늑대의 포효', '영원한 반려'] },
    sssp_vid_01:   { title: '무대의 주인공',   keys: ['첫 비트', '군무의 파동', '스포트라이트', '앙코르'] },
    sssp_fusion_01:{ title: '혜성 흑랑',       keys: ['일광의 인연', '혜성 강림', '이중 각성', '융합 완성'] },
    sssp_magical_01:{ title: '크로스 하트',    keys: ['변신 각성', '마법진 전개', '하트 가드', '마지막 주문'] },
    sssp_off_01:   { title: '무대 체질',       keys: ['손가락 하트', '열기 상승', '앵콜 무대', '무대 장악'] },
    sssp_off_02:   { title: '고양이단 결성',   keys: ['야옹', '개꿀잼', '단장 출두', '고양이단 총력전'] },
    sssp_off_03:   { title: '애정 공세',       keys: ['뽀뽀 준비', '피할 수 없음', '애정 폭발', '완전 포옹'] },
    sssp_off_04:   { title: '상담 개시',       keys: ['첫 질문', '핵심 파악', '해결 모드', '상담 종결'] },
    sssp_off_05:   { title: '키스권 발동',     keys: ['권면 확인', '유효기간', '사용 선언', '키스권 행사'] },
    sssp_off_06:   { title: '아따따 개화',     keys: ['푸히히', '에베베베', '피히히', '아따따 폭발'] },
    sssp_off_07:   { title: '자정의 약속',     keys: ['유리구두', '왕궁 입장', '자정 직전', '영원한 공주'] },
    sssp_off_08:   { title: '반려늑대',        keys: ['첫 울음', '북부의 밤', '무리 소집', '대공의 반려'] }
  };

  /* ── 로드맵 단계 이름 사다리 (주요 단계) ───────────────────────────── */
  var LADDER = ['각성', '심화', '연격', '공명', '폭발', '초월', '지배', '완성', '전설', '신화'];

  function gradeOrder(g) {
    var ORDER = ['E', 'D', 'C', 'B', 'A', 'S', 'SS', 'SSS', 'SSS+'];
    var i = ORDER.indexOf(g);
    if (i >= 0) return i;
    var m = /^★([1-5])$/.exec(String(g || ''));
    return m ? ORDER.length + Number(m[1]) - 1 : 0;
  }
  function clampEnh(e) { return Math.max(0, Math.min(ENH_MAX, Math.floor(Number(e) || 0))); }

  /** 등급 위계 — ★5 > 픽업·상시 SSS+ > 픽뚫 SSS+ > 일반 */
  function tierOf(card) {
    if (!card) return TIER.normal;
    if (card.grade === '★5') return TIER.star5;
    if (card.grade === 'SSS+') {
      var off = (typeof card.offBanner === 'boolean') ? card.offBanner : false;
      try { if (global.GachaEngine && global.GachaEngine.offBannerFor) off = !!global.GachaEngine.offBannerFor(card); } catch (e) {}
      /* 상시(bannerRole 'standard') 는 픽업과 동급, 픽뚫은 72% */
      if (off && card.bannerRole !== 'standard') return TIER.off;
      return TIER.pickup;
    }
    return TIER.normal;
  }

  /* 카드별 결정적 난수 (카드마다 수치가 조금씩 다르게) */
  function hashOf(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = (h * 16777619) >>> 0; }
    return h >>> 0;
  }
  function jitter(id, k, span) {
    var h = hashOf(id + '#' + k);
    return ((h % 1000) / 1000 - 0.5) * 2 * (span || 0.15);   // ±15%
  }

  function elemOf(card) {
    var k = card && card.element;
    return ELEM[k] || ELEM.physical;
  }
  function posOf(card) {
    if (card && POS[card.position]) return POS[card.position];
    /* 포지션이 비어 있으면 고유 스킬 타입으로 추정 */
    var t = '';
    try { t = (global.GachaSkills && GachaSkills.typeOf) ? GachaSkills.typeOf(card) : ''; } catch (e) {}
    if (t === 'heal') return POS.healer;
    if (t === 'shield' || t === 'buffDef' || t === 'buffAtk') return POS.support;
    return POS.dealer;
  }
  function skillNameOf(card) {
    try {
      var s = global.GachaSkills && GachaSkills.spec ? GachaSkills.spec(card) : null;
      if (s && s.name) return s.name;
    } catch (e) {}
    return (card && card.name ? card.name : '고유 스킬');
  }

  /* ── 단계별 수치 ─────────────────────────────────────────────────────── */
  function stageGain(card, tier, lv) {
    var j = jitter(card.id || card.name || '', lv, 0.14);
    var m = tier;
    var g = {
      stat: +(m.stat * (1 + j)).toFixed(2),
      dmg: +(m.dmg * (1 + j * 0.8)).toFixed(2),
      sig: +(m.sig * (1 - j * 0.5)).toFixed(2),
      pierce: 0
    };
    if (lv === 1) { g.pierce += m.pierce * 0.35; }
    if (lv === 3) { g.pierce += m.pierce * 0.45; g.dmg = +(g.dmg * 1.35).toFixed(2); }
    if (lv === 6) { g.dmg = +(g.dmg * 1.5).toFixed(2); g.stat = +(g.stat * 1.3).toFixed(2); }
    if (lv === 10) {
      g.dmg = +(g.dmg * 1.9).toFixed(2); g.stat = +(g.stat * 1.6).toFixed(2);
      g.pierce += m.pierce * 0.85;
    }
    return g;
  }

  /* ── 카드별 기믹 이름 (주요 단계) ───────────────────────────────────── */
  function keyNames(card, elem, pos) {
    var named = NAMED[card.id];
    if (named && named.keys) return named.keys;
    /* 자동 생성 — 카드의 속성 · 포지션 · 스킬 이름으로만 만들어도 카드마다 다릅니다 */
    var sk = skillNameOf(card);
    var shortSk = sk.length > 8 ? sk.slice(0, 8) : sk;
    return [
      elem.theme + ' 각성',
      '「' + shortSk + '」 심화',
      elem.theme + ' 연격',
      pos.label + '의 극의'
    ];
  }

  /* ── 설명 문장 ──────────────────────────────────────────────────────── */
  function pct(v) { return (Math.round(v * 10) / 10) + '%'; }

  function descOf(card, tier, elem, pos, lv, g) {
    var bits = [];
    var dmgSkill = (elem.ch === 'dmg' || elem.ch === 'pierce');
    if (g.stat) bits.push('능력치 +' + pct(g.stat));
    if (g.dmg) {
      bits.push((dmgSkill ? '스킬 위력 +' : '고유 스킬 +') + pct(g.dmg));
    }
    if (g.sig) {
      if (elem.ch === 'dot') bits.push('지속 피해 +' + pct(g.sig * 2));
      else if (elem.ch === 'shield') bits.push('보호막 +' + pct(g.sig * 1.6));
      else if (elem.ch === 'heal') bits.push('회복량 +' + pct(g.sig * 1.6));
      else if (elem.ch === 'sp') bits.push('기 회복 +' + Math.max(1, Math.round(g.sig * 0.6)));
      else if (elem.ch === 'vuln') bits.push('적 받는 피해 +' + pct(g.sig * 1.2));
      else if (elem.ch === 'pierce') bits.push('방어 관통 +' + pct(g.sig * 1.1));
      else bits.push('추가 피해 +' + pct(g.sig));
    }
    if (g.pierce > 0.02) bits.push('방어 ' + pct(g.pierce * 100) + ' 무시');
    if (pos.ch === 'buff' && lv >= 3) bits.push('파티 강화 +' + pct(g.sig * 0.9));
    return bits.join(' · ');
  }

  function whatOf(elem, pos, lv, tier) {
    var out = [];
    if (lv === 1) out.push(pos.what);
    else if (lv === 3) out.push(elem.what);
    else if (lv === 6) out.push('스킬 한 방의 무게가 확 달라집니다 — ' + elem.what);
    else if (lv === 10) out.push('이 단계에서 카드가 완성됩니다 — ' + pos.what + ' ' + elem.what);
    else out.push(elem.what);
    if (tier.key === 'off') out.push('(픽뚫 ASTRA 는 상승폭이 72% 로 절제되어 있습니다)');
    return out.join(' ');
  }

  /* ── 카드 스펙 (캐시) ────────────────────────────────────────────────── */
  var CACHE = {};
  function specOf(card) {
    if (!card) return null;
    var key = (card.id || card.name || '?') + '|' + (card.grade || '') + '|' + (card.element || '') + '|' + (card.position || '') + '|' + (card.offBanner ? 1 : 0);
    if (CACHE[key]) return CACHE[key];

    var tier = tierOf(card);
    var elem = elemOf(card);
    var pos = posOf(card);
    var names = keyNames(card, elem, pos);
    var sk = skillNameOf(card);
    var named = NAMED[card.id];
    var keyLv = tier.every ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] : [1, 3, 6, 10];

    var stages = [];
    for (var lv = 1; lv <= ENH_MAX; lv++) {
      var g = stageGain(card, tier, lv);
      var isKey = keyLv.indexOf(lv) >= 0;
      var title;
      if (lv === 10) title = (named ? named.keys[3] : names[3]) + ' · 완성';
      else if (lv === 1) title = named ? named.keys[0] : names[0];
      else if (lv === 3) title = named ? named.keys[1] : names[1];
      else if (lv === 6) title = named ? named.keys[2] : names[2];
      else title = (named ? named.title : elem.theme) + ' +' + lv + '단';
      if (!isKey) title = '기본 성장 +' + lv;
      stages.push({
        lv: lv,
        key: isKey,
        title: title,
        desc: descOf(card, tier, elem, pos, lv, g),
        what: isKey ? whatOf(elem, pos, lv, tier) : (elem.what),
        gains: g
      });
    }

    /* 요약 — 목록 · 도감 배지용 한 줄 */
    var maxG = stageGain(card, tier, 10);
    var summary = (named ? named.title : elem.theme + ' ' + pos.label) + ' · +10 시 스킬 위력 +' + Math.round(maxG.dmg) + '%';

    var spec = {
      tier: tier.key, tierLabel: tier.label, every: !!tier.every,
      elem: elem, pos: pos, skillName: sk,
      stages: stages, summary: summary,
      title: named ? named.title : elem.theme + ' ' + pos.label
    };
    CACHE[key] = spec;
    return spec;
  }

  /* ── 누적 수치 ───────────────────────────────────────────────────────── */
  function mods(card, enh) {
    var spec = specOf(card);
    var e = clampEnh(enh);
    var out = { stat: 0, dmg: 0, dot: 0, shield: 0, heal: 0, sp: 0, vuln: 0, pierce: 0, buff: 0, sig: 0, sigCh: spec ? spec.elem.ch : 'dmg' };
    if (!spec) return out;
    for (var i = 1; i <= e; i++) {
      var g = spec.stages[i - 1].gains;
      out.stat += g.stat;
      out.dmg += g.dmg;
      out.sig += g.sig;
      out.pierce += g.pierce;
    }
    var ch = spec.elem.ch;
    if (ch === 'dot') out.dot = out.sig * 2;
    else if (ch === 'shield') out.shield = out.sig * 1.6;
    else if (ch === 'heal') out.heal = out.sig * 1.6;
    else if (ch === 'sp') out.sp = Math.max(0, Math.round(out.sig * 0.6));
    else if (ch === 'vuln') out.vuln = out.sig * 1.2;
    else if (ch === 'pierce') out.pierce += out.sig * 1.1 / 100 * 0.0 + out.sig * 0.011;
    else out.dmg += out.sig;
    if (spec.pos.ch === 'buff') out.buff = out.sig * 0.9;
    return out;
  }

  function statMul(card, enh) {
    var m = mods(card, enh);
    var k = 1 + (m.stat || 0) / 100;
    return { hp: k, atk: k, def: k, pct: (m.stat || 0) };
  }

  /** 고유 스킬 fx 에 돌파 효과를 실제로 반영 (데미지·회복·보호막·지속피해·기·관통) */
  function applyFx(card, enh, fx) {
    if (!fx) return fx;
    var e = clampEnh(enh);
    if (!e) return fx;
    var m = mods(card, e);
    var spec = specOf(card);
    var hasDmg = (fx.dmgPct || 0) > 0;

    if (hasDmg) fx.dmgPct += Math.round(m.dmg);
    if (fx.healPct) fx.healPct += Math.round(m.heal + m.sig * 0.6);
    else if (fx.healFromDmg) fx.healFromDmg = Math.min(0.9, fx.healFromDmg + m.heal / 400);
    if (fx.shieldPct) fx.shieldPct += Math.round(m.shield + m.sig * 0.5);
    if (fx.dot) fx.dot.p = Math.round(fx.dot.p * (1 + m.dot / 100));
    if (fx.spGain) fx.spGain += m.sp;
    if (fx.vuln) fx.vuln.p += Math.round(m.vuln);
    if (fx.atkUp) fx.atkUp.p += Math.round(m.buff);
    if (fx.defUp) fx.defUp.p += Math.round(m.buff * 0.8);
    if (fx.weak) fx.weak.p += Math.round(m.vuln * 0.7);
    if (fx.counter) fx.counter.p += Math.round(m.sig * 0.8 + m.buff);
    if (hasDmg) {
      var pf = Math.min(0.85, (fx.pierce || 0) + m.pierce);
      if (pf > 0) fx.pierce = Math.round(pf * 100) / 100;
    }
    /* 피해 스킬이 아니면 남는 딜 보정을 대표 수치로 돌립니다 */
    if (!hasDmg) {
      if (fx.healPct) fx.healPct += Math.round(m.dmg * 0.4);
      else if (fx.shieldPct) fx.shieldPct += Math.round(m.dmg * 0.4);
      else if (fx.atkUp) fx.atkUp.p += Math.round(m.dmg * 0.5);
      else if (fx.defUp) fx.defUp.p += Math.round(m.dmg * 0.5);
    }
    fx.bt = { tier: spec ? spec.tier : 'normal', enh: e };
    return fx;
  }

  /* ── UI 도우미 ───────────────────────────────────────────────────────── */
  function stages(card) { var s = specOf(card); return s ? s.stages : []; }
  function spec(card) { return specOf(card); }
  function stageAt(card, lv) {
    var s = specOf(card);
    if (!s) return null;
    return s.stages[clampEnh(lv) - 1] || null;
  }
  function unlockedCount(card, enh) {
    var e = clampEnh(enh);
    var s = specOf(card);
    if (!s) return 0;
    var n = 0;
    for (var i = 0; i < e; i++) if (s.stages[i].key) n++;
    return n;
  }

  global.GachaBT = {
    ENH_MAX: ENH_MAX,
    TIER: TIER,
    tierOf: function (c) { return tierOf(c).key; },
    tierLabel: function (c) { return tierOf(c).label; },
    spec: spec,
    stages: stages,
    stageAt: stageAt,
    mods: mods,
    statMul: statMul,
    applyFx: applyFx,
    unlockedCount: unlockedCount,
    summary: function (c) { var s = specOf(c); return s ? s.summary : ''; },
    titleOf: function (c) { var s = specOf(c); return s ? s.title : ''; }
  };
})(typeof window !== 'undefined' ? window : globalThis);
