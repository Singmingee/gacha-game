/* =============================================================================
 *  js/newcontent.js  ·  신규 4대 콘텐츠 (관리자 전용 프리뷰 → 전체 공개 플래그)
 * -----------------------------------------------------------------------------
 *  1. 성운의 심연   (abyss)         — 격주 시즌 · 12층 타워 · 별 평가 · 리더보드
 *  2. 속성 & 약점 격파 (weaknessBreak) — 7속성 · 적 약점 · 강인성 · 격파
 *  3. 칭호 & 테두리 (titlesFrames)   — 해금형 칭호 · 프로필 테두리
 *  4. 번개 품앗이 + 주말 월드 보스 (coopAndGift)
 *
 *  · 기능 플래그: /gacha/config/featureFlags  { abyss, weaknessBreak, titlesFrames, coopAndGift }
 *    v185 부터 기본값은 모두 true — 모든 유저에게 정상 공개됩니다 (관리자가 false 로 끄면 숨김).
 *  · 의존: window.GachaBattleBridge · window.GachaTeamBattle · window.GachaFB
 * ========================================================================== */
(function (global) {
  'use strict';

  var FLAG_KEYS = ['abyss', 'weaknessBreak', 'titlesFrames', 'coopAndGift'];
  var FLAG_META = {
    abyss: { name: '성운의 심연', sub: '격주 리셋 12층 엔드게임 · 별 평가 · 심연 리더보드', ico: function () { return ico('swirl'); } },
    weaknessBreak: { name: '속성 & 약점 격파', sub: '7속성 배지 · 적 약점 · 강인성 게이지 · 약점 격파', ico: function () { return ico('bolt'); } },
    titlesFrames: { name: '칭호 & 프로필 테두리', sub: '해금형 칭호 43종 · 상점 칭호·테두리 11종 · 프로필 아바타 테두리', ico: function () { return ico('medal'); } },
    coopAndGift: { name: '번개 품앗이 + 주말 월드 보스', sub: '친구 번개 +5 선물 · 협동 월드 보스 누적 딜', ico: function () { return ico('stamina'); } }
  };
  var FLAGS = { abyss: true, weaknessBreak: true, titlesFrames: true, coopAndGift: true };
  var flagsLoaded = false, flagsLoading = null;

  function BR() { return global.GachaBattleBridge || null; }
  function FB() { return global.GachaFB || null; }
  function isAdmin() {
    try { return !!(global.GachaBattleBridge && GachaBattleBridge.me && GachaBattleBridge.me() && /^singmingee$/i.test(GachaBattleBridge.me().id || '')); }
    catch (e) { return false; }
  }
  function flagOn(key) { return FLAGS[key] === true; }
  function isEnabled(key) { return isAdmin() || flagOn(key); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmt(n) { try { return Number(n || 0).toLocaleString('ko-KR'); } catch (e) { return String(n || 0); } }
  function two(n) { return (n < 10 ? '0' : '') + n; }
  function hash(s) { var h = 2166136261, str = String(s || ''); for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

  /* ── KST 날짜 키 ──────────────────────────────────────────────────────── */
  function kstDayKey(ts) {
    var d = new Date((ts == null ? Date.now() : ts) + 9 * 3600 * 1000);
    return d.getUTCFullYear() + '-' + two(d.getUTCMonth() + 1) + '-' + two(d.getUTCDate());
  }
  function kstDow(ts) {
    var d = new Date((ts == null ? Date.now() : ts) + 9 * 3600 * 1000);
    return d.getUTCDay();   // 0=일, 6=토
  }
  function isWeekendKst(ts) { var w = kstDow(ts); return w === 0 || w === 6; }
  function fmtLeft(ms) {
    var t = Math.max(0, Math.floor(ms / 1000));
    var d = Math.floor(t / 86400), h = Math.floor((t % 86400) / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
    if (d > 0) return d + '일 ' + two(h) + '시간 ' + two(m) + '분';
    if (h > 0) return h + '시간 ' + two(m) + '분 ' + two(s) + '초';
    return m + '분 ' + two(s) + '초';
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  🔐 기능 플래그 (/gacha/config/featureFlags)
   * ==================================================================== */
  function normFlags(raw) {
    var out = { abyss: true, weaknessBreak: true, titlesFrames: true, coopAndGift: true };
    if (raw && typeof raw === 'object') FLAG_KEYS.forEach(function (k) {
      var v = raw[k];
      if (k === 'coopAndGift' && v === undefined && raw.coopRaid !== undefined) v = raw.coopRaid;
      out[k] = v !== false;
    });
    return out;
  }
  function loadFlags(force) {
    if (flagsLoaded && !force) return Promise.resolve(FLAGS);
    if (flagsLoading && !force) return flagsLoading;
    var fb = FB(); if (!fb) return Promise.resolve(FLAGS);
    flagsLoading = fb.get('/config/featureFlags').then(function (data) {
      FLAGS = normFlags(data);
      flagsLoaded = true; flagsLoading = null;
      syncReplayButton();
      setTimeout(function () { maybeStartWeaknessTutorial(); }, 500);
      return FLAGS;
    }, function () { flagsLoading = null; syncReplayButton(); return FLAGS; });
    return flagsLoading;
  }
  function saveFlags() {
    var fb = FB(); if (!fb) return Promise.reject(new Error('Firebase 모듈 없음'));
    var payload = { abyss: !!FLAGS.abyss, weaknessBreak: !!FLAGS.weaknessBreak, titlesFrames: !!FLAGS.titlesFrames, coopAndGift: !!FLAGS.coopAndGift, coopRaid: !!FLAGS.coopAndGift, updatedAt: Date.now() };
    return fb.put('/config/featureFlags', payload).then(function () {
      flagsLoaded = true;
      return FLAGS;
    });
  }
  function setFlag(key, val) {
    if (!isAdmin() || FLAG_KEYS.indexOf(key) < 0) return Promise.reject(new Error('권한이 없어요'));
    FLAGS[key] = !!val;
    return saveFlags();
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  ⚡ 속성 (7속성) — 결정론적 카드 속성 · 배지
   * ==================================================================== */
  var ELEM_ORDER = ['fire', 'ice', 'lightning', 'wind', 'quantum', 'imaginary', 'physical'];
  var ELEMENTS = {
    fire:      { key: 'fire',      name: '작열', color: '#ff6b4a', ico: 'fire' },
    ice:       { key: 'ice',       name: '빙결', color: '#6ee0ff', ico: 'snow' },
    lightning: { key: 'lightning', name: '뇌전', color: '#b48cff', ico: 'bolt' },
    wind:      { key: 'wind',      name: '질풍', color: '#6cf2a4', ico: 'swirl' },
    quantum:   { key: 'quantum',   name: '균열', color: '#6c7dff', ico: 'orb' },
    imaginary: { key: 'imaginary', name: '성광', color: '#ffd35c', ico: 'sparkle' },
    physical:  { key: 'physical',  name: '강타', color: '#d9dee8', ico: 'impact' }
  };
  function elementOf(card) {
    if (!card) return ELEMENTS.physical;
    if (card.element && ELEMENTS[card.element]) return ELEMENTS[card.element];
    var k = assignedElementKey(card);
    return ELEMENTS[k] || ELEMENTS.physical;
  }
  /* 🎲 속성이 없는 카드(관리자가 나중에 추가한 카드 등) — 풀 전체 분포를 보고 가장 적은 속성부터
   *  결정론적으로 배정합니다. (같은 카드는 항상 같은 속성 · 7속성이 고르게 퍼짐) */
  var ELEM_ASSIGN = {};
  function poolCardsForBalance() {
    try {
      if (global.GachaEngine && global.GachaEngine.POOL && global.GachaEngine.POOL.length) return global.GachaEngine.POOL;
    } catch (e) {}
    return global.CARD_POOL || [];
  }
  function assignedElementKey(card) {
    var id = String((card && (card.id || card.name)) || '?');
    if (ELEM_ASSIGN[id]) return ELEM_ASSIGN[id];
    var counts = {};
    ELEM_ORDER.forEach(function (k) { counts[k] = 0; });
    poolCardsForBalance().forEach(function (c) {
      if (!c || c.id === id) return;
      var k = (c.element && ELEMENTS[c.element]) ? c.element : ELEM_ASSIGN[String(c.id || c.name || '')];
      if (k && counts[k] != null) counts[k] += 1;
    });
    var best = ELEM_ORDER.slice().sort(function (a, b) {
      return (counts[a] - counts[b]) || ((hash(id + ':' + a) % 997) - (hash(id + ':' + b) % 997));
    })[0];
    ELEM_ASSIGN[id] = best;
    return best;
  }
  function elementKeyOf(card) { return elementOf(card).key; }
  /** 풀의 모든 카드에 속성을 확정 부여 — 관리자 카드 추가 직후 호출 */
  function ensureElements() {
    poolCardsForBalance().forEach(function (c) {
      if (!c) return;
      if (!(c.element && ELEMENTS[c.element])) c.element = assignedElementKey(c);
    });
    return true;
  }
  function elementBadgeKey(key, extraCls) {
    var m = ELEMENTS[key]; if (!m) return '';
    return '<span class="nc-elem' + (extraCls ? ' ' + extraCls : '') + '" data-el="' + key + '" style="--ec:' + m.color + '" title="' + m.name + ' 속성">' +
      '<i class="nc-elem-ic" aria-hidden="true">' + ico(m.ico) + '</i>' + m.name + '</span>';
  }
  function elementBadge(card, extraCls) { return elementBadgeKey(elementOf(card).key, extraCls); }

  /* ══════════════════════════════════════════════════════════════════════
   *  🌌 성흔 — 카드마다 하나씩 새겨진 별자리 계열
   * ----------------------------------------------------------------------
   *  · 9종: 섬멸 · 유성 · 성찰 · 공명 · 공허 · 수호 · 개화 · 잔향 · 축전
   *  · 카드의 포지션(딜러·섭딜·서포터·힐러)과 속성에 따라 결정론적으로 배정
   *  · 파티에 같은 성흔 2명 이상 모이면 성흔 유대가 발동해 실제 전투 스탯이 올라갑니다
   * ==================================================================== */
  var DESTINY_ORDER = ['ruin', 'hunt', 'knowledge', 'harmony', 'void', 'preserve', 'abundance', 'memory', 'elation'];
  var DESTINIES = {
    ruin:      { key: 'ruin',      name: '섬멸', ico: 'd_ruin',      color: '#ff7a8a', desc: '부서지고 다시 타오르는 별 — 공격적인 힘' },
    hunt:      { key: 'hunt',      name: '유성', ico: 'd_hunt',      color: '#8ff0b8', desc: '먼 곳의 표적을 꿰뚫는 별 — 빠른 추격' },
    knowledge: { key: 'knowledge', name: '성찰', ico: 'd_knowledge', color: '#8fd4ff', desc: '기록과 깨달음의 별 — 지원과 통찰' },
    harmony:   { key: 'harmony',   name: '공명', ico: 'd_harmony',   color: '#ffd166', desc: '서로 다른 빛이 겹치는 별 — 단단한 결속' },
    void:      { key: 'void',      name: '공허', ico: 'd_void',      color: '#b48cff', desc: '경계를 지우는 별 — 방어를 꿰뚫는 힘' },
    preserve:  { key: 'preserve',  name: '수호', ico: 'd_preserve',  color: '#9fe0ff', desc: '끝까지 지켜내는 별 — 흔들리지 않는 방패' },
    abundance: { key: 'abundance', name: '개화', ico: 'd_abundance', color: '#ffcf6b', desc: '가득 채워지는 별 — 끊임없는 생명력' },
    memory:    { key: 'memory',    name: '잔향', ico: 'd_memory',    color: '#cbb8ff', desc: '지나간 순간을 담는 별 — 쌓이는 힘' },
    elation:   { key: 'elation',   name: '축전', ico: 'd_elation',   color: '#ff9ad8', desc: '웃음과 변수가 터지는 별 — 예측할 수 없는 반전' }
  };
  var DESTINY_BY_KEY = DESTINIES;
  /* 포지션별 기본 성흔 후보 + 속성 대표 성흔 (합쳐서 결정론적으로 선택) */
  var DESTINY_ROLE = {
    dealer:  ['ruin', 'hunt', 'elation'],
    sub:     ['hunt', 'void', 'elation'],
    support: ['knowledge', 'harmony', 'memory'],
    healer:  ['preserve', 'abundance', 'harmony']
  };
  var DESTINY_ELEM = {
    fire: ['ruin'], ice: ['preserve'], lightning: ['hunt'], wind: ['elation'],
    quantum: ['void'], imaginary: ['memory'], physical: ['abundance']
  };
  function destinyRoleOf(card) {
    try {
      if (global.GachaParty && global.GachaParty.of) return global.GachaParty.of(card);
    } catch (e) {}
    return (card && card.position) || 'dealer';
  }
  function destinyKeyOf(card) {
    if (!card) return 'ruin';
    if (card.destiny && DESTINIES[card.destiny]) return card.destiny;
    var id = String(card.id || card.name || '?');
    var role = destinyRoleOf(card);
    var elem = elementOf(card).key;
    var pool = (DESTINY_ROLE[role] || DESTINY_ROLE.dealer).slice();
    (DESTINY_ELEM[elem] || []).forEach(function (k) { if (pool.indexOf(k) < 0) pool.push(k); });
    /* 같은 포지션·속성이어도 카드마다 골고루 퍼지도록 id 해시로 선택 */
    return pool[hash(id + ':destiny') % pool.length];
  }
  function destinyOf(card) { return DESTINIES[destinyKeyOf(card)] || DESTINIES.ruin; }
  function destinyBadge(card, extraCls) {
    var d = destinyOf(card);
    if (!d) return '';
    return '<span class="nc-destiny' + (extraCls ? ' ' + extraCls : '') + '" data-destiny="' + d.key + '" style="--dc:' + d.color + '" title="' + esc(d.name + ' 성흔 · ' + d.desc) + '">' +
      '<i aria-hidden="true">' + ico(d.ico) + '</i>' + d.name + '</span>';
  }
  /** 풀 전체에 성흔를 확정 부여 (관리자 카드 추가 직후에도 호출) */
  function ensureDestinies() {
    poolCardsForBalance().forEach(function (c) {
      if (!c) return;
      if (!(c.destiny && DESTINIES[c.destiny])) c.destiny = destinyKeyOf(c);
    });
    return true;
  }
  /** ══════════════════════════════════════════════════════════════════════
   *  🌌 성흔 시너지 (v209 강화) — 같은 성흔 2/3/4인 + 궁합 성흔(짝) 시너지
   * ----------------------------------------------------------------------
   *  · 같은 성흔 2 / 3 / 4명 : 공격·체력·방어 + 치명·속도·치유·격파·에너지까지 확장
   *  · 궁합 성흔(짝) : 서로 맞는 성흔끼리 모이면 추가 패시브 (공%, 치확/치피, 속도,
   *    실드/치유, 격파 효율, 에너지 회복 등)
   *  · mods 는 파티 전체에 적용되는 합산 보정치입니다 (atk/hp/def/cr/cd/spd/heal/brk/
   *    spStart/spPerTurn/regen/dr/shieldPct).
   * ==================================================================== */
  var DESTINY_TIERS = [2, 3, 4];
  var DESTINY_BONUS = {
    ruin:      [{ atk: 8,  hp: 0,  def: 0,  cr: 4  }, { atk: 14, hp: 0,  def: 0,  cr: 7  }, { atk: 22, hp: 0,  def: 0,  cr: 11 }],
    hunt:      [{ atk: 5,  hp: 0,  def: 4,  spd: 6, cd: 10 }, { atk: 9,  hp: 0,  def: 7,  spd: 10, cd: 18 }, { atk: 14, hp: 0,  def: 10, spd: 15, cd: 28 }],
    knowledge: [{ atk: 6,  hp: 0,  def: 0,  heal: 6, spPerTurn: 4 }, { atk: 10, hp: 4,  def: 0,  heal: 10, spPerTurn: 7 }, { atk: 16, hp: 7,  def: 0,  heal: 16, spPerTurn: 11 }],
    harmony:   [{ atk: 0,  hp: 10, def: 0,  spStart: 10, shieldPct: 6 }, { atk: 4,  hp: 16, def: 0,  spStart: 16, shieldPct: 9 }, { atk: 7,  hp: 24, def: 0,  spStart: 24, shieldPct: 12 }],
    void:      [{ atk: 10, hp: 0,  def: 0,  cr: 4  }, { atk: 17, hp: 0,  def: 0,  cr: 8  }, { atk: 26, hp: 0,  def: 0,  cr: 13 }],
    preserve:  [{ atk: 0,  hp: 4,  def: 12, dr: 4  }, { atk: 0,  hp: 7,  def: 20, dr: 7  }, { atk: 0,  hp: 10, def: 30, dr: 10 }],
    abundance: [{ atk: 0,  hp: 6,  def: 6,  heal: 8  }, { atk: 0,  hp: 10, def: 10, heal: 13 }, { atk: 4,  hp: 16, def: 16, heal: 20 }],
    memory:    [{ atk: 4,  hp: 8,  def: 0,  cd: 8  }, { atk: 7,  hp: 13, def: 0,  cd: 14 }, { atk: 11, hp: 20, def: 0,  cd: 20 }],
    elation:   [{ atk: 7,  hp: 5,  def: 0,  cr: 5  }, { atk: 12, hp: 8,  def: 0,  cr: 9  }, { atk: 19, hp: 12, def: 0,  cr: 14 }]
  };
  /* 궁합 성흔(짝) — 두 성흔이 파티에 함께 있을 때 1회 발동 */
  var DESTINY_PAIRS = [
    { a: 'ruin',      b: 'harmony',   name: '파괴와 공명',  desc: '딜러형 + 서포터형 — 공격 +10% · 치명타 확률 +6%', mods: { atk: 10, cr: 6 } },
    { a: 'ruin',      b: 'abundance', name: '불꽃의 축복',  desc: '딜러형 + 힐러형 — 공격 +8% · 치유량 +10%', mods: { atk: 8, heal: 10 } },
    { a: 'hunt',      b: 'void',      name: '균열 추적',    desc: '속공형 + 격파형 — 치명타 피해 +18% · 격파 효율 +12% · 속도 +6', mods: { cd: 18, brk: 12, spd: 6 } },
    { a: 'knowledge', b: 'memory',    name: '기록의 잔향',  desc: '서포터형 + 지원형 — 매 턴 기 +6 · 시작 기 +10 · 치유량 +8%', mods: { spPerTurn: 6, spStart: 10, heal: 8 } },
    { a: 'void',      b: 'elation',   name: '광기의 균열',  desc: '격파형 + 변수형 — 공격 +10% · 치명타 확률 +8%', mods: { atk: 10, cr: 8 } },
    { a: 'preserve',  b: 'abundance', name: '영원한 성소',  desc: '수호형 + 힐러형 — 방어 +12% · 체력 +12% · 치유량 +12% · 받는 피해 -5%', mods: { def: 12, hp: 12, heal: 12, dr: 5 } },
    { a: 'harmony',   b: 'elation',   name: '축제의 화음',  desc: '공명형 + 변수형 — 공격 +8% · 속도 +8 · 치명타 피해 +12%', mods: { atk: 8, spd: 8, cd: 12 } },
    { a: 'hunt',      b: 'knowledge', name: '별의 지혜',    desc: '속공형 + 통찰형 — 속도 +10 · 치명타 피해 +12% · 매 턴 기 +5', mods: { spd: 10, cd: 12, spPerTurn: 5 } }
  ];
  /* 성흔 ↔ 유물 세트 궁합 (★ 성흔 공명!) — 유물 2세트 이상 + 같은 궁합 세트면 추가 보너스 */
  var DESTINY_RELIC_AFFINITY = {
    ruin: 'starblade', hunt: 'gale', knowledge: 'echo', harmony: 'echo', void: 'rupture',
    preserve: 'bulwark', abundance: 'bloom', memory: 'echo', elation: 'pyre'
  };
  /* 성흔 ↔ 성운 탐사 축복 테마 궁합 (★ 성흔 공명!) */
  var DESTINY_BLESSING_AFFINITY = {
    ruin: ['blade'], hunt: ['gale', 'blade'], knowledge: ['rift', 'grace'], harmony: ['bastion', 'grace'],
    void: ['rift', 'blade'], preserve: ['bastion'], abundance: ['grace'], memory: ['grace', 'rift'], elation: ['blade', 'gale']
  };
  var SYNERGY_MOD_KEYS = ['atk', 'hp', 'def', 'cr', 'cd', 'spd', 'heal', 'brk', 'spStart', 'spPerTurn', 'regen', 'dr', 'shieldPct'];
  function emptyMods() { var m = {}; SYNERGY_MOD_KEYS.forEach(function (k) { m[k] = 0; }); return m; }
  function destinyTierOf(count) {
    var lv = 0;
    for (var i = 0; i < DESTINY_TIERS.length; i++) if (count >= DESTINY_TIERS[i]) lv = i + 1;
    return lv;
  }
  /** 카드 id 배열 → { list, byKey, pairs, mods, active } (v209 — 궁합 쌍 + 확장 스탯 포함) */
  function destinySynergy(cardIds) {
    var counts = {};
    (cardIds || []).forEach(function (id) {
      var c = (global.GachaEngine && GachaEngine.BY_ID) ? GachaEngine.BY_ID[id] : null;
      if (!c) return;
      var k = destinyKeyOf(c);
      counts[k] = (counts[k] || 0) + 1;
    });
    var out = { list: [], byKey: counts, pairs: [], mods: emptyMods(), active: [] };
    var same = emptyMods();
    DESTINY_ORDER.forEach(function (k) {
      var n = counts[k] || 0;
      var lv = destinyTierOf(n);
      var d = DESTINIES[k];
      var raw = lv ? DESTINY_BONUS[k][lv - 1] : null;
      var bonus = null;
      if (raw) {
        bonus = {};
        SYNERGY_MOD_KEYS.forEach(function (mk) { bonus[mk] = raw[mk] || 0; });
        SYNERGY_MOD_KEYS.forEach(function (mk) { if (raw[mk]) same[mk] = Math.max(same[mk], raw[mk]); });
        out.active.push({ kind: 'same', key: k, lv: lv, shortName: d.name + ' 유대', name: d.name + ' 유대 ' + lv + '단계', desc: sameBonusText(k, lv), color: d.color, ico: d.ico, mods: bonus });
      }
      out.list.push({ destiny: d, count: n, lv: lv, bonus: bonus, next: lv < DESTINY_TIERS.length ? DESTINY_TIERS[lv] : 0 });
    });
    /* 궁합 성흔 쌍 — 두 성흔이 모두 1명 이상 있으면 발동 */
    var pairMods = emptyMods();
    DESTINY_PAIRS.forEach(function (p) {
      if (!(counts[p.a] > 0 && counts[p.b] > 0)) return;
      var m = {};
      SYNERGY_MOD_KEYS.forEach(function (mk) { m[mk] = (p.mods && p.mods[mk]) || 0; });
      SYNERGY_MOD_KEYS.forEach(function (mk) { if (m[mk]) pairMods[mk] += m[mk]; });
      var a = DESTINIES[p.a], b = DESTINIES[p.b];
      var item = { a: a, b: b, name: p.name, desc: p.desc, mods: m };
      out.pairs.push(item);
      out.active.push({ kind: 'pair', key: p.a + '+' + p.b, name: p.name, desc: p.desc, color: a.color, ico: a.ico, ico2: b.ico, pair: item });
    });
    SYNERGY_MOD_KEYS.forEach(function (mk) { out.mods[mk] = same[mk] + pairMods[mk]; });
    /* 상한 — 폭주 방지 (같은 성흔 + 궁합 합산 기준) */
    out.mods.atk = Math.min(45, out.mods.atk); out.mods.hp = Math.min(45, out.mods.hp); out.mods.def = Math.min(45, out.mods.def);
    out.mods.cr = Math.min(30, out.mods.cr); out.mods.cd = Math.min(55, out.mods.cd); out.mods.spd = Math.min(35, out.mods.spd);
    out.mods.heal = Math.min(40, out.mods.heal); out.mods.brk = Math.min(30, out.mods.brk); out.mods.dr = Math.min(20, out.mods.dr);
    return out;
  }
  function sameBonusText(k, lv) {
    var raw = DESTINY_BONUS[k] && DESTINY_BONUS[k][lv - 1];
    if (!raw) return '';
    var parts = [];
    var labels = { atk: '공격', hp: '체력', def: '방어', cr: '치명타 확률', cd: '치명타 피해', spd: '속도', heal: '치유량', brk: '격파 효율', spStart: '시작 기', spPerTurn: '매 턴 기', regen: '턴 회복', dr: '받는 피해 감소', shieldPct: '보호막' };
    SYNERGY_MOD_KEYS.forEach(function (mk) {
      if (!raw[mk]) return;
      if (mk === 'spStart' || mk === 'spPerTurn' || mk === 'spd') parts.push(labels[mk] + ' +' + raw[mk]);
      else if (mk === 'dr' || mk === 'regen') parts.push(labels[mk] + ' ' + raw[mk] + '%');
      else parts.push(labels[mk] + ' +' + raw[mk] + '%');
    });
    return parts.join(' · ');
  }
  /** 어떤 카드의 궁합 유물 세트 id (없으면 null) */
  function relicAffinityOf(card) {
    var k = destinyKeyOf(card);
    return DESTINY_RELIC_AFFINITY[k] || null;
  }
  function blessingAffinityOf(card) {
    var k = destinyKeyOf(card);
    return (DESTINY_BLESSING_AFFINITY[k] || []).slice();
  }
  /** 파티 편성 UI — 활성 성흔 시너지 고대비 아이콘 칩 (탭하면 설명 팝업) */
  function destinyChipsHtml(cardIds) {
    var syn = destinySynergy(cardIds);
    if (!syn.active.length) return '';
    return '<div class="dz-chips" role="group" aria-label="활성 성흔 시너지">' + syn.active.map(function (a) {
      /* 🧹 v210 — 내부 키(void 등)가 새지 않게: 표시 이름은 한글 성흔명만, 꼬리표는 'N단계' / '궁합' 만 노출 */
      var isPair = (a.kind === 'pair');
      var label = isPair ? (a.name || '') : (a.shortName || String(a.name || '').replace(/\s*\d+단계\s*$/, '').replace(/\s*(void|ruin|hunt|knowledge|harmony|preserve|abundance|memory|elation)\s*$/i, '').trim() || '성흔 유대');
      var tail = isPair ? '궁합' : ((Number(a.lv) || 1) + '단계');
      return '<button class="dz-chip ' + a.kind + '" type="button" data-dz-help="1" data-dz-key="' + esc(a.key || '') + '" style="--dc:' + a.color + '" title="' + esc(a.name + ' — ' + a.desc) + ' · 눌러서 설명 보기">' +
        '<i class="dz-chip-ic" aria-hidden="true">' + ico(a.ico) + (a.ico2 ? '<em>' + ico(a.ico2) + '</em>' : '') + '</i>' +
        '<b>' + esc(label) + '</b><span>' + esc(tail) + '</span></button>';
    }).join('') + '</div>';
  }
  /** 성흔 시너지 설명 팝업 (모달) — 활성 + 전체 궁합 표 */
  function openDestinyHelp(cardIds) {
    var br = BR(); if (!br || !br.openModal) return false;
    var syn = destinySynergy(cardIds || (global.GachaParty ? GachaParty.ids(br.state) : []));
    br.openModal('dzhelp', ico('moon') + ' 성흔 시너지 안내', function (body) {
      var pres = syn.list.filter(function (x) { return x.count > 0; });
      body.innerHTML = '<div class="dzhelp">' +
        '<p class="dzhelp-lead">성흔은 카드마다 하나씩 타고난 별자리예요. <b>같은 성흔 2 · 3 · 4명</b>을 모으면 단계 보너스가 켜지고, <b>궁합 성흔(짝)</b>을 함께 넣으면 추가 패시브가 발동합니다. 유물 세트 · 탐사 축복이 성흔과 맞으면 <b class="dzres">★ 성흔 공명!</b> 보너스까지 더해져요.</p>' +
        '<h4 class="dzhelp-h">' + ico('sparkle') + ' 지금 파티 활성 시너지</h4>' +
        (syn.active.length ? '<ul class="dzhelp-active">' + syn.active.map(function (a) {
          return '<li style="--dc:' + a.color + '"><span class="dza-ic">' + ico(a.ico) + (a.ico2 ? '<em>' + ico(a.ico2) + '</em>' : '') + '</span><div><b>' + esc(a.name) + '</b><i>' + esc(a.desc) + '</i></div></li>';
        }).join('') + '</ul>' : '<p class="dzhelp-none">아직 활성화된 성흔 시너지가 없어요 — 같은 성흔 2명 또는 궁합 성흔을 모아 보세요.</p>') +
        '<h4 class="dzhelp-h">' + ico('moon') + ' 같은 성흔 단계 효과 (2 / 3 / 4명)</h4>' +
        '<div class="dzhelp-grid">' + DESTINY_ORDER.map(function (k) {
          var d = DESTINIES[k], n = syn.byKey[k] || 0;
          return '<div class="dzhelp-card' + (n >= 2 ? ' is-on' : '') + '" style="--dc:' + d.color + '">' +
            '<div class="dzc-head"><span>' + ico(d.ico) + '</span><b>' + esc(d.name) + '</b><em>' + n + '명</em></div>' +
            '<p>' + [1, 2, 3].map(function (t) { return '<i class="' + (n >= DESTINY_TIERS[t - 1] ? 'on' : '') + '">' + DESTINY_TIERS[t - 1] + '명 · ' + esc(sameBonusText(k, t)) + '</i>'; }).join('') + '</p>' +
          '</div>';
        }).join('') + '</div>' +
        '<h4 class="dzhelp-h">' + ico('link') + ' 궁합 성흔 (짝) — 둘 다 1명 이상이면 발동</h4>' +
        '<div class="dzhelp-grid pairs">' + DESTINY_PAIRS.map(function (p) {
          var on = syn.byKey[p.a] > 0 && syn.byKey[p.b] > 0;
          return '<div class="dzhelp-card pair' + (on ? ' is-on' : '') + '" style="--dc:' + DESTINIES[p.a].color + '">' +
            '<div class="dzc-head"><span>' + ico(DESTINIES[p.a].ico) + '<em>+</em>' + ico(DESTINIES[p.b].ico) + '</span><b>' + esc(p.name) + '</b><em>' + (on ? '발동 중' : DESTINIES[p.a].name + ' + ' + DESTINIES[p.b].name) + '</em></div>' +
            '<p><i class="' + (on ? 'on' : '') + '">' + esc(p.desc) + '</i></p></div>';
        }).join('') + '</div>' +
        '<h4 class="dzhelp-h">' + ico('gem') + ' 성흔 공명 — 유물 세트 · 탐사 축복 연동</h4>' +
        '<p class="dzhelp-note">성흔에 맞는 유물 세트를 <b>2세트 이상</b> 장착하면 <b class="dzres">★ 성흔 공명!</b> (공격·치명·치명피해·속도 추가 보너스), 성운 탐사에서 궁합 축복을 고르면 축복 효과가 <b>+25%</b> 강화됩니다.</p>' +
        '<div class="dzhelp-acts"><button class="solid-btn sm" type="button" data-dzclose="1">확인</button></div>' +
      '</div>';
      var cl = body.querySelector('[data-dzclose]');
      if (cl) cl.addEventListener('click', function () { br.closeModal(); });
    });
    return true;
  }

  /** 적 약점 속성 2~3개 — 카드·인덱스·페이즈 기반 결정론 */
  function weaknessesFor(card, idx, phase, boss) {
    var seed = hash(String((card && card.id) || 'x') + ':' + (idx || 0) + ':' + (phase || 0));
    var n = boss ? 3 : (seed % 5 === 0 ? 3 : 2);
    var out = [];
    var cursor = seed % ELEM_ORDER.length;
    while (out.length < n) {
      var k = ELEM_ORDER[cursor % ELEM_ORDER.length];
      if (out.indexOf(k) < 0) out.push(k);
      cursor += 3;
      if (out.length < n && cursor > seed + 21) cursor = (seed + out.length) % ELEM_ORDER.length;
    }
    return out;
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  🏅 칭호 · 프로필 테두리
   * ==================================================================== */
  var TITLES = [
    { id: 'pioneer', name: '성운의 개척자', color: '#8fd4ff', desc: '누적 뽑기 1회 이상', check: function (s) { return (s.totalPulls || 0) >= 1; } },
    { id: 'lucky', name: '극악 비틱', color: '#ffd166', desc: '10연차에서 ASTRA 2장 이상 획득', check: function (s) { return hasTenPullDoubleSssp(s); } },
    { id: 'gum', name: '풍선껌 정복자', color: '#ff9ee0', desc: '주간 보스 10단계 격파', check: function (s) { return raidMaxLevel(s) >= 10; } },
    { id: 'abyss', name: '심연 정복자', color: '#b48cff', desc: '성운의 심연 12층 클리어', check: function (s) { return abyssClearedFloor(s, 12); } },
    { id: 'collector', name: '수집광', color: '#5ce1b9', desc: '서로 다른 카드 50종 보유', check: function (s) { return ownedKinds(s) >= 50; } },
    { id: 'veteran', name: '백전노장', color: '#ffb36b', desc: '배틀·모험 누적 100승', check: function (s) { return totalWins(s) >= 100; } },
    { id: 'regular', name: '성운의 단골', color: '#66c2ff', desc: '누적 뽑기 300회', check: function (s) { return (s.totalPulls || 0) >= 300; } },
    { id: 'worldbreaker', name: '월드 브레이커', color: '#ff6b6b', desc: '월드 보스 누적 딜 10만 이상', check: function (s) { return worldTotalDamage(s) >= 100000; } },
    { id: 'messenger', name: '번개 메신저', color: '#ffe66d', desc: '친구에게 번개 선물 10회 보내기', check: function (s) { return giftSentTotal(s) >= 10; } },
    { id: 'starhunter', name: '별의 사냥꾼', color: '#d0a6ff', desc: '심연 총 별 18개 이상', check: function (s) { return abyssTotalStars(s) >= 18; } },

    /* ── ✨ v181 — 해금형 칭호 대폭 확장 (뽑기 · 수집 · 전투 · 모험 · 출석 · 경제) ── */
    { id: 'firststep', name: '첫 도약', color: '#9ee7ff', desc: '누적 뽑기 10회', check: function (s) { return (s.totalPulls || 0) >= 10; } },
    { id: 'tenspark', name: '십연차 장인', color: '#ffa8dc', desc: '10연차 5회 이상', check: function (s) { return Math.floor((s.totalPulls || 0) / 10) >= 5; } },
    { id: 'thousand', name: '천 번의 도약', color: '#ffd98a', desc: '누적 뽑기 1,000회', check: function (s) { return (s.totalPulls || 0) >= 1000; } },
    { id: 'sssp5', name: 'ASTRA 수집가', color: '#ffcf6b', desc: 'ASTRA 5종 보유', check: function (s) { return ssspKinds(s) >= 5; } },
    { id: 'sssp10', name: '별빛 수집가', color: '#ffe9a8', desc: 'ASTRA 10종 보유', check: function (s) { return ssspKinds(s) >= 10; } },
    { id: 'sss20', name: 'CELESTIA 사냥꾼', color: '#c9a4ff', desc: 'CELESTIA 등급 20회 획득', check: function (s) { return Number((s.gradeCounts || {}).SSS) >= 20; } },
    { id: 'dexeighty', name: '도감의 절반', color: '#7ff0ff', desc: '서로 다른 카드 80종 보유', check: function (s) { return ownedKinds(s) >= 80; } },
    { id: 'dexall', name: '완전 도감', color: '#8affc1', desc: '도감 95% 이상 수집', check: function (s) { return ownedKinds(s) >= Math.ceil(poolKindCount() * 0.95); } },
    { id: 'enhmax', name: '강화의 정점', color: '#ff9f6b', desc: '카드 1장 +10 강화', check: function (s) { return maxInMap(s.enhances) >= 10; } },
    { id: 'enhmany', name: '강화 장인', color: '#ffc08a', desc: '누적 강화 100회', check: function (s) { return sumInMap(s.enhances) >= 100; } },
    { id: 'lvmax', name: '레벨 60', color: '#a8ffd6', desc: '카드 1장 Lv.60 달성', check: function (s) { return maxInMap(s.cardLevels) >= 60; } },
    { id: 'lvmany', name: '육성의 달인', color: '#9fe0ff', desc: '카드 레벨 누적 300', check: function (s) { return sumInMap(s.cardLevels) >= 300; } },
    { id: 'streak10', name: '십연승', color: '#ffb3b3', desc: '배틀·모험 10연승', check: function (s) { return bestStreak(s) >= 10; } },
    { id: 'streak30', name: '무패 행진', color: '#ff8f8f', desc: '배틀·모험 30연승', check: function (s) { return bestStreak(s) >= 30; } },
    { id: 'hardwin', name: '어려움 정복자', color: '#ff7a5c', desc: '어려움 난이도 10승', check: function (s) { return hardWins(s) >= 10; } },
    { id: 'pvp5', name: '대전의 승자', color: '#ff9ecd', desc: '친구 1:1 대전 5승', check: function (s) { return pvpWins(s) >= 5; } },
    { id: 'pvpmaster', name: '결투의 지배자', color: '#ff6fb5', desc: '친구 1:1 대전 20승', check: function (s) { return pvpWins(s) >= 20; } },
    { id: 'attend7', name: '7일 개근', color: '#7de8c0', desc: '연속 출석 7일', check: function (s) { return Number((s.attendance || {}).streak) >= 7; } },
    { id: 'attend30', name: '한 달 개근', color: '#5ce1b9', desc: '연속 출석 30일', check: function (s) { return Number((s.attendance || {}).streak) >= 30; } },
    { id: 'att100', name: '성운의 터줏대감', color: '#66e0b0', desc: '누적 출석 100일', check: function (s) { return Number((s.attendance || {}).total) >= 100; } },
    { id: 'story12', name: '스토리의 독자', color: '#9fb4ff', desc: '스토리 12개 스테이지 클리어', check: function (s) { return storyClearedCount(s) >= 12; } },
    { id: 'dungeon30', name: '던전 청소부', color: '#b0c4ff', desc: '던전 30회 클리어', check: function (s) { return Number(((s.adventure || {}).stats || {}).dungeonWins) >= 30; } },
    { id: 'raid20', name: '레이드 사냥꾼', color: '#ffb0d0', desc: '보스 레이드 20회 격파', check: function (s) { return Number(((s.adventure || {}).stats || {}).raidWins) >= 20; } },
    { id: 'pityvictim', name: '픽뚫 인생', color: '#8f9bb8', desc: '50:50 픽뚫 6회 이상 · 픽업 1회 이하', check: function (s) { var a = s.agg || {}; return Number(a.fiftyAttempts) >= 6 && Number(a.fiftyWins) <= 1; } },
    { id: 'starlight500', name: '별을 캐는 사람', color: '#ffe066', desc: '찬란한 별빛 500개 보유', check: function (s) { return starlightOf(s) >= 500; } },
    { id: 'bp40', name: '배틀패스 완주', color: '#ffcf9e', desc: '배틀패스 Lv.40 달성', check: function (s) { return bpLevelOf(s) >= 40; } },
    { id: 'special10', name: '스페셜 워프', color: '#c48bff', desc: 'Special Warp 10회', check: function (s) { return Number(s.specialTotalPulls) >= 10; } },
    { id: 'coopking', name: '번개 대장', color: '#9ef0ff', desc: '친구에게 번개 선물 30회', check: function (s) { return giftSentTotal(s) >= 30; } },

    /* ── 🏅 상점 전용 칭호 — 별빛 잔광(✨) 또는 은하옥으로 구매해 해금 ───────── */
    { id: 'shop_glimmer', name: '반짝이는 존재', color: '#9fe8ff', desc: '상점 구매 · 성운 크레딧 800', shop: { cur: 'credits', price: 800 }, check: function (s) { return shopOwned(s, 'shop_glimmer'); } },
    { id: 'shop_trader', name: '성운의 상인', color: '#ffd98a', desc: '상점 구매 · 성운 크레딧 1,800', shop: { cur: 'credits', price: 1800 }, check: function (s) { return shopOwned(s, 'shop_trader'); } },
    { id: 'shop_aurora', name: '오로라 수집가', color: '#7ff0ff', desc: '상점 구매 · 성운 크레딧 3,200', shop: { cur: 'credits', price: 3200 }, check: function (s) { return shopOwned(s, 'shop_aurora'); } },
    { id: 'shop_moonlit', name: '달빛의 계승자', color: '#cbb8ff', desc: '상점 구매 · 성운 크레딧 5,000', shop: { cur: 'credits', price: 5000 }, check: function (s) { return shopOwned(s, 'shop_moonlit'); } },
    { id: 'shop_luxe', name: '하이퍼 럭스', color: '#ffa8e8', desc: '상점 구매 · 성운 크레딧 6,000', shop: { cur: 'credits', price: 6000 }, check: function (s) { return shopOwned(s, 'shop_luxe'); } },
    { id: 'shop_eternal', name: '영원의 계약자', color: '#8fd4ff', desc: '상점 구매 · 성운 크레딧 10,000', shop: { cur: 'credits', price: 10000 }, check: function (s) { return shopOwned(s, 'shop_eternal'); } },
    { id: 'shop_crown', name: '황금 왕관의 주인', color: '#ffd166', desc: '상점 구매 · 성운 크레딧 14,000', shop: { cur: 'credits', price: 14000 }, check: function (s) { return shopOwned(s, 'shop_crown'); } },
    { id: 'shop_void', name: '심연의 목격자', color: '#b48cff', desc: '상점 구매 · 성운 크레딧 18,000', shop: { cur: 'credits', price: 18000 }, check: function (s) { return shopOwned(s, 'shop_void'); } }
  ];
  var FRAMES = [
    { id: '',       name: '기본 테두리', cls: '', desc: '기본 프로필 아바타' },
    { id: 'nebula', name: '성운의 금테', cls: 'nc-frame-nebula', color: '#ffd166', desc: '누적 뽑기 50회', check: function (s) { return (s.totalPulls || 0) >= 50; } },
    { id: 'abyss',  name: '심연의 오라', cls: 'nc-frame-abyss', color: '#b48cff', desc: '심연 6층 클리어', check: function (s) { return abyssClearedFloor(s, 6); } },
    { id: 'prism',  name: '별빛 프리즘', cls: 'nc-frame-prism', color: '#7ff0ff', desc: 'ASTRA 3종 보유', check: function (s) { return ssspKinds(s) >= 3; } },
    { id: 'flame',  name: '화염의 링', cls: 'nc-frame-flame', color: '#ff8f6f', desc: '월드 보스 누적 딜 1만 이상', check: function (s) { return worldTotalDamage(s) >= 10000; } },
    { id: 'coop',   name: '협동의 인연', cls: 'nc-frame-coop', color: '#6cf2a4', desc: '번개 선물 5회 보내기', check: function (s) { return giftSentTotal(s) >= 5; } },

    /* ── 🏅 상점 전용 테두리 ───────────────────────────────────────────── */
    { id: 'shop_aura',  name: '오로라 링', cls: 'nc-frame-shop-aurora', color: '#7ff0ff', desc: '상점 구매 · 성운 크레딧 3,000', shop: { cur: 'credits', price: 3000 }, check: function (s) { return shopOwned(s, 'shop_aura'); } },
    { id: 'shop_royal', name: '황금 왕관', cls: 'nc-frame-shop-royal', color: '#ffd166', desc: '상점 구매 · 성운 크레딧 7,000', shop: { cur: 'credits', price: 7000 }, check: function (s) { return shopOwned(s, 'shop_royal'); } },
    { id: 'shop_voidring', name: '심연의 눈', cls: 'nc-frame-shop-void', color: '#b48cff', desc: '상점 구매 · 성운 크레딧 12,000', shop: { cur: 'credits', price: 12000 }, check: function (s) { return shopOwned(s, 'shop_voidring'); } }
  ];
  /* 상점에서 산 칭호 · 테두리 보관 — { id: 구매시각 } */
  function shopOwned(s, id) {
    if (!id) return false;
    s = s || (BR() && BR().state) || {};
    return !!((s.unlockedTitles && s.unlockedTitles[id]) || (s.unlockedFrames && s.unlockedFrames[id]));
  }
  function maxInMap(o) { var m = 0; Object.keys(o || {}).forEach(function (k) { var v = Number(o[k]) || 0; if (v > m) m = v; }); return m; }
  function sumInMap(o) { var n = 0; Object.keys(o || {}).forEach(function (k) { n += Number(o[k]) || 0; }); return n; }
  function poolKindCount() {
    try { return poolCardsForBalance().filter(function (c) { return c && !c.deleted; }).length || 101; } catch (e) { return 101; }
  }
  function pvpWins(s) {
    var n = 0, m = (s && s.pvpClaimed) || {};
    Object.keys(m).forEach(function (k) { if (m[k] && m[k].win) n += 1; });
    return n;
  }
  function hardWins(s) {
    var m = (s && s.battleStats && s.battleStats.byMode) || {}, n = 0;
    Object.keys(m).forEach(function (k) { if (String(k).indexOf('어려움') >= 0) n += Number(m[k]) || 0; });
    return n;
  }
  function bestStreak(s) { return Math.max(0, Math.floor(Number(s && s.battleStats && s.battleStats.bestStreak) || 0)); }
  function storyClearedCount(s) { return Object.keys((s && s.adventure && s.adventure.storyCleared) || {}).length; }
  function starlightOf(s) { return Number(s && s.starlight) || 0; }
  function bpLevelOf(s) { var xp = Number(s && s.battlePass && s.battlePass.xp) || 0; return Math.min(40, Math.floor(xp / 120) + 1); }
  function hasTenPullDoubleSssp(s) {
    var hist = Array.isArray(s.history) ? s.history : [];
    var groups = {};
    hist.forEach(function (h) {
      if (!h || h.g !== 'SSS+') return;
      var block = Math.floor((Number(h.i) - 1) / 10);
      var key = (h.b || 'pickup') + ':' + block;
      groups[key] = (groups[key] || 0) + 1;
    });
    return Object.keys(groups).some(function (k) { return groups[k] >= 2; });
  }
  function raidMaxLevel(s) {
    var best = Number((s.adventure && s.adventure.stats && s.adventure.stats.raidMaxLevel) || 0);
    var br = (s.adventure && s.adventure.bossRaids) || {};
    Object.keys(br).forEach(function (k) { var r = br[k] || {}; if (r.conquered) best = Math.max(best, 10); if (Number(r.level) > 10) best = Math.max(best, 10); });
    return best;
  }
  function abyssStateOf(s) { return (s && s.ncAbyss && typeof s.ncAbyss === 'object') ? s.ncAbyss : {}; }
  function abyssClearedFloor(s, n) { var a = abyssStateOf(s); return !!(a.floorStars && a.floorStars[n]) || (a.bestFloor || 0) >= n; }
  function abyssTotalStars(s) {
    var a = abyssStateOf(s), n = 0; var fs = a.floorStars || {};
    Object.keys(fs).forEach(function (k) { n += Math.max(0, Math.min(3, Number(fs[k]) || 0)); });
    return n;
  }
  function ownedKinds(s) { try { return Object.keys(s.owned || {}).filter(function (k) { return s.owned[k] > 0; }).length; } catch (e) { return 0; } }
  function totalWins(s) { var b = s.battleStats || {}, a = s.adventureStats || {}; return (Number(b.wins) || 0) + (Number(a.wins) || 0); }
  function ssspKinds(s) {
    var n = 0, o = s.owned || {};
    Object.keys(o).forEach(function (id) { var c = global.GachaEngine && GachaEngine.BY_ID ? GachaEngine.BY_ID[id] : null; if (o[id] > 0 && c && c.grade === 'SSS+') n += 1; });
    return n;
  }
  function worldTotalDamage(s) { return Number(s && s.ncWorld && s.ncWorld.totalDamage) || 0; }
  function giftSentTotal(s) { return Number(s && s.ncGift && s.ncGift.sentTotal) || 0; }
  function titleById(id) { for (var i = 0; i < TITLES.length; i++) if (TITLES[i].id === id) return TITLES[i]; return null; }
  function frameById(id) { for (var i = 0; i < FRAMES.length; i++) if (FRAMES[i].id === (id || '')) return FRAMES[i]; return FRAMES[0]; }
  function titleUnlocked(t, s) { if (!t) return false; if (isAdmin()) return true; try { return !!t.check(s || (BR() && BR().state) || {}); } catch (e) { return false; } }
  function frameUnlocked(f, s) { if (!f) return false; if (f.id === '') return true; if (isAdmin()) return true; try { return !!f.check(s || (BR() && BR().state) || {}); } catch (e) { return false; } }
  function titleBadgeById(id) {
    var t = titleById(id); if (!t) return '';
    return '<span class="nc-title-badge" style="--tc:' + t.color + '" title="칭호 · ' + esc(t.name) + '">' + ico('medal') + '<b>' + esc(t.name) + '</b></span>';
  }
  function frameClass(id) { var f = frameById(id); return f && f.id ? f.cls : ''; }

  /* 프로필 편집 — 칭호 / 테두리 선택 UI */
  function profilePickerHtml(d, s) {
    if (!isEnabled('titlesFrames')) return '';
    var tHtml = TITLES.map(function (t) {
      var on = (d.title || '') === t.id; var ok = titleUnlocked(t, s);
      return '<button class="nc-pick-t' + (on ? ' is-on' : '') + (ok ? '' : ' is-lock') + '" type="button" data-nctitle="' + t.id + '" style="--tc:' + t.color + '"' + (ok ? '' : ' disabled') + '>' +
        '<span>' + ico('medal') + '</span><b>' + esc(t.name) + '</b><i>' + (ok ? (on ? '장착 중' : '해금') : ico('lock') + ' ' + esc(t.desc)) + '</i></button>';
    }).join('');
    var fHtml = FRAMES.map(function (f) {
      var on = (d.frame || '') === f.id; var ok = frameUnlocked(f, s);
      return '<button class="nc-pick-f' + (on ? ' is-on' : '') + (ok ? '' : ' is-lock') + '" type="button" data-ncframe="' + f.id + '" style="--fc:' + (f.color || '#8fa2d8') + '"' + (ok ? '' : ' disabled') + '>' +
        '<span class="nc-pick-ring ' + (f.cls || '') + '"></span><b>' + esc(f.name) + '</b><i>' + (ok ? (on ? '장착 중' : (f.id ? '해금' : '기본')) : ico('lock') + ' ' + esc(f.desc)) + '</i></button>';
    }).join('');
    return '<div class="nc-prof-pick">' +
      '<div class="nc-pp-head"><b>' + ico('medal') + ' 칭호 선택</b><span>' + (isAdmin() ? '관리자 테스트 — 전체 칭호 선택 가능' : '조건을 달성하면 해금돼요') + '</span></div>' +
      '<div class="nc-pp-grid">' + tHtml + '</div>' +
      '<div class="nc-pp-head"><b>' + ico('sparkle') + ' 프로필 테두리 선택</b><span>' + (isAdmin() ? '관리자 테스트 — 전체 테두리 선택 가능' : '해금한 테두리가 아바타에 빛나요') + '</span></div>' +
      '<div class="nc-pp-grid frames">' + fHtml + '</div>' +
      '<p class="nc-pp-note">' + ico('bulb') + ' 선택한 칭호와 테두리는 저장 후 <b>리더보드 · 자랑 피드 · 친구 목록 · 친구 1:1 대전</b>에 바로 표시돼요.</p>' +
    '</div>';
  }
  function bindProfilePicker(body, draft, onChange) {
    if (!body) return;
    body.querySelectorAll('[data-nctitle]').forEach(function (b) {
      b.addEventListener('click', function () { draft.title = b.getAttribute('data-nctitle') || ''; updatePickerState(body, draft); if (onChange) onChange(); });
    });
    body.querySelectorAll('[data-ncframe]').forEach(function (b) {
      b.addEventListener('click', function () { draft.frame = b.getAttribute('data-ncframe') || ''; updatePickerState(body, draft); if (onChange) onChange(); });
    });
  }
  function updatePickerState(body, draft) {
    body.querySelectorAll('[data-nctitle]').forEach(function (b) { b.classList.toggle('is-on', b.getAttribute('data-nctitle') === (draft.title || '')); });
    body.querySelectorAll('[data-ncframe]').forEach(function (b) { b.classList.toggle('is-on', b.getAttribute('data-ncframe') === (draft.frame || '')); });
  }
  function applyProfilePreview(host, d, uid) {
    if (!host) return;
    if (!isEnabled('titlesFrames')) return;
    var av = host.querySelector('.pe-av');
    if (av) {
      var ring = av.querySelector('.avatar'); if (ring) { ring.classList.remove('nc-frame-nebula','nc-frame-abyss','nc-frame-prism','nc-frame-flame','nc-frame-coop'); var c = frameClass(d.frame); if (c) ring.classList.add(c); }
    }
    var nick = host.querySelector('#pePrevNick');
    if (nick) {
      var old = nick.querySelector('.nc-title-badge'); if (old) old.parentNode.removeChild(old);
      var t = titleById(d.title);
      if (t) nick.insertAdjacentHTML('beforeend', ' ' + titleBadgeById(t.id));
    }
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  🏅 칭호 · 테두리 상점 — 별빛 잔광 / 은하옥으로 구매해 영구 해금
   * --------------------------------------------------------------------
   *  · 상점 상품은 TITLES/FRAMES 안의 shop:{cur,price} 항목에서 자동으로 모입니다.
   *  · 구매하면 state.unlockedTitles / state.unlockedFrames 에 기록되고, 프로필 편집에서
   *    바로 장착 → 리더보드 · 자랑 피드 · 친구 1:1 대전에 그대로 표시됩니다.
   *  · titlesFrames 플래그가 꺼진 일반 유저에게는 이 탭/섹션 자체가 보이지 않습니다.
   * ==================================================================== */
  function shopProducts() {
    var out = [];
    TITLES.forEach(function (t) {
      if (!t.shop) return;
      out.push({ kind: 'title', id: t.id, name: t.name, color: t.color, cur: t.shop.cur, price: t.shop.price });
    });
    FRAMES.forEach(function (f) {
      if (!f.shop) return;
      out.push({ kind: 'frame', id: f.id, name: f.name, color: f.color, cls: f.cls, cur: f.shop.cur, price: f.shop.price });
    });
    return out;
  }
  function curLabel(cur) {
    if (cur === 'credits') return ico('credit') + ' 성운 크레딧';
    return cur === 'gems' ? '<i class="jade" aria-hidden="true"></i> 은하옥' : ico('sparkle') + ' 별빛 잔광';
  }
  function curNameOf(cur) { return cur === 'credits' ? '성운 크레딧' : (cur === 'gems' ? '은하옥' : '별빛 잔광'); }
  function buyTitleShopItem(kind, id) {
    if (!isEnabled('titlesFrames')) return { error: '기능이 꺼져 있어요' };
    var br = BR(), s = br && br.state;
    if (!s) return { error: '상태를 읽지 못했어요' };
    var item = (kind === 'title') ? titleById(id) : ((kind === 'frame') ? frameById(id) : null);
    if (!item || !item.shop) return { error: '상품을 찾지 못했어요' };
    if (shopOwned(s, id)) { if (br.toast) br.toast('이미 보유한 상품이에요.', 'warn'); return { error: 'owned' }; }
    var cur = item.shop.cur, price = item.shop.price;
    var have = cur === 'credits' ? (Number(s.credits) || 0) : (cur === 'gems' ? (Number(s.gems) || 0) : (Number(s.embers) || 0));
    if (have < price) {
      if (br.toast) br.toast(curNameOf(cur) + '이 부족해요. (필요 ' + fmt(price) + ' · 보유 ' + fmt(have) + ')', 'warn');
      return { error: 'insufficient' };
    }
    if (cur === 'credits') s.credits = Math.max(0, have - price);
    else if (cur === 'gems') { if (br.addGems) br.addGems(-price); else s.gems = Math.max(0, have - price); }
    else s.embers = Math.max(0, have - price);
    if ((cur === 'credits' || cur === 'gems') && global.NebulaBounty) { try { global.NebulaBounty.bump('spend', price); } catch (e) {} }   // 🎯 v203 현상금 — 크레딧·은하옥 사용
    var key = (kind === 'title') ? 'unlockedTitles' : 'unlockedFrames';
    if (!s[key] || typeof s[key] !== 'object' || Array.isArray(s[key])) s[key] = {};
    s[key][id] = Date.now();
    if (br.saveState) br.saveState({ immediate: true });
    if (br.logActivity) br.logActivity('shop', '🏅 칭호 상점 — ' + item.name + (kind === 'title' ? ' 칭호' : ' 테두리') + ' 해금 (' + curNameOf(cur) + ' -' + fmt(price) + ')',
      { item: item.name, shopKind: kind, currency: cur, price: price });
    if (br.toast) br.toast('🏅 ' + item.name + ' 해금! 프로필 편집에서 장착할 수 있어요.', 'gold');
    if (window.Sound && window.Sound.ui) { try { window.Sound.ui('gold'); } catch (e) {} }
    return { ok: true, item: item };
  }
  /** 상점 탭 — 내 보유 재화 · 상품 목록 · 구매 버튼 */
  function renderTitleShop(body, refresh) {
    if (!body) return;
    if (!isEnabled('titlesFrames')) { body.innerHTML = '<p class="empty-note">지금은 이 상점을 사용할 수 없어요.</p>'; return; }
    var br = BR(), s = (br && br.state) || {};
    var prof = (s.profile || {});
    var embers = Number(s.embers) || 0, gems = Number(s.gems) || 0, credits = Number(s.credits) || 0;
    var list = shopProducts();
    function rowHtml(it) {
      var owned = shopOwned(s, it.id);
      var equipped = (it.kind === 'title' ? prof.title : prof.frame) === it.id;
      var have = it.cur === 'credits' ? credits : (it.cur === 'gems' ? gems : embers);
      var can = !owned && have >= it.price;
      var ic = (it.kind === 'frame')
        ? '<span class="nc-ts-ring ' + (it.cls || '') + '" style="--fc:' + (it.color || '#8fa2d8') + '"></span>'
        : '<span style="display:inline-flex;width:20px;height:20px;color:' + (it.color || '#ffd166') + '">' + ico('medal') + '</span>';
      return '<div class="shop-row nc-ts-row' + (owned ? ' is-owned' : '') + '" style="--fc:' + (it.color || '#8fa2d8') + '">' +
        '<span class="sr-ic">' + ic + '</span>' +
        '<span class="sr-tx"><b>' + esc(it.name) + ' <span class="nc-ts-badge' + (owned ? ' on' : '') + '">' + (equipped ? '장착 중' : (owned ? '보유' : '미보유')) + '</span></b>' +
          '<i>' + (it.kind === 'title' ? '칭호' : '프로필 테두리') + ' · 구매 후 영구 보유</i></span>' +
        '<span class="sr-price">' + curLabel(it.cur) + ' ' + fmt(it.price) + '</span>' +
        '<button class="solid-btn sm" type="button" data-ntbuy="' + it.kind + ':' + esc(it.id) + '"' + (can ? '' : ' disabled') + '>' + (owned ? '보유 중' : '구매') + '</button>' +
      '</div>';
    }
    var credRows = list.filter(function (x) { return x.cur === 'credits'; }).map(rowHtml).join('');
    var emberRows = list.filter(function (x) { return x.cur === 'embers'; }).map(rowHtml).join('');
    var gemRows = list.filter(function (x) { return x.cur === 'gems'; }).map(rowHtml).join('');
    var ownedCount = list.filter(function (x) { return shopOwned(s, x.id); }).length;
    body.innerHTML =
      '<div class="nc-tshop">' +
        '<div class="nc-ts-head">' +
          '<b>' + ico('medal') + ' 칭호 · 테두리 상점</b>' +
          '<span class="nc-ts-sum">' + ico('credit') + ' 성운 크레딧 <b>' + fmt(credits) + '</b> · 보유 <b>' + ownedCount + '</b>/' + list.length + '</span>' +
        '</div>' +
        '<p class="nc-ts-note">' + ico('bulb') + ' 한 번 구매하면 영구 보유 — <b>' + ico('credit') + ' 성운 크레딧</b>으로 구매해요 (카드 배틀 · 스토리 · 출석 · 분해로 쉽게 모여요). <b>내 프로필 편집</b>에서 장착하면 리더보드 · 자랑 피드 · 친구 1:1 대전에 바로 표시돼요.</p>' +
        '<p class="nc-ts-sub">' + ico('credit') + ' 성운 크레딧 상품</p>' +
        credRows +
        (emberRows ? '<p class="nc-ts-sub">' + ico('sparkle') + ' 별빛 잔광 상품</p>' + emberRows : '') +
        (gemRows ? '<p class="nc-ts-sub"><i class="jade" aria-hidden="true"></i> 은하옥 상품</p>' + gemRows : '') +
        '<p class="shop-foot">상점 칭호 · 테두리는 계정에 저장되며, 관리자가 기능을 공개하면 모든 유저가 같은 상품을 살 수 있어요.</p>' +
      '</div>';
    body.querySelectorAll('[data-ntbuy]').forEach(function (b) {
      b.addEventListener('click', function () {
        var raw = b.getAttribute('data-ntbuy') || '';
        var i = raw.indexOf(':');
        if (i < 0) return;
        var r = buyTitleShopItem(raw.slice(0, i), raw.slice(i + 1));
        if (r && r.ok && refresh) refresh();
      });
    });
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  🌀 성운의 심연
   * ==================================================================== */
  var ABYSS_FLOORS = 12;
  var ABYSS_ANCHOR = Date.UTC(2026, 0, 5) - 9 * 3600 * 1000;   // 2026-01-05 00:00 KST (월요일)
  var ABYSS_PERIOD = 14 * 86400000;
  function abyssSeason(now) {
    now = now == null ? Date.now() : now;
    var idx = Math.floor((now - ABYSS_ANCHOR) / ABYSS_PERIOD);
    if (idx < 0) idx = 0;
    var start = ABYSS_ANCHOR + idx * ABYSS_PERIOD;
    var end = start + ABYSS_PERIOD;
    var d = new Date(start + 9 * 3600 * 1000);
    var id = 'AB-' + d.getUTCFullYear() + two(d.getUTCMonth() + 1) + two(d.getUTCDate());
    return { id: id, idx: idx, start: start, end: end, left: Math.max(0, end - now) };
  }
  function abyssState() {
    var st = BR().state;
    var sea = abyssSeason();
    if (!st.ncAbyss || typeof st.ncAbyss !== 'object') st.ncAbyss = {};
    var a = st.ncAbyss;
    if (a.seasonId !== sea.id) {
      a.seasonId = sea.id;
      a.floorStars = {}; a.bestFloor = 0; a.bestTurns = {}; a.cleared = {}; a.claimedTiers = {};
    }
    if (!a.floorStars || typeof a.floorStars !== 'object') a.floorStars = {};
    if (!a.bestTurns || typeof a.bestTurns !== 'object') a.bestTurns = {};
    if (!a.cleared || typeof a.cleared !== 'object') a.cleared = {};
    if (!a.claimedTiers || typeof a.claimedTiers !== 'object') a.claimedTiers = {};
    a.bestFloor = Math.max(0, Math.min(ABYSS_FLOORS, Math.floor(Number(a.bestFloor) || 0)));
    return a;
  }
  /** 🌌 v187 — 이번 시즌 12층 정복 완료 (다음 리셋까지 어떤 층도 재도전 금지) */
  function abyssSeasonComplete(a) {
    a = a || abyssState();
    if ((Number(a.bestFloor) || 0) >= ABYSS_FLOORS) return true;
    for (var i = 1; i <= ABYSS_FLOORS; i++) { if (!(Number(a.floorStars && a.floorStars[i]) || 0)) return false; }
    return true;
  }
  function abyssTotalStarsOf(a) {
    var n = 0; Object.keys(a.floorStars || {}).forEach(function (k) { n += Math.max(0, Math.min(3, Number(a.floorStars[k]) || 0)); }); return n;
  }
  function abyssFloorDef(floor) {
    var f = Math.max(1, Math.min(ABYSS_FLOORS, floor | 0));
    var count = f <= 2 ? 2 : (f <= 5 ? 3 : 4);
    var boss = (f === 3 || f === 6 || f === 9 || f === 12);
    var grade = f <= 4 ? 'SS' : (f <= 8 ? 'SSS' : 'SSS+');
    var pool = (BR().byGrade(grade) || []).filter(function (c) { return c && !c.deleted; });
    if (!pool.length) pool = (BR().pool() || []).filter(function (c) { return c && !c.deleted; });
    var gradeBoss = 'SSS+';
    var bossPool = (BR().byGrade(gradeBoss) || []).filter(function (c) { return c && !c.deleted; });
    if (!bossPool.length) bossPool = pool;
    var scaleBoss = f === 12 ? 1.45 : (f === 9 ? 1.3 : 1.0);
    var foes = [];
    for (var i = 0; i < count; i++) {
      var isBoss = boss && i === 0;
      var c = isBoss ? bossPool[(f * 3) % bossPool.length] : pool[(f * 5 + i * 7) % pool.length];
      var hpBase = 0.82 + 0.20 * (f - 1);
      var atkBase = 0.62 + 0.062 * (f - 1);
      foes.push({
        card: c, name: (isBoss ? '심연 수호자 · ' : '') + c.name,
        hpMul: (hpBase * ((f >= 10) ? 1.18 : 1)) * (isBoss ? 1.45 * scaleBoss : 1),
        atkMul: atkBase * (isBoss ? 1.16 : 1),
        defMul: isBoss ? 1.12 : 1.0,
        boss: isBoss,
        spGain: isBoss ? 18 : 12, skillCd: isBoss ? 1 : 2
      });
    }
    return {
      floor: f, count: count, boss: boss, foes: foes,
      turnLimit: Math.max(8, 9 + f),
      foeMul: 1.08 + 0.02 * f,
      skillMul: 1 + 0.05 * f
    };
  }
  var ABYSS_STAR_TIERS = [
    { stars: 6,  gems: 120, embers: 120 },
    { stars: 12, gems: 220, embers: 220, items: { lvup_m: 1 } },
    { stars: 18, gems: 350, embers: 350 },
    { stars: 24, gems: 500, embers: 500, items: { lvup_l: 1 } },
    { stars: 30, gems: 700, embers: 700, starlight: 15 },
    { stars: 36, gems: 1000, embers: 1000, cardBox: 1 }
  ];
  function abyssFirstReward(floor) {
    return {
      gems: 25 + floor * 8,
      embers: 20 + floor * 8,
      items: (floor % 2 === 0 ? { lvup_s: 1 } : {}),
      stamina: (floor % 3 === 0 ? 10 : 0),
      cardBox: (floor === 12 ? 1 : 0)
    };
  }
  function grantAbyssReward(r, label) {
    var st = BR().state, lines = [];
    if (!r) return lines;
    if (r.gems) { BR().addGems(r.gems); lines.push('<i class="jade" aria-hidden="true"></i> 은하옥 <b>+' + fmt(r.gems) + '</b>'); }
    if (r.embers) { st.embers = Math.max(0, (st.embers || 0) + r.embers); lines.push(ico('sparkle') + ' 별빛 잔광 <b>+' + fmt(r.embers) + '</b>'); }
    var crGain = (r.credits != null) ? Math.max(0, Math.round(Number(r.credits) || 0)) : Math.round((Number(r.gems) || 0) * 0.8 + (Number(r.embers) || 0) * 0.5 + 30);   // 🪙 v188 성운 크레딧
    if (crGain > 0) { st.credits = Math.max(0, (Number(st.credits) || 0) + crGain); lines.push(ico('credit') + ' 성운 크레딧 <b>+' + fmt(crGain) + '</b>'); }
    if (r.starlight) { st.starlight = Math.max(0, (st.starlight || 0) + r.starlight); lines.push(ico('brightstar') + ' 찬란한 별빛 <b>+' + fmt(r.starlight) + '</b>'); }
    Object.keys(r.items || {}).forEach(function (k) {
      BR().addItem(k, r.items[k]);
      lines.push(ico('potion') + ' ' + (k === 'lvup_x' ? '특급' : (k === 'lvup_l' ? '상급' : (k === 'lvup_m' ? '중급' : '하급'))) + ' 레벨업 물약 <b>×' + fmt(r.items[k]) + '</b>');
    });
    if (r.stamina && BR().addStamina) {
      var got = BR().addStamina(r.stamina);
      lines.push(ico('stamina') + ' 번개 에너지 <b>+' + fmt(got != null ? got : r.stamina) + '</b>');
    }
    if (r.cardBox && BR().grantCardBox) {
      var gotCards = BR().grantCardBox(r.cardBox, label || '심연 보상');
      if (gotCards && gotCards.length) lines.push(ico('dice') + ' ' + esc(gotCards[0].card.name) + ' <b>(' + esc(global.gradeLabel ? global.gradeLabel(gotCards[0].card.grade) : gotCards[0].card.grade) + ')</b>' + (gotCards[0].isNew ? ' · NEW' : ''));
    }
    BR().saveState({ immediate: true });
    return lines;
  }
  function abyssStarsHtml(n) {
    var out = '';
    for (var i = 0; i < 3; i++) out += '<span class="nc-star' + (i < n ? ' on' : '') + '">★</span>';
    return out;
  }
  var abyssLbCache = { seasonId: '', list: null, loading: null };
  function loadAbyssLeaderboard(force) {
    var sea = abyssSeason();
    if (abyssLbCache.seasonId === sea.id && abyssLbCache.list && !force) return Promise.resolve(abyssLbCache.list);
    if (abyssLbCache.loading && !force) return abyssLbCache.loading;
    var fb = FB(); if (!fb) return Promise.resolve([]);
    abyssLbCache.seasonId = sea.id;
    abyssLbCache.loading = fb.get('/abyssLeaderboard/' + sea.id).then(function (map) {
      var list = [];
      if (map && typeof map === 'object') {
        Object.keys(map).forEach(function (uid) {
          var r = map[uid]; if (!r || typeof r !== 'object') return;
          list.push({ uid: uid, nick: r.nick || uid, floor: Number(r.floor) || 0, stars: Number(r.stars) || 0, turns: Number(r.turns) || 0, t: r.t || 0 });
        });
      }
      list.sort(function (a, b) { return (b.floor - a.floor) || (b.stars - a.stars) || ((a.turns || 99) - (b.turns || 99)) || String(a.uid).localeCompare(String(b.uid)); });
      abyssLbCache.list = list; abyssLbCache.loading = null; return list;
    }, function () { abyssLbCache.loading = null; abyssLbCache.list = abyssLbCache.list || []; return abyssLbCache.list; });
    return abyssLbCache.loading;
  }
  function publishAbyss() {
    var fb = FB(), st = BR().state, me = BR().me && BR().me(); if (!fb || !me) return;
    var sea = abyssSeason(), a = abyssState();
    var rec = {
      uid: me.id, nick: (st.profile && st.profile.nick) || me.nick || me.id,
      floor: a.bestFloor || 0, stars: abyssTotalStarsOf(a), turns: Number(a.bestTurns[a.bestFloor]) || 0, t: Date.now()
    };
    fb.put('/abyssLeaderboard/' + sea.id + '/' + encodeURIComponent(me.id), rec).catch(function () {});
    abyssLbCache.seasonId = sea.id; abyssLbCache.list = null;
  }

  /* ── 심연 화면 ───────────────────────────────────────────────────────── */
  var advRoot = null, advMode = '', advRerender = null, advTimer = null;
  function stopAdvTimers() { if (advTimer) { clearInterval(advTimer); advTimer = null; } }
  function abyssHtml() {
    var sea = abyssSeason(), a = abyssState();
    var totalStars = abyssTotalStarsOf(a);
    var canAdmin = isAdmin();
    var seasonDone = abyssSeasonComplete(a);
    var floorsHtml = '';
    for (var f = 1; f <= ABYSS_FLOORS; f++) {
      var def = abyssFloorDef(f);
      var st = Number(a.floorStars[f]) || 0;
      var cleared = !!st;
      /* ✅ 이미 깬 층은 재도전 불가 · 🌌 12층 완주 후에는 다음 시즌까지 전체 잠금 */
      var unlocked = !seasonDone && !cleared && (canAdmin || f === 1 || !!a.floorStars[f - 1]);
      var rew = abyssFirstReward(f);
      var rewardChips = '<span class="nc-arw">' + ico('jade') + '+' + fmt(rew.gems) + '</span><span class="nc-arw">' + ico('sparkle') + '+' + fmt(rew.embers) + '</span>' +
        (rew.stamina ? '<span class="nc-arw">' + ico('stamina') + '+' + rew.stamina + '</span>' : '') +
        (rew.items && rew.items.lvup_s ? '<span class="nc-arw">' + ico('potion') + '×' + rew.items.lvup_s + '</span>' : '') +
        (rew.cardBox ? '<span class="nc-arw">' + ico('dice') + '×' + rew.cardBox + '</span>' : '');
      floorsHtml += '<div class="nc-floor' + (cleared ? ' is-clear' : '') + (unlocked ? '' : ' is-lock') + (def.boss ? ' is-boss' : '') + '">' +
        '<div class="nc-fl-top"><span class="nc-fl-no">' + (def.boss ? ico('crown') : ico('tower')) + ' <b>' + f + '</b>층</span>' +
          '<span class="nc-fl-stars" title="별 ' + st + '/3">' + abyssStarsHtml(st) + '</span></div>' +
        '<div class="nc-fl-sub">적 ' + def.count + '명 · ' + (def.boss ? '보스층' : '일반층') + ' · ' + def.turnLimit + '턴 제한' +
          (a.bestTurns[f] ? ' · 최소 ' + a.bestTurns[f] + '턴' : '') + '</div>' +
        '<div class="nc-fl-rw">' + rewardChips + (cleared ? '<span class="nc-fl-done">' + ico('check') + ' 첫 클리어 수령</span>' : '') + '</div>' +
        '<button class="' + (unlocked ? 'solid-btn' : 'ghost-btn') + ' sm nc-floor-go" type="button" data-abyss-floor="' + f + '"' + (unlocked ? '' : ' disabled') + '>' +
          (seasonDone ? ico('lock') + ' 다음 시즌 대기'
            : cleared ? ico('check') + ' 클리어 완료'
              : unlocked ? ico('sword') + ' 도전'
                : ico('lock') + ' 이전 층 클리어 필요') + '</button>' +
      '</div>';
    }
    var tiersHtml = ABYSS_STAR_TIERS.map(function (t) {
      var ok = totalStars >= t.stars, claimed = !!a.claimedTiers[t.stars];
      var chips = '<span class="nc-arw">' + ico('jade') + '+' + fmt(t.gems) + '</span><span class="nc-arw">' + ico('sparkle') + '+' + fmt(t.embers) + '</span>' +
        (t.starlight ? '<span class="nc-arw">' + ico('brightstar') + '+' + t.starlight + '</span>' : '') +
        (t.items && t.items.lvup_m ? '<span class="nc-arw">' + ico('potion') + '중급×1</span>' : '') +
        (t.items && t.items.lvup_l ? '<span class="nc-arw">' + ico('potion') + '상급×1</span>' : '') +
        (t.cardBox ? '<span class="nc-arw">' + ico('dice') + '카드 상자×1</span>' : '');
      return '<div class="nc-tier' + (ok ? ' is-ok' : '') + (claimed ? ' is-claimed' : '') + '">' +
        '<span class="nc-tier-star">★ ' + t.stars + '</span><div class="nc-tier-rw">' + chips + '</div>' +
        (claimed ? '<span class="nc-tier-state">' + ico('check') + ' 수령 완료</span>'
          : (ok ? '<button class="solid-btn sm" type="button" data-abyss-tier="' + t.stars + '">' + ico('gift') + ' 받기</button>'
                : '<span class="nc-tier-state">' + totalStars + ' / ' + t.stars + '</span>')) +
      '</div>';
    }).join('');
    var lb = abyssLbCache.seasonId === sea.id ? abyssLbCache.list : null;
    var lbHtml = lb && lb.length ? lb.slice(0, 20).map(function (r, i) {
      var me = BR().me && BR().me().id === r.uid;
      return '<div class="nc-lb-row' + (me ? ' is-me' : '') + '">' +
        '<span class="nc-lb-rank">' + (i + 1) + '</span>' +
        '<span class="nc-lb-nick"><b>' + esc(r.nick) + '</b><i>@' + esc(r.uid) + '</i></span>' +
        '<span class="nc-lb-stat">' + r.floor + '층</span>' +
        '<span class="nc-lb-stat star">★ ' + r.stars + '</span>' +
        '<span class="nc-lb-stat turns">' + (r.turns ? r.turns + '턴' : '—') + '</span>' +
      '</div>';
    }).join('') : '<p class="empty-note">' + (lb ? '아직 이번 시즌 심연 기록이 없어요 — 첫 기록을 세워 보세요!' : '심연 리더보드를 불러오는 중…') + '</p>';

    return '<div class="nc-abyss">' +
      '<div class="nc-abyss-head">' +
        '<div class="nc-ab-head-tx"><p class="nc-ab-kicker">' + ico('swirl') + ' NEBULA ABYSS · 성운의 심연</p>' +
          '<h3>격주 리셋 · 12층 엔드게임 타워</h3>' +
          '<p>4인 파티 그대로 도전! 승리(★1) · <b>제한 턴 이내 승리</b>(★1) · <b>아군 전원 생존</b>(★1)으로 별 3개를 노리세요.</p></div>' +
        '<div class="nc-ab-season"><span class="nc-ab-sid">' + ico('calendar') + ' 시즌 ' + esc(sea.id) + '</span>' +
          '<span class="nc-ab-timer">' + ico('hourglass') + ' 리셋까지 <b data-abyss-timer>' + fmtLeft(sea.left) + '</b></span>' +
          (isAdmin() ? '<span class="nc-admin-tag">' + ico('crown') + ' 관리자 테스트 — 전체 층 개방</span>' : '') + '</div>' +
      '</div>' +
      '<div class="nc-ab-summary">' +
        '<div class="nc-ab-sum"><i>최고 도달</i><b>' + (a.bestFloor || 0) + ' <small>/ ' + ABYSS_FLOORS + '층</small></b></div>' +
        '<div class="nc-ab-sum"><i>총 획득 별</i><b>★ ' + totalStars + ' <small>/ ' + (ABYSS_FLOORS * 3) + '</small></b></div>' +
        '<div class="nc-ab-sum"><i>이번 시즌 클리어</i><b>' + Object.keys(a.floorStars).length + ' <small>층</small></b></div>' +
        '<button class="ghost-btn sm nc-ab-refresh" type="button" data-abyss-refresh="1">' + ico('refresh') + ' 랭킹 새로고침</button>' +
      '</div>' +
      (seasonDone ? '<div class="nc-ab-lock">' + ico('lock') + ' <b>12층 정복 완료</b> — 다음 초기화(시즌)까지 어떤 층도 재도전할 수 없어요. <i>리셋까지 ' + fmtLeft(sea.left) + '</i></div>' : '') +
      '<h4 class="nc-sec-title">' + ico('tower') + ' 1 ~ 12층 도전</h4>' +
      '<div class="nc-floor-grid">' + floorsHtml + '</div>' +
      '<h4 class="nc-sec-title">' + ico('gift') + ' 총 별 달성 보상</h4>' +
      '<div class="nc-tier-list">' + tiersHtml + '</div>' +
      '<h4 class="nc-sec-title">' + ico('trophy') + ' 이번 시즌 심연 리더보드 <span class="nc-sec-sub">최고 도달 층 → 총 별 → 최소 클리어 턴</span></h4>' +
      '<div class="nc-ab-lb">' + lbHtml + '</div>' +
    '</div>';
  }
  function bindAbyss(root, rerender) {
    root.querySelectorAll('[data-abyss-floor]').forEach(function (b) {
      b.addEventListener('click', function () { startAbyss(Number(b.getAttribute('data-abyss-floor')) || 1, root, rerender); });
    });
    root.querySelectorAll('[data-abyss-tier]').forEach(function (b) {
      b.addEventListener('click', function () { claimAbyssTier(Number(b.getAttribute('data-abyss-tier')) || 0, rerender); });
    });
    var rf = root.querySelector('[data-abyss-refresh]');
    if (rf) rf.addEventListener('click', function () { loadAbyssLeaderboard(true).then(function () { if (rerender) rerender(); }); });
    if (!abyssLbCache.list) loadAbyssLeaderboard(false).then(function () { if (advMode === 'abyss' && advRerender) { var sc = advRoot ? advRoot.querySelector('.adv-body') : null; advRerender(); } });
    stopAdvTimers();
    advTimer = setInterval(function () {
      if (document.hidden) return;                     // ⚡ v208 — 숨긴 탭에서는 타이머 텍스트 갱신 정지
      var el = root.querySelector('[data-abyss-timer]'); if (!el) return;
      var txt = fmtLeft(abyssSeason().left);
      if (el.textContent !== txt) el.textContent = txt;
    }, 1000);
  }
  function claimAbyssTier(stars, rerender) {
    var a = abyssState(); var t = null;
    ABYSS_STAR_TIERS.forEach(function (x) { if (x.stars === stars) t = x; });
    if (!t) return;
    if (abyssTotalStarsOf(a) < t.stars) { BR().toast('아직 별이 부족해요 (' + abyssTotalStarsOf(a) + '/' + t.stars + ')', 'warn'); return; }
    if (a.claimedTiers[t.stars]) { BR().toast('이미 수령한 보상이에요.'); return; }
    a.claimedTiers[t.stars] = Date.now();
    var lines = grantAbyssReward({ gems: t.gems, embers: t.embers, items: t.items, starlight: t.starlight, cardBox: t.cardBox }, '심연 별 보상');
    BR().saveState({ immediate: true });
    BR().logActivity('adventure', '🌀 성운의 심연 ★' + t.stars + ' 보상 수령', { kind: 'abyss', stars: t.stars });
    BR().toast('★' + t.stars + ' 보상을 받았어요!', 'gold');
    if (rerender) rerender();
  }
  function startAbyss(floor, root, rerender) {
    if (!isEnabled('abyss')) return;
    if (!global.GachaTeamBattle) { BR().toast('배틀 모듈을 불러오지 못했어요.', 'warn'); return; }
    var a = abyssState();
    /* 🌌 12층 완주 후 — 다음 리셋까지 전 층 잠금 */
    if (abyssSeasonComplete(a)) { BR().toast('🌀 12층 정복 완료 — 다음 심연 초기화(시즌)까지 재도전할 수 없어요.', 'warn'); return; }
    /* ✅ 이미 클리어한 층은 다시 도전 불가 */
    if (Number(a.floorStars[floor]) > 0) { BR().toast('이미 클리어한 ' + floor + '층이에요 — 다음 층에 도전해 주세요!', 'warn'); return; }
    var unlocked = floor === 1 || !!a.floorStars[floor - 1];
    if (!unlocked) { BR().toast('이전 층을 먼저 클리어해야 해요!', 'warn'); return; }
    try {
      var ids = global.GachaParty ? global.GachaParty.ids(BR().state) : [];
      if (!ids.length && !Object.keys(BR().state.owned || {}).length) { BR().toast('출전할 카드가 없어요. 뽑기로 카드를 먼저 모아 주세요!', 'warn'); return; }
    } catch (e) {}
    stopAdvTimers();
    var def = abyssFloorDef(floor);
    var cfg = {
      label: ico('swirl') + ' 성운의 심연 ' + floor + '층',
      icon: ico('swirl'),
      phases: [{ foes: def.foes, label: def.boss ? '심연 보스' : '심연의 수호자' }],
      foeMul: def.foeMul, skillMul: def.skillMul,
      tip: floor + '층 · 제한 ' + def.turnLimit + '턴 · 적 ' + def.count + '명' + (def.boss ? ' (보스)' : ''),
      onWin: function (S) {
        var live = abyssState();
        var turn = Math.max(1, Number(S && S.round) || 1);
        var allAlive = !!(S && S.allies && S.allies.every(function (u) { return u.alive; }));
        var stars = 1 + (turn <= def.turnLimit ? 1 : 0) + (allAlive ? 1 : 0);
        var prev = Number(live.floorStars[floor]) || 0;
        var firstClear = !live.cleared[floor];
        live.floorStars[floor] = Math.max(prev, stars);
        if (firstClear) live.cleared[floor] = Date.now();
        if (!live.bestTurns[floor] || turn < live.bestTurns[floor]) live.bestTurns[floor] = turn;
        live.bestFloor = Math.max(Number(live.bestFloor) || 0, floor);
        var lines = [];
        if (firstClear) {
          lines = grantAbyssReward(abyssFirstReward(floor), '심연 ' + floor + '층');
          BR().logActivity('adventure', '🌀 성운의 심연 ' + floor + '층 클리어 · 별 ' + stars + '/3 · ' + turn + '턴', { kind: 'abyss', floor: floor, stars: stars, turns: turn });
        }
        BR().recordResult('adventure', { win: true, mode: '심연 ' + floor + '층', reward: 0 });
        BR().saveState({ immediate: true });
        publishAbyss();
        var res = {
          title: ico('swirl') + ' 심연 ' + floor + '층 클리어!',
          lines: ['<b>별 평가</b> ' + abyssStarsHtml(stars) + ' — ' + [stars >= 1 ? '승리' : '', turn <= def.turnLimit ? def.turnLimit + '턴 이내 승리' : def.turnLimit + '턴 초과(' + turn + '턴)', allAlive ? '아군 전원 생존' : '아군 전사 발생'].filter(Boolean).join(' · ')]
            .concat(lines.length ? lines : [ico('check') + ' 첫 클리어 보상은 이미 받았어요 — 더 높은 별에 다시 도전해 보세요!']),
          epilogue: floor < ABYSS_FLOORS ? '다음 ' + (floor + 1) + '층이 열렸어요!' : '심연의 정점에 도달했어요! 12층 정복 완료 — 다음 초기화(시즌)까지 재도전이 잠깁니다.'
        };
        /* ⚡ 바로 다음 층으로 — 1~11층 클리어 시 승리 팝업의 가장 큰 버튼 */
        if (floor < ABYSS_FLOORS) {
          res.nextLabel = ico('bolt') + ' 다음 ' + (floor + 1) + '층 도전';
          res.onNext = function () { startAbyss(floor + 1, root, rerender); };
        }
        return res;
      },
      onLose: function () {
        BR().recordResult('adventure', { win: false, mode: '심연 ' + floor + '층', reward: 0 });
      },
      onBack: function () {
        if (global.GachaTeamBattle) global.GachaTeamBattle.teardown();
        if (rerender) rerender();
      }
    };
    if (global.GachaTeamBattle) global.GachaTeamBattle.mount(root, BR());
    var ok = global.GachaTeamBattle.startCustom(cfg);
    if (!ok && rerender) rerender();
  }
  function seaKey() { return abyssSeason().id; }

  /* ══════════════════════════════════════════════════════════════════════
   *  🐉 주말 협동 월드 보스
   * ==================================================================== */
  var WB_MAX_HP = 5000000;
  var WB_NAME = '성운을 삼킨 심연룡';
  var WB_TIERS = [
    { dmg: 1000,   gems: 60,   embers: 80 },
    { dmg: 10000,  gems: 180,  embers: 200, items: { lvup_m: 1 } },
    { dmg: 50000,  gems: 400,  embers: 400, items: { lvup_l: 1 } },
    { dmg: 200000, gems: 800,  embers: 800, starlight: 10 },
    { dmg: 1000000, gems: 1500, embers: 1500, starlight: 30, cardBox: 1 }
  ];
  function worldSeason(now) {
    now = now == null ? Date.now() : now;
    var kst = now + 9 * 3600 * 1000;
    var d = new Date(kst);
    var dow = d.getUTCDay();
    var sinceMon = (dow + 6) % 7;
    var monKst = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - sinceMon * 86400000;
    var start = monKst - 9 * 3600 * 1000;
    var end = start + 7 * 86400000;
    var md = new Date(start + 9 * 3600 * 1000);
    var id = 'WB-' + md.getUTCFullYear() + two(md.getUTCMonth() + 1) + two(md.getUTCDate());
    return { id: id, start: start, end: end, left: Math.max(0, end - now), weekend: isWeekendKst(now), kstNow: kst };
  }
  function worldState() {
    var st = BR().state;
    if (!st.ncWorld || typeof st.ncWorld !== 'object') st.ncWorld = { totalDamage: 0, claimedTiers: {}, seasonDamage: {}, seasonClaimed: {} };
    var w = st.ncWorld;
    if (!w.claimedTiers || typeof w.claimedTiers !== 'object') w.claimedTiers = {};
    if (!w.seasonDamage || typeof w.seasonDamage !== 'object') w.seasonDamage = {};
    if (!w.seasonClaimed || typeof w.seasonClaimed !== 'object') w.seasonClaimed = {};
    w.totalDamage = Math.max(0, Math.floor(Number(w.totalDamage) || 0));
    return w;
  }
  var wbServerCache = { seasonId: '', data: null, loading: null };
  function defaultWb(sea) {
    return { seasonId: sea.id, bossName: WB_NAME, maxHp: WB_MAX_HP, remainingHp: WB_MAX_HP, totalDamage: 0, contributors: {}, startedAt: sea.start, updatedAt: Date.now() };
  }
  function loadWorldBoss(force) {
    var sea = worldSeason();
    if (wbServerCache.seasonId === sea.id && wbServerCache.data && !force) return Promise.resolve(wbServerCache.data);
    if (wbServerCache.loading && !force) return wbServerCache.loading;
    var fb = FB(); if (!fb) return Promise.resolve(defaultWb(sea));
    wbServerCache.seasonId = sea.id;
    wbServerCache.loading = fb.get('/worldBoss/' + sea.id).then(function (data) {
      var rec = (data && typeof data === 'object') ? data : defaultWb(sea);
      if (!rec.maxHp) rec.maxHp = WB_MAX_HP;
      if (rec.remainingHp == null) rec.remainingHp = Math.max(0, rec.maxHp - (Number(rec.totalDamage) || 0));
      if (!rec.contributors || typeof rec.contributors !== 'object') rec.contributors = {};
      rec.totalDamage = Math.max(0, Number(rec.totalDamage) || 0);
      wbServerCache.data = rec; wbServerCache.loading = null; return rec;
    }, function () { wbServerCache.loading = null; if (!wbServerCache.data) { wbServerCache.seasonId = sea.id; wbServerCache.data = defaultWb(sea); } return wbServerCache.data; });
    return wbServerCache.loading;
  }
  function wbRecord() { var sea = worldSeason(); if (wbServerCache.seasonId === sea.id && wbServerCache.data) return wbServerCache.data; return defaultWb(sea); }
  function submitWorldDamage(dmg) {
    dmg = Math.max(1, Math.floor(Number(dmg) || 0));
    var sea = worldSeason(), w = worldState(), me = BR().me && BR().me(); if (!me) return Promise.resolve(0);
    w.totalDamage += dmg;
    w.seasonDamage[sea.id] = (Number(w.seasonDamage[sea.id]) || 0) + dmg;
    BR().saveState({ immediate: true });
    var fb = FB(); if (!fb) return Promise.resolve(dmg);
    return loadWorldBoss(true).then(function () {
      var rec = wbServerCache.data || defaultWb(sea);
      rec.seasonId = sea.id; rec.bossName = rec.bossName || WB_NAME; rec.maxHp = Number(rec.maxHp) || WB_MAX_HP;
      rec.totalDamage = Math.max(0, Number(rec.totalDamage) || 0) + dmg;
      rec.remainingHp = Math.max(0, rec.maxHp - rec.totalDamage);
      rec.contributors = rec.contributors || {};
      var c = rec.contributors[me.id] || { uid: me.id, nick: (w && BR().state.profile && BR().state.profile.nick) || me.nick || me.id, damage: 0, hits: 0 };
      c.nick = (BR().state.profile && BR().state.profile.nick) || me.nick || me.id;
      c.damage = Math.max(0, Number(c.damage) || 0) + dmg;
      c.hits = Math.max(0, Number(c.hits) || 0) + 1;
      c.updatedAt = Date.now();
      rec.contributors[me.id] = c;
      rec.updatedAt = Date.now();
      wbServerCache.data = rec;
      return fb.put('/worldBoss/' + sea.id, rec).catch(function () { return rec; });
    }).then(function () { return dmg; });
  }
  function wbTierClaimed(seaId, dmg) { var w = worldState(); var sc = w.seasonClaimed[seaId] || {}; return !!sc[dmg]; }
  function claimWbTier(dmg, rerender) {
    var sea = worldSeason(), w = worldState(); var t = null;
    WB_TIERS.forEach(function (x) { if (x.dmg === dmg) t = x; });
    if (!t) return;
    var mine = Number(w.seasonDamage[sea.id]) || 0;
    if (mine < t.dmg) { BR().toast('내 누적 딜이 부족해요 (' + fmt(mine) + ' / ' + fmt(t.dmg) + ')', 'warn'); return; }
    if (wbTierClaimed(sea.id, dmg)) { BR().toast('이미 수령한 보상이에요.'); return; }
    w.seasonClaimed[sea.id] = w.seasonClaimed[sea.id] || {};
    w.seasonClaimed[sea.id][dmg] = Date.now();
    grantAbyssReward({ gems: t.gems, embers: t.embers, items: t.items, starlight: t.starlight, cardBox: t.cardBox }, '월드 보스 보상');
    BR().saveState({ immediate: true });
    BR().logActivity('adventure', '🐉 주말 협동 월드 보스 기여 보상 ' + fmt(t.dmg) + ' 딜 수령', { kind: 'worldboss', dmg: t.dmg });
    BR().toast('월드 보스 기여 보상을 받았어요!', 'gold');
    if (rerender) rerender();
  }
  function worldBossHtml() {
    var sea = worldSeason(), w = worldState(), rec = wbRecord();
    var maxHp = Number(rec.maxHp) || WB_MAX_HP;
    var total = Number(rec.totalDamage) || 0;
    var remain = Math.max(0, maxHp - total);
    var pct = Math.max(0, Math.min(100, total / maxHp * 100));
    var mineSeason = Number(w.seasonDamage[sea.id]) || 0;
    var canEnter = sea.weekend || isAdmin();
    var contribs = rec.contributors || {};
    var list = Object.keys(contribs).map(function (uid) { var c = contribs[uid] || {}; return { uid: uid, nick: c.nick || uid, damage: Number(c.damage) || 0, hits: Number(c.hits) || 0 }; })
      .sort(function (a, b) { return b.damage - a.damage || a.uid.localeCompare(b.uid); });
    var myRank = -1; list.forEach(function (r, i) { if (BR().me && BR().me().id === r.uid) myRank = i + 1; });
    var rowsHtml = list.length ? list.slice(0, 10).map(function (r, i) {
      var me = BR().me && BR().me().id === r.uid;
      return '<div class="nc-lb-row' + (me ? ' is-me' : '') + '">' +
        '<span class="nc-lb-rank">' + (i + 1) + '</span>' +
        '<span class="nc-lb-nick"><b>' + esc(r.nick) + '</b><i>@' + esc(r.uid) + '</i></span>' +
        '<span class="nc-lb-stat">' + fmt(r.damage) + '</span>' +
        '<span class="nc-lb-stat turns">' + r.hits + '회</span>' +
      '</div>';
    }).join('') : '<p class="empty-note">아직 이번 주 월드 보스에 기여한 유저가 없어요 — 첫 공격을 시작해 보세요!</p>';
    var tiersHtml = WB_TIERS.map(function (t) {
      var ok = mineSeason >= t.dmg, claimed = wbTierClaimed(sea.id, t.dmg);
      var chips = '<span class="nc-arw">' + ico('jade') + '+' + fmt(t.gems) + '</span><span class="nc-arw">' + ico('sparkle') + '+' + fmt(t.embers) + '</span>' +
        (t.starlight ? '<span class="nc-arw">' + ico('brightstar') + '+' + t.starlight + '</span>' : '') +
        (t.items && t.items.lvup_m ? '<span class="nc-arw">' + ico('potion') + '중급×1</span>' : '') +
        (t.items && t.items.lvup_l ? '<span class="nc-arw">' + ico('potion') + '상급×1</span>' : '') +
        (t.cardBox ? '<span class="nc-arw">' + ico('dice') + '카드 상자×1</span>' : '');
      return '<div class="nc-tier' + (ok ? ' is-ok' : '') + (claimed ? ' is-claimed' : '') + '">' +
        '<span class="nc-tier-star">' + fmt(t.dmg) + '</span><div class="nc-tier-rw">' + chips + '</div>' +
        (claimed ? '<span class="nc-tier-state">' + ico('check') + ' 수령 완료</span>'
          : (ok ? '<button class="solid-btn sm" type="button" data-wb-tier="' + t.dmg + '">' + ico('gift') + ' 받기</button>'
                : '<span class="nc-tier-state">' + fmt(mineSeason) + ' / ' + fmt(t.dmg) + '</span>')) +
      '</div>';
    }).join('');
    var nextOpen = '토·일 KST 00:00 ~ 23:59';
    return '<div class="nc-wb">' +
      '<div class="nc-wb-head">' +
        '<div class="nc-ab-head-tx"><p class="nc-ab-kicker">' + ico('dragon') + ' WEEKEND CO-OP · 주말 협동 월드 보스</p>' +
          '<h3>' + esc(rec.bossName || WB_NAME) + ' <em>' + ico('heart') + ' ' + fmt(maxHp) + ' HP</em></h3>' +
          '<p>이번 주말 모두가 같은 보스를 함께 공격해요 — 전투에서 입힌 누적 딜이 서버 월드 보스 HP에 합산됩니다.</p></div>' +
        '<div class="nc-ab-season"><span class="nc-ab-sid">' + ico('calendar') + ' 시즌 ' + esc(sea.id) + '</span>' +
          '<span class="nc-ab-timer">' + (sea.weekend ? ico('online') + ' <b>주말 개방 중</b>' : ico('hourglass') + ' 다음 주말 <b>' + fmtLeft(sea.left) + '</b> 후') + '</span>' +
          (isAdmin() && !sea.weekend ? '<span class="nc-admin-tag">' + ico('crown') + ' 관리자 테스트 모드 — 요일 무관 입장 가능</span>' : '') + '</div>' +
      '</div>' +
      '<div class="nc-wb-progress">' +
        '<div class="nc-wb-bar"><i style="width:' + pct.toFixed(2) + '%"></i></div>' +
        '<div class="nc-wb-nums"><span>공동 누적 딜 <b>' + fmt(total) + '</b></span><span>남은 HP <b>' + fmt(remain) + '</b> / ' + fmt(maxHp) + '</span><span>' + pct.toFixed(2) + '%</span></div>' +
      '</div>' +
      '<div class="nc-ab-summary">' +
        '<div class="nc-ab-sum"><i>내 주간 누적 딜</i><b>' + fmt(mineSeason) + '</b></div>' +
        '<div class="nc-ab-sum"><i>내 서버 순위</i><b>' + (myRank > 0 ? '#' + myRank : '—') + '</b></div>' +
        '<div class="nc-ab-sum"><i>내 통산 누적 딜</i><b>' + fmt(w.totalDamage) + '</b></div>' +
        '<button class="solid-btn nc-wb-go" type="button" data-wb-fight="1"' + (canEnter ? '' : ' disabled') + '>' + ico('sword') + (canEnter ? ' 월드 보스 도전' : '주말에 열려요') + '</button>' +
      '</div>' +
      '<p class="nc-wb-note">' + ico('bulb') + (sea.weekend ? '주말 개방 중 — 패배해도 입힌 딜은 누적됩니다!' : (isAdmin() ? '관리자 테스트 모드로 지금 입장할 수 있어요. 실제 유저 오픈은 ' + nextOpen + '입니다.' : '월드 보스는 ' + nextOpen + '에 열립니다.')) + '</p>' +
      '<h4 class="nc-sec-title">' + ico('gift') + ' 기여도 보상 <span class="nc-sec-sub">이번 주 내 누적 딜 기준</span></h4>' +
      '<div class="nc-tier-list">' + tiersHtml + '</div>' +
      '<h4 class="nc-sec-title">' + ico('trophy') + ' 서버 기여도 TOP 랭킹' +
        '<button class="ghost-btn sm nc-ab-refresh" type="button" data-wb-refresh="1">' + ico('refresh') + ' 새로고침</button></h4>' +
      '<div class="nc-ab-lb">' + rowsHtml + '</div>' +
    '</div>';
  }
  function bindWorldBoss(root, rerender) {
    var go = root.querySelector('[data-wb-fight]');
    if (go) go.addEventListener('click', function () { startWorldBoss(root, rerender); });
    root.querySelectorAll('[data-wb-tier]').forEach(function (b) {
      b.addEventListener('click', function () { claimWbTier(Number(b.getAttribute('data-wb-tier')) || 0, rerender); });
    });
    var rf = root.querySelector('[data-wb-refresh]');
    if (rf) rf.addEventListener('click', function () { loadWorldBoss(true).then(function () { if (rerender) rerender(); }); });
    if (!wbServerCache.data || wbServerCache.seasonId !== worldSeason().id) loadWorldBoss(false).then(function () { if (advMode === 'worldboss' && advRerender) advRerender(); });
  }
  function startWorldBoss(root, rerender) {
    if (!isEnabled('coopAndGift')) return;
    var sea = worldSeason();
    if (!sea.weekend && !isAdmin()) { BR().toast('협동 월드 보스는 주말(토·일 KST)에 열려요!', 'warn'); return; }
    if (!global.GachaTeamBattle) { BR().toast('배틀 모듈을 불러오지 못했어요.', 'warn'); return; }
    try {
      var ids = global.GachaParty ? global.GachaParty.ids(BR().state) : [];
      if (!ids.length && !Object.keys(BR().state.owned || {}).length) { BR().toast('출전할 카드가 없어요. 뽑기로 카드를 먼저 모아 주세요!', 'warn'); return; }
    } catch (e) {}
    stopAdvTimers();
    var pool = (BR().byGrade('SSS+') || []).filter(function (c) { return c && !c.deleted; });
    var bossCard = BR().card('sssp_off_08') || pool[0] || (BR().pool() || [])[0];
    if (!bossCard) { BR().toast('보스 카드를 찾을 수 없어요.', 'warn'); return; }
    var cfg = {
      label: ico('dragon') + ' 협동 월드 보스 · ' + WB_NAME,
      icon: ico('dragon'),
      phases: [{ foes: [{ card: bossCard, name: WB_NAME, hpMul: 18, atkMul: 1.0, defMul: 1.05, boss: true, spGain: 16, skillCd: 1 }], label: '월드 보스' }],
      foeMul: 1.15, skillMul: 1.1,
      tip: '주말 협동 월드 보스 — 공동 HP ' + fmt(WB_MAX_HP) + ' · 패배해도 입힌 딜은 누적됩니다' + (isAdmin() && !sea.weekend ? ' (관리자 테스트 모드)' : ''),
      onWin: function (S) {
        return worldBossResult(S, true, rerender);
      },
      onLose: function (S) {
        var res = worldBossResult(S, false, rerender);
        BR().recordResult('adventure', { win: false, mode: '월드 보스', reward: 0 });
        return res;
      },
      onBack: function () {
        if (global.GachaTeamBattle) global.GachaTeamBattle.teardown();
        if (rerender) rerender();
      }
    };
    global.GachaTeamBattle.mount(root, BR());
    var ok = global.GachaTeamBattle.startCustom(cfg);
    if (!ok && rerender) rerender();
  }
  function worldBossResult(S, won, rerender) {
    var foe = S && S.enemies && S.enemies[0];
    var dmg = 1;
    if (foe) dmg = Math.max(1, Math.round((Number(foe.maxHp) || 0) - Math.max(0, Number(foe.hp) || 0)));
    if (!foe) dmg = Math.max(1, Number(S && S.round) || 1);
    submitWorldDamage(dmg);
    if (won) {
      BR().recordResult('adventure', { win: true, mode: '월드 보스', reward: 0 });
      BR().logActivity('adventure', '🐉 주말 협동 월드 보스 공격 성공 · 딜 +' + fmt(dmg), { kind: 'worldboss', dmg: dmg });
    } else {
      BR().logActivity('adventure', '🐉 주말 협동 월드 보스 공격 · 딜 +' + fmt(dmg), { kind: 'worldboss', dmg: dmg });
    }
    var w = worldState();
    return {
      title: ico('dragon') + (won ? ' 월드 보스 격파!' : ' 월드 보스 공격 완료'),
      lines: [
        ico('impact') + ' 이번 전투 딜량 <b>' + fmt(dmg) + '</b> — 서버 월드 보스에 합산했어요!',
        ico('trophy') + ' 내 주간 누적 딜 <b>' + fmt(Number(w.seasonDamage[worldSeason().id]) || 0) + '</b> · 통산 <b>' + fmt(w.totalDamage) + '</b>',
        ico('bulb') + ' 협동 월드 보스 화면에서 기여도 보상을 받을 수 있어요.'
      ]
    };
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  🤝 친구 번개 품앗이 (+5 / 하루 1회 / 수령 상한 30)
   * ==================================================================== */
  var GIFT_AMOUNT = 5;
  var GIFT_CLAIM_DAILY_CAP = 30;
  function giftState() {
    var st = BR().state;
    if (!st.ncGift || typeof st.ncGift !== 'object') st.ncGift = { sent: {}, claimedDay: '', claimedCount: 0, sentTotal: 0 };
    var g = st.ncGift;
    if (!g.sent || typeof g.sent !== 'object') g.sent = {};
    if (g.claimedDay !== kstDayKey()) { g.claimedDay = kstDayKey(); g.claimedCount = 0; }
    g.sentTotal = Math.max(0, Math.floor(Number(g.sentTotal) || 0));
    g.claimedCount = Math.max(0, Math.floor(Number(g.claimedCount) || 0));
    return g;
  }
  function sentToday(fid) {
    var g = giftState(); var day = kstDayKey();
    return !!(g.sent[day] && g.sent[day][fid]);
  }
  function giftBtnHtml(fid) {
    if (!isEnabled('coopAndGift')) return '';
    var done = sentToday(fid);
    return '<button class="friend-gift nc-gift-btn' + (done ? ' is-done' : '') + '" data-ncgift="' + esc(fid) + '" type="button"' + (done ? ' disabled' : '') + ' title="' + esc(fid) + ' 님에게 번개 +5 선물 (하루 1회)">' +
      ico('stamina') + (done ? ' 오늘 선물 완료' : ' 번개 +5') + '</button>';
  }
  function sendGift(fid, nick) {
    if (!isEnabled('coopAndGift')) return Promise.resolve(false);
    if (!fid || fid === (BR().me() || {}).id) return Promise.resolve(false);
    if (sentToday(fid)) { BR().toast('오늘은 이미 이 친구에게 번개를 보냈어요.', 'warn'); return Promise.resolve(false); }
    var fb = FB(); if (!fb) return Promise.resolve(false);
    var g = giftState(), me = BR().me(), day = kstDayKey();
    var key = encodeURIComponent(me.id + '__' + day);
    var rec = { kind: 'lightning', from: me.id, fromNick: (BR().state.profile && BR().state.profile.nick) || me.nick || me.id, amount: GIFT_AMOUNT, day: day, t: Date.now(), claimed: false };
    return fb.put('/gifts/' + encodeURIComponent(fid) + '/' + key, rec).then(function () {
      if (!g.sent[day]) g.sent[day] = {};
      g.sent[day][fid] = Date.now();
      g.sentTotal += 1;
      BR().saveState({ immediate: true });
      BR().logActivity('social', '⚡ @' + fid + ' 님에게 번개 +' + GIFT_AMOUNT + ' 선물', { target: '@' + fid, amount: GIFT_AMOUNT });
      BR().toast('@' + fid + ' 님에게 번개 +' + GIFT_AMOUNT + '을 보냈어요!', 'gold');
      return true;
    }, function () { BR().toast('번개 선물을 보내지 못했어요. 잠시 후 다시 시도해 주세요.', 'warn'); return false; });
  }
  var giftInbox = { list: null, loading: null };
  function loadGiftInbox(force) {
    var fb = FB(); if (!fb) return Promise.resolve([]);
    if (giftInbox.list && !force) return Promise.resolve(giftInbox.list);
    if (giftInbox.loading && !force) return giftInbox.loading;
    var me = BR().me(); if (!me) return Promise.resolve([]);
    giftInbox.loading = fb.get('/gifts/' + encodeURIComponent(me.id)).then(function (map) {
      var list = [];
      if (map && typeof map === 'object') {
        Object.keys(map).forEach(function (k) {
          var r = map[k]; if (!r || typeof r !== 'object' || r.claimed) return;
          if (r.kind === 'credits' || r.kind === 'card') return;   // 🎁 v206 선물 거래소 기록은 번개 선물함에서 제외
          list.push({ key: k, from: r.from || '', fromNick: r.fromNick || r.from || '', amount: Math.max(1, Number(r.amount) || GIFT_AMOUNT), day: r.day || '', t: Number(r.t) || 0 });
        });
      }
      list.sort(function (a, b) { return (b.t || 0) - (a.t || 0); });
      giftInbox.list = list; giftInbox.loading = null; return list;
    }, function () { giftInbox.loading = null; return giftInbox.list || []; });
    return giftInbox.loading;
  }
  function giftInboxHtml() {
    if (!isEnabled('coopAndGift')) return '';
    var g = giftState();
    var left = Math.max(0, GIFT_CLAIM_DAILY_CAP - (g.claimedCount || 0));
    return '<div class="nc-giftbox" id="ncGiftBox">' +
      '<div class="nc-gb-head"><span class="nc-gb-ic">' + ico('gift') + '</span>' +
        '<div class="nc-gb-tx"><b>번개 선물함</b><i>친구가 보낸 번개 — 하루 최대 ' + GIFT_CLAIM_DAILY_CAP + '개까지 받을 수 있어요 (오늘 수령 ' + fmt(g.claimedCount) + '/' + GIFT_CLAIM_DAILY_CAP + ' · 남은 ' + fmt(left) + ')</i></div></div>' +
      '<div class="nc-gb-body" id="ncGiftList"><p class="nc-gb-loading">선물함을 불러오는 중…</p></div>' +
    '</div>';
  }
  function mountGiftBox(host, refresh) {
    if (!host) return;
    loadGiftInbox(true).then(function (list) {
      if (!document.body.contains(host)) return;
      var g = giftState();
      var left = Math.max(0, GIFT_CLAIM_DAILY_CAP - (g.claimedCount || 0));
      var body = host.querySelector('#ncGiftList') || host;
      if (!list.length) {
        body.innerHTML = '<p class="empty-note">받은 번개 선물이 없어요. 친구 목록에서 친구에게 번개 +5를 보내 보세요!</p>';
        return;
      }
      var total = list.reduce(function (s, x) { return s + x.amount; }, 0);
      var claimable = Math.min(total, left);
      body.innerHTML =
        '<div class="nc-gift-list">' + list.slice(0, 8).map(function (x) {
          return '<span class="nc-gift-item">' + ico('stamina') + ' <b>@' + esc(x.from) + '</b> <em>+' + x.amount + '</em></span>';
        }).join('') + (list.length > 8 ? '<span class="nc-gift-more">외 ' + (list.length - 8) + '개</span>' : '') + '</div>' +
        '<div class="nc-gift-act">' +
          '<span class="nc-gift-total">받은 선물 <b>' + list.length + '개</b> · 합계 <b>' + ico('stamina') + ' +' + fmt(total) + '</b></span>' +
          '<button class="solid-btn sm" id="ncGiftClaimAll" type="button"' + (claimable > 0 ? '' : ' disabled') + '>' + ico('gift') + (claimable > 0 ? ' 일괄 수령 (+' + fmt(claimable) + ')' : ' 오늘 수령 한도 도달') + '</button>' +
        '</div>';
      var claimBtn = body.querySelector('#ncGiftClaimAll');
      if (claimBtn) claimBtn.addEventListener('click', function () { claimAllGifts(list, refresh); });
    });
  }
  function claimAllGifts(list, refresh) {
    if (!isEnabled('coopAndGift')) return;
    var g = giftState(), fb = FB(), me = BR().me(); if (!fb || !me) return;
    var left = Math.max(0, GIFT_CLAIM_DAILY_CAP - (g.claimedCount || 0));
    if (left < GIFT_AMOUNT) { BR().toast('오늘 받을 수 있는 번개 선물 한도를 다 채웠어요.', 'warn'); return; }
    var chosen = [], sum = 0;
    list.forEach(function (x) {
      if (sum + x.amount <= left) { chosen.push(x); sum += x.amount; }
    });
    if (!chosen.length) { BR().toast('오늘 수령 한도가 부족해요.', 'warn'); return; }
    var jobs = chosen.map(function (x) {
      return fb.patch('/gifts/' + encodeURIComponent(me.id) + '/' + encodeURIComponent(x.key), { claimed: true, claimedAt: Date.now() })
        .then(function () { return x; }, function () { return null; });
    });
    Promise.all(jobs).then(function (done) {
      var okList = done.filter(Boolean);
      var got = 0;
      okList.forEach(function (x) { got += x.amount; });
      if (got <= 0) { BR().toast('선물을 수령하지 못했어요. 잠시 후 다시 시도해 주세요.', 'warn'); return; }
      var added = BR().addStamina ? BR().addStamina(got) : got;
      g.claimedCount = Math.min(GIFT_CLAIM_DAILY_CAP, (g.claimedCount || 0) + got);
      giftInbox.list = null;
      BR().saveState({ immediate: true });
      BR().logActivity('social', '⚡ 친구 번개 선물 일괄 수령 · 번개 +' + fmt(got), { amount: got });
      BR().toast('번개 선물을 받았어요! ' + ico('stamina') + ' +' + fmt(added != null ? added : got), 'gold');
      if (refresh) refresh();
    });
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  📣 대규모 업데이트 안내 (What's New)
   *  ---------------------------------------------------------------------
   *  · 버전당 유저 1회 — localStorage 에 본 버전을 기록해 다시 뜨지 않습니다.
   *  · ⚠️ 아직 공개되지 않은(featureFlags=false) 기능은 일반 유저 팝업에 절대
   *    나오지 않습니다. 관리자(Singmingee)는 프리뷰로 전부 확인할 수 있어요.
   *  · 👑 관리자 기능(편집 · 속성 지정 · 공개 설정 · 유저 로그 등)은 플레이어가
   *    쓰지 않는 기능이라 팝업 항목으로 쓰지 않습니다 — 관리자에게도 뜨지 않아요.
   *  · 👑 편집 → 신규 기능 공개 설정에서 발행하면 그 버전으로 1회 팝업이 뜹니다.
   * ==================================================================== */
  var UPDATE_VER = '210';
  var WHATS_NEW = {
    version: 'v' + UPDATE_VER,
    date: '2026-12-19',
    title: "🧹 UI 대정돈 · ⏳ 성운의 시련 시인성 개선 · 🎵 메인화면 배경음 교체 (v210)",
    sub: "파티 성흔 칩과 PWA 홈 버튼의 자잘한 버그를 고치고, 성운 탐험대 홈 카드와 성운의 시련(편성 · 순위표 · 보상)을 한눈에 들어오게 새로 다듬었습니다. NEW 배지도 반짝이는 새 디자인으로 바뀌었고, 메인 화면 배경음과 스페셜 워프 배경음 전환도 부드러워졌어요.",
    items: [
      { ico: 'gem', title: "🧹 파티 편성 성흔 칩 정리", text: "4인 파티 편성 화면에서 성흔 유대 칩에 붙어 있던 내부 영문 키(1단계void 등)를 지우고, '공허 유대 · 1단계', '균열 추적 · 궁합'처럼 한글 이름과 단계만 깔끔하게 보이도록 고쳤습니다. 칩도 성흔 색에 맞춘 둥근 배지로 다듬었어요." },
      { ico: 'sparkle', title: "🆕 NEW 배지 업그레이드 · 홈 '성운 탐험대' 눌러서 열기", text: "홈 성운 탐험대 카드와 칩의 NEW 배지가 핑크 → 골드 → 시안 그라데이션에 반짝이는 셔머와 통통 튀는 펄스로 바뀌었습니다. 카드의 '성운 탐험대' 제목을 눌러도 바로 열리고, 홈 화면에 추가(PWA)로 열었을 때 상단 '홈' 버튼만 세로로 길어지던 문제도 고쳤어요." },
      { ico: 'hourglass', title: "⏳ 성운의 시련 — 편성 화면 시인성 전면 개선", text: "중복 제목을 없애고 1파티 · 2파티 슬롯에 카드 실제 썸네일과 등급 · 역할 · 속성 컬러 칩, 선명한 이름, 교체 버튼을 배치했습니다. 전반전(빙결)은 아이스 블루, 후반전(용암)은 엠버 코랄로 보스 카드를 구분하고 약점 속성 · 기믹 안내 글씨를 키웠습니다. 난이도 I~IV는 가로 4칸을 꽉 채우고 선택한 난이도가 골드로 빛나며, 추천 자동 편성 아래 떠 있던 빈 경고 아이콘도 정리했어요." },
      { ico: 'trophy', title: "🏆 성운의 시련 — 순위표 새 단장", text: "1 · 2 · 3위는 금 · 은 · 동 메달 카드로 눈에 띄게 강조하고, 각 줄에 순위 배지 · 닉네임 · 랭크 컬러 배지 · 큰 점수 · 난이도 배지 · 1 · 2파티 미니 카드 썸네일을 표시합니다. 내 최고 기록 배너를 상단에 고정했고, 기록이 없을 때는 [도전하러 가기] 버튼으로 바로 시작할 수 있어요." },
      { ico: 'gift', title: "🎁 성운의 시련 — 보상 탭 새 단장", text: "상단에 내 최고 점수에서 다음 보상 구간까지의 진행 바를 크게 보여 주고, 각 점수 구간을 목표 점수 · 랭크 배지 · 보상 아이콘 칩(성운 크레딧 · 은하옥 · 유물 파편 · 경험치 물약) · 상태 배지(수령 완료 / 달성! / 미달성)가 한눈에 들어오는 카드로 정리했습니다." },
      { ico: 'rocket', title: "🧭 원정 파견 · 성운 탐사 · 별빛 각인 정돈", text: "원정 파견과 성운 탐사 화면 위에 두 번 나오던 중복 제목을 정리하고, 안내 문구의 글씨를 더 밝고 읽기 쉽게 바꿨습니다." },
      { ico: 'warp', title: "🎵 메인화면 배경음 교체 · 스페셜 워프 배경음 페이드 전환", text: "타이틀 · 홈 화면의 배경음이 새 전용 곡으로 바뀌었습니다. 처음 들어갈 때와 화면으로 돌아올 때 부드럽게 페이드 인되고 다른 화면에선 자연스럽게 멈춰요. 스페셜 워프 배경음은 소리가 갑자기 크게 켜지지 않도록 페이드 인 · 아웃을 넣고, 두 곡이 곡 끝에서 자연스럽게 이어지도록 바꿨으며 볼륨도 살짝 줄였습니다." },
      { ico: 'brightstar', title: "⭐ 스페셜 ★5 별 등장 효과음 복구 · 카드 공개 순간 전용 곡 전환", text: "스페셜 ★5 연출에서 별 다섯 개가 하나씩 나타날 때마다 선명한 상승 차임이 빠지지 않고 울리도록 고쳤습니다. 카드가 공개되는 순간에는 스페셜 워프 전용 곡으로 부드럽게 전환돼요." },
      { ico: 'warp', title: "🚪 타이틀 2단계 입장 · ⚙ 설정 버튼", text: "타이틀 화면을 한 번 누르면 배경음이 바로 시작되고 버튼이 '한 번 더 눌러서 게임 시작'으로 바뀝니다. 한 번 더 누르면 홈으로 들어가며 홈 플레이리스트가 랜덤 위치에서 부드럽게 페이드 인돼요. 오른쪽 위 ⚙ 설정에서 전체 음소거 · 배경음악/효과음 볼륨 · 로그아웃을 바로 할 수 있습니다." },
      { ico: 'fire', title: "🐛 고스트 클릭 방지 · 로그아웃 확인 · 결과 표기 정리", text: "뽑기 SKIP·연출 닫기 직후 같은 터치가 뒤의 버튼을 누르던 문제를 막았고, 로그아웃은 확인 팝업을 거쳐야 진행돼요. 결과 요약의 등급 표기를 새 9단계(N ~ ASTRA)로 통일했고, '비틱!' 배너에 아이콘 코드가 글자로 보이던 버그와 ASTRA 연출 카드가 비어 보이던 문제, 스페셜 워프 최고 등급 연출이 일반과 같던 문제도 고쳤습니다." }
    ]
  };
  var updateNotice = null;          // /gacha/config/updateNotice (관리자 발행본)
  var updateNoticeLoaded = false;
  var wnOpen = false;
  var wnRetry = 0;
  function wnSeenKey(uid, ver) { return 'nebulaGacha.wn.seen.' + String(uid || 'guest') + '.' + String(ver || ''); }
  function wnSnoozeKey(uid) { return 'nebulaGacha.wn.snooze.' + String(uid || 'guest'); }
  function wnGet(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
  function wnSet(k, v) { try { window.localStorage.setItem(k, v); } catch (e) {} }
  function wnDel(k) { try { window.localStorage.removeItem(k); } catch (e) {} }
  function wnVisibleToMe(it) {
    if (!it) return true;
    if (it.adminOnly) return isAdmin();                     // 👑 편집 안내판에서만 쓰는 표시 (팝업에는 쓰지 않음)
    return isAdmin() || !it.flag || FLAGS[it.flag] === true;
  }
  /** 플레이어용 업데이트 팝업 항목인지 — 👑 관리자 전용 항목은 관리자에게도 팝업에 띄우지 않습니다 */
  function wnPlayerItem(it) {
    if (!it) return false;
    if (it.adminOnly) return false;
    return isAdmin() || !it.flag || FLAGS[it.flag] === true;
  }
  function loadUpdateNotice(force) {
    if (updateNoticeLoaded && !force) return Promise.resolve(updateNotice);
    var fb = FB(); if (!fb) return Promise.resolve(null);
    return fb.get('/config/updateNotice').then(function (d) {
      updateNotice = (d && typeof d === 'object' && !Array.isArray(d)) ? d : null;
      updateNoticeLoaded = true;
      return updateNotice;
    }, function () { updateNoticeLoaded = true; return updateNotice; });
  }
  /** 이 사용자에게 보여도 되는 업데이트 안내 (없으면 null) */
  function noticeForMe() {
    var pub = updateNotice;
    if (pub && Array.isArray(pub.items) && pub.items.length) {
      var items = pub.items.filter(function (it) { return wnPlayerItem(it); });
      if (!items.length) return null;
      var ver = String(pub.version || ('pub' + (pub.publishedAt || '')));
      return { version: ver, display: ver.replace(/-[0-9a-z]+$/i, ''), date: pub.date || '', title: pub.title || WHATS_NEW.title, sub: pub.sub || '', items: items, published: true };
    }
    var mine = WHATS_NEW.items.filter(function (it) { return wnPlayerItem(it); });
    if (!mine.length) return null;
    return { version: WHATS_NEW.version, display: WHATS_NEW.version, date: WHATS_NEW.date, title: WHATS_NEW.title, sub: WHATS_NEW.sub, items: mine, published: false };
  }
  function wnItemHtml(it) {
    return '<li class="nc-wn-item">' +
      '<span class="nc-wn-ic">' + ico(it.ico || 'sparkle') + '</span>' +
      '<span class="nc-wn-tx"><b>' + esc(it.title || '') + '</b>' + (it.text ? '<i>' + esc(it.text) + '</i>' : '') + '</span>' +
    '</li>';
  }
  /* 📄 What's New — 한 장에 다 담지 않고 3~4개씩 끊어서 보여 줍니다.
   *   · 화면 높이가 낮으면 3개, 넉넉하면 4개 — 어떤 화면에서도 팝업이 잘리지 않습니다
   *   · 아래에 ← 이전 · 1 / N · 다음 장 → 버튼, 마지막 장에서 확인 */
  function wnPerPage() {
    var h = window.innerHeight || 700;
    return h >= 820 ? 4 : 3;
  }
  function showWhatsNew(force) {
    var me = (BR() && BR().me) ? BR().me() : null;
    var n = noticeForMe();
    if (!n) return false;
    if (!force && wnSeenKey(me && me.id, n.version) && wnGet(wnSeenKey(me && me.id, n.version)) === '1') return false;
    if (wnOpen) return false;
    if (!force && ((global.NebulaPickupIntro && NebulaPickupIntro.isOpen && NebulaPickupIntro.isOpen()) || document.getElementById('pickupIntroRoot'))) return false;
    var old = document.getElementById('ncWhatsNewRoot');
    if (old && old.parentNode) old.parentNode.removeChild(old);
    wnOpen = true;
    var root = document.createElement('div');
    root.id = 'ncWhatsNewRoot';
    root.className = 'nc-wn-root';
    var items = n.items || [];
    var per = wnPerPage();
    var pages = [];
    for (var pi = 0; pi < items.length; pi += per) pages.push(items.slice(pi, pi + per));
    if (!pages.length) pages.push([]);
    var paged = pages.length > 1;
    root.innerHTML =
      '<div class="nc-wn-scrim"></div>' +
      '<div class="nc-wn-card' + (paged ? ' is-paged' : '') + '" role="dialog" aria-modal="true" aria-label="업데이트 안내">' +
        '<div class="nc-wn-head">' +
          '<p class="nc-wn-kicker">' + ico('sparkle') + ' UPDATE <b>' + esc(n.display || n.version) + '</b>' + (n.date ? ' <span>' + esc(n.date) + '</span>' : '') + (isAdmin() && !n.published ? ' <em class="nc-wn-admin">관리자 프리뷰</em>' : '') + '</p>' +
          '<h3>' + esc(n.title) + '</h3>' +
          (n.sub ? '<p class="nc-wn-sub">' + esc(n.sub) + '</p>' : '') +
        '</div>' +
        '<ul class="nc-wn-list" id="ncWnList">' + pages[0].map(wnItemHtml).join('') + '</ul>' +
        '<div class="nc-wn-foot">' +
          (paged ? '<div class="nc-wn-pager">' +
            '<button class="ghost-btn sm nc-wn-prev" type="button" data-wn="prev" aria-label="이전 장">← 이전</button>' +
            '<span class="nc-wn-count" id="ncWnCount">1 / ' + pages.length + '</span>' +
            '<button class="ghost-btn sm nc-wn-next" type="button" data-wn="next" aria-label="다음 장">다음 장 →</button>' +
          '</div>' : '') +
          '<p class="nc-wn-more">' + ico('clipboard') + ' 자세한 내용은 <b>패치노트</b>에서 확인해 주세요!</p>' +
          '<div class="nc-wn-btns">' +
            '<button class="ghost-btn sm nc-wn-snooze" type="button" data-wn="snooze">오늘 그만 보기</button>' +
            '<button class="ghost-btn sm nc-wn-notes" type="button" data-wn="notes">' + ico('clipboard') + ' 패치노트 보기</button>' +
            '<button class="solid-btn nc-wn-ok" type="button" data-wn="ok">' + ico('check') + ' 확인</button>' +
          '</div>' +
        '</div>' +
      '</div>';
    document.body.appendChild(root);
    document.body.classList.add('nc-wn-on');
    var meId = me && me.id;
    var page = 0;
    function renderPage() {
      var list = document.getElementById('ncWnList');
      if (list) {
        list.innerHTML = pages[page].map(wnItemHtml).join('');
        list.scrollTop = 0;
      }
      var cnt = document.getElementById('ncWnCount');
      if (cnt) cnt.textContent = (page + 1) + ' / ' + pages.length;
      var prev = root.querySelector('[data-wn="prev"]');
      var next = root.querySelector('[data-wn="next"]');
      if (prev) prev.disabled = page <= 0;
      if (next) next.disabled = page >= pages.length - 1;
      var ok = root.querySelector('[data-wn="ok"]');
      if (ok) ok.innerHTML = ico('check') + ' ' + (page >= pages.length - 1 ? '확인 · 시작하기' : '확인');
    }
    function goto(p) {
      var nx = Math.max(0, Math.min(pages.length - 1, p));
      if (nx === page) return;
      page = nx;
      renderPage();
      if (window.Sound && window.Sound.ui) { try { window.Sound.ui('tab'); } catch (e) {} }
    }
    if (paged) renderPage();
    function close() {
      wnOpen = false;
      var el = document.getElementById('ncWhatsNewRoot');
      if (el && el.parentNode) el.parentNode.removeChild(el);
      document.body.classList.remove('nc-wn-on');
      /* 🆕 이어서 대기 중인 신규 픽업 소개 팝업 · 약점 격파 튜토리얼을 순서대로 */
      setTimeout(function () {
        try { if (global.NebulaPickupIntro && NebulaPickupIntro.maybeShow) NebulaPickupIntro.maybeShow(); } catch (e) {}
        try { if (!wnOpen) maybeStartWeaknessTutorial(); } catch (e) {}
      }, 420);
    }
    root.querySelectorAll('[data-wn]').forEach(function (b) {
      b.addEventListener('click', function () {
        var k = b.getAttribute('data-wn');
        if (k === 'prev') { goto(page - 1); return; }
        if (k === 'next') { goto(page + 1); return; }
        if (k === 'snooze') { wnSet(wnSnoozeKey(meId), kstDayKey()); close(); return; }
        if (k === 'notes') {
          wnSet(wnSeenKey(meId, n.version), '1');
          close();
          scrollToPatchNotes();
          return;
        }
        wnSet(wnSeenKey(meId, n.version), '1');
        close();
      });
    });
    if (window.Sound && window.Sound.ui) { try { window.Sound.ui('open'); } catch (e) {} }
    return true;
  }
  function wnTourActive() {
    try { if (global.GachaDebug && GachaDebug.tutorial) return !!GachaDebug.tutorial().active; } catch (e) {}
    var ov = document.getElementById('tutOverlay');
    return !!(ov && !ov.hidden && ov.getBoundingClientRect().width > 0);
  }
  /** 지금 화면에 튜토리얼(가이드 투어 · 약점 격파)이 떠 있거나 곧 뜰 예정인지 */
  function wnTutorialBusy() {
    if (wtut && wtut.open) return true;
    if (document.getElementById('ncWeakTutRoot')) return true;
    /* 🎬 신규 픽업 PV 가 재생 중이거나 곧 재생될 예정이면 그 뒤에 보여 줍니다 */
    if (window.NebulaPickupPv && window.NebulaPickupPv.isOpen && window.NebulaPickupPv.isOpen()) return true;
    try {
      if (global.NebulaOverlays && global.NebulaOverlays.pvBlocking && global.NebulaOverlays.pvBlocking()) return true;
      /* 🎬 SSS+ · ★5 풀스크린 시네마틱 위로 업데이트 팝업이 올라오지 않게 */
      if (global.NebulaOverlays && global.NebulaOverlays.cinemaBusy && global.NebulaOverlays.cinemaBusy()) return true;
    } catch (e) {}
    /* 🆕 신규 픽업 캐릭터 소개 팝업이 떠 있으면 끝난 뒤에 */
    if (global.NebulaPickupIntro && global.NebulaPickupIntro.isOpen && global.NebulaPickupIntro.isOpen()) return true;
    if (document.getElementById('pickupIntroRoot')) return true;
    return wnTourActive();
  }
  /** What's New가 열려 있거나 곧 뜰 예정인지 — 다른 팝업(신규 픽업 소개)이 양보할 판단용 */
  function whatsNewPending() {
    if (wnOpen || document.getElementById('ncWhatsNewRoot')) return true;
    var me = (BR() && BR().me) ? BR().me() : null;
    if (!me) return false;
    var n = noticeForMe();
    if (!n) return false;
    if (wnGet(wnSeenKey(me.id, n.version)) === '1') return false;
    if (wnGet(wnSnoozeKey(me.id)) === kstDayKey()) return false;
    return true;
  }
  /** 📋 패치노트 위치로 부드럽게 이동 — 문서 스크롤 · 내부 스크롤 컨테이너 모두 대응 */
  function scrollToPatchNotes() {
    var pn = document.getElementById('patchNotes');
    if (!pn) return;
    var go = function () {
      try { pn.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) { try { pn.scrollIntoView(); } catch (e2) {} }
      var y = pn.getBoundingClientRect().top + (window.pageYOffset || (document.scrollingElement && document.scrollingElement.scrollTop) || 0) - 14;
      try { window.scrollTo({ top: y, behavior: 'smooth' }); } catch (e) { try { window.scrollTo(0, y); } catch (e2) {} }
      /* 내부 스크롤 컨테이너가 있으면 그쪽도 맞춰 줍니다 */
      var el = pn.parentElement;
      while (el && el !== document.body) {
        var st = null;
        try { st = getComputedStyle(el); } catch (e) {}
        if (st && (st.overflowY === 'auto' || st.overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 4) {
          var top = pn.offsetTop - 14;
          try { el.scrollTo({ top: top, behavior: 'smooth' }); } catch (e) { el.scrollTop = top; }
          break;
        }
        el = el.parentElement;
      }
    };
    /* 화면이 한 번 더 그려지며 스크롤이 초기화되는 경우까지 따라가며 맞춥니다 */
    setTimeout(go, 60);
    setTimeout(go, 420);
    setTimeout(go, 1200);
    setTimeout(go, 2200);
  }
  function maybeShowWhatsNew() {
    if (wnOpen) return;
    if (document.getElementById('ncWhatsNewRoot')) return;
    if (wnTutorialBusy()) return;                       // 튜토리얼이 떠 있으면 그 뒤에
    var me = (BR() && BR().me) ? BR().me() : null;
    if (!me) return;
    var n = noticeForMe();
    if (!n) return;
    if (wnGet(wnSeenKey(me.id, n.version)) === '1') return;
    if (wnGet(wnSnoozeKey(me.id)) === kstDayKey()) return;
    wnRetry = 0;
    var tryShow = function () {
      if (wnOpen) return;
      if (document.getElementById('ncWhatsNewRoot')) return;
      if (wnTutorialBusy()) {
        wnRetry += 1;
        if (wnRetry > 60) return;
        setTimeout(tryShow, 1600);
        return;
      }
      /* 타이틀 화면이 떠 있는 동안은 기다렸다가, 홈에 들어온 뒤에 보여 줍니다
       *  (title-screen 은 position:fixed 라 offsetParent 가 null — 화면에 보이는지는
       *   hidden 속성 + 실제 그려진 사각형으로 판단해야 합니다) */
      var ts = document.getElementById('titleScreen');
      if (ts && !ts.hidden && ts.getClientRects().length > 0 && getComputedStyle(ts).display !== 'none') {
        wnRetry += 1;
        if (wnRetry > 60) return;
        setTimeout(tryShow, 1200);
        return;
      }
      showWhatsNew(false);
    };
    setTimeout(tryShow, 1800);
  }
  /** 👑 관리자 — 현재 버전으로 업데이트 안내 발행 (전체 유저 1회 팝업) */
  function publishUpdateNotice(opt) {
    if (!isAdmin()) return Promise.reject(new Error('권한이 없어요'));
    var fb = FB(); if (!fb) return Promise.reject(new Error('Firebase 모듈 없음'));
    var me = (BR() && BR().me) ? BR().me() : null;
    var publicFlags = FLAG_KEYS.filter(function (k) { return FLAGS[k] === true; });
    var items = WHATS_NEW.items.filter(function (it) { return !it.adminOnly && (!it.flag || publicFlags.indexOf(it.flag) >= 0); });
    if (!items.length && !(opt && opt.allowEmpty)) return Promise.reject(new Error('공개된 신규 기능이 없어요 — 먼저 기능을 전체 공개로 바꿔 주세요.'));
    var ver = 'v' + UPDATE_VER + '-' + Date.now().toString(36);
    var rec = {
      version: ver, date: kstDayKey(), title: WHATS_NEW.title, sub: WHATS_NEW.sub,
      items: items.map(function (it) { return { ico: it.ico, flag: it.flag || null, adminOnly: !!it.adminOnly, title: it.title, text: it.text }; }),
      flags: publicFlags, by: me ? me.id : '', publishedAt: Date.now()
    };
    return fb.put('/config/updateNotice', rec).then(function () {
      updateNotice = rec; updateNoticeLoaded = true;
      return rec;
    });
  }
  function adminNoticeHtml() {
    var pub = updateNotice;
    var rows = WHATS_NEW.items.map(function (it) {
      var on = wnVisibleToMe(it);
      return '<li class="nc-wn-adm-item' + (on ? '' : ' is-off') + '">' + ico(it.ico || 'sparkle') +
        '<span><b>' + esc(it.title) + '</b><i>' + (it.flag ? (FLAGS[it.flag] === true ? '전체 공개 기능' : '관리자 전용 (일반 유저에게 숨김)') : '항상 공개') + '</i></span></li>';
    }).join('');
    return '<div class="nc-wn-admin-box">' +
      '<div class="codes-note">' + ico('sparkle') + ' <b>업데이트 안내 팝업 (What\'s New)</b> — 큰 업데이트마다 로그인한 유저에게 <b>버전당 1회</b> 뜨는 팝업이에요. ' +
        '일반 유저에게는 <b>전체 공개된 기능만</b> 보이고, 아직 관리자 전용인 기능은 절대 노출되지 않습니다. ' +
        '<code>/gacha/config/updateNotice</code> <span class="ce-owner">' + ico('crown') + ' Singmingee 전용</span></div>' +
      '<div class="nc-wn-adm-state">' +
        '<span>현재 발행본 : <b>' + (pub && pub.version ? esc(String(pub.version)) + ' · ' + esc(String(pub.date || '')) + ' · ' + (Array.isArray(pub.items) ? pub.items.length : 0) + '개 항목' : '발행 전') + '</b></span>' +
      '</div>' +
      '<ul class="nc-wn-adm-list">' + rows + '</ul>' +
      '<div class="nc-wn-adm-act">' +
        '<button class="ghost-btn sm" type="button" data-wn-preview="1">' + ico('preview') + ' 팝업 미리보기</button>' +
        '<button class="solid-btn sm" type="button" data-wn-publish="1">' + ico('send') + ' 업데이트 안내 발행</button>' +
      '</div>' +
      '<p class="nc-wn-adm-note">' + ico('bulb') + ' 기능을 <b>전체 공개</b>로 바꾸면 발행 시 그 기능 항목만 담겨 모든 유저에게 1회 팝업이 뜹니다. 이미 본 유저라도 <b>새 버전으로 발행</b>하면 다시 한 번 안내돼요.</p>' +
    '</div>';
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  👑 관리자 — 신규 기능 공개 설정
   * ==================================================================== */
  function renderAdminFlags(body, refresh) {
    if (!isAdmin()) { body.innerHTML = '<p class="empty-note">권한이 없어요.</p>'; return; }
    function paint() {
      var rows = FLAG_KEYS.map(function (k) {
        var m = FLAG_META[k], on = FLAGS[k] === true;
        return '<div class="nc-flag-row' + (on ? ' is-on' : '') + '" data-flag-row="' + k + '">' +
          '<span class="nc-flag-ic">' + m.ico() + '</span>' +
          '<span class="nc-flag-tx"><b>' + esc(m.name) + ' <em>' + (on ? '전체 유저 공개' : '관리자 전용') + '</em></b><i>' + esc(m.sub) + '</i></span>' +
          '<button class="nc-flag-sw' + (on ? ' is-on' : '') + '" type="button" data-flag-toggle="' + k + '" aria-pressed="' + (on ? 'true' : 'false') + '">' +
            '<span class="nc-fsw-knob"></span><b>' + (on ? '전체 공개' : '관리자 전용') + '</b></button>' +
        '</div>';
      }).join('');
      body.innerHTML =
        '<div class="nc-flag-admin">' +
          '<div class="codes-note">' + ico('potion') + ' <b>신규 기능 공개 설정</b> — 4개 신규 콘텐츠를 테스트한 뒤 원클릭으로 <b>관리자 전용 ↔ 전체 유저 공개</b>를 전환해요. 기본값은 모두 <b>false(관리자 전용)</b>이며, 꺼져 있으면 일반 유저 화면·전투·리더보드에 해당 기능이 전혀 보이지 않아요. <code>/gacha/config/featureFlags</code> <span class="ce-owner">' + ico('crown') + ' Singmingee 전용</span></div>' +
          (flagsLoaded ? '' : '<p class="empty-note">플래그를 불러오는 중…</p>') +
          '<div class="nc-flag-list">' + rows + '</div>' +
          '<p class="nc-flag-note">' + ico('bulb') + ' 토글은 즉시 Firebase에 저장돼요. 공개로 바꾼 기능은 모든 유저가 다음 화면 갱신부터 볼 수 있고, 다시 관리자 전용으로 되돌리면 즉시 숨겨집니다. (관리자 계정은 플래그와 무관하게 항상 미리보기로 볼 수 있어요.)</p>' +
          adminNoticeHtml() +
        '</div>';
      var pv = body.querySelector('[data-wn-preview]');
      if (pv) pv.addEventListener('click', function () { showWhatsNew(true); });
      var pb = body.querySelector('[data-wn-publish]');
      if (pb) pb.addEventListener('click', function () {
        if (pb.disabled) return;
        pb.disabled = true;
        publishUpdateNotice({}).then(function (rec) {
          BR().toast('📣 업데이트 안내를 발행했어요 — 모든 유저에게 1회 팝업이 뜹니다. (' + rec.version + ')', 'gold');
          paint();
          if (refresh) refresh();
        }, function (err) {
          pb.disabled = false;
          BR().toast('발행 실패: ' + (err && err.message ? err.message : err), 'warn');
        });
      });
      body.querySelectorAll('[data-flag-toggle]').forEach(function (b) {
        b.addEventListener('click', function () {
          if (b.disabled) return;
          var k = b.getAttribute('data-flag-toggle');
          var next = !FLAGS[k];
          b.disabled = true;
          setFlag(k, next).then(function () {
            BR().toast((FLAG_META[k] ? FLAG_META[k].name : k) + ' — ' + (next ? '전체 유저 공개로 전환했어요!' : '관리자 전용으로 되돌렸어요.'), 'gold');
            /* 📣 전체 공개로 켜면 그 기능으로 업데이트 안내를 자동 발행 (유저 1회 팝업) */
            if (next) {
              publishUpdateNotice({}).then(function (rec) {
                BR().toast('📣 업데이트 안내도 함께 발행했어요 — 유저에게 1회 팝업이 뜹니다.', 'gold');
                paint();
              }, function () { paint(); });
            } else { paint(); }
            if (refresh) refresh();
          }, function (err) {
            FLAGS[k] = !next;
            b.disabled = false;
            BR().toast('플래그 저장 실패: ' + (err && err.message ? err.message : err), 'warn');
          });
        });
      });
    }
    if (!flagsLoaded) loadFlags(true).then(paint, paint);
    else paint();
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  🎓 약점 격파 튜토리얼 — 실제 인게임 전투 아레나(bt-arena) 위에서 그대로
   *  ---------------------------------------------------------------------
   *  · 별도 카드 팝업이 아니라 진짜 전투 화면(내 파티 카드 · 적 카드 · 강인성
   *    게이지 · 약점 배지 · 2×2 커맨드 버튼)을 띄우고, 그 위에 안내 링을 그립니다.
   *  · SKIP · 닫기 없음 — 3단계는 실제 강타/고유 스킬 버튼을 눌러 강인성을 0으로
   *    만들어 약점 격파(기절 + 추가 피해)를 직접 터뜨려야 4단계로 넘어갑니다.
   *  · weaknessBreak 플래그가 켜져 있거나 관리자(Singmingee)일 때만 동작합니다.
   * ==================================================================== */
  var wtut = {
    open: false, step: 1, replay: false, timer: null, retryTimer: null, retry: 0,
    broke: false, tough: null, max: null, prevOverflow: '', onResize: null
  };
  var WTUT_STEPS = 4;
  function wtutEnabled() { return isEnabled('weaknessBreak'); }
  function wtutEl(id) { return document.getElementById(id); }
  function wtutBattleBusy() {
    try {
      var tb = global.GachaTeamBattle;
      if (!tb || !tb.isActive || !tb.isActive()) return false;
      return !!tb.session();
    } catch (e) { return false; }
  }
  function armTutRetry() {
    if (wtut.retryTimer || wtut.retry >= 24) return;
    wtut.retry += 1;
    wtut.retryTimer = setTimeout(function () {
      wtut.retryTimer = null;
      maybeStartWeaknessTutorial();
    }, 5000);
  }
  /** 🧭 한 곳에서 묻는 오버레이 게이트 — PV · 가이드 투어 · What's New · 소개 팝업이
   *  떠 있거나 곧 뜰 예정이면 튜토리얼은 시작하지 않고 순서를 기다립니다. */
  function overlayBusyNow() {
    try {
      var ov = global.NebulaOverlays;
      if (ov && ov.busy) {
        /* PV 는 '떠 있거나 곧 뜰 예정'일 때만 막습니다 (단순히 아직 안 본 상태로 오래 기다리지 않게) */
        if (ov.pvBlocking && ov.pvBlocking()) return 'pv';
        var why = ov.busyReason ? ov.busyReason('pv') : '';
        if (why && why !== 'pv' && why !== 'pv-pending') return why;
      }
    } catch (e) {}
    return '';
  }
  function maybeStartWeaknessTutorial() {
    if (wtut.open || !wtutEnabled()) return;
    /* 🎬 PV · 가이드 투어 · What's New · 소개 팝업 뒤로 순차 진행 */
    if (overlayBusyNow()) { armTutRetry(); return; }
    if (wnOpen || document.getElementById('ncWhatsNewRoot')) { armTutRetry(); return; }   // 업데이트 팝업과 겹치지 않게 순차 진행
    if ((global.NebulaPickupIntro && global.NebulaPickupIntro.isOpen && global.NebulaPickupIntro.isOpen()) || document.getElementById('pickupIntroRoot')) { armTutRetry(); return; }   // 신규 픽업 소개 팝업 뒤에
    if (wnTourActive()) { armTutRetry(); return; }
    var br = BR(); if (!br || !br.me || !br.me()) return;
    var st = br.state; if (!st || st.weaknessTutDone) return;
    if (document.getElementById('ncWeakTutRoot')) return;
    if (wtutBattleBusy()) { armTutRetry(); return; }
    if (wtut.timer) clearTimeout(wtut.timer);
    wtut.timer = setTimeout(function () {
      wtut.timer = null;
      if (wtut.open || !wtutEnabled()) return;
      /* ⏱️ 예약한 뒤 그 사이 PV · 가이드 투어 · 팝업이 열렸을 수 있으니 시작 직전에 다시 확인 */
      if (overlayBusyNow()) { armTutRetry(); return; }
      if (wnOpen || document.getElementById('ncWhatsNewRoot')) { armTutRetry(); return; }
      if ((global.NebulaPickupIntro && global.NebulaPickupIntro.isOpen && global.NebulaPickupIntro.isOpen()) || document.getElementById('pickupIntroRoot')) { armTutRetry(); return; }
      if (wnTourActive()) { armTutRetry(); return; }
      var br2 = BR(); if (!br2 || !br2.me || !br2.me()) return;
      var s2 = br2.state; if (!s2 || s2.weaknessTutDone) return;
      if (wtutBattleBusy()) { armTutRetry(); return; }
      startWeaknessTutorial({ replay: false, mandatory: true });
    }, 1100);
  }
  /* 단계별로 비춰 줄 실제 전투 화면 요소 */
  function tutTargets() {
    if (wtut.step === 1) return ['#tbActive .pkb-hero-elem', '#tbNow .pkb-hud-elem', '#tbFoes .pkb-foe.is-target .tb-breakbox'];
    if (wtut.step === 2) return ['#tbFoes .pkb-foe.is-target', '#tbAtk'];
    if (wtut.step === 3) return ['#tbFoes .pkb-foe.is-target .tb-breakbox', '#tbAtk'];
    return ['#tbFoes .pkb-foe.is-broken', '#tbFoeHud .tb-breakbox'];
  }
  function tutCopy() {
    if (wtut.step === 1) {
      return {
        title: ico('sparkle') + ' 내 카드 속성 배지 · 적 약점 · 강인성',
        body: '내 카드(왼쪽 큰 카드 · 오른쪽 아래 <b>HUD</b>)에 <b>속성 배지</b>가 있고, 적 카드 위에는 <b>약점 속성 배지</b>와 흰색 <b>강인성 게이지</b>가 있어요.',
        foot: ico('bulb') + ' 7속성 — 작열 · 빙결 · 뇌전 · 질풍 · 균열 · 성광 · 강타',
        next: '다음 →'
      };
    }
    if (wtut.step === 2) {
      return {
        title: ico('bolt') + ' 약점이 맞으면 반짝여요',
        body: '지금 조준 중인 적의 약점에 <b>내 속성이 들어 있어요!</b> 약점 배지와 <b>강타</b> 버튼이 <b>약점 공략!</b> 으로 깜빡입니다. 다른 적을 누르면 그 적 기준으로 바로 바뀌어요.',
        foot: ico('target') + ' 적 카드를 누르면 조준 대상이 바뀝니다',
        next: '다음 →'
      };
    }
    if (wtut.step === 3) {
      var t = (wtut.tough == null) ? '?' : Math.max(0, Math.round(wtut.tough));
      var mx = (wtut.max == null) ? '?' : Math.max(1, Math.round(wtut.max));
      return {
        title: ico('sword') + ' 강타로 강인성을 0으로!',
        body: '깜빡이는 <b>강타</b> 버튼을 눌러 보세요. 약점 속성으로 때리면 흰색 <b>강인성</b>이 깎이고, <b>0</b>이 되면 <b>약점 격파</b>가 터집니다.',
        foot: ico('shield') + ' 강인성 <b>' + t + ' / ' + mx + '</b> — 0이 되면 기절 + 추가 피해!',
        next: ''
      };
    }
    return {
      title: ico('impact') + ' 약점 격파 성공!',
      body: '강인성이 0이 되면서 <b>약점 격파</b>가 발동했어요 — 적이 <b>기절</b>하고 <b>추가 피해</b>가 들어갑니다. 다음 턴이 지나면 강인성이 다시 차오릅니다.',
      foot: ico('bulb') + ' 실전에서도 조준 중인 적의 약점을 확인하고 공격하세요!',
      next: ico('check') + ' 튜토리얼 완료'
    };
  }
  function tutRect(sel) {
    var el = null;
    try { el = document.querySelector(sel); } catch (e) { el = null; }
    if (!el) return null;
    var r = el.getBoundingClientRect();
    if (!r || !r.width || !r.height) return null;
    return { left: r.left, top: r.top, w: r.width, h: r.height, el: el };
  }
  function renderTutMarks() {
    var layer = wtutEl('ncwtLayer');
    if (!layer) return;
    /* 3단계 수치 — 아직 안내 전이면 현재 전투에서 강인성을 읽어 옵니다 */
    if (wtut.step === 3 && wtut.max == null) {
      try {
        var S = global.GachaTeamBattle.session();
        var tf = S && S.enemies[S.target];
        if (tf) { wtut.tough = tf.toughness; wtut.max = tf.maxToughness; }
      } catch (e) {}
    }
    var stepEl = wtutEl('ncwtStepNo');
    if (stepEl) stepEl.textContent = wtut.step + ' / ' + WTUT_STEPS;
    var vw = window.innerWidth || 1280, vh = window.innerHeight || 800;
    var rects = [];
    tutTargets().forEach(function (sel) { var r = tutRect(sel); if (r) rects.push(r); });
    var c = tutCopy();
    var spotHtml = rects.map(function (r) {
      var pad = 5;
      return '<span class="ncwt-spot" style="left:' + Math.max(0, r.left - pad) + 'px;top:' + Math.max(0, r.top - pad) + 'px;' +
        'width:' + (r.w + pad * 2) + 'px;height:' + (r.h + pad * 2) + 'px"></span>';
    }).join('');
    /* 안내 카드는 전투 조작부(내 카드 · 적 카드 · 커맨드 패드)를 가리지 않는 자리에 고정합니다.
     *  · 넓은 화면: 왼쪽 아래 대사창 자리 / 좁은 화면: 상단 — 어느 쪽이든 실제 조작 요소는 그대로 보입니다. */
    var tipW, left, top;
    if (vw >= 900) {
      tipW = Math.min(720, vw - 380);
      left = 16;
      top = Math.max(64, vh - 210);
    } else {
      tipW = vw - 16;
      left = 8;
      top = 46;
    }
    var btn = c.next ? '<button class="solid-btn ncwt-next" type="button" data-ncwt="' + (wtut.step === WTUT_STEPS ? 'done' : 'next') + '">' + c.next + '</button>' : '';
    layer.innerHTML =
      (wtut.step === 1 ? '<span class="ncwt-block"></span>' : '') +
      spotHtml +
      '<div class="ncwt-tip" style="left:' + left + 'px;top:' + top + 'px;width:' + tipW + 'px">' +
        '<p class="ncwt-tip-step">' + ico('bolt') + ' ' + wtut.step + ' / ' + WTUT_STEPS + '</p>' +
        '<h4>' + c.title + '</h4>' +
        '<p class="ncwt-tip-body">' + c.body + '</p>' +
        '<p class="ncwt-tip-foot">' + c.foot + '</p>' +
        (btn ? '<div class="ncwt-actions">' + btn + '</div>' : '') +
      '</div>';
    layer.querySelectorAll('[data-ncwt]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (b.getAttribute('data-ncwt') === 'done') finishWeaknessTutorial();
        else tutGoStep(wtut.step + 1);
      });
    });
  }
  function tutGoStep(n) {
    wtut.step = Math.max(1, Math.min(WTUT_STEPS, n));
    var tb = global.GachaTeamBattle;
    if (tb && tb.tutorialSetStep) { try { tb.tutorialSetStep(wtut.step); } catch (e) {} }
    renderTutMarks();
    if (window.Sound && window.Sound.ui) { try { window.Sound.ui('tap'); } catch (e) {} }
  }
  function onTutEvent(kind, data) {
    if (!wtut.open) return;
    if (kind === 'ready') {
      if (wtut.step >= 3) { var tb = global.GachaTeamBattle; if (tb && tb.tutorialSetStep) { try { tb.tutorialSetStep(wtut.step); } catch (e) {} } }
      renderTutMarks();
      return;
    }
    if (kind === 'hit') {
      wtut.tough = data && data.toughness;
      wtut.max = data && data.max;
      if (wtut.step === 3) renderTutMarks();
      return;
    }
    if (kind === 'break') {
      wtut.broke = true;
      wtut.step = 4;
      var tb2 = global.GachaTeamBattle;
      if (tb2 && tb2.tutorialSetStep) { try { tb2.tutorialSetStep(4); } catch (e) {} }
      setTimeout(function () { if (wtut.open && wtut.step === 4) renderTutMarks(); }, 460);
      return;
    }
  }
  function startWeaknessTutorial(opts) {
    if (!wtutEnabled()) return false;
    if (wtut.open) return false;
    var tb = global.GachaTeamBattle, br = BR();
    if (!tb || !tb.startTutorial) { if (br && br.toast) br.toast('배틀 모듈을 불러오지 못했어요. 새로고침 후 다시 시도해 주세요.', 'warn'); return false; }
    if (!br || !br.me || !br.me()) return false;
    if (wtutBattleBusy()) { armTutRetry(); return false; }
    wtut.open = true;
    wtut.step = 1; wtut.broke = false; wtut.tough = null; wtut.max = null; wtut.retry = 0;
    wtut.replay = !!(opts && opts.replay);
    var old = document.getElementById('ncWeakTutRoot');
    if (old) old.parentNode.removeChild(old);
    var root = document.createElement('div');
    root.id = 'ncWeakTutRoot';
    root.className = 'ncwt-root';
    root.innerHTML =
      '<div class="ncwt-shell">' +
        '<div class="ncwt-head">' +
          '<span class="ncwt-kicker">' + ico('bolt') + ' 약점 격파 튜토리얼</span>' +
          '<span class="ncwt-stepno" id="ncwtStepNo">1 / ' + WTUT_STEPS + '</span>' +
          '<span class="ncwt-noskip">' + ico('lock') + ' 건너뛰기 · 닫기 없음 — 실제 전투 화면 그대로 진행해요</span>' +
        '</div>' +
        '<div class="ncwt-arena" id="ncwtPanel"></div>' +
      '</div>' +
      '<div class="ncwt-layer" id="ncwtLayer"></div>';
    document.body.appendChild(root);
    wtut.prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.body.classList.add('ncwt-on');
    if (wtut.onResize) { try { window.removeEventListener('resize', wtut.onResize); } catch (e) {} }   /* ⚡ v208 — 중복 등록 방지 */
    wtut.onResize = function () { if (wtut.open) renderTutMarks(); };
    window.addEventListener('resize', wtut.onResize);
    var ok = tb.startTutorial({ panel: wtutEl('ncwtPanel'), bridge: br, onEvent: onTutEvent });
    if (!ok) {
      cleanupTut();
      if (br.toast) br.toast('전투 튜토리얼을 시작하지 못했어요. 잠시 후 다시 시도해 주세요.', 'warn');
      return false;
    }
    renderTutMarks();
    setTimeout(function () { if (wtut.open) renderTutMarks(); }, 520);
    if (window.Sound && window.Sound.ui) { try { window.Sound.ui('open'); } catch (e) {} }
    return true;
  }
  function cleanupTut() {
    var tb = global.GachaTeamBattle;
    if (tb && tb.endTutorial) { try { tb.endTutorial(); } catch (e) {} }
    var root = document.getElementById('ncWeakTutRoot');
    if (root && root.parentNode) root.parentNode.removeChild(root);
    if (wtut.prevOverflow != null) document.body.style.overflow = wtut.prevOverflow;
    document.body.classList.remove('ncwt-on');
    if (wtut.timer) { clearTimeout(wtut.timer); wtut.timer = null; }
    if (wtut.retryTimer) { clearTimeout(wtut.retryTimer); wtut.retryTimer = null; }
    if (wtut.onResize) { window.removeEventListener('resize', wtut.onResize); wtut.onResize = null; }
    wtut.open = false;
  }
  function finishWeaknessTutorial() {
    if (!wtut.open) return;
    var br = BR();
    cleanupTut();
    if (br && br.state) {
      br.state.weaknessTutDone = true;
      if (br.saveState) br.saveState({ immediate: true });
      if (br.logActivity) br.logActivity('profile', '🎓 약점 격파 튜토리얼 완료 — 실전 아레나', { kind: 'weaknessTut' });
    }
    if (window.Sound && window.Sound.ui) { try { window.Sound.ui('gold'); } catch (e) {} }
    if (br && br.toast) br.toast('약점 격파 튜토리얼 완료! 이제 약점을 노려 격파해 보세요.', 'gold');
    /* 📣 튜토리얼을 닫은 뒤 업데이트 안내 → 신규 픽업 소개 순서로 이어서 보여 줍니다 */
    setTimeout(function () { maybeShowWhatsNew(); }, 900);
    setTimeout(function () {
      try { if (global.NebulaPickupIntro && NebulaPickupIntro.schedule) NebulaPickupIntro.schedule(1200); } catch (e) {}
    }, 1000);
  }
  function syncReplayButton() {
    var btn = document.getElementById('ncWeakTutOpen');
    if (btn) btn.hidden = !wtutEnabled();
  }
  /* ESC 로 닫히지 않게 — 열려 있을 때 ESC 는 소비만 함 */
  document.addEventListener('keydown', function (ev) {
    if (wtut.open && (ev.key === 'Escape' || ev.key === 'Esc')) { ev.preventDefault(); ev.stopPropagation(); }
  }, true);
  function onUserReady() {
    syncReplayButton();
    loadFlags(true).then(function () {
      syncReplayButton();
      loadUpdateNotice(true).then(function () { maybeShowWhatsNew(); }, function () {});
      maybeStartWeaknessTutorial();
    }, function () {});
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  어드벤처 연결 · 초기화
   * ==================================================================== */
  function bindAdventure(root, mode, rerender) {
    stopAdvTimers();
    advRoot = root; advMode = mode; advRerender = rerender;
    if (mode === 'abyss') bindAbyss(root, rerender);
    else if (mode === 'worldboss') bindWorldBoss(root, rerender);
  }
  function init() {
    loadFlags(false);
    syncReplayButton();
    var btn = document.getElementById('ncWeakTutOpen');
    if (btn) btn.addEventListener('click', function () { startWeaknessTutorial({ replay: true }); });
    document.addEventListener('visibilitychange', function () { if (!document.hidden) loadFlags(true); });
  }

  global.NebulaNewContent = {
    FLAG_KEYS: FLAG_KEYS, FLAG_META: FLAG_META, FLAGS: function () { return FLAGS; },
    isAdmin: isAdmin, flagOn: flagOn, isEnabled: isEnabled, loadFlags: loadFlags, setFlag: setFlag, saveFlags: saveFlags,
    ELEMENTS: ELEMENTS, ELEM_ORDER: ELEM_ORDER, elementOf: elementOf, elementKeyOf: elementKeyOf, elementBadge: elementBadge, elementBadgeKey: elementBadgeKey,
    DESTINIES: DESTINIES, DESTINY_ORDER: DESTINY_ORDER, DESTINY_TIERS: DESTINY_TIERS, DESTINY_BONUS: DESTINY_BONUS,
    DESTINY_PAIRS: DESTINY_PAIRS, DESTINY_RELIC_AFFINITY: DESTINY_RELIC_AFFINITY, DESTINY_BLESSING_AFFINITY: DESTINY_BLESSING_AFFINITY,
    destinyOf: destinyOf, destinyKeyOf: destinyKeyOf, destinyBadge: destinyBadge,
    ensureDestinies: ensureDestinies, destinySynergy: destinySynergy,
    relicAffinityOf: relicAffinityOf, blessingAffinityOf: blessingAffinityOf,
    destinyChipsHtml: destinyChipsHtml, openDestinyHelp: openDestinyHelp,
    ensureElements: ensureElements, assignedElementKey: assignedElementKey,
    weaknessesFor: weaknessesFor,
    TITLES: TITLES, FRAMES: FRAMES, titleById: titleById, frameById: frameById, titleUnlocked: titleUnlocked, frameUnlocked: frameUnlocked,
    titleBadgeById: titleBadgeById, frameClass: frameClass,
    renderTitleShop: renderTitleShop, buyTitleShopItem: buyTitleShopItem, shopProducts: shopProducts, shopOwned: shopOwned,
    profilePickerHtml: profilePickerHtml, bindProfilePicker: bindProfilePicker, applyProfilePreview: applyProfilePreview,
    abyssSeason: abyssSeason, abyssHtml: abyssHtml, bindAdventure: bindAdventure, stopAdvTimers: stopAdvTimers, abyssFloorDef: abyssFloorDef,
    worldSeason: worldSeason, worldBossHtml: worldBossHtml,
    giftBtnHtml: giftBtnHtml, sendGift: sendGift, giftInboxHtml: giftInboxHtml, mountGiftBox: mountGiftBox, sentToday: sentToday,
    renderAdminFlags: renderAdminFlags,
    WHATS_NEW: WHATS_NEW, showWhatsNew: showWhatsNew, maybeShowWhatsNew: maybeShowWhatsNew,
    noticeForMe: noticeForMe, publishUpdateNotice: publishUpdateNotice, loadUpdateNotice: loadUpdateNotice,
    isWhatsNewOpen: function () { return wnOpen; },
    isWhatsNewPending: whatsNewPending,
    startWeaknessTutorial: startWeaknessTutorial, maybeStartWeaknessTutorial: maybeStartWeaknessTutorial,
    finishWeaknessTutorial: finishWeaknessTutorial, tutStep: function () { return wtut.step; },
    onUserReady: onUserReady, syncReplayButton: syncReplayButton, isWeaknessTutOpen: function () { return wtut.open; },
    /* 검증용 */
    debug: function () { return { flags: FLAGS, flagsLoaded: flagsLoaded, abyssLb: abyssLbCache, wb: wbServerCache, giftInbox: giftInbox }; }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})(window);
