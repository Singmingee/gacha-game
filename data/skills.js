/* =============================================================================
 *  data/skills.js  ·  🌀 전 카드 고유 스킬 (이름 · 능력 타입 · 수치) + 강화 연동 계산
 * -----------------------------------------------------------------------------
 *  · 카드 102장 전원(E · D · C · B · A · S · SS · SSS · SSS+)이 각자 고유 스킬 1개.
 *  · 능력 타입 14종: 강타 · 관통 · 흡혈 · 회복 · 보호막 · 화상 · 출혈 · 중독 ·
 *                    공격 강화 · 방어 강화 · 적 약화 · 받는 피해 증가 · 기 충전 · 반격
 *  · 등급 밸런스: E(수치 매우 약함) → SSS+ (수치 최강 · 부가 효과 다중)
 *  · ⚡ 강화(+0~+10) 연동: 위력 +8%/강, 3·6·9강마다 지속 +1턴, 3강마다 기 소모 -1
 *  · SSS+ 성능 차등 유지: 픽뚫 SSS+ 는 스킬 위력도 88% (roleMul) — SSS·SS·S 보다 확실히 강함
 *
 *  새 카드(관리자 customCards)는 표에 없어도 id 해시로 타입·이름·수치를 자동 생성합니다.
 * ========================================================================== */
(function (global) {
  'use strict';

  /* ── 능력 타입 메타 ─────────────────────────────────────────────────── */
  var TYPES = {
    strike:  { label: '강타',           icon: ico('impact'), color: '#ff8a9a', tag: '단일 강타 피해' },
    pierce:  { label: '관통',           icon: ico('dagger'), color: '#ffc46b', tag: '방어 무시 피해' },
    drain:   { label: '흡혈',           icon: ico('blood'), color: '#ff6f9c', tag: '피해 + 회복' },
    heal:    { label: '회복',           icon: ico('heal'), color: '#6ee7a8', tag: '아군 회복' },
    shield:  { label: '보호막',         icon: ico('shield'), color: '#8fd4ff', tag: '피해 흡수' },
    burn:    { label: '화상',           icon: ico('fire'), color: '#ff9a5a', tag: '지속 피해' },
    bleed:   { label: '출혈',           icon: ico('droplet'), color: '#ff5f6d', tag: '지속 피해' },
    poison:  { label: '중독',           icon: ico('poison'), color: '#a6e34d', tag: '지속 피해' },
    buffAtk: { label: '공격 강화',      icon: ico('sword'), color: '#ffb03a', tag: '내 공격력 ↑' },
    buffDef: { label: '방어 강화',      icon: ico('wall'), color: '#7fc4ff', tag: '내 방어력 ↑' },
    weaken:  { label: '적 약화',        icon: ico('debuff'), color: '#b48cff', tag: '적 공격력 ↓' },
    vuln:    { label: '받는 피해 증가', icon: ico('target'), color: '#ff7ad0', tag: '적 방어 ↓' },
    sp:      { label: '기 충전',        icon: ico('swirl'), color: '#9ef0ff', tag: '기(SP) 회복' },
    counter: { label: '반격',           icon: ico('counter'), color: '#ffd166', tag: '피격 반격' }
  };

  /* ── 등급별 기본 계수 (표에 없는 카드 자동 생성 · 밸런스 기준) ────────── */
  var GRADE_BASE = {
    'E':    { p: 50,  t: 1 },
    'D':    { p: 62,  t: 2 },
    'C':    { p: 78,  t: 2 },
    'B':    { p: 96,  t: 2 },
    'A':    { p: 116, t: 2 },
    'S':    { p: 150, t: 3 },
    'SS':   { p: 158, t: 3 },
    'SSS':  { p: 215, t: 3 },
    'SSS+': { p: 275, t: 4 },
    /* 🌟 Special Warp 별 등급 (★1~★5) — ★5 는 SSS+ 보다 한 단계 더 강합니다 */
    '★1': { p: 116, t: 2 },
    '★2': { p: 150, t: 3 },
    '★3': { p: 200, t: 3 },
    '★4': { p: 250, t: 4 },
    '★5': { p: 320, t: 4 }
  };

  /* ── 🌀 카드 고유 스킬 표 (102장 전원) ──────────────────────────────────
   *  id     : data/pool.js 의 카드 id
   *  name   : 고유 스킬 이름 (카드마다 다름)
   *  type   : 위 TYPES 의 키
   *  p      : 기준 수치(%) — 공격 피해 · 회복 · 보호막 · 버프/디버프 % · 기 충전량
   *  t      : 지속 턴 (즉발형은 생략)
   *  extras : 상위 등급 부가 효과 (dot · heal · buff · weaken · vuln · counter · drain · sp)
   * -------------------------------------------------------------------- */
  var SKILLS = {
    /* ═══════════ SSS+ · 12장 — 최강 고유 스킬 (다중 효과) ═══════════ */
    sssp_01:  { name: '천재 마법식 · 별의 붕괴',      type: 'burn',   p: 130, t: 4, extras: { drain: 0.3, vuln: { p: 20, t: 2 } } },
    sssp_02:  { name: '반려용의 하늘 포효',            type: 'strike', p: 310,      extras: { weaken: { p: 25, t: 2 } } },
    sssp_vid_01: { name: '2초의 합 · 듀오 댄스',        type: 'strike', p: 250,      extras: { buff: { k: 'atk', p: 30, t: 3 } } },
    sssp_off_01: { name: '워터밤 하트 캐논',            type: 'strike', p: 285,      extras: { vuln: { p: 22, t: 2 } } },
    sssp_off_02: { name: '개꿀쌉야르 고양이단 습격',    type: 'bleed',  p: 72, t: 4, extras: { heal: 14 } },
    sssp_off_03: { name: '피할 수 없는 뽀뽀 러시',      type: 'drain',  p: 275,      extras: { shield: { p: 18, t: 2 } } },
    sssp_off_04: { name: '지금 바로 상담이 필요합니다', type: 'weaken', p: 45, t: 3,  extras: { heal: 30 } },
    sssp_off_05: { name: '유효기간 2099 키스권',        type: 'heal',   p: 42, t: 3,  extras: { buff: { k: 'atk', p: 35, t: 3 } } },
    sssp_off_06: { name: '에베베베 피히',               type: 'poison', p: 52, t: 4,  extras: { vuln: { p: 18, t: 2 } } },
    sssp_off_07: { name: '자정의 유리구두',             type: 'pierce', p: 300,      extras: { counter: { p: 60, t: 2 } } },
    sssp_off_08: { name: '반려늑대의 추격',             type: 'strike', p: 280,      extras: { dot: { k: 'bleed', p: 45, t: 3 } } },
    sssp_fusion_01: { name: '혜성 흑랑 · 일광의 인연',   type: 'pierce', p: 320,      extras: { dot: { k: 'burn', p: 40, t: 3 }, buff: { k: 'atk', p: 30, t: 3 }, vuln: { p: 18, t: 2 } } },
    /* 🎀 교정의 마법소녀 — 모든 시선을 한 몸에 끌어모으는 수호형 (보호막 + 반격 태세 + 방어 강화) */
    sssp_magical_01: { name: '크로스 하트 가드',        type: 'shield', p: 46, t: 3, extras: { counter: { p: 105, t: 3 }, heal: 18, buff: { k: 'def', p: 30, t: 3 } } },

    /* ═══════════ SSS · 2장 ═══════════ */
    sss_01:   { name: '황태자의 명령',                  type: 'strike', p: 215,      extras: { weaken: { p: 22, t: 3 } } },
    sss_06:   { name: '무한 환술 · 만화경',             type: 'vuln',   p: 34, t: 3,  extras: { dot: { k: 'burn', p: 20, t: 3 } } },

    /* ═══════════ SS · 76장 ═══════════ */
    a_06: { name: '박자 세기 워밍업',       type: 'sp',      p: 26 },
    a_07: { name: '행복 두 배 보너스',      type: 'buffAtk', p: 16, t: 3 },
    a_08: { name: '3대 밸런스 강타',        type: 'strike',  p: 150 },
    a_09: { name: '말간 안경 집중',         type: 'vuln',    p: 12, t: 3 },
    a_10: { name: '교실 모험 개시',         type: 'strike',  p: 152 },
    a_11: { name: '동아리 연대 지원',       type: 'buffDef', p: 18, t: 3 },
    a_12: { name: '특종 헤드라인',          type: 'weaken',  p: 15, t: 3 },
    a_13: { name: '수업 중 우주여행',       type: 'poison',  p: 34, t: 3 },
    a_14: { name: '흔들림 보정 샷',         type: 'pierce',  p: 148 },
    a_15: { name: '리프라이즈 재촬영',      type: 'heal',    p: 20, t: 2 },
    b_01: { name: '눈맞춤 록온',            type: 'vuln',    p: 14, t: 2 },
    b_02: { name: '무표정 압박',            type: 'weaken',  p: 13, t: 3 },
    b_03: { name: '천장 경악 외침',         type: 'strike',  p: 156 },
    b_04: { name: '오리 입술 돌격',         type: 'strike',  p: 146 },
    b_05: { name: '함박웃음 회복',          type: 'heal',    p: 18, t: 2 },
    b_06: { name: '2호 밸런스 연타',        type: 'strike',  p: 147 },
    b_07: { name: '털썩 방어 태세',         type: 'shield',  p: 17, t: 2 },
    b_08: { name: '깜짝 사이드 어택',       type: 'strike',  p: 158 },
    b_09: { name: '칠판 앞 회피',           type: 'counter', p: 72, t: 2 },
    b_10: { name: '게이머 집중력',          type: 'buffAtk', p: 18, t: 3 },
    b_11: { name: '무념무상 한숨',          type: 'weaken',  p: 12, t: 3 },
    b_12: { name: '옆태 스캔',              type: 'pierce',  p: 145 },
    c_03: { name: '여신의 시선',            type: 'weaken',  p: 16, t: 3 },
    c_04: { name: '창밖 응시',              type: 'vuln',    p: 13, t: 2 },
    c_05: { name: '달러 사인 번쩍',         type: 'strike',  p: 152 },
    c_06: { name: '볼따구 압박',            type: 'strike',  p: 144 },
    c_07: { name: '도도한 내려보기',        type: 'weaken',  p: 17, t: 3 },
    c_08: { name: '무난한 미소',            type: 'heal',    p: 17, t: 2 },
    c_09: { name: '옅은 미소 회복',         type: 'heal',    p: 19, t: 2 },
    c_10: { name: '새침 응시',              type: 'vuln',    p: 15, t: 3 },
    c_11: { name: '노트북 집중',            type: 'sp',      p: 28 },
    c_12: { name: '점심 고민 중',           type: 'poison',  p: 32, t: 3 },
    c_13: { name: '숙연한 방벽',            type: 'shield',  p: 19, t: 2 },
    c_14: { name: '화면 속 도피',           type: 'heal',    p: 17, t: 2 },
    d_03: { name: '보라빛 경악',            type: 'strike',  p: 151 },
    d_04: { name: '눈치 관찰',              type: 'vuln',    p: 12, t: 3 },
    d_05: { name: '틈새 관찰 사격',         type: 'pierce',  p: 147 },
    d_06: { name: '꿀잠 회복',              type: 'heal',    p: 20, t: 2 },
    d_07: { name: '물음표 강타',            type: 'strike',  p: 149 },
    d_08: { name: '어리둥절 펀치',          type: 'strike',  p: 150 },
    d_09: { name: '헛웃음 파동',            type: 'weaken',  p: 14, t: 3 },
    d_10: { name: '의문의 문진표',          type: 'vuln',    p: 14, t: 3 },
    d_11: { name: '눈물 젖은 책상',         type: 'bleed',   p: 92, t: 2 },
    d_12: { name: '크르릉 포효',            type: 'strike',  p: 155 },
    d_13: { name: '픽셀 노이즈',            type: 'pierce',  p: 142 },
    d_14: { name: '둥근 안경 반사',         type: 'counter', p: 68, t: 2 },
    e_03: { name: '초근접 응시',            type: 'vuln',    p: 13, t: 2 },
    e_04: { name: '빛의 속도 질주',         type: 'strike',  p: 160 },
    e_05: { name: '치과 직전 미소',         type: 'bleed',   p: 88, t: 2 },
    e_06: { name: '손가락 물기',            type: 'bleed',   p: 84, t: 2 },
    e_07: { name: '지목 저격',              type: 'pierce',  p: 152 },
    e_08: { name: '반쪽 실루엣',            type: 'counter', p: 70, t: 2 },
    e_09: { name: '가린 눈 속임',           type: 'weaken',  p: 13, t: 2 },
    e_10: { name: '눈동자 속 우주',         type: 'poison',  p: 36, t: 3 },
    e_11: { name: '명상 회복',              type: 'heal',    p: 19, t: 2 },
    e_12: { name: '메롱 도발',              type: 'weaken',  p: 15, t: 2 },
    e_13: { name: '메롱 광선',              type: 'burn',    p: 88, t: 2 },
    e_14: { name: '삐죽 볼매력',            type: 'heal',    p: 18, t: 2 },
    s_02: { name: '변신왕 위장',            type: 'shield',  p: 18, t: 2 },
    s_03: { name: '맑은 하늘 가호',         type: 'heal',    p: 21, t: 2 },
    s_04: { name: '오후의 창가',            type: 'heal',    p: 18, t: 3 },
    s_05: { name: '멍때리기 파동',          type: 'weaken',  p: 13, t: 3 },
    s_06: { name: '만화 이펙트 강타',       type: 'strike',  p: 165 },
    s_07: { name: '청춘 질주',              type: 'buffAtk', p: 20, t: 3 },
    s_08: { name: '벚꽃 브이',              type: 'heal',    p: 17, t: 2 },
    s_09: { name: '푸른 빛 감탄',           type: 'burn',    p: 92, t: 2 },
    ss_01: { name: '레드카펫 등장',         type: 'buffAtk', p: 22, t: 3 },
    ss_02: { name: '완벽한 사복',           type: 'shield',  p: 17, t: 2 },
    ss_03: { name: '물음표 반격',           type: 'counter', p: 76, t: 2 },
    ss_04: { name: '가발 변신',             type: 'heal',    p: 22, t: 2 },
    ss_05: { name: '셀카 각도 최적화',      type: 'vuln',    p: 18, t: 3 },
    ss_06: { name: '드라마틱 한숨',         type: 'bleed',   p: 100, t: 3 },
    sss_02: { name: '천둥 드럼 연타',       type: 'strike',  p: 172, extras: { dot: { k: 'burn', p: 15, t: 2 } } },
    sss_03: { name: '광대 승천 각도',       type: 'buffAtk', p: 24, t: 3 },
    sss_04: { name: '캠퍼스 시선 압박',     type: 'weaken',  p: 19, t: 3 },
    sss_05: { name: '쌍둥이 유혹',          type: 'poison',  p: 40, t: 3 },

    /* ═══════════ S · 1장 ═══════════ */
    s_01: { name: '스페셜 에디션 각성', type: 'buffAtk', p: 20, t: 3, extras: { heal: 12 } },

    /* ═══════════ A · 5장 ═══════════ */
    a_01: { name: '유리구두 각인',   type: 'bleed',   p: 92, t: 2 },
    a_02: { name: '자존감 회복탄',   type: 'heal',    p: 16, t: 2 },
    a_03: { name: '따봉 사기 충전',  type: 'sp',      p: 22 },
    a_04: { name: '분노의 턱 각도',  type: 'strike',  p: 118 },
    a_05: { name: '만화경 환각 비트', type: 'burn',   p: 90, t: 2 },

    /* ═══════════ C · 2장 ═══════════ */
    c_01: { name: '왜곡 렌즈 굴절', type: 'pierce', p: 78 },
    c_02: { name: '대칭 반사막',    type: 'shield', p: 14, t: 2 },

    /* ═══════════ D · 2장 ═══════════ */
    d_01: { name: '행복 게이지 풀충전', type: 'buffAtk', p: 9, t: 2 },
    d_02: { name: '인중 밸런스 붕괴',   type: 'strike',  p: 62 },

    /* ═══════════ E · 2장 — 아주 약한 고유 스킬 ═══════════ */
    e_01: { name: '꿈속 숙제 대행',      type: 'heal',   p: 12, t: 1 },
    e_02: { name: '지구 정복 예비 신호', type: 'weaken', p: 10, t: 1 }
  };

  /* ── 표에 없는 카드(관리자 customCards)용 자동 생성 ──────────────────── */
  var FALLBACK_NAMES = {
    strike:  ['각성의 일격', '정면 강타'],
    pierce:  ['꿰뚫는 일섬', '방어 무시 일격'],
    drain:   ['생명 흡수', '피의 갈증'],
    heal:    ['회복의 빛', '치유의 숨결'],
    shield:  ['수호의 막', '빛의 방벽'],
    burn:    ['불꽃 각인', '타오르는 낙인'],
    bleed:   ['상처 벌리기', '피의 파문'],
    poison:  ['맹독 안개', '독의 속삭임'],
    buffAtk: ['전의 고양', '공격 태세'],
    buffDef: ['철벽 태세', '수비 진형'],
    weaken:  ['기세 꺾기', '위압'],
    vuln:    ['균열 노출', '약점 간파'],
    sp:      ['기 수급', '호흡 정돈'],
    counter: ['반격 태세', '되받아치기']
  };
  var TYPE_KEYS = Object.keys(TYPES);

  function hash(str) {
    var h = 2166136261;
    str = String(str || '');
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = (h * 16777619) >>> 0;
    }
    return h >>> 0;
  }
  function fallbackSpec(card) {
    var g = (card && card.grade) || 'SS';
    var base = GRADE_BASE[g] || GRADE_BASE.SS;
    var h = hash((card && card.id) || g);
    var type = TYPE_KEYS[h % TYPE_KEYS.length];
    var names = FALLBACK_NAMES[type] || ['비기'];
    return {
      name: names[(h >> 5) % names.length],
      type: type,
      p: base.p,
      t: base.t
    };
  }

  function clampEnh(v) { var n = Math.floor(Number(v) || 0); return n < 0 ? 0 : (n > 10 ? 10 : n); }
  function round1(v) { return Math.round(v * 10) / 10; }

  /** 카드 → 스킬 원본 정의 (표 · 없으면 자동 생성) */
  function spec(card) {
    if (!card) return null;
    var base = SKILLS[card.id] || fallbackSpec(card);
    /* 🌟 Special Warp 캐릭터 — 관리자가 정한 고유 스킬 이름을 그대로 사용 (위력은 별 등급 기준) */
    if (card.skillName && !SKILLS[card.id]) {
      return { name: card.skillName, type: (card.skillType && TYPES[card.skillType]) ? card.skillType : base.type, p: base.p, t: base.t };
    }
    return base;
  }

  /** 카드의 고유 스킬 이름만 (목록·뱃지용) */
  function nameOf(card) { var s = spec(card); return s ? s.name : ''; }
  function typeOf(card) { var s = spec(card); return s ? s.type : 'strike'; }

  /** 기(SP) 소모 — 등급이 높을수록 무겁고, 강화하면 가벼워짐 */
  var ORDER = ['E', 'D', 'C', 'B', 'A', 'S', 'SS', 'SSS', 'SSS+'];
  function spCost(card, enh) {
    var g = card && card.grade;
    var gi = ORDER.indexOf(g);
    if (gi < 0) { var m = /^★([1-5])$/.exec(String(g == null ? '' : g)); if (m) gi = ORDER.length + Number(m[1]) - 1; }
    gi = Math.max(0, gi);
    var e = clampEnh(enh);
    return Math.max(30, (38 + gi * 5) - Math.floor(e / 3));
  }

  /**
   * 현재 강화 레벨 기준 고유 스킬 계산
   * @param card   카드 객체 ({ id, grade, name })
   * @param enh    ⚡ 강화 레벨 0~10
   * @param roleMul SSS+ 차등 배율 (픽뚫 0.88 · 그 외 1)
   */
  function info(card, enh, roleMul) {
    var s = spec(card);
    if (!s) return null;
    var e = clampEnh(enh);
    var rm = (roleMul == null ? 1 : roleMul);
    var meta = TYPES[s.type] || TYPES.strike;
    var scale = (1 + 0.08 * e) * rm;
    var turnBonus = (e >= 3 ? 1 : 0) + (e >= 6 ? 1 : 0) + (e >= 9 ? 1 : 0);
    var baseTurns = Math.max(0, Number(s.t) || 0);
    var turns = baseTurns + (baseTurns ? turnBonus : 0);
    var p = Math.max(1, Math.round((Number(s.p) || 10) * scale));
    var ex = s.extras || {};
    /* 지속 피해 턴 — 기본 지속 턴 + 강화 보너스 (이미 turns 에 보너스가 더해져 있으므로 baseTurns 기준) */
    var dotTurn = function (base) { return Math.max(1, (Number(base) || 2) + turnBonus); };
    var fx = {
      dmgPct: 0, pierce: 0, healPct: 0, healFromDmg: 0,
      shieldPct: 0, shieldTurns: 0, spGain: 0,
      atkUp: null, defUp: null, weak: null, vuln: null, counter: null, dot: null
    };

    switch (s.type) {
      case 'strike':  fx.dmgPct = p; break;
      case 'pierce':  fx.dmgPct = p; fx.pierce = 0.6; break;
      case 'drain':   fx.dmgPct = p; fx.healFromDmg = 0.5; break;
      case 'heal':    fx.healPct = p; break;
      case 'shield':  fx.shieldPct = p; fx.shieldTurns = Math.max(1, turns); break;
      case 'burn':    fx.dmgPct = Math.round(p * 0.45); fx.dot = { k: 'burn', p: Math.round(p * 0.42), turns: dotTurn(baseTurns) }; break;
      case 'bleed':   fx.dmgPct = Math.round(p * 0.35); fx.dot = { k: 'bleed', p: round1(p * 0.18), turns: dotTurn(baseTurns), maxHp: true }; break;
      case 'poison':  fx.dmgPct = Math.round(p * 0.5); fx.dot = { k: 'poison', p: Math.round(p * 0.95), turns: dotTurn(Math.max(2, baseTurns)) }; break;
      case 'buffAtk': fx.atkUp = { p: p, turns: Math.max(1, turns) }; break;
      case 'buffDef': fx.defUp = { p: p, turns: Math.max(1, turns) }; fx.shieldPct = Math.round(p * 0.6); fx.shieldTurns = Math.max(1, turns); break;
      case 'weaken':  fx.weak = { p: p, turns: Math.max(1, turns) }; break;
      case 'vuln':    fx.vuln = { p: p, turns: Math.max(1, turns) }; break;
      case 'sp':      fx.spGain = p; fx.dmgPct = Math.round(p * 0.9); break;
      case 'counter': fx.counter = { p: p, turns: Math.max(1, turns) }; break;
      default:        fx.dmgPct = p;
    }

    /* 상위 등급 부가 효과 */
    if (ex.dot) {
      var dp = Math.round((Number(ex.dot.p) || 0) * scale);
      fx.dot = {
        k: ex.dot.k === 'bleed' ? 'bleed' : (ex.dot.k === 'poison' ? 'poison' : 'burn'),
        p: ex.dot.k === 'bleed' ? round1(dp * 0.1) : dp,
        turns: dotTurn(ex.dot.t),
        maxHp: ex.dot.k === 'bleed'
      };
    }
    if (ex.heal) fx.healPct += Math.round(ex.heal * scale);
    if (ex.shield) { fx.shieldPct += Math.round(ex.shield.p * scale); fx.shieldTurns = Math.max(fx.shieldTurns, (ex.shield.t || 2) + turnBonus); }
    if (ex.buff) {
      var bp = Math.round(ex.buff.p * scale);
      if (ex.buff.k === 'def') fx.defUp = { p: bp, turns: (ex.buff.t || 2) + turnBonus };
      else fx.atkUp = { p: bp, turns: (ex.buff.t || 2) + turnBonus };
    }
    if (ex.weaken) fx.weak = { p: Math.round(ex.weaken.p * scale), turns: (ex.weaken.t || 2) + turnBonus };
    if (ex.vuln) fx.vuln = { p: Math.round(ex.vuln.p * scale), turns: (ex.vuln.t || 2) + turnBonus };
    if (ex.counter) fx.counter = { p: Math.round(ex.counter.p * scale), turns: (ex.counter.t || 2) + turnBonus };
    if (ex.drain) fx.healFromDmg = Math.max(fx.healFromDmg, ex.drain);
    if (ex.sp) fx.spGain += Math.round(ex.sp * scale);

    /* ✨ 돌파(강화) 고유 효과 — 카드마다 다른 돌파 효과를 스킬 수치에 반영 */
    try { if (global.GachaBT) global.GachaBT.applyFx(card, e, fx); } catch (err) {}

    /* ── 사람이 읽는 설명 ── */
    var lines = [];
    if (fx.dmgPct) {
      lines.push('적에게 공격력의 ' + fx.dmgPct + '% 피해' + (fx.pierce ? ' (방어 60% 무시)' : ''));
    }
    if (fx.healFromDmg) lines.push('가한 피해의 ' + Math.round(fx.healFromDmg * 100) + '% 회복');
    if (fx.healPct) lines.push('최대 HP의 ' + fx.healPct + '% 회복');
    if (fx.shieldPct) lines.push('최대 HP의 ' + fx.shieldPct + '% 보호막 (' + fx.shieldTurns + '턴)');
    if (fx.dot) {
      var dl = fx.dot.k === 'burn' ? '화상' : (fx.dot.k === 'bleed' ? '출혈' : '중독');
      lines.push(fx.dot.turns + '턴간 매 턴 ' + (fx.dot.maxHp ? ('대상 최대 HP의 ' + fx.dot.p + '%') : ('공격력의 ' + fx.dot.p + '%')) + ' ' + dl + ' 피해');
    }
    if (fx.atkUp) lines.push(fx.atkUp.turns + '턴간 내 공격력 +' + fx.atkUp.p + '%');
    if (fx.defUp) lines.push(fx.defUp.turns + '턴간 내 방어력 +' + fx.defUp.p + '%');
    if (fx.weak) lines.push(fx.weak.turns + '턴간 적 공격력 -' + fx.weak.p + '%');
    if (fx.vuln) lines.push(fx.vuln.turns + '턴간 적이 받는 피해 +' + fx.vuln.p + '%');
    if (fx.counter) lines.push(fx.counter.turns + '턴간 반격 태세 · 피격 시 공격력의 ' + fx.counter.p + '% 반격');
    if (fx.spGain) lines.push('기(SP) +' + fx.spGain);
    if (!lines.length) lines.push('공격력의 ' + p + '% 피해');

    /* 목록·미리보기에서 대표 수치로 쓸 값 (lines[0] 과 같은 지표) */
    var head = fx.dmgPct || fx.healPct || fx.shieldPct ||
      (fx.atkUp && fx.atkUp.p) || (fx.defUp && fx.defUp.p) || (fx.weak && fx.weak.p) ||
      (fx.vuln && fx.vuln.p) || (fx.counter && fx.counter.p) || fx.spGain || p;

    var cost = spCost(card, e);
    return {
      id: (card && card.id) || '',
      name: s.name,
      type: s.type,
      label: meta.label,
      icon: meta.icon,
      color: meta.color,
      tag: meta.tag,
      enh: e,
      roleMul: rm,
      power: p,
      head: head,
      turns: turns,
      cost: cost,
      fx: fx,
      lines: lines,
      /* 한 줄 요약 — 목록 · 카드 뱃지 */
      short: s.name,
      /* 버튼 · 카드 상세용 요약 */
      brief: s.name + ' · 기 ' + cost + ' · ' + lines[0],
      detail: lines.join(' · ')
    };
  }

  /** 강화 +1 했을 때 무엇이 오르는지 (카드 상세 · 강화 창 미리보기) */
  function delta(card, enh, roleMul) {
    var a = info(card, enh, roleMul);
    var b = info(card, Math.min(10, clampEnh(enh) + 1), roleMul);
    if (!a || !b) return null;
    var diffs = [];
    if (b.head > a.head) diffs.push('수치 ' + a.head + '% → ' + b.head + '%');
    if (b.turns > a.turns) diffs.push('지속 ' + a.turns + '턴 → ' + b.turns + '턴');
    if (b.fx.dot && a.fx.dot && b.fx.dot.p > a.fx.dot.p) diffs.push('지속 피해 ' + a.fx.dot.p + '% → ' + b.fx.dot.p + '%');
    if (b.cost < a.cost) diffs.push('기 소모 ' + a.cost + ' → ' + b.cost);
    return { from: a, to: b, diffs: diffs };
  }

  global.GachaSkills = {
    TYPES: TYPES,
    LIST: SKILLS,
    spec: spec,
    info: info,
    delta: delta,
    nameOf: nameOf,
    typeOf: typeOf,
    spCost: spCost,
    count: Object.keys(SKILLS).length
  };
})(typeof window !== 'undefined' ? window : globalThis);
