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
 *  · v190: 전용 풀스크린 홈(시작 확인·보상 안내·HP 티어표) · HP 기반 티어(+1/+2/+3) · 게임 등급(SSS~C)
 *  · v190: 친구랑 같이하기 (/gacha/cwRooms/{code} — 방 만들기·코드 참가·대기실·실시간 현황·최종 순위)
 *  · v199: 친구 방 정식 오픈(코드 복사·레벨 동기화) · 공유 기물 풀(Bag Size) · 상점 확률/적 난이도 밸런스 패치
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
  /* v196 — 카드 등급 표시 라벨 (내부 ID 'E'~'SSS+' → 화면 N~ASTRA · 화폐전쟁 게임 등급과는 별개) */
  function gl(g) { return (global.gradeLabel ? global.gradeLabel(g) : g); }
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
  /* 💰 v190 — 화폐전쟁 전용 액션 효과음 (Sound.cw) */
  function cwSfx(name) {
    try { var S = global.Sound && global.Sound.cw; if (S && typeof S[name] === 'function') S[name](); } catch (e) {}
  }
  /* 🪙 v190 — 코인 입출금 플로팅 애니메이션 (GPU transform/opacity · 0.5~0.6s 자동 정리) */
  function coinFx(delta, fromEl) {
    try {
      if (!root || !root.isConnected) return;
      delta = Math.round(Number(delta) || 0);
      if (!delta) return;
      var goldEl = root.querySelector('.cw-hi.gold');
      if (!goldEl) return;                                   /* 전용 홈 등 HUD 없는 화면은 생략 */
      var layer = root.querySelector('#cwCoinFx');
      if (!layer) {
        layer = document.createElement('div');
        layer.id = 'cwCoinFx'; layer.className = 'cw-coinfx'; layer.setAttribute('aria-hidden', 'true');
        root.appendChild(layer);
      }
      var rr = root.getBoundingClientRect();
      var gr = goldEl.getBoundingClientRect();
      var gx = gr.left + gr.width / 2 - rr.left, gy = gr.top + gr.height / 2 - rr.top;
      var fromR = fromEl && fromEl.getBoundingClientRect ? fromEl.getBoundingClientRect() : null;
      var sx, sy;
      if (fromR && fromR.width) { sx = fromR.left + fromR.width / 2 - rr.left; sy = fromR.top + fromR.height / 2 - rr.top; }
      else { sx = (window.innerWidth / 2) - rr.left; sy = (window.innerHeight * 0.74) - rr.top; }
      var gain = delta > 0;
      var ox = gain ? sx : gx, oy = gain ? sy : gy;
      var ex = gain ? gx : sx, ey = gain ? gy : sy;
      var n = Math.min(7, Math.max(3, Math.round(Math.abs(delta) / 3) + 2));
      for (var i = 0; i < n; i++) {
        (function (idx) {
          var chip = document.createElement('i');
          chip.className = 'cw-cfx-chip';
          var jx = (Math.random() - 0.5) * 54, jy = (Math.random() - 0.5) * 30;
          chip.style.left = (ox + jx) + 'px';
          chip.style.top = (oy + jy) + 'px';
          layer.appendChild(chip);
          var px = ex + (Math.random() - 0.5) * 26, py = ey + (Math.random() - 0.5) * 12;
          var mx = (ox + jx + px) / 2 + (Math.random() * 70 - 35);
          var my = Math.min(oy + jy, py) - 42 - Math.random() * 54;
          var delay = idx * 42;
          if (chip.animate) {
            var anim = chip.animate([
              { transform: 'translate(0px,0px) scale(.4)', opacity: 0 },
              { transform: 'translate(' + (jx * 0.3) + 'px,' + (jy * 0.3 - 8) + 'px) scale(1.1)', opacity: 1, offset: 0.2 },
              { transform: 'translate(' + (mx - (ox + jx)) + 'px,' + (my - (oy + jy)) + 'px) scale(1.02)', opacity: 1, offset: 0.62 },
              { transform: 'translate(' + (px - (ox + jx)) + 'px,' + (py - (oy + jy)) + 'px) scale(.5)', opacity: 0.1 }
            ], { duration: 560, delay: delay, easing: 'cubic-bezier(.22,.72,.24,1)', fill: 'both' });
            anim.onfinish = function () { if (chip.parentNode) chip.parentNode.removeChild(chip); };
            setTimeout(function () { if (chip.parentNode) chip.parentNode.removeChild(chip); }, 560 + delay + 160);
          } else {
            chip.parentNode.removeChild(chip);
          }
        })(i);
      }
      /* +XG / -XG 팝업 텍스트 */
      var lbl = document.createElement('span');
      lbl.className = 'cw-cfx-lbl ' + (gain ? 'gain' : 'spend');
      lbl.textContent = (gain ? '+' : '−') + Math.abs(delta) + 'G';
      lbl.style.left = (gain ? gx : gx) + 'px';
      lbl.style.top = (gy + (gain ? -16 : 20)) + 'px';
      layer.appendChild(lbl);
      if (lbl.animate) {
        var a2 = lbl.animate([
          { transform: 'translate(-50%,-50%) scale(.7)', opacity: 0 },
          { transform: 'translate(-50%,-50%) scale(1.08)', opacity: 1, offset: 0.24 },
          { transform: 'translate(-50%,' + (gain ? '-190%' : '40%') + ') scale(1)', opacity: 0 }
        ], { duration: 760, easing: 'cubic-bezier(.2,.7,.3,1)', fill: 'both' });
        a2.onfinish = function () { if (lbl.parentNode) lbl.parentNode.removeChild(lbl); };
      }
      setTimeout(function () { if (lbl.parentNode) lbl.parentNode.removeChild(lbl); }, 900);
      /* 골드 배지 펄스 */
      goldEl.classList.remove('is-coinpulse');
      void goldEl.offsetWidth;
      goldEl.classList.add('is-coinpulse');
      setTimeout(function () { if (goldEl) goldEl.classList.remove('is-coinpulse'); }, 520);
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
  /* 🎲 v199 — 레벨별 상점 코스트 확률 (합 100) — 고코스트를 더 늦춰 레벨업 가치를 살립니다
     · Lv.1~3: 1·2코 위주 (5코 0%)
     · Lv.5~6: 4코가 슬슬 등장 (5코 0%)
     · Lv.7~10: 5코가 본격적으로 등장하되 Lv.10도 17%로 억제 (v194 대비 고코스트 확률 하향) */
  var SHOP_ODDS = {
    1:  { 1: 100, 2: 0,  3: 0,  4: 0,  5: 0 },
    2:  { 1: 100, 2: 0,  3: 0,  4: 0,  5: 0 },
    3:  { 1: 78,  2: 22, 3: 0,  4: 0,  5: 0 },
    4:  { 1: 60,  2: 28, 3: 12, 4: 0,  5: 0 },
    5:  { 1: 46,  2: 34, 3: 18, 4: 2,  5: 0 },
    6:  { 1: 34,  2: 40, 3: 21, 4: 5,  5: 0 },
    7:  { 1: 24,  2: 33, 3: 32, 4: 10, 5: 1 },
    8:  { 1: 20,  2: 28, 3: 32, 4: 17, 5: 3 },
    9:  { 1: 16,  2: 22, 3: 28, 4: 25, 5: 9 },
    10: { 1: 10,  2: 15, 3: 24, 4: 34, 5: 17 }
  };
  /* 🧩 v199 — 롤체식 공유 기물 풀 (Bag Size) — 카드 1종이 코스트별로 존재하는 최대 매수
     1성=1장 · 2성=3장 · 3성=9장. 5코 9장이라 3성은 딱 9장을 다 모아야 하며,
     다른 5코를 사 모으면 원하는 카드의 남은 비율이 올라갑니다 (TFT 확률 압축). */
  var BAG_SIZE = { 1: 29, 2: 22, 3: 18, 4: 12, 5: 9 };
  var STAR_MUL = { 1: 1, 2: 1.85, 3: 3.25 };
  var STAR_NAME = { 1: '★1', 2: '★2', 3: '★3' };
  var HP_MAX = 100;
  var BENCH_MAX = 9, BOARD_ROWS = 3, BOARD_COLS = 6;
  var BOARD_MAX = BOARD_ROWS * BOARD_COLS;
  var ROW_NAME = ['1열', '2열', '3열'];
  var FRONT_MAX = BOARD_COLS, BACK_MAX = BOARD_COLS * (BOARD_ROWS - 1);
  var LEVEL_MAX = 10;
  /* 🏅 v190 티어 — 아이언 → 챌린저 (10단계) */
  var TIERS = [
    { key: 'iron',    name: '아이언',       ico: 'shield',     color: '#b6c2d8', glow: 'rgba(150,166,196,.5)' },
    { key: 'bronze',  name: '브론즈',       ico: 'medal',      color: '#e09a62', glow: 'rgba(214,140,88,.55)' },
    { key: 'silver',  name: '실버',         ico: 'moon',       color: '#dbe7f7', glow: 'rgba(180,205,235,.55)' },
    { key: 'gold',    name: '골드',         ico: 'trophy',     color: '#ffd166', glow: 'rgba(255,209,102,.6)' },
    { key: 'plat',    name: '플래티넘',     ico: 'brightstar', color: '#9ff0e2', glow: 'rgba(120,232,214,.6)' },
    { key: 'emerald', name: '에메랄드',     ico: 'gem',        color: '#66f2a6', glow: 'rgba(80,230,150,.6)' },
    { key: 'diamond', name: '다이아몬드',   ico: 'orb',        color: '#8fd4ff', glow: 'rgba(90,180,255,.65)' },
    { key: 'master',  name: '마스터',       ico: 'crown',      color: '#c9a2ff', glow: 'rgba(160,110,255,.65)' },
    { key: 'gm',      name: '그랜드마스터', ico: 'galaxy',     color: '#ff9ad5', glow: 'rgba(255,110,190,.65)' },
    { key: 'chall',   name: '챌린저',       ico: 'flame',      color: '#ffb347', glow: 'rgba(255,110,70,.75)' }
  ];
  var TIER_BONUS_GEMS = 20;      // 티어 1개 상승마다 추가 은하옥
  var TIER_BONUS_CREDITS = 150;  // 티어 1개 상승마다 추가 성운 크레딧
  /* 최종 클리어 등급 보너스 — 남은 HP가 많을수록(등급이 높을수록) 더 받습니다 */
  var GRADE_BONUS = {
    'SSS': { gems: 60, credits: 400 },
    'SS':  { gems: 40, credits: 250 },
    'S':   { gems: 20, credits: 120 }
  };
  /** 게임 등급 — 최종 승리 SSS/SS/S (남은 HP), 패배·포기 A/B/C (도달 스테이지) */
  var GRADES = {
    'SSS': { rank: 6, color: '#ffe58a', color2: '#ff9ad5', desc: '최종 승리 · 남은 HP 80 이상 (+3 티어 EXP)' },
    'SS':  { rank: 5, color: '#cdd9ff', color2: '#8fb4ff', desc: '최종 승리 · 남은 HP 40~79 (+2 티어 EXP)' },
    'S':   { rank: 4, color: '#9ff0e2', color2: '#5fd6c6', desc: '최종 승리 · 남은 HP 1~39 (+1 티어 EXP)' },
    'A':   { rank: 3, color: '#8fe6a8', color2: '#4fc47a', desc: '3스테이지(3-1 이후) 도달 후 패배/포기' },
    'B':   { rank: 2, color: '#8fc7ff', color2: '#4f92e6', desc: '2스테이지(2-1 이후) 도달 후 패배/포기' },
    'C':   { rank: 1, color: '#c3cfe6', color2: '#8a98b8', desc: '1스테이지에서 패배/포기' }
  };
  var GRADE_ORDER = ['C', 'B', 'A', 'S', 'SS', 'SSS'];
  /* 🏅 v194 — 티어 승급에 필요한 티어 EXP (티어가 오를수록 점점 많아짐)
     아이언→브론즈 3 · 브론즈→실버 5 · 실버→골드 8 · 골드→플래티넘 12 · 플래티넘→에메랄드 17
     에메랄드→다이아 23 · 다이아→마스터 30 · 마스터→그랜드마스터 40 · GM→챌린저 55 */
  var TIER_EXP_NEED = [3, 5, 8, 12, 17, 23, 30, 40, 55];
  function tierNeed(idx) {
    idx = clamp(Math.floor(Number(idx) || 0), 0, TIERS.length - 1);
    if (idx >= TIERS.length - 1) return 0;
    return TIER_EXP_NEED[idx] || 0;
  }
  /** 남은 파티 HP → 이번 판에 얻는 티어 EXP (1~3, 최종 승리 시에만) */
  function tierGainOfHp(hp) {
    hp = Math.round(Number(hp) || 0);
    if (hp >= 80) return 3;
    if (hp >= 40) return 2;
    if (hp >= 1) return 1;
    return 0;
  }
  function gradeOf(full, hp, dim) {
    if (full) return hp >= 80 ? 'SSS' : (hp >= 40 ? 'SS' : 'S');
    var d = Math.max(1, Math.floor(Number(dim) || 1));
    return d >= 3 ? 'A' : (d === 2 ? 'B' : 'C');
  }
  function tierDef(i) { return TIERS[clamp(Math.floor(Number(i) || 0), 0, TIERS.length - 1)]; }
  function stageLabel(dim, idx) { return (Math.max(1, Math.floor(Number(dim) || 1))) + '-' + (Math.max(1, Math.floor(Number(idx) || 1))); }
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
  /** 🚫 화폐전쟁 등장 금지 카드 — 너무 강해 밸런스가 무너지는 카드 (v191 · 산타 카리나) */
  var CW_BAN_RE = /산타\s*카리나/;
  function cwBanned(c) {
    if (!c) return true;
    return CW_BAN_RE.test(String(c.name || '') + ' ' + String(c.title || '') + ' ' + String(c.id || ''));
  }
  function allCards() {
    var e = engine();
    if (!e || !e.POOL) return [];
    return e.POOL.filter(function (c) { return c && !c.deleted && !cwBanned(c); });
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
  function zonePrefName(z) { return z === 'front' ? '1열' : (z === 'back' ? '3열' : '1~3열'); }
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
      desc: '3열 지원 효과가 강해집니다.', tiers_desc: ['3열 지원 +15%', '3열 지원 +25%', '3열 지원 +40%'] },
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
    preserve:  { dmgCut: [0.06, 0.10, 0.16], frontDef: [0.08, 0.14, 0.20], desc: ['받는 피해 -6% · 1열 방어 +8%', '받는 피해 -10% · 1열 방어 +14%', '받는 피해 -16% · 1열 방어 +20%'] },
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
      tag: '1열 딜러 화력 집중', elements: ['fire'], roles: ['dealer', 'sub'],
      basics: ['b_edge', 'b_core'], relic: 'r_prism', equipOn: 'dealer', equipGoal: 2,
      summary: '작열 유대 + 딜러 화력으로 적을 3~4턴 안에 지웁니다. 1열은 딜러, 3열은 작열 서포터.',
      steps: ['작열 카드 2장(가능하면 4장) 확보', '딜러는 1열, 서포터는 3열에 배치', '예리한 파편 · 수정 코어를 모아 프리즘 엣지 합성', '프리즘 엣지를 딜러 2명에게 장착']
    },
    {
      id: 'icewall', name: '빙결 수호진', ico: 'snow', color: '#6ee0ff',
      tag: '후반 안정형 탱커 조합', elements: ['ice'], roles: ['support', 'healer', 'dealer'],
      basics: ['b_plate', 'b_plate'], relic: 'r_aegis', equipOn: 'front', equipGoal: 2,
      summary: '빙결 유대의 HP·피해 감소로 오래 버티며 이자는 최대치로 굴립니다.',
      steps: ['빙결 카드 2~4장 확보', '1열에 단단한 유닛, 3열에 힐러', '판금 2개로 불멸의 아이기스 합성', '1열 유닛 2명에게 장착']
    },
    {
      id: 'thunder', name: '뇌전 추격대', ico: 'bolt', color: '#b48cff',
      tag: '속도 · 선제 압박', elements: ['lightning'], roles: ['sub', 'dealer'],
      basics: ['b_boots', 'b_core'], relic: 'r_comet', equipOn: 'sub', equipGoal: 2,
      summary: '속도 유대로 먼저 움직여 적을 정리합니다. 조우 난이도도 과감하게 올려 보세요.',
      steps: ['뇌전 카드 2~4장 확보', '섭딜은 1~3열 어디든 가능 — 융통성 있게', '장화 2개로 혜성의 발걸음 합성', '섭딜 2명에게 장착']
    },
    {
      id: 'gale', name: '질풍 질주대', ico: 'swirl', color: '#6cf2a4',
      tag: '3열 지원 폭발', elements: ['wind', 'physical'], roles: ['support', 'healer'],
      basics: ['b_edge', 'b_boots'], relic: 'r_gale', equipOn: 'back', equipGoal: 2,
      summary: '질풍 유대로 3열 지원 효과를 끌어올려 매 턴 회복·추가타를 터뜨립니다.',
      steps: ['질풍·강타 카드 2장 이상', '3열에 서포터 · 힐러 집중', '파편 + 장화로 질풍의 칼날 합성', '3열 유닛 2명에게 장착']
    },
    {
      id: 'voidchoir', name: '성광 지원군', ico: 'sparkle', color: '#ffd35c',
      tag: '치명타 · 회복 하이브리드', elements: ['imaginary', 'quantum'], roles: ['support', 'dealer'],
      basics: ['b_chalice', 'b_core'], relic: 'r_stareye', equipOn: 'support', equipGoal: 1,
      summary: '성광 유대의 치명타와 성배 회복을 함께 챙기는 균형형 공략입니다.',
      steps: ['성광·균열 카드 2장 이상', '서포터는 3열, 딜러는 1열', '성배 + 코어로 별의 눈 합성', '서포터 1명에게 장착']
    },
    {
      id: 'balance', name: '균형 전술대', ico: 'crown', color: '#ffd166',
      tag: '아무 카드나 강하게', elements: ['quantum', 'wind', 'ice', 'physical'], roles: ['dealer', 'sub', 'support', 'healer'],
      basics: ['b_chalice', 'b_chalice'], relic: 'r_grail', equipOn: 'any', equipGoal: 2,
      summary: '1열·2열·3열을 고르게 채워 균형의 별을 띄우는 무난하고 강한 공략입니다.',
      steps: ['1열 4명 · 2~3열 4명 채우기', '유대 2종 이상 자연스럽게 활성', '성배 2개로 성운의 성배 합성', '아무 유닛 2명에게 장착']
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
   *  🌀 v203 — 변칙 룰 모드 (오리지널 모드와 완전 분리)
   *   · 매일 KST 날짜(YYYY-MM-DD)마다 변칙 룰 1종이 정해집니다 (6종이 날마다 번갈아)
   *   · run.variant 에 룰 id 를 저장 — 없으면 오리지널(기존 룰 · 티어 100% 그대로)
   *   · 변칙 룰 판은 티어 · 랭킹에 반영되지 않습니다 (티어 변동 없음) — 보상 중심
   * ==================================================================== */
  var KST_MS = 9 * 3600 * 1000;
  function kstDayKey(ts) {
    var d = new Date((ts == null ? Date.now() : ts) + KST_MS);
    var p2 = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getUTCFullYear() + '-' + p2(d.getUTCMonth() + 1) + '-' + p2(d.getUTCDate());
  }
  function kstDayNum(ts) { return Math.floor(((ts == null ? Date.now() : ts) + KST_MS) / 86400000); }
  function kstMidnightLeft(ts) { var now = (ts == null ? Date.now() : ts); return 86400000 - ((now + KST_MS) % 86400000); }

  var VARIANTS = [
    { id: 'goldrush', name: '황금 러시', ico: 'coin', color: '#ffd166',
      short: '시작 골드 20G · 이자 상한 +7G',
      desc: '판을 시작할 때 골드를 10G 대신 <b>20G</b>로 시작하고, 이자 상한이 <b>+7G</b>(최대 +12G)로 올라갑니다. 초반 상점 · 레벨업이 훨씬 여유로워집니다.' },
    { id: 'highcost', name: '고코스트 축제', ico: 'brightstar', color: '#b9a8ff',
      short: '상점 4 · 5코 확률 2배 (최소 4코 10% · 5코 5%)',
      desc: '상점의 <b>4코스트 · 5코스트</b> 등장 확률이 <b>2배</b>로 올라갑니다. 대신 다른 코스트 비중이 줄고, 초반에도 4코 10% · 5코 5%는 최소로 보장됩니다.' },
    { id: 'freeroll', name: '무한 리롤의 밤', ico: 'refresh', color: '#6cf2a4',
      short: '라운드당 첫 2회 리롤 무료',
      desc: '매 라운드 <b>첫 2회 리롤</b>이 공짜입니다. 3회째부터는 원래 비용(2G, 증강체로 감소)이 듭니다. 원하는 카드를 파고들기 좋은 룰이에요.' },
    { id: 'fastxp', name: '초고속 성장', ico: 'growth', color: '#8fd4ff',
      short: '매 라운드 추가 EXP +2',
      desc: '라운드를 마칠 때마다 <b>추가 경험치 +2</b>를 더 받습니다. 전투 라운드는 EXP +2 → <b>+4</b>, 보상 · 보급 같은 라운드도 +2씩 쌓여 레벨이 빨리 오릅니다.' },
    { id: 'resonance', name: '성흔 공명', ico: 'sparkle', color: '#ff9ad5',
      short: '유대 발동 인원 -1명 (최소 2명)',
      desc: '모든 유대(성흔 · 속성) 발동에 필요한 인원이 <b>1명씩 줄어듭니다</b> (2 / 4 / 6 → <b>2 / 3 / 5</b>, 최소 2명). 적은 인원으로도 유대를 켜서 파티를 짜기 쉬워집니다.' },
    { id: 'highrisk', name: '하이리스크 보스', ico: 'dragon', color: '#ff6b8a',
      short: '적 HP · 공격 +20% · 클리어 보상 +50%',
      desc: '모든 적의 <b>HP · 공격 +20%</b>로 강해지지만, 최종 클리어 보상(은하옥 · 성운 크레딧)이 <b>+50%</b>로 늘어납니다. 도전과 보상이 함께 커지는 룰입니다.' }
  ];
  function variantById(id) { for (var i = 0; i < VARIANTS.length; i++) if (VARIANTS[i].id === id) return VARIANTS[i]; return null; }
  /** 오늘(KST)의 변칙 룰 — 날짜마다 6종이 섞여 가며 하루 단위로 바뀝니다 (전 유저 · 친구 방 동일) */
  function dailyVariant(ts) {
    var n = kstDayNum(ts);
    var idx = ((n * 5) % VARIANTS.length + VARIANTS.length) % VARIANTS.length;
    return VARIANTS[idx];
  }
  function variantOf(r) { return (r && r.variant) ? variantById(r.variant) : null; }
  function hasVariant(r, id) { return !!(r && r.variant === id); }
  /** 유대 단계별 필요 인원 — 성흔 공명 룰이면 -1 (최소 2명) */
  function synTiersFor(r, s) {
    var base = (s && s.tiers) || [];
    if (!hasVariant(r, 'resonance')) return base;
    return base.map(function (n) { return Math.max(2, n - 1); });
  }
  /** 고코스트 축제 — 상점 코스트 확률 (4 · 5코 2배 + 최소 보장 4코 10% · 5코 5%) */
  function highcostRates(lv) {
    var b = SHOP_ODDS[clamp(Math.floor(Number(lv) || 1), 1, LEVEL_MAX)] || SHOP_ODDS[1];
    var p = { 1: b[1] || 0, 2: b[2] || 0, 3: b[3] || 0, 4: (b[4] || 0) * 2, 5: (b[5] || 0) * 2 };
    if (p[4] < 10) p[4] = 10;
    if (p[5] < 5) p[5] = 5;
    var lo = p[1] + p[2] + p[3], hi = p[4] + p[5];
    if (hi < 100) {
      /* 4·5코(2배 · 최소 보장)는 그대로 두고 1~3코 비중을 남은 100%에 맞춰 조정 */
      var room = 100 - hi;
      if (lo > 0) { var f = room / lo; p[1] *= f; p[2] *= f; p[3] *= f; }
      else { p[4] = p[4] * 100 / hi; p[5] = p[5] * 100 / hi; }
    } else {
      var f2 = 100 / (lo + hi);
      for (var c = 1; c <= 5; c++) p[c] *= f2;
    }
    return p;
  }
  /** 변칙 룰 시작 효과 적용 (newRun 안에서 호출) */
  function applyVariant(r, id) {
    var v = variantById(id);
    if (!v) return;
    r.variant = v.id;
    r.variantDay = kstDayKey();
    if (v.id === 'goldrush') {
      r.gold = 20;
      r.mods.interestCap = (r.mods.interestCap || 5) + 7;
    }
    r.freeRollUsed = 0;
  }
  /** 무한 리롤의 밤 — 이번 라운드 남은 무료 리롤 */
  function freeRerollsLeft(r) {
    if (!hasVariant(r, 'freeroll')) return 0;
    return Math.max(0, 2 - (Math.floor(Number(r && r.freeRollUsed) || 0)));
  }
  function rerollCostOf(r) {
    if (freeRerollsLeft(r) > 0) return 0;
    return Math.max(1, REROLL_COST - ((r && r.mods && r.mods.rerollCut) || 0));
  }
  function variantRuleCardHtml(v, big) {
    if (!v) return '';
    return '<div class="cwh-rulecard' + (big ? ' big' : '') + '" style="--vc:' + v.color + '">' +
      '<span class="cwh-rule-ico" aria-hidden="true">' + ico(v.ico) + '</span>' +
      '<div class="cwh-rule-tx">' +
        '<em>' + ico('swirl') + ' 오늘의 변칙 룰 · ' + kstDayKey() + ' (KST)</em>' +
        '<b>' + esc(v.name) + '</b>' +
        '<p class="cwh-rule-short">' + esc(v.short) + '</p>' +
        '<p class="cwh-rule-desc">' + v.desc + '</p>' +
      '</div>' +
    '</div>';
  }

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
    /* 🌀 v203 변칙 룰 모드 기록 — 오리지널 통계(runs · clears)와 분리 */
    cw.variantRuns = Math.max(0, Math.floor(Number(cw.variantRuns) || 0));
    cw.variantClears = Math.max(0, Math.floor(Number(cw.variantClears) || 0));
    return cw;
  }
  /** 🏅 계정에 남는 티어 기록 — state.cwTier (+ 전용 노드 /users/{uid}/cwTier) */
  function tierState() {
    var s = ST();
    var t = (s && s.cwTier && typeof s.cwTier === 'object') ? s.cwTier : null;
    if (!t) {
      t = { index: 0, bestHp: 0, bestStage: '', bestProg: 0, wins: 0, last: null, updatedAt: 0 };
      if (s) s.cwTier = t;
    }
    t.index = clamp(Math.floor(Number(t.index) || 0), 0, TIERS.length - 1);
    t.exp = Math.max(0, Math.floor(Number(t.exp) || 0));
    /* 저장된 티어 EXP 가 기준을 넘으면 자동 승급시켜 정규화 */
    var g = 0;
    while (t.index < TIERS.length - 1 && t.exp >= tierNeed(t.index) && g++ < 20) {
      t.exp -= tierNeed(t.index);
      t.index += 1;
    }
    if (t.index >= TIERS.length - 1) t.exp = 0;
    t.bestHp = Math.max(0, Math.floor(Number(t.bestHp) || 0));
    t.bestProg = Math.max(0, Math.floor(Number(t.bestProg) || 0));
    t.wins = Math.max(0, Math.floor(Number(t.wins) || 0));
    if (typeof t.bestStage !== 'string') t.bestStage = '';
    return t;
  }
  /** 티어 전용 노드(/users/{uid}/cwTier)에 즉시 기록 — state 통째 저장이 롤백돼도 티어는 유지 */
  function syncTierNode() {
    var b = BR();
    if (!b || !b.me || !b.me()) return;
    if (!global.GachaFB || !global.GachaFB.patch) return;
    var t = tierState();
    try {
      global.GachaFB.patch('/users/' + encodeURIComponent(b.me().id) + '/cwTier', {
        index: t.index, exp: t.exp, bestHp: t.bestHp, bestStage: t.bestStage, wins: t.wins, updatedAt: Date.now()
      }).catch(function () {});
    } catch (e) {}
  }
  function saveRun(immediate) {
    if (run) run.savedAt = Date.now();
    if (mode === 'room') return;      // 친구 방 판은 솔로 저장(state.cw.run)을 덮어쓰지 않습니다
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

  var run = null;          // 현재 판 (솔로: state.cw.run 과 동기화 · 친구 방: 메모리 전용)
  var screen = 'lobby';    // 'lobby' (전용 풀스크린 홈) | 'game' | 'room' (친구 방 로비/대기실)
  var mode = 'solo';       // 'solo' | 'room'

  function newRun(opts) {
    opts = opts || {};
    var tut = !!opts.tutorial;
    var seed = (opts.seed != null && isFinite(Number(opts.seed))) ? (Math.floor(Number(opts.seed)) >>> 0) : Math.floor(Math.random() * 1e9);
    var r = {
      v: 1, seed: seed, startedAt: Date.now(),
      dim: 1, idx: 1, hp: HP_MAX, gold: tut ? 14 : 10, level: 1, xp: 0,
      wins: 0, losses: 0, streak: 0, lossStreak: 0, bestStreak: 0,
      nodesCleared: 0, dimsCleared: 0, creditsEarned: 0,
      units: [], grantUnits: [], basics: {}, relics: {}, benchUnlockAt: 0,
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
      r.grantUnits = [mate ? mate.id : X.id];
      r.shopSeed = { X: X.id, mate: mate ? mate.id : X.id };
    } else {
      r.shop = rollShop(r, 5);
      /* 시작 유닛 2명 — 첫 상점만으로는 전투가 너무 어렵습니다 */
      var starters = shuffle(poolByCost(1), rngOf(r, 7)).slice(0, 2);
      r.grantUnits = starters.map(function (c) { return c.id; });
    }
    /* 🌀 v203 변칙 룰 모드 — opts.variant 가 있으면 해당 룰을 판에 적용 (없으면 오리지널) */
    if (opts.variant) applyVariant(r, opts.variant);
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
  /* ══════════════════════════════════════════════════════════════════════
   *  🧩 v199 — 공유 기물 풀 (Bag Size) — 롤체식 확률 압축
   *   · 카드 1종의 최대 매수 = BAG_SIZE[코스트] (1코 29 · 2코 22 · 3코 18 · 4코 12 · 5코 9)
   *   · 보유 매수(1성 1 · 2성 3 · 3성 9) + 현재 상점 진열(미판매)이 풀에서 차감됩니다
   *   · 상점은 남은 매수에 비례한 가중치로 카드를 뽑습니다 → 많이 보유할수록 덜 나오고 0장이면 안 나옴
   *   · 친구 방에서는 방 참여자 전원의 보유 매수(holds)를 합산해 하나의 풀을 공유합니다
   * ==================================================================== */
  function unitCopies(u) {
    var s = clamp(Math.floor(Number(u && u.star) || 1), 1, 3);
    return s >= 3 ? 9 : (s === 2 ? 3 : 1);
  }
  function bagSizeOf(cardId) {
    var c = CARD(cardId); if (!c) return 0;
    return BAG_SIZE[costOf(c)] || 9;
  }
  function ownPoolHolds(r, cardId) {
    var n = 0;
    ((r && r.units) || []).forEach(function (u) { if (u && u.cardId === cardId) n += unitCopies(u); });
    return n;
  }
  function ownHoldMap(r) {
    var m = {};
    ((r && r.units) || []).forEach(function (u) {
      if (!u || !u.cardId) return;
      m[u.cardId] = (m[u.cardId] || 0) + unitCopies(u);
    });
    return m;
  }
  /** 친구 방 — 나를 제외한 참가자들이 보유 중인 매수 */
  function otherPoolHolds(cardId) {
    if (mode !== 'room' || !room || !room.players) return 0;
    var me = meInfo();
    var sum = 0;
    Object.keys(room.players).forEach(function (k) {
      if (me && k === me.id) return;
      var p = room.players[k];
      if (!p || typeof p !== 'object' || p.left) return;
      var h = p.holds && p.holds[cardId];
      if (h) sum += Math.max(0, Math.floor(Number(h) || 0));
    });
    return sum;
  }
  /** 현재 상점에 진열 중인(미판매) 매수 */
  function shopHolds(r, cardId) {
    var n = 0;
    ((r && r.shop) || []).forEach(function (s) { if (s && !s.sold && s.cardId === cardId) n += 1; });
    return n;
  }
  /** 남은 풀 매수 — 보유 + 친구 보유 + 상점 진열을 제외한 장수 (0 ~ BAG_SIZE) */
  function remainingCopies(r, cardId) {
    var bag = bagSizeOf(cardId); if (!bag) return 0;
    return Math.max(0, bag - ownPoolHolds(r, cardId) - otherPoolHolds(cardId) - shopHolds(r, cardId));
  }
  /** 상점 카드에 표시할 "남은 N/전체" — 현재 진열 중인 1장을 빼고 풀에 남은 매수 (예: 9장 중 1장 진열 → 8/9) */
  function poolBadgeOf(r, cardId) {
    var bag = bagSizeOf(cardId); if (!bag) return { bag: 0, rem: 0 };
    return { bag: bag, rem: remainingCopies(r, cardId) };
  }
  /** cost 풀에서 남은 매수 가중치로 카드 1장 선택 (없으면 null) */
  function pickFromBag(r, cost, rng) {
    var pool = poolByCost(cost);
    var total = 0, items = [];
    for (var i = 0; i < pool.length; i++) {
      var w = remainingCopies(r, pool[i].id);
      if (w > 0) { items.push([pool[i], w]); total += w; }
    }
    if (!total) return null;
    var roll = (rng ? rng() : Math.random()) * total;
    for (var j = 0; j < items.length; j++) {
      roll -= items[j][1];
      if (roll <= 0) return items[j][0];
    }
    return items[items.length - 1][0];
  }
  function tierRates(r) {
    var lv = clamp(r && r.level ? Math.floor(r.level) : 1, 1, LEVEL_MAX);
    if (hasVariant(r, 'highcost')) return highcostRates(lv);
    return SHOP_ODDS[lv] || SHOP_ODDS[1];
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
    /* 이전 진열은 풀로 반환 — shopHolds 가 새 진열만 세도록 먼저 비웁니다 */
    r.shop = out;
    for (var i = 0; i < n; i++) {
      var cost = rollCost(r, rng);
      var c = pickFromBag(r, cost, rng);
      if (!c) {
        /* 그 코스트 풀이 바닥나면 남은 다른 코스트로 자연 폴백 (가까운 낮은 코스트 → 높은 코스트 순) */
        var order = [];
        for (var lo = cost - 1; lo >= 1; lo--) order.push(lo);
        for (var hi = cost + 1; hi <= 5; hi++) order.push(hi);
        for (var oi = 0; oi < order.length && !c; oi++) c = pickFromBag(r, order[oi], rng);
      }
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
      cwSfx('merge');
      r.mergeFx = { cardId: cardId, star: starUp.star, at: Date.now() };
    }
    return merged;
  }
  function cardName(id) { var c = CARD(id); return c ? c.name : '알 수 없는 카드'; }
  function zoneUsed(r, zone) { return r.units.filter(function (u) { return u.zone === zone; }).length; }
  /* 🪖 v195 — 최대 출전 인원 = 레벨 + 2 (Lv.1 3명 → Lv.2 4명 → … → Lv.10 12명) */
  var DEPLOY_BASE = 2, DEPLOY_CAP = 12;
  function deployLimit(r) { return clamp((r && r.level ? Math.floor(r.level) : 1) + DEPLOY_BASE, 1 + DEPLOY_BASE, DEPLOY_CAP); }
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
  /* 📈 v194 — 레벨별 필요 EXP: Lv.1→2 4 · 2→3 6 · 3→4 12 · 4→5 20 · 이후 갈수록 가파르게 */
  var EXP_NEED = { 1: 4, 2: 6, 3: 12, 4: 20, 5: 32, 6: 44, 7: 60, 8: 76, 9: 96 };
  function xpNeed(level) {
    if (EXP_NEED[level] != null) return EXP_NEED[level];
    return level >= LEVEL_MAX ? 0 : 96 + (level - 9) * 20;
  }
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
      addLog(r, '레벨 업! Lv.' + r.level + ' — 출전 한도 ' + deployLimit(r) + '명');
      sfx('win');
      cwSfx('levelup');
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
      var stiers = synTiersFor(r, s);              // 🌀 v203 성흔 공명 — 필요 인원 -1 (최소 2)
      for (var i = 0; i < stiers.length; i++) if (count >= stiers[i]) lv = i + 1;
      return { syn: s, count: count, lv: lv, next: lv < stiers.length ? stiers[lv] : 0 };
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
  /* 👹 v199 — 적 난이도 밸런스 계수 (시뮬레이션 검증용으로 한곳에 모음)
     · 초반 크립은 무난, 중반 보스·엘리트·조우는 긴장감 있게 — 스테이지별 승률 목표에 맞춰 조정 */
  var ENEMY_TUNE = {
    hpBase: 280, hpPer: 62, atkBase: 28, atkPer: 3.9, defBase: 12, defPer: 3.3,
    bossHp: 1.5, bossAtk: 1.06, bossCount: 0,
    encHp: 1.12, encAtk: 1.08,
    creepHp: 0.66, creepAtk: 0.62,
    eliteHp: 1.3, eliteAtk: 1.1,
    foeSkill: 1.45, eliteSkill: 1.75
  };
  function enemyBase(dim, idx, kind) {
    var T = ENEMY_TUNE;
    var P = (dim - 1) * 7 + idx;
    var hp = T.hpBase + P * T.hpPer;
    var atk = T.atkBase + P * T.atkPer;
    var count = 2 + Math.floor(P / 9);
    if (kind === 'boss') { hp *= T.bossHp; atk *= T.bossAtk; count += T.bossCount; }
    if (kind === 'encounter') { hp *= T.encHp; atk *= T.encAtk; }
    if (kind === 'creep') { hp *= T.creepHp; atk *= T.creepAtk; count = Math.max(2, count - 1); }
    return { P: P, hp: hp, atk: atk, count: clamp(count, 2, 6), def: T.defBase + P * T.defPer };
  }
  function buildEnemies(r, kind, extra) {
    var T = ENEMY_TUNE;
    var b = enemyBase(r.dim, r.idx, kind);
    var scale = 1 + (extra && extra.scale ? extra.scale : 0);
    /* 🌀 v203 하이리스크 보스 — 모든 적 HP · 공격 +20% */
    var vMul = hasVariant(r, 'highrisk') ? 1.2 : 1;
    var rng = rngOf(r, 500 + r.dim * 17 + r.idx * 3);
    var pool = allCards().filter(function (c) { return !c.hidden; });
    var out = [];
    for (var i = 0; i < b.count; i++) {
      var c = pick(pool, rng);
      var elite = i === 0 && (kind === 'boss' || kind === 'encounter');
      var hp = b.hp * (0.88 + rng() * 0.24) * scale * (elite ? T.eliteHp : 1) * vMul;
      var atk = b.atk * (0.9 + rng() * 0.2) * scale * (elite ? T.eliteAtk : 1) * vMul;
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
        if (a.elite) { hit(a, tg, ENEMY_TUNE.eliteSkill, { skill: true }); }
        else { hit(a, tg, ENEMY_TUNE.foeSkill, { skill: true }); }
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
  /** 노드에서 모은 성운 크레딧 — 판 안에 보류 적립만 하고, 최종 클리어(HP 1 이상) 결산 때만 실제 지급합니다.
   *  중간 포기 · HP 0 도전 실패 시에는 한 푼도 지급되지 않습니다. */
  function grantCredits(r, n) {
    n = Math.max(0, Math.round(n));
    if (!n) return 0;
    r.creditsEarned = (r.creditsEarned || 0) + n;
    return n;
  }
  /**
   * 결산 — 게임 등급(SSS~C) · 티어 상승(+1/+2/+3) · 보상
   *  · 💰 보상은 최종 클리어(3-7 보스 격파 + 남은 HP 1 이상)에서만!
   *    - 은하옥 = 30 + 통과 노드×4 + 클리어 차원×50 + 등급 보너스(SSS 60 · SS 40 · S 20) + 티어 승급 보너스(1개당 +20)
   *    - 성운 크레딧 = 250 + 통과 노드×30 + 클리어 차원×250 + 노드 보류 적립 + 등급 보너스(SSS 400 · SS 250 · S 120) + 티어 승급 보너스(1개당 +150)
   *  · 중간 포기 · HP 0 도전 실패 → 은하옥 0 · 성운 크레딧 0 · 티어 +0 (보상 없음 · 하락 없음)
   */
  function settle(r) {
    var s = ST();
    if (!s) return null;
    var variant = variantOf(r);                         // 🌀 v203 변칙 룰 판 — 티어 · 랭킹에 반영하지 않음
    var vLock = !!variant;
    var cleared = Math.max(0, Math.floor(Number(r.nodesCleared) || 0));
    var dims = Math.max(0, Math.min(3, Math.floor(Number(r.dimsCleared) || 0)));
    var hp = Math.max(0, Math.round(Number(r.hp) || 0));
    var full = dims >= 3 && hp >= 1;                     // 최종 클리어 + HP 1 이상만
    var grade = gradeOf(full, hp, r.dim);
    var gmeta = GRADES[grade];
    var gb = GRADE_BONUS[grade] || { gems: 0, credits: 0 };
    var pending = Math.max(0, Math.floor(Number(r.creditsEarned) || 0));   // 노드에서 모은 보류 크레딧
    var wantGain = (full && !vLock) ? tierGainOfHp(hp) : 0;   /* HP에 따라 얻는 티어 EXP (+1/+2/+3) — 변칙 룰은 +0 */
    var t = tierState();
    var prevIdx = t.index;
    var prevExp = t.exp || 0;
    var expGain = (full && !vLock && prevIdx < TIERS.length - 1) ? wantGain : 0;
    var nextIdx = prevIdx, nextExp = prevExp;
    if (expGain > 0) {
      nextExp += expGain;
      while (nextIdx < TIERS.length - 1) {
        var needNow = tierNeed(nextIdx);
        if (nextExp < needNow) break;
        nextExp -= needNow;
        nextIdx += 1;
      }
      if (nextIdx >= TIERS.length - 1) nextExp = 0;
    }
    var gain = nextIdx - prevIdx;                          /* 이번 판에 실제로 오른 티어 수 */
    var atMax = nextIdx >= TIERS.length - 1;
    var baseGems = full ? (30 + cleared * 4 + dims * 50) : 0;
    var baseCredits = full ? (250 + cleared * 30 + dims * 250) : 0;
    var gradeGems = full ? gb.gems : 0;
    var gradeCredits = full ? gb.credits : 0;
    var bonusGems = gain * TIER_BONUS_GEMS;
    var bonusCredits = gain * TIER_BONUS_CREDITS;
    var nodeCredits = full ? pending : 0;
    /* 🌀 하이리스크 보스 — 최종 클리어 보상 +50% (은하옥 · 성운 크레딧) */
    var vRMul = (vLock && variant.id === 'highrisk') ? 1.5 : 1;
    var gemsRaw = baseGems + gradeGems + bonusGems;
    var creditsRaw = baseCredits + nodeCredits + gradeCredits + bonusCredits;
    var gems = Math.round(gemsRaw * vRMul);
    var credits = Math.round(creditsRaw * vRMul);
    var vBonusGems = gems - gemsRaw, vBonusCredits = credits - creditsRaw;
    var forfeitedCredits = full ? 0 : pending;
    s.gems = Math.max(0, (Number(s.gems) || 0) + gems);
    s.credits = Math.max(0, (Number(s.credits) || 0) + credits);
    if (full) r.creditsEarned = pending + credits;
    var cw = cwState();
    if (vLock) {
      cw.variantRuns += 1;
      if (full) cw.variantClears += 1;
    } else {
      cw.runs += 1;
      if (full) cw.clears += 1;
      if (r.dim > cw.bestDim || (r.dim === cw.bestDim && cleared > cw.bestNode)) {
        cw.bestDim = r.dim;
        cw.bestNode = Math.max(cw.bestNode, cleared);
      }
    }
    /* 🏅 티어 — 최종 승리에만 상승, 실패 · 포기에는 변동 없음 (하락도 없음). 변칙 룰 판은 티어 · 랭킹에 반영하지 않습니다 */
    var prog = full ? 999 : ((Math.max(1, Number(r.dim) || 1) - 1) * 100 + (Number(r.idx) || 1));
    if (!vLock && prog > (t.bestProg || 0)) { t.bestProg = prog; t.bestStage = full ? '3-7' : stageLabel(r.dim, r.idx); }
    if (full && !vLock) {
      t.index = nextIdx;
      t.exp = nextExp;
      t.wins += 1;
      if (hp > t.bestHp) t.bestHp = hp;
    }
    t.last = {
      grade: grade, full: full, hp: hp, gain: gain, wantGain: wantGain, atMax: atMax,
      expGain: expGain, prevExp: prevExp, nextExp: nextExp, expNeed: atMax ? 0 : tierNeed(nextIdx),
      prevTier: prevIdx, nextTier: nextIdx, cleared: cleared, dims: dims,
      stage: full ? '3-7' : stageLabel(r.dim, r.idx), gems: gems, credits: credits, at: Date.now(),
      variant: variant ? variant.id : '', variantTierLock: vLock
    };
    t.updatedAt = Date.now();
    cw.last = { dim: r.dim, idx: r.idx, cleared: cleared, gems: gems, credits: credits, at: Date.now(), clear: full, grade: grade, gain: gain, hp: hp, variant: variant ? variant.id : '' };
    if (mode !== 'room') cw.run = null;
    try { BR().renderStatus(); } catch (e) {}
    var vTag = variant ? ('🌀 변칙 룰[' + variant.name + '] ' + (vLock ? '· 티어 변동 없음' : '')) : '';
    try {
      BR().logActivity('money', '💰 성운 화폐전쟁 ' + vTag + (vTag ? ' — ' : '') + (full ? '완전 클리어 · ' + (vLock ? '티어 +0 (변칙 룰 모드 · 보상 중심)' : '티어 EXP +' + expGain + (gain > 0 ? ' · 티어 +' + gain : '')) : (hp <= 0 ? '도전 실패' : '중도 포기') + ' · 보상 없음') + ' · 등급 ' + grade + ' — ' + dims + '차원 · ' + cleared + '노드' + (full ? ' · 은하옥 +' + gems + ' · 성운 크레딧 +' + credits : ' · 은하옥 +0 · 성운 크레딧 +0 · 티어 +0'),
        { cw: true, dims: dims, nodes: cleared, gems: gems, credits: credits, clear: full, grade: grade, tierGain: gain, tierExpGain: expGain, variant: variant ? variant.id : '' });
    } catch (e) {}
    try { BR().recordResult('battle', { win: full, mode: variant ? ('성운 화폐전쟁 · 변칙') : '성운 화폐전쟁', reward: gems }); } catch (e) {}
    try { if (global.NebulaXmas && full) global.NebulaXmas.bump('clear', 1); } catch (e) {}
    /* 🎯 v203 일일 현상금 — 화폐전쟁 플레이(결산) */
    try { if (global.NebulaBounty && !r.tutorial) global.NebulaBounty.bump('cwPlay', 1); } catch (e) {}
    BR().saveState({ immediate: true });
    if (!vLock) syncTierNode();
    /* 📢 v202 실시간 전광판 — SSS 우승 또는 티어 승급 (튜토리얼 · 변칙 룰 판 제외) */
    try {
      if (global.GachaTicker) global.GachaTicker.announceCurrencyWar({
        full: full, grade: grade, gain: gain, prevTier: prevIdx, nextTier: nextIdx, hp: hp, tutorial: !!(r && r.tutorial), variant: !!variant
      });
    } catch (e) {}
    return {
      gems: gems, credits: credits, full: full, cleared: cleared, dims: dims, hp: hp,
      grade: grade, gradeDesc: gmeta ? gmeta.desc : '', gradeRank: gmeta ? gmeta.rank : 0,
      baseGems: baseGems, baseCredits: baseCredits, gradeGems: gradeGems, gradeCredits: gradeCredits,
      nodeCredits: nodeCredits, forfeitedCredits: forfeitedCredits,
      bonusGems: bonusGems, bonusCredits: bonusCredits,
      gain: gain, wantGain: wantGain, atMax: atMax, prevTier: prevIdx, nextTier: nextIdx,
      expGain: expGain, prevExp: prevExp, nextExp: nextExp, expNeed: atMax ? 0 : tierNeed(nextIdx),
      prevTierName: tierDef(prevIdx).name, nextTierName: tierDef(nextIdx).name,
      variant: variant ? variant.id : '', variantName: variant ? variant.name : '', variantTierLock: vLock,
      variantRewardMul: vRMul, variantBonusGems: vBonusGems, variantBonusCredits: vBonusCredits, variantColor: variant ? variant.color : '',
      failed: !full && hp <= 0, gaveUp: !full && hp > 0
    };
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
  /* 셀렉터 검색 — 전체화면(#cwRoot)과 전투 아레나(#cwArena, body 직속)를 모두 포함 */
  function $(sel) {
    if (root) { var e = root.querySelector(sel); if (e) return e; }
    var h = document.getElementById('cwArena');
    return h ? h.querySelector(sel) : null;
  }
  function $$(sel) {
    var out = root ? Array.prototype.slice.call(root.querySelectorAll(sel)) : [];
    var h = document.getElementById('cwArena');
    if (h) out = out.concat(Array.prototype.slice.call(h.querySelectorAll(sel)));
    return out;
  }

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
      if (!Array.isArray(run.grantUnits)) run.grantUnits = [];
    }
  }

  /* ── 작은 조각들 ─────────────────────────────────────────────────────── */
  function artHtml(card, cls) {
    var art = artOf(card);
    if (art) return '<img class="' + cls + '" src="' + esc(art) + '" alt="" loading="lazy" decoding="async" onerror="this.style.display=\'none\'" />';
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
    return '<div class="cw-board" aria-label="전술 보드">' + cells + '</div>';
  }
  /** 하단 독 중앙 — 대기석 9칸 한 줄 (옆에 판매 토글) */
  function benchHtml() {
    var list = run.units.filter(function (u) { return u.zone === 'bench'; });
    var out = '';
    for (var i = 0; i < BENCH_MAX; i++) {
      out += list[i] ? unitCardHtml(list[i])
        : '<button type="button" class="cw-slot bench" data-cw="slot" data-slot="bench-' + i + '" aria-label="대기석"><i>' + ico('plus') + '</i></button>';
    }
    return '<div class="cw-bench">' +
      '<div class="cw-benchside">' +
        '<b>대기석</b><em>' + list.length + '/' + BENCH_MAX + '</em>' +
        '<button type="button" class="cw-ab sell' + (sellMode ? ' on' : '') + '" data-cw="sellmode" title="판매 모드 — 유닛을 누르면 골드로 환급합니다">' + ico('coin') + '<b>판매</b></button>' +
      '</div>' +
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
    out.push({ kind: 'equip', label: '추천 캐릭터 장착', items: [st.equipOn === 'any' ? '아무 유닛' : (st.equipOn === 'front' ? '1열 유닛' : st.equipOn === 'back' ? '3열 유닛' : (ROLE_META[st.equipOn] ? ROLE_META[st.equipOn].name : '유닛'))], have: equipped, need: st.equipGoal || 1, done: equipped >= (st.equipGoal || 1) });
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

  /** 상단 바 — 좌: 나가기 · 내 티어 / 중앙: 준비 단계 · 타임라인 · 파티 HP / 우: 유틸 아이콘 */
  /** 가로 스테이지 타임라인 — 지난 노드 · 현재 노드(강조) · 보스 */
  function stageTimelineHtml() {
    var p = dimPlan(run.dim);
    var out = [];
    p.nodes.forEach(function (kind, i) {
      var idx = i + 1;
      var m = NODE_META[kind] || NODE_META.combat;
      var st = idx < run.idx ? ' done' : (idx === run.idx ? ' now' : '');
      out.push('<span class="cw-tln' + st + (kind === 'boss' ? ' boss' : '') + '" style="--nc:' + m.color + '" title="' + esc(run.dim + '-' + idx + ' ' + m.name) + '">' + ico(m.ico) + '</span>');
      if (i < p.nodes.length - 1) out.push('<i class="cw-tll' + (idx < run.idx ? ' done' : '') + '"></i>');
    });
    return '<div class="cw-tltrack" aria-label="스테이지 진행">' + out.join('') + '</div>';
  }
  function hudHtml() {
    var hpMax = HP_MAX + (run.mods.hpMax || 0);
    var hp = Math.max(0, Math.round(run.hp));
    var tnOn = isTournActive();
    var tnRd = tnOn ? trnRoundOf(room) : null;
    var kind = tnOn ? 'combat' : nodeTypeAt(run.dim, run.idx);
    var km = tnOn ? { ico: 'trophy', color: '#ffd166', name: '토너먼트' } : (NODE_META[kind] || NODE_META.combat);
    var tier = tierState();
    var cur = tierDef(tier.index);
    /* 🚪 친구 방 모드에서만 방 현황 버튼 — 솔로 인게임에는 두지 않습니다 (v192) */
    var partyBtn = (mode === 'room' && roomCode)
      ? '<button class="cw-btn party in" type="button" data-cw="party" title="친구 방 현황 · 나가기"><span>' + ico('users') + '</span><b>친구 방</b><em>' + esc(roomCode) + '</em></button>'
      : '';
    var vNow = variantOf(run);
    return '<div class="cw-tl">' +
        '<button class="cw-btn exit" type="button" data-cw="exit" title="나가기 — 저장하거나 포기할 수 있어요">' + ico('home') + '<span>나가기</span></button>' +
        (vNow
          ? '<button class="cw-tiermine var" type="button" data-cw="tierJump" style="--tc:' + vNow.color + ';--tg:' + vNow.color + '" title="' + esc('변칙 룰 모드 — ' + vNow.name + ' · 티어 변동 없음') + '">' +
              '<i>' + ico('swirl') + '</i><b>변칙 룰 · 티어 변동 없음</b></button>'
          : '<button class="cw-tiermine" type="button" data-cw="tierJump" style="--tc:' + cur.color + ';--tg:' + cur.glow + '" title="' + esc('내 티어 — ' + cur.name + ' (' + (tier.index + 1) + '/' + TIERS.length + ') · 티어표 보기') + '">' +
              '<i>' + ico(cur.ico) + '</i><b>' + esc(cur.name) + '</b><em>' + (tier.index + 1) + '/' + TIERS.length + '</em>' +
            '</button>') +
      '</div>' +
      '<div class="cw-tm">' +
        '<span class="cw-stage-lb" style="--ec:' + km.color + '">' +
          '<i>' + ico(km.ico) + '</i>' +
          '<span><b>' + (tnOn ? '토너먼트 준비' : '준비 단계') + '</b><em>' + (tnOn ? esc(tnRd ? tnRd.name : '') : (run.dim + '-' + run.idx)) + '</em></span>' +
        '</span>' +
        (tnOn ? '' : stageTimelineHtml()) +
        '<span class="cw-hi hp" title="파티 HP — 0이 되면 도전 실패">' + ico('heart') + '<b>' + hp + '</b><em>/' + hpMax + '</em></span>' +
      '</div>' +
      '<div class="cw-acts">' +
        '<button class="cw-btn howto" type="button" data-cw="howto" title="하는 법">' + ico('bulb') + '<span>하는 법</span></button>' +
        '<button class="cw-btn guide" type="button" data-cw="guide" title="시너지·공략">' + ico('book') + '<span>시너지·공략</span></button>' +
        '<button class="cw-btn gear" type="button" data-cw="gear" title="장비 · 유물">' + ico('shield') + '<span>장비</span></button>' +
        partyBtn +
        '<button class="cw-btn tut" type="button" data-cw="tut" title="튜토리얼 다시보기">?</button>' +
      '</div>';
  }

  /** 💎 좌측 유대를 누르면 — 소속 카드 목록 · 단계별 효과 */
  function synCardsOf(syn) {
    if (!syn) return [];
    return allCards().filter(function (c) {
      if (syn.kind === 'elem') return elementOf(c).key === syn.key;
      if (syn.kind === 'zone') return (roleOf(c).key === 'dealer' || roleOf(c).key === 'sub') === (syn.key === 'front');
      if (syn.kind === 'destiny') return destinyOfCard(c).key === syn.key;
      return true;
    });
  }
  function openSyn(synId) {
    if (!run) return;
    var syn = synById(synId) || DEST_SYN.filter(function (d) { return d.id === synId; })[0];
    if (!syn) return;
    var cur = synergyOf(run).list.filter(function (x) { return x.syn.id === syn.id; })[0] || { count: 0, lv: 0 };
    var cards = synCardsOf(syn).slice().sort(function (a, b) { return (costOf(a) || 1) - (costOf(b) || 1); });
    var own = {};
    (run.units || []).forEach(function (u) {
      var k = u.cardId;
      own[k] = own[k] || { n: 0, board: 0 };
      own[k].n += 1;
      if (u.zone === 'board') own[k].board += 1;
    });
    var synTiers = synTiersFor(run, syn);
    var tiers = synTiers.map(function (n, i) {
      var on = cur.count >= n;
      return '<li class="' + (on ? 'on' : '') + '"><b>' + n + '명</b>' + ico('next') + '<span>' + esc((syn.tiers_desc && syn.tiers_desc[i]) || '') + '</span>' +
        (on ? '<em>활성</em>' : '') + '</li>';
    }).join('');
    var list = cards.map(function (c) {
      var o = own[c.id];
      var el = elementOf(c);
      var cost = costOf(c) || 1;
      return '<span class="cw-syncard' + (o ? ' own' : '') + (o && o.board ? ' on' : '') + '" style="--ec:' + el.color + '">' +
        '<span class="cw-sc-art">' + artHtml(c, 'cw-sc-img') + '</span>' +
        '<span class="cw-sc-grade ' + esc(String(c.grade || '').replace(/\+/g, 'p')) + '">' + esc(gl(c.grade || '')) + '</span>' +
        '<span class="cw-sc-cost">' + ico('coin') + '-' + cost + 'G</span>' +
        '<span class="cw-sc-name">' + esc(c.name) + '</span>' +
        (o ? '<span class="cw-sc-own">' + (o.board ? '출전 ' + o.board : '대기석 ' + o.n) + '</span>' : '') +
      '</span>';
    }).join('');
    openOverlay(
      '<div class="cw-ov-head"><h3><i class="cw-syn-dia" style="--ec:' + syn.color + '"><u></u><span>' + ico(syn.ico) + '</span></i> ' + esc(syn.name) + '</h3>' +
        '<span class="cw-ov-tag" style="--ec:' + syn.color + '">' + cur.count + '명 보유' + (cur.lv ? ' · ' + cur.lv + '단계' : '') + '</span>' +
        '<button class="cw-x cw-x-text" type="button" data-cw="ovclose" aria-label="닫기"><span class="cw-x-mk" aria-hidden="true">✕</span> 닫기</button></div>' +
      '<div class="cw-ov-body">' +
        '<p class="cw-ov-note">' + ico('bulb') + ' ' + esc(syn.desc || '') + ' — 같은 <b>' + esc(syn.name) + '</b> 유닛을 <b>' + synTiers.join(' / ') + '명</b> 모으면 단계가 올라갑니다.' + (hasVariant(run, 'resonance') ? ' <b>🌀 성흔 공명</b> — 필요 인원 -1 적용 중!' : '') + '</p>' +
        '<ul class="cw-syntiers">' + tiers + '</ul>' +
        '<h4 class="cw-ov-h">' + ico('card') + ' ' + esc(syn.name) + ' 카드 ' + cards.length + '장</h4>' +
        '<div class="cw-syncards">' + list + '</div>' +
      '</div>', 'syn');
  }
  function synColumnHtml() {
    var syn = synergyOf(run);
    var list = syn.list.filter(function (x) { return x.count > 0 || x.lv > 0; });
    list.sort(function (a, b) { return (b.lv - a.lv) || (b.count - a.count); });
    var head = '<header class="cw-syn-h">' + ico('sparkle') + '<b>유대</b><em>' + list.filter(function (x) { return x.lv; }).length + '</em></header>';
    if (!list.length) {
      return '<aside class="cw-syncol">' + head +
        '<p class="cw-syncol-empty">같은 <b>성흔</b>나 <b>속성</b>을 2명 이상 모으면 유대가 켜집니다.</p></aside>';
    }
    return '<aside class="cw-syncol">' + head +
      list.map(function (x) {
        var s2 = x.syn;
        var tiers = synTiersFor(run, s2).map(function (n) {
          return '<b class="' + (x.count >= n ? 'on' : '') + '">' + n + '</b>';
        }).join('<em>/</em>');
        var tip = s2.name + (x.lv && s2.tiers_desc ? ' · ' + s2.tiers_desc[x.lv - 1] : (s2.desc ? ' · ' + s2.desc : ''));
        return '<button type="button" class="cw-syn-item' + (x.lv ? ' on' : '') + '" data-cw="synOpen" data-syn="' + esc(s2.id) + '" style="--ec:' + s2.color + '" title="' + esc(tip) + '">' +
          '<i class="cw-syn-dia"><u></u><span>' + ico(s2.ico) + '</span><b>' + x.count + '</b></i>' +
          '<span class="cw-syn-tx"><b>' + esc(s2.name.replace(/의 .*$/, '')) + '</b><em class="cw-syn-tval">' + tiers + '</em></span>' +
        '</button>';
      }).join('') + '</aside>';
  }
  function boardHtml() { return boardGridHtml(); }
  /* ══════════════════════════════════════════════════════════════════════
   *  🛡️ v199 — 오른쪽 보유 유물(장비) 창 — 아레나 우측 사이드 패널
   *   · 미장착 유물(고급 유물)을 아이콘·이름·개수 배지(×N)로 바로 보여 줍니다
   *   · 유물을 누르면 바로 장착할 캐릭터 선택(beginEquip), 기본 장비·헤더 버튼은 장비·합성 창
   *   · 모바일은 컴팩트 가로 스트립으로 보드 아래(또는 위)에 붙습니다
   * ==================================================================== */
  function relicColHtml() {
    var relics = Object.keys(run.relics || {}).filter(function (k) { return (run.relics[k] || 0) > 0 && RELIC_BY_ID[k]; });
    relics.sort(function (a, b) { return (run.relics[b] || 0) - (run.relics[a] || 0); });
    var basics = Object.keys(run.basics || {}).filter(function (k) { return (run.basics[k] || 0) > 0 && BASIC_BY_ID[k]; });
    var total = relics.reduce(function (s, k) { return s + (run.relics[k] || 0); }, 0);
    var body = relics.length
      ? '<div class="cw-rcol-list">' + relics.map(function (rid) {
          var rl = RELIC_BY_ID[rid], n = run.relics[rid] || 0;
          return '<button type="button" class="cw-rcol-item" data-cw="equip:' + esc(rid) + '" data-relic="' + esc(rid) + '" style="--rc:' + rl.color + '" title="' + esc(rl.name + ' — ' + rl.desc + ' · 눌러서 장착할 캐릭터 선택 (×' + n + ')') + '">' +
            '<i>' + ico(rl.ico) + '</i>' +
            '<span class="tx"><b>' + esc(rl.name) + '</b><em>' + esc(rl.desc) + '</em></span>' +
            '<u class="cnt">×' + n + '</u>' +
          '</button>';
        }).join('') + '</div>'
      : '<p class="cw-rcol-empty">' + ico('gem') + '<span>보유 유물 없음<em>기본 장비 2개를 합성해 보세요</em></span></p>';
    var basicsHtml = basics.length
      ? '<div class="cw-rcol-basics"><em>기본 장비</em>' + basics.map(function (bid) {
          var b = BASIC_BY_ID[bid], n = run.basics[bid] || 0;
          return '<button type="button" class="cw-rcol-basic" data-cw="gear" style="--rc:' + (b.color || '#9fe0ff') + '" title="' + esc(b.name + ' ×' + n + ' · ' + b.desc + ' — 장비·합성 창 열기') + '"><i>' + ico(b.ico) + '</i><u>×' + n + '</u></button>';
        }).join('') + '</div>' : '';
    return '<aside class="cw-reliccol" id="cwRelicCol" aria-label="보유 유물 창">' +
      '<header class="cw-rcol-h">' + ico('shield') + '<b>보유 유물</b><em>' + total + '</em>' +
        '<button type="button" class="cw-rcol-open" data-cw="gear" title="장비·합성 창 열기">' + ico('gem') + '<span>장비</span></button></header>' +
      body + basicsHtml +
    '</aside>';
  }
  /** v209 — 보드 + 대기석 보유분을 1★ 환산으로 집계 (1★=1 · 2★=3 · 3★=9) */
  function mergeHoldOf(r, cardId) {
    var one = 0, two = 0, three = 0;
    ((r && r.units) || []).forEach(function (u) {
      if (!u || u.cardId !== cardId) return;
      var st = Math.max(1, Math.floor(Number(u.star) || 1));
      if (st >= 3) three += 1; else if (st === 2) two += 1; else one += 1;
    });
    return { one: one, two: two, three: three, equiv: one + two * 3 + three * 9 };
  }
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
    /* v209 — 합성 가능 강조 : 보드 + 대기석 보유분을 1★ 환산(1★=1 · 2★=3 · 3★=9) */
    var hold = mergeHoldOf(run, c.id);
    var can3 = hold.equiv >= 8;                             // 지금 1장 구매 시 즉시 ★3 완성
    var can2 = !can3 && hold.one >= 2;                      // 지금 1장 구매 시 즉시 ★2 합성
    var can = !s.sold && run.gold >= cost;
    var pb = poolBadgeOf(run, c.id);
    var merge = can3 ? '<span class="cw-sh-merge merge3" title="1★ 환산 ' + hold.equiv + '장 보유 — 지금 구매하면 즉시 ★★★ 완성!">' + '★★★ 완성!</span>'
      : can2 ? '<span class="cw-sh-merge merge2" title="1★ 2장 보유 — 지금 구매하면 즉시 ★★ 합성!">' + '★★ 합성!</span>'
      : (hold.equiv > 0 ? '<span class="cw-sh-merge">' + (hold.two >= 2 ? '★3까지 1★ 환산 ' + hold.equiv + '/9' : '★2까지 ' + Math.min(2, hold.one) + '/3 · 환산 ' + hold.equiv) + '</span>' : '');
    return '<button type="button" class="cw-shop-slot c' + cost + (s.sold ? ' sold' : '') + (rec ? ' is-rec' : '') + (can ? '' : ' poor') + (can3 ? ' can-merge3' : (can2 ? ' can-merge2' : '')) + '" data-cw="buy" data-i="' + i + '" data-card="' + esc(c.id) + '" data-pool-rem="' + pb.rem + '" data-pool-bag="' + pb.bag + '" data-merge="' + (can3 ? '3' : (can2 ? '2' : (hold.equiv > 0 ? '1' : '0'))) + '" data-hold-equiv="' + hold.equiv + '" style="--ec:' + el.color + '">' +
      (can3 ? '<span class="cw-sh-sparkles" aria-hidden="true"><i></i><i></i><i></i></span>' : '') +
      '<span class="cw-sh-art">' + artHtml(c, 'cw-sh-img') +
        '<span class="cw-sh-pool' + (pb.rem <= 0 ? ' out' : (pb.rem <= Math.max(1, Math.floor(pb.bag * 0.25)) ? ' low' : '')) + '" title="기물 풀 — 이 카드는 코스트별 ' + pb.bag + '장까지 존재합니다 (남은 ' + pb.rem + '장)">남은 ' + pb.rem + '/' + pb.bag + '</span>' +
      '</span>' +
      '<span class="cw-sh-grade ' + esc(String(c.grade || '').replace(/\+/g, 'p')) + '">' + esc(gl(c.grade || '')) + '</span>' +
      '<span class="cw-sh-cost"><i>' + cost + '코</i><b>' + ico('coin') + '-' + cost + 'G</b></span>' +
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
  /* ══════════════════════════════════════════════════════════════════════
   *  🎴 v191 — 카드가 대기석으로 날아가 꽂히는 연출 (GPU transform/opacity)
   * ==================================================================== */
  var grantBusy = false;
  function flyLayer() {
    var l = document.getElementById('cwFlyFx');
    if (!l) {
      l = document.createElement('div');
      l.id = 'cwFlyFx'; l.className = 'cw-flyfx';
      l.setAttribute('aria-hidden', 'true');
      document.body.appendChild(l);
    }
    return l;
  }
  function flyReduced() {
    try { return !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return false; }
  }
  /** srcRect → dstRect 로 카드 한 장이 날아갑니다. done 은 착지(또는 생략) 시 호출 */
  function flyCard(srcRect, dstRect, card, delay, done) {
    var end = function () { if (done) { var f = done; done = null; f(); } };
    if (!srcRect || !dstRect || !srcRect.width || !dstRect.width || flyReduced()) { end(); return; }
    var layer = flyLayer();
    var el = document.createElement('div');
    el.className = 'cw-fly';
    var art = card ? artOf(card) : '';
    el.innerHTML = (art ? '<img src="' + esc(art) + '" alt="" decoding="async" />' : '<span class="cw-fly-blank"></span>') + '<i class="cw-fly-spark">' + ico('sparkle') + '</i>';
    el.style.left = Math.round(dstRect.left) + 'px';
    el.style.top = Math.round(dstRect.top) + 'px';
    el.style.width = Math.round(dstRect.width) + 'px';
    el.style.height = Math.round(dstRect.height) + 'px';
    layer.appendChild(el);
    var dx = Math.round((srcRect.left + srcRect.width / 2) - (dstRect.left + dstRect.width / 2));
    var dy = Math.round((srcRect.top + srcRect.height / 2) - (dstRect.top + dstRect.height / 2));
    var sx = Math.max(0.28, Math.min(2.2, srcRect.width / Math.max(1, dstRect.width)));
    var sy = Math.max(0.28, Math.min(2.2, srcRect.height / Math.max(1, dstRect.height)));
    var mx = Math.round(dx * 0.42), my = Math.round(dy * 0.42 - 34);
    var anim;
    try {
      anim = el.animate([
        { transform: 'translate(' + dx + 'px,' + dy + 'px) scale(' + sx.toFixed(3) + ',' + sy.toFixed(3) + ') rotate(-7deg)', opacity: 0.15, offset: 0 },
        { transform: 'translate(' + mx + 'px,' + my + 'px) scale(' + ((sx + 1) / 2).toFixed(3) + ',' + ((sy + 1) / 2).toFixed(3) + ') rotate(4deg)', opacity: 1, offset: 0.55 },
        { transform: 'translate(0,0) scale(1,1) rotate(0deg)', opacity: 1, offset: 1 }
      ], { duration: 470, delay: delay || 0, easing: 'cubic-bezier(.3,.05,.2,1)', fill: 'both' });
    } catch (e) {
      if (el.parentNode) el.parentNode.removeChild(el);
      end(); return;
    }
    anim.onfinish = function () {
      if (el.parentNode) el.parentNode.removeChild(el);
      if (dstRect.left != null) landRing(dstRect);
      end();
    };
  }
  /** 착지 지점에 짧은 빛 링 */
  function landRing(rect) {
    if (flyReduced()) return;
    var layer = flyLayer();
    var ring = document.createElement('span');
    ring.className = 'cw-fly-land';
    ring.style.left = Math.round(rect.left + rect.width / 2) + 'px';
    ring.style.top = Math.round(rect.top + rect.height / 2) + 'px';
    ring.style.width = Math.round(rect.width) + 'px';
    ring.style.height = Math.round(rect.height) + 'px';
    layer.appendChild(ring);
    setTimeout(function () { if (ring.parentNode) ring.parentNode.removeChild(ring); }, 460);
  }
  /** 지금 화면에서 이 유닛 카드의 자리 (합체로 사라졌으면 대기석 줄) */
  function cardFlyDest(u) {
    if (u) {
      var el = $('[data-uid="' + u.uid + '"]');
      if (el) return el.getBoundingClientRect();
    }
    var row = $('.cw-benchrow');
    return row ? row.getBoundingClientRect() : null;
  }
  /** 상점 → 대기석 비행 */
  function flyCardTo(dstRect, srcRect, card) {
    if (!dstRect) return;
    flyCard(srcRect, dstRect, card, 0, null);
    cwSfx('equip');
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  🎁 v191 — 처음 캐릭터 얻기 → 대기석으로 차라락!
   * ==================================================================== */
  function grantCardHtml(c, i) {
    var el = elementOf(c), dz = destinyOfCard(c);
    return '<span class="cw-grant-card" data-gi="' + i + '" style="--ec:' + el.color + '">' +
      '<span class="cw-gc-art">' + artHtml(c, 'cw-gc-img') +
        '<i class="cw-gc-el">' + ico(el.ico) + '</i>' +
        '<i class="cw-gc-dz" style="--dc:' + dz.color + '">' + ico(dz.ico) + '</i>' +
      '</span>' +
      '<span class="cw-gc-grade">' + esc(gl(c.grade || '')) + '</span>' +
      '<span class="cw-gc-name">' + esc(c.name) + '</span>' +
      '<span class="cw-gc-chips"><i style="--ec:' + el.color + '">' + ico(el.ico) + esc(el.name) + '</i><i style="--dc:' + dz.color + '">' + ico(dz.ico) + esc(dz.name) + '</i></span>' +
    '</span>';
  }
  function openGrant() {
    if (!run || grantBusy) return;
    if (!run.grantUnits || !run.grantUnits.length) return;
    if (overlay && overlay.className.indexOf('grant') >= 0 && !overlay.hidden) return;
    var cards = run.grantUnits.map(function (id) { return CARD(id); }).filter(Boolean);
    if (!cards.length) { run.grantUnits = []; return; }
    openOverlay(
      '<div class="cw-ov-head"><h3>' + ico('gift') + ' 처음 캐릭터 얻기</h3>' +
        '<span class="cw-ov-tag">' + ico('sparkle') + ' 시작 캐릭터 ' + cards.length + '명</span></div>' +
      '<div class="cw-ov-body cw-grant-body">' +
        '<p class="cw-grant-lead">' + ico('sparkle') + ' 여정을 함께할 <b>시작 캐릭터</b>예요. 받으면 <b>대기석</b>으로 들어갑니다.</p>' +
        '<div class="cw-grant-cards">' + cards.map(grantCardHtml).join('') + '</div>' +
        '<p class="cw-grant-note">' + ico('bulb') + ' 대기석 카드를 누른 뒤 <b>1열·2열·3열</b> 칸을 누르면 출전합니다.</p>' +
        '<div class="cw-grant-foot"><button class="cw-grant-take" type="button" data-cw="grantTake">' + ico('sparkle') + '<b>캐릭터 획득</b></button></div>' +
      '</div>', 'grant');
    cwSfx('augment');
  }
  function takeGrant() {
    if (!run || grantBusy) return;
    if (!run.grantUnits || !run.grantUnits.length) return;
    grantBusy = true;
    if (root) root.classList.add('cw-granting');
    var ids = run.grantUnits.slice();
    var srcRects = $$('#cwOverlay .cw-grant-card').map(function (e) { return e.getBoundingClientRect(); });
    var fallback = (function () { var c = $('#cwOverlay .cw-ov-card'); return c ? c.getBoundingClientRect() : null; })();
    run.grantUnits = [];
    closeOverlay();
    ui('open');
    var landed = 0;
    ids.forEach(function (id, i) {
      T(function () {
        if (!run) return;
        var u = addUnit(run, id, 'bench', { free: true });
        saveRun(); roomSyncSoon(); render();
        var dst = cardFlyDest(u);
        flyCard(srcRects[i] || srcRects[0] || fallback, dst, CARD(id), 0, function () {
          landed += 1;
          cwSfx('buy');
          if (landed >= ids.length) {
            grantBusy = false;
            if (root) root.classList.remove('cw-granting');
            saveRun(); render();
          }
        });
      }, i * 150);
    });
  }

  /** 상점 팝업 — 큰 카드 5장 + 확률표 + 리롤/잠금 */
  function openShop() {
    /* v209 — 상점이 열려도 뒤의 보드·대기석(내 덱)이 선명하게 보이도록 도크 위에만 얹습니다 */
    try {
      if (root) {
        var dockEl = root.querySelector('.cw-dock');
        var rr = root.getBoundingClientRect(), dr = dockEl ? dockEl.getBoundingClientRect() : null;
        var dh = dr ? Math.max(0, Math.round(rr.bottom - dr.top)) : 0;   /* 루트 하단 ~ 도크 상단까지 거리 = 상점 오버레이가 차지할 수 있는 높이 */
        root.style.setProperty('--cw-dockh', ((dh || 96) + 4) + 'px');
        root.classList.add('shop-open');
      }
    } catch (e) {}
    var rates = tierRates(run), total = 0, k;
    for (k in rates) total += rates[k];
    var oddsTitle = 'Lv.' + run.level + ' 상점 코스트 확률 — ' + [1, 2, 3, 4, 5].map(function (c) {
      return c + '코 ' + Math.round((rates[c] || 0) / total * 100) + '%';
    }).join(' · ');
    var odds = [1, 2, 3, 4, 5].map(function (c) {
      var p = Math.round((rates[c] || 0) / total * 100);
      return '<span class="cw-odd c' + c + '" title="' + esc(oddsTitle) + '"><i>' + c + '코</i>' + p + '%</span>';
    }).join('');
    var rerollCost = rerollCostOf(run);
    var freeLeft = freeRerollsLeft(run);
    openOverlay(
      '<div class="cw-ov-head"><h3>' + ico('shop') + ' 상점</h3>' +
        '<span class="cw-shop-hud">' + ico('coin') + '<b>' + fmt(run.gold) + 'G</b>' +
          '<em>이자 +' + interestOf(run) + '</em><em>Lv.' + run.level + ' · 출전 ' + deployedCount(run) + '/' + deployLimit(run) + '</em></span>' +
        '<button class="cw-x cw-x-text" type="button" data-cw="ovclose" aria-label="닫기"><span class="cw-x-mk" aria-hidden="true">✕</span> 닫기</button></div>' +
      '<div class="cw-ov-body cw-shop-body">' +
        '<div class="cw-shop-top"><span class="cw-odds" title="' + esc(oddsTitle) + (hasVariant(run, 'highcost') ? ' · 🌀 고코스트 축제' : '') + '">' + odds + '</span>' +
          '<span class="cw-shop-btns">' +
            '<button type="button" class="cw-btn re' + (rerollCost === 0 ? ' free' : '') + '" data-cw="reroll"' + ((rerollCost > 0 && run.gold < rerollCost) ? ' disabled' : '') + '>' + ico('refresh') + ' 리롤 <small>' + (rerollCost === 0 ? ('무료' + (freeLeft > 0 ? ' · ' + freeLeft + '회 남음' : '')) : ('-' + rerollCost + 'G')) + '</small></button>' +
            '<button type="button" class="cw-btn lk' + (run.shopLocked ? ' on' : '') + '" data-cw="lock">' + ico(run.shopLocked ? 'lock' : 'unlock') + ' ' + (run.shopLocked ? '잠김' : '잠금') + '</button>' +
          '</span></div>' +
        '<div class="cw-shop-grid">' + run.shop.map(shopCardHtml).join('') + '</div>' +
        '<p class="cw-sh-poolnote">' + ico('box') + ' <b>기물 풀</b> — 카드마다 정해진 매수만 존재합니다 <span>(1코 ' + BAG_SIZE[1] + ' · 2코 ' + BAG_SIZE[2] + ' · 3코 ' + BAG_SIZE[3] + ' · 4코 ' + BAG_SIZE[4] + ' · 5코 ' + BAG_SIZE[5] + '장)</span>' +
          (mode === 'room' ? ' · <b class="share">친구 방 공유</b>' : '') + '</p>' +
        '<p class="cw-ov-note cw-shop-note">' + ico('bulb') + '<span>카드를 누르면 바로 구매합니다 — 보유(1성 1 · 2성 3 · 3성 9장)와 진열분만큼 풀에서 차감되고, 판매하면 풀로 돌아옵니다. 같은 카드 <b>3장</b>이 모이면 자동으로 ★2 승급! 골드가 모자라면 <b>잠금</b>으로 상점을 유지하세요.</span></p>' +
      '</div>', 'shop');
    /* 튜토리얼 1단계 — 지금 눌러야 할 카드를 깜빡이게 */
    if (run.tutorial && run.tutStep === 1) {
      T(function () { var b = document.querySelector('.cw-shop-grid [data-cw="buy"]:not(.sold)'); if (b) b.classList.add('cw-tut-focus'); }, 120);
    }
  }
  /** 하단 액션 바 */
  /** 하단 일체형 독 — 좌: Lv · EXP · 레벨업 / 중앙: 대기석 / 우: 연승 · 골드 · 상점 · 출전 */
  function actionBarHtml() {
    var isMax = run.level >= LEVEL_MAX;
    var need = xpNeed(run.level);
    var xpNow = isMax ? 0 : (run.xp || 0);
    var xpLeft = isMax ? 0 : Math.max(0, need - xpNow);
    var xpTxt = isMax ? 'EXP MAX' : ('EXP ' + xpNow + '/' + need + ' · ' + xpLeft + ' 남음');
    var xpPct = isMax ? 100 : Math.round(xpNow / Math.max(1, need) * 100);
    /* 🔥 v195 — 연승/연패 배지에 라벨 명기 (1연승 · 연승 0 · 1연패) */
    var streakTxt = run.lossStreak ? (run.lossStreak + '연패') : (run.streak ? (run.streak + '연승') : '연승 0');
    return '<div class="cw-dk-lv">' +
        '<span class="cw-hi lv" title="레벨 + 2 = 최대 출전 인원(3~12명) · 경험치는 레벨업 버튼으로 삽니다">' +
          '<b class="cwlv">Lv.' + run.level + '</b>' +
          '<span class="cw-xpwrap"><span class="cw-xpbar mini"><i style="width:' + xpPct + '%"></i></span><em class="cwxp">' + xpTxt + '</em></span>' +
        '</span>' +
        '<button class="cw-ab xp" type="button" data-cw="xp"' + (run.gold < XP_COST || isMax ? ' disabled' : '') + ' title="경험치 ' + XP_GAIN + '을 사서 레벨을 올립니다">' +
          ico('growth') + '<b>레벨업</b><em>-' + XP_COST + 'G</em></button>' +
      '</div>' +
      benchHtml() +
      '<div class="cw-dk-rt">' +
        '<span class="cw-hi streak' + (run.streak ? ' on' : (run.lossStreak ? ' cold' : '')) + '" title="연승·연패 — 2연속 +1 · 4연속 +2 · 5연속 이상 +3 골드">' +
          ico(run.lossStreak ? 'snow' : 'fire') + '<b>' + streakTxt + '</b></span>' +
        '<span class="cw-hi gold" title="보유 골드 · 다음 라운드 이자 (10골드당 +1, 최대 +' + (run.mods.interestCap || 5) + ')">' +
          ico('coin') + '<b>' + fmt(run.gold) + '</b><i>G</i><em>이자 +' + interestOf(run) + '</em></span>' +
        '<button class="cw-ab shop" type="button" data-cw="shopOpen" title="상점 — 카드 5장 · 리롤 · 잠금">' + ico('shop') + '<b>상점</b></button>' +
        ctaHtml() +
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
  /** 우측 사이드 안내 — 시작 버튼은 하단 독의 [전투 시작/크립 시작] 한 곳에만 둡니다 (v190 중복 버튼 제거) */
  /** 무대 우측 가장자리 오렌지-골드 CTA — 이 화면의 유일한 [data-cw=node] 버튼 */
  /** 중앙 아레나 무대 — 큰 출전 수 · 3×6 보드 · 우측 CTA */
  /** 노드 종류별 출전 버튼 문구 */
  function nodeCtaWord(kind) {
    if (kind === 'boss') return '보스 도전';
    if (kind === 'reward') return '보물 열기';
    if (kind === 'supply') return '보급 열기';
    if (kind === 'invest' || kind === 'augment') return '증강체 선택';
    return '출전';
  }
  function arenaHtml() {
    var dep = deployedCount(run), lim = deployLimit(run);
    return '<div class="cw-arena">' +
      '<div class="cw-arena-top">' +
        '<span class="cw-deploybig' + (dep >= lim ? ' full' : '') + '" title="출전 ' + dep + ' / 최대 ' + lim + ' — 레벨이 오르면 더 많이 출전합니다">' +
          '<i>' + ico('users') + '</i><b>' + dep + '</b><em>/' + lim + '</em></span>' +
        '<span class="cw-arena-cap">전술 보드</span>' +
      '</div>' +
      '<div class="cw-arena-body">' + boardGridHtml() + '</div>' +
      logHtml() +
    '</div>';
  }
  /** v195 — [출전] CTA는 하단 독 오른쪽([상점] 옆)으로 이동 (보드 우측 레일 제거) */
  function ctaHtml() {
    if (isTournActive()) {
      var meT = meInfo() || {};
      var tt = room.tournament || {};
      var foundT = trnFindMyMatch(room, meT.id);
      var rnoT = Math.max(0, Math.min((tt.rounds || []).length - 1, Math.floor(Number(tt.roundNo) || 0)));
      var rdyT = trnDeckReady(room, rnoT, meT.id);
      var oppT = foundT && foundT.m ? trnOppOf(room, foundT.m, meT.id) : '';
      var canPrep = !!(foundT && foundT.m && foundT.m.status === 'pending' && !rdyT);
      return '<button type="button" class="cw-ab go trn" data-cw="trnReady" style="--ec:#ffd166"' + (canPrep ? '' : ' disabled') + ' title="준비 완료 — 상대가 준비하면 1:1 자동 전투가 시작됩니다">' +
        '<i>' + ico('trophy') + '</i>' +
        '<span><b>' + (rdyT ? '준비 완료 — 대기' : (canPrep ? '준비 완료' : '대기 중')) + '</b><em>' + esc(oppT ? ('vs ' + oppT) : (tt.phase === 'done' ? '토너먼트 종료' : '다음 대진 대기')) + '</em></span>' +
      '</button>';
    }
    var kind = nodeTypeAt(run.dim, run.idx);
    var m = NODE_META[kind] || NODE_META.combat;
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
    return '<button type="button" class="cw-ab go" data-cw="node" style="--ec:' + m.color + '" title="' + esc((m.name + ' ' + run.dim + '-' + run.idx) + ' — ' + (tips[kind] || '')) + '">' +
      '<i>' + ico(kind === 'boss' ? 'crown' : 'sword') + '</i>' +
      '<span><b>' + nodeCtaWord(kind) + '</b><em>(' + run.dim + '-' + run.idx + ' ' + m.name + ')</em></span>' +
    '</button>';
  }
  function logHtml() {
    var list = (run.log || []).slice(0, 3);
    if (!list.length) return '<div class="cw-log"><span class="cw-log-empty">' + ico('bulb') + ' 상점에서 카드를 고용해 1열·2열·3열 보드에 배치해 보세요.</span></div>';
    return '<div class="cw-log">' + list.map(function (l) { return '<span class="cw-log-li">' + esc(l.text) + '</span>'; }).join('') + '</div>';
  }

  function render() {
    if (!root) return;
    if (screen === 'lobby') { renderLobby(); return; }
    if (screen === 'room') { renderRoom(); return; }
    if (!run) { screen = 'lobby'; renderLobby(); return; }
    renderGame();
  }
  function renderGame() {
    if (!root || !run) return;
    root.classList.remove('cw-home');
    /* 열려 있던 오버레이(공략·장비·유닛·보상)는 그대로 유지 — 다시 그려도 닫히지 않게 */
    var keep = null;
    var oldOv = root.querySelector('#cwOverlay');
    if (oldOv && !oldOv.hidden && oldOv.innerHTML.trim()) keep = { html: oldOv.innerHTML, cls: oldOv.className };
    root.classList.toggle('tut-on', !!(run.tutorial && run.tutStep));
    root.classList.toggle('cw-sel', !!selectedUid);
    root.innerHTML =
      '<div class="cw-top">' + hudHtml() + '</div>' +
      roomStripHtml() +
      (isTournActive() ? trnBarHtml() : variantBarHtml()) +
      stratBarHtml() +
      '<div class="cw-main">' +
        synColumnHtml() +
        '<div class="cw-center">' + arenaHtml() + '</div>' +
        relicColHtml() +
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
    try { root.classList.toggle('shop-open', !!(keep && /\bshop\b/.test(keep.cls || ''))); } catch (e) {}
    bindActions();
    /* 전투 중이면 아레나를 다시 붙여 둡니다 (다시 그려도 전투가 사라지지 않게) */
    if (battle && battle.running && !battle.done) renderBattle();
    renderTutorial();
    if (run.phase === 'battle' && battle) renderBattle();
    if (run.grantUnits && run.grantUnits.length) openGrant();
    /* 🛒 v209 — 상점 팝업을 연 채 합성 · 판매 · 지급 등으로 보유 유닛이 바뀌면
       ★★ 합성 / ★★★ 완성 강조와 구매 가능 여부를 즉시 다시 계산합니다 */
    if (keep && overlay && /\bshop\b/.test(keep.cls || '')) { try { openShop(); } catch (e) {} }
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
      if (Date.now() < suppressClick) return;
      var act = btn.getAttribute('data-cw');
      if (act === 'unit') { onUnitClick(btn.getAttribute('data-uid')); return; }
      if (act === 'slot') { onSlotClick(btn.getAttribute('data-slot')); return; }
      if (act === 'buy') { onBuy(Number(btn.getAttribute('data-i'))); return; }
      if (act === 'reroll') { onReroll(); return; }
      if (act === 'lock') { run.shopLocked = !run.shopLocked; ui('tab'); cwSfx('lock'); saveRun(); render(); refreshShopIfOpen(); return; }
      if (act === 'xp') {
        var lvBefore = run.level;
        if (buyXp(run)) {
          if (run.level > lvBefore) cwSfx('levelup'); else cwSfx('xp');
          if (run.tutorial) { run.tutXp = true; tutAdvanceCheck(); }
          saveRun(); render();
          coinFx(-XP_COST, null);
        }
        return;
      }
      if (act === 'sellmode') { sellMode = !sellMode; ui('tab'); render(); return; }
    if (act === 'howto') { openHowto(); return; }
      if (act === 'shopOpen') { openShop(); return; }
      if (act === 'synOpen') { openSyn(btn.getAttribute('data-syn')); return; }
      if (act === 'grantTake') { takeGrant(); return; }
      if (act === 'node') { enterNode(); return; }
      if (act === 'underCapCancel') { underCapCancel(); return; }
      if (act === 'underCapGo') { underCapGo(); return; }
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
      if (act.indexOf('tobench:') === 0) { var tbU = unitById(run, act.slice(8)); if (tbU) { tbU.zone = 'bench'; tbU.slot = zoneUsed(run, 'bench'); closeOverlay(); ui('on'); saveRun(); render(); } return; }
      if (act === 'invReroll') { run.invRerolled = true; openInvest(true); return; }
      if (act.indexOf('invest:') === 0) { takeInvest(act.slice(7)); return; }
      if (act.indexOf('pick:') === 0) { takeSupply(act.slice(5)); return; }
      if (act === 'rewardOpen') { openRewardCapsuleNow(); return; }
      if (act === 'encounter') { startEncounter(Number(btn.getAttribute('data-d'))); return; }
      if (act === 'battleSkip') { battleSkip(); return; }
      if (act === 'battleFast') { toggleFast(); return; }
      if (act === 'battleSpd') { setSpeed(Number(btn.getAttribute('data-spd')) || 1); return; }
      if (act === 'battleNext') { battleContinue(); return; }
      if (act === 'settleClose') { settleClose(); return; }
      if (act === 'tutNext') { tutNext(true); return; }
      if (act === 'tutSkip') { tutNext(true); return; }
      if (act === 'tutReplay') { startTutorial(true); return; }
      /* 🏠 v190 전용 홈 · 친구 방 */
      if (act === 'lobbyStart') { soloStart(false); return; }
      if (act === 'lobbyContinue') { soloContinue(); return; }
      if (act === 'lobbyNew') { lobbyNewConfirm(); return; }
      if (act === 'lobbyNewYes') { closeOverlay(); soloStart(true); return; }
      /* 🌀 v203 변칙 룰 모드 — 입장 전 룰 카드 크게 보여주고 시작 */
      if (act === 'lobbyVariantOpen' || act === 'lobbyVariantNew') { lobbyVariantConfirm(); return; }
      if (act === 'lobbyVariantGoYes') { closeOverlay(); soloStartVariant(); return; }
      if (act === 'lobbyVariantContinue') { soloContinue(); return; }
      if (act === 'roomVar') { roomCreateVariant = (btn.getAttribute('data-v') === 'var'); ui('tab'); render(); return; }
      if (act === 'lobbyClose') { lobbyClose(); return; }
      if (act === 'lobbyTut') { var stTut = (run && !run.__settled && mode === 'solo'); if (stTut) { lobbyNewConfirmTut(); } else { startTutorial(true); } return; }
      if (act === 'lobbyHowto') { openHowto(); return; }
      if (act === 'tutYes') { closeOverlay(); startTutorial(true); return; }
      if (act === 'lobbyTutFromHowto') { closeOverlay(); if (run && !run.__settled && mode === 'solo') lobbyNewConfirmTut(); else startTutorial(true); return; }
      if (act === 'tierJump') {
        var tt = document.getElementById('cwTierTable');
        if (tt && tt.scrollIntoView) { try { tt.scrollIntoView({ block: 'start', behavior: 'smooth' }); } catch (e) {} return; }
        var tnow = tierState();
        toast('🏅 내 티어 — ' + tierDef(tnow.index).name + ' (' + (tnow.index + 1) + '/' + TIERS.length + ') · 최고 라운드 ' + (tnow.bestStage || '-'), 'gold');
        return;
      }
      /* 🏆 v206 토너먼트 서바이벌 · 1:1 관전 뷰어 */
      if (act === 'roomType') { roomCreateTourn = (btn.getAttribute('data-t') === 'tournament'); ui('tab'); render(); return; }
      if (act === 'trnReady') { trnReady(); return; }
      if (act === 'trnBracketOpen') { trnOpenBracket(); return; }
      if (act === 'trnAgain') { trnAgain(); return; }
      if (act === 'trnLeave') { trnForfeitLeave(); return; }
      if (act.indexOf('trnWatch:') === 0) { var wp = act.slice(9).split(':'); trnWatchMatch(Number(wp[0]) || 0, Number(wp[1]) || 0); return; }
      if (act === 'duelSpd') {
        if (trnDuel) {
          trnDuel.speed = Number(btn.getAttribute('data-spd')) === 2 ? 2 : 1;
          var hsp = document.getElementById('cwArena');
          if (hsp) hsp.querySelectorAll('.cw-duel .spd').forEach(function (b) { b.classList.toggle('on', Number(b.getAttribute('data-spd')) === trnDuel_speed()); });
          ui('tab');
        }
        return;
      }
      if (act === 'duelSkip') { trnDuelSkip(); return; }
      if (act === 'duelDone' || act === 'duelClose') { trnCloseDuel(true); return; }
      if (act === 'roomOpen') { roomOpenFromLobby(); return; }
      if (act === 'roomBack') { roomBackToLobby(); return; }
      if (act === 'roomCreate') { createRoomFlow(); return; }
      if (act === 'roomRefresh') { refreshOpenRooms(); return; }
      if (act.indexOf('spectate:') === 0) { openRoomSpectate(act.slice(9)); return; }
      if (act === 'specClose') { stopSpectate(); closeOverlay(); return; }
      if (act === 'roomJoinCode') { var inp = document.getElementById('cwRoomCodeInput'); joinRoomByCode(inp ? inp.value : ''); return; }
      if (act.indexOf('roomJoin:') === 0) { joinRoomByCode(act.slice(9)); return; }
      if (act === 'roomReady') { toggleRoomReady(); return; }
      if (act === 'roomCopy') { copyRoomCode(); return; }
      if (act === 'roomStart') { hostStartRoom(); return; }
      if (act === 'roomLeave') { leaveRoom(true); screen = 'room'; mode = 'solo'; run = null; render(); return; }
      if (act === 'roomPublicToggle') { roomCreatePublic = !!(btn && btn.checked); return; }
      if (act === 'roomQuit') { roomQuitFromGame(); return; }
      if (act === 'party') { partyButton(); return; }
      if (act === 'toSettle') { doSettle(); return; }
      if (act === 'settleLobby') { settleToLobby(); return; }
  }
  function bindActions() {
    if (!root || root.__cwBound) return;
    root.__cwBound = true;
    root.addEventListener('click', onDelegated);
    if (!root.__cwDrag) {
      root.__cwDrag = true;
      root.addEventListener('pointerdown', onPointerDown, { passive: true });
      root.addEventListener('pointermove', onPointerMove, { passive: false });
      root.addEventListener('pointerup', onPointerUp);
      root.addEventListener('pointercancel', onPointerUp);
      root.addEventListener('click', onOverlayBackdrop);
    }
    var host = arenaHostEl();
    if (host && !host.__cwAct) { host.__cwAct = true; host.addEventListener('click', onDelegated); }
  }

  function benchFreeSlots(r) { return zoneCap('bench') - zoneUsed(r, 'bench'); }
  function onBuy(i) {
    var reopen = !!(overlay && overlay.className.indexOf('shop') >= 0);
    var s = run.shop[i];
    if (!s || s.sold || !s.cardId) return;
    var c = CARD(s.cardId);
    /* 🎴 구매한 카드가 대기석으로 날아가는 연출 — 클릭한 상점 카드 위치를 먼저 잡아 둡니다 */
    var srcEl = document.querySelector('#cwOverlay .cw-shop-grid [data-cw="buy"][data-i="' + i + '"]');
    var srcRect = srcEl ? srcEl.getBoundingClientRect() : null;
    var cost = costOf(c);
    if (run.gold < cost) { toast('금화가 부족해요 — 필요 -' + cost + 'G', 'warn'); ui('off'); return; }
    var same = countOf(run, s.cardId, 1);
    if (benchFreeSlots(run) <= 0 && same < 2) { toast('대기석이 가득 찼어요 — 유닛을 팔거나 배치해 주세요', 'warn'); return; }
    run.gold -= cost;
    s.sold = true;
    var boughtU = addUnit(run, s.cardId);
    ui('on');
    cwSfx('buy');
    if (run.tutorial && run.tutStep === 1 && countOf(run, s.cardId, 2) >= 1) { /* 합체 완료 */ }
    saveRun(); roomSyncSoon(); render();
    coinFx(-cost, null);
    /* 🎴 대기석(또는 합체 결과)으로 카드가 날아가 꽂히는 연출 */
    flyCardTo(cardFlyDest(boughtU), srcRect, c);
    if (run.tutorial) tutAdvanceCheck();
    /* 상점 팝업을 열어 둔 채 샀다면 팝업을 새 상태로 다시 그립니다 */
    if (reopen && (!run.tutorial || run.tutStep === 1)) openShop();
  }
  function onReroll() {
    if (!run) return;
    /* 🌀 v203 무한 리롤의 밤 — 라운드당 첫 2회 무료 */
    var freeNow = freeRerollsLeft(run) > 0;
    var cost = rerollCostOf(run);
    if (!freeNow && run.gold < cost) { toast('금화가 부족해요 — 필요 -' + cost + 'G', 'warn'); ui('off'); return; }
    if (freeNow) run.freeRollUsed = (Math.floor(Number(run.freeRollUsed) || 0)) + 1;
    else run.gold -= cost;
    run.rerolls = (run.rerolls || 0) + 1;
    run.shop = rollShop(run, 5);
    run.shopLocked = false;
    ui('tab');
    cwSfx('reroll');
    addLog(run, freeNow ? ('상점 리롤 — 무료 (무료 리롤 ' + freeRerollsLeft(run) + '회 남음)') : ('상점 리롤 — -' + cost + 'G'));
    saveRun(); render();
    if (!freeNow && cost > 0) coinFx(-cost, null);
    /* 🛒 팝업을 연 채 리롤했다면 카드 5장이 바로 바뀌도록 팝업을 새로 그립니다 (v192) */
    refreshShopIfOpen();
  }
  /** 상점 팝업이 열려 있으면 현재 run 상태로 다시 그립니다 */
  function refreshShopIfOpen() {
    var ov = $('#cwOverlay');
    if (ov && !ov.hidden && String(ov.className || '').indexOf('shop') >= 0) openShop();
  }
  /* ══════════════════════════════════════════════════════════════════════
   *  🖐 v192 → v194 — 드래그&드롭 배치 (Pointer Events · 아이패드 터치 + 마우스)
   *   · pointermove 는 좌표만 저장하고 rAF(프레임당 1회)에서만 DOM 반영
   *   · elementFromPoint / getBoundingClientRect 를 매 프레임 호출하지 않음
   *     (드래그 시작 시 딱 1번 캐싱한 사각형 + 숫자 비교로 타겟 판정)
   *   · 고스트 이동은 GPU transform: translate3d + will-change: transform
   *   · 이전 타겟과 달라졌을 때만 is-drop-hover 클래스 토글
   * ==================================================================== */
  var drag = null;                 /* { uid, sx, sy, started, ghost, pid } */
  var lastTap = { uid: null, t: 0 };
  var suppressClick = 0;
  var DRAG_START_PX = 8;
  var dragPos = { x: 0, y: 0 };    /* pointermove 가 저장하는 최신 좌표 */
  var dragRaf = 0;                 /* 예약된 rAF 핸들 (프레임당 1회) */
  var dragRects = null;            /* 드래그 시작 시 1회 캐싱: { slots, units, sell } */
  var dragHoverEl = null;          /* is-drop-hover 가 붙어 있는 요소 */
  var dragHoverKey = '';           /* 현재 타겟 키 (같으면 클래스 토글 안 함) */

  function unitRefOf(u) {
    if (!u) return null;
    return u.zone === 'bench' ? ('bench-' + u.slot) : String(u.slot);
  }
  /** 더블탭 — 대기석 ⇄ 보드 즉시 이동 */
  function quickToggleZone(u) {
    if (!u) return;
    if (u.zone === 'bench') {
      if (deployedCount(run) >= deployLimit(run)) {
        toast('출전 한도 ' + deployLimit(run) + '명 (Lv.' + run.level + ' + 2) — [레벨업]으로 레벨을 올려 주세요', 'warn');
        return;
      }
      var slot = -1;
      for (var i = 0; i < BOARD_MAX; i++) { if (!slotUnit(i)) { slot = i; break; } }
      if (slot < 0) { toast('전술 보드가 가득 찼어요', 'warn'); return; }
      moveUnitTo(u.uid, String(slot));
      toast(cardName(u.cardId) + ' — ' + (Math.floor(slot / BOARD_COLS) + 1) + '열로 출전', 'gold');
    } else {
      var n = zoneUsed(run, 'bench');
      moveUnitTo(u.uid, 'bench-' + n);
      toast(cardName(u.cardId) + ' — 대기석으로 회수', 'gold');
    }
  }
  function dragGhostEl(u) {
    var c = CARD(u.cardId);
    var g = document.createElement('div');
    g.className = 'cw-drag-ghost';
    var el = $('[data-uid="' + u.uid + '"]');
    var rc = el ? el.getBoundingClientRect() : null;
    var w = rc ? Math.round(rc.width) : 84;
    var h = rc ? Math.round(rc.height) : 96;
    g.style.width = w + 'px'; g.style.height = h + 'px';
    g.__w = w; g.__h = h;            /* offsetWidth/Height 를 매 프레임 읽지 않도록 캐싱 */
    var art = artOf(c);
    g.innerHTML = (art ? '<img src="' + esc(art) + '" alt="" loading="lazy" decoding="async" />' : '') + '<span>' + esc(c ? c.name : '') + '</span>';
    g.style.transform = 'translate3d(' + (dragPos.x - w / 2) + 'px,' + (dragPos.y - h / 2) + 'px,0)';
    document.body.appendChild(g);
    return g;
  }
  function clearDragMarks() {
    if (dragRaf) { cancelAnimationFrame(dragRaf); dragRaf = 0; }
    if (dragHoverEl) { dragHoverEl.classList.remove('is-over', 'is-drop-hover'); }
    dragHoverEl = null; dragHoverKey = ''; dragRects = null;
    if (document.body) document.body.classList.remove('cw-dragging');
    if (!root) { drag = null; return; }
    root.classList.remove('cw-dragging');
    $$('.can-drop, .can-swap').forEach(function (e) { e.classList.remove('can-drop', 'can-swap'); });
    var z = document.getElementById('cwSellZone');
    if (z && z.parentNode) z.parentNode.removeChild(z);
    if (drag && drag.ghost && drag.ghost.parentNode) drag.ghost.parentNode.removeChild(drag.ghost);
    drag = null;
  }
  function showSellZone(u) {
    if (!root || !u) return;
    var z = document.getElementById('cwSellZone');
    if (!z) {
      z = document.createElement('div');
      z.id = 'cwSellZone'; z.className = 'cw-sellzone';
      root.appendChild(z);
    }
    z.innerHTML = ico('coin') + '<b>놓아서 판매</b><em>+' + sellRefundOf(u) + 'G</em>';
  }
  function markDropTargets(u) {
    if (!root || !u) return;
    $$('.cw-slot[data-cw="slot"]').forEach(function (e) { e.classList.add('can-drop'); });
    $$('.cw-unit').forEach(function (e) { if (e.getAttribute('data-uid') !== u.uid) e.classList.add('can-swap'); });
  }
  /** 드래그 시작 시 딱 1번 — 보드 18칸 · 대기석 9칸 · 유닛 · 판매 존의 사각형을 캐싱합니다 */
  function cacheDragRects(selfUid) {
    var slots = [], units = [];
    $$('.cw-slot[data-cw="slot"]').forEach(function (e) {
      var r = e.getBoundingClientRect();
      var ref = e.getAttribute('data-slot');
      slots.push({ el: e, ref: ref, l: r.left, t: r.top, r: r.right, b: r.bottom, k: 's:' + ref });
    });
    $$('.cw-unit[data-uid]').forEach(function (e) {
      var uid = e.getAttribute('data-uid');
      if (uid === selfUid) return;
      var r = e.getBoundingClientRect();
      units.push({ el: e, uid: uid, l: r.left, t: r.top, r: r.right, b: r.bottom, k: 'u:' + uid });
    });
    var sell = null;
    var sz = document.getElementById('cwSellZone');
    if (sz) {
      var sr = sz.getBoundingClientRect();
      sell = { el: sz, l: sr.left, t: sr.top, r: sr.right, b: sr.bottom, k: 'sell' };
    }
    dragRects = { slots: slots, units: units, sell: sell };
  }
  /** 캐싱된 사각형 + 숫자 비교만으로 타겟 판정 (elementFromPoint·리플로우 없음) */
  function dragTargetAt(x, y) {
    var rc = dragRects;
    if (!rc) return null;
    var s = rc.sell;
    if (s && x >= s.l && x <= s.r && y >= s.t && y <= s.b) return { kind: 'sell', el: s.el, k: s.k };
    var i, it;
    for (i = 0; i < rc.units.length; i++) {
      it = rc.units[i];
      if (x >= it.l && x <= it.r && y >= it.t && y <= it.b) return { kind: 'unit', el: it.el, uid: it.uid, k: it.k };
    }
    for (i = 0; i < rc.slots.length; i++) {
      it = rc.slots[i];
      if (x >= it.l && x <= it.r && y >= it.t && y <= it.b) return { kind: 'slot', el: it.el, ref: it.ref, k: it.k };
    }
    return null;
  }
  /** 프레임당 1회 — 고스트 위치(GPU transform)와 드롭 하이라이트를 갱신합니다 */
  function dragFrame() {
    dragRaf = 0;
    if (!drag || !drag.started) return;
    var g = drag.ghost;
    if (g) {
      var gw = g.__w || 0, gh = g.__h || 0;
      g.style.transform = 'translate3d(' + (dragPos.x - gw / 2) + 'px,' + (dragPos.y - gh / 2) + 'px,0)';
    }
    var t = dragTargetAt(dragPos.x, dragPos.y);
    var el = t ? t.el : null;
    var key = t ? t.k : '';
    if (el !== dragHoverEl || key !== dragHoverKey) {
      if (dragHoverEl) dragHoverEl.classList.remove('is-over', 'is-drop-hover');
      dragHoverEl = el;
      dragHoverKey = key;
      if (dragHoverEl) dragHoverEl.classList.add('is-over', 'is-drop-hover');
    }
  }
  function onPointerDown(ev) {
    if (ev.button != null && ev.button !== 0) return;
    if (!run || battle || !root) return;
    if (ev.target.closest && ev.target.closest('#cwOverlay, .cw-tut, .cw-dock-rt, .cw-btn, .cw-ab')) return;
    var el = ev.target.closest && ev.target.closest('.cw-unit[data-uid]');
    if (!el) return;
    var u = unitById(run, el.getAttribute('data-uid'));
    if (!u) return;
    drag = { uid: u.uid, sx: ev.clientX, sy: ev.clientY, started: false, ghost: null, pid: ev.pointerId };
    dragPos.x = ev.clientX; dragPos.y = ev.clientY;
  }
  function onPointerMove(ev) {
    if (!drag || !run) return;
    if (drag.pid != null && ev.pointerId != null && ev.pointerId !== drag.pid) return;
    /* 좌표만 저장 — DOM 반영은 아래 rAF(프레임당 1회)에서만 합니다 */
    dragPos.x = ev.clientX; dragPos.y = ev.clientY;
    if (!drag.started) {
      var dx = dragPos.x - drag.sx, dy = dragPos.y - drag.sy;
      if (dx * dx + dy * dy < DRAG_START_PX * DRAG_START_PX) return;
      var u0 = unitById(run, drag.uid);
      if (!u0) { drag = null; return; }
      drag.started = true;
      selectedUid = null;
      if (root) { root.classList.add('cw-dragging', 'cw-sel'); }
      if (document.body) document.body.classList.add('cw-dragging');
      drag.ghost = dragGhostEl(u0);
      drag.ghost.classList.add('on');
      markDropTargets(u0);
      showSellZone(u0);
      cacheDragRects(u0.uid);        /* ★ 사각형 캐싱은 여기서 딱 1번 */
      ui('tap');
      try { if (root.setPointerCapture && ev.pointerId != null) root.setPointerCapture(ev.pointerId); } catch (e) {}
    }
    if (!dragRaf) dragRaf = requestAnimationFrame(dragFrame);
    if (ev.cancelable) ev.preventDefault();
  }
  function onPointerUp(ev) {
    if (!drag) return;
    var d = drag;
    if (!d.started) { drag = null; return; }
    suppressClick = Date.now() + 400;
    var t = dragTargetAt(ev.clientX, ev.clientY);
    var u = unitById(run, d.uid);
    clearDragMarks();
    if (!u || !t) return;
    if (t.kind === 'sell') {
      var r = sellRefundOf(u);
      sellUnit(u.uid);
      toast(cardName(u.cardId) + ' 판매 · +' + r + '골드', 'gold');
      return;
    }
    if (t.kind === 'slot') { moveUnitTo(u.uid, t.ref); return; }
    if (t.kind === 'unit' && t.uid && t.uid !== u.uid) {
      var other = unitById(run, t.uid);
      var ref = unitRefOf(other);
      if (ref) moveUnitTo(u.uid, ref);
    }
  }
  /** 오버레이 바깥(어두운 백드롭) 탭 → 닫기 (획득·나가기·결산은 제외) */
  function onOverlayBackdrop(ev) {
    if (!overlay || overlay.hidden) return;
    if (ev.target !== overlay) return;
    var cls = ' ' + (overlay.className || '') + ' ';
    if (cls.indexOf(' grant ') >= 0 || cls.indexOf(' exit ') >= 0 || cls.indexOf(' settle ') >= 0) return;
    closeOverlay();
  }
  function onUnitClick(uid) {
    var u = unitById(run, uid);
    if (!u) return;
    /* 👆👆 더블탭 — 대기석이면 빈 보드 칸으로 바로 출전, 보드면 대기석으로 회수 */
    var now = Date.now();
    if (lastTap.uid === uid && (now - lastTap.t) < 340 && !sellMode && !pendingEquipRelic) {
      lastTap = { uid: null, t: 0 };
      quickToggleZone(u);
      return;
    }
    lastTap = { uid: uid, t: now };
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
      saveRun(); roomSyncSoon(); render();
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
    moveUnitTo(selectedUid, ref);
  }
  /** 유닛을 슬롯으로 이동/스왑 — 탭 · 드래그 · 더블탭이 모두 이 함수를 씁니다 */
  function moveUnitTo(uid, ref) {
    if (!run) return false;
    var u = unitById(run, uid);
    if (!u) return false;
    var toBench = String(ref).indexOf('bench') === 0;
    if (toBench) {
      u.zone = 'bench'; u.slot = Number(String(ref).split('-')[1]) || 0;
      placeBenchSlot(u);
    } else {
      var slot = clamp(Number(ref) || 0, 0, BOARD_MAX - 1);
      if (u.zone !== 'board' && deployedCount(run) >= deployLimit(run)) {
        toast('출전 한도 ' + deployLimit(run) + '명 (Lv.' + run.level + ' + 2) — [레벨업]으로 레벨을 올리면 더 많이 나갈 수 있어요', 'warn');
        return false;
      }
      var occ = slotUnit(slot);
      if (occ && occ.uid !== u.uid) { occ.zone = u.zone === 'board' ? 'board' : 'bench'; occ.slot = u.slot; }
      u.zone = 'board'; u.slot = slot;
    }
    selectedUid = null;
    closeOverlay();
    ui('on');
    addLog(run, (toBench ? '대기석으로 이동' : (Math.floor(u.slot / BOARD_COLS) + 1) + '열 배치') + ' — ' + cardName(u.cardId));
    saveRun(); render();
    if (run.tutorial) tutAdvanceCheck();
    return true;
  }
  /** 유닛 판매 환급 골드 */
  function sellRefundOf(u) {
    if (!u) return 0;
    var cost = costOf(CARD(u.cardId)) || 1;
    return Math.max(1, Math.round(cost * Math.pow(3, u.star - 1)) - (u.star > 1 ? 1 : 0));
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
    cwSfx('sell');
    closeOverlay();
    saveRun(); roomSyncSoon(); render();
    coinFx(refund, null);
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
    cwSfx('equip');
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
    cwSfx('craft');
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
    stopSpectate();
    pendingEquipRelic = null;
    pendingUnderCap = null;
    overlay = $('#cwOverlay') || overlay;
    if (overlay) { overlay.hidden = true; overlay.innerHTML = ''; }
    try { if (root) root.classList.remove('shop-open'); } catch (e) {}
    /* 전투·토너먼트 관전 뷰어가 떠 있지 않으면 아레나 레이어도 정리 (🏆 v206: trnDuel 보호) */
    if ((!battle || battle.done || !battle.running) && !trnDuel) closeArena();
    overlay = $('#cwOverlay') || overlay;
  }

  /* ── ❓ 하는 법 — 처음 하는 사람을 위한 한눈 가이드 ─────────────────────── */
  function openHowto() {
    var hr = run || newRun({ tutorial: false });
    var rates = SHOP_ODDS[clamp(hr.level || 1, 1, LEVEL_MAX)] || SHOP_ODDS[1], total = 0, k;
    for (k in rates) total += rates[k];
    var oddRows = [1, 2, 3, 4, 5].map(function (c) {
      var pct = Math.round((rates[c] || 0) / total * 100);
      return '<li><b>' + c + '코스트</b><span class="cw-how-bar"><i style="width:' + pct + '%"></i></span><em>' + pct + '%</em></li>';
    }).join('');
    var oddTable = '<div class="cw-how-oddtable" aria-label="레벨별 상점 코스트 확률표">' +
      '<div class="cw-horow cw-hohead"><b>Lv</b><i class="c1">1코</i><i class="c2">2코</i><i class="c3">3코</i><i class="c4">4코</i><i class="c5">5코</i></div>' +
      [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(function (lv) {
        var r = SHOP_ODDS[lv] || SHOP_ODDS[1];
        return '<div class="cw-horow' + (hr.level === lv ? ' cur' : '') + '"><b>Lv.' + lv + '</b>' +
          [1, 2, 3, 4, 5].map(function (c) { return '<i class="c' + c + (r[c] ? '' : ' zero') + '">' + (r[c] || 0) + '%</i>'; }).join('') + '</div>';
      }).join('') + '</div>';
    openOverlay(
      '<div class="cw-ov-head"><h3>' + ico('bulb') + ' 성운 화폐전쟁 하는 법</h3>' +
        '<button class="cw-x cw-x-text" type="button" data-cw="ovclose" aria-label="닫기"><span class="cw-x-mk" aria-hidden="true">✕</span> 닫기</button></div>' +
      '<div class="cw-ov-body cw-how">' +
        '<section class="cw-how-sec"><h4>' + ico('target') + ' 1. 목표</h4>' +
          '<p>파티 HP <b>100</b>으로 시작해 <b>1차원 6 · 2차원 7 · 3차원 7 라운드</b>를 지나 최종 보스를 쓰러뜨리면 클리어! 전투에서 지면 HP가 줄고, <b>HP가 0이 되면 결산</b>됩니다. 진도에 따라 <b>은하옥</b>과 <b>성운 크레딧</b>을 받아요.</p></section>' +
        '<section class="cw-how-sec"><h4>' + ico('shop') + ' 2. 상점 · 골드 · 이자</h4>' +
          '<p>라운드마다 상점 5칸이 새로 열립니다. 카드를 사면 <b>대기석</b>으로 들어가고, 원하는 카드가 있는데 골드가 모자라면 <b>' + ico('lock') + ' 잠금</b>으로 다음 라운드까지 상점을 붙잡아 두세요. <b>' + ico('refresh') + ' 리롤</b>은 2골드.</p>' +
          '<ul class="cw-how-list">' +
            '<li>' + ico('coin') + ' 이자 — <b>10골드당 +1</b>, 최대 <b>+5</b> (50골드를 남기면 매 라운드 +5)</li>' +
            '<li>' + ico('fire') + ' 연승 / ' + ico('snow') + ' 연패 — 2연속 +1 · 4연속 +2 · 5연속 이상 +3</li>' +
            '<li>' + ico('growth') + ' 경험치 구매(4골드) → <b>최대 출전 인원 = 레벨 + 2명</b> (Lv.1 3명 → Lv.10 12명)</li>' +
            '<li>' + ico('box') + ' <b>기물 풀</b> — 카드 1종은 코스트별 정해진 매수만 존재(<b>1코 ' + BAG_SIZE[1] + ' · 2코 ' + BAG_SIZE[2] + ' · 3코 ' + BAG_SIZE[3] + ' · 4코 ' + BAG_SIZE[4] + ' · 5코 ' + BAG_SIZE[5] + '장</b>). 보유(1성 1 · 2성 3 · 3성 9장)와 상점 진열분만큼 풀에서 빠지므로, 같은 카드를 많이 살수록 덜 나오고 0장이면 멈춥니다. 원하는 5코를 노릴 땐 <b>다른 5코를 사 모으면</b> 그 카드의 남은 비율이 올라가요! (친구 방은 <b>참가자 전원 공유</b>)</li>' +
            '<li>' + ico('coin') + ' 판매 — 상점의 <b>판매</b> 버튼을 켜고 유닛을 누르면 즉시 골드 회수</li>' +
          '</ul></section>' +
        '<section class="cw-how-sec"><h4>' + ico('users') + ' 3. 배치 · 3장 합체</h4>' +
          '<p>전장은 <b>3줄 × 6칸 하나의 보드</b>입니다 — <b>1열 · 2열 · 3열</b> 어디에나 자유롭게 배치할 수 있어요. 유닛을 눌러 선택하고 원하는 칸을 누르면 이동! <b>1열</b>에 단단한 유닛을 세우면 적의 공격을 먼저 받아 주고, <b>2·3열</b>의 딜러·서포터가 안전하게 스킬을 씁니다. 아래 <b>대기석 9칸</b>도 있어요.</p>' +
          '<p>같은 카드 <b>3장 → ★2</b>, ★2 3장 → <b>★3</b>으로 자동 합체됩니다. 능력치가 크게 오르니 자주 쓰는 카드는 3장씩 모아 보세요.</p></section>' +
        '<section class="cw-how-sec"><h4>' + ico('moon') + ' 4. 유대 — 성흔 · 속성</h4>' +
          '<p>카드마다 <b>성흔</b>와 <b>속성</b>이 하나씩 있습니다. 같은 성흔나 속성을 <b>2 / 4 / 6명</b> 모으면 유대가 켜져 파티 전체가 강해져요. 왼쪽 위 칩에서 지금 켜진 유대를 확인하세요.</p>' +
          '<p>뭘 모아야 할지 모르겠다면 상단 <b>📖 시너지·공략</b>에서 추천 공략을 <b>[공략 적용]</b> — 상점의 필요한 카드가 노랗게 반짝이고, 만들 장비와 장착할 캐릭터가 체크리스트로 표시됩니다.</p></section>' +
        '<section class="cw-how-sec"><h4>' + ico('shield') + ' 5. 장비 · 증강체</h4>' +
          '<p>크립·보물 라운드에서 얻은 <b>기본 장비 2개</b>를 합치면 <b>고급 유물</b>이 됩니다(장비 창). 유닛당 2개까지 장착되고, 공략에 맞는 조합에는 <b>추천</b> 배지가 붙어요.</p>' +
          '<p><b>2-1 · 3-1</b>의 <b>증강체</b>는 실버 · 골드 · 프리즘 3장 중 하나를 고르는 카드로, 이자 상한 · 리롤 비용 · 유대 효과 같은 판의 규칙을 바꿉니다.</p></section>' +
        '<section class="cw-how-sec"><h4>' + ico('chart') + ' 6. 레벨별 코스트 등장 확률</h4>' +
          '<ul class="cw-how-odds">' + oddRows + '</ul>' +
          oddTable +
          '<p class="cw-how-note">레벨이 오르면 비싼 카드가 더 자주 나옵니다. 지금 Lv.' + hr.level + ' 기준 확률입니다 — Lv.1~3은 1·2코 위주(5코 0%), Lv.5~6부터 4코 등장, Lv.7~10에서 5코가 본격적으로 나오며 Lv.10도 5코 17%로 억제했어요. 같은 코스트 안에서는 위 <b>기물 풀</b>의 남은 매수에 비례해 카드가 뽑힙니다.</p></section>' +
        '<div class="cw-how-acts">' +
          ((!run && !cwState().seenTut) || (!run && cwState().seenTut) ? '<button type="button" class="cw-btn on" data-cw="lobbyTutFromHowto">' + ico('graduation') + ' 튜토리얼 다시하기</button>' : (!run || cwState().seenTut ? '' : '<button type="button" class="cw-btn on" data-cw="tut">' + ico('graduation') + ' 튜토리얼로 직접 배우기</button>')) +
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
        '<button class="cw-x cw-x-text" type="button" data-cw="ovclose" aria-label="닫기"><span class="cw-x-mk" aria-hidden="true">✕</span> 닫기</button>' +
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
    var resonanceOn = hasVariant(run, 'resonance');
    return '<p class="cw-ov-note">' + ico('bulb') + ' 같은 유대 유닛을 <b>' + (resonanceOn ? '2 / 3 / 5명 (🌀 성흔 공명)' : '2 / 4 / 6명') + '</b> 배치하면 단계가 올라갑니다. 지금 배치된 유닛 기준으로 활성 단계가 빛납니다.</p>' +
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
          '<ul class="cw-syn-tiers">' + synTiersFor(run, s).map(function (t, i) {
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
          '<ul class="cw-syn-tiers">' + synTiersFor(run, s).map(function (t, i) {
            return '<li class="' + (x.lv > i ? 'on' : '') + '"><b>' + t + '명</b> ' + esc(s.tiers_desc[i]) + '</li>';
          }).join('') + '</ul>' +
          '<p class="cw-syn-cards">' + esc(names.join(' · ')) + (cards.length > 6 ? ' 외 ' + (cards.length - 6) + '장' : '') + '</p>' +
        '</div>';
      }).join('') + '</div>' +
      '<p class="cw-ov-note">배치된 유닛 ' + dep.length + '명 · 1열 ' + syn.front + '명 / 2~3열 ' + syn.back + '명</p>';
  }
  function guideGearHtml() {
    var inv = Object.keys(run.basics).map(function (k) { return BASIC_BY_ID[k] ? '<span class="cw-inv-chip">' + ico(BASIC_BY_ID[k].ico) + ' ' + esc(BASIC_BY_ID[k].name) + ' <b>×' + run.basics[k] + '</b></span>' : ''; }).join('');
    return '<p class="cw-ov-note">' + ico('bulb') + ' 기본 장비 2개를 합치면 고급 유물이 됩니다. 보유: ' + (inv || '<i>없음</i>') + '</p>' +
      '<div class="cw-recipes">' + RELICS.map(function (r) {
        var haveA = run.basics[r.a] || 0, haveB = run.basics[r.b] || 0;
        var can = (r.a === r.b) ? haveA >= 2 : (haveA >= 1 && haveB >= 1);
        var needA = (r.a === r.b) ? 2 : 1, needB = 1;
        var have = (run.relics[r.id] || 0);
        var rec = run.strategy && stratById(run.strategy) && stratById(run.strategy).relic === r.id;
        return '<div class="cw-recipe ' + (can ? 'can' : 'nope') + (rec ? ' is-rec' : '') + '" style="--rc:' + r.color + '">' +
          '<div class="cw-rc-top"><i style="color:' + r.color + '">' + ico(r.ico) + '</i><b>' + esc(r.name) + '</b>' + (rec ? '<em class="cw-badge">추천</em>' : '') + (can ? '<em class="cw-badge can">합성 가능</em>' : '') + '</div>' +
          '<p class="cw-rc-mods">' + esc(r.desc) + '</p>' +
          '<div class="cw-rc-need">' + ico(BASIC_BY_ID[r.a].ico) + esc(BASIC_BY_ID[r.a].name) + ' <b>' + Math.min(haveA, needA) + '/' + needA + '</b>' +
            (r.a === r.b ? '' : ' + ' + ico(BASIC_BY_ID[r.b].ico) + esc(BASIC_BY_ID[r.b].name) + ' <b>' + Math.min(haveB, needB) + '/' + needB + '</b>') + '</div>' +
          '<div class="cw-rc-act">' +
            (can
              ? '<button type="button" class="cw-btn sm craft-go" data-cw="craft:' + r.id + '">' + ico('sparkle') + ' 합성 가능</button>'
              : '<span class="cw-craft-no">' + ico('lock') + ' 재료 부족</span>') +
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
        '<button class="cw-x cw-x-text" type="button" data-cw="ovclose" aria-label="닫기"><span class="cw-x-mk" aria-hidden="true">✕</span> 닫기</button></div>' +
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
      : (Math.floor((u.slot || 0) / BOARD_COLS) === 0 ? '1열 — 적의 공격을 먼저 받아냅니다'
      : (Math.floor((u.slot || 0) / BOARD_COLS) === 1 ? '2열 — 균형 잡힌 자리' : '3열 — 안전하게 스킬을 사용합니다'));
    var grow = t.growth;
    openOverlay(
      '<div class="cw-ov-head"><h3>' + ico('card') + ' ' + esc(c ? c.name : '?') + '</h3>' +
        '<button class="cw-x cw-x-text" type="button" data-cw="ovclose" aria-label="닫기"><span class="cw-x-mk" aria-hidden="true">✕</span> 닫기</button></div>' +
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
        '<p class="cw-sheet-hint">' + ico('tap') + ' 유닛을 누른 뒤 보드의 원하는 칸(<b>1열 · 2열 · 3열</b>)이나 대기석을 누르면 이동합니다.</p>' +
        '<div class="cw-sheet-acts">' +
          '<button type="button" class="cw-btn" data-cw="tobench:' + esc(u.uid) + '">' + ico('users') + ' 대기석으로</button>' +
          '<button type="button" class="cw-btn danger" data-cw="sell:' + esc(u.uid) + '">' + ico('coin') + ' 판매</button>' +
        '</div>' +
      '</div>', 'sheet');
    selectedUid = u.uid;
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  노드 진행
   * ==================================================================== */
  function enterNode() {
    if (isTournActive()) return;                  // 🏆 v206 토너먼트 — 노드 대신 [준비 완료]
    if (battle && !battle.done) return;          // 이미 전투가 진행 중이면 무시
    if (run.phase === 'battle') return;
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
      '<div class="cw-ov-head"><h3>' + ico('box') + ' 수정 캡슐</h3><button class="cw-x cw-x-text" type="button" data-cw="ovclose"><span class="cw-x-mk" aria-hidden="true">✕</span> 닫기</button></div>' +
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
    var capsuleGold = 0;
    var boost = 1 + (run.mods.rewardBoost || 0);
    if (roll < 0.42) {
      var g = Math.round((6 + Math.floor(rng() * 5)) * boost);
      run.gold += g; got.push({ ico: 'coin', txt: '금화 +' + g }); capsuleGold = g;
    } else if (roll < 0.74) {
      var xp = 4 + Math.floor(rng() * 4);
      addXp(run, xp); got.push({ ico: 'growth', txt: '경험치 +' + xp }); cwSfx('xp');
    } else {
      var b = BASICS[Math.floor(rng() * BASICS.length)];
      run.basics[b.id] = (run.basics[b.id] || 0) + 1;
      got.push({ ico: b.ico, txt: '기본 장비 · ' + b.name });
    }
    addLog(run, '수정 캡슐 — ' + got.map(function (x) { return x.txt; }).join(' / '));
    ui('gold');
    closeOverlay();
    finishNode(got);
    if (capsuleGold > 0) setTimeout(function () { coinFx(capsuleGold, null); }, 80);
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
      '<div class="cw-ov-head"><h3>' + ico('gift') + ' 보급 상자 — 1개 선택</h3><button class="cw-x cw-x-text" type="button" data-cw="ovclose"><span class="cw-x-mk" aria-hidden="true">✕</span> 닫기</button></div>' +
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
    cwSfx('buy');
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
      '<div class="cw-ov-head"><h3>' + ico('puzzle') + ' 증강체 — 3택1</h3><button class="cw-x cw-x-text" type="button" data-cw="ovclose"><span class="cw-x-mk" aria-hidden="true">✕</span> 닫기</button></div>' +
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
    cwSfx('augment');
    closeOverlay();
    finishNode([{ ico: AUG_GRADES[grade].ico, txt: AUG_GRADES[grade].name + ' 증강체 · ' + v.name + ' — ' + augDesc(v, grade) }]);
  }

  function openEncounter() {
    var diffs = [1, 2, 3, 4];
    openOverlay(
      '<div class="cw-ov-head"><h3>' + ico('compass') + ' 조우 — 난이도 선택</h3><button class="cw-x cw-x-text" type="button" data-cw="ovclose"><span class="cw-x-mk" aria-hidden="true">✕</span> 닫기</button></div>' +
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
  /** ⚔️ v195 — 최대 출전 인원(Lv + 2) 미만인데 출전할 때 확인 모달
   *   · 튜토리얼 진행 중이거나 run.skipUnderCapWarn === true 면 묻지 않고 바로 출전
   *   · [그대로 출전] + '이번 게임에서 보지 않기' 체크 → 이번 판 동안 유지 (새 게임에서 초기화) */
  var pendingUnderCap = null;
  function underCapGuard(kind, extra) {
    if (!run || run.tutorial || run.skipUnderCapWarn) return false;
    var dep = deployedCount(run), cap = deployLimit(run);
    if (dep < 1 || dep >= cap) return false;
    pendingUnderCap = { kind: kind, extra: extra || {} };
    openOverlay(
      '<div class="cw-ov-head"><h3>' + ico('sword') + ' 최대 인원수가 아닌데 전투에 출전할까요?</h3>' +
        '<button class="cw-x cw-x-text" type="button" data-cw="ovclose" aria-label="닫기"><span class="cw-x-mk" aria-hidden="true">✕</span> 닫기</button></div>' +
      '<div class="cw-ov-body cw-undercap">' +
        '<p class="cw-ucc-sub">' + ico('users') + ' 현재 <b>' + dep + ' / ' + cap + '</b>명 배치됨 · 빈 자리에 유닛을 더 올릴 수 있습니다</p>' +
        '<span class="cw-ucc-bar" aria-hidden="true"><i style="width:' + Math.round(dep / Math.max(1, cap) * 100) + '%"></i></span>' +
        '<label class="cw-ucc-check"><input type="checkbox" id="cwUnderCapSkip" /><span>이번 게임에서 보지 않기</span></label>' +
        '<div class="cw-ucc-acts">' +
          '<button type="button" class="cw-btn" data-cw="underCapCancel">' + ico('users') + ' 더 배치하기</button>' +
          '<button type="button" class="cw-go sm" data-cw="underCapGo">' + ico('sword') + ' 그대로 출전</button>' +
        '</div>' +
      '</div>', 'undercap');
    return true;
  }
  function underCapCancel() {
    pendingUnderCap = null;
    closeOverlay();
  }
  function underCapGo() {
    var p = pendingUnderCap;
    pendingUnderCap = null;
    var skipEl = document.getElementById('cwUnderCapSkip');
    if (run && skipEl && skipEl.checked) { run.skipUnderCapWarn = true; saveRun(); }
    closeOverlay();
    if (p) startBattle(p.kind, p.extra, true);
  }
  function startBattle(kind, extra, skipGuard) {
    extra = extra || {};
    if (!run.units.some(function (u) { return u.zone === 'board' || u.zone === 'front' || u.zone === 'back'; })) {
      toast('전장에 유닛을 먼저 배치해 주세요 — 대기석 유닛을 눌러 보드 칸에 놓으면 됩니다', 'warn');
      return;
    }
    if (!skipGuard && underCapGuard(kind, extra)) return;
    var sim = simulateBattle(run, kind, { scale: extra.diff ? (extra.diff - 1) * 0.12 : 0, salt: extra.diff || 0 });
    cwSfx('round');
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
  /* ── 전투 연출 도우미 (이름 · 빛줄기 · 중계) ───────────────────────────── */
  function btMeta(uid) {
    if (!battle || !battle.sim || !uid) return null;
    var f = battle.sim.foes.filter(function (x) { return x.uid === uid; })[0];
    if (f) return f;
    return battle.sim.allies.filter(function (x) { return x.uid === uid; })[0] || null;
  }
  function btEl(uid) { return $('[data-foe="' + uid + '"]') || $('[data-ally="' + uid + '"]'); }
  function btSay(html) { var l = $('#cwBtLog'); if (l) l.innerHTML = html; }
  function btMid(cls, ms) {
    var m = $('#cwBtMid'); if (!m) return;
    m.classList.add(cls);
    setTimeout(function () { if (m && m.classList) m.classList.remove(cls); }, ms || 620);
  }
  /** 공격 카드 → 피격 카드로 날아가는 빛줄기 */
  function btShot(fromEl, toEl, color, cls) {
    var host = $('#cwBtArena');
    if (!host || !fromEl || !toEl) return;
    var hr = host.getBoundingClientRect(), a = fromEl.getBoundingClientRect(), b = toEl.getBoundingClientRect();
    if (!hr.width || !a.width || !b.width) return;
    var x1 = a.left + a.width / 2 - hr.left, y1 = a.top + a.height / 2 - hr.top;
    var x2 = b.left + b.width / 2 - hr.left, y2 = b.top + b.height / 2 - hr.top;
    var len = Math.max(26, Math.hypot(x2 - x1, y2 - y1));
    var ang = Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI;
    var el = document.createElement('i');
    el.className = 'cw-bt-shot' + (cls ? ' ' + cls : '');
    el.style.left = Math.round(x1) + 'px';
    el.style.top = Math.round(y1) + 'px';
    el.style.width = Math.round(len) + 'px';
    el.style.transform = 'rotate(' + ang.toFixed(2) + 'deg)';
    if (color) el.style.setProperty('--sc', color);
    host.appendChild(el);
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 340);
  }
  /** 피격 카드 위 큰 데미지/회복 숫자 */
  function btFloat(cardEl, text, cls) {
    if (!cardEl) return;
    var f = document.createElement('span');
    f.className = 'cw-float big' + (cls ? ' ' + cls : '');
    f.textContent = text;
    cardEl.appendChild(f);
    setTimeout(function () { if (f.parentNode) f.parentNode.removeChild(f); }, 900);
  }
  /** 카드에 짧은 애니메이션 클래스 걸기 */
  function btPulse(cardEl, cls, ms) {
    if (!cardEl || !cardEl.classList) return;
    cardEl.classList.remove(cls);
    void cardEl.offsetWidth;
    cardEl.classList.add(cls);
    setTimeout(function () { if (cardEl.classList) cardEl.classList.remove(cls); }, ms || 320);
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
    var foeN = sim.foes.length, allyN = sim.allies.length;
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
        /* 🖼️ v195 — 좌측 세로 이미지 턴 순서 바 (모바일은 상단 아래 가로 스트립) */
        '<div class="cw-bt-orderbar" id="cwBtOrder" aria-label="턴 순서"></div>' +
        '<div class="cw-bt-arena" id="cwBtArena">' +
          '<div class="cw-bt-side foe">' +
            '<h4>' + ico('ogre') + ' 적 진영 <em>' + foeN + '</em><i class="cw-bt-line" aria-hidden="true"></i></h4>' +
            '<div class="cw-bt-row" id="cwFoes">' + sim.foes.map(foeCardHtml).join('') + '</div>' +
          '</div>' +
          '<div class="cw-bt-mid" id="cwBtMid">' +
            '<span class="cw-bt-vs" aria-hidden="true">VS</span>' +
            '<span class="cw-bt-ticker" id="cwBtLog" aria-live="polite">전투 준비…</span>' +
          '</div>' +
          '<div class="cw-bt-side ally">' +
            '<h4>' + ico('users') + ' 내 진영 <em>' + allyN + '</em><i class="cw-bt-line" aria-hidden="true"></i></h4>' +
            '<div class="cw-bt-row" id="cwAllies">' + sim.allies.map(allyCardHtml).join('') + '</div>' +
          '</div>' +
        '</div>' +
        '<div class="cw-bt-foot"><span id="cwBtMsg">자동 전투 — 마나가 100이 되면 스킬이 자동으로 발동합니다</span></div>' +
      '</div>';
    /* 첫 중계 문구 · 좌측 턴 순서 바 첫 채우기 */
    btSetTurn(null, false, null);
    T(function () { if (battle && battle.running) btSay('⚔️ <b>' + esc(kindName) + '</b> 시작 — ' + foeN + ' vs ' + allyN); }, 40);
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
  /* ⏱ v194 — 전투 템포 · 단계별 연출
     · 1× 기본: 턴당 약 780ms (스킬 950ms · 라운드 전환 420ms) → 눈으로 따라갈 수 있는 느긋한 속도
     · 2×: 턴당 약 350ms (스킬 400ms)
     · 결과 보기: 즉시 스킵 (그대로) */
  var BT_TEMPO = {
    1: { prep: 170, impact: 320, total: 780, skill: 950, round: 420 },
    2: { prep: 80, impact: 140, total: 350, skill: 400, round: 200 }
  };
  function btTempo() { return (battle && battle.fast) ? BT_TEMPO[2] : BT_TEMPO[1]; }
  /** 전투가 바뀌었거나 끝났으면 예약된 연출 콜백을 건너뜁니다 */
  function btLater(b, ms, fn) {
    return setTimeout(function () {
      if (!battle || battle !== b || battle.done) return;
      fn();
    }, ms);
  }
  /* 공격 준비 — 밝은 테두리로 커지며 빛남 */
  function btPrep(cardEl, ms) {
    if (!cardEl || !cardEl.classList) return;
    cardEl.classList.remove('is-prep');
    void cardEl.offsetWidth;
    cardEl.classList.add('is-prep');
    setTimeout(function () { if (cardEl.classList) cardEl.classList.remove('is-prep'); }, ms || 180);
  }
  /* ⏱ v195 — 좌측 세로 이미지 턴 순서 바 + 현재 행동 카드 하이라이트
     · 썸네일 이미지 + 아군(파랑/청록) · 적(빨강/로즈) 테두리
     · 첫 번째(지금 행동)는 크게 + NOW 배지·밝은 골드 테두리, 다음 5~6명은 아래로 나열
     · 모바일(≤900px)은 상단 아래 가로 스트립으로 반응형 배치 */
  function btOrderArtHtml(m) {
    var c = m && m.cardId ? CARD(m.cardId) : null;
    var img = c ? artOf(c) : '';
    if (!img) return '<span class="ph">' + esc(String((m && m.name) || '?').slice(0, 1)) + '</span>';
    return '<img src="' + esc(img) + '" alt="" loading="lazy" decoding="async" onerror="this.style.display=\'none\'" />';
  }
  function btSetTurn(activeMeta, isSkill, activeUid) {
    $$('.cw-bt-card.is-turn').forEach(function (c) { c.classList.remove('is-turn'); });
    if (activeUid) { var ael = btEl(activeUid); if (ael) ael.classList.add('is-turn'); }
    var host = $('#cwBtOrder');
    if (!host || !battle) return;
    var evs = battle.sim.events || [];
    var up = [], more = 0;
    var last = activeUid || '';
    for (var i = battle.pos; i < evs.length; i++) {
      var e = evs[i];
      if (!(e.t === 'hit' || e.t === 'heal' || e.t === 'cast' || e.t === 'buff')) continue;
      if (!e.su || e.su === last) continue;
      var m = btMeta(e.su);
      if (!m) continue;
      last = e.su;
      if (up.length < 7) up.push({ m: m, skill: (e.t === 'cast' || !!e.skill) });
      else more++;
    }
    var rows = [];
    if (activeMeta && activeUid) {
      rows.push({ m: activeMeta, now: true, skill: !!isSkill });
      up.slice(0, 6).forEach(function (r) { rows.push({ m: r.m, now: false, skill: r.skill }); });
    } else if (up.length) {
      /* 라운드 전환 직후 — 다음에 행동할 유닛을 NOW 로 미리 강조 */
      rows.push({ m: up[0].m, now: true, skill: up[0].skill });
      up.slice(1, 7).forEach(function (r) { rows.push({ m: r.m, now: false, skill: r.skill }); });
    }
    var html = '<span class="cw-ob-tag">' + ico('next') + ' NOW</span><div class="cw-ob-col">';
    for (var ri = 0; ri < rows.length; ri++) {
      var r = rows[ri], mm = r.m;
      var side = mm.side === 'foe' ? 'foe' : 'ally';
      var nm = mm.name || '?';
      html += '<span class="cw-oc ' + side + (r.now ? ' now' : '') + (r.skill ? ' sk' : '') + '" data-uid="' + esc(mm.uid || '') + '" title="' + esc(nm) + (side === 'foe' ? ' (적)' : ' (아군)') + '">' +
        '<span class="cw-oc-art">' + btOrderArtHtml(mm) + '</span>' +
        (r.now ? '<i class="cw-oc-now">' + (r.skill ? '✦' : '▶') + ' NOW</i>' : '<i class="cw-oc-num">' + (ri + 1) + '</i>') +
      '</span>';
      if (r.now) html += '<span class="cw-ob-nowname ' + side + '">' + esc(nm) + '</span>';
    }
    if (more > 0) html += '<span class="cw-oc more" title="다음 턴 더 있음">+' + more + '</span>';
    html += '</div>';
    host.innerHTML = html;
  }
  /* ③ 참격 + 원형 충격파 링 */
  function btImpactFx(cardEl, crit, color) {
    if (!cardEl) return;
    var fx = document.createElement('span');
    fx.className = 'cw-bt-fx' + (crit ? ' crit' : '');
    if (color) fx.style.setProperty('--ec', color);
    fx.innerHTML = '<i class="ring"></i><i class="slash s1"></i><i class="slash s2"></i>' + (crit ? '<i class="slash s3"></i>' : '');
    cardEl.appendChild(fx);
    setTimeout(function () { if (fx.parentNode) fx.parentNode.removeChild(fx); }, 640);
  }
  /* ② 돌진 방향 — 공격 카드가 상대 진영 방향(위/아래 + 좌우 오프셋)으로 튀어나가게 (턴당 1회) */
  function btLungeVars(atkEl, dstEl) {
    if (!atkEl || !dstEl) return;
    var a = atkEl.getBoundingClientRect(), b = dstEl.getBoundingClientRect();
    var dx = (b.left + b.width / 2) - (a.left + a.width / 2);
    var dy = (b.top + b.height / 2) - (a.top + a.height / 2);
    var lx = Math.max(-30, Math.min(30, dx * 0.26));
    var ly = (dy < 0 ? -1 : 1) * Math.max(20, Math.min(54, Math.abs(dy) * 0.22));
    atkEl.style.setProperty('--lx', lx.toFixed(1) + 'px');
    atkEl.style.setProperty('--ly', ly.toFixed(1) + 'px');
    var dist = Math.max(1, Math.sqrt(dx * dx + dy * dy));
    dstEl.style.setProperty('--kx', (dx / dist * 7).toFixed(1) + 'px');
    dstEl.style.setProperty('--ky', (dy / dist * 7).toFixed(1) + 'px');
  }
  function stepBattle() {
    if (!battle || !battle.running) return;
    var evs = battle.sim.events;
    var tp = btTempo();
    var roundHit = false;
    while (battle.pos < evs.length) {
      var e = evs[battle.pos++];
      if (e.t === 'round') {
        applyEvent(e);
        if (!battle.fast) { roundHit = true; break; }
        continue;
      }
      if (e.t === 'hit' || e.t === 'heal' || e.t === 'cast' || e.t === 'buff') {
        var dur = e.t === 'cast' ? tp.skill : tp.total;
        applyEvent(e);
        if (battle.pos >= evs.length) {
          var bEnd = battle;
          btLater(bEnd, dur, function () { if (bEnd.running) endBattle(); });
          return;
        }
        T(stepBattle, dur);
        return;
      }
      applyEvent(e);          /* mana 이벤트 등은 즉시 반영 */
    }
    if (battle.pos >= evs.length) { endBattle(); return; }
    if (roundHit) { T(stepBattle, tp.round); return; }
    T(stepBattle, tp.total);
  }
  function applyEvent(e, silent) {
    if (e.t === 'round') {
      var turn = $('#cwTurn');
      if (turn) turn.textContent = e.n;
      if (!silent) { btSay('<b class="rd">라운드 ' + e.n + '</b> — 전투 계속'); btSetTurn(null, false, null); }
      return;
    }
    if (e.t === 'end') return;
    if (e.t === 'mana' && e.du) {
      var mb = $('[data-mana="' + e.du + '"]');
      if (mb) {
        mb.style.width = Math.round((e.mana || 0)) + '%';
        mb.parentNode.classList.toggle('full', (e.mana || 0) >= 100);
      }
      return;
    }
    /* HP 바·숫자·쓰러짐을 실제 값으로 반영 (타격 순간에 호출) */
    function syncHp() {
      if (!e.du || e.hp == null) return e.du ? btEl(e.du) : null;
      var isFoe = !!(battle.sim.foes.filter(function (f) { return f.uid === e.du; }).length);
      var hp = Math.max(0, e.hp);
      var mhp = Math.max(1, e.mhp || (isFoe ? battle.maxFoe[e.du] : battle.maxHp[e.du]));
      var pct = Math.round(hp / mhp * 100);
      if (isFoe) battle.foeHp[e.du] = hp; else battle.hp[e.du] = hp;
      var bar = $('[data-bar="' + e.du + '"]');
      if (bar) { bar.style.width = pct + '%'; bar.parentNode.className = 'cw-bt-bar' + hpBarCls(pct); }
      var num = $('[data-hpnum="' + e.du + '"]');
      if (num) num.textContent = fmt(hp);
      var cel = isFoe ? $('[data-foe="' + e.du + '"]') : $('[data-ally="' + e.du + '"]');
      if (e.dead && cel) cel.classList.add('is-dead');
      return cel;
    }
    if (silent) { syncHp(); return; }
    var src = btMeta(e.su), dst = btMeta(e.du);
    var tp = btTempo();
    var atkEl = e.su ? btEl(e.su) : null;
    var dstEl = e.du ? btEl(e.du) : null;
    if (e.t === 'cast') {
      /* ⑤ 스킬 발동 — 금빛 오오라 폭발 + 중계 바 금빛 플래시 + 스킬명 강조 */
      var cn = src ? src.name : '유닛';
      btSetTurn(src, true, e.su);
      if (atkEl) btPulse(atkEl, 'is-cast', 820);
      btSay('<b class="sk">✦ ' + esc(cn) + ' — 스킬 발동!</b>');
      btMid('is-skill', 880);
      var nm = document.createElement('span');
      nm.className = 'cw-float cast big';
      nm.textContent = '스킬!';
      if (atkEl) { atkEl.appendChild(nm); setTimeout(function () { if (nm.parentNode) nm.parentNode.removeChild(nm); }, 900); }
      cwSfx('augment');
      return;
    }
    if (e.t === 'hit') {
      var sn = src ? src.name : '유닛', dn = dst ? dst.name : '대상';
      btSetTurn(src, !!e.skill, e.su);
      if (atkEl) btPrep(atkEl, tp.prep);
      btSay('⚔️ <b>' + esc(sn) + '</b> → ' + esc(dn) + (e.skill ? ' <em>스킬 공격!</em>' : ' 공격'));
      var bHit = battle;
      /* ② 실제 돌진 + 탄환/참격 궤적 (180~420ms) */
      btLater(bHit, tp.prep, function () {
        if (atkEl) {
          btLungeVars(atkEl, dstEl);
          btPulse(atkEl, e.s === 'ally' ? 'is-lunge-up' : 'is-lunge-down', 460);
        }
        btShot(atkEl, dstEl, (dst && dst.color) || null, e.crit ? 'crit' : '');
        btShot(atkEl, dstEl, (dst && dst.color) || null, 'arc');
      });
      /* ③ 타격 순간 임팩트 (320~650ms) */
      btLater(bHit, tp.impact, function () {
        var tel = syncHp();
        if (tel) {
          btPulse(tel, 'is-hit', 480);
          btImpactFx(tel, e.crit, (dst && dst.color) || null);
          btFloat(tel, '-' + fmt(e.dmg), (e.crit ? 'crit' : '') + (e.s === 'foe' ? ' hurt' : ''));
        }
        btSay('⚔️ <b>' + esc(sn) + '</b> → ' + esc(dn) + '에게 <b class="dmg">' + fmt(e.dmg) + '</b> 피해' +
          (e.crit ? ' <em>치명타!</em>' : '') + (e.dead ? ' <em class="ko">쓰러짐</em>' : ''));
        sfx(e.s === 'ally' ? 'attack' : 'damage');
      });
      return;
    }
    if (e.t === 'heal') {
      var hn = src ? src.name : '아군', hd = dst ? dst.name : '아군';
      btSetTurn(src, false, e.su);
      if (atkEl) btPrep(atkEl, tp.prep);
      btSay('💚 <b>' + esc(hn) + '</b> → ' + esc(hd) + ' 회복 준비');
      var bHeal = battle;
      btLater(bHeal, tp.impact, function () {
        var hel = syncHp();
        if (hel) { btPulse(hel, 'is-heal', 480); btFloat(hel, '+' + fmt(e.dmg), 'heal'); }
        btSay('💚 <b>' + esc(hd) + '</b> 회복 <b class="heal">+' + fmt(e.dmg) + '</b>');
        sfx('guard');
      });
      return;
    }
    if (e.t === 'buff') {
      var bn = src ? src.name : '아군';
      btSetTurn(src, false, e.su);
      if (atkEl) btPrep(atkEl, tp.prep);
      btSay('✨ <b>' + esc(bn) + '</b> 지원 준비');
      var bBuff = battle;
      btLater(bBuff, tp.impact, function () {
        if (dst && dst.uid !== (src && src.uid)) {
          var bel = btEl(dst.uid);
          if (bel) { btPulse(bel, 'is-buff', 480); btFloat(bel, '공격↑', 'buff'); }
        }
        btSay('✨ <b>' + esc(bn) + '</b> 지원 효과 — 아군 공격 강화!');
        sfx('guard');
      });
      return;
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
      if (e.t === 'hit' || e.t === 'heal') applyEvent(e, true);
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
        extraGot.push({ kind: 'item', ico: bc.ico, label: '기본 장비', value: bc.name, sub: '장비 1종 획득' });
      } else if (battle.diff >= 3) {
        var b = pick(BASICS, rngOf(run, 1500 + run.idx));
        run.basics[b.id] = (run.basics[b.id] || 0) + 1;
        extraGot.push({ kind: 'item', ico: b.ico, label: '기본 장비', value: b.name, sub: '장비 1종 획득' });
      } else if (battle.diff >= 1) {
        addXp(run, 3);
        extraGot.push({ kind: 'xp', ico: 'growth', label: '경험치', value: '+3', sub: '전투 경험치' });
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
    chips.push({ ico: 'credit', txt: '성운 크레딧 +' + fmt(credGain) + ' (클리어 시 지급)' });
    if (hpDelta > 0) chips.push({ ico: 'heart', txt: '파티 HP +' + hpDelta });
    if (hpDelta < 0) chips.push({ ico: 'skull', txt: '파티 HP ' + hpDelta });
    extraGot.forEach(function (x) { chips.push(x); });
    /* 🪙 v198 — 결과 화면용 보상 카드 타일 (종류별 컬러 강조 · 큰 수치) */
    var hpNow = Math.max(0, run.hp), hpMax = HP_MAX + (run.mods.hpMax || 0);
    var rewards = [];
    rewards.push({ kind: 'gold', ico: 'coin', label: '금화', value: '+' + fmt(goldGain), sub: win ? '전투 승리 보상' : '패배 위로 보상' });
    rewards.push({ kind: 'credit', ico: 'credit', label: '성운 크레딧', value: '+' + fmt(credGain), sub: '완전 클리어 시 지급' });
    if (hpDelta > 0) rewards.push({ kind: 'hp', ico: 'heart', label: '파티 HP', value: '+' + hpDelta, sub: '현재 HP ' + hpNow + ' / ' + hpMax });
    if (hpDelta < 0) rewards.push({ kind: 'dmg', ico: 'skull', label: '파티 HP', value: String(hpDelta), sub: '현재 HP ' + hpNow + ' / ' + hpMax });
    extraGot.forEach(function (x) { rewards.push(x); });
    addLog(run, (win ? '승리' : '패배') + ' — ' + run.dim + '-' + run.idx + ' · 금화 +' + goldGain + (win ? ' · 연승 ' + run.streak : ''));
    battle.result = { win: win, chips: chips, rewards: rewards, kind: kind, gold: goldGain };
    run.phase = 'result';
    saveRun();
    roomSyncSoon();
    renderBattleResult();
  }
  function renderBattleResult() {
    if (!battle || !overlay) return;
    var r = battle.result;
    if (!r) return;
    var sim = battle.sim;
    var rwList = (r.rewards && r.rewards.length) ? r.rewards : (r.chips || []).map(function (c) {
      var txt = String(c.txt || ''); var kind = /금화/.test(txt) ? 'gold' : /크레딧/.test(txt) ? 'credit' : /HP/.test(txt) ? (/\+/.test(txt) ? 'hp' : 'dmg') : /경험/.test(txt) ? 'xp' : 'item';
      var m = txt.match(/^([^+\-0-9]+?)\s*([+\-]?[0-9,.]+)?\s*(.*)$/);
      return { kind: kind, ico: c.ico, label: m ? m[1].trim() : '', value: m && m[2] ? m[2] : txt, sub: m && m[3] ? m[3].replace(/[()]/g, '').trim() : '' };
    });
    overlay.innerHTML =
      '<div class="cw-battle done' + (r.win ? ' win' : ' lose') + '">' +
        '<div class="cw-br-card ' + (r.win ? 'win' : 'lose') + '">' +
          '<p class="cw-br-kick">' + (r.kind === 'boss' ? 'BOSS' : 'BATTLE') + ' RESULT</p>' +
          '<h3>' + (r.win ? ico('trophy') + ' 승리!' : ico('skull') + ' 패배') + '</h3>' +
          '<p class="cw-br-sub">' + (r.win ? '턴 ' + sim.rounds + ' / ' + sim.limit + ' 안에 적을 모두 쓰러뜨렸습니다' : '턴 ' + sim.rounds + ' / ' + sim.limit + ' — 적이 남았습니다 (진도 ' + Math.round(sim.progress * 100) + '%)') + '</p>' +
          '<div class="cw-br-reward-cap"><i></i><span>획득 보상</span><i></i></div>' +
          '<div class="cw-br-rewards">' + rwList.map(function (w) {
            return '<div class="cw-rw ' + esc(w.kind || 'gold') + '" data-kind="' + esc(w.kind || 'gold') + '">' +
              '<span class="cw-rw-ic" aria-hidden="true">' + ico(w.ico) + '</span>' +
              '<span class="cw-rw-tx"><i>' + esc(w.label || '') + '</i><b>' + esc(w.value == null ? '' : w.value) + '</b>' +
                (w.sub ? '<em>' + esc(w.sub) + '</em>' : '') + '</span>' +
            '</div>';
          }).join('') + '</div>' +
          (run.hp <= 0
            ? '<p class="cw-br-warn">' + ico('warn') + ' 파티 HP가 0이 되었습니다 — 결산으로 이동합니다.</p>' +
              '<button type="button" class="cw-go" data-cw="toSettle">' + ico('chart') + ' 결산 보기</button>'
            : '<button type="button" class="cw-go" data-cw="battleNext">' + ico('next') + ' 계속</button>') +
        '</div>' +
      '</div>';
    sfx(r.win ? 'win' : 'lose');
  }
  /** ⚡ v194 — 전투를 마치면 EXP +2 (롤체 룰: EXP 바가 차면 자동 레벨업 · 상한 Lv.10) */
  function levelUpOnBattle() {
    if (!run) return;
    var before = run.level;
    /* 🌀 v203 초고속 성장 — 매 라운드 추가 EXP +2 (전투 라운드 +2 → +4) */
    var xpAdd = 2 + (hasVariant(run, 'fastxp') ? 2 : 0);
    if (before >= LEVEL_MAX) {
      addLog(run, '전투 보상 — EXP +' + xpAdd + ' (최고 레벨 Lv.' + LEVEL_MAX + ')');
      toast('⚡ 전투 보상 — EXP +' + xpAdd + ' · 최고 레벨 Lv.' + LEVEL_MAX, 'gold');
      return;
    }
    addXp(run, xpAdd);
    if (run.level > before) {
      addLog(run, '전투 보상 — EXP +' + xpAdd + ' · 레벨 업! Lv.' + before + ' → Lv.' + run.level + ' (출전 ' + deployLimit(run) + '명)');
      toast('⚡ 전투 보상 — EXP +' + xpAdd + ' · Lv.' + before + ' → Lv.' + run.level + ' (출전 ' + deployLimit(run) + '명)', 'gold');
      cwSfx('levelup');
    } else {
      var need = xpNeed(run.level);
      addLog(run, '전투 보상 — EXP +' + xpAdd + ' (' + run.xp + '/' + need + ')');
      toast('⚡ 전투 보상 — EXP +' + xpAdd + ' · ' + run.xp + '/' + need, 'gold');
      cwSfx('xp');
    }
  }
  function battleContinue() {
    if (!battle || !battle.result) return;
    var win = battle.result.win;
    var bGold = battle.result.gold || 0;
    battle = null;
    closeOverlay();
    if (run.hp <= 0) { doSettle(); return; }
    run.nodesCleared = (run.nodesCleared || 0) + 1;   // 전투 노드도 통과 노드에 포함 (총 20노드)
    try { if (global.NebulaBounty && !run.tutorial) global.NebulaBounty.bump('cwRound', 1); } catch (e) {}   // 🎯 v203 오늘의 현상금 — 화폐전쟁 라운드 통과
    levelUpOnBattle();                                 /* ⚡ v194 — 전투가 끝나면 EXP +2 (차면 자동 레벨업) */
    saveRun();
    roomSyncSoon();
    advanceNode();
    if (win && bGold > 0) coinFx(bGold, null);
  }

  /* ── 노드 종료 · 진행 ───────────────────────────────────────────────────── */
  function finishNode(chips) {
    run.nodesCleared = (run.nodesCleared || 0) + 1;
    try { if (global.NebulaBounty && !run.tutorial) global.NebulaBounty.bump('cwRound', 1); } catch (e) {}   // 🎯 v203 오늘의 현상금 — 화폐전쟁 라운드 통과
    var credGain = NODE_CREDITS;
    grantCredits(run, credGain);
    chips = (chips || []).slice();
    chips.push({ ico: 'credit', txt: '성운 크레딧 +' + fmt(credGain) + ' (클리어 시 지급)' });
    /* 🌀 v203 초고속 성장 — 라운드마다 추가 EXP +2 */
    var xpGainNow = (run.mods.xpBonus || 0) + (hasVariant(run, 'fastxp') ? 2 : 0);
    if (xpGainNow) addXp(run, xpGainNow);
    run.phase = 'map';
    saveRun();
    roomSyncSoon();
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
    run.freeRollUsed = 0;          // 🌀 v203 무한 리롤의 밤 — 라운드가 바뀔 때마다 무료 리롤 2회 초기화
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
    if (run && run.__settled) return;
    battle = null;
    clearTimers();
    var res = settle(run);
    if (!res) return;
    run.__settled = res;
    cwSfx(res.full ? 'tierup' : 'fail');
    var best = cwState();
    var t = tierState();
    var reason = res.full ? 'clear' : (res.hp <= 0 ? 'fail' : 'giveup');
    var g = GRADES[res.grade] || GRADES.C;
    var prevT = tierDef(res.prevTier), nextT = tierDef(res.nextTier);
    var title = res.full ? '완전 클리어!' : (reason === 'fail' ? '도전 실패 — 파티 HP 0' : '도전 포기');
    var headIco = res.full ? 'trophy' : (reason === 'fail' ? 'skull' : 'flag');
    /* 🏅 v194 — 결산 화면에도 현재 티어와 다음 티어까지 남은 티어 EXP 를 표시 */
    var curT = tierDef(res.nextTier);
    var expNeedNow = res.atMax ? 0 : (res.expNeed != null ? res.expNeed : tierNeed(res.nextTier));
    var expNow = res.atMax ? 0 : (res.nextExp || 0);
    var expPct = res.atMax ? 100 : Math.round(expNow / Math.max(1, expNeedNow) * 100);
    var expLine = '<p class="cw-tierexp"><span class="cw-tierexp-bar"><i style="width:' + expPct + '%"></i></span>' +
      ico('medal') + ' <b>' + esc(curT.name) + '</b> · <b class="cw-te-num">' + expNow + ' / ' + (res.atMax ? 'MAX' : expNeedNow) + ' EXP</b>' +
      (res.atMax ? ' <em>최고 티어</em>' : ' <em>다음 티어까지 ' + Math.max(0, expNeedNow - expNow) + ' EXP</em>') + '</p>';
    var tierHtml = '';
    if (res.variantTierLock) {
      /* 🌀 v203 변칙 룰 모드 — 티어 · 랭킹에 반영하지 않음 (보상 중심) */
      tierHtml = '<div class="cw-var-settle" style="--vc:' + (res.variantColor || '#b9a8ff') + '">' +
          '<span class="cw-var-settle-ic">' + ico('swirl') + '</span>' +
          '<div><b>변칙 룰 모드 — ' + esc(res.variantName) + '</b>' +
          '<span>티어 변동 없음 (+0) — 오리지널 티어 · 랭킹에 반영되지 않습니다. 변칙 룰 모드는 <b>은하옥 · 성운 크레딧 보상</b> 중심 모드예요.</span></div>' +
        '</div>' + expLine;
    } else if (res.full) {
      if (res.gain > 0) {
        tierHtml = '<div class="cw-tierup">' +
            '<div class="cw-tu-box prev" style="--tc:' + prevT.color + '"><span>이전 티어</span><i>' + ico(prevT.ico) + '</i><b>' + esc(prevT.name) + '</b></div>' +
            '<div class="cw-tu-arrow"><b>+' + res.gain + '</b><span>티어 상승</span></div>' +
            '<div class="cw-tu-box next" style="--tc:' + nextT.color + '"><span>새 티어</span><i>' + ico(nextT.ico) + '</i><b>' + esc(nextT.name) + '</b></div>' +
          '</div>' +
          '<p class="cw-tierup-txt">' + ico('medal') + ' ' + esc(prevT.name) + ' → <b>' + esc(nextT.name) + '</b> · 이번에 티어 <b>+' + res.gain + ' 상승!</b> · 티어 EXP <b>+' + res.expGain + '</b> (남은 HP ' + res.hp + ')</p>' + expLine;
      } else if (res.atMax) {
        tierHtml = '<p class="cw-tierno">' + ico('medal') + ' 이미 최고 티어 — <b>' + esc(nextT.name) + '</b> 유지 (티어 변동 없음 <b>+0</b>)</p>' + expLine;
      } else {
        tierHtml = '<p class="cw-tierno cw-tierprog">' + ico('medal') + ' 티어 <b>' + esc(prevT.name) + '</b> 유지 — 이번 판 티어 EXP <b>+' + res.expGain + '</b> (남은 HP ' + res.hp + ') · 승급까지 <b>' + Math.max(0, expNeedNow - expNow) + ' EXP</b></p>' + expLine;
      }
    } else {
      tierHtml = '<p class="cw-tierno">' + ico('medal') + ' 티어 +0 (변동 없음) — <b>' + esc(prevT.name) + '</b> 티어 유지 · ' +
        (reason === 'fail' ? 'HP 0 도전 실패' : '중도 포기') + ' 시에는 티어 EXP가 오르지 않습니다 (하락도 없음)</p>' + expLine;
    }
    var acts = '';
    if (mode === 'room') {
      acts = '<div class="cw-settle-acts">' +
          '<button type="button" class="cw-go" data-cw="settleLobby">' + ico('home') + ' 로비로</button>' +
        '</div>';
    } else {
      acts = '<div class="cw-settle-acts">' +
          '<button type="button" class="cw-go" data-cw="settleClose">' + ico('refresh') + ' 한 판 더</button>' +
          '<button type="button" class="cw-btn" data-cw="settleLobby">' + ico('home') + ' 전용 홈으로</button>' +
        '</div>';
    }
    openOverlay(
      '<div class="cw-ov-head"><h3>' + ico('chart') + ' 결산</h3></div>' +
      '<div class="cw-ov-body cw-settle-body">' +
        '<div class="cw-settle-hero ' + (res.full ? 'win' : (reason === 'fail' ? 'fail' : 'giveup')) + '">' + ico(headIco) + '<b>' + title + '</b>' +
          '<em>' + (res.dims >= 1 ? res.dims + '차원' : '1차원 도전') + ' · 노드 ' + res.cleared + ' / ' + totalNodes() + ' 통과 · 남은 파티 HP ' + res.hp + '</em></div>' +
        '<div class="cw-gradebox grade-' + res.grade + '" style="--gc:' + g.color + ';--gc2:' + g.color2 + '">' +
          '<span class="cw-grade-k">이번 판 게임 등급</span>' +
          '<b class="cw-grade-b">' + res.grade + '</b>' +
          '<em class="cw-grade-d">' + esc(res.variantTierLock ? String(g.desc).replace(/\s*\(\+[123]\s*티어 EXP\)/, ' (변칙 룰 — 티어 변동 없음)') : g.desc) + '</em>' +
        '</div>' +
        tierHtml +
        (res.full
          ? '<div class="cw-br-chips big">' +
              '<span>' + ico('jade') + ' 은하옥 +' + fmt(res.gems) + '</span>' +
              '<span>' + ico('credit') + ' 성운 크레딧 +' + fmt(res.credits) + '</span>' +
              (res.gain > 0 ? '<span>' + ico('medal') + ' 티어 승급 보너스 +' + fmt(res.bonusGems) + ' 은하옥 · +' + fmt(res.bonusCredits) + ' 크레딧</span>' : '') +
              (res.variantRewardMul > 1 ? '<span class="vbonus">' + ico('swirl') + ' 변칙 룰 +50% 보너스 +' + fmt(res.variantBonusGems) + ' 은하옥 · +' + fmt(res.variantBonusCredits) + ' 크레딧</span>' : '') +
            '</div>' +
            (res.variantTierLock
              ? '<p class="cw-settle-break">🌀 변칙 룰 모드[' + esc(res.variantName) + '] — 티어 보너스 없음 (티어 변동 없음) · 은하옥 = 기본 ' + fmt(res.baseGems) + ' + 등급 ' + res.grade + ' 보너스 ' + fmt(res.gradeGems) + ' · 성운 크레딧 = 기본 ' + fmt(res.baseCredits) + ' + 노드 적립 ' + fmt(res.nodeCredits) + ' + 등급 보너스 ' + fmt(res.gradeCredits) + (res.variantRewardMul > 1 ? ' → 클리어 보상 +50% 적용' : '') + '</p>'
              : '<p class="cw-settle-break">은하옥 = 기본 ' + fmt(res.baseGems) + ' + 등급 ' + res.grade + ' 보너스 ' + fmt(res.gradeGems) + ' + 티어 보너스 ' + fmt(res.bonusGems) + ' · 성운 크레딧 = 기본 ' + fmt(res.baseCredits) + ' + 노드 적립 ' + fmt(res.nodeCredits) + ' + 등급 보너스 ' + fmt(res.gradeCredits) + ' + 티어 보너스 ' + fmt(res.bonusCredits) + '</p>')
          : '<div class="cw-noreward">' + ico('ban') + '<div><b>보상 없음</b><span>은하옥 <b>+0</b> · 성운 크레딧 <b>+0</b> · 티어 <b>+0</b> (변동 없음)</span>' +
              '<i>' + (reason === 'fail' ? 'HP 0 도전 실패' : '중간 포기') + ' — 게임을 완전 클리어(3-7 보스 격파 · 남은 HP 1 이상)했을 때만 보상을 받습니다.' +
              (res.forfeitedCredits > 0 ? ' (보류 중이던 성운 크레딧 ' + fmt(res.forfeitedCredits) + '도 지급되지 않아요)' : '') + '</i></div></div>'
        ) +
        '<p class="cw-ov-note">🏅 내 티어 — <b>' + esc(tierDef(t.index).name) + '</b> (' + (t.index + 1) + ' / ' + TIERS.length + ' 단계) · 최고 라운드 ' + esc(t.bestStage || '-') + ' · 최고 남은 HP ' + t.bestHp + ' · 완전 클리어 ' + t.wins + '회</p>' +
        (mode === 'room' ? roomResultHtml() : '') +
        '<p class="cw-ov-note">' + ico('bulb') + ' 보상은 계정에 바로 저장됐어요. 성운 크레딧은 물약·번개 충전·칭호/테두리에 쓸 수 있습니다.</p>' +
        acts +
      '</div>', 'settle');
    try { BR().renderHome(); } catch (e) {}
    if (mode === 'room') {
      roomReportFinished(res);
      refreshRoomResult();
    }
  }
  function settleClose() {
    var keepVariant = (run && run.variant) ? run.variant : '';   // 🌀 v203 변칙 룰 판이면 같은 룰로 한 판 더
    closeOverlay();
    mode = 'solo';
    screen = 'game';
    run = newRun({ tutorial: false, variant: keepVariant || undefined });
    saveRun(true);
    render();
    if (root) root.scrollTop = 0;
  }
  /** 결산 → 전용 홈으로 */
  function settleToLobby() {
    closeOverlay();
    if (mode === 'room') leaveRoom(false);
    mode = 'solo';
    run = null;
    reloadRun();
    screen = 'lobby';
    render();
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  🎓 튜토리얼
   * ==================================================================== */
  var TUT_STEPS = [
    { pos: 'top', key: 'buy', title: '① 상점 열기 → 유닛 3장 구매', focus: '[data-cw="shopOpen"]',
      text: '아래 <b>🛒 상점</b> 버튼을 누르면 카드 5장이 큰 팝업으로 열립니다. 카드를 누르면 골드를 내고 바로 고용돼요. 오늘은 <b>같은 카드가 3장</b> 있으니 3장 모두 사서 ★2로 합쳐 봅시다! 사고 싶은 카드가 있는데 골드가 모자라면 팝업의 <b>' + ico('lock') + ' 잠금</b>으로 상점을 다음 라운드까지 유지할 수 있어요.' },
    { pos: 'top', key: 'merge', title: '② 3장 합체 → ★2 승급 · 판매', focus: '.cw-bench',
      text: '같은 카드 3장이 모이면 <b>자동으로 ★2</b>로 합체됩니다. 능력치가 크게 오르고, ★2 3장을 모으면 ★3까지 올라가요. 안 쓰는 유닛은 상점의 <b>판매</b> 버튼을 켜고 눌러 골드로 되돌릴 수 있습니다.' },
    { pos: 'top', key: 'place', title: '③ 전술 보드에 배치 + 유대', focus: '.cw-board',
      text: '전장은 <b>3줄 × 6칸 하나의 보드</b>입니다 — <b>1열·2열·3열</b> 어디에나 자유롭게 놓을 수 있어요. 유닛을 누르고 칸을 누르면 이동! <b>1열</b>에 단단한 유닛을 세우면 적의 공격을 먼저 받아 주고, <b>2·3열</b>의 딜러·서포터가 안전하게 스킬을 씁니다. 같은 <b>성흔</b>이나 <b>속성</b> 2명을 올리면 왼쪽에 <b>유대</b>가 켜집니다.' },
    { pos: 'top', key: 'econ', title: '④ 이자 · 연승/연패 · 레벨업', focus: '[data-cw="xp"]',
      text: '골드를 <b>10개</b> 남길 때마다 매 라운드 <b>이자 +1</b>(최대 +5)을 받습니다. 이기거나 계속 지면 <b>연승/연패 보너스</b>도 붙어요. 아래 <b>경험치 +4</b> 버튼을 눌러 <b>레벨</b>을 올려 보세요 — 최대 출전 인원은 <b>레벨 + 2명</b>입니다 (Lv.1 3명 → Lv.10 12명).' },
    { pos: 'bc', key: 'strat', title: '⑤ 유대 & 공략 가이드', focus: '[data-cw="guide"]',
      text: '상단 <b>시너지·공략</b>을 열어 추천 공략에 <b>[공략 적용]</b>을 눌러 보세요. 그러면 상점의 필요한 카드가 <b>추천</b>으로 반짝이고, 무엇을 사고 어떤 유물을 만들지 위쪽 체크리스트에 표시됩니다. 궁금하면 <b>' + ico('bulb') + ' 하는 법</b>을 언제든 열 수 있어요.' },
    { pos: 'bc', key: 'gear', title: '⑥ 장비 조합 · 장착', focus: '[data-cw="gear"]',
      text: '<b>장비</b> 창에서 <b>기본 장비 2개</b>를 합쳐 고급 유물을 만들고, [장착]을 누른 뒤 캐릭터를 선택하세요. 유닛당 2개까지 장착되고, 공략에 맞는 조합에는 <b>추천</b> 배지가 붙습니다.' },
    { pos: 'top', key: 'battle', title: '⑦ 증강체 · 전투 시작', focus: '[data-cw="node"]',
      text: '준비 끝! <b>2-1 · 3-1</b>에서는 <b>증강체</b>(실버·골드·프리즘) 3장 중 하나를 골라 판의 규칙을 바꿉니다. 이제 아래 <b>전투 시작</b>을 눌러 첫 크립 라운드에 도전하세요. 전투 중에는 <b>마나가 100</b>이 되면 스킬이 자동으로 터집니다.' }
  ];
  var tutStepAt = Date.now();
  function tutStepDef() {
    if (!run || !run.tutorial) return null;
    return TUT_STEPS[clamp(run.tutStep, 1, TUT_STEPS.length) - 1] || null;
  }
  function renderTutorial() {
    /* 🎁 처음 캐릭터 얻기 팝업·비행 연출 중에는 튜토리얼을 겹쳐 띄우지 않습니다 */
    if (grantBusy || (run && run.grantUnits && run.grantUnits.length)) return;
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
    tutEl.className = 'cw-tut pos-' + (step.pos || 'bc') + ' cw-tut-' + step.key;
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
    /* 🚪 이전 단계에서 열어 둔 팝업(상점·공략·장비)이 보드·대기석을 가리지 않게 정리 */
    closeOverlay();
    if (TUT_STEPS[run.tutStep - 1].key === 'gear') ensureTutGear();
    if (TUT_STEPS[run.tutStep - 1].key === 'place') ensureTutPair();
    saveRun();
    renderTutorial();
    var bar = $('.cw-stratbar');
    if (bar) bar.outerHTML = stratBarHtml();
    bindActions();
  }
  /** ③ 배치 단계 — 합체로 유닛이 하나만 남아도 막히지 않게 같은 속성 유닛을 한 명 보충 */
  function ensureTutPair() {
    if (!run || !run.units.length) return;
    var byEl = {};
    run.units.forEach(function (u) {
      var c = CARD(u.cardId);
      if (c) { var k = elementOf(c).key; byEl[k] = (byEl[k] || 0) + 1; }
    });
    var hasPair = Object.keys(byEl).some(function (k) { return byEl[k] >= 2; });
    if (hasPair) return;
    var base = CARD(run.units[0].cardId);
    if (!base) return;
    var el = elementOf(base).key;
    var cand = allCards().filter(function (c) { return elementOf(c).key === el; });
    var pc = cand.length ? cand[0] : base;
    addUnit(run, pc.id, 'bench', { free: true, silent: true });
    addLog(run, '튜토리얼 — 같은 속성 유닛을 한 명 더 받았어요');
    toast('같은 속성 유닛을 한 명 더 받았어요 — 둘 다 올리면 유대가 켜집니다', 'gold');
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
      mode = 'solo';
      screen = 'game';
      run = newRun({ tutorial: true });
      tutStepAt = Date.now();
      saveRun(true);
      render();
      toast('🎓 튜토리얼 1단계부터 다시 시작합니다', 'gold');
      if (run.tutorial && run.tutStep) T(function () { if (run && run.tutorial) renderTutorial(); }, 320);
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
   *  🏠 v190 전용 풀스크린 홈 (시작 확인 · 보상 안내 · HP 티어표)
   *  👥 친구와 같이하기 (/gacha/cwRooms/{code})
   * ==================================================================== */
  var ROOM_POLL_MS = 1500;
  var ROOM_MAX = 4;
  var ROOM_TTL_MS = 2 * 60 * 60 * 1000;
  var ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  var room = null;              // 서버에서 받은 방 데이터
  var roomCode = null;
  var roomPollTimer = null;
  var roomPollBusy = false;
  var roomPollFail = 0, roomPollNextAt = 0;   // ⚡ v208 — 실패 백오프(+지터) · 숨긴 탭 일시정지
  var tutSyncT = 0;                /* 튜토리얼 진행 동기화 타이머 (teardown 에서 정리) */
  var roomSyncT = null;
  var roomNear = null;          // 🔓 v204 열린 친구 방 [{ code, hostNick, count, status, variant, createdAt }]
  var roomNearMsg = '';
  var roomCreatePublic = true;
  var roomCreateVariant = false;     // 🌀 v203 — 친구 방 생성 시 모드 (false=오리지널 · true=변칙 룰)
  var roomRankSeen = false;
  var specState = null;         // 👁️ v204 관전 상태 { code, timer, busy, el, room }

  function meInfo() {
    var b = BR();
    var me = b && b.me ? b.me() : null;
    if (!me) return null;
    return { id: me.id, nick: (b.nick && b.nick()) || me.nick || me.id };
  }
  function enc(s) { return encodeURIComponent(String(s)); }
  function fb() { return global.GachaFB || null; }

  /* ── 등급 · 티어 배지 ─────────────────────────────────────────────────── */
  function tierBadgeHtml(idx, cls) {
    var t = tierDef(idx);
    return '<span class="cw-tierbadge' + (cls ? ' ' + cls : '') + '" style="--tc:' + t.color + ';--tg:' + t.glow + '">' +
      '<i>' + ico(t.ico) + '</i><b>' + esc(t.name) + '</b></span>';
  }
  function gradeBadgeHtml(grade, cls) {
    var g = GRADES[grade] || GRADES.C;
    return '<span class="cw-gradebadge' + (cls ? ' ' + cls : '') + '" style="--gc:' + g.color + ';--gc2:' + g.color2 + '">' + esc(grade) + '</span>';
  }

  /* ── 보상 안내 — settle() 공식과 같은 상수로 계산해 정확히 일치 ────────── */
  function battleKind(k) { return k === 'creep' || k === 'combat' || k === 'pvp' || k === 'encounter' || k === 'boss'; }
  function rewardsGuideHtml() {
    var exCleared = totalNodes(), exDims = 3;
    var exNodeCredits = 0;
    for (var d = 1; d <= 3; d++) {
      dimPlan(d).nodes.forEach(function (k) { exNodeCredits += battleKind(k) ? (NODE_CREDITS + d * 15) : NODE_CREDITS; });
    }
    var g3 = GRADE_BONUS.SSS;
    var exBaseGems = 30 + exCleared * 4 + exDims * 50;
    var exBaseCredits = 250 + exCleared * 30 + exDims * 250;
    return '<p class="cwh-warn">' + ico('warn') + ' <b>중간 포기 · HP 0 도전 실패는 보상이 없습니다</b> — 은하옥 0 · 성운 크레딧 0 · 티어 +0.<br>보상은 <b>최종 클리어(3-7 보스 격파 · 남은 HP 1 이상)</b>했을 때만 지급됩니다!</p>' +
      '<ul class="cwh-rw-list">' +
        '<li><i>' + ico('jade') + '</i><div><b>최종 클리어 — 은하옥</b><span><b>30</b> + 통과 노드 × <b>4</b> + 클리어 차원 × <b>50</b> + 등급 보너스 <b>SSS +' + GRADE_BONUS.SSS.gems + ' · SS +' + GRADE_BONUS.SS.gems + ' · S +' + GRADE_BONUS.S.gems + '</b></span></div></li>' +
        '<li><i>' + ico('credit') + '</i><div><b>최종 클리어 — 성운 크레딧</b><span><b>250</b> + 통과 노드 × <b>30</b> + 클리어 차원 × <b>250</b> + 노드 적립 + 등급 보너스 <b>SSS +' + GRADE_BONUS.SSS.credits + ' · SS +' + GRADE_BONUS.SS.credits + ' · S +' + GRADE_BONUS.S.credits + '</b></span></div></li>' +
        '<li><i>' + ico('credit') + '</i><div><b>노드 적립 (클리어 시 지급)</b><span>노드 통과마다 성운 크레딧 <b>+' + NODE_CREDITS + '</b> · 전투 라운드는 차원 보너스 <b>+15/차원</b> (1차원 ' + (NODE_CREDITS + 15) + ' · 2차원 ' + (NODE_CREDITS + 30) + ' · 3차원 ' + (NODE_CREDITS + 45) + ')</span></div></li>' +
        '<li><i>' + ico('medal') + '</i><div><b>티어 승급 보너스</b><span>최종 승리 시 티어 EXP <b>+1 ~ +3</b> (HP에 따라) → EXP가 차면 승급, 오른 티어 1개당 은하옥 <b>+' + TIER_BONUS_GEMS + '</b> · 성운 크레딧 <b>+' + TIER_BONUS_CREDITS + '</b></span></div></li>' +
      '</ul>' +
      '<p class="cwh-rw-ex"><b>완전 클리어 예시</b> (20라운드 · 3차원 · 등급 SSS · 티어 +3) — 은하옥 <b>' + fmt(exBaseGems + g3.gems + 3 * TIER_BONUS_GEMS) + '</b> (기본 ' + fmt(exBaseGems) + ' + 등급 ' + fmt(g3.gems) + ' + 티어 ' + fmt(3 * TIER_BONUS_GEMS) + ') · 성운 크레딧 <b>' + fmt(exBaseCredits + exNodeCredits + g3.credits + 3 * TIER_BONUS_CREDITS) + '</b> (기본 ' + fmt(exBaseCredits) + ' + 노드 ' + fmt(exNodeCredits) + ' + 등급 ' + fmt(g3.credits) + ' + 티어 ' + fmt(3 * TIER_BONUS_CREDITS) + ')</p>';
  }
  function tierTableHtml() {
    var t = tierState();
    var rows = TIERS.map(function (x, i) {
      return '<li class="' + (i === t.index ? 'is-cur' : (i < t.index ? 'is-done' : '')) + '" style="--tc:' + x.color + ';--tg:' + x.glow + '">' +
        '<i>' + ico(x.ico) + '</i><b>' + esc(x.name) + '</b>' + (i === t.index ? '<em>현재</em>' : (i < t.index ? '<em class="ok">완료</em>' : '<em class="dim">' + (i + 1) + '단계</em>')) + '</li>';
    }).join('');
    var needRows = TIERS.slice(0, -1).map(function (x, i) {
      return '<li' + (i === t.index ? ' class="is-cur"' : '') + ' style="--tc:' + x.color + '">' +
        '<b>' + esc(x.name) + '</b><span>→ ' + esc(TIERS[i + 1].name) + '</span><em>' + TIER_EXP_NEED[i] + ' EXP</em></li>';
    }).join('');
    return '<ul class="cwh-tierlist">' + rows + '</ul>' +
      '<h4 class="cwh-rules-h">' + ico('heart') + ' 티어 EXP 획득 — 최종 승리(3-7 보스 격파) 시 남은 파티 HP</h4>' +
      '<ul class="cwh-rules">' +
        '<li class="r3"><b>HP 80 이상</b><span>티어 EXP <strong>+3</strong></span><em>게임 등급 SSS</em></li>' +
        '<li class="r2"><b>HP 40 ~ 79</b><span>티어 EXP <strong>+2</strong></span><em>게임 등급 SS</em></li>' +
        '<li class="r1"><b>HP 1 ~ 39</b><span>티어 EXP <strong>+1</strong></span><em>게임 등급 S</em></li>' +
        '<li class="r0"><b>HP 0 (도전 실패 / 포기)</b><span>티어 EXP <strong>+0</strong> (변동 없음 · 보상 없음)</span><em>게임 등급 A · B · C</em></li>' +
      '</ul>' +
      '<h4 class="cwh-rules-h">' + ico('medal') + ' 티어별 승급 필요 EXP — 티어가 오를수록 점점 많아집니다</h4>' +
      '<ul class="cwh-tierneed">' + needRows + '</ul>' +
      '<p class="cwh-note">' + ico('bulb') + '<span>최종 승리(완전 클리어 · 남은 HP 1 이상)에서만 티어 EXP를 얻고 보상을 받습니다. <b>HP 0 도전 실패 · 중도 포기</b>는 티어 EXP <b>+0</b> (하락 없음 · 보상 없음). 남은 HP는 최종 보스 격파 직후(보스 격파 회복 +14 포함) 기준입니다.</span></p>';
  }

  /* ── 전용 풀스크린 홈 ─────────────────────────────────────────────────── */
  function lobbySavedRun() {
    return (run && !run.__settled && mode === 'solo') ? run : null;
  }
  function lobbyHtml() {
    var t = tierState();
    var cur = tierDef(t.index);
    var next = tierDef(Math.min(t.index + 1, TIERS.length - 1));
    var atTierMax = t.index >= TIERS.length - 1;
    var tierExpNow = atTierMax ? 0 : (t.exp || 0);
    var tierNeedNow = atTierMax ? 0 : tierNeed(t.index);
    var tierExpPct = atTierMax ? 100 : Math.round(tierExpNow / Math.max(1, tierNeedNow) * 100);
    var saved = lobbySavedRun();
    var seenTut = !!cwState().seenTut;
    var pips = TIERS.map(function (x, i) {
      return '<i class="' + (i < t.index ? 'done' : (i === t.index ? 'cur' : '')) + '" style="--tc:' + x.color + '" title="' + esc(x.name) + '"></i>';
    }).join('');
    /* 🌀 v203 — [오리지널 모드] 와 [변칙 룰 모드] 를 명확히 분리 */
    var savedV = saved ? variantOf(saved) : null;
    var todayV = dailyVariant();
    var todayKey = kstDayKey();
    var savedTxt = saved ? (saved.dim + '차원 ' + saved.dim + '-' + saved.idx + ' · ' + (saved.nodesCleared || 0) + '노드 통과 · HP ' + Math.max(0, Math.round(saved.hp))) : '';
    var origActs;
    if (saved && !savedV) {
      origActs = '<button type="button" class="cwh-btn primary" data-cw="lobbyContinue">' + ico('next') + '<span><b>이어하기</b><em>' + savedTxt + '</em></span></button>' +
        '<button type="button" class="cwh-btn" data-cw="lobbyNew">' + ico('refresh') + '<span><b>새로 시작</b><em>저장된 판을 버리고 1-1부터</em></span></button>';
    } else if (saved && savedV) {
      origActs = '<button type="button" class="cwh-btn primary" data-cw="lobbyNew">' + ico('gamepad') + '<span><b>오리지널 모드 시작</b><em>저장된 변칙 룰 판을 버리고 1-1부터 · 티어 · 랭킹 반영</em></span></button>';
    } else {
      origActs = '<button type="button" class="cwh-btn primary" data-cw="lobbyStart">' + ico('gamepad') + '<span><b>오리지널 모드 시작</b><em>' + (seenTut ? '3차원 · ' + totalNodes() + '라운드 도전 · 티어 · 랭킹 반영' : '처음 입장 — 7단계 튜토리얼과 함께 시작') + '</em></span></button>';
    }
    var varActs;
    if (saved && savedV && savedV.id === todayV.id && saved.variantDay === todayKey) {
      varActs = '<button type="button" class="cwh-btn primary var" data-cw="lobbyVariantContinue">' + ico('next') + '<span><b>변칙 룰 이어하기</b><em>' + savedTxt + '</em></span></button>' +
        '<button type="button" class="cwh-btn" data-cw="lobbyVariantNew">' + ico('refresh') + '<span><b>새로 시작</b><em>저장된 변칙 판을 버리고 1-1부터</em></span></button>';
    } else if (saved && savedV) {
      varActs = '<button type="button" class="cwh-btn primary var" data-cw="lobbyVariantNew">' + ico('gamepad') + '<span><b>🌀 변칙 룰 모드 시작</b><em>저장된 변칙 판(' + esc(savedV.name) + ')을 버리고 오늘의 룰로 시작</em></span></button>';
    } else {
      varActs = '<button type="button" class="cwh-btn primary var" data-cw="lobbyVariantOpen">' + ico('gamepad') + '<span><b>🌀 변칙 룰 모드 시작</b><em>' + (saved ? '저장된 판 확인 후 시작 · 오늘의 룰 1종 적용' : '오늘의 변칙 룰 1종 · 티어 변동 없음 · 보상 중심') + '</em></span></button>';
    }
    return '<header class="cwh-top">' +
        '<div class="cwh-title"><span class="cwh-logo">' + ico('coin') + '</span><div><b>성운 화폐전쟁</b><i>3차원 · ' + totalNodes() + '라운드 오토배틀</i></div></div>' +
        '<button type="button" class="cw-tierbadge big" data-cw="tierJump" title="티어표로 이동" style="--tc:' + cur.color + ';--tg:' + cur.glow + '"><i>' + ico(cur.ico) + '</i><b>내 티어 · ' + esc(cur.name) + '</b><em>' + (t.index + 1) + ' / ' + TIERS.length + '</em>' + (atTierMax ? '' : '<span class="cw-tierbadge-exp">' + tierExpNow + ' / ' + tierNeedNow + ' EXP</span>') + '</button>' +
        '<button type="button" class="cw-btn exit" data-cw="lobbyClose">' + ico('home') + ' 나가기</button>' +
      '</header>' +
      '<div class="cwh-scroll">' +
        '<section class="cwh-hero">' +
          '<h2 class="cwh-q">성운 화폐전쟁 — 모드를 선택하세요</h2>' +
          '<p class="cwh-sub">파티 HP 100으로 3차원을 돌파하는 오토배틀. <b>[오리지널 모드]</b>는 기존 룰·티어를 100% 그대로, <b>[🌀 변칙 룰 모드]</b>는 매일 바뀌는 변칙 룰 1종으로 즐기는 <b>보상 중심</b> 모드입니다.</p>' +
          '<div class="cwh-modes" role="group" aria-label="화폐전쟁 모드 선택">' +
            '<article class="cwh-mode orig" data-mode="orig">' +
              '<header class="cwh-mode-head"><span class="cwh-mode-ico">' + ico('shield') + '</span>' +
                '<div><em>ORIGINAL</em><b>[오리지널 모드]</b></div>' +
                '<span class="cwh-mode-tag">티어 · 랭킹 반영</span></header>' +
              '<p class="cwh-mode-desc">기존 화폐전쟁 룰 <b>100% 그대로</b> — 3차원 ' + totalNodes() + '라운드 · 최종 승리 시 남은 HP에 따라 <b>티어 EXP +1 ~ +3</b> · 오리지널 티어 승급.</p>' +
              '<ul class="cwh-mode-feats"><li>기존 상점 · 이자 · 유대 · 증강체 그대로</li><li>' + ico('medal') + ' HP 티어 (+1 ~ +3) · 리더보드 티어 순위 반영</li><li>' + ico('users') + ' 친구 방도 오리지널 모드로 경쟁</li></ul>' +
              '<div class="cwh-mode-acts">' + origActs + '</div>' +
            '</article>' +
            '<article class="cwh-mode variant" data-mode="variant" style="--vc:' + todayV.color + '">' +
              '<header class="cwh-mode-head"><span class="cwh-mode-ico">' + ico('swirl') + '</span>' +
                '<div><em>DAILY VARIANT</em><b>[🌀 변칙 룰 모드]</b></div>' +
                '<span class="cwh-mode-tag no-tier">티어 변동 없음 · 보상 중심</span></header>' +
              '<p class="cwh-mode-desc">매일(KST) 바뀌는 <b>변칙 룰 1종</b>이 적용되는 특별 모드. 오리지널 티어 인플레이션을 막기 위해 <b>티어 · 랭킹에 반영되지 않고</b> 은하옥 · 성운 크레딧 보상 중심으로 운영됩니다.</p>' +
              variantRuleCardHtml(todayV, false) +
              '<div class="cwh-mode-acts">' + varActs + '</div>' +
            '</article>' +
          '</div>' +
          '<div class="cwh-acts">' +
            '<button type="button" class="cwh-btn friend" data-cw="roomOpen">' + ico('users') + '<span><b>친구 방</b><em>방 만들기 · 어디서든 열린 방 · 코드 입장 · 공유 기물 풀 · 오리지널 / 변칙 룰 선택</em></span></button>' +
          '</div>' +
          '<div class="cwh-mini">' +
            '<button type="button" class="cw-btn" data-cw="lobbyTut">' + ico('graduation') + ' 튜토리얼 다시하기</button>' +
            '<button type="button" class="cw-btn" data-cw="lobbyHowto">' + ico('bulb') + ' 하는 법</button>' +
          '</div>' +
        '</section>' +
        '<div class="cwh-grid">' +
          '<div class="cwh-col">' +
            '<section class="cwh-card cwh-tiercard" style="--tc:' + cur.color + ';--tg:' + cur.glow + '">' +
              '<h3>' + ico('medal') + ' 내 화폐전쟁 티어</h3>' +
              '<div class="cwh-tier-hero"><span class="cwh-tier-ico">' + ico(cur.ico) + '</span><div><em>현재 티어</em><b>' + esc(cur.name) + '</b><i>' + (t.index + 1) + ' / ' + TIERS.length + ' 단계</i></div></div>' +
              '<div class="cwh-pips">' + pips + '</div>' +
              '<div class="cwh-tierexp">' +
                '<div class="cwh-tierexp-top"><b class="cwh-tierexp-cur">' + esc(cur.name) + ' · ' + tierExpNow + ' / ' + (atTierMax ? 'MAX' : tierNeedNow) + ' EXP</b>' +
                  '<em>' + (atTierMax ? '최고 티어' : '다음 티어 ' + esc(next.name) + ' 까지 ' + Math.max(0, tierNeedNow - tierExpNow) + ' EXP') + '</em></div>' +
                '<span class="cwh-tierexp-bar"><i style="width:' + tierExpPct + '%"></i></span>' +
              '</div>' +
              '<p class="cwh-tier-next">' + (atTierMax
                  ? '최고 티어 <b>챌린저</b> — 최종 승리 시 티어 승급 보너스(은하옥 +' + (3 * TIER_BONUS_GEMS) + ' · 크레딧 +' + (3 * TIER_BONUS_CREDITS) + ')는 그대로 받습니다.'
                  : '최종 승리 시 남은 HP에 따라 티어 EXP <b>+1 ~ +3</b> (HP 80+ <b>+3</b> · 40+ <b>+2</b> · 1+ <b>+1</b>) — EXP가 차면 <b style="color:' + next.color + '">' + esc(next.name) + '</b> 로 승급!') + '</p>' +
              '<div class="cwh-record">' +
                '<span>최고 라운드 <b>' + esc(t.bestStage || '-') + '</b></span>' +
                '<span>최고 남은 HP <b>' + (t.wins ? t.bestHp : '-') + '</b></span>' +
                '<span>완전 클리어 <b>' + t.wins + '회</b></span>' +
              '</div>' +
            '</section>' +
            '<section class="cwh-card cwh-rewards">' +
              '<h3>' + ico('gift') + ' 클리어 보상 안내</h3>' +
              rewardsGuideHtml() +
            '</section>' +
          '</div>' +
          '<section class="cwh-card cwh-tiertable" id="cwTierTable">' +
            '<h3>' + ico('chart') + ' HP 기반 티어표 & 승급 조건</h3>' +
            tierTableHtml() +
          '</section>' +
        '</div>' +
      '</div>' +
      '<div class="cw-overlay" id="cwOverlay" hidden></div>';
  }
  function renderLobby() {
    if (!root) return;
    root.classList.add('cw-home');
    root.classList.remove('tut-on');
    root.innerHTML = lobbyHtml();
    overlay = $('#cwOverlay');
    tutEl = null;
    bindActions();
  }

  /* ── 친구 방 — 열린 방 목록 (v204: 거리 제한 · 위치 권한 없이 어디서든 입장) ── */
  function refreshOpenRooms() {
    var G = fb(); if (!G) return;
    roomNear = null; roomNearMsg = '열린 친구 방을 찾는 중…';
    if (screen === 'room') render();
    G.get('/cwRooms').then(function (all) {
      var me = meInfo();
      var out = [];
      var now = Date.now();
      Object.keys(all || {}).forEach(function (code) {
        var r = all[code];
        if (!r || typeof r !== 'object') return;
        if (r.status !== 'waiting' && r.status !== 'playing') return;
        if (r.isPublic === false) return;
        if (r.host === (me && me.id)) return;
        if (!r.host && !r.players) return;
        if (r.createdAt && now - r.createdAt > ROOM_TTL_MS) return;
        var cnt = r.players ? Object.keys(r.players).length : 0;
        var mx = Math.max(1, Math.floor(Number(r.maxPlayers) || ROOM_MAX));
        if (r.status === 'waiting' && cnt >= mx) return;
        if (r.status === 'playing' && cnt === 0) return;
        out.push({ code: code, hostNick: r.hostNick || '친구', count: cnt, status: r.status, variant: r.variant || '',
          tourn: r.roomType === 'tournament', max: mx, createdAt: r.createdAt || 0 });
      });
      out.sort(function (a, b) {
        if (a.status !== b.status) return a.status === 'waiting' ? -1 : 1;   // 입장 가능한 대기실 먼저
        return (b.createdAt || 0) - (a.createdAt || 0);
      });
      roomNear = out;
      roomNearMsg = out.length ? '' : '지금 열려 있는 친구 방이 없어요 — 방을 만들거나 방 코드로 입장해 보세요.';
      if (screen === 'room') render();
    }, function () {
      roomNear = []; roomNearMsg = '열린 친구 방 목록을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.';
      if (screen === 'room') render();
    });
  }

  /* ── 친구 방 — 만들기 · 참가 · 대기실 ────────────────────────────────── */
  function genRoomCode() {
    var c = '';
    for (var i = 0; i < 6; i++) c += ROOM_CODE_CHARS[Math.floor(Math.random() * ROOM_CODE_CHARS.length)];
    return c;
  }
  function normCode(v) { return String(v == null ? '' : v).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6); }
  function roomPlayerRec(me, isHost, ready) {
    return {
      uid: me.id, nick: me.nick, host: !!isHost, ready: !!ready, joinedAt: Date.now(),
      hp: HP_MAX, dim: 1, idx: 1, stage: '1-1', level: 1, streak: 0, nodesCleared: 0, holds: {},
      alive: true, finished: false, left: false, grade: '', tierGain: 0, updatedAt: Date.now()
    };
  }
  function roomPlayers() {
    if (!room || !room.players) return [];
    return Object.keys(room.players).map(function (k) {
      var p = room.players[k]; if (!p || typeof p !== 'object') return null;
      if (!p.uid) p.uid = k; if (!p.nick) p.nick = k;
      return p;
    }).filter(Boolean);
  }
  function gradeRank(g) { return (GRADES[g] || GRADES.C).rank; }
  function roomSortedPlayers() {
    var list = roomPlayers();
    list.sort(function (a, b) {
      var ga = a.finished ? gradeRank(a.grade) : 0, gb = b.finished ? gradeRank(b.grade) : 0;
      if (gb !== ga) return gb - ga;
      var fa = a.finished ? 1 : 0, fb2 = b.finished ? 1 : 0;
      if (fa !== fb2) return fb2 - fa;
      if ((b.nodesCleared || 0) !== (a.nodesCleared || 0)) return (b.nodesCleared || 0) - (a.nodesCleared || 0);
      if ((b.hp || 0) !== (a.hp || 0)) return (b.hp || 0) - (a.hp || 0);
      if ((b.host ? 1 : 0) !== (a.host ? 1 : 0)) return (b.host ? 1 : 0) - (a.host ? 1 : 0);
      return (a.joinedAt || 0) - (b.joinedAt || 0);
    });
    return list;
  }
  function createRoomNow() {
    var me = meInfo(), G = fb();
    if (!me || !G || roomCode) return;
    var attempt = 0;
    var tryOne = function () {
      var code = genRoomCode();
      G.get('/cwRooms/' + enc(code)).then(function (ex) {
        if (ex && (ex.host || ex.players)) { if (attempt++ < 5) tryOne(); else toast('방 코드를 만들지 못했어요 — 다시 시도해 주세요', 'warn'); return; }
        var isT = !!roomCreateTourn;                                          // 🏆 v206 토너먼트 서바이벌 방
        var rv = (!isT && roomCreateVariant) ? dailyVariant() : null;   // 🌀 v203 친구 방도 오리지널 / 변칙 룰 선택
        var payload = {
          code: code, host: me.id, hostNick: me.nick, createdAt: Date.now(), status: 'waiting',
          roomType: isT ? 'tournament' : 'normal',
          seed: Math.floor(Math.random() * 1e9), isPublic: !!roomCreatePublic, maxPlayers: isT ? ROOM_MAX_TOURN : ROOM_MAX,
          variant: rv ? rv.id : '', variantDay: rv ? kstDayKey() : '',
          players: {}
        };
        payload.players[me.id] = roomPlayerRec(me, true, true);
        return G.put('/cwRooms/' + enc(code), payload).then(function () {
          roomCode = code; room = payload; roomRankSeen = false;
          startRoomPoll(); syncRoomPlayer(true);
          bumpPresence();
          ui('gold'); toast('방을 만들었어요 — 코드 ' + code, 'gold');
          render();
        });
      }).catch(function () { toast('방을 만들지 못했어요 — 연결을 확인해 주세요', 'warn'); });
    };
    tryOne();
  }
  function createRoomFlow() {
    if (roomCode) return;
    createRoomNow();        // 🔓 v204 — 위치 권한 없이 바로 방 생성
  }
  function joinRoomByCode(raw) {
    var code = normCode(raw);
    var me = meInfo(), G = fb();
    if (!me || !G) return;
    if (code.length !== 6) { toast('6자리 방 코드를 입력해 주세요', 'warn'); ui('off'); return; }
    G.get('/cwRooms/' + enc(code)).then(function (r) {
      if (!r || (!r.host && !r.players)) { toast('그 코드의 방을 찾을 수 없어요', 'warn'); return; }
      if (r.players && r.players[me.id]) {
        roomCode = code; room = r; roomRankSeen = false; startRoomPoll(); syncRoomPlayer(true); render(); return;
      }
      if (r.status !== 'waiting') { toast('이미 시작했거나 끝난 방이에요 — 새 방을 만들어 주세요', 'warn'); return; }
      var cnt = r.players ? Object.keys(r.players).length : 0;
      var mxJoin = Math.max(1, Math.floor(Number(r.maxPlayers) || ROOM_MAX));
      if (cnt >= mxJoin) { toast('방이 가득 찼어요 (최대 ' + mxJoin + '명)', 'warn'); return; }
      var rec = roomPlayerRec(me, false, false);
      return G.patch('/cwRooms/' + enc(code) + '/players/' + enc(me.id), rec).then(function () {
        return G.get('/cwRooms/' + enc(code));
      }).then(function (r2) {
        roomCode = code; room = (r2 && r2.host) ? r2 : r;
        if (!room.players) room.players = {};
        if (!room.players[me.id]) room.players[me.id] = rec;
        roomRankSeen = false;
        startRoomPoll(); syncRoomPlayer(true);
        bumpPresence();
        ui('gold'); toast('방에 참가했어요 — 코드 ' + code, 'gold');
        render();
      });
    }).catch(function () { toast('방에 참가하지 못했어요 — 연결을 확인해 주세요', 'warn'); });
  }
  function toggleRoomReady() {
    var me = meInfo();
    if (!me || !roomCode || !room || !room.players || !room.players[me.id]) return;
    if (room.host === me.id) { toast('방장은 항상 준비 상태예요'); return; }
    var p = room.players[me.id];
    p.ready = !p.ready;
    var G = fb();
    if (G) G.patch('/cwRooms/' + enc(roomCode) + '/players/' + enc(me.id), { ready: p.ready, updatedAt: Date.now() }).catch(function () {});
    ui(p.ready ? 'on' : 'tab');
    render();
  }
  /** v199 — 방 코드 복사 (클립보드 API 실패 시 텍스트 선택 폴백) */
  function copyRoomCode() {
    var code = roomCode || '';
    if (!code) return;
    var done = function () { ui('on'); toast('방 코드를 복사했어요 — ' + code + ' · 친구에게 보내 주세요', 'gold'); };
    var fallback = function () {
      try {
        var ta = document.createElement('textarea');
        ta.value = code; ta.setAttribute('readonly', '');
        ta.style.position = 'fixed'; ta.style.left = '-9999px'; ta.style.top = '0';
        document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, code.length);
        var ok = false; try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
        document.body.removeChild(ta);
        if (ok) { done(); return; }
      } catch (e) {}
      toast('방 코드: ' + code + ' — 길게 눌러 복사해 주세요', 'gold');
    };
    try {
      if (global.navigator && navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(code).then(done, fallback);
        return;
      }
    } catch (e) {}
    fallback();
  }
  function hostStartRoom() {
    var me = meInfo();
    if (!me || !roomCode || !room) return;
    if (room.host !== me.id) { toast('방장만 시작할 수 있어요', 'warn'); return; }
    if (isTournRoom(room)) { hostStartTournament(); return; }   // 🏆 v206 토너먼트 서바이벌 시작
    var list = roomPlayers();
    var notReady = list.filter(function (p) { return p.uid !== room.host && !p.ready; });
    if (notReady.length) { toast((notReady[0].nick || '친구') + ' 님이 준비할 때까지 기다려 주세요', 'warn'); return; }
    if (!list.length) return;
    var seed = (room.seed != null ? room.seed : Math.floor(Math.random() * 1e9));
    room.seed = seed; room.status = 'playing'; room.startedAt = Date.now();
    var G = fb();
    if (G) G.patch('/cwRooms/' + enc(roomCode), { status: 'playing', startedAt: room.startedAt, seed: seed }).catch(function () {});
    bumpPresence();
    enterRoomGame(room);
  }
  function enterRoomGame(r) {
    if (!r || r.status !== 'playing') return;
    if (isTournRoom(r)) { trnEnterRoom(r); return; }   // 🏆 v206 토너먼트 서바이벌
    if (mode === 'room' && screen === 'game' && run && !run.__settled) return;
    stopRoomPoll();
    mode = 'room';
    room = r; screen = 'game';
    run = newRun({ seed: r.seed, tutorial: false, variant: r.variant || undefined });   // 🌀 v203 방의 모드(오리지널/변칙 룰) 그대로
    roomRankSeen = false;
    syncRoomPlayer(true);
    render();
    bumpPresence();
    var rv2 = variantOf(run);
    toast(rv2 ? ('🌀 친구 방 시작 — 변칙 룰 [' + rv2.name + '] · 티어 변동 없음 · 같은 판에서 실시간으로 겨룹니다') : '친구 방 시작! 같은 판에서 실시간으로 겨룹니다', 'gold');
    startRoomPoll();
  }
  function updateRoomLocalMy(payload) {
    var me = meInfo();
    if (!room || !room.players || !me) return;
    if (!room.players[me.id]) room.players[me.id] = {};
    Object.keys(payload).forEach(function (k) { room.players[me.id][k] = payload[k]; });
  }
  function roomSyncSoon() {
    if (mode !== 'room' || !roomCode) return;
    if (roomSyncT) return;
    roomSyncT = setTimeout(function () { roomSyncT = null; syncRoomPlayer(false); }, 220);
  }
  function cancelRoomSync() { if (roomSyncT) { clearTimeout(roomSyncT); roomSyncT = null; } }
  function syncRoomPlayer(force) {
    if (mode !== 'room' || !roomCode || !run) return;
    var me = meInfo(), G = fb(); if (!me || !G) return;
    var settled = run.__settled || null;
    var payload = {
      uid: me.id, nick: me.nick,
      hp: Math.max(0, Math.round(run.hp)),
      dim: run.dim, idx: run.idx, stage: stageLabel(run.dim, run.idx),
      level: run.level || 1, streak: run.streak || 0, nodesCleared: run.nodesCleared || 0,
      holds: ownHoldMap(run),
      alive: run.hp > 0 && !settled, finished: !!settled, left: false,
      grade: settled ? settled.grade : '', tierGain: settled ? settled.gain : 0, tierExpGain: settled ? (settled.expGain || 0) : 0,
      updatedAt: Date.now()
    };
    updateRoomLocalMy(payload);
    G.patch('/cwRooms/' + enc(roomCode) + '/players/' + enc(me.id), payload).catch(function () {});
    if (screen === 'game' && mode === 'room') updateRoomStrip();
  }
  function roomReportFinished(res) {
    if (mode !== 'room' || !roomCode || !run) return;
    var me = meInfo(), G = fb(); if (!me || !G) return;
    var payload = {
      uid: me.id, nick: me.nick, hp: Math.max(0, Math.round(res.hp)),
      dim: run.dim, idx: run.idx, stage: res.full ? '3-7' : stageLabel(run.dim, run.idx),
      level: run.level || 1, streak: run.streak || 0, nodesCleared: res.cleared,
      holds: {},
      alive: false, finished: true, left: false,
      grade: res.grade, tierGain: res.gain, tierExpGain: res.expGain || 0, tierIndex: tierState().index,
      finishedAt: Date.now(), updatedAt: Date.now()
    };
    updateRoomLocalMy(payload);
    G.patch('/cwRooms/' + enc(roomCode) + '/players/' + enc(me.id), payload).catch(function () {});
  }
  function stopRoomPoll() { if (roomPollTimer) { clearInterval(roomPollTimer); roomPollTimer = null; } roomPollBusy = false; }
  function startRoomPoll() {
    stopRoomPoll();
    if (!roomCode) return;
    roomPollTimer = setInterval(roomPollOnce, ROOM_POLL_MS);
  }
  function roomPollOnce() {
    if (!roomCode || roomPollBusy) return;
    if (document.hidden) return;                       // ⚡ v208 — 가려진 탭에서는 방 폴링 정지
    if (Date.now() < roomPollNextAt) return;
    var G = fb(); if (!G) return;
    roomPollBusy = true;
    G.get('/cwRooms/' + enc(roomCode)).then(function (r) {
      roomPollBusy = false; roomPollFail = 0; roomPollNextAt = 0;
      if (!roomCode) return;
      if (!r || (!r.host && !r.players)) { onRoomClosed(); return; }
      room = r;
      if (isTournRoom(r)) {                       // 🏆 v206 토너먼트 서바이벌
        if (r.status === 'playing') {
          if (mode !== 'room') { enterRoomGame(r); return; }
          trnOnRoom(r);
        } else if (r.status === 'waiting') {
          if (screen === 'room' && mode === 'solo') render();
        }
        return;
      }
      if (r.status === 'playing') {
        if (mode !== 'room') { enterRoomGame(r); return; }
        if (screen === 'game' && run && !run.__settled) updateRoomStrip();
        refreshRoomResult();
      } else if (r.status === 'waiting') {
        if (screen === 'room' && mode === 'solo') render();
      }
    }, function () {
      roomPollBusy = false;
      roomPollFail = Math.min(4, roomPollFail + 1);
      roomPollNextAt = Date.now() + Math.round(Math.min(30000, ROOM_POLL_MS * Math.pow(2, roomPollFail)) * (0.8 + Math.random() * 0.4));
    });
  }
  function onRoomClosed() {
    stopRoomPoll(); cancelRoomSync();
    trnHideDuel(); trnResetUi();
    roomCode = null; room = null;
    if (mode === 'room') {
      mode = 'solo'; run = null; screen = 'lobby';
      reloadRun();
      render();
      toast('친구 방이 닫혔어요 — 전용 홈으로 돌아왔습니다', 'warn');
    } else if (screen === 'room') { render(); toast('방이 닫혔어요', 'warn'); }
  }
  function leaveRoom(showToast) {
    var me = meInfo(), G = fb();
    var code = roomCode, r = room;
    stopRoomPoll(); cancelRoomSync();
    if (code && G && me && r) {
      var others = Object.keys(r.players || {}).filter(function (k) { return k !== me.id; });
      if (r.status !== 'playing') {
        if (r.host === me.id || !others.length) G.del('/cwRooms/' + enc(code)).catch(function () {});
        else G.del('/cwRooms/' + enc(code) + '/players/' + enc(me.id)).catch(function () {});
      } else {
        G.patch('/cwRooms/' + enc(code) + '/players/' + enc(me.id), { left: true, finished: true, alive: false, holds: {}, updatedAt: Date.now() }).catch(function () {});
        if (!others.length) G.del('/cwRooms/' + enc(code)).catch(function () {});
        else if (r.host === me.id) G.patch('/cwRooms/' + enc(code), { host: others[0] }).catch(function () {});
      }
    }
    trnHideDuel(); trnResetUi();
    roomCode = null; room = null;
    bumpPresence();
    if (showToast !== false) toast('친구 방에서 나왔어요');
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  🏆 v206 — 화폐전쟁 「토너먼트 서바이벌 대진표」
   * ----------------------------------------------------------------------
   *  · 친구 방 종류: 'normal' | 'tournament' (최대 2~8명 · 2^k 대진표 · 홀수/비정원은 부전승)
   *  · RTDB /cwRooms/{code}/tournament : { id, size, rounds:[{no,name,matches:[...]}], roundNo, phase, champion, players }
   *      match = { id, a, b, winner, loser, status:'pending'|'bye'|'done'|'void', seed, rounds, at, aPct, bPct, forfeit }
   *  · RTDB /cwRooms/{code}/trnDecks/{roundNo}/{uid} : 각 참가자가 [준비 완료]한 덱 스냅샷(buildAllies 결과)
   *  · 양쪽 덱이 모이면 방장(심판)이 simulateDuel(결정적 시뮬레이션)로 승패를 기록 → 패자 즉시 탈락
   *  · 티어 변동 없음(+0) · 순위별 참가/우승 보상(은하옥·성운 크레딧) · 방장 [🔄 다시 토너먼트]
   * ==================================================================== */
  var ROOM_MAX_TOURN = 8;
  var TRN_SEED_ORDER = { 2: [0, 1], 4: [0, 3, 2, 1], 8: [0, 7, 4, 3, 2, 5, 6, 1] };
  var TRN_REWARD = {
    1: { place: 1, label: '우승', gems: 150, credits: 700 },
    2: { place: 2, label: '준우승', gems: 80, credits: 400 },
    3: { place: 3, label: '4강 탈락', gems: 50, credits: 300 },
    5: { place: 5, label: '참가', gems: 30, credits: 200 }
  };
  function trnRewardOf(place) {
    if (place === 1) return TRN_REWARD[1];
    if (place === 2) return TRN_REWARD[2];
    if (place === 3 || place === 4) return TRN_REWARD[3];
    return TRN_REWARD[5];
  }
  function isTournRoom(r) { return !!(r && r.roomType === 'tournament'); }
  function isTournActive() { return mode === 'room' && !!room && isTournRoom(room); }
  var roomCreateTourn = false;      // 🏆 v206 — 방 만들기: 토너먼트 서바이벌
  var trnUi = { tid: '', stage: '', synced: '', finDuel: '', seen: {} };
  var trnDuel = null;
  var trnRefBusy = false;
  var trnRefAt = 0;

  function trnResetUi() {
    trnUi = { tid: '', stage: '', synced: '', finDuel: '', seen: {} };
    trnRefBusy = false; trnRefAt = 0;
  }
  function trnMatchSeed(id, r, m) { return ((hashStr(String(id) + ':' + r + ':' + m) % 1000000007) + 1) % 1000000007; }
  function trnNextPow2(n) { var s = 2; while (s < n) s *= 2; return Math.min(s, ROOM_MAX_TOURN); }
  function trnRoundName(size, ri) {
    var rem = size >> ri;
    if (rem <= 2) return '결승';
    return rem + '강';
  }
  /** 참가자 → 대진표 생성 (시드 셔플 · 부전승 자동 처리) */
  function trnBuildTournament(players, seed, id) {
    var n = Math.min(ROOM_MAX_TOURN, Math.max(2, players.length));
    var size = trnNextPow2(n);
    var rng = mulberry32(((seed >>> 0) ^ 0x9e3779b9) >>> 0);
    var list = players.slice(0, n).map(function (p) { return { uid: p.uid, nick: p.nick || p.uid }; });
    var shuffled = shuffle(list, rng);
    var order = TRN_SEED_ORDER[size] || TRN_SEED_ORDER[8];
    var slots = order.map(function (si) { return si < shuffled.length ? shuffled[si] : null; });
    var totalRounds = Math.round(Math.log(size) / Math.LN2);
    var pmap = {};
    shuffled.forEach(function (p) { pmap[p.uid] = p.nick; });
    var rounds = [];
    for (var ri = 0; ri < totalRounds; ri++) {
      var mc = size >> (ri + 1);
      var matches = [];
      for (var mi = 0; mi < mc; mi++) {
        var a = '', b = '';
        if (ri === 0) {
          a = slots[mi * 2] ? slots[mi * 2].uid : '';
          b = slots[mi * 2 + 1] ? slots[mi * 2 + 1].uid : '';
        }
        var mm = { id: 'r' + ri + 'm' + mi, a: a, b: b, winner: '', loser: '', status: 'pending',
          seed: trnMatchSeed(id, ri, mi), rounds: 0, at: 0, aPct: 0, bPct: 0, forfeit: false };
        if (ri === 0) {
          if (a && !b) { mm.status = 'bye'; mm.winner = a; }
          else if (!a && b) { mm.status = 'bye'; mm.winner = b; }
          else if (!a && !b) { mm.status = 'void'; }
        }
        matches.push(mm);
      }
      rounds.push({ no: ri + 1, name: trnRoundName(size, ri), matches: matches });
    }
    /* 1라운드 부전승 → 2라운드 슬롯 자동 배정 */
    if (rounds.length > 1) {
      rounds[0].matches.forEach(function (mm, mi) {
        if (mm.status === 'bye' && mm.winner) {
          var nx = rounds[1].matches[Math.floor(mi / 2)];
          if (nx) { if (mi % 2 === 0) nx.a = mm.winner; else nx.b = mm.winner; }
        }
      });
    }
    return { id: id, size: size, n: n, rounds: rounds, roundNo: 0, phase: 'prep', champion: '', players: pmap, startedAt: id, updatedAt: Date.now() };
  }

  /* ── 1:1 결정적 전투 시뮬레이션 — 양쪽 모두 같은 규칙(역할별 스킬 · 마나 100) ── */
  function simulateDuel(rawA, rawB, seed) {
    function mk(list, tag) {
      return (list || []).map(function (u, i) {
        var hp = Math.max(1, Math.round(Number(u.maxHp) || 1));
        return {
          side: tag, uid: tag + ':' + (u.uid || ('u' + i)), cardId: u.cardId || '', name: u.name || cardName(u.cardId),
          star: Math.max(1, Math.floor(Number(u.star) || 1)),
          role: (u.role === 'sub' || u.role === 'support' || u.role === 'healer') ? u.role : 'dealer',
          element: u.element || 'physical', color: u.color || '#8fd4ff',
          zone: u.zone === 'front' ? 'front' : 'back',
          row: Math.max(0, Math.floor(Number(u.row) || 0)), col: Math.max(0, Math.floor(Number(u.col) || 0)),
          maxHp: hp, hp: hp, atk: Math.max(1, Number(u.atk) || 1), def: Math.max(0, Number(u.def) || 0),
          spd: Math.max(1, Number(u.spd) || 100), crit: clamp(Number(u.crit) || 0.05, 0, 0.9), critDmg: Math.max(1, Number(u.critDmg) || 1.6),
          pierce: clamp(Number(u.pierce) || 0, 0, 0.85), dmgCut: clamp(Number(u.dmgCut) || 0, 0, 0.6),
          backBonus: Number(u.backBonus) || 0, lifesteal: clamp(Number(u.lifesteal) || 0, 0, 1), basicBonus: Number(u.basicBonus) || 0,
          firstDouble: !!u.firstDouble, alive: true, mana: 0, manaMax: 100, atkUp: 0, didDouble: false
        };
      });
    }
    var A = mk(rawA, 'A'), B = mk(rawB, 'B');
    var groups = { A: A, B: B };
    function other(tag) { return tag === 'A' ? B : A; }
    function alive(arr) { return arr.filter(function (x) { return x.alive; }); }
    var rng = mulberry32(((Number(seed) || 1) >>> 0));
    var limit = 18;
    var ev = [];
    function pickTarget(enemies) {
      var list = alive(enemies); if (!list.length) return null;
      var front = list.filter(function (f) { return f.zone === 'front'; });
      var pool = front.length ? front : list;
      var sorted = pool.slice().sort(function (a, b) { return a.hp - b.hp; });
      return rng() < 0.7 ? sorted[0] : pool[Math.floor(rng() * pool.length)];
    }
    function lowest(arr) { var l = alive(arr); if (!l.length) return null; return l.slice().sort(function (a, b) { return (a.hp / a.maxHp) - (b.hp / b.maxHp); })[0]; }
    function strongest(arr) { var l = alive(arr); if (!l.length) return null; return l.slice().sort(function (a, b) { return b.atk - a.atk; })[0]; }
    function manaUp(u, n) { if (!u || !u.alive) return; u.mana = Math.min(u.manaMax || 100, (u.mana || 0) + n); }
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
      if (src.lifesteal) { var hl = Math.round(dmg * src.lifesteal); if (hl > 0 && src.alive) src.hp = Math.min(src.maxHp, src.hp + hl); }
      var dead = dst.hp <= 0;
      if (dead) dst.alive = false;
      ev.push({ t: 'hit', s: src.side, su: src.uid, du: dst.uid, dmg: dmg, crit: crit, skill: !!flags.skill, hp: dst.hp, mhp: dst.maxHp, dead: dead, elem: dst.element });
      if (!flags.noMana) { manaUp(src, flags.skill ? 0 : 18); manaUp(dst, 9); }
      if (src.alive) ev.push({ t: 'mana', du: src.uid, mana: src.mana });
      if (dst.alive) ev.push({ t: 'mana', du: dst.uid, mana: dst.mana });
      return dmg;
    }
    function heal(src, dst, amount) {
      if (!dst || !dst.alive) return;
      var amt = Math.round(amount); if (amt <= 0) return;
      dst.hp = Math.min(dst.maxHp, dst.hp + amt);
      ev.push({ t: 'heal', s: src.side, su: src.uid, du: dst.uid, dmg: amt, hp: dst.hp, mhp: dst.maxHp });
    }
    function cast(a, allies, foes) {
      a.mana = 0;
      var isFront = a.zone === 'front';
      var backPow = 1 + (a.backBonus || 0);
      ev.push({ t: 'cast', su: a.uid, s: a.side, role: a.role });
      if (!isFront) {
        if (a.role === 'healer') heal(a, lowest(allies), a.atk * 1.5 * backPow);
        else if (a.role === 'support') {
          var t2 = strongest(allies);
          if (t2) { t2.atkUp = clamp((t2.atkUp || 0) + 0.18 * backPow, 0, 0.6); ev.push({ t: 'buff', s: a.side, su: a.uid, du: t2.uid, up: t2.atkUp }); }
          heal(a, lowest(allies), a.atk * 0.6 * backPow);
        } else if (a.role === 'sub') hit(a, pickTarget(foes), 1.35 * backPow, { skill: true });
        else hit(a, pickTarget(foes), 1.5 * backPow, { skill: true });
        return;
      }
      if (a.role === 'dealer') alive(foes).slice(0, 3).forEach(function (f) { hit(a, f, 1.35, { skill: true, noMana: true }); });
      else if (a.role === 'sub') hit(a, pickTarget(foes), 2.6, { skill: true, noMana: true });
      else if (a.role === 'support') {
        alive(allies).forEach(function (x) { x.atkUp = clamp((x.atkUp || 0) + 0.08, 0, 0.6); });
        ev.push({ t: 'buff', s: a.side, su: a.uid, du: a.uid, up: 1 });
        heal(a, lowest(allies), a.atk * 0.7);
      } else { heal(a, lowest(allies), a.atk * 1.5); hit(a, pickTarget(foes), 0.9, { skill: true, noMana: true }); }
    }
    function act(a, allies, foes) {
      if ((a.mana || 0) >= (a.manaMax || 100)) { cast(a, allies, foes); return; }
      var isFront = a.zone === 'front';
      var backPow = 1 + (a.backBonus || 0);
      if (!isFront) {
        if (a.role === 'healer') heal(a, lowest(allies), a.atk * 0.95 * backPow);
        else if (a.role === 'support') {
          var tg = strongest(allies);
          if (tg && (tg.atkUp || 0) < 0.45) { tg.atkUp = clamp((tg.atkUp || 0) + 0.10 * backPow, 0, 0.6); ev.push({ t: 'buff', s: a.side, su: a.uid, du: tg.uid, up: tg.atkUp }); }
          else heal(a, lowest(allies), a.atk * 0.5 * backPow);
        } else if (a.role === 'sub') hit(a, pickTarget(foes), 0.62 * backPow, { basic: true });
        else hit(a, pickTarget(foes), 0.78 * backPow, { basic: true });
        manaUp(a, 26);
        ev.push({ t: 'mana', du: a.uid, mana: a.mana });
        return;
      }
      hit(a, pickTarget(foes), 1.0, { basic: true });
      manaUp(a, 24);
      ev.push({ t: 'mana', du: a.uid, mana: a.mana });
    }
    var round = 0;
    while (round < limit && alive(A).length && alive(B).length) {
      round += 1;
      ev.push({ t: 'round', n: round });
      var order = alive(A).concat(alive(B)).sort(function (x, y) {
        if (y.spd !== x.spd) return y.spd - x.spd;
        if (x.side !== y.side) return x.side === 'A' ? -1 : 1;
        return String(x.uid) < String(y.uid) ? -1 : 1;
      });
      for (var oi = 0; oi < order.length; oi++) {
        var a = order[oi];
        if (!a.alive) continue;
        if (!alive(A).length || !alive(B).length) break;
        var acts = 1 + (a.firstDouble && !a.didDouble ? 1 : 0);
        a.didDouble = true;
        for (var rep = 0; rep < acts; rep++) {
          if (!a.alive) continue;
          act(a, groups[a.side], other(a.side));
        }
      }
    }
    function pct(arr) {
      var cur = 0, mx = 0;
      arr.forEach(function (u) { cur += Math.max(0, u.hp); mx += u.maxHp; });
      return mx > 0 ? cur / mx : 0;
    }
    var aPct = pct(A), bPct = pct(B);
    var win = 'A';
    if (!alive(A).length && alive(B).length) win = 'B';
    else if (!alive(B).length && alive(A).length) win = 'A';
    else {
      if (bPct > aPct + 1e-9) win = 'B';
      else if (aPct > bPct + 1e-9) win = 'A';
      else {
        var ca = alive(A).length, cb = alive(B).length;
        if (cb > ca) win = 'B'; else if (ca > cb) win = 'A';
        else win = rng() < 0.5 ? 'A' : 'B';
      }
    }
    ev.push({ t: 'end', win: win, round: round, aPct: aPct, bPct: bPct });
    return { winner: win, rounds: round, limit: limit, events: ev, aPct: aPct, bPct: bPct, aAlive: alive(A).length, bAlive: alive(B).length };
  }

  /** 현재 보드(buildAllies) → 전송용 덱 스냅샷 (숫자 반올림으로 페이로드 축소) */
  function trnDeckOf(r) {
    return buildAllies(r).map(function (u) {
      return {
        uid: u.uid, cardId: u.cardId, name: u.name, star: u.star, zone: u.zone,
        row: u.row, col: u.col, role: u.role, element: u.element, color: u.color,
        maxHp: Math.round(u.maxHp), atk: Math.round(u.atk * 100) / 100, def: Math.round(u.def * 100) / 100,
        spd: Math.round(u.spd * 100) / 100, crit: Math.round(u.crit * 1000) / 1000, critDmg: Math.round(u.critDmg * 100) / 100,
        pierce: Math.round(u.pierce * 1000) / 1000, dmgCut: Math.round(u.dmgCut * 1000) / 1000,
        backBonus: Math.round(u.backBonus * 1000) / 1000, lifesteal: Math.round((u.lifesteal || 0) * 1000) / 1000,
        basicBonus: Math.round((u.basicBonus || 0) * 1000) / 1000, firstDouble: !!u.firstDouble
      };
    });
  }

  function trnNickOf(r, uid) {
    if (!uid) return '';
    return ((r && r.tournament && r.tournament.players && r.tournament.players[uid]) ||
      (r && r.players && r.players[uid] && r.players[uid].nick) || uid);
  }
  function trnRoundOf(r) {
    var t = r && r.tournament; if (!t || !t.rounds || !t.rounds.length) return null;
    return t.rounds[Math.max(0, Math.min(t.rounds.length - 1, Math.floor(Number(t.roundNo) || 0)))];
  }
  function trnFindMyMatch(r, meId) {
    var rd = trnRoundOf(r); if (!rd || !meId) return null;
    for (var i = 0; i < rd.matches.length; i++) {
      var m = rd.matches[i];
      if (m.a === meId || m.b === meId) return { round: rd, idx: i, m: m, roundNo: Math.max(0, Math.min(r.tournament.rounds.length - 1, Math.floor(Number(r.tournament.roundNo) || 0))) };
    }
    return null;
  }
  function trnOppOf(r, m, meId) {
    var o = m.a === meId ? m.b : m.a;
    return o ? trnNickOf(r, o) : '';
  }
  function trnDeckReady(r, roundNo, uid) {
    var d = r && r.trnDecks && r.trnDecks[roundNo] && r.trnDecks[roundNo][uid];
    return !!(d && d.units && d.units.length);
  }
  /** 최종 순위 — 우승 1 · 결승 패자 2 · 4강 패자 3 · 8강 패자 5 (동순위 공유) */
  function trnRankings(r) {
    var t = (r && r.tournament) || {};
    var rounds = t.rounds || [];
    var size = t.size || 2;
    var seat = {};
    rounds.forEach(function (rd, ri) {
      (rd.matches || []).forEach(function (m) {
        if (m.status === 'done' && m.loser) seat[m.loser] = { place: Math.round(size / Math.pow(2, ri + 1)) + 1, outRound: ri };
      });
    });
    var champ = t.champion || '';
    if (!champ && rounds.length) {
      var fm = rounds[rounds.length - 1].matches[0];
      if (fm && fm.status === 'done' && fm.winner) champ = fm.winner;
    }
    if (champ) seat[champ] = { place: 1, outRound: -1 };
    var out = [], seen = {};
    Object.keys(t.players || {}).forEach(function (uid) {
      seen[uid] = true;
      var s = seat[uid] || { place: 0, outRound: 99 };
      out.push({ uid: uid, nick: trnNickOf(r, uid), place: s.place, outRound: s.outRound });
    });
    Object.keys(seat).forEach(function (uid) {
      if (!seen[uid]) out.push({ uid: uid, nick: trnNickOf(r, uid), place: seat[uid].place, outRound: seat[uid].outRound });
    });
    out.sort(function (a, b) {
      var pa = a.place || 99, pb = b.place || 99;
      if (pa !== pb) return pa - pb;
      if (a.outRound !== b.outRound) return (a.outRound === -1 ? -999 : a.outRound) - (b.outRound === -1 ? -999 : b.outRound);
      return String(a.nick).localeCompare(String(b.nick));
    });
    return out;
  }
  /** 순위 보상 1회 지급 (같은 회차 key 로 중복 지급 차단 · 티어 변동 없음) */
  function trnClaimReward(r) {
    var s = ST(); var me = meInfo(); if (!s || !me || !r || !r.tournament) return null;
    var t = r.tournament;
    var rk = trnRankings(r);
    var mine = rk.filter(function (x) { return x.uid === me.id; })[0];
    if (!mine || !mine.place) return null;
    if (!(t.phase === 'done' || mine.outRound < 99)) return null;
    var cw = cwState();
    if (!cw.trnClaims || typeof cw.trnClaims !== 'object') cw.trnClaims = {};
    var key = (roomCode || 'room') + ':' + String(t.id || t.startedAt || '');
    if (cw.trnClaims[key]) return null;
    var rw = trnRewardOf(mine.place);
    cw.trnClaims[key] = { place: mine.place, gems: rw.gems, credits: rw.credits, at: Date.now() };
    cw.trnRuns = Math.max(0, Math.floor(Number(cw.trnRuns) || 0)) + 1;
    if (mine.place === 1) cw.trnWins = Math.max(0, Math.floor(Number(cw.trnWins) || 0)) + 1;
    cw.trnBestPlace = Math.max(1, Math.min(Number(cw.trnBestPlace) || 99, mine.place));
    s.gems = Math.max(0, (Number(s.gems) || 0) + rw.gems);
    s.credits = Math.max(0, (Number(s.credits) || 0) + rw.credits);
    try { BR().saveState({ immediate: true }); BR().renderStatus(); } catch (e) {}
    try { if (global.GachaFB && global.GachaFB.patch) global.GachaFB.patch('/users/' + enc(me.id) + '/cwTourn/' + enc(key), { place: mine.place, gems: rw.gems, credits: rw.credits, at: Date.now() }).catch(function () {}); } catch (e) {}
    try { if (BR().logActivity) BR().logActivity('money', '🏆 화폐전쟁 토너먼트 ' + (mine.place === 1 ? '우승!' : mine.place + '위') + ' — 은하옥 +' + rw.gems + ' · 성운 크레딧 +' + rw.credits + ' (티어 +0)', { tourn: true, place: mine.place, gems: rw.gems, credits: rw.credits }); } catch (e) {}
    toast('🏆 토너먼트 ' + (mine.place === 1 ? '우승 보상' : mine.place + '위 보상') + ' — 은하옥 +' + rw.gems + ' · 성운 크레딧 +' + rw.credits + ' (티어 변동 없음)', 'gold');
    try { BR().renderHome(); } catch (e) {}
    return rw;
  }

  /* ── 방장(심판) — 양쪽 덱이 모인 매치를 결정적 시뮬레이션으로 정산 · 대진 진행 ── */
  function trnReferee(r) {
    if (!isTournRoom(r) || r.status !== 'playing') return;
    var me = meInfo(); if (!me || r.host !== me.id) return;
    if (trnRefBusy) return;
    if (Date.now() - trnRefAt < 350) return;
    var t = r.tournament; if (!t || !Array.isArray(t.rounds) || !t.rounds.length) return;
    if (t.phase === 'done') return;
    var G = fb(); var code = roomCode; if (!G || !code) return;
    var cur = Math.max(0, Math.min(t.rounds.length - 1, Math.floor(Number(t.roundNo) || 0)));
    var round = t.rounds[cur];
    var base = '/cwRooms/' + enc(code) + '/tournament';
    var decks = (r.trnDecks && r.trnDecks[cur]) || {};
    var pls = r.players || {};
    var ops = [];
    var finalRound = cur === t.rounds.length - 1;
    var resolving = false;
    function fillNext(mi, winner) {
      if (!winner || cur + 1 >= t.rounds.length) return;
      var nm = Math.floor(mi / 2), side = (mi % 2 === 0) ? 'a' : 'b';
      var nxr = t.rounds[cur + 1]; var nx = nxr && nxr.matches && nxr.matches[nm];
      if (nx && nx[side] !== winner) ops.push({ path: base + '/rounds/' + (cur + 1) + '/matches/' + nm + '/' + side, val: winner });
    }
    for (var mi = 0; mi < round.matches.length; mi++) {
      var m = round.matches[mi];
      if (m.status === 'done' || m.status === 'bye') { fillNext(mi, m.winner); continue; }
      if (m.status === 'void') continue;
      if (!m.a || !m.b) continue;
      var dA = decks[m.a], dB = decks[m.b];
      var pA = pls[m.a] || {}, pB = pls[m.b] || {};
      var winner = '', loser = '', info = null;
      if (pA.left && !dA) { winner = m.b; loser = m.a; info = { forfeit: true }; }
      else if (pB.left && !dB) { winner = m.a; loser = m.b; info = { forfeit: true }; }
      else if (dA && dB && dA.units && dB.units && dA.units.length && dB.units.length) {
        var seedv = m.seed || trnMatchSeed(t.id, cur, mi);
        var duel = simulateDuel(dA.units, dB.units, seedv);
        winner = duel.winner === 'A' ? m.a : m.b;
        loser = duel.winner === 'A' ? m.b : m.a;
        info = { rounds: duel.rounds, aPct: duel.aPct, bPct: duel.bPct, seedv: seedv };
      } else continue;
      resolving = true;
      ops.push({ path: base + '/rounds/' + cur + '/matches/' + mi, val: {
        status: 'done', winner: winner, loser: loser, rounds: info.rounds || 0,
        seed: info.seedv || m.seed || 0, at: Date.now(), forfeit: !!info.forfeit,
        aPct: info.aPct != null ? Math.round(info.aPct * 1000) / 1000 : 0,
        bPct: info.bPct != null ? Math.round(info.bPct * 1000) / 1000 : 0
      }});
      ops.push({ path: '/cwRooms/' + enc(code) + '/players/' + enc(loser), val: { eliminated: true, trnOutRound: cur, trnReady: false, updatedAt: Date.now() } });
      fillNext(mi, winner);
      if (finalRound) {
        ops.push({ path: base + '/phase', val: 'done' });
        ops.push({ path: base + '/champion', val: winner });
        ops.push({ path: base + '/finishedAt', val: Date.now() });
        ops.push({ path: '/cwRooms/' + enc(code) + '/players/' + enc(winner), val: { eliminated: false, trnChampion: true, trnReady: false, updatedAt: Date.now() } });
      }
    }
    var roundAllDone = round.matches.every(function (mm) { return mm.status === 'done' || mm.status === 'bye' || mm.status === 'void'; });
    if (roundAllDone && !resolving && cur + 1 < t.rounds.length) {
      var nxr2 = t.rounds[cur + 1];
      var readyNext = nxr2 && nxr2.matches && nxr2.matches.every(function (mm) { return mm.a && mm.b; });
      var pendingFill = ops.some(function (o) { return /\/matches\/\d+\/[ab]$/.test(o.path); });
      if (readyNext && !pendingFill) ops.push({ path: base + '/roundNo', val: cur + 1 });
    }
    if (!ops.length) return;
    trnRefBusy = true; trnRefAt = Date.now();
    var chain = Promise.resolve();
    ops.forEach(function (o) {
      chain = chain.then(function () { return G.patch(o.path, o.val).catch(function () {}); });
    });
    chain.then(function () {
      trnRefBusy = false; trnRefAt = 0;
      setTimeout(function () { if (roomCode === code && mode === 'room') roomPollOnce(); }, 130);
    }, function () { trnRefBusy = false; trnRefAt = 0; });
  }

  /* ── 참가자 화면 상태 머신 ──────────────────────────────────────────────── */
  function trnEnsurePrep(r, roundNo) {
    var t = r.tournament;
    if (!run || run.trnId !== t.id) {
      run = newRun({ seed: r.seed, tutorial: false });
      run.trnId = t.id; run.trnRound = -1; run.phase = 'map'; run.hp = HP_MAX;
    }
    if (run.trnRound === roundNo) return false;
    var rd = t.rounds[roundNo] || {};
    if (run.trnRound == null || run.trnRound < 0) { run.gold += 4; addXp(run, 2); }
    else { run.gold += 8; addXp(run, 4); }
    run.trnRound = roundNo;
    run.phase = 'map'; run.dim = 1; run.idx = 1; run.hp = HP_MAX;
    refreshShop(run);
    addLog(run, '🏆 토너먼트 ' + (rd.name || ((roundNo + 1) + '라운드')) + ' 준비 — 상점을 새로고침했어요. 덱을 꾸리고 [준비 완료]를 누르세요!');
    return true;
  }
  function trnSyncMe(r, myDeck, roundNo, pMe) {
    var me = meInfo(); var G = fb(); if (!me || !G || !roomCode) return;
    var key = roundNo + ':' + (myDeck ? 1 : 0) + ':' + (pMe && pMe.eliminated ? 1 : 0) + ':' + (me.nick || '');
    if (trnUi.synced === key) return;
    trnUi.synced = key;
    G.patch('/cwRooms/' + enc(roomCode) + '/players/' + enc(me.id), { uid: me.id, nick: me.nick || me.id, trnReady: !!myDeck, trnRound: roundNo, updatedAt: Date.now() }).catch(function () {});
  }
  function trnReady() {
    if (!isTournActive()) return;
    var me = meInfo(), G = fb(); if (!me || !G || !roomCode || !run) return;
    var t = room.tournament; if (!t || t.phase === 'done') return;
    var found = trnFindMyMatch(room, me.id); if (!found) { toast('지금은 준비할 매치가 없어요 — 다음 대진을 기다려 주세요.', 'warn'); return; }
    var roundNo = found.roundNo;
    if (trnDeckReady(room, roundNo, me.id)) { toast('이미 준비 완료했어요 — 상대를 기다리는 중입니다.', 'warn'); return; }
    if (deployedCount(run) < 1) { toast('전장에 유닛을 먼저 배치해 주세요 — 대기석 유닛을 눌러 보드 칸에 놓으면 됩니다', 'warn'); return; }
    var deck = trnDeckOf(run);
    if (!deck.length) { toast('출전 중인 유닛이 없어요.', 'warn'); return; }
    ui('gold'); cwSfx('round');
    G.patch('/cwRooms/' + enc(roomCode) + '/trnDecks/' + roundNo + '/' + enc(me.id), { units: deck, level: run.level || 1, round: roundNo, at: Date.now() })
      .then(function () { return G.get('/cwRooms/' + enc(roomCode)); })
      .then(function (r2) {
        if (r2 && r2.host) room = r2;
        toast('✅ 준비 완료! 상대가 준비하면 자동으로 1:1 대결이 시작됩니다.', 'gold');
        trnOnRoom(room);
      }, function () { toast('준비를 저장하지 못했어요. 잠시 후 다시 시도해 주세요.', 'warn'); });
  }
  function closeTrnWaitOverlay() {
    if (overlay && !overlay.hidden && /trnwait|trnout|trnfinal|trnbracket/.test(overlay.className)) { try { closeOverlay(); } catch (e) {} }
  }
  function trnAfterMyWin(r, roundNo, idx) {
    var t = r.tournament;
    if (roundNo >= t.rounds.length - 1) {
      openOverlay(trnWaitHtml(r, '🏆 결승 승리!', '우승 확정을 기다리는 중…', roundNo, idx), 'trnwait');
    } else {
      openOverlay(trnWaitHtml(r, '🎉 승리 — ' + (t.rounds[roundNo + 1] ? t.rounds[roundNo + 1].name : '다음 라운드') + ' 진출!', '다음 라운드 대진이 준비되면 자동으로 시작됩니다.', roundNo, idx), 'trnwait');
    }
    setTimeout(function () { if (roomCode && mode === 'room') roomPollOnce(); }, 480);
  }
  /** 방 상태가 바뀔 때마다 호출 — 단계(stage)가 바뀔 때만 화면 동작 */
  /** 대진표·덱 변화 감지용 시그니처 (탈락/최종 순위 오버레이 자동 갱신) */
  function trnSig(r) {
    var t = (r && r.tournament) || {};
    var parts = [t.phase || '', t.roundNo || 0, t.champion || ''];
    (t.rounds || []).forEach(function (rd, ri) {
      (rd.matches || []).forEach(function (m) {
        parts.push(m.status + ':' + (m.winner || '') + ':' + (m.a || '') + ':' + (m.b || ''));
        var d = (r.trnDecks && r.trnDecks[ri]) || {};
        parts.push('d' + ri + ':' + (d[m.a] ? 1 : 0) + (d[m.b] ? 1 : 0));
      });
    });
    return parts.join('|');
  }
  function trnPendingShow(r, meId) {
    var t = r.tournament; var out = null;
    if (!t || !t.rounds) return null;
    for (var ri = 0; ri < t.rounds.length; ri++) {
      var ms = (t.rounds[ri] && t.rounds[ri].matches) || [];
      for (var mi = 0; mi < ms.length; mi++) {
        var m = ms[mi];
        if (m.status === 'done' && (m.a === meId || m.b === meId)) {
          var ky = t.id + ':' + ri + ':' + mi;
          if (!trnUi.seen[ky]) {
            var hasDecks = trnDeckReady(r, ri, m.a) && trnDeckReady(r, ri, m.b);
            if (!hasDecks) { trnUi.seen[ky] = 1; continue; }
            out = { ri: ri, mi: mi, m: m, ky: ky };
          }
        }
      }
    }
    return out;
  }
  /** 방 상태가 바뀔 때마다 호출 — 단계(stage)가 바뀔 때만 화면 동작 */
  function trnOnRoom(r) {
    if (!isTournRoom(r) || r.status !== 'playing') return;
    var t = r.tournament; if (!t || !t.rounds || !t.rounds.length) return;
    var me = meInfo(); if (!me) return;
    if (mode === 'room' && screen !== 'game') { screen = 'game'; }
    trnReferee(r);
    var roundNo = Math.max(0, Math.min(t.rounds.length - 1, Math.floor(Number(t.roundNo) || 0)));
    var rd = t.rounds[roundNo];
    var myDeck = trnDeckReady(r, roundNo, me.id);
    var pMe = (r.players || {})[me.id] || {};
    var found = trnFindMyMatch(r, me.id);
    var pending = trnPendingShow(r, me.id);
    var lostDone = !!(found && found.m.status === 'done' && found.m.winner !== me.id);
    var stage;
    if (t.phase === 'done') stage = 'final:' + t.id;
    else if (pending) stage = 'done:' + pending.ky;
    else if (pMe.eliminated || lostDone) stage = 'out:' + t.id;
    else if (!found) stage = 'wait:' + t.id + ':' + roundNo;
    else if (found.m.status === 'bye') stage = 'bye:' + t.id + ':' + roundNo + ':' + found.idx;
    else if (found.m.status === 'done') stage = 'won:' + t.id + ':' + roundNo + ':' + found.idx;
    else if (myDeck) stage = 'ready:' + t.id + ':' + roundNo + ':' + found.idx;
    else stage = 'prep:' + t.id + ':' + roundNo;
    updateRoomStrip();
    if (trnUi.stage === stage) {
      /* 탈락·최종 순위 화면은 대진표가 갱신되면(관전 버튼/순위 등) 내용을 새로 그립니다 */
      if (overlay && !overlay.hidden && /trnout|trnfinal/.test(overlay.className)) {
        var sg = trnSig(r);
        if (trnUi.sig !== sg) {
          trnUi.sig = sg;
          var sc = overlay.scrollTop;
          if (t.phase === 'done') openOverlay(trnFinalHtml(r), 'trnfinal');
          else if (stage.indexOf('out:') === 0) openOverlay(trnOutHtml(r), 'trnout');
          overlay.scrollTop = sc;
        }
      }
      return;
    }
    trnUi.stage = stage;
    trnUi.sig = trnSig(r);
    trnSyncMe(r, myDeck, roundNo, pMe);
    if (t.phase === 'done') {
      var tRounds = t.rounds || [];
      var fRound = tRounds.length - 1;
      var fm = fRound >= 0 && tRounds[fRound] && tRounds[fRound].matches ? tRounds[fRound].matches[0] : null;
      var iAmFinalist = !!(fm && (fm.a === me.id || fm.b === me.id));
      var finalDecks = !!(fm && trnDeckReady(r, fRound, fm.a) && trnDeckReady(r, fRound, fm.b));
      trnClaimReward(r);
      if (iAmFinalist && finalDecks && trnUi.finDuel !== t.id) {
        trnUi.finDuel = t.id;
        trnPlayMatch(r, fRound, 0, 'mine', function () {
          openOverlay(trnFinalHtml(room || r), 'trnfinal');
          cwSfx('tierup');
        });
        return;
      }
      openOverlay(trnFinalHtml(r), 'trnfinal');
      cwSfx('tierup');
      return;
    }
    if (pending) {
      trnUi.seen[pending.ky] = 1;
      if (pending.ri === t.rounds.length - 1) trnUi.finDuel = t.id;   // 결승전 — 최종 화면에서 중복 재생 방지
      var wonP = pending.m.winner === me.id;
      trnPlayMatch(r, pending.ri, pending.mi, 'mine', function () {
        if (wonP) toast('🎉 승리! 다음 라운드로 진행합니다', 'gold');
        setTimeout(function () { if (roomCode && mode === 'room') roomPollOnce(); }, 80);
      });
      return;
    }
    if (pMe.eliminated || lostDone) {
      trnClaimReward(r);
      openOverlay(trnOutHtml(r), 'trnout');
      return;
    }
    if (!found) {
      openOverlay(trnWaitHtml(r, '⏳ 다음 라운드 대기 중', '다음 대진이 배정되면 바로 준비를 시작할 수 있어요. 진행 중인 매치를 관전해 보세요.', roundNo, null), 'trnwait');
      return;
    }
    if (found.m.status === 'bye') {
      openOverlay(trnWaitHtml(r, '🎫 부전승 — 다음 라운드 진출!', '이번 라운드 상대가 없어 자동으로 다음 라운드로 진출합니다. 다른 매치를 관전하며 기다려 보세요.', roundNo, found.idx), 'trnwait');
      return;
    }
    if (found.m.status === 'done') {
      openOverlay(trnWaitHtml(r, '🎉 승리 — 다음 라운드 대기 중', '다음 라운드 대진이 준비되면 자동으로 시작됩니다.', roundNo, found.idx), 'trnwait');
      return;
    }
    if (myDeck) {
      openOverlay(trnWaitHtml(r, '✅ 준비 완료 — 상대 대기 중', '상대가 [준비 완료]를 누르면 자동으로 1:1 대결이 시작됩니다. 다른 매치가 진행 중이면 관전해 보세요.', roundNo, found.idx), 'trnwait');
      return;
    }
    /* 준비 단계 — 상점 · 배치 */
    closeTrnWaitOverlay();
    trnEnsurePrep(r, roundNo);
    render();
    toast('🏆 토너먼트 ' + (rd.name || '') + ' 준비 — 상점 · 배치를 마치고 [준비 완료]를 눌러 주세요!', 'gold');
  }
  function trnEnterRoom(r) {
    if (!r || r.status !== 'playing' || !isTournRoom(r)) return;
    var tid = r.tournament && r.tournament.id;
    if (mode === 'room' && screen === 'game' && isTournActive() && roomCode === (r.code || roomCode) && run && run.trnId === tid) {
      room = r; trnOnRoom(r); return;
    }
    stopRoomPoll();
    if (!roomCode) roomCode = r.code || roomCode;
    mode = 'room'; screen = 'game'; room = r;
    closeTrnWaitOverlay(); trnHideDuel(); trnResetUi();
    if (!run || run.trnId !== tid) run = null;
    bumpPresence();
    trnOnRoom(r);
    startRoomPoll();
  }
  function hostStartTournament() {
    var me = meInfo(); if (!me || !roomCode || !room) return;
    if (room.host !== me.id) { toast('방장만 시작할 수 있어요', 'warn'); return; }
    var players = roomPlayers().filter(function (p) { return !p.left; });
    if (players.length < 2) { toast('토너먼트는 2명 이상 모여야 시작할 수 있어요 — 친구를 기다려 주세요!', 'warn'); return; }
    if (players.length > ROOM_MAX_TOURN) players = players.slice(0, ROOM_MAX_TOURN);
    var G = fb(); if (!G) return;
    var seed = Math.floor(Math.random() * 1e9), id = Date.now();
    var t = trnBuildTournament(players, seed, id);
    room.status = 'playing'; room.startedAt = id; room.seed = seed; room.tournament = t; room.roomType = 'tournament'; room.trnDecks = null;
    players.forEach(function (p) {
      var rp = room.players && room.players[p.uid];
      if (rp) { rp.eliminated = false; rp.trnReady = false; rp.trnRound = -1; rp.trnOutRound = -1; rp.trnChampion = false; rp.left = false; }
    });
    G.patch('/cwRooms/' + enc(roomCode), { status: 'playing', startedAt: id, seed: seed, roomType: 'tournament', tournament: t, trnDecks: null }).catch(function () {});
    players.forEach(function (p) {
      G.patch('/cwRooms/' + enc(roomCode) + '/players/' + enc(p.uid), { eliminated: false, trnReady: false, trnRound: -1, trnOutRound: -1, trnChampion: false, left: false, updatedAt: Date.now() }).catch(function () {});
    });
    trnResetUi(); run = null;
    bumpPresence();
    trnEnterRoom(room);
  }
  function trnAgain() {
    var me = meInfo(); if (!me || !room || !isTournRoom(room)) return;
    if (room.host !== me.id) { toast('방장만 다시 시작할 수 있어요', 'warn'); return; }
    var players = roomPlayers().filter(function (p) { return !p.left; });
    if (players.length < 2) { toast('다시 시작하려면 2명 이상 참가자가 필요해요.', 'warn'); return; }
    var G = fb(); var code = roomCode; if (!G || !code) return;
    var seed = Math.floor(Math.random() * 1e9), id = Date.now();
    var t = trnBuildTournament(players, seed, id);
    closeOverlay(); trnHideDuel(); trnResetUi();
    G.patch('/cwRooms/' + enc(code), { status: 'playing', startedAt: id, seed: seed, tournament: t, trnDecks: null, roomType: 'tournament' }).then(function () {
      var ps = players.map(function (p) {
        return G.patch('/cwRooms/' + enc(code) + '/players/' + enc(p.uid), { eliminated: false, trnReady: false, trnRound: -1, trnOutRound: -1, trnChampion: false, left: false, updatedAt: Date.now() }).catch(function () {});
      });
      return Promise.all(ps).then(function () { return G.get('/cwRooms/' + enc(code)); });
    }).then(function (r2) {
      if (!r2 || roomCode !== code) return;
      room = r2; run = null; trnResetUi();
      trnEnterRoom(r2);
      toast('🔄 다시 토너먼트 — 새 시드로 새 대진표가 만들어졌어요!', 'gold');
    }).catch(function () { toast('다시 시작하지 못했어요. 잠시 후 다시 시도해 주세요.', 'warn'); });
  }
  function trnForfeitLeave() {
    var me = meInfo(), G = fb();
    if (G && roomCode && me) G.patch('/cwRooms/' + enc(roomCode) + '/players/' + enc(me.id), { left: true, eliminated: true, finished: true, trnReady: false, updatedAt: Date.now() }).catch(function () {});
    closeOverlay(); trnHideDuel(); trnResetUi();
    if (mode === 'room') leaveRoom(false);
    mode = 'solo'; run = null;
    reloadRun();
    screen = 'lobby';
    render();
    toast('토너먼트에서 나왔어요.');
  }

  /* ── 대진표 UI ─────────────────────────────────────────────────────────── */
  function trnBracketHtml(r, opts) {
    opts = opts || {};
    var t = (r && r.tournament) || {}; var rounds = t.rounds || [];
    var me = meInfo(); var cur = Math.floor(Number(t.roundNo) || 0);
    var decksAll = r.trnDecks || {};
    var cols = rounds.map(function (rd, ri) {
      var ms = (rd.matches || []).map(function (m, mi) {
        var aN = m.a ? trnNickOf(r, m.a) : '—';
        var bN = m.b ? trnNickOf(r, m.b) : (m.status === 'bye' || (m.a && !m.b) ? '부전승' : '—');
        var aWin = m.winner && m.winner === m.a, bWin = m.winner && m.winner === m.b;
        var aOut = m.loser && m.loser === m.a, bOut = m.loser && m.loser === m.b;
        var stTxt, stCls;
        if (m.status === 'bye') { stTxt = '부전승'; stCls = 'bye'; }
        else if (m.status === 'void') { stTxt = '—'; stCls = 'void'; }
        else if (m.status === 'done') { stTxt = m.forfeit ? '기권 승' : '완료'; stCls = 'done'; }
        else if (!m.a || !m.b) { stTxt = (ri === cur && ri > 0) ? '대기' : '진출자 대기'; stCls = 'wait'; }
        else {
          var d = decksAll[ri] || {};
          var both = !!(d[m.a] && d[m.b]);
          stTxt = both ? '전투 중' : '준비 중'; stCls = both ? 'live' : 'prep';
        }
        var d2 = decksAll[ri] || {};
        var canWatch = !!(m.a && m.b && d2[m.a] && d2[m.b] && (d2[m.a].units || []).length && (d2[m.b].units || []).length);
        return '<div class="cw-tb-match s-' + stCls + (m.status === 'done' ? ' done' : '') + (me && (m.a === me.id || m.b === me.id) ? ' mine' : '') + '" data-mid="' + esc(m.id || '') + '">' +
          '<div class="cw-tb-side a' + (aWin ? ' win' : '') + (aOut ? ' lose' : '') + (me && m.a === me.id ? ' me' : '') + '"><span>' + esc(aN) + '</span>' + (aWin ? '<i aria-label="승리">✓</i>' : '') + '</div>' +
          '<div class="cw-tb-mid"><em class="cw-tb-st ' + stCls + '">' + stTxt + '</em>' +
            (canWatch ? '<button type="button" class="cw-btn sm cw-tb-watch" data-cw="trnWatch:' + ri + ':' + mi + '" title="이 매치를 처음부터 끝까지 관전">👁️ 관전</button>' : '') +
          '</div>' +
          '<div class="cw-tb-side b' + (bWin ? ' win' : '') + (bOut ? ' lose' : '') + (me && m.b === me.id ? ' me' : '') + '"><span>' + esc(bN) + '</span>' + (bWin ? '<i aria-label="승리">✓</i>' : '') + '</div>' +
        '</div>';
      }).join('');
      return '<div class="cw-tb-round' + (ri === cur && t.phase !== 'done' ? ' is-cur' : '') + (ri < cur || t.phase === 'done' ? ' is-past' : '') + '" data-round="' + esc(rd.name || '') + '">' +
        '<h5>' + esc(rd.name || ((ri + 1) + '라운드')) + (ri === cur && t.phase !== 'done' ? ' <em>진행 중</em>' : '') + '</h5>' +
        '<div class="cw-tb-matches">' + ms + '</div></div>';
    }).join('');
    var champ = t.champion ? trnNickOf(r, t.champion) : '';
    return '<div class="cw-trnbracket" data-size="' + esc(t.size || 0) + '">' +
      '<div class="cw-tb-rounds">' + cols + '</div>' +
      (t.phase === 'done' && champ ? '<div class="cw-tb-champ">' + ico('trophy') + ' 우승자 <b>' + esc(champ) + '</b></div>' : '') +
    '</div>';
  }
  function trnOpenBracket() {
    if (!room || !isTournRoom(room)) return;
    var t = room.tournament; if (!t) return;
    var isHost = room.host === (meInfo() && meInfo().id);
    openOverlay(
      '<div class="cw-ov-head"><h3>' + ico('trophy') + ' 토너먼트 대진표 — ' + esc((t.size || 0) + '인') + '</h3>' +
        '<button class="cw-x cw-x-text" type="button" data-cw="ovclose" aria-label="닫기"><span class="cw-x-mk" aria-hidden="true">✕</span> 닫기</button></div>' +
      '<div class="cw-ov-body cw-trnbracket-body">' +
        trnBracketHtml(room) +
        '<p class="cw-ov-note">' + ico('bulb') + '<span>양쪽 덱이 준비되면 자동으로 1:1 전투가 진행됩니다. 진행 중이거나 완료된 매치의 [👁️ 관전]을 누르면 처음부터 끝까지 다시 볼 수 있어요. 토너먼트는 <b>티어 변동 없음(+0)</b>이며 순위별로 은하옥 · 성운 크레딧을 지급합니다.</span></p>' +
        '<div class="cw-settle-acts">' +
          '<button type="button" class="cw-btn on" data-cw="ovclose">닫기</button>' +
          (isHost && t.phase === 'done' ? '<button type="button" class="cw-btn" data-cw="trnAgain">🔄 다시 토너먼트</button>' : '') +
        '</div>' +
      '</div>', 'trnbracket');
  }
  function trnWaitHtml(r, title, sub, roundNo, idx) {
    return '<div class="cw-trnwait">' +
      '<div class="cw-ov-head"><h3>' + esc(title) + '</h3><button class="cw-x cw-x-text" type="button" data-cw="ovclose" aria-label="닫기"><span class="cw-x-mk" aria-hidden="true">✕</span> 닫기</button></div>' +
      '<div class="cw-ov-body cw-trnwait-body">' +
        '<p class="cw-ov-note">' + ico('bulb') + ' ' + esc(sub) + '</p>' +
        trnBracketHtml(r) +
        '<div class="cw-settle-acts">' +
          '<button type="button" class="cw-btn on" data-cw="ovclose">계속</button>' +
        '</div>' +
      '</div></div>';
  }
  function trnOutHtml(r) {
    var me = meInfo(); var t = r.tournament || {};
    var rk = trnRankings(r); var mine = rk.filter(function (x) { return x.uid === (me && me.id); })[0] || { place: 0, outRound: 0 };
    var rw = trnRewardOf(mine.place || 5);
    var rdName = (t.rounds && mine.outRound >= 0 && t.rounds[mine.outRound]) ? t.rounds[mine.outRound].name : '';
    return '<div class="cw-trnout">' +
      '<div class="cw-ov-head"><h3>💀 토너먼트 탈락 — ' + (mine.place ? mine.place + '위' : '') + '</h3><button class="cw-x cw-x-text" type="button" data-cw="ovclose" aria-label="닫기"><span class="cw-x-mk" aria-hidden="true">✕</span> 닫기</button></div>' +
      '<div class="cw-ov-body cw-trnout-body">' +
        '<div class="cw-trnout-hero"><span class="cw-to-ico" aria-hidden="true">💀</span><div><b>' + (rdName ? esc(rdName) + '에서 탈락' : '토너먼트 탈락') + '</b><em>최종 순위 <b>' + (mine.place || '-') + '위</b> · 패자는 즉시 탈락</em></div></div>' +
        '<div class="cw-tr-reward">' + ico('trophy') + ' 획득 보상 — ' + ico('jade') + ' 은하옥 <b>+' + fmt(rw.gems) + '</b> · ' + ico('credit') + ' 성운 크레딧 <b>+' + fmt(rw.credits) + '</b> <i class="no-tier">티어 변동 없음 (+0)</i></div>' +
        trnBracketHtml(r) +
        '<p class="cw-ov-note">' + ico('bulb') + ' 탈락했지만 남은 매치의 [👁️ 관전]으로 우승이 결정되는 순간까지 지켜볼 수 있어요. 우승자가 결정되면 최종 순위가 표시됩니다.</p>' +
        '<div class="cw-settle-acts">' +
          '<button type="button" class="cw-btn on" data-cw="ovclose">대진표에서 관전하기</button>' +
          '<button type="button" class="cw-btn danger" data-cw="trnLeave">방 나가기</button>' +
        '</div>' +
      '</div></div>';
  }
  function trnFinalHtml(r) {
    var me = meInfo(); var t = r.tournament || {};
    var rk = trnRankings(r);
    var mine = rk.filter(function (x) { return x.uid === (me && me.id); })[0] || { place: 0 };
    var champ = t.champion || (rk[0] && rk[0].uid) || '';
    var champNick = trnNickOf(r, champ);
    var iWon = !!(me && champ === me.id);
    var isHost = r.host === (me && me.id);
    var rw = trnRewardOf(mine.place || 5);
    var rows = rk.map(function (x) {
      var rwI = trnRewardOf(x.place || 5);
      return '<li class="pl-' + (x.place || 0) + (x.uid === (me && me.id) ? ' me' : '') + '">' +
        '<em class="rk">' + (x.place || '-') + '</em>' +
        '<b>' + esc(x.nick) + (x.uid === (me && me.id) ? ' <i>(나)</i>' : '') + '</b>' +
        (x.place === 1 ? '<span class="tag win">🏆 우승</span>' : (x.place === 2 ? '<span class="tag second">준우승</span>' : (x.place === 3 ? '<span class="tag semi">4강</span>' : '<span class="tag dim">참가</span>'))) +
        '<span class="rw">' + ico('jade') + ' +' + fmt(rwI.gems) + ' · ' + ico('credit') + ' +' + fmt(rwI.credits) + '</span>' +
      '</li>';
    }).join('');
    return '<div class="cw-trnfinal' + (iWon ? ' champion' : '') + '">' +
      '<div class="cw-ov-head"><h3>' + ico('trophy') + ' 토너먼트 최종 순위</h3><button class="cw-x cw-x-text" type="button" data-cw="ovclose" aria-label="닫기"><span class="cw-x-mk" aria-hidden="true">✕</span> 닫기</button></div>' +
      '<div class="cw-ov-body cw-trnfinal-body">' +
        '<div class="cw-tf-hero">' +
          '<span class="cw-tf-trophy" aria-hidden="true">🏆</span>' +
          '<p class="cw-tf-kick">' + (iWon ? 'CHAMPION' : 'TOURNAMENT RESULT') + '</p>' +
          '<h4 class="cw-tf-title">' + (iWon ? '우승! <b>' + esc(champNick) + '</b>' : (mine.place ? mine.place + '위 · ' + esc(trnNickOf(r, (me || {}).id)) : '')) + '</h4>' +
          '<p class="cw-tf-sub">' + (iWon ? '토너먼트 서바이벌 최후의 1인 — 최종 우승을 차지했습니다!' : '우승자 <b>' + esc(champNick) + '</b> · 내 최종 순위 ' + (mine.place || '-') + '위') + '</p>' +
        '</div>' +
        '<ol class="cw-tr-rank">' + rows + '</ol>' +
        '<div class="cw-tr-reward">내 보상 — ' + ico('jade') + ' 은하옥 <b>+' + fmt(rw.gems) + '</b> · ' + ico('credit') + ' 성운 크레딧 <b>+' + fmt(rw.credits) + '</b> <i class="no-tier">티어 변동 없음 (+0)</i></div>' +
        trnBracketHtml(r) +
        '<div class="cw-settle-acts">' +
          (isHost ? '<button type="button" class="cw-go" data-cw="trnAgain">🔄 다시 토너먼트</button>' : '<span class="cw-tf-wait">방장이 [다시 토너먼트]를 누르면 새 대진표로 다시 시작합니다</span>') +
          '<button type="button" class="cw-btn" data-cw="trnLeave">나가기</button>' +
        '</div>' +
      '</div></div>';
  }

  /* ── 1:1 관전/대결 재생 뷰어 ───────────────────────────────────────────── */
  function trnDuelCardHtml(uid, u) {
    var rm = ROLE_META[u.role] || ROLE_META.dealer;
    var el = ELEMENT_FALLBACK[u.element] || { name: '' };
    return '<div class="cw-duel-card" data-du="' + esc(uid) + '" style="--ec:' + esc(u.color || '#8fd4ff') + '">' +
      '<span class="cw-duel-art">' + artHtml(CARD(u.cardId), 'cw-duel-img') + '</span>' +
      '<span class="cw-duel-name">' + esc(u.name || cardName(u.cardId)) + (u.star > 1 ? ' <b>★' + u.star + '</b>' : '') + '</span>' +
      '<span class="cw-duel-role">' + esc(rm.name) + (el.name ? ' · ' + esc(el.name) : '') + '</span>' +
      '<span class="cw-duel-hp"><i data-dhp="' + esc(uid) + '" style="width:100%"></i></span>' +
      '<span class="cw-duel-mana"><i data-dmana="' + esc(uid) + '" style="width:0%"></i></span>' +
    '</div>';
  }
  function trnDuelHtml(cfg) {
    var m = cfg.match;
    var aN = trnNickOf(cfg.room, m.a), bN = trnNickOf(cfg.room, m.b);
    var dA = cfg.deckA.units || [], dB = cfg.deckB.units || [];
    function row(list, tag) {
      return list.map(function (u, i) { return trnDuelCardHtml(tag + ':' + (u.uid || ('u' + i)), u); }).join('');
    }
    return '<div class="cw-duel' + (cfg.view === 'mine' ? ' mine' : ' watch') + '" role="dialog" aria-modal="true" aria-label="토너먼트 1:1 전투">' +
      '<div class="cw-duel-top">' +
        '<span class="cw-duel-tag">🏆 ' + esc(cfg.round.name || '') + ' · 매치 ' + (cfg.matchIdx + 1) + (cfg.view === 'watch' ? ' · 👁️ 관전' : '') + '</span>' +
        '<span class="cw-duel-round">라운드 <b id="cwDuelRound">0</b> / ' + cfg.duel.limit + '</span>' +
        '<span class="cw-duel-btns">' +
          '<button type="button" class="cw-btn sm spd' + (cfg.speed === 1 ? ' on' : '') + '" data-cw="duelSpd" data-spd="1">1×</button>' +
          '<button type="button" class="cw-btn sm spd' + (cfg.speed === 2 ? ' on' : '') + '" data-cw="duelSpd" data-spd="2">2×</button>' +
          '<button type="button" class="cw-btn sm" data-cw="duelSkip">' + ico('next') + ' 결과 보기</button>' +
          (cfg.view === 'watch' ? '<button type="button" class="cw-btn sm" data-cw="duelClose">닫기</button>' : '') +
        '</span>' +
      '</div>' +
      '<div class="cw-duel-arena" id="cwDuelArena">' +
        '<div class="cw-duel-side a"><h4><span>' + ico('sword') + '</span> <b>' + esc(aN) + '</b><em>' + dA.length + '명</em></h4><div class="cw-duel-row">' + row(dA, 'A') + '</div></div>' +
        '<div class="cw-duel-mid"><span class="cw-duel-vs" aria-hidden="true">VS</span><span class="cw-duel-log" id="cwDuelLog" aria-live="polite">전투 준비…</span><span class="cw-duel-result" id="cwDuelResult" hidden></span></div>' +
        '<div class="cw-duel-side b"><h4><span>' + ico('sword') + '</span> <b>' + esc(bN) + '</b><em>' + dB.length + '명</em></h4><div class="cw-duel-row">' + row(dB, 'B') + '</div></div>' +
      '</div>' +
      '<div class="cw-duel-foot"><span id="cwDuelMsg">자동 전투 — 마나가 100이 되면 스킬이 자동으로 발동합니다</span>' +
        '<span class="cw-duel-done" id="cwDuelDone" hidden><button type="button" class="cw-go sm" data-cw="duelDone">' + (cfg.view === 'mine' ? '계속' : '관전 종료') + '</button></span>' +
      '</div>' +
    '</div>';
  }
  function trnStopDuelTimer() { if (trnDuel && trnDuel.timer) { clearTimeout(trnDuel.timer); trnDuel.timer = null; } }
  function trnHideDuel() {
    if (trnDuel && trnDuel.timer) clearTimeout(trnDuel.timer);
    trnDuel = null;
    var h = document.getElementById('cwArena');
    if (h) { h.hidden = true; h.innerHTML = ''; h.className = 'cw-arena-host'; }
  }
  function trnStartDuelView(cfg) {
    trnStopDuelTimer();
    var host = arenaHostEl();
    if (host && !host.__cwAct) { host.__cwAct = true; host.addEventListener('click', onDelegated); }
    host.hidden = false; host.className = 'cw-arena-host on';
    var map = {};
    (cfg.deckA.units || []).forEach(function (u, i) { map['A:' + (u.uid || ('u' + i))] = u.name || cardName(u.cardId); });
    (cfg.deckB.units || []).forEach(function (u, i) { map['B:' + (u.uid || ('u' + i))] = u.name || cardName(u.cardId); });
    trnDuel = { room: cfg.room, t: cfg.t, round: cfg.round, roundNo: cfg.roundNo, match: cfg.match, matchIdx: cfg.matchIdx,
      deckA: cfg.deckA, deckB: cfg.deckB, duel: cfg.duel, view: cfg.view, onDone: cfg.onDone,
      ev: cfg.duel.events, pos: 0, speed: 1, finished: false, names: map, timer: null,
      aNick: trnNickOf(cfg.room, cfg.match.a), bNick: trnNickOf(cfg.room, cfg.match.b) };
    host.innerHTML = trnDuelHtml(cfg);
    cwSfx('round');
    trnDuel.timer = setTimeout(trnDuelStep, 480);
  }
  function trnDuelApply(host, d, e) {
    function bar(attr, uid, pct) { var el = host.querySelector('[' + attr + '="' + uid + '"]'); if (el) el.style.width = Math.max(0, Math.min(100, pct)) + '%'; }
    function card(uid) { return host.querySelector('[data-du="' + uid + '"]'); }
    var log = host.querySelector('#cwDuelLog');
    function say(html) { if (log) log.innerHTML = html; }
    function nm(uid) { return esc((d.names && d.names[uid]) || uid); }
    if (e.t === 'round') { var rEl = host.querySelector('#cwDuelRound'); if (rEl) rEl.textContent = e.n; say('⚔️ <b>라운드 ' + e.n + '</b> 시작'); return; }
    if (e.t === 'mana') { bar('data-dmana', e.du, (e.mana || 0)); return; }
    if (e.t === 'hit') {
      bar('data-dhp', e.du, e.mhp ? (e.hp / e.mhp) * 100 : 0);
      var dst = card(e.du);
      if (dst) { dst.classList.add(e.crit ? 'is-crit' : 'is-hit'); if (e.dead) dst.classList.add('is-dead'); (function (c0) { setTimeout(function () { if (c0) c0.classList.remove('is-hit', 'is-crit'); }, 260); })(dst); }
      if (e.crit) { var src = card(e.su); if (src) { src.classList.add('is-cast'); (function (c1) { setTimeout(function () { if (c1) c1.classList.remove('is-cast'); }, 300); })(src); } }
      say((e.skill ? '✨ ' : '') + '<b>' + nm(e.su) + '</b> → <b>' + nm(e.du) + '</b> <em class="' + (e.crit ? 'crit' : '') + '">−' + fmt(e.dmg) + '</em>' + (e.crit ? ' 💥' : '') + (e.dead ? ' ☠️' : ''));
      return;
    }
    if (e.t === 'heal') { bar('data-dhp', e.du, e.mhp ? (e.hp / e.mhp) * 100 : 0); say('💚 <b>' + nm(e.su) + '</b> → <b>' + nm(e.du) + '</b> +' + fmt(e.dmg)); return; }
    if (e.t === 'cast') { var c2 = card(e.su); if (c2) { c2.classList.add('is-cast'); (function (c3) { setTimeout(function () { if (c3) c3.classList.remove('is-cast'); }, 420); })(c2); } say('✨ <b>' + nm(e.su) + '</b> 스킬 발동!'); return; }
    if (e.t === 'buff') { var c4 = card(e.du); if (c4) { c4.classList.add('is-buff'); (function (c5) { setTimeout(function () { if (c5) c5.classList.remove('is-buff'); }, 420); })(c4); } say('🔺 <b>' + nm(e.du) + '</b> 공격 강화'); return; }
  }
  function trnDuel_speed() { return trnDuel ? trnDuel.speed : 1; }
  function trnDuelStep() {
    var d = trnDuel; if (!d || d.finished) return;
    var host = arenaHostEl(); if (!host) return;
    var per = d.speed === 2 ? 115 : 230;
    var roundPause = d.speed === 2 ? 220 : 520;
    var guard = 0;
    while (d.pos < d.ev.length && guard++ < 40) {
      var e = d.ev[d.pos++];
      if (e.t === 'end') { d.pos = d.ev.length; trnDuelFinish(); return; }
      trnDuelApply(host, d, e);
      if (e.t === 'round') { d.timer = setTimeout(trnDuelStep, roundPause); return; }
      if (e.t === 'hit' || e.t === 'heal' || e.t === 'cast' || e.t === 'buff') { d.timer = setTimeout(trnDuelStep, e.t === 'cast' ? per + 80 : per); return; }
    }
    if (d.pos >= d.ev.length) { trnDuelFinish(); return; }
    d.timer = setTimeout(trnDuelStep, per);
  }
  function trnDuelSkip() {
    var d = trnDuel; if (!d) return;
    trnStopDuelTimer();
    var host = arenaHostEl(); if (!host) return;
    while (d.pos < d.ev.length) {
      var e = d.ev[d.pos++];
      if (e.t === 'end') break;
      trnDuelApply(host, d, e);
    }
    d.pos = d.ev.length;
    trnDuelFinish();
  }
  function trnDuelFinish() {
    var d = trnDuel; if (!d || d.finished) return;
    d.finished = true; trnStopDuelTimer();
    var host = arenaHostEl(); if (!host) return;
    var winSide = d.duel.winner;
    var m = d.match;
    var winUid = winSide === 'A' ? m.a : m.b;
    var winNick = winSide === 'A' ? d.aNick : d.bNick;
    var loseNick = winSide === 'A' ? d.bNick : d.aNick;
    var resEl = host.querySelector('#cwDuelResult');
    if (resEl) { resEl.hidden = false; resEl.innerHTML = '<b>🏆 ' + esc(winNick) + '</b> 승리! <em>' + d.duel.rounds + '라운드 · ' + esc(loseNick) + ' 탈락</em>'; }
    var doneEl = host.querySelector('#cwDuelDone'); if (doneEl) doneEl.hidden = false;
    var rb = host.querySelector('#cwDuelRound'); if (rb) rb.textContent = d.duel.rounds;
    var msg = host.querySelector('#cwDuelMsg'); if (msg) msg.textContent = '전투 종료 — ' + winNick + ' 승리 (' + d.duel.rounds + '라운드)';
    var me = meInfo();
    var mine = !!(me && (m.a === me.id || m.b === me.id));
    if (d.view === 'mine' && mine) sfx(winUid === me.id ? 'win' : 'lose'); else sfx('win');
    host.classList.add('is-finished');
  }
  function trnCloseDuel(callDone) {
    var d = trnDuel;
    if (!d) { trnHideDuel(); return; }
    var cb = d.onDone;
    trnHideDuel();
    if (callDone && cb) { try { cb(); } catch (e) {} }
    setTimeout(function () { if (roomCode && mode === 'room') roomPollOnce(); }, 70);
  }
  function trnPlayMatch(r, roundNo, matchIdx, view, doneCb) {
    var t = r.tournament; var rd = t && t.rounds && t.rounds[roundNo];
    var m = rd && rd.matches && rd.matches[matchIdx];
    if (!m) { if (doneCb) doneCb(); return; }
    var decks = (r.trnDecks && r.trnDecks[roundNo]) || {};
    var dA = decks[m.a], dB = decks[m.b];
    if (!dA || !dB || !(dA.units || []).length || !(dB.units || []).length) { if (doneCb) doneCb(); return; }
    var seed = m.seed || trnMatchSeed(t.id, roundNo, matchIdx);
    var duel = simulateDuel(dA.units, dB.units, seed);
    trnStartDuelView({ room: r, t: t, round: rd, roundNo: roundNo, match: m, matchIdx: matchIdx, deckA: dA, deckB: dB, duel: duel, view: view, onDone: doneCb });
  }
  function trnWatchMatch(roundNo, matchIdx) {
    var r = (isTournActive() && room && room.tournament) ? room : (specState && specState.room);
    if (!r || !r.tournament) return;
    var rd = r.tournament.rounds && r.tournament.rounds[roundNo]; var m = rd && rd.matches && rd.matches[matchIdx]; if (!m) return;
    var decks = (r.trnDecks && r.trnDecks[roundNo]) || {};
    var dA = decks[m.a], dB = decks[m.b];
    if (!dA || !dB || !(dA.units || []).length || !(dB.units || []).length) { toast('양쪽 준비가 끝나야 관전할 수 있어요.', 'warn'); return; }
    var seed = m.seed || trnMatchSeed(r.tournament.id, roundNo, matchIdx);
    var duel = simulateDuel(dA.units, dB.units, seed);
    trnStartDuelView({ room: r, t: r.tournament, round: rd, roundNo: roundNo, match: m, matchIdx: matchIdx, deckA: dA, deckB: dB, duel: duel, view: 'watch', onDone: null });
  }

  /* ── 인게임 상단 바 · 스트립 ───────────────────────────────────────────── */
  function trnBarInner() {
    if (!isTournActive()) return '';
    var r = room, t = r.tournament; if (!t) return '';
    var me = meInfo(); var rd = trnRoundOf(r);
    var found = trnFindMyMatch(r, me && me.id);
    var roundNo = Math.max(0, Math.min((t.rounds || []).length - 1, Math.floor(Number(t.roundNo) || 0)));
    var myDeck = trnDeckReady(r, roundNo, me && me.id);
    var vs = '';
    if (t.phase === 'done') vs = '<em class="st">🏆 토너먼트 종료 — 최종 순위 확인</em>';
    else if (!found) vs = '<em class="st">다음 대진 대기 중…</em>';
    else if (found.m.status === 'bye') vs = '<em class="st">🎫 부전승 — 다음 라운드 진출</em>';
    else if (found.m.status === 'done') vs = '<em class="st">' + (found.m.winner === (me && me.id) ? '🎉 승리!' : '💀 탈락') + '</em>';
    else if (myDeck) vs = '<em class="st ready">✅ 준비 완료 — 상대 대기 중</em>';
    else vs = '<em class="st">vs <b>' + esc(trnOppOf(r, found.m, me && me.id) || '상대') + '</b> · 준비 단계</em>';
    var nxt = rd && t.rounds[roundNo + 1] ? (' → ' + t.rounds[roundNo + 1].name) : '';
    return '<span class="cw-tb-tag">' + ico('trophy') + ' 토너먼트</span>' +
      '<b class="cw-tb-round">' + esc(rd ? rd.name : '') + '</b>' +
      '<span class="cw-tb-vs">' + vs + '</span>' +
      '<span class="cw-tb-mini">' + (t.size || 0) + '인' + esc(nxt) + ' · 티어 변동 없음(+0)</span>' +
      '<button type="button" class="cw-btn sm on cw-tb-open" data-cw="trnBracketOpen">' + ico('trophy') + ' 대진표</button>';
  }
  function trnBarHtml() {
    if (!isTournActive()) return '';
    return '<div class="cw-trnbar" id="cwTrnBar">' + trnBarInner() + '</div>';
  }
  function trnStripInner(r) {
    var t = (r && r.tournament) || {}; var rd = trnRoundOf(r);
    var me = meInfo();
    var curNo = Math.max(0, Math.min((t.rounds || []).length - 1, Math.floor(Number(t.roundNo) || 0)));
    var decks = (r.trnDecks && r.trnDecks[curNo]) || {};
    var order = Object.keys(t.players || {});
    var seat = {};
    try { trnRankings(r).forEach(function (x) { seat[x.uid] = x; }); } catch (e) {}
    var html = '<span class="cw-rs-code trn">' + ico('trophy') + ' <em>토너먼트</em> <b>' + esc(roomCode || '') + '</b> · <b>' + esc(rd ? rd.name : '') + '</b></span>';
    html += order.map(function (uid) {
      var p = (r.players || {})[uid] || {};
      var nick = trnNickOf(r, uid);
      var s = seat[uid] || { place: 0, outRound: 99 };
      var stt, cls = '';
      if (s.place === 1 && t.champion === uid) { stt = '🏆 우승'; cls = ' champ'; }
      else if (p.left) { stt = '나감'; cls = ' out'; }
      else if (p.eliminated || (s.outRound != null && s.outRound !== 99)) { stt = '💀 탈락' + (s.place ? ' · ' + s.place + '위' : ''); cls = ' out'; }
      else if (decks[uid] && decks[uid].units && decks[uid].units.length) { stt = '✅ 준비 완료'; cls = ' on'; }
      else { stt = '준비 중'; }
      return '<span class="cw-rs-p' + cls + (me && uid === me.id ? ' me' : '') + '">' +
        '<b>' + esc(nick) + '</b>' +
        '<em class="stt ' + (cls === ' on' || cls === ' champ' ? 'on' : 'off') + '">' + stt + '</em></span>';
    }).join('');
    return html;
  }
  function specPaintTourn(r) {
    var sp = specState; if (!sp) return;
    var host = sp.el ? sp.el.querySelector('#cwSpecRoot') : null;
    if (!host) return;
    var t = r.tournament || {}; var rd = trnRoundOf(r);
    var pls = r.players || {};
    var rows = Object.keys(pls).map(function (uid) {
      var p = pls[uid] || {};
      return '<span class="cw-spec-trow"><b>' + esc(p.nick || uid) + (p.uid === r.host ? ' 👑' : '') + '</b>' +
        (p.trnChampion ? '<em class="stt on">🏆 우승</em>' : ((p.eliminated || p.left) ? '<em class="stt off">' + (p.left ? '나감' : '탈락') + '</em>' : '<em class="stt on">생존</em>')) + '</span>';
    }).join('');
    host.innerHTML = '<div class="cw-spec cw-spec-trn">' +
      '<div class="cw-spec-head"><span class="cw-spec-tag ' + (r.status === 'playing' ? 'live' : 'wait') + '">' + (r.status === 'playing' ? '● LIVE — 토너먼트 진행 중' : '대기실 — 곧 시작') + '</span>' +
        '<span>방 코드 <b>' + esc(sp.code) + '</b></span><span>방장 ' + esc(r.hostNick || r.host || '') + '</span>' +
        '<span class="cw-spec-tag trn">🏆 토너먼트' + (rd ? ' · ' + esc(rd.name) : '') + '</span><span>' + Object.keys(pls).length + '명</span></div>' +
      (t.rounds && t.rounds.length ? trnBracketHtml(r, { spec: true }) : '<p class="cw-spec-msg">아직 대진표가 만들어지지 않았어요.</p>') +
      '<div class="cw-spec-list trn">' + rows + '</div>' +
      '<p class="cw-spec-note">' + ico('bulb') + ' 관전 전용 화면 — 1.5초마다 새로고침 · [👁️ 관전] 버튼으로 진행 중이거나 완료된 매치를 처음부터 끝까지 볼 수 있어요. 점수 · 기록에 영향을 주지 않아요.</p>' +
      '<div class="cw-spec-actions"><button type="button" class="cw-btn" data-cw="specClose" data-close="1">닫기</button></div>' +
    '</div>';
  }

  /* ── 친구 방 — 게임 화면 상단 실시간 현황 스트립 ───────────────────────── */
  function roomStripInner(list, me) {
    var html = '<span class="cw-rs-code">' + ico('users') + ' <em>친구 방</em> <b>' + esc(roomCode || '') + '</b></span>';
    html += list.map(function (p, i) {
      var hp = Math.max(0, Math.round(p.hp || 0));
      var st = p.finished ? (p.left ? '나감' : (hp > 0 ? '완주' : '탈락')) : (hp > 0 ? '생존' : '탈락');
      var cls = (me && p.uid === me.id ? ' me' : '') + ((hp <= 0 || p.finished) ? ' out' : '') + (p.finished ? ' fin' : '');
      return '<span class="cw-rs-p' + cls + '">' +
        '<em class="rk">' + (i + 1) + '</em>' +
        '<b>' + esc(p.nick || p.uid) + '</b>' +
        (p.finished && p.grade ? gradeBadgeHtml(p.grade, 'sm') : '') +
        '<span class="hpbar"><i style="width:' + clamp(hp, 0, 100) + '%"></i></span>' +
        '<i class="hpn">HP ' + hp + '</i>' +
        '<i class="rd">' + esc(p.stage || stageLabel(p.dim, p.idx)) + '</i>' +
        '<i class="lv">Lv.' + (p.level || 1) + '</i>' +
        '<i class="sk">연승 ' + (p.streak || 0) + '</i>' +
        '<em class="stt ' + (st === '생존' ? 'on' : 'off') + '">' + st + '</em>' +
      '</span>';
    }).join('');
    return html;
  }
  function roomStripHtml() {
    if (mode !== 'room' || !room) return '';
    if (isTournRoom(room)) return '<div class="cw-roomstrip trn" id="cwRoomStrip">' + trnStripInner(room) + '</div>';
    return '<div class="cw-roomstrip" id="cwRoomStrip">' + roomStripInner(roomSortedPlayers(), meInfo()) + '</div>';
  }
  /** 🌀 v203 — 인게임 상단 변칙 룰 배지 (변칙 룰 판에서만 표시 · 오리지널 HUD 는 그대로) */
  function variantBarHtml() {
    var v = variantOf(run);
    if (!v) return '';
    var extra = '';
    if (v.id === 'freeroll') extra = ' · 무료 리롤 ' + freeRerollsLeft(run) + '회 남음';
    if (v.id === 'goldrush') extra = ' · 이자 상한 +' + (run.mods.interestCap || 5);
    return '<div class="cw-varbar" style="--vc:' + v.color + '" data-variant="' + esc(v.id) + '">' +
      '<span class="cw-varbar-tag">' + ico('swirl') + ' 변칙 룰</span>' +
      '<b class="cw-varbar-name">' + esc(v.name) + '</b>' +
      '<em class="cw-varbar-short">' + esc(v.short) + extra + '</em>' +
      '<span class="cw-varbar-note">티어 변동 없음 · 보상 중심</span>' +
    '</div>';
  }
  function updateRoomStrip() {
    var el = document.getElementById('cwRoomStrip');
    if (!el || !room) return;
    if (isTournRoom(room)) {
      var sh = trnStripInner(room);
      if (el.__h !== sh) { el.__h = sh; el.innerHTML = sh; }
      var tb = document.getElementById('cwTrnBar');
      if (tb) { var bh = trnBarInner(); if (tb.__h !== bh) { tb.__h = bh; tb.innerHTML = bh; } }
      return;
    }
    el.innerHTML = roomStripInner(roomSortedPlayers(), meInfo());
  }
  function roomResultHtml() {
    if (!room || !room.players) return '';
    var me = meInfo();
    var list = roomSortedPlayers();
    var finishedN = list.filter(function (p) { return p.finished; }).length;
    var allDone = list.length > 0 && finishedN >= list.length;
    var rows = list.map(function (p, i) {
      return '<li class="' + (me && p.uid === me.id ? 'me' : '') + (p.finished ? ' done' : '') + '">' +
        '<em class="rk">' + (i + 1) + '</em>' +
        '<b>' + esc(p.nick || p.uid) + (me && p.uid === me.id ? ' <i>(나)</i>' : '') + '</b>' +
        (p.finished && p.grade ? gradeBadgeHtml(p.grade) : '<span class="wait">플레이 중</span>') +
        '<span class="st">' + esc(p.stage || stageLabel(p.dim, p.idx)) + '</span>' +
        '<span class="hp">HP ' + Math.max(0, Math.round(p.hp || 0)) + '</span>' +
        '<span class="tg">' + (p.tierGain > 0 ? '티어 +' + p.tierGain : '티어 +0') + (p.tierExpGain ? ' · EXP +' + p.tierExpGain : '') + '</span>' +
      '</li>';
    }).join('');
    return '<div class="cw-roomrank" id="cwRoomRank">' +
      '<h4>' + ico('users') + ' 친구 방 최종 순위 <em>' + finishedN + ' / ' + list.length + ' 완료</em></h4>' +
      '<ol class="cw-rk-list">' + rows + '</ol>' +
      '<p class="cw-ov-note">' + ico('bulb') + (allDone ? ' 모든 친구가 끝났습니다 — 최종 순위입니다! (게임 등급 → 통과 노드 → 남은 HP 순)' : ' 친구들이 끝나면 순위가 자동으로 갱신됩니다.') + '</p>' +
    '</div>';
  }
  function refreshRoomResult() {
    if (!overlay || overlay.hidden) return;
    if (overlay.className.indexOf('settle') < 0) return;
    var el = overlay.querySelector('#cwRoomRank');
    if (!el) return;
    var html = roomResultHtml();
    var tmp = document.createElement('div');
    tmp.innerHTML = html;
    if (tmp.firstChild) { el.parentNode.replaceChild(tmp.firstChild, el); if (!roomRankSeen) roomRankSeen = true; }
  }

  /* ── 친구 방 화면 ─────────────────────────────────────────────────────── */
  function roomMenuHtml() {
    var listHtml;
    if (roomNear === null) {
      listHtml = '<p class="cwr-msg">' + ico('pin') + ' ' + esc(roomNearMsg || '열린 친구 방을 찾는 중…') + '</p>';
    } else if (!roomNear.length) {
      listHtml = '<p class="cwr-msg">' + ico('pin') + ' ' + esc(roomNearMsg || '지금 열려 있는 친구 방이 없어요.') + '</p>';
    } else {
      listHtml = '<ul class="cwr-near">' + roomNear.map(function (r) {
        var isPlay = r.status === 'playing';
        var rv = r.variant ? variantById(r.variant) : null;
        var btns = isPlay
          ? '<button type="button" class="cw-btn sm" data-cw="spectate:' + esc(r.code) + '">👁️ 관전</button>'
          : '<button type="button" class="cw-btn on sm" data-cw="roomJoin:' + esc(r.code) + '">입장</button>' +
            '<button type="button" class="cw-btn sm" data-cw="spectate:' + esc(r.code) + '">👁️ 관전</button>';
        return '<li class="cwr-near-row">' +
          '<span class="cd">' + esc(r.code) + '</span><b>' + esc(r.hostNick) + '</b>' +
          '<em>' + r.count + '/' + (r.max || ROOM_MAX) + '명</em>' +
          '<span class="stt ' + (isPlay ? 'playing' : 'waiting') + '">' + (isPlay ? '플레이 중' : '대기 중') + '</span>' +
          (r.tourn ? '<span class="stt tt">' + ico('trophy') + ' 토너먼트</span>' : '') +
          (rv ? '<span class="stt var">' + ico('swirl') + ' ' + esc(rv.name) + '</span>' : '') +
          '<span class="cwr-near-btn">' + btns + '</span></li>';
      }).join('') + '</ul>';
    }
    return '<header class="cwh-top">' +
        '<div class="cwh-title"><span class="cwh-logo">' + ico('users') + '</span><div><b>친구 방</b><i>일반 친구 방 · 🏆 토너먼트 서바이벌 대진표 · 어디서든 입장 · 관전</i></div></div>' +
        '<button type="button" class="cw-btn" data-cw="roomBack">' + ico('home') + ' 전용 홈으로</button>' +
      '</header>' +
      '<div class="cwh-scroll">' +
        '<div class="cwr-grid">' +
          '<section class="cwh-card cwr-create">' +
            '<h3>' + ico('plus') + ' 방 파기 (방 만들기)</h3>' +
            '<p class="cwh-note">6자리 방 코드가 만들어집니다. 일반 친구 방은 최대 ' + ROOM_MAX + '명, 🏆 토너먼트 서바이벌은 최대 ' + ROOM_MAX_TOURN + '명까지 함께 플레이합니다. 위치 권한 없이 어디서든 열 수 있어요.</p>' +
            '<div class="cwr-varsel cwr-typesel" role="group" aria-label="친구 방 종류 선택">' +
              '<span class="cwr-varsel-lb">' + ico('users') + ' 방 종류</span>' +
              '<button type="button" class="cwr-vbtn' + (roomCreateTourn ? '' : ' on') + '" data-cw="roomType" data-t="normal">' + ico('users') + ' 일반 친구 방</button>' +
              '<button type="button" class="cwr-vbtn tourn' + (roomCreateTourn ? ' on' : '') + '" data-cw="roomType" data-t="tournament">' + ico('trophy') + ' 토너먼트 서바이벌</button>' +
            '</div>' +
            (roomCreateTourn
              ? '<div class="cwr-tourninfo"><b>' + ico('trophy') + ' 토너먼트 서바이벌</b><span>최대 2~8명 · 2명 결승 / 3~4명 4강→결승 / 5~8명 8강→4강→결승 · 홀수 인원은 <b>부전승 자동 처리</b> · 매 라운드 준비 후 <b>1:1 자동 전투</b> · 패자는 즉시 탈락 · <b>티어 변동 없음(+0)</b> · 순위별 은하옥 · 성운 크레딧 보상</span></div>'
              : ('<div class="cwr-varsel" role="group" aria-label="친구 방 모드 선택">' +
                '<span class="cwr-varsel-lb">' + ico('swirl') + ' 방 모드</span>' +
                '<button type="button" class="cwr-vbtn' + (roomCreateVariant ? '' : ' on') + '" data-cw="roomVar" data-v="orig">' + ico('shield') + ' 오리지널 모드</button>' +
                '<button type="button" class="cwr-vbtn var' + (roomCreateVariant ? ' on' : '') + '" data-cw="roomVar" data-v="var">' + ico('swirl') + ' 변칙 룰 모드</button>' +
                '</div>' +
                (roomCreateVariant
                  ? variantRuleCardHtml(dailyVariant(), false) + '<p class="cwh-note">' + ico('bulb') + '<span>변칙 룰 방은 방장이 고른 오늘의 룰로 모두가 같은 판을 플레이합니다. <b>티어 · 랭킹 변동 없음</b> — 보상 중심!</span></p>'
                  : '<p class="cwh-note">' + ico('shield') + '<span><b>오리지널 모드</b> — 기존 룰 100% 그대로 · 티어 변동 있음 (최종 승리 시 HP에 따라 +1 ~ +3).</span></p>'))) +
            '<label class="cwr-toggle"><input type="checkbox" id="cwRoomPublic"' + (roomCreatePublic ? ' checked' : '') + ' data-cw="roomPublicToggle" /> <span><b>공개 방</b> — 열린 친구 방 목록에 보입니다 (끄면 코드로만 입장)</span></label>' +
            '<button type="button" class="cwh-btn primary' + (roomCreateTourn ? ' tourn' : (roomCreateVariant ? ' var' : '')) + '" data-cw="roomCreate">' + ico('plus') + '<span><b>' + (roomCreateTourn ? '🏆 토너먼트 방 만들기' : '방 만들기') + '</b><em>' + (roomCreateTourn ? '토너먼트 서바이벌 · 최대 8명 · ' : (roomCreateVariant ? ('변칙 룰 [' + dailyVariant().name + '] · ') : '오리지널 · ')) + '6자리 코드 생성</em></span></button>' +
          '</section>' +
          '<section class="cwh-card cwr-find">' +
            '<h3>' + ico('search') + ' 방 찾아서 들어가기</h3>' +
            '<div class="cwr-near-head"><b>열린 친구 방 — 어디서든 입장</b><button type="button" class="cw-btn sm" data-cw="roomRefresh">' + ico('refresh') + ' 새로고침</button></div>' +
            listHtml +
            '<div class="cwr-codebox">' +
              '<input id="cwRoomCodeInput" class="cwr-codein" type="text" inputmode="text" autocomplete="off" autocapitalize="characters" maxlength="6" placeholder="6자리 방 코드" aria-label="방 코드" />' +
              '<button type="button" class="cw-btn on" data-cw="roomJoinCode">' + ico('next') + ' 코드로 입장</button>' +
            '</div>' +
            '<p class="cwh-note">' + ico('bulb') + '<span><b>거리 제한 없이</b> 어디서든 열린 공개 방 목록에서 바로 입장하거나, <b>방 코드</b>만 알면 비공개 방에도 들어갈 수 있어요. (위치 권한 필요 없음) 플레이 중인 방은 <b>👁️ 관전</b>으로 실시간 현황을 구경할 수 있어요.</span></p>' +
          '</section>' +
        '</div>' +
      '</div>' +
      '<div class="cw-overlay" id="cwOverlay" hidden></div>';
  }
  function roomWaitingHtml() {
    var me = meInfo();
    var isHost = room.host === (me && me.id);
    var tournW = isTournRoom(room);
    var waitMax = tournW ? ROOM_MAX_TOURN : ROOM_MAX;
    var list = roomSortedPlayers();
    var allReady = list.every(function (p) { return p.uid === room.host || p.ready; });
    var rows = list.map(function (p) {
      var host = p.uid === room.host;
      var mine = me && p.uid === me.id;
      return '<li class="' + (host ? 'host' : '') + (mine ? ' me' : '') + (p.ready ? ' ready' : '') + '">' +
        '<span class="av">' + esc(String(p.nick || p.uid).slice(0, 1)) + '</span>' +
        '<b>' + esc(p.nick || p.uid) + (mine ? ' <i>(나)</i>' : '') + '</b>' +
        (host ? '<em class="tag host">' + ico('crown') + ' 방장</em>' : '') +
        '<em class="tag ' + (p.ready ? 'ok' : 'wait') + '">' + (p.ready ? ico('check') + ' 준비 완료' : ico('clock') + ' 준비 대기') + '</em>' +
      '</li>';
    }).join('');
    var acts;
    if (isHost && tournW) {
      var canT = list.length >= 2;
      acts = '<button type="button" class="cwh-btn primary tourn" data-cw="roomStart"' + (canT ? '' : ' disabled') + '>' + ico('trophy') + '<span><b>🏆 토너먼트 시작</b><em>' + (canT ? ('참가자 ' + list.length + '명 — 시드를 섞어 ' + (list.length === 2 ? '결승' : (list.length <= 4 ? '4강 → 결승' : '8강 → 4강 → 결승')) + ' 대진표를 만듭니다') : '2명 이상 모여야 시작할 수 있어요 (현재 ' + list.length + '명)') + '</em></span></button>';
    } else if (isHost) {
      acts = '<button type="button" class="cwh-btn primary" data-cw="roomStart"' + (allReady ? '' : ' disabled') + '>' + ico('gamepad') + '<span><b>게임 시작</b><em>' + (allReady ? '모두 준비됐어요 — 같은 판을 시작합니다' : '모든 친구가 준비하면 시작할 수 있어요') + '</em></span></button>';
    } else {
      var mineP = room.players && me ? room.players[me.id] : null;
      var ready = !!(mineP && mineP.ready);
      acts = '<button type="button" class="cwh-btn ' + (ready ? '' : 'primary') + '" data-cw="roomReady">' + ico(ready ? 'check' : 'tap') + '<span><b>' + (ready ? '준비 취소' : '준비 완료') + '</b><em>' + (ready ? '방장이 시작하기를 기다리는 중' : '준비를 누르면 방장이 시작할 수 있어요') + '</em></span></button>';
    }
    var rvRule = room.variant ? (variantById(room.variant) || dailyVariant()) : null;
    return '<header class="cwh-top">' +
        '<div class="cwh-title"><span class="cwh-logo">' + (tournW ? ico('trophy') : ico('users')) + '</span><div><b>' + (tournW ? '🏆 토너먼트 서바이벌 대기실' : '친구 방 대기실') + '</b><i>방 코드 ' + esc(roomCode) + ' · ' + list.length + ' / ' + waitMax + '명 · ' + (tournW ? '토너먼트 서바이벌 · 티어 변동 없음(+0)' : (rvRule ? ('🌀 변칙 룰 · ' + esc(rvRule.name)) : '오리지널 모드')) + '</i></div></div>' +
        '<button type="button" class="cw-btn exit" data-cw="roomLeave">' + '<span aria-hidden="true">✕</span> 방 나가기</button>' +
      '</header>' +
      '<div class="cwh-scroll">' +
        '<section class="cwh-card cwr-wait">' +
          '<div class="cwr-codebig"><em>친구에게 알려 줄 방 코드</em><b>' + esc(roomCode) + '</b><button type="button" class="cw-btn on sm cwr-copy" data-cw="roomCopy">' + ico('clipboard') + ' 방 코드 복사</button><span>같은 코드를 입력하거나, 열린 친구 방 목록에서도 입장할 수 있어요' + (room.isPublic === false ? ' (비공개 방 — 코드로만 입장)' : '') + '</span></div>' +
          (tournW
            ? '<div class="cwr-tourninfo wait"><b>' + ico('trophy') + ' 토너먼트 서바이벌 대기실</b><span>' + list.length + '명 참가 중 (최대 ' + ROOM_MAX_TOURN + '명) · ' +
                (list.length <= 1 ? '2명 이상 모이면 시작' : (list.length === 2 ? '결승 1매치' : (list.length <= 4 ? '4강 → 결승' : '8강 → 4강 → 결승'))) +
                ' · 홀수/비정원 인원은 부전승 자동 처리 · 시작하면 시드를 섞어 대진표를 만들고, 매 라운드 [준비 완료] 후 1:1 자동 전투로 승부를 가립니다 · <b>티어 변동 없음(+0)</b></span></div>'
            : (rvRule
              ? variantRuleCardHtml(rvRule, false) + '<p class="cwh-warn">' + ico('warn') + ' 변칙 룰 방 — <b>티어 · 랭킹 변동 없음</b> · 보상 중심 모드입니다.</p>'
              : '<p class="cwh-note">' + ico('shield') + '<span><b>오리지널 모드</b> — 기존 룰 100% · 최종 승리 시 티어 EXP +1 ~ +3.</span></p>')) +
          '<h3>' + ico('users') + ' 참가자 <em>' + list.length + ' / ' + waitMax + '</em></h3>' +
          '<ul class="cwr-players">' + rows + '</ul>' +
          '<div class="cwr-acts">' + acts + '</div>' +
          '<p class="cwh-note">' + ico('bulb') + (tournW
            ? ' 방장이 [🏆 토너먼트 시작]을 누르면 참가자가 시드로 셔플되어 대진표가 만들어집니다. 패자는 즉시 탈락하고 최후의 1인이 남을 때까지 1:1 자동 전투가 이어집니다 — 진행 중인 매치는 [👁️ 관전]으로 끝까지 지켜볼 수 있어요!'
            : ' 방장이 시작하면 모두 같은 상점 · 같은 라운드의 판을 시작합니다. 게임 화면 위쪽에서 친구들의 실시간 HP · 라운드 · 연승을 보며 경쟁하세요!') + '</p>' +
        '</section>' +
      '</div>' +
      '<div class="cw-overlay" id="cwOverlay" hidden></div>';
  }
  function renderRoom() {
    if (!root) return;
    root.classList.add('cw-home');
    root.classList.remove('tut-on');
    root.innerHTML = (room && roomCode && room.status === 'waiting') ? roomWaitingHtml() : roomMenuHtml();
    overlay = $('#cwOverlay');
    tutEl = null;
    bindActions();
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
    /* 🖥 v195 — 진짜 전체화면 고정 레이어 + 배경 홈 스크롤 완전 잠금 */
    (document.body || panel).appendChild(root);
    try { document.documentElement.classList.add('cw-open'); if (document.body) document.body.classList.add('cw-open'); } catch (e) {}
    var modal = root.closest ? root.closest('.modal') : null;
    if (modal) modal.classList.add('is-battle');
    reloadRun();
    trnHideDuel(); trnResetUi();
    mode = 'solo';
    screen = 'lobby';
    /* 🎵 v190 — 화폐전쟁 전용 BGM 으로 전환 (홈/도약 BGM 과 겹치지 않게 홈 BGM 은 정지) */
    try {
      if (global.Sound) {
        if (global.Sound.titleBgm) global.Sound.titleBgm.stop(0.45);
        if (global.Sound.bgmStop) { try { global.Sound.bgmStop('home', 0.45); } catch (e) {} }
        if (global.Sound.cwBgm) global.Sound.cwBgm.start();
      }
    } catch (e) {}
    render();
  }
  function teardown() {
    /* 🎵 v190 — 화폐전쟁 BGM 정지 (홈 BGM 복귀는 app.js 의 syncMainBgm 이 맡습니다) */
    try { if (global.Sound && global.Sound.cwBgm) global.Sound.cwBgm.stop(0.45); } catch (e) {}
    clearTimers();
    stopRoomPoll();
    cancelRoomSync();
    trnHideDuel(); trnResetUi();
    stopSpectate();
    if (mode === 'room' && roomCode) leaveRoom(false);
    if (mode === 'room' && run && !run.__settled) { mode = 'solo'; run = null; }
    roomCode = null; room = null;
    bumpPresence();
    clearTimeout(tutSyncT);
    clearDragMarks();
    battle = null;
    pendingEquipRelic = null;
    screen = 'lobby'; mode = 'solo';
    if (root) {
      var modal = root.closest ? root.closest('.modal') : null;
      if (modal) modal.classList.remove('is-battle');
      if (root.parentNode) root.parentNode.removeChild(root);
    }
    root = null; overlay = null; tutEl = null; panelEl = null;
    /* 🔓 v195 — 화폐전쟁을 나가면 배경 홈 스크롤 잠금 해제 */
    try { document.documentElement.classList.remove('cw-open'); if (document.body) document.body.classList.remove('cw-open'); } catch (e) {}
    if (typeof document !== 'undefined' && document.body) document.body.classList.remove('cw-tut-body');
  }
  /** 🚪 중간 나가기 — 저장하고 나갈지 / 포기하고 결산할지 */
  function askExit() {
    if (!run || run.phase === 'settled') { goLobby(); return; }
    if (isTournActive()) {
      openOverlay(
        '<div class="cw-ov-head"><h3>' + ico('trophy') + ' 토너먼트 나가기</h3><button class="cw-x cw-x-text" type="button" data-cw="ovclose" aria-label="닫기"><span class="cw-x-mk" aria-hidden="true">✕</span> 닫기</button></div>' +
        '<div class="cw-ov-body">' +
          '<p class="cw-ov-note">' + ico('bulb') + '<span>토너먼트에서 나가면 <b>기권</b> 처리됩니다 (티어 변동 없음 · 진행 중인 대결은 상대 승리).</span></p>' +
          '<div class="cw-exit-opts">' +
            '<button type="button" class="cw-exit-opt save" data-cw="ovclose"><i>' + ico('sword') + '</i><b>계속 플레이</b><p>토너먼트를 계속 진행합니다.</p><span>돌아가기</span></button>' +
            '<button type="button" class="cw-exit-opt giveup" data-cw="trnLeave"><i>' + ico('flag') + '</i><b>기권하고 나가기</b><p>토너먼트에서 나가고 전용 홈으로 돌아갑니다.</p><span>기권 · 나가기</span></button>' +
          '</div>' +
        '</div>', 'exit');
      return;
    }
    if (mode === 'room') {
      var clearedR = run.nodesCleared || 0;
      openOverlay(
        '<div class="cw-ov-head"><h3>' + ico('home') + ' 친구 방 나가기</h3><button class="cw-x cw-x-text" type="button" data-cw="ovclose" aria-label="닫기"><span class="cw-x-mk" aria-hidden="true">✕</span> 닫기</button></div>' +
        '<div class="cw-ov-body">' +
          '<p class="cw-ov-note">' + ico('bulb') + ' 친구 방에서 나가면 이번 판은 <b>중도 포기</b>로 결산됩니다 (등급 · 티어 +0).</p>' +
          '<div class="cw-exit-opts">' +
            '<button type="button" class="cw-exit-opt save" data-cw="ovclose"><i>' + ico('sword') + '</i><b>계속 플레이</b><p>친구들과 계속 경쟁합니다.</p><span>돌아가기</span></button>' +
            '<button type="button" class="cw-exit-opt giveup" data-cw="exitGiveUp"><i>' + ico('flag') + '</i><b>기권하고 나가기</b><p>' + clearedR + '라운드 통과 기준으로 결산하고 방을 나갑니다.</p><span>기권 · 결산</span></button>' +
          '</div>' +
        '</div>', 'exit');
      return;
    }
    var cleared = run.nodesCleared || 0;
    var gems = 30 + cleared * 4 + (run.dimsCleared || 0) * 50;
    openOverlay(
      '<div class="cw-ov-head"><h3>' + ico('home') + ' 나가기</h3><button class="cw-x cw-x-text" type="button" data-cw="ovclose" aria-label="닫기"><span class="cw-x-mk" aria-hidden="true">✕</span> 닫기</button></div>' +
      '<div class="cw-ov-body">' +
        '<p class="cw-ov-note">' + ico('bulb') + ' 지금 나가도 <b>진행은 그대로 저장</b>됩니다. 이어서 하려면 [잠깐 나갔다 오기]를 누르세요.</p>' +
        '<div class="cw-exit-opts">' +
          '<button type="button" class="cw-exit-opt save" data-cw="exitStay">' +
            '<i>' + ico('save') + '</i><b>잠깐 나갔다 오기</b>' +
            '<p>지금 보드 · 골드 · 장비 · 증강체를 저장하고 나갑니다. 다시 들어오면 <b>이어서</b> 진행해요.</p>' +
            '<span>진행 저장</span></button>' +
          '<button type="button" class="cw-exit-opt giveup" data-cw="exitGiveUp">' +
            '<i>' + ico('flag') + '</i><b>이번 판 포기</b>' +
            '<p>보상 없이 즉시 종료합니다 — <b>은하옥 0 · 성운 크레딧 0 · 티어 변동 없음</b>. 보상은 3-7 최종 클리어(남은 HP 1 이상) 때만!</p>' +
            '<span>보상 없음 · 즉시 종료</span></button>' +
        '</div>' +
        '<div class="cw-exit-foot"><button type="button" class="cw-btn on" data-cw="ovclose">계속 플레이</button></div>' +
      '</div>', 'exit');
  }
  function exitStay() {
    if (run) { run.phase = 'map'; saveRun(true); }
    closeOverlay();
    screen = 'lobby';
    render();
    toast(ico('save') + ' 진행을 저장했어요 — 전용 홈의 [이어하기]로 계속할 수 있어요', 'gold');
  }
  function exitGiveUp() {
    if (isTournActive()) { trnForfeitLeave(); return; }
    doSettle();     // 중도 포기 — 결산 화면(게임 등급 · 티어 +0)으로
  }
  /** 전용 홈으로 복귀 */
  function goLobby() {
    closeOverlay();
    if (mode === 'room') { leaveRoom(false); mode = 'solo'; run = null; }
    reloadRun();
    screen = 'lobby';
    render();
  }
  /** 전용 홈 닫기 — 돈 벌기 모달을 닫고 홈으로 */
  function lobbyClose() {
    var b = BR();
    teardown();
    if (b && b.closeModal) { try { b.closeModal(); } catch (e) {} }
    if (b && b.renderHome) { try { b.renderHome(); } catch (e) {} }
  }
  /** 🎮 솔로 플레이 (AI) 시작 — 첫 입장이면 튜토리얼과 함께 */
  function soloStart(fresh) {
    mode = 'solo';
    if (fresh || !run || run.__settled) {
      run = newRun({ tutorial: !cwState().seenTut });
      tutStepAt = Date.now();
      saveRun(true);
    }
    screen = 'game';
    render();
    if (run.tutorial && run.tutStep) {
      T(function () { if (run && run.tutorial) renderTutorial(); }, 320);
    }
  }
  function soloContinue() {
    if (!run || run.__settled) { soloStart(true); return; }
    mode = 'solo';
    screen = 'game';
    render();
    if (run.tutorial && run.tutStep) {
      T(function () { if (run && run.tutorial) renderTutorial(); }, 320);
    }
  }
  /** 🌀 v203 변칙 룰 모드 시작 — 오늘(KST)의 변칙 룰로 새 판 (티어 · 랭킹 미반영) */
  function soloStartVariant(ruleId) {
    var v = variantById(ruleId) || dailyVariant();
    mode = 'solo';
    run = newRun({ tutorial: false, variant: v.id });
    tutStepAt = Date.now();
    saveRun(true);
    screen = 'game';
    render();
    toast('🌀 변칙 룰 모드 시작 — [' + v.name + '] ' + v.short + ' · 티어 변동 없음', 'gold');
  }
  /** 변칙 룰 모드 입장 전 확인 — 오늘의 룰 카드를 크게 보여줍니다 */
  function lobbyVariantConfirm() {
    var v = dailyVariant();
    var saved = lobbySavedRun();
    var savedV = saved ? variantOf(saved) : null;
    var warn = saved
      ? '<p class="cwh-warn">' + ico('warn') + ' 저장된 ' + (savedV ? ('변칙 룰 판(' + esc(savedV.name) + ')') : '오리지널 판') + '은 사라지고 오늘의 룰로 1-1부터 새로 시작합니다.</p>'
      : '';
    openOverlay(
      '<div class="cw-ov-head"><h3>' + ico('swirl') + ' 변칙 룰 모드 — 오늘의 룰</h3>' +
        '<button class="cw-x cw-x-text" type="button" data-cw="ovclose" aria-label="닫기"><span class="cw-x-mk" aria-hidden="true">✕</span> 닫기</button></div>' +
      '<div class="cw-ov-body cw-var-confirm" style="--vc:' + v.color + '">' +
        variantRuleCardHtml(v, true) +
        '<p class="cw-ov-note">' + ico('bulb') + ' 변칙 룰 모드는 매일 KST 자정에 룰이 바뀝니다. 오늘의 룰은 <b>' + esc(v.name) + '</b>이며, 이 룰은 오늘 <b>친구 방</b>에서도 똑같이 선택할 수 있어요.</p>' +
        '<p class="cwh-warn">' + ico('medal') + ' 변칙 룰 판은 <b>티어 · 랭킹에 반영되지 않습니다</b> (티어 변동 없음) — 은하옥 · 성운 크레딧 보상 중심 모드입니다.</p>' + warn +
        '<div class="cw-settle-acts">' +
          '<button type="button" class="cw-go var" data-cw="lobbyVariantGoYes">' + ico('gamepad') + ' 이 규칙으로 시작</button>' +
          '<button type="button" class="cw-btn" data-cw="ovclose">취소</button>' +
        '</div>' +
      '</div>', 'confirm');
  }
  function lobbyNewConfirm() {
    openOverlay(
      '<div class="cw-ov-head"><h3>' + ico('refresh') + ' 새로 시작</h3><button class="cw-x cw-x-text" type="button" data-cw="ovclose" aria-label="닫기"><span class="cw-x-mk" aria-hidden="true">✕</span> 닫기</button></div>' +
      '<div class="cw-ov-body cw-center">' +
        '<p class="cw-ov-note">저장된 진행(' + (run ? (run.dim + '차원 ' + run.dim + '-' + run.idx + ' · ' + (run.nodesCleared || 0) + '노드 통과') : '') + ')을 버리고 <b>1-1부터 새로 시작</b>할까요? 저장된 판은 사라집니다.</p>' +
        '<div class="cw-settle-acts">' +
          '<button type="button" class="cw-go" data-cw="lobbyNewYes">' + ico('refresh') + ' 새로 시작</button>' +
          '<button type="button" class="cw-btn" data-cw="ovclose">취소</button>' +
        '</div>' +
      '</div>', 'confirm');
  }
  function lobbyNewConfirmTut() {
    openOverlay(
      '<div class="cw-ov-head"><h3>' + ico('graduation') + ' 튜토리얼 다시하기</h3><button class="cw-x cw-x-text" type="button" data-cw="ovclose" aria-label="닫기"><span class="cw-x-mk" aria-hidden="true">✕</span> 닫기</button></div>' +
      '<div class="cw-ov-body cw-center">' +
        '<p class="cw-ov-note">저장된 진행(' + (run ? (run.dim + '차원 ' + run.dim + '-' + run.idx + ' · ' + (run.nodesCleared || 0) + '노드 통과') : '') + ')을 버리고 <b>튜토리얼 1단계부터</b> 다시 시작할까요?</p>' +
        '<div class="cw-settle-acts">' +
          '<button type="button" class="cw-go" data-cw="tutYes">' + ico('graduation') + ' 튜토리얼 시작</button>' +
          '<button type="button" class="cw-btn" data-cw="ovclose">취소</button>' +
        '</div>' +
      '</div>', 'confirm');
  }
  function roomOpenFromLobby() {
    screen = 'room';
    render();
    refreshOpenRooms();    // 🔓 v204 — 거리 제한 없이 열린 친구 방 목록을 바로 불러옵니다
  }
  function roomBackToLobby() {
    if (roomCode) leaveRoom(false);
    screen = 'lobby';
    render();
  }
  /** 게임 화면 상단 [친구 방] 버튼 — 방 현황/나가기 · 솔로면 친구 로비로 */
  function partyButton() {
    if (isTournActive()) { trnOpenBracket(); return; }
    if (mode === 'room' && roomCode) {
      var me = meInfo();
      var list = roomSortedPlayers();
      openOverlay(
        '<div class="cw-ov-head"><h3>' + ico('users') + ' 친구 방 ' + esc(roomCode) + '</h3><button class="cw-x cw-x-text" type="button" data-cw="ovclose" aria-label="닫기"><span class="cw-x-mk" aria-hidden="true">✕</span> 닫기</button></div>' +
        '<div class="cw-ov-body">' +
          '<ul class="cwr-players">' + list.map(function (p) {
            var hp = Math.max(0, Math.round(p.hp || 0));
            return '<li class="' + (p.uid === room.host ? 'host ' : '') + (me && p.uid === me.id ? 'me ' : '') + (p.ready ? 'ready' : '') + '">' +
              '<span class="av">' + esc(String(p.nick || p.uid).slice(0, 1)) + '</span><b>' + esc(p.nick || p.uid) + '</b>' +
              '<em class="tag ' + (hp > 0 && !p.finished ? 'ok' : 'wait') + '">HP ' + hp + ' · ' + esc(p.stage || stageLabel(p.dim, p.idx)) + ' · Lv.' + (p.level || 1) + ' · 연승 ' + (p.streak || 0) + '</em></li>';
          }).join('') + '</ul>' +
          '<div class="cw-settle-acts">' +
            '<button type="button" class="cw-btn danger" data-cw="roomQuit">' + ico('flag') + ' 방 나가기 (기권)</button>' +
            '<button type="button" class="cw-btn on" data-cw="ovclose">계속 플레이</button>' +
          '</div>' +
        '</div>', 'party');
      return;
    }
    saveRun(true);
    screen = 'room';
    render();
  }
  function roomQuitFromGame() {
    closeOverlay();
    doSettle();
  }
  /* ══════════════════════════════════════════════════════════════════════
   *  👁️ v204 친구 방 관전 (실시간 HP 스코어보드) · 접속 상태
   * ==================================================================== */
  /** 접속자 하트비트 상태 — 화폐전쟁 친구 방에 있으면 관전 가능 */
  function activity() {
    try {
      if (isActive() && roomCode && room && (room.status === 'playing' || room.status === 'waiting') && (mode === 'room' || screen === 'room')) {
        return { kind: 'cw', code: roomCode, phase: room.status };
      }
    } catch (e) {}
    return null;
  }
  function bumpPresence() {
    try { var b = BR(); if (b && b.presenceBeat) b.presenceBeat(); } catch (e) {}
  }
  function specPlayersSorted(r) {
    var list = Object.keys((r && r.players) || {}).map(function (k) {
      var p = r.players[k]; if (!p || typeof p !== 'object') return null;
      if (!p.uid) p.uid = k; if (!p.nick) p.nick = k;
      return p;
    }).filter(Boolean);
    list.sort(function (a, b) {
      var ga = a.finished ? gradeRank(a.grade) : 0, gb = b.finished ? gradeRank(b.grade) : 0;
      if (gb !== ga) return gb - ga;
      var fa = a.finished ? 1 : 0, fb2 = b.finished ? 1 : 0;
      if (fa !== fb2) return fb2 - fa;
      if ((b.nodesCleared || 0) !== (a.nodesCleared || 0)) return (b.nodesCleared || 0) - (a.nodesCleared || 0);
      if ((b.hp || 0) !== (a.hp || 0)) return (b.hp || 0) - (a.hp || 0);
      return (a.joinedAt || 0) - (b.joinedAt || 0);
    });
    return list;
  }
  function specPaint() {
    var sp = specState; if (!sp) return;
    var host = sp.el ? sp.el.querySelector('#cwSpecRoot') : null;
    if (!host) return;
    var r = sp.room;
    if (r && isTournRoom(r)) { specPaintTourn(r); return; }
    if (!r || (!r.host && !r.players)) {
      host.innerHTML = '<div class="cw-spec"><div class="cw-spec-msg">👁️ 방을 찾을 수 없어요 — 이미 닫혔거나 끝났을 수 있어요.</div>' +
        '<div class="cw-spec-actions"><button type="button" class="cw-btn" data-cw="specClose" data-close="1">닫기</button></div></div>';
      return;
    }
    var list = specPlayersSorted(r);
    var isPlay = r.status === 'playing';
    var rv = r.variant ? variantById(r.variant) : null;
    var me = meInfo();
    var rows = list.map(function (p, i) {
      var hp = Math.max(0, Math.round(p.hp || 0));
      var fin = !!p.finished;
      var out = fin && p.left;
      var stLabel = fin ? (p.left ? '나감' : (hp > 0 ? '완주' : '탈락')) : (hp > 0 ? '생존' : '탈락');
      var cls = (fin ? ' fin' : '') + (hp <= 0 || p.left ? ' out' : '');
      return '<div class="cw-spec-row' + cls + '">' +
        '<span class="rk">' + (i + 1) + '</span>' +
        '<span class="nick">' + esc(p.nick || p.uid) + (me && p.uid === me.id ? ' (나)' : '') + (p.uid === r.host ? ' 👑' : '') + '</span>' +
        '<span class="hpwrap"><span class="hpbar"><i style="width:' + clamp(hp, 0, 100) + '%"></i></span>' +
          '<span class="hpn">HP ' + hp + ' · ' + esc(p.stage || stageLabel(p.dim, p.idx)) + ' · Lv.' + (p.level || 1) + ' · 연승 ' + (p.streak || 0) + '</span></span>' +
        '<span class="meta">' + (fin && p.grade ? ('등급 ' + esc(p.grade) + ' · 티어 ' + (p.tierGain > 0 ? '+' + p.tierGain : '+0')) : (p.nodesCleared ? p.nodesCleared + '노드 통과' : '')) + '</span>' +
        '<span class="stt' + (fin ? ' fin' : (hp > 0 ? ' on' : '')) + '">' + stLabel + '</span>' +
      '</div>';
    }).join('');
    host.innerHTML = '<div class="cw-spec">' +
      '<div class="cw-spec-head"><span class="cw-spec-tag ' + (isPlay ? 'live' : 'wait') + '">' + (isPlay ? '● LIVE — 플레이 중' : '대기실 — 곧 시작') + '</span>' +
        '<span>방 코드 <b>' + esc(sp.code) + '</b></span>' +
        '<span>방장 ' + esc(r.hostNick || r.host || '') + '</span>' +
        (rv ? '<span class="cw-spec-tag var">' + ico('swirl') + ' ' + esc(rv.name) + '</span>' : '') +
        '<span>' + list.length + ' / ' + ROOM_MAX + '명</span></div>' +
      '<div class="cw-spec-list">' + (rows || '<p class="cw-spec-msg">아직 참가자가 없어요.</p>') + '</div>' +
      '<p class="cw-spec-note">' + ico('bulb') + ' 관전 전용 화면 — 실시간 HP · 단계 · 등급을 1.5초마다 새로고침해요. 나가거나 점수에 영향을 주지 않아요.</p>' +
      '<div class="cw-spec-actions"><button type="button" class="cw-btn" data-cw="specClose" data-close="1">닫기</button></div>' +
    '</div>';
  }
  function specLoad() {
    var sp = specState;
    if (!sp || sp.busy) return;
    var G = fb(); if (!G) return;
    sp.busy = true;
    G.get('/cwRooms/' + enc(sp.code)).then(function (r) {
      if (!specState || specState !== sp) return;
      sp.busy = false;
      sp.room = r;
      specPaint();
    }, function () { if (specState === sp) sp.busy = false; });
  }
  function stopSpectate() {
    if (specState) {
      if (specState.timer) clearInterval(specState.timer);
      specState = null;
    }
  }
  /** 👁️ 관전 (모달) — 접속자 목록에서 부를 때 */
  function spectate(code, meta) {
    code = normCode(code);
    if (!code) return;
    var b = BR();
    if (!b || !b.openModal) return;
    stopSpectate();
    specState = { code: code, timer: null, busy: false, el: null, room: null, meta: meta || {} };
    b.openModal('cwSpectate', '👁️ 관전 — 화폐전쟁 친구 방 ' + code, function (el) {
      if (!specState) return;
      specState.el = el;
      el.innerHTML = '<div class="cw-spec" id="cwSpecRoot"><div class="cw-spec-msg">실시간 현황을 불러오는 중…</div></div>';
      if (!el.__cwSpecClick) {
        el.__cwSpecClick = true;
        el.addEventListener('click', function (ev) {
          var t = ev.target; if (!t || !t.closest) return;
          var btn = t.closest('[data-cw]'); if (!btn) return;
          var act = btn.getAttribute('data-cw') || '';
          if (act === 'specClose') { stopSpectate(); var bb = BR(); if (bb && bb.closeModal) bb.closeModal(); return; }
          if (act.indexOf('trnWatch:') === 0) {
            var p = act.slice(9).split(':');
            trnWatchMatch(Number(p[0]) || 0, Number(p[1]) || 0);
            return;
          }
        });
      }
      specLoad();
    });
    specState.timer = setInterval(function () {
      if (!specState) return;
      var mr = document.getElementById('modalRoot');
      if (!mr || mr.hidden) { stopSpectate(); return; }
      if (document.hidden) return;
      specLoad();
    }, 1500);
  }
  /** 👁️ 관전 (화폐전쟁 전용 홈 오버레이) — 친구 방 목록에서 부를 때 */
  function openRoomSpectate(code) {
    code = normCode(code);
    if (!code) return;
    if (!root || !isActive()) { spectate(code); return; }
    stopSpectate();
    specState = { code: code, timer: null, busy: false, el: root, room: null };
    openOverlay('<div class="cw-spec" id="cwSpecRoot"><div class="cw-spec-msg">실시간 현황을 불러오는 중…</div></div>', 'spec');
    specLoad();
    specState.timer = setInterval(function () {
      if (!specState) return;
      var ov = document.getElementById('cwOverlay');
      if (!ov || ov.hidden || !specState.el) { stopSpectate(); return; }
      if (document.hidden) return;
      specLoad();
    }, 1500);
  }
  function isActive() { return !!root && !!root.parentNode; }

  /* 상단 안내용 한 줄 요약 — 돈 벌기 탭 카드에서 사용 */
  function summaryLine() {
    var cw = cwState();
    var t = tierState();
    var tierName = tierDef(t.index).name;
    if (cw.run) {
      var sv = variantOf(cw.run);
      return (sv ? ('🌀 변칙 · ' + sv.name) : (tierName + ' 티어')) + ' · ' + cw.run.dim + '차원 ' + cw.run.dim + '-' + cw.run.idx + ' 이어하기';
    }
    return tierName + ' 티어 · 오리지널 / 🌀 변칙 룰 · 친구와 같이하기';
  }

  global.NebulaCurrencyWar = {
    mount: mount, teardown: teardown, isActive: isActive, summaryLine: summaryLine,
    activity: activity, spectate: spectate, openRoomSpectate: openRoomSpectate, stopSpectate: stopSpectate,
    /* 리더보드 · 전광판용 티어 표 (v202) */
    tierTable: function () {
      return TIERS.map(function (t, i) {
        return { index: i, key: t.key, name: t.name, ico: t.ico, color: t.color, glow: t.glow, need: tierNeed(i) };
      });
    },
    /* 검증용 */
    debug: {
      run: function () { return run ? JSON.parse(JSON.stringify(run)) : null; },
      state: function () { return JSON.parse(JSON.stringify(cwState())); },
      newRun: function (opts) { if (mode !== 'room') mode = 'solo'; screen = 'game'; run = newRun(opts || {}); saveRun(); if (root) render(); return JSON.parse(JSON.stringify(run)); },
      /* 🌀 v203 변칙 룰 모드 검증용 */
      variants: function () { return VARIANTS.map(function (v) { return { id: v.id, name: v.name, short: v.short }; }); },
      dailyVariant: function (ts) { var v = dailyVariant(ts == null ? undefined : ts); return v ? v.id : ''; },
      dailyVariantAt: function (y, m, d) { var v = dailyVariant(Date.UTC(y, m - 1, d, 12, 0, 0) - KST_MS); return v ? v.id : ''; },
      startVariant: function (id) { if (mode !== 'room') mode = 'solo'; screen = 'game'; run = newRun({ tutorial: false, variant: id || dailyVariant().id }); saveRun(true); if (root) render(); return JSON.parse(JSON.stringify(run)); },
      variantInfo: function () {
        var v = variantOf(run);
        var rates = run ? tierRates(run) : null, total = 0, k;
        if (rates) for (k in rates) total += rates[k];
        return {
          active: !!v, id: v ? v.id : '', name: v ? v.name : '', short: v ? v.short : '',
          freeRerolls: freeRerollsLeft(run), rerollCost: run ? rerollCostOf(run) : 0,
          interestCap: run ? (run.mods.interestCap || 5) : 5,
          rates: rates ? [1, 2, 3, 4, 5].map(function (c) { return Math.round((rates[c] || 0) / total * 1000) / 10; }) : null
        };
      },
      oddsAt: function (lv, variant) {
        var r = (variant === 'highcost') ? highcostRates(lv) : (SHOP_ODDS[clamp(lv, 1, LEVEL_MAX)] || SHOP_ODDS[1]);
        var total = 0, k; for (k in r) total += r[k];
        return [1, 2, 3, 4, 5].map(function (c) { return Math.round((r[c] || 0) / total * 1000) / 10; });
      },
      synTiers: function (id, r) {
        var syn = synById(id) || DEST_SYN.filter(function (d) { return d.id === id; })[0];
        if (!syn) return null;
        return synTiersFor(r || run, syn);
      },
      roundXp: function () { if (!run) return null; var lv0 = run.level, xp0 = run.xp; levelUpOnBattle(); return { lv0: lv0, xp0: xp0, lv: run.level, xp: run.xp, lastLog: (run.log[0] || {}).text }; },
      synergy: function () { if (!run) return null; return synergyOf(run).list.filter(function (x) { return x.count > 0; }).map(function (x) { return { id: x.syn.id, count: x.count, lv: x.lv, next: x.next, tiers: synTiersFor(run, x.syn) }; }); },
      interest: function () { return run ? interestOf(run) : 0; },
      advanceRound: function () { if (!run) return null; finishNode([]); return JSON.parse(JSON.stringify(run)); },
      freeRerollReset: function () { if (!run) return 0; refreshShop(); run.freeRollUsed = 0; saveRun(); if (root) render(); return 1; },
      openGame: function () { if (mode !== 'room') mode = 'solo'; screen = 'game'; if (root) render(); return screen; },
      openLobby: function () { screen = 'lobby'; if (root) render(); return screen; },
      openRoomMenu: function () { screen = 'room'; if (root) render(); return screen; },
      tier: function () { return JSON.parse(JSON.stringify(tierState())); },
      spread: function () {
        if (!run) return 0;
        var list = run.units.filter(function (u) { return u.zone === 'board'; });
        list.forEach(function (u, i) { u.slot = (i % BOARD_ROWS) * BOARD_COLS + Math.floor(i / BOARD_ROWS); });
        saveRun(); if (root) render();
        return list.length;
      },
      setLevel: function (lv) { if (!run) return 0; run.level = clamp(Math.floor(Number(lv) || 1), 1, LEVEL_MAX); run.xp = 0; saveRun(); if (root) render(); return run.level; },
      skipUnderCap: function (v) { if (run) { run.skipUnderCapWarn = (v !== false); saveRun(); } return run ? !!run.skipUnderCapWarn : false; },
      setStreak: function (w, l) { if (!run) return 0; run.streak = Math.max(0, Math.floor(Number(w) || 0)); run.lossStreak = Math.max(0, Math.floor(Number(l) || 0)); saveRun(); if (root) render(); return 1; },
      deployLimit: function () { return run ? deployLimit(run) : 0; },
      deployedCount: function () { return run ? deployedCount(run) : 0; },
      setGold: function (n) { if (!run) return 0; run.gold = Math.max(0, Math.floor(Number(n) || 0)); saveRun(); if (root) render(); return run.gold; },
      room: function () { return { code: roomCode, room: room ? JSON.parse(JSON.stringify(room)) : null, near: roomNear, spec: specState ? { code: specState.code, room: specState.room } : null }; },
      enemies: function () { return run ? simulateBattle(run, nodeTypeAt(run.dim, run.idx), {}) : null; },
      /* 🧩 v199 — 기물 풀 · 상점 확률 · 적 난이도 검증용 */
      odds: function () { var o = {}; for (var lv = 1; lv <= LEVEL_MAX; lv++) o[lv] = JSON.parse(JSON.stringify(SHOP_ODDS[lv])); return o; },
      bag: function () { return JSON.parse(JSON.stringify(BAG_SIZE)); },
      poolInfo: function (cardId) {
        var bag = bagSizeOf(cardId);
        return {
          cardId: cardId, cost: (CARD(cardId) ? costOf(CARD(cardId)) : 0), bag: bag,
          own: run ? ownPoolHolds(run, cardId) : 0,
          other: otherPoolHolds(cardId),
          shop: run ? shopHolds(run, cardId) : 0,
          rem: run ? remainingCopies(run, cardId) : 0
        };
      },
      /** 해당 코스트 풀에서 카드별 당첨 가중치(남은 매수) — 합 = 1 */
      rollDist: function (cost) {
        if (!run) return [];
        var pool = poolByCost(cost), out = [], tot = 0;
        pool.forEach(function (c) { var w = remainingCopies(run, c.id); if (w > 0) { out.push({ id: c.id, name: c.name, w: w }); tot += w; } });
        out.forEach(function (o) { o.p = tot ? o.w / tot : 0; });
        out.sort(function (a, b) { return b.p - a.p; });
        return out;
      },
      /** 풀에서 카드 1장 차단/해제(테스트용 1성 1장 추가·제거) */
      addCopy: function (cardId, n) { if (!run || !CARD(cardId)) return null; var k = Math.max(1, Math.floor(Number(n) || 1)); var last = null; for (var i = 0; i < k; i++) last = addUnit(run, cardId, 'bench'); saveRun(); if (root) render(); return last ? last.uid : null; },
      /** 가중치 뽑기 표본 — pickFromBag 을 n번 돌려 카드별 횟수 (확률 검증용) */
      sampleCost: function (cost, n) {
        if (!run) return {};
        var out = {};
        for (var i = 0; i < (n || 200); i++) { var c = pickFromBag(run, Number(cost) || 1, Math.random); if (c) out[c.id] = (out[c.id] || 0) + 1; }
        return out;
      },
      tune: function (t) { if (t && typeof t === 'object') Object.keys(t).forEach(function (k) { if (ENEMY_TUNE[k] != null && isFinite(Number(t[k]))) ENEMY_TUNE[k] = Number(t[k]); }); return JSON.parse(JSON.stringify(ENEMY_TUNE)); },
      enemyBase: function (dim, idx, kind) { return enemyBase(dim, idx, kind || nodeTypeAt(dim, idx)); },
      setTier: function (i) { var t = tierState(); t.index = clamp(Math.floor(Number(i) || 0), 0, TIERS.length - 1); t.exp = 0; BR().saveState({ immediate: true }); syncTierNode(); if (root) render(); return t.index; },
      view: function () { return { screen: screen, mode: mode, roomCode: roomCode, room: room ? JSON.parse(JSON.stringify(room)) : null, near: roomNear, overlay: overlay ? overlay.className : '' }; },
      /* 최종 승리 정산 검증 — 실제 settle 경로 그대로 */
      settleFull: function (hp) {
        if (!run) run = newRun({ tutorial: false });
        run.tutorial = false; run.tutStep = 0;
        run.dim = 3; run.idx = dimPlan(3).nodes.length;
        run.dimsCleared = 3; run.nodesCleared = totalNodes();
        run.hp = clamp(Math.floor(Number(hp) == null || isNaN(Number(hp)) ? 100 : Number(hp)), 0, HP_MAX);
        if (run.creditsEarned == null) run.creditsEarned = 1120;
        run.phase = 'map'; screen = 'game'; if (mode !== 'room') mode = 'solo';
        doSettle(); return run.__settled || null;
      },
      /* HP 0 실패 / 중도 포기 정산 검증 */
      settleFail: function (dim, hp) {
        if (!run) run = newRun({ tutorial: false });
        run.tutorial = false; run.tutStep = 0;
        var d = clamp(Math.floor(Number(dim) || 1), 1, 3);
        run.dim = d; run.idx = 1; run.dimsCleared = Math.max(0, d - 1);
        run.nodesCleared = d === 1 ? 0 : (d === 2 ? 6 : 13);
        run.hp = (hp == null) ? 0 : Math.max(0, Math.floor(Number(hp) || 0));
        run.phase = 'map'; screen = 'game'; if (mode !== 'room') mode = 'solo';
        doSettle(); return run.__settled || null;
      },
      /* 실제 전투 없이 정산 UI를 바로 닫고 로비로 */
      closeSettleToLobby: function () { settleToLobby(); return true; },
      giveUpNow: function () { if (!run) return null; doSettle(); return run.__settled || null; },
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
        var res = { runs: 0, wins: 0, clears: 0, dimReach: {}, nodeReach: {}, credits: 0, gems: 0, stages: {}, hpClears: [], hpLossRuns: 0 };
        for (var i = 0; i < (n || 100); i++) {
          var r = newRun({});
          var guard = 0;
          var st = { stages: {}, losses: 0 };
          /* 단순 자동 플레이 — 상점에서 살 수 있는 만큼 사고, 강한 유닛을 배치 */
          while (r.dim <= 3 && guard++ < 60) {
            autoPlayNode(r, st);
            if (r.hp <= 0) break;
          }
          res.runs += 1;
          if (r.dimsCleared >= 3) { res.clears += 1; res.wins += 1; res.hpClears.push(Math.max(0, Math.round(r.hp))); }
          if (st.losses > 0) res.hpLossRuns += 1;
          Object.keys(st.stages).forEach(function (k) {
            var s0 = res.stages[k] || (res.stages[k] = { n: 0, win: 0, hpLoss: 0, lv: 0, units: 0, stars: 0 });
            s0.n += st.stages[k].n; s0.win += st.stages[k].win; s0.hpLoss += st.stages[k].hpLoss;
            s0.lv += st.stages[k].lv; s0.units += st.stages[k].units; s0.stars += st.stages[k].stars;
          });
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
      skipTutorial: function () {
        if (run && run.grantUnits && run.grantUnits.length) {
          run.grantUnits.forEach(function (id) { addUnit(run, id, 'bench', { free: true }); });
          run.grantUnits = []; closeOverlay();
        }
        if (run) { run.tutorial = false; run.tutStep = 0; cwState().seenTut = true; saveRun(true); if (root) render(); }
      },
      grantTake: function () { takeGrant(); return true; },
      grant: function () { return run ? { units: (run.units || []).length, pending: (run.grantUnits || []).slice(), popup: !!(overlay && overlay.className.indexOf('grant') >= 0 && !overlay.hidden), busy: grantBusy } : null; },
      pool: function () { return allCards().map(function (c) { return c.name; }); },
      setStrategy: function (id) { if (run) { run.strategy = id; saveRun(); if (root) render(); } },
      setHp: function (v) { if (run) { run.hp = Math.max(0, Math.min(HP_MAX + (run.mods.hpMax || 0), Math.floor(v))); saveRun(); if (root) render(); } return run ? run.hp : 0; },
      settleNow: function () { if (!run) return null; doSettle(); return true; },
      addBasic: function (id, n) { if (!run) return false; run.basics[id] = (run.basics[id] || 0) + (n || 1); saveRun(); if (root) render(); return true; },
      sell: function (uid) { if (!run) return null; var r = run; var g0 = r.gold; sellUnit(uid); return { g0: g0, g1: run ? run.gold : g0 }; },
      addCard: function (id, zone) { if (!run || !CARD(id)) return null; var u = addUnit(run, id, zone || 'bench'); saveRun(); if (root) render(); return u ? u.uid : null; },
      addRelic: function (id, n) { if (!run) return false; run.relics[id] = (run.relics[id] || 0) + (n || 1); saveRun(); if (root) render(); return true; },
      equip: function (uid, rid) { if (!run) return false; run.relics[rid] = (run.relics[rid] || 0) + 1; equipRelicTo(rid, uid); return true; },
      battleSim: function (kind) { return run ? simulateBattle(run, kind || 'combat', {}) : null; },
      /* 🏆 v206 토너먼트 검증용 */
      trn: function () {
        return { code: roomCode, stage: trnUi.stage, room: room ? JSON.parse(JSON.stringify(room)) : null,
          run: run ? { trnId: run.trnId || '', trnRound: run.trnRound, gold: run.gold, level: run.level, deployed: deployedCount(run), units: (run.units || []).length } : null,
          duel: trnDuel ? { pos: trnDuel.pos, total: trnDuel.ev.length, finished: trnDuel.finished, winner: trnDuel.duel.winner, view: trnDuel.view, matchIdx: trnDuel.matchIdx, roundNo: trnDuel.roundNo, speed: trnDuel.speed } : null,
          overlay: overlay && !overlay.hidden ? overlay.className : '', host: !!(document.getElementById('cwArena') && !document.getElementById('cwArena').hidden) };
      },
      trnDuelSim: function (a, b, seed) { var d = simulateDuel(a || [], b || [], seed || 1); return { winner: d.winner, rounds: d.rounds, aPct: d.aPct, bPct: d.bPct, events: d.events.length }; },
      trnBuild: function (n, seed) { var arr = []; for (var i = 0; i < (n || 4); i++) arr.push({ uid: 'p' + i, nick: 'P' + i }); return JSON.parse(JSON.stringify(trnBuildTournament(arr, seed || 12345, 1000))); },
      trnRewardTable: function () { return JSON.parse(JSON.stringify(TRN_REWARD)); },
      trnRank: function () { return room && room.tournament ? trnRankings(room) : []; },
      trnBracket: function () { return room && room.tournament ? trnBracketHtml(room) : ''; },
      trnStart: function () { hostStartTournament(); return 1; },
      trnReady: function () { trnReady(); return 1; },
      trnSkip: function () { trnDuelSkip(); return 1; },
      trnDone: function () { trnCloseDuel(true); return 1; },
      trnAgain: function () { trnAgain(); return 1; },
      trnWatch: function (r, i) { trnWatchMatch(Number(r) || 0, Number(i) || 0); return 1; },
      trnRefSt: function () { return { busy: trnRefBusy, at: trnRefAt }; },
      trnForceRef: function () { trnRefBusy = false; trnRefAt = 0; if (room) trnReferee(room); return 1; }
    }
  };

  /** 검증용 자동 플레이 — 실제 UI 없이 판을 진행합니다 (stages 로 단계별 승률 기록) */
  function autoPlayNode(r, st) {
    st = st || { stages: {}, losses: 0 };
    var stageKey = (function () { var k = r.dim + '-' + r.idx; return k; })();
    function rec(win) {
      var s0 = st.stages[stageKey] || (st.stages[stageKey] = { n: 0, win: 0, hpLoss: 0, lv: 0, units: 0, stars: 0 });
      s0.n += 1; if (win) s0.win += 1;
      s0.lv += r.level || 1;
      s0.units += r.units.length;
      s0.stars += r.units.reduce(function (a, u) { return a + (u.star || 1); }, 0);
      if (r.hp < (st.lastHp == null ? HP_MAX : st.lastHp)) s0.hpLoss += 1;
      if (!win) st.losses += 1;
      st.lastHp = r.hp;
    }
    /* 시작 캐릭터 2명 수령 (실제 플레이와 같은 출발선) */
    if (r.grantUnits && r.grantUnits.length) {
      r.grantUnits.forEach(function (id, i) { addUnit(r, id, 'bench', { free: true }); });
      r.grantUnits = [];
    }
    var nodesDone = r.nodesCleared || 0;
    var targetLv = clamp(2 + Math.floor(nodesDone * 0.44), 2, LEVEL_MAX);
    /* 상점에서 살 수 있는 카드 구매 — 합체 임박 카드 → 높은 코스트 순 */
    var buyLoop = 0;
    while (buyLoop++ < 4) {
      var bought = false;
      var order = r.shop.map(function (s, i) { return { s: s, i: i }; }).filter(function (x) { return x.s && !x.s.sold && x.s.cardId; });
      order.sort(function (a, b) {
        var ca = CARD(a.s.cardId), cb = CARD(b.s.cardId);
        var wa = (countOf(r, a.s.cardId, 1) === 2 ? 100 : countOf(r, a.s.cardId, 1) === 1 ? 30 : 0) + costOf(ca) * 12;
        var wb = (countOf(r, b.s.cardId, 1) === 2 ? 100 : countOf(r, b.s.cardId, 1) === 1 ? 30 : 0) + costOf(cb) * 12;
        return wb - wa;
      });
      for (var oi = 0; oi < order.length; oi++) {
        var s = order[oi].s, c = CARD(s.cardId), cost = costOf(c);
        if (r.gold < cost) continue;
        var same = countOf(r, s.cardId, 1);
        if (zoneUsed(r, 'bench') >= BENCH_MAX && same < 2) continue;
        r.gold -= cost; s.sold = true; addUnit(r, s.cardId);
        bought = true;
      }
      if (!bought) break;
    }
    /* 레벨업 — 단계에 맞는 목표 레벨까지 */
    var lvGuard = 0;
    while (r.level < targetLv && r.gold >= XP_COST && lvGuard++ < 20) { r.gold -= XP_COST; addXp(r, XP_GAIN); }
    /* 골드가 넉넉하면 리롤 1~2회 후 추가 구매 */
    var rrGuard = 0;
    while (r.gold >= 16 && rrGuard++ < 2) {
      r.gold -= Math.max(1, REROLL_COST - (r.mods.rerollCut || 0));
      r.rerolls = (r.rerolls || 0) + 1;
      r.shop = rollShop(r, 5);
      for (var i2 = 0; i2 < r.shop.length; i2++) {
        var s2 = r.shop[i2]; if (!s2 || s2.sold || !s2.cardId) continue;
        var c2 = CARD(s2.cardId), cost2 = costOf(c2);
        if (r.gold < cost2) continue;
        var same2 = countOf(r, s2.cardId, 1);
        if (zoneUsed(r, 'bench') >= BENCH_MAX && same2 < 2) continue;
        r.gold -= cost2; s2.sold = true; addUnit(r, s2.cardId);
      }
    }
    /* 배치: 가장 강한 유닛을 적정 위치에 */
    var units = r.units.slice().sort(function (a, b) {
      var sa = unitStats(a), sb = unitStats(b);
      return (sb.atk + sb.hp / 6) * STAR_MUL[a.star] - (sa.atk + sa.hp / 6) * STAR_MUL[b.star];
    });
    r.units.forEach(function (u) { u.zone = 'bench'; u.slot = 0; });
    var placedSeq = 0;
    units.forEach(function (u) {
      if (deployedCount(r) >= deployLimit(r)) return;
      var pref = zonePref(CARD(u.cardId));
      var rows = pref === 'back' ? [2, 1, 0] : (pref === 'front' ? [0, 1, 2] : [1, 0, 2]);
      var slot = -1;
      for (var ri = 0; ri < rows.length && slot < 0; ri++) {
        for (var cix = 0; cix < BOARD_COLS; cix++) {
          var s2 = rows[ri] * BOARD_COLS + cix;
          if (!r.units.some(function (x) { return x.zone === 'board' && x.slot === s2; })) { slot = s2; break; }
        }
      }
      if (slot < 0) return;
      u.zone = 'board'; u.slot = slot;
      placedSeq += 1;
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
      rec(true);
      finishNodeQuiet(r, 1);
      return;
    }
    if (kind === 'supply') {
      var rr = rngOf(r, 700 + r.dim * 29 + r.idx);
      var pool = allCards().filter(function (c) { return !c.hidden; });
      var c2 = pick(pool, rr);
      if (c2 && (zoneUsed(r, 'bench') < BENCH_MAX || countOf(r, c2.id, 1) >= 2)) addUnit(r, c2.id);
      rec(true);
      finishNodeQuiet(r, 1);
      return;
    }
    if (kind === 'invest' || kind === 'augment') {
      var r3 = rngOf(r, 1200 + r.dim * 31);
      var v = pick(INVEST, r3);
      if (v) { applyAugment(r, v, 'gold'); if (r.investTaken.indexOf(v.id) < 0) r.investTaken.push(v.id); }
      rec(true);
      finishNodeQuiet(r, 1);
      return;
    }
    if (kind === 'creep') {
      var cs = simulateBattle(r, 'creep', { scale: -0.35, salt: 5 });
      if (cs.win) {
        r.streak = Math.min(9, r.streak + 1); r.lossStreak = 0;
        r.gold += nodeGold(r, 'creep', true) + interestOf(r) + streakBonus(r);
        var bq = pick(BASICS, rngOf(r, 1700 + r.idx)); r.basics[bq.id] = (r.basics[bq.id] || 0) + 1;
      } else { r.lossStreak = (r.lossStreak || 0) + 1; r.streak = 0; r.gold += nodeGold(r, 'creep', false); r.hp = Math.max(0, r.hp - Math.round((kind === 'creep' ? 4 : 8) + r.dim * 3 + (1 - cs.progress) * 14)); }
      rec(cs.win);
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
    rec(sim.win);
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
