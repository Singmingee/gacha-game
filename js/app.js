/* =============================================================================
 *  js/app.js  ·  화면 렌더링 / 연출 / 모달 / 저장
 *  엔진 로직은 js/gacha.js, 데이터는 data/pool.js 에 있습니다.
 * ========================================================================== */
(function () {
  'use strict';

  /* ══════════════════════════════════════════════════════════════════════
   *  🛡️ 공식 도메인 잠금 — 복제 사이트 · 무단 iframe 임베드에서는 앱을 시작하지 않습니다
   *  ·  허용: singmingee.github.io · gacha-game.seungmin091108.workers.dev · localhost · 127.0.0.1
   *  ·  그 외 도메인 · file:// · iframe → 안내 화면만 표시 (FB 요청도 js/fb.js 에서 차단)
   * ==================================================================== */
  (function hostLockScreen() {
    var guard = window.NebulaHostGuard;
    if (!guard || guard.allowed === undefined) return;
    if (guard.allowed && !guard.embedded) return;
    var paint = function () {
      try {
        document.documentElement.classList.add('host-locked');
        document.title = '공식 서버에서만 이용할 수 있습니다';
        document.body.innerHTML =
          '<div class="host-lock">' +
            '<div class="hl-card">' +
              '<p class="hl-kicker">NEBULA GACHA</p>' +
              '<h1>성운 뽑기는 공식 서버에서만</h1>' +
              '<p>이 게임은 <b>공식 서버(singmingee.github.io/gacha-game)</b> 에서만 이용할 수 있습니다.</p>' +
              '<p class="hl-sub">다른 주소로 복제된 페이지에서는 계정·카드·뽑기 기록이 열리지 않아요.</p>' +
              '<a class="hl-go" href="https://singmingee.github.io/gacha-game/" rel="noopener">공식 서버로 이동 →</a>' +
            '</div>' +
          '</div>';
        document.body.style.overflow = 'hidden';
      } catch (e) {}
    };
    if (document.body) paint();
    else document.addEventListener('DOMContentLoaded', paint, { once: true });
    window.__hostLocked = true;
  })();
  if (window.__hostLocked) return;

  var E = window.GachaEngine;
  var CFG = E.CONFIG;
  var META = window.GRADE_META;
  var ORDER = E.ORDER;
  var BANNER = window.BANNER;
  var SK = window.GachaSkills;   // 🌀 카드 고유 스킬 (data/skills.js)

  var IMG_KEY = 'nebulaGacha.images.v1';

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  function isStarGrade(g) { return /^★[1-5]$/.test(String(g == null ? '' : g)); }
  function gradeClass(g) { return 'g-' + (g === 'SSS+' ? 'SSSplus' : (isStarGrade(g) ? 'star' + String(g).charAt(1) : g)); }
  /* 🌟 별 등급(★1~★5)은 SSS+ 보다 위 — 같은 화면에서 최고 등급 판정이 자연스럽게 이어집니다 */
  function rank(g) { var i = ORDER.indexOf(g); if (i >= 0) return i; var m = /^★([1-5])$/.exec(String(g == null ? '' : g)); return m ? (ORDER.length + Number(m[1]) - 1) : -1; }
  function isTopG(g) { return g === 'SSS+' || isStarGrade(g); }
  function fmt(n) { return Number(n || 0).toLocaleString('ko-KR'); }
  function nowTime(t) {
    var d = new Date(t);
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  }
  function nowDate(t) {
    var d = new Date(t);
    return d.getMonth() + 1 + '/' + d.getDate() + ' ' + d.toTimeString().slice(0, 5);
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmtAgo(t) {
    if (!t) return '';
    var d = Date.now() - t;
    if (d < 60000) return '방금 전';
    if (d < 3600000) return Math.floor(d / 60000) + '분 전';
    if (d < 86400000) return Math.floor(d / 3600000) + '시간 전';
    if (d < 86400000 * 7) return Math.floor(d / 86400000) + '일 전';
    return nowDate(t);
  }

  /* ── ⚡ 번개 에너지(스태미나) — 카드 배틀 제한 · 10분당 +1 자동 충전 (자동 상한 100 · 보상 최대 300) ── */
  var STAMINA_MAX = (CFG.staminaMax != null ? CFG.staminaMax : 100);
  var STAMINA_CAP = (CFG.staminaCap != null ? CFG.staminaCap : 300);
  var STAMINA_INTERVAL = CFG.staminaIntervalMs || 600000;
  var STAMINA_COST = CFG.staminaCost || { easy: 10, normal: 15, hard: 20 };

  function staminaNum() { return Math.max(0, Math.floor(Number(state && state.stamina) || 0)); }
  /** 👑 관리자(Singmingee) — 번개 에너지 무한 (소모 없음 · ∞ 표시) */
  function staminaInfinite() { return !!(auth && auth.user && isOwner()); }
  function staminaLabel() {
    if (staminaInfinite()) return '∞';
    return fmt(staminaNum()) + '/' + STAMINA_MAX;
  }
  function staminaClock(ms) {
    var t = Math.max(0, Math.ceil(ms / 1000));
    return two(Math.floor(t / 60)) + ':' + two(t % 60);
  }
  function staminaTimerText(now) {
    if (staminaInfinite()) return '무한 (관리자)';
    if (staminaNum() >= STAMINA_MAX) return '충전 정지(최대)';
    return staminaClock(E.staminaNextMs(state, now)) + ' 후 +1';
  }
  /** ⏱ 자동 충전 정산 — 온라인 1초 타이머 · 로그인 · 전투 시작 전 공용. 실제로 채워진 개수 반환 */
  function syncStamina(now, opts) {
    if (!state) return 0;
    now = (now == null) ? Date.now() : now;
    var gained = E.staminaTick(state, now);
    if (gained > 0 && auth.user && !(opts && opts.noSave)) saveState();
    return gained;
  }
  /** 🎁 번개 에너지 지급 — 100 이상이어도 최대 300 까지 적립 (예: 123/100). 실제로 더해진 개수 반환 */
  function grantStamina(n, opts) {
    if (!state) return 0;
    var got = E.staminaGain(state, n, Date.now());
    if (got > 0 && auth.user && !(opts && opts.noSave)) saveState({ immediate: !!(opts && opts.immediate) });
    return got;
  }
  /** ⚔️ 카드 배틀 진입 시 소모 — 부족하면 안내만 하고 false */
  function spendStamina(cost, silent) {
    if (!state) return false;
    cost = Math.max(0, Math.floor(Number(cost) || 0));
    if (staminaInfinite()) { updateStaminaUI(); return true; }   // 👑 관리자 — 소모 없이 무한 입장
    syncStamina();
    var cur = staminaNum();
    if (cur < cost) {
      if (!silent) toast(ico('stamina') + ' 번개 에너지가 부족해요 — 필요 ' + cost + '개 · 보유 ' + cur + '/' + STAMINA_MAX + ' (10분마다 1씩 자동 충전)', 'warn');
      updateStaminaUI();
      return false;
    }
    if (!E.staminaSpend(state, cost, Date.now())) { updateStaminaUI(); return false; }
    if (auth.user) saveState({ immediate: true });
    renderStatus();
    return true;
  }
  /** 화면 곳곳의 번개 에너지 표시(현재/100 · 남은 시간 · 부족 표시)를 한 번에 갱신 */
  function updateStaminaUI(now) {
    now = (now == null) ? Date.now() : now;
    var inf = staminaInfinite();
    var cur = staminaNum();
    var num = inf ? '∞' : (fmt(cur) + '/' + STAMINA_MAX);
    var timer = staminaTimerText(now);
    var full = !inf && cur >= STAMINA_MAX;
    $$('[data-stamina-cur]').forEach(function (el) { el.textContent = num; });
    $$('[data-stamina-timer]').forEach(function (el) { el.textContent = timer; });
    $$('[data-stamina-bar]').forEach(function (el) {
      el.classList.toggle('is-full', full);
      el.classList.toggle('is-stopped', full);
      el.classList.toggle('is-infinite', inf);
    });
    $$('[data-stamina-cost]').forEach(function (el) {
      var need = Number(el.getAttribute('data-stamina-cost')) || 0;
      el.classList.toggle('is-short', !inf && cur < need);
    });
    var pill = $('#pillStamina');
    if (pill) { pill.classList.toggle('is-full', full); pill.classList.toggle('is-infinite', inf); }
    var hpill = $('#hPillStamina');
    if (hpill) { hpill.classList.toggle('is-full', full); hpill.classList.toggle('is-infinite', inf); }
  }
  function staminaOnlineTick() {
    if (!auth.user || !state) return;
    /* 📱 탭이 가려진 동안은 계산하지 않습니다 — 화면에 돌아오면 visibilitychange 가 한 번에 정산 */
    if (document.hidden) return;
    var now = Date.now();
    if (staminaInfinite()) { updateStaminaUI(now); return; }   // 👑 관리자 — 충전 계산 없이 ∞ 표시 유지
    var gained = E.staminaTick(state, now);
    if (gained > 0) saveState();
    updateStaminaUI(now);
  }

  /* ── 저장소 · 계정 세션 ──────────────────────────────────────────────── */
  var FB = window.GachaFB;

  /* ══════════════════════════════════════════════════════════════════════
   *  📡 실시간 구독(SSE) 연결 예산 — v3.97 저장 문제의 진짜 원인
   * ------------------------------------------------------------------
   *  · 브라우저는 같은 호스트(firebaseio.com)에 **동시 연결 6개**까지만 허용합니다.
   *  · 예전엔 EventSource(실시간 구독)를 mails · supporters · cardOverrides ·
   *    customCards · config · specialCharacters · specialPartners **7개** 열어
   *    연결을 전부 차지해, 새로 보내는 저장(PUT)·조회(GET)가 차례를 못 잡고
   *    20초/15초 타임아웃으로 실패했습니다 (= 편집 저장이 전부 안 되던 원인).
   *  · 이제 **SSE 는 우편함 1개만** 쓰고, 나머지는 화면이 보일 때만 가끔
   *    다시 읽는 폴링(30~90초)으로 바꿔 연결 5개를 저장용으로 비워 둡니다.
   * ================================================================== */
  var SSE_LIMIT = 1;
  var sseOpen = 0;
  function canOpenSSE() { return !!window.EventSource && sseOpen < SSE_LIMIT; }
  function sseOpened() { sseOpen += 1; }
  function sseClosed() { sseOpen = Math.max(0, sseOpen - 1); }

  /* 화면이 보일 때만 가끔 다시 읽는 폴링 — 실시간 소켓을 대신합니다 */
  var livePollTimers = {};
  function pollWhenVisible(key, ms, fn) {
    if (livePollTimers[key]) return;
    livePollTimers[key] = setInterval(function () {
      if (document.hidden) return;
      /* 관리자 편집 중에는 다른 값을 덮어쓰지 않도록 쉼니다 */
      try { if (typeof currentModal !== 'undefined' && currentModal && currentModal.id === 'admin') return; } catch (e) {}
      try { fn(); } catch (e) {}
    }, ms);
  }

  /** 🔎 Firebase 오류를 사람이 읽을 수 있는 원인으로 — 저장 실패 시 "정확한 원인"을 보여 주기 위함 */
  function fbErrText(err) {
    var m = (err && err.message) ? String(err.message) : String(err || '');
    if (!m) return '알 수 없는 오류';
    if (/시간 초과|timeout/i.test(m)) return '서버 응답 시간 초과 (전송량이 크거나 회선이 느림)';
    if (/firebase 401|firebase 403|Permission denied|permission_denied/i.test(m)) return 'Firebase 규칙에서 쓰기가 거부됨 (401/403)';
    if (/firebase 413|Entity too large|too large/i.test(m)) return '데이터가 너무 큼 (413) — 사진을 줄여 주세요';
    if (/firebase 5\d\d/.test(m)) return 'Firebase 서버 오류 (5xx) — 잠시 후 다시 시도';
    if (/Failed to fetch|NetworkError|network|ERR_/i.test(m)) return '네트워크에 연결하지 못함';
    return m.replace(/^firebase\s*/, 'Firebase ').slice(0, 120);
  }
  var SESS_KEY = 'nebulaGacha.session.v2';
  var IMG_KEY = 'nebulaGacha.images.v1';

  var storageOK = true;
  try { localStorage.setItem('__t', '1'); localStorage.removeItem('__t'); }
  catch (e) { storageOK = false; }

  var auth = { user: null };      // 로그인한 사용자 { id, nick }
  var state = E.createState();    // 현재 뽑기 진행도 (로그인 후 서버 값으로 채워짐)

  function readSession() {
    if (!storageOK) return null;
    try { return JSON.parse(localStorage.getItem(SESS_KEY) || 'null'); } catch (e) { return null; }
  }
  function writeSession() {
    if (!storageOK) return;
    try {
      if (auth.user) {
        localStorage.setItem(SESS_KEY, JSON.stringify({ id: auth.user.id, nick: auth.user.nick, state: state, t: Date.now() }));
      } else {
        localStorage.removeItem(SESS_KEY);
      }
    } catch (e) {}
  }

  var pushTimer = null, pushing = false, pushAgain = false, offlineWarned = false;

  function saveLocal() { writeSession(); }

  /** 진행도를 서버(/gacha/users/{id}/state)에 자동 저장 (디바운스) */
  function saveState(opts) {
    if (!auth.user) return;
    state.updatedAt = Date.now();
    saveLocal();
    clearTimeout(pushTimer);
    pushTimer = setTimeout(pushRemote, (opts && opts.immediate) ? 0 : 450);
  }

  function pushRemote() {
    if (!auth.user) return;
    if (pushing) { pushAgain = true; return; }
    pushing = true;
    var uid = auth.user.id;
    /* 🛡️ 저장 직전 우편 수령 원장을 state 에 다시 합침 — 통째 저장이 수령 기록을 지우지 않게 */
    try { mergeMailLedger(mailLedger); } catch (e) {}
    var payload;
    try { payload = JSON.parse(JSON.stringify(state)); } catch (e) { payload = state; }
    FB.putState(uid, payload).then(function () {
      pushing = false; offlineWarned = false;
      if (pushAgain) { pushAgain = false; pushRemote(); }
    }, function (err) {
      pushing = false;
      console.warn('서버 저장 실패 — 잠시 후 다시 시도합니다.', err);
      if (!offlineWarned) { offlineWarned = true; toast('서버에 저장하지 못했어요. 연결되면 다시 저장할게요.', 'warn'); }
      clearTimeout(pushTimer);
      pushTimer = setTimeout(pushRemote, 4000);
    });
  }

  /** 탭을 닫거나 백그라운드로 갈 때 밀린 저장을 바로 전송 */
  function flushState() {
    if (!auth.user) return;
    clearTimeout(pushTimer);
    try { FB.putStateKeepalive(auth.user.id, JSON.parse(JSON.stringify(state))); } catch (e) {}
  }
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') flushState(); });
  window.addEventListener('pagehide', flushState);
  /* 🟢 접속자 — 탭을 닫거나 다른 곳으로 이동하면 바로 내 접속 기록을 지웁니다 */
  window.addEventListener('pagehide', function () { presenceLeave(); });
  window.addEventListener('beforeunload', function () { presenceLeave(); });

  function loadImages() {
    if (!storageOK) return {};
    try { return JSON.parse(localStorage.getItem(IMG_KEY) || '{}') || {}; }
    catch (e) { return {}; }
  }
  var images = loadImages();

  function saveImages() {
    if (!storageOK) { toast('이 브라우저에서는 이미지를 저장할 수 없습니다.', 'warn'); return false; }
    try { localStorage.setItem(IMG_KEY, JSON.stringify(images)); return true; }
    catch (e) { toast('이미지 저장 공간이 가득 찼습니다. 일부를 초기화해 주세요.', 'warn'); return false; }
  }

  /* ── 카드 아트 (사진 or SVG 플레이스홀더) ───────────────────────────── */
  function placeholderSVG(card, meta) {
    var uid = 'p' + card.id.replace(/[^a-zA-Z0-9]/g, '');
    var g = meta.color, g2 = meta.color2;
    var rays = '';
    for (var i = 0; i < 18; i++) {
      var ang = (i * 360 / 18) * Math.PI / 180;
      rays += '<line x1="150" y1="150" x2="' + (150 + Math.cos(ang) * 215).toFixed(1) +
        '" y2="' + (150 + Math.sin(ang) * 255).toFixed(1) + '"/>';
    }
    var dots = '';
    for (var d = 0; d < 20; d++) {
      var dx = 14 + ((d * 61) % 272), dy = 14 + ((d * 97) % 290);
      dots += '<circle cx="' + dx + '" cy="' + dy + '" r="' + (d % 3 === 0 ? 1.5 : .8) +
        '" fill="#fff" opacity="' + (0.07 + (d % 4) * .05).toFixed(2) + '"/>';
    }
    function spark(x, y, sz, o) {
      return '<path d="M' + x + ' ' + (y - sz) +
        ' L' + (x + sz * .26) + ' ' + (y - sz * .26) +
        ' L' + (x + sz) + ' ' + y +
        ' L' + (x + sz * .26) + ' ' + (y + sz * .26) +
        ' L' + x + ' ' + (y + sz) +
        ' L' + (x - sz * .26) + ' ' + (y + sz * .26) +
        ' L' + (x - sz) + ' ' + y +
        ' L' + (x - sz * .26) + ' ' + (y - sz * .26) + ' Z" fill="#fff" opacity="' + o + '"/>';
    }

    return '' +
      '<svg viewBox="0 0 300 400" preserveAspectRatio="xMidYMid slice" class="ph-svg" role="img" aria-label="' + card.name + ' 이미지 대기 중 플레이스홀더">' +
      '<defs>' +
        '<linearGradient id="bg' + uid + '" x1="0.1" y1="0" x2="0.75" y2="1">' +
          '<stop offset="0" stop-color="' + g2 + '" stop-opacity=".5"/>' +
          '<stop offset="46%" stop-color="#141a35"/>' +
          '<stop offset="100%" stop-color="#05060d"/>' +
        '</linearGradient>' +
        '<radialGradient id="halo' + uid + '" cx="50%" cy="37%" r="48%">' +
          '<stop offset="0" stop-color="' + g + '" stop-opacity=".62"/>' +
          '<stop offset="40%" stop-color="' + g + '" stop-opacity=".26"/>' +
          '<stop offset="74%" stop-color="' + g + '" stop-opacity=".07"/>' +
          '<stop offset="100%" stop-color="' + g + '" stop-opacity="0"/>' +
        '</radialGradient>' +
        '<linearGradient id="body' + uid + '" x1="0.15" y1="0" x2="0.6" y2="1">' +
          '<stop offset="0" stop-color="#59639f"/>' +
          '<stop offset="30%" stop-color="#2b3260"/>' +
          '<stop offset="100%" stop-color="#121731"/>' +
        '</linearGradient>' +
        '<linearGradient id="rim' + uid + '" x1="0" y1="0" x2="0.4" y2="1">' +
          '<stop offset="0" stop-color="' + g + '" stop-opacity="0"/>' +
          '<stop offset="38%" stop-color="' + g + '" stop-opacity=".95"/>' +
          '<stop offset="100%" stop-color="#ffffff" stop-opacity=".7"/>' +
        '</linearGradient>' +
        '<linearGradient id="beam' + uid + '" x1="0" y1="0" x2="0" y2="1">' +
          '<stop offset="0" stop-color="' + g + '" stop-opacity="0"/>' +
          '<stop offset="42%" stop-color="#ffffff" stop-opacity=".13"/>' +
          '<stop offset="100%" stop-color="' + g + '" stop-opacity="0"/>' +
        '</linearGradient>' +
      '</defs>' +

      '<rect width="300" height="400" fill="url(#bg' + uid + ')"/>' +
      '<rect x="98" y="36" width="104" height="300" fill="url(#beam' + uid + ')"/>' +
      '<circle cx="150" cy="150" r="132" fill="url(#halo' + uid + ')"/>' +
      '<g stroke="' + g + '" stroke-width="1" opacity=".15">' + rays + '</g>' +
      '<circle cx="150" cy="150" r="96" fill="none" stroke="' + g + '" stroke-opacity=".34" stroke-dasharray="2 9"/>' +
      '<circle cx="150" cy="150" r="84" fill="none" stroke="' + g + '" stroke-opacity=".12"/>' +
      '<g opacity=".65">' + dots + '</g>' +

      /* ── 실루엣 ── */
      '<g>' +
        /* 뒤로 흐르는 장발 */
        '<path d="M150 92 C124 92 110 112 110 145 C110 180 106 210 98 238 C95 250 104 258 114 253 C119 224 122 194 122 170 L122 148 C122 122 133 106 150 106 C167 106 178 122 178 148 L178 170 C178 194 181 224 186 253 C196 258 205 250 202 238 C194 210 190 180 190 145 C190 112 176 92 150 92 Z" fill="#0a0e1e"/>' +
        /* 코트 (어깨 → 밑으로 테이퍼) */
        '<path d="M150 182 C131 184 117 196 111 219 L103 332 L197 332 L189 219 C183 196 169 184 150 182 Z" fill="url(#body' + uid + ')"/>' +
        /* 목 */
        '<path d="M141 166 h18 v20 l-9 6 -9 -6 Z" fill="#070a16"/>' +
        /* 머리 */
        '<ellipse cx="150" cy="139" rx="30" ry="36" fill="#0d1226"/>' +
        /* 앞머리 */
        '<path d="M120 137 C120 107 133 93 150 93 C167 93 180 107 180 137 C172 119 162 111 152 107 C144 118 132 122 125 116 C121 122 121 129 120 137 Z" fill="#090d1b"/>' +
        /* 가슴 엠블럼 */
        '<path d="M150 232 l7 10 -7 10 -7 -10 Z" fill="' + g + '" opacity=".45"/>' +
        /* 림 라이트 */
        '<path d="M121 122 C116 151 121 172 134 187" fill="none" stroke="url(#rim' + uid + ')" stroke-width="2.8" stroke-linecap="round"/>' +
        '<path d="M112 219 C106 252 103 292 103 326" fill="none" stroke="url(#rim' + uid + ')" stroke-width="2.4" stroke-linecap="round"/>' +
        '<path d="M179 124 C184 148 181 166 173 180" fill="none" stroke="' + g + '" stroke-opacity=".3" stroke-width="1.6" stroke-linecap="round"/>' +
        '<path d="M189 219 C194 250 196 288 196 322" fill="none" stroke="' + g + '" stroke-opacity=".18" stroke-width="1.6" stroke-linecap="round"/>' +
      '</g>' +

      /* 부유 파편 */
      '<g fill="' + g + '" opacity=".55">' +
        '<rect x="52" y="108" width="9" height="9" rx="2" transform="rotate(24 56 112)"/>' +
        '<rect x="236" y="184" width="12" height="12" rx="3" transform="rotate(-18 242 190)"/>' +
        '<rect x="206" y="286" width="7" height="7" rx="2" transform="rotate(40 209 289)"/>' +
      '</g>' +

      spark(58, 96, 9, .85) + spark(244, 120, 7, .68) + spark(74, 232, 6, .45) + spark(226, 262, 5, .4) +

      /* 이미지 대기 라벨 */
      '<g>' +
        '<rect x="100" y="281" width="100" height="17" rx="8.5" fill="#05060d" fill-opacity=".66" stroke="' + g + '" stroke-opacity=".45"/>' +
        '<text x="150" y="293.5" text-anchor="middle" font-family="Noto Sans KR, sans-serif" font-size="8.4" fill="#e8ecff" fill-opacity=".85" letter-spacing=".3">이미지 대기 중 · ' + card.grade + '</text>' +
      '</g>' +
      '</svg>';
  }

  function artSources(card) {
    if (card.img) return [card.img];
    if (CFG.autoDetectArt) {
      return CFG.cardArtExts.map(function (ext) { return CFG.cardArtDir + card.id + '.' + ext; });
    }
    return [];
  }

  function mountArt(container, card, opts) {
    opts = opts || {};
    var meta = META[card.grade];
    var srcs = artSources(card);
    if (!srcs.length) {
      container.innerHTML = placeholderSVG(card, meta);
      return;
    }
    var isVideo = card.mediaType === 'video';
    if (card.fit === 'contain') {
      container.classList.add('contain-art');
      if (!isVideo) {
        var bg = document.createElement('div');
        bg.className = 'art-bg';
        bg.style.backgroundImage = 'url("' + srcs[0].replace(/"/g, '%22') + '")';
        container.appendChild(bg);
      }
    }
    if (isVideo) {
      // 동영상 카드: <video autoplay loop muted playsinline> 로 카드 영역에서 조용히 반복 재생
      var vid = document.createElement('video');
      vid.autoplay = true; vid.loop = true; vid.muted = true; vid.defaultMuted = true; vid.playsInline = true;
      vid.setAttribute('autoplay', ''); vid.setAttribute('loop', '');
      vid.setAttribute('muted', ''); vid.setAttribute('playsinline', '');
      vid.setAttribute('aria-label', card.name + ' 동영상 카드');
      vid.preload = 'metadata';
      vid.addEventListener('error', function () {
        vid.remove();
        container.classList.remove('contain-art');
        container.innerHTML = placeholderSVG(card, meta);
      });
      vid.src = srcs[0];
      container.appendChild(vid);
      try { var pr = vid.play(); if (pr && pr.catch) pr.catch(function () {}); } catch (e) {}
      return;
    }
    var i = 0;
    var img = new Image();
    img.alt = card.name + ' 일러스트';
    img.decoding = 'async';
    /* 📱 긴 목록(도감 등)은 화면에 들어올 때만 이미지를 받아옵니다 */
    if (opts.lazy) img.loading = 'lazy';
    img.addEventListener('error', function () {
      i += 1;
      if (i < srcs.length) { img.src = srcs[i]; return; }
      img.remove();
      container.classList.remove('contain-art');
      container.innerHTML = placeholderSVG(card, meta);
    });
    img.addEventListener('load', function () { container.classList.add('has-img'); });
    img.src = srcs[0];
    container.appendChild(img);
  }

  /** 카드 DOM 생성 */
  function buildCard(card, opts) {
    opts = opts || {};
    if (card && card.__supporter) return buildSupporterResultCard(card, opts);
    var meta = META[card.grade];
    var el = document.createElement('article');
    el.className = 'card ' + gradeClass(card.grade)
      + (meta.holo ? ' holo' : '')
      + (opts.locked ? ' locked' : '')
      + (opts.showNew ? ' has-new' : '');
    el.dataset.id = card.id;
    el.dataset.grade = card.grade;

    var art = document.createElement('div');
    art.className = 'card-art';
    if (opts.locked) art.innerHTML = placeholderSVG(card, meta);
    else mountArt(art, card, opts);
    el.appendChild(art);

    var veil = document.createElement('div');
    veil.className = 'card-veil';
    el.appendChild(veil);

    var holo = document.createElement('div');
    holo.className = 'card-holo';
    el.appendChild(holo);

    if (opts.showNew) {
      var nb = document.createElement('span');
      nb.className = 'card-new';
      nb.textContent = 'NEW';
      el.appendChild(nb);
    }

    var gb = document.createElement('span');
    gb.className = 'card-grade';
    gb.textContent = card.grade;
    el.appendChild(gb);

    if (card.featured) {
      var pk = document.createElement('span');
      pk.className = 'card-pickup';
      pk.textContent = '픽업';
      el.appendChild(pk);
    }

    if (opts.count > 1) {
      var cc = document.createElement('span');
      cc.className = 'card-count';
      cc.textContent = '×' + opts.count;
      el.appendChild(cc);
    }

    if (opts.enhance > 0) {
      var eh = document.createElement('span');
      eh.className = 'card-enh' + (opts.enhance >= 10 ? ' max' : '');
      niText(eh, (opts.enhance >= 10 ? '✨ MAX' : '⚡+' + opts.enhance));
      el.appendChild(eh);
    }
    if (opts.cardLv > 1) {
      var clv = document.createElement('span');
      clv.className = 'card-lv';
      clv.textContent = 'Lv.' + opts.cardLv;
      el.appendChild(clv);
    }

    var info = document.createElement('div');
    info.className = 'card-info';
    var bar = document.createElement('span');
    bar.className = 'card-bar';
    info.appendChild(bar);
    var nm = document.createElement('b');
    nm.textContent = opts.locked ? '???' : card.name;
    var ti = document.createElement('i');
    ti.textContent = opts.locked ? '미보유 · 등급 ' + card.grade : card.title;
    info.appendChild(nm);
    info.appendChild(ti);
    el.appendChild(info);

    return el;
  }

  /* ── 토스트 ──────────────────────────────────────────────────────────── */
  function toast(msg, kind) {
    var box = $('#toasts');
    var el = document.createElement('div');
    el.className = 'toast' + (kind ? ' ' + kind : '');
    el.innerHTML = niRich(msg);
    box.appendChild(el);
    setTimeout(function () {
      el.style.opacity = '0';
      el.style.transform = 'translateY(8px)';
      setTimeout(function () { el.remove(); }, 260);
    }, 2400);
  }

  /* ── 배너 / 상태 렌더 ────────────────────────────────────────────────── */
  /* 배너 2종: 'pickup' ⭐ 픽업 뽑기(80천장/50:50/160확천) · 'standard' 🌌 상시 뽑기(픽뚫 풀 전용, stdPity 별도) */
  var curBanner = 'pickup';
  var BANNER_KEYS = ['pickup', 'rerun', 'standard', 'supporter'];
  try {
    var sbv = localStorage.getItem('ng_banner');
    if (sbv === 'standard' || sbv === 'rerun' || sbv === 'supporter') curBanner = sbv;
  } catch (e) {}
  function stdOpen() { return !!(E.offBannerList && E.offBannerList().length > 0); }
  function rerunOpen() { return !!(E.rerunCard && E.rerunCard()); }

  /* ── 🌀 고유 스킬 도우미 (data/skills.js · 등급/픽뚫 배수를 반영한 현재 수치) ── */
  function skillOf(card, enh) {
    if (!SK || !card) return null;
    return SK.info(card, enh == null ? 0 : enh, ssspStatMul(card));
  }
  /** 🌠 파트너를 일반 뽑기와 같은 공개 카드로 그립니다 (buildResultCard 공용) */
  function buildSupporterResultCard(sup, opts) {
    opts = opts || {};
    var meta = META[sup.grade] || META['SSS+'];
    var el = document.createElement('article');
    el.className = 'partner-rcard ' + gradeClass(sup.grade) + (opts.showNew ? ' has-new' : '');
    el.dataset.id = sup.id || '';
    el.dataset.grade = sup.grade || 'SSS+';
    el.style.setProperty('--g', meta.color);
    var b = sup.bonus || {};
    var chips = '';
    if (b.hp) chips += '<span class="prc-st hp">' + ico('heart') + ' HP +' + fmt(b.hp) + '</span>';
    if (b.atk) chips += '<span class="prc-st atk">' + ico('sword') + ' 공격 +' + fmt(b.atk) + '</span>';
    if (b.def) chips += '<span class="prc-st def">' + ico('shield') + ' 방어 +' + fmt(b.def) + '</span>';
    el.innerHTML =
      '<div class="prc-art">' + (sup.img
        ? '<img class="prc-img" src="' + esc(sup.img) + '" alt="' + esc((sup.name || '') + ' 일러스트') + '" />'
        : '<span class="prc-fallback">' + ico('warp') + '</span>') + '</div>' +
      '<span class="prc-badge">' + ico('warp') + ' 파트너</span>' +
      '<span class="prc-grade">' + esc(sup.grade || 'SSS+') + '</span>' +
      (opts.showNew ? '<span class="prc-new">NEW</span>' : '') +
      '<div class="prc-info">' +
        '<b class="prc-name">' + esc(sup.name || '') + '</b>' +
        '<p class="prc-sub">' + esc(sup.sub || '') + '</p>' +
        (chips ? '<div class="prc-stats">' + chips + '</div>' : '') +
      '</div>';
    return el;
  }

  /** 🌀 스킬 이름 뱃지 (목록 · 카드 상세 · 강화 창에서 공용) */
  function skillChipHtml(card, enh) {
    var s = skillOf(card, enh);
    if (!s) return '';
    return '<span class="sk-chip" title="' + esc(s.brief) + '">' + s.icon + ' ' + esc(s.name) +
      ' <span class="sk-t">' + esc(s.label) + '</span></span>';
  }
  /** 🌠 파트너 장착 슬롯 — 카드 상세 · ⚡ 강화 · 배틀 준비 공용 (누르면 장착/교체) */
  function supporterSlotHtml(opts) {
    opts = opts || {};
    var cardId = opts.cardId || '';
    var sup = cardId ? E.equippedSupporter(state, cardId) : null;
    var b = sup ? E.supporterBonus(sup, cardId) : null;
    var owned = supOwnedIds().length;
    var card = cardId ? E.BY_ID[cardId] : null;
    var gradeOK = !card || (E.canEquipSupporterOn ? E.canEquipSupporterOn(card) : true);
    var title, sub, tag;
    if (cardId && !gradeOK) {
      return '<button class="supporter-slot is-locked" type="button" data-sup-slot="" data-sup-locked="' + esc(cardId) + '">' +
        '<span class="ss-ico" aria-hidden="true">' + ico('lock') + '</span>' +
        '<span class="ss-tx"><b>' + ico('warp') + ' 파트너 장착 불가</b>' +
          '<span><b>S등급 이상</b> 카드에만 파트너를 장착할 수 있어요 · 이 카드는 ' + ico('bolt') + ' 강화 · ' + ico('growth') + ' 레벨업만 할 수 있어요</span></span>' +
        '<i class="ss-tag">S+ 전용</i>' +
      '</button>';
    }
    if (sup) {
      title = ico('warp') + ' ' + esc(sup.name) + ' · ' + esc(sup.grade);
      sub = '장착 중' + (b ? ' · ' + ico('heart') + '+' + fmt(b.hp) + ' ' + ico('sword') + '+' + fmt(b.atk) + ' ' + ico('shield') + '+' + fmt(b.def) : '') + (b && b.match ? ' · ✦ 전용 일치' : '');
      tag = '교체';
    } else if (!cardId) {
      title = ico('warp') + ' 내 파트너';
      sub = owned ? ('보유 ' + fmt(owned) + '종 · 눌러서 장착 현황 보기') : '아직 보유한 파트너가 없어요 · ' + ico('warp') + ' 탭에서 뽑기';
      tag = owned ? '보기' : '뽑기';
    } else if (owned) {
      title = ico('warp') + ' 파트너 장착 슬롯';
      sub = '보유 ' + fmt(owned) + '종 · 눌러서 장착 (카드마다 1칸)';
      tag = '장착';
    } else {
      title = ico('warp') + ' 파트너 장착 슬롯';
      sub = E.supportersOpen() ? '아직 뽑은 파트너가 없어요 · ' + ico('warp') + ' 탭에서 뽑기' : '관리자가 파트너를 등록하면 열립니다';
      tag = '비어 있음';
    }
    return '<button class="supporter-slot' + (sup ? ' is-on' : '') + (opts.cls ? ' ' + opts.cls : '') + '" type="button" data-sup-slot="' + esc(cardId) + '">' +
      '<span class="ss-ico" aria-hidden="true">' + ico('warp') + '</span>' +
      '<span class="ss-tx"><b>' + title + '</b><span>' + sub + '</span></span>' +
      '<i class="ss-tag">' + tag + '</i>' +
    '</button>';
  }
  /** 🌠 장착 슬롯 클릭 연결 (모달이 그려진 뒤 호출) */
  function bindSupporterSlots(root) {
    $$('[data-sup-slot]', root || document).forEach(function (b) {
      if (b.dataset.supBound) return;
      b.dataset.supBound = '1';
      b.addEventListener('click', function () {
        var lockedId = b.dataset.supLocked;
        if (lockedId) {
          var lc = E.BY_ID[lockedId];
          toast('S등급 이상 카드에만 파트너를 장착할 수 있어요. (이 카드: ' + (lc ? lc.grade : '?') + ')', 'warn');
          return;
        }
        var cid = b.dataset.supSlot;
        if (cid) openSupporterPicker(cid);
        else openSupporterBox();
      });
    });
  }
  var STD_LOCK_MSG = '상시(픽뚫) 캐릭터가 아직 등록되지 않았어요. 관리자가 픽뚫 풀에 카드를 추가하면 열립니다.';
  var RERUN_LOCK_MSG = '복각 캐릭터가 아직 지정되지 않았어요. 관리자가 ' + ico('rerun') + ' 복각 캐릭터를 지정하면 열립니다.';

  /* ⏳ 배너 종료 시각 (/gacha/config/bannerEnds) — 1초마다 실시간 카운트다운 */
  var bannerEnds = { pickup: 0, rerun: 0, standard: 0, supporter: 0, special: 0, specialPartner: 0 };
  /** 배너 → bannerEnds 키 (복각 파트너는 supporterRerun, Special Partner는 specialPartner) */
  function bannerEndKey(b) {
    if (b === 'supprerun') return 'supporterRerun';
    if (b === 'specialpartner') return 'specialPartner';
    return b;
  }
  function bannerEndMs(b) { return Number(bannerEnds[bannerEndKey(b)]) || 0; }
  /** 종료 시각이 지났는가 (0 = 무기한 → 언제나 false) */
  function bannerEnded(b) {
    var e = bannerEndMs(b);
    return e > 0 && Date.now() >= e;
  }
  var BANNER_END_KEYS = ['pickup', 'rerun', 'standard', 'supporter', 'supporterRerun', 'special', 'specialPartner'];
  function applyBannerEnds(raw) {
    var o = (raw && typeof raw === 'object') ? raw : {};
    BANNER_END_KEYS.forEach(function (k) {
      bannerEnds[k] = Math.max(0, Number(o[k]) || 0);
    });
    renderBannerTimer();
    /* 새 종료 일시(미래 또는 무기한)가 반영되면 종료로 잠겼던 뽑기 버튼이 즉시 다시 열립니다 */
    try { renderStatus(); } catch (e) {}
  }
  /* ══════════════════════════════════════════════════════════════════════
   *  🚀 새 버전 감지 — 배포된 에셋 버전(?v=) vs /config/clientVersion
   *   · 60초마다 + 창 복귀(visibilitychange/focus) 시 확인
   *   · 새 버전이면 새로고침 안내 팝업 (같은 버전은 닫으면 다시 안 뜸)
   * ==================================================================== */
  var LS_UPDATE_SEEN = 'ng_update_dismissed';
  var updatePopVer = 0;
  /** 지금 실행 중인 index.html 의 에셋 버전 */
  function currentAssetVersion() {
    var nums = [];
    try {
      $$('link[rel="stylesheet"], script[src]').forEach(function (el) {
        var u = el.getAttribute('href') || el.getAttribute('src') || '';
        var m = /[?&]v=(\d+)/.exec(u);
        if (m) nums.push(Number(m[1]));
      });
    } catch (e) {}
    return nums.length ? Math.max.apply(null, nums) : 0;
  }
  /* ── 🆕 업데이트 배지 (NEW / UP) ─────────────────────────────────────────
   *  · 버전별로 바뀐 주요 버튼 위에 작은 NEW / UP 알약 배지를 보여 줍니다.
   *  · 눌러서 해당 창을 열면 localStorage(ng_feature_seen) 에 버전:키를 기록 → 배지가 사라짐
   *  · UPDATED_FEATURES 에 새 버전 항목을 추가하면 다음 업데이트 때 그 버튼들에 다시 NEW
   * ==================================================================== */
  var LS_FEAT_SEEN = 'ng_feature_seen';
  var UPDATED_FEATURES = {
    182: [
      { key: 'doublepickup', sel: '#homeWarp', alts: ['#hFeatureGo', '#bannerTitle'], label: 'UPDATE', title: '더블 픽업 — 메인 픽업 최대 2명 · 뽑을 캐릭터를 직접 선택' }
    ],
    175: [
      { key: 'collection', sel: '#btnEnhance', alts: ['[data-open="collection"]', '#btnEnhanceWide', '#btnCapEnhance'], label: 'NEW', title: '도감 · 강화 · 레벨업 — 2단 4탭 육성 UI로 개편' },
      { key: 'adventure', sel: '#homeAdventure', alts: ['[data-adv-go]'], label: 'NEW', title: '모험 — 스토리 챕터 1 · 2 · 3 (72스테이지)' },
      { key: 'settings', sel: '#btnSettings', alts: [], label: 'NEW', title: '설정 — 소리 세부 조절' },
      { key: 'warp', sel: '#homeWarp', alts: ['#hFeatureGo'], label: 'UP', title: 'Special Warp · Special Partner — 매 ★5마다 항상 50:50' },
      { key: 'specialpartner', sel: '#tabSpecialPartner', alts: ['#tabSpecial'], label: 'NEW', title: 'Special Partner — 영문 이름 통일 · 확천 없음' }
    ]
  };
  function featSeenMap() {
    try { return JSON.parse(localStorage.getItem(LS_FEAT_SEEN) || '{}') || {}; } catch (e) { return {}; }
  }
  function featSeenHas(fver, key) { return !!featSeenMap()[fver + ':' + key]; }
  function featSeenMark(fver, key) {
    try {
      var m = featSeenMap();
      m[fver + ':' + key] = Date.now();
      localStorage.setItem(LS_FEAT_SEEN, JSON.stringify(m));
    } catch (e) {}
  }
  function latestFeatureVer(ver) {
    var keys = Object.keys(UPDATED_FEATURES).map(Number).filter(function (n) { return n <= ver; }).sort(function (a, b) { return b - a; });
    return keys.length ? keys[0] : 0;
  }
  function updateBadgesFor(ver) {
    var fver = latestFeatureVer(ver || currentAssetVersion());
    if (!fver) return [];
    return (UPDATED_FEATURES[fver] || []).map(function (f) {
      return { ver: fver, key: f.key, sel: f.sel, label: 'UPDATE', title: f.title || '', seen: featSeenHas(fver, f.key) };
    });
  }
  function applyUpdateBadges() {
    $$('.upd-badge').forEach(function (b) { if (b.parentNode) b.parentNode.removeChild(b); });
    var list = updateBadgesFor();
    list.forEach(function (f) {
      if (f.seen) return;
      var el = $(f.sel);
      if (!el) return;
      if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
      var b = document.createElement('span');
      b.className = 'upd-badge' + (f.label === 'UP' ? ' up' : '') + (el.classList.contains('nav-btn') ? ' on-nav' : (el.classList.contains('banner-tab') ? ' on-tab' : ''));
      b.textContent = f.label;
      b.dataset.updKey = f.ver + ':' + f.key;
      b.title = f.title;
      b.setAttribute('aria-hidden', 'true');
      el.appendChild(b);
      if (!el.dataset.updBound) {
        el.dataset.updBound = '1';
        el.addEventListener('click', function () {
          var bb = el.querySelector('.upd-badge');
          if (!bb) return;
          var p = String(bb.dataset.updKey || '').split(':');
          if (p.length === 2) featSeenMark(p[0], p[1]);
          applyUpdateBadges();
        }, true);
      }
      (f.alts || []).forEach(function (asel) {
        $$(asel).forEach(function (alt) {
          if (alt.dataset.updAltBound) return;
          alt.dataset.updAltBound = '1';
          alt.addEventListener('click', function () {
            if (featSeenHas(f.ver, f.key)) return;
            featSeenMark(f.ver, f.key);
            applyUpdateBadges();
          }, true);
        });
      });
    });
  }
  window.GachaUpdateBadges = {
    list: function (ver) { return updateBadgesFor(ver); },
    apply: applyUpdateBadges,
    clear: function () { try { localStorage.removeItem(LS_FEAT_SEEN); } catch (e) {} applyUpdateBadges(); },
    map: UPDATED_FEATURES
  };

  function updateDismissed(ver) {
    try { return localStorage.getItem(LS_UPDATE_SEEN) === String(ver); } catch (e) { return false; }
  }
  function showUpdatePop(ver) {
    var el = $('#updatePop');
    if (!el || !ver || updateDismissed(ver)) return false;
    updatePopVer = ver;
    el.hidden = false;
    document.body.classList.add('update-on');
    return true;
  }
  function checkForUpdate() {
    var cur = currentAssetVersion();
    /* ① 관리자가 지정한 최신 버전 (/gacha/config/clientVersion) */
    try {
      var p = FB.get('/config/clientVersion');
      if (p && p.then) p.then(function (v) {
        var ver = Number(v && (v.v != null ? v.v : v)) || 0;
        if (ver && cur && ver > cur) showUpdatePop(ver);
      }, function () {});
    } catch (e) {}
    /* ② 배포된 index.html 의 ?v= (캐시 무시) */
    try {
      if (location.protocol === 'file:') return;      // 로컬 파일에서는 서버 버전 확인 불가
      fetch('index.html?_=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.text(); }).then(function (html) {
        var m = /style\.css\?v=(\d+)/.exec(html || '');
        var ver = m ? Number(m[1]) : 0;
        if (ver && cur && ver > cur) showUpdatePop(ver);
      }).catch(function () {});
    } catch (e) {}
  }
  function bindUpdateChecker() {
    var now = $('#upNow'), later = $('#upLater');
    if (now) now.addEventListener('click', function () {
      try { location.replace(location.pathname + '?v=' + Date.now()); } catch (e) { location.reload(); }
    });
    if (later) later.addEventListener('click', function () {
      try { localStorage.setItem(LS_UPDATE_SEEN, String(updatePopVer || 0)); } catch (e) {}
      var el = $('#updatePop'); if (el) el.hidden = true;
      document.body.classList.remove('update-on');
    });
    checkForUpdate();
    setInterval(checkForUpdate, 60000);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) checkForUpdate(); });
    window.addEventListener('focus', checkForUpdate);
  }

  function two(n) { return (n < 10 ? '0' : '') + n; }
  function fmtRemain(ms) {
    var t = Math.max(0, Math.floor(ms / 1000));
    return two(Math.floor(t / 86400)) + '일 ' + two(Math.floor((t % 86400) / 3600)) + '시간 ' +
      two(Math.floor((t % 3600) / 60)) + '분 ' + two(t % 60) + '초';
  }
  function renderBannerTimer() {
    var supEl = $('#supTimer');
    if (supEl) {
      var supEnd = Number(bannerEnds.supporter) || 0;
      var supLeft = supEnd - Date.now();
      niText(supEl, !supEnd ? '⏳ 상시 진행 중' : (supLeft <= 0 ? '⏰ 종료됨' : '⏳ ' + fmtRemain(supLeft) + ' 후 종료'));
      supEl.classList.toggle('is-end', !!supEnd && supLeft <= 0);
    }
    var el = $('#bannerTimer');
    if (!el) return;
    var endKey = curBanner === 'supprerun' ? 'supporterRerun' : (curBanner === 'specialpartner' ? 'specialPartner' : curBanner);
    var end = Number(bannerEnds[endKey]) || 0;
    if (!end) { niText(el, '⏳ 상시 진행 중'); el.classList.remove('is-end'); return; }
    var left = end - Date.now();
    if (left <= 0) {
      niText(el, '⏰ 종료됨'); el.classList.add('is-end');
      /* 종료 시각을 넘긴 순간 뽑기 버튼을 즉시 잠급니다 (한 번만) */
      var b1 = $('#btnPull1');
      if (b1 && !b1.disabled) { try { renderStatus(); } catch (e) {} }
      return;
    }
    el.classList.remove('is-end');
    niText(el, '⏳ ' + fmtRemain(left) + ' 후 종료');
  }
  /* ⚡ 모달이 열려 있거나 탭이 숨겨진 동안에는 1초 카운트다운 DOM 갱신을 건너뜁니다 */
  setInterval(function () {
    if (document.hidden || document.body.classList.contains('modal-open')) return;
    renderBannerTimer();
  }, 1000);
  /* ⚡ 번개 에너지 — 1초마다 자동 충전 정산 + 남은 시간/보유 표시 갱신 (모달이 열려 있어도 동작) */
  setInterval(staminaOnlineTick, 1000);
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') staminaOnlineTick();
  });

  /** 화면에서 실제로 선택된 배너 탭 (aria-selected) — 변수와 화면이 어긋나도 화면을 기준으로 판단 */
  function selectedBannerDom() {
    var map = [['tabPickup', 'pickup'], ['tabRerun', 'rerun'], ['tabStandard', 'standard'],
               ['tabSupporter', 'supporter'], ['tabSuppRerun', 'supprerun'],
               ['tabSpecial', 'special'], ['tabSpecialPartner', 'specialpartner']];
    for (var i = 0; i < map.length; i++) {
      var el = document.getElementById(map[i][0]);
      if (el && el.getAttribute('aria-selected') === 'true') return map[i][1];
    }
    return null;
  }
  function isPartnerBanner(b) { return b === 'supporter' || b === 'supprerun'; }

  /** 현재 선택된 배너 종류에 맞춰 뽑기 실행 (파트너 픽업 · 복각 포함)
   *  ⚠️ 화면에 보이는 탭(aria-selected)과 curBanner 가 다르면 화면 기준으로 맞춥니다.
   *     (배너 변수만 파트너로 남아 메인 픽업 클릭에 파트너 티켓이 나가던 혼선 방지) */
  function pullFromCurrent(n) {
    var domB = selectedBannerDom();
    if (domB && domB !== curBanner) {
      curBanner = domB;
      try { localStorage.setItem('ng_banner', curBanner); } catch (e) {}
    }
    /* ⏰ 픽업 기간이 끝난 배너는 어떤 경로로 와도 뽑을 수 없습니다 */
    if (bannerEnded(curBanner)) {
      toast('⏰ 이 배너의 픽업 기간이 종료되었습니다 — 관리자가 새 픽업을 열면 다시 뽑을 수 있어요.', 'warn');
      try { if (window.Sound) window.Sound.ui('off'); } catch (e) {}
      renderStatus();
      return;
    }
    if (isPartnerBanner(curBanner)) { doSupporterPull(n); return; }
    if (isSpecialBanner(curBanner)) { doSpecialPull(n); return; }
    doPull(n);
  }

  function setBanner(b) {
    if (window.Sound) window.Sound.ui('banner');
    curBanner = (b === 'standard' || b === 'rerun' || b === 'supporter' || b === 'supprerun' || b === 'special' || b === 'specialpartner') ? b : 'pickup';
    try { localStorage.setItem('ng_banner', curBanner); } catch (e) {}
    syncMainBgm();     /* 🍋 탭을 바꾸면 곧바로 BGM 전환 (Special Warp ↔ Special Partner ↔ 일반) */
    [['#tabPickup', 'pickup'], ['#tabRerun', 'rerun'], ['#tabStandard', 'standard'], ['#tabSupporter', 'supporter'], ['#tabSuppRerun', 'supprerun'], ['#tabSpecial', 'special'], ['#tabSpecialPartner', 'specialpartner']].forEach(function (t) {
      var el = $(t[0]);
      if (!el) return;
      el.classList.toggle('is-on', curBanner === t[1]);
      el.setAttribute('aria-selected', curBanner === t[1] ? 'true' : 'false');
    });
    var isSupMode = (curBanner === 'supporter' || curBanner === 'supprerun');
    var stage = $('#heroStage');
    /* 🚫 예전 'supporter 전용 무대' 클래스는 이제 쓰지 않습니다 — 공용 배너 레이아웃을 그대로 사용 */
    if (stage) stage.classList.remove('is-supporter');
    var sup = $('#supporterStage');
    if (sup) { sup.hidden = true; sup.innerHTML = ''; }   /* 파트너도 일반 배너와 같은 무대를 씁니다 */
    renderBanner();
    renderStatus();
    renderBannerTimer();
  }

  /* 🌌 상시 배너 미스터리 프리뷰 — 사진/이름 없이 글씨만 (정체는 뽑아서 확인) */
  function blindStdCardHtml(n) {
    var qs = '';
    for (var i = 0; i < Math.max(1, Math.min(9, n)); i++) qs += '<i>?</i>';
    return '<div class="std-blind" role="img" aria-label="상시(픽뚫) 한정 SSS+ ' + n + '종 · 정체 비공개">' +
      '<span class="std-blind-badge">SSS+</span>' +
      '<span class="std-blind-rays" aria-hidden="true"></span>' +
      '<div class="std-blind-body">' +
        '<b class="std-blind-mark">???</b>' +
        '<span class="std-blind-count">상시(픽뚫) 한정 ' + n + '종</span>' +
        '<span class="std-blind-hint">직접 뽑아서 정체를 확인하세요!</span>' +
      '</div>' +
      '<div class="std-blind-q" aria-hidden="true">' + qs + '</div>' +
      '</div>';
  }

  function renderBanner() {
    /* 🌠 파트너 무대 표식 — 파트너 배너일 때만 유지 (다른 배너로 넘어가면 반드시 해제) */
    var heroStageEl = $('#heroStage');
    if (heroStageEl) {
      heroStageEl.classList.toggle('is-partner-mode', curBanner === 'supporter' || curBanner === 'supprerun');
      heroStageEl.classList.toggle('is-special-mode', isSpecialBanner(curBanner));
    }
    /* ⭐⭐ 더블 픽업 표식 — 메인 픽업 배너에서만 유지 */
    var heroArtEl = $('#heroArt');
    if (heroArtEl) {
      heroArtEl.classList.remove('is-double');
      /* ✨ 피처드 카드 부유 · 오로라 (👑 편집: 끔 / 기본 / 화려함) */
      heroArtEl.classList.toggle('aura-on', auraOn());
      heroArtEl.classList.toggle('aura-hyper', auraHyper());
    }
    var heroLeftEl = document.querySelector('.hero .hero-left');
    if (heroLeftEl) heroLeftEl.classList.remove('has-double');
    /* 🌟 Special Warp · Special Partner — 전용 무대 */
    if (isSpecialBanner(curBanner)) { renderSpecialBanner(curBanner === 'specialpartner'); renderSpecTabState(); return; }
    renderSpecTabState();
    var hero = $('#heroArt');
    var eyebrow = document.querySelector('.hero .eyebrow');
    var factsEl = $('#heroFacts');
    var titleEl = $('#bannerTitle');
    /* 🌠 파트너 탭 — 등록된 파트너가 1개 이상이면 자물쇠가 풀립니다 */
    var tsup = $('#tabSupporter');
    var lockSup = !E.supportersOpen();
    var lsup = $('#tabSupLock');
    if (lsup) lsup.hidden = !lockSup;
    if (tsup) {
      tsup.classList.toggle('is-locked', lockSup);
      tsup.classList.toggle('is-open', !lockSup);
    }
    var supSubEl = $('#tabSupSub');
    var supPick = E.supporterPickup ? E.supporterPickup() : null;
    if (supSubEl) {
      supSubEl.textContent = lockSup
        ? '광추 도약 · 준비 중'
        : ('광추 픽업 · ' + (supPick ? supPick.name : (fmt(E.supporters().length) + '종')));
    }
    /* ♻️ 파트너 복각 탭 */
    var trr = $('#tabSuppRerun');
    var supRerunList = E.supporterRerun ? E.supporterRerun() : [];
    var lockSupR = lockSup || !supRerunList.length;
    var lrr = $('#tabSupRerunLock'); if (lrr) lrr.hidden = !lockSupR;
    if (trr) { trr.classList.toggle('is-locked', lockSupR); trr.classList.toggle('is-open', !lockSupR); }
    var supRrSub = $('#tabSupRerunSub');
    if (supRrSub) supRrSub.textContent = lockSup ? '광추 도약 · 준비 중' : (supRerunList.length ? ('복각 ' + supRerunList.length + '명 · 선택해서 뽑기') : '복각 파트너 미지정');
    var railFoot = $('#railFoot');
    if (railFoot) railFoot.hidden = !lockSup;
    /* 🌠 파트너 픽업 · 파트너 복각 — 일반 배너와 같은 무대(heroStage)를 그대로 씁니다 */
    if (curBanner === 'supporter' || curBanner === 'supprerun') {
      renderSupporterBanner(curBanner === 'supprerun');
      return;
    }
    renderRerunPickRow(false);
    var ts = $('#tabStandard');
    if (ts) {
      var lockTab = !stdOpen();
      var lk = $('#tabStdLock'); if (lk) lk.hidden = !lockTab;
      ts.classList.toggle('is-locked', lockTab);
    }
    var tr = $('#tabRerun');
    if (tr) {
      /* 🔁 복각 캐릭터가 등록되어 있으니 탭 자물쇠 표시는 쓰지 않습니다 (미지정 안내는 배너 안에서) */
      tr.classList.remove('is-locked');
      var lr = $('#tabRerunLock'); if (lr) lr.hidden = true;
    }
    /* 🔁 복각 픽업 배너 */
    if (curBanner === 'rerun') {
      var rc = rerunOpen() ? E.rerunCard() : null;
      var hasOffR = stdOpen();
      if (eyebrow) eyebrow.innerHTML = '<span class="pulse-dot"></span> RERUN PICK-UP · 복각';
      titleEl.textContent = rc ? rc.name : '복각 픽업';
      titleEl.classList.toggle('long', titleEl.textContent.length > 8);
      $('#bannerSub').textContent = rc ? (rc.title + ' — ' + rc.grade + ' RERUN') : '복각 캐릭터 준비 중';
      niText($('#bannerNote'), rc
        ? (hasOffR
          ? 'SSS+ 등장 시 50% 확률로 복각 캐릭터. 픽뚫 시 다음 SSS+는 확천. (⭐ 픽업과 천장 공유)'
          : '복각 캐릭터만 등장 · SSS+ 등장 시 100% 복각 확정! (픽뚫 풀 0장)')
        : RERUN_LOCK_MSG);
      if (factsEl) {
        factsEl.innerHTML = hasOffR
          ? '<li><b>74</b><span>뽑부터 확률 UP</span></li><li><b>50<span>%</span></b><span>복각 확률</span></li><li><b>' + CFG.hardPity + '</b><span>뽑 확정</span></li>'
          : '<li><b>74</b><span>뽑부터 확률 UP</span></li><li><b>100<span>%</span></b><span>복각 확정</span></li><li><b>0</b><span>픽뚫 풀(상시)</span></li>';
      }
      hero.innerHTML = '';
      if (rc) {
        hero.appendChild(buildCard(rc, {}));
        var rib = document.createElement('b');
        rib.className = 'rr-ribbon';
        niText(rib, '🔁 복각 픽업');
        hero.appendChild(rib);
      } else {
        hero.innerHTML = '<div class="std-hero-lock"><span>' + ico('rerun') + '</span><b>RERUN SOON</b><small>관리자가 복각 캐릭터를 지정하면 열립니다</small></div>';
      }
      renderRerunPickRow(true);
      return;
    }
    if (curBanner === 'standard') {
      var off = (E.offBannerList ? E.offBannerList() : []);
      var open = off.length > 0;
      if (eyebrow) eyebrow.innerHTML = '<span class="pulse-dot"></span> STANDARD BANNER · 상시 뽑기';
      titleEl.textContent = open ? '상시 뽑기 — 미스터리 한정' : '상시 뽑기';
      titleEl.classList.toggle('long', titleEl.textContent.length > 8);
      // ⚠️ 상시(픽뚫) 카드는 배너에서 사진·이름을 절대 노출하지 않습니다. 글씨만!
      $('#bannerSub').textContent = open
        ? ('상시(픽뚫) 한정 ' + off.length + '종 · 정체는 뽑아서 확인!')
        : '픽뚫(상시) 캐릭터 등록 대기 중';
      $('#bannerNote').textContent = open
        ? 'SSS+ 등장 시 50% 확률로 상시(픽뚫) 한정 캐릭터가 등장합니다. 현재 픽업 카드는 나오지 않아요. (상시 전용 천장)'
        : STD_LOCK_MSG;
      if (factsEl) {
        var hardStd = stdHardPity();
        factsEl.innerHTML = '<li><b>' + hardStd + '</b><span>상시 뽑 확정</span></li>' +
          '<li><b>' + off.length + '</b><span>한정 캐릭터</span></li>' +
          '<li><b>100<span>%</span></b><span>픽뚫 풀 전용</span></li>';
      }
      hero.innerHTML = open ? blindStdCardHtml(off.length) : '<div class="std-hero-lock"><span>' + ico('galaxy') + '</span><b>COMING SOON</b><small>관리자가 픽뚫(상시) 풀에 SSS+ 카드를 추가하면 열립니다</small></div>';
      return;
    }
    var featured = (E.pickupCard && E.pickupCard()) ||
      E.POOL.filter(function (c) { return !c.deleted && c.id === BANNER.featuredId; })[0] ||
      E.POOL.filter(function (c) { return !c.deleted && !c.hidden; })[0] || null;
    /* ⭐⭐ 더블 픽업 — 메인 픽업이 2명이면 두 캐릭터를 나란히 보여 주고, 유저가 대상을 고릅니다 */
    var plist = (E.pickupList ? E.pickupList() : []).filter(Boolean);
    if (!plist.length && featured) plist = [featured];
    var isDouble = plist.length > 1;
    var title = isDouble ? plist.map(function (c) { return c.name; }).join(' & ') : (featured ? featured.name : BANNER.title);
    if (eyebrow) eyebrow.innerHTML = '<span class="pulse-dot"></span> ' + (isDouble ? 'DOUBLE PICK-UP · 더블 픽업' : 'LIMITED PICK-UP');
    titleEl.textContent = title;
    titleEl.classList.toggle('long', title.length > 8);
    $('#bannerSub').textContent = isDouble
      ? (plist.map(function (c) { return c.title; }).filter(Boolean).join(' · ') + ' — SSS+ DOUBLE PICK UP')
      : (featured ? (featured.title + ' — ' + featured.grade + ' PICK UP') : BANNER.subtitle);
    var hasOff = stdOpen();
    if (isDouble) {
      var sel = featured ? featured.name : '';
      $('#bannerNote').textContent = hasOff
        ? ('지금 선택 — ' + sel + ' · SSS+ 등장 시 선택한 캐릭터 50% · 픽뚫 시 다음 SSS+는 선택한 캐릭터 100% 확정 (두 픽업이 74뽑 UP · ' + CFG.hardPity + '뽑 확정 천장을 함께 써요)')
        : ('지금 선택 — ' + sel + ' · SSS+ 등장 시 100% 선택한 캐릭터 확정! (픽뚫 캐릭터는 추후 공개)');
    } else {
      $('#bannerNote').textContent = hasOff ? BANNER.note : 'SSS+ 등장 시 100% 현재 픽업 확정! (픽뚫 캐릭터는 추후 공개)';
    }
    if (factsEl) {
      if (isDouble) {
        factsEl.innerHTML = '<li><b>74</b><span>뽑부터 확률 UP</span></li>' +
          '<li><b>' + (hasOff ? '50' : '100') + '<span>%</span></b><span>선택 픽업 확률</span></li>' +
          '<li><b>' + CFG.hardPity + '</b><span>뽑 확정</span></li>' +
          '<li><b>2</b><span>명 픽업</span></li>';
      } else {
        factsEl.innerHTML = hasOff
          ? '<li><b>74</b><span>뽑부터 확률 UP</span></li><li><b>50<span>%</span></b><span>픽업 확률</span></li><li><b>' + CFG.hardPity + '</b><span>뽑 확정</span></li>'
          : '<li><b>74</b><span>뽑부터 확률 UP</span></li><li><b>100<span>%</span></b><span>픽업 확정</span></li><li><b>0</b><span>픽뚫 풀(상시)</span></li>';
      }
    }
    hero.innerHTML = '';
    hero.classList.toggle('is-double', isDouble);
    if (heroLeftEl) heroLeftEl.classList.toggle('has-double', isDouble);
    if (isDouble) {
      var wrap = document.createElement('div');
      wrap.className = 'dh-wrap';
      plist.forEach(function (c) {
        var on = !!(featured && featured.id === c.id);
        var cell = document.createElement('button');
        cell.type = 'button';
        cell.className = 'dh-card' + (on ? ' is-on' : '');
        cell.setAttribute('data-dpick', c.id);
        cell.setAttribute('aria-pressed', on ? 'true' : 'false');
        cell.setAttribute('title', c.name + ' — 이 캐릭터로 뽑기');
        cell.appendChild(buildCard(c, {}));
        var tag = document.createElement('b');
        tag.className = 'dh-tag';
        niText(tag, on ? '✓ 선택됨 · 확률 UP' : '누르면 선택');
        cell.appendChild(tag);
        cell.addEventListener('click', function () {
          pickMainPickup(c.id);
          if (window.Sound && window.Sound.ui) window.Sound.ui('tap');
          toast('⭐⭐ ' + c.name + ' 선택 — SSS+ 등장 시 이 캐릭터 50% (픽뚫 시 다음은 100%)', 'gold');
          renderBanner(); renderStatus();
        });
        wrap.appendChild(cell);
      });
      hero.appendChild(wrap);
    } else if (featured) {
      hero.appendChild(buildCard(featured, {}));
    }
    renderPickupPickRow(isDouble, plist, featured);
    addAuraStars(hero);
    if (titleOn) renderTitleScreen();
  }

  /** ✨ 카드 주변 별빛 스파클 (+ 화려함 모드: 광선 레이 · 홀로그램 스윕) */
  function addAuraStars(hero) {
    if (!hero || !auraOn()) return;
    var sp = document.createElement('span');
    sp.className = 'aura-stars';
    sp.setAttribute('aria-hidden', 'true');
    hero.appendChild(sp);
    if (auraHyper()) {
      var rays = document.createElement('span');
      rays.className = 'aura-rays';
      rays.setAttribute('aria-hidden', 'true');
      hero.appendChild(rays);
      var sheen = document.createElement('span');
      sheen.className = 'aura-sheen';
      sheen.setAttribute('aria-hidden', 'true');
      hero.appendChild(sheen);
    }
  }

  /* ⭐⭐ 더블 픽업 — 뽑을 캐릭터 선택 줄 (복각 선택 줄과 같은 모양) */
  function renderPickupPickRow(show, list, cur) {
    var row = $('#rerunPickRow');
    if (!row) return;
    if (!show || !list || !list.length) { return; }   // 단일 픽업이면 아래 renderRerunPickRow(false) 가 숨김
    row.hidden = false;
    row.innerHTML =
      '<div class="rp-head"><b>' + ico('pickup') + ' 더블 픽업 — 뽑을 캐릭터 선택</b>' +
        '<span>' + list.length + '명 중 <b>뽑고 싶은 캐릭터</b>를 누르면 그 캐릭터가 확률 UP 대상이 돼요 · SSS+ 등장 시 <b>50%</b> · 픽뚫 시 다음은 <b>확천</b> · 천장(' + CFG.hardPity + '뽑)은 두 픽업이 <b>공유</b></span></div>' +
      '<div class="rp-row">' + list.map(function (c) {
        var on = !!(cur && cur.id === c.id);
        return '<button class="rp-item' + (on ? ' is-on' : '') + '" style="--g:' + META[c.grade].color + '" type="button" data-ppick="' + esc(c.id) + '">' +
          '<span class="rp-art">' + thumbHtml(c) + '</span>' +
          '<span class="rp-tx"><b>' + esc(c.name) + '</b><i>' + (on ? '✓ 선택됨 · 확률 UP' : '이 캐릭터 뽑기') + '</i></span>' +
        '</button>';
      }).join('') + '</div>';
    $$('[data-ppick]', row).forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.dataset.ppick;
        if (!id) return;
        pickMainPickup(id);
        if (window.Sound && window.Sound.ui) window.Sound.ui('tap');
        var c = E.BY_ID[id];
        toast('⭐⭐ ' + (c ? c.name : id) + ' 선택 — SSS+ 등장 시 50% 확률로 이 캐릭터!', 'gold');
        renderBanner(); renderStatus();
      });
    });
  }

  /* ═════════════════════════════════════════════════════════════════
   *  🌠 파트너 픽업 / ♻️ 파트너 복각 — 일반 캐릭터 픽업과 똑같은 무대 사용
   *  · 왼쪽 카피(타이머·제목·설명·확률) + 오른쪽 아트 + 하단 1회/10회 버튼 + 복각 선택 카드
   * ==================================================================== */
  function renderSupporterBanner(isRerun) {
    var stageEl = $('#heroStage');
    if (stageEl) stageEl.classList.add('is-partner-mode');
    var hero = $('#heroArt');
    var eyebrow = document.querySelector('.hero .eyebrow');
    var factsEl = $('#heroFacts');
    var titleEl = $('#bannerTitle');
    var list = E.supporters ? E.supporters() : [];
    var rerunList = E.supporterRerun ? E.supporterRerun() : [];
    var pick = null;
    if (isRerun) {
      if (rerunList.length) {
        for (var i = 0; i < rerunList.length; i++) {
          if (rerunList[i].id === state.suppRerunPick) { pick = rerunList[i]; break; }
        }
        if (!pick) { pick = rerunList[0]; if (E.setSupporterRerunPick) E.setSupporterRerunPick(state, pick.id); }
      }
    } else {
      var byCfg = supporterPickupId ? (E.supporterById ? E.supporterById(supporterPickupId) : null) : null;
      pick = byCfg || (E.supporterPickup && E.supporterPickup()) || list[0] || null;
    }
    if (eyebrow) eyebrow.innerHTML = '<span class="pulse-dot"></span> ' + (isRerun ? 'SUPPORTER RERUN · 광추 복각' : 'DESTINY SUPPORTER · 광추 픽업');
    if (!list.length || !pick) {
      titleEl.textContent = isRerun ? '파트너 복각' : '파트너 픽업';
      titleEl.classList.remove('long');
      $('#bannerSub').textContent = isRerun ? '복각 파트너 지정 대기 중' : '등록된 파트너 대기 중';
      niText($('#bannerNote'), isRerun
        ? '관리자가 복각 파트너를 지정하면 열립니다. (👑 편집 → 파트너에서 복각 최대 3명 지정)'
        : '관리자가 파트너를 등록하면 열립니다.');
      if (factsEl) factsEl.innerHTML = '<li><b>0</b><span>등록 파트너</span></li><li><b>—</b><span>픽업 미지정</span></li><li><b>' + CFG.hardPity + '</b><span>뽑 확정</span></li>';
      if (hero) hero.innerHTML = '<div class="std-hero-lock"><span>' + ico('warp') + '</span><b>' + (isRerun ? 'RERUN SOON' : 'COMING SOON') + '</b><small>👑 편집 → 파트너에서 지정할 수 있어요</small></div>';
      var rp0 = $('#rerunPickRow'); if (rp0) { rp0.hidden = true; rp0.innerHTML = ''; }
      renderBannerTimer();
      return;
    }
    titleEl.textContent = pick.name;
    titleEl.classList.toggle('long', pick.name.length > 8);
    $('#bannerSub').textContent = (pick.sub || supTargetLabel(pick)) + ' — ' + pick.grade + (isRerun ? ' RERUN' : ' PICK UP');
    var bch = pick.bonus || {};
    var statLine = [];
    if (bch.hp) statLine.push('HP +' + fmt(bch.hp));
    if (bch.atk) statLine.push('공격 +' + fmt(bch.atk));
    if (bch.def) statLine.push('방어 +' + fmt(bch.def));
    niText($('#bannerNote'), (statLine.length ? '장착 보너스 ' + statLine.join(' · ') + ' — ' : '') +
      (pick.effect ? pick.effect + ' — ' : '') +
      (isRerun
        ? 'SSS+ 등장 시 픽업 75% · 픽뚫 25% (다음 SSS+ 확천) · 복각 파트너를 눌러 대상을 바꿀 수 있어요'
        : 'SSS+ 등장 시에만 파트너 · 픽업 75% · 픽뚫 25% (다음 SSS+ 확천) · 그 아래 등급은 일반 카드'));
    var hasOffSup = list.some(function (x) { return x.offBanner !== false; });
    if (factsEl) factsEl.innerHTML =
      '<li><b>75<span>%</span></b><span>' + (isRerun ? '복각 확률' : '파트너 픽업') + '</span></li>' +
      '<li><b>' + (hasOffSup ? '25' : '0') + '<span>%</span></b><span>픽뚫(상시)</span></li>' +
      '<li><b>' + fmt(CFG.hardPity) + '</b><span>뽑 확정</span></li>';
    if (hero) {
      /* 메인 픽업과 똑같이 — 같은 카드 컴포넌트(buildCard 계열)를 오른쪽 아트 자리에 그립니다 */
      hero.innerHTML = '';
      var wrapS = document.createElement('div');
      wrapS.className = 'sup-hero';
      wrapS.innerHTML = supArtHtml(pick, 'sup-hero-art') +
        '<b class="rr-ribbon">' + (isRerun ? ico('recycle') + ' 복각 파트너' : ico('warp') + ' 픽업 파트너') + '</b>';
      hero.appendChild(wrapS);
      addAuraStars(hero);
    }
    renderSupporterPickRow(isRerun ? rerunList : [], pick);
    if (!isRerun) { var rpX = $('#rerunPickRow'); if (rpX) { rpX.hidden = true; rpX.innerHTML = ''; } }
    renderBannerTimer();
  }

  /** 파트너 복각 선택 카드 줄 — 캐릭터 복각(.rp-*)과 같은 모양 */
  function renderSupporterPickRow(list, cur) {
    var row = $('#rerunPickRow');
    if (!row) return;
    if (!list || !list.length) { row.hidden = true; row.innerHTML = ''; return; }
    row.hidden = false;
    row.innerHTML =
      '<div class="rp-head"><b>' + ico('recycle') + ' 복각 파트너 선택</b>' +
        '<span>' + list.length + '명 중 <b>뽑고 싶은 파트너</b>를 누르면 그 파트너가 확률 UP 대상이 돼요 · SSS+ 등장 시 <b>75%</b> 픽업 · 픽뚫 시 다음은 <b>확천</b></span></div>' +
      '<div class="rp-row">' + list.map(function (x) {
        var on = !!(cur && cur.id === x.id);
        return '<button class="rp-item' + (on ? ' is-on' : '') + '" style="--g:' + META[x.grade].color + '" type="button" data-sup-rpick="' + esc(x.id) + '">' +
          '<span class="rp-art">' + supArtHtml(x, 'srr-art') + '</span>' +
          '<span class="rp-tx"><b>' + esc(x.name) + '</b><i>' + (on ? '✓ 선택됨 · 확률 UP' : '이 파트너 뽑기') + '</i></span>' +
        '</button>';
      }).join('') + '</div>';
    $$('[data-sup-rpick]', row).forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.dataset.supRpick;
        if (!id) return;
        state.suppRerunPick = id;
        if (E.setSupporterRerunPick) E.setSupporterRerunPick(state, id);
        saveState();
        if (window.Sound && window.Sound.ui) window.Sound.ui('tap');
        var sp = E.supporterById(id);
        toast('복각 파트너: ' + (sp ? sp.name : id) + ' — SSS+ 등장 시 75% 확률로 이 파트너!', 'gold');
        renderBanner(); renderStatus();
      });
    });
  }

  function stdHardPity() { return state.stdGotFirstSssPlus ? CFG.hardPity : (CFG.stdPityBeginner || 50); }
  function pullCostFor(n, banner) {
    if (banner === 'standard') return (n >= 10) ? (state.stdGotFirstSssPlus ? CFG.costTen : (CFG.stdCostTenBeginner || 7)) : CFG.costSingle;
    return (n >= 10) ? CFG.costTen : CFG.costSingle;   // ⭐ 픽업 · 🔁 복각 공통
  }
  function ticketBalanceFor(banner) {
    if (banner === 'supporter') return state.suppTickets || 0;
    return banner === 'standard' ? (state.stdTickets || 0) : state.tickets;
  }

  function renderStatus() {
    var isStd = curBanner === 'standard';
    var isRerun = curBanner === 'rerun';
    var isSupP = curBanner === 'supporter';
    var isSupR = curBanner === 'supprerun';
    var isSupMode = isSupP || isSupR;
    var isSpecC = curBanner === 'special';
    var isSpecP = curBanner === 'specialpartner';
    var isSpecMode = isSpecC || isSpecP;
    var supRerunN = (E.supporterRerun ? E.supporterRerun().length : 0);
    var lock = (isStd && !stdOpen()) || (isRerun && !rerunOpen())
      || (isSupP && !E.supportersOpen()) || (isSupR && (!E.supportersOpen() || !supRerunN))
      || (isSpecC && !specOpen('character')) || (isSpecP && !specOpen('partner'));
    var ended = bannerEnded(curBanner);      /* ⏰ 픽업 기간 종료 → 뽑기 버튼 비활성 */
    var hard = isStd ? stdHardPity() : CFG.hardPity;
    /* 🚫 메인 화면 천장 게이지 삭제 — 현재 스택(몇 뽑째)은 📊 기록·통계에서만 확인 */
    var hintEl = $('#pityHint');
    if (hintEl) {
      niText(hintEl, isSpecMode ? specHintText(lock, isSpecP)
        : isSupMode
        ? (lock ? (isSupR ? '복각 파트너 지정 대기 중' : '파트너 등록 대기 중')
          : (state.supGuaranteed
            ? '✨ 확천 상태 · 다음 SSS+ 100% ' + (isSupR ? '복각 파트너' : '픽업 파트너') + ' (스택은 📊 기록)'
            : 'SSS+ 등장 시에만 파트너 · 75% 픽업 · 최대 ' + hard + '뽑 확정'))
        : (isStd
        ? (lock ? '상시(픽뚫) 캐릭터 등록 대기 중'
          : (!state.stdGotFirstSssPlus ? '🌱 초보 혜택 · 10연차 7장 · 첫 SSS+까지 50뽑 확정'
            : '픽뚫(상시) 풀 전용 · 최대 ' + hard + '뽑 확정 · 스택은 📊 기록에서'))
        : (isRerun && lock ? '🔁 복각 캐릭터 지정 대기 중'
          : (state.guaranteed
            ? '✨ 확천 상태 · 다음 SSS+ 100% ' + (isRerun ? '복각' : '픽업') + ' (스택은 📊 기록)'
            : '74뽑부터 1뽑마다 +6% · 최대 ' + hard + '뽑 확정 · 스택은 📊 기록'))));
    }
    var plabel = document.querySelector('.pity-label');
    if (plabel) niText(plabel, isSpecMode
      ? (isSpecP ? 'Special Partner 규칙 · 200뽑 확정' : 'Special Warp 규칙 · 200뽑 확정')
      : isSupMode
      ? (isSupR ? '파트너 복각 규칙 · 천장 공유' : '파트너 픽업 규칙 · SSS+ 한정')
      : (isStd ? (state.stdGotFirstSssPlus ? '상시 천장 규칙' : '상시 천장 규칙 · 초보 50뽑')
        : (isRerun ? '복각 천장 규칙 · ⭐ 픽업과 공유' : '천장 규칙')));
    if (isSpecMode) {
      var kindS = isSpecP ? 'partner' : 'character';
      var guarS = SPE.guaranteedOf(state, kindS);
      var bfSpec = $('#badgeFifty');
      if (bfSpec) { bfSpec.textContent = '반천장 50 : 50'; bfSpec.classList.toggle('is-on', !guarS); }
      $('#badgeGuarantee').classList.toggle('is-on', !!guarS);
      $('.badge-row').classList.toggle('is-guaranteed', !!guarS);
      var bSpec = $('#badgeStd');
      if (bSpec) {
        bSpec.hidden = false;
        bSpec.classList.toggle('is-on', !lock);
        niText(bSpec, isSpecP ? '★5 최고 · 180뽑부터 확률 UP' : '★1~★5 별 등급 · 180뽑부터 확률 UP');
      }
    } else if (isSupMode) {
      var bfSup = $('#badgeFifty');
      if (bfSup) { bfSup.classList.toggle('is-on', !state.supGuaranteed); bfSup.textContent = '반천장 75 : 25'; }
      $('#badgeGuarantee').classList.toggle('is-on', !!state.supGuaranteed);
      $('.badge-row').classList.toggle('is-guaranteed', !!state.supGuaranteed);
      var bSup = $('#badgeStd');
      if (bSup) {
        bSup.hidden = false;
        bSup.classList.toggle('is-on', !lock);
        niText(bSup, isSupR ? '♻️ 복각 파트너 전용 · 75% 픽업' : '🌠 SSS+ 등장 시에만 파트너');
      }
    } else if (isStd) {
      $('#badgeFifty').classList.remove('is-on');
      $('#badgeFifty').textContent = '반천장 50 : 50';
      $('#badgeGuarantee').classList.remove('is-on');
      $('.badge-row').classList.remove('is-guaranteed');
      var bStd = $('#badgeStd');
      if (bStd) {
        bStd.hidden = false;
        bStd.classList.toggle('is-on', !lock);
        niText(bStd, state.stdGotFirstSssPlus ? '🌌 상시(픽뚫) 풀 전용 · 현재 픽업 제외' : '🌱 초보 혜택 · 10연차 7장 · 50뽑 천장');
      }
    } else {
      $('#badgeFifty').textContent = '반천장 50 : 50';
      $('#badgeFifty').classList.toggle('is-on', !state.guaranteed);
      $('#badgeGuarantee').classList.toggle('is-on', !!state.guaranteed);
      $('.badge-row').classList.toggle('is-guaranteed', !!state.guaranteed);
      var bStd2 = $('#badgeStd'); if (bStd2) { bStd2.hidden = true; bStd2.classList.remove('is-on'); }
    }

    // 재화 (픽업 티켓 / 상시 티켓 / 은하옥)
    $('#curTickets').textContent = fmt(state.tickets);
    var stEl = $('#curStdTickets'); if (stEl) stEl.textContent = fmt(state.stdTickets || 0);
    var supEl = $('#curSuppTickets'); if (supEl) supEl.textContent = fmt(state.suppTickets || 0);
    var specEl = $('#curSpecTickets'); if (specEl) specEl.textContent = fmt(state.specialTickets || 0);
    $('#curGems').textContent = fmt(state.gems);
    var emEl = $('#curEmbers'); if (emEl) emEl.textContent = fmt(state.embers || 0);
    var stEl2 = $('#curStarlight'); if (stEl2) stEl2.textContent = fmt(state.starlight || 0);
    syncHomeMoney();
    updateStaminaUI();
    updateAttDot();

    // 뽑기 버튼 비용 표시 (상시 배너 초보 할인: 7장 · 초보 할인!)
    var c1 = $('#costPull1'), c10 = $('#costPull10');
    var tkCostIco = isSpecMode ? SPEC_ICON : (isSupMode ? SUPP_ICON : (isStd ? '<i class="tick std" aria-hidden="true"></i>' : '<i class="tick pick" aria-hidden="true"></i>'));
    if (c1) c1.innerHTML = tkCostIco + ' ' + CFG.costSingle;
    if (c10 && isSpecMode) {
      c10.innerHTML = SPEC_ICON + ' ' + SPE.CONFIG.costTen;
      c10.classList.remove('is-discount');
    } else if (c10 && isSupMode) {
      c10.innerHTML = SUPP_ICON + ' ' + CFG.costTen;
      c10.classList.remove('is-discount');
    } else if (c10) {
      if (isStd && !state.stdGotFirstSssPlus) {
        c10.innerHTML = '<i class="tick std" aria-hidden="true"></i> ' + (CFG.stdCostTenBeginner || 7) + '장 · 초보 할인!';
        c10.classList.add('is-discount');
      } else if (isStd) {
        c10.innerHTML = '<i class="tick std" aria-hidden="true"></i> ' + CFG.costTen;
        c10.classList.remove('is-discount');
      } else {
        c10.innerHTML = '<i class="tick pick" aria-hidden="true"></i> ' + CFG.costTen;
        c10.classList.remove('is-discount');
      }
    }
    var pb10 = $('#btnPull10');
    if (pb10) pb10.classList.toggle('is-beginner-deal', isStd && !state.stdGotFirstSssPlus && !lock);

    var lm = $('#stdLockMsg'); if (lm) {
      lm.hidden = !(lock || ended);
      if (ended) {
        niText(lm, '⏰ 픽업 기간이 종료되었습니다 — 관리자가 새 픽업과 종료 일시를 저장하면 다시 뽑을 수 있어요.');
      } else if (lock) niText(lm, isSpecMode ? (isSpecP ? 'Special Partner가 아직 등록되지 않았어요. 👑 편집 → 스페셜에서 추가하면 열립니다.' : '스페셜 캐릭터가 아직 등록되지 않았어요. 👑 편집 → 스페셜에서 추가하면 열립니다.')
        : isSupR ? '복각 파트너가 아직 지정되지 않았어요. 관리자가 지정하면 열립니다.'
        : (isSupP ? '등록된 파트너가 아직 없어요. 관리자가 등록하면 열립니다.'
          : '상시(픽뚫) 캐릭터가 아직 등록되지 않았어요. 관리자가 픽뚫 풀에 카드를 추가하면 열립니다.'));
    }
    var pr = document.querySelector('.pull-row');
    if (pr) { pr.classList.toggle('is-locked', lock || ended); pr.classList.toggle('is-ended', ended); }
    // 잠긴 배너·종료된 픽업은 버튼 비활성(티켓 낭비 방지), 아니면 티켓 부족 시 은하옥 교환 후 뽑기 가능하도록 활성 유지
    $('#btnPull1').disabled = lock || ended;
    $('#btnPull10').disabled = lock || ended;
    [$('#btnPull1'), $('#btnPull10')].forEach(function (b) {
      if (!b) return;
      if (ended) { b.setAttribute('aria-disabled', 'true'); b.title = '픽업 기간이 종료되었습니다'; }
      else { b.removeAttribute('aria-disabled'); b.removeAttribute('title'); }
    });

    if (typeof positionTutBubble === 'function') positionTutBubble();

    renderCapMeter();
    renderRecent();
    renderMiniStats();
    renderLogPreview();
    updateAchDot();
  }

  function renderRecent() {
    var box = $('#recentStrip');
    var list = state.history.slice(-12).reverse();
    box.innerHTML = '';
    if (!list.length) {
      box.innerHTML = '<p class="empty">아직 뽑기 기록이 없습니다. 1회 뽑기로 시작해 보세요.</p>';
      return;
    }
    list.forEach(function (h) {
      var card = E.BY_ID[h.id];
      if (!card) return;
      var el = document.createElement('div');
      el.className = 'rchip ' + gradeClass(h.g);
      el.innerHTML = '<span class="rg">' + h.g + '</span><span class="rn">' + card.name + '</span>'
        + (h.f ? '<span class="rf">★</span>' : '');
      el.title = card.name + ' · ' + h.g + (h.f ? ' · 픽업' : '');
      box.appendChild(el);
    });
  }

  function renderMiniStats() {
    var s = E.computeStats(state);
    var box = $('#miniStats');
    box.innerHTML =
      '<div class="ms"><i>총 뽑기</i><b>' + fmt(s.totalPulls) + '</b></div>' +
      '<div class="ms"><i>SSS+ 획득</i><b>' + s.sssPlusCount + '</b></div>' +
      '<div class="ms"><i>평균 천장</i><b>' + (s.avgCycle ? s.avgCycle.toFixed(1) : '—') + '</b></div>' +
      '<div class="ms"><i>반천장 승률</i><b>' + (s.fiftyFiftyAttempts ? Math.round(s.fiftyFiftyRate * 100) + '%' : '—') + '</b></div>' +
      '<div class="ms wide"><i>도감 완성도</i><b>' + s.ownedCount + ' / ' + s.totalCards + ' <small style="font-size:11px;color:#9aa3c7">(' + Math.round(s.ownedCount / s.totalCards * 100) + '%)</small></b></div>' +
      '<div class="ms wide' + (!isOwner() && ownedTotal() >= CARD_CAP ? ' cap-full' : '') + '"><i>' + ico('box') + ' 보유 카드</i><b>' + fmt(ownedTotal()) + ' / ' + CARD_CAP + ' <small style="font-size:11px;color:#9aa3c7">' + (isOwner() ? '(' + ico('crown') + ' 무제한)' : '(중복 포함)') + '</small></b></div>';
  }

  function renderLogPreview() {
    var box = $('#logPreview');
    var list = state.history.slice(-5).reverse();
    box.innerHTML = '';
    if (!list.length) {
      box.innerHTML = '<div class="tips">' +
        '<div class="tip"><b>74뽑부터 확률 UP</b><span>74뽑째부터 1뽑마다 SSS+ 확률 +6% — 74뽑 6% · 75뽑 12% · 80뽑 42% · 85뽑 72% · 89뽑 96%</span></div>' +
        '<div class="tip"><b>50% 픽뚫</b><span>SSS+ 등장 시 픽업 50% · 상시(픽뚫) 50%</span></div>' +
        '<div class="tip"><b>90뽑 확정</b><span>90뽑째엔 무조건 SSS+ · 픽뚫 1회 → 다음 SSS+는 100% 픽업</span></div>' +
        '</div>';
      return;
    }
    list.forEach(function (h) {
      var card = E.BY_ID[h.id];
      if (!card) return;
      var row = document.createElement('div');
      row.className = 'log-row ' + gradeClass(h.g);
      row.innerHTML =
        '<span class="li">#' + (h.i != null ? h.i : (state.history.indexOf(h) + 1)) + '</span>' +
        '<span class="ln">' + card.name + (h.f ? ' ★' : '') + '</span>' +
        '<span class="lg">' + h.g + '</span>' +
        '<span class="lt">' + (h.t ? nowTime(h.t) : '') + '</span>';
      box.appendChild(row);
    });
  }

  /* ── 소환 연출 ───────────────────────────────────────────────────────────
   *  · 모든 등급(E~SSS+)에게 똑같은 미스터리 코스믹(은하 블루) 연출 — 등급 스포일러 없음
   *  · v3: 29초 → 약 9초. 초반부터 빠른 템포로 4단계 빌드업
   *        ① 차원문 개방(0~1.4s) → ② 성운·별빛 응집(~4.0s) → ③ 코어 회전 가속(~9.0s) → ④ 임계점(9.0s)
   *  · 임계점에서 자동으로 넘기지 않고, 빛나는 차원문 위에 "👆 화면을 터치해서 소환 열기!" 안내를 띄우고
   *    사용자가 직접 클릭/터치/Space/Enter 를 해야 결과 화면으로 넘어갑니다.
   *  · SSS+ 가 포함됐을 때만 — 0초 시작 순간부터 황금/무지개 프리즘 전조(섬광 · 광선 · 유성 · 금빛 코어 · 균열 · 진동)로
   *    일반 뽑기와 확연히 다르게 시작하고, 임계점에서는 무지개/황금 차원 균열 + 쇼크웨이브 + 레인보우 유성 폭풍으로 폭발
   *  · SKIP 버튼은 언제든 즉시 결과 화면으로
   * ===================================================================== */
  var Summon = (function () {
    var canvas, ctx, raf = null, running = false, finishFn = null, timer = null, openTimer = null;
    /* 📱 성능 — 탭 숨김·모달 동안 루프 정지용 상태와 모바일 프레임 예산 */
    var pausedAt = 0, pausedMs = 0, lastPaint = 0;
    var particles = [], stars = [], meteors = [], rifts = [], orbiters = [];
    var t0 = 0, dpr = 1, W = 0, H = 0;
    var sssPlus = false, reduceMotion = false, skipped = false, five = false;
    var STAGE2_AT = 1400, STAGE3_AT = 4000, CLIMAX_AT = 9000;   // 9.0초에 클라이맥스
    var READY_AT = CLIMAX_AT;                                    // 클라이맥스 = 터치 대기 진입
    var OPEN_MS = 900;                                           // 터치 후 열리는 연출 길이 (성운 줌인 → 화이트아웃)
    var phase = 'build';                                         // 'build' → 'ready' → 'opening'
    var openT0 = 0;
    var lastCaption = '', lastShake = false;
    var constel = [];
    var theme = 'pickup';                                        // 'pickup' ⭐ 성은 코어 / 'standard' 🌌 오로라·별자리 워프

    /* 배너별 연출 컬러 · 문구 */
    var THEMES = {
      pickup: {
        sc: '#93a7ff', particleHues: [218, 272], nebula: [226, 262],
        ring1: '186,204,255', ring2: '150,175,255', orbit: '165,190,255',
        core2: '165,190,255', core3: '90,110,255',
        invite: '198,216,255', openA: '175,200,255', openB: '90,110,255',
        cap: ['1 / 4 · 차원문이 열린다', '2 / 4 · 성운과 별빛이 모인다', '3 / 4 · 코어 회전 가속', '4 / 4 · 차원문이 열렸다'],
        ssspCap: ['✦ 범상치 않은 무지개빛 균열이 열린다… ✦', '2 / 4 · 무지개 성운이 온 화면으로 타오른다', '3 / 4 · 무지개 코어가 미친 듯이 회전한다'],
        readyCap: '✦ 차원문이 활짝 열렸다 ✦',
        readyTitle: '✦ 임계점 돌파 · 차원 균열이 열렸다 ✦'
      },
      supporter: {
        sc: '#c7a6ff', particleHues: [268, 296, 212], nebula: [262, 292],
        ring1: '215,190,255', ring2: '170,150,255', orbit: '205,180,255',
        core2: '220,200,255', core3: '120,80,220',
        invite: '230,215,255', openA: '225,205,255', openB: '130,90,230',
        cap: ['1 / 4 · 성좌의 고리가 회전한다', '2 / 4 · 프리즘 궤도가 공명한다', '3 / 4 · 광휘의 별빛이 모인다', '4 / 4 · 성좌의 문이 열렸다'],
        ssspCap: ['✦ 성좌가 뒤틀리며 무지개 프리즘이 솟는다… ✦', '2 / 4 · 무지개 프리즘 궤도가 폭주한다', '3 / 4 · 성좌 코어가 무지개로 공명한다'],
        readyCap: '✦ 성좌의 문이 활짝 열렸다 ✦',
        readyTitle: '✦ 성좌 공명 · 프리즘 문이 열렸다 ✦'
      },
      standard: {
        sc: '#3fe0c8', particleHues: [168, 205], nebula: [172, 208],
        ring1: '150,255,232', ring2: '120,205,255', orbit: '130,235,215',
        core2: '140,255,225', core3: '40,150,210',
        invite: '150,255,235', openA: '140,255,225', openB: '40,160,210',
        cap: ['1 / 4 · 별자리가 깨어난다', '2 / 4 · 오로라가 소용돌이친다', '3 / 4 · 상시 별빛이 가속한다', '4 / 4 · 별자리 문이 열렸다'],
        ssspCap: ['✦ 범상치 않은 무지개빛 별자리가 뒤틀린다… ✦', '2 / 4 · 무지개 오로라가 타오른다', '3 / 4 · 무지개 별빛이 폭주한다'],
        readyCap: '✦ 별자리 문이 활짝 열렸다 ✦',
        readyTitle: '✦ 별자리 임계점 · 오로라 균열이 열렸다 ✦'
      },
      /* 🌟 Special Warp 전용 — 성단 · 초신성 별자리 게이트 (황금 · 보랏빛 · 시안) */
      special: {
        sc: '#ffd166', particleHues: [44, 274], nebula: [46, 282],
        ring1: '255,220,150', ring2: '190,150,255', orbit: '255,200,120',
        core2: '255,235,180', core3: '110,60,190',
        invite: '255,226,160', openA: '255,232,170', openB: '120,80,220',
        cap: ['1 / 4 · 성단의 문이 열린다', '2 / 4 · 일곱 별이 별자리를 잇는다', '3 / 4 · 초신성 코어가 타오른다', '4 / 4 · 성단 게이트가 열렸다'],
        ssspCap: ['✦ 성단이 뒤틀린다… 다섯 개의 빛이 모인다 ✦', '2 / 4 · 황금빛 별 다섯이 궤도를 돈다', '3 / 4 · 초신성 — 무지개빛이 터지기 직전'],
        fiveCap: ['✦ 성단이 뒤틀린다… 다섯 개의 빛이 모인다 ✦', '2 / 4 · 황금빛 별 다섯이 궤도를 돈다', '3 / 4 · 초신성 — 무지개빛이 터지기 직전'],
        readyCap: '✦ 성단의 문이 활짝 열렸다 ✦',
        readyTitle: '★★★★★ 다섯 개의 별이 쏟아졌다 — 터치해서 열기!',
        fiveTitle: '★★★★★ 촤라락 — 다섯 개의 별이 쏟아졌다'
      }
    };
    function th() { return THEMES[theme] || THEMES.pickup; }

    function resize() {
      /* 📱 모바일에서는 devicePixelRatio 상한 1.5 — 세로 화면 픽셀을 44% 덜 그립니다 */
      dpr = window.NebulaPerf ? window.NebulaPerf.dpr() : Math.min(window.devicePixelRatio || 1, 1.5);
      W = canvas.clientWidth; H = canvas.clientHeight;
      canvas.width = Math.floor(W * dpr);
      canvas.height = Math.floor(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function setupParticles() {
      var i;
      /* 📱 모바일은 픽셀 수가 적고 GPU도 느려서 입자 수를 크게 줄입니다 (화면은 거의 같아 보이고 부드러움만 올라갑니다) */
      var lite = !!(window.NebulaPerf && window.NebulaPerf.mobile);
      var N_PARTS = lite ? 150 : 280;
      var N_STARS = lite ? 100 : 180;
      var N_CONSTEL = lite ? 16 : 26;
      var N_METEOR = lite ? 80 : 170;
      var N_RIFTS = lite ? 14 : 24;
      var hu = th().particleHues;
      particles = [];
      for (i = 0; i < N_PARTS; i++) {
        particles.push({
          a: Math.random() * Math.PI * 2,
          r: 0.06 + Math.random() * 1.05,
          speed: 0.05 + Math.random() * 0.16,
          hue: Math.random() < 0.55 ? (hu[0] + Math.random() * 20) : (hu[1] + Math.random() * 22),
          alpha: 0.35 + Math.random() * 0.55,
          w: 0.6 + Math.random() * 1.7
        });
      }
      stars = [];
      for (i = 0; i < N_STARS; i++) stars.push({ x: Math.random(), y: Math.random(), sz: 0.4 + Math.random() * 1.5, tw: Math.random() * 6.28, sp: 0.5 + Math.random() * 1.4 });
      // 🌌 상시 전용: 별자리 연결선 (가까운 별끼리 이어 별자리처럼)
      constel = [];
      for (i = 0; i < N_CONSTEL; i++) {
        var ai = Math.floor(Math.random() * stars.length), bi = Math.floor(Math.random() * stars.length);
        if (ai === bi) continue;
        var ddx = (stars[ai].x - stars[bi].x) * (W || 1), ddy = (stars[ai].y - stars[bi].y) * (H || 1);
        if (Math.hypot(ddx, ddy) < Math.min(W || 800, H || 800) * 0.34) constel.push([ai, bi]);
      }
      orbiters = [];
      for (i = 0; i < 3; i++) orbiters.push({ tilt: (i - 1) * 0.48 + (Math.random() - 0.5) * 0.15, speed: 0.6 + i * 0.5, phase: Math.random() * 6.28, rad: 0.46 + i * 0.14 });
      meteors = [];
      for (i = 0; i < N_METEOR; i++) meteors.push(newMeteor(true));
      rifts = [];
      for (i = 0; i < N_RIFTS; i++) {
        var ang = (i / 24) * Math.PI * 2 + (Math.random() - 0.5) * 0.24;
        var steps = 5 + Math.floor(Math.random() * 4);
        var len = 0.32 + Math.random() * 0.52;
        var pts = [];
        for (var j = 0; j <= steps; j++) {
          pts.push({ r: (j / steps) * len, off: j === 0 ? 0 : (Math.random() - 0.5) * 0.085 });
        }
        rifts.push({ ang: ang, pts: pts, hue: Math.floor(Math.random() * 360), delay: Math.random() * 1100, w: 1.6 + Math.random() * 2.4 });
      }
    }

    function newMeteor(initial) {
      return {
        ang: Math.random() * Math.PI * 2,
        r: initial ? (0.45 + Math.random() * 0.9) : (1.12 + Math.random() * 0.35),
        speed: 0.0007 + Math.random() * 0.0016,
        len: 0.05 + Math.random() * 0.16,
        w: 1 + Math.random() * 2.8,
        hue: Math.floor(Math.random() * 360),
        gold: Math.random() < 0.32,
        tw: Math.random() * 6.28
      };
    }

    function easeOutCubic(x) { x = Math.max(0, Math.min(1, x)); return 1 - Math.pow(1 - x, 3); }

    /* SSS+ 전조 진동 — 0초 강한 파열로 시작해 잦아들었다가 임계점을 향해 다시 커집니다 */
    function preShakeMag(t) {
      if (t < 720) return 9.5 * Math.pow(1 - t / 720, 1.5) + 1.8;
      var grow = Math.min(1, (t - 720) / (CLIMAX_AT - 720));
      return (1.4 + 2.6 * grow) * (0.6 + 0.4 * Math.abs(Math.sin(t * 0.0042)));
    }

    /* 유성 필드 — SSS+ 전조(느린 금빛/무지개 빛줄기) · 임계점(유성 폭풍) 공용 */
    function drawMeteorField(t, dt, cx, cy, maxR, speedK, alpha) {
      if (alpha <= 0.01) return;
      for (var mI = 0; mI < meteors.length; mI++) {
        var mt = meteors[mI];
        mt.r -= mt.speed * dt * speedK;
        if (mt.r < 0.14) { meteors[mI] = newMeteor(false); continue; }
        var mAng = mt.ang + Math.sin(t * 0.001 + mt.tw) * 0.05;
        var mr1 = mt.r * maxR, mr2 = (mt.r + mt.len) * maxR;
        var mx1 = cx + Math.cos(mAng) * mr1, my1 = cy + Math.sin(mAng) * mr1;
        var mx2 = cx + Math.cos(mAng) * mr2, my2 = cy + Math.sin(mAng) * mr2;
        var mh = mt.gold ? 46 : ((mt.hue + Math.floor(t * 0.35)) % 360);
        var mg = ctx.createLinearGradient(mx2, my2, mx1, my1);
        mg.addColorStop(0, 'hsla(' + mh + ',100%,68%,0)');
        mg.addColorStop(1, 'hsla(' + mh + ',100%,' + (mt.gold ? 66 : 70) + '%,' + (0.95 * alpha).toFixed(3) + ')');
        ctx.strokeStyle = mg;
        ctx.lineWidth = mt.w;
        ctx.lineCap = 'round';
        ctx.shadowColor = mt.gold ? 'rgba(255,205,80,.9)' : 'hsla(' + mh + ',100%,65%,.8)';
        ctx.shadowBlur = 12;
        ctx.beginPath(); ctx.moveTo(mx2, my2); ctx.lineTo(mx1, my1); ctx.stroke();
      }
      ctx.shadowBlur = 0;
    }

    function stageCaption(t) {
      var c = th().cap;
      var p = (five && th().fiveCap) ? th().fiveCap : th().ssspCap;
      if (reduceMotion) return sssPlus ? '✦ 범상치 않은 황금빛 기운… ✦' : '소환 준비 완료';
      // SSS+ · ★5 는 1단계(0초)부터 일반 뽑기와 다른 문구로 알려 줍니다
      if (t < STAGE2_AT) return sssPlus ? p[0] : c[0];
      if (t < STAGE3_AT) return sssPlus ? p[1] : c[1];
      if (t < CLIMAX_AT) return sssPlus ? p[2] : c[2];
      if (sssPlus) return theme === 'special' ? '4 / 4 · 초신성 — 별 다섯 개가 쏟아진다!' : (theme === 'standard' ? '4 / 4 · 오로라 임계점 돌파 — 별자리 균열 개방!' : '4 / 4 · 임계점 돌파 — 차원 균열 개방!');
      return c[3];
    }
    function readyCaption() {
      if (five && theme === 'special') return th().fiveTitle || th().readyTitle;
      return sssPlus ? th().readyTitle : th().readyCap;
    }

    /* 클라이맥스 도달 — 자동 진행하지 않고 사용자의 터치를 기다립니다 */
    function enterReady() {
      if (phase !== 'build') return;
      phase = 'ready';
      var wrap = $('#summon');
      if (wrap) wrap.classList.add('ready');
      var touch = $('#summonTouch');
      if (touch) touch.hidden = false;
      var cap = $('#summonCaption');
      if (cap) cap.textContent = readyCaption();
      if (window.Sound) window.Sound.summon.ready();
    }

    /* 터치/클릭/Space/Enter — 820ms 열림 연출 후 결과로 */
    function confirmOpen() {
      if (phase !== 'ready') return;
      phase = 'opening';
      openT0 = performance.now();
      var wrap = $('#summon');
      if (wrap) { wrap.classList.remove('ready'); wrap.classList.add('opening'); openPortal(wrap); }
      var touch = $('#summonTouch');
      if (touch) touch.hidden = true;
      var cap = $('#summonCaption');
      if (cap) cap.textContent = '';
      if (window.Sound) window.Sound.summon.open();
      clearTimeout(openTimer);
      openTimer = setTimeout(function () { if (finishFn) finishFn(); }, (reduceMotion ? 220 : OPEN_MS) + 60);
    }

    /* 터치 순간 — 성운/포탈이 중앙에서 크게 열리며 카메라가 그 안으로 빨려 들어가는 전환 */
    function openPortal(wrap) {
      if (!wrap || reduceMotion) return;
      var fx = $('.summon-fx', wrap);
      if (!fx) return;
      if (!$('.fx-warp', fx)) {
        var w = document.createElement('div');
        w.className = 'fx-warp';
        w.setAttribute('aria-hidden', 'true');
        w.innerHTML = '<i class="fxw-core"></i><i class="fxw-rim"></i><i class="fxw-ring"></i><i class="fxw-ring r2"></i>' +
          '<i class="fxw-streak st1"></i><i class="fxw-streak st2"></i><i class="fxw-streak st3"></i>' +
          '<i class="fxw-spark s1"></i><i class="fxw-spark s2"></i><i class="fxw-spark s3"></i>' +
          '<i class="fxw-white"></i>';
        w.style.setProperty('--warp-a', th().openA);
        w.style.setProperty('--warp-b', th().openB);
        fx.appendChild(w);
      }
    }

    function isReady() { return phase === 'ready'; }

    /* 모바일 프레임 예산 — 대기(ready)는 24fps, 연출 구간은 45fps. 아이패드/PC 는 60fps 그대로 */
    function paintGap() {
      if (!window.NebulaPerf || !window.NebulaPerf.mobile) return 0;
      return phase === 'ready' ? 40 : 22;
    }
    function pauseLoop() {
      if (!running || pausedAt) return;
      pausedAt = (window.performance && performance.now) ? performance.now() : Date.now();
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
    }
    function resumeLoop() {
      if (!running || !pausedAt) return;
      var nw = (window.performance && performance.now) ? performance.now() : Date.now();
      pausedMs += nw - pausedAt;
      pausedAt = 0; lastPaint = 0;
      if (!raf) raf = requestAnimationFrame(frame);
    }
    function stayedPaused() { return !!pausedAt; }

    function frame(now) {
      if (!running) return;
      var t = now - t0 - pausedMs;
      if (phase === 'build' && t >= READY_AT) enterReady();
      /* 모바일에서는 한 프레임을 건너뛰어 GPU/배터리 부담을 낮춥니다 (터치 대기 화면은 특히 가볍게) */
      var gap = paintGap();
      if (gap && now - lastPaint < gap) { raf = requestAnimationFrame(frame); return; }
      lastPaint = now;
      var opening = phase === 'opening';
      var opT = opening ? (now - openT0 - pausedMs) : 0;
      var endP = opening ? Math.min(1, opT / (reduceMotion ? 220 : OPEN_MS)) : 0;
      var cx = W / 2, cy = H / 2;
      var minD = Math.min(W, H);
      var maxR = Math.hypot(W, H) * 0.54;
      var dt = 1 / 60;
      var inClimax = sssPlus && t >= CLIMAX_AT && !reduceMotion;
      var flashT = t - CLIMAX_AT;
      var pre = sssPlus && !reduceMotion && t < CLIMAX_AT;      // SSS+ 0초부터의 전조 구간
      var preIn = easeOutCubic(Math.min(1, t / 420));           // 전조 강도 램프 (0 → 1)
      var preProg = Math.min(1, t / CLIMAX_AT);                 // 임계점을 향해 점점 강해짐
      var neutralEnd = !sssPlus && opening && !reduceMotion;
      var st = t < STAGE2_AT ? 0 : (t < STAGE3_AT ? 1 : (t < CLIMAX_AT ? 2 : 3));
      var stProgress = st === 0 ? t / STAGE2_AT : st === 1 ? (t - STAGE2_AT) / (STAGE3_AT - STAGE2_AT) : st === 2 ? (t - STAGE3_AT) / (CLIMAX_AT - STAGE3_AT) : 1;

      // 캡션 · 화면 진동 (진동은 SSS+ 클라이맥스에서만 · 대기 중엔 잦아든다)
      var cap = opening ? '' : (phase === 'ready' ? readyCaption() : stageCaption(t));
      if (cap !== lastCaption) { lastCaption = cap; var cel = $('#summonCaption'); if (cel) cel.textContent = cap; }
      var shakeMag = 0;
      if (inClimax && flashT < 4300) shakeMag = Math.max(0, 1 - flashT / 4300) * 8 + 2.5;
      else if (pre) shakeMag = preShakeMag(t) * preIn;
      // 화면 전체를 흔드는 진동은 시작 파열(0~1.5s)과 임계점에서만 — 그 사이엔 캔버스만 미세하게 떨립니다
      var shakeOn = shakeMag > 0.35 && (inClimax || t < 1500);
      if (shakeOn !== lastShake) {
        lastShake = shakeOn;
        var sw = $('#summon'); if (sw) sw.classList.toggle('shake', shakeOn);
      }
      var shx = 0, shy = 0;
      if (shakeMag > 0.35) {
        shx = (Math.random() - 0.5) * shakeMag * 2;
        shy = (Math.random() - 0.5) * shakeMag * 2;
      }

      ctx.clearRect(0, 0, W, H);
      ctx.save();
      ctx.translate(shx, shy);
      ctx.globalCompositeOperation = 'lighter';

      // 1) 별 배경 (반짝임)
      for (var s = 0; s < stars.length; s++) {
        var star = stars[s];
        var sa = 0.18 + 0.55 * Math.abs(Math.sin(t * 0.0009 * star.sp + star.tw));
        ctx.fillStyle = 'rgba(196,210,255,' + sa.toFixed(3) + ')';
        ctx.beginPath();
        ctx.arc(star.x * W, star.y * H, star.sz, 0, Math.PI * 2);
        ctx.fill();
      }

      // 1-a) ✦ SSS+ 전조 — 0초 프리즘 섬광 + 회전하는 황금/무지개 광선 (일반 뽑기에는 없음)
      if (pre) {
        if (t < 820) {
          var pf = t < 90 ? t / 90 : Math.pow(1 - (t - 90) / 730, 1.7);
          var pa = Math.max(0, Math.min(1, pf));
          var pfg = ctx.createRadialGradient(cx, cy, 0, cx, cy, maxR * 1.05);
          pfg.addColorStop(0, 'rgba(255,255,255,' + (pa * 0.95).toFixed(3) + ')');
          pfg.addColorStop(0.2, 'rgba(255,238,168,' + (pa * 0.85).toFixed(3) + ')');
          pfg.addColorStop(0.48, 'hsla(' + ((t * 1.4) % 360).toFixed(0) + ',100%,70%,' + (pa * 0.55).toFixed(3) + ')');
          pfg.addColorStop(1, 'rgba(255,170,40,0)');
          ctx.fillStyle = pfg;
          ctx.fillRect(-40, -40, W + 80, H + 80);
        }
        var rayA = (0.08 + 0.16 * Math.min(1, t / 3200)) * (0.7 + 0.3 * Math.sin(t * 0.006)) * preIn;
        for (var ry = 0; ry < 12; ry++) {
          var ra = ry * (Math.PI * 2 / 12) + t * 0.00042 + Math.sin(ry * 2.3) * 0.06;
          var rIn = minD * 0.07;
          var rOut = maxR * (0.45 + 0.45 * Math.abs(Math.sin(ry * 1.7 + t * 0.0012)));
          var rgd = ctx.createLinearGradient(cx + Math.cos(ra) * rIn, cy + Math.sin(ra) * rIn, cx + Math.cos(ra) * rOut, cy + Math.sin(ra) * rOut);
          // 짝수 갈래는 순금빛, 홀수 갈래만 옅은 무지개 → 전체 톤은 '황금 프리즘'
          var isGold = ry % 2 === 0;
          var ryHue = isGold ? 44 : (288 + ry * 9 + Math.floor(t * 0.06)) % 360;
          var rayStr = isGold ? rayA : rayA * 0.5;
          rgd.addColorStop(0, 'hsla(' + ryHue + ',100%,' + (isGold ? 66 : 72) + '%,' + rayStr.toFixed(3) + ')');
          rgd.addColorStop(1, 'hsla(' + ryHue + ',100%,60%,0)');
          ctx.strokeStyle = rgd;
          ctx.lineWidth = (isGold ? 4 : 2.5) + 6 * Math.abs(Math.sin(ry * 1.3 + t * 0.002));
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(ra) * rIn, cy + Math.sin(ra) * rIn);
          ctx.lineTo(cx + Math.cos(ra) * rOut, cy + Math.sin(ra) * rOut);
          ctx.stroke();
        }
      }

      // 1-b) 🌌 상시 전용: 별자리 연결선 + 별자리 워프 잔상 (픽업과 다른 톤)
      if (theme === 'standard' && !reduceMotion) {
        var cAlpha = 0.1 + 0.14 * Math.min(1, t / 4000);
        ctx.lineWidth = 0.8;
        for (var cIdx = 0; cIdx < constel.length; cIdx++) {
          var sA = stars[constel[cIdx][0]], sB = stars[constel[cIdx][1]];
          if (!sA || !sB) continue;
          var tw2 = 0.6 + 0.4 * Math.sin(t * 0.0016 + cIdx * 1.7);
          ctx.strokeStyle = 'rgba(120,255,225,' + (cAlpha * tw2).toFixed(3) + ')';
          ctx.beginPath(); ctx.moveTo(sA.x * W, sA.y * H); ctx.lineTo(sB.x * W, sB.y * H); ctx.stroke();
        }
        for (var wsi = 0; wsi < 34; wsi++) {
          var wa = wsi * 0.1848 + Math.sin(wsi) * 0.3;
          var wr = ((wsi * 41) % 100) / 100;
          var r0 = maxR * (0.2 + 0.7 * wr) * (0.92 + 0.08 * Math.sin(t * 0.001 + wsi));
          var r1 = r0 + maxR * (0.05 + 0.1 * wr) * (0.6 + 0.6 * Math.min(1, t / 6000));
          ctx.strokeStyle = 'rgba(' + (wsi % 3 === 0 ? '190,255,240' : '120,210,255') + ',' + (0.07 + 0.2 * wr).toFixed(3) + ')';
          ctx.lineWidth = 0.7 + wr;
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(wa) * r0, cy + Math.sin(wa) * r0);
          ctx.lineTo(cx + Math.cos(wa) * r1, cy + Math.sin(wa) * r1);
          ctx.stroke();
        }
      }

      // 1-c) 🌟 Special 전용: 성단 · 초신성 별자리 게이트 (일곱 별 헥사·헵타그램 + 초신성 펄스)
      if (theme === 'special' && !reduceMotion) {
        var spT = Math.min(1, t / 5200);
        var gR = minD * (0.2 + 0.17 * spT) * (phase === 'ready' ? 1.06 : 1);
        var nodes = 7, npts = [];
        for (var ni = 0; ni < nodes; ni++) {
          var na = -Math.PI / 2 + (ni / nodes) * Math.PI * 2 + t * 0.00009 * (ni % 2 ? 1 : -1);
          var nr = gR * (ni % 2 ? 0.6 : 1);
          npts.push({ x: cx + Math.cos(na) * nr, y: cy + Math.sin(na) * nr });
        }
        /* 일곱 별을 세 칸씩 이어 별 모양(헵타그램) 별자리 */
        ctx.lineWidth = 1.15;
        for (var ei = 0; ei < nodes; ei++) {
          var na1 = npts[ei], nb1 = npts[(ei + 3) % nodes];
          var ngr = ctx.createLinearGradient(na1.x, na1.y, nb1.x, nb1.y);
          ngr.addColorStop(0, 'rgba(255,209,102,' + (0.18 + 0.24 * spT).toFixed(3) + ')');
          ngr.addColorStop(1, 'rgba(150,120,255,' + (0.14 + 0.22 * spT).toFixed(3) + ')');
          ctx.strokeStyle = ngr;
          ctx.beginPath(); ctx.moveTo(na1.x, na1.y); ctx.lineTo(nb1.x, nb1.y); ctx.stroke();
        }
        /* 별 노드 — 황금 · 시안 교대, 숨쉬는 빛 */
        for (var npI = 0; npI < nodes; npI++) {
          var npn = npts[npI];
          var ntw = 0.55 + 0.45 * Math.sin(t * 0.003 + npI * 1.3);
          ctx.fillStyle = npI % 2
            ? 'rgba(123,232,255,' + (0.32 + 0.5 * ntw).toFixed(3) + ')'
            : 'rgba(255,214,120,' + (0.38 + 0.55 * ntw).toFixed(3) + ')';
          ctx.shadowColor = npI % 2 ? 'rgba(120,220,255,.9)' : 'rgba(255,205,110,.95)';
          ctx.shadowBlur = 13 + 11 * ntw;
          ctx.beginPath(); ctx.arc(npn.x, npn.y, 2.1 + 2.3 * ntw, 0, Math.PI * 2); ctx.fill();
        }
        ctx.shadowBlur = 0;
        /* 초신성 펄스 */
        var snp = (t % 2600) / 2600;
        var snR = minD * (0.04 + 0.5 * easeOutCubic(snp));
        ctx.strokeStyle = 'rgba(255,210,130,' + ((1 - snp) * 0.34).toFixed(3) + ')';
        ctx.lineWidth = 2.4 * (1 - snp) + 0.6;
        ctx.beginPath(); ctx.arc(cx, cy, Math.max(2, snR), 0, Math.PI * 2); ctx.stroke();
      }

      // 2) 성운 구름 (2단계부터 점점 짙어짐)
      if (st >= 1 || reduceMotion) {
        var nebAmt = st === 1 ? 0.35 + 0.65 * stProgress : 1;
        for (var n = 0; n < 5; n++) {
          var na = (n / 5) * Math.PI * 2 + t * 0.00011 * (n % 2 ? 1 : -1);
          var nx = cx + Math.cos(na) * minD * 0.2;
          var ny = cy + Math.sin(na) * minD * 0.16;
          var nr = minD * (0.3 + 0.06 * (n % 3));
          var ng = ctx.createRadialGradient(nx, ny, 0, nx, ny, nr);
          var nh = n % 2 ? th().nebula[0] : th().nebula[1];
          ng.addColorStop(0, 'hsla(' + nh + ',85%,70%,' + (0.13 * nebAmt).toFixed(3) + ')');
          ng.addColorStop(0.55, 'hsla(' + (nh + 14) + ',80%,58%,' + (0.05 * nebAmt).toFixed(3) + ')');
          ng.addColorStop(1, 'hsla(' + nh + ',80%,50%,0)');
          ctx.fillStyle = ng;
          ctx.beginPath(); ctx.arc(nx, ny, nr, 0, Math.PI * 2); ctx.fill();
        }
      }

      // 3) 차원문 고리 (기본 은하 블루 — 등급 색 없음)
      var openP = easeOutCubic(Math.min(1, t / 6000));
      var ringR = minD * (0.05 + 0.25 * openP);
      if (neutralEnd) ringR = minD * (0.30 + 0.34 * easeOutCubic(endP));
      if (inClimax) ringR = minD * (0.30 + 0.26 * easeOutCubic(Math.min(1, flashT / 2200)));
      if (pre) ringR *= 1.14 + 0.06 * Math.sin(t * 0.005);
      var spin = t * (0.00003 + stProgress * 0.00005) * (st === 2 ? 2.4 : 1);
      var ringAlpha = 0.25 + 0.5 * Math.min(1, t / 5000) + (st === 2 ? 0.2 * stProgress : 0);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(spin);
      // SSS+ 전조에서는 고리가 황금빛 · 무지개빛으로 물듭니다
      ctx.strokeStyle = pre
        ? 'rgba(255,206,96,' + Math.min(0.95, ringAlpha + 0.2).toFixed(3) + ')'
        : 'rgba(' + th().ring1 + ',' + Math.min(0.9, ringAlpha).toFixed(3) + ')';
      ctx.lineWidth = pre ? 2.4 : 1.6;
      ctx.setLineDash([Math.max(6, ringR * 0.08), Math.max(8, ringR * 0.1)]);
      ctx.lineDashOffset = -t * (0.02 + stProgress * 0.06);
      ctx.beginPath(); ctx.arc(0, 0, Math.max(2, ringR), 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = pre
        ? 'hsla(' + ((t * 0.28) % 360).toFixed(0) + ',100%,72%,' + Math.min(0.9, ringAlpha * 0.95).toFixed(3) + ')'
        : 'rgba(' + th().ring2 + ',' + Math.min(0.8, ringAlpha * 0.8).toFixed(3) + ')';
      ctx.lineWidth = pre ? 1.8 : 1.1;
      ctx.setLineDash([3, Math.max(6, ringR * 0.045)]);
      ctx.lineDashOffset = t * 0.035;
      ctx.beginPath(); ctx.arc(0, 0, Math.max(2, ringR * 0.84), 0, Math.PI * 2); ctx.stroke();
      if (pre) {
        ctx.setLineDash([]);
        ctx.shadowColor = 'rgba(255,200,80,.95)'; ctx.shadowBlur = 24;
        ctx.strokeStyle = 'rgba(255,224,150,' + (0.32 + 0.3 * Math.abs(Math.sin(t * 0.006))).toFixed(3) + ')';
        ctx.lineWidth = 3.2;
        ctx.beginPath(); ctx.arc(0, 0, Math.max(2, ringR * 1.07), 0, Math.PI * 2); ctx.stroke();
        ctx.shadowBlur = 0;
      }
      ctx.setLineDash([]);
      ctx.restore();

      // 4) 궤도 고리 (3단계에서 회전 가속)
      if (st >= 2 || reduceMotion) {
        var orbAmt = st === 2 ? 0.35 + 0.65 * stProgress : 1;
        for (var o = 0; o < orbiters.length; o++) {
          var ob = orbiters[o];
          ob.phase += ob.speed * dt * (st === 2 ? 1.5 + stProgress * 5 : (inClimax ? 8 : 3));
          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate(ob.tilt);
          ctx.strokeStyle = 'rgba(' + th().orbit + ',' + (0.28 * orbAmt).toFixed(3) + ')';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.ellipse(0, 0, minD * ob.rad * 0.62, minD * ob.rad * 0.22, 0, ob.phase, ob.phase + Math.PI * 1.35);
          ctx.stroke();
          ctx.restore();
        }
      }

      // 5) 중심 코어
      var corePulse = 0.5 + 0.5 * Math.sin(t * 0.004 * (st === 2 ? 1 + stProgress * 2.2 : 1));
      var coreR = minD * (0.055 + 0.035 * stProgress + (st === 2 ? 0.03 * corePulse * stProgress : 0));
      if (inClimax) coreR = minD * (0.15 + 0.025 * Math.sin(t * 0.02));
      else if (pre) coreR = minD * (0.105 + 0.03 * preProg + 0.014 * Math.sin(t * 0.009));
      else if (neutralEnd) coreR = minD * (0.10 + 0.32 * easeOutCubic(endP));
      var coreA = Math.min(0.95, 0.25 + 0.55 * Math.min(1, t / 4000) + (st === 2 ? 0.25 * stProgress : 0));
      if (pre) coreA = 0.8 + 0.2 * preIn;
      if (neutralEnd) coreA *= (1 - 0.5 * endP);
      var cg = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(1, coreR));
      if (inClimax) {
        cg.addColorStop(0, 'rgba(255,255,255,' + coreA.toFixed(3) + ')');
        cg.addColorStop(0.35, 'rgba(255,225,140,' + (coreA * 0.9).toFixed(3) + ')');
        cg.addColorStop(0.7, 'hsla(' + ((t * 0.25) % 360).toFixed(0) + ',100%,68%,' + (coreA * 0.55).toFixed(3) + ')');
        cg.addColorStop(1, 'rgba(255,180,60,0)');
      } else if (pre) {
        // 🌈 SSS+ 전조 — 코어부터 무지개 프리즘으로 물듭니다 (금빛 대신 스펙트럼)
        var ph = (t * 0.16) % 360;
        cg.addColorStop(0, 'rgba(255,255,255,' + coreA.toFixed(3) + ')');
        cg.addColorStop(0.22, 'hsla(' + ph.toFixed(0) + ',100%,74%,' + (coreA * 0.95).toFixed(3) + ')');
        cg.addColorStop(0.5, 'hsla(' + ((ph + 110) % 360).toFixed(0) + ',100%,66%,' + (coreA * 0.66).toFixed(3) + ')');
        cg.addColorStop(0.78, 'hsla(' + ((ph + 215) % 360).toFixed(0) + ',96%,62%,' + (coreA * 0.44).toFixed(3) + ')');
        cg.addColorStop(1, 'hsla(' + ((ph + 300) % 360).toFixed(0) + ',100%,58%,0)');
      } else {
        cg.addColorStop(0, 'rgba(255,255,255,' + coreA.toFixed(3) + ')');
        cg.addColorStop(0.4, 'rgba(' + th().core2 + ',' + (coreA * 0.6).toFixed(3) + ')');
        cg.addColorStop(1, 'rgba(' + th().core3 + ',0)');
      }
      ctx.fillStyle = cg;
      ctx.beginPath(); ctx.arc(cx, cy, Math.max(1, coreR), 0, Math.PI * 2); ctx.fill();

      // 5-b) SSS+ 전조 — 코어를 감싸는 금빛/무지개 오라 헤일로
      if (pre) {
        var haloR = coreR * (2.15 + 0.22 * Math.sin(t * 0.005));
        var hg = ctx.createRadialGradient(cx, cy, coreR * 0.7, cx, cy, Math.max(coreR + 1, haloR));
        var hh = (t * 0.18) % 360;
        hg.addColorStop(0, 'hsla(' + hh.toFixed(0) + ',100%,72%,' + (0.2 * preIn).toFixed(3) + ')');
        hg.addColorStop(0.45, 'hsla(' + ((hh + 140) % 360).toFixed(0) + ',100%,66%,' + (0.11 * preIn).toFixed(3) + ')');
        hg.addColorStop(1, 'hsla(' + ((hh + 260) % 360).toFixed(0) + ',100%,60%,0)');
        ctx.fillStyle = hg;
        ctx.beginPath(); ctx.arc(cx, cy, Math.max(coreR + 1, haloR), 0, Math.PI * 2); ctx.fill();
      }

      // 6) 성운 별가루 소용돌이 (안쪽으로 응집)
      var convSpeed = reduceMotion ? 0.4 : (pre ? 1.1 + 1.2 * preProg : st === 0 ? 0.5 : st === 1 ? 1.15 : st === 2 ? 1.8 + stProgress * 1.6 : (inClimax ? 2.2 : 2.6));
      for (var i = 0; i < particles.length; i++) {
        var p = particles[i];
        p.a -= p.speed * dt * convSpeed * (0.5 + p.r);
        p.r -= p.speed * dt * 1.4 * convSpeed * (0.4 + p.r);
        if (p.r < 0.035) { p.r = 0.72 + Math.random() * 0.55; p.a = Math.random() * Math.PI * 2; }
        var pR = p.r * maxR;
        var pA = p.a;
        var x1 = cx + Math.cos(pA) * pR, y1 = cy + Math.sin(pA) * pR;
        var tail = 0.05 + 0.05 * Math.min(1, p.r);
        var x2 = cx + Math.cos(pA + tail * (1 + p.r)) * (pR + p.r * maxR * 0.05), y2 = cy + Math.sin(pA + tail * (1 + p.r)) * (pR + p.r * maxR * 0.05);
        var hue = inClimax ? ((p.hue % 360) + Math.floor(t * 0.22)) % 360
          : pre ? (i % 3 === 0 ? 46 : ((p.hue + Math.floor(t * 0.28)) % 360))
          : p.hue;
        var pAlpha = p.alpha * (inClimax ? 0.95 : pre ? 0.45 + 0.35 * preProg : 0.35 + 0.5 * stProgress);
        var pg = ctx.createLinearGradient(x2, y2, x1, y1);
        pg.addColorStop(0, 'hsla(' + hue.toFixed(0) + ',90%,72%,0)');
        pg.addColorStop(1, 'hsla(' + hue.toFixed(0) + ',90%,72%,' + pAlpha.toFixed(3) + ')');
        ctx.strokeStyle = pg;
        ctx.lineWidth = p.w;
        ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(x2, y2); ctx.lineTo(x1, y1); ctx.stroke();
      }

      // 7) 3단계: 코어 회전 가속 — 안쪽으로 수축하는 하이프 링
      if (st === 2 && !inClimax) {
        for (var hr = 0; hr < 3; hr++) {
          var hp = ((t - STAGE3_AT) / 2600 + hr / 3) % 1;
          var hR = minD * (0.34 - 0.26 * hp);
          ctx.strokeStyle = 'rgba(200,215,255,' + (0.5 * (1 - hp)).toFixed(3) + ')';
          ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(cx, cy, Math.max(2, hR), 0, Math.PI * 2); ctx.stroke();
        }
      }

      // 7-b) SSS+ 전조 (0초 ~ 임계점) — 금빛 균열 · 무지개 쇼크웨이브 · 금빛/무지개 유성 · 금빛 스파크
      if (pre) {
        // 금빛 균열 — 작게 시작해 임계점을 향해 점점 벌어집니다
        for (var prI = 0; prI < rifts.length; prI++) {
          var prf = rifts[prI];
          var plt = t - 160 - prf.delay * 0.4;
          if (plt < 0) continue;
          var pgrow = easeOutCubic(Math.min(1, plt / 3600)) * (0.24 + 0.22 * preProg);
          if (pgrow <= 0.005) continue;
          var pwob = Math.sin(t * 0.0018 + prI) * 0.012;
          var prpts = prf.pts;
          var pca = Math.cos(prf.ang + pwob), psa = Math.sin(prf.ang + pwob);
          ctx.beginPath();
          for (var pk = 0; pk < prpts.length; pk++) {
            var prr = prpts[pk].r * minD * 1.15 * pgrow;
            var pox = -psa * prpts[pk].off * minD * 0.7, poy = pca * prpts[pk].off * minD * 0.7;
            var ppx = cx + pca * prr + pox, ppy = cy + psa * prr + poy;
            if (pk === 0) ctx.moveTo(ppx, ppy); else ctx.lineTo(ppx, ppy);
          }
          ctx.lineWidth = prf.w + 2.5;
          ctx.strokeStyle = 'rgba(255,206,96,' + (0.7 * pgrow).toFixed(3) + ')';
          ctx.shadowColor = 'rgba(255,205,90,.95)';
          ctx.shadowBlur = 16;
          ctx.stroke();
          ctx.lineWidth = prf.w * 0.55;
          ctx.strokeStyle = 'hsla(' + ((prf.hue + Math.floor(t * 0.2)) % 360) + ',100%,74%,' + (0.8 * pgrow).toFixed(3) + ')';
          ctx.shadowBlur = 8;
          ctx.stroke();
        }
        ctx.shadowBlur = 0;
        // 무지개 · 황금 쇼크웨이브 (전조 리듬)
        var preSw = ((t + 300) % 2100) / 2100;
        var preSwR = minD * (0.05 + 0.46 * easeOutCubic(preSw));
        var preSwA = (1 - preSw) * 0.5 * preIn;
        ctx.lineWidth = 2 + 3 * (1 - preSw);
        ctx.strokeStyle = 'hsla(' + ((t * 0.35) % 360).toFixed(0) + ',100%,70%,' + preSwA.toFixed(3) + ')';
        ctx.beginPath(); ctx.arc(cx, cy, Math.max(2, preSwR), 0, Math.PI * 2); ctx.stroke();
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = 'rgba(255,214,120,' + (preSwA * 0.9).toFixed(3) + ')';
        ctx.beginPath(); ctx.arc(cx, cy, Math.max(2, preSwR + 6), 0, Math.PI * 2); ctx.stroke();
        // 금빛 · 무지개 빛줄기 유성 (처음엔 느리게, 임계점을 향해 빨라짐)
        drawMeteorField(t, dt, cx, cy, maxR, 45 + 190 * preProg * preProg, (0.35 + 0.6 * preProg) * preIn);
        // 금빛 스파크 링
        for (var psI = 0; psI < 30; psI++) {
          var psa2 = psI * 0.2094 + t * 0.0012;
          var psr1 = minD * (0.13 + 0.09 * Math.sin(t * 0.0035 + psI * 0.7));
          var psr2 = psr1 + minD * (0.012 + 0.03 * Math.abs(Math.sin(t * 0.005 + psI)));
          ctx.strokeStyle = 'rgba(255,226,150,' + ((0.2 + 0.32 * Math.abs(Math.sin(t * 0.004 + psI))) * preIn).toFixed(3) + ')';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(psa2) * psr1, cy + Math.sin(psa2) * psr1);
          ctx.lineTo(cx + Math.cos(psa2) * psr2, cy + Math.sin(psa2) * psr2);
          ctx.stroke();
        }
      }

      // 8) 4단계 — SSS+ 전용: 섬광 + 무지개/황금 차원 균열 + 쇼크웨이브 + 레인보우 유성 폭풍
      if (inClimax) {
        // 8-1) 임계점 섬광
        if (flashT < 1000) {
          var fa = flashT < 140 ? flashT / 140 : Math.pow(1 - (flashT - 140) / 860, 1.6);
          ctx.fillStyle = 'rgba(255,255,255,' + Math.max(0, Math.min(1, fa)).toFixed(3) + ')';
          ctx.fillRect(-60, -60, W + 120, H + 120);
        }
        // 8-2) 차원 균열 (무지개 + 황금 테두리)
        for (var rI = 0; rI < rifts.length; rI++) {
          var rf = rifts[rI];
          var lt = flashT - 120 - rf.delay;
          if (lt < 0) continue;
          var grow = easeOutCubic(Math.min(1, lt / 1500));
          var wob = Math.sin(t * 0.02 + rI) * 0.012;
          var rpts = rf.pts;
          var ca = Math.cos(rf.ang + wob), sa2 = Math.sin(rf.ang + wob);
          for (var pass = 0; pass < 2; pass++) {
            ctx.beginPath();
            for (var k = 0; k < rpts.length; k++) {
              var rr = rpts[k].r * minD * 1.15 * grow;
              var ox = -sa2 * rpts[k].off * minD, oy = ca * rpts[k].off * minD;
              var px = cx + ca * rr + ox, py = cy + sa2 * rr + oy;
              if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
            }
            var rhue = (rf.hue + Math.floor(t * 0.16)) % 360;
            if (pass === 0) {
              ctx.lineWidth = rf.w + 4.5; ctx.strokeStyle = 'rgba(255,200,70,' + (0.55 * grow).toFixed(3) + ')';
              ctx.shadowColor = 'rgba(255,205,80,.95)'; ctx.shadowBlur = 22;
            } else {
              ctx.lineWidth = rf.w; ctx.strokeStyle = 'hsla(' + rhue + ',100%,70%,' + (0.95 * grow).toFixed(3) + ')';
              ctx.shadowColor = 'hsla(' + rhue + ',100%,65%,.9)'; ctx.shadowBlur = 12;
            }
            ctx.stroke();
          }
          ctx.shadowBlur = 0;
        }
        // 8-3) 무지개 · 황금 쇼크웨이브
        var swOffsets = [0, 560, 1120];
        for (var wI = 0; wI < swOffsets.length; wI++) {
          if (flashT - 120 + swOffsets[wI] < 0) continue;
          var sp2 = ((flashT - 120 + swOffsets[wI]) % 1750) / 1750;
          var sR = minD * (0.06 + 0.62 * easeOutCubic(sp2));
          var sA = (1 - sp2) * 0.9;
          ctx.lineWidth = 2 + 5 * (1 - sp2);
          var conic = null;
          if (ctx.createConicGradient) {
            try { conic = ctx.createConicGradient(t * 0.0022 + wI, cx, cy); } catch (e) { conic = null; }
          }
          if (conic) {
            for (var cs = 0; cs <= 6; cs++) conic.addColorStop(cs / 6, 'hsla(' + ((cs * 60 + Math.floor(t * 0.2)) % 360) + ',100%,66%,' + sA.toFixed(3) + ')');
            ctx.strokeStyle = conic;
            ctx.beginPath(); ctx.arc(cx, cy, Math.max(2, sR), 0, Math.PI * 2); ctx.stroke();
            ctx.strokeStyle = 'rgba(255,214,110,' + (sA * 0.75).toFixed(3) + ')';
            ctx.lineWidth = 1.5;
            ctx.beginPath(); ctx.arc(cx, cy, Math.max(2, sR + 7), 0, Math.PI * 2); ctx.stroke();
          } else {
            for (var seg = 0; seg < 48; seg++) {
              var a0 = (seg / 48) * Math.PI * 2 + t * 0.001;
              ctx.strokeStyle = 'hsla(' + ((seg * 7.5 + Math.floor(t * 0.2)) % 360) + ',100%,66%,' + sA.toFixed(3) + ')';
              ctx.beginPath(); ctx.arc(cx, cy, Math.max(2, sR), a0, a0 + Math.PI / 48); ctx.stroke();
            }
          }
        }
        // 8-4) 레인보우 유성 폭풍 (안쪽으로 쏟아지는 무지개 · 황금 유성)
        drawMeteorField(t, dt, cx, cy, maxR, 380, 1);
        // 8-5) 황금 스파크
        for (var gI = 0; gI < 46; gI++) {
          var ga = gI * 0.1366 + t * 0.0016;
          var gr1 = minD * (0.2 + 0.1 * Math.sin(t * 0.003 + gI));
          var gr2 = gr1 + minD * (0.03 + 0.04 * Math.abs(Math.sin(t * 0.004 + gI * 1.7)));
          ctx.strokeStyle = 'rgba(255,222,130,' + (0.35 + 0.45 * Math.abs(Math.sin(t * 0.005 + gI))).toFixed(3) + ')';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(ga) * gr1, cy + Math.sin(ga) * gr1);
          ctx.lineTo(cx + Math.cos(ga) * gr2, cy + Math.sin(ga) * gr2);
          ctx.stroke();
        }
      }

      // 9) 4단계 — SSS+ 가 아닐 때: 조용한 은하빛 개방으로 마무리 (무지개/황금/진동 없음)
      if (neutralEnd) {
        for (var nrI = 0; nrI < 2; nrI++) {
          var np = (endP * 1.15 + nrI * 0.35) % 1;
          var nR = minD * (0.08 + 0.52 * easeOutCubic(np));
          ctx.strokeStyle = 'rgba(195,210,255,' + (0.6 * (1 - np)).toFixed(3) + ')';
          ctx.lineWidth = 2.5;
          ctx.beginPath(); ctx.arc(cx, cy, Math.max(2, nR), 0, Math.PI * 2); ctx.stroke();
        }
        var bloom = easeOutCubic(Math.min(1, endP / 0.6)) * 0.75;
        var bg = ctx.createRadialGradient(cx, cy, 0, cx, cy, minD * 0.5);
        bg.addColorStop(0, 'rgba(235,242,255,' + bloom.toFixed(3) + ')');
        bg.addColorStop(0.4, 'rgba(170,195,255,' + (bloom * 0.55).toFixed(3) + ')');
        bg.addColorStop(1, 'rgba(90,110,255,0)');
        ctx.fillStyle = bg;
        ctx.beginPath(); ctx.arc(cx, cy, minD * 0.5, 0, Math.PI * 2); ctx.fill();
      }

      // 10) 임계점 대기(터치 전) — 차원문이 숨쉬듯 빛나며 "여기를 눌러라" 신호를 계속 냅니다
      if (phase === 'ready' && !opening) {
        var rp = 0.5 + 0.5 * Math.sin(t * 0.005);
        var inviteR = minD * (0.31 + 0.035 * rp);
        ctx.save();
        ctx.lineWidth = 2 + 2 * rp;
        ctx.strokeStyle = sssPlus
          ? 'hsla(' + ((t * 0.18) % 360) + ',100%,70%,' + (0.35 + 0.4 * rp).toFixed(3) + ')'
          : 'rgba(' + th().invite + ',' + (0.30 + 0.38 * rp).toFixed(3) + ')';
        ctx.shadowColor = sssPlus ? 'rgba(255,220,130,.95)' : (theme === 'standard' ? 'rgba(120,255,225,.9)' : 'rgba(150,180,255,.9)');
        ctx.shadowBlur = 26 + 20 * rp;
        ctx.beginPath(); ctx.arc(cx, cy, Math.max(2, inviteR), 0, Math.PI * 2); ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.restore();
        // 아래에서 위로 솟는 손끝 안내 광선
        var beamA = 0.16 + 0.16 * rp;
        var lb = ctx.createLinearGradient(cx, cy + inviteR * 1.5, cx, cy);
        lb.addColorStop(0, 'rgba(255,255,255,0)');
        lb.addColorStop(1, 'rgba(235,244,255,' + beamA.toFixed(3) + ')');
        ctx.fillStyle = lb;
        ctx.beginPath();
        ctx.moveTo(cx - minD * 0.05, cy + inviteR * 1.6);
        ctx.lineTo(cx + minD * 0.05, cy + inviteR * 1.6);
        ctx.lineTo(cx + minD * 0.012, cy - minD * 0.04);
        ctx.lineTo(cx - minD * 0.012, cy - minD * 0.04);
        ctx.closePath(); ctx.fill();
      }

      // 11) 터치 후 열림 연출 — 섬광 + 확산 링 (SSS+ 는 무지개/황금으로 한 번 더 크게)
      if (opening) {
        var oa = Math.max(0, 1 - endP);
        var og = ctx.createRadialGradient(cx, cy, 0, cx, cy, minD * (0.16 + 0.62 * easeOutCubic(endP)));
        if (sssPlus) {
          og.addColorStop(0, 'rgba(255,255,255,' + (oa * 0.95).toFixed(3) + ')');
          og.addColorStop(0.35, 'rgba(255,228,150,' + (oa * 0.75).toFixed(3) + ')');
          og.addColorStop(0.7, 'hsla(' + ((t * 0.4) % 360) + ',100%,68%,' + (oa * 0.5).toFixed(3) + ')');
          og.addColorStop(1, 'rgba(255,180,60,0)');
        } else {
          og.addColorStop(0, 'rgba(255,255,255,' + (oa * 0.9).toFixed(3) + ')');
          og.addColorStop(0.45, 'rgba(' + th().openA + ',' + (oa * 0.5).toFixed(3) + ')');
          og.addColorStop(1, 'rgba(' + th().openB + ',0)');
        }
        ctx.fillStyle = og;
        ctx.beginPath(); ctx.arc(cx, cy, minD * (0.16 + 0.62 * easeOutCubic(endP)), 0, Math.PI * 2); ctx.fill();
        for (var oI = 0; oI < 3; oI++) {
          var op = Math.max(0, endP - oI * 0.18);
          if (op <= 0) continue;
          ctx.strokeStyle = sssPlus
            ? 'hsla(' + ((oI * 110 + t * 0.3) % 360) + ',100%,72%,' + (0.8 * (1 - op)).toFixed(3) + ')'
            : 'rgba(' + th().openA + ',' + (0.8 * (1 - op)).toFixed(3) + ')';
          ctx.lineWidth = 3.5 * (1 - op) + 1;
          ctx.beginPath(); ctx.arc(cx, cy, Math.max(2, minD * (0.12 + 0.75 * easeOutCubic(op))), 0, Math.PI * 2); ctx.stroke();
        }
      }

      ctx.restore();
      raf = requestAnimationFrame(frame);
    }

    function start(opts) {
      opts = opts || {};
      sssPlus = !!opts.sssPlus;
      five = !!opts.five;
      theme = (opts.theme === 'standard') ? 'standard'
        : (opts.theme === 'supporter' ? 'supporter' : (opts.theme === 'special' ? 'special' : 'pickup'));
      var reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
      reduceMotion = reduce;
      skipped = false;                       // SKIP 으로 닫혔는지 — 결과 화면 분기에 사용
      var preOn = sssPlus && !reduce;        // SSS+ 전조 연출 (0초부터)
      var wrap = $('#summon');
      var fx = $('.summon-fx', wrap);
      fx.innerHTML = '<div class="fx-vignette"></div>' + (preOn ? '<div class="fx-prism"></div>' : '') +
        (five ? '<div class="fx-five" aria-hidden="true"><span class="f5-stars">' +
          '<i>★</i><i>★</i><i>★</i><i>★</i><i>★</i></span><span class="f5-sweep"></span><b class="f5-label">★★★★★</b></div>' : '');
      wrap.hidden = false;
      wrap.setAttribute('aria-hidden', 'false');
      wrap.classList.remove('skip', 'shake', 'climax', 'ready', 'opening', 'is-sssp', 'is-special', 'is-five');
      wrap.classList.toggle('is-standard', theme === 'standard');
      wrap.classList.toggle('is-supporter', theme === 'supporter');
      wrap.classList.toggle('is-special', theme === 'special');
      wrap.classList.toggle('is-five', five);
      wrap.classList.toggle('is-sssp', preOn);
      wrap.style.setProperty('--sc', preOn ? '#c9b4ff' : th().sc);
      $('#summonCaption').textContent = preOn
        ? ((five && th().fiveCap) ? th().fiveCap[0] : th().ssspCap[0])
        : (theme === 'supporter' ? '성좌의 고리를 여는 중…'
          : (theme === 'standard' ? '별자리를 여는 중…'
            : (theme === 'special' ? '성단의 문을 여는 중…' : '차원문을 여는 중…')));
      var touchEl = $('#summonTouch');
      if (touchEl) touchEl.hidden = true;
      document.body.style.overflow = 'hidden';
      /* 🔊 웅장한 뽑기 BGM — 9초 빌드업 → 클라이맥스 → 터치 대기 루프 */
      if (window.Sound) window.Sound.summon.start({ sssPlus: sssPlus, theme: theme });

      READY_AT = reduce ? 700 : CLIMAX_AT;   // 동작 줄이기 설정이면 바로 터치 대기로
      phase = 'build';
      lastCaption = ''; lastShake = false;

      canvas = $('#summonCanvas');
      ctx = canvas.getContext('2d');
      resize();
      setupParticles();
      running = true; t0 = performance.now();
      pausedAt = 0; pausedMs = 0; lastPaint = 0;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(frame);

      return new Promise(function (resolve) {
        finishFn = function () {
          running = false;
          cancelAnimationFrame(raf);
          raf = 0;
          pausedAt = 0; pausedMs = 0; lastPaint = 0;
          clearTimeout(timer);
          clearTimeout(openTimer);
          wrap.hidden = true;
          wrap.setAttribute('aria-hidden', 'true');
          wrap.classList.remove('shake', 'climax', 'ready', 'opening', 'is-sssp', 'is-special', 'is-five');
          var te = $('#summonTouch'); if (te) te.hidden = true;
          var rs = $('#results');
          if (rs) { rs.classList.add('is-warping'); setTimeout(function () { rs.classList.remove('is-warping'); }, 1100); }
          document.body.style.overflow = '';
          phase = 'build';
          finishFn = null;
          resolve(skipped);          // true = SKIP 으로 닫힘
        };
        // 자동 진행 타이머 없음 — 클라이맥스에서 사용자가 터치해야 열립니다
      });
    }

    function skip() {
      skipped = true;
      if (window.Sound) window.Sound.summon.stop(0.45);   // SKIP → BGM 부드럽게 페이드아웃
      if (finishFn) finishFn();
    }

    window.addEventListener('resize', function () {
      if (running && canvas && canvas.clientWidth) resize();
    });

    /* 🛑 탭이 가려지거나 모달이 뜨면 루프를 완전히 멈춥니다 (돌아오면 이어서) */
    if (window.NebulaPerf) {
      window.NebulaPerf.register({
        name: 'summon',
        active: function () { return running; },
        pausedState: stayedPaused,
        pause: pauseLoop,
        resume: resumeLoop
      });
    }

    return { start: start, skip: skip, accept: confirmOpen, isReady: isReady };
  })();

  /* ── 결과 화면 ───────────────────────────────────────────────────────── */
  var revealTimers = [];
  var lastPullCount = 10;
  var lastResults = null;
  var bragDone = false;

  function clearRevealTimers() {
    revealTimers.forEach(clearTimeout);
    revealTimers = [];
  }

  /* ── 🃏 뒤집기 카드 공개 ────────────────────────────────────────────────
   *  · 소환 연출이 끝나면 1장 / 10장 모두 '뒷면'으로 깔립니다.
   *  · 카드를 클릭/터치하면 3D rotateY 플립으로 공개 (A급 이상은 등급별 빛 오라).
   *  · SSS+ 를 누르면 화면 전체를 쓰는 시네마틱 → 닫으면 그리드로 복귀.
   *  · 소환 SKIP : SSS+ 가 없으면 곧바로 전부 앞면 요약, 있으면 SSS+ 연출을
   *    차례로 감상한 뒤 전부 앞면 요약 화면.
   * ------------------------------------------------------------------- */
  var revealState = null;      // { results, opened{}, count, total, titleText, summaryHtml, doneApplied }
  var cinemaQueue = [];        // 아직 감상하지 않은 SSS+ 카드 index (SKIP · 요약 이동용)
  var cinemaNow = null;        // { r, wrap } — 열려 있는 SSS+ 시네마틱
  var soloState = null;        // { index, flipped, flipAt } — 한 장씩 단독 공개 단계

  var AURA_CLASS = { A: 'aura-a', S: 'aura-s', SS: 'aura-ss', SSS: 'aura-sss', 'SSS+': 'aura-sssp',
                      '★5': 'aura-sssp', '★4': 'aura-sss', '★3': 'aura-ss', '★2': 'aura-s', '★1': 'aura-a' };
  function hasAura(grade) { return !!AURA_CLASS[grade]; }
  function reducedMotion() {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  /** 🔥 비틱 — 10연차에서 SSS+ 2장 이상, 또는 15뽑 이내에 SSS+ (완전 극악의 확률) */
  function isBityk(results) {
    if (!results || !results.length) return false;
    var plus = results.filter(function (r) { return r.grade === 'SSS+'; });
    if (!plus.length) return false;
    if (plus.length >= 2) return true;
    return plus.some(function (r) { return (Number(r.cycle) || 0) <= 15; });
  }
  function bitykLabel(results) {
    var plus = (results || []).filter(function (r) { return r.grade === 'SSS+'; });
    if (plus.length >= 2) return ico('fire') + ' 비틱! SSS+ ×' + plus.length + ' · 한 번에 ' + plus.length + '장!';
    var cy = plus.length ? (Number(plus[0].cycle) || 0) : 0;
    return ico('fire') + ' 비틱! ' + (cy || 1) + '뽑 만에 SSS+!';
  }

  /* 그리드 카드 엘리먼트 */
  function resultCards() { return $$('.rcard', $('#resultsGrid')); }
  function closedCards() {
    return resultCards().filter(function (w) { return !w.classList.contains('flip'); });
  }
  function cardByIndex(i) {
    var list = resultCards();
    for (var k = 0; k < list.length; k++) { if (+list[k].dataset.i === i) return list[k]; }
    return null;
  }

  /** 결과 카드 1장 DOM — 뒷면(기본) + 앞면(카드 · 스킬) + 등급 오라 */
  function buildResultCard(r, i) {
    var wrap = document.createElement('div');
    wrap.className = 'rcard face-down' + (hasAura(r.grade) ? ' has-aura ' + AURA_CLASS[r.grade] : '') +
      (isTopG(r.grade) ? ' sssp-special' : '');
    wrap.dataset.i = i;
    wrap.dataset.grade = r.grade;
    wrap.setAttribute('role', 'button');
    wrap.setAttribute('tabindex', '0');
    wrap.setAttribute('aria-label', (i + 1) + '번째 카드 · 눌러서 공개');

    if (hasAura(r.grade)) {
      var aura = document.createElement('i');
      aura.className = 'rcard-aura';
      aura.setAttribute('aria-hidden', 'true');
      var ring = document.createElement('i');
      ring.className = 'rcard-ring';
      ring.setAttribute('aria-hidden', 'true');
      wrap.appendChild(aura);
      wrap.appendChild(ring);
    }

    var inner = document.createElement('div');
    inner.className = 'rcard-inner';

    var back = document.createElement('div');
    back.className = 'rcard-face rcard-back';
    back.innerHTML = '<span>✦</span><b class="rcard-tap">TAP</b>';

    var front = document.createElement('div');
    front.className = 'rcard-face rcard-front ' + gradeClass(r.grade) + (isTopG(r.grade) ? ' sssp-front' : '');
    front.setAttribute('aria-hidden', 'true');   // 뒷면 상태에서는 정체를 읽을 수 없게
    front.style.setProperty('--g', META[r.grade].color);
    front.style.setProperty('--glow', META[r.grade].glow);
    front.appendChild(buildCard(r.card, { showNew: r.isNew, count: (state.owned[r.cardId] || 0) }));
    /* 🌀 고유 스킬 이름 — 뽑기 결과 상세에서 바로 확인 */
    var skR = (r.card && r.card.__supporter) ? null : skillOf(r.card, enhLevel(r.cardId));
    if (skR) {
      var skTag = document.createElement('span');
      skTag.className = 'rcard-skill';
      skTag.innerHTML = skR.icon + ' ' + esc(skR.name);
      skTag.title = skR.name + ' — ' + skR.detail;
      front.appendChild(skTag);
    }

    inner.appendChild(back);
    inner.appendChild(front);
    wrap.appendChild(inner);

    // ✦ SSS+ / ★5 지속 이펙트 (앞면이 열린 뒤에만 보입니다 — .sssp-fx opacity)
    if (isTopG(r.grade)) {
      var fx = document.createElement('div');
      fx.className = 'sssp-fx';
      fx.setAttribute('aria-hidden', 'true');
      var fxHtml = '<i class="sp-rays"></i><i class="sp-rays r2"></i><i class="sp-aura"></i><i class="sp-ring"></i>';
      if (isStarGrade(r.grade)) fxHtml += '<i class="spec5-fx"><i></i></i>';
      for (var k = 0; k < 14; k++) {
        fxHtml += '<span class="sp-spark" style="--x:' + Math.round(6 + Math.random() * 88) + '%;--y:' + Math.round(6 + Math.random() * 88) + '%;--d:' + (Math.random() * 1.8).toFixed(2) + 's;--s:' + (0.65 + Math.random() * 0.8).toFixed(2) + '">✦</span>';
      }
      fx.innerHTML = fxHtml;
      wrap.appendChild(fx);
      /* ✦ SSS+ 배지 — 카드(z-index 1) 위에 겹치지 않게 별도 레이어로 올립니다 */
      var sTag = document.createElement('b');
      sTag.className = isStarGrade(r.grade) ? 'spec5-tag' : 'sssp-tag';
      sTag.textContent = isStarGrade(r.grade) ? ('★★★★★') : '✦ SSS+ ✦';
      if (isStarGrade(r.grade)) sTag.textContent = '★★★★★';
      wrap.appendChild(sTag);
    }
    return wrap;
  }

  function showResults(results, opts) {
    if (!results || !results.length) return;
    opts = opts || {};
    var cinemaEl0 = $('#ssspCinema'), cinemaEl1 = $('#fiveCinema');
    if (cinemaNow || (cinemaEl0 && !cinemaEl0.hidden) || (cinemaEl1 && !cinemaEl1.hidden)) closeSsspCinema({ hard: true });
    clearRevealTimers();
    var n = results.length;
    lastPullCount = n >= 10 ? 10 : 1;

    var counts = {};
    var newCount = 0;
    var best = results[0];
    results.forEach(function (r) {
      counts[r.grade] = (counts[r.grade] || 0) + 1;
      if (r.isNew) newCount++;
      if (rank(r.grade) > rank(best.grade)) best = r;
    });

    // 자랑 버튼 준비 (이번 결과의 최고 카드로 자랑)
    lastResults = results;
    bragDone = false;
    autoBragSssPlus(results);
    var bragBtn = $('#btnBrag');
    bragBtn.disabled = false;
    niText(bragBtn, '📢 친구에게 자랑하기');
    bragBtn.classList.toggle('is-high', rank(best.grade) >= rank('S'));

    $('#resultsEyebrow').textContent = n + '회 뽑기 결과';

    /* 🎧 카드를 뒤집어 보는 동안 은은한 앰비언트 — 소환 팡파르 여운에서 크로스페이드 */
    if (window.Sound && window.Sound.ambience) {
      window.Sound.ambience.start({
        theme: (results[0] && results[0].banner === 'standard') ? 'standard' : 'pickup',
        sssPlus: results.some(function (r) { return isTopG(r.grade); }),
        fade: 2.6
      });
    }

    /* 머리말 · 집계는 '모두 공개한 뒤'에만 보여 줍니다 (뒷면 상태에서 정체가 새지 않도록) */
    var isHigh = rank(best.grade) >= rank('SSS');
    var tally = ['★5', '★4', '★3', '★2', '★1'].concat(ORDER.slice().reverse()).filter(function (g) { return counts[g]; })
      .map(function (g) { return g + ' ×' + counts[g]; }).join(' · ');
    var summaryHtml = tally + (newCount ? ' &nbsp;·&nbsp; <b>NEW ' + newCount + '장</b>' : '') +
      (lastEmberGain ? ' &nbsp;·&nbsp; <span class="ember-gain">' + ico('sparkle') + ' 별빛 잔광 +' + fmt(lastEmberGain) + '</span>' : '') +
      (lastStarGain ? ' &nbsp;·&nbsp; <span class="star-gain">' + STAR_ICON + ' 찬란한 별빛 +' + fmt(lastStarGain) + '</span>' : '');

    var grid = $('#resultsGrid');
    grid.className = 'results-grid' + (n === 1 ? ' single' : '');
    grid.innerHTML = '';
    revealState = {
      results: results,
      opened: {},
      count: 0,
      total: n,
      titleText: isHigh ? '✦ ' + best.grade + ' 획득!' : '뽑기 결과',
      summaryHtml: summaryHtml,
      doneApplied: false,
      bityk: isBityk(results)
    };
    results.forEach(function (r, i) { grid.appendChild(buildResultCard(r, i)); });

    var box = $('#results');
    box.hidden = false;
    box.setAttribute('aria-hidden', 'false');
    box.classList.remove('is-cinema', 'is-summary');
    box.scrollTop = 0;
    document.body.style.overflow = 'hidden';

    /* 공개 전에는 정체를 숨깁니다 — 제목 · 집계 · 비틱 배지 모두 비움 */
    niText($('#resultsTitle'), '🃏 뽑기 결과');
    var sumEl = $('#resultsSummary');
    sumEl.innerHTML = '';
    sumEl.style.display = 'none';
    var bitykEl = $('#bitykBadge');
    if (bitykEl) { bitykEl.hidden = true; bitykEl.textContent = ''; }

    if (opts.skip) enterSummary();
    else { updateRevealUI(); startSolo(); }
  }

  /** 진행 표시 · 확인 버튼 잠금 · 다 열리면 요약 공개 */
  function updateRevealUI() {
    var rs = revealState;
    var total = rs ? rs.total : 0;
    var done = rs ? rs.count : 0;
    var left = total - done;

    var tip = $('#revealTip');
    if (tip) {
      tip.classList.toggle('is-done', !!rs && !left);
      tip.innerHTML = !rs ? '' : (!left
        ? ico('sparkle') + ' 모든 카드를 공개했어요 — <b>확인</b>으로 결과를 마무리하세요'
        : ico('card') + ' 카드를 눌러서 공개하세요 · <b>' + done + ' / ' + total + '</b>');
    }

    var close = $('#btnCloseResults');
    if (close && rs) {
      var locked = left > 0;
      close.disabled = locked;
      close.classList.toggle('is-locked', locked);
      niText(close, locked ? '🃏 ' + done + ' / ' + total + ' 공개 — 남은 카드를 눌러 주세요' : '✅ 확인');
      close.title = locked ? '카드를 모두 공개하면 결과를 닫을 수 있어요' : '결과를 닫고 메인으로';
    }

    if (rs && !left && !rs.doneApplied) applyRevealDone(rs);
  }

  /** 모두 공개된 순간 — 제목 · 집계 · 비틱 배지를 한 번만 표시 */
  function applyRevealDone(rs) {
    rs.doneApplied = true;
    $('#resultsTitle').textContent = rs.titleText;
    var sum = $('#resultsSummary');
    sum.innerHTML = rs.summaryHtml || '';
    sum.style.display = '';
    $('#results').classList.add('is-summary');
    (function () {
      var best = (rs.results || []).reduce(function (a, b) { return (!a || rank(b.grade) > rank(a.grade)) ? b : a; }, null);
      setStageAccent(best ? best.grade : 'SS');
    })();
    if (rs.bityk) {
      var bitykEl = $('#bitykBadge');
      if (bitykEl) { bitykEl.hidden = false; bitykEl.textContent = bitykLabel(rs.results); }
      setTimeout(function () { toast(bitykLabel(rs.results), 'gold'); }, 220);
    }
  }

  /** 아직 남은 카드가 있을 때 — 닫기 대신 안내 + 남은 카드 힌트 */
  function nudgeClosedCards() {
    var rs = revealState;
    if (!rs) return;
    var left = rs.total - rs.count;
    if (!left) return;
    var open = closedCards();
    open.forEach(function (w) {
      w.classList.remove('needs-open');
      void w.offsetWidth;
      w.classList.add('needs-open');
    });
    if (open[0] && open[0].scrollIntoView) {
      try { open[0].scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) { open[0].scrollIntoView(); }
    }
    toast('🃏 아직 ' + left + '장이 뒷면이에요 — 카드를 눌러 공개해 주세요', 'warn');
  }

  /** 카드 1장 공개 (3D 플립) — SSS+ 는 시네마틱을 먼저 재생 */
  function flipResultCard(wrap) {
    var rs = revealState;
    if (!rs || !wrap || cinemaNow) return;
    if (wrap.classList.contains('flip') || wrap.classList.contains('is-locked')) return;
    var r = rs.results[+wrap.dataset.i];
    if (!r) return;
    if (isTopG(r.grade)) { openTopCinema(r, wrap); return; }
    markCardOpen(wrap, false);
  }

  /** 앞면으로 넘기기 (애니메이션은 CSS · 사운드는 quiet=false 일 때만) */
  function markCardOpen(wrap, quiet) {
    var rs = revealState;
    if (!wrap || wrap.classList.contains('flip')) { updateRevealUI(); return; }
    var i = +wrap.dataset.i;
    var r = rs ? rs.results[i] : null;
    wrap.classList.add('flip');
    wrap.classList.remove('face-down', 'needs-open');
    var fr = wrap.querySelector('.rcard-front');
    if (fr) fr.setAttribute('aria-hidden', 'false');
    if (r) {
      if (rank(r.grade) >= rank('SS')) wrap.classList.add('best');
      wrap.setAttribute('aria-label', r.name + ' · ' + r.grade + ' 카드');
      if (!quiet && window.Sound) {
        if (hasAura(r.grade)) window.Sound.reveal.flip(r.grade);
        else window.Sound.reveal.card(r.grade);
      }
    }
    if (rs && !rs.opened[i]) { rs.opened[i] = true; rs.count += 1; }
    if (soloState && wrap.parentNode && wrap.parentNode.id === 'soloSlot') soloAfterFlip();
    updateRevealUI();
  }

  /** 전부 즉시 앞면으로 — 요약 화면으로 넘어갈 때 */
  function revealAllNow(quiet) {
    var rs = revealState;
    if (!rs) return;
    var pending = closedCards();
    if (!pending.length) { updateRevealUI(); return; }
    pending.forEach(function (w) {
      var i = +w.dataset.i;
      var r = rs.results[i];
      w.classList.add('flip');
      w.classList.remove('face-down', 'needs-open', 'is-locked');
      var fr2 = w.querySelector('.rcard-front');
      if (fr2) fr2.setAttribute('aria-hidden', 'false');
      if (rank(r.grade) >= rank('SS')) w.classList.add('best');
      w.setAttribute('aria-label', r.name + ' · ' + r.grade + ' 카드');
      if (!rs.opened[i]) { rs.opened[i] = true; rs.count += 1; }
    });
    if (!quiet && window.Sound) window.Sound.ui('open');
    updateRevealUI();
  }

  /* ── 🃏 한 장씩 단독 공개 (뒷면 → 클릭 플립) ─────────────────────────── */
  /** 🎇 결과 무대 배경의 등급빛(--sg) 설정 — 1장 공개 · 요약 화면 공용 */
  function setStageAccent(grade) {
    var el = $('#results');
    if (!el) return;
    var meta = META[grade] || META.E;
    el.style.setProperty('--sg', meta.color);
    el.style.setProperty('--sg2', meta.color2 || meta.color);
    if (grade) el.dataset.grade = grade; else delete el.dataset.grade;
  }

  function startSolo() {
    var rs = revealState;
    if (!rs) return;
    soloState = { index: 0, flipped: false, flipAt: 0 };
    $('#results').classList.add('is-solo');
    $('#soloStage').hidden = false;
    renderSoloStep();
  }

  function renderSoloStep() {
    var rs = revealState, st = soloState;
    if (!rs || !st) return;
    st.flipped = false;
    st.flipAt = 0;
    var i = st.index;
    var r = rs.results[i];
    var n = rs.total;
    setStageAccent(r.grade);
    $('#soloCount').textContent = (i + 1) + ' / ' + n;

    var banner = $('#soloBanner');
    banner.className = 'solo-banner';
    banner.textContent = '이번 카드는…?';

    var slot = $('#soloSlot');
    slot.innerHTML = '';
    var w = buildResultCard(r, i);
    w.classList.add('solo-card');
    slot.appendChild(w);
    slot.classList.remove('pop');
    void slot.offsetWidth;
    slot.classList.add('pop');

    $('#soloHint').textContent = '카드 공개 중…';
    var next = $('#btnSoloNext');
    next.hidden = true;
    niText(next, (i >= n - 1) ? '🏁 전체 결과 보기 →' : '다음 카드 →');
    if (window.Sound) window.Sound.ui('open');

    /* 🎬 넘어오자마자 잠깐의 뜸(뒷면 · 등급빛) 뒤 자동으로 3D 플립 —
       SSS+ 는 추가 클릭 없이 곧바로 전용 풀스크린 연출이 터집니다 */
    var wait = reducedMotion() ? 60 : (isTopG(r.grade) ? 430 : 480);
    revealTimers.push(setTimeout(function () {
      if (!soloState || soloState.index !== i || soloState.flipped) return;
      soloFlip();
    }, wait));
  }

  /** 현재 단독 카드 뒤집기 — SSS+ 는 시네마틱을 먼저 재생 */
  function soloFlip() {
    var st = soloState;
    if (!st || st.flipped) return;
    var w = $('#soloSlot .rcard');
    if (!w) return;
    flipResultCard(w);
  }

  /** 단독 카드가 앞면이 된 직후 — 등급 배너 · 스킬 · 다음 카드 버튼 */
  function soloAfterFlip() {
    var rs = revealState, st = soloState;
    if (!rs || !st) return;
    st.flipped = true;
    st.flipAt = Date.now();
    var r = rs.results[st.index];
    var n = rs.total;
    var banner = $('#soloBanner');
    banner.className = 'solo-banner ' + (isTopG(r.grade) ? 'is-sssp' : r.grade === 'SSS' ? 'is-sss' : r.grade === 'SS' ? 'is-ss' : 'is-normal') + (isStarGrade(r.grade) ? ' is-star' : '');
    banner.textContent = r.grade + ' · ' + r.name + (r.isNew ? '  ·  NEW!' : '');
    var sk = skillOf(r.card, enhLevel(r.cardId));
    if (sk) {
      var li = document.createElement('i');
      li.className = 'solo-skill';
      li.innerHTML = sk.icon + ' ' + esc(sk.name) + ' · ' + esc(sk.lines[0]);
      banner.appendChild(li);
    }
    var next = $('#btnSoloNext');
    next.hidden = false;
    niText(next, (st.index >= n - 1) ? '🏁 전체 결과 보기 →' : '다음 카드 (' + (st.index + 2) + ' / ' + n + ') →');
    $('#soloHint').textContent = (st.index >= n - 1)
      ? '모두 확인했어요 — 화면을 누르면 전체 결과로'
      : '화면을 누르면 다음 카드로 →';
  }

  /** 탭/키 한 번 = 다음 카드 (카드는 자동으로 뒤집힙니다) */
  function soloAdvance() {
    var rs = revealState, st = soloState;
    if (!rs || !st || cinemaNow) return;
    if (!st.flipped) return;                                  // 자동 플립 대기 중
    if (st.flipAt && Date.now() - st.flipAt < 420) return;    // 플립 직후 오터치 방지
    if (st.index >= rs.total - 1) { enterSummary(); return; }
    st.index += 1;
    renderSoloStep();
  }

  function hideSolo() {
    soloState = null;
    var box = $('#results');
    if (box) box.classList.remove('is-solo');
    var st = $('#soloStage');
    if (st) st.hidden = true;
    var slot = $('#soloSlot');
    if (slot) slot.innerHTML = '';
  }

  /**
   * 요약(10장 전체 앞면) 화면으로 이동.
   *  · 아직 안 본 SSS+ 가 있으면 그 전용 연출을 차례로 먼저 재생
   *  · 없으면 곧바로 전부 앞면 요약
   */
  function enterSummary() {
    var rs = revealState;
    if (!rs) return;
    hideSolo();
    var pending = closedCards().filter(function (w) { return !rs.opened[+w.dataset.i]; });
    var sssp = pending.filter(function (w) { return isTopG(rs.results[+w.dataset.i].grade); });
    rs.summaryAfterCinema = true;
    if (!sssp.length) { revealAllNow(true); return; }
    cinemaQueue = sssp.map(function (w) { return +w.dataset.i; });
    playNextCinema();
  }

  function playNextCinema() {
    if (!revealState) { cinemaQueue = []; return; }
    while (cinemaQueue.length) {
      var i = cinemaQueue.shift();
      var w = cardByIndex(i);
      if (w && !w.classList.contains('flip')) { openTopCinema(revealState.results[i], w); return; }
    }
    if (revealState.summaryAfterCinema) revealAllNow(true);
    else updateRevealUI();
  }

  /* ── 최고 등급 풀스크린 시네마틱 분기 ──────────────────────────────────
   *  ★5 (Special Warp · Special Partner) → 별자리 연출 openFiveCinema
   *  SSS+ (일반 · 상시 · 파트너)          → 차원 균열 연출 openSsspCinema
   * --------------------------------------------------------------------- */
  function openTopCinema(r, wrap) {
    if (!r) return;
    if (String(r.grade) === '★5') { openFiveCinema(r, wrap); return; }
    openSsspCinema(r, wrap);
  }

  /* ── SSS+ 풀스크린 시네마틱 ──────────────────────────────────────────── */
  function openSsspCinema(r, wrap) {
    var box = $('#ssspCinema');
    if (!box || !r || cinemaNow) return;
    cinemaNow = { r: r, wrap: wrap, kind: 'sssp' };
    $('#results').classList.add('is-cinema');

    var cardHost = $('#scCard');
    cardHost.innerHTML = '';
    cardHost.appendChild(buildCard(r.card, { showNew: r.isNew, count: (state.owned[r.cardId] || 0) }));

    var nameEl = $('#scName');
    nameEl.innerHTML = '';
    nameEl.appendChild(document.createTextNode(r.name));
    if (r.isNew) {
      var nt = document.createElement('span');
      nt.className = 'sc-tag'; nt.textContent = 'NEW';
      nameEl.appendChild(nt);
    }
    if (r.featured) {
      var ft = document.createElement('span');
      ft.className = 'sc-tag'; ft.textContent = '픽업';
      nameEl.appendChild(ft);
    }
    var sk = (r.card && r.card.__supporter) ? null : skillOf(r.card, enhLevel(r.cardId));
    $('#scSkill').innerHTML = (r.card && r.card.__supporter)
      ? (ico('warp') + ' ' + esc(r.card.effect || '파트너 전용 효과'))
      : (sk ? (sk.icon + ' ' + esc(sk.name) + ' · ' + esc(sk.lines[0])) : esc(r.title || ''));
    /* 🎨 배너 테마 — 픽업(⭐) · 상시(🌌) · 파트너(🤝) · 복각 · 스페셜 각자의 색으로 글씨를 새깁니다 */
    var bn = r.banner || '';
    var isPartnerTheme = (bn === 'supporter' || bn === 'supprerun' || bn === 'specialpartner' || r.kind === 'partner' || r.kind === 'supporter');
    var themeKey = isPartnerTheme ? 'partner'
      : (bn === 'standard' ? 'standard'
        : (bn === 'rerun' ? 'rerun'
          : (bn === 'special' ? 'special' : 'pickup')));
    var badgeHtml = themeKey === 'standard' ? (ico('galaxy') + ' STANDARD')
      : (themeKey === 'partner' ? (ico('users') + ' PARTNER')
        : (themeKey === 'special' ? (ico('brightstar') + ' SPECIAL') : (ico('pickup') + ' PICK-UP')));
    var warpTxt = bn === 'standard' ? ' · STANDARD WARP'
      : (bn === 'rerun' ? ' · RERUN WARP'
        : (bn === 'supporter' ? ' · PARTNER WARP'
          : (bn === 'supprerun' ? ' · PARTNER RERUN WARP'
            : (bn === 'specialpartner' ? ' · SPECIAL PARTNER WARP'
              : (bn === 'special' ? ' · SPECIAL WARP' : ' · LIMITED WARP')))));
    var kickerEl = $('#scKicker');
    if (kickerEl) {
      kickerEl.innerHTML = badgeHtml + esc(warpTxt + (r.guaranteed ? ' · GUARANTEED' : ''));
    }

    box.hidden = false;
    box.setAttribute('aria-hidden', 'false');
    box.classList.remove('is-crack', 'is-suspense', 'is-letters', 'is-nova', 'is-flash', 'is-back', 'is-tension', 'is-flip', 'is-card', 'is-ready', 'is-out',
      't-pickup', 't-rerun', 't-standard', 't-partner', 't-special');
    box.classList.add('t-' + themeKey);
    void box.offsetWidth;
    box.classList.add('is-crack');
    wrap.classList.add('is-locked');

    if (window.Sound) {
      if (window.Sound.ambience) window.Sound.ambience.stop(0.5);
      if (window.Sound.reveal && window.Sound.reveal.cinematic) window.Sound.reveal.cinematic();
    }
    startSsspFx();

    /* ⏱ 연출 타임라인 (약 4.0초) — 글씨 먼저, 카드는 뒷면 긴장 → 3D 플립
       0.00 ~ 0.90s  암전 + 차원 균열 · 빛줄기 쇄도                    → "SSS+ 떴다!!"
       0.90 ~ 1.54s  💥 S → S → S → + 글씨가 0.16초 간격으로 촤라락 스탬프
       1.60s         초신성 폭발(플래시) → 글씨가 번쩍 퍼지고 카드 뒷면 등장
       1.65 ~ 2.62s  카드 뒷면이 점점 세게 떨리고 빛나며 긴장 고조      → "제발…"
       2.62s         3D 플립 — 휙 뒤집혀 실제 카드 앞면 공개 (섬광)
       3.12s         카드 정보(등급·이름·스킬) 페이드 인
       4.05s         감상 완료 버튼 */
    var reduce = reducedMotion();
    var T = {
      letters: reduce ? 120 : 900,
      nova: reduce ? 300 : 1600,
      tension: reduce ? 380 : 1660,
      flip: reduce ? 620 : 2620,
      card: reduce ? 820 : 3120,
      ready: reduce ? 1150 : 4050
    };
    if (!reduce) {
      for (var li = 0; li < 4; li++) {
        (function (idx) {
          revealTimers.push(setTimeout(function () {
            if (!cinemaNow) return;
            if (idx === 0) box.classList.add('is-letters');
            if (window.Sound && window.Sound.reveal && window.Sound.reveal.letter) {
              try { window.Sound.reveal.letter(idx); } catch (e) {}
            }
          }, T.letters + idx * 160));
        })(li);
      }
    }
    /* 초신성 → 글씨 확산 → 카드 '뒷면' 등장 (앞면은 아직 안 보임) */
    revealTimers.push(setTimeout(function () {
      if (!cinemaNow) return;
      box.classList.add('is-flash', 'is-nova', 'is-back');
      startSsspFx();                 // 폭발 순간 파티클 재발사
      if (window.Sound && window.Sound.reveal && window.Sound.reveal.flip) {
        try { window.Sound.reveal.flip(); } catch (e) {}   // 뒷면이 툭 나타나는 소리
      }
    }, T.nova));
    /* 뒷면 긴장 — 점점 세게 떨리고 빛나기 */
    revealTimers.push(setTimeout(function () {
      if (!cinemaNow) return;
      box.classList.add('is-tension');
      if (window.Sound && window.Sound.reveal && window.Sound.reveal.suspense) {
        try { window.Sound.reveal.suspense(); } catch (e) {}
      }
    }, T.tension));
    /* 3D 플립 — 앞면 공개 */
    revealTimers.push(setTimeout(function () {
      if (!cinemaNow) return;
      box.classList.remove('is-tension');
      box.classList.add('is-flip');
      if (window.Sound && window.Sound.reveal) {
        try { if (window.Sound.reveal.suspenseStop) window.Sound.reveal.suspenseStop(); } catch (e) {}
        try { if (window.Sound.reveal.card) window.Sound.reveal.card(); } catch (e) {}
      }
    }, T.flip));
    revealTimers.push(setTimeout(function () {
      if (!cinemaNow) return;
      box.classList.add('is-card');
    }, T.card));
    revealTimers.push(setTimeout(function () {
      if (!cinemaNow) return;
      box.classList.add('is-ready');
      var go = $('#scGo');
      if (go) { try { go.focus({ preventScroll: true }); } catch (e) {} }
    }, T.ready));
  }

  /* ── ✨ ★5 풀스크린 시네마틱 (Special Warp · Special Partner 전용) ────────
   *  SSS+ 차원 균열 연출과 완전히 다른 별자리 연출 — 약 3.8초
   *   0.0 ~ 1.1s  암전 → 황금 · 은하수 별빛 궤적이 중앙 성단으로 회전 수렴
   *   1.1 ~ 2.6s  별 다섯 개가 왼→오 별자리 궤적으로 하나씩 점등·확대 +
   *                별자리 빛줄기 연결 + 중앙 초신성 링 응축
   *   2.6 ~ 2.8s  다섯 별이 동시에 황금 · 무지개 프리즘 섬광으로 폭발
   *   2.8 ~ 3.8s  ★★★★★ SPECIAL / PARTNER 배지와 함께 카드 등장
   *  · transform / opacity 중심이라 아이패드에서도 60fps
   *  · SKIP 은 처음부터, 감상 완료는 3.7초부터
   * -------------------------------------------------------------------- */
  function openFiveCinema(r, wrap) {
    var box = $('#fiveCinema');
    if (!box || !r || cinemaNow) return;
    cinemaNow = { r: r, wrap: wrap, kind: 'five' };
    var resultsEl = $('#results');
    if (resultsEl) resultsEl.classList.add('is-cinema');

    var partner = !!(r.card && r.card.__supporter) || r.banner === 'specialpartner' || r.kind === 'partner';

    var cardHost = $('#fcCard');
    if (cardHost) {
      cardHost.innerHTML = '';
      cardHost.appendChild(buildCard(r.card, { showNew: r.isNew, count: (state.owned[r.cardId] || 0) }));
    }

    var nameEl = $('#fcName');
    if (nameEl) {
      nameEl.innerHTML = '';
      nameEl.appendChild(document.createTextNode(r.name || ''));
      if (r.isNew) {
        var nt = document.createElement('span');
        nt.className = 'fc-tag'; nt.textContent = 'NEW';
        nameEl.appendChild(nt);
      }
      if (r.featured) {
        var ft = document.createElement('span');
        ft.className = 'fc-tag'; ft.textContent = '픽업';
        nameEl.appendChild(ft);
      }
    }

    var sk = (r.card && r.card.__supporter) ? null : skillOf(r.card, enhLevel(r.cardId));
    var skillEl = $('#fcSkill');
    if (skillEl) {
      skillEl.innerHTML = (r.card && r.card.__supporter)
        ? (ico('warp') + ' ' + esc(r.card.effect || '파트너 전용 효과'))
        : (sk ? (sk.icon + ' ' + esc(sk.name) + ' · ' + esc(sk.lines[0])) : esc(r.title || ''));
    }

    var kickerEl = $('#fcKicker');
    if (kickerEl) {
      kickerEl.textContent = (partner ? 'SPECIAL PARTNER WARP' : 'SPECIAL WARP') +
        (r.guaranteed ? ' · GUARANTEED' : (r.featured ? ' · PICK-UP' : ''));
    }
    var badgeEl = $('#fcBadge');
    if (badgeEl) {
      badgeEl.innerHTML = '<span class="fc-b5">★★★★★</span><b>' + (partner ? 'PARTNER' : 'SPECIAL') + '</b>' +
        (r.guaranteed ? '<i class="fc-new">확천</i>' : '');
    }

    box.hidden = false;
    box.setAttribute('aria-hidden', 'false');
    box.classList.remove('is-out', 'is-converge', 'is-const', 'is-burst', 'is-card', 'is-ready');
    void box.offsetWidth;
    box.classList.add('is-converge');
    wrap.classList.add('is-locked');
    buildFiveTrails();

    if (window.Sound) {
      if (window.Sound.ambience) window.Sound.ambience.stop(0.45);
      if (window.Sound.reveal && window.Sound.reveal.five) window.Sound.reveal.five({ partner: partner });
    }

    var reduce = reducedMotion();
    revealTimers.push(setTimeout(function () {
      if (!cinemaNow || cinemaNow.kind !== 'five') return;
      box.classList.add('is-const');
    }, reduce ? 120 : 1080));
    revealTimers.push(setTimeout(function () {
      if (!cinemaNow || cinemaNow.kind !== 'five') return;
      box.classList.add('is-burst');
    }, reduce ? 320 : 2600));
    revealTimers.push(setTimeout(function () {
      if (!cinemaNow || cinemaNow.kind !== 'five') return;
      box.classList.add('is-card');
    }, reduce ? 440 : 2820));
    revealTimers.push(setTimeout(function () {
      if (!cinemaNow || cinemaNow.kind !== 'five') return;
      box.classList.add('is-ready');
      var go = $('#fcGo');
      if (go) { try { go.focus({ preventScroll: true }); } catch (e) {} }
    }, reduce ? 760 : 3720));
  }

  /** 별빛 궤적 생성 — 매번 다른 각도/거리로 중앙 성단에 빨려 듭니다 */
  function buildFiveTrails() {
    var host = $('#fcTrails');
    if (!host) return;
    if (reducedMotion()) { host.innerHTML = ''; return; }
    var n = (window.innerWidth && window.innerWidth < 720) ? 20 : 30;
    var html = '';
    for (var i = 0; i < n; i++) {
      var a = (360 / n) * i + (Math.random() * 16 - 8);
      var d = (Math.random() * 0.28).toFixed(2);
      var rr = (34 + Math.random() * 24).toFixed(0);
      html += '<i style="--a:' + a.toFixed(1) + 'deg;--d:' + d + 's;--r:' + rr + 'vmax"></i>';
    }
    host.innerHTML = html;
  }

  /**
   * 시네마틱 닫기.
   *  opts.skipRest : 남은 SSS+ 연출까지 건너뛰고 바로 요약으로
   *  opts.hard     : 애니메이션 없이 즉시 정리 (결과 창 닫기 · 새 뽑기)
   */
  function closeSsspCinema(opts) {
    opts = opts || {};
    if (!cinemaNow) return;
    var c = cinemaNow;
    cinemaNow = null;
    var isFive = (c.kind === 'five');
    if (opts.skipRest) cinemaQueue = [];
    var box = $(isFive ? '#fiveCinema' : '#ssspCinema');
    if (!box) return;

    var finish = function () {
      if (isFive) {
        box.hidden = true;
        box.setAttribute('aria-hidden', 'true');
        box.classList.remove('is-out', 'is-converge', 'is-const', 'is-burst', 'is-card', 'is-ready');
        var tr = $('#fcTrails'); if (tr) tr.innerHTML = '';
        var fcc = $('#fcCard'); if (fcc) fcc.innerHTML = '';
      } else {
        stopSsspFx();
        if (window.Sound && window.Sound.reveal && window.Sound.reveal.suspenseStop) {
          try { window.Sound.reveal.suspenseStop(); } catch (e) {}
        }
        box.hidden = true;
        box.setAttribute('aria-hidden', 'true');
        box.classList.remove('is-out', 'is-crack', 'is-suspense', 'is-letters', 'is-nova', 'is-flash', 'is-back', 'is-tension', 'is-flip', 'is-card', 'is-ready',
          't-pickup', 't-rerun', 't-standard', 't-partner', 't-special');
      }
      var resEl = $('#results');
      if (resEl) resEl.classList.remove('is-cinema');
      c.wrap.classList.remove('is-locked');
      if (opts.hard || !revealState) return;
      markCardOpen(c.wrap, true);
      if (window.Sound && window.Sound.ambience) {
        window.Sound.ambience.start({
          theme: (revealState.results[0] && revealState.results[0].banner === 'standard') ? 'standard' : 'pickup',
          sssPlus: true, fade: 1.5
        });
      }
      if (cinemaQueue.length) { playNextCinema(); return; }
      if (revealState && revealState.summaryAfterCinema) revealAllNow(true);
    };

    if (opts.hard) { finish(); return; }
    if (!isFive) stopSsspFx();
    box.classList.add('is-out');
    box.classList.remove('is-ready');
    if (window.Sound) window.Sound.ui('open');
    revealTimers.push(setTimeout(finish, 380));
  }

  /* ── SSS+ 60fps 파티클 (금빛 스타더스트 · 프리즘 파편 · 유성 궤적) ──── */
  var scFx = { cv: null, ctx: null, raf: 0, parts: [], last: 0, w: 0, h: 0, dpr: 1, t0: 0, sprite: null, gather: 0, sil: null, silStart: 0, paused: false, pausedAt: 0 };

  /* 🛑 시네마틱 캔버스도 탭 숨김·모달 동안 완전히 멈춥니다 */
  function pauseSsspFx() {
    if (!scFx.ctx || scFx.paused) return;
    scFx.paused = true;
    scFx.pausedAt = (window.performance && performance.now) ? performance.now() : Date.now();
    cancelAnimationFrame(scFx.raf); scFx.raf = 0;
  }
  function resumeSsspFx() {
    if (!scFx.ctx || !scFx.paused) return;
    var now = (window.performance && performance.now) ? performance.now() : Date.now();
    if (scFx.pausedAt) scFx.t0 += (now - scFx.pausedAt);   // 멈춘 시간만큼 타임라인도 미룹니다
    scFx.pausedAt = 0; scFx.paused = false; scFx.last = 0;
    if (!scFx.raf) scFx.raf = requestAnimationFrame(scFrame);
  }

  function scGlowSprite() {
    var s = document.createElement('canvas');
    s.width = 64; s.height = 64;
    var c = s.getContext('2d');
    if (!c) return s;
    var g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,252,235,1)');
    g.addColorStop(0.26, 'rgba(255,228,150,.92)');
    g.addColorStop(0.58, 'rgba(255,190,110,.3)');
    g.addColorStop(1, 'rgba(255,170,220,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, 64, 64);
    return s;
  }

  function scSpawnBurst(w, h) {
    var parts = [];
    var cx = w * 0.5, cy = h * 0.47, i;
    var dust = w < 520 ? 150 : 220;
    var shards = w < 520 ? 38 : 56;
    for (i = 0; i < dust; i++) {
      var a = Math.random() * Math.PI * 2;
      var sp = 80 + Math.random() * Math.random() * 860;
      parts.push({
        k: 'dust', x: cx + Math.cos(a) * 10, y: cy + Math.sin(a) * 10,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.84,
        r: 0.9 + Math.random() * 3.1, life: 0.9 + Math.random() * 1.5, t: 0,
        drag: 2.0 + Math.random() * 1.9, hue: Math.random()
      });
    }
    for (i = 0; i < shards; i++) {
      var a2 = Math.random() * Math.PI * 2;
      var sp2 = 240 + Math.random() * 900;
      parts.push({
        k: 'shard', x: cx, y: cy, vx: Math.cos(a2) * sp2, vy: Math.sin(a2) * sp2 * 0.86,
        r: 7 + Math.random() * 26, life: 0.65 + Math.random() * 0.7, t: 0,
        rot: a2, spin: (Math.random() - 0.5) * 9, drag: 1.5, hue: Math.random()
      });
    }
    for (i = 0; i < 5; i++) {
      var dir = i % 2 ? -1 : 1;
      parts.push({
        k: 'meteor', x: dir > 0 ? -w * 0.14 : w * 1.14, y: h * (0.12 + Math.random() * 0.7),
        vx: dir * (w * (0.85 + Math.random() * 0.55)), vy: (Math.random() - 0.5) * h * 0.12,
        r: 1.6, life: 0.8 + Math.random() * 0.45, t: 0, hue: Math.random()
      });
    }
    return parts;
  }

  function scFrame(now) {
    var S = scFx;
    if (!S.ctx) return;
    if (!S.last) S.last = now;
    var dt = Math.min(0.048, Math.max(0.008, (now - S.last) / 1000));
    S.last = now;
    var t = (now - S.t0) / 1000;
    var cinEl = $('#ssspCinema');
    /* 정체 숨긴 실루엣 — 시간이 갈수록 격렬해지는 떨림 (픽뚫 걱정 타임) */
    if (S.sil && cinEl && cinEl.classList.contains('is-suspense') && !cinEl.classList.contains('is-flash')) {
      if (!S.silStart) S.silStart = now;
      var st = (now - S.silStart) / 1000;
      var amp = Math.min(6.5, 0.7 + st * 2.9);
      S.sil.style.transform = 'translate3d(' + ((Math.random() - 0.5) * 2 * amp).toFixed(2) + 'px,' +
        ((Math.random() - 0.5) * 2 * amp).toFixed(2) + 'px,0) rotate(' +
        ((Math.random() - 0.5) * 2 * amp * 0.32).toFixed(2) + 'deg) scale(' + (1 + Math.min(0.05, st * 0.024)).toFixed(3) + ')';
    }
    var ctx = S.ctx;
    ctx.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
    ctx.clearRect(0, 0, S.w, S.h);
    ctx.globalCompositeOperation = 'lighter';

    var glow = Math.min(1, t / 0.55);
    var rad = Math.min(S.w, S.h) * (0.22 + Math.min(1, t / 1.35) * 0.52);
    var g = ctx.createRadialGradient(S.w / 2, S.h * 0.47, 0, S.w / 2, S.h * 0.47, rad);
    g.addColorStop(0, 'rgba(255,238,180,' + (0.15 * glow).toFixed(3) + ')');
    g.addColorStop(0.5, 'rgba(255,190,120,' + (0.07 * glow).toFixed(3) + ')');
    g.addColorStop(1, 'rgba(255,160,210,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, S.w, S.h);

    /* 카드가 등장한 뒤로는 아래에서 피어오르는 잔불 */
    if (t > 1.1) {
      S.gather += dt;
      var guard = 0;
      while (S.gather > 0.04 && guard < 6) {
        S.gather -= 0.04; guard += 1;
        S.parts.push({
          k: 'ember', x: Math.random() * S.w, y: S.h + 8,
          vx: (Math.random() - 0.5) * 20, vy: -16 - Math.random() * 44,
          r: 0.7 + Math.random() * 2, life: 2.4 + Math.random() * 2.6, t: 0,
          hue: Math.random(), sway: Math.random() * Math.PI * 2
        });
      }
    }

    var alive = [];
    for (var i = 0; i < S.parts.length; i++) {
      var p = S.parts[i];
      p.t += dt;
      if (p.t >= p.life) continue;
      var k = p.t / p.life;
      var fade = 1 - k;
      var drag = p.drag ? Math.exp(-p.drag * dt) : 1;
      p.vx *= drag; p.vy *= drag;
      if (p.k === 'ember') {
        p.x += p.vx * dt + Math.sin(p.t * 1.7 + p.sway) * 13 * dt;
        p.y += p.vy * dt;
      } else {
        p.x += p.vx * dt; p.y += p.vy * dt;
      }

      if (p.k === 'dust') {
        var sc = p.r * (0.6 + fade * 0.85);
        ctx.globalAlpha = Math.min(1, fade * 1.5) * 0.95;
        ctx.drawImage(S.sprite, p.x - sc * 3.2, p.y - sc * 3.2, sc * 6.4, sc * 6.4);
      } else if (p.k === 'ember') {
        ctx.globalAlpha = Math.min(1, Math.sin(Math.min(1, k) * Math.PI)) * 0.72;
        ctx.drawImage(S.sprite, p.x - p.r * 3, p.y - p.r * 3, p.r * 6, p.r * 6);
      } else if (p.k === 'shard') {
        ctx.globalAlpha = Math.min(1, fade * 1.7);
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot + p.spin * p.t);
        var sg = ctx.createLinearGradient(-p.r, 0, p.r, 0);
        sg.addColorStop(0, 'rgba(255,170,220,0)');
        sg.addColorStop(0.5, p.hue > 0.5 ? 'rgba(255,246,214,.95)' : 'rgba(190,230,255,.9)');
        sg.addColorStop(1, 'rgba(255,214,140,0)');
        ctx.fillStyle = sg;
        ctx.fillRect(-p.r, -0.9, p.r * 2, 1.8);
        ctx.restore();
      } else if (p.k === 'meteor') {
        var tail = 110 + 200 * Math.min(1, k * 3);
        var dirx = p.vx >= 0 ? 1 : -1;
        var slope = p.vy / Math.max(1, Math.abs(p.vx));
        ctx.globalAlpha = Math.min(1, fade * 1.4);
        var mg = ctx.createLinearGradient(p.x, p.y, p.x - dirx * tail, p.y - slope * tail);
        mg.addColorStop(0, 'rgba(255,250,232,.95)');
        mg.addColorStop(0.35, 'rgba(255,214,140,.6)');
        mg.addColorStop(1, 'rgba(255,170,220,0)');
        ctx.strokeStyle = mg;
        ctx.lineWidth = 2.1;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - dirx * tail, p.y - slope * tail);
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.drawImage(S.sprite, p.x - 7, p.y - 7, 14, 14);
      }
      alive.push(p);
    }
    S.parts = alive;
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    S.raf = requestAnimationFrame(scFrame);
  }

  function startSsspFx() {
    var cv = $('#ssspCanvas');
    if (!cv || !cv.getContext) return;
    stopSsspFx();
    var dpr = window.NebulaPerf ? window.NebulaPerf.dpr() : Math.min(window.devicePixelRatio || 1, 1.5);
    var w = cv.clientWidth || window.innerWidth || 360;
    var h = cv.clientHeight || window.innerHeight || 640;
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
    var ctx = cv.getContext('2d');
    if (!ctx) return;
    scFx.cv = cv; scFx.ctx = ctx; scFx.w = w; scFx.h = h; scFx.dpr = dpr;
    scFx.sil = $('#ssspCinema .sc-sil-card');
    scFx.silStart = 0;
    if (scFx.sil) scFx.sil.style.transform = '';
    scFx.sprite = scFx.sprite || scGlowSprite();
    scFx.parts = reducedMotion() ? [] : scSpawnBurst(w, h);
    scFx.gather = 0; scFx.last = 0; scFx.t0 = (window.performance && performance.now) ? performance.now() : Date.now();
    if (!scFx.parts.length) { ctx.clearRect(0, 0, cv.width, cv.height); return; }
    cancelAnimationFrame(scFx.raf);
    scFx.raf = requestAnimationFrame(scFrame);
  }

  if (window.NebulaPerf) {
    window.NebulaPerf.register({
      name: 'sssp-canvas',
      active: function () { return !!scFx.ctx; },
      pausedState: function () { return !!scFx.paused; },
      pause: pauseSsspFx, resume: resumeSsspFx
    });
  }

  function stopSsspFx() {
    cancelAnimationFrame(scFx.raf);
    scFx.raf = 0;
    scFx.paused = false; scFx.pausedAt = 0;
    if (scFx.ctx && scFx.cv) {
      try {
        scFx.ctx.setTransform(1, 0, 0, 1, 0, 0);
        scFx.ctx.clearRect(0, 0, scFx.cv.width, scFx.cv.height);
      } catch (e) {}
    }
    scFx.parts = [];
    scFx.ctx = null;
    if (scFx.sil) { scFx.sil.style.transform = ''; scFx.sil = null; }
    scFx.silStart = 0;
  }

  function closeResults() {
    if (cinemaNow) closeSsspCinema({ hard: true });
    /* 혹시 남아 있을 수 있는 두 시네마틱 오버레이 정리 (★5 · SSS+) */
    ['#ssspCinema', '#fiveCinema'].forEach(function (sel) {
      var el = $(sel);
      if (el && !el.hidden) {
        el.hidden = true;
        el.setAttribute('aria-hidden', 'true');
        el.classList.remove('is-out', 'is-crack', 'is-suspense', 'is-letters', 'is-nova', 'is-flash', 'is-converge', 'is-const', 'is-burst', 'is-card', 'is-ready',
          't-pickup', 't-rerun', 't-standard', 't-partner', 't-special');
      }
    });
    cinemaQueue = [];
    if (window.Sound) {
      window.Sound.summon.stop(0.5);
      if (window.Sound.ambience) window.Sound.ambience.stop(1.0);
      window.Sound.ui('close');
    }
    clearRevealTimers();
    hideSolo();
    revealState = null;
    lastResults = null;
    var box = $('#results');
    box.hidden = true;
    box.setAttribute('aria-hidden', 'true');
    box.classList.remove('is-summary', 'is-cinema');
    document.body.style.overflow = '';
    renderStatus();
    saveState();
    bgmDuck.pull = false; syncMainBgm();   // 결과 창 닫힘 → 메인 BGM 복귀
  }

  /* ── 뽑기 실행 ───────────────────────────────────────────────────────── */
  var pulling = false;
  var lastEmberGain = 0;      // ✨ 이번 뽑기에서 얻은 별빛 잔광 (결과 창 표시용)
  var lastStarGain = 0;       // 🌟 이번 뽑기에서 얻은 찬란한 별빛 (S급 이상에서만)

  /* ── 💬 게임 내 커스텀 확인 · 알림 · 입력 팝업 ─────────────────────────
   *  브라우저 기본 확인창(confirm/alert/prompt)은 포커스를 빼앗아 iOS Safari · PWA 에서
   *  BGM 과 효과음이 끊깁니다. 모든 확인창은 페이지 안(DOM)에서만 뜨는 이 팝업을 씁니다.
   *   · appConfirm(text | opts) → Promise<boolean>
   *   · appAlert(text | opts)   → Promise<확인>
   *   · appPrompt(text | opts)  → Promise<string | null>
   *   · BGM 덕킹/정지 없음 · ESC/배경 클릭 = 취소 · Enter = 확인
   * ==================================================================== */
  var _appDlg = null;
  function appDlgOpen() { return !!_appDlg; }
  function appDialog(opts) {
    opts = opts || {};
    return new Promise(function (resolve) {
      if (_appDlg) {
        var prevD = _appDlg;
        prevD.close(prevD.mode === 'prompt' ? null : (prevD.mode === 'confirm' ? false : undefined));
      }
      var mode = opts.mode || 'confirm';
      var bodyHtml;
      if (opts.html) bodyHtml = opts.html;
      else {
        var msg = String(opts.message == null ? '' : opts.message);
        bodyHtml = '<p class="adlg-msg">' + esc(msg).replace(/\n/g, '<br>') + '</p>';
      }
      var wrap = document.createElement('div');
      wrap.className = 'adlg-root' + (opts.tone ? ' tone-' + opts.tone : '');
      wrap.id = 'appDialog';
      wrap.setAttribute('role', 'dialog');
      wrap.setAttribute('aria-modal', 'true');
      wrap.innerHTML =
        '<div class="adlg-scrim"></div>' +
        '<div class="adlg-card" role="document">' +
          '<div class="adlg-head">' +
            '<span class="adlg-ic" aria-hidden="true">' + (opts.icon || ico(mode === 'confirm' ? 'warn' : 'bulb')) + '</span>' +
            '<h3 class="adlg-title">' + esc(opts.title || (mode === 'alert' ? '알림' : '확인')) + '</h3>' +
          '</div>' +
          '<div class="adlg-body">' + bodyHtml + '</div>' +
          (mode === 'prompt' ? '<div class="adlg-field"><input type="text" class="adlg-input" readonly value="' + esc(opts.value || '') + '" aria-label="' + esc(opts.title || '입력') + '" /></div>' : '') +
          '<div class="adlg-actions">' +
            (mode !== 'alert' ? '<button class="ghost-btn adlg-cancel" type="button">' + esc(opts.cancelLabel || '취소') + '</button>' : '') +
            '<button class="solid-btn adlg-ok" type="button">' + esc(opts.confirmLabel || '확인') + '</button>' +
          '</div>' +
        '</div>';
      document.body.appendChild(wrap);

      var prevFocus = document.activeElement;
      var input = wrap.querySelector('.adlg-input');
      var okBtn = wrap.querySelector('.adlg-ok');
      var cancelBtn = wrap.querySelector('.adlg-cancel');
      var closed = false;
      function cancelValue() { return mode === 'prompt' ? null : (mode === 'confirm' ? false : undefined); }
      function finish(val) {
        if (closed) return;
        closed = true;
        document.removeEventListener('keydown', onKey, true);
        if (wrap.parentNode) wrap.parentNode.removeChild(wrap);
        if (_appDlg && _appDlg.node === wrap) _appDlg = null;
        try { if (prevFocus && prevFocus.focus) prevFocus.focus({ preventScroll: true }); } catch (e) {}
        resolve(val);
      }
      function onKey(ev) {
        if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); finish(cancelValue()); return; }
        if (ev.key === 'Enter') {
          var t = ev.target;
          if (t && t.tagName === 'TEXTAREA') return;
          ev.preventDefault(); ev.stopPropagation();
          if (okBtn) okBtn.click();
          return;
        }
        ev.stopPropagation();
      }
      document.addEventListener('keydown', onKey, true);
      wrap.querySelector('.adlg-scrim').addEventListener('click', function () { finish(cancelValue()); });
      if (cancelBtn) cancelBtn.addEventListener('click', function () { finish(cancelValue()); });
      if (okBtn) okBtn.addEventListener('click', function () { finish(mode === 'prompt' ? (input ? input.value : '') : true); });
      if (input) { try { input.focus({ preventScroll: true }); input.select(); } catch (e) {} }
      else { try { (okBtn || cancelBtn).focus({ preventScroll: true }); } catch (e) {} }
      _appDlg = { node: wrap, mode: mode, close: finish };
      if (window.Sound && window.Sound.ui) { try { window.Sound.ui('open'); } catch (e) {} }
    });
  }
  function appConfirm(opts) {
    if (typeof opts === 'string') opts = { message: opts };
    opts = opts || {};
    opts.mode = 'confirm';
    if (!opts.title) opts.title = '확인';
    if (!opts.confirmLabel) opts.confirmLabel = '확인';
    if (!opts.cancelLabel) opts.cancelLabel = '취소';
    return appDialog(opts);
  }
  function appAlert(opts) {
    if (typeof opts === 'string') opts = { message: opts };
    opts = opts || {};
    opts.mode = 'alert';
    if (!opts.title) opts.title = '알림';
    if (!opts.confirmLabel) opts.confirmLabel = '확인';
    return appDialog(opts);
  }
  function appPrompt(opts) {
    if (typeof opts === 'string') opts = { message: opts };
    opts = opts || {};
    opts.mode = 'prompt';
    if (!opts.title) opts.title = '입력';
    if (!opts.confirmLabel) opts.confirmLabel = '확인';
    if (!opts.cancelLabel) opts.cancelLabel = '취소';
    return appDialog(opts);
  }
  window.GachaDialog = {
    ask: appConfirm, notice: appAlert, input: appPrompt, dialog: appDialog,
    isOpen: appDlgOpen, close: function () { if (_appDlg) _appDlg.close(undefined); }
  };

  /** 🎫 티켓 부족 → 은하옥 자동 교환 후 뽑기 확인 (게임 내 팝업 — 브라우저 창 없이 BGM 유지) */
  function appExchangeConfirm(o) {
    var afterGems = Math.max(0, (Number(o.gems) || 0) - (Number(o.gemNeed) || 0));
    var html =
      '<div class="adlg-kv-list">' +
        '<div class="adlg-kv"><span>보유 ' + esc(o.ticketName) + '</span><b>' + fmt(o.bal) + '장</b></div>' +
        '<div class="adlg-kv"><span>' + fmt(o.count) + '회 뽑기 필요</span><b>' + fmt(o.cost) + '장</b></div>' +
        '<div class="adlg-kv hi"><span>부족한 ' + esc(o.ticketName) + '</span><b>' + fmt(o.shortfall) + '장</b></div>' +
        '<div class="adlg-kv em"><span>필요한 은하옥</span><b><i class="jade" aria-hidden="true"></i> ' + fmt(o.gemNeed) + '개</b></div>' +
        '<div class="adlg-kv"><span>보유 은하옥</span><b><i class="jade" aria-hidden="true"></i> ' + fmt(o.gems) + ' → ' + fmt(afterGems) + '</b></div>' +
      '</div>' +
      (o.discountNote ? '<p class="adlg-note">' + esc(o.discountNote) + '</p>' : '') +
      '<p class="adlg-info-line">' + ico('ticket') + ' 부족한 <b>' + esc(o.ticketName) + ' ' + fmt(o.shortfall) + '장</b>을 <b>은하옥 ' + fmt(o.gemNeed) + '개</b>로 교환한 뒤 바로 <b>' + fmt(o.count) + '회 뽑기</b>를 시작해요.</p>' +
      '<p class="adlg-info-line dim">' + ico('bulb') + '티켓이 남아 있으면 부족한 만큼만 교환해요. 취소하면 교환되지 않아요.</p>';
    return appDialog({
      mode: 'confirm', icon: ico('ticket'), tone: 'exchange',
      title: o.ticketName + '이(가) 부족해요',
      html: html,
      cancelLabel: '취소', confirmLabel: '교환 후 뽑기'
    });
  }

  async function doPull(n) {
    if (pulling) return;
    var banner = curBanner;
    /* 🛡️ 파트너 배너면 파트너 뽑기로 (픽업 티켓이 섞여 나가지 않게) */
    if (isPartnerBanner(banner)) { doSupporterPull(n); return; }
    if (banner === 'standard' && !stdOpen()) {
      toast(STD_LOCK_MSG, 'warn');
      return;
    }
    if (banner === 'rerun' && !rerunOpen()) {
      toast(RERUN_LOCK_MSG, 'warn');
      return;
    }
    // 📦 보유 카드 200장 상한 — 200장 이상이면 1회/10회 모두, 넘길 경우도 차단 (👑 관리자는 면제)
    var ownerBypass = isOwner();
    var totalOwned = ownedTotal();
    if (!ownerBypass && (totalOwned >= CARD_CAP || totalOwned + n > CARD_CAP)) {
      showCardCapModal();
      return;
    }
    var cost = pullCostFor(n, banner);
    var bal = ticketBalanceFor(banner);
    var isStd = banner === 'standard';
    var ticketName = isStd ? '상시 티켓' : (banner === 'rerun' ? '픽업 티켓(복각)' : '픽업 티켓');
    if (bal < cost) {
      var shortfall = cost - bal;
      var gemNeed = shortfall * CFG.gemPerTicket;
      if (state.gems >= gemNeed) {
        var ok = await appExchangeConfirm({
          ticketName: ticketName, count: n, bal: bal, cost: cost,
          shortfall: shortfall, gemNeed: gemNeed, gems: state.gems,
          discountNote: (isStd && n >= 10 && !state.stdGotFirstSssPlus) ? '상시 초보 할인 — 10연차에 7장만 필요해요' : ''
        });
        if (!ok) return;
        var ex = E.exchange(state, shortfall, isStd ? 'standard' : 'pickup');
        if (ex.error) { toast('은하옥이 부족합니다.', 'warn'); return; }
        saveState();
        renderStatus();
        toast('은하옥 ' + fmt(gemNeed) + ' → ' + ticketName + ' ' + shortfall + '장 교환 후 뽑기를 시작합니다!', 'gold');
      } else {
        toast(ticketName + '이(가) 부족해요. ' + shortfall + '장 부족 (은하옥 ' + fmt(gemNeed) + ' 필요) · ' + (isOwner() ? '[무료 충전]' : '[🎟️ 충전 코드 입력]') + '으로 재화를 모아 보세요.', 'warn');
        return;
      }
    }
    pulling = true;
    var res = E.pullMany(state, n, undefined, banner, { ignoreCap: ownerBypass });
    if (res.error === 'STD_LOCKED') {
      pulling = false;
      toast(STD_LOCK_MSG, 'warn');
      renderBanner(); renderStatus();
      return;
    }
    if (res.error === 'RERUN_LOCKED') {
      pulling = false;
      toast(RERUN_LOCK_MSG, 'warn');
      renderBanner(); renderStatus();
      return;
    }
    if (res.error === 'CARD_CAP') {
      pulling = false;
      showCardCapModal();
      return;
    }
    if (res.error || !res.results.length) {
      pulling = false;
      toast('뽑기를 진행할 수 없습니다.', 'warn');
      return;
    }
    var results = res.results;
    var best = results.reduce(function (a, b) { return rank(b.grade) > rank(a.grade) ? b : a; }, results[0]);

    // 첫 뽑기 완료 → 튜토리얼 완료 처리
    if (tutActive || !state.tutorialDone) {
      state.tutorialDone = true;
      var ov = $('#tutOverlay'); if (ov) ov.hidden = true;
      var bub = $('#tutBubble'); if (bub) bub.hidden = true;
      document.body.classList.remove('tut-on');
      tutActive = false;
    }

    /* 🔥 비틱 기록 — 10연차 다중 SSS+ / 15뽑 이내 SSS+ (뽑기 기록에도 표시) */
    if (isBityk(results)) {
      var bitykIdx = results.filter(function (r) { return r.grade === 'SSS+'; }).map(function (r) { return r.index; });
      state.history.forEach(function (h) { if (bitykIdx.indexOf(h.i) >= 0) h.bk = 1; });
      state.sssPlus.forEach(function (e) { if (bitykIdx.indexOf(e.index) >= 0) e.bk = 1; });
    }

    /* ✨ 별빛 잔광 — 뽑기 1회마다 등급별로 적립 (10연차 약 100~150개) */
    var emberGain = 0, starGain = 0;
    results.forEach(function (r) {
      emberGain += (EMBER_PER_GRADE[r.grade] || 10);
      starGain += (STAR_PER_GRADE[r.grade] || 0);
    });
    state.embers = (state.embers || 0) + emberGain;
    lastEmberGain = emberGain;
    if (starGain) state.starlight = (state.starlight || 0) + starGain;   // 🌟 S급 이상만
    lastStarGain = starGain;

    saveState();
    schedulePublishProfile(1200);     // 🏆 리더보드 최고 카드/전투력 요약 갱신
    renderStatus();
    logPullActivity(results, n, banner);
    bpBump('pull', n);      // 🎖️ 배틀패스 — 일일 '뽑기 5회'
    bpBump('pull10', n);    // 🎖️ 배틀패스 — 일일 '카드 10회 뽑기'
    bpBump('wpull', n);     // 🎖️ 배틀패스 — 주간 '뽑기 30회'

    if (window.Sound && window.Sound.ambience) window.Sound.ambience.stop(0.45);
    bgmDuck.pull = true; syncMainBgm();   // 소환 연출 동안 메인 BGM 덕킹
    Summon.start({ count: n, sssPlus: results.some(function (r) { return r.grade === 'SSS+'; }), theme: banner === 'standard' ? 'standard' : 'pickup' }).then(function (skipped) {
      /* ⏭️ SKIP 으로 닫혔으면 : SSS+ 없음 → 전부 앞면 요약 / SSS+ 있음 → 전용 연출 후 요약 */
      showResults(results, { skip: !!skipped });
      pulling = false;
    });
  }

  /* ── 뽑기 결과 자랑하기 → /gacha/brags ───────────────────────────────── */
  /* 🏆 SSS+ 자동 자랑 — 버튼을 누르지 않아도 자랑 피드에 자동 등록 */
  var autoBragKeys = {};   // 같은 뽑기에서 중복 등록 방지
  function autoBragSssPlus(list, opts) {
    if (!auth.user || !list || !list.length) return;
    try { if (isTestUserId(auth.user.id)) return; } catch (e) {}
    var tops = list.filter(function (r) { return r && r.grade === 'SSS+'; });
    if (!tops.length) return;
    var rep = E.representativeCard(state);
    tops.slice(0, 2).forEach(function (r) {
      var isSupR = (opts && opts.kind === 'supporter') || r.kind === 'supporter';
      var key = (isSupR ? 'sup:' : 'card:') + (r.supporterId || r.cardId) + ':' + Math.floor(Date.now() / 60000);
      if (autoBragKeys[key]) return;
      autoBragKeys[key] = 1;
      var rec = {
        uid: auth.user.id,
        nick: auth.user.nick,
        cardId: r.supporterId || r.cardId,
        cardName: (r.supporter && r.supporter.name) || (r.card && r.card.name) || '',
        grade: 'SSS+',
        featured: !!r.featured,
        fresh: !!r.isNew,
        bestCardId: rep ? rep.id : null,
        bestGrade: rep ? rep.grade : null,
        auto: true,
        kind: isSupR ? 'supporter' : ((opts && opts.kind) || 'card'),
        t: Date.now()
      };
      FB.addBrag(rec).then(function () {
        brags = null;
        logActivity('brag', '🏆 SSS+ ' + rec.cardName + ' 자동 자랑 등록',
          { card: rec.cardName, grade: 'SSS+', auto: true });
      }, function (err) { console.warn('자동 자랑 실패', err); });
    });
    /* 이미 자동 등록했으니 수동 버튼은 완료 상태로 */
    bragDone = true;
    var b = $('#btnBrag');
    if (b) { b.disabled = true; b.textContent = '자랑 완료 ✓ (SSS+ 자동 등록)'; }
  }

  function doBrag() {
    if (!auth.user) { toast('로그인 후 자랑할 수 있어요.', 'warn'); return; }
    if (!lastResults || !lastResults.length || bragDone) return;
    var best = lastResults.reduce(function (a, b) { return rank(b.grade) > rank(a.grade) ? b : a; }, lastResults[0]);
    /* 🏆 자랑 피드는 SSS+ 만 — 그 아래 등급은 올리지 않습니다 */
    if (rank(String(best.grade || '')) < rank(BRAG_MIN_GRADE)) {
      var bb = $('#btnBrag');
      if (bb) { bb.disabled = true; bb.textContent = 'SSS+ 만 자랑할 수 있어요'; }
      toast('자랑 피드는 SSS+ 카드만 올릴 수 있어요!', 'warn');
      return;
    }
    var rep = E.representativeCard(state);
    var btn = $('#btnBrag');
    btn.disabled = true;
    var rec = {
      uid: auth.user.id,
      nick: auth.user.nick,
      cardId: best.cardId,
      cardName: best.card.name,
      grade: best.grade,
      featured: !!best.featured,
      fresh: !!best.isNew,
      bestCardId: rep ? rep.id : null,
      bestGrade: rep ? rep.grade : null,
      t: Date.now()
    };
    FB.addBrag(rec).then(function () {
      logActivity('brag', '🏆 ' + best.grade + ' ' + best.card.name + ' 자랑 피드에 게시',
        { card: best.card.name, grade: best.grade, featured: !!best.featured });
      bragDone = true;
      btn.textContent = '자랑 완료 ✓';
      brags = null;                 // 피드 캐시 무효화
      toast('🏆 친구 자랑 피드에 자랑을 올렸어요!', 'gold');
    }, function (err) {
      console.warn('자랑 올리기 실패', err);
      btn.disabled = false;
      toast('자랑을 올리지 못했어요. 잠시 후 다시 시도해 주세요.', 'warn');
    });
  }

  /* ── 모달 ────────────────────────────────────────────────────────────── */
  var modalRoot = $('#modalRoot');
  var modalBody = $('#modalBody');
  var modalTitle = $('#modalTitle');
  var modalBack = $('#modalBack');
  var currentModal = null;

  function openModal(id, title, render, opts) {
    if (window.Sound) window.Sound.ui('open');
    currentModal = { id: id, render: render };
    niText(modalTitle, title);
    /* 🃏 카드 육성 — 헤더 왼쪽(제목 옆)에 항상 보이는 [← 목록으로] (✕ 는 완전 닫기) */
    if (modalBack) {
      modalBack.hidden = !(id === 'carddetail');
      if (id === 'carddetail') modalBack.textContent = cardDetailFrom === 'roster' ? '← 목록으로' : '← 도감으로';
    }
    var mEl = modalRoot.querySelector('.modal');
    var full = !!(opts && opts.full);
    modalRoot.classList.toggle('is-full', full);
    if (mEl) {
      mEl.classList.toggle('modal-full', full);
      mEl.classList.toggle('is-roster', full && id === 'roster');
      mEl.classList.toggle('is-carddetail', full && id === 'carddetail');
      mEl.classList.toggle('is-profile', id === 'profile' || id === 'profileEdit' || id === 'titleset');
    }
    modalRoot.hidden = false;
    try { modalBody.scrollTop = 0; } catch (e) {}
    document.body.style.overflow = 'hidden';
    document.body.classList.add('modal-open');   // ⚡ 모달 뒤 배경 애니메이션/캔버스 정지
    if (window.NebulaPerf) window.NebulaPerf.sync();   // 📱 캔버스 루프 즉시 정지
    try {
      render(modalBody);
    } catch (err) {
      console.error('[modal] render failed', id, err);
      if (window.__errors) window.__errors.push('modal:' + id + ' ' + (err && err.message));
      modalBody.innerHTML = '<p class="empty-note">화면을 여는 중 문제가 생겼어요 — 새로고침 후 다시 시도해 주세요.</p>';
    }
    bindSupporterSlots(modalBody);
    bgmDuck.modal = true; syncMainBgm();   // 모달 동안 메인 BGM 덕킹
  }
  function refreshModal() {
    if (currentModal) { currentModal.render(modalBody); bindSupporterSlots(modalBody); }
  }
  function closeModal() {
    if (window.Sound) window.Sound.ui('close');
    if (bpTick) { clearInterval(bpTick); bpTick = null; }   // 🎖️ 배틀패스 남은 시간 타이머 정리
    if (actState && actState.timer) { clearInterval(actState.timer); actState.timer = null; }
    if (typeof Battle !== 'undefined' && Battle && Battle.isActive()) Battle.teardown();
    if (window.GachaAdventure && GachaAdventure.isActive()) GachaAdventure.teardown();
    if (window.GachaTeamBattle && GachaTeamBattle.isActive()) GachaTeamBattle.teardown();
    if (window.GachaPvp && GachaPvp.isMounted()) GachaPvp.teardown();
    var adminModalEl = modalRoot.querySelector('.modal.is-admin');
    if (adminModalEl) adminModalEl.classList.remove('is-admin');
    var mEl2 = modalRoot.querySelector('.modal');
    if (mEl2) mEl2.classList.remove('modal-full', 'is-roster', 'is-carddetail', 'is-profile');
    modalRoot.classList.remove('is-full');
    modalRoot.hidden = true;
    modalBody.innerHTML = '';
    if (modalBack) modalBack.hidden = true;
    currentModal = null;
    document.body.style.overflow = '';
    document.body.classList.remove('modal-open');
    if (window.NebulaPerf) window.NebulaPerf.sync();   // 📱 멈춰 둔 캔버스 루프 재개
    renderBannerTimer();
    bgmDuck.modal = false; syncMainBgm();   // 메인으로 복귀 → BGM 복귀
  };

  modalRoot.addEventListener('click', function (ev) {
    if (ev.target.closest('[data-close]')) closeModal();
  });
  /* 카드 육성 헤더의 [← 목록으로] — 직전 목록(보유 카드 · 육성 / 도감)으로 복귀 (✕ 와 분리) */
  if (modalBack) modalBack.addEventListener('click', function (ev) {
    ev.preventDefault();
    ev.stopPropagation();
    if (!currentModal || currentModal.id !== 'carddetail') return;
    if (window.Sound) window.Sound.ui('tab');
    cd2GoBack();
  });

  /* ── ⚙️ 설정 — 사운드 세부 볼륨 (js/sound.js 믹서) ───────────────────── */
  var MIX_META = [
    { k: 'master', ico: 'sound-on',   name: '전체 마스터 볼륨', sub: '모든 소리를 한 번에' },
    { k: 'bgm',    ico: 'music',      name: '배경음악',        sub: '타이틀 · 홈 · 도약 · 스페셜 비트' },
    { k: 'gacha',  ico: 'brightstar', name: '뽑기 · 공개 연출음', sub: '소환 팡파르 · SSS+ 촤라락 · 카드 뒤집기' },
    { k: 'battle', ico: 'sword',      name: '전투 · 미니게임 효과음', sub: '타격 · 필살기 · 승패 · 카드 게임' },
    { k: 'ui',     ico: 'tap',        name: 'UI 클릭음',       sub: '버튼 · 탭 · 알림' }
  ];
  function mixOf() {
    if (window.Sound && window.Sound.mix) { try { return window.Sound.mix(); } catch (e) {} }
    var o = {};
    MIX_META.forEach(function (m) { o[m.k] = { on: true, v: 1 }; });
    return o;
  }
  function renderSettings(body) {
    var mix = mixOf();
    var rows = MIX_META.map(function (m) {
      var st = mix[m.k] || { on: true, v: 1 };
      var pct = Math.round(st.v * 100);
      return '<div class="mix-row' + (st.on ? '' : ' is-off') + '" data-mix-row="' + m.k + '">' +
        '<span class="mix-ic" aria-hidden="true">' + ico(st.on ? m.ico : 'sound-off') + '</span>' +
        '<span class="mix-tx"><b>' + m.name + '</b><small>' + m.sub + '</small></span>' +
        '<button class="mix-sw' + (st.on ? ' is-on' : '') + '" type="button" data-mix-sw="' + m.k + '" aria-pressed="' + (st.on ? 'true' : 'false') + '" title="' + m.name + ' 켜기/끄기">' + (st.on ? 'ON' : 'OFF') + '</button>' +
        '<input class="mix-range" type="range" min="0" max="100" step="1" value="' + pct + '" data-mix-range="' + m.k + '" aria-label="' + m.name + ' 볼륨" title="' + m.name + ' 볼륨 ' + pct + '%">' +
        '<b class="mix-val" data-mix-val="' + m.k + '">' + pct + '%</b>' +
        '</div>';
    }).join('');
    body.innerHTML =
      '<div class="mixer-panel">' +
        '<p class="sub-h">' + ico('sound-on') + ' 사운드 세부 조절</p>' +
        '<p class="settings-note">종류별로 켜고 끄거나 볼륨을 따로 맞출 수 있어요 — 설정은 이 기기에 저장됩니다.</p>' +
        '<div class="mix-rows">' + rows + '</div>' +
        '<div class="mix-acts">' +
          '<button class="solid-btn sm" id="mixTest" type="button">' + ico('sound-on') + ' 🔈 소리 테스트</button>' +
          '<button class="ghost-btn sm" id="mixReset" type="button">' + ico('refresh') + ' 기본값 복원</button>' +
        '</div>' +
        '<p class="settings-note dim">' + ico('headphones') + ' 아이폰(iOS)에서는 <b>듣고 계신 배경 음악과 함께 재생되며, 무음 모드 해제 시 소리가 나옵니다.</b> 자기 노래를 들으면서 게임하려면 <b>배경음악만 OFF</b>로 두세요. 소리가 안 나면 <b>소리 테스트</b>를 한 번 눌러 주세요.</p>' +
      '</div>';

    body.querySelectorAll('[data-mix-range]').forEach(function (el) {
      el.addEventListener('input', function () {
        var k = el.getAttribute('data-mix-range');
        var v = Number(el.value);
        if (window.Sound && window.Sound.setMix) window.Sound.setMix(k, { v: v }, { percent: true, silent: true });
        var val = body.querySelector('[data-mix-val="' + k + '"]');
        if (val) val.textContent = v + '%';
        el.title = (MIX_META.filter(function (m) { return m.k === k; })[0] || {}).name + ' 볼륨 ' + v + '%';
      });
      el.addEventListener('change', function () {
        /* 슬라이더를 놓을 때 한 번만 들려 주기 (미리듣기) */
        try { window.Sound.ui('tab'); } catch (e) {}
      });
    });
    body.querySelectorAll('[data-mix-sw]').forEach(function (el) {
      el.addEventListener('click', function () {
        var k = el.getAttribute('data-mix-sw');
        var cur = mixOf()[k] || { on: true, v: 1 };
        var on = !cur.on;
        if (window.Sound && window.Sound.setMix) window.Sound.setMix(k, { on: on }, { silent: true });
        var row = body.querySelector('[data-mix-row="' + k + '"]');
        if (row) row.classList.toggle('is-off', !on);
        el.classList.toggle('is-on', on);
        el.textContent = on ? 'ON' : 'OFF';
        el.setAttribute('aria-pressed', on ? 'true' : 'false');
        var ic = row && row.querySelector('.mix-ic');
        var meta = MIX_META.filter(function (m) { return m.k === k; })[0];
        if (ic && meta) ic.innerHTML = ico(on ? meta.ico : 'sound-off');
        if (on) { try { window.Sound.setMix(k, { v: Math.max(0.05, cur.v) }, { silent: true }); var r = body.querySelector('[data-mix-range="' + k + '"]'); if (r && Number(r.value) === 0) { r.value = 5; var vb = body.querySelector('[data-mix-val="' + k + '"]'); if (vb) vb.textContent = '5%'; } } catch (e) {} }
        try { window.Sound.ui(on ? 'on' : 'off'); } catch (e) {}
      });
    });
    var testBtn = body.querySelector('#mixTest');
    if (testBtn) testBtn.addEventListener('click', function () {
      if (window.Sound && window.Sound.testSound) window.Sound.testSound();
      else if (window.Sound) window.Sound.ui('on');
      toast('🔈 확인 차임을 재생했어요 — 안 들리면 전체 마스터 볼륨을 확인해 주세요.', 'gold');
    });
    var resetBtn = body.querySelector('#mixReset');
    if (resetBtn) resetBtn.addEventListener('click', function () {
      if (window.Sound && window.Sound.resetMix) window.Sound.resetMix({ silent: true });
      refreshModal();
      toast('사운드 설정을 기본값으로 되돌렸어요.', 'gold');
    });
  }
  function openSettings() {
    openModal('settings', ico('sound-on') + ' 설정', renderSettings);
  }

  /* 확률표 */
  function renderRates(body) {
    var rows = E.rateTable().map(function (r) {
      var meta = r.meta;
      var cardCount = (E.BY_GRADE[r.grade] || []).length;
      var desc = r.desc + (cardCount ? '' : (r.rate > 0 ? ' · 현재 카드 0장 → 당첨 시 다른 활성 등급으로 대체' : ''));
      return '<div class="rate-row ' + gradeClass(r.grade) + '" style="--g:' + meta.color + '">' +
        '<span class="gchip">' + r.grade + '</span>' +
        '<span class="rdesc">' + desc + '</span>' +
        '<span class="rval">' + r.rate.toFixed(r.rate < 1 ? 2 : 1) + '%</span>' +
        '</div>';
    }).join('');

    var soft = '';
    var marks = [74, 75, 76, 78, 80, 82, 84, 86, 88, 89, 90];
    marks.forEach(function (i) {
      if (i < CFG.softPityStart || i > CFG.hardPity) return;
      var pct = E.sssPlusRate(i - 1);
      soft += '<span class="' + (pct >= 20 ? 'hot' : '') + (i === CFG.hardPity ? ' max' : '') + '">' + i + '뽑<br>' + (pct >= 100 ? '100%' : pct.toFixed(1) + '%') + '</span>';
    });

    body.innerHTML =
      '<p class="sub-h">등급별 기본 확률</p>' +
      '<div class="rate-table">' + rows + '</div>' +
      '<p class="rate-note">표의 확률은 <b>천장 카운터가 0일 때</b> 기준입니다. SSS+ 기본 확률은 <b>0.01%</b>(10연차 약 0.1% — 사실상 0%에 수렴)로 극악이며, 소프트 천장 구간(74뽑~)에서는 SSS+ 확률이 올라가고 나머지 등급은 같은 비율로 줄어듭니다. 합계 100%.</p>' +

      '<div class="rules">' +
        '<div class="rule"><h3>74뽑부터 확률 UP <em>1뽑마다 +6%</em></h3><p><b>74뽑째부터 매 1뽑마다 SSS+ 확률이 6%씩</b> 올라갑니다 — 74뽑 6% · 75뽑 12% · 76뽑 18% · 80뽑 42% · 84뽑 66% · 88뽑 90% · <b>89뽑 96%</b>. 단차를 눌러도 10연차를 눌러도 똑같이 오르고, <b>90뽑째에는 100% 확정</b>입니다.</p></div>' +
        '<div class="rule"><h3>50% 픽뚫 <em>50 : 50</em></h3><p>' + (stdOpen() ? 'SSS+가 등장할 때 <b>50% 확률로 픽업(한정)</b>, <b>50% 확률로 상시(픽뚫)</b>가 나옵니다. 픽뚫이 나오면 곧바로 <b>확천 상태</b>가 됩니다.' : '현재 픽뚫(상시) 풀에 등록된 SSS+ 카드가 없어 <b>픽업 배너 SSS+는 100% 현재 픽업 카드</b>만 나옵니다. ' + ico('galaxy') + ' 상시 뽑기 배너는 픽뚫 풀에 카드가 등록되면 열립니다.') + '</p></div>' +
        '<div class="rule"><h3>90뽑 확정 <em>100%</em></h3><p>74뽑부터 1뽑당 6%씩 쌓여 <b>90뽑째에는 SSS+가 무조건</b> 등장합니다(하드 천장). 픽뚫이 나면 다음 SSS+는 100% 픽업(확천)이라 <b>최대 180뽑 안에 픽업 SSS+</b>를 확보합니다. SSS+를 얻으면 해당 배너의 스택은 0으로 초기화돼요.</p></div>' +
        '<div class="rule"><h3>' + ico('brightstar') + ' Special Warp · Special Partner <em>★5 만 스페셜</em></h3><p>' +
          '이 두 배너는 <b>최고 등급 ★★★★★</b>만 스페셜 ' + '캐릭터 · 파트너 풀에서 나오고, <b>그 아래 등급(SSS+ · SSS · SS · S · A · C · D · E)은 일반 카드 풀</b>에서 일반 뽑기와 같은 비율로 그대로 나옵니다. ' +
          '<b>SSS+ 는 게임에 있는 모든 SSS+ 등급 카드(일반 · 한정 · 상시/픽뚫 · 영상 · 융합)가 픽뚫 풀</b>로 들어가 있어 스페셜 뽑기에서도 나옵니다(기본 0.01%). ' +
          '★5는 1~179뽑 기본 <b>0.005%</b> · <b>180뽑째부터 1뽑마다 확률 UP</b> · <b>200뽑 100% 확정</b> · 등장 시 <b>매 ★5마다 항상 50% 픽업 / 50% 픽뚫 (확천 없음)</b> · 뽑기에는 <b>' + SPEC_ICON + ' 스페셜 티켓</b>만 쓰고 일반·파트너 티켓과 섞이지 않아요.</p></div>' +
        '<div class="rule"><h3>' + ico('warp') + ' 파트너 픽뚫 <em>75 : 25</em></h3><p>' + ico('warp') + ' 파트너 뽑기에서 <b>최고 등급이 등장할 때</b> <b>75% 확률로 픽업 파트너</b>, <b>25% 확률로 픽뚫</b>이 나옵니다(픽업/픽뚫 파트너가 둘 이상 등록된 경우). 픽뚫이 나오면 <b>다음 최고 등급은 100% 픽업 확정</b>이 되고, 최고 등급을 얻으면 파트너 스택은 0으로 초기화됩니다. 뽑기 비용은 카드와 같은 ' + ico('pickup') + ' 픽업 티켓을 써요.</p></div>' +
      '</div>' +

      '<div class="rate-band">' +
        '<b>소프트 천장</b> · ' + CFG.softPityStart + '뽑째부터 <b>1뽑마다 +6%</b> — 74뽑 6% · 80뽑 42% · 85뽑 72% · 89뽑 96% · <b>90뽑 100%</b>' +
        '<div class="soft-grid">' + soft + '</div>' +
      '</div>' +
      '<p class="rate-note" style="margin-top:16px">이 페이지는 <b>실제 결제가 없는 시뮬레이션</b>입니다. 신규 가입 시 <b>' + ico('galaxy') + ' 상시 티켓 30장</b>(은하옥 0 · 픽업 티켓 0)으로 시작하며, [' + ico('ticket') + ' 은하옥→티켓 교환](160<i class="jade" aria-hidden="true"></i> = 1장, 픽업/상시 선택) · [' + ico('coupon') + ' 충전 코드 입력](Singmingee는 무료 충전도 가능) · [' + ico('sword') + ' 돈 벌기 (' + ico('sword') + ' 카드 배틀 — 쉬움 +12<i class="jade" aria-hidden="true"></i> · 보통 +110<i class="jade" aria-hidden="true"></i> · 어려움 +300<i class="jade" aria-hidden="true"></i> · ' + ico('map') + ' 모험 — ' + ico('book') + ' 스토리 최초 클리어 은하옥·물약 · ' + ico('tower') + ' 던전 하루 3회 · ' + ico('dragon') + ' 보스 레이드 7일 쿨타임))]으로 재화를 얻습니다. ' + ico('galaxy') + ' 상시 뽑기는 첫 SSS+ 획득 전까지 <b>10연차 7장 초보 할인 · 50뽑 확정</b>, 이후 정상 요금(10장) · <b>74뽑부터 1뽑당 +6% · 최대 90뽑 확정</b>으로 바뀝니다. 현재 스택(몇 뽑째)은 <b>' + ico('chart') + ' 기록·통계</b>에서 확인할 수 있어요. 모든 기록은 내 계정으로 서버(Firebase)에 자동 저장됩니다.</p>';
  }

  /* ── 📊 뽑기 횟수(기록 모달 안) — 배너별 스택 + 회차별 기록 + SSS+ 획득 회차 ── */
  var pullLogTab = 'all';
  function bannerTag(b) {
    if (b === 'special') return ico('brightstar') + ' 스페셜';
    if (b === 'specialpartner') return ico('warp') + ' Special Partner';
    if (b === 'supporter') return ico('warp') + ' 파트너';
    return b === 'standard' ? ico('galaxy') + ' 상시' : (b === 'rerun' ? ico('rerun') + ' 복각' : ico('pickup') + ' 픽업');
  }
  function hardOfBanner(banner) {
    return banner === 'standard' ? (state.stdGotFirstSssPlus ? CFG.hardPity : (CFG.stdPityBeginner || 50)) : CFG.hardPity;
  }
  function fmtWhen(ts) {
    if (!ts) return '';
    var d = new Date(ts);
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function renderPullLog(body) {
    var hardP = hardOfBanner('pickup'), hardS = hardOfBanner('standard');
    var pityP = Math.max(0, Number(state.pity) || 0), pityS = Math.max(0, Number(state.stdPity) || 0);
    var rateP = E.sssPlusRate(pityP, hardP), rateS = E.sssPlusRate(pityS, hardS);
    /* 🌠 파트너 뽑기 — 메인 픽업과 완전히 별도 스택 */
    var hardPart = CFG.hardPity;
    var pityParten = Math.max(0, Number(state.supPity) || 0);
    var rateParten = E.sssPlusRate(pityParten, hardPart);
    var pb = (state.pullByBanner && typeof state.pullByBanner === 'object') ? state.pullByBanner : { pickup: 0, standard: 0, rerun: 0 };
    var cntP = Math.max(0, Number(pb.pickup) || 0), cntS = Math.max(0, Number(pb.standard) || 0), cntR = Math.max(0, Number(pb.rerun) || 0);
    var rateTxt = function (r) { return r >= 100 ? '100%' : (r < 1 ? r.toFixed(2) : r.toFixed(1)) + '%'; };
    var pbNote = pb.estimated ? ' <span style="font-size:10.5px;color:#8b93b8">(배너별 누적은 남아 있는 최근 기록 기준)</span>' : '';
    var tabs = [['all', '전체'], ['pickup', ico('pickup') + ' 픽업'], ['rerun', ico('rerun') + ' 복각'], ['standard', ico('galaxy') + ' 상시'], ['partner', ico('warp') + ' 파트너'], ['special', ico('brightstar') + ' Special Warp'], ['specialpartner', ico('warp') + ' Special Partner']].map(function (t) {
      return '<button class="chip ' + (pullLogTab === t[0] ? 'is-on' : '') + '" data-pltab="' + t[0] + '">' + t[1] + '</button>';
    }).join('');

    var hist = (pullLogTab === 'special' || pullLogTab === 'specialpartner')
      ? SPE.historyOf(state, pullLogTab === 'specialpartner' ? 'partner' : 'character').slice().reverse()
      : (pullLogTab === 'partner'
        ? (state.supHistory || []).slice().reverse()
        : (state.history || []).slice().reverse().filter(function (h) {
            return pullLogTab === 'all' || (h.b || 'pickup') === pullLogTab;
          }));
    var shown = hist.slice(0, 150);
    var rows = shown.map(function (h) {
      var card = E.BY_ID[h.id];
      var name = h.name || (card ? card.name : h.id);
      var isS = isTopG(h.g);
      var hasP = h.p != null || h.s != null;
      var c = isS ? Math.max(1, Number(h.cyc) || Number(h.s) || Number(h.p) || 1) : Number(h.p) || 0;
      return '<div class="plog-row ' + gradeClass(h.g) + (isS ? ' is-sss' : '') + '">' +
        '<span class="pl-i">#' + fmt(h.i) + '</span>' +
        '<span class="pl-b">' + bannerTag(h.b) + '</span>' +
        '<span class="pl-g" style="--g:' + (META[h.g] ? META[h.g].color : '#8b7dff') + '">' + h.g + '</span>' +
        '<span class="pl-n" title="' + String(name).replace(/"/g, '&quot;') + '">' + name + (h.f ? ' <em>★</em>' : '') + '</span>' +
        '<span class="pl-c">' + (isS ? (h.bk ? ico('fire') + ' ' : ico('party') + ' ') + c + '뽑 만에 획득' : (hasP ? c + '뽑째' : '—')) + '</span>' +
        '<span class="pl-t">' + fmtWhen(h.t) + '</span>' +
      '</div>';
    }).join('');

    var sssSrc = (pullLogTab === 'special' || pullLogTab === 'specialpartner')
      ? SPE.historyOf(state, pullLogTab === 'specialpartner' ? 'partner' : 'character').filter(function (h) { return h.st === 5 || h.g === '★5'; })
      : (pullLogTab === 'partner'
        ? (state.supHistory || []).filter(function (h) { return h.g === 'SSS+'; })
        : (state.sssPlus || []).filter(function (e) { return pullLogTab === 'all' || (e.banner || 'pickup') === pullLogTab; }));
    var sssRows = sssSrc.slice().reverse().slice(0, 40).map(function (e) {
      return '<div class="plog-row is-sss sss">' +
        '<span class="pl-i">#' + fmt(e.index) + '</span>' +
        '<span class="pl-b">' + bannerTag(e.banner) + '</span>' +
        '<span class="pl-n">' + (e.name || (E.supporterById && E.supporterById(e.id) ? E.supporterById(e.id).name : e.id)) + '</span>' +
        '<span class="pl-c">' + (e.b === 'supporter' || e.kind ? (e.f ? '파트너 픽업' : '파트너 픽뚫') : (e.featured ? '픽업' : (e.banner === 'standard' ? '상시' : '픽뚫'))) + (e.guaranteed ? ' · 확천' : '') + '</span>' +
        '<span class="pl-c sss-c">' + (e.bk ? ico('fire') + ' ' : ico('party') + ' ') + (e.cycle || e.cyc || 0) + '뽑 만에' + (e.bk ? ' · 비틱' : '') + '</span>' +
        '<span class="pl-t">' + fmtWhen(e.t) + '</span>' +
      '</div>';
    }).join('');

    body.innerHTML =
      '<p class="sub-h">' + ico('chart') + ' 뽑기 횟수 · 내 스택</p>' +
      '<div class="plog-stack">' +
        '<div class="plog-card">' +
          '<div class="plc-head"><b>' + ico('pickup') + ' 픽업 · ' + ico('rerun') + ' 복각 (천장 공유)</b><span class="plc-now">현재 <b>' + fmt(pityP) + '</b>뽑째</span></div>' +
          '<div class="plc-bar"><i style="width:' + Math.min(100, (pityP / hardP) * 100).toFixed(1) + '%"></i></div>' +
          '<p class="plc-note">누적 <b>' + fmt(cntP) + '뽑</b> · 다음 SSS+ 확률 <b>' + rateTxt(rateP) + '</b> · 최대 <b>' + hardP + '뽑</b> 확정' +
            (state.guaranteed ? ' · <b class="plc-guar">' + ico('sparkle') + ' 확천 상태 (다음 SSS+ 100% 픽업)</b>' : '') + '</p>' +
        '</div>' +
        specStackCard('character') +
        specStackCard('partner') +
        '<div class="plog-card partner">' +
          '<div class="plc-head"><b>' + ico('warp') + ' 파트너 뽑기 (메인 픽업과 별도)</b><span class="plc-now">현재 <b>' + fmt(pityParten) + '</b>뽑째</span></div>' +
          '<div class="plc-bar partner"><i style="width:' + Math.min(100, (pityParten / hardPart) * 100).toFixed(1) + '%"></i></div>' +
          '<p class="plc-note">누적 <b>' + fmt(Number(state.supTotalPulls) || 0) + '뽑</b> · 다음 SSS+ 확률 <b>' + rateTxt(rateParten) + '</b> · 최대 <b>' + hardPart + '뽑</b> 확정' +
            (state.supGuaranteed ? ' · <b class="plc-guar">' + ico('sparkle') + ' 확천 상태 (다음 SSS+ 100% 파트너)</b>' : '') +
            ' · SSS+ 시에만 파트너 · 픽업 75%</p>' +
        '</div>' +
        '<div class="plog-card">' +
          '<div class="plc-head"><b>' + ico('galaxy') + ' 상시 뽑기</b><span class="plc-now">현재 <b>' + fmt(pityS) + '</b>뽑째</span></div>' +
          '<div class="plc-bar std"><i style="width:' + Math.min(100, (pityS / hardS) * 100).toFixed(1) + '%"></i></div>' +
          '<p class="plc-note">누적 <b>' + fmt(cntS) + '뽑</b> · 다음 SSS+ 확률 <b>' + rateTxt(rateS) + '</b> · 최대 <b>' + hardS + '뽑</b> 확정' +
            (!state.stdGotFirstSssPlus ? ' · ' + ico('sprout') + ' 초보 50뽑' : '') + '</p>' +
        '</div>' +
      '</div>' +
      '<p class="rate-note">누적 총 <b>' + fmt(state.totalPulls || 0) + '뽑</b> — ' + ico('pickup') + ' 픽업 <b>' + fmt(cntP) + '뽑</b> · ' + ico('rerun') + ' 복각 <b>' + fmt(cntR) + '뽑</b> · ' + ico('galaxy') + ' 상시 <b>' + fmt(cntS) + '뽑</b>' + pbNote +
        ' · SSS+ <b>' + (state.sssPlus || []).length + '회</b><br>지난 SSS+ 이후 몇 뽑을 쌓았는지는 위 카드에서, 회차별 결과는 아래 기록에서 확인하세요.</p>' +
      '<div class="plog-tabs">' + tabs + '</div>' +
      '<p class="sub-h">' + ico('clock') + ' 회차별 기록 <span style="font-size:11px;color:#8b93b8">(최근 ' + shown.length + '뽑' + (hist.length > shown.length ? ' / 전체 ' + fmt(hist.length) + '뽑' : '') + ')</span></p>' +
      '<div class="plog-list">' + (rows || '<p class="empty">아직 뽑기 기록이 없어요. 1회 뽑기로 시작해 보세요.</p>') + '</div>' +
      (sssRows ? '<p class="sub-h" style="margin-top:16px">' + ico('sparkle') + ' SSS+ 획득 내역</p><div class="plog-list">' + sssRows + '</div>' : '');

    Array.prototype.forEach.call(body.querySelectorAll('[data-pltab]'), function (b) {
      b.addEventListener('click', function () { pullLogTab = b.dataset.pltab; renderPullLog(body); });
    });
  }

  /* ── 🏅 업적 (밸런스 보상 · state.claimedAchievements 에 수령 기록) ───── */
  /* 🏅 업적 정의 — 총 51개 (그룹: 뽑기 / 수집·성장 / 돈 벌기 / 소셜)
   *  · 보상은 개별 +20 ~ +80<i class="jade" aria-hidden="true"></i> (고난도만 +100<i class="jade" aria-hidden="true"></i>) — 너무 퍼주지 않게 조정
   *  · key 는 achievementStats() 가 계산하는 지표 이름 */
  var ACH_DEFS = [
    /* ── 뽑기 (11) ───────────────────────────────────────────── */
    { id: 'pull1',    grp: '뽑기', ic: ico('ticket'), name: '첫 뽑기',        desc: '뽑기를 1번 진행', goal: 1, gems: 30, key: 'pulls' },
    { id: 'pull10',   grp: '뽑기', ic: ico('coupon'), name: '10뽑 달성',      desc: '누적 10뽑 진행', goal: 10, gems: 20, key: 'pulls' },
    { id: 'pull30',   grp: '뽑기', ic: ico('page'), name: '30뽑 달성',      desc: '누적 30뽑 진행', goal: 30, gems: 25, key: 'pulls' },
    { id: 'pull50',   grp: '뽑기', ic: ico('scroll'), name: '50뽑 돌파',      desc: '누적 50뽑 진행', goal: 50, gems: 40, key: 'pulls' },
    { id: 'pull100',  grp: '뽑기', ic: ico('book'), name: '100뽑 돌파',     desc: '누적 100뽑 진행', goal: 100, gems: 50, stamina: 5, key: 'pulls' },
    { id: 'pull160',  grp: '뽑기', ic: ico('book'), name: '160뽑 돌파',     desc: '누적 160뽑 진행 (천장 한 번분)', goal: 160, gems: 60, key: 'pulls' },
    { id: 'pull300',  grp: '뽑기', ic: ico('book'), name: '300뽑 돌파',     desc: '누적 300뽑 진행', goal: 300, gems: 70, key: 'pulls' },
    { id: 'pull500',  grp: '뽑기', ic: ico('book'), name: '500뽑 돌파',     desc: '누적 500뽑 진행', goal: 500, gems: 80, key: 'pulls' },
    { id: 'sssp1',    grp: '뽑기', ic: ico('sparkle'), name: '첫 SSS+',        desc: 'SSS+ 카드 1장 획득', goal: 1, gems: 60, key: 'sssPlus' },
    { id: 'sssp3',    grp: '뽑기', ic: ico('brightstar'), name: 'SSS+ 3장',       desc: 'SSS+ 카드를 누적 3장 획득', goal: 3, gems: 80, key: 'sssPlus' },
    { id: 'bityk1',   grp: '뽑기', ic: ico('fire'), name: '비틱 달성',      desc: '비틱(15뽑 이내 SSS+ · 10연차 SSS+ 2장) 기록 세우기', goal: 1, gems: 80, stamina: 10, key: 'bityk' },

    /* ── 수집 · 성장 (20) ─────────────────────────────────────── */
    { id: 'col10',    grp: '수집·성장', ic: ico('book'), name: '도감 10종',   desc: '서로 다른 카드 10종 모으기', goal: 10, gems: 20, key: 'collection' },
    { id: 'col15',    grp: '수집·성장', ic: ico('book'), name: '도감 15종',   desc: '서로 다른 카드 15종 모으기', goal: 15, gems: 30, key: 'collection' },
    { id: 'col25',    grp: '수집·성장', ic: ico('folder'), name: '도감 25종',   desc: '서로 다른 카드 25종 모으기', goal: 25, gems: 30, key: 'collection' },
    { id: 'col35',    grp: '수집·성장', ic: ico('folder'), name: '도감 35종',   desc: '서로 다른 카드 35종 모으기', goal: 35, gems: 40, key: 'collection' },
    { id: 'col50',    grp: '수집·성장', ic: ico('book'), name: '도감 50종',   desc: '서로 다른 카드 50종 모으기', goal: 50, gems: 50, key: 'collection' },
    { id: 'col70',    grp: '수집·성장', ic: ico('book'), name: '도감 70종',   desc: '서로 다른 카드 70종 모으기', goal: 70, gems: 60, key: 'collection' },
    { id: 'col90',    grp: '수집·성장', ic: ico('crown'), name: '도감 90종',   desc: '서로 다른 카드 90종 모으기', goal: 90, gems: 80, key: 'collection' },
    { id: 'gSSS3',    grp: '수집·성장', ic: ico('heart'), name: 'SSS 3종',     desc: 'SSS 등급 카드 3종 보유', goal: 3, gems: 60, key: 'sssOwned' },
    { id: 'gSSSP1',   grp: '수집·성장', ic: ico('heart'), name: 'SSS+ 1종',    desc: 'SSS+ 등급 카드 1종 보유', goal: 1, gems: 40, key: 'ssspOwned' },
    { id: 'gSSSP3',   grp: '수집·성장', ic: ico('heart'), name: 'SSS+ 3종',    desc: 'SSS+ 등급 카드 3종 보유', goal: 3, gems: 60, key: 'ssspOwned' },
    { id: 'gSSSP5',   grp: '수집·성장', ic: ico('heart'), name: 'SSS+ 5종',    desc: 'SSS+ 등급 카드 5종 보유', goal: 5, gems: 80, key: 'ssspOwned' },
    { id: 'enh1',     grp: '수집·성장', ic: ico('bolt'), name: '첫 카드 강화', desc: '카드 강화 +1 달성', goal: 1, gems: 20, key: 'enhMax' },
    { id: 'enh3',     grp: '수집·성장', ic: ico('bolt'), name: '강화 +3',      desc: '카드 1장을 +3강으로', goal: 3, gems: 30, key: 'enhMax' },
    { id: 'enh5',     grp: '수집·성장', ic: ico('wrench'), name: '강화 +5',      desc: '카드 1장을 +5강으로', goal: 5, gems: 40, key: 'enhMax' },
    { id: 'enh7',     grp: '수집·성장', ic: ico('wrench'), name: '강화 +7',      desc: '카드 1장을 +7강으로', goal: 7, gems: 50, key: 'enhMax' },
    { id: 'enh10',    grp: '수집·성장', ic: ico('brightstar'), name: '+10 풀강',     desc: '카드 1장을 최대 +10강으로', goal: 10, gems: 80, key: 'enhMax' },
    { id: 'dis1',     grp: '수집·성장', ic: ico('recycle'), name: '첫 카드 분해', desc: '카드를 1장 분해하기', goal: 1, gems: 20, key: 'dismantled' },
    { id: 'dis30',    grp: '수집·성장', ic: ico('trash'), name: '분해 30장',    desc: '카드를 누적 30장 분해', goal: 30, gems: 40, key: 'dismantled' },
    { id: 'dis100',   grp: '수집·성장', ic: ico('trash'), name: '분해 100장',   desc: '카드를 누적 100장 분해', goal: 100, gems: 60, key: 'dismantled' },
    { id: 'dis300',   grp: '수집·성장', ic: ico('wrench'), name: '분해 300장',   desc: '카드를 누적 300장 분해', goal: 300, gems: 80, key: 'dismantled' },

    /* ── 돈 벌기 (15) ─────────────────────────────────────────── */
    { id: 'battleEasy',   grp: '돈 벌기', ic: ico('sword'), name: '배틀 · 쉬움 승리', desc: ico('sword') + ' 카드 배틀 ' + ico('sprout') + ' 쉬움에서 1승', goal: 1, gems: 30, key: 'battleEasyWins' },
    { id: 'battleNormal', grp: '돈 벌기', ic: ico('sword'), name: '배틀 · 보통 승리', desc: ico('sword') + ' 카드 배틀 ' + ico('fire') + ' 보통에서 1승', goal: 1, gems: 40, key: 'battleNormalWins' },
    { id: 'battleHard',   grp: '돈 벌기', ic: ico('trophy'), name: '배틀 · 어려움 승리', desc: ico('sword') + ' 카드 배틀 ' + ico('bolt') + ' 어려움에서 1승', goal: 1, gems: 100, stamina: 15, key: 'battleHardWins' },
    { id: 'battle1',      grp: '돈 벌기', ic: ico('sword'), name: '카드 배틀 첫 승', desc: ico('sword') + ' 카드 배틀에서 1승', goal: 1, gems: 30, key: 'battleWins' },
    { id: 'battle5',      grp: '돈 벌기', ic: ico('pass'), name: '배틀 5승',        desc: ico('sword') + ' 카드 배틀 누적 5승', goal: 5, gems: 50, stamina: 5, key: 'battleWins' },
    { id: 'battle10',     grp: '돈 벌기', ic: ico('stamina'), name: '배틀 10승',   desc: ico('sword') + ' 카드 배틀 누적 10승', goal: 10, gems: 60, stamina: 20, key: 'battleWins' },
    { id: 'battle25',     grp: '돈 벌기', ic: ico('stamina'), name: '배틀 25승',   desc: ico('sword') + ' 카드 배틀 누적 25승', goal: 25, gems: 80, stamina: 30, key: 'battleWins' },
    { id: 'skillWin1',    grp: '돈 벌기', ic: ico('swirl'), name: '고유 스킬로 승리', desc: ico('swirl') + ' 카드 고유 스킬을 쓰고 배틀 승리', goal: 1, gems: 40, key: 'skillWins' },
    { id: 'story1',       grp: '돈 벌기', ic: ico('book'), name: '스토리 첫 클리어', desc: ico('book') + ' 스토리 스테이지 1개 첫 클리어', goal: 1, gems: 30, key: 'storyClears' },
    { id: 'story8',       grp: '돈 벌기', ic: ico('book'), name: '스토리 8스테이지', desc: ico('book') + ' 스토리 스테이지 누적 8개 클리어', goal: 8, gems: 70, key: 'storyClears' },
    { id: 'story16',      grp: '돈 벌기', ic: ico('book'), name: '스토리 16스테이지', desc: ico('book') + ' 스토리 스테이지 누적 16개 클리어', goal: 16, gems: 120, stamina: 10, key: 'storyClears' },
    { id: 'story24',      grp: '돈 벌기', ic: ico('medal'), name: '성운의 끝까지', desc: ico('book') + ' 스토리 24스테이지 클리어 (챕터 1 완주)', goal: 24, gems: 200, key: 'storyClears' },
    { id: 'story48',      grp: '돈 벌기', ic: ico('medal'), name: '잔향을 지나', desc: ico('book') + ' 스토리 48스테이지 클리어 (챕터 2 완주)', goal: 48, gems: 260, stamina: 10, key: 'storyClears' },
    { id: 'story72',      grp: '돈 벌기', ic: ico('trophy'), name: '성운의 첫 페이지', desc: ico('book') + ' 스토리 72스테이지 전부 클리어 (챕터 1~3 완주)', goal: 72, gems: 400, key: 'storyClears' },
    { id: 'dungeon1',     grp: '돈 벌기', ic: ico('tower'), name: '던전 첫 클리어', desc: ico('tower') + ' 던전을 1회 클리어', goal: 1, gems: 30, key: 'dungeonWins' },
    { id: 'dungeon10',    grp: '돈 벌기', ic: ico('tower'), name: '던전 10회', desc: ico('tower') + ' 던전 누적 10회 클리어', goal: 10, gems: 70, stamina: 5, key: 'dungeonWins' },
    { id: 'raid1',        grp: '돈 벌기', ic: ico('dragon'), name: '첫 보스 격파', desc: ico('dragon') + ' 보스 레이드를 1회 격파', goal: 1, gems: 80, stamina: 10, key: 'raidWins' },
    { id: 'raid3',        grp: '돈 벌기', ic: ico('dragon'), name: '보스 3회 격파', desc: ico('dragon') + ' 보스 레이드 누적 3회 격파', goal: 3, gems: 120, key: 'raidWins' },
    { id: 'raidLevel5',   grp: '돈 벌기', ic: ico('crown'), name: '보스 Lv.5 격파', desc: ico('dragon') + ' 보스를 Lv.5 이상에서 격파', goal: 5, gems: 150, key: 'raidMaxLevel' },

    /* ── 소셜 · 꾸미기 (5) ────────────────────────────────────── */
    { id: 'friend1',  grp: '소셜', ic: ico('users'), name: '첫 친구',        desc: '친구를 1명 등록', goal: 1, gems: 20, key: 'friends' },
    { id: 'friend3',  grp: '소셜', ic: ico('users'), name: '친구 3명',       desc: '친구를 3명 등록', goal: 3, gems: 40, key: 'friends' },
    { id: 'rep1',     grp: '소셜', ic: ico('medal'), name: '대표 자랑 카드',  desc: '대표 자랑 카드를 직접 설정', goal: 1, gems: 20, key: 'repSet' },
    { id: 'mail1',    grp: '소셜', ic: ico('mailbox'), name: '우편 확인',        desc: '우편함의 우편 1통 읽기', goal: 1, gems: 20, key: 'mailRead' },
    { id: 'mailgift1', grp: '소셜', ic: ico('gift'), name: '우편 선물 수령',  desc: '우편함의 선물 1개 받기', goal: 1, gems: 30, key: 'mailGift' }
  ];
  var ACH_GROUPS = ['뽑기', '수집·성장', '돈 벌기', '소셜'];

  function ensureAchState() {
    if (!state) return;
    if (!state.claimedAchievements || typeof state.claimedAchievements !== 'object' || Array.isArray(state.claimedAchievements)) state.claimedAchievements = {};
    /* (구버전 키 마이그레이션) achievementsClaimed → claimedAchievements */
    if (state.achievementsClaimed && typeof state.achievementsClaimed === 'object' && !Array.isArray(state.achievementsClaimed)) {
      Object.keys(state.achievementsClaimed).forEach(function (k) {
        if (!state.claimedAchievements[k]) state.claimedAchievements[k] = state.achievementsClaimed[k];
      });
      delete state.achievementsClaimed;
    }
    var a = state.achievementStats;
    if (!a || typeof a !== 'object' || Array.isArray(a)) a = state.achievementStats = {};
    ['dismantled', 'representativeSet'].forEach(function (k) {
      a[k] = Math.max(0, Math.floor(Number(a[k]) || 0));
    });
  }
  function achievementStats() {
    ensureAchState();
    var s = E.computeStats(state);
    var enhMax = 0;
    Object.keys(state.enhances || {}).forEach(function (id) {
      enhMax = Math.max(enhMax, Number(state.enhances[id]) || 0);
    });
    var bs = state.battleStats || {}, as = state.adventureStats || {};
    var A = state.achievementStats || {};
    var advs = (state.adventure && state.adventure.stats) || {};
    var battleWins = Number(bs.wins) || 0, advWins = Number(as.wins) || 0;
    var friends = (typeof social !== 'undefined' && social && social.friends) ? Object.keys(social.friends).length : 0;
    var bm = bs.byMode || {};
    var per = s.perGrade || {};
    var ownOf = function (g) { return (per[g] && per[g].owned) || 0; };
    var bityk = 0;
    (state.history || []).forEach(function (h) { if (h && h.bk) bityk += 1; });
    return {
      pulls: Number(state.totalPulls) || 0,
      sssPlus: s.sssPlusCount,
      bityk: bityk,
      collection: s.ownedCount,
      sssOwned: ownOf('SSS'),
      ssspOwned: ownOf('SSS+'),
      enhMax: enhMax,
      dismantled: Number(A.dismantled) || 0,
      battleWins: battleWins,
      battleEasyWins: Number(bm['쉬움'] || bm.easy) || 0,
      battleNormalWins: Number(bm['보통'] || bm.normal) || 0,
      battleHardWins: Number(bm['어려움'] || bm.hard) || 0,
      skillWins: Number(bs.skillWins) || 0,
      storyClears: Object.keys((state.adventure && state.adventure.storyCleared) || {}).length,
      dungeonWins: Number(advs.dungeonWins) || 0,
      raidWins: Number(advs.raidWins) || 0,
      raidMaxLevel: Number(advs.raidMaxLevel) || 0,
      adventureWins: advWins,
      gamesWon: (battleWins > 0 ? 1 : 0) + (advWins > 0 ? 1 : 0),
      friends: friends,
      repSet: state.representative ? 1 : (Number(A.representativeSet) || 0),
      mailRead: Object.keys(state.readMails || {}).length,
      mailGift: Object.keys(state.claimedMails || {}).length
    };
  }
  function achState(def, stats) {
    ensureAchState();
    var st = stats || achievementStats();
    var cur = Math.max(0, Number(st[def.key]) || 0);
    return {
      cur: Math.min(def.goal, cur),
      done: cur >= def.goal,
      claimed: !!state.claimedAchievements[def.id]
    };
  }
  /** 지금 바로 받을 수 있는 업적 id 목록 */
  function achClaimableIds() {
    if (!auth.user || !state) return [];
    var st = achievementStats(), out = [];
    ACH_DEFS.forEach(function (d) {
      var r = achState(d, st);
      if (r.done && !r.claimed) out.push(d.id);
    });
    return out;
  }
  function achById(id) {
    var def = null;
    ACH_DEFS.forEach(function (d) { if (d.id === id) def = d; });
    return def;
  }
  function achClaimable() { return achClaimableIds().length; }
  function achClaimableGems(ids) {
    var list = ids || achClaimableIds(), total = 0;
    list.forEach(function (id) { var d = achById(id); if (d) total += d.gems; });
    return total;
  }
  function achClaimableStamina(ids) {
    var list = ids || achClaimableIds(), total = 0;
    list.forEach(function (id) { var d = achById(id); if (d && d.stamina) total += d.stamina; });
    return total;
  }
  function updateAchDot() {
    var el = $('#achDot');
    if (!el) return;
    var n = achClaimable();
    el.hidden = !n;
    el.textContent = n > 9 ? '9+' : String(n);
    el.title = n ? n + '개 업적 보상을 받을 수 있어요' : '';
  }
  /** 업적 보상 지급 (1개 · 모두 받기 공통) — 저장 + 활동 로그 + 효과음 */
  function grantAchievements(ids) {
    ensureAchState();
    var total = 0, totalStam = 0, names = [], now = Date.now();
    (ids || []).forEach(function (id) {
      var def = achById(id);
      if (!def) return;
      var r = achState(def);
      if (!r.done || r.claimed) return;
      state.claimedAchievements[id] = now;
      total += def.gems;
      if (def.stamina) totalStam += def.stamina;
      names.push(def.name);
    });
    if (!total && !totalStam) return 0;
    if (total) state.gems = Math.max(0, (Number(state.gems) || 0) + total);
    var gotStam = totalStam ? E.staminaGain(state, totalStam, now) : 0;   // 🎁 번개 에너지 — 100 초과 적립 허용(최대 300)
    state.updatedAt = now;
    saveState({ immediate: true });
    if (window.Sound) window.Sound.ui('on');
    var label = (names.length === 1) ? names[0] : names.length + '개 업적 한 번에';
    logActivity('ach', '🏅 업적 보상 — ' + label + ' · 은하옥 +' + fmt(total) + (gotStam ? ' · 번개 +' + fmt(gotStam) : ''),
      { ach: (ids || []).slice(0, 20), gems: total, stamina: gotStam, count: names.length });
    toast('🏅 업적 보상 은하옥 +' + fmt(total) + (gotStam ? ' · 번개 +' + fmt(gotStam) : '') + ' 지급!' + (names.length > 1 ? ' (' + names.length + '개)' : ''), 'gold');
    renderStatus();
    if (currentModal && currentModal.id === 'ach') refreshModal();
    return total;
  }
  function claimAchievement(id) {
    var def = achById(id);
    if (!def) return;
    var r = achState(def);
    if (!r.done) { toast('아직 달성하지 못한 업적이에요', 'warn'); return; }
    if (r.claimed) { toast('이미 보상을 받았어요', 'info'); return; }
    grantAchievements([id]);
  }
  /** ✨ 모두 받기 — 수령 가능한 업적을 한 번에 */
  function claimAllAchievements() {
    var ids = achClaimableIds();
    if (!ids.length) { toast('받을 수 있는 업적 보상이 없어요', 'info'); return 0; }
    return grantAchievements(ids);
  }
  function renderAchievements(body) {
    var st = achievementStats();
    var doneAll = 0, claimedAll = 0;
    ACH_DEFS.forEach(function (d) { var r = achState(d, st); if (r.done) doneAll++; if (r.claimed) claimedAll++; });
    var claimIds = achClaimableIds();
    var claimGems = achClaimableGems(claimIds);
    var claimStam = achClaimableStamina(claimIds);
    var html = ACH_GROUPS.map(function (g) {
      var list = ACH_DEFS.filter(function (d) { return d.grp === g; });
      var done = list.filter(function (d) { return achState(d, st).done; }).length;
      return '<div class="ach-sec">' +
        '<h3 class="ach-sec-head">' + g + ' <span>' + done + ' / ' + list.length + '</span></h3>' +
        list.map(function (d) {
          var r = achState(d, st);
          var pct = Math.min(100, Math.round((r.cur / d.goal) * 100));
          return '<div class="ach-row' + (r.done ? ' is-done' : '') + (r.claimed ? ' is-claimed' : '') + '">' +
            '<span class="ach-ic">' + d.ic + '</span>' +
            '<span class="ach-tx"><b>' + d.name + '</b><i>' + d.desc + '</i>' +
              '<span class="ach-bar"><i style="width:' + pct + '%"></i></span></span>' +
            '<span class="ach-prog">' + fmt(r.cur) + ' / ' + fmt(d.goal) + '</span>' +
            (r.claimed
              ? '<span class="ach-claimed">✓ 받음</span>'
              : (r.done
                ? '<button class="ach-claim" type="button" data-ach="' + d.id + '">' + ico('gift') + ' +' + d.gems + '<i class="jade" aria-hidden="true"></i>' + (d.stamina ? ' ' + ico('stamina') + '+' + d.stamina : '') + '</button>'
                : '<span class="ach-gems">+' + d.gems + '<i class="jade" aria-hidden="true"></i>' + (d.stamina ? ' ' + ico('stamina') + '+' + d.stamina : '') + '</span>')) +
          '</div>';
        }).join('') +
      '</div>';
    }).join('');

    body.innerHTML =
      '<p class="rate-note">업적을 달성하면 <b><i class="jade" aria-hidden="true"></i> 은하옥</b>과 일부 업적은 <b>' + ico('stamina') + ' 번개 에너지</b>도 받아요. 보상은 <b>계정에 저장(claimedAchievements)</b>되고 업적마다 <b>한 번만</b> 받을 수 있어요. (개별 <b>+20<i class="jade" aria-hidden="true"></i> ~ +80<i class="jade" aria-hidden="true"></i></b> · 고난도만 <b>+100<i class="jade" aria-hidden="true"></i></b> — 번개 에너지는 100을 넘겨도 최대 300까지 적립)</p>' +
      '<div class="ach-sum"><span>달성 <b>' + doneAll + '</b> / ' + ACH_DEFS.length + '</span><span>수령 완료 <b>' + claimedAll + '</b></span><span>받을 수 있는 보상 <b>' + claimIds.length + '</b>개</span></div>' +
      '<div class="ach-all">' +
        '<button class="ach-claim all" id="achClaimAll" type="button"' + (claimIds.length ? '' : ' disabled') + '>' +
          ico('sparkle') + ' 모두 받기' + (claimIds.length ? ' · ' + claimIds.length + '개 · 은하옥 +' + fmt(claimGems) + (claimStam ? ' · 번개 +' + fmt(claimStam) : '') : ' · 받을 보상 없음') +
        '</button>' +
        (claimIds.length ? '<span class="ach-all-note">수령 가능한 업적 <b>' + claimIds.length + '개</b>를 한 번에 받아요</span>' : '<span class="ach-all-note">새로 달성한 업적이 생기면 여기서 한 번에 받을 수 있어요</span>') +
      '</div>' +
      html;

    Array.prototype.forEach.call(body.querySelectorAll('[data-ach]'), function (b) {
      b.addEventListener('click', function () { claimAchievement(b.dataset.ach); });
    });
    var allBtn = $('#achClaimAll', body);
    if (allBtn) allBtn.addEventListener('click', function () { claimAllAchievements(); });
  }

  /* 도감 */
  var colFilter = 'all';      // 등급 필터 ('all' | E..SSS+)
  var colKind = 'all';        // 분류 탭 ('all' 전체 | 'char' 캐릭터 | 'partner' 파트너 | 'enh' 강화가능)
  var colSort = 'grade';      // 정렬 ('grade' | 'lv' | 'enh' | 'count' | 'name')

  function colSortCards(list) {
    var arr = list.slice();
    if (colSort === 'lv') {
      arr.sort(function (a, b) { return cardLv(b.id) - cardLv(a.id) || rank(b.grade) - rank(a.grade) || String(a.name).localeCompare(String(b.name)); });
    } else if (colSort === 'enh') {
      arr.sort(function (a, b) { return enhLevel(b.id) - enhLevel(a.id) || rank(b.grade) - rank(a.grade) || String(a.name).localeCompare(String(b.name)); });
    } else if (colSort === 'count') {
      arr.sort(function (a, b) { return ownedCount(b.id) - ownedCount(a.id) || rank(b.grade) - rank(a.grade) || String(a.name).localeCompare(String(b.name)); });
    } else if (colSort === 'name') {
      arr.sort(function (a, b) { return String(a.name).localeCompare(String(b.name), 'ko'); });
    } else {
      arr.sort(function (a, b) { return rank(b.grade) - rank(a.grade) || String(a.name).localeCompare(String(b.name)); });
    }
    return arr;
  }

  /** 도감 타일 하나 — 등급(좌상단) · 중복 수량(우상단) · Lv/+강화(하단 상태줄) · 파트너/포지션/스킬은 캡션에 분리 */
  function colTileEl(c, repId) {
    var meta = META[c.grade];
    var cnt = ownedCount(c.id);
    var lvN = cnt ? enhLevel(c.id) : 0;
    var clv = cnt ? cardLv(c.id) : 1;
    var sup = cnt ? E.equippedSupporter(state, c.id) : null;
    var skC = skillOf(c, lvN);
    var isRep = cnt && repId && repId === c.id;

    var item = document.createElement('div');
    item.className = 'col-item ' + gradeClass(c.grade) + (cnt ? '' : ' is-locked') + (isRep ? ' is-rep' : '') + (cnt && canEnhance(c.id) ? ' is-enhable' : '');
    item.style.setProperty('--g', meta.color);
    item.dataset.colId = c.id;

    var tile = document.createElement('div');
    tile.className = 'col-tile card' + (meta.holo && cnt ? ' holo' : '') + (cnt ? '' : ' locked');
    if (cnt) tile.dataset.colOpen = c.id;
    tile.innerHTML =
      '<div class="card-art"></div>' +
      '<div class="card-veil"></div>' +
      (meta.holo && cnt ? '<div class="card-holo"></div>' : '') +
      '<span class="card-grade">' + esc(c.grade) + '</span>' +
      (cnt > 1 ? '<span class="col-count" title="보유 수량">×' + fmt(cnt) + '</span>' : '') +
      (cnt
        ? '<div class="col-status">' +
            '<span class="col-lv">' + ico('growth') + ' Lv.' + clv + '</span>' +
            '<span class="col-enh' + (lvN >= ENH_MAX ? ' max' : '') + '">' + (lvN >= ENH_MAX ? ico('sparkle') + ' MAX' : ico('bolt') + ' +' + lvN) + '</span>' +
          '</div>'
        : '');
    var artHost = tile.querySelector('.card-art');
    if (cnt) mountArt(artHost, c); else artHost.innerHTML = placeholderSVG(c, meta);

    var cap = document.createElement('div');
    cap.className = 'col-cap';
    cap.innerHTML =
      '<div class="col-cap-head">' +
        '<b class="col-name"' + (cnt ? ' data-col-open="' + esc(c.id) + '"' : '') + '>' + (cnt ? esc(c.name) : '???') + '</b>' +
        posBadgeHtml(c, 'sm') + elemBadgeHtml(c, 'sm') +
      '</div>' +
      '<div class="col-skill' + (cnt ? '' : ' is-locked') + '">' +
        (skC ? (cnt ? '<b title="' + esc(skC.detail || '') + '">' + skC.icon + ' ' + esc(skC.name) + '</b>' : '<b>' + ico('swirl') + ' ???</b>') : '') +
      '</div>' +
      (sup ? '<div class="col-tags"><span class="col-supchip" title="' + esc(sup.name) + ' (' + esc(sup.grade) + ') 장착 중">' + ico('warp') + ' <b>' + esc(sup.name) + '</b></span></div>' : '') +
      '<button class="rep-btn' + (isRep ? ' is-on' : '') + '" type="button">' +
        (!cnt ? '미보유' : (isRep ? '★ 대표 아이템' + (state.representative === c.id ? '' : ' (자동)') : '☆ 대표로 지정')) +
      '</button>';
    var repBtn = cap.querySelector('.rep-btn');
    if (!cnt) repBtn.disabled = true; else repBtn.dataset.rep = c.id;

    item.appendChild(tile);
    item.appendChild(cap);
    return item;
  }

  /** 도감 — 보유 파트너 섹션 (전체/파트너 탭) */
  function colPartnerSectionHtml(list, compactHead) {
    var head = '<div class="col-sup-head"><b>' + ico('warp') + ' 보유 파트너 <i>' + fmt(list.length) + '종</i></b>' +
      (compactHead ? '' : '<span class="col-sup-sub">장착 중 <b>' + fmt(supEquippedCardsTotal()) + '</b>장 · 누르면 관리 화면으로</span>') +
      '<button class="ghost-btn sm" type="button" data-colsupbox="1">' + ico('warp') + ' 내 파트너</button></div>';
    return '<div class="col-sup-sec">' + head +
      '<div class="col-sup-grid">' + list.map(function (sup) {
        var sid = sup.id, eq = supEquippedCount(sid), n = supOwned(sid);
        return '<button class="col-sup-tile ' + gradeClass(sup.grade) + '" type="button" data-col-sup="' + esc(sid) + '" style="--g:' + META[sup.grade].color + '">' +
          supArtHtml(sup, 'sup-art col-sup-art') +
          '<span class="col-sup-main">' +
            '<span class="col-sup-name"><i class="enh-g">' + esc(sup.grade) + '</i><b>' + esc(sup.name) + '</b>' + (n > 1 ? '<i class="enh-x">×' + fmt(n) + '</i>' : '') + '</span>' +
            '<span class="col-sup-target">' + esc(supTargetLabel(sup)) + '</span>' +
            '<span class="col-sup-eq">' + ico('target') + (eq ? ' 장착 중 <b>' + fmt(eq) + '</b> / ' + fmt(n) : ' 아직 장착 없음') + '</span>' +
            supBonusChips(sup.bonus, 'sm') +
          '</span>' +
        '</button>';
      }).join('') + '</div></div>';
  }

  /* ── 🎴 보유 카드 · 육성 ────────────────────────────────────────────────────
   *  보유 카드만 티어(★5 → SSS+ → … → E) 순으로 섹션을 나눠 보여 주고,
   *  카드를 누르면 바로 강화 · 레벨업 · 파트너 · 분해 육성 창이 열립니다. */
  var ROSTER_TIERS = ['★5', '★4', '★3', '★2', '★1', 'SSS+', 'SSS', 'SS', 'S', 'A', 'B', 'C', 'D', 'E'];
  function rosterOwned() {
    return (E.POOL || []).filter(function (c) { return c && !c.deleted && ownedCount(c.id) > 0; });
  }
  function rosterSubText() {
    var n = rosterOwned().length;
    if (!n) return '아직 보유 카드가 없어요 · 도약에서 뽑아 보세요';
    var enh = 0;
    rosterOwned().forEach(function (c) { if (canEnhance(c.id)) enh += 1; });
    return '보유 <b>' + fmt(n) + '종</b> · 티어별 육성 · 강화 대기 <b>' + fmt(enh) + '</b>종';
  }
  function renderRoster(body) {
    var list = rosterOwned();
    var enhN = 0, maxLv = 0, totalCards = ownedTotal();
    list.forEach(function (c) { if (canEnhance(c.id)) enhN += 1; if (cardLv(c.id) > maxLv) maxLv = cardLv(c.id); });
    var groups = [];
    ROSTER_TIERS.forEach(function (g) {
      var arr = list.filter(function (c) { return c.grade === g; });
      if (!arr.length) return;
      arr.sort(function (a, b) {
        return (cardLv(b.id) - cardLv(a.id)) || (enhLevel(b.id) - enhLevel(a.id)) || a.name.localeCompare(b.name);
      });
      groups.push({ g: g, list: arr });
    });

    var enhMap = {};
    list.forEach(function (c) { if (canEnhance(c.id)) enhMap[c.id] = 1; });
    body.innerHTML =
      '<div class="rost-head">' +
        '<div class="rost-sum">' +
          '<span><i>' + ico('card') + '</i> 보유 <b>' + fmt(list.length) + '종</b></span>' +
          '<span><i>' + ico('book') + '</i> 총 <b>' + fmt(totalCards) + '장</b></span>' +
          '<span><i>' + ico('growth') + '</i> 최고 Lv.<b>' + fmt(maxLv || 1) + '</b></span>' +
          '<span class="rost-enh"><i>' + ico('bolt') + '</i> 강화 대기 <b>' + fmt(enhN) + '</b>종</span>' +
        '</div>' +
        '<p class="rost-hint">' + ico('tap') + ' 카드를 누르면 <b>강화 · 레벨업 · 파트너 · 분해</b> 육성 장이 열립니다.</p>' +
        (groups.length ? '<div class="rost-jump" role="tablist" aria-label="티어 빠른 이동">' + groups.map(function (grp) {
          var meta0 = META[grp.g] || META['E'];
          return '<button class="rost-jump-chip ' + gradeClass(grp.g) + '" type="button" data-jump="' + esc(grp.g) + '" style="--g:' + meta0.color + '"><b>' + esc(grp.g) + '</b><i>' + fmt(grp.list.length) + '</i></button>';
        }).join('') + '</div>' : '') +
      '</div>' +
      '<div class="rost-scroll">' +
      (groups.length
        ? groups.map(function (grp) {
            var meta = META[grp.g] || META['E'];
            return '<section class="rost-tier" data-tier="' + esc(grp.g) + '" style="--g:' + meta.color + '">' +
              '<h3 class="rost-tier-head ' + gradeClass(grp.g) + '"><b>' + esc(grp.g) + '</b><span>' + fmt(grp.list.length) + '종</span></h3>' +
              '<div class="rost-grid">' + grp.list.map(function (c) {
                var lv = cardLv(c.id), en = enhLevel(c.id);
                var sup = (window.GachaEngine && E.equippedSupporter) ? E.equippedSupporter(state, c.id) : null;
                var btTip = '';
                try { if (window.GachaBT) btTip = ' · 돌파 ' + GachaBT.titleOf(c) + ' (' + lv + '/10)'; } catch (e) {}
                return '<button class="rost-tile" type="button" data-rost="' + esc(c.id) + '" style="--g:' + meta.color + '" title="' + esc(c.name + btTip) + '">' +
                  '<span class="rost-art" data-rost-art="' + esc(c.id) + '"></span>' +
                  '<span class="rost-grade">' + esc(c.grade) + '</span>' +
                  (ownedCount(c.id) > 1 ? '<span class="rost-cnt">×' + fmt(ownedCount(c.id)) + '</span>' : '') +
                  '<b class="rost-name">' + esc(c.name) + '</b>' +
                  '<span class="rost-meta">' +
                    '<em class="rost-lvbadge">Lv.' + lv + '</em>' +
                    '<em class="rost-enhbadge' + (en >= ENH_MAX ? ' is-max' : '') + '">' + (en >= ENH_MAX ? 'MAX' : '+' + en) + '</em>' +
                    (enhMap[c.id] ? '<i class="rost-can">강화</i>' : '') +
                    (sup ? '<i class="rost-sup" title="' + esc(sup.name) + ' 장착">' + ico('warp') + ' 파트너</i>' : '') +
                  '</span>' +
                '</button>';
              }).join('') + '</div>' +
            '</section>';
          }).join('')
        : '<div class="enh-empty"><b>' + ico('card') + ' 아직 보유한 카드가 없어요</b>' +
          '<p>도약에서 카드를 뽑으면 여기에 <b>티어 순서</b>로 모여요. 뽑은 카드를 눌러 바로 <b>레벨업 · 강화 · 파트너 장착</b>을 할 수 있습니다.</p>' +
          '<button class="solid-btn" type="button" data-rost-warp="1">' + ico('warp') + ' 도약하러 가기</button></div>') +
      '</div>';

    $$('[data-rost-art]', body).forEach(function (host) {
      var c = E.BY_ID[host.getAttribute('data-rost-art')];
      if (c) mountArt(host, c);
    });
    $$('[data-jump]', body).forEach(function (b) {
      b.addEventListener('click', function () {
        var g = b.getAttribute('data-jump');
        var sec = body.querySelector('[data-tier="' + g + '"]');
        var sc = body.querySelector('.rost-scroll');
        if (!sec) return;
        if (window.Sound && window.Sound.ui) window.Sound.ui('tab');
        try {
          if (sc) sc.scrollTo({ top: Math.max(0, sec.offsetTop - sc.offsetTop - 6), behavior: 'smooth' });
          else sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
        } catch (e) { sec.scrollIntoView(); }
      });
    });
    $$('[data-rost]', body).forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-rost');
        if (!id) return;
        if (window.Sound && window.Sound.ui) window.Sound.ui('tap');
        openCardDetail(id, 'enhance', 'roster');
      });
    });
    var warpBtn = $('[data-rost-warp]', body);
    if (warpBtn) warpBtn.addEventListener('click', function () {
      closeModal();
      showWarp('pickup');
    });
  }

  function renderCollection(body) {
    var s = E.computeStats(state);
    if (colFilter !== 'all' && (!s.perGrade[colFilter] || !s.perGrade[colFilter].total)) colFilter = 'all';
    var rep = E.representativeCard(state);
    var repId = rep ? rep.id : null;
    var supIds = supOwnedIds();
    var enhList = enhanceableList();
    var enhMap = {};
    enhList.forEach(function (c) { enhMap[c.id] = 1; });

    var kindDefs = [
      ['all', ico('book') + ' 전체', s.ownedCount + '/' + s.totalCards],
      ['char', ico('card') + ' 캐릭터', s.ownedCount + '종'],
      ['partner', ico('warp') + ' 파트너', supIds.length + '종'],
      ['enh', ico('bolt') + ' 강화가능', enhList.length + '종']
    ];
    var kindTabs = '<div class="col-kinds" role="tablist" aria-label="도감 분류">' + kindDefs.map(function (t) {
      return '<button class="col-kind' + (colKind === t[0] ? ' is-on' : '') + '" type="button" role="tab" aria-selected="' + (colKind === t[0]) + '" data-ck="' + t[0] + '">' +
        '<span>' + t[1] + '</span><i>' + t[2] + '</i></button>';
    }).join('') + '</div>';

    var chips = '<button class="chip ' + (colFilter === 'all' ? 'is-on' : '') + '" type="button" data-f="all">전체 등급</button>';
    ORDER.slice().reverse().forEach(function (g) {
      var pg = s.perGrade[g];
      if (!pg || !pg.total) return;
      chips += '<button class="chip ' + gradeClass(g) + ' ' + (colFilter === g ? 'is-on' : '') + '" type="button" data-f="' + g + '" style="--g:' + META[g].color + '">' +
        '<span style="color:' + META[g].color + ';font-family:var(--font-disp);font-weight:900">' + g + '</span> <span class="cnt">' + pg.owned + '/' + pg.total + '</span></button>';
    });

    var sortOpts = [['grade', '등급순'], ['lv', '레벨 높은순'], ['enh', '강화 높은순'], ['count', '보유 많은순'], ['name', '이름순']].map(function (o) {
      return '<option value="' + o[0] + '"' + (colSort === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
    }).join('');

    body.innerHTML =
      '<div class="col-progress"><span>도감 완성도 <b style="color:#fff">' + Math.round(s.ownedCount / s.totalCards * 100) + '%</b></span>' +
        '<span class="bar"><i style="width:' + (s.ownedCount / s.totalCards * 100) + '%"></i></span>' +
        '<span>' + s.ownedCount + ' / ' + s.totalCards + '</span></div>' +
      capBarHtml(ownedTotal()) +
      kindTabs +
      '<div class="col-filterbar">' +
        '<div class="col-filters">' + chips + '</div>' +
        '<label class="col-sortwrap"><span>' + ico('refresh') + ' 정렬</span><select id="colSort" aria-label="정렬">' + sortOpts + '</select></label>' +
      '</div>' +
      '<div class="col-tools">' +
        '<button class="ghost-btn sm" id="colEnh" type="button">' + ico('bolt') + ' 카드 강화 (' + fmt(enhList.length) + ')</button>' +
        '<button class="ghost-btn sm" id="colDis" type="button">' + ico('recycle') + ' 중복 일괄 분해</button>' +
        '<span class="col-hint">카드를 누르면 <b>강화 · 레벨업 · 파트너 · 분해</b> 탭이 열려요</span>' +
      '</div>' +
      '<div class="col-content"></div>';

    var content = $('.col-content', body);

    /* 파트너 목록 */
    var supList = supIds.map(function (sid) { return E.supporterById(sid); }).filter(function (sp) {
      return sp && (colFilter === 'all' || sp.grade === colFilter);
    });
    if (colKind === 'all' || colKind === 'partner') {
      if (supList.length) {
        content.insertAdjacentHTML('beforeend', colPartnerSectionHtml(supList, colKind === 'all'));
      } else if (colKind === 'partner') {
        content.insertAdjacentHTML('beforeend',
          '<div class="enh-empty"><b>' + ico('warp') + ' 보유한 파트너가 없어요</b>' +
          '<p>파트너는 <b>' + ico('warp') + ' 파트너 뽑기</b>에서 SSS+ 등장 시 나와요. 모은 파트너는 여기서 한눈에 보고 카드에 장착할 수 있어요.</p>' +
          (colFilter !== 'all' ? '<button class="ghost-btn" type="button" data-f="all">전체 등급 보기</button>' : '') + '</div>');
      }
    }

    /* 캐릭터 목록 */
    if (colKind !== 'partner') {
      var cards = [];
      ORDER.slice().reverse().forEach(function (g) {
        if (colFilter !== 'all' && colFilter !== g) return;
        (E.BY_GRADE[g] || []).forEach(function (c) {
          if (colKind === 'char' && !ownedCount(c.id)) return;
          if (colKind === 'enh' && !enhMap[c.id]) return;
          cards.push(c);
        });
      });
      if (colSort !== 'grade') cards = colSortCards(cards);
      if (cards.length) {
        var grid = document.createElement('div');
        grid.className = 'col-grid';
        var lastG = null;
        cards.forEach(function (c) {
          if (colSort === 'grade' && c.grade !== lastG) {
            lastG = c.grade;
            var allInG = E.BY_GRADE[c.grade] || [];
            var ownInG = allInG.filter(function (x) { return state.owned[x.id]; }).length;
            var gt = document.createElement('div');
            gt.className = 'col-group-title ' + gradeClass(c.grade);
            gt.style.setProperty('--g', META[c.grade].color);
            gt.innerHTML = esc(c.grade) + ' · ' + ownInG + '/' + allInG.length;
            grid.appendChild(gt);
          }
          grid.appendChild(colTileEl(c, repId));
        });
        content.appendChild(grid);
      } else {
        content.insertAdjacentHTML('beforeend', colKind === 'enh'
          ? '<div class="enh-empty"><b>' + ico('bolt') + ' 지금 바로 강화할 수 있는 카드가 없어요</b><p>같은 카드가 <b>2장 이상</b> 모이면 여기에 표시돼요. 카드를 눌러 <b>레벨업</b>도 올려 보세요!</p></div>'
          : '<div class="enh-empty"><b>' + ico('card') + ' 해당 등급의 보유 카드가 없어요</b><p>다른 등급을 골라 보거나 뽑기로 카드를 모아 보세요.</p>' + (colFilter !== 'all' ? '<button class="ghost-btn" type="button" data-f="all">전체 등급 보기</button>' : '') + '</div>');
      }
    }

    /* ── 바인딩 ── */
    var colEnh = $('#colEnh', body);
    if (colEnh) colEnh.addEventListener('click', function () { openEnhance('enhance'); });
    var colDis = $('#colDis', body);
    if (colDis) colDis.addEventListener('click', function () { openEnhance('dismantle'); });
    $$('[data-ck]', body).forEach(function (b) {
      b.addEventListener('click', function () {
        if (colKind === b.dataset.ck) return;
        colKind = b.dataset.ck;
        if (window.Sound) window.Sound.ui('tab');
        var sc = modalBody.scrollTop; refreshModal(); modalBody.scrollTop = sc;
      });
    });
    $$('[data-f]', body).forEach(function (b) {
      b.addEventListener('click', function () { colFilter = b.dataset.f; refreshModal(); });
    });
    var sortSel = $('#colSort', body);
    if (sortSel) sortSel.addEventListener('change', function () { colSort = sortSel.value; refreshModal(); });
    $$('[data-col-open]', body).forEach(function (el) {
      if (!el.dataset.colOpen) return;
      el.addEventListener('click', function (ev) { ev.stopPropagation(); openCardDetail(el.dataset.colOpen); });
    });
    $$('[data-col-sup]', body).forEach(function (el) {
      el.addEventListener('click', function () { openSupporterBox(); });
    });
    $$('[data-colsupbox]', body).forEach(function (el) {
      el.addEventListener('click', function () { openSupporterBox(); });
    });
    $$('.rep-btn[data-rep]', body).forEach(function (b) {
      b.addEventListener('click', function (ev) {
        ev.stopPropagation();
        var id = b.dataset.rep;
        if (!id || !state.owned[id]) return;
        if (state.representative === id) {
          state.representative = null;
          toast('대표 아이템을 자동 선택(최고 등급)으로 되돌렸어요.');
          logActivity('rep', '★ 대표 아이템을 자동 선택(최고 등급)으로 되돌림', { card: E.BY_ID[id].name, grade: E.BY_ID[id].grade });
        } else {
          state.representative = id;
          ensureAchState();
          state.achievementStats.representativeSet = 1;
          toast('★ ' + E.BY_ID[id].name + ' — 대표 아이템으로 설정했어요!', 'gold');
          logActivity('rep', '★ 대표 아이템을 ' + E.BY_ID[id].grade + ' ' + E.BY_ID[id].name + '으로 변경', { card: E.BY_ID[id].name, grade: E.BY_ID[id].grade });
        }
        saveState();
        refreshModal();
        renderStatus();
      });
    });
  }

  /* ══════════════════════════════════════════════════════════════════════
     📦 보유 카드 200장 상한 · ⚡ 카드 강화(+10) · ♻️ 카드 분해(<i class="jade" aria-hidden="true"></i>)
     · 보유 카드 = state.owned 의 모든 수량 합 (중복 포함)
     · 강화 = 같은 카드 중복 1장을 소모해 +1 (원본 1장은 항상 남음, 최대 +10)
     · 분해 = 카드 1장 → 등급별 <i class="jade" aria-hidden="true"></i> (1장뿐인 카드도 경고 후 분해 가능)
     ====================================================================== */
  var CARD_CAP = CFG.cardCap || 200;
  var ENH_MAX = CFG.enhanceMax || 10;
  var DISMANTLE_GEMS = CFG.dismantleGems || { 'E': 2, 'D': 4, 'C': 7, 'B': 10, 'A': 15, 'S': 25, 'SS': 45, 'SSS': 80, 'SSS+': 150 };
  var CARD_CAP_MSG = ico('box') + ' 보유 카드가 200장을 넘어 더 이상 뽑을 수 없어요! 도감에서 카드를 강화하거나 분해해 주세요.';

  function ownedTotal() { return E.ownedTotal(state); }
  function ownedCount(id) { return Math.max(0, Math.floor(Number((state.owned || {})[id]) || 0)); }
  function enhLevel(id) {
    var lv = Math.floor(Number((state.enhances || {})[id]) || 0);
    return Math.max(0, Math.min(ENH_MAX, lv));
  }
  function gemsFor(card) { return (card && DISMANTLE_GEMS[card.grade]) || 0; }

  /* ── 📈 카드 레벨 (Lv.1 ~ Lv.60) ────────────────────────────────────────
   *  · 상점 ✨ 별빛 잔광에서 산 🧪 레벨업 물약으로 카드마다 경험치를 쌓아 레벨을 올립니다
   *  · 레벨 1당 HP +1.5% · 공격 +1.2% · 방어 +1.0% (기존 ⚡중복 강화 +0~+10 과 따로 더해짐)
   *  · state.cardLevels / state.cardExp 에 서버 저장 · 배틀·파티·친구 대전 스탯에 그대로 반영 */
  var CARD_LV_MAX = CFG.cardLevelMax || 60;   // 📈 카드 레벨 최대 Lv.60
  var LV_GAIN = { hp: 0.015, atk: 0.012, def: 0.010 };   // 레벨 1당 상승률 (기본값 대비)
  function cardLv(id) {
    var v = Math.floor(Number((state.cardLevels || {})[id]) || 0);
    return Math.max(1, Math.min(CARD_LV_MAX, v || 1));
  }
  function cardExp(id) { return Math.max(0, Math.floor(Number((state.cardExp || {})[id]) || 0)); }
  /** 다음 레벨까지 필요한 경험치 — 앞 구간은 가볍고 뒤로 갈수록 무거워짐 (1→60 총 6,372) */
  function lvNeed(lv) { return lv >= CARD_LV_MAX ? 0 : 50 + 2 * Math.max(0, lv - 1); }
  function lvProgress(id) {
    var lv = cardLv(id), need = lvNeed(lv), have = cardExp(id);
    return { lv: lv, need: need, have: Math.min(have, need || have), pct: need ? Math.min(100, Math.round(have / need * 100)) : 100, max: lv >= CARD_LV_MAX };
  }

  /* ── SSS+ 성능 차등 ─────────────────────────────────────────────────
   *  한정 픽업 SSS+ & 상시 SSS+ (bannerRole 'standard' — 북부대공의 반려늑대) = 100% 동급 최강
   *  픽뚫 SSS+ (그 외 offBanner — 공주 · sssp_off_01~06) = 88% — 한정/상시보다는 약하지만
   *  SSS · SS · S 보다 HP·공격·방어·스킬 위력이 모두 확실히 높습니다 (v3.29 밸런스 상향) */
  function ssspRoleOf(card) {
    if (!card || card.grade !== 'SSS+') return 'pickup';
    if (!(E.offBannerFor ? E.offBannerFor(card) : card.offBanner)) return 'pickup';
    return (card.bannerRole === 'standard') ? 'standard' : 'pikddul';
  }
  function ssspStatMul(card) {
    /* 픽뚫 SSS+ 는 픽업·상시 SSS+ 의 75% — 픽업을 뽑는 의미가 남도록 확실한 격차 */
    return ssspRoleOf(card) === 'pikddul' ? 0.75 : 1;
  }
  function roleBadgeHtml(card, extraCls) {
    var r = ssspRoleOf(card);
    if (r === 'pickup') return '';
    var cls = 'role-badge ' + r + (extraCls ? ' ' + extraCls : '');
    if (r === 'standard') return '<span class="' + cls + '" title="상시 SSS+ — 한정 픽업 SSS+ 와 동급(100%)">상시</span>';
    return '<span class="' + cls + '" title="픽뚫 SSS+ — 한정·상시 SSS+의 75% · 돌파 효율도 72% (픽업 SSS+를 넘지 못합니다)">픽뚫 · 스탯 -25%</span>';
  }
  /** 🛡️ 포지션 배지 (딜러 · 섭딜 · 서포터 · 힐러) — js/party.js 가 자동 배정/관리자 지정값 계산 */
  function posBadgeHtml(card, extraCls) {
    if (!card || !window.GachaParty) return '';
    return GachaParty.badge(card, extraCls);
  }
  /* ══════════════════════════════════════════════════════════════════════
   *  ⭐ 한정/복각 SSS+ 특급 스킬 · ✨ 중첩(강화) 해금 능력 (v3.29)
   * ------------------------------------------------------------------
   *  · 상시(픽뚫)가 아닌 SSS+ = 현재 픽업(한정) 또는 복각 지정 카드
   *  · 특급 효과: 적 다음 공격 1회 완전 무시 / 방어 관통 / 확정 치명타 / 피해 반사
   *  · 중첩 +1 · +2 · +4 · +6 에서 성혼 능력이 해금되어 실제 배틀에 적용됩니다
   * ================================================================== */
  var LIMIT_SSSP_PERKS = {
    sssp_01:    { name: '천재의 통찰',   icon: ico('book'), desc: '고유 스킬 사용 시 적의 다음 공격을 1회 완전 무시', perk: { ignoreNext: 1 } },
    sssp_02:    { name: '반려의 맹세',   icon: ico('beast'), desc: '고유 스킬 피해가 방어력을 40% 관통하고, 가한 피해의 25%를 회복', perk: { pierce: 0.4, leech: 0.25 } },
    sssp_vid_01:{ name: '무대의 주인공', icon: ico('mic'), desc: '고유 스킬이 확정 치명타(×1.5)로 터지고, 피격 시 받은 피해의 25%를 되돌려줍니다', perk: { crit: 1, reflect: 0.25 } }
  };
  var LIMIT_SSSP_DEFAULT = {
    name: '광휘의 가호', icon: ico('pickup'),
    desc: '고유 스킬 사용 시 적의 다음 공격을 1회 완전 무시하고, 스킬 피해가 방어력을 25% 관통',
    perk: { ignoreNext: 1, pierce: 0.25 }
  };
  /** 상시(픽뚫)가 아닌 SSS+ 인가 — 현재 픽업(한정) 또는 복각 지정 카드 */
  function isLimitSssp(card) {
    if (!card || card.grade !== 'SSS+') return false;
    if (typeof ssspRoleOf === 'function' && ssspRoleOf(card) === 'pickup') return true;
    var rr = (E.rerunCard && E.rerunCard()) || null;
    return !!(rr && rr.id === card.id);
  }
  /** 카드의 특급 효과 (한정/복각 SSS+ 전용) */
  function limitPerkOf(card) {
    if (!isLimitSssp(card)) return null;
    var base = LIMIT_SSSP_PERKS[card.id] || LIMIT_SSSP_DEFAULT;
    return { name: base.name, icon: base.icon, desc: base.desc, perk: base.perk };
  }
  /* ✨ 중첩(강화) 해금 능력 — +1 / +2 / +4 / +6 */
  var DUPE_UNLOCKS = [
    { lv: 1, icon: ico('swirl'), name: '전투 개시', desc: '전투 시작 시 기(SP) +25 · 최대 HP 12% 보호막' },
    { lv: 2, icon: ico('pickup'), name: '스킬 후 무적', desc: '고유 스킬 발동 시 적의 다음 공격 1회 완전 무시' },
    { lv: 4, icon: ico('fire'), name: '매 턴 추격', desc: '턴 종료마다 최대 HP 6% 회복 + 공격력 12% 추가 피해' },
    { lv: 6, icon: ico('orb'), name: '불사 부활', desc: 'HP 0 순간 1회 HP 15%로 부활 + 기 50 즉시 충전' }
  ];
  function dupeUnlockedList(lv) {
    return DUPE_UNLOCKS.map(function (u) {
      return { lv: u.lv, icon: u.icon, name: u.name, desc: u.desc, on: lv >= u.lv };
    });
  }
  /** 카드 상세 · 강화용 특급/중첩 HTML */
  function ssspPerksHtml(card, lv) {
    if (!card || card.grade !== 'SSS+') return '';
    var perk = limitPerkOf(card);
    var list = dupeUnlockedList(lv);
    var head = perk
      ? '<div class="cd-limit"><b>' + ico('pickup') + ' 한정 SSS+ 특급</b> <i>' + perk.icon + ' ' + esc(perk.name) + '</i>' +
          '<p>' + esc(perk.desc) + '</p></div>'
      : '<div class="cd-limit is-std"><b>' + ico('pickup') + ' SSS+ 특급</b><p>상시(픽뚫) SSS+ 는 특급 효과 대신 강력한 기본 능력과 아래 중첩 능력만 적용됩니다.</p></div>';
    var rows = list.map(function (u) {
      return '<li class="' + (u.on ? 'is-on' : 'is-off') + '">' +
        '<span class="du-ic">' + (u.on ? ico('sparkle') : ico('lock')) + '</span>' +
        '<span class="du-tx"><b>' + u.icon + ' ' + esc(u.name) + '</b><i>' + esc(u.desc) + '</i></span>' +
        '<span class="du-lv">' + (u.on ? '해금됨' : '+' + u.lv + '강 해금') + '</span>' +
      '</li>';
    }).join('');
    return head + '<ul class="cd-dupe" aria-label="중첩 해금 능력">' + rows + '</ul>';
  }
  function canEnhance(id) { return ownedCount(id) >= 2 && enhLevel(id) < ENH_MAX; }
  function enhanceableList() {
    return E.POOL.filter(function (c) { return !c.deleted && canEnhance(c.id); })
      .sort(function (a, b) {
        return rank(b.grade) - rank(a.grade) || a.name.localeCompare(b.name);
      });
  }
  function enhanceableCount() { return enhanceableList().length; }
  function maxEnhanceList() {
    return E.POOL.filter(function (c) { return !c.deleted && ownedCount(c.id) > 0 && enhLevel(c.id) >= ENH_MAX; });
  }
  /** 강화 후 배틀 스탯 미리보기 (중복 1장 소모 · 강화 +1 반영) */
  function enhancePreview(card, lv) {
    var own = ownedCount(card.id);
    return {
      before: Battle.stats(card.grade, own, 1, lv, card),
      after: Battle.stats(card.grade, Math.max(1, own - 1), 1, lv + 1, card)
    };
  }
  function statDeltaRow(label, icon, a, b) {
    var d = b - a;
    return '<span class="cd-stat"><i>' + icon + ' ' + label + '</i><b>' + fmt(a) + '</b>' +
      (d > 0 ? '<em class="up">→ ' + fmt(b) + ' (+' + fmt(d) + ')</em>' : '') + '</span>';
  }

  /** 📦 보유 카드 N / 200 미터 (상단 상태 영역 · 모달 공용) */
  function capBarHtml(tot) {
    var n = (tot == null) ? ownedTotal() : tot;
    var own = isOwner();
    var cls = own ? ' is-owner' : (n >= CARD_CAP ? ' is-full' : (n >= CARD_CAP * 0.9 ? ' is-warn' : ''));
    return '<div class="cap-bar' + cls + '">' +
      '<span class="cbar-txt">' + ico('box') + ' 보유 카드 <b>' + fmt(n) + '</b> / ' + CARD_CAP + '</span>' +
      '<span class="cbar-track"><i style="width:' + Math.min(100, n / CARD_CAP * 100).toFixed(1) + '%"></i></span>' +
      '<span class="cbar-state">' + (own ? ico('crown') + ' 무제한' : (n >= CARD_CAP ? '가득 참 · 강화/분해 필요' : (n >= CARD_CAP * 0.9 ? '거의 가득!' : ''))) + '</span>' +
    '</div>';
  }

  function renderCapMeter() {
    var tot = ownedTotal();
    var own = isOwner();
    var host = $('#capMeter');
    if (host) {
      var n = Math.round(tot / CARD_CAP * 100);
      host.className = 'cap-meter' + (own ? ' is-owner' : (tot >= CARD_CAP ? ' is-full' : (tot >= CARD_CAP * 0.9 ? ' is-warn' : '')));
      host.innerHTML =
        '<span class="cm-txt">' + ico('box') + ' 보유 카드 <b>' + fmt(tot) + '</b> / ' + CARD_CAP + '</span>' +
        '<span class="cm-track"><i style="width:' + Math.min(100, n) + '%"></i></span>' +
        '<span class="cm-state">' + (own ? ico('crown') + ' 무제한' : (tot >= CARD_CAP ? '가득 참 · 강화/분해 필요' : (tot >= CARD_CAP * 0.9 ? '거의 가득!' : ''))) + '</span>';
    }
    var pr = document.querySelector('.pull-row');
    if (pr) pr.classList.toggle('is-cap', !own && tot >= CARD_CAP);
    updateEnhBadge();
  }

  /** ⚡ 카드 강화 버튼 배지 — 지금 강화할 수 있는 카드 종류 수 */
  function updateEnhBadge() {
    var n = auth.user ? enhanceableCount() : 0;
    var dot = $('#enhDot');
    if (dot) {
      dot.hidden = !(n > 0);
      dot.textContent = n > 99 ? '99+' : String(n || 0);
    }
    var btn = $('#btnEnhance');
    if (btn) btn.classList.toggle('has-enh', n > 0);
  }

  /* ── 📦 뽑기 차단 안내 ───────────────────────────────────────────────── */
  function showCardCapModal() {
    var tot = ownedTotal();
    openModal('capblock', ico('box') + ' 보유 카드 200장 한도', function (body) {
      body.innerHTML =
        '<div class="cap-block">' +
          '<div class="cb-ico" aria-hidden="true">' + ico('box') + '</div>' +
          '<p class="cb-msg">' + CARD_CAP_MSG + '</p>' +
          capBarHtml(tot) +
          '<p class="cb-tip">' + ico('bulb') + ' <b>' + ico('bolt') + ' 같은 카드끼리 강화</b>하면 중복 1장이 소모되고, <b>' + ico('recycle') + ' 분해</b>하면 <i class="jade" aria-hidden="true"></i> 은하옥을 받아 자리가 비워져요. (200장 미만이 되면 다시 뽑을 수 있어요!)</p>' +
          '<div class="cb-actions">' +
            '<button class="solid-btn" id="cbEnh" type="button">' + ico('bolt') + ' 카드 강화 · ' + ico('recycle') + ' 분해</button>' +
            '<button class="ghost-btn" id="cbCol" type="button">' + ico('book') + ' 도감 열기</button>' +
          '</div>' +
        '</div>';
      var goEnh = $('#cbEnh', body);
      if (goEnh) goEnh.addEventListener('click', function () { openEnhance('enhance'); });
      var goCol = $('#cbCol', body);
      if (goCol) goCol.addEventListener('click', function () { openModal('collection', ico('book') + ' 도감 · 보유 현황', renderCollection); });
    });
    toast(CARD_CAP_MSG, 'warn');
  }

  /* ── ⚡ 강화 · ♻️ 분해 실행 ───────────────────────────────────────────── */
  function enhanceCard(id) {
    var card = E.BY_ID[id];
    if (!card || !canEnhance(id)) return false;
    var lv = enhLevel(id);
    var own = ownedCount(id);
    state.owned[id] = own - 1;
    if (!state.enhances || typeof state.enhances !== 'object') state.enhances = {};
    state.enhances[id] = lv + 1;
    state.updatedAt = Date.now();
    if (window.Sound) window.Sound.ui('on');
    saveState({ immediate: true });
    logActivity('enhance', '⚡ ' + card.grade + ' ' + card.name + ' +' + (lv + 1) + ' 강화 (중복 1장 소모 · 보유 ×' + state.owned[id] + ')',
      { card: card.name, grade: card.grade, level: lv + 1, owned: state.owned[id] });
    renderStatus();
    var st = Battle.stats(card.grade, state.owned[id], 1, lv + 1, card);
    toast('⚡ ' + card.name + ' +' + (lv + 1) + ' 강화! · ❤️ ' + fmt(st.hp) + ' · ⚔️ ' + fmt(st.atk) + ' · 🛡️ ' + fmt(st.def), 'gold');
    bpBump('grow', 1);   // 🎖️ 배틀패스 일일 미션 — 카드 강화·레벨업 1회
    bpBump('wgrow', 1);  // 🎖️ 배틀패스 주간 미션 — 강화·레벨업 5회
    return true;
  }

  /** ⚡ 중복 일괄 강화 — 강화 가능한 모든 카드를 중복으로 최대 +10까지 한 번에 (원본 1장은 항상 보존) */
  async function bulkEnhanceAll() {
    var list = enhanceableList();
    if (!list.length) { toast('지금 일괄 강화할 카드가 없어요. (같은 카드 2장 이상 필요)', 'warn'); return null; }
    var plan = [];
    var totalLv = 0, totalDup = 0;
    list.forEach(function (c) {
      var own = ownedCount(c.id), lv = enhLevel(c.id);
      var can = Math.min(ENH_MAX - lv, Math.max(0, own - 1));
      if (can <= 0) return;
      plan.push({ id: c.id, card: c, from: lv, to: lv + can, dup: can });
      totalLv += can; totalDup += can;
    });
    if (!plan.length) { toast('지금 일괄 강화할 카드가 없어요.', 'warn'); return null; }
    var okBulk = await appConfirm({
      title: '중복 일괄 강화', icon: ico('bolt'), tone: 'gold',
      message: '· 대상 카드: ' + plan.length + '종\n· 소모 중복: ' + fmt(totalDup) + '장\n· 총 강화: +' + fmt(totalLv) + '강 (최대 +' + ENH_MAX + '강까지)\n· 원본 1장은 항상 남습니다\n\n지금 바로 진행할까요?',
      confirmLabel: '일괄 강화', cancelLabel: '취소'
    });
    if (!okBulk) return null;
    plan.forEach(function (p) {
      state.owned[p.id] = Math.max(1, ownedCount(p.id) - p.dup);
      if (!state.enhances || typeof state.enhances !== 'object') state.enhances = {};
      state.enhances[p.id] = p.to;
    });
    state.updatedAt = Date.now();
    if (window.Sound) window.Sound.ui('on');
    saveState({ immediate: true });
    renderStatus();
    var top = plan.slice().sort(function (a, b) { return rank(b.card.grade) - rank(a.card.grade) || b.to - a.to; }).slice(0, 4)
      .map(function (p) { return p.card.name + ' +' + p.to; }).join(' · ');
    logActivity('enhance', '⚡ 중복 일괄 강화 — ' + plan.length + '종 · 총 +' + totalLv + '강 (중복 ' + totalDup + '장 소모)',
      { cards: plan.length, levels: totalLv, dup: totalDup, top: top });
    toast('⚡ 일괄 강화 완료! ' + plan.length + '종 · 총 +' + fmt(totalLv) + '강 (중복 ' + fmt(totalDup) + '장 소모) — ' + top, 'gold');
    if (currentModal && currentModal.id === 'enhance') refreshEnhance();
    return { kinds: plan.length, levels: totalLv, dup: totalDup };
  }

  function dismantleCards(id, count) {
    var card = E.BY_ID[id];
    var own = ownedCount(id);
    if (!card || !own) return 0;
    var n = Math.min(own, Math.max(1, Math.floor(count || 1)));
    var gems = gemsFor(card) * n;
    state.owned[id] = own - n;
    if (state.owned[id] <= 0) {
      delete state.owned[id];
      if (state.enhances) delete state.enhances[id];
    }
    if (state.representative === id && !state.owned[id]) state.representative = null;
    state.gems = (state.gems || 0) + gems;
    ensureAchState();
    state.achievementStats.dismantled = Math.max(0, Math.floor(Number(state.achievementStats.dismantled) || 0)) + n;
    state.updatedAt = Date.now();
    return gems;
  }

  async function doDismantleOne(id) {
    var card = E.BY_ID[id];
    var own = ownedCount(id);
    if (!card || !own) return;
    var g = gemsFor(card);
    if (own === 1) {
      var ok = await appConfirm({
        title: '마지막 1장 분해', icon: ico('recycle'), tone: 'danger',
        message: '「' + card.name + '」은(는) 1장뿐이에요.\n분해하면 도감에서 사라지고 강화 +' + enhLevel(id) + '도 초기화돼요.\n그래도 분해해서 은하옥 ' + g + '을(를) 받을까요?',
        confirmLabel: '분해하기', cancelLabel: '취소'
      });
      if (!ok) return;
    }
    var got = dismantleCards(id, 1);
    if (window.Sound) window.Sound.ui('off');
    saveState({ immediate: true });
    logActivity('dismantle', '♻️ ' + card.grade + ' ' + card.name + ' 1장 분해 · 은하옥 +' + fmt(got) + ' (보유 ×' + ownedCount(id) + ')',
      { card: card.name, grade: card.grade, count: 1, gems: got, owned: ownedCount(id) });
    renderStatus();
    toast('♻️ ' + card.name + ' 1장 분해 · 은하옥 +' + fmt(got), 'gold');
    if (currentModal && currentModal.id === 'enhance') refreshEnhance();
    else if (currentModal && currentModal.id === 'carddetail') {
      if (ownedCount(id) > 0) refreshModal();
      else openModal('collection', ico('book') + ' 도감 · 보유 현황', renderCollection);
    }
    else if (currentModal && currentModal.id === 'collection') refreshModal();
  }

  async function doDismantleDupes() {
    var total = 0, gems = 0;
    E.POOL.forEach(function (c) {
      var n = ownedCount(c.id);
      if (!c.deleted && n > 1) { total += n - 1; gems += (n - 1) * gemsFor(c); }
    });
    if (!total) { toast('분해할 중복 카드가 없어요. (모든 카드가 1장씩이에요)', 'warn'); return; }
    var ok = await appConfirm({
      title: '중복 일괄 분해', icon: ico('recycle'), tone: 'danger',
      message: '중복 카드 ' + fmt(total) + '장을 일괄 분해할까요?\n· 카드마다 1장씩은 그대로 남습니다. (강화 레벨 유지)\n· 예상 획득 은하옥 ' + fmt(gems),
      confirmLabel: '일괄 분해', cancelLabel: '취소'
    });
    if (!ok) return;
    E.POOL.forEach(function (c) {
      var n = ownedCount(c.id);
      if (!c.deleted && n > 1) dismantleCards(c.id, n - 1);
    });
    if (window.Sound) window.Sound.ui('off');
    saveState({ immediate: true });
    logActivity('dismantle', '♻️ 중복 카드 ' + fmt(total) + '장 일괄 분해 · 은하옥 +' + fmt(gems) + ' (보유 ' + fmt(ownedTotal()) + '장)',
      { count: total, gems: gems, owned: ownedTotal() });
    renderStatus();
    toast('♻️ 중복 ' + fmt(total) + '장 분해 완료 · 은하옥 +' + fmt(gems), 'gold');
    if (currentModal && currentModal.id === 'enhance') refreshEnhance();
    else if (currentModal && currentModal.id === 'collection') refreshModal();
  }

  /* ── ⚡ 카드 강화 & ♻️ 분해 전용 모달 ─────────────────────────────────── */
  var enhTab = 'enhance';
  function openEnhance(tab) {
    if (!auth.user) { showGate(); return; }
    enhTab = (tab === 'dismantle') ? 'dismantle' : 'enhance';
    openModal('enhance', ico('bolt') + ' 카드 강화 · ' + ico('recycle') + ' 카드 분해', renderEnhance);
  }
  function refreshEnhance() {
    if (!currentModal || currentModal.id !== 'enhance') return;
    var sc = modalBody.scrollTop;
    refreshModal();
    modalBody.scrollTop = sc;
  }
  function thumbHtml(card) {
    var srcs = (card.mediaType === 'video') ? [] : artSources(card);
    var src = srcs && srcs[0];
    return '<span class="enh-art' + (src ? ' has-img' : '') + '"' +
      (src ? ' style="background-image:url(&quot;' + String(src).replace(/"/g, '%22') + '&quot;)"' : '') +
      ' aria-hidden="true"><b>' + esc(card.grade) + '</b></span>';
  }
  function enhRowHtml(card) {
    var own = ownedCount(card.id), lv = enhLevel(card.id);
    var pv = enhancePreview(card, lv);
    var a = pv.before, b = pv.after;
    var sk = skillOf(card, lv), skAfter = skillOf(card, Math.min(ENH_MAX, lv + 1));
    return '<div class="enh-row ' + gradeClass(card.grade) + '" style="--g:' + META[card.grade].color + '" data-row="' + esc(card.id) + '">' +
      thumbHtml(card) +
      '<div class="enh-main">' +
        '<div class="enh-name"><span class="enh-g">' + esc(card.grade) + '</span><b>' + esc(card.name) + '</b>' +
          '<i class="enh-x">×' + fmt(own) + '</i><span class="enh-lv2">' + ico('growth') + ' Lv.' + cardLv(card.id) + '</span><span class="enh-lv">' + ico('bolt') + '+' + lv + '</span>' + posBadgeHtml(card, 'sm') + elemBadgeHtml(card, 'sm') + roleBadgeHtml(card, 'sm') + '</div>' +
        '<div class="enh-stats">' +
          '<span>' + ico('heart') + ' ' + fmt(a.hp) + ' → <b>' + fmt(b.hp) + '</b>' + (b.hp > a.hp ? ' <em>+' + fmt(b.hp - a.hp) + '</em>' : '') + '</span>' +
          '<span>' + ico('sword') + ' ' + fmt(a.atk) + ' → <b>' + fmt(b.atk) + '</b>' + (b.atk > a.atk ? ' <em>+' + fmt(b.atk - a.atk) + '</em>' : '') + '</span>' +
          '<span>' + ico('shield') + ' ' + fmt(a.def) + ' → <b>' + fmt(b.def) + '</b>' + (b.def > a.def ? ' <em>+' + fmt(b.def - a.def) + '</em>' : '') + '</span>' +
        '</div>' +
        (sk ? '<div class="enh-skill"><span class="es-nm" title="' + esc(sk.detail) + '">' + sk.icon + ' ' + esc(sk.name) + '</span>' +
          '<span class="es-dim">' + esc(sk.lines[0]) + '</span>' +
          (skAfter && skAfter.head > sk.head ? '<span class="es-up">→ ' + skAfter.head + '%</span>' : '') + '</div>' : '') +
        (function () {
          if (card.grade !== 'SSS+') return '';
          var nxt = null;
          for (var i = 0; i < DUPE_UNLOCKS.length; i++) { if (lv < DUPE_UNLOCKS[i].lv) { nxt = DUPE_UNLOCKS[i]; break; } }
          var on = dupeUnlockedList(lv).filter(function (u) { return u.on; }).length;
          return '<div class="enh-dupe">' + ico('sparkle') + ' 중첩 ' + on + '/' + DUPE_UNLOCKS.length +
            (nxt ? ' · <b>+' + nxt.lv + '강</b> ' + nxt.icon + ' ' + esc(nxt.name) + ' 해금' : ' · <b>모두 해금</b>') + '</div>';
        })() +
      '</div>' +
      '<div class="enh-act">' +
        '<button class="lv-mini-btn" type="button" data-lvopen="' + esc(card.id) + '" title="카드 레벨업">' + ico('growth') + '</button>' +
        '<button class="enh-btn" type="button" data-enh="' + esc(card.id) + '">' + ico('bolt') + ' 강화<br><small>중복 1장</small></button>' +
      '</div>' +
    '</div>';
  }
  function maxRowHtml(card) {
    var own = ownedCount(card.id);
    var st = Battle.stats(card.grade, own, 1, ENH_MAX, card);
    var sk = skillOf(card, ENH_MAX);
    return '<div class="enh-row is-max ' + gradeClass(card.grade) + '" style="--g:' + META[card.grade].color + '">' +
      thumbHtml(card) +
      '<div class="enh-main">' +
        '<div class="enh-name"><span class="enh-g">' + esc(card.grade) + '</span><b>' + esc(card.name) + '</b>' +
          '<i class="enh-x">×' + fmt(own) + '</i><span class="enh-lv max">' + ico('sparkle') + ' MAX +' + ENH_MAX + '</span>' + posBadgeHtml(card, 'sm') + roleBadgeHtml(card, 'sm') + '</div>' +
        '<div class="enh-stats"><span>' + ico('heart') + ' ' + fmt(st.hp) + '</span><span>' + ico('sword') + ' ' + fmt(st.atk) + '</span><span>' + ico('shield') + ' ' + fmt(st.def) + '</span></div>' +
        (sk ? '<div class="enh-skill"><span class="es-nm">' + sk.icon + ' ' + esc(sk.name) + '</span>' +
          '<span class="es-dim">' + esc(sk.lines[0]) + '</span>' : '') +
      '</div>' +
      '<span class="enh-maxnote">남은 중복은<br>분해 추천 ' + ico('recycle') + '</span>' +
    '</div>';
  }

  /** 🌠 강화 창 파트너 장착 도크 — 보유한 모든 카드에 파트너 장착 칸 (S등급 이상 장착 · E~A 잠금 표시) */
  function enhPartnerDockHtml() {
    var owned = E.POOL.filter(function (c) { return !c.deleted && ownedCount(c.id) > 0; })
      .sort(function (a, b) { return rank(b.grade) - rank(a.grade) || a.name.localeCompare(b.name); });
    var supN = supOwnedIds().length;
    var head = '<div class="esp-head">' +
        '<b>' + ico('warp') + ' 파트너 장착</b>' +
        '<span>보유 카드마다 1칸 · <b>S · SS · SSS · SSS+</b> 카드에만 장착할 수 있어요 · 보유 파트너 <b>' + fmt(supN) + '종</b></span>' +
        '<button class="ghost-btn sm" id="espBoxBtn" type="button">' + ico('warp') + ' 내 파트너</button>' +
      '</div>';
    if (!owned.length) {
      return '<div class="enh-sup-dock">' + head +
        '<p class="empty-note">보유 카드가 없어요 — 뽑기로 카드를 모으면 여기서 파트너를 장착할 수 있어요.</p></div>';
    }
    return '<div class="enh-sup-dock">' + head +
      '<div class="esp-list">' + owned.map(function (c) {
        var can = E.canEquipSupporterOn ? E.canEquipSupporterOn(c) : true;
        return '<div class="esp-row' + (can ? '' : ' is-locked') + ' ' + gradeClass(c.grade) + '" style="--g:' + META[c.grade].color + '" data-esp-card="' + esc(c.id) + '">' +
          '<span class="esp-card">' + thumbHtml(c) +
            '<span class="esp-cmain"><span class="esp-cname"><span class="enh-g">' + esc(c.grade) + '</span><b>' + esc(c.name) + '</b></span>' +
              '<span class="esp-cmeta">Lv.' + cardLv(c.id) + (enhLevel(c.id) ? ' · ' + ico('bolt') + '+' + enhLevel(c.id) : '') + ' · ×' + fmt(ownedCount(c.id)) + '</span>' +
            '</span>' +
          '</span>' +
          supporterSlotHtml({ cardId: c.id, cls: 'esp-slot' }) +
        '</div>';
      }).join('') + '</div></div>';
  }

  function renderEnhance(body) {
    if (!auth.user) { body.innerHTML = '<p class="empty-note">로그인하면 카드 강화·분해를 쓸 수 있어요.</p>'; return; }
    var tot = ownedTotal();
    var enhN = enhanceableCount();
    var dupTotal = 0, dupGems = 0, ownedKinds = 0;
    E.POOL.forEach(function (c) {
      if (c.deleted) return;
      var n = ownedCount(c.id);
      if (!n) return;
      ownedKinds += 1;
      if (n > 1) { dupTotal += n - 1; dupGems += (n - 1) * gemsFor(c); }
    });

    var tabs =
      '<div class="enh-tabs" role="tablist" aria-label="카드 강화 · 레벨업 · 분해">' +
        '<button class="enh-tab' + (enhTab === 'enhance' ? ' is-on' : '') + '" type="button" role="tab" aria-selected="' + (enhTab === 'enhance') + '" data-etab="enhance">' + ico('bolt') + ' 카드 강화 <i>' + fmt(enhN) + '</i></button>' +
        '<button class="enh-tab' + (enhTab === 'level' ? ' is-on' : '') + '" type="button" role="tab" aria-selected="' + (enhTab === 'level') + '" data-etab="level">' + ico('growth') + ' 레벨업 <i>' + fmt(ownedPotions()) + '</i></button>' +
        '<button class="enh-tab' + (enhTab === 'dismantle' ? ' is-on' : '') + '" type="button" role="tab" aria-selected="' + (enhTab === 'dismantle') + '" data-etab="dismantle">' + ico('recycle') + ' 카드 분해 <i>' + fmt(dupTotal ? dupTotal : 0) + '</i></button>' +
      '</div>';

    var panel = '';
    if (enhTab === 'level') {
      panel = renderLevelTabHtml();
    } else if (enhTab === 'enhance') {
      var list = enhanceableList();
      var maxList = maxEnhanceList();
      panel =
        '<div class="enh-bulk">' +
          '<div class="eb-main"><b>' + ico('bolt') + ' 중복 일괄 강화</b>' +
            '<p>강화 가능한 <b>모든 카드</b>를 중복으로 <b>한 번에 +' + ENH_MAX + '강까지</b> — 원본 1장은 항상 남습니다. (강화 <b>' + fmt(enhN) + '</b>종 대기)</p></div>' +
          '<button class="solid-btn eb-btn" id="enhBulk" type="button"' + (enhN ? '' : ' disabled') + '>' +
            (enhN ? ico('bolt') + ' 일괄 강화 (' + fmt(enhN) + '종)' : '강화할 카드 없음') + '</button>' +
        '</div>' +
        '<div class="enh-guide">' +
          '<b>' + ico('bolt') + ' 카드 강화는 자기 카드랑 똑같은 카드로만 강화할 수 있어</b>' +
          '<p>같은 카드가 <b>2장 이상</b>이면 중복 <b>1장</b>을 소모해 <b>+1</b> 강화(원본 1장은 항상 남아요). 최대 <b>+' + ENH_MAX + '</b>까지 — 강화 <b>+1당 HP +14% · 공격 +11% · 방어 +9%</b> + <b>' + ico('swirl') + ' 고유 스킬 위력 +8% · 3·6·9강마다 지속 턴 +1 · 3강마다 기 소모 -1</b>로 배틀에서 훨씬 강해져요!</p>' +
        '</div>' +
        (list.length
          ? '<p class="enh-sub">강화 가능 <b>' + fmt(list.length) + '</b>종 · 위에서부터 누르면 바로 +1</p>' +
            '<div class="enh-list">' + list.map(enhRowHtml).join('') + '</div>'
          : '<div class="enh-empty">' +
              '<b>지금 바로 강화할 수 있는 카드가 없어요.</b>' +
              '<p>같은 카드가 <b>2장 이상</b> 모이면 여기에 떠요. 뽑기로 중복을 모아 보세요!</p>' +
              '<button class="ghost-btn" type="button" data-ecol="1">' + ico('book') + ' 도감에서 보유 카드 보기</button>' +
            '</div>') +
        (maxList.length
          ? '<p class="enh-sub max">' + ico('sparkle') + ' 최대 강화 (+' + ENH_MAX + ') <b>' + fmt(maxList.length) + '</b>종 · 더는 강화할 수 없어요</p>' +
            '<div class="enh-list">' + maxList.map(maxRowHtml).join('') + '</div>'
          : '');
    } else {
      var rows = E.POOL.filter(function (c) { return !c.deleted && ownedCount(c.id) > 0; })
        .sort(function (a, b) { return rank(b.grade) - rank(a.grade) || ownedCount(b.id) - ownedCount(a.id) || a.name.localeCompare(b.name); });
      panel =
        '<div class="dis-bulk">' +
          '<div class="db-main"><b>' + ico('recycle') + ' 중복 일괄 분해</b>' +
            '<p>모든 카드를 1장씩만 남기고 <b>중복만 한꺼번에</b> 분해해요. (' + ico('bolt') + ' 강화 레벨은 그대로 유지)</p></div>' +
          '<div class="db-nums"><span>중복 <b>' + fmt(dupTotal) + '</b>장</span><span>예상 <b><i class="jade" aria-hidden="true"></i> ' + fmt(dupGems) + '</b></span></div>' +
          '<button class="solid-btn db-btn" id="disAll" type="button"' + (dupTotal ? '' : ' disabled') + '>' +
            (dupTotal ? ico('recycle') + ' 중복 ' + fmt(dupTotal) + '장 일괄 분해 (+<i class="jade" aria-hidden="true"></i> ' + fmt(dupGems) + ')' : '분해할 중복이 없어요') +
          '</button>' +
        '</div>' +
        '<p class="enh-sub">보유 카드 <b>' + fmt(ownedKinds) + '</b>종 · 카드 1장을 분해하면 등급별 <i class="jade" aria-hidden="true"></i>를 받아요</p>' +
        (rows.length
          ? '<div class="enh-list">' + rows.map(function (c) {
              var n = ownedCount(c.id), g = gemsFor(c), lv = enhLevel(c.id);
              return '<div class="enh-row dis-row ' + gradeClass(c.grade) + '" style="--g:' + META[c.grade].color + '">' +
                thumbHtml(c) +
                '<div class="enh-main">' +
                  '<div class="enh-name"><span class="enh-g">' + esc(c.grade) + '</span><b>' + esc(c.name) + '</b>' +
                    '<i class="enh-x">×' + fmt(n) + '</i>' + (lv ? '<span class="enh-lv">' + ico('bolt') + '+' + lv + '</span>' : '') + '</div>' +
                  '<div class="enh-stats"><span>1장당 <b><i class="jade" aria-hidden="true"></i> ' + fmt(g) + '</b></span>' +
                    (n > 1 ? '<span>중복 ' + fmt(n - 1) + '장 → <b><i class="jade" aria-hidden="true"></i> ' + fmt((n - 1) * g) + '</b></span>' : '<span class="only-one">1장뿐 · 분해 시 도감에서 사라져요</span>') +
                  '</div>' +
                '</div>' +
                (n > 1
                  ? '<button class="enh-btn dis" type="button" data-dis="' + esc(c.id) + '">' + ico('recycle') + ' 중복 ' + fmt(n - 1) + '장<br><small>+<i class="jade" aria-hidden="true"></i> ' + fmt((n - 1) * g) + '</small></button>'
                  : '<button class="enh-btn dis single" type="button" data-dis1="' + esc(c.id) + '">' + ico('recycle') + ' 1장<br><small>+<i class="jade" aria-hidden="true"></i> ' + fmt(g) + '</small></button>') +
              '</div>';
            }).join('') + '</div>'
          : '<div class="enh-empty"><b>보유한 카드가 없어요.</b><p>뽑기로 카드를 모으면 여기서 분해할 수 있어요.</p></div>');
    }

    body.innerHTML =
      '<div class="enh-top">' + capBarHtml(tot) + '<span class="enh-gems">보유 <i class="jade" aria-hidden="true"></i> <b>' + fmt(state.gems || 0) + '</b></span></div>' +
      tabs +
      enhPartnerDockHtml() +
      panel;

    var bulkBtn = $('#enhBulk', body);
    if (bulkBtn) bulkBtn.addEventListener('click', function () { bulkEnhanceAll(); });
    $$('[data-etab]', body).forEach(function (b) {
      b.addEventListener('click', function () {
        var t = b.dataset.etab;
        if (t === enhTab) return;
        enhTab = t;
        if (window.Sound) window.Sound.ui('tab');
        modalBody.scrollTop = 0;
        refreshModal();
      });
    });
    $$('[data-enh]', body).forEach(function (b) {
      b.addEventListener('click', function () {
        if (!enhanceCard(b.dataset.enh)) return;
        if (enhTab === 'enhance') refreshEnhance();
      });
    });
    $$('[data-dis]', body).forEach(function (b) {
      b.addEventListener('click', function () { doDismantleDupesOf(b.dataset.dis); });
    });
    $$('[data-dis1]', body).forEach(function (b) {
      b.addEventListener('click', function () { doDismantleOne(b.dataset.dis1); });
    });
    var allBtn = $('#disAll', body);
    if (allBtn) allBtn.addEventListener('click', doDismantleDupes);
    var colBtn = $('[data-ecol]', body);
    if (colBtn) colBtn.addEventListener('click', function () { openModal('collection', ico('book') + ' 도감 · 보유 현황', renderCollection); });
    var espBox = $('#espBoxBtn', body);
    if (espBox) espBox.addEventListener('click', function () { openSupporterBox(); });
    bindLevelUpButtons(body);
  }

  /** 보유한 레벨업 물약 총합 */
  function ownedPotions() {
    var n = 0;
    LVUP_ITEMS.forEach(function (d) { n += itemCount(d.key); });
    return n;
  }

  /** 한 카드의 중복만 분해 (2장 이상일 때 n-1장) */
  async function doDismantleDupesOf(id) {
    var card = E.BY_ID[id];
    var own = ownedCount(id);
    if (!card || own < 2) return;
    var n = own - 1, g = gemsFor(card) * n;
    var ok = await appConfirm({
      title: '중복 분해', icon: ico('recycle'), tone: 'danger',
      message: '「' + card.name + '」중복 ' + fmt(n) + '장을 분해할까요?\n· 1장은 그대로 남습니다. (+' + enhLevel(id) + ' 유지)\n· 획득 은하옥 ' + fmt(g),
      confirmLabel: '분해하기', cancelLabel: '취소'
    });
    if (!ok) return;
    var got = dismantleCards(id, n);
    if (window.Sound) window.Sound.ui('off');
    saveState({ immediate: true });
    logActivity('dismantle', '♻️ ' + card.grade + ' ' + card.name + ' 중복 ' + fmt(n) + '장 분해 · 은하옥 +' + fmt(got),
      { card: card.name, grade: card.grade, count: n, gems: got, owned: ownedCount(id) });
    renderStatus();
    toast('♻️ ' + card.name + ' 중복 ' + fmt(n) + '장 분해 · 은하옥 +' + fmt(got), 'gold');
    if (currentModal && currentModal.id === 'enhance') refreshEnhance();
    else if (currentModal && currentModal.id === 'collection') refreshModal();
  }

  /* ════════════════════════════════════════════════════════════════════
   *  🧪 레벨업 물약 · 📈 카드 레벨 (Lv.1 ~ Lv.60)
   *   · 상점 ✨ 별빛 잔광에서 산 물약을 카드에 사용해 경험치를 쌓고 레벨을 올립니다
   *   · 레벨 1당 HP +1.5% · 공격 +1.2% · 방어 +1.0% (⚡ 중복 강화와 별개로 더해짐)
   * ==================================================================== */
  var LVUP_ITEMS = [
    { key: 'lvup_s', ico: ico('potion'), name: '하급 레벨업 물약', short: '하급', exp: 100,  price: 80,  tint: '#7bd88f', desc: '카드 경험치 +100' },
    { key: 'lvup_m', ico: ico('potion'), name: '중급 레벨업 물약', short: '중급', exp: 400,  price: 260, tint: '#66c2ff', desc: '카드 경험치 +400' },
    { key: 'lvup_l', ico: ico('potion'), name: '상급 레벨업 물약', short: '상급', exp: 1400, price: 760, tint: '#ff9ee0', desc: '카드 경험치 +1,400' },
    { key: 'lvup_x', ico: ico('bolt'), name: '특급 경험치 물약', short: '특급', exp: 4800, price: 2400, tint: '#ffd166', desc: '카드 경험치 +4,800' }
  ];
  var ITEM_DEFS = {};
  function itemCount(key) { return Math.max(0, Math.floor(Number((state.items || {})[key]) || 0)); }
  function addItem(key, n) {
    if (!state.items || typeof state.items !== 'object') state.items = {};
    var v = Math.min(9999, itemCount(key) + Math.floor(Number(n) || 0));
    if (v > 0) state.items[key] = v; else delete state.items[key];
    return v;
  }

  /** 카드에 경험치를 더하고, 넘치는 만큼 레벨을 올립니다 (최대 60) */
  function grantCardExp(id, amount) {
    if (!ownedCount(id)) return null;
    var lv = cardLv(id), exp = cardExp(id) + Math.max(0, Math.floor(amount || 0)), ups = 0;
    while (lv < CARD_LV_MAX) {
      var need = lvNeed(lv);
      if (exp < need) break;
      exp -= need; lv += 1; ups += 1;
    }
    if (lv >= CARD_LV_MAX) exp = 0;
    if (!state.cardLevels || typeof state.cardLevels !== 'object') state.cardLevels = {};
    if (!state.cardExp || typeof state.cardExp !== 'object') state.cardExp = {};
    if (lv > 1) state.cardLevels[id] = lv; else delete state.cardLevels[id];
    if (exp > 0) state.cardExp[id] = exp; else delete state.cardExp[id];
    return { lv: lv, ups: ups, exp: exp };
  }

  /** 물약 1개 사용 — 인벤토리 차감 · 경험치 지급 · 저장 · 로그 */
  function usePotion(key, cardId, quiet) {
    var def = null;
    for (var i = 0; i < LVUP_ITEMS.length; i++) { if (LVUP_ITEMS[i].key === key) { def = LVUP_ITEMS[i]; break; } }
    if (!def) return false;
    var card = E.BY_ID[cardId];
    if (!card || !ownedCount(cardId)) { toast('보유하지 않은 카드예요.', 'warn'); return false; }
    if (itemCount(key) <= 0) { toast(def.name + '이 없어요. 🛍️ 상점의 ✨ 별빛 잔광 탭에서 구매할 수 있어요.', 'warn'); return false; }
    if (cardLv(cardId) >= CARD_LV_MAX) { toast('이미 Lv.' + CARD_LV_MAX + ' 최대 레벨이에요!', 'warn'); return false; }
    addItem(key, -1);
    var r = grantCardExp(cardId, def.exp);
    saveState({ immediate: true });
    if (r.ups > 0) schedulePublishProfile(1500);   // 🏆 레벨업 → 리더보드 요약 갱신
    renderStatus();
    if (!quiet) {
      if (r.ups > 0) {
        var st = Battle.stats(card.grade, ownedCount(cardId), 1, enhLevel(cardId), card);
        toast('📈 ' + card.name + ' Lv.' + r.lv + ' 달성! (' + (r.ups > 1 ? '+' + r.ups + '레벨 · ' : '') +
          '❤️ ' + fmt(st.hp) + ' · ⚔️ ' + fmt(st.atk) + ' · 🛡️ ' + fmt(st.def) + ')', 'gold');
        if (window.Sound && window.Sound.ui) window.Sound.ui('gold');
      } else {
        toast('🧪 ' + def.name + ' 사용 — ' + card.name + ' 경험치 +' + fmt(def.exp) + ' (Lv.' + r.lv + ' · ' + fmt(r.exp) + '/' + fmt(lvNeed(r.lv)) + ')');
        if (window.Sound && window.Sound.ui) window.Sound.ui('tap');
      }
    }
    if (r.ups > 0) {
      logActivity('levelup', '📈 ' + card.grade + ' ' + card.name + ' Lv.' + r.lv + ' 달성 (물약 사용 · 경험치 +' + fmt(def.exp) + ')',
        { card: card.name, grade: card.grade, cardLv: r.lv, item: def.name, exp: def.exp });
      bpBump('grow', 1);   // 🎖️ 배틀패스 일일 미션 — 카드 강화·레벨업 1회
      bpBump('wgrow', 1);  // 🎖️ 배틀패스 주간 미션
    bpBump('wgrow', 1);  // 🎖️ 배틀패스 주간 미션 — 강화·레벨업 5회
    }
    return true;
  }

  /** 물약을 최대로 사용 (레벨이 오를 때까지 한 번에) */
  function usePotionMax(key, cardId) {
    var n = 0;
    while (itemCount(key) > 0 && cardLv(cardId) < CARD_LV_MAX) {
      if (!usePotion(key, cardId, true)) break;
      n += 1;
    }
    if (!n) { toast('사용할 물약이 없어요.', 'warn'); return; }
    var card = E.BY_ID[cardId];
    var st = card ? Battle.stats(card.grade, ownedCount(cardId), 1, enhLevel(cardId), card) : null;
    toast('🧪 ' + fmt(n) + '개 사용 → ' + (card ? card.name : '') + ' Lv.' + cardLv(cardId) +
      (st ? ' · ❤️ ' + fmt(st.hp) + ' · ⚔️ ' + fmt(st.atk) + ' · 🛡️ ' + fmt(st.def) : ''), 'gold');
    if (card) {
      logActivity('levelup', '📈 ' + card.grade + ' ' + card.name + ' Lv.' + cardLv(cardId) + ' 달성 (물약 ' + fmt(n) + '개 사용)',
        { card: card.name, grade: card.grade, cardLv: cardLv(cardId), count: n });
    }
    refreshModal();
  }

  /* ── 🧪 물약으로 목표 레벨까지 (카드 육성 — 레벨업 탭) ─────────────────── */
  /** 물약을 작은 것부터 써서 카드 레벨을 addLv 만큼 올린다 (부족하면 가능한 만큼) */
  function potionUseForLevels(cardId, addLv) {
    var card = E.BY_ID[cardId];
    if (!card || !ownedCount(cardId)) return 0;
    var startLv = cardLv(cardId);
    var target = Math.min(CARD_LV_MAX, startLv + Math.max(1, Math.floor(Number(addLv) || 1)));
    var used = 0, guard = 0;
    while (cardLv(cardId) < target && guard < 10000) {
      var key = null;
      for (var i = 0; i < LVUP_ITEMS.length; i++) {
        if (itemCount(LVUP_ITEMS[i].key) > 0) { key = LVUP_ITEMS[i].key; break; }
      }
      if (!key) break;
      if (!usePotion(key, cardId, true)) break;
      used += 1; guard += 1;
    }
    if (!used) {
      toast(itemCount(LVUP_ITEMS[0].key) + itemCount(LVUP_ITEMS[1].key) + itemCount(LVUP_ITEMS[2].key) + itemCount(LVUP_ITEMS[3].key) > 0
        ? '이미 최대 레벨(Lv.' + CARD_LV_MAX + ')이에요!' : '사용할 물약이 없어요 — 상점 → 별빛 잔광에서 구매할 수 있어요.', 'warn');
      return 0;
    }
    var gained = cardLv(cardId) - startLv;
    var st = Battle.stats(card.grade, ownedCount(cardId), 1, enhLevel(cardId), card);
    if (window.Sound && window.Sound.ui) window.Sound.ui(gained > 0 ? 'gold' : 'tap');
    toast('🧪 ' + card.name + ' Lv.' + cardLv(cardId) + (gained > 0 ? ' (+' + gained + '레벨)' : '') +
      ' · 물약 ' + fmt(used) + '개 사용 · ❤️ ' + fmt(st.hp) + ' · ⚔️ ' + fmt(st.atk) + ' · 🛡️ ' + fmt(st.def), gained > 0 ? 'gold' : '');
    if (gained > 0) {
      logActivity('levelup', '📈 ' + card.grade + ' ' + card.name + ' Lv.' + cardLv(cardId) + ' 달성 (물약 ' + fmt(used) + '개 사용)',
        { card: card.name, grade: card.grade, cardLv: cardLv(cardId), count: used });
    }
    if (currentModal && currentModal.id === 'carddetail') cd2Refresh();
    return gained;
  }

  /** 보유 물약을 전부 써서 카드를 최대 레벨까지 (남은 물약이 없거나 Lv.80 이 될 때까지) */
  function potionUseMax(cardId) {
    var card = E.BY_ID[cardId];
    if (!card || !ownedCount(cardId)) return 0;
    var startLv = cardLv(cardId), used = 0, guard = 0;
    while (cardLv(cardId) < CARD_LV_MAX && guard < 10000) {
      var key = null;
      for (var i = 0; i < LVUP_ITEMS.length; i++) {
        if (itemCount(LVUP_ITEMS[i].key) > 0) { key = LVUP_ITEMS[i].key; break; }
      }
      if (!key) break;
      if (!usePotion(key, cardId, true)) break;
      used += 1; guard += 1;
    }
    if (!used) {
      toast(cardLv(cardId) >= CARD_LV_MAX ? '이미 최대 레벨(Lv.' + CARD_LV_MAX + ')이에요!' : '사용할 물약이 없어요 — 상점 → 별빛 잔광에서 구매할 수 있어요.', 'warn');
      return 0;
    }
    var gained = cardLv(cardId) - startLv;
    var st = Battle.stats(card.grade, ownedCount(cardId), 1, enhLevel(cardId), card);
    if (window.Sound && window.Sound.ui) window.Sound.ui('gold');
    toast('🧪 물약 ' + fmt(used) + '개 사용 → ' + card.name + ' Lv.' + cardLv(cardId) + (gained > 0 ? ' (+' + gained + '레벨)' : '') +
      ' · ❤️ ' + fmt(st.hp) + ' · ⚔️ ' + fmt(st.atk) + ' · 🛡️ ' + fmt(st.def), 'gold');
    if (gained > 0) {
      logActivity('levelup', '📈 ' + card.grade + ' ' + card.name + ' Lv.' + cardLv(cardId) + ' 달성 (물약 ' + fmt(used) + '개 사용)',
        { card: card.name, grade: card.grade, cardLv: cardLv(cardId), count: used });
    }
    if (currentModal && currentModal.id === 'carddetail') cd2Refresh();
    return gained;
  }

  /** 카드 n장 분해 (다중 분해 — 게임 내 확인 팝업 후 실행, 1장 남기기 여부는 장수로 결정) */
  async function doDismantleCount(id, count) {
    var card = E.BY_ID[id];
    var own = ownedCount(id);
    if (!card || !own) return;
    var n = Math.max(1, Math.min(own, Math.floor(Number(count) || 1)));
    var g = gemsFor(card) * n;
    var msg = (n >= own)
      ? '「' + card.name + '」 ' + fmt(n) + '장을 모두 분해할까요?\n· 도감에서 사라지고 강화 +' + enhLevel(id) + ' · Lv.' + cardLv(id) + '도 초기화돼요.\n· 획득 은하옥 ' + fmt(g)
      : '「' + card.name + '」 ' + fmt(n) + '장을 분해할까요?\n· 보유 ×' + fmt(own) + ' → ×' + fmt(own - n) + ' (원본 1장 유지)\n· 획득 은하옥 ' + fmt(g);
    if (!(await appConfirm({ title: n >= own ? '마지막 카드 분해' : '카드 분해', tone: 'danger', icon: ico('recycle'), message: msg, confirmLabel: '분해하기', cancelLabel: '취소' }))) return;
    var got = dismantleCards(id, n);
    if (window.Sound) window.Sound.ui('off');
    saveState({ immediate: true });
    logActivity('dismantle', '♻️ ' + card.grade + ' ' + card.name + ' ' + fmt(n) + '장 분해 · 은하옥 +' + fmt(got) + ' (보유 ×' + ownedCount(id) + ')',
      { card: card.name, grade: card.grade, count: n, gems: got, owned: ownedCount(id) });
    renderStatus();
    toast('♻️ ' + card.name + ' ' + fmt(n) + '장 분해 · 은하옥 +' + fmt(got), 'gold');
    if (!ownedCount(id)) openModal('collection', ico('book') + ' 도감 · 보유 현황', renderCollection);
    else if (currentModal && currentModal.id === 'carddetail') cd2Refresh();
    else if (currentModal && currentModal.id === 'enhance') refreshEnhance();
    else if (currentModal && currentModal.id === 'collection') refreshModal();
  }

  /** 카드 상세 · 레벨업 탭에 공통으로 쓰는 레벨 막대 */
  function lvBarHtml(id) {
    var p = lvProgress(id);
    return '<span class="lv-bar' + (p.max ? ' max' : '') + '"><i style="width:' + p.pct + '%"></i></span>';
  }
  function lvPotionButtonsHtml(id, compact) {
    var p = lvProgress(id);
    if (p.max) return '<span class="lv-full">' + ico('sparkle') + ' Lv.' + CARD_LV_MAX + ' MAX</span>';
    return LVUP_ITEMS.map(function (d) {
      var have = itemCount(d.key);
      return '<button class="lv-btn' + (compact ? ' sm' : '') + '" type="button" data-potion="' + d.key + '" data-card="' + esc(id) + '"' +
        (have > 0 ? '' : ' disabled') + ' title="' + d.name + ' — ' + d.desc + '">' +
        '<span>' + d.ico + '</span>' + (compact ? (d.short || '') : d.name.replace(' 레벨업 물약', '')) + '<b>' + fmt(have) + '</b></button>';
    }).join('') +
      '<button class="lv-btn bulk" type="button" data-potionmax="' + esc(id) + '" title="보유 물약을 모두 사용해 레벨을 올립니다"' +
      (LVUP_ITEMS.some(function (d) { return itemCount(d.key) > 0; }) ? '' : ' disabled') + '>' + (compact ? ico('bolt') : ico('bolt') + ' 전부 사용') + '</button>';
  }

  /** 카드 상세의 📈 레벨업 패널 */
  function levelPanelHtml(card) {
    var id = card.id, p = lvProgress(id);
    var own = ownedCount(id), enh = enhLevel(id);
    var now = Battle.stats(card.grade, own, 1, enh, card);
    var nxt = p.max ? null : cardStatsLvPreview(card, p.lv + 1);
    var noPotions = !LVUP_ITEMS.some(function (d) { return itemCount(d.key) > 0; });
    return '<div class="cd-level">' +
      '<div class="cl-head"><b>' + ico('growth') + ' 카드 레벨</b>' +
        '<span class="cl-lv">Lv.<b>' + p.lv + '</b> / ' + CARD_LV_MAX + '</span></div>' +
      '<div class="cl-gauge">' + lvBarHtml(id) +
        '<span>' + (p.max ? ico('sparkle') + ' MAX' : 'EXP ' + fmt(p.have) + ' / ' + fmt(p.need)) + '</span></div>' +
      '<p class="cl-note">레벨 1당 <b>HP +1.5% · 공격 +1.2% · 방어 +1.0%</b> — 지금 <b>' + ico('heart') + ' ' + fmt(now.hp) + ' · ' + ico('sword') + ' ' + fmt(now.atk) + ' · ' + ico('shield') + ' ' + fmt(now.def) + '</b>' +
        (nxt ? ' · 다음 레벨 <b>' + fmt(nxt.hp) + ' / ' + fmt(nxt.atk) + ' / ' + fmt(nxt.def) + '</b>' : '') + '</p>' +
      '<div class="cl-potions">' + lvPotionButtonsHtml(id, false) + '</div>' +
      ((p.max || !noPotions) ? '' : '<p class="cl-empty">' + ico('potion') + ' 레벨업 물약이 없어요 — <b>' + ico('shop') + ' 상점 교환 → ' + ico('sparkle') + ' 별빛 잔광</b>에서 구매할 수 있어요.<button class="text-btn" type="button" data-go="ember">상점 열기 →</button></p>') +
    '</div>';
  }
  /** 레벨만 바뀐 스탯 미리보기 (현재 보유·강화·파트너 그대로) */
  function cardStatsLvPreview(card, lv) {
    return Battle.stats(card.grade, ownedCount(card.id), 1, enhLevel(card.id), card, false, lv);
  }

  /** ⚡ 강화·분해 창의 📈 레벨업 탭 */
  function renderLevelTabHtml() {
    var list = E.POOL.filter(function (c) { return !c.deleted && ownedCount(c.id) > 0; })
      .sort(function (a, b) {
        var d = cardLv(b.id) - cardLv(a.id);
        if (d) return d;
        return rank(b.grade) - rank(a.grade) || a.name.localeCompare(b.name);
      });
    var inv = LVUP_ITEMS.map(function (d) {
      return '<span class="li-item">' + d.ico + ' ' + esc(d.name.replace(' 레벨업 물약', '')) + ' <b>' + fmt(itemCount(d.key)) + '</b></span>';
    }).join('');
    var maxed = 0;
    list.forEach(function (c) { if (cardLv(c.id) >= CARD_LV_MAX) maxed += 1; });
    return '<div class="lv-top">' +
        '<div class="lt-inv">' + inv + '</div>' +
        '<button class="solid-btn sm" type="button" data-go="ember">' + ico('shop') + ' 물약 사러 가기</button>' +
      '</div>' +
      '<div class="enh-guide">' +
        '<b>' + ico('growth') + ' 레벨업은 ' + ico('potion') + ' 물약으로 — 카드마다 Lv.1 ~ Lv.' + CARD_LV_MAX + '</b>' +
        '<p>물약 1개를 쓰면 그 카드의 <b>경험치</b>가 쌓이고 가득 차면 <b>Lv +1</b> — 레벨 1당 <b>HP +' + (LV_GAIN.hp * 100).toFixed(1) + '% · 공격 +' + (LV_GAIN.atk * 100).toFixed(1) + '% · 방어 +' + (LV_GAIN.def * 100).toFixed(1) + '%</b>가 올라 배틀 · 파티 · 친구 대전에 그대로 반영됩니다. ' + ico('bolt') + ' 중복 강화(+0~+' + ENH_MAX + ')와 함께 쌓여요!</p>' +
      '</div>' +
      (list.length
        ? '<p class="enh-sub">보유 카드 <b>' + fmt(list.length) + '</b>종 · 최대 레벨 <b>' + fmt(maxed) + '</b>종</p><div class="lv-list">' +
          list.map(function (c) {
            var p = lvProgress(c.id);
            var st = Battle.stats(c.grade, ownedCount(c.id), 1, enhLevel(c.id), c);
            return '<div class="lv-row ' + gradeClass(c.grade) + '" style="--g:' + META[c.grade].color + '" data-row="' + esc(c.id) + '">' +
              '<button class="lv-open" type="button" data-lvopen="' + esc(c.id) + '" title="카드 상세 열기">' + thumbHtml(c) + '</button>' +
              '<div class="lv-main">' +
                '<div class="lv-name"><b>' + esc(c.name) + '</b>' +
                  '<span class="lv-chip' + (p.max ? ' max' : '') + '">Lv.' + p.lv + '</span>' +
                  (enhLevel(c.id) ? '<span class="enh-lv">' + ico('bolt') + '+' + enhLevel(c.id) + '</span>' : '') +
                  elemBadgeHtml(c, 'sm') +
                  '<i class="enh-x">×' + fmt(ownedCount(c.id)) + '</i></div>' +
                '<div class="lv-gauge">' + lvBarHtml(c.id) + '<span>' + (p.max ? 'MAX' : fmt(p.have) + ' / ' + fmt(p.need)) + '</span></div>' +
                '<div class="enh-stats"><span>' + ico('heart') + ' ' + fmt(st.hp) + '</span><span>' + ico('sword') + ' ' + fmt(st.atk) + '</span><span>' + ico('shield') + ' ' + fmt(st.def) + '</span></div>' +
              '</div>' +
              '<div class="lv-btns">' + lvPotionButtonsHtml(c.id, true) + '</div>' +
            '</div>';
          }).join('') + '</div>'
        : '<div class="enh-empty"><b>보유한 카드가 없어요.</b><p>뽑기로 카드를 모으면 여기서 레벨을 올릴 수 있어요.</p></div>');
  }

  /* ─━ 📈 레벨업 전용 모달 (다른 화면에서 특정 카드로 바로 열기) ──────── */
  var levelUpId = null;
  function openLevelUp(id) {
    if (!id || !E.BY_ID[id] || !ownedCount(id)) { toast('보유하지 않은 카드예요.', 'warn'); return; }
    levelUpId = id;
    openModal('levelup', ico('growth') + ' 카드 레벨업', function (body) {
      var card = E.BY_ID[levelUpId];
      if (!card) { body.innerHTML = '<p class="empty-note">카드를 찾을 수 없어요.</p>'; return; }
      body.innerHTML = '<div class="lv-modal">' +
        '<div class="lvm-head ' + gradeClass(card.grade) + '">' + thumbHtml(card) +
          '<div><span class="enh-g">' + esc(card.grade) + '</span><b>' + esc(card.name) + '</b>' +
          '<i class="lvm-sub">' + esc(card.title || '') + '</i></div>' +
          '<button class="ghost-btn sm" type="button" id="lvmDetail">카드 상세 →</button></div>' +
        levelPanelHtml(card) + '</div>';
      bindLevelUpButtons(body);
      var det = $('#lvmDetail', body);
      if (det) det.addEventListener('click', function () { openCardDetail(card.id, 'level'); });
    });
  }

  /** 레벨업 관련 버튼 이벤트 위임 — 모달 본문 어디서나 동작 */
  function bindLevelUpButtons(root) {
    $$('[data-potion]', root).forEach(function (b) {
      b.addEventListener('click', function () {
        if (usePotion(b.dataset.potion, b.dataset.card)) refreshModal();
      });
    });
    $$('[data-potionmax]', root).forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.dataset.potionmax;
        var best = null;
        LVUP_ITEMS.forEach(function (d) { if (itemCount(d.key) > 0 && !best) best = d.key; });
        if (!best) { toast('사용할 물약이 없어요.', 'warn'); return; }
        usePotionMax(best, id);
      });
    });
    $$('[data-lvopen]', root).forEach(function (b) {
      b.addEventListener('click', function () { openLevelUp(b.dataset.lvopen); });
    });
    $$('[data-go]', root).forEach(function (b) {
      b.addEventListener('click', function () { openShop(b.dataset.go === 'ember' ? 'ember' : 'star'); });
    });
  }

  /* ── 🃏 카드 육성 (도감 카드 클릭) — 좌측 요약 + 우측 전용 4탭 ─────────── */
  var cardDetailId = null;
  var cardTab = 'enhance';
  var CD2_TABS = [
    ['enhance', 'bolt', '강화'],
    ['level', 'growth', '레벨업'],
    ['partner', 'warp', '파트너'],
    ['dismantle', 'recycle', '분해']
  ];
  var cardDetailFrom = 'collection';   // 'roster' | 'collection' — 뒤로가기 목적지
  function cd2GoBack() {
    if (cardDetailFrom === 'roster') openModal('roster', ico('card') + ' 보유 카드 · 육성', renderRoster, { full: true });
    else openModal('collection', ico('book') + ' 도감 · 보유 현황', renderCollection);
  }
  function openCardDetail(id, tab, from) {
    if (!id || !E.BY_ID[id] || !ownedCount(id)) return;
    if (!auth.user) { showGate(); return; }
    cardDetailFrom = from === 'roster' ? 'roster' : 'collection';
    cardDetailId = id;
    cardTab = (tab === 'enhance' || tab === 'level' || tab === 'partner' || tab === 'dismantle') ? tab : 'enhance';
    openModal('carddetail', ico('card') + ' 카드 육성', renderCardDetail, { full: true });
  }
  /** ✨ 강화 직후 — 방금 열린/강화된 돌파 효과를 토스트로 체감 */
  function btAnnounce(id, beforeLv) {
    try {
      if (!window.GachaBT) return;
      var after = enhLevel(id);
      if (after <= beforeLv) return;
      var card = E.BY_ID[id];
      if (!card) return;
      var st = GachaBT.stageAt(card, after);
      var tail = st ? ('「' + st.title + '」 ' + st.desc) : '';
      toast('+' + after + '강 완료 — ' + tail, 'gold');
    } catch (e) {}
  }
  function cd2Refresh() {
    if (!currentModal || currentModal.id !== 'carddetail') return;
    var sc = modalBody.scrollTop;
    refreshModal();
    modalBody.scrollTop = sc;
  }
  /** 핵심 스탯 타일 — after 를 넘기면 → 다음 수치 (+상승분) 표시 */
  function cd2StatTile(label, ic, val, after) {
    var d = (after == null) ? 0 : Math.round(after - val);
    return '<div class="cd2-stat"><i>' + ic + ' ' + label + '</i><b>' + fmt(val) + '</b>' +
      (d > 0 ? '<em>→ ' + fmt(after) + ' <u>+' + fmt(d) + '</u></em>' : (d < 0 ? '<em class="down">→ ' + fmt(after) + '</em>' : '')) +
    '</div>';
  }

  /* ✨ 돌파(강화) 로드맵 — 카드마다 다른 고유 돌파 효과를 +1~+10 전 단계로 보여 줍니다 */
  function btStagesSafe(card) {
    try { return (window.GachaBT && GachaBT.stages) ? GachaBT.stages(card) : []; } catch (e) { return []; }
  }
  function btStageOf(card, lv) {
    try { return (window.GachaBT && GachaBT.stageAt) ? GachaBT.stageAt(card, lv) : null; } catch (e) { return null; }
  }
  function btRoadmapHtml(card, lv) {
    var list = btStagesSafe(card);
    if (!list.length) return '';
    var spec = null;
    try { spec = GachaBT.spec(card); } catch (e) { spec = null; }
    var every = spec && spec.every;
    var nextLv = Math.min(ENH_MAX, lv + 1);
    var rows = list.map(function (st) {
      var on = lv >= st.lv;
      var next = !on && st.lv === nextLv;
      var cls = 'bt-step' + (on ? ' is-on' : (next ? ' is-next' : ' is-lock')) + (st.key ? ' is-key' : '');
      return '<li class="' + cls + '">' +
        '<span class="bt-lv">+' + st.lv + '</span>' +
        '<span class="bt-main">' +
          '<b class="bt-name">' + (st.key ? ico('sparkle') + ' ' : '') + esc(st.title) + '</b>' +
          '<i class="bt-desc">' + esc(st.desc) + '</i>' +
          (st.key || every ? '<em class="bt-what">' + esc(st.what) + '</em>' : '') +
        '</span>' +
        '<span class="bt-state">' + (on ? ico('check') + ' 활성' : (next ? '다음' : ico('lock') + ' 잠금')) + '</span>' +
      '</li>';
    }).join('');
    return '<div class="bt-board">' +
      '<div class="bt-head">' +
        '<b>' + ico('sparkle') + ' 고유 돌파 — ' + esc(spec ? spec.title : '돌파') + '</b>' +
        '<span class="bt-tier ' + (spec ? 't-' + spec.tier : '') + '">' + esc(spec ? (spec.tierLabel + ' · ' + (spec.every ? '+1~+10 매 단계' : '+1·+3·+6·+10')) : '') + '</span>' +
      '</div>' +
      '<ul class="bt-list">' + rows + '</ul>' +
    '</div>';
  }
  /** 다음 강화에서 무엇이 강해지는지 — 버튼 바로 위 요약 */
  function btNextBoxHtml(card, lv, ctx, pv, skDelta) {
    if (lv >= ENH_MAX) return '';
    var st = btStageOf(card, lv + 1);
    var a = pv.before, b = pv.after;
    var hp = Math.max(0, (b.hp || 0) - (a.hp || 0)), atk = Math.max(0, (b.atk || 0) - (a.atk || 0)), def = Math.max(0, (b.def || 0) - (a.def || 0));
    var statLine = 'HP +' + fmt(hp) + ' · 공격 +' + fmt(atk) + ' · 방어 +' + fmt(def);
    var skLine = (skDelta && skDelta.diffs.length) ? skDelta.diffs.join(' · ') : '';
    return '<div class="bt-next">' +
      '<div class="bt-next-h">' + ico('bolt') + ' <b>다음 +' + (lv + 1) + '강 달성 시</b>' +
        '<span>' + statLine + (skLine ? ' · ' + esc(skLine) : '') + '</span></div>' +
      (st ? '<div class="bt-next-body">' +
        '<b class="bt-next-name">' + ico('sparkle') + ' ' + esc(st.title) + '</b>' +
        '<i>' + esc(st.desc) + '</i>' +
        '<em>' + esc(st.what) + '</em>' +
      '</div>' : '') +
    '</div>';
  }
  function btOwnSummaryHtml(card, own, lv) {
    var dup = Math.max(0, own - 1);
    var need = Math.max(0, ENH_MAX - lv);
    var short = Math.max(0, need - dup);
    return '<div class="bt-own">' +
      '<span class="bt-own-cell"><i>총 보유</i><b>×' + fmt(own) + '</b></span>' +
      '<span class="bt-own-cell"><i>원본 보호</i><b>1장</b></span>' +
      '<span class="bt-own-cell hi"><i>강화용 중복</i><b>' + fmt(dup) + '장</b></span>' +
      '<span class="bt-own-cell"><i>+10까지 필요</i><b>' + fmt(need) + '장' + (short ? ' <u>(' + fmt(short) + '장 부족)</u>' : ' <u>준비됨</u>') + '</b></span>' +
    '</div>';
  }

  /** ⚡ 강화 탭 — 중복 소모 · +N→+N+1 스탯 비교 · 1회/최대 강화 · 중첩 해금 능력 */
  function cd2EnhancePanel(card, ctx) {
    var id = card.id, own = ctx.own, lv = ctx.lv;
    var max = lv >= ENH_MAX;
    var can = canEnhance(id);
    var dup = Math.max(0, own - 1);
    var steps = Math.min(ENH_MAX - lv, dup);
    var pv = enhancePreview(card, lv);
    var a = pv.before, b = pv.after;
    var skNow = skillOf(card, lv);
    var skDelta = can ? SK.delta(card, lv, ssspStatMul(card)) : null;
    var pips = '';
    for (var i = 1; i <= ENH_MAX; i++) pips += '<i class="' + (i <= lv ? 'on' : (i === lv + 1 && can ? 'next' : '')) + '"></i>';

    var cmp = can
      ? '<div class="cd2-cmp">' +
          '<div class="cd2-cmp-head">' +
            '<span class="cd2-cmp-lv">+' + lv + '</span><span class="cd2-arrow">→</span><span class="cd2-cmp-lv next">+' + (lv + 1) + '</span>' +
            '<small>' + ico('bolt') + ' 중복 1장 소모 · 보유 ×' + fmt(own) + ' → ×' + fmt(own - 1) + '</small>' +
          '</div>' +
          '<div class="cd2-cmp-grid">' +
            cd2StatTile('체력', ico('heart'), a.hp, b.hp) +
            cd2StatTile('공격', ico('sword'), a.atk, b.atk) +
            cd2StatTile('방어', ico('shield'), a.def, b.def) +
            cd2StatTile('전투력', ico('bolt'), combatPower(a), combatPower(b)) +
          '</div>' +
          (skNow ? '<div class="cd2-cmp-skill">' + skNow.icon + ' <b>' + esc(skNow.name) + '</b>' +
            (skDelta && skDelta.diffs.length ? '<span>+' + (lv + 1) + '강 → ' + esc(skDelta.diffs.join(' · ')) + '</span>' : '<span>' + esc(skNow.lines[0] || '') + '</span>') +
            '</div>' : '') +
        '</div>'
      : '<div class="cd2-cmp is-off">' +
          (max
            ? '<b>' + ico('sparkle') + ' 최대 강화 (+' + ENH_MAX + ') 달성!</b><p>더는 강화할 수 없어요. 남은 중복 카드는 ' + ico('recycle') + ' 분해 탭에서 은하옥으로 바꿀 수 있어요.</p>'
            : '<b>' + ico('bolt') + ' 같은 카드가 2장 이상 필요해요</b><p>현재 보유 ×' + fmt(own) + ' — 중복이 생기면 여기에서 +' + (lv + 1) + '강으로 올릴 수 있어요.</p>') +
        '</div>';

    return '<div class="cd2-pane cd2-enh">' +
      btOwnSummaryHtml(card, own, lv) +
      '<div class="cd2-enh-head">' +
        '<span class="cd2-enh-chip">' + ico('bolt') + ' 강화 <b>+' + lv + '</b></span><span class="cd2-enh-cap">/ +' + ENH_MAX + '</span>' +
        '<div class="cd2-pips" aria-hidden="true">' + pips + '</div>' +
        '<div class="cd2-enh-dupe">' + ico('card') + ' 보유 <b>×' + fmt(own) + '</b> · 중복 <b>' + fmt(dup) + '장</b>' +
          (dup && !max ? ' → 최대 <b class="gold">+' + (lv + steps) + '강</b>까지 가능' : '') + '</div>' +
      '</div>' +
      cmp +
      btNextBoxHtml(card, lv, ctx, pv, (can ? (window.GachaSkills && GachaSkills.delta ? GachaSkills.delta(card, lv, ssspStatMul(card)) : null) : null)) +
      '<div class="cd2-btnrow">' +
        '<button class="solid-btn cd2-act" id="cd2Enh1" type="button"' + (can ? '' : ' disabled') + '>' +
          ico('bolt') + ' 1회 강화<small>중복 1장 · +' + (lv + 1) + '강</small></button>' +
        '<button class="ghost-btn gold cd2-act" id="cd2EnhMax" type="button"' + (steps ? '' : ' disabled') + '>' +
          ico('sparkle') + ' 최대 강화<small>' + (steps ? '중복 ' + fmt(steps) + '장 · +' + (lv + steps) + '강' : (max ? '이미 최대 강화' : '중복 부족')) + '</small></button>' +
      '</div>' +
      '<p class="cd2-note">' + ico('bulb') + ' 같은 카드를 소모해 <b>+1</b> 강화 — 원본 1장은 항상 남아요. 강화 1당 <b>HP +14% · 공격 +11% · 방어 +9%</b>, 고유 스킬 위력 +8% (3·6·9강마다 지속 턴 +1 · 3강마다 기 소모 -1)</p>' +
      (card.grade === 'SSS+' ? '<div class="cd2-perks">' + ssspPerksHtml(card, lv) + '</div>' : '') +
      btRoadmapHtml(card, lv) +
    '</div>';
  }

  /** 🧪 레벨업 탭 — 물약 현황 · +1/+5/최대 Lv · 다음 레벨 스탯 변화 */
  function cd2LevelPanel(card, ctx) {
    var id = card.id, p = lvProgress(id);
    var nxt = p.max ? null : cardStatsLvPreview(card, p.lv + 1);
    var anyPot = LVUP_ITEMS.some(function (d) { return itemCount(d.key) > 0; });
    var potHtml = LVUP_ITEMS.map(function (d) {
      var have = itemCount(d.key);
      return '<div class="cd2-pot' + (have ? '' : ' is-empty') + '" style="--tint:' + d.tint + '">' +
        '<span class="cd2-pot-ic">' + d.ico + '</span>' +
        '<span class="cd2-pot-tx"><b>' + esc(d.short || d.name) + '</b><i>+' + fmt(d.exp) + '</i></span>' +
        '<span class="cd2-pot-n">×<b>' + fmt(have) + '</b></span></div>';
    }).join('');
    var has = !p.max && anyPot;
    return '<div class="cd2-pane cd2-lv">' +
      '<div class="cd2-lv-head">' +
        '<div class="cd2-lv-badge">' + ico('growth') + ' Lv.<b>' + p.lv + '</b><span>/ ' + CARD_LV_MAX + '</span></div>' +
        '<div class="cd2-lv-gauge">' + lvBarHtml(id) + '<span>' + (p.max ? ico('sparkle') + ' MAX' : 'EXP ' + fmt(p.have) + ' / ' + fmt(p.need)) + '</span></div>' +
      '</div>' +
      '<div class="cd2-pots">' + potHtml + '</div>' +
      (p.max
        ? '<div class="cd2-cmp is-off"><b>' + ico('sparkle') + ' 최대 레벨 (Lv.' + CARD_LV_MAX + ') 달성!</b><p>더 이상 레벨을 올릴 수 없어요.</p></div>'
        : '<div class="cd2-cmp">' +
            '<div class="cd2-cmp-head">' +
              '<span class="cd2-cmp-lv">Lv.' + p.lv + '</span><span class="cd2-arrow">→</span><span class="cd2-cmp-lv next">Lv.' + (p.lv + 1) + '</span>' +
              '<small>다음 레벨까지 EXP ' + fmt(Math.max(0, p.need - p.have)) + '</small>' +
            '</div>' +
            '<div class="cd2-cmp-grid">' +
              cd2StatTile('체력', ico('heart'), ctx.st.hp, nxt ? nxt.hp : ctx.st.hp) +
              cd2StatTile('공격', ico('sword'), ctx.st.atk, nxt ? nxt.atk : ctx.st.atk) +
              cd2StatTile('방어', ico('shield'), ctx.st.def, nxt ? nxt.def : ctx.st.def) +
              cd2StatTile('전투력', ico('bolt'), combatPower(ctx.st), nxt ? combatPower(nxt) : combatPower(ctx.st)) +
            '</div>' +
          '</div>') +
      '<div class="cd2-btnrow cd2-btnrow3">' +
        '<button class="solid-btn cd2-act" id="cd2Lv1" type="button"' + (has ? '' : ' disabled') + '>' + ico('growth') + ' +1 Lv</button>' +
        '<button class="ghost-btn cd2-act" id="cd2Lv5" type="button"' + (has ? '' : ' disabled') + '>' + ico('growth') + ' +5 Lv</button>' +
        '<button class="ghost-btn gold cd2-act" id="cd2LvMax" type="button"' + (has ? '' : ' disabled') + '>' + ico('sparkle') + ' 최대 Lv</button>' +
      '</div>' +
      (p.max || anyPot ? '' : '<p class="cd2-empty-line">' + ico('potion') + ' 레벨업 물약이 없어요 — ' + ico('shop') + ' 상점 → 별빛 잔광에서 구매할 수 있어요. <button class="text-btn" type="button" data-go="ember">상점 열기 →</button></p>') +
      '<p class="cd2-note">' + ico('bulb') + ' 레벨 1당 <b>HP +1.5% · 공격 +1.2% · 방어 +1.0%</b> — ' + ico('bolt') + ' 중복 강화와 따로 더해져 배틀 · 파티 · 친구 대전에 반영돼요.</p>' +
      lvMilestoneHtml(card, p) +
    '</div>';
  }
  /** 📈 레벨업 탭 — 주요 레벨 구간 예상 스탯 · 필요 경험치 대시보드 */
  function lvMilestoneHtml(card, p) {
    var marks = [20, 40, CARD_LV_MAX].filter(function (m) { return m > (p.lv || 1); });
    if (!marks.length) return '';
    var rows = marks.map(function (m) {
      var st = cardStatsLvPreview(card, m);
      if (!st) return '';
      var need = 0;
      for (var x = Math.max(1, p.lv); x < m; x++) need += lvNeed(x);
      need -= (p.have || 0);
      need = Math.max(0, need);
      var pots = Math.ceil(need / LVUP_ITEMS[3].exp);
      return '<tr>' +
        '<td><b>Lv.' + m + '</b>' + (m === CARD_LV_MAX ? ' <em>MAX</em>' : '') + '</td>' +
        '<td>' + fmt(st.hp) + '</td><td>' + fmt(st.atk) + '</td><td>' + fmt(st.def) + '</td>' +
        '<td><b>' + fmt(combatPower(st)) + '</b></td>' +
        '<td>' + (need ? fmt(need) + ' EXP<small>특급 ' + fmt(pots) + '개</small>' : '도달') + '</td>' +
      '</tr>';
    }).join('');
    if (!rows) return '';
    return '<div class="bt-board lv-board">' +
      '<div class="bt-head"><b>' + ico('growth') + ' 주요 레벨 구간 예상</b>' +
        '<span class="bt-tier">현재 Lv.' + (p.lv || 1) + ' 기준</span></div>' +
      '<div class="lv-table-wrap"><table class="lv-table">' +
        '<thead><tr><th>목표</th><th>체력</th><th>공격</th><th>방어</th><th>전투력</th><th>필요</th></tr></thead>' +
        '<tbody>' + rows + '</tbody>' +
      '</table></div>' +
      '<p class="bt-foot">' + ico('bulb') + ' 물약은 상점 → ✨ 별빛 잔광에서 구매할 수 있어요. 특급 1개 = 4,800 EXP.</p>' +
    '</div>';
  }

  /** 🤝 파트너 탭 — 현재 장착 슬롯 크게 + 보유 파트너 원클릭 장착/교체/해제 */
  function cd2PartnerPanel(card, ctx) {
    var id = card.id;
    var eligible = !E.canEquipSupporterOn || E.canEquipSupporterOn(card);
    if (!eligible) {
      return '<div class="cd2-pane cd2-pt">' +
        '<div class="cd2-lockbox">' +
          '<span class="cd2-lock-ic">' + ico('lock') + '</span>' +
          '<b>이 카드에는 파트너를 장착할 수 없어요</b>' +
          '<p>파트너는 <b>S · SS · SSS · SSS+</b> 등급 카드에만 장착돼요. 이 카드는 <b>' + esc(card.grade) + '</b>등급이에요.</p>' +
        '</div>' +
        '<p class="cd2-note">' + ico('bulb') + ' 이 카드는 ' + ico('bolt') + ' 강화 · ' + ico('growth') + ' 레벨업 · ' + ico('recycle') + ' 분해를 쓸 수 있어요.</p>' +
      '</div>';
    }
    var cur = E.equippedSupporter(state, id);
    var curB = cur ? E.supporterBonus(cur, id) : null;
    var nowHtml = cur
      ? '<div class="cd2-pt-now is-on ' + gradeClass(cur.grade) + '" style="--g:' + META[cur.grade].color + '">' +
          supArtHtml(cur, 'sup-art cd2-pt-art') +
          '<div class="cd2-pt-info">' +
            '<span class="cd2-pt-kicker">' + ico('warp') + ' 장착 중 · ' + esc(cur.grade) + '</span>' +
            '<b class="cd2-pt-name">' + esc(cur.name) + '</b>' +
            '<span class="cd2-pt-sub">' + esc(cur.sub || supTargetLabel(cur)) + '</span>' +
            supBonusChips(curB) +
            (cur.effect ? '<p class="cd2-pt-effect">' + ico('warp') + ' ' + esc(cur.effect) + '</p>' : '') +
          '</div>' +
          '<button class="ghost-btn sm cd2-pt-off" id="cd2SupUnequip" type="button">' + ico('ban') + ' 장착 해제</button>' +
        '</div>'
      : '<div class="cd2-pt-now is-empty">' +
          '<span class="cd2-pt-slot" aria-hidden="true">' + ico('warp') + '</span>' +
          '<div class="cd2-pt-info">' +
            '<span class="cd2-pt-kicker">' + ico('warp') + ' 파트너 슬롯</span>' +
            '<b class="cd2-pt-name">아직 장착된 파트너가 없어요</b>' +
            '<span class="cd2-pt-sub">아래 보유 파트너를 누르면 바로 장착돼요 · 카드마다 1칸</span>' +
          '</div>' +
        '</div>';

    var supAll = E.supporters ? E.supporters() : [];
    /* 전용 카드 제한(예: WE ARE THE Aespa → 산타 카리나)도 목록에 보여 주고 잠금 표시 */
    var ids = supOwnedIds().filter(function (sid) { return !!E.supporterById(sid); });
    var listHtml;
    if (!supAll.length && !ids.length) {
      listHtml = '<p class="cd2-empty-line">' + ico('warp') + ' 아직 등록된 파트너가 없어요 — 관리자가 파트너를 등록하면 여기에서 장착할 수 있어요.</p>';
    } else if (!ids.length) {
      listHtml = '<div class="cd2-emptybox"><b>보유한 파트너가 없어요</b>' +
        '<p>보유 파트너 ' + fmt(supOwnedIds().length) + '종 중 이 카드에 맞는 파트너가 없어요. ' + ico('warp') + ' 파트너 뽑기로 모아 보세요.</p>' +
        '<button class="ghost-btn sm" id="cd2SupBox2" type="button">' + ico('warp') + ' 내 파트너</button></div>';
    } else {
      listHtml = '<div class="cd2-pt-list-h">보유 파트너 <b>' + fmt(ids.length) + '</b>종 · 누르면 바로 ' + (cur ? '교체' : '장착') + '</div>' +
        '<div class="cd2-pt-list">' + ids.map(function (sid) {
          var sp = E.supporterById(sid), sb = E.supporterBonus(sp, id), eq = supEquippedCount(sid), ownN = supOwned(sid);
          var isOn = !!(cur && cur.id === sid);
          var can = E.canEquipSupporter(sp, id);
          var req = (E.supporterRequireLabel ? E.supporterRequireLabel(sp) : '');
          var full = !isOn && eq >= ownN;
          return '<button class="cd2-pt-item' + (isOn ? ' is-on' : '') + (full ? ' is-full' : '') + (can ? '' : ' is-locked') + ' ' + gradeClass(sp.grade) + '" type="button" data-cd2-sup="' + esc(sid) + '"' + (can ? (full ? ' disabled' : '') : ' disabled aria-disabled="true"') + ' style="--g:' + META[sp.grade].color + '">' +
              supArtHtml(sp, 'sup-art cd2-pt-art sm') +
              '<span class="cd2-pt-info">' +
                '<span class="cd2-pt-name-row"><i class="enh-g">' + esc(sp.grade) + '</i><b>' + esc(sp.name) + '</b>' + (isOn ? '<em class="cd2-pt-on">✓ 장착 중</em>' : '') + (can ? '' : '<em class="sp-lock-win">' + ico('lock') + ' ' + esc(req) + '</em>') + '</span>' +
                '<span class="cd2-pt-sub">' + esc(sp.sub || supTargetLabel(sp)) + '</span>' +
                supBonusChips(sb, 'sm') +
                (sp.effect ? '<span class="cd2-pt-effect">' + ico('warp') + ' ' + esc(sp.effect) + '</span>' : '') +
                '<span class="cd2-pt-meta">' + esc(supTargetLabel(sp)) + ' · 장착 ' + fmt(eq) + '/' + fmt(ownN) + (full ? ' · 다른 카드에서 사용 중' : '') + '</span>' +
              '</span>' +
              '<span class="cd2-pt-act">' + (can ? (isOn ? '장착 중' : (cur ? '교체' : '장착')) : ico('lock') + ' 전용') + '</span>' +
            '</button>';
        }).join('') + '</div>' +
        '<div class="cd2-pt-foot"><button class="ghost-btn sm" id="cd2SupBox" type="button">' + ico('warp') + ' 내 파트너 전체 보기</button></div>';
    }
    return '<div class="cd2-pane cd2-pt">' + nowHtml + listHtml +
      (cur ? '' : '<p class="cd2-note">' + ico('bulb') + ' 파트너를 장착하면 보너스 HP · 공격력 · 방어력이 이 카드의 전투 스탯에 바로 더해져요. 전용 대상 카드와 일치하면 ×' + E.SUPPORTER_MATCH_MUL + ' 보너스!</p>') +
      cd2AllPartnersHtml(card, ids) +
    '</div>';
  }
  /** 🤝 파트너 탭 — 전체 파트너(미보유 포함) · 전용 제한 · 획득처 */
  function cd2AllPartnersHtml(card, ownedIds) {
    var all = (E.supporters ? E.supporters() : []).filter(function (sp) { return sp && sp.inGacha !== false; });
    if (!all.length) return '';
    var have = {};
    (ownedIds || []).forEach(function (id) { have[id] = 1; });
    var rows = all.map(function (sp) {
      var can = E.canEquipSupporter(sp, card.id);
      var own = have[sp.id];
      var req = (E.supporterRequireLabel ? E.supporterRequireLabel(sp) : '');
      var meta = META[sp.grade] || META['SSS+'];
      return '<li class="cd2-pt-all-item' + (can ? '' : ' is-locked') + (own ? ' is-own' : ' is-missing') + '" style="--g:' + meta.color + '">' +
        '<span class="pa-g">' + esc(sp.grade) + '</span>' +
        '<span class="pa-main"><b>' + esc(sp.name) + '</b>' +
          '<i>' + esc(sp.effect || sp.sub || '') + '</i>' +
          '<em>' + esc(E.supporterRequireLabel ? (can ? '이 카드에 장착 가능' : req + ' 전용') : '') + '</em>' +
        '</span>' +
        '<span class="pa-state">' + (own ? (can ? '장착 가능' : ico('lock') + ' 전용') : '미보유') + '</span>' +
      '</li>';
    }).join('');
    return '<div class="bt-board pt-board">' +
      '<div class="bt-head"><b>' + ico('warp') + ' 전체 파트너</b>' +
        '<span class="bt-tier">' + fmt(all.length) + '종 · 보유 ' + fmt(ownedIds.length) + '종</span></div>' +
      '<ul class="cd2-pt-all">' + rows + '</ul>' +
      '<p class="bt-foot">' + ico('bulb') + ' 미보유 파트너는 🌠 파트너 뽑기 · 🍋 Special Partner 에서 만날 수 있어요. 전용 파트너는 지정 카드에만 장착됩니다.</p>' +
    '</div>';
  }

  /** ♻️ 분해 탭 — 중복 1장 / 다중 / 중복 전부 / 전체 일괄 + 획득 재화 미리보기 */
  function cd2DismantlePanel(card, ctx) {
    var id = card.id, own = ctx.own, g = gemsFor(card), dup = Math.max(0, own - 1);
    var dupTotal = 0, dupGems = 0, ownedKinds = 0;
    E.POOL.forEach(function (c) {
      if (c.deleted) return;
      var n = ownedCount(c.id);
      if (!n) return;
      ownedKinds += 1;
      if (n > 1) { dupTotal += n - 1; dupGems += (n - 1) * gemsFor(c); }
    });
    var defN = dup > 0 ? Math.min(dup, own) : 1;
    return '<div class="cd2-pane cd2-dis">' +
      '<div class="cd2-dis-sum">' +
        '<span class="cd2-dsum"><i>보유</i><b>×' + fmt(own) + '</b></span>' +
        '<span class="cd2-dsum"><i>1장당 분해</i><b>' + ico('jade') + ' ' + fmt(g) + '</b></span>' +
        '<span class="cd2-dsum hi"><i>중복 ' + fmt(dup) + '장 분해 시</i><b>' + ico('jade') + ' ' + fmt(dup * g) + '</b></span>' +
      '</div>' +
      '<div class="cd2-dis-grid">' +
        '<div class="cd2-dis-card"><b>' + ico('recycle') + ' 중복 1장 분해</b><p>중복 1장만 분해해요. 원본 1장은 그대로 남아요.</p>' +
          '<button class="ghost-btn sm" type="button" data-cd2-dis1="' + esc(id) + '"' + (dup ? '' : ' disabled') + '>1장 분해 → +' + ico('jade') + ' ' + fmt(g) + '</button></div>' +
        '<div class="cd2-dis-card"><b>' + ico('recycle') + ' 다중 분해</b><p>원하는 장수만큼 분해해요. (1 ~ ' + fmt(own) + '장)</p>' +
          '<div class="cd2-dis-multi">' +
            '<input type="number" id="cd2DisN" min="1" max="' + own + '" step="1" value="' + defN + '" inputmode="numeric" aria-label="분해할 장수" />' +
            '<span id="cd2DisPrev">+' + ico('jade') + ' ' + fmt(defN * g) + '</span>' +
            '<button class="solid-btn sm" type="button" id="cd2DisGo">분해</button>' +
          '</div></div>' +
        '<div class="cd2-dis-card"><b>' + ico('recycle') + ' 중복 전부 분해</b><p>중복 ' + fmt(dup) + '장을 한 번에 분해해요. (1장은 유지)</p>' +
          '<button class="ghost-btn sm" type="button" data-cd2-disdupe="' + esc(id) + '"' + (dup ? '' : ' disabled') + '>중복 ' + fmt(dup) + '장 분해 → +' + ico('jade') + ' ' + fmt(dup * g) + '</button></div>' +
      '</div>' +
      '<div class="cd2-dis-all">' +
        '<div><b>' + ico('box') + ' 전체 카드 중복 일괄 분해</b>' +
          '<p>모든 카드를 1장씩만 남기고 중복만 한꺼번에 분해해요. 강화 레벨은 그대로 유지돼요.</p>' +
          '<span class="cd2-dis-allnums">보유 카드 <b>' + fmt(ownedKinds) + '</b>종 · 중복 <b>' + fmt(dupTotal) + '</b>장 → ' + ico('jade') + ' <b>' + fmt(dupGems) + '</b></span></div>' +
        '<button class="solid-btn sm" id="cd2DisAll" type="button"' + (dupTotal ? '' : ' disabled') + '>' + (dupTotal ? '일괄 분해 (+' + ico('jade') + ' ' + fmt(dupGems) + ')' : '분해할 중복 없음') + '</button>' +
      '</div>' +
      '<p class="cd2-danger-note">' + ico('warn') + ' 1장뿐인 카드를 분해하면 도감에서 사라지고 강화 · 레벨도 함께 초기화돼요. 보유 카드가 줄어들면 다시 뽑을 수 있어요.</p>' +
      cd2DisGuideHtml(card, own, dup, g) +
    '</div>';
  }
  /** ♻️ 분해 탭 — 단가 · 분해 후 재화 변화 · 강화 vs 분해 가이드 */
  function cd2DisGuideHtml(card, own, dup, g) {
    var gemsNow = Number(state.gems) || 0;
    var lv = enhLevel(card.id);
    var keepForMax = Math.max(0, ENH_MAX - lv);       // 최대 강화에 필요한 중복
    var canMax = dup >= keepForMax && ENH_MAX > lv;
    var rows = [1, Math.max(1, dup), own].filter(function (n, i, arr) { return arr.indexOf(n) === i; }).map(function (n) {
      var total = n * g;
      return '<li><b>' + fmt(n) + '장</b><span>' + ico('jade') + ' +' + fmt(total) + '</span>' +
        '<i>분해 후 은하옥 ' + fmt(gemsNow + total) + '</i></li>';
    }).join('');
    return '<div class="bt-board dis-board">' +
      '<div class="bt-head"><b>' + ico('recycle') + ' 분해 보상 · 재화 변화</b>' +
        '<span class="bt-tier">장당 ' + ico('jade') + ' ' + fmt(g) + ' · 현재 은하옥 ' + fmt(gemsNow) + '</span></div>' +
      '<ul class="dis-scale">' + rows + '</ul>' +
      '<div class="dis-guide ' + (canMax ? 'is-warn' : '') + '">' +
        '<b>' + ico(canMax ? 'bolt' : 'check') + ' 어떤 걸 고를까?</b>' +
        '<p>' + (ENH_MAX <= lv
          ? '이미 <b>최대 강화(+10)</b>예요 — 남은 중복은 분해해 은하옥으로 바꾸는 게 이득입니다.'
          : (canMax
            ? '중복 <b>' + fmt(dup) + '장</b>으로 <b>+' + (lv + keepForMax) + '강</b>까지 갈 수 있어요 — 강화를 먼저 하는 쪽을 추천합니다. (강화 1당 HP +14% · 공격 +11% · 방어 +9%)'
            : '최대 강화까지 <b>' + fmt(keepForMax) + '장</b>이 더 필요해요. 중복 ' + fmt(dup) + '장을 모두 분해하면 은하옥 ' + ico('jade') + ' <b>' + fmt(dup * g) + '</b>을 얻습니다.')) + '</p>' +
      '</div>' +
    '</div>';
  }

  function renderCardDetail(body) {
    var card = cardDetailId ? E.BY_ID[cardDetailId] : null;
    if (!card || !ownedCount(card.id)) {
      body.innerHTML = '<p class="empty-note">보유하지 않은 카드예요.</p>';
      return;
    }
    var id = card.id, meta = META[card.grade];
    var own = ownedCount(id), lv = enhLevel(id);
    var st = Battle.stats(card.grade, own, 1, lv, card);
    var sk = skillOf(card, lv);
    var curSup = E.equippedSupporter(state, id);
    var supOK = !E.canEquipSupporterOn || E.canEquipSupporterOn(card);
    var isRep = state.representative === id;
    var ctx = { id: id, own: own, lv: lv, st: st };

    var supMini = supOK
      ? '<button class="cd2-supmini' + (curSup ? ' is-on' : '') + '" type="button" data-cdtab="partner" title="파트너 탭으로">' +
          '<span class="cd2-sm-ic">' + ico('warp') + '</span>' +
          '<span class="cd2-sm-tx"><i>장착 파트너</i><b>' + (curSup ? esc(curSup.name) + ' <em>' + esc(curSup.grade) + '</em>' : '없음 — 눌러서 장착') + '</b></span>' +
          '<i class="cd2-sm-go">' + (curSup ? '교체' : '장착') + '</i>' +
        '</button>'
      : '<div class="cd2-supmini is-locked"><span class="cd2-sm-ic">' + ico('lock') + '</span><span class="cd2-sm-tx"><i>파트너</i><b>S등급 이상 카드부터 장착할 수 있어요</b></span><i class="cd2-sm-go">' + esc(card.grade) + '</i></div>';

    var skillHtml = sk
      ? '<div class="cd-skill cd2-skill">' +
          '<div class="cd-skill-head">' +
            '<span class="cds-art" aria-hidden="true">' + sk.icon + '</span>' +
            '<b>' + esc(sk.name) + '</b>' +
            '<span class="cd-skill-type">' + esc(sk.label) + '</span>' +
            '<span class="cd-skill-sp">' + ico('swirl') + ' 기 ' + sk.cost + ' 소모</span>' +
          '</div>' +
          '<ul class="cd-skill-lines">' + sk.lines.map(function (l) { return '<li>' + esc(l) + '</li>'; }).join('') + '</ul>' +
        '</div>'
      : '';

    var tabDefs = {
      enhance: lv >= ENH_MAX ? 'MAX' : '+' + lv,
      level: 'Lv.' + cardLv(id),
      partner: !supOK ? '잠금' : (curSup ? '장착' : '없음'),
      dismantle: '중복 ' + Math.max(0, own - 1)
    };
    var tabsHtml = '<div class="cd2-tabs" role="tablist" aria-label="카드 육성 탭">' + CD2_TABS.map(function (t) {
      var on = cardTab === t[0];
      return '<button class="cd2-tab' + (on ? ' is-on' : '') + '" type="button" role="tab" aria-selected="' + on + '" data-cdtab="' + t[0] + '">' +
        ico(t[1]) + ' <span>' + t[2] + '</span><i>' + tabDefs[t[0]] + '</i></button>';
    }).join('') + '</div>';

    var panelHtml = cardTab === 'level' ? cd2LevelPanel(card, ctx)
      : (cardTab === 'partner' ? cd2PartnerPanel(card, ctx)
      : (cardTab === 'dismantle' ? cd2DismantlePanel(card, ctx) : cd2EnhancePanel(card, ctx)));

    body.innerHTML =
      '<div class="cd2 ' + gradeClass(card.grade) + '" style="--g:' + meta.color + '">' +
        '<aside class="cd2-side">' +
          '<div class="cd2-art" id="cd2Art"></div>' +
          '<div class="cd2-ident">' +
            '<p class="cd2-grade"><span class="cd-g">' + esc(card.grade) + '</span><span>' + esc(meta.label || '') + '</span></p>' +
            '<h3 class="cd2-name">' + esc(card.name) + '</h3>' +
            '<p class="cd2-title">' + esc(card.title || '') + '</p>' +
            (ncOn('weaknessBreak') && window.NebulaNewContent ? '<p class="cd2-elem-line">' + window.NebulaNewContent.elementBadge(card) + ' <span>속성 — 적의 같은 약점 속성으로 공격하면 <b>강인성</b>이 감소하고 0이 되면 <b>약점 격파</b>!</span></p>' : '') +
            '<div class="cd2-tags">' + posBadgeHtml(card) + elemBadgeHtml(card) + roleBadgeHtml(card) + '</div>' +
          '</div>' +
          '<div class="cd2-levelrow">' +
            '<span class="cd2-lvchip">' + ico('growth') + ' Lv.<b>' + cardLv(id) + '</b></span>' +
            '<span class="cd2-enhchip' + (lv >= ENH_MAX ? ' max' : '') + '">' + (lv >= ENH_MAX ? ico('sparkle') + ' MAX' : ico('bolt') + ' 강화 <b>+' + lv + '</b>') + '</span>' +
            '<span class="cd2-ownchip">보유 <b>×' + fmt(own) + '</b></span>' +
            (window.GachaBT ? '<span class="cd2-btchip" title="' + esc(GachaBT.titleOf(card)) + '">' + ico('sparkle') + ' 돌파 <b>' + lv + '/10</b></span>' : '') +
          '</div>' +
          '<div class="cd2-stats">' +
            cd2StatTile('공격', ico('sword'), st.atk, null) +
            cd2StatTile('방어', ico('shield'), st.def, null) +
            cd2StatTile('체력', ico('heart'), st.hp, null) +
            cd2StatTile('전투력', ico('bolt'), combatPower(st), null) +
          '</div>' +
          supMini +
          skillHtml +
          '<div class="cd2-side-actions">' +
            '<button class="ghost-btn' + (isRep ? ' gold' : '') + '" id="cd2Rep" type="button">' + (isRep ? '★ 대표 해제' : '☆ 대표로 지정') + '</button>' +
            '<button class="ghost-btn" id="cd2Back" type="button">' + (cardDetailFrom === 'roster' ? '← 보유 카드로' : '← 도감으로') + '</button>' +
          '</div>' +
        '</aside>' +
        '<section class="cd2-main">' + tabsHtml + '<div class="cd2-panel" role="tabpanel">' + panelHtml + '</div></section>' +
      '</div>';

    var artHost = $('#cd2Art', body);
    if (artHost) artHost.appendChild(buildCard(card, {}));
    /* 좌우 2단이 각자 스크롤 — 새로 그릴 때마다 맨 위에서 시작 */
    try {
      $$('.cd2-side, .cd2-main', body).forEach(function (el) { el.scrollTop = 0; });
    } catch (e) {}
    bindLevelUpButtons(body);

    /* 탭 전환 */
    $$('[data-cdtab]', body).forEach(function (b) {
      b.addEventListener('click', function () {
        var t = b.dataset.cdtab;
        if (!t || (t === cardTab && b.classList.contains('cd2-tab'))) return;
        if (t !== 'enhance' && t !== 'level' && t !== 'partner' && t !== 'dismantle') return;
        cardTab = t;
        if (window.Sound) window.Sound.ui('tab');
        cd2Refresh();
      });
    });

    /* 대표 · 돌아가기 */
    var repBtn = $('#cd2Rep', body);
    if (repBtn) repBtn.addEventListener('click', function () {
      if (state.representative === id) {
        state.representative = null;
        toast('대표 아이템을 자동 선택(최고 등급)으로 되돌렸어요.');
      } else {
        state.representative = id;
        toast('★ ' + card.name + ' — 대표 아이템으로 설정했어요!', 'gold');
      }
      ensureAchState();
      if (state.representative) state.achievementStats.representativeSet = 1;
      logActivity('rep', '★ 대표 아이템을 ' + card.grade + ' ' + card.name + (state.representative ? '으로 변경' : '에서 자동으로 되돌림'),
        { card: card.name, grade: card.grade });
      saveState();
      renderStatus();
      cd2Refresh();
    });
    var backBtn = $('#cd2Back', body);
    if (backBtn) backBtn.addEventListener('click', cd2GoBack);

    /* ⚡ 강화 탭 바인딩 */
    var enh1 = $('#cd2Enh1', body);
    if (enh1) enh1.addEventListener('click', function () {
      var before = enhLevel(id);
      if (!enhanceCard(id)) return;
      btAnnounce(id, before);
      cd2Refresh();
    });
    var enhM = $('#cd2EnhMax', body);
    if (enhM) enhM.addEventListener('click', async function () {
      var curLv = enhLevel(id), curOwn = ownedCount(id);
      var steps = Math.min(ENH_MAX - curLv, Math.max(0, curOwn - 1));
      if (!steps) return;
      var ok = await appConfirm({
        title: '최대 강화', icon: ico('bolt'), tone: 'gold',
        message: '「' + card.name + '」 최대 강화\n\n· 중복 ' + steps + '장 소모 → +' + (curLv + steps) + '강\n· 원본 1장은 유지됩니다\n\n진행할까요?',
        confirmLabel: '최대 강화', cancelLabel: '취소'
      });
      if (!ok) return;
      var beforeM = enhLevel(id);
      for (var k = 0; k < steps; k++) { if (!enhanceCard(id)) break; }
      btAnnounce(id, beforeM);
      cd2Refresh();
    });

    /* 🧪 레벨업 탭 바인딩 */
    var lv1 = $('#cd2Lv1', body);
    if (lv1) lv1.addEventListener('click', function () { potionUseForLevels(id, 1); });
    var lv5 = $('#cd2Lv5', body);
    if (lv5) lv5.addEventListener('click', function () { potionUseForLevels(id, 5); });
    var lvM = $('#cd2LvMax', body);
    if (lvM) lvM.addEventListener('click', function () { potionUseMax(id); });

    /* 🤝 파트너 탭 바인딩 */
    var un = $('#cd2SupUnequip', body);
    if (un) un.addEventListener('click', function () { unequipSupporter(id); });
    $$('[data-cd2-sup]', body).forEach(function (b) {
      b.addEventListener('click', function () {
        var sid = b.dataset.cd2Sup, sp = E.supporterById(sid);
        if (!E.canEquipSupporter(sp, id)) {
          toast((E.supporterRequireLabel ? E.supporterRequireLabel(sp) : '전용 카드') + '에게만 장착할 수 있어요.', 'warn');
          return;
        }
        equipSupporter(id, sid);
      });
    });
    $$('#cd2SupBox, #cd2SupBox2', body).forEach(function (b) {
      b.addEventListener('click', function () { openSupporterBox(); });
    });

    /* ♻️ 분해 탭 바인딩 */
    $$('[data-cd2-dis1]', body).forEach(function (b) {
      b.addEventListener('click', function () { doDismantleOne(id); });
    });
    $$('[data-cd2-disdupe]', body).forEach(function (b) {
      b.addEventListener('click', async function () {
        await doDismantleDupesOf(id);
        if (currentModal && currentModal.id === 'carddetail') cd2Refresh();
      });
    });
    var disN = $('#cd2DisN', body);
    var disGo = $('#cd2DisGo', body);
    function cd2DisPreview() {
      if (!disN) return 1;
      var maxN = Math.max(1, ownedCount(id));
      var n = Math.round(Number(disN.value) || 1);
      if (n < 1) n = 1; if (n > maxN) n = maxN;
      disN.value = n;
      var prev = $('#cd2DisPrev', body);
      if (prev) prev.innerHTML = '+' + ico('jade') + ' ' + fmt(n * gemsFor(card));
      return n;
    }
    if (disN) disN.addEventListener('input', cd2DisPreview);
    if (disGo) disGo.addEventListener('click', async function () {
      var n = cd2DisPreview();
      await doDismantleCount(id, n);
    });
    var disAll = $('#cd2DisAll', body);
    if (disAll) disAll.addEventListener('click', async function () {
      await doDismantleDupes();
      if (currentModal && currentModal.id === 'carddetail') cd2Refresh();
    });
  }

  /* 기록 · 통계 */
  function renderStats(body) {
    var s = E.computeStats(state);
    var counts = state.gradeCounts;
    var maxCount = Math.max.apply(null, ORDER.map(function (g) { return counts[g] || 0; }).concat([1]));

    var bars = ORDER.slice().reverse().map(function (g) {
      var c = counts[g] || 0;
      return '<div class="grade-bar ' + gradeClass(g) + '" style="--g:' + META[g].color + ';--glow:' + META[g].glow + '">' +
        '<span style="font-family:var(--font-disp);color:' + META[g].color + ';font-weight:900">' + g + '</span>' +
        '<span class="gb-track"><i class="gb-fill" style="width:' + (c / maxCount * 100) + '%"></i></span>' +
        '<span class="gb-val">' + fmt(c) + ' · ' + (s.totalPulls ? (c / s.totalPulls * 100).toFixed(2) : '0.00') + '%</span>' +
        '</div>';
    }).join('');

    var histRows = state.sssPlus.slice().reverse().map(function (e) {
      var kind = e.banner === 'standard' ? '<span class="hres off">' + ico('galaxy') + ' 상시(픽뚫 풀)</span>'
        : (e.guaranteed ? '<span class="hres guar">확천 픽업</span>'
          : (e.featured ? '<span class="hres pick">픽업 50:50 승</span>' : '<span class="hres off">픽뚫 50:50 패</span>'));
      return '<div class="hist-row ' + gradeClass('SSS+') + '" style="--g:' + META['SSS+'].color + '">' +
        '<span class="hg">#' + e.index + '</span>' +
        '<span class="hcy"><b>' + e.cycle + '</b>뽑</span>' +
        '<span>' + e.name + (e.fromPity ? ' <small style="color:#ffd166">· 천장</small>' : '') + '</span>' +
        kind + '</div>';
    }).join('') || '<p class="empty" style="color:#6d759b;font-size:12px">아직 SSS+ 획득 기록이 없습니다.</p>';

    body.innerHTML =
      '<div class="stat-grid">' +
        '<div class="stat"><i>총 뽑기</i><b>' + fmt(s.totalPulls) + '</b><small>회</small></div>' +
        '<div class="stat hi"><i>SSS+ 획득</i><b>' + s.sssPlusCount + '</b><small>장</small></div>' +
        '<div class="stat"><i>평균 천장</i><b>' + (s.sssPlusCount ? s.avgCycle.toFixed(1) : '—') + '</b><small>뽑 / SSS+</small></div>' +
        '<div class="stat"><i>반천장 승률</i><b>' + (s.fiftyFiftyAttempts ? Math.round(s.fiftyFiftyRate * 100) + '%' : '—') + '</b><small>' + s.fiftyFiftyWins + ' / ' + s.fiftyFiftyAttempts + ' (50:50)</small></div>' +
        '<div class="stat"><i>픽업 획득</i><b>' + s.pickupCount + '</b><small>확천 ' + s.guaranteedCount + ' 포함</small></div>' +
        '<div class="stat"><i>픽뚫</i><b>' + s.offrateCount + '</b><small>회</small></div>' +
        '<div class="stat"><i>최단 / 최장</i><b>' + (s.sssPlusCount ? s.bestCycle + ' / ' + s.worstCycle : '—') + '</b><small>뽑</small></div>' +
        '<div class="stat"><i>90뽑 확정 발동</i><b>' + s.pityCount + '</b><small>회</small></div>' +
        '<div class="stat"><i>도감</i><b>' + s.ownedCount + ' / ' + s.totalCards + '</b><small>(' + Math.round(s.ownedCount / s.totalCards * 100) + '%)</small></div>' +
      '</div>' +
      '<div id="statsPullLog"></div>' +
      '<div class="grade-bars">' + bars + '</div>' +
      '<div class="hist"><h3>SSS+ 획득 내역</h3><div class="hist-list">' + histRows + '</div></div>' +
      '<div class="actions-row">' +
        '<button class="ghost-btn" id="btnResetAll">기록 · 재화 초기화</button>' +
      '</div>';

    /* 📊 뽑기 횟수 — 총/배너별 누적 · 현재 마지막 SSS+ 이후 스택 · SSS+ 몇 뽑 만에 */
    var plBox = $('#statsPullLog', body);
    if (plBox) renderPullLog(plBox);


    $('#btnResetAll', body).addEventListener('click', async function () {
      if (!(await appConfirm({ title: '기록 · 재화 초기화', tone: 'danger', icon: ico('refresh'), message: '뽑기 기록, 재화, 도감을 모두 초기화할까요? (업로드한 카드 이미지는 유지됩니다)', confirmLabel: '초기화', cancelLabel: '취소' }))) return;
      state = E.createState();
      saveState();
      renderStatus();
      refreshModal();
      toast('기록을 초기화했습니다.');
    });
  }

  /* 카드 이미지 관리 */
  function renderImages(body) {
    var loaded = Object.keys(images).length;
    var items = E.POOL.map(function (c) {
      var has = !!images[c.id];
      return '<div class="img-item ' + gradeClass(c.grade) + '">' +
        '<div class="thumb" data-thumb="' + c.id + '">' + (has ? '' : placeholderSVG(c, META[c.grade])) + '</div>' +
        '<div class="meta"><b>' + c.name + '</b><span>' + c.grade + '</span></div>' +
        '<div class="meta" style="color:#6d759b;font-size:10px;font-family:var(--font-disp)">' + c.id + '</div>' +
        '<div class="row">' +
          '<button data-up="' + c.id + '">사진 선택</button>' +
          '<button data-rm="' + c.id + '" class="' + (has ? 'loaded' : '') + '">' + (has ? '초기화 ✓' : '초기화') + '</button>' +
        '</div>' +
        '<input type="file" accept="image/*" hidden data-input="' + c.id + '">' +
        '</div>';
    }).join('');

    body.innerHTML =
      '<div class="img-note">사진을 미리 넣어보는 화면입니다. 고른 이미지는 <b>이 브라우저에만</b> 저장되며(localStorage), 업로드한 카드는 배너 · 뽑기 결과 · 도감에 바로 반영됩니다.<br>' +
      '영구 반영은 저장소의 <code>assets/cards/</code> 폴더에 <code>[카드ID].webp</code>(또는 .png/.jpg)로 넣고 <code>data/pool.js</code>의 <code>img</code> 값을 경로로 바꾸면 됩니다.</div>' +
      '<p class="img-count">업로드된 이미지 <b style="color:#5ce1b9">' + loaded + '</b> / ' + E.POOL.length + '장' + (storageOK ? '' : ' · 이 브라우저는 저장이 지원되지 않습니다') + '</p>' +
      '<div class="img-grid">' + items + '</div>' +
      (loaded ? '<div class="actions-row"><button class="danger-btn" id="btnResetImages">업로드 이미지 전체 초기화</button></div>' : '');

    $$('[data-thumb]', body).forEach(function (thumb) {
      var id = thumb.dataset.thumb;
      if (images[id]) {
        var img = new Image();
        img.src = images[id];
        img.alt = '';
        thumb.appendChild(img);
      }
    });

    $$('[data-up]', body).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var inp = $('[data-input="' + btn.dataset.up + '"]', body);
        if (inp) inp.click();
      });
    });

    $$('[data-input]', body).forEach(function (inp) {
      inp.addEventListener('change', function () {
        var file = inp.files && inp.files[0];
        if (!file) return;
        if (!/^image\//.test(file.type)) { toast('이미지 파일만 올릴 수 있습니다.', 'warn'); return; }
        readImage(file, function (dataUrl) {
          images[inp.dataset.input] = dataUrl;
          if (!saveImages()) { delete images[inp.dataset.input]; return; }
          renderBanner();
          renderStatus();
          refreshModal();
          toast('이미지를 적용했습니다.');
        });
      });
    });

    $$('[data-rm]', body).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.dataset.rm;
        if (!images[id]) { toast('업로드된 이미지가 없습니다.'); return; }
        delete images[id];
        saveImages();
        renderBanner();
        renderStatus();
        refreshModal();
        toast('이미지를 초기화했습니다.');
      });
    });

    var resetAll = $('#btnResetImages', body);
    if (resetAll) resetAll.addEventListener('click', async function () {
      if (!(await appConfirm({ title: '업로드 이미지 초기화', tone: 'danger', icon: ico('image'), message: '업로드한 카드 이미지를 모두 지울까요?', confirmLabel: '모두 지우기', cancelLabel: '취소' }))) return;
      images = {};
      saveImages();
      renderBanner();
      renderStatus();
      refreshModal();
      toast('업로드 이미지를 모두 초기화했습니다.');
    });
  }

  /** 🖼️ 관리자 이미지 업로드 공통 — 캔버스로 최대 maxDim(기본 720px) · JPEG 0.82 자동 압축
   *  · iPad 사진(3~10MB)을 그대로 base64 로 보내면 12초 타임아웃/용량 초과로 저장이 실패합니다 */
  function compressImageFile(file, cb, opts) {
    opts = opts || {};
    var maxDim = Math.max(160, Math.min(1600, Number(opts.maxDim) || 720));
    var quality = Math.max(0.4, Math.min(0.95, Number(opts.quality) || 0.82));
    var bg = opts.bg || '#0a0c18';
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      var img = new Image();
      img.onload = function () {
        try {
          var iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
          var scale = Math.min(1, maxDim / iw, maxDim / ih);
          var w = Math.max(1, Math.round(iw * scale));
          var h = Math.max(1, Math.round(ih * scale));
          var c = document.createElement('canvas');
          c.width = w; c.height = h;
          var cx = c.getContext('2d');
          cx.fillStyle = bg;
          cx.fillRect(0, 0, w, h);
          cx.drawImage(img, 0, 0, w, h);
          var out;
          try { out = c.toDataURL('image/jpeg', quality); } catch (e) { out = String(reader.result || ''); }
          cb(out, { w: w, h: h, bytes: Math.round(String(out).length * 0.75), before: file.size || 0 });
        } catch (e) {
          cb(String(reader.result || ''), { w: img.width, h: img.height, bytes: Math.round(String(reader.result || '').length * 0.75), before: file.size || 0 });
        }
      };
      img.onerror = function () { if (opts.onError) opts.onError('이미지를 읽지 못했습니다.'); else toast('이미지를 읽지 못했습니다.', 'warn'); };
      img.src = reader.result;
    };
    reader.onerror = function () { if (opts.onError) opts.onError('파일을 읽지 못했습니다.'); else toast('파일을 읽지 못했습니다.', 'warn'); };
    reader.readAsDataURL(file);
  }

  function readImage(file, cb) {
    compressImageFile(file, cb, { maxDim: 720, quality: 0.82 });
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  🗜️ 저장 직전 대용량 이미지 재압축 (v3.97)
   * ------------------------------------------------------------------
   *  · 예전에 저장된 7MB `data:image/png;base64,...` 같은 문자열이 그대로 남아 있으면
   *    그 항목을 저장할 때마다 7MB 를 다시 보내야 해서 휴대폰 회선에서 반드시 실패합니다.
   *  · 그래서 **저장하는 순간** data:image 이고 250KB 를 넘으면 캔버스로 다시 압축합니다.
   *    (해상도·품질을 단계적으로 낮춰 250KB 이하를 확보 · 실패해도 원본을 그대로 보존)
   *  · http(s) URL · 동영상은 건드리지 않습니다.
   * ================================================================== */
  var IMG_SAVE_LIMIT = 250 * 1024;          // 서버로 보낼 base64 허용치 (약 250KB)

  function dataUrlBytes(s) { return Math.round(String(s || '').length * 0.75); }
  function fmtKB(bytes) {
    var n = Number(bytes) || 0;
    return n >= 1024 * 1024 ? (n / 1024 / 1024).toFixed(1) + 'MB' : Math.max(1, Math.round(n / 1024)) + 'KB';
  }

  /** data:image 문자열을 250KB 이하로 재압축 — Promise<string> (항상 resolve) */
  function shrinkImageDataUrl(src, limit) {
    var cap = Number(limit) || IMG_SAVE_LIMIT;
    return new Promise(function (resolve) {
      var s = String(src || '');
      if (!s || s.indexOf('data:image') !== 0) return resolve(s);      // URL · 동영상 · 빈값
      if (dataUrlBytes(s) <= cap) return resolve(s);                    // 이미 충분히 작음
      var img = new Image();
      var done = false;
      var finish = function (out) { if (done) return; done = true; resolve(out || s); };
      var timer = setTimeout(function () { finish(s); }, 8000);         // 혹시 모를 정지 방지
      img.onload = function () {
        try {
          var iw = img.naturalWidth || img.width || 720;
          var ih = img.naturalHeight || img.height || 960;
          var steps = [
            { dim: 900, q: 0.82 }, { dim: 760, q: 0.78 }, { dim: 680, q: 0.72 },
            { dim: 600, q: 0.68 }, { dim: 520, q: 0.62 }, { dim: 460, q: 0.56 }
          ];
          var best = null;
          for (var i = 0; i < steps.length; i++) {
            var st = steps[i];
            var scale = Math.min(1, st.dim / iw, st.dim / ih);
            var w = Math.max(1, Math.round(iw * scale));
            var h = Math.max(1, Math.round(ih * scale));
            var c = document.createElement('canvas');
            c.width = w; c.height = h;
            var cx = c.getContext('2d');
            if (!cx) break;
            cx.fillStyle = '#0a0c18';
            cx.fillRect(0, 0, w, h);
            cx.drawImage(img, 0, 0, w, h);
            var out = c.toDataURL('image/jpeg', st.q);
            best = out;
            if (dataUrlBytes(out) <= cap) break;
          }
          clearTimeout(timer);
          /* 압축 결과가 원본보다 크면 원본 유지 */
          if (best && dataUrlBytes(best) < dataUrlBytes(s)) finish(best);
          else finish(s);
        } catch (e) {
          clearTimeout(timer);
          finish(s);
        }
      };
      img.onerror = function () { clearTimeout(timer); finish(s); };
      img.src = s;
    });
  }

  /** 레코드의 img(data:image) 를 저장 직전에 재압축 — Promise<record> */
  function compactRecordImage(rec, limit) {
    if (!rec || typeof rec !== 'object') return Promise.resolve(rec);
    var src = rec.img;
    if (typeof src !== 'string' || src.indexOf('data:image') !== 0) return Promise.resolve(rec);
    return shrinkImageDataUrl(src, limit).then(function (out) {
      if (out && out !== src) { rec.img = out; rec.imgBytes = dataUrlBytes(out); }
      return rec;
    });
  }

  /** 저장 상태 문구에 쓸 이미지 용량 (0 = 이미지 없음) */
  function recImageBytes(rec) {
    return rec && typeof rec.img === 'string' && rec.img.indexOf('data:') === 0 ? dataUrlBytes(rec.img) : 0;
  }

  /* ════════════════════════════════════════════════════════════════════════
   *  내 프로필 · 대표 아이템 · 친구 · 자랑 피드 · 돈 벌기 (미니게임)
   * ══════════════════════════════════════════════════════════════════════ */

  /* ── 충전 코드 ──
   *  · Singmingee(대소문자 무시) 전용: 무료 충전 + 충전 코드 생성/관리
   *  · 그 외 사용자: 무료 충전 대신 [🎟️ 충전 코드 입력] 버튼
   *  · 코드는 /gacha/codes/{code} 에 저장, 사용 기록은 내 state.redeemedCodes 에 남음
   */
  var DEFAULT_CODES = {
    'NEBULA-GIFT-2026': { tickets: 20, stdTickets: 10, gems: 1600, label: '기본 충전 코드' }
  };
  var codesCache = null;
  var codesWatchdog = null, codesLoadingAt = 0;

  function isOwnerId(id) { return String(id || '').toLowerCase() === 'singmingee'; }
  function isOwner() { return !!(auth.user && isOwnerId(auth.user.id)); }
  /* 🧪 신규 4대 콘텐츠 — 관리자(Singmingee) 또는 공개 플래그가 true 일 때만 노출 */
  function ncOn(key) { if (isOwner()) return true; return !!(window.NebulaNewContent && window.NebulaNewContent.flagOn(key)); }
  function ncTitleBadge(uid, fallback) { if (!ncOn('titlesFrames') || !window.NebulaNewContent) return ''; var p = profileOf(uid, fallback); return window.NebulaNewContent.titleBadgeById(p && p.title); }
  function ncTitleBadgeRaw(tid) { if (!ncOn('titlesFrames') || !window.NebulaNewContent) return ''; return window.NebulaNewContent.titleBadgeById(tid); }
  function ncFrameOf(uid, fallback) { if (!ncOn('titlesFrames')) return ''; var p = profileOf(uid, fallback); return (p && p.frame) || ''; }
  function elemBadgeHtml(card, extraCls) { if (!ncOn('weaknessBreak') || !window.NebulaNewContent) return ''; return window.NebulaNewContent.elementBadge(card, extraCls); }
  function normCode(v) { return String(v == null ? '' : v).trim().toUpperCase().replace(/\s+/g, ''); }

  /* ════════════════════════════════════════════════════════════════════
   *  📜 관리자 유저 로그 — 모든 유저의 활동을 /gacha/activityLogs 에 기록
   *  · Singmingee 계정 전용 대시보드 (상단 📜 유저 로그)
   *  · 로그인한 실사용자의 행동만 기록 (비로그인·디버그 훅은 쓰지 않음)
   * ================================================================== */
  var ACT_KIND_LABEL = { pull: '뽑기', battle: '배틀', adventure: '모험', money: '재화', social: '소셜', mail: '우편', card: '카드', ach: '업적' };
  var ACT_KIND_OF = {
    login: 'social', signup: 'social', logout: 'social', pull: 'pull', battle: 'battle', adventure: 'adventure',
    exchange: 'money', redeem: 'money', freeCharge: 'money', rep: 'social', friend: 'social',
    brag: 'social', reaction: 'social', ach: 'ach',
    battlepass: 'money',
    mailClaim: 'mail', mailSend: 'mail', mailOpen: 'mail',
    enhance: 'card', dismantle: 'card', box: 'card', shop: 'money'
  };
  var ACT_TYPE_LABEL = {
    login: '로그인', signup: '회원가입', logout: '로그아웃', pull: '뽑기', battle: '카드 배틀', adventure: '모험',
    exchange: '티켓 교환', redeem: '충전 코드', freeCharge: '무료 충전', rep: '대표 변경', friend: '친구',
    brag: '자랑', reaction: '리액션',
    mailClaim: '우편 선물', mailSend: '우편 발송', mailOpen: '우편 읽음',
    enhance: '카드 강화', dismantle: '카드 분해', ach: '업적', box: '카드 상자', shop: '상점', battlepass: '배틀패스'
  };
  var actState = {
    tab: 'timeline', uid: '', kind: 'all', q: '', logs: null, users: null,
    userDetail: null, timer: null, loadingLogs: false, loadingUsers: false, err: ''
  };

  /** 활동 로그 1건 기록 — 로그인한 실사용자만 */
  function logActivity(type, summary, detail, extra) {
    if (!auth.user || !window.GachaFB) return;
    var rec = {
      ts: Date.now(),
      uid: auth.user.id,
      name: auth.user.nick || auth.user.id,
      type: type,
      kind: ACT_KIND_OF[type] || 'social',
      summary: String(summary == null ? '' : summary).replace(/<svg[\s\S]*?<\/svg>/gi, '').replace(/<[^>]+>/g, '').slice(0, 300),
      detail: detail || null
    };
    if (extra && typeof extra === 'object') {
      Object.keys(extra).forEach(function (k) {
        if (rec[k] == null && extra[k] != null) rec[k] = extra[k];
      });
    }
    try {
      var p = FB.post('/activityLogs', rec);
      if (p && p.catch) p.catch(function () {});
    } catch (e) {}
  }
  window.GachaLog = logActivity;

  /** 뽑기 결과 상세 로그 — 뽑은 카드 전부(등급·이름·NEW·픽업) */
  function logPullActivity(results, n, banner) {
    if (!results || !results.length) return;
    var top = results.reduce(function (a, b) { return rank(b.grade) > rank(a.grade) ? b : a; }, results[0]);
    var sssp = results.filter(function (r) { return r.grade === 'SSS+'; });
    var cards = results.map(function (r) {
      return { n: r.name, g: r.grade, f: !!r.featured, nw: !!r.isNew };
    });
    var head = (banner === 'standard' ? ico('galaxy') + ' 상시' : (banner === 'rerun' ? ico('rerun') + ' 복각' : ico('pickup') + ' 픽업')) + ' ' + n + '회 뽑기';
    bragPulls = null;   // 🏆 자랑 피드 캐시 무효화 — 방금 뽑은 기록이 바로 보이게
    var sum = head + ' · 최고 ' + top.grade + ' ' + top.name;
    if (sssp.length) {
      sum = ico('party') + ' SSS+ ' + (sssp[0].featured ? '픽업' : '픽뚫') + ' 당첨! ' + sum;
    }
    if (isBityk(results)) sum = ico('fire') + ' 비틱! ' + bitykLabel(results) + ' · ' + sum;
    logActivity('pull', sum, {
      banner: banner === 'standard' ? 'standard' : (banner === 'rerun' ? 'rerun' : 'pickup'), count: n,
      top: top.grade + ' ' + top.name,
      pity: state.pity, stdPity: state.stdPity, guaranteed: !!state.guaranteed,
      sssp: sssp.length, bityk: isBityk(results), cards: cards
    });
    /* 📢 실시간 대박 뽑기 알림 — SSS · SSS+ 획득을 접속 중인 모두에게 */
    postLiveAnnounce(results.map(function (r) {
      return { grade: r.grade, name: r.name, cardId: r.cardId || (r.card && r.card.id) || '' };
    }), 'card');
  }

  /* ── 로그 조회 ─────────────────────────────────────────────────────── */
  var ACT_CACHE_KEY = 'ng_actlog_cache_v1';
  var CODES_CACHE_KEY = 'ng_codes_cache_v1';
  function readJsonCache(key) {
    try {
      var raw = localStorage.getItem(key);
      if (!raw) return null;
      var v = JSON.parse(raw);
      return v && typeof v === 'object' ? v : null;
    } catch (e) { return null; }
  }
  function writeJsonCache(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {}
  }

  function loadActLogs(force) {
    if (!force && actState.logs) return Promise.resolve(actState.logs);
    actState.loadingLogs = true;
    function normalize(obj) {
      var list = [];
      if (obj && typeof obj === 'object') {
        Object.keys(obj).forEach(function (k) {
          var r = obj[k];
          if (r && typeof r === 'object') { r._key = k; list.push(r); }
        });
      }
      list.sort(function (a, b) { return (Number(b.ts) || 0) - (Number(a.ts) || 0); });
      return list;
    }
    return FB.getQuery('/activityLogs', '?orderBy=' + encodeURIComponent('"$key"') + '&limitToLast=300')
      .then(function (obj) {
        actState.logs = normalize(obj);
        actState.loadingLogs = false;
        actState.err = '';
        writeJsonCache(ACT_CACHE_KEY, actState.logs.slice(0, 120));
        return actState.logs;
      }, function (err) {
        /* 🔁 orderBy 쿼리가 실패하면 전체를 받아 최근 500건만 잘라 쓰는 2차 경로 */
        console.warn('activityLogs query failed — full fetch fallback', err);
        return FB.get('/activityLogs').then(function (obj) {
          actState.logs = normalize(obj).slice(0, 300);
          actState.loadingLogs = false;
          actState.err = '';
          writeJsonCache(ACT_CACHE_KEY, actState.logs.slice(0, 120));
          return actState.logs;
        }, function (err2) {
          actState.loadingLogs = false;
          actState.err = '활동 로그를 불러오지 못했어요.' + (err2 && err2.message ? ' (' + String(err2.message).slice(0, 80) + ')' : '');
          console.warn('activityLogs load failed', err2);
          return actState.logs || [];
        });
      });
  }

  function loadActUsers(force) {
    if (!force && actState.users) return Promise.resolve(actState.users);
    actState.loadingUsers = true;
    return FB.get('/users').then(function (obj) {
      var clean = {};
      if (obj && typeof obj === 'object') {
        Object.keys(obj).forEach(function (k) { if (!isTestUserId(k)) clean[k] = obj[k]; });
      }
      actState.users = clean;
      actState.loadingUsers = false;
      return actState.users;
    }, function (err) {
      actState.loadingUsers = false;
      actState.err = '유저 목록을 불러오지 못했어요.';
      console.warn('users load failed', err);
      return actState.users || {};
    });
  }

  /* ── 표시 도우미 ───────────────────────────────────────────────────── */
  function actKindBadge(type) {
    var k = ACT_KIND_OF[type] || 'social';
    return '<span class="alog-kb ' + k + '">' + (ACT_KIND_LABEL[k] || '기타') + '</span>';
  }
  function actStamp(ts) {
    var d = new Date(Number(ts) || 0);
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return p(d.getMonth() + 1) + '/' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  }
  function actCardChip(c) {
    var meta = META[c && c.g] || { color: '#9aa3c7' };
    return '<span class="alog-card ' + gradeClass(c.g) + '" style="--g:' + meta.color + '">' +
      '<b>' + esc(c.g || '?') + '</b>' + esc(c.n || '') +
      (c.f ? '<i class="star">★</i>' : '') + (c.nw ? '<i class="new">NEW</i>' : '') + '</span>';
  }
  function actRowHtml(r) {
    var d = r.detail || {};
    var bits = [];
    if (r.type === 'pull') {
      if (d.count) bits.push((d.banner === 'standard' ? ico('galaxy') + ' 상시' : ico('pickup') + ' 픽업') + ' ' + d.count + '회');
      if (d.pity != null) bits.push('천장 ' + d.pity + '/' + CFG.hardPity);
      if (d.stdPity != null) bits.push('상시 천장 ' + d.stdPity);
      if (d.guaranteed) bits.push(ico('sparkle') + ' 확천');
      if (d.sssp) bits.push('SSS+ ' + d.sssp + '장');
    } else if (r.type === 'battle') {
      if (d.diff) bits.push(esc(String(d.diff).replace(/<[^>]+>/g, '').trim()));
      if (d.card) bits.push('출전 ' + esc(d.card) + (d.grade ? ' (' + esc(d.grade) + ')' : ''));
      if (d.won) bits.push('<i class="jade" aria-hidden="true"></i> +' + (d.gems || 0));
      if (d.rounds) bits.push(d.rounds + '턴');
      if (d.foe) bits.push('상대 ' + esc(d.foe));
    } else if (r.type === 'adventure') {
      if (d.kind) bits.push({ story: ico('book') + ' 스토리', dungeon: ico('tower') + ' 던전', raid: ico('dragon') + ' 레이드' }[d.kind] || d.kind);
      if (d.stage) bits.push(esc(d.stage));
      if (d.level) bits.push('Lv.' + d.level);
      if (d.gems) bits.push('<i class="jade" aria-hidden="true"></i> +' + d.gems);
      if (d.embers) bits.push(ico('sparkle') + ' +' + d.embers);
    } else if (r.type === 'exchange' || r.type === 'redeem' || r.type === 'freeCharge') {
      if (d.tickets) bits.push(ico('ticket') + ' +' + d.tickets);
      if (d.stdTickets) bits.push(ico('galaxy') + ' +' + d.stdTickets);
      if (d.gems) bits.push('<i class="jade" aria-hidden="true"></i> +' + d.gems);
      if (d.spent) bits.push('<i class="jade" aria-hidden="true"></i> -' + d.spent);
    } else if (r.type === 'friend' || r.type === 'brag' || r.type === 'reaction') {
      if (d.target) bits.push('대상 ' + esc(d.target));
      if (d.card) bits.push(esc(d.card) + (d.grade ? ' (' + esc(d.grade) + ')' : ''));
    }
    var chips = (d.cards && d.cards.length)
      ? '<div class="alog-cards">' + d.cards.map(actCardChip).join('') + '</div>'
      : '';
    return '<div class="alog-row">' +
        '<span class="alog-time">' + actStamp(r.ts) + '</span>' +
        '<span class="alog-who"><b>' + esc(r.name || r.uid || '?') + '</b><i>@' + esc(r.uid || '') + '</i></span>' +
        actKindBadge(r.type) +
        '<div class="alog-body">' +
          '<p class="alog-sum"><b class="alog-type">' + (ACT_TYPE_LABEL[r.type] || r.type) + '</b> ' + niHtml(r.summary || '') + '</p>' +
          (bits.length ? '<p class="alog-bits">' + bits.map(function (b) { return '<span>' + b + '</span>'; }).join('') + '</p>' : '') +
          chips +
        '</div>' +
      '</div>';
  }

  /* ── 탭 1 · 실시간 활동 타임라인 ──────────────────────────────────── */
  function renderActTimeline(box) {
    box.innerHTML =
      '<div class="alog-filters">' +
        '<label class="alog-f"><span>유저</span><select id="alogUser"><option value="">전체 유저</option></select></label>' +
        '<label class="alog-f"><span>행동</span><select id="alogKind">' +
          [['all', '전체'], ['pull', '뽑기'], ['battle', '배틀'], ['adventure', '모험'], ['card', '카드 강화/분해'], ['money', '재화'], ['social', '소셜']].map(function (k) {
            return '<option value="' + k[0] + '"' + (actState.kind === k[0] ? ' selected' : '') + '>' + k[1] + '</option>';
          }).join('') +
        '</select></label>' +
        '<input id="alogSearch" class="alog-search" type="search" placeholder="닉네임·아이디·내용 검색" value="' + esc(actState.q || '') + '" />' +
        '<button id="alogRefresh" class="ghost-btn sm" type="button">' + ico('refresh') + ' 새로고침</button>' +
      '</div>' +
      '<div id="alogList" class="alog-list"><p class="empty-note">활동 로그를 불러오는 중…</p></div>';

    var userSel = $('#alogUser', box);
    if (userSel) {
      userSel.addEventListener('change', function () { actState.uid = userSel.value; fillActList(box); });
    }
    var kindSel = $('#alogKind', box);
    if (kindSel) {
      kindSel.addEventListener('change', function () { actState.kind = kindSel.value; fillActList(box); });
    }
    var search = $('#alogSearch', box);
    if (search) {
      var tmr = null;
      search.addEventListener('input', function () {
        clearTimeout(tmr);
        tmr = setTimeout(function () { actState.q = search.value.trim(); fillActList(box); }, 200);
      });
    }
    var rf = $('#alogRefresh', box);
    if (rf) rf.addEventListener('click', function () {
      actState.logs = null;
      loadActLogs(true).then(function () { fillActList(box); renderUserFilter(box); });
    });

    fillActList(box);
  }

  function renderUserFilter(box) {
    var sel = $('#alogUser', box);
    if (!sel || !actState.logs) return;
    var seen = {};
    actState.logs.forEach(function (r) { if (r.uid && !isAdminLogId(r.uid) && !seen[r.uid]) seen[r.uid] = r.name || r.uid; });
    var opts = Object.keys(seen).sort().map(function (id) {
      return '<option value="' + esc(id) + '"' + (actState.uid === id ? ' selected' : '') + '>' + esc(seen[id]) + ' (@' + esc(id) + ')</option>';
    }).join('');
    sel.innerHTML = '<option value="">전체 유저</option>' + opts;
  }

  /* 👑 관리자(Singmingee) 기록은 유저 로그에서 제외 — 일반 유저 기록만 보이게 */
  /** 🧪 테스트·검증용 계정은 유저 로그/유저 목록에서 숨깁니다 (실제 플레이어만 깔끔하게) */
  var TEST_USER_PATTERNS = [/^zz[_-]/, /^zz$/i, /^att[_-]/, /^bpqa/, /^advqa/, /^tm_?test/, /^test[_-]/, /^qa[_-]/,
    /^dbg[_-]/, /^slow[_-]/, /^adm[_-]/, /^lay[_-]/, /^cod[_-]/, /^sup[_-]/, /_qa\d*$/i, /^demo[_-]/, /^tmp[_-]/, /^temp[_-]/];
  function isTestUserId(uid) {
    var u = String(uid || '').trim().toLowerCase();
    if (!u) return false;
    if (u === 'singmingee') return true;          // 관리자 본인 계정도 로그 목록에서는 제외
    if (/^(zz|att|bpqa|advqa|tm_?test|test|qa|dbg|slow|adm|lay|cod|sup|demo|tmp|temp)/.test(u)) return true;
    for (var i = 0; i < TEST_USER_PATTERNS.length; i++) { if (TEST_USER_PATTERNS[i].test(u)) return true; }
    return false;
  }
  function isTestUserName(name) {
    var n = String(name || '').trim();
    return /검증|테스트|test|qa/i.test(n);
  }
  function isAdminLogId(uid) { return isTestUserId(uid); }

  function fillActList(box) {
    var host = $('#alogList', box);
    if (!host) return;
    if (!actState.logs) {
      host.innerHTML = '<p class="empty-note">활동 로그를 불러오는 중…</p>' +
        '<div class="p-actions" style="margin-top:10px"><button class="ghost-btn sm" id="alogRetry" type="button">' + ico('refresh') + ' 다시 시도</button></div>';
      var rb0 = $('#alogRetry', host);
      if (rb0) rb0.addEventListener('click', function () {
        actState.logs = null; actState.err = '';
        fillActList(box);
        loadActLogs(true).then(function () { if ($('#userslogBody')) fillActList($('#userslogBody')); });
      });
      return;
    }
    if (actState.err) {
      host.innerHTML = '<p class="empty-note">' + esc(actState.err) + '</p>' +
        '<div class="p-actions" style="margin-top:10px"><button class="ghost-btn sm" id="alogRetry" type="button">' + ico('refresh') + ' 다시 시도</button></div>';
      var rb1 = $('#alogRetry', host);
      if (rb1) rb1.addEventListener('click', function () {
        actState.logs = null; actState.err = '';
        fillActList(box);
        loadActLogs(true).then(function () { if ($('#userslogBody')) fillActList($('#userslogBody')); });
      });
      return;
    }
    renderUserFilter(box);
    var tl = box.querySelector('#alogMineToggle');
    var selUser = box.querySelector('#alogUser');
    if (!tl && selUser) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'alogMineToggle';
      btn.className = 'ghost-btn sm alog-mine' + (actState.showMine ? ' is-on' : '');
      btn.title = '내(@singmingee) 활동 로그를 목록에 포함하거나 숨깁니다 (기본: 숨김)';
      btn.textContent = actState.showMine ? '👤 내 로그 숨기기' : '👤 내 로그 보기';
      btn.addEventListener('click', function () {
        actState.showMine = !actState.showMine;
        fillActList(box);
      });
      if (selUser.parentNode) selUser.parentNode.insertBefore(btn, selUser.nextSibling);
    }
    var q = (actState.q || '').toLowerCase();
    var list = actState.logs.filter(function (r) {
      /* 📜 관리자(Singmingee) 로그는 기본 제외 — 다른 유저의 최신 로그가 항상 맨 위에 뜹니다.
         필요하면 타임라인 상단 토글로 내 로그를 잠깐 켜 볼 수 있어요. */
      if (!actState.showMine && isAdminLogId(r.uid)) return false;
      if (isTestUserName(r.name)) return false;
      if (actState.uid && r.uid !== actState.uid) return false;
      if (actState.kind !== 'all' && (ACT_KIND_OF[r.type] || 'social') !== actState.kind) return false;
      if (!q) return true;
      var hay = (r.name + ' ' + r.uid + ' ' + r.summary + ' ' + (r.type || '') + ' ' + JSON.stringify(r.detail || {})).toLowerCase();
      return hay.indexOf(q) >= 0;
    });
    if (!list.length) {
      host.innerHTML = '<p class="empty-note">조건에 맞는 활동이 없어요. (최근 500건 기준)</p>';
      return;
    }
    host.innerHTML =
      '<p class="alog-count">최근 활동 <b>' + fmt(list.length) + '</b>건 · 최신순 (최대 500건)</p>' +
      list.map(actRowHtml).join('');
  }

  /* ── 탭 2 · 유저별 현황 & 상세 ────────────────────────────────────── */
  function actUserStats(rec) {
    var st = rec && rec.state ? rec.state : {};
    var hist = Array.isArray(st.history) ? st.history : [];
    var sssp = 0;
    hist.forEach(function (h) { if (h && h.g === 'SSS+') sssp++; });
    var owned = st.owned && typeof st.owned === 'object' ? st.owned : {};
    var ownCount = 0;
    E.POOL.forEach(function (c) { if (!c.deleted && owned[c.id] > 0) ownCount++; });
    var repId = st.representative || null;
    var rep = repId && E.BY_ID[repId] ? E.BY_ID[repId] : null;
    if (!rep && window.GachaEngine) {
      try { rep = E.representativeCard(st); } catch (e) { rep = null; }
    }
    return {
      tickets: st.tickets || 0, stdTickets: st.stdTickets || 0, gems: st.gems || 0,
      total: st.totalPulls || hist.length || 0, sssp: sssp, owned: ownCount, hist: hist, st: st, rep: rep
    };
  }

  function renderActUsers(box) {
    box.innerHTML =
      '<div class="alog-filters">' +
        '<button id="alogRefreshUsers" class="ghost-btn sm" type="button">' + ico('refresh') + ' 새로고침</button>' +
        '<span class="alog-hint">유저를 누르면 전체 뽑기 기록 · 보유 카드까지 열람합니다</span>' +
      '</div>' +
      '<div id="alogUsers" class="alog-users"><p class="empty-note">유저 목록을 불러오는 중…</p></div>';
    var rf = $('#alogRefreshUsers', box);
    if (rf) rf.addEventListener('click', function () { actState.users = null; fillActUsers(box); });
    fillActUsers(box);
  }

  function fillActUsers(box) {
    var host = $('#alogUsers', box);
    if (!host) return;
    loadActUsers(false).then(function (users) {
      if (!host || !document.body.contains(host)) return;
      var ids = Object.keys(users || {}).filter(function (id) { return !isAdminLogId(id); });
      if (!ids.length) { host.innerHTML = '<p class="empty-note">아직 가입한 유저가 없어요.</p>'; return; }
      var rows = ids.map(function (id) {
        var rec = users[id] || {};
        var s = actUserStats(rec);
        return { id: id, rec: rec, s: s };
      }).sort(function (a, b) { return (Number(b.rec.updatedAt) || 0) - (Number(a.rec.updatedAt) || 0); });
      host.innerHTML =
        '<p class="alog-count">전체 유저 <b>' + fmt(rows.length) + '</b>명 · 최근 접속순</p>' +
        rows.map(function (r) {
          var meta = r.s.rep ? (META[r.s.rep.grade] || { color: '#9aa3c7' }) : { color: '#9aa3c7' };
          return '<button class="alog-urow" type="button" data-uid="' + esc(r.id) + '">' +
            '<span class="alog-uav" style="--g:' + meta.color + '">' + esc((r.rec.nick || r.id).slice(0, 1)) + '</span>' +
            '<span class="alog-uname"><b>' + esc(r.rec.nick || r.id) + '</b><i>@' + esc(r.id) + '</i></span>' +
            '<span class="alog-ustat">' + ico('ticket') + ' ' + fmt(r.s.tickets) + ' · ' + ico('galaxy') + ' ' + fmt(r.s.stdTickets) + ' · <i class="jade" aria-hidden="true"></i> ' + fmt(r.s.gems) + '</span>' +
            '<span class="alog-ustat">총 <b>' + fmt(r.s.total) + '</b>뽑 · SSS+ <b>' + fmt(r.s.sssp) + '</b> · 보유 ' + fmt(r.s.owned) + '종</span>' +
            '<span class="alog-urep">' + (r.s.rep ? '<b style="color:' + meta.color + '">' + esc(r.s.rep.grade) + '</b> ' + esc(r.s.rep.name) : '대표 없음') + '</span>' +
          '</button>';
        }).join('');
      $$('[data-uid]', host).forEach(function (b) {
        b.addEventListener('click', function () { showActUser(box, b.dataset.uid); });
      });
    });
  }

  function showActUser(box, uid) {
    var users = actState.users || {};
    var rec = users[uid] || {};
    var s = actUserStats(rec);
    var hist = s.hist.slice().reverse();          // 최신순
    var owned = (s.st.owned && typeof s.st.owned === 'object') ? s.st.owned : {};
    var ownedCards = E.POOL.filter(function (c) { return !c.deleted && owned[c.id] > 0; })
      .sort(function (a, b) { return rank(b.grade) - rank(a.grade) || (owned[b.id] || 0) - (owned[a.id] || 0); });
    var logs = (actState.logs || []).filter(function (r) { return r.uid === uid; }).slice(0, 40);

    box.innerHTML =
      '<div class="alog-detail-head">' +
        '<button id="alogBack" class="ghost-btn sm" type="button">← 유저 목록</button>' +
        '<div class="alog-detail-who"><b>' + esc(rec.nick || uid) + '</b><i>@' + esc(uid) + '</i></div>' +
        (isOwner() ? '<button id="alogDelUser" class="ghost-btn sm danger" type="button" title="테스트 계정 정리용">' + ico('trash') + ' 계정 삭제</button>' : '') +
      '</div>' +
      '<div class="alog-detail-grid">' +
        '<div class="alog-detail-card"><i>픽업 티켓</i><b>' + ico('ticket') + ' ' + fmt(s.tickets) + '</b></div>' +
        '<div class="alog-detail-card"><i>상시 티켓</i><b>' + ico('galaxy') + ' ' + fmt(s.stdTickets) + '</b></div>' +
        '<div class="alog-detail-card"><i>은하옥</i><b><i class="jade" aria-hidden="true"></i> ' + fmt(s.gems) + '</b></div>' +
        '<div class="alog-detail-card"><i>총 뽑기</i><b>' + fmt(s.total) + '</b></div>' +
        '<div class="alog-detail-card"><i>SSS+</i><b>' + fmt(s.sssp) + '</b></div>' +
        '<div class="alog-detail-card"><i>보유 카드</i><b>' + fmt(s.owned) + '종</b></div>' +
      '</div>' +
      '<p class="alog-sub">' + ico('calendar') + ' 가입 ' + actStamp(rec.created) + ' · 최근 저장 ' + actStamp((s.st && s.st.updatedAt) || rec.updatedAt) + '</p>' +
      '<h4 class="alog-h4">' + ico('card') + ' 뽑기 기록 <span>최근 ' + fmt(hist.length) + '건 · 총 ' + fmt(s.total) + '뽑</span></h4>' +
      '<div class="alog-hist">' +
        (hist.length ? hist.map(function (h) {
          var card = E.BY_ID[h.id] || {};
          var meta = META[h.g] || { color: '#9aa3c7' };
          return '<div class="alog-hrow ' + gradeClass(h.g) + '" style="--g:' + meta.color + '">' +
            '<span class="alog-hnum">#' + fmt(h.i || '') + '</span>' +
            '<span class="alog-hg">' + esc(h.g || '?') + '</span>' +
            '<span class="alog-hn">' + esc(card.name || h.id || '') + (h.f ? ' ★' : '') + '</span>' +
            '<span class="alog-ht">' + (h.t ? actStamp(h.t) : '') + '</span>' +
          '</div>';
        }).join('') : '<p class="empty-note">뽑기 기록이 없어요.</p>') +
      '</div>' +
      '<h4 class="alog-h4">' + ico('book') + ' 보유 카드 <span>' + fmt(ownedCards.length) + '종</span></h4>' +
      '<div class="alog-owned">' +
        (ownedCards.length ? ownedCards.map(function (c) {
          return '<span class="alog-card ' + gradeClass(c.grade) + '" style="--g:' + META[c.grade].color + '"><b>' + esc(c.grade) + '</b>' + esc(c.name) + '<i>×' + fmt(owned[c.id]) + '</i></span>';
        }).join('') : '<p class="empty-note">보유 카드가 없어요.</p>') +
      '</div>' +
      '<h4 class="alog-h4">' + ico('scroll') + ' 최근 활동 <span>' + fmt(logs.length) + '건</span></h4>' +
      '<div class="alog-list alog-list-sm">' +
        (logs.length ? logs.map(actRowHtml).join('') : '<p class="empty-note">최근 활동 기록이 없어요. (최근 500건 기준)</p>') +
      '</div>';

    var back = $('#alogBack', box);
    if (back) back.addEventListener('click', function () { renderActUsers(box); });
    var del = $('#alogDelUser', box);
    if (del) del.addEventListener('click', async function () {
      if (!(await appConfirm({ title: '계정 삭제', tone: 'danger', icon: ico('trash'), message: '@' + uid + ' 계정과 활동 로그를 서버에서 삭제할까요?\n(테스트 계정 정리용 · 되돌릴 수 없습니다)', confirmLabel: '삭제', cancelLabel: '취소' }))) return;
      var pUser = FB.del('/users/' + encodeURIComponent(uid)).catch(function () {});
      pUser.then(function () { return loadActLogs(true); }).then(function (list) {
        var mine = list.filter(function (r) { return r.uid === uid; });
        return Promise.all(mine.map(function (r) { return FB.del('/activityLogs/' + encodeURIComponent(r._key)).catch(function () {}); }));
      }).then(function () {
        actState.users = null;
        actState.logs = null;
        toast('@' + uid + ' 계정과 로그를 정리했어요.', 'gold');
        renderActUsers(box);
      });
    });
  }

  /* ── 전체 모달 ─────────────────────────────────────────────────────── */
  function openUserLog() {
    if (!auth.user) { showGate(); return; }
    if (!isOwner()) { toast('유저 로그는 Singmingee 계정 전용이에요.', 'warn'); return; }
    actState.tab = 'timeline';
    actState.uid = '';
    actState.kind = 'all';
    actState.q = '';
    var cached = readJsonCache(ACT_CACHE_KEY);
    actState.logs = (cached && cached.length) ? cached : null;   // 지난 목록을 먼저 보여 주고 새로 불러옵니다
    actState.users = null;
    actState.err = '';
    openModal('userslog', ico('scroll') + ' 유저 로그 — 실시간 활동 · 유저별 상세', renderUserLog);
    loadActLogs(true).then(function () {
      var box = $('#userslogBody');
      if (box) fillActList(box);
    });
    startActAuto(true);
  }

  function startActAuto(on) {
    clearInterval(actState.timer);
    actState.timer = null;
    if (!on) return;
    actState.timer = setInterval(function () {
      if (document.hidden) return;
      if (!currentModal || currentModal.id !== 'userslog') { clearInterval(actState.timer); actState.timer = null; return; }
      if (actState.tab !== 'timeline') return;
      loadActLogs(true).then(function () {
        var box = $('#userslogBody');
        if (box) fillActList(box);
      });
    }, 15000);
  }

  function renderUserLog(body) {
    if (!auth.user || !isOwner()) {
      body.innerHTML = '<p class="empty-note">권한이 없어요. Singmingee 계정 전용 기능이에요.</p>';
      return;
    }
    body.innerHTML =
      '<div id="userslogBody" class="alog">' +
        '<div class="admin-tabs alog-tabs" role="tablist" aria-label="유저 로그 탭">' +
          '<button type="button" role="tab" class="admin-tab' + (actState.tab === 'timeline' ? ' is-on' : '') + '" data-altab="timeline"><span>' + ico('clipboard') + '</span> 실시간 활동 타임라인</button>' +
          '<button type="button" role="tab" class="admin-tab' + (actState.tab === 'users' ? ' is-on' : '') + '" data-altab="users"><span>' + ico('users') + '</span> 유저별 현황 &amp; 상세</button>' +
        '</div>' +
        '<div id="actTabBody"></div>' +
      '</div>';
    var box = $('#userslogBody', body);
    $$('[data-altab]', body).forEach(function (b) {
      b.addEventListener('click', function () {
        actState.tab = b.dataset.altab === 'users' ? 'users' : 'timeline';
        refreshModal();
      });
    });
    var tabBody = $('#actTabBody', box);
    if (actState.tab === 'users') renderActUsers(tabBody);
    else renderActTimeline(tabBody);
  }

  function applyRoleUI() {
    var owner = isOwner();
    var charge = $('#btnCharge'), codesBtn = $('#btnCodes'), redeem = $('#btnRedeem');
    if (charge) charge.hidden = !owner;
    if (codesBtn) codesBtn.hidden = !owner;
    /* 🎫 교환 · 🎟️ 충전 코드 입력은 재화 알약 클릭으로 통합 — 화면 버튼은 항상 숨김 */
    if (redeem) redeem.hidden = true;
    var exchangeBtn = $('#btnExchange');
    if (exchangeBtn) exchangeBtn.hidden = true;
    var cardEditBtn = $('#btnCardEdit');
    if (cardEditBtn) cardEditBtn.hidden = !owner;
    var adminBtn = $('#btnAdmin');
    if (adminBtn) adminBtn.hidden = !owner;
    var logBtn = $('#btnUsersLog');
    if (logBtn) logBtn.hidden = !owner;
    var patchEditBtn = $('#btnPatchEdit');
    if (patchEditBtn) patchEditBtn.hidden = !owner;
    if (!owner && currentModal && currentModal.id === 'userslog') { closeModal(); }
  }

  function gradeSummaryHTML(st) {
    var s = E.computeStats(st);
    return ORDER.slice().reverse().map(function (g) {
      var pg = s.perGrade[g];
      if (!pg || !pg.total) return '';
      return '<span class="gs-chip ' + gradeClass(g) + '" style="--g:' + META[g].color + '">' +
        '<b>' + g + '</b> ' + pg.owned + '/' + pg.total + '</span>';
    }).join('');
  }

  /* ── 내 프로필 ── */
  function renderProfile(body) {
    if (!auth.user) return;
    var me = auth.user;
    var s = E.computeStats(state);
    var rep = E.representativeCard(state);
    var repAuto = !state.representative;
    body.innerHTML =
      '<div class="profile-hero">' +
        '<div class="profile-rep' + (rep ? '' : ' is-empty') + '" id="profileRep">' +
          (rep ? '' : '<div class="rep-empty"><span>✦</span><b>아직 대표 아이템이 없어요</b><i>뽑기를 해서 첫 카드를 얻어 보세요!</i></div>') +
        '</div>' +
        '<div class="profile-info">' +
          '<p class="p-eyebrow">MY PROFILE · 내 프로필</p>' +
          '<div class="p-id-row">' +
            '<span class="p-av">' + avatarSpecHtml(myNick(), myProfile().avatar || {}, 'lg', myProfile().frame || '') + '</span>' +
            '<div class="p-id-tx">' +
              '<h3 class="p-nick">' + esc(myNick()) + (ncOn('titlesFrames') ? ' ' + ncTitleBadgeRaw(myProfile().title) : '') + ' <i>@' + esc(me.id) + '</i></h3>' +
              '<p class="p-bio' + (myProfile().bio ? '' : ' is-empty') + '">' +
                (myProfile().bio ? esc(myProfile().bio) : '한줄 소개를 넣어 나를 소개해 보세요 ✦') + '</p>' +
            '</div>' +
          '</div>' +
          (rep ? '<p class="p-rep-name">' + (repAuto ? ico('sparkle') + ' 자동 선택' : '★ 내가 지정한') + ' 대표 아이템 · <b style="color:' + META[rep.grade].color + '">' + esc(rep.name) + '</b> <span>(' + rep.grade + ')</span></p>' : '') +
          '<div class="p-stats">' +
            '<div class="ps"><i>총 뽑기</i><b>' + fmt(s.totalPulls) + '</b></div>' +
            '<div class="ps"><i>SSS+ 획득</i><b>' + s.sssPlusCount + '</b></div>' +
            '<div class="ps"><i>도감</i><b>' + s.ownedCount + '/' + s.totalCards + '</b></div>' +
            '<div class="ps"><i>픽업 천장</i><b>' + fmt(state.pity) + '/' + CFG.hardPity + '</b></div>' +
            '<div class="ps"><i>상시 천장</i><b>' + fmt(state.stdPity || 0) + '/' + (state.stdGotFirstSssPlus ? CFG.hardPity : '50') + '</b></div>' +
            '<div class="ps"><i>' + ico('ticket') + ' 픽업 티켓</i><b>' + fmt(state.tickets) + '</b></div>' +
            '<div class="ps"><i>' + ico('galaxy') + ' 상시 티켓</i><b>' + fmt(state.stdTickets || 0) + '</b></div>' +
            '<div class="ps"><i><i class="jade" aria-hidden="true"></i> 은하옥</i><b>' + fmt(state.gems) + '</b></div>' +
          '</div>' +
          '<div class="p-grades">' + gradeSummaryHTML(state) + '</div>' +
          (ncOn('titlesFrames') && window.NebulaNewContent
            ? '<div class="p-title-strip">' +
                '<span class="pts-ic" aria-hidden="true">' + ico('medal') + '</span>' +
                '<span class="pts-tx"><b>칭호 · 테두리</b><i>' + (myProfile().title ? '현재 칭호 · ' + esc(((window.NebulaNewContent.titleById(myProfile().title) || {}).name) || '-') : '아직 장착한 칭호가 없어요') +
                  (myProfile().frame ? ' · 테두리 적용 중' : '') + '</i></span>' +
                '<button class="solid-btn sm btn-titleset" id="btnProfileTitles" type="button">' + ico('medal') + ' 칭호 · 테두리 설정</button>' +
              '</div>'
            : '') +
          '<div class="p-acts-label">프로필 · 대표</div>' +
          '<div class="p-actions main-acts">' +
            '<button class="solid-btn sm" id="btnProfileEdit" type="button">' + ico('edit') + ' 프로필 편집</button>' +
            '<button class="ghost-btn sm" id="btnProfileRep" type="button">' + ico('book') + ' 도감에서 대표 아이템 바꾸기</button>' +
          '</div>' +
          '<div class="p-acts-label">일반 기능</div>' +
          '<div class="p-actions sub-acts">' +
            '<button class="ghost-btn sm" id="btnProfileParty" type="button">' + ico('shield') + ' 4인 파티 편성</button>' +
            '<button class="ghost-btn sm" id="btnProfileFriends" type="button">' + ico('users') + ' 친구 관리</button>' +
            '<button class="ghost-btn sm" id="btnProfileBrags" type="button">' + ico('trophy') + ' 자랑 피드</button>' +
            '<button class="ghost-btn sm" id="btnProfileLb" type="button">' + ico('medal') + ' 전체 리더보드</button>' +
          '</div>' +
          (isOwner()
            ? '<div class="p-acts-label admin">' + ico('crown') + ' 관리자 도구 — Singmingee 전용</div>' +
              '<div class="p-actions admin-acts">' +
                '<button class="ghost-btn sm admin-act" id="btnProfileCodes" type="button">' + ico('coupon') + ' 충전 코드 관리</button>' +
                '<button class="ghost-btn sm admin-act" id="btnProfileCards" type="button">' + ico('crown') + ' 카드 편집</button>' +
              '</div>'
            : '') +
        '</div>' +
      '</div>';
    if (rep) $('#profileRep', body).appendChild(buildCard(rep, {}));
    var peBtn = $('#btnProfileEdit', body);
    if (peBtn) peBtn.addEventListener('click', openProfileEdit);
    $('#btnProfileRep', body).addEventListener('click', function () { openModal('collection', ico('book') + ' 도감 · 보유 현황', renderCollection); });
    $('#btnProfileFriends', body).addEventListener('click', function () { openModal('friends', ico('users') + ' 친구', renderFriends); });
    var ppBtn = $('#btnProfileParty', body);
    if (ppBtn) ppBtn.addEventListener('click', function () { if (window.GachaParty) GachaParty.open(); });
    $('#btnProfileBrags', body).addEventListener('click', function () { openModal('brags', ico('trophy') + ' 친구 자랑 피드', renderBrags); });
    var lbBtn = $('#btnProfileLb', body);
    if (lbBtn) lbBtn.addEventListener('click', openLeaderboard);
    var pc = $('#btnProfileCodes', body);
    if (pc) pc.addEventListener('click', function () { openAdmin('codes'); });
    var pce = $('#btnProfileCards', body);
    if (pce) pce.addEventListener('click', function () { openAdmin('cards'); });
    var ptf = $('#btnProfileTitles', body);
    if (ptf) ptf.addEventListener('click', openTitleSet);
  }

  /* ── 🏅 칭호 · 테두리 한 번에 설정 — 프로필에서 원클릭 진입 ───────────── */
  function openTitleSet() {
    if (!auth.user) { showGate(); return; }
    if (!ncOn('titlesFrames') || !window.NebulaNewContent) {
      toast('칭호 · 테두리는 곧 공개될 예정이에요.', 'warn');
      return;
    }
    openModal('titleset', ico('medal') + ' 칭호 · 테두리 설정', renderTitleSet);
  }
  function renderTitleSet(body) {
    if (!auth.user) return;
    if (!ncOn('titlesFrames') || !window.NebulaNewContent) {
      body.innerHTML = '<p class="empty-note">지금은 칭호 · 테두리 설정을 사용할 수 없어요.</p>';
      return;
    }
    var NC = window.NebulaNewContent;
    var d = { title: myProfile().title || '', frame: myProfile().frame || '' };
    function previewHtml() {
      return '<span class="pe-av" id="tsAv">' + avatarSpecHtml(myNick(), myProfile().avatar || {}, 'lg', d.frame) + '</span>' +
        '<div class="ts-prev-tx">' +
          '<p class="p-eyebrow">MY PROFILE · 칭호 · 테두리 미리보기</p>' +
          '<h3 class="p-nick" id="tsNick">' + esc(myNick()) + ' ' + ncTitleBadgeRaw(d.title) + ' <i>@' + esc(auth.user.id) + '</i></h3>' +
          '<p class="ts-prev-note">선택한 칭호와 테두리는 <b>내 프로필 · 홈 · 상단 계정 칩 · 리더보드 · 친구 목록 · 자랑 피드</b>에 바로 표시돼요.</p>' +
        '</div>';
    }
    body.innerHTML =
      '<div class="ts-box">' +
        '<div class="ts-prev" id="tsPrev">' + previewHtml() + '</div>' +
        NC.profilePickerHtml(d, state) +
        '<div class="p-actions ts-actions">' +
          '<button class="solid-btn" id="tsSave" type="button">' + ico('save') + ' 저장하고 장착</button>' +
          '<button class="ghost-btn" id="tsBack" type="button">← 내 프로필로</button>' +
        '</div>' +
      '</div>';
    function repaint() {
      var pv = $('#tsPrev', body);
      if (pv) {
        var av = $('#tsAv', body); if (av) av.innerHTML = avatarSpecHtml(myNick(), myProfile().avatar || {}, 'lg', d.frame);
        var nk = $('#tsNick', body); if (nk) nk.innerHTML = esc(myNick()) + ' ' + ncTitleBadgeRaw(d.title) + ' <i>@' + esc(auth.user.id) + '</i>';
      }
      $$('.nc-pick-t', body).forEach(function (b) { b.classList.toggle('is-on', b.getAttribute('data-nctitle') === (d.title || '')); });
      $$('.nc-pick-f', body).forEach(function (b) { b.classList.toggle('is-on', b.getAttribute('data-ncframe') === (d.frame || '')); });
    }
    NC.bindProfilePicker(body, d, repaint);
    repaint();
    var saveBtn = $('#tsSave', body);
    if (saveBtn) saveBtn.addEventListener('click', function () {
      var p = myProfile();
      var t = NC.titleById(d.title || '');
      var f = NC.frameById(d.frame || '');
      if (t && !NC.titleUnlocked(t, state)) t = null;
      if (d.frame && !NC.frameUnlocked(f, state)) f = NC.frameById('');
      p.title = t ? t.id : '';
      p.frame = (f && f.id) ? f.id : '';
      p.updatedAt = Date.now();
      saveState({ immediate: true });
      renderAccount();
      if (curScreen === 'home') renderHome();
      publishProfile(true);
      logActivity('profile', '🏅 칭호 · 테두리 설정 — ' + (p.title ? '칭호 「' + t.name + '」' : '칭호 없음') + ' · ' + (p.frame ? '테두리 「' + f.name + '」' : '기본 테두리'), { title: p.title || '', frame: p.frame || '' });
      if (window.Sound && window.Sound.ui) window.Sound.ui('gold');
      toast('🏅 칭호 · 테두리를 저장했어요! 프로필과 홈에 바로 반영됩니다.', 'gold');
      openModal('profile', ico('user') + ' 내 프로필', renderProfile);
    });
    var backBtn = $('#tsBack', body);
    if (backBtn) backBtn.addEventListener('click', function () { openModal('profile', ico('user') + ' 내 프로필', renderProfile); });
  }

  /* ── 친구 (목록 · 추가 · 받은/보낸 요청) ── */
  var social = { friends: {}, incoming: {}, outgoing: {}, loaded: false, loading: null };
  var friendMsg = '';
  var friendView = null;
  var brags = null;
  var bragScope = 'all';

  function errText(err) {
    if (!err) return '알 수 없는 오류가 발생했어요.';
    if (typeof err === 'string') return err;
    return err.message || String(err);
  }

  function incomingList() {
    var out = [];
    Object.keys(social.incoming || {}).forEach(function (fromId) {
      var r = social.incoming[fromId];
      if (!r || (r.from && r.from !== fromId)) return;
      if (social.friends && social.friends[fromId]) return;
      out.push({ id: fromId, nick: profileNick(fromId, r.fromNick || fromId), t: r.t || 0 });
    });
    out.sort(function (a, b) { return (b.t || 0) - (a.t || 0); });
    return out;
  }

  function updateFriendDot() {
    var dot = $('#friendDot');
    if (!dot) return;
    var n = incomingList().length;
    dot.hidden = n === 0;
    dot.textContent = n > 9 ? '9+' : String(n);
  }

  function refreshSocial() {
    if (!auth.user) return Promise.resolve();
    if (social.loading) return social.loading;
    var me = auth.user.id;
    social.loading = Promise.all([
      FB.loadFriends(me).catch(function () { return null; }),
      FB.loadRequests().catch(function () { return null; }),
      loadProfiles(true).catch(function () { return {}; })   // 👤 최신 닉네임 · 아바타 반영
    ]).then(function (res) {
      var friends = res[0] && typeof res[0] === 'object' ? res[0] : {};
      var allReq = res[1] && typeof res[1] === 'object' ? res[1] : {};
      var incoming = allReq[me] && typeof allReq[me] === 'object' ? allReq[me] : {};
      var outgoing = {};
      Object.keys(allReq).forEach(function (to) {
        var box = allReq[to];
        if (!box || typeof box !== 'object' || to === me) return;
        Object.keys(box).forEach(function (from) {
          var r = box[from];
          if (r && r.from === me) outgoing[to] = { to: to, toNick: r.toNick || to, t: r.t || 0 };
        });
      });
      social.friends = friends;
      social.incoming = incoming;
      social.outgoing = outgoing;
      social.loaded = true;
      social.loading = null;
      updateFriendDot();
      updateAchDot();   // 👥 첫 친구 업적 배지 갱신
      return social;
    });
    return social.loading;
  }

  function sendFriendRequest(raw) {
    if (!auth.user) return Promise.reject('로그인이 필요해요.');
    var id = normId(raw);
    if (!id) return Promise.reject('친구 아이디를 입력해 주세요.');
    if (id === auth.user.id) return Promise.reject('내 아이디는 친구로 추가할 수 없어요.');
    if (!validId(id)) return Promise.reject('아이디는 영문 소문자·숫자·밑줄 3~16자예요.');
    if (social.friends && social.friends[id]) return Promise.reject('이미 친구예요.');
    if (social.outgoing && social.outgoing[id]) return Promise.reject('이미 친구 요청을 보냈어요.');
    return FB.loadUser(id).then(function (u) {
      if (!u || !u.hash) throw 'NOT_FOUND';
      return FB.sendRequest(id, auth.user.id, {
        from: auth.user.id, fromNick: auth.user.nick,
        to: id, toNick: u.nick || id, t: Date.now()
      });
    }, function () { throw '서버에 연결할 수 없어요. 잠시 후 다시 시도해 주세요.'; })
      .catch(function (err) {
        if (err === 'NOT_FOUND') throw '그 아이디를 찾을 수 없어요. 아이디를 확인해 주세요.';
        throw err;
      })
      .then(function () {
        logActivity('friend', '@' + id + ' 에게 친구 요청을 보냄', { target: '@' + id });
        social.loaded = false; return refreshSocial();
      });
  }

  function acceptRequest(fromId) {
    if (!auth.user) return Promise.reject('로그인이 필요해요.');
    var req = (social.incoming && social.incoming[fromId]) || {};
    var fromNick = req.fromNick || fromId;
    var now = Date.now();
    return Promise.all([
      FB.addFriend(auth.user.id, fromId, { id: fromId, nick: fromNick, since: now }),
      FB.addFriend(fromId, auth.user.id, { id: auth.user.id, nick: auth.user.nick, since: now })
    ]).then(function () {
      return FB.removeRequest(auth.user.id, fromId).catch(function () {});
    }).then(function () {
      logActivity('friend', '@' + fromId + '(' + fromNick + ') 님의 친구 요청을 수락 — 친구가 됨', { target: '@' + fromId, nick: fromNick });
      social.loaded = false;
      return refreshSocial();
    });
  }

  function rejectRequest(fromId) {
    return FB.removeRequest(auth.user.id, fromId).then(function () {
      social.loaded = false;
      return refreshSocial();
    });
  }

  function cancelOutgoing(toId) {
    return FB.removeRequest(toId, auth.user.id).then(function () {
      social.loaded = false;
      return refreshSocial();
    });
  }

  function renderFriends(body) {
    if (!auth.user) return;
    if (!social.loaded) {
      body.innerHTML = '<p class="empty-note">친구 목록을 불러오는 중…</p>';
      refreshSocial().then(function () {
        if (currentModal && currentModal.id === 'friends') refreshModal();
      }, function () {
        if (currentModal && currentModal.id === 'friends') body.innerHTML = '<p class="empty-note">친구 정보를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.</p>';
      });
      return;
    }
    var inc = incomingList();
    var friends = Object.keys(social.friends || {}).map(function (fid) {
      var f = social.friends[fid] || {};
      return { id: fid, nick: profileNick(fid, f.nick || fid), rawNick: f.nick || fid, since: f.since || 0 };
    }).sort(function (a, b) { return (b.since || 0) - (a.since || 0); });
    var outg = Object.keys(social.outgoing || {}).map(function (tid) {
      var o = social.outgoing[tid] || {};
      return { id: tid, nick: profileNick(tid, o.toNick || tid), t: o.t || 0 };
    }).sort(function (a, b) { return (b.t || 0) - (a.t || 0); });

    var incHtml = inc.length ? inc.map(function (r) {
      return '<div class="req-item">' +
        avatarHtml(r.id, r.nick) +
        '<div class="req-body"><b>' + esc(profileNick(r.id, r.nick)) + '</b><i>@' + esc(r.id) + '</i></div>' +
        '<button class="solid-btn sm" data-accept="' + esc(r.id) + '" type="button">수락</button>' +
        '<button class="ghost-btn sm" data-reject="' + esc(r.id) + '" type="button">거절</button>' +
        '</div>';
    }).join('') : '<p class="empty-note">받은 친구 요청이 없어요.</p>';

    var outgHtml = outg.length ? outg.map(function (r) {
      return '<div class="req-item">' +
        avatarHtml(r.id, r.nick) +
        '<div class="req-body"><b>' + esc(r.nick) + '</b><i>@' + esc(r.id) + ' · 요청 보냄</i></div>' +
        '<button class="ghost-btn sm" data-cancel="' + esc(r.id) + '" type="button">요청 취소</button>' +
        '</div>';
    }).join('') : '';

    var friendsHtml = friends.length ? friends.map(function (f) {
      return '<div class="friend-row">' +
        '<button class="friend-item" data-friend="' + esc(f.id) + '" type="button">' +
          avatarHtml(f.id, f.rawNick) +
          '<span class="friend-body"><b>' + esc(f.nick) + (ncOn('titlesFrames') ? ' ' + ncTitleBadge(f.id, f.rawNick) : '') + '</b><i>@' + esc(f.id) + '</i></span>' +
          '<span class="friend-go">프로필 · 최고 아이템 →</span>' +
        '</button>' +
        (ncOn('coopAndGift') && window.NebulaNewContent ? window.NebulaNewContent.giftBtnHtml(f.id) : '') +
        '<button class="friend-duel" data-duel="' + esc(f.id) + '" data-duel-nick="' + esc(f.nick || f.id) + '" type="button" title="@' + esc(f.id) + ' 님과 1:1 실시간 카드 대결">' + ico('sword') + ' 대결</button>' +
        '</div>';
    }).join('') : '<p class="empty-note">아직 친구가 없어요. 위에서 @아이디로 친구 요청을 보내 보세요!</p>';

    body.innerHTML =
      '<div class="social-add">' +
        '<label class="sub-h" for="addFriendId">친구 추가</label>' +
        '<form class="af-row" id="addFriendForm" novalidate>' +
          '<span class="af-at">@</span>' +
          '<input id="addFriendId" maxlength="16" placeholder="친구 아이디 입력" autocomplete="off" />' +
          '<button class="solid-btn sm" id="addFriendBtn" type="submit">요청 보내기</button>' +
        '</form>' +
        '<p class="social-msg" id="socialMsg">' + esc(friendMsg) + '</p>' +
      '</div>' +
      (ncOn('coopAndGift') && window.NebulaNewContent ? window.NebulaNewContent.giftInboxHtml() : '') +
      '<button class="lb-entry" type="button" id="friendsLbGo">' + ico('trophy') + ' <b>전체 리더보드</b><small>1등부터 꼴등까지 · 최고 카드 · 프로필 조회</small> →</button>' +
      '<h3 class="sub-h">받은 친구 요청 <span class="cnt-pill">' + inc.length + '</span></h3>' +
      '<div class="req-list">' + incHtml + '</div>' +
      '<div id="friendInvites"></div>' +
      (outg.length ? '<h3 class="sub-h">보낸 친구 요청 <span class="cnt-pill">' + outg.length + '</span></h3><div class="req-list">' + outgHtml + '</div>' : '') +
      '<h3 class="sub-h">내 친구 <span class="cnt-pill">' + friends.length + '명</span></h3>' +
      '<div class="friend-list">' + friendsHtml + '</div>';

    var lbGo = $('#friendsLbGo', body);
    if (lbGo) lbGo.addEventListener('click', openLeaderboard);
    /* 🤝 번개 선물함 + 친구별 번개 +5 보내기 */
    if (ncOn('coopAndGift') && window.NebulaNewContent) {
      if (window.NebulaNewContent.mountGiftBox) window.NebulaNewContent.mountGiftBox($('#ncGiftBox', body), function () { refreshModal(); });
      $$('[data-ncgift]', body).forEach(function (b) {
        b.addEventListener('click', function () {
          var fid = b.dataset.ncgift; if (!fid) return;
          b.disabled = true;
          window.NebulaNewContent.sendGift(fid, profileNick(fid, fid)).then(function (ok) {
            if (ok) refreshModal(); else b.disabled = false;
          });
        });
      });
    }
    /* ⚔️ 받은 대결 초대 — 창을 닫았어도 여기서 다시 수락할 수 있어요 */
    if (window.GachaPvp && GachaPvp.renderInvitesInto) {
      GachaPvp.renderInvitesInto($('#friendInvites', body), function () { refreshModal(); });
    }

    var form = $('#addFriendForm', body);
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var inp = $('#addFriendId', body);
      var btn = $('#addFriendBtn', body);
      btn.disabled = true;
      friendMsg = '';
      sendFriendRequest(inp.value).then(function () {
        friendMsg = '@' + normId(inp.value) + ' 님에게 친구 요청을 보냈어요.';
        toast('친구 요청을 보냈어요!', 'gold');
        refreshModal();
      }, function (err) {
        btn.disabled = false;
        friendMsg = errText(err);
        $('#socialMsg', body).textContent = friendMsg;
      });
    });
    $$('[data-accept]', body).forEach(function (b) {
      b.addEventListener('click', function () {
        b.disabled = true;
        acceptRequest(b.dataset.accept).then(function () {
          friendMsg = ''; toast('친구가 되었어요! 🎉', 'gold'); refreshModal();
        }, function (err) { b.disabled = false; friendMsg = errText(err); refreshModal(); });
      });
    });
    $$('[data-reject]', body).forEach(function (b) {
      b.addEventListener('click', function () {
        b.disabled = true;
        rejectRequest(b.dataset.reject).then(function () {
          friendMsg = ''; toast('친구 요청을 거절했어요.'); refreshModal();
        }, function () { b.disabled = false; toast('처리하지 못했어요.', 'warn'); });
      });
    });
    $$('[data-cancel]', body).forEach(function (b) {
      b.addEventListener('click', function () {
        b.disabled = true;
        cancelOutgoing(b.dataset.cancel).then(function () {
          friendMsg = ''; toast('친구 요청을 취소했어요.'); refreshModal();
        }, function () { b.disabled = false; toast('처리하지 못했어요.', 'warn'); });
      });
    });
    $$('[data-friend]', body).forEach(function (b) {
      b.addEventListener('click', function () { openFriendProfile(b.dataset.friend); });
    });
    /* ⚔️ 친구 1:1 실시간 대결 신청 (js/pvp.js) */
    $$('[data-duel]', body).forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.dataset.duel;
        if (!id) return;
        if (!window.GachaPvp) { toast('대결 모듈을 불러오지 못했어요. 새로고침 후 다시 시도해 주세요.', 'warn'); return; }
        GachaPvp.start({ id: id, nick: profileNick(id, b.dataset.duelNick || id) });
      });
    });
  }

  /* ── 친구 프로필 (친구의 최고 아이템 · 도감 요약) ── */
  function openFriendProfile(fid) {
    openModal('friendProfile', ico('user') + ' 친구 프로필', function (inner) { inner.innerHTML = '<p class="empty-note">친구 정보를 불러오는 중…</p>'; });
    FB.loadUser(fid).then(function (rec) {
      if (!rec || !rec.id) {
        openModal('friendProfile', ico('user') + ' 친구 프로필', function (inner) { inner.innerHTML = '<p class="empty-note">친구 정보를 찾을 수 없어요.</p>'; });
        return;
      }
      friendView = { id: fid, rec: rec };
      openModal('friendProfile', ico('user') + ' 친구 프로필', renderFriendProfile);
    }, function () {
      openModal('friendProfile', ico('user') + ' 친구 프로필', function (inner) { inner.innerHTML = '<p class="empty-note">친구 정보를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.</p>'; });
    });
  }

  function renderFriendProfile(body) {
    if (!friendView) return;
    var rec = friendView.rec;
    var friendBio = (profileOf(friendView.id) || {}).bio || '';
    var fst = E.normalize(JSON.parse(JSON.stringify(rec.state || {})));
    var s = E.computeStats(fst);
    var rep = E.representativeCard(fst);
    var top = E.POOL.filter(function (c) { return !c.deleted && fst.owned && fst.owned[c.id]; })
      .sort(function (a, b) {
        return rank(b.grade) - rank(a.grade)
          || (b.featured ? 1 : 0) - (a.featured ? 1 : 0)
          || (fst.owned[b.id] || 0) - (fst.owned[a.id] || 0);
      })
      .slice(0, 4);
    body.innerHTML =
      '<div class="profile-hero friend">' +
        '<div class="profile-rep' + (rep ? '' : ' is-empty') + '" id="friendRep">' +
          (rep ? '' : '<div class="rep-empty"><span>✦</span><b>아직 대표 아이템이 없어요</b><i>친구가 아직 뽑기를 하지 않았어요.</i></div>') +
        '</div>' +
        '<div class="profile-info">' +
          '<p class="p-eyebrow">FRIEND PROFILE · 친구 프로필</p>' +
          '<div class="p-id-row">' +
            '<span class="p-av">' + avatarHtml(friendView.id, rec.nick || friendView.id, 'lg') + '</span>' +
            '<div class="p-id-tx">' +
              '<h3 class="p-nick">' + esc(profileNick(friendView.id, rec.nick || friendView.id)) + (ncOn('titlesFrames') ? ' ' + ncTitleBadge(friendView.id, rec.nick || friendView.id) : '') + ' <i>@' + esc(rec.id || friendView.id) + '</i></h3>' +
              '<p class="p-bio' + (friendBio ? '' : ' is-empty') + '">' +
                esc(friendBio || '아직 한줄 소개가 없어요') + '</p>' +
            '</div>' +
          '</div>' + +
          (rep ? '<p class="p-rep-name">' + ico('medal') + ' 친구의 최고 아이템 · <b style="color:' + META[rep.grade].color + '">' + esc(rep.name) + '</b> <span>(' + rep.grade + ')</span></p>' : '') +
          '<div class="p-stats">' +
            '<div class="ps"><i>총 뽑기</i><b>' + fmt(s.totalPulls) + '</b></div>' +
            '<div class="ps"><i>SSS+ 획득</i><b>' + s.sssPlusCount + '</b></div>' +
            '<div class="ps"><i>도감</i><b>' + s.ownedCount + '/' + s.totalCards + '</b></div>' +
            '<div class="ps"><i>천장</i><b>' + fmt(fst.pity) + '/' + CFG.hardPity + '</b></div>' +
          '</div>' +
          '<div class="p-grades">' + gradeSummaryHTML(fst) + '</div>' +
        '</div>' +
      '</div>' +
      (top.length ? '<h3 class="sub-h" style="margin-top:18px">친구가 보유한 최고 카드</h3><div class="friend-top-cards" id="friendTopCards"></div>' : '<p class="empty-note" style="margin-top:16px">친구의 도감이 아직 비어 있어요.</p>') +
      '<div class="actions-row"><button class="ghost-btn sm" id="btnBackFriends" type="button">← 친구 목록으로</button></div>';

    if (rep) $('#friendRep', body).appendChild(buildCard(rep, {}));
    var topBox = $('#friendTopCards', body);
    if (topBox) top.forEach(function (c) { topBox.appendChild(buildCard(c, {})); });
    $('#btnBackFriends', body).addEventListener('click', function () { openModal('friends', ico('users') + ' 친구', renderFriends); });
  }

  /* ── 친구 자랑 피드 (/gacha/brags) ── */
  function refreshBrags() {
    return Promise.all([
      FB.loadBrags().catch(function () { return {}; }),
      loadBragPulls(),
      loadProfiles(true).catch(function () { return {}; })
    ]).then(function (res) {
      brags = (res[0] && typeof res[0] === 'object') ? res[0] : {};
      return brags;
    });
  }

  /* 🏆 자랑 피드 — 전체 유저의 뽑기 기록(/gacha/activityLogs)에서 S급 이상을 뽑아 자동으로 채웁니다
   *   · 수동 자랑(/gacha/brags)과 합쳐서 보여 주어 "뽑았는데 피드에 안 뜨는" 문제를 없앴어요 */
  var bragPulls = null;
  var BRAG_MIN_GRADE = 'SSS+';   /* 🏆 자랑 피드는 SSS+ 등급만 (★5 이상도 포함) */
  function cardIdByName(name) {
    if (!name) return '';
    var hit = '';
    E.POOL.forEach(function (c) { if (!hit && c && c.name === name) hit = c.id; });
    return hit;
  }
  function loadBragPulls() {
    return FB.getQuery('/activityLogs', '?orderBy=' + encodeURIComponent('"$key"') + '&limitToLast=600')
      .then(function (obj) {
        var out = [];
        Object.keys(obj || {}).forEach(function (k) {
          var r = obj[k];
          if (!r || typeof r !== 'object') return;
          if (r.type !== 'pull' && r.kind !== 'pull') return;
          var cards = (r.detail && r.detail.cards) || [];
          if (!cards.length) return;
          cards.forEach(function (c, i) {
            if (!c || !c.g) return;
            if (rank(String(c.g)) < rank(BRAG_MIN_GRADE)) return;
            out.push({
              key: 'log_' + k + '_' + i,
              b: {
                uid: r.uid || '', nick: r.name || r.uid || '(알 수 없음)',
                cardId: cardIdByName(c.n) || '', cardName: c.n || '', grade: String(c.g),
                featured: !!c.f, fresh: !!c.nw, t: Number(r.ts) || 0, fromLog: true
              }
            });
          });
        });
        bragPulls = out;
        return out;
      }, function () { bragPulls = []; return []; });
  }

  function bragList() {
    if (!brags && !bragPulls) return [];
    var me = auth.user ? auth.user.id : null;
    var list = [];
    /* 🏆 SSS+ 미만(★5 이상 포함)은 이미 올라온 예전 항목이라도 보여 주지 않습니다 */
    var minRank = rank(BRAG_MIN_GRADE);
    Object.keys(brags || {}).forEach(function (key) {
      var b = brags[key];
      if (!b || typeof b !== 'object') return;
      if (!b.cardId && !b.cardName) return;
      if (rank(String(b.grade || '')) < minRank) return;
      if (bragScope === 'friends') {
        var isFriend = me && (b.uid === me || (social.friends && social.friends[b.uid]));
        if (!isFriend) return;
      }
      list.push({ key: key, b: b });
    });
    (bragPulls || []).forEach(function (item) {
      var b = item.b;
      if (!b) return;
      if (rank(String(b.grade || '')) < minRank) return;   /* 🏆 SSS+ 만 */
      if (bragScope === 'friends') {
        var isF = me && (b.uid === me || (social.friends && social.friends[b.uid]));
        if (!isF) return;
      }
      list.push({ key: item.key, b: b });
    });
    list.sort(function (a, b) { return (b.b.t || 0) - (a.b.t || 0); });
    return list.slice(0, 120);
  }

  function renderBrags(body) {
    if (!auth.user) return;
    if (brags === null) {
      body.innerHTML = '<p class="empty-note">자랑 피드를 불러오는 중…</p>';
      Promise.all([refreshBrags().catch(function () { return undefined; }), refreshSocial()]).then(function () {
        if (brags === null) brags = {};
        if (currentModal && currentModal.id === 'brags') refreshModal();
      });
      return;
    }
    var list = bragList();
    var me = auth.user.id;
    var chips =
      '<button class="lb-entry" type="button" id="bragsLbGo">' + ico('trophy') + ' <b>전체 리더보드</b><small>최고 카드 · 순위 · 프로필 조회</small> →</button>' +
      '<div class="brag-scope">' +
        '<button class="chip' + (bragScope === 'friends' ? ' is-on' : '') + '" data-scope="friends" type="button">' + ico('users') + ' 친구 + 나</button>' +
        '<button class="chip' + (bragScope === 'all' ? ' is-on' : '') + '" data-scope="all" type="button">' + ico('globe') + ' 전체 유저</button>' +
        '<button class="chip" id="btnBragRefresh" type="button">↻ 새로고침</button>' +
      '</div>' +
      '<p class="brag-scope-note">S · SS · SSS · SSS+ 뽑기는 <b>모든 유저의 피드에 자동으로</b> 기록돼요. ' + ico('thumb') + ' 좋아요는 직접 올린 자랑에 달 수 있어요.</p>';

    var items = list.map(function (item) {
      var b = item.b;
      var card = E.BY_ID[b.cardId];
      var meta = META[b.grade] || (card && META[card.grade]);
      if (!meta) return '';
      var manual = !!(brags && brags[item.key]);
      var likes = (b.likes && typeof b.likes === 'object') ? b.likes : {};
      var envys = (b.envys && typeof b.envys === 'object') ? b.envys : {};
      var liked = !!likes[me], envied = !!envys[me];
      var bestCard = b.bestCardId ? E.BY_ID[b.bestCardId] : null;
      return '<div class="brag-item ' + gradeClass(b.grade) + '" style="--g:' + meta.color + '">' +
        '<div class="brag-card" data-brag-card-id="' + esc(b.cardId || '') + '" data-brag-name="' + esc(b.cardName || (card && card.name) || '') + '" data-brag-grade="' + esc(b.grade) + '"></div>' +
        '<div class="brag-main">' +
          '<div class="brag-head">' +
            avatarHtml(b.uid, b.nick) +
            '<div class="brag-who"><b>' + esc(profileNick(b.uid, b.nick)) + (ncOn('titlesFrames') ? ' ' + ncTitleBadge(b.uid, b.nick) : '') + '</b> <i>@' + esc(b.uid) + '</i></div>' +
            '<time>' + esc(fmtAgo(b.t)) + '</time>' +
          '</div>' +
          '<p class="brag-line"><span class="gchip" style="background:' + meta.color + '">' + esc(b.grade) + '</span> ' +
            '<b>' + esc(b.cardName || (card && card.name) || b.cardId) + '</b> 획득!' +
            (b.featured ? ' <span class="brag-pick">★ 픽업</span>' : '') + (b.fresh ? ' <span class="brag-new">NEW</span>' : '') +
            (manual ? '' : ' <span class="brag-auto">뽑기 기록</span>') + '</p>' +
          (bestCard ? '<p class="brag-best">' + ico('medal') + ' 최고 아이템 · <b>' + esc(bestCard.name) + '</b> <span>(' + esc(b.bestGrade || bestCard.grade) + ')</span></p>' : '') +
          '<div class="brag-actions">' +
            (manual
              ? '<button class="react-btn' + (liked ? ' is-on' : '') + '" data-react="likes" data-key="' + esc(item.key) + '" type="button">' + ico('thumb') + ' 좋아요 <b>' + Object.keys(likes).length + '</b></button>' +
                '<button class="react-btn' + (envied ? ' is-on' : '') + '" data-react="envys" data-key="' + esc(item.key) + '" type="button">' + ico('envy') + ' 부러워요 <b>' + Object.keys(envys).length + '</b></button>' +
                (b.uid === me ? '<button class="react-btn del" data-delbrag="' + esc(item.key) + '" type="button">삭제</button>' : '')
              : '<span class="brag-auto-note">자동 기록 — 전체 유저의 S급 이상 뽑기</span>') +
          '</div>' +
        '</div>' +
      '</div>';
    }).join('');

    body.innerHTML = chips +
      (list.length ? '<div class="brag-list">' + items + '</div>' :
        '<div class="brag-empty"><span>' + ico('trophy') + '</span><b>아직 자랑이 없어요</b><i>' +
        (bragScope === 'friends' ? '뽑기 결과에서 [' + ico('megaphone') + ' 친구에게 자랑하기]를 누르거나, 친구를 추가해 보세요!' : 'S급 이상을 뽑으면 여기에 자동으로 기록됩니다. 첫 뽑기를 해 보세요!') +
        '</i></div>');

    $$('[data-brag-card-id]', body).forEach(function (box) {
      var cid = box.dataset.bragCardId;
      var card = cid ? E.BY_ID[cid] : null;
      if (card) { box.appendChild(buildCard(card, {})); return; }
      /* 🌟 Special Partner 자랑 — 광추 아트로 표시 */
      var spPartner = (cid && SPE && SPE.partnerById) ? SPE.partnerById(cid) : null;
      if (spPartner) { box.innerHTML = specArtHtml(spPartner, 'brag-sup-art'); return; }
      /* 카드 정보가 없는 옛 기록은 이름 · 등급 텍스트 카드로 표시 */
      var ph = document.createElement('span');
      ph.className = 'brag-ph ' + gradeClass(box.dataset.bragGrade || 'S');
      ph.innerHTML = '<b>' + esc(box.dataset.bragName || '???') + '</b><i>' + esc(box.dataset.bragGrade || '') + '</i>';
      box.appendChild(ph);
    });
    var bragsLb = $('#bragsLbGo', body);
    if (bragsLb) bragsLb.addEventListener('click', openLeaderboard);
    $$('[data-scope]', body).forEach(function (b) {
      b.addEventListener('click', function () { bragScope = b.dataset.scope; refreshModal(); });
    });
    $('#btnBragRefresh', body).addEventListener('click', function () {
      brags = null;
      Promise.all([refreshBrags().catch(function () { brags = brags || {}; }), refreshSocial()]).then(function () { refreshModal(); });
    });
    $$('[data-react]', body).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var key = btn.dataset.key, type = btn.dataset.react;
        var b = brags && brags[key];
        if (!b) return;
        var map = (b[type] && typeof b[type] === 'object') ? b[type] : {};
        b[type] = map;
        if (map[me]) {
          delete map[me];
          FB.clearReaction(key, type, me).catch(function () { brags = null; });
          logActivity('reaction', (type === 'envys' ? '🤤 부러워요' : '👍 좋아요') + ' 취소 — ' + (b.cardName || '') + ' (' + (b.grade || '') + ')',
            { target: b.nick || '', card: b.cardName || '', grade: b.grade || '', action: 'remove' });
        } else {
          map[me] = auth.user.nick;
          FB.setReaction(key, type, me, auth.user.nick).catch(function () { brags = null; });
          logActivity('reaction', (type === 'envys' ? '🤤 부러워요' : '👍 좋아요') + ' — ' + (b.nick ? b.nick + '님의 ' : '') + (b.cardName || '') + ' (' + (b.grade || '') + ')',
            { target: b.nick || '', card: b.cardName || '', grade: b.grade || '', action: 'add' });
        }
        refreshModal();
      });
    });
    $$('[data-delbrag]', body).forEach(function (btn) {
      btn.addEventListener('click', async function () {
        var key = btn.dataset.delbrag;
        if (!(await appConfirm({ title: '자랑 삭제', tone: 'danger', icon: ico('trash'), message: '이 자랑을 삭제할까요?', confirmLabel: '삭제', cancelLabel: '취소' }))) return;
        FB.removeBrag(key).then(function () {
          if (brags) delete brags[key];
          toast('자랑을 삭제했어요.');
          refreshModal();
        }, function () { toast('삭제하지 못했어요.', 'warn'); });
      });
    });
  }

  /* ── 은하옥 → 티켓 교환 모달 (1장 / 10장 / 최대 교환) ── */
  var exKind = 'pickup';
  /* ════════════════════════════════════════════════════════════════════
   *  🛍️ 상점 교환 — ✨ 별빛 잔광 상점 · 🎫 은하옥→티켓 · 🎟️ 충전 코드
   *   · 별빛 잔광으로 픽업/상시 티켓 교환 (각 주기 최대 7장 · 15일마다 리셋)
   * ==================================================================== */
  var shopTab = 'ember';
  function shopCycleInfo() {
    var now = Date.now();
    var start = Number(state.shopCycleStart) || now;
    if (!Number(state.shopCycleStart)) { state.shopCycleStart = now; start = now; }
    if (now - start >= SHOP_CYCLE_MS) {
      var cycles = Math.floor((now - start) / SHOP_CYCLE_MS);
      state.shopCycleStart = start + cycles * SHOP_CYCLE_MS;
      state.shopBought = { pickup: 0, standard: 0 };
      saveState();
    }
    if (!state.shopBought || typeof state.shopBought !== 'object') state.shopBought = { pickup: 0, standard: 0 };
    var remain = Math.max(0, (state.shopCycleStart + SHOP_CYCLE_MS) - now);
    return { remain: remain, bought: state.shopBought };
  }
  function fmtCycle(ms) {
    var t = Math.max(0, Math.floor(ms / 1000));
    return Math.floor(t / 86400) + '일 ' + Math.floor((t % 86400) / 3600) + '시간 ' + Math.floor((t % 3600) / 60) + '분';
  }
  function openShop(tab) {
    if (!auth.user) { showGate(); return; }
    shopTab = (tab === 'code' || tab === 'gem' || tab === 'ember' || tab === 'star' || tab === 'title') ? tab : 'ember';
    openModal('shop', ico('shop') + ' 상점 교환 — 별빛 잔광 · 찬란한 별빛 · 은하옥 · 충전 코드', renderShop);
  }
  function renderShop(body) {
    if (!auth.user) return;
    shopCycleInfo();
    /* 🏅 칭호·테두리 상점 — titlesFrames 가 켜진 경우(관리자 또는 전체 공개)에만 탭 자체가 보입니다 */
    var titleShop = ncOn('titlesFrames') && !!window.NebulaNewContent;
    if (!titleShop && shopTab === 'title') shopTab = 'ember';
    var isE = shopTab === 'ember', isG = shopTab === 'gem', isS = shopTab === 'star', isT = shopTab === 'title';
    body.innerHTML =
      '<div class="wal-box">' +
        '<div class="wal-sum">' +
          '<span class="ws-i">' + EMB_ICON + ' 별빛 잔광 <b>' + fmt(state.embers || 0) + '</b></span>' +
          '<span class="ws-sep">·</span>' +
          '<span class="ws-i">' + STAR_ICON + ' 찬란한 별빛 <b>' + fmt(state.starlight || 0) + '</b></span>' +
          '<span class="ws-sep">·</span>' +
          '<span class="ws-i">' + PICK_ICON + ' 픽업 <b>' + fmt(state.tickets) + '</b></span>' +
          '<span class="ws-sep">·</span>' +
          '<span class="ws-i">' + STD_ICON + ' 상시 <b>' + fmt(state.stdTickets || 0) + '</b></span>' +
          '<span class="ws-sep">·</span>' +
          '<span class="ws-i">' + '<i class="jade" aria-hidden="true"></i> 은하옥 <b>' + fmt(state.gems) + '</b></span>' +
        '</div>' +
        '<div class="wal-tabs ' + (titleShop ? 'wal-tabs5' : 'wal-tabs4') + '" role="tablist" aria-label="상점 교환">' +
          '<button class="wal-tab' + (isE ? ' is-on' : '') + '" role="tab" aria-selected="' + (isE ? 'true' : 'false') + '" data-shoptab="ember" type="button">' + ico('sparkle') + ' 별빛 상점</button>' +
          '<button class="wal-tab starlight' + (isS ? ' is-on' : '') + '" role="tab" aria-selected="' + (isS ? 'true' : 'false') + '" data-shoptab="star" type="button">' + STAR_ICON + ' 찬란한 별빛</button>' +
          (titleShop ? '<button class="wal-tab titles' + (isT ? ' is-on' : '') + '" role="tab" aria-selected="' + (isT ? 'true' : 'false') + '" data-shoptab="title" type="button">' + ico('medal') + ' 칭호 · 테두리</button>' : '') +
          '<button class="wal-tab' + (isG ? ' is-on' : '') + '" role="tab" aria-selected="' + (isG ? 'true' : 'false') + '" data-shoptab="gem" type="button">' + ico('ticket') + ' 은하옥 교환</button>' +
          '<button class="wal-tab' + (shopTab === 'code' ? ' is-on' : '') + '" role="tab" aria-selected="' + (shopTab === 'code' ? 'true' : 'false') + '" data-shoptab="code" type="button">' + ico('coupon') + ' 충전 코드</button>' +
        '</div>' +
        '<div class="wal-pane" id="walPane"></div>' +
      '</div>';
    $$('[data-shoptab]', body).forEach(function (b) {
      b.addEventListener('click', function () {
        var t = b.dataset.shoptab;
        if (t === shopTab) return;
        shopTab = t;
        refreshModal();
      });
    });
    var pane = $('#walPane', body);
    if (!pane) return;
    if (isE) renderEmberShop(pane);
    else if (isS) renderStarShop(pane);
    else if (isT) window.NebulaNewContent.renderTitleShop(pane, refreshModal);
    else if (isG) renderExchange(pane);
    else renderRedeem(pane);
  }

  /* ── 🌟 찬란한 별빛 상점 — 20개 = 티켓 1장 (무제한 · 리셋 없음) ───────── */
  function renderStarShop(body) {
    var stars = state.starlight || 0;
    var premOwned = bpPremiumOwned();
    var premEnded = bpEnded();
    var rows = [
      { key: 'pickup', ico: PICK_ICON, name: '픽업 티켓', sub: ico('pickup') + ' 픽업 · ' + ico('rerun') + ' 복각 · ' + ico('warp') + ' 파트너 1회 뽑기' },
      { key: 'standard', ico: STD_ICON, name: '상시 티켓', sub: ico('galaxy') + ' 상시 배너 1회 뽑기' },
      { key: 'supp_ticket', ico: SUPP_ICON, name: '파트너 티켓', sub: ico('warp') + ' 파트너 배너 1회 뽑기 · SSS+ 등장 시 파트너' },
      { key: 'spec_ticket', ico: SPEC_TICKET_ICON, name: '스페셜 티켓', sub: ico('brightstar') + ' Special Warp · Special Partner 1회 뽑기 · ★5 최고 등급' }
    ];
    body.innerHTML =
      '<div class="shop-box star-shop">' +
        '<div class="shop-head">' +
          '<span class="shop-embers">' + STAR_ICON + ' 보유 <b>' + fmt(stars) + '</b></span>' +
          '<span class="shop-reset star-reset">' + ico('infinity') + ' <b>무제한</b> 교환 · 15일 리셋 없음</span>' +
        '</div>' +
        '<p class="shop-note">뽑기에서 <b>S급 이상</b>이 나올 때만 쌓이는 <b>' + ico('brightstar') + ' 찬란한 별빛</b>이에요 — <b>S +4 · SS +8 · SSS +16 · SSS+ +40</b>. ' +
          '모아서 <b>' + STAR_PRICE + '개 = 일반 티켓 1장</b> · <b>' + STAR_PRICE_SPEC + '개 = 스페셜 티켓 1장</b>으로 <b>한도 없이</b> 바꿀 수 있어요. (스페셜은 더 귀하게)</p>' +
        '<div class="bp-prem-shop">' +
          '<div class="bps-head"><span class="bps-ic" aria-hidden="true">' + ico('crown') + '</span>' +
            '<span class="bps-tx"><b>성운 프리미엄 패스 해금권</b>' +
              '<i>' + ico('pass') + ' ' + esc(bpSeasonName()) + ' · Lv.1~' + BP_MAX_LEVEL + ' 성운 프리미엄 보상 잠금 해제 · <b>시즌당 1회</b></i></span>' +
            '<span class="bps-price">' + STAR_ICON + ' <b>' + fmt(BP_PREMIUM_PRICE) + '</b></span>' +
          '</div>' +
          '<div class="bps-foot">' +
            (premOwned
              ? '<span class="bps-owned">' + ico('check') + ' 이번 시즌 프리미엄 해금 완료</span><button class="ghost-btn sm" type="button" data-bpprem-go="1">' + ico('pass') + ' 패스 열기</button>'
              : (premEnded
                ? '<span class="bps-owned warn">' + ico('alarm') + ' 종료된 시즌 — 새 시즌에 해금할 수 있어요</span>'
                : '<button class="solid-btn sm gold" type="button" data-bpprem="1"' + (stars >= BP_PREMIUM_PRICE ? '' : ' disabled') + '>' + ico('crown') + ' 성운 프리미엄 해금 · ' + STAR_ICON + ' ' + fmt(BP_PREMIUM_PRICE) + '</button>' +
                  '<span class="bps-need">' + (stars >= BP_PREMIUM_PRICE ? '보유 ' + fmt(stars) + ' → ' + fmt(stars - BP_PREMIUM_PRICE) : STAR_ICON + ' ' + fmt(BP_PREMIUM_PRICE - stars) + '개 더 필요') + '</span>')) +
          '</div>' +
        '</div>' +
        rows.map(function (r) {
          var unit = starPriceOf(r.key);
          var can1 = stars >= unit;
          var can10 = stars >= unit * 10;
          return '<div class="shop-row star-row' + (r.key === 'spec_ticket' ? ' spec' : '') + '">' +
            '<span class="sr-ic">' + r.ico + '</span>' +
            '<span class="sr-tx"><b>' + r.name + '</b><i>' + r.sub + '</i></span>' +
            '<span class="sr-price">' + STAR_ICON + ' ' + fmt(unit) + '</span>' +
            '<span class="sr-btns">' +
              '<button class="solid-btn sm" data-star="' + r.key + '" data-n="1" type="button"' + (can1 ? '' : ' disabled') + '>1장 교환</button>' +
              '<button class="ghost-btn sm gold" data-star="' + r.key + '" data-n="10" type="button"' + (can10 ? '' : ' disabled') + '>10장</button>' +
            '</span>' +
          '</div>';
        }).join('') +
        '<p class="shop-foot">찬란한 별빛은 계정에 바로 저장돼요 · 별빛 잔광 상점(15일 리셋 · 각 7장)과는 별도로 무제한 교환됩니다</p>' +
      '</div>' +
      '<div class="shop-box star-sssp">' +
        '<div class="ss-head"><b>' + ico('warp') + ' 상시(픽뚫) SSS+ 캐릭터 선택 교환</b>' +
          '<span class="ss-price">' + STAR_ICON + ' <b>' + fmt(STAR_SSSP_PRICE) + '</b></span></div>' +
        '<p class="shop-note">모은 <b>찬란한 별빛</b>으로 <b>상시(픽뚫) SSS+</b> 중 <b>원하는 캐릭터 1명을 직접 골라</b> 데려올 수 있어요 — 뽑기 확률과 별개로 <b>확정 지급</b>입니다.' +
          ' (이미 보유한 캐릭터도 교환 가능 → 중복 1장으로 ' + ico('bolt') + ' 강화)</p>' +
        '<div class="ss-pool">' + (function () {
          var list = E.offBannerList();
          if (!list.length) return '<span class="ss-empty">아직 상시(픽뚫) SSS+ 캐릭터가 등록되지 않았어요.</span>';
          return list.slice(0, 6).map(function (c) { return '<span class="ss-mini ' + gradeClass(c.grade) + '">' + thumbHtml(c) + '<i>' + esc(c.name) + '</i></span>'; }).join('') +
            (list.length > 6 ? '<span class="ss-more">+' + (list.length - 6) + '</span>' : '');
        })() + '</div>' +
        '<div class="ss-foot">' +
          '<span>보유 ' + STAR_ICON + ' <b>' + fmt(stars) + '</b></span>' +
          '<button class="solid-btn ss-go" id="starSssp" type="button"' + (stars >= STAR_SSSP_PRICE ? '' : ' disabled') + '>' +
            (stars >= STAR_SSSP_PRICE ? ico('card') + ' 픽뚫 SSS+ 캐릭터 고르기' : '찬란한 별빛 ' + fmt(STAR_SSSP_PRICE - stars) + '개 더 필요') + '</button>' +
        '</div>' +
      '</div>';
    $$('[data-star]', body).forEach(function (b) {
      b.addEventListener('click', function () { buyStarTicket(b.dataset.star, Number(b.dataset.n) || 1); });
    });
    var premBtn = $('[data-bpprem]', body);
    if (premBtn) premBtn.addEventListener('click', function () { bpBuyPremium(); });
    var premGo = $('[data-bpprem-go]', body);
    if (premGo) premGo.addEventListener('click', function () { openBattlePass(); });
    var ssBtn = $('#starSssp', body);
    if (ssBtn) ssBtn.addEventListener('click', function () { openStarSelect(); });
  }

  /* ── 🌠 상시(픽뚫) SSS+ 캐릭터 선택 구매 (🌟 찬란한 별빛 1,600) ──────── */
  var STAR_SSSP_PRICE = 1600;
  function openStarSelect() {
    if (!auth.user) { showGate(); return; }
    var list = E.offBannerList();
    if (!list.length) { toast('아직 상시(픽뚫) SSS+ 캐릭터가 등록되지 않았어요.', 'warn'); return; }
    openModal('starsel', ico('warp') + ' 상시(픽뚫) SSS+ 캐릭터 선택', function (body) {
      var stars = state.starlight || 0;
      var can = stars >= STAR_SSSP_PRICE;
      body.innerHTML =
        '<div class="sss-box">' +
          '<div class="sss-top"><span>보유 ' + STAR_ICON + ' <b>' + fmt(stars) + '</b></span>' +
            '<span>가격 ' + STAR_ICON + ' <b>' + fmt(STAR_SSSP_PRICE) + '</b></span></div>' +
          '<p class="sss-note">원하는 <b>상시(픽뚫) SSS+</b> 캐릭터를 고르면 <b>즉시 보유 카드로 지급</b>되고 계정에 저장돼요. 뽑기와 무관하게 <b>확정</b>입니다!</p>' +
          '<div class="sss-grid">' + list.map(function (c) {
            var own = ownedCount(c.id);
            return '<button class="sss-item' + (can ? '' : ' is-locked') + '" type="button" data-ssspick="' + esc(c.id) + '"' + (can ? '' : ' disabled') + '>' +
              '<span class="sss-art">' + thumbHtml(c) + '</span>' +
              '<b>' + esc(c.name) + '</b>' +
              '<i>' + esc(c.title || '') + '</i>' +
              '<span class="sss-tag ' + gradeClass(c.grade) + '">SSS+' + (own ? ' · 보유 ×' + fmt(own) : ' · 미보유') + '</span>' +
            '</button>';
          }).join('') + '</div>' +
          (!can ? '<p class="sss-warn">' + ico('brightstar') + ' 찬란한 별빛이 ' + fmt(STAR_SSSP_PRICE - stars) + '개 부족해요 — 상점의 뽑기 · ' + ico('brightstar') + ' 탭 교환으로 모아 보세요!</p>' : '') +
          '<button class="ghost-btn" type="button" data-close="1">닫기</button>' +
        '</div>';
      $$('[data-ssspick]', body).forEach(function (b) {
        b.addEventListener('click', async function () {
          var card = E.BY_ID[b.dataset.ssspick];
          if (!card) return;
          if (!(await appConfirm({ title: '찬란한 별빛 교환', icon: ico('brightstar'), tone: 'gold', message: '찬란한 별빛 ' + fmt(STAR_SSSP_PRICE) + '개로 「' + card.grade + ' ' + card.name + '」을(를) 교환할까요?\n(보유 ' + fmt(state.starlight || 0) + ' → ' + fmt((state.starlight || 0) - STAR_SSSP_PRICE) + ')', confirmLabel: '교환하기', cancelLabel: '취소' }))) return;
          buyStarSssPlus(card.id);
        });
      });
    });
  }
  function buyStarSssPlus(cardId) {
    var card = E.BY_ID[cardId];
    if (!card || card.grade !== 'SSS+') return;
    if ((state.starlight || 0) < STAR_SSSP_PRICE) { toast('찬란한 별빛이 부족해요. (필요 ' + fmt(STAR_SSSP_PRICE) + ')', 'warn'); return; }
    var isNew = !ownedCount(cardId);
    state.starlight = Math.max(0, (state.starlight || 0) - STAR_SSSP_PRICE);
    state.owned[cardId] = ownedCount(cardId) + 1;
    saveState({ immediate: true });
    renderStatus();
    updateEnhBadge();
    logActivity('exchange', '🌠 찬란한 별빛 SSS+ 교환 — ' + card.grade + ' ' + card.name + (isNew ? ' (NEW)' : ' (중복 1장)') + ' · 🌟 -' + fmt(STAR_SSSP_PRICE),
      { card: card.name, grade: card.grade, starlight: -STAR_SSSP_PRICE, owned: state.owned[cardId] });
    if (window.Sound && window.Sound.ui) window.Sound.ui('gold');
    toast('🌠 ' + card.name + ' 획득! ' + (isNew ? '새로운 SSS+ 보유 카드로 지급됐어요.' : '중복 1장 — ⚡ 강화 재료로 쓸 수 있어요.'), 'gold');
    bpBump('wshop', 1);   // 🎖️ 배틀패스 주간 미션 — 상점 교환 2회
    openModal('starresult', ico('sparkle') + ' SSS+ 교환 완료', function (body) {
      body.innerHTML = '<div class="sres">' +
        '<p class="sres-kicker">' + ico('brightstar') + ' 찬란한 별빛 ' + fmt(STAR_SSSP_PRICE) + ' 교환 완료</p>' +
        '<div class="sres-art">' + thumbHtml(card) + '</div>' +
        '<b class="sres-name">' + esc(card.name) + '</b>' +
        '<i class="sres-tag">' + esc(card.grade) + (isNew ? ' · NEW' : ' · 중복 ×' + fmt(state.owned[cardId])) + '</i>' +
        '<div class="sres-btns">' +
          '<button class="solid-btn" type="button" id="sresCard">카드 상세 보기</button>' +
          '<button class="ghost-btn" type="button" id="sresMore">더 고르기</button>' +
        '</div></div>';
      var c1 = $('#sresCard', body); if (c1) c1.addEventListener('click', function () { openCardDetail(card.id); });
      var c2 = $('#sresMore', body); if (c2) c2.addEventListener('click', function () { openStarSelect(); });
    });
  }
  function buyStarTicket(kind, n) {
    var key = kind === 'spec_ticket' ? 'spec_ticket' : (kind === 'supp_ticket' ? 'supp_ticket' : (kind === 'standard' ? 'standard' : 'pickup'));
    var count = Math.max(1, Math.floor(n || 1));
    var need = starPriceOf(key) * count;
    if ((state.starlight || 0) < need) { toast('찬란한 별빛이 부족해요. (필요 ' + fmt(need) + ' · 보유 ' + fmt(state.starlight || 0) + ')', 'warn'); return; }
    state.starlight = Math.max(0, (state.starlight || 0) - need);
    if (key === 'supp_ticket') state.suppTickets = (state.suppTickets || 0) + count;
    else if (key === 'spec_ticket') state.specialTickets = (state.specialTickets || 0) + count;
    else if (key === 'standard') state.stdTickets = (state.stdTickets || 0) + count;
    else state.tickets = (state.tickets || 0) + count;
    saveState({ immediate: true });
    renderStatus();
    logActivity('exchange', '🛍️ 찬란한 별빛 상점 — ' + ticketKindName(key) + ' 티켓 ' + count + '장 교환 (🌟 -' + fmt(need) + ')',
      { tickets: key === 'pickup' ? count : 0, stdTickets: key === 'standard' ? count : 0, suppTickets: key === 'supp_ticket' ? count : 0, kind: key });
    toast('🌟 찬란한 별빛 ' + fmt(need) + ' → ' + ticketKindName(key) + ' 티켓 ' + count + '장 교환 완료!', 'gold');
    if (window.Sound && window.Sound.ui) window.Sound.ui('tap');
    bpBump('wshop', 1);   // 🎖️ 배틀패스 주간 미션 — 상점 교환 2회
    refreshModal();
  }
  /* ════════════════════════════════════════════════════════════════════
   *  ✨ 별빛 잔광 상점 아이템 · 🔥 오늘의 특가 (매일 KST 시드 랜덤)
   * ==================================================================== */
  /* ════════════════════════════════════════════════════════════════════
   *  🕛 KST 날짜 도우미 — 서버 시간대와 무관하게 한국 시간 기준으로 하루를 가릅니다
   * ==================================================================== */
  function two(n) { return (n < 10 ? '0' : '') + n; }
  function kstDayKey(ts) {
    var d = new Date((ts == null ? Date.now() : ts) + 9 * 3600 * 1000);
    return d.getUTCFullYear() + '-' + two(d.getUTCMonth() + 1) + '-' + two(d.getUTCDate());
  }
  /** 다음 KST 자정까지 남은 ms */
  function kstMidnightLeft() {
    var now = Date.now();
    var d = new Date(now + 9 * 3600 * 1000);
    var next = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1) - 9 * 3600 * 1000;
    return Math.max(0, next - now);
  }
  function fmtHms(ms) {
    var t = Math.max(0, Math.floor(ms / 1000));
    return two(Math.floor(t / 3600)) + ':' + two(Math.floor((t % 3600) / 60)) + ':' + two(t % 60);
  }
  function fmtDealLeft() { return fmtHms(kstMidnightLeft()); }

  /* ════════════════════════════════════════════════════════════════════
   *  📅 은하옥 출석 보상 — KST 하루 1회 · 7일 보드 순환
   *   1일 +30 · 2일 +40 · 3일 +60 · 4일 +50 · 5일 +80 · 6일 +70 · 7일 +150
   * ==================================================================== */
  var ATT_REWARDS = [30, 40, 60, 50, 80, 70, 150];
  /* ⚡ 출석 일차별 번개 에너지 보상 (100 초과 적립 허용 · 최대 300) */
  var ATT_STAMINA = [2, 2, 3, 3, 4, 4, 8];
  function attInfo() {
    if (!state.attendance || typeof state.attendance !== 'object') state.attendance = { last: '', streak: 0, total: 0 };
    var a = state.attendance;
    var today = kstDayKey(), yest = kstDayKey(Date.now() - 86400000);
    var claimedToday = a.last === today;
    var alive = claimedToday || a.last === yest;
    var streak = alive ? Math.max(0, Math.floor(a.streak || 0)) : 0;
    var dayIdx, done;
    if (claimedToday) { dayIdx = ((streak - 1) % 7) + 1; done = dayIdx; }
    else { dayIdx = (streak % 7) + 1; done = streak % 7; }
    return {
      claimedToday: claimedToday, streak: streak, dayIdx: dayIdx, done: done,
      reward: ATT_REWARDS[dayIdx - 1], stamina: ATT_STAMINA[dayIdx - 1],
      total: Math.max(0, Math.floor(a.total || 0))
    };
  }
  function claimAttendance() {
    var info = attInfo();
    if (info.claimedToday) { toast('오늘 출석 보상은 이미 받았어요! 내일 또 만나요 🌙', 'warn'); return false; }
    var a = state.attendance;
    a.streak = (info.streak || 0) + 1;
    a.last = kstDayKey();
    a.total = (a.total || 0) + 1;
    state.gems = (state.gems || 0) + info.reward;
    var gotStam = E.staminaGain(state, info.stamina || 0, Date.now());   // ⚡ 번개 에너지 출석 보상 (100 초과 적립 허용 · 최대 300)
    saveState({ immediate: true });
    renderStatus();
    updateAttDot();
    renderHomeBadges();
    logActivity('attendance', '📅 은하옥 출석 ' + info.dayIdx + '일차 보상 · 은하옥 +' + info.reward + (gotStam ? ' · 번개 +' + gotStam : '') + ' (연속 ' + a.streak + '일)',
      { day: info.dayIdx, gems: info.reward, stamina: gotStam, streak: a.streak });
    toast('📅 출석 ' + info.dayIdx + '일차! 은하옥 +' + fmt(info.reward) + (gotStam ? ' · 번개 +' + fmt(gotStam) : '') + (info.dayIdx === 7 ? ' 🎉 일주일 개근!' : ''), 'gold');
    if (window.Sound && window.Sound.ui) window.Sound.ui('gold');
    bpBump('att', 1);   // 🎖️ 배틀패스 일일 미션 — 출석 체크
    refreshModal();
    return true;
  }
  /** 📅 출석 버튼 배지 — 오늘 아직 안 받았으면 점등 */
  function updateAttDot() {
    var info = attInfo();
    var show = auth.user && !info.claimedToday;
    $$('.att-dot').forEach(function (el) {
      el.hidden = !show;
      el.textContent = '보상';
    });
    var card = $('#homeAttend');
    if (card) card.classList.toggle('is-ready', !!show);
    var nav = $('#btnHomeAttend');
    if (nav) nav.classList.toggle('is-ready', !!show);
  }
  function openAttendance() {
    if (!auth.user) { showGate(); return; }
    openModal('attendance', ico('calendar') + ' 은하옥 출석 보상', renderAttendance);
  }
  function renderAttendance(body) {
    if (!auth.user) return;
    var info = attInfo();
    var totalAll = ATT_REWARDS.reduce(function (a, b) { return a + b; }, 0);
    var totalStam = ATT_STAMINA.reduce(function (a, b) { return a + b; }, 0);
    var cells = ATT_REWARDS.map(function (g, i) {
      var day = i + 1;
      var isDone = day <= info.done;
      var isToday = day === info.dayIdx;
      return '<div class="att-cell' + (isDone ? ' is-done' : '') + (isToday && !isDone ? ' is-today' : '') + (day === 7 ? ' grand' : '') + '">' +
        '<span class="ac-day">' + day + '일차</span>' +
        '<span class="ac-ic" aria-hidden="true">' + (isDone ? ico('check') : (day === 7 ? ico('gift') : '<i class="jade" aria-hidden="true"></i>')) + '</span>' +
        '<span class="ac-gem">' + (isDone ? '수령 완료' : '+' + fmt(g)) + '</span>' +
        (isDone ? '' : '<span class="ac-stam" title="번개 에너지 보상">' + ico('stamina') + ' +' + fmt(ATT_STAMINA[i]) + '</span>') +
        (isToday && !isDone ? '<span class="ac-now">오늘</span>' : '') +
      '</div>';
    }).join('');
    body.innerHTML =
      '<div class="att-box">' +
        '<div class="att-head">' +
          '<div class="ah-tx"><b>' + ico('calendar') + ' 은하옥 출석 보상</b>' +
            '<p>한국 시간(KST) 기준 <b>하루 1회</b> — 7일마다 보드가 새로 돌고, 7일차엔 <b>+150 은하옥</b>과 <b>' + ico('stamina') + ' 번개 +8</b>이에요!</p></div>' +
          '<div class="ah-streak"><i>연속 출석</i><b>' + fmt(info.streak) + '일</b></div>' +
        '</div>' +
        '<div class="att-board">' + cells + '</div>' +
        '<div class="att-foot">' +
          (info.claimedToday
            ? '<button class="solid-btn" type="button" disabled>' + ico('check') + ' 오늘 출석 완료 · 내일 또 만나요</button>' +
              '<span class="af-next">' + ico('hourglass') + ' 다음 출석까지 <b id="attTimer">' + fmtHms(kstMidnightLeft()) + '</b></span>'
            : '<button class="solid-btn att-claim" id="attClaim" type="button">' + ico('calendar') + ' ' + info.dayIdx + '일차 출석하기 · 은하옥 +' + fmt(info.reward) + ' · ' + ico('stamina') + ' 번개 +' + fmt(info.stamina) + '</button>') +
        '</div>' +
        '<p class="att-note">출석은 <b>KST 자정</b>에 새로 열려요 · 하루를 건너뛰면 연속 출석이 <b>1일차</b>부터 다시 시작됩니다 · 현재 보유 <b><i class="jade" aria-hidden="true"></i> ' + fmt(state.gems || 0) + '</b> · <b>' + ico('stamina') + ' ' + staminaLabel() + '</b>' +
          ' · 일주일 모두 받으면 <b><i class="jade" aria-hidden="true"></i> ' + fmt(totalAll) + '</b> · <b>' + ico('stamina') + ' +' + fmt(totalStam) + '</b> (번개는 최대 300까지 적립)</p>' +
      '</div>';
    var btn = $('#attClaim', body);
    if (btn) btn.addEventListener('click', function () { claimAttendance(); });
  }

  /* ════════════════════════════════════════════════════════════════════
   *  🎖️ 배틀패스(시즌 패스) — 「성운 패스」
   *   · 🎯 미션(일일 = KST 자정 리셋 · 주간 = 월요일 KST 00:00 리셋)
   *     → 미션 수령으로 패스 EXP → 레벨업 (Lv.1 ~ Lv.40, 레벨당 120 EXP)
   *   · 🎁 무료 트랙 + 👑 프리미엄 트랙 (상점 🌟 찬란한 별빛 100개 · 시즌당 1회)
   *   · 👑 관리자: 시즌 이름 · 종료 일시 → /gacha/config/battlePass
   * ==================================================================== */
  var BP_MAX_LEVEL = 40;
  var BP_XP_PER_LEVEL = 120;
  var BP_PREMIUM_PRICE = 100;                 // 🌟 찬란한 별빛 100개 (시즌당 1회)
  var BP_DEFAULT_NAME = '성운 패스 · 시즌 1';
  var bpConfig = { name: BP_DEFAULT_NAME, endsAt: 0, seasonId: 'bp-default' };
  var bpTab = 'missions';
  var bpTick = null;

  /* ── 🎯 미션 — 실제 플레이 액션에 자동 연동 ─────────────────────────── */
  var BP_DAILY = [
    { id: 'att',   ico: ico('calendar'), name: '출석 체크',              goal: 1,  xp: 25 },
    { id: 'pull',  ico: ico('ticket'), name: '뽑기 5회',                goal: 5,  xp: 35 },
    { id: 'play',  ico: ico('gamepad'), name: '미니게임·카드배틀 1회',   goal: 1,  xp: 25 },
    { id: 'grow',  ico: ico('bolt'), name: '카드 강화·레벨업 1회',    goal: 1,  xp: 15 },
    { id: 'dun',   ico: ico('tower'), name: '던전 1회 도전',           goal: 1,  xp: 25 },
    { id: 'adv',   ico: ico('book'), name: '모험 1회 승리',           goal: 1,  xp: 25 },
    { id: 'pull10',ico: ico('ticket'), name: '카드 10회 뽑기',          goal: 10, xp: 30 }
  ];
  var BP_WEEKLY = [
    { id: 'wpull', ico: ico('ticket'), name: '뽑기 30회',              goal: 30, xp: 180 },
    { id: 'wwin',  ico: ico('trophy'), name: '돈 벌기 5회 승리',       goal: 5,  xp: 160 },
    { id: 'wshop', ico: ico('shop'), name: '상점 교환 2회',          goal: 2,  xp: 60 },
    { id: 'wraid', ico: ico('dragon'), name: '주간 보스 5회 처치',       goal: 5,  xp: 260 },
    { id: 'wdun',  ico: ico('jade'), name: '던전 9회 클리어',          goal: 9,  xp: 200 },
    { id: 'wgrow', ico: ico('bolt'), name: '카드 강화·레벨업 5회',     goal: 5,  xp: 80 }
  ];
  function bpFindMission(scope, id) {
    var list = scope === 'weekly' ? BP_WEEKLY : BP_DAILY;
    for (var i = 0; i < list.length; i++) { if (list[i].id === id) return list[i]; }
    return null;
  }

  /* ── 🎁 보상 트랙 — Lv.1 ~ Lv.40 (무료 · 프리미엄) · 10단위는 핵심 보상 ── */
  var BP_POT_NAME = { lvup_s: '하급 물약', lvup_m: '중급 물약', lvup_l: '상급 물약', lvup_x: '특급 물약' };
  function bpPot(key, n) { return { type: 'item', key: key, n: n, ico: ico('potion'), name: BP_POT_NAME[key] }; }
  function bpGems(n)  { return { type: 'gems',      n: n, ico: ico('jade'), name: '은하옥' }; }
  function bpEmbers(n){ return { type: 'embers',    n: n, ico: ico('sparkle'), name: '별빛 잔광' }; }
  function bpStars(n) { return { type: 'starlight', n: n, ico: ico('brightstar'), name: '찬란한 별빛' }; }
  function bpPick(n)  { return { type: 'ticket',    n: n, ico: ico('ticket'), name: '픽업 티켓' }; }
  function bpStd(n)   { return { type: 'stdTicket', n: n, ico: ico('galaxy'), name: '상시 티켓' }; }
  /* SUPP_ICON 상수는 아래(상점 구역)에서 선언되므로, 트랙 생성 시점에는 마크업을 직접 씁니다 */
  function bpSupp(n)  { return { type: 'suppTicket', n: n, ico: '<i class="suppt" aria-hidden="true"></i>', name: '파트너 티켓' }; }
  function bpStamina(n) { return { type: 'stamina', n: n, ico: ico('stamina'), name: '번개 에너지' }; }
  function bpBox(min, n) {
    return { type: 'box', min: min || '', n: n, ico: ico('dice'),
      name: min === 'S' ? '랜덤 S급 카드 상자' : (min === 'A' ? '랜덤 A급 카드 상자' : '랜덤 카드 상자') };
  }
  var BP_TRACK = [
    { free: [bpPot('lvup_s', 1)],  prem: [bpPick(1)] },                 // Lv.1
    { free: [bpGems(30)],          prem: [bpEmbers(300)] },             // Lv.2
    { free: [bpBox('', 1)],        prem: [bpPot('lvup_m', 1)] },        // Lv.3
    { free: [bpPot('lvup_s', 2)],  prem: [bpGems(80)] },               // Lv.4
    { free: [bpStd(1), bpStamina(5)], prem: [bpBox('A', 1), bpStamina(5)] }, // Lv.5
    { free: [bpGems(40)],          prem: [bpEmbers(400)] },             // Lv.6
    { free: [bpPot('lvup_m', 1)],  prem: [bpPot('lvup_l', 1)] },        // Lv.7
    { free: [bpBox('', 1)],        prem: [bpStd(2)] },                  // Lv.8
    { free: [bpGems(50)],          prem: [bpStars(10)] },               // Lv.9
    { free: [bpPick(1), bpStamina(10)], prem: [bpBox('S', 1), bpStamina(10)] }, // Lv.10
    { free: [bpPot('lvup_s', 2)],  prem: [bpGems(100)] },               // Lv.11
    { free: [bpGems(60)],          prem: [bpEmbers(600)] },             // Lv.12
    { free: [bpBox('', 1)],        prem: [bpPot('lvup_l', 1)] },        // Lv.13
    { free: [bpPot('lvup_m', 1)],  prem: [bpPick(1)] },                 // Lv.14
    { free: [bpStd(2), bpStamina(5)], prem: [bpBox('S', 1)] },          // Lv.15
    { free: [bpGems(70)],          prem: [bpStars(15)] },               // Lv.16
    { free: [bpPot('lvup_s', 3)],  prem: [bpEmbers(800)] },             // Lv.17
    { free: [bpBox('', 1)],        prem: [bpPot('lvup_l', 2)] },        // Lv.18
    { free: [bpGems(80)],          prem: [bpGems(150)] },               // Lv.19
    { free: [bpPick(1), bpStamina(10)], prem: [bpPick(2), bpStamina(15)] }, // Lv.20
    { free: [bpPot('lvup_m', 2)],  prem: [bpEmbers(900)] },             // Lv.21
    { free: [bpGems(90)],          prem: [bpBox('A', 1)] },             // Lv.22
    { free: [bpBox('', 1)],        prem: [bpPot('lvup_x', 1)] },        // Lv.23
    { free: [bpPot('lvup_l', 1)],  prem: [bpStars(20)] },               // Lv.24
    { free: [bpGems(100), bpStamina(10)], prem: [bpGems(200)] },        // Lv.25
    { free: [bpStd(2)],            prem: [bpBox('S', 1)] },             // Lv.26
    { free: [bpPot('lvup_l', 1)],  prem: [bpEmbers(1200)] },            // Lv.27
    { free: [bpBox('', 2)],        prem: [bpPot('lvup_x', 1)] },        // Lv.28
    { free: [bpGems(120)],         prem: [bpPick(2)] },                 // Lv.29
    { free: [bpBox('S', 1), bpGems(150), bpStamina(15)], prem: [bpBox('S', 1), bpStars(30), bpStamina(20)] }, // Lv.30
    { free: [bpPot('lvup_m', 2)],  prem: [bpEmbers(1400)] },            // Lv.31
    { free: [bpGems(130)],         prem: [bpBox('A', 1)] },             // Lv.32
    { free: [bpBox('', 1)],        prem: [bpPot('lvup_x', 1)] },        // Lv.33
    { free: [bpPot('lvup_l', 1)],  prem: [bpPick(1)] },                 // Lv.34
    { free: [bpStd(3)],            prem: [bpStars(25)] },               // Lv.35
    { free: [bpGems(150)],         prem: [bpEmbers(1600)] },            // Lv.36
    { free: [bpBox('', 2)],        prem: [bpPot('lvup_x', 2)] },        // Lv.37
    { free: [bpPot('lvup_l', 2)],  prem: [bpGems(250)] },               // Lv.38
    { free: [bpGems(180)],         prem: [bpPick(2)] },                 // Lv.39
    { free: [bpBox('S', 1), bpGems(200)], prem: [bpBox('S', 1), bpStars(40), bpSupp(2), bpGems(800), bpStamina(30)] }  // Lv.40 (파트너 티켓 + 은하옥 800 + 번개 30)
  ];

  /* ── 시즌 키 · 상태(시즌 변경 시 자동 초기화 · 일일/주간 리셋) ─────────── */
  function bpSeasonKey() { return (bpConfig && bpConfig.seasonId) || 'bp-default'; }
  function bpSeasonName() { return (bpConfig && bpConfig.name) || BP_DEFAULT_NAME; }
  function bpEndsAt() { return bpConfig ? Math.max(0, Number(bpConfig.endsAt) || 0) : 0; }
  function bpEnded() { var e = bpEndsAt(); return !!e && Date.now() > e; }
  /** KST 기준 월요일 시작 주 키 (예: '2026-12-14') */
  function kstWeekKey(ts) {
    var d = new Date((ts == null ? Date.now() : ts) + 9 * 3600 * 1000);
    var back = (d.getUTCDay() + 6) % 7;      // 월요일부터 0
    var monday = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - back) - 9 * 3600 * 1000;
    return kstDayKey(monday);
  }
  function bpBlankMissions(keyName, keyValue) {
    var o = { done: {}, claimed: {} };
    o[keyName] = keyValue == null ? '' : keyValue;
    return o;
  }
  function bpFreshDaily() { return bpBlankMissions('day', kstDayKey()); }
  function bpFreshWeekly() { return bpBlankMissions('week', kstWeekKey()); }
  /** state.battlePass 보정 — 시즌이 바뀌면 진행도 초기화, 자정/월요일 리셋 */
  function bpState() {
    if (!state.battlePass || typeof state.battlePass !== 'object' || Array.isArray(state.battlePass)) {
      state.battlePass = { seasonId: '', xp: 0, premium: false, claimedFree: {}, claimedPrem: {},
        daily: bpFreshDaily(), weekly: bpFreshWeekly() };
    }
    var b = state.battlePass;
    var dirty = false;
    if (b.seasonId !== bpSeasonKey()) {          // 🆕 새 시즌 — XP · 레벨 · 수령 · 프리미엄 전부 초기화
      b.seasonId = bpSeasonKey();
      b.xp = 0; b.premium = false;
      b.claimedFree = {}; b.claimedPrem = {};
      b.daily = bpFreshDaily(); b.weekly = bpFreshWeekly();
      dirty = true;
    }
    if (!b.daily || typeof b.daily !== 'object' || Array.isArray(b.daily)) { b.daily = bpFreshDaily(); dirty = true; }
    if (!b.weekly || typeof b.weekly !== 'object' || Array.isArray(b.weekly)) { b.weekly = bpFreshWeekly(); dirty = true; }
    if (b.daily.day !== kstDayKey()) { b.daily = bpFreshDaily(); dirty = true; }
    if (b.weekly.week !== kstWeekKey()) { b.weekly = bpFreshWeekly(); dirty = true; }
    if (!b.claimedFree || typeof b.claimedFree !== 'object') { b.claimedFree = {}; dirty = true; }
    if (!b.claimedPrem || typeof b.claimedPrem !== 'object') { b.claimedPrem = {}; dirty = true; }
    if (!b.daily.done || typeof b.daily.done !== 'object') { b.daily.done = {}; dirty = true; }
    if (!b.daily.claimed || typeof b.daily.claimed !== 'object') { b.daily.claimed = {}; dirty = true; }
    if (!b.weekly.done || typeof b.weekly.done !== 'object') { b.weekly.done = {}; dirty = true; }
    if (!b.weekly.claimed || typeof b.weekly.claimed !== 'object') { b.weekly.claimed = {}; dirty = true; }
    b.xp = Math.max(0, Math.floor(Number(b.xp) || 0));
    if (dirty && auth.user) saveState();
    return b;
  }
  function bpLevel() {
    var xp = Math.max(0, Math.floor(Number(bpState().xp) || 0));
    return Math.min(BP_MAX_LEVEL, Math.floor(xp / BP_XP_PER_LEVEL) + 1);
  }
  function bpLevelXp() { return Math.max(0, bpState().xp - (bpLevel() - 1) * BP_XP_PER_LEVEL); }
  /** 보상 수령 키 — 숫자만 쓰면 Firebase 가 배열로 바꿔버리므로 'L5' 처럼 문자를 붙입니다 */
  function bpCk(n) { return 'L' + Math.max(1, Math.floor(Number(n) || 1)); }
  function bpLeftMs() { var e = bpEndsAt(); return e ? Math.max(0, e - Date.now()) : 0; }
  function bpLeftText() {
    var e = bpEndsAt();
    if (!e) return '상시 진행 중';
    var ms = bpLeftMs();
    if (ms <= 0) return ico('alarm') + ' 시즌 종료';
    var t = Math.floor(ms / 1000);
    var d = Math.floor(t / 86400), h = Math.floor((t % 86400) / 3600), m = Math.floor((t % 3600) / 60);
    return d > 0 ? (d + '일 ' + h + '시간 ' + m + '분 남음') : (h + '시간 ' + m + '분 남음');
  }
  /** 미션 진행도 — 출석은 state.attendance 를 그대로 반영 */
  function bpMissionProg(scope, m) {
    var b = bpState();
    var box = scope === 'weekly' ? b.weekly : b.daily;
    var n = Math.max(0, Math.floor(Number((box.done || {})[m.id]) || 0));
    if (m.id === 'att') {
      var today = state.attendance && state.attendance.last === kstDayKey();
      n = Math.max(n, today ? 1 : 0);
    }
    return Math.min(m.goal, n);
  }
  function bpMissionReady(scope, m) {
    var box = scope === 'weekly' ? bpState().weekly : bpState().daily;
    return !(box.claimed || {})[m.id] && bpMissionProg(scope, m) >= m.goal;
  }
  /** 실제 플레이 → 미션 진행도 적립 (완료만 표시, EXP는 수령 시 지급) */
  function bpBump(id, n) {
    if (!auth.user) return;
    if (bpEnded()) return;                     // ⏰ 시즌이 끝났으면 미션 적립 중단
    var b = bpState();
    var scope = 'daily', m = bpFindMission('daily', id);
    if (!m) { scope = 'weekly'; m = bpFindMission('weekly', id); }
    if (!m) return;
    var box = scope === 'weekly' ? b.weekly : b.daily;
    if ((box.claimed || {})[m.id]) return;     // 이미 받은 미션은 더 쌓지 않음
    var cur = Math.max(0, Math.floor(Number((box.done || {})[m.id]) || 0));
    var next = Math.min(m.goal, cur + Math.max(1, Math.floor(Number(n) || 1)));
    if (next === cur) return;
    box.done[m.id] = next;
    saveState();
    updateBpDot();
    renderHomeBadges();
  }
  /** 수령 가능한 보상 목록 [{ lv, track:'free'|'prem', rewards:[…] }] */
  function bpClaimable() {
    var b = bpState(), lv = bpLevel(), out = [];
    for (var i = 1; i <= lv; i++) {
      var row = BP_TRACK[i - 1];
      if (!row) continue;
      if (!b.claimedFree[bpCk(i)]) out.push({ lv: i, track: 'free', rewards: row.free });
      if (b.premium && !b.claimedPrem[bpCk(i)]) out.push({ lv: i, track: 'prem', rewards: row.prem });
    }
    return out;
  }
  function bpReadyMissionCount() {
    var n = 0;
    BP_DAILY.forEach(function (m) { if (bpMissionReady('daily', m)) n += 1; });
    BP_WEEKLY.forEach(function (m) { if (bpMissionReady('weekly', m)) n += 1; });
    return n;
  }
  function bpBadgeCount() { return bpClaimable().length + bpReadyMissionCount(); }
  function updateBpDot() {
    if (!auth.user) return;
    var n = bpBadgeCount();
    /* 🎁 받을 보상/할 일 수량은 「보상 N」 (골드·에메랄드) — 🆕 신규 기능 배지는 「UPDATE」 로 완전히 구분합니다 */
    $$('.bp-dot').forEach(function (el) {
      el.hidden = !n;
      el.textContent = n > 99 ? '보상 99+' : ('보상 ' + n);
    });
    var card = $('#homeBpass');
    if (card) card.classList.toggle('is-ready', !!(n || bpState().premium));
    var nav = $('#btnHomeBpass');
    if (nav) nav.classList.toggle('is-ready', !!n);
  }

  /* ── 🎁 보상 지급 — 상자 보상은 모아서 한 번에 공개 ──────────────────── */
  var bpBoxQueue = [];
  function bpGrantReward(r, sink) {
    var n = Math.max(1, Math.floor(Number(r.n) || 1));
    if (r.type === 'item') {
      state.items = state.items || {};
      state.items[r.key] = Math.max(0, Math.floor(Number(state.items[r.key]) || 0)) + n;
      return r.name + ' ×' + fmt(n);
    }
    if (r.type === 'gems') { state.gems = (state.gems || 0) + n; return '은하옥 +' + fmt(n); }
    if (r.type === 'stamina') {
      var gotStam = E.staminaGain(state, n, Date.now());   // ⚡ 번개 에너지 — 100 초과 적립 허용(최대 300)
      return ico('stamina') + ' 번개 에너지 +' + fmt(gotStam) + (gotStam < n ? ' (최대 300)' : '');
    }
    if (r.type === 'embers') { state.embers = (state.embers || 0) + n; return ico('sparkle') + ' 별빛 잔광 +' + fmt(n); }
    if (r.type === 'starlight') { state.starlight = (state.starlight || 0) + n; return ico('brightstar') + ' 찬란한 별빛 +' + fmt(n); }
    if (r.type === 'ticket') { state.tickets = (state.tickets || 0) + n; return ico('ticket') + ' 픽업 티켓 ×' + fmt(n); }
    if (r.type === 'stdTicket') { state.stdTickets = (state.stdTickets || 0) + n; return ico('galaxy') + ' 상시 티켓 ×' + fmt(n); }
    if (r.type === 'suppTicket') { state.suppTickets = (state.suppTickets || 0) + n; return SUPP_ICON + ' 파트너 티켓 ×' + fmt(n); }
    if (r.type === 'box') {
      (sink || bpBoxQueue).push({ n: n, min: r.min || '', name: r.name });
      return r.name + ' ×' + fmt(n);
    }
    return '';
  }
  /** 🎲 모아 둔 상자 일괄 공개 — 보유 카드 한도(200장)를 넘는 상자는 은하옥으로 대체 */
  function bpOpenBoxes(queue) {
    if (!queue || !queue.length) return;
    var got = [], gemFallback = 0;
    queue.forEach(function (q) {
      for (var i = 0; i < q.n; i++) {
        if (ownedTotal() + got.length + 1 > CARD_CAP && !isOwner()) { gemFallback += 200; continue; }
        var g = rollBoxGrade(q.min);
        var pool = (E.BY_GRADE[g] || []).filter(function (c) { return !c.deleted; });
        if (!pool.length) pool = E.POOL.filter(function (c) { return !c.deleted; });
        var card = pool[Math.floor(Math.random() * pool.length)];
        if (!card) { gemFallback += 200; continue; }
        state.owned[card.id] = (state.owned[card.id] || 0) + 1;
        got.push({ card: card, isNew: state.owned[card.id] === 1, box: q.name });
      }
    });
    if (gemFallback) state.gems = (state.gems || 0) + gemFallback;
    saveState({ immediate: true });
    renderStatus();
    if (!got.length) {
      if (gemFallback) toast('📦 보유 카드가 가득 차서 상자 대신 은하옥 +' + fmt(gemFallback) + '을(를) 받았어요.', 'gold');
      return;
    }
    var best = got.reduce(function (a, b) { return rank(b.card.grade) > rank(a.card.grade) ? b : a; }, got[0]);
    logActivity('battlepass', '🎖️ 배틀패스 상자 — ' + best.card.grade + ' ' + best.card.name + (got.length > 1 ? ' 외 ' + (got.length - 1) + '장' : ''),
      { cards: got.map(function (x) { return { n: x.card.name, g: x.card.grade, nw: x.isNew }; }) });
    if (window.Sound && window.Sound.ui) window.Sound.ui(best.card.grade === 'SSS+' ? 'gold' : 'tap');
    openModal('bpbox', ico('pass') + ' 배틀패스 상자 결과', function (body) {
      body.innerHTML = '<div class="box-result">' +
        '<p class="br-head">' + ico('pass') + ' 패스 상자에서 <b>' + fmt(got.length) + '장</b>이 나왔어요!</p>' +
        '<div class="br-grid">' + got.map(function (x) {
          return '<div class="br-item ' + gradeClass(x.card.grade) + '" style="--g:' + META[x.card.grade].color + '">' +
            thumbHtml(x.card) + '<b>' + esc(x.card.name) + '</b><i>' + esc(x.card.grade) + (x.isNew ? ' · NEW' : '') + '</i></div>';
        }).join('') + '</div>' +
        (gemFallback ? '<p class="bp-note">' + ico('box') + ' 보유 카드 한도 초과분은 은하옥 +' + fmt(gemFallback) + '으로 대체됐어요.</p>' : '') +
        '<button class="solid-btn" type="button" data-close="1">' + ico('check') + ' 확인</button></div>';
    });
  }

  /* ── 🎯 미션 수령 → 패스 EXP ────────────────────────────────────────── */
  function bpClaimMission(scope, id) {
    if (!auth.user) return false;
    if (bpEnded()) { toast('⏰ 시즌이 종료되어 미션을 받을 수 없어요. 관리자가 새 시즌을 열면 다시 시작됩니다.', 'warn'); return false; }
    var m = bpFindMission(scope, id);
    if (!m) return false;
    var b = bpState();
    var box = scope === 'weekly' ? b.weekly : b.daily;
    if ((box.claimed || {})[m.id]) { toast('이미 받은 미션이에요.', 'warn'); return false; }
    if (bpMissionProg(scope, m) < m.goal) { toast('아직 미션을 완료하지 않았어요. (' + bpMissionProg(scope, m) + '/' + m.goal + ')', 'warn'); return false; }
    box.claimed[m.id] = true;
    box.done[m.id] = m.goal;
    var before = bpLevel();
    b.xp = Math.max(0, Math.floor(Number(b.xp) || 0)) + m.xp;
    var after = bpLevel();
    saveState({ immediate: true });
    renderStatus();
    logActivity('battlepass', '🎖️ 배틀패스 ' + (scope === 'weekly' ? '주간' : '일일') + ' 미션 수령 — ' + m.name + ' · XP +' + m.xp + ' (Lv.' + after + (after > before ? ' ⬆️' : '') + ')',
      { mission: m.name, scope: scope, xp: m.xp, level: after });
    if (window.Sound && window.Sound.ui) window.Sound.ui(after > before ? 'gold' : 'tap');
    toast('🎖️ 미션 완료! 패스 EXP +' + m.xp + (after > before ? (' · 🎉 Lv.' + after + ' 달성!') : ''), 'gold');
    refreshModal();
    updateBpDot();
    renderHomeBadges();
    return true;
  }

  /* ── 🎁 레벨 보상 수령 ──────────────────────────────────────────────── */
  function bpClaim(lv, track) {
    if (!auth.user) return false;
    var b = bpState();
    var n = Math.floor(Number(lv) || 0);
    var row = BP_TRACK[n - 1];
    if (!row) return false;
    if (n > bpLevel()) { toast('아직 도달하지 않은 레벨이에요. (현재 Lv.' + bpLevel() + ')', 'warn'); return false; }
    var isPrem = track === 'prem';
    if (isPrem && !b.premium) { toast('👑 프리미엄 해금이 필요해요 — 상점의 🌟 찬란한 별빛 탭에서 해금할 수 있어요.', 'warn'); return false; }
    var map = isPrem ? b.claimedPrem : b.claimedFree;
    if (map[bpCk(n)]) { toast('이미 받은 보상이에요.', 'warn'); return false; }
    var rewards = isPrem ? row.prem : row.free;
    var labels = [];
    var boxes = [];
    rewards.forEach(function (r) { var s = bpGrantReward(r, boxes); if (s) labels.push(s); });
    map[bpCk(n)] = true;
    saveState({ immediate: true });
    renderStatus();
    logActivity('battlepass', '🎖️ 배틀패스 Lv.' + n + ' ' + (isPrem ? '👑 프리미엄' : '무료') + ' 보상 수령 — ' + labels.join(' · '),
      { level: n, track: isPrem ? 'prem' : 'free', rewards: labels });
    if (window.Sound && window.Sound.ui) window.Sound.ui('gold');
    toast('🎁 Lv.' + n + ' ' + (isPrem ? '👑 프리미엄' : '무료') + ' 보상 — ' + labels.join(' · '), 'gold');
    updateBpDot();
    renderHomeBadges();
    if (boxes.length) bpOpenBoxes(boxes);
    else refreshModal();
    return true;
  }
  /** ✨ 수령 가능한 보상 모두 받기 */
  function bpClaimAll() {
    if (!auth.user) return false;
    var list = bpClaimable();
    if (!list.length) { toast('지금 받을 수 있는 보상이 없어요.', 'warn'); return false; }
    var b = bpState();
    var labels = [], boxes = [], lvFrom = 99, lvTo = 0, gained = 0, premCount = 0;
    list.forEach(function (it) {
      var map = it.track === 'prem' ? b.claimedPrem : b.claimedFree;
      if (map[bpCk(it.lv)]) return;
      it.rewards.forEach(function (r) {
        var s = bpGrantReward(r, boxes);
        if (s) { labels.push(s); gained += 1; }
      });
      map[bpCk(it.lv)] = true;
      if (it.lv < lvFrom) lvFrom = it.lv;
      if (it.lv > lvTo) lvTo = it.lv;
      if (it.track === 'prem') premCount += 1;
    });
    saveState({ immediate: true });
    renderStatus();
    logActivity('battlepass', '🎖️ 배틀패스 보상 모두 받기 — Lv.' + lvFrom + '~' + lvTo + ' · ' + labels.length + '종' + (premCount ? ' (프리미엄 ' + premCount + '개 포함)' : ''),
      { from: lvFrom, to: lvTo, count: labels.length });
    if (window.Sound && window.Sound.ui) window.Sound.ui('gold');
    toast('✨ 수령 가능한 보상 ' + labels.length + '종을 모두 받았어요!' + (boxes.length ? ' (🎲 카드 상자 ' + boxes.reduce(function (a, q) { return a + q.n; }, 0) + '개 공개)' : ''), 'gold');
    updateBpDot();
    renderHomeBadges();
    if (boxes.length) bpOpenBoxes(boxes);
    else refreshModal();
    return true;
  }

  /* ── 👑 프리미엄 해금 (상점 🌟 찬란한 별빛 100개 · 시즌당 1회) ─────────── */
  function bpPremiumOwned() {
    var b = bpState();
    return !!(b.premium && b.seasonId === bpSeasonKey());
  }
  async function bpBuyPremium(noConfirm) {
    if (!auth.user) return false;
    if (bpPremiumOwned()) { toast('👑 이번 시즌 프리미엄은 이미 해금했어요. (해금 완료 · 시즌당 1회)', 'warn'); return false; }
    if (bpEnded()) { toast('⏰ 종료된 시즌에는 프리미엄을 해금할 수 없어요. 새 시즌을 기다려 주세요.', 'warn'); return false; }
    if ((state.starlight || 0) < BP_PREMIUM_PRICE) {
      toast('🌟 찬란한 별빛이 부족해요. (필요 ' + fmt(BP_PREMIUM_PRICE) + ' · 보유 ' + fmt(state.starlight || 0) + ') — S급 이상 뽑기로 모을 수 있어요!', 'warn');
      return false;
    }
    if (!noConfirm && !(await appConfirm({
      title: '배틀패스 프리미엄 해금', icon: ico('crown'), tone: 'gold',
      message: '· 가격: 찬란한 별빛 ' + fmt(BP_PREMIUM_PRICE) + '개\n· 효과: Lv.1~' + BP_MAX_LEVEL + ' 프리미엄 보상 트랙 잠금 해제 (+ 이미 도달한 레벨 보상 즉시 수령 가능)\n· 시즌당 1회\n\n보유 ' + fmt(state.starlight || 0) + ' → ' + fmt((state.starlight || 0) - BP_PREMIUM_PRICE) + '\n지금 해금할까요?',
      confirmLabel: '해금하기', cancelLabel: '취소'
    }))) return false;
    var b = bpState();
    state.starlight = Math.max(0, (state.starlight || 0) - BP_PREMIUM_PRICE);
    b.premium = true;
    b.seasonId = bpSeasonKey();
    saveState({ immediate: true });
    renderStatus();
    logActivity('battlepass', '👑 배틀패스 프리미엄 해금 — 🌟 찬란한 별빛 -' + fmt(BP_PREMIUM_PRICE) + ' (시즌 ' + bpSeasonName() + ')',
      { premium: true, starlight: -BP_PREMIUM_PRICE, season: bpSeasonName() });
    if (window.Sound && window.Sound.ui) window.Sound.ui('gold');
    toast('👑 배틀패스 프리미엄 해금 완료! Lv.' + bpLevel() + '까지 프리미엄 보상을 바로 받을 수 있어요.', 'gold');
    updateBpDot();
    renderHomeBadges();
    if (currentModal && currentModal.id === 'shop') refreshModal();
    else if (currentModal && currentModal.id === 'battlepass') refreshModal();
    return true;
  }

  /* ── 🎖️ 배틀패스 모달 ──────────────────────────────────────────────── */
  function openBattlePass() {
    if (!auth.user) { showGate(); return; }
    bpState();
    openModal('battlepass', ico('pass') + ' 배틀패스 — ' + bpSeasonName(), renderBattlePass);
  }
  function bpRewardChip(r) {
    var n = Math.max(1, Math.floor(Number(r.n) || 1));
    var label = r.name + (r.type === 'gems' || r.type === 'embers' || r.type === 'starlight' || r.type === 'stamina' ? ' +' + fmt(n) : ' ×' + fmt(n));
    return '<span class="bp-rw">' + r.ico + ' ' + esc(label) + '</span>';
  }
  function bpMissionHtml(scope, m) {
    var prog = bpMissionProg(scope, m);
    var done = prog >= m.goal;
    var box = scope === 'weekly' ? bpState().weekly : bpState().daily;
    var claimed = !!(box.claimed || {})[m.id];
    var pct = Math.round(prog / m.goal * 100);
    return '<div class="bp-ms' + (claimed ? ' is-claimed' : (done ? ' is-done' : '')) + '">' +
      '<span class="bp-ms-ic" aria-hidden="true">' + m.ico + '</span>' +
      '<span class="bp-ms-tx">' +
        '<span class="bp-ms-title"><b>' + esc(m.name) + '</b><em class="bp-ms-xp">+' + m.xp + ' XP</em></span>' +
        '<span class="bp-ms-bar"><i style="width:' + pct + '%"></i></span>' +
        '<small class="bp-ms-sub">' + (claimed ? ico('check') + ' 수령 완료' : ('<b>' + prog + '</b> / ' + m.goal + ' 진행')) + '</small>' +
      '</span>' +
      (claimed
        ? '<span class="bp-ms-state got">' + ico('check') + '<i>완료</i></span>'
        : (done
          ? '<button class="bp-act-btn is-ready" type="button" data-bpms="' + scope + ':' + m.id + '">받기</button>'
          : '<span class="bp-ms-state">' + ico('lock') + '<i>진행 중</i></span>')) +
    '</div>';
  }
  function renderBattlePass(body) {
    if (!auth.user) return;
    var b = bpState();
    var lv = bpLevel(), curXp = bpLevelXp(), ended = bpEnded(), prem = bpPremiumOwned();
    var claimables = bpClaimable(), readyMissions = bpReadyMissionCount();
    var maxed = lv >= BP_MAX_LEVEL;
    var tabs = [['missions', ico('target') + ' 미션'], ['track', ico('gift') + ' 보상 트랙']].map(function (t) {
      return '<button class="bp-tab' + (bpTab === t[0] ? ' is-on' : '') + '" type="button" data-bptab="' + t[0] + '" role="tab" aria-selected="' + (bpTab === t[0] ? 'true' : 'false') + '">' + t[1] + '</button>';
    }).join('');

    var head =
      '<div class="bp-hero' + (prem ? ' is-prem' : '') + '">' +
        '<div class="bp-hero-top">' +
          '<span class="bp-season"><i>' + ico('pass') + ' 배틀패스 시즌</i><b>' + esc(bpSeasonName()) + '</b></span>' +
          '<span class="bp-end' + (ended ? ' is-over' : '') + '" id="bpEndsTx">' + (ended ? ico('alarm') + ' 시즌 종료' : ico('hourglass') + ' ' + bpLeftText()) + '</span>' +
        '</div>' +
        '<div class="bp-lv-row">' +
          '<div class="bp-lv"><i>Lv</i><b>' + lv + '</b><small>/ ' + BP_MAX_LEVEL + '</small></div>' +
          '<div class="bp-xp">' +
            '<div class="bp-xp-top"><b>' + (maxed ? 'MAX 레벨 달성 ' + ico('party') : 'XP ' + fmt(curXp) + ' / ' + fmt(BP_XP_PER_LEVEL)) + '</b>' +
              '<span>' + (maxed ? '모든 보상 해금' : '다음 레벨까지 ' + fmt(BP_XP_PER_LEVEL - curXp) + ' XP') + '</span></div>' +
            '<div class="bp-xp-bar"><i style="width:' + (maxed ? 100 : Math.round(curXp / BP_XP_PER_LEVEL * 100)) + '%"></i></div>' +
          '</div>' +
          '<div class="bp-hero-side">' +
            '<span class="bp-stat-pill">받을 보상 <b>' + fmt(claimables.length) + '</b></span>' +
            (prem
              ? '<span class="bp-prem-chip on">' + ico('crown') + ' 성운 프리미엄</span>'
              : '<button class="bp-prem-chip" id="bpUnlock" type="button">' + ico('crown') + ' 성운 프리미엄 해금 · ' + ico('brightstar') + ' ' + fmt(BP_PREMIUM_PRICE) + '</button>') +
          '</div>' +
        '</div>' +
        '<div class="bp-hero-btns">' +
          '<button class="bp-act-btn lg is-ready" id="bpClaimAll" type="button"' + (claimables.length ? '' : ' disabled') + '>' + ico('sparkle') + ' 받을 보상 모두 받기' + (claimables.length ? ' · ' + claimables.length + '개' : '') + '</button>' +
          '<button class="bp-act-btn lg" id="bpClaimMissions" type="button"' + (readyMissions ? '' : ' disabled') + '>' + ico('target') + ' 완료 미션 모두 받기' + (readyMissions ? ' · ' + readyMissions + '개' : '') + '</button>' +
        '</div>' +
        '<p class="bp-hero-note">미션을 완료하고 <b>받기</b>를 누르면 <b>패스 XP</b>가 쌓여 레벨이 올라요 · 레벨당 <b>' + fmt(BP_XP_PER_LEVEL) + ' XP</b> · 무료 트랙은 누구나, <b>' + ico('crown') + ' 성운 프리미엄</b>은 상점 <b>' + ico('brightstar') + ' 찬란한 별빛 ' + fmt(BP_PREMIUM_PRICE) + '개</b>(시즌당 1회)' +
          (ended ? ' · <b class="bp-warn">' + ico('alarm') + ' 종료된 시즌 — 도달한 보상만 받을 수 있어요</b>' : '') + '</p>' +
      '</div>';

    var missionsHtml =
      '<div class="bp-mission-box">' +
        '<div class="bp-ms-head"><b>' + ico('target') + ' 일일 미션</b><span>매일 <b>KST 00:00</b> 리셋 · <i>' + fmtHms(kstMidnightLeft()) + '</i> 후</span></div>' +
        BP_DAILY.map(function (m) { return bpMissionHtml('daily', m); }).join('') +
        '<div class="bp-ms-head"><b>' + ico('calendar') + ' 주간 미션</b><span>매주 <b>월요일 KST 00:00</b> 리셋</span></div>' +
        BP_WEEKLY.map(function (m) { return bpMissionHtml('weekly', m); }).join('') +
        '<p class="bp-note">' + ico('bulb') + ' 뽑기 · 카드 배틀 · 미니게임 · 강화/레벨업 · 상점 교환은 실제 플레이와 자동으로 연동돼요. 완료한 미션은 <b>받기</b>를 눌러야 XP가 들어갑니다.</p>' +
      '</div>';

    var rows = '';
    for (var i = 1; i <= BP_MAX_LEVEL; i++) {
      var row = BP_TRACK[i - 1];
      var reached = i <= lv;
      var freeGot = !!b.claimedFree[bpCk(i)];
      var premGot = !!b.claimedPrem[bpCk(i)];
      var freeReady = reached && !freeGot;
      var premReady = reached && prem && !premGot;
      var isMilestone = (i % 10 === 0);
      var cls = 'bp-row' + (reached ? ' is-reached' : '') + (i === lv ? ' is-now' : '') + (i === BP_MAX_LEVEL ? ' is-final' : '')
        + (isMilestone ? ' is-milestone' : '');
      rows +=
        '<div class="' + cls + '">' +
          '<div class="bp-row-lv"><i>Lv</i><b>' + i + '</b>' + (i === BP_MAX_LEVEL ? '<em>MAX</em>' : (isMilestone ? '<em class="bp-ms-star">★</em>' : '')) + '</div>' +
          (isMilestone ? '<span class="bp-ms-badge">' + ico('brightstar') + ' 핵심 보상</span>' : '') +
          '<div class="bp-row-lines">' +
            '<div class="bp-line free' + (freeGot ? ' is-got' : (freeReady ? ' is-ready' : ' is-locked')) + '">' +
              '<span class="bp-line-name">무료</span>' +
              '<span class="bp-line-rw">' + row.free.map(bpRewardChip).join('') + '</span>' +
              (freeGot ? '<span class="bp-line-act got">' + ico('check') + '<i>수령 완료</i></span>'
                : freeReady ? '<span class="bp-line-act"><button class="bp-act-btn is-ready" type="button" data-bpclaim="' + i + ':free">받기</button></span>'
                : '<span class="bp-line-act lock">' + ico('lock') + '<i>Lv.' + i + '</i></span>') +
            '</div>' +
            '<div class="bp-line prem' + (premGot ? ' is-got' : (premReady ? ' is-ready' : ' is-locked')) + (prem ? ' is-open' : '') + '">' +
              '<span class="bp-line-name">' + ico('crown') + ' 성운 프리미엄</span>' +
              '<span class="bp-line-rw">' + row.prem.map(bpRewardChip).join('') + '</span>' +
              (premGot ? '<span class="bp-line-act got">' + ico('check') + '<i>수령 완료</i></span>'
                : premReady ? '<span class="bp-line-act"><button class="bp-act-btn is-ready gold" type="button" data-bpclaim="' + i + ':prem">받기</button></span>'
                : '<span class="bp-line-act lock">' + (prem ? ico('lock') : ico('crown')) + '<i>' + (prem ? 'Lv.' + i : '미해금') + '</i></span>') +
            '</div>' +
          '</div>' +
        '</div>';
    }
    var trackHtml =
      '<div class="bp-track-box">' +
        '<div class="bp-ms-head"><b>' + ico('gift') + ' 보상 트랙</b><span>현재 <b>Lv.' + lv + '</b> / ' + BP_MAX_LEVEL + ' · ' + (prem ? ico('crown') + ' 성운 프리미엄 해금 완료' : '무료 트랙 수령 중') + '</span></div>' +
        '<div class="bp-track-legend">' +
          '<span class="lg-free">무료 — 누구나</span>' +
          '<span class="lg-prem">' + ico('crown') + ' 성운 프리미엄 — 상점 ' + ico('brightstar') + ' ' + fmt(BP_PREMIUM_PRICE) + '개</span>' +
          '<span class="lg-ready">' + ico('sparkle') + ' 받기 가능</span>' +
          '<span class="lg-got">' + ico('check') + ' 수령 완료</span>' +
          '<span class="lg-lock">' + ico('lock') + ' 미도달 · 미해금</span>' +
        '</div>' +
        '<div class="bp-rows">' + rows + '</div>' +
        '<p class="bp-note">Lv.' + BP_MAX_LEVEL + '까지 총 <b>' + fmt(BP_MAX_LEVEL * BP_XP_PER_LEVEL) + ' XP</b> · 일일 미션 최대 <b>' + fmt(BP_DAILY.reduce(function (a, m) { return a + (m.xp || 0); }, 0)) + ' XP</b> + 주간 미션 <b>' + fmt(BP_WEEKLY.reduce(function (a, m) { return a + (m.xp || 0); }, 0)) + ' XP</b></p>' +
      '</div>';

    body.innerHTML =
      '<div class="bp-box">' + head +
        '<div class="bp-tabs" role="tablist" aria-label="배틀패스">' + tabs + '</div>' +
        (bpTab === 'missions' ? missionsHtml : trackHtml) +
      '</div>';

    $$('[data-bptab]', body).forEach(function (el) {
      el.addEventListener('click', function () {
        if (bpTab === el.dataset.bptab) return;
        bpTab = el.dataset.bptab;
        refreshModal();
        var mb = $('#modalBody'); if (mb) mb.scrollTop = 0;
      });
    });
    $$('[data-bpms]', body).forEach(function (el) {
      el.addEventListener('click', function () {
        var parts = String(el.dataset.bpms).split(':');
        bpClaimMission(parts[0], parts[1]);
      });
    });
    $$('[data-bpclaim]', body).forEach(function (el) {
      el.addEventListener('click', function () {
        var parts = String(el.dataset.bpclaim).split(':');
        bpClaim(Number(parts[0]), parts[1]);
      });
    });
    var all = $('#bpClaimAll', body); if (all) all.addEventListener('click', function () { bpClaimAll(); });
    var msAll = $('#bpClaimMissions', body); if (msAll) msAll.addEventListener('click', function () { bpClaimAllMissions(); });
    var unlock = $('#bpUnlock', body);
    if (unlock) unlock.addEventListener('click', async function () {
      if (!(await bpBuyPremium())) {
        if ((state.starlight || 0) < BP_PREMIUM_PRICE) { openShop('star'); }
      }
    });
    if (bpTick) { clearInterval(bpTick); bpTick = null; }
    bpTick = setInterval(function () {
      var el = $('#bpEndsTx');
      if (!el) { clearInterval(bpTick); bpTick = null; return; }
      niText(el, bpEnded() ? '⏰ 시즌 종료' : '⏳ ' + bpLeftText());
    }, 1000);
  }

  /** 🎯 완료한 미션 모두 받기 */
  function bpClaimAllMissions() {
    if (!auth.user) return 0;
    var got = 0, xpGain = 0;
    function take(scope, list) {
      list.forEach(function (m) {
        if (!bpMissionReady(scope, m)) return;
        var box = scope === 'weekly' ? bpState().weekly : bpState().daily;
        box.claimed[m.id] = true;
        box.done[m.id] = m.goal;
        state.battlePass.xp = Math.max(0, Math.floor(Number(state.battlePass.xp) || 0)) + m.xp;
        xpGain += m.xp;
        got += 1;
      });
    }
    take('daily', BP_DAILY);
    take('weekly', BP_WEEKLY);
    if (!got) { toast('받을 수 있는 완료 미션이 없어요.', 'warn'); return 0; }
    saveState({ immediate: true });
    renderStatus();
    logActivity('battlepass', '🎖️ 배틀패스 완료 미션 ' + got + '개 수령 · XP +' + xpGain + ' → Lv.' + bpLevel(),
      { missions: got, xp: xpGain, level: bpLevel() });
    if (window.Sound && window.Sound.ui) window.Sound.ui('gold');
    toast('🎯 완료 미션 ' + got + '개 수령! XP +' + xpGain + ' → Lv.' + bpLevel(), 'gold');
    updateBpDot();
    renderHomeBadges();
    refreshModal();
    return got;
  }

  /** 🎖️ 관리자 — 시즌 이름 · 종료 일시 (/gacha/config/battlePass) */
  function applyBattlePassConfig(raw) {
    var c = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : null;
    bpConfig = {
      name: (c && typeof c.name === 'string' && c.name.trim()) ? c.name.trim().slice(0, 40) : BP_DEFAULT_NAME,
      endsAt: c ? Math.max(0, Number(c.endsAt) || 0) : 0,
      seasonId: (c && typeof c.seasonId === 'string' && c.seasonId) ? c.seasonId.slice(0, 40) : 'bp-default'
    };
    bpState();
    updateBpDot();
    if (currentModal && currentModal.id === 'battlepass') refreshModal();
  }
  function renderBpAdminTab(box) {
    var ends = bpEndsAt();
    box.innerHTML =
      '<div class="codes-note">' + ico('pass') + ' <b>배틀패스 시즌</b>의 <b>이름</b>과 <b>종료 일시</b>를 설정합니다. 저장하면 Firebase <code>/gacha/config/battlePass</code>에 기록되어 <b>모든 유저</b>의 패스 헤더 · 남은 시간이 즉시 바뀝니다. 비워 두면 종료 없이 <b>상시 진행</b>. <span class="ce-owner">' + ico('crown') + ' Singmingee 전용</span></div>' +
      '<div class="sch-grid">' +
        '<label class="ce-f">시즌 이름<input type="text" id="bpName" maxlength="40" value="' + esc(bpSeasonName()) + '" placeholder="' + esc(BP_DEFAULT_NAME) + '"></label>' +
        '<label class="ce-f">시즌 종료 일시<input type="datetime-local" id="bpEnd" value="' + toLocalInput(ends) + '"></label>' +
      '</div>' +
      '<p class="sch-now">현재 · <b>' + esc(bpSeasonName()) + '</b> · ' + (ends ? ico('hourglass') + ' ' + esc(new Date(ends).toLocaleString('ko-KR')) + ' 종료' : '상시 진행 중') + ' · 시즌 ID <code>' + esc(bpSeasonKey()) + '</code> · Lv.' + BP_MAX_LEVEL + ' · 레벨당 ' + fmt(BP_XP_PER_LEVEL) + ' EXP</p>' +
      '<div class="p-actions">' +
        '<button class="solid-btn sm" id="bpSave" type="button">' + ico('pass') + ' 시즌 저장</button>' +
        '<button class="ghost-btn sm" id="bpRotate" type="button">' + ico('new') + ' 새 시즌 시작 (전원 진행도 초기화)</button>' +
        '<button class="ghost-btn sm" id="bpReset" type="button">기본값으로</button>' +
      '</div>' +
      '<p class="codes-note" style="margin-top:14px">' + ico('bulb') + ' <b>새 시즌 시작</b>은 시즌 ID를 새로 발급해 <b>모든 유저의 XP · 레벨 · 수령 기록 · 프리미엄 해금</b>을 초기화합니다(유저가 패스를 열 때 자동 적용). 종료 일시가 지나면 미션 적립·프리미엄 해금은 멈추고 <b>이미 도달한 보상 수령만</b> 가능해요.</p>' +
      '<p class="social-msg" id="bpMsg"></p>';
    var msg = $('#bpMsg', box);
    var save = $('#bpSave', box);
    if (save) save.addEventListener('click', function () {
      var nameEl = $('#bpName', box), endEl = $('#bpEnd', box);
      var name = (nameEl ? nameEl.value : '').trim().slice(0, 40) || BP_DEFAULT_NAME;
      var raw = endEl ? endEl.value : '';
      var ts = raw ? parseLocalDateTime(raw) : 0;
      if (!isFinite(ts) || ts < 0) ts = 0;
      save.disabled = true;
      var payload = { name: name, endsAt: ts, seasonId: bpSeasonKey(), setAt: Date.now() };
      FB.put('/config/battlePass', payload)
        .then(function () { return FB.get('/config/battlePass'); })     // 💾 저장 확인 — 서버에 실제로 남았는지 되읽기
        .then(function (saved) {
          save.disabled = false;
          var okEnds = saved ? Math.max(0, Number(saved.endsAt) || 0) : 0;
          if (!saved || okEnds !== ts) {
            if (msg) niText(msg, '⚠️ 서버에 종료 일시가 저장되지 않았어요. 잠시 후 다시 저장해 주세요.');
            applyBattlePassConfig(saved || payload);
            return;
          }
          applyBattlePassConfig(saved);
          toast('🎖️ 배틀패스 시즌을 저장했어요 — ' + name + (okEnds ? ' · ' + new Date(okEnds).toLocaleString('ko-KR') + ' 종료' : ' · 상시'), 'gold');
          updateBpDot();
          refreshAdminKeepScroll();
        }, function () {
          save.disabled = false;
          if (msg) msg.textContent = '저장하지 못했어요. 서버 연결을 확인해 주세요.';
        });
    });
    var rotate = $('#bpRotate', box);
    if (rotate) rotate.addEventListener('click', async function () {
      if (!(await appConfirm({ title: '새 시즌 시작', tone: 'danger', icon: ico('refresh'), message: '새 시즌을 시작할까요?\n\n· 시즌 ID가 새로 발급됩니다\n· 모든 유저의 배틀패스 XP · 레벨 · 수령 기록 · 프리미엄 해금이 초기화됩니다\n\n(카드 · 재화 · 다른 진행도는 그대로예요)', confirmLabel: '새 시즌 시작', cancelLabel: '취소' }))) return;
      var nameEl = $('#bpName', box), endEl = $('#bpEnd', box);
      var name = (nameEl ? nameEl.value : '').trim().slice(0, 40) || BP_DEFAULT_NAME;
      var raw = endEl ? endEl.value : '';
      var ts = raw ? parseLocalDateTime(raw) : 0;
      if (!isFinite(ts) || ts < 0) ts = 0;
      var newId = 'bp' + Date.now().toString(36);
      rotate.disabled = true;
      FB.put('/config/battlePass', { name: name, endsAt: ts, seasonId: newId, setAt: Date.now() }).then(function () {
        bpConfig = { name: name, endsAt: ts, seasonId: newId };
        bpState();
        rotate.disabled = false;
        toast('🆕 새 배틀패스 시즌 시작 — ' + name + ' · 모든 유저 진행도가 초기화됩니다.', 'gold');
        updateBpDot();
        refreshAdminKeepScroll();
      }, function () { rotate.disabled = false; if (msg) msg.textContent = '새 시즌을 시작하지 못했어요. 서버 연결을 확인해 주세요.'; });
    });
    var reset = $('#bpReset', box);
    if (reset) reset.addEventListener('click', function () {
      FB.del('/config/battlePass').then(function () {
        applyBattlePassConfig(null);
        toast('🎖️ 배틀패스 시즌을 기본값으로 되돌렸어요.', 'gold');
        refreshAdminKeepScroll();
      }, function () { if (msg) msg.textContent = '초기화하지 못했어요. 서버 연결을 확인해 주세요.'; });
    });
  }

  /* ✨ 별빛 잔광 상점 아이템 — limit: 15일 주기 구매 한도 (없으면 무제한) */
  var EMBER_ITEMS = [
    { key: 'lvup_s', kind: 'potion', ico: ico('potion'), name: '하급 레벨업 물약', sub: '카드 경험치 +100', price: 80, tint: '#7bd88f' },
    { key: 'lvup_m', kind: 'potion', ico: ico('potion'), name: '중급 레벨업 물약', sub: '카드 경험치 +400', price: 260, tint: '#66c2ff' },
    { key: 'lvup_l', kind: 'potion', ico: ico('potion'), name: '상급 레벨업 물약', sub: '카드 경험치 +1,400', price: 760, tint: '#ff9ee0' },
    { key: 'lvup_x', kind: 'potion', ico: ico('bolt'), name: '특급 경험치 물약', sub: '카드 경험치 +4,800', price: 2400, limit: 2, tint: '#ffd166' },
    { key: 'box_card', kind: 'box', ico: ico('dice'), name: '랜덤 카드 상자', sub: 'A급 이상 45% · SSS+ 0.5%', price: 180, tint: '#ffd166' },
    { key: 'box_a', kind: 'box', minGrade: 'A', ico: ico('dice'), name: '랜덤 A급 카드 상자', sub: 'A급 확정 · S급 이상 21%', price: 520, limit: 2, tint: '#8ec7ff' },
    { key: 'box_s', kind: 'box', minGrade: 'S', ico: ico('dice'), name: '랜덤 S급 카드 상자', sub: 'S급 확정 · SS급 이상 9%', price: 1500, limit: 1, tint: '#c79bff' },
    { key: 'gem_pouch', kind: 'gems', ico: ico('jade'), name: '은하옥 주머니', sub: '은하옥 +500 (소량)', price: 900, limit: 3, tint: '#5ce1b9' },
    { key: 'stamina_5', kind: 'stamina', n: 5, ico: ico('stamina'), name: '번개 에너지 +5', sub: '카드 배틀 1~2회분 · 하루 2회 한도', price: 260, dailyLimit: 2, tint: '#ffd84d' }
  ];
  /* 오늘의 특가 후보 — 같은 날 모두에게 같은 아이템 · 같은 할인율 (KST 날짜 시드)
   *  · 💫 찬란한 별빛은 판매하지 않습니다 (S급 이상 뽑기로만 획득) */
  var DEAL_POOL = ['pickup', 'standard', 'supp_ticket', 'spec_ticket', 'lvup_s', 'lvup_m', 'lvup_l', 'lvup_x', 'box_card', 'box_a', 'box_s', 'gem_pouch'];
  /** 티켓 종류 한글 이름 */
  function ticketKindName(k) { return k === 'supp_ticket' || k === 'supporter' ? '파트너' : (k === 'spec_ticket' ? '스페셜' : (k === 'standard' ? '상시' : '픽업')); }
  var DEAL_LIMIT = 2;   // 특가 아이템 1종당 하루 구매 한도

  /** 상점 아이템(티켓 포함) 정의 조회 */
  function emberItemDef(key) {
    if (key === 'pickup') return { key: 'pickup', kind: 'ticket', ico: PICK_ICON, name: '픽업 티켓', sub: ico('pickup') + ' 픽업 배너 1회 뽑기', price: SHOP_PRICE.pickup };
    if (key === 'standard') return { key: 'standard', kind: 'ticket', ico: STD_ICON, name: '상시 티켓', sub: ico('galaxy') + ' 상시 배너 1회 뽑기', price: SHOP_PRICE.standard };
    if (key === 'supp_ticket' || key === 'supporter') return { key: 'supp_ticket', kind: 'ticket', ico: SUPP_ICON, name: '파트너 티켓', sub: ico('warp') + ' 파트너 배너 1회 뽑기', price: SHOP_PRICE.supporter };
    if (key === 'spec_ticket' || key === 'special') return { key: 'spec_ticket', kind: 'ticket', ico: SPEC_TICKET_ICON, name: '스페셜 티켓', sub: ico('brightstar') + ' Special Warp · Special Partner 1회 뽑기', price: SHOP_PRICE.spec };
    for (var i = 0; i < EMBER_ITEMS.length; i++) { if (EMBER_ITEMS[i].key === key) return EMBER_ITEMS[i]; }
    return null;
  }
  /* 🛍️ 15일 주기 구매 한도 — 티켓은 별도(SHOP_LIMIT), 아이템은 def.limit */
  function itemCycleBought(key) {
    var info = shopCycleInfo();
    return Math.max(0, Math.floor(Number(info.bought[key]) || 0));
  }
  function itemLimitLeft(def) {
    if (!def || !def.limit) return Infinity;
    return Math.max(0, def.limit - itemCycleBought(def.key));
  }
  function hashStr(s) {
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  /** 오늘(KST)의 특가 — 같은 날짜엔 누구에게나 같은 아이템·할인율 */
  function dailyDeals() {
    var day = kstDayKey();
    var rnd = mulberry32(hashStr('nebula-deal-v2-' + day));
    var cnt = 2 + Math.floor(rnd() * 2);   // 2~3종 (로테이션 위젯이 계속 돌아갈 수 있게)
    var pool = DEAL_POOL.slice(), out = [];
    for (var i = 0; i < cnt && pool.length; i++) {
      var key = pool.splice(Math.floor(rnd() * pool.length), 1)[0];
      var disc = 20 + 5 * Math.floor(rnd() * 7);   // 20 ~ 50% (5% 단위)
      out.push({ key: key, disc: disc });
    }
    return { day: day, list: out };
  }
  function dealPrice(base, disc) { return Math.max(1, Math.round(base * (100 - disc) / 100)); }
  function dealState() {
    if (!state.deals || typeof state.deals !== 'object') state.deals = { day: '', bought: {} };
    if (state.deals.day !== kstDayKey()) { state.deals = { day: kstDayKey(), bought: {} }; }
    if (!state.deals.bought || typeof state.deals.bought !== 'object') state.deals.bought = {};
    return state.deals;
  }
  function dealBought(key) { return Math.max(0, Math.floor(Number((dealState().bought || {})[key]) || 0)); }

  /** 랜덤 카드 상자 — A급 이상 45% · SSS+ 0.5% */
  var BOX_DIST = [
    { g: 'SSS+', p: 0.5 }, { g: 'SSS', p: 2.0 }, { g: 'SS', p: 6.5 }, { g: 'S', p: 12.0 }, { g: 'A', p: 24.0 },
    { g: 'C', p: 30.0 }, { g: 'D', p: 15.0 }, { g: 'E', p: 10.0 }
  ];
  /* 🎲 등급 확정 상자 — 최저 등급 아래로는 나오지 않음 */
  var BOX_A_DIST = [
    { g: 'SSS+', p: 0.5 }, { g: 'SSS', p: 1.5 }, { g: 'SS', p: 5.0 }, { g: 'S', p: 14.0 }, { g: 'A', p: 79.0 }
  ];
  var BOX_S_DIST = [
    { g: 'SSS+', p: 0.5 }, { g: 'SSS', p: 2.0 }, { g: 'SS', p: 7.0 }, { g: 'S', p: 90.5 }
  ];
  var BOX_DISTS = { A: BOX_A_DIST, S: BOX_S_DIST };
  function rollBoxGrade(minGrade) {
    var dist = BOX_DISTS[minGrade] || BOX_DIST;
    var r = Math.random() * 100;
    for (var i = 0; i < dist.length; i++) { if ((r -= dist[i].p) <= 0) return dist[i].g; }
    return dist[dist.length - 1].g;
  }
  function openCardBox(n, minGrade, boxName) {
    if (ownedTotal() + n > CARD_CAP && !isOwner()) { showCardCapModal(); return; }
    var label = boxName || '랜덤 카드 상자';
    var got = [];
    for (var i = 0; i < n; i++) {
      var g = rollBoxGrade(minGrade);
      var pool = (E.BY_GRADE[g] || []).filter(function (c) { return !c.deleted; });
      if (!pool.length) pool = E.POOL.filter(function (c) { return !c.deleted; });
      var card = pool[Math.floor(Math.random() * pool.length)];
      if (!card) continue;
      state.owned[card.id] = (state.owned[card.id] || 0) + 1;
      got.push({ card: card, isNew: state.owned[card.id] === 1 });
    }
    saveState({ immediate: true });
    renderStatus();
    if (got.length) {
      var best = got.reduce(function (a, b) { return rank(b.card.grade) > rank(a.card.grade) ? b : a; }, got[0]);
      logActivity('box', '🎲 ' + label + ' — ' + best.card.grade + ' ' + best.card.name + (got.length > 1 ? ' 외 ' + (got.length - 1) + '장' : ''),
        { cards: got.map(function (x) { return { n: x.card.name, g: x.card.grade, nw: x.isNew }; }) });
      openModal('box', ico('dice') + ' ' + label + ' 결과', function (body) {
        body.innerHTML = '<div class="box-result">' +
          '<p class="br-head">' + ico('dice') + ' ' + esc(label) + '에서 <b>' + fmt(got.length) + '장</b>이 나왔어요!</p>' +
          '<div class="br-grid">' + got.map(function (x) {
            return '<div class="br-item ' + gradeClass(x.card.grade) + '" style="--g:' + META[x.card.grade].color + '">' +
              thumbHtml(x.card) + '<b>' + esc(x.card.name) + '</b><i>' + esc(x.card.grade) + (x.isNew ? ' · NEW' : '') + '</i></div>';
          }).join('') + '</div>' +
          '<button class="solid-btn" type="button" data-close="1">' + ico('check') + ' 확인</button></div>';
      });
      if (window.Sound && window.Sound.ui) window.Sound.ui(best.card.grade === 'SSS+' ? 'gold' : 'tap');
    }
  }

  /** 🎲 카드 상자 즉시 열기 — 모험 보상용 (별도 모달 없이 바로 지급) */
  function grantCardBox(n, label) {
    var got = [];
    var want = Math.max(1, Math.floor(Number(n) || 1));
    for (var i = 0; i < want; i++) {
      if (ownedTotal() + 1 > CARD_CAP && !isOwner()) { toast(CARD_CAP_MSG, 'warn'); break; }
      var g = rollBoxGrade(null);
      var pool = (E.BY_GRADE[g] || []).filter(function (c) { return !c.deleted; });
      if (!pool.length) pool = E.POOL.filter(function (c) { return !c.deleted; });
      var card = pool[Math.floor(Math.random() * pool.length)];
      if (!card) continue;
      state.owned[card.id] = (state.owned[card.id] || 0) + 1;
      got.push({ card: card, isNew: state.owned[card.id] === 1 });
    }
    if (!got.length) return got;
    saveState({ immediate: true });
    renderStatus();
    var best = got.reduce(function (a, b) { return rank(b.card.grade) > rank(a.card.grade) ? b : a; }, got[0]);
    logActivity('box', '🎲 ' + (label || '랜덤 카드 상자') + ' — ' + best.card.grade + ' ' + best.card.name +
      (got.length > 1 ? ' 외 ' + (got.length - 1) + '장' : ''),
      { cards: got.map(function (x) { return { n: x.card.name, g: x.card.grade, nw: x.isNew }; }) });
    if (window.Sound && window.Sound.ui) window.Sound.ui(best.card.grade === 'SSS+' ? 'gold' : 'tap');
    return got;
  }

  /** ✨ 별빛 잔광 아이템 구매 (특가 할인 적용 가능 · 15일 주기 구매 한도 적용) */
  function buyEmberItem(key, opts) {
    opts = opts || {};
    var def = emberItemDef(key);
    if (!def) return;
    var isDeal = !!opts.deal;
    var price = isDeal ? opts.price : def.price;
    if (isDeal && dealBought(key) >= DEAL_LIMIT) { toast('오늘의 특가 구매 한도를 다 썬 아이템이에요. 내일 또 만나요!', 'warn'); return; }
    var n = Math.max(1, Math.floor(opts.n || 1));
    /* 🎫 티켓은 특가로 사도 15일 주기 한도(각 7장)를 함께 씁니다 — 한도 우회 방지 */
    if (def.kind === 'ticket') {
      var tLim = shopLimitOf(key);
      var tLeft = Math.max(0, tLim - itemCycleBought(key));
      if (tLeft <= 0) { toast('이번 주기 ' + (key === 'spec_ticket' ? '스페셜 티켓 ' : '티켓 ') + '교환 한도(' + tLim + '장)를 다 썼어요. 15일 뒤에 다시 채워져요!', 'warn'); return; }
      if (n > tLeft) n = tLeft;
    }
    /* ⚡ 번개 에너지 — KST 하루 단위 한도 (일일 특가 한도 통에 함께 쌓이고 자정에 리셋) */
    if (def.dailyLimit) {
      var dLeft = Math.max(0, def.dailyLimit - dealBought(key));
      if (dLeft <= 0) { toast(def.name + '은(는) 오늘 한도(' + def.dailyLimit + '회)를 다 썼어요. KST 자정에 다시 채워져요!', 'warn'); return; }
      if (n > dLeft) n = dLeft;
    }
    /* 🎲 확정 상자 · 💎 은하옥 주머니 · ⚡ 특급 물약 — 15일 주기 한도 */
    if (def.limit) {
      var left = itemLimitLeft(def);
      if (left <= 0) { toast(def.name + '은(는) 이번 주기 한도(' + def.limit + '회)를 다 썼어요. 15일 뒤에 다시 채워져요!', 'warn'); return; }
      if (n > left) n = left;
    }
    var total = price * n;
    if ((state.embers || 0) < total) { toast('별빛 잔광이 부족해요. (필요 ' + fmt(total) + ' · 보유 ' + fmt(state.embers || 0) + ')', 'warn'); return; }
    state.embers = Math.max(0, (state.embers || 0) - total);
    if (isDeal || def.dailyLimit) {
      var ds = dealState();
      ds.bought[key] = dealBought(key) + n;
    }
    /* 주기 한도 카운트 (티켓 · 한도 상품) */
    if (def.kind === 'ticket' || def.limit) {
      shopCycleInfo();
      if (!state.shopBought || typeof state.shopBought !== 'object') state.shopBought = { pickup: 0, standard: 0 };
      state.shopBought[key] = itemCycleBought(key) + n;
    }
    var msg = '';
    if (def.kind === 'ticket') {
      if (key === 'supp_ticket') state.suppTickets = (state.suppTickets || 0) + n;
      else if (key === 'spec_ticket') state.specialTickets = (state.specialTickets || 0) + n;
      else if (key === 'standard') state.stdTickets = (state.stdTickets || 0) + n;
      else state.tickets = (state.tickets || 0) + n;
      if (key === 'spec_ticket') msg = SPEC_TICKET_ICON + ' 스페셜 티켓 ' + fmt(n) + '장 교환 완료!';
      else if (key === 'supp_ticket') msg = SUPP_ICON + ' 파트너 티켓 ' + fmt(n) + '장 교환 완료!';
      else msg = (key === 'standard' ? ico('galaxy') + ' 상시' : ico('ticket') + ' 픽업') + ' 티켓 ' + fmt(n) + '장 교환 완료!';
      logActivity('shop', '🔥 오늘의 특가 — ' + ticketKindName(key) + ' 티켓 ' + fmt(n) + '장 (✨ -' + fmt(total) + ' · 특가 ' + opts.disc + '%)',
        { tickets: key === 'pickup' ? n : 0, stdTickets: key === 'standard' ? n : 0, suppTickets: key === 'supp_ticket' ? n : 0, specialTickets: key === 'spec_ticket' ? n : 0, kind: key, embers: -total, deal: true });
    } else if (def.kind === 'potion') {
      addItem(key, n);
      msg = def.ico + ' ' + def.name + ' ' + fmt(n) + '개 구입! (보유 ' + fmt(itemCount(key)) + '개) — ' + ico('bolt') + ' 강화·분해 → ' + ico('growth') + ' 레벨업에서 사용';
      logActivity('shop', '🛍️ 별빛 잔광 상점 — ' + def.name + ' ' + fmt(n) + '개 구입 (✨ -' + fmt(total) + (isDeal ? ' · 🔥 특가 ' + opts.disc + '%' : '') + ')',
        { item: def.name, count: n, embers: -total, deal: isDeal });
    } else if (def.kind === 'starlight') {
      var gain = 5 * n;
      state.starlight = (state.starlight || 0) + gain;
      msg = ico('sparkle') + ' 찬란한 별빛 +' + fmt(gain) + ' 교환 완료! (보유 ' + fmt(state.starlight) + ')';
      logActivity('shop', '🛍️ 별빛 잔광 상점 — 찬란한 별빛 +' + fmt(gain) + ' 교환 (✨ -' + fmt(total) + ')',
        { starlight: gain, embers: -total, deal: isDeal });
    } else if (def.kind === 'gems') {
      var gemsGain = 500 * n;
      state.gems = (state.gems || 0) + gemsGain;
      msg = ico('jade') + ' 은하옥 +' + fmt(gemsGain) + ' 획득! (보유 ' + fmt(state.gems) + ')';
      logActivity('shop', '🛍️ 별빛 잔광 상점 — 은하옥 +' + fmt(gemsGain) + ' 교환 (✨ -' + fmt(total) + (isDeal ? ' · 🔥 특가 ' + opts.disc + '%' : '') + ')',
        { gems: gemsGain, embers: -total, deal: isDeal });
    } else if (def.kind === 'stamina') {
      var wantStam = (def.n || 5) * n;
      var gotStam = E.staminaGain(state, wantStam, Date.now());
      msg = ico('stamina') + ' 번개 에너지 +' + fmt(gotStam) + ' 충전 완료! (보유 ' + fmt(state.stamina) + '/' + STAMINA_MAX + ')' + (gotStam < wantStam ? ' · 최대 300까지 적립' : '');
      logActivity('shop', '🛍️ 별빛 잔광 상점 — 번개 에너지 +' + fmt(gotStam) + ' 구입 (✨ -' + fmt(total) + (isDeal ? ' · 🔥 특가 ' + opts.disc + '%' : '') + ')',
        { stamina: gotStam, embers: -total, deal: isDeal });
    } else if (def.kind === 'box') {
      saveState({ immediate: true });
      logActivity('shop', '🛍️ 별빛 잔광 상점 — ' + def.name + ' ' + fmt(n) + '개 구입 (✨ -' + fmt(total) + (isDeal ? ' · 🔥 특가 ' + opts.disc + '%' : '') + ')',
        { item: def.name, count: n, embers: -total, deal: isDeal });
      renderStatus();
      bpBump('wshop', 1);   // 🎖️ 배틀패스 주간 미션 — 상점 교환 2회
      openCardBox(n, def.minGrade, def.name);
      return;
    }
    saveState({ immediate: true });
    renderStatus();
    if (window.Sound && window.Sound.ui) window.Sound.ui('tap');
    toast(msg, 'gold');
    bpBump('wshop', 1);   // 🎖️ 배틀패스 주간 미션 — 상점 교환 2회
    refreshModal();
  }

  function renderEmberShop(body) {
    var info = shopCycleInfo();
    var embers = state.embers || 0;
    var deals = dailyDeals();
    var ds = dealState();
    var dealHtml = deals.list.map(function (d) {
      var def = emberItemDef(d.key);
      if (!def) return '';
      var price = dealPrice(def.price, d.disc);
      var bought = dealBought(d.key);
      var left = Math.max(0, DEAL_LIMIT - bought);
      var cycLeft = def.limit ? itemLimitLeft(def) : (def.kind === 'ticket' ? Math.max(0, shopLimitOf(def.key) - itemCycleBought(def.key)) : Infinity);
      if (cycLeft <= 0) left = 0;
      var can = left > 0 && embers >= price;
      var cycTag = (def.limit || def.kind === 'ticket')
        ? '<span class="dr-cycle">' + (def.limit ? '이번 주기 ' + itemCycleBought(def.key) + '/' + def.limit : '티켓 ' + itemCycleBought(def.key) + '/' + shopLimitOf(def.key)) + '</span>'
        : '';
      return '<div class="deal-row' + (left <= 0 ? ' is-sold' : '') + '" style="--dg:' + (def.tint || '#ffd166') + '">' +
        '<span class="dr-badge">-' + d.disc + '%</span>' +
        '<span class="sr-ic">' + def.ico + '</span>' +
        '<span class="sr-tx"><b>' + esc(def.name) + '</b><i>' + (def.sub || '') + '</i>' +
          '<span class="dr-left">오늘 ' + bought + ' / ' + DEAL_LIMIT + ' 구매</span>' + cycTag + '</span>' +
        '<span class="dr-price"><s>' + fmt(def.price) + '</s><b>' + EMB_ICON + ' ' + fmt(price) + '</b></span>' +
        '<button class="solid-btn sm deal-buy" type="button" data-deal="' + esc(d.key) + '" data-price="' + price + '" data-disc="' + d.disc + '"' +(can ? '' : ' disabled') + '>' +
          (left <= 0 ? '한도 소진' : '구입') + '</button>' +
      '</div>';
    }).join('');

    var ticketRows = ['pickup', 'standard', 'supp_ticket', 'spec_ticket'].map(function (key) {
      var r = emberItemDef(key);
      var lim = shopLimitOf(key);
      var bought = Math.min(lim, Math.max(0, Number(info.bought[key]) || 0));
      var left = lim - bought;
      var can = left > 0 && embers >= r.price;
      return '<div class="shop-row' + (left <= 0 ? ' is-sold' : '') + (key === 'spec_ticket' ? ' spec' : '') + '">' +
        '<span class="sr-ic">' + r.ico + '</span>' +
        '<span class="sr-tx"><b>' + r.name + '</b><i>' + r.sub + '</i>' +
          '<span class="sr-gauge"><i style="width:' + Math.round(bought / lim * 100) + '%"></i></span></span>' +
        '<span class="sr-cnt"><b>' + bought + '</b> / ' + lim + '</span>' +
        '<span class="sr-price">' + EMB_ICON + ' ' + fmt(r.price) + '</span>' +
        '<button class="solid-btn sm" data-ember="' + key + '" type="button"' + (can ? '' : ' disabled') + '>' +
          (left <= 0 ? '한도 소진' : '교환') + '</button>' +
      '</div>';
    }).join('');

    var itemRows = EMBER_ITEMS.map(function (r) {
      var dayBought = r.dailyLimit ? dealBought(r.key) : 0;
      var left = r.dailyLimit ? Math.max(0, r.dailyLimit - dayBought) : (r.limit ? itemLimitLeft(r) : Infinity);
      var out = left <= 0;
      var can = !out && embers >= r.price;
      var have = (r.kind === 'potion') ? ' <span class="sr-have">보유 ' + fmt(itemCount(r.key)) + '</span>'
        : (r.kind === 'stamina' ? ' <span class="sr-have">보유 ' + staminaLabel() + '</span>' : '');
      var limTag = r.dailyLimit
        ? '<span class="sr-limit' + (out ? ' is-out' : '') + '">' + ico('hourglass') + ' 오늘 <b>' + dayBought + '</b>/' + r.dailyLimit + ' · KST 자정 리셋</span>'
        : (r.limit
          ? '<span class="sr-limit' + (out ? ' is-out' : '') + '">' + ico('refresh') + ' 이번 주기 <b>' + itemCycleBought(r.key) + '</b>/' + r.limit + '</span>'
          : '');
      return '<div class="shop-row item' + (r.kind === 'potion' ? ' potion' : '') + (out ? ' is-sold' : '') + '"' + (r.tint ? ' style="--ig:' + r.tint + '"' : '') + '>' +
        '<span class="sr-ic">' + r.ico + '</span>' +
        '<span class="sr-tx"><b>' + esc(r.name) + '</b><i>' + esc(r.sub || '') + have + '</i>' + limTag + '</span>' +
        '<span class="sr-price">' + EMB_ICON + ' ' + fmt(r.price) + '</span>' +
        '<button class="solid-btn sm" data-item="' + esc(r.key) + '" type="button"' + (can ? '' : ' disabled') + '>' + (out ? '한도 소진' : '구매') + '</button>' +
      '</div>';
    }).join('');

    body.innerHTML =
      '<div class="shop-box">' +
        '<div class="shop-head">' +
          '<span class="shop-embers">' + EMB_ICON + ' 보유 <b>' + fmt(embers) + '</b></span>' +
          '<span class="shop-reset">' + ico('refresh') + ' 티켓 교환 리셋까지 <b>' + esc(fmtCycle(info.remain)) + '</b> · 픽업/상시/파트너 ' + SHOP_LIMIT + '장 · 스페셜 ' + SHOP_LIMIT_SPEC + '장</span>' +
        '</div>' +
        '<div class="deal-box">' +
          '<div class="deal-head"><b>' + ico('fire') + ' 오늘의 특가</b>' +
            '<span class="deal-timer">' + ico('hourglass') + ' 남은 시간 <b id="dealTimer">' + esc(fmtDealLeft()) + '</b></span></div>' +
          '<p class="deal-note">매일 KST 자정에 새로 뽑히는 <b>랜덤 할인</b>이에요 — 오늘은 <b>' + deals.list.length + '종</b>이 <b>20~50%</b> 할인! (1종당 하루 ' + DEAL_LIMIT + '개 한도)</p>' +
          dealHtml +
        '</div>' +
        '<p class="shop-note">뽑기를 할 때마다 등급에 따라 <b>' + ico('sparkle') + ' 별빛 잔광</b>이 쌓여요 — E~B +10 · A +15 · S +20 · SS +30 · SSS +50 · SSS+ +100. 티켓 · ' + ico('potion') + ' 물약 · ' + ico('dice') + ' 카드 상자 · ' + ico('jade') + ' 은하옥 주머니로 교환하세요! <span class="shop-note-dim">' + ico('sparkle') + ' 찬란한 별빛은 S급 이상 뽑기로만 획득할 수 있어요.</span></p>' +
        '<p class="shop-sub-head">' + ico('ticket') + ' 티켓 교환 <span>(15일마다 픽업/상시/파트너 ' + SHOP_LIMIT + '장 · 스페셜 ' + SHOP_LIMIT_SPEC + '장)</span></p>' +
        ticketRows +
        '<p class="shop-sub-head">' + ico('potion') + ' 아이템 <span>· 별빛 잔광으로 바로 구매</span></p>' +
        itemRows +
        '<p class="shop-foot">한도는 15일 주기로 초기화돼요 · ' + ico('refresh') + ' 표시된 상품(' + ico('dice') + ' A/S급 상자 · ' + ico('jade') + ' 은하옥 주머니 · ' + ico('bolt') + ' 특급 물약)은 주기별 구매 횟수가 정해져 있고, 교환한 아이템 · 카드는 계정에 바로 저장됩니다</p>' +
      '</div>';
    $$('[data-ember]', body).forEach(function (b) {
      b.addEventListener('click', function () { buyEmberTicket(b.dataset.ember, body); });
    });
    $$('[data-item]', body).forEach(function (b) {
      b.addEventListener('click', function () { buyEmberItem(b.dataset.item, { n: 1 }); });
    });
    $$('[data-deal]', body).forEach(function (b) {
      b.addEventListener('click', function () {
        buyEmberItem(b.dataset.deal, { deal: true, price: Number(b.dataset.price) || 0, disc: Number(b.dataset.disc) || 0, n: 1 });
      });
    });
  }
  function buyEmberTicket(kind, body) {
    var info = shopCycleInfo();
    var key = kind === 'spec_ticket' ? 'spec_ticket' : (kind === 'supp_ticket' ? 'supp_ticket' : (kind === 'standard' ? 'standard' : 'pickup'));
    var price = SHOP_PRICE[key];
    var bought = Math.min(shopLimitOf(key), Math.max(0, Number(info.bought[key]) || 0));
    if (bought >= SHOP_LIMIT) { toast('이번 주기 교환 한도(' + SHOP_LIMIT + '장)를 다 썼어요. 15일 뒤에 다시 채워져요!', 'warn'); return; }
    if ((state.embers || 0) < price) { toast('별빛 잔광이 부족해요. (필요 ' + fmt(price) + ')', 'warn'); return; }
    state.embers = Math.max(0, (state.embers || 0) - price);
    if (key === 'supp_ticket') state.suppTickets = (state.suppTickets || 0) + 1;
    else if (key === 'spec_ticket') state.specialTickets = (state.specialTickets || 0) + 1;
    else if (key === 'standard') state.stdTickets = (state.stdTickets || 0) + 1;
    else state.tickets = (state.tickets || 0) + 1;
    if (!state.shopBought || typeof state.shopBought !== 'object') state.shopBought = { pickup: 0, standard: 0 };
    state.shopBought[key] = bought + 1;
    saveState({ immediate: true });
    renderStatus();
    logActivity('exchange', '🛍️ 별빛 잔광 상점 — ' + ticketKindName(key) + ' 티켓 1장 교환 (✨ -' + fmt(price) + ')',
      { tickets: key === 'pickup' ? 1 : 0, stdTickets: key === 'standard' ? 1 : 0, suppTickets: key === 'supp_ticket' ? 1 : 0, kind: key });
    toast('🛍️ 별빛 잔광 ' + fmt(price) + ' → ' + ticketKindName(key) + ' 티켓 1장 교환 완료! (' + (bought + 1) + '/' + SHOP_LIMIT + ')', 'gold');
    if (window.Sound && window.Sound.ui) window.Sound.ui('tap');
    refreshModal();
  }

  /* ── 💰 지갑 모달 — 은하옥→티켓 교환 + 충전 코드 입력 (재화 알약 클릭) ──── */
  var walletTab = 'exchange';
  function openWallet(tab, kind) {
    if (!auth.user) { showGate(); return; }
    if (kind === 'standard' || kind === 'pickup' || kind === 'supporter' || kind === 'special') exKind = kind;
    openShop(tab === 'code' ? 'code' : 'gem');   // 🛍️ 상점 모달의 탭으로 통합
  }
  function renderWallet(body) {
    if (!auth.user) return;
    var isEx = walletTab !== 'code';
    body.innerHTML =
      '<div class="wal-box">' +
        '<div class="wal-sum">' +
          '<span class="ws-i">' + PICK_ICON + ' 픽업 <b>' + fmt(state.tickets) + '</b></span>' +
          '<span class="ws-sep">·</span>' +
          '<span class="ws-i">' + STD_ICON + ' 상시 <b>' + fmt(state.stdTickets || 0) + '</b></span>' +
          '<span class="ws-sep">·</span>' +
          '<span class="ws-i"><i class="jade" aria-hidden="true"></i> 은하옥 <b>' + fmt(state.gems) + '</b></span>' +
        '</div>' +
        '<div class="wal-tabs" role="tablist" aria-label="티켓 · 은하옥 관리">' +
          '<button class="wal-tab' + (isEx ? ' is-on' : '') + '" role="tab" aria-selected="' + (isEx ? 'true' : 'false') + '" data-waltab="exchange" type="button">' + ico('ticket') + ' 은하옥 → 티켓 교환</button>' +
          '<button class="wal-tab' + (!isEx ? ' is-on' : '') + '" role="tab" aria-selected="' + (!isEx ? 'true' : 'false') + '" data-waltab="code" type="button">' + ico('coupon') + ' 충전 코드 입력</button>' +
        '</div>' +
        '<div class="wal-pane" id="walPane"></div>' +
      '</div>';
    $$('[data-waltab]', body).forEach(function (b) {
      b.addEventListener('click', function () {
        var t = b.dataset.waltab === 'code' ? 'code' : 'exchange';
        if (t === walletTab) return;
        walletTab = t;
        refreshModal();
      });
    });
    var pane = $('#walPane', body);
    if (!pane) return;
    if (isEx) renderExchange(pane);
    else renderRedeem(pane);
  }

  function renderExchange(body) {
    var isSupp = exKind === 'supporter';
    var isSpecX = exKind === 'special';
    var isStd = exKind === 'standard';
    var per = isSpecX ? (CFG.gemPerSpecTicket || CFG.gemPerTicket) : (isSupp ? (CFG.gemPerSuppTicket || CFG.gemPerTicket) : CFG.gemPerTicket);
    var gems = state.gems || 0;
    var maxT = Math.floor(gems / per);
    var cur = isSpecX ? (state.specialTickets || 0) : (isSupp ? (state.suppTickets || 0) : (isStd ? (state.stdTickets || 0) : state.tickets));
    var tenCost = per * CFG.costTen;
    var tkIco = isSpecX ? SPEC_TICKET_ICON : (isSupp ? SUPP_ICON : (isStd ? STD_ICON : PICK_ICON));
    var nm = isSpecX ? '스페셜' : (isSupp ? '파트너' : (isStd ? '상시' : '픽업'));
    body.innerHTML =
      '<div class="ex-box">' +
        '<div class="ex-kinds">' +
          '<button class="ex-kind' + (!isStd && !isSupp && !isSpecX ? ' is-on' : '') + '" data-exkind="pickup" type="button">' + PICK_ICON + ' 픽업 티켓 교환</button>' +
          '<button class="ex-kind' + (isStd ? ' is-on' : '') + '" data-exkind="standard" type="button">' + STD_ICON + ' 상시 티켓 교환</button>' +
          '<button class="ex-kind supp' + (isSupp ? ' is-on' : '') + '" data-exkind="supporter" type="button">' + SUPP_ICON + ' 파트너 티켓 교환</button>' +
          '<button class="ex-kind spec' + (isSpecX ? ' is-on' : '') + '" data-exkind="special" type="button">' + SPEC_TICKET_ICON + ' 스페셜 티켓 교환</button>' +
        '</div>' +
        '<div class="ex-top">' +
          '<div class="ex-cur"><i>' + tkIco + ' 보유 ' + nm + ' 티켓</i><b>' + fmt(cur) + '</b></div>' +
          '<span class="ex-arrow">⇄</span>' +
          '<div class="ex-cur"><i><i class="jade" aria-hidden="true"></i> 보유 은하옥</i><b>' + fmt(gems) + '</b></div>' +
        '</div>' +
        '<p class="ex-rate">교환 비율 · <b>은하옥 ' + fmt(per) + '개 = ' + nm + ' 티켓 1장</b> · <b>은하옥 ' + fmt(tenCost) + '개 = ' + nm + ' 티켓 10장</b></p>' +
        '<div class="ex-options">' +
          '<button class="ex-opt" data-ex="1" type="button"' + (maxT < 1 ? ' disabled' : '') + '><b>' + tkIco + ' 1장</b><span><i class="jade" aria-hidden="true"></i> ' + fmt(per) + '</span></button>' +
          '<button class="ex-opt" data-ex="10" type="button"' + (maxT < 10 ? ' disabled' : '') + '><b>' + tkIco + ' 10장</b><span><i class="jade" aria-hidden="true"></i> ' + fmt(tenCost) + '</span></button>' +
          '<button class="ex-opt wide" data-ex="max" type="button"' + (maxT < 1 ? ' disabled' : '') + '><b>최대 교환</b><span>보유 은하옥으로 ' + tkIco + ' ' + fmt(maxT) + '장 · <i class="jade" aria-hidden="true"></i> ' + fmt(maxT * per) + '</span></button>' +
        '</div>' +
        '<p class="redeem-msg err" id="exMsg">' + (maxT < 1 ? '은하옥이 부족해요. 충전 코드를 입력해 은하옥을 모아 보세요.' : '') + '</p>' +
        '<p class="ex-note">' + (isSpecX
          ? '스페셜 티켓은 <b>Special Warp · Special Partner</b> 전용이에요 — <b>★★★★★ 만 스페셜</b>, 그 아래 등급은 일반 카드 · ★5 기본 0.005% · <b>180뽑부터 확률 UP</b> · 200뽑 확정. 일반·파트너 티켓과 섞이지 않습니다.'
          : isSupp
          ? '파트너 티켓은 <b>파트너 배너</b> 전용이에요 — <b>SSS+ 등장 시에만 파트너</b>가 나오고, 그 아래 등급은 일반 카드가 나옵니다.'
          : '티켓이 부족한 상태에서 뽑기를 누르면, 보유 은하옥이 충분할 때 부족분을 자동으로 교환할지 물어봐요. (픽업/상시 티켓은 서로 교환되지 않아요 · 파트너 티켓은 별도)') +
        '</p>' +
      '</div>';
    $$('[data-exkind]', body).forEach(function (b) {
      b.addEventListener('click', function () {
        var t = b.dataset.exkind;
        exKind = (t === 'standard' || t === 'supporter' || t === 'special') ? t : 'pickup';
        refreshModal();
      });
    });
    $$('[data-ex]', body).forEach(function (b) {
      b.addEventListener('click', function () {
        var n = b.dataset.ex === 'max' ? Math.floor(state.gems / per) : Number(b.dataset.ex);
        var msg = $('#exMsg', body);
        if (!n || n < 1) { msg.textContent = '은하옥이 부족해요.'; return; }
        var kind = exKind;
        var r = E.exchange(state, n, kind === 'standard' ? 'standard' : (kind === 'supporter' ? 'supporter' : (kind === 'special' ? 'special' : 'pickup')));
        if (r.error) { msg.textContent = '은하옥이 부족합니다. (티켓 1장 = 은하옥 ' + fmt(per) + ')'; return; }
        saveState();
        renderStatus();
        var kindKey = kind === 'standard' ? 'standard' : (kind === 'supporter' ? 'supp_ticket' : (kind === 'special' ? 'spec_ticket' : 'pickup'));
        logActivity('exchange', '🎫 ' + ticketKindName(kindKey) + ' 티켓 ' + fmt(n) + '장 교환 (은하옥 -' + fmt(n * per) + ')',
          { tickets: kindKey === 'pickup' ? n : 0, stdTickets: kindKey === 'standard' ? n : 0, suppTickets: kindKey === 'supp_ticket' ? n : 0, specialTickets: kindKey === 'spec_ticket' ? n : 0, spent: n * per, kind: kindKey });
        toast('은하옥 ' + fmt(n * per) + ' → ' + ticketKindName(kindKey) + ' 티켓 ' + fmt(n) + '장 교환 완료!', 'gold');
        refreshModal();
      });
    });
  }


  /* ════════════════════════════════════════════════════════════════════
   *  📊 카드 스탯(HP · 공격 · 방어) — 등급 기본값 / 👑 관리자 커스텀 스탯
   *  · 관리자 [👑 편집 → ➕ 새 카드 추가 · 🃏 카드 편집]에서 HP·공격·방어를
   *    직접 입력하면 도감 · 카드 상세 · 강화 · 배틀 스탯의 기준이 됩니다
   * ==================================================================== */
  var STAT_MAX = 99999;
  /* SSS+ 는 한 단계 더 벌어지는 '신화 보정'을 더해, 픽뚫(×0.88)이어도 SSS·SS·S 보다 확실히 강합니다 */
  var TOP_GRADE_BONUS = { hp: 96, atk: 20, def: 10 };
  function gradeBaseStats(grade) {
    var gi = Math.max(0, rank(grade));
    var top = (grade === 'SSS+' || rank(grade) >= rank('SSS+'));
    return {
      hp: Math.round(92 + gi * 30 + (top ? TOP_GRADE_BONUS.hp : 0)),
      atk: Math.round(15 + gi * 6 + (top ? TOP_GRADE_BONUS.atk : 0)),
      def: Math.round(5 + gi * 2.6 + (top ? TOP_GRADE_BONUS.def : 0))
    };
  }
  /** 입력값 → {hp,atk,def} | null (셋 다 1 이상일 때만 커스텀 스탯으로 인정) */
  function normStats(o) {
    if (!o || typeof o !== 'object') return null;
    var hp = Math.round(Number(o.hp)), atk = Math.round(Number(o.atk)), def = Math.round(Number(o.def));
    if (!isFinite(hp) || !isFinite(atk) || !isFinite(def)) return null;
    if (hp < 1 || atk < 1 || def < 1) return null;
    return { hp: Math.min(STAT_MAX, hp), atk: Math.min(STAT_MAX, atk), def: Math.min(STAT_MAX, def) };
  }
  /** 종합 전투력 — HP 0.5 · 공격 6 · 방어 4 가중 */
  function combatPower(st) {
    if (!st) return 0;
    return Math.round(st.hp * 0.5 + st.atk * 6 + st.def * 4);
  }
  /** 현재 픽업 카드 (없으면 픽업 SSS+ → 아무 SSS+) */
  function pickupBaselineCard() {
    var pc = (E.pickupCard && E.pickupCard()) || null;
    if (!pc) {
      pc = E.POOL.filter(function (c) { return !c.deleted && c.grade === 'SSS+' && c.featured; })[0] ||
        E.POOL.filter(function (c) { return !c.deleted && c.grade === 'SSS+'; })[0] || null;
    }
    return pc;
  }
  function cardBaseStats(card) {
    if (!card) return null;
    var c = (typeof card.stats === 'object') ? normStats(card.stats) : null;
    return c || gradeBaseStats(card.grade);
  }
  /** 📊 스탯 입력 vs 현재 픽업 비교 패널 */
  function statsCompareHtml(stats) {
    var base = pickupBaselineCard();
    var bst = base ? cardBaseStats(base) : gradeBaseStats('SSS+');
    var bname = base ? base.name : '픽업 SSS+';
    var mine = normStats(stats);
    if (!mine) {
      return '<div class="stat-cmp is-empty">' + ico('chart') + ' 스탯을 입력하면 <b>현재 픽업(' + esc(bname) + ')</b>과 바로 비교해 드려요' +
        '<span class="sc-base">기준 · HP ' + fmt(bst.hp) + ' · 공 ' + fmt(bst.atk) + ' · 방 ' + fmt(bst.def) + ' · 전투력 ' + fmt(combatPower(bst)) + '</span></div>';
    }
    var rows = [['HP', 'hp'], ['공격', 'atk'], ['방어', 'def']];
    var cpMine = combatPower(mine), cpBase = combatPower(bst);
    var pct = cpBase > 0 ? Math.round((cpMine - cpBase) / cpBase * 1000) / 10 : 0;
    var weak = [];
    rows.forEach(function (r) {
      var d = mine[r[1]] - bst[r[1]];
      if (d < 0) weak.push(r[0] + ' ' + fmt(-d) + ' 부족');
    });
    var cls = pct > 0 ? 'is-strong' : (pct < 0 ? 'is-weak' : 'is-even');
    var head = pct > 0
      ? ico('check') + ' 현재 픽업(' + esc(bname) + ')보다 <b>+' + pct + '% 강함!</b>'
      : (pct < 0
        ? ico('warn') + ' 현재 픽업(' + esc(bname) + ')보다 <b>' + pct + '% 약함</b>' + (weak.length ? ' (' + esc(weak.join(' · ')) + ')' : '')
        : ico('minus') + ' 현재 픽업(' + esc(bname) + ')과 동급');
    var cells = rows.map(function (r) {
      var d = mine[r[1]] - bst[r[1]];
      var dp = bst[r[1]] > 0 ? Math.round(d / bst[r[1]] * 1000) / 10 : 0;
      return '<span class="sc-cell"><i>' + r[0] + '</i><b>' + fmt(mine[r[1]]) + '</b>' +
        '<em class="' + (d > 0 ? 'up' : (d < 0 ? 'down' : '')) + '">' + (d > 0 ? '+' : '') + fmt(d) + ' (' + (d > 0 ? '+' : '') + dp + '%)</em></span>';
    }).join('');
    var cpCell = '<span class="sc-cell cp"><i>전투력</i><b>' + fmt(cpMine) + '</b><em class="' + (cpMine > cpBase ? 'up' : (cpMine < cpBase ? 'down' : '')) + '">' +
      (cpMine > cpBase ? '+' : '') + fmt(cpMine - cpBase) + ' (' + (cpMine > cpBase ? '+' : '') + pct + '%)</em></span>';
    return '<div class="stat-cmp ' + cls + '">' +
      '<p class="sc-head">' + head + '</p>' +
      '<div class="sc-grid">' + cells + cpCell + '</div>' +
      '<span class="sc-base">비교 기준 · 현재 픽업 ' + esc(bname) + ' — HP ' + fmt(bst.hp) + ' · 공 ' + fmt(bst.atk) + ' · 방 ' + fmt(bst.def) + ' · 전투력 ' + fmt(cpBase) + '</span>' +
    '</div>';
  }
  /** 입력창 3개(HP·공격·방어) HTML — prefix 로 카드별 고유 id 를 만든다 */
  function statsInputsHtml(prefix, stats) {
    var st = normStats(stats);
    var gb = gradeBaseStats('E');
    return '<div class="stat-inputs" data-stats="' + prefix + '">' +
      '<label class="si-f">HP<input type="number" min="1" max="99999" step="1" data-stat="hp" placeholder="자동" value="' + (st ? st.hp : '') + '" /></label>' +
      '<label class="si-f">공격력<input type="number" min="1" max="99999" step="1" data-stat="atk" placeholder="자동" value="' + (st ? st.atk : '') + '" /></label>' +
      '<label class="si-f">방어력<input type="number" min="1" max="99999" step="1" data-stat="def" placeholder="자동" value="' + (st ? st.def : '') + '" /></label>' +
      '<span class="si-hint">비우면 등급 기본값 자동 적용 (' + gb.hp + ' / ' + gb.atk + ' / ' + gb.def + ' = E 기준)</span>' +
    '</div>';
  }
  /** 입력창에서 스탯 읽기 (빈칸이면 null) */
  function readStatsInputs(host) {
    if (!host) return null;
    var get = function (k) { var el = host.querySelector('[data-stat="' + k + '"]'); return el ? el.value.trim() : ''; };
    var hp = get('hp'), atk = get('atk'), def = get('def');
    if (!hp || !atk || !def) return null;
    return normStats({ hp: hp, atk: atk, def: def });
  }

  /* ════════════════════════════════════════════════════════════════════
   *  🎮 돈 벌기 — 내 뽑기 카드로 포켓몬 스타일 턴제 카드 배틀
   * ────────────────────────────────────────────────────────────────────
   *  · 카드 등급(E~SSS+) + 보유 중복 수(레벨) → HP · 공격력 · 방어력
   *  · 난이도 3단계(쉬움 +40<i class="jade" aria-hidden="true"></i> / 보통 +60<i class="jade" aria-hidden="true"></i> / 어려움 +200<i class="jade" aria-hidden="true"></i>) · 상대는 풀 내 랜덤 카드 몬스터
   *  · 적 AI: 일반 공격 + "⚡ 적이 기를 모으고 있다!" 예고 → 다음 적 턴 강공격
   *         예고 뒤에 🛡️ 막기로 받아치면 강공격 피해 60% 경감 + 완벽 방어 카운터 (일반 공격은 50% 경감)
   *  · 막기 = 기 +10 · 연속 막기 불가(다음 턴 '⏳ 막기 재정비 1턴') · 공격 기 +14 · 필살기 ×2.25
   *  · 승리 시 <i class="jade" aria-hidden="true"></i> 즉시 지급 + saveState() 서버 저장 (패배 시 보상 없음 · 재도전 가능)
   * ==================================================================== */
  var Battle = (function () {
    var DIFFS = {
      easy:   { key: 'easy',   label: ico('sprout') + ' 쉬움',  icon: ico('sprout'), reward: 40, hpMul: 1.22, atkMul: 1.10, grades: ['E', 'D', 'C'],           patterns: false, wallChance: 0,    frenzy: null,   skillSp: 20, spGain: 12, skillMul: 1.00, chargeMul: 2.05, tip: '입문용이지만 방심은 금지 · 적도 고유 스킬을 써요' },
      normal: { key: 'normal', label: ico('fire') + ' 보통',  icon: ico('fire'), reward: 60, hpMul: 1.85, atkMul: 1.45, grades: ['C', 'A', 'S', 'SS'],    patterns: true,  wallChance: 0.70, frenzy: 'both', skillSp: 30, spGain: 16, skillMul: 1.25, chargeMul: 2.35, tip: '패턴 적극 발동 · 막기·고유 스킬·필살기 타이밍이 승부처' },
      hard:   { key: 'hard',   label: ico('bolt') + ' 어려움', icon: ico('bolt'), reward: 200, hpMul: 3.10, atkMul: 2.05, grades: ['S', 'SS', 'SSS', 'SSS+'], patterns: true, wallChance: 0.80, frenzy: 'two',  skillSp: 40, spGain: 19, skillMul: 1.50, chargeMul: 2.60, tip: '진정한 엔드게임 보스 · SSS+ Lv.5~10 + 강화·고유 스킬·완벽한 막기 필수' }
    };
    var TIMERS = [];
    var S = null;              // 전투 세션
    var body = null;           // #modalBody
    var selId = null;          // 선택한 카드 id
    var mounted = false;
    var pickArtIO = null;      // ⚡ 카드 목록 아트 지연 마운트 (보이는 카드만 생성)

    function T(fn, ms) { var id = setTimeout(fn, ms); TIMERS.push(id); return id; }
    function clearTimers() { for (var i = 0; i < TIMERS.length; i++) clearTimeout(TIMERS[i]); TIMERS = []; }
    function q(sel) { return body ? body.querySelector(sel) : null; }
    function qa(sel) { return body ? Array.prototype.slice.call(body.querySelectorAll(sel)) : []; }

    function gradeIdx(g) { var i = rank(g); return i < 0 ? 0 : i; }

  /** 카드 등급 + 보유 중복 수(레벨) + ⚡ 강화 레벨 + SSS+ 배너 역할 → HP · 공격력 · 방어력
     *  · 보유 1장 = Lv.1, 중복 1장마다 +1 (최대 10)
     *  · ⚡ 강화 +1당 HP +14% · 공격 +11% · 방어 +9% (최대 +10 → HP ×2.4)
     *  · SSS+ 성능 차등: 한정 픽업 & 상시('standard') 100% · 픽뚫 75% */
    /*  🌠 파트너 보너스 — 장착한 파트너의 HP·공격력·방어력을 배틀 스탯에 그대로 합산
     *    (전용 대상 카드가 일치하면 ×1.25) · 상대(noSup=true)에는 적용하지 않습니다 */
    function cardStats(grade, owned, mult, enh, card, noSup, lvOverride) {
      var gi = gradeIdx(grade);
      var lv = Math.max(1, Math.min(10, Math.floor(owned || 1)));   // 보유 1장 = Lv.1, 중복 1장마다 +1 (최대 10)
      var e = Math.max(0, Math.min(ENH_MAX, Math.floor(Number(enh) || 0)));
      /* 📈 카드 레벨 — lvOverride 를 주면 그 값(적 카드는 1), 아니면 내 계정의 카드 레벨 */
      var cl = (lvOverride == null)
        ? ((card && card.id) ? cardLv(card.id) : 1)
        : Math.max(1, Math.min(CARD_LV_MAX, Math.floor(Number(lvOverride) || 1)));
      var role = card ? ssspStatMul(card) : 1;
      mult = (mult == null ? 1 : mult) * role;
      /* 📊 관리자 커스텀 스탯(HP·공격·방어)이 있으면 등급 기본값 대신 그 값을 기준으로 */
      var custom = (card && typeof card.stats === 'object') ? normStats(card.stats) : null;
      var gb = gradeBaseStats(grade);
      var hp0 = custom ? custom.hp : gb.hp;
      var atk0 = custom ? custom.atk : gb.atk;
      var def0 = custom ? custom.def : gb.def;
      var lvm = { hp: 1 + LV_GAIN.hp * (cl - 1), atk: 1 + LV_GAIN.atk * (cl - 1), def: 1 + LV_GAIN.def * (cl - 1) };
      /* ✨ 돌파(F) — 카드별 고유 돌파 효과의 능력치 상승분 */
      var btK = 1;
      try {
        if (window.GachaBT && card && card.id) btK = GachaBT.statMul(card, e).hp || 1;
      } catch (err) {}
      var sup = (!noSup && card && card.id) ? E.equippedSupporter(state, card.id) : null;
      var supB = sup ? E.supporterBonus(sup, card.id) : null;
      return {
        level: lv,
        cardLv: cl,
        enhance: e,
        role: role,
        custom: !!custom,
        sup: sup ? { id: sup.id, name: sup.name, grade: sup.grade, bonus: supB } : null,
        hp: Math.round(hp0 * (1 + 0.07 * (lv - 1)) * (1 + 0.14 * e) * lvm.hp * mult * btK) + (supB ? supB.hp : 0),
        atk: Math.round(atk0 * (1 + 0.05 * (lv - 1)) * (1 + 0.11 * e) * lvm.atk * mult * btK) + (supB ? supB.atk : 0),
        def: Math.round(def0 * (1 + 0.04 * (lv - 1)) * (1 + 0.09 * e) * lvm.def * mult * btK) + (supB ? supB.def : 0)
      };
    }

    function ownedCards() {
      var owned = state.owned || {};
      return E.POOL.filter(function (c) { return !c.deleted && owned[c.id]; })
        .sort(function (a, b) {
          var d = gradeIdx(b.grade) - gradeIdx(a.grade);
          if (d) return d;
          return (owned[b.id] || 0) - (owned[a.id] || 0);
        });
    }

    var RENTAL = { id: '__rental', name: '연습용 목검', title: '임시 대여 카드', grade: 'E' };

    function pickedCard() {
      var owned = state.owned || {};
      if (selId && selId !== RENTAL.id && E.BY_ID[selId] && owned[selId]) {
        return { card: E.BY_ID[selId], grade: E.BY_ID[selId].grade, owned: owned[selId] || 1, enhance: enhLevel(selId), rental: false };
      }
      var list = ownedCards();
      if (!list.length) return { card: RENTAL, grade: 'E', owned: 1, enhance: 0, rental: true };
      var c = E.BY_ID[selId] && owned[selId] ? E.BY_ID[selId] : list[0];
      return { card: c, grade: c.grade, owned: owned[c.id] || 1, enhance: enhLevel(c.id), rental: false };
    }

    function foePool(diff) {
      var pool = [];
      diff.grades.forEach(function (g) {
        (E.BY_GRADE[g] || []).forEach(function (c) { if (!c.deleted) pool.push(c); });
      });
      if (!pool.length) pool = E.POOL.filter(function (c) { return !c.deleted; });
      return pool;
    }
    function pickFoe(diff) {
      var pool = foePool(diff);
      if (!pool.length) return RENTAL;
      return pool[Math.floor(Math.random() * pool.length)];
    }

    /* ── 작은 연출들 ───────────────────────────────────────────────── */
    function log(msg) {
      var l = q('#btLog');
      if (!l) return;
      l.innerHTML = msg;
      l.classList.remove('pop');
      void l.offsetWidth;
      l.classList.add('pop');
    }
    function banner(msg, kind) {
      var b = q('#btBanner');
      if (!b) return;
      b.className = 'bt-banner' + (kind ? ' ' + kind : '');
      b.innerHTML = msg || '';
      if (!msg) return;
      b.classList.remove('is-on');
      void b.offsetWidth;
      b.classList.add('is-on');
    }
    function popup(sel, text, kind) {
      var host = q(sel);
      if (!host) return;
      var s = document.createElement('span');
      s.className = 'bt-pop ' + (kind || '');
      s.textContent = text;
      host.appendChild(s);
      setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1150);
    }
    function hit(sel) {
      var host = q(sel);
      if (!host) return;
      host.classList.remove('is-hit');
      void host.offsetWidth;
      host.classList.add('is-hit');
      setTimeout(function () { host.classList.remove('is-hit'); }, 560);
    }
    function dash(sel, cls, cb) {
      var host = q(sel);
      if (!host) { if (cb && S) cb(); return; }
      host.classList.remove('dash-up', 'dash-up-big', 'dash-down', 'dash-down-big');
      void host.offsetWidth;
      host.classList.add(cls);
      setTimeout(function () { if (cb && S) cb(); }, 200);
      setTimeout(function () { host.classList.remove(cls); }, 640);
    }
    function flashArena() {
      var a = q('#btArena');
      if (!a) return;
      a.classList.remove('is-flash');
      void a.offsetWidth;
      a.classList.add('is-flash');
      setTimeout(function () { a.classList.remove('is-flash'); }, 620);
    }

    /* ── 화면 — 출전 카드 · 난이도 선택 ─────────────────────────────── */
    function statLineHtml(st, pick) {
      var sk = skillOf(pick.card, pick.enhance);
      return '<span>' + ico('sword') + ' 공격 <b>' + st.atk + '</b></span><span>' + ico('shield') + ' 방어 <b>' + st.def + '</b></span><span>' + ico('heart') + ' HP <b>' + st.hp + '</b></span>' +
        '<span>' + ico('slider') + ' Lv.<b>' + (st.cardLv || st.level) + '</b></span>' +
        (st.enhance ? '<span class="bt-enh-line">' + ico('bolt') + ' 강화 <b>+' + st.enhance + '</b></span>' : '') +
        (st.sup ? '<span class="bt-sup-line">' + ico('warp') + ' <b>' + esc(st.sup.name) + '</b> +' + ico('heart') + fmt(st.sup.bonus.hp) + ' ' + ico('sword') + '+' + fmt(st.sup.bonus.atk) + ' ' + ico('shield') + '+' + fmt(st.sup.bonus.def) + (st.sup.bonus.match ? ' ✦' : '') + '</span>' : '') +
        (sk ? '<span class="bt-enh-line" style="color:#a8ffe6">' + ico('swirl') + ' <b>' + esc(sk.name) + '</b> · 기 ' + sk.cost + '</span>' : '');
    }
    function skillInfoHtml(pick) {
      var sk = skillOf(pick.card, pick.enhance);
      if (!sk) return '';
      return '<span aria-hidden="true">' + sk.icon + '</span><b>' + esc(sk.name) + '</b>' +
        '<span style="color:#8fd6c8">' + esc(sk.label) + '</span>' +
        '<span class="bsi-line">' + esc(sk.detail) + '</span>';
    }
    function renderPick() {
      if (!body) return;
      S = null;
      clearTimers();
      mounted = false;
      if (pickArtIO) { try { pickArtIO.disconnect(); } catch (e) {} pickArtIO = null; }
      var list = ownedCards();
      var gems = fmt(state.gems || 0);

      if (!list.length) selId = RENTAL.id;
      else if (!selId || (selId !== RENTAL.id && !(state.owned || {})[selId])) selId = list[0].id;

      var gridHtml = '';
      if (list.length) {
        gridHtml = list.map(function (c) {
          var skP = skillOf(c, enhLevel(c.id));
          return '<button class="pick-item' + (c.id === selId ? ' is-on' : '') + '" data-pick="' + esc(c.id) + '" type="button" style="--g:' + META[c.grade].color + '">' +
            '<span class="pick-art" data-art="' + esc(c.id) + '"></span>' +
            '<b class="pick-name">' + esc(c.name) + '</b>' +
            '<i class="pick-lv">' + c.grade + ' · Lv.' + cardLv(c.id) +
              (enhLevel(c.id) ? ' · ' + ico('bolt') + '+' + enhLevel(c.id) : '') + '</i>' +
            (skP ? '<span class="pick-skill" title="' + esc(skP.detail) + '">' + skP.icon + ' ' + esc(skP.name) + '</span>' : '') +
            roleBadgeHtml(c, 'sm') +
            '</button>';
        }).join('');
      }

      var st0 = cardStats(pickedCard().grade, pickedCard().owned, 1, pickedCard().enhance, pickedCard().card);
      var diffsHtml = Object.keys(DIFFS).map(function (k) {
        var d = DIFFS[k];
        return '<button class="diff-btn ' + k + '" data-diff="' + k + '" type="button">' +
          '<b>' + d.label + '</b><em>+' + d.reward + '<i class="jade" aria-hidden="true"></i></em><i>' + d.tip + '</i>' +
          '<span class="diff-foe">상대 ' + d.grades[0] + '~' + d.grades[d.grades.length - 1] + '</span>' +
          '</button>';
      }).join('');

      body.innerHTML =
        '<div class="bt-pick">' +
          '<div class="bt-pick-head">' +
            '<span class="bt-pick-icon">' + ico('gamepad') + '</span>' +
            '<div><h3>카드 배틀로 은하옥 벌기</h3>' +
            '<p>도감에 보유한 카드를 골라 출전하세요. <b>등급이 높고 중복 보유가 많을수록</b> HP·공격력·방어력이 강해집니다.</p></div>' +
          '</div>' +
          '<div class="bt-guide">' +
            '<b>' + ico('bulb') + ' 이렇게 해요</b>' +
            '<ol>' +
              '<li>뽑기로 카드를 모으면 <b>등급 · 중복(Lv)</b>만큼 더 강해져요.</li>' +
              '<li>' + ico('bolt') + ' <b>강공격 예고</b> → ' + ico('shield') + ' 막기(강공격 피해 60% 감소) / ' + ico('shield') + ' <b>철벽 자세</b> → ' + ico('sparkle') + ' 필살기(방어 관통) 아니면 ' + ico('sword') + ' 공격 · ' + ico('shield') + ' 막기는 피해 50~60% 감소 + 기 +10 (연속 막기 불가)</li>' +
              '<li>승리 보상 <b><i class="jade" aria-hidden="true"></i></b> → <b>160<i class="jade" aria-hidden="true"></i> = 티켓 1장</b> 교환 → 더 강한 카드!</li>' +
              '<li>' + ico('swirl') + ' <b>고유 스킬</b> = 카드마다 다른 능력(강타 · 화상 · 회복 · 보호막 · 약화 · 반격…) — 기(SP)를 모아 발동하고, ' + ico('bolt') + ' 강화하면 스킬 위력·지속 턴도 함께 올라가요!</li>' +
            '</ol>' +
          '</div>' +
          '<div class="bt-pick-gems">보유 <i class="jade" aria-hidden="true"></i> <b>' + gems + '</b></div>' +
          playStatHtml('battle') +
          (list.length
            ? '<p class="bt-pick-sub">내 카드 선택 <span>(' + list.length + '종 보유)</span></p>' +
              '<div class="pick-grid">' + gridHtml + '</div>'
            : '<div class="bt-rental">' +
                '<span class="bt-rental-card" data-art="' + RENTAL.id + '"></span>' +
                '<div><b>' + ico('practice') + ' 연습용 카드로 출전합니다</b>' +
                '<p>아직 보유한 카드가 없어요. 기본 연습용 카드(E)를 임시 대여해 드려요. 뽑기로 더 강한 카드를 모으면 배틀이 훨씬 유리해집니다!</p>' +
                '<button class="ghost-btn" id="btnGoGacha" type="button">' + ico('ticket') + ' 뽑기 하러 가기</button></div>' +
              '</div>') +
          '<div class="bt-stat-line" id="btStatLine">' + statLineHtml(st0, pickedCard()) + '</div>' +
          '<div class="bt-skillinfo" id="btSkillInfo">' + skillInfoHtml(pickedCard()) + '</div>' +
          '<div id="btSupSlot">' + supporterSlotHtml({ cls: 'bt-sup', cardId: pickedCard().card.id }) + '</div>' +
          '<p class="bt-pick-sub">난이도 선택 <span>이기면 즉시 은하옥 지급</span></p>' +
          '<div class="diff-grid">' + diffsHtml + '</div>' +
          '<p class="bt-tip">' + ico('bulb') + ' <b>이렇게 하면 이겨요</b> — ' + ico('bolt') + ' <b>강공격 예고</b>가 뜨면 다음 턴 ' + ico('shield') + ' 막기(피해 50~60% 감소 · 연속 막기 불가 — 다음 턴 재정비), ' + ico('shield') + ' <b>철벽 자세</b>에는 ' + ico('sparkle') + ' 필살기(방어 관통) 또는 ' + ico('sword') + ' 공격!<br>' + ico('sword') + ' 공격 = 기 +14 · ' + ico('shield') + ' 막기 = 기 +10 · ' + ico('sparkle') + ' 필살기 = 기 100%에서 발동(공격력 ×2.25)<br>보상은 <b>쉬움 +40 · 보통 +60 · 어려움 +200<i class="jade" aria-hidden="true"></i></b> — <b>160<i class="jade" aria-hidden="true"></i> = 티켓 1장</b>이에요. (쉬움 4승 = 1뽑)</p>' +
        '</div>';

      // 카드 아트 채우기 — 보유 카드가 많아도 끊기지 않도록 보이는 카드부터 지연 마운트
      var artHosts = qa('[data-art]');
      function fillPickArt(host) {
        if (!host || host.getAttribute('data-art-done') === '1') return;
        var id = host.dataset.art;
        var card = id === RENTAL.id ? RENTAL : E.BY_ID[id];
        if (!card) return;
        host.setAttribute('data-art-done', '1');
        host.innerHTML = '';
        host.appendChild(buildCard(card, {}));
      }
      if (window.IntersectionObserver && artHosts.length > 12) {
        var pre = artHosts.slice(0, 12);
        pre.forEach(fillPickArt);
        pickArtIO = new IntersectionObserver(function (entries) {
          entries.forEach(function (en) {
            if (!en.isIntersecting) return;
            fillPickArt(en.target);
            if (pickArtIO) pickArtIO.unobserve(en.target);
          });
        }, { root: null, rootMargin: '200px 0px' });
        artHosts.forEach(function (host, idx) { if (idx >= 12) pickArtIO.observe(host); });
      } else {
        artHosts.forEach(fillPickArt);
      }

      qa('[data-pick]').forEach(function (b) {
        b.addEventListener('click', function () {
          selId = b.dataset.pick;
          qa('[data-pick]').forEach(function (x) { x.classList.toggle('is-on', x === b); });
          var pc = pickedCard();
          var st = cardStats(pc.grade, pc.owned, 1, pc.enhance, pc.card);
          var line = q('#btStatLine');
          if (line) line.innerHTML = statLineHtml(st, pc);
          var info = q('#btSkillInfo');
          if (info) info.innerHTML = skillInfoHtml(pc);
          var supHost = q('#btSupSlot');
          if (supHost) { supHost.innerHTML = supporterSlotHtml({ cls: 'bt-sup', cardId: pc.card.id }); bindSupporterSlots(supHost); }
        });
      });
      var goGacha = q('#btnGoGacha');
      if (goGacha) goGacha.addEventListener('click', function () { closeModal(); });
      qa('[data-diff]').forEach(function (b) {
        b.addEventListener('click', function () { startBattle(b.dataset.diff); });
      });
      bindSupporterSlots(body);   // 🌠 파트너 장착 슬롯 클릭 연결 (배틀 준비 화면)
    }

    /* ── 화면 — 전투 ─────────────────────────────────────────────────── */
    function startBattle(diffKey) {
      if (pickArtIO) { try { pickArtIO.disconnect(); } catch (e) {} pickArtIO = null; }
      var d = DIFFS[diffKey] || DIFFS.easy;
      var mine = pickedCard();
      var ms = cardStats(mine.grade, mine.owned, 1, mine.enhance, mine.card);
      var foeCard = pickFoe(d);
      var fs = cardStats(foeCard.grade, 1, 1, 0, foeCard, true, 1);   // 상대에게는 내 파트너 보너스 · 내 카드 레벨을 주지 않음
      var foeHp = Math.max(1, Math.round(fs.hp * d.hpMul));
      var foeAtk = Math.max(1, Math.round(fs.atk * d.atkMul));

      S = {
        diff: d,
        over: false,
        busy: false,
        round: 1,
        dodgeNext: 0,               // ⭐ 적 다음 공격 1회 완전 무시 스택
        me: {
          card: mine.card, grade: mine.grade, name: mine.card.name, level: (ms.cardLv || ms.level), enhance: ms.enhance,
          hp: ms.hp, maxHp: ms.hp, atk: ms.atk, def: ms.def, sp: 0, sup: ms.sup || null,
          perk: limitPerkOf(mine.card), dupe: ms.enhance, revived: false, dodge: 0,
          guarding: false, guardCd: 0, guardedThisRound: false, rental: mine.rental, usedSkill: false,
          /* 🌀 고유 스킬 + 상태이상 */
          skill: skillOf(mine.card, ms.enhance),
          shield: 0, shieldT: 0, atkUp: null, defUp: null, weak: null, vuln: null, counter: null, dots: []
        },
        foe: {
          card: foeCard, grade: foeCard.grade, name: foeCard.name, hp: foeHp, maxHp: foeHp, atk: foeAtk, def: fs.def,
          charging: false, wall: false, wallCd: 1, frenzyStage: 0,
          /* 🌀 상대도 같은 카드의 고유 스킬을 씁니다 */
          skill: skillOf(foeCard, 0), sp: (d.skillSp || 20), skillCd: 0, spGain: (d.spGain || 12),
          shield: 0, shieldT: 0, atkUp: null, defUp: null, weak: null, vuln: null, counter: null, dots: []
        }
      };
      /* ✨ 중첩(강화) 해금 — +1강: 전투 개시 기 +25 · 최대 HP 12% 보호막 */
      if (ms.enhance >= 1) {
        S.me.sp = Math.min(100, 25);
        S.me.shield = Math.max(1, Math.round(ms.hp * 0.12));
        S.me.shieldT = 99;
      }
      renderArena();
      banner('배틀 시작!');
      if (window.Sound) window.Sound.battle.start();
      log(ico('sword') + ' ' + S.foe.name + ' 이(가) 나타났다!' +
        (S.foe.skill ? ' — 상대 고유 스킬 「' + S.foe.skill.name + '」 주의!' : ''));
      if (ms.enhance >= 1) log(ico('sparkle') + ' +' + ms.enhance + '강 해금 — 전투 개시 기 +25 · 보호막 ' + S.me.shield + ' (최대 HP 12%)');
      if (S.me.perk) log(ico('pickup') + ' 한정 SSS+ 특급 「' + S.me.perk.name + '」 — ' + S.me.perk.desc);
    }

    function renderArena() {
      if (!body || !S) return;
      clearTimers();
      mounted = true;
      body.innerHTML =
        '<div class="battle" id="btArena">' +
          '<div class="bt-topbar">' +
            '<span class="bt-diff-pill ' + S.diff.key + '">' + S.diff.label + '</span>' +
            '<span class="bt-reward-pill">승리 보상 <b>+' + S.diff.reward + '<i class="jade" aria-hidden="true"></i></b></span>' +
            '<button class="bt-quit" id="btQuit" type="button">나가기</button>' +
          '</div>' +
          '<div class="bt-row bt-foe" id="btFoe">' +
            '<span class="bt-portrait" id="btFoeCard"></span>' +
            '<div class="bt-info">' +
              '<div class="bt-name"><b>' + esc(S.foe.name) + '</b>' +
                '<span class="bt-grade ' + gradeClass(S.foe.grade) + '" style="--g:' + META[S.foe.grade].color + '">' + esc(S.foe.grade) + '</span></div>' +
              '<div class="bt-hpbar foe"><i id="btFoeHp"></i></div>' +
              '<div class="bt-hptxt" id="btFoeHpTxt"></div>' +
              '<div class="bt-chips" id="btFoeChips"></div>' +
            '</div>' +
          '</div>' +
          '<div class="bt-mid">' +
            '<div class="bt-banner" id="btBanner"></div>' +
            '<div class="bt-log" id="btLog"></div>' +
          '</div>' +
          '<div class="bt-row bt-me" id="btMe">' +
            '<span class="bt-portrait" id="btMeCard"></span>' +
            '<div class="bt-info">' +
              '<div class="bt-name"><b>' + esc(S.me.name) + '</b>' +
                '<span class="bt-grade ' + gradeClass(S.me.grade) + '" style="--g:' + META[S.me.grade].color + '">' + esc(S.me.grade) + '</span>' +
                '<em class="bt-lv">Lv.' + S.me.level + (S.me.enhance ? ' · ' + ico('bolt') + '+' + S.me.enhance : '') + (S.me.rental ? ' · 대여' : '') + '</em>' +
                (S.me.sup ? '<span class="bt-sup-chip" title="' + esc(S.me.sup.name) + ' · 보너스 HP+' + fmt(S.me.sup.bonus.hp) + ' 공+' + fmt(S.me.sup.bonus.atk) + ' 방+' + fmt(S.me.sup.bonus.def) + '">' + ico('warp') + ' ' + esc(S.me.sup.name) + '</span>' : '') + '</div>' +
              '<div class="bt-hpbar"><i id="btMeHp"></i></div>' +
              '<div class="bt-hptxt" id="btMeHpTxt"></div>' +
              '<div class="bt-spbar"><i id="btMeSp"></i><span id="btMeSpTxt">기 0%</span></div>' +
              '<div class="bt-chips" id="btMeChips"></div>' +
            '</div>' +
          '</div>' +
          '<div class="bt-skillinfo" id="btSkillInfo"></div>' +
          '<div class="bt-actions">' +
            '<button class="bt-btn atk" id="btAtk" type="button">' + ico('sword') + ' 공격하기</button>' +
            '<button class="bt-btn guard" id="btGuard" type="button">' + ico('shield') + ' 막기</button>' +
            '<button class="bt-btn skill" id="btSkill" type="button" disabled>' + ico('swirl') + ' 스킬</button>' +
            '<button class="bt-btn sp" id="btSp" type="button" disabled>' + ico('sparkle') + ' 필살기</button>' +
          '</div>' +
          '<p class="bt-tip">' + ico('sword') + ' 공격 = 기 +14 · ' + ico('shield') + ' 막기 = 피해 50~60% 감소 · 연속 막기 불가 (다음 턴 ' + ico('hourglass') + ' 막기 재정비) · ' + ico('sparkle') + ' 필살기(공격력 ×2.25) = 기 100%에서 발동<br>' +
          ico('swirl') + ' <b>고유 스킬</b> = 기 40~80% 소모 · 카드마다 다른 능력(강타 · 화상 · 회복 · 보호막 · 약화 · 반격…) · ' + ico('bolt') + ' 강화하면 위력과 지속 턴이 올라가요<br>' +
          ico('bolt') + ' 강공격 예고 → ' + ico('shield') + ' 막기(강공격 피해 60%↓ + 카운터) · ' + ico('shield') + ' 철벽 자세 → ' + ico('sparkle') + ' 필살기(관통) 또는 ' + ico('sword') + ' 공격<br>' +
          ico('shield') + ' 막기는 기 +10 · 완벽 방어 카운터 기 +8 · 지속 피해(화상 · 출혈 · 중독)는 턴 종료에 들어옵니다</p>' +
        '</div>' +
        '<div class="bt-over" id="btOver" hidden></div>';

      var meHost = q('#btMeCard'), foeHost = q('#btFoeCard');
      meHost.appendChild(buildCard(S.me.card, { cardLv: S.me.level }));
      foeHost.appendChild(buildCard(S.foe.card, {}));

      refreshBars();

      var skInfo = q('#btSkillInfo');
      if (skInfo) skInfo.innerHTML = skillInfoHtml({ card: S.me.card, enhance: S.me.enhance });

      q('#btAtk').addEventListener('click', function () { act('attack'); });
      q('#btGuard').addEventListener('click', function () { act('guard'); });
      q('#btSkill').addEventListener('click', function () { act('skill'); });
      q('#btSp').addEventListener('click', function () { act('special'); });
      q('#btQuit').addEventListener('click', function () {
        teardown();
        renderPick();
      });
    }

    /** 🌀 상태이상 뱃지 (보호막 · 버프 · 디버프 · 지속 피해) */
    function statusChipsHtml(u) {
      var out = '';
      if (u.shield > 0) out += '<span class="bt-chip shield">' + ico('shield') + ' 보호막 ' + u.shield + (u.shieldT && u.shieldT < 90 ? ' · ' + u.shieldT + '턴' : '') + '</span>';
      if (u.dodge > 0) out += '<span class="bt-chip buff">' + ico('pickup') + ' 공격 무시 ' + u.dodge + '회</span>';
      if (u.atkUp) out += '<span class="bt-chip buff">' + ico('sword') + ' 공격 +' + u.atkUp.p + '% · ' + u.atkUp.t + '턴</span>';
      if (u.defUp) out += '<span class="bt-chip buff">' + ico('wall') + ' 방어 +' + u.defUp.p + '% · ' + u.defUp.t + '턴</span>';
      if (u.weak) out += '<span class="bt-chip debuff">' + ico('debuff') + ' 공격 -' + u.weak.p + '% · ' + u.weak.t + '턴</span>';
      if (u.vuln) out += '<span class="bt-chip debuff">' + ico('target') + ' 받피해 +' + u.vuln.p + '% · ' + u.vuln.t + '턴</span>';
      if (u.counter) out += '<span class="bt-chip counter">' + ico('counter') + ' 반격 ' + u.counter.p + '% · ' + u.counter.t + '턴</span>';
      (u.dots || []).forEach(function (d) {
        var ic = d.k === 'burn' ? ico('fire') : (d.k === 'bleed' ? ico('droplet') : ico('poison'));
        var nm = d.k === 'burn' ? '화상' : (d.k === 'bleed' ? '출혈' : '중독');
        out += '<span class="bt-chip dot">' + ic + ' ' + nm + ' ' + d.dmg + ' · ' + d.turns + '턴</span>';
      });
      return out;
    }

    function refreshBars() {
      if (!S || !body) return;
      var fPct = Math.max(0, S.foe.hp / S.foe.maxHp * 100);
      var mPct = Math.max(0, S.me.hp / S.me.maxHp * 100);
      var fHp = q('#btFoeHp'), mHp = q('#btMeHp'), spEl = q('#btMeSp');
      if (fHp) { fHp.style.width = fPct + '%'; fHp.className = fPct <= 25 ? 'low' : (fPct <= 55 ? 'mid' : ''); }
      if (mHp) { mHp.style.width = mPct + '%'; mHp.className = mPct <= 25 ? 'low' : (mPct <= 55 ? 'mid' : ''); }
      var fTxt = q('#btFoeHpTxt'); if (fTxt) fTxt.textContent = 'HP ' + S.foe.hp + ' / ' + S.foe.maxHp;
      var mTxt = q('#btMeHpTxt'); if (mTxt) mTxt.textContent = 'HP ' + S.me.hp + ' / ' + S.me.maxHp;
      if (spEl) spEl.style.width = S.me.sp + '%';
      var spTxt = q('#btMeSpTxt'); if (spTxt) spTxt.textContent = '기 ' + S.me.sp + '%';
      var chips = q('#btFoeChips');
      if (chips) {
        chips.innerHTML = (S.foe.thinking ? '<span class="bt-chip thinking">' + ico('hourglass') + ' 적 행동 중…</span>' : '') +
          (S.foe.charging ? '<span class="bt-chip warn">' + ico('bolt') + ' 기 모으는 중 — 다음 턴 강공격!</span>' : '') +
          (S.foe.wall ? '<span class="bt-chip wall">' + ico('shield') + ' 철벽 자세 — 일반 공격 60%↓</span>' : '') +
          statusChipsHtml(S.foe) +
          '<span class="bt-chip muted">공격 ' + effAtk(S.foe) + ' · 방어 ' + S.foe.def + '</span>';
      }
      var mchips = q('#btMeChips');
      if (mchips) {
        mchips.innerHTML = (S.me.guarding ? '<span class="bt-chip guard">' + ico('shield') + ' 방어 태세</span>' : '') +
          (S.me.guardCd > 0 && !S.me.guarding ? '<span class="bt-chip muted">' + ico('hourglass') + ' 막기 재정비 ' + S.me.guardCd + '턴</span>' : '') +
          statusChipsHtml(S.me);
      }
      var skillBtn = q('#btSkill');
      if (skillBtn) {
        var sk = S.me.skill;
        var canSk = !!(sk && S.me.sp >= sk.cost);
        skillBtn.innerHTML = sk
          ? sk.icon + ' ' + esc(sk.name.length > 9 ? sk.name.slice(0, 9) + '…' : sk.name) +
            '<small>기 ' + sk.cost + ' · ' + (canSk ? '발동 가능!' : '기 부족') + '</small>'
          : ico('swirl') + ' 스킬';
        skillBtn.disabled = S.busy || S.over || !canSk;
        skillBtn.classList.toggle('ready', canSk && !S.busy && !S.over);
      }
      var spBtn = q('#btSp');
      if (spBtn) {
        niText(spBtn, '✨ 필살기 ' + S.me.sp + '%');
        spBtn.disabled = S.busy || S.over || S.me.sp < 100;
        spBtn.classList.toggle('ready', S.me.sp >= 100 && !S.busy && !S.over);
      }
      var atkBtn = q('#btAtk'), defBtn = q('#btGuard');
      if (atkBtn) atkBtn.disabled = S.busy || S.over;
      if (defBtn) {
        var guardCool = S.me.guardCd > 0;
        niText(defBtn, guardCool ? '⏳ 막기 재정비 ' + S.me.guardCd + '턴' : '🛡️ 막기');
        defBtn.disabled = S.busy || S.over || guardCool;
      }
      var arena = q('#btArena');
      if (arena) arena.classList.toggle('guarding', !!S.me.guarding);
    }

    /** 피해량 — 방어력은 비율 경감 (100/(100+def)) */
    function rollDmg(atk, def) {
      var v = atk * (0.9 + Math.random() * 0.2) * (100 / (100 + Math.max(0, def)));
      return Math.max(1, Math.round(v));
    }

    /* ── 🌀 고유 스킬 · 상태이상 공통 계산 ──────────────────────────── */
    function effAtk(u) {
      var v = u.atk;
      if (u.atkUp) v *= (1 + u.atkUp.p / 100);
      if (u.weak) v *= (1 - u.weak.p / 100);
      return Math.max(1, Math.round(v));
    }
    function effDef(u, pierceFrac) {
      var d = u.def;
      if (u.defUp) d *= (1 + u.defUp.p / 100);
      if (pierceFrac) d *= (1 - pierceFrac);
      return Math.max(0, Math.round(d));
    }
    /** 보호막이 먼저 흡수 → 남은 피해 반환 */
    function absorbDmg(u, dmg) {
      if (u.shield > 0) {
        var a = Math.min(u.shield, dmg);
        u.shield -= a;
        dmg -= a;
        if (u.shield <= 0) { u.shield = 0; u.shieldT = 0; }
        return { dmg: Math.max(0, dmg), absorbed: a };
      }
      return { dmg: Math.max(0, dmg), absorbed: 0 };
    }
    /** 🎯 받는 피해 증가 → 보호막 → HP */
    function strikeFoe(raw, opts) {
      opts = opts || {};
      var inc = S.foe.vuln ? Math.round(raw * (1 + S.foe.vuln.p / 100)) : raw;
      var res = absorbDmg(S.foe, inc);
      S.foe.hp = Math.max(0, S.foe.hp - res.dmg);
      hit('#btFoe');
      if (res.absorbed) popup('#btFoe', ico('shield') + ' ' + res.absorbed, 'block');
      if (res.dmg) popup('#btFoe', '-' + res.dmg, opts.kind || 'dmg');
      refreshBars();
      return res;
    }
    function strikeMe(raw, opts) {
      opts = opts || {};
      /* ⭐ 완전 무시(무적) — 적의 다음 공격 1회를 통째로 흘려보냅니다 */
      if (S.me.dodge > 0 && !opts.noDodge) {
        S.me.dodge -= 1;
        banner(ico('pickup') + ' 공격 완전 무시!', 'perfect');
        popup('#btMe', ico('pickup') + ' 무시', 'block');
        log(ico('pickup') + ' 특급/중첩 효과 — 적의 공격을 완전히 무시했다!');
        refreshBars();
        return { dmg: 0, absorbed: 0, dodged: true };
      }
      var inc = S.me.vuln ? Math.round(raw * (1 + S.me.vuln.p / 100)) : raw;
      var res = absorbDmg(S.me, inc);
      var fatal = res.dmg > 0 && S.me.hp - res.dmg <= 0;
      /* ✨ +6강 불사 부활 — HP 0 순간 1회 HP 15%로 부활 + 기 50 */
      if (fatal && S.me.dupe >= 6 && !S.me.revived) {
        S.me.revived = true;
        S.me.shield = 0; S.me.shieldT = 0;
        S.me.hp = Math.max(1, Math.round(S.me.maxHp * 0.15));
        S.me.sp = Math.min(100, 50);
        banner(ico('orb') + ' 불사 부활!!', 'perfect');
        log(ico('sparkle') + ' +6강 해금 — 치명적 피해에서 1회 부활! HP 15% · 기 50');
        refreshBars();
        return { dmg: res.dmg, absorbed: res.absorbed, revived: true };
      }
      S.me.hp = Math.max(0, S.me.hp - res.dmg);
      hit('#btMe');
      if (res.absorbed) popup('#btMe', ico('shield') + ' ' + res.absorbed, 'block');
      if (res.dmg) popup('#btMe', '-' + res.dmg, opts.kind || 'dmg');
      /* ⭐ 피해 반사 — 받은 피해의 일부를 적에게 되돌립니다 */
      var refl = S.me.perk && S.me.perk.perk ? S.me.perk.perk.reflect : 0;
      if (refl && res.dmg > 0 && S.foe.hp > 0) {
        var rd = Math.max(1, Math.round(res.dmg * refl));
        S.foe.hp = Math.max(0, S.foe.hp - rd);
        popup('#btFoe', '-' + rd, 'crit');
        log(ico('pickup') + ' 특급 효과 — 받은 피해의 ' + Math.round(refl * 100) + '%(' + rd + ')를 되돌려줬다!');
      }
      refreshBars();
      return res;
    }
    function healMe(n) {
      var before = S.me.hp;
      S.me.hp = Math.min(S.me.maxHp, S.me.hp + Math.max(0, Math.round(n)));
      var got = S.me.hp - before;
      if (got > 0) popup('#btMe', '+' + got, 'heal');
      refreshBars();
      return got;
    }
    function healFoe(n) {
      var before = S.foe.hp;
      S.foe.hp = Math.min(S.foe.maxHp, S.foe.hp + Math.max(0, Math.round(n)));
      var got = S.foe.hp - before;
      if (got > 0) popup('#btFoe', '+' + got, 'heal');
      refreshBars();
      return got;
    }
    /** 지속 피해 등록 — 공격력/최대 HP 기준으로 턴당 피해를 미리 계산 */
    function addDot(target, dot, source) {
      if (!target || !dot) return;
      var per = dot.maxHp
        ? Math.max(1, Math.round(target.maxHp * dot.p / 100))
        : Math.max(1, Math.round(effAtk(source || S.me) * dot.p / 100));
      target.dots = target.dots || [];
      target.dots.push({ k: dot.k, dmg: per, turns: Math.max(1, dot.turns || 1) });
      refreshBars();
    }
    function dotName(k) { return k === 'burn' ? '화상' : (k === 'bleed' ? '출혈' : '중독'); }
    function dotIcon(k) { return k === 'burn' ? ico('fire') : (k === 'bleed' ? ico('droplet') : ico('poison')); }
    /** ↩️ 반격 태세 — 공격받으면 공격력의 p% 반격 (반격 피해는 다시 반격을 유발하지 않음) */
    function counterFrom(who, amount) {
      var u = who === 'me' ? S.me : S.foe;
      if (!u.counter) return 0;
      var dmg = Math.max(1, Math.round(amount * u.counter.p / 100));
      if (who === 'me') { strikeFoe(dmg, { kind: 'crit' }); } else { strikeMe(dmg, { kind: 'crit' }); }
      return dmg;
    }

    function act(kind) {
      if (!S || S.over || S.busy) return;
      if (kind === 'special' && S.me.sp < 100) return;
      if (kind === 'guard' && S.me.guardCd > 0) return;
      if (kind === 'skill' && (!S.me.skill || S.me.sp < S.me.skill.cost)) return;
      S.busy = true;
      refreshBars();

      if (kind === 'attack') {
        if (window.Sound) window.Sound.battle.attack();
        var walled = S.foe.wall;
        var dmg = rollDmg(effAtk(S.me), effDef(S.foe));
        if (walled) dmg = Math.max(1, Math.round(dmg * 0.4));
        S.me.sp = Math.min(100, S.me.sp + 14);
        log(ico('sword') + ' 내 공격!');
        dash('#btMe', 'dash-up', function () {
          var res = strikeFoe(dmg, { kind: walled ? 'block' : 'dmg' });
          if (window.Sound) window.Sound.battle.hit();
          var extra = res.absorbed ? ' (' + ico('shield') + ' 보호막 ' + res.absorbed + ' 흡수)' : '';
          log(walled
            ? ico('shield') + ' 철벽 자세에 막혔다! ' + res.dmg + ' 피해만' + extra + ' (일반 공격 60% 감소 · ' + ico('sparkle') + ' 필살기는 관통!)'
            : ico('sword') + ' ' + res.dmg + ' 피해를 입혔다!' + extra + ' (기 +14)');
          if (S.foe.counter && S.foe.hp > 0) {
            var ct1 = counterFrom('foe', res.dmg);
            if (ct1) log(ico('counter') + ' ' + S.foe.name + '의 반격! ' + ct1 + ' 피해');
          }
          refreshBars();
          T(afterPlayer, 600);
        });
        return;
      }

      if (kind === 'guard') {
        if (window.Sound) window.Sound.battle.guard();
        S.me.guarding = true;
        S.me.guardedThisRound = true;
        S.me.guardCd = 1;
        S.me.sp = Math.min(100, S.me.sp + 10);
        banner(ico('shield') + ' 막기 태세!', 'guard');
        popup('#btMe', ico('shield') + ' 방어', 'block');
        log(ico('shield') + ' 방어 태세 · 이번 턴 피해 50~60% 감소 (일반 50% · 강공격 60%) · 기 +10 · 다음 턴 막기 재정비');
        refreshBars();
        T(afterPlayer, 520);
        return;
      }

      /* 🌀 고유 스킬 — 카드마다 다른 능력 발동 (기 소모) */
      if (kind === 'skill') {
        var sk = S.me.skill;
        var fx = sk.fx;
        S.me.usedSkill = true;
        S.me.sp = Math.max(0, S.me.sp - sk.cost);
        flashArena();
        if (window.Sound) window.Sound.battle.special();
        banner(ico('swirl') + ' ' + sk.name + '!', 'skill');
        log(ico('swirl') + ' 고유 스킬 「' + sk.name + '」 발동! (' + sk.detail + ')');
        dash('#btMe', 'dash-up-big', function () {
          /* ① 피해 */
          if (fx.dmgPct) {
            var pp = (S.me.perk && S.me.perk.perk) || {};
            var rawS = effAtk(S.me) * fx.dmgPct / 100;
            var sdef = effDef(S.foe, ((fx.pierce || 0) + (pp.pierce || 0)));
            var sdmg = rollDmg(rawS, sdef);
            if (pp.crit) sdmg = Math.round(sdmg * 1.5);
            if (S.foe.wall && !fx.pierce && !pp.pierce) sdmg = Math.max(1, Math.round(sdmg * 0.4));
            var sres = strikeFoe(sdmg, { kind: (fx.pierce || pp.crit) ? 'crit' : 'dmg' });
            if (pp.leech && sres.dmg > 0) {
              var pl = healMe(sres.dmg * pp.leech);
              if (pl) log(ico('pickup') + ' 특급 효과 — 가한 피해의 ' + Math.round(pp.leech * 100) + '%(' + pl + ')를 회복');
            }
            if (window.Sound) window.Sound.battle.hit();
            log(fx.pierce
              ? ico('dagger') + ' 방어를 뚫고 ' + sres.dmg + ' 피해!' + (sres.absorbed ? ' (보호막 ' + sres.absorbed + ' 흡수)' : '')
              : ico('impact') + ' ' + sres.dmg + ' 피해!' + (sres.absorbed ? ' (' + ico('shield') + ' 보호막 ' + sres.absorbed + ' 흡수)' : ''));
            if (fx.healFromDmg && sres.dmg > 0) {
              var hl = healMe(sres.dmg * fx.healFromDmg);
              if (hl) log(ico('blood') + ' 흡혈 — 가한 피해의 ' + Math.round(fx.healFromDmg * 100) + '%인 ' + hl + ' HP 회복');
            }
          }
          /* ② 회복 · 보호막 · 기 충전 */
          if (fx.healPct) {
            var hv = healMe(S.me.maxHp * fx.healPct / 100);
            if (hv) log(ico('heal') + ' 최대 HP의 ' + fx.healPct + '%인 ' + hv + ' HP 회복');
          }
          if (fx.shieldPct) {
            var sv = Math.max(1, Math.round(S.me.maxHp * fx.shieldPct / 100));
            S.me.shield += sv;
            S.me.shieldT = Math.max(S.me.shieldT || 0, fx.shieldTurns || 2);
            popup('#btMe', ico('shield') + ' +' + sv, 'shield');
            log(ico('shield') + ' 보호막 ' + sv + ' 생성 (' + S.me.shieldT + '턴 · 피해를 먼저 흡수)');
          }
          if (fx.spGain) {
            S.me.sp = Math.min(100, S.me.sp + fx.spGain);
            popup('#btMe', ico('swirl') + ' +' + fx.spGain, 'buff');
            log(ico('swirl') + ' 기(SP) +' + fx.spGain + ' 충전');
          }
          /* ③ 버프 · 디버프 */
          if (fx.atkUp) { S.me.atkUp = { p: Math.max(fx.atkUp.p, S.me.atkUp ? S.me.atkUp.p : 0), t: fx.atkUp.turns }; log(ico('sword') + ' 내 공격력 +' + fx.atkUp.p + '% (' + fx.atkUp.turns + '턴)'); }
          if (fx.defUp) { S.me.defUp = { p: Math.max(fx.defUp.p, S.me.defUp ? S.me.defUp.p : 0), t: fx.defUp.turns }; log(ico('wall') + ' 내 방어력 +' + fx.defUp.p + '% (' + fx.defUp.turns + '턴)'); }
          if (fx.weak) { S.foe.weak = { p: Math.max(fx.weak.p, S.foe.weak ? S.foe.weak.p : 0), t: fx.weak.turns }; popup('#btFoe', ico('debuff') + ' -' + fx.weak.p + '%', 'buff'); log(ico('debuff') + ' 적 공격력 -' + fx.weak.p + '% (' + fx.weak.turns + '턴)'); }
          if (fx.vuln) { S.foe.vuln = { p: Math.max(fx.vuln.p, S.foe.vuln ? S.foe.vuln.p : 0), t: fx.vuln.turns }; popup('#btFoe', ico('target') + ' +' + fx.vuln.p + '%', 'dmg'); log(ico('target') + ' 적이 받는 피해 +' + fx.vuln.p + '% (' + fx.vuln.turns + '턴)'); }
          if (fx.counter) { S.me.counter = { p: fx.counter.p, t: fx.counter.turns }; log(ico('counter') + ' 반격 태세 — ' + fx.counter.turns + '턴간 피격 시 공격력의 ' + fx.counter.p + '% 반격'); }
          if (fx.dot) {
            addDot(S.foe, fx.dot, S.me);
            log(dotIcon(fx.dot.k) + ' 적에게 ' + dotName(fx.dot.k) + ' ' + fx.dot.turns + '턴 부여!');
          }
          /* ⭐ 한정 특급 · ✨ +2강 — 스킬 사용 후 적의 다음 공격 1회 완전 무시 */
          var ignoreNext = (S.me.perk && S.me.perk.perk && S.me.perk.perk.ignoreNext) || (S.me.dupe >= 2);
          if (ignoreNext) {
            S.me.dodge = Math.max(S.me.dodge || 0, 1);
            popup('#btMe', ico('pickup') + ' 무적', 'buff');
            log(ico('pickup') + ' 스킬 후 무적 — 적의 다음 공격을 1회 완전 무시합니다');
          }
          /* 상대 반격 태세 */
          if (S.foe.counter && S.foe.hp > 0) {
            var ct2 = counterFrom('foe', Math.max(1, Math.round(effAtk(S.me) * 0.3)));
            if (ct2) log(ico('counter') + ' ' + S.foe.name + '의 반격! ' + ct2 + ' 피해');
          }
          refreshBars();
          T(afterPlayer, 700);
        });
        return;
      }

      // ✨ 필살기 — 기 100% 소모, 철벽 자세를 관통하는 강력한 일격
      var pierce = S.foe.wall;
      var sd = rollDmg(effAtk(S.me) * 2.25, effDef(S.foe));
      if (pierce) sd = Math.round(sd * 1.15);
      S.me.sp = 0;
      flashArena();
      if (window.Sound) window.Sound.battle.special();
      banner(pierce ? ico('sparkle') + ' 방어 관통 필살기!!' : ico('sparkle') + ' ' + S.me.grade + ' 필살기!!', 'special');
      log(ico('sparkle') + ' 필살기 발동!');
      dash('#btMe', 'dash-up-big', function () {
        var pres = strikeFoe(sd, { kind: 'crit' });
        if (window.Sound) window.Sound.battle.hit();
        log(pierce ? ico('sparkle') + ' 철벽을 뚫고 ' + pres.dmg + ' 피해!' : ico('sparkle') + ' 필살기 강타! ' + pres.dmg + ' 피해!');
        if (S.foe.counter && S.foe.hp > 0) {
          var ct3 = counterFrom('foe', pres.dmg);
          if (ct3) log(ico('counter') + ' ' + S.foe.name + '의 반격! ' + ct3 + ' 피해');
        }
        refreshBars();
        T(afterPlayer, 680);
      });
    }

    function afterPlayer() {
      if (!S || S.over) return;
      if (S.foe.hp <= 0) { win(); return; }
      /* ⏳ 적 행동 텀 — 한눈에 따라갈 수 있도록 넉넉히 (800~950ms) */
      S.foe.thinking = true;
      refreshBars();
      T(enemyTurn, 800 + Math.random() * 150);
    }

    function enemyTurn() {
      if (!S || S.over) return;
      S.foe.thinking = false;
      var guarded = S.me.guarding;
      var d = S.diff;
      S.foe.wall = false;          // 철벽 자세는 플레이어의 다음 턴 한 번만 유지

      /* 🌀 상대 고유 스킬 — 기가 차면 강공격 예고보다 먼저 스킬을 쓴다 */
      if (!S.foe.charging && S.foe.skill && S.foe.skillCd <= 0 && S.foe.sp >= S.foe.skill.cost) {
        foeSkill(guarded);
        return;
      }

      // ① 예고된 강공격 발동 (2.2~2.5배)
      if (S.foe.charging) {
        var mult = (d.chargeMul || 2.2) + Math.random() * 0.25;
        var raw = rollDmg(effAtk(S.foe) * mult, effDef(S.me));
        var dmg = guarded ? Math.max(1, Math.round(raw * 0.4)) : raw;
        S.foe.charging = false;
        banner(guarded ? ico('shield') + ' 완벽 방어!!' : ico('impact') + ' 적의 강공격!!', guarded ? 'perfect' : 'warn');
        if (window.Sound) { if (guarded) window.Sound.battle.counter(); }
        refreshBars();
        dash('#btFoe', 'dash-down-big', function () {
          var cr = strikeMe(dmg, { kind: guarded ? 'block' : 'dmg' });
          refreshBars();
          if (S.me.counter && S.me.hp > 0) {
            var ct0 = counterFrom('me', cr.dmg);
            if (ct0) log(ico('counter') + ' 반격 태세 — ' + ct0 + ' 피해를 되돌려줬다!');
          }
          if (guarded) {
            var cd = Math.max(1, Math.round(S.me.atk * 0.75 * 0.5));
            S.me.sp = Math.min(100, S.me.sp + 8);
            log(ico('shield') + ' 완벽 방어! 피해 ' + dmg + '만 받고 반격 준비');
            T(function () {
              if (!S || S.over) return;
              S.foe.hp = Math.max(0, S.foe.hp - cd);
              hit('#btFoe');
              popup('#btFoe', '-' + cd, 'crit');
              log(ico('shield') + ' 완벽 방어 → 카운터 ' + cd + ' 피해! (기 +8)');
              refreshBars();
              T(endRound, 660);
            }, 400);
            return;
          }
          log(ico('impact') + ' 적의 강공격 적중! ' + dmg + ' 피해 — 다음엔 ' + ico('shield') + ' 막기!');
          T(endRound, 840);
        });
        return;
      }

      // ② 광폭화 + 흡수 (보통·어려움 · HP 50% 이하 1회 / 어려움은 HP 25% 이하에서 한 번 더)
      if (d.patterns && d.frenzy && S.foe.frenzyStage < 1 && S.foe.hp <= S.foe.maxHp * 0.5) {
        S.foe.frenzyStage = 1;
        S.foe.atk = Math.round(S.foe.atk * 1.35);
        var heal = Math.max(1, Math.round(S.foe.maxHp * 0.1));
        S.foe.hp = Math.min(S.foe.maxHp, S.foe.hp + heal);
        popup('#btFoe', '+' + heal, 'heal');
        banner(ico('anger') + ' 적이 광폭화 + 체력 흡수!', 'warn');
        if (window.Sound) window.Sound.battle.charge();
        log(ico('anger') + ' 적이 광폭화하고 체력을 흡수했다! (공격 ' + S.foe.atk + ' · HP +' + heal + ')');
        refreshBars();
        T(endRound, 860);
        return;
      }
      if (d.patterns && d.frenzy === 'two' && S.foe.frenzyStage < 2 && S.foe.hp <= S.foe.maxHp * 0.25) {
        S.foe.frenzyStage = 2;
        S.foe.atk = Math.round(S.foe.atk * 1.25);
        var heal2 = Math.max(1, Math.round(S.foe.maxHp * 0.08));
        S.foe.hp = Math.min(S.foe.maxHp, S.foe.hp + heal2);
        popup('#btFoe', '+' + heal2, 'heal');
        banner(ico('anger') + ' 적이 한 번 더 광폭화!', 'warn');
        if (window.Sound) window.Sound.battle.charge();
        log(ico('anger') + ' 적이 다시 광폭화했다! (공격 ' + S.foe.atk + ' · HP +' + heal2 + ')');
        refreshBars();
        T(endRound, 860);
        return;
      }

      // ③ 다음 턴 예고 — 강공격(3라운드마다) / 철벽 자세
      if (S.round % 3 === 0) {
        S.foe.charging = true;
        banner(ico('bolt') + ' 적이 기를 모으고 있다!', 'warn');
        if (window.Sound) window.Sound.battle.charge();
        log(ico('bolt') + ' 다음 턴 강공격! ' + ico('shield') + ' 막기로 받아치면 피해 60% 경감 + 카운터!');
        refreshBars();
        T(endRound, 840);
        return;
      }
      if (d.patterns) {
        if (S.foe.wallCd > 0) S.foe.wallCd -= 1;
        if (S.foe.wallCd === 0 && Math.random() < d.wallChance) {
          S.foe.wall = true;
          S.foe.wallCd = 2;
          banner(ico('shield') + ' 적이 방어 태세를 취했다!', 'guard');
          if (window.Sound) window.Sound.battle.wall();
          log(ico('shield') + ' 철벽 자세 — 다음 일반 공격 피해 60% 감소 (' + ico('sparkle') + ' 필살기는 관통 · ' + ico('sword') + ' 공격으로 기 +14)');
          refreshBars();
          T(function () { if (S && !S.over) basicAttack(guarded, ico('shield') + ' 철벽을 세우고 공격!'); }, 420);
          return;
        }
      }

      basicAttack(guarded);
    }

    /** 일반 공격 */
    function basicAttack(guarded, note) {
      var nd = rollDmg(effAtk(S.foe), effDef(S.me));
      if (guarded) nd = Math.max(1, Math.round(nd * 0.5));
      dash('#btFoe', 'dash-down', function () {
        var br = strikeMe(nd, { kind: guarded ? 'block' : 'dmg' });
        if (window.Sound) window.Sound.battle.damage();
        log(guarded ? ico('shield') + ' 막기 성공! ' + br.dmg + ' 피해만 받았다 (피해 50% 감소)' : (note || ico('ogre') + ' 적의 공격!') + ' ' + br.dmg + ' 피해');
        if (S.me.counter && S.me.hp > 0) {
          var ct = counterFrom('me', br.dmg);
          if (ct) log(ico('counter') + ' 반격 태세 — ' + ct + ' 피해를 되돌려줬다!');
        }
        refreshBars();
        T(endRound, 680);
      });
    }

    /** 🌀 상대 고유 스킬 발동 — 내 카드와 같은 스킬 체계(공격 · 회복 · 보호막 · 디버프 · 지속 피해) */
    function foeSkill(guarded) {
      var sk = S.foe.skill, fx = sk.fx;
      var sm = S.diff.skillMul || 1;      // 난이도별 적 고유 스킬 계수 (쉬움 1.0 · 보통 1.25 · 어려움 1.5)
      S.foe.sp = 0;
      S.foe.skillCd = 3;
      banner(ico('swirl') + ' 적의 「' + sk.name + '」!', 'skill');
      log(ico('swirl') + ' ' + S.foe.name + '의 고유 스킬 「' + sk.name + '」 발동! (' + sk.detail + ')');
      if (window.Sound) window.Sound.battle.special();
      dash('#btFoe', 'dash-down-big', function () {
        if (fx.dmgPct) {
          var raw = rollDmg(effAtk(S.foe) * fx.dmgPct * sm / 100, effDef(S.me, fx.pierce || 0));
          if (guarded && !fx.pierce) raw = Math.max(1, Math.round(raw * 0.5));
          var res = strikeMe(raw, { kind: fx.pierce ? 'crit' : 'dmg' });
          if (window.Sound) window.Sound.battle.damage();
          log(ico('impact') + ' 「' + sk.name + '」에 ' + res.dmg + ' 피해!' + (res.absorbed ? ' (' + ico('shield') + ' 보호막 ' + res.absorbed + ' 흡수)' : ''));
          if (S.me.counter && S.me.hp > 0) {
            var ctb = counterFrom('me', res.dmg);
            if (ctb) log(ico('counter') + ' 반격 태세 — ' + ctb + ' 피해를 되돌려줬다!');
          }
          if (fx.healFromDmg && res.dmg > 0) healFoe(res.dmg * fx.healFromDmg * sm);
        }
        if (fx.healPct) healFoe(S.foe.maxHp * fx.healPct * sm / 100);
        if (fx.shieldPct) {
          var sv = Math.max(1, Math.round(S.foe.maxHp * fx.shieldPct * sm / 100));
          S.foe.shield += sv;
          S.foe.shieldT = Math.max(S.foe.shieldT || 0, fx.shieldTurns || 2);
          popup('#btFoe', ico('shield') + ' +' + sv, 'shield');
          log(ico('shield') + ' ' + S.foe.name + '이 보호막 ' + sv + '을 펼쳤다');
        }
        if (fx.atkUp) { S.foe.atkUp = { p: Math.max(fx.atkUp.p, S.foe.atkUp ? S.foe.atkUp.p : 0), t: fx.atkUp.turns }; log(ico('sword') + ' 적 공격력 +' + fx.atkUp.p + '% (' + fx.atkUp.turns + '턴)'); }
        if (fx.defUp) { S.foe.defUp = { p: Math.max(fx.defUp.p, S.foe.defUp ? S.foe.defUp.p : 0), t: fx.defUp.turns }; log(ico('wall') + ' 적 방어력 +' + fx.defUp.p + '% (' + fx.defUp.turns + '턴)'); }
        if (fx.weak) { S.me.weak = { p: Math.max(fx.weak.p, S.me.weak ? S.me.weak.p : 0), t: fx.weak.turns }; popup('#btMe', ico('debuff') + ' -' + fx.weak.p + '%', 'buff'); log(ico('debuff') + ' 내 공격력 -' + fx.weak.p + '% (' + fx.weak.turns + '턴)'); }
        if (fx.vuln) { S.me.vuln = { p: Math.max(fx.vuln.p, S.me.vuln ? S.me.vuln.p : 0), t: fx.vuln.turns }; popup('#btMe', ico('target') + ' +' + fx.vuln.p + '%', 'dmg'); log(ico('target') + ' 내가 받는 피해 +' + fx.vuln.p + '% (' + fx.vuln.turns + '턴)'); }
        if (fx.counter) { S.foe.counter = { p: fx.counter.p, t: fx.counter.turns }; log(ico('counter') + ' 적이 반격 태세를 갖췄다'); }
        if (fx.dot) {
          var dotFx = { k: fx.dot.k, turns: fx.dot.turns, dmg: Math.max(1, Math.round((fx.dot.dmg || 1) * sm)) };
          addDot(S.me, dotFx, S.foe);
          log(dotIcon(dotFx.k) + ' 내게 ' + dotName(dotFx.k) + ' ' + dotFx.turns + '턴!');
        }
        refreshBars();
        T(endRound, 780);
      });
    }

    /** 🌀 턴 종료 처리 — 지속 피해(도트) · 버프/디버프 · 보호막 지속 턴 감소 */
    function tickUnit(u, isMe) {
      var names = [];
      if (u.shieldT > 0) { u.shieldT -= 1; if (u.shieldT <= 0) { u.shield = 0; u.shieldT = 0; } }
      ['atkUp', 'defUp', 'weak', 'vuln', 'counter'].forEach(function (k) {
        if (u[k]) { u[k].t -= 1; if (u[k].t <= 0) u[k] = null; }
      });
      if (u.dots && u.dots.length) {
        var total = 0;
        u.dots.forEach(function (d) {
          var r = absorbDmg(u, d.dmg);
          u.hp = Math.max(0, u.hp - r.dmg);
          total += r.dmg;
          d.turns -= 1;
          names.push(dotIcon(d.k) + dotName(d.k));
        });
        u.dots = u.dots.filter(function (d) { return d.turns > 0; });
        if (total > 0) {
          if (isMe) { hit('#btMe'); popup('#btMe', '-' + total, 'dot'); }
          else { hit('#btFoe'); popup('#btFoe', '-' + total, 'dot'); }
          banner(ico('fire') + ' 지속 피해 ' + total + '!', 'dot');
          log(ico('fire') + ' 지속 피해 — ' + (isMe ? '내' : '적') + '가 ' + total + ' 피해 (' + names.join(' · ') + ')');
        } else if (names.length) {
          log(ico('shield') + ' 지속 피해를 보호막이 흡수했다');
        }
      }
      refreshBars();
    }

    function endRound() {
      if (!S || S.over) return;
      S.me.guarding = false;
      if (S.me.guardCd > 0 && !S.me.guardedThisRound) S.me.guardCd -= 1;
      S.me.guardedThisRound = false;
      S.round += 1;
      S.busy = false;
      /* ✨ +4강 해금 — 턴 종료마다 회복 + 추가 타격 */
      if (S.me.dupe >= 4 && S.me.hp > 0) {
        var h4 = healMe(S.me.maxHp * 0.06);
        if (h4) log(ico('sparkle') + ' +4강 — 매 턴 추격: HP ' + h4 + ' 회복');
        if (S.foe.hp > 0) {
          var d4 = Math.max(1, Math.round(effAtk(S.me) * 0.12));
          S.foe.hp = Math.max(0, S.foe.hp - d4);
          popup('#btFoe', '-' + d4, 'dmg');
          log(ico('sparkle') + ' +4강 — 추격 타격 ' + d4 + ' 피해');
        }
      }
      /* 🌀 턴 종료 — 도트 · 상태 지속 턴 · 상대 기 충전 */
      tickUnit(S.foe, false);
      tickUnit(S.me, true);
      if (S.foe.skillCd > 0) S.foe.skillCd -= 1;
      S.foe.sp = Math.min(100, (S.foe.sp || 0) + (S.foe.spGain || 12));
      if (S.me.hp <= 0) { lose(); return; }
      if (S.foe.hp <= 0) { win(); return; }
      refreshBars();
    }

    /* ── 승패 · 보상 ────────────────────────────────────────────────── */
    function win() {
      if (!S || S.over) return;
      S.over = true;
      S.busy = true;
      var reward = S.diff.reward;
      state.gems = (state.gems || 0) + reward;
      saveState({ immediate: true });
      renderStatus();
      banner(ico('trophy') + ' 승리!', 'win');
      log(ico('trophy') + ' 승리! <i class="jade" aria-hidden="true"></i> +' + fmt(reward) + ' 은하옥을 받았습니다');
      if (window.Sound) window.Sound.battle.win();
      logActivity('battle', '⚔️ ' + S.diff.label + ' 배틀 승리 · 은하옥 +' + fmt(reward) + ' (출전 ' + S.me.grade + ' ' + S.me.name + ' Lv.' + S.me.level + ')',
        { diff: S.diff.label, card: S.me.name, grade: S.me.grade, level: S.me.level, won: true, gems: reward, rounds: S.round, foe: S.foe.name });
      if (S.me.usedSkill) {
        var bst = state.battleStats || (state.battleStats = { wins: 0, losses: 0, last: null });
        bst.skillWins = Math.max(0, Math.floor(Number(bst.skillWins) || 0)) + 1;
      }
      recordPlayResult('battle', { win: true, mode: PLAY_MODE_LABEL[S.diff.key] || S.diff.key, reward: reward });
      refreshBars();
      T(function () { showOver(true, reward); }, 520);
    }

    function lose() {
      if (!S || S.over) return;
      S.over = true;
      S.busy = true;
      banner(ico('skull') + ' 패배…', 'lose');
      log(ico('skull') + ' 쓰러졌습니다. 보상은 없지만 다시 도전할 수 있어요!');
      if (window.Sound) window.Sound.battle.lose();
      logActivity('battle', '⚔️ ' + S.diff.label + ' 배틀 패배 (출전 ' + S.me.grade + ' ' + S.me.name + ' Lv.' + S.me.level + ')',
        { diff: S.diff.label, card: S.me.name, grade: S.me.grade, level: S.me.level, won: false, gems: 0, rounds: S.round, foe: S.foe.name });
      recordPlayResult('battle', { win: false, mode: PLAY_MODE_LABEL[S.diff.key] || S.diff.key, reward: 0 });
      refreshBars();
      T(function () { showOver(false, 0); }, 520);
    }

    function showOver(won, reward) {
      var ov = q('#btOver');
      if (!ov) return;
      ov.hidden = false;
      ov.innerHTML =
        '<div class="bt-over-box ' + (won ? 'win' : 'lose') + '">' +
          '<span class="bt-over-emoji">' + (won ? ico('trophy') : ico('skull')) + '</span>' +
          '<h4>' + (won ? '승리!' : '패배…') + '</h4>' +
          (won
            ? '<p class="bt-over-reward"><i class="jade" aria-hidden="true"></i> +' + fmt(reward) + ' 은하옥 획득!</p>' +
              '<p class="bt-over-sub">지금 바로 계정에 저장됐어요 · 보유 <i class="jade" aria-hidden="true"></i> ' + fmt(state.gems) + '</p>'
            : '<p class="bt-over-sub">보상은 없어요. 카드를 바꾸거나 난이도를 낮춰 다시 도전해 보세요!</p>') +
          '<div class="bt-over-actions">' +
            '<button class="solid-btn" id="btAgain" type="button">' + (won ? '한 번 더' : '다시 도전') + '</button>' +
            '<button class="ghost-btn" id="btChange" type="button">카드·난이도 선택</button>' +
            '<button class="ghost-btn" id="btClose" type="button">닫기</button>' +
          '</div>' +
        '</div>';
      q('#btAgain').addEventListener('click', function () { startBattle(S.diff.key); });
      q('#btChange').addEventListener('click', function () { renderPick(); });
      q('#btClose').addEventListener('click', function () { closeModal(); });
    }

    function teardown() {
      clearTimers();
      if (pickArtIO) { try { pickArtIO.disconnect(); } catch (e) {} pickArtIO = null; }
      S = null;
      mounted = false;
    }

    function open(bodyEl) {
      body = bodyEl;
      teardown();
      renderPick();
    }

    return {
      open: open,
      teardown: teardown,
      isActive: function () { return mounted; },
      /* 검증용 */
      stats: cardStats,
      diff: function (k) { return DIFFS[k]; },
      force: function (opt) {
        if (!S || !opt) return;
        if (opt.meHp != null) { S.me.hp = opt.meHp; }
        if (opt.foeHp != null) { S.foe.hp = opt.foeHp; }
        if (opt.sp != null) { S.me.sp = opt.sp; }
        if (opt.charging != null) { S.foe.charging = !!opt.charging; }
        refreshBars();
      },
      session: function () { return S; },
      start: function (k) { startBattle(k); },
      act: function (k) { act(k); }
    };
  })();

  /* ── 🎮 돈 벌기 — ⚔️ 카드 배틀 · ⚔️ 모험(스토리·던전·레이드) ──────── */
  /** 전적 기록 — 배틀·모험 승패를 state 에 누적 + last(직전 판) 저장 → saveState */
  var PLAY_MODE_LABEL = { easy: '쉬움', normal: '보통', hard: '어려움' };
  function playStatsKey(kind) {
    if (kind === 'adventure') return 'adventureStats';
    return 'battleStats';
  }
  function recordPlayResult(kind, info) {
    if (!auth.user) return null;
    info = info || {};
    var k = playStatsKey(kind);
    var st = state[k];
    if (!st || typeof st !== 'object') st = state[k] = { wins: 0, losses: 0, last: null };
    st.wins = Math.max(0, Math.floor(Number(st.wins) || 0));
    st.losses = Math.max(0, Math.floor(Number(st.losses) || 0));
    if (info.win) st.wins += 1; else st.losses += 1;
    st.last = {
      win: !!info.win,
      mode: String(info.mode || '').slice(0, 24),
      reward: Math.max(0, Math.floor(Number(info.reward) || 0)),
      ts: Date.now()
    };
    /* 🔥 연승 기록 — 배틀 · 모험 · 친구 대전 모두 한 줄로 셉니다 (칭호 '연승' 조건용) */
    st.streak = info.win ? Math.max(0, Math.floor(Number(st.streak) || 0)) + 1 : 0;
    st.bestStreak = Math.max(0, Math.floor(Number(st.bestStreak) || 0), st.streak);
    /* 🏅 업적 — 모드(난이도)별 승리 수도 함께 집계 (배틀 쉬움/보통/어려움) */
    if (info.win) {
      st.byMode = st.byMode || {};
      /* Firebase 키에는 . # $ [ ] / 를 쓸 수 없습니다 — 모드 이름을 안전하게 바꿔 저장 */
      var mk = String(info.mode || '').slice(0, 24).replace(/[.#$\[\]\/]/g, '·') || '기타';
      st.byMode[mk] = Math.max(0, Math.floor(Number(st.byMode[mk]) || 0)) + 1;
    }
    /* 🏅 업적 — 배틀·모험 승리는 위 전적(st.wins)으로 바로 집계 */
    saveState({ immediate: true });
    schedulePublishProfile(2000);            // 🏆 전적(승/패) → 리더보드 요약 갱신
    bpBump('play', 1);                       // 🎖️ 배틀패스 — 일일 '미니게임·카드배틀 1회'
    if (info.win) bpBump('wwin', 1);          // 🎖️ 배틀패스 — 주간 '돈 벌기 5회 승리'
    return st;
  }

  /** 로비용 “직전 판 전적 ·  통산 승패” 배지 (기록이 없으면 '') */
  function playStatHtml(kind) {
    var st = state[playStatsKey(kind)];
    if (!st || (!st.wins && !st.losses)) return '';
    var last = st.last || null;
    var lastTxt = last
      ? (last.win ? ico('trophy') + ' 승리' : ico('skull') + ' 패배') +
        (last.mode ? ' (' + esc(last.mode) + (last.reward ? ' · +' + fmt(last.reward) + '<i class="jade" aria-hidden="true"></i>' : '') + ')' : '')
      : '<i>—</i>';
    return '<div class="play-stat' + (last ? (last.win ? ' win' : ' lose') : '') + '">' +
      '<span class="ps-last">직전 판: <b>' + lastTxt + '</b>' + (last && last.ts ? ' <i class="ps-when">' + fmtAgo(last.ts) + '</i>' : '') + '</span>' +
      '<span class="ps-total">통산 <b class="w">' + st.wins + '</b>승 <b class="l">' + st.losses + '</b>패</span>' +
    '</div>';
  }

  var EarnBridge = {
    gems: function () { return state.gems || 0; },
    addGems: function (n) {
      state.gems = Math.max(0, (state.gems || 0) + (n || 0));
      saveState({ immediate: true });
      renderStatus();
      return state.gems;
    },
    toast: function (m, k) { toast(m, k); },
    fmt: fmt,
    esc: esc,
    nick: function () { return auth.user ? (auth.user.nick || auth.user.id) : '플레이어'; },
    uid: function () { return auth.user ? auth.user.id : ''; },
    close: closeModal,
    /* 📜 활동 로그 */
    log: function (type, summary, detail, extra) { logActivity(type, summary, detail, extra); },
    /* ⚔️ 전적 — 승패 기록 + 로비 배지 */
    recordResult: function (kind, info) { return recordPlayResult(kind, info); },
    statsHtml: function (kind) { return playStatHtml(kind); }
  };
  window.GachaEarnBridge = EarnBridge;

  /* ══════════════════════════════════════════════════════════════════════
   *  🧩 배틀 브리지 — js/party.js · js/btteam.js · js/pvp.js 가 쓰는 앱 내부 접근 창구
   *  (모듈은 app.js 뒤에 로드되고, 값은 실행 시점에 읽습니다 — state 는 getter)
   * ================================================================== */
  var BattleBridge = {
    get state() { return state; },
    me: function () { return auth.user; },
    nick: function () { return auth.user ? auth.user.nick : ''; },
    esc: esc, fmt: fmt, gradeClass: gradeClass, rank: rank,
    E: E, META: META, ORDER: ORDER,
    pool: function () { return E.POOL; },
    byGrade: function (g) { return E.BY_GRADE[g] || []; },
    card: function (id) { return E.BY_ID[id] || null; },
    enhLevel: enhLevel,
    owned: function (id) { return (state.owned || {})[id] || 0; },
    stats: function (card, owned, mult, enh, lv) { return Battle.stats(card.grade, owned == null ? 1 : owned, mult == null ? 1 : mult, enh || 0, card, false, lv); },
    skillOf: skillOf,
    perkOf: limitPerkOf,
    perkData: function (id) { var c = E.BY_ID[id]; var p = c ? limitPerkOf(c) : null; return p && p.perk ? p.perk : null; },
    supporterOf: function (cardId) { return E.equippedSupporter(state, cardId); },
    buildCard: buildCard,
    openModal: openModal, closeModal: closeModal, refreshModal: refreshModal,
    toast: toast, saveState: saveState, renderStatus: renderStatus,
    addGems: function (n) {
      state.gems = Math.max(0, (state.gems || 0) + (n || 0));
      saveState({ immediate: true });
      renderStatus();
      return state.gems;
    },
    /* 🧪 아이템 · 🎲 카드 상자 · 📦 보유 수 (모험 보상용) */
    addItem: function (key, n) { return addItem(key, n); },
    /* ⚡ 번개 에너지 — 카드 배틀 진입 제한 · 표시 갱신 */
    stamina: function () { return staminaNum(); },
    staminaNum: function () { return staminaLabel(); },
    staminaMax: STAMINA_MAX,
    staminaCap: STAMINA_CAP,
    staminaCost: function (k) { return STAMINA_COST[k] || 0; },
    staminaInfinite: function () { return staminaInfinite(); },
    staminaTimerMs: function () { return E.staminaNextMs(state, Date.now()); },
    staminaTickNow: function () { syncStamina(); updateStaminaUI(); },
    spendStamina: function (cost) { return spendStamina(cost); },
    updateStaminaUI: function () { updateStaminaUI(); },
    itemCount: function (key) { return itemCount(key); },
    grantCardBox: function (n, label) { return grantCardBox(n, label); },
    ownedTotal: function () { return ownedTotal(); },
    logActivity: logActivity,
    recordResult: recordPlayResult,
    playStatHtml: playStatHtml,
    modeLabel: function (k) { return PLAY_MODE_LABEL[k] || k; },
    /* 🧪 신규 4대 콘텐츠 브리지 */
    featureOn: ncOn,
    isAdmin: function () { return isOwner(); },
    addStamina: function (n) { return grantStamina(n, { immediate: true }); },
    ncTitleBadge: ncTitleBadge,
    ncTitleBadgeRaw: ncTitleBadgeRaw,
    ncFrameOf: ncFrameOf,
    ncAvatar: function (uid, fbk, cls) { var p = profileOf(uid, fbk); return avatarSpecHtml(profileNick(uid, fbk), (p && p.avatar) || null, cls, (p && p.frame) || ''); }
  };
  window.GachaBattleBridge = BattleBridge;

  var earnMode = 'battle';      // 'battle' | 'adventure'
  function renderEarn(body) {
    if (typeof Battle !== 'undefined' && Battle && Battle.isActive()) Battle.teardown();
    if (window.GachaTeamBattle && GachaTeamBattle.isActive()) GachaTeamBattle.teardown();
    if (window.GachaAdventure && GachaAdventure.isActive()) GachaAdventure.teardown();

    body.innerHTML =
      '<div class="earn-stamina" data-stamina-bar role="status" aria-label="번개 에너지">' +
        '<span class="es-ic" aria-hidden="true">' + ico('stamina') + '</span>' +
        '<span class="es-tx"><b>번개 에너지 <strong data-stamina-cur>' + staminaLabel() + '</strong></b>' +
          '<i data-stamina-timer>' + staminaTimerText(Date.now()) + '</i></span>' +
        '<span class="es-note">카드 배틀 시작 시 ' + ico('stamina') + ' -10 / -15 / -20 (쉬움·보통·어려움) · 10분마다 +1 자동 충전 (100 미만일 때) · 보상 최대 300</span>' +
      '</div>' +
      '<div class="earn-switch earn-2" role="tablist" aria-label="배틀 · 모험 선택">' +
        '<button class="earn-tab' + (earnMode === 'battle' ? ' is-on' : '') + '" data-emode="battle" type="button" role="tab" aria-selected="' + (earnMode === 'battle') + '">' +
          '<span class="et-emoji">' + ico('sword') + '</span><span class="et-txt"><b>카드 배틀</b><i>4인 파티 · 페이즈 배틀 · 반복 보상</i></span></button>' +
        '<button class="earn-tab' + (earnMode === 'adventure' ? ' is-on' : '') + '" data-emode="adventure" type="button" role="tab" aria-selected="' + (earnMode === 'adventure') + '">' +
          '<span class="et-emoji">' + ico('map') + '</span><span class="et-txt"><b>모험</b><i>스토리 · 던전 · 보스 레이드</i></span></button>' +
      '</div>' +
      '<div id="earnPanel"></div>';

    var panel = $('#earnPanel', body);
    $$('[data-emode]', body).forEach(function (b) {
      b.addEventListener('click', function () {
        if (earnMode === b.dataset.emode) return;
        earnMode = b.dataset.emode;
        renderEarn(body);
      });
    });
    if (earnMode === 'adventure') {
      if (window.GachaAdventure) window.GachaAdventure.mount(panel, BattleBridge);
      else panel.innerHTML = '<p class="rate-note">모험 모듈을 불러오지 못했어요. 페이지를 새로고침한 뒤 다시 시도해 주세요.</p>';
    } else {
      if (window.GachaTeamBattle && window.GachaBattleBridge) window.GachaTeamBattle.mount(panel, BattleBridge);
      else Battle.open(panel);
    }
    updateStaminaUI();
  }

  /** 🗺️ 모험 — 홈 로비 · 돈 벌기 모달에서 바로 열기 */
  function renderAdventure(body) {
    if (typeof Battle !== 'undefined' && Battle && Battle.isActive()) Battle.teardown();
    if (window.GachaTeamBattle && GachaTeamBattle.isActive()) GachaTeamBattle.teardown();
    if (window.GachaAdventure && GachaAdventure.isActive()) GachaAdventure.teardown();
    body.innerHTML = '<div id="advPanel"></div>';
    var panel = $('#advPanel', body);
    if (window.GachaAdventure) window.GachaAdventure.mount(panel, BattleBridge);
    else panel.innerHTML = '<p class="rate-note">모험 모듈을 불러오지 못했어요. 페이지를 새로고침한 뒤 다시 시도해 주세요.</p>';
  }

  /* ── 충전 코드 입력 (Singmingee 외 모든 사용자) ── */
  function redeemCode(raw) {
    if (!auth.user) return Promise.reject('로그인이 필요해요.');
    var code = normCode(raw);
    if (!code) return Promise.reject('충전 코드를 입력해 주세요.');
    if (code.length < 4 || code.length > 32) return Promise.reject('코드 형식이 올바르지 않아요.');
    /* 🎟️ 쿠폰은 예외 없이 1인 1회 — 내 계정 기록(state.redeemedCodes)에서 먼저 차단 */
    if (!state.redeemedCodes || typeof state.redeemedCodes !== 'object') state.redeemedCodes = {};
    if (state.redeemedCodes[code]) {
      return Promise.reject(ico('warn') + ' 이미 사용한 쿠폰입니다. 쿠폰은 계정당 1회만 사용할 수 있어요.');
    }
    /* 느린 회선 한 번 끊김으로 "코드를 찾을 수 없어요"가 뜨지 않도록 한 번 더 시도 */
    var loadTrying = function (left) {
      return FB.loadCode(code).catch(function (e) {
        if (left > 0) {
          return new Promise(function (res) { setTimeout(res, 700); }).then(function () { return loadTrying(left - 1); });
        }
        throw e;
      });
    };
    return loadTrying(1).then(function (rec) {
      return rec;
    }, function () {
      return { __err: true };
    }).then(function (rec) {
      if (rec && rec.__err) throw '서버에 연결할 수 없어요. 잠시 후 다시 시도해 주세요.';
      var fromDb = !!rec;
      if (!rec) {
        if (DEFAULT_CODES[code]) rec = DEFAULT_CODES[code];
        else throw '코드를 찾을 수 없어요. 코드를 다시 확인해 주세요.';
      }
      if (rec.active === false) throw '사용이 종료된 코드예요.';
      /* 서버 사용 기록(/gacha/codes/{code}/usedBy/{uid}) 이중 체크 — 다른 기기에서 이미 받았어도 차단 */
      if (rec.usedBy && rec.usedBy[auth.user.id]) throw ico('warn') + ' 이미 사용한 쿠폰입니다. 쿠폰은 계정당 1회만 사용할 수 있어요.';
      if (rec.expiresAt && Date.now() > Number(rec.expiresAt)) throw ico('alarm') + ' 유효기간이 만료된 쿠폰입니다.';
      var tickets = Math.max(0, Math.floor(Number(rec.tickets) || 0));
      var stdTickets = Math.max(0, Math.floor(Number(rec.stdTickets) || 0));
      var suppTickets = Math.max(0, Math.floor(Number(rec.suppTickets) || 0));
      var specialTickets = Math.max(0, Math.floor(Number(rec.specialTickets) || 0));
      var gems = Math.max(0, Math.floor(Number(rec.gems) || 0));
      if (!tickets && !stdTickets && !suppTickets && !specialTickets && !gems) throw '이 코드에는 충전할 보상이 없어요.';
      var now = Date.now();
      /* 서버에 '내가 받았다'를 먼저 남겨 두 기기 동시 사용을 막습니다 (실패해도 오프라인 관용) */
      var markUsed = fromDb ? (function () {
        var ub = {};
        ub[auth.user.id] = now;
        return FB.patchCode(code, { usedBy: ub }).catch(function () {});
      })() : Promise.resolve();
      return markUsed.then(function () {
      state.tickets = (state.tickets || 0) + tickets;
      state.stdTickets = (state.stdTickets || 0) + stdTickets;
      state.suppTickets = (state.suppTickets || 0) + suppTickets;
      state.specialTickets = (state.specialTickets || 0) + specialTickets;
      state.gems = (state.gems || 0) + gems;
      if (!state.redeemedCodes || typeof state.redeemedCodes !== 'object') state.redeemedCodes = {};
      state.redeemedCodes[code] = { t: now, tickets: tickets, stdTickets: stdTickets, suppTickets: suppTickets, specialTickets: specialTickets, gems: gems };
      saveState({ immediate: true });
      renderStatus();
      logActivity('redeem', '🎟️ 충전 코드 ' + code + ' 사용 · 🎫 +' + tickets + ' · 🌌 +' + stdTickets + (suppTickets ? ' · ' + '파트너 +' + suppTickets : '') + (specialTickets ? ' · 스페셜 +' + specialTickets : '') + ' · 은하옥 +' + gems,
        { code: code, tickets: tickets, stdTickets: stdTickets, suppTickets: suppTickets, specialTickets: specialTickets, gems: gems, label: rec.label || '' });
      return { code: code, tickets: tickets, stdTickets: stdTickets, suppTickets: suppTickets, specialTickets: specialTickets, gems: gems, label: rec.label || '' };
      });
    });
  }

  function renderRedeem(body) {
    if (!auth.user) return;
    var used = state.redeemedCodes || {};
    var usedKeys = Object.keys(used).sort(function (a, b) { return (used[b].t || 0) - (used[a].t || 0); });
    body.innerHTML =
      '<div class="redeem-box">' +
        '<div class="redeem-head">' +
          '<span class="redeem-icon">' + ico('coupon') + '</span>' +
          '<div><h3>충전 코드를 입력해 주세요</h3>' +
          '<p>친구에게 받은 충전 코드를 넣으면 <b>픽업 티켓 · 상시 티켓 · 은하옥</b>이 즉시 충전되고 계정에 저장돼요. <b>모든 쿠폰은 1인 1회</b>만 사용할 수 있어요.</p></div>' +
        '</div>' +
        '<form class="redeem-form" id="redeemForm" novalidate>' +
          '<input id="redeemCode" class="redeem-input" maxlength="32" placeholder="예: NEB-ABCD-EFGH" autocomplete="off" autocapitalize="characters" spellcheck="false" />' +
          '<button class="solid-btn" id="redeemBtn" type="submit">충전하기</button>' +
        '</form>' +
        '<p class="redeem-msg" id="redeemMsg" role="status"></p>' +
        (usedKeys.length ? '<h3 class="sub-h">내가 사용한 코드 <span class="cnt-pill">' + usedKeys.length + '</span></h3><div class="used-list">' +
          usedKeys.map(function (k) {
            var u = used[k] || {};
            return '<div class="used-item"><b>' + esc(k) + '</b><span>' + ico('ticket') + ' +' + fmt(u.tickets) + (u.stdTickets ? ' · ' + ico('galaxy') + ' +' + fmt(u.stdTickets) : '') + ' · 은하옥 +' + fmt(u.gems) + '</span><i>' + esc(fmtAgo(u.t)) + '</i></div>';
          }).join('') + '</div>' : '') +
      '</div>';
    var form = $('#redeemForm', body);
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var inp = $('#redeemCode', body), btn = $('#redeemBtn', body), msg = $('#redeemMsg', body);
      msg.className = 'redeem-msg';
      msg.textContent = '';
      btn.disabled = true;
      redeemCode(inp.value).then(function (r) {
        btn.disabled = false;
        toast('🎟️ 충전 완료! 🎫 +' + fmt(r.tickets) + (r.stdTickets ? ' · 🌌 +' + fmt(r.stdTickets) : '') + ' · 은하옥 +' + fmt(r.gems), 'gold');
        refreshModal();
      }, function (err) {
        btn.disabled = false;
        msg.className = 'redeem-msg err';
        msg.textContent = errText(err);
        inp.focus();
      });
    });
  }

  /* ── 충전 코드 관리 (Singmingee 전용) ── */
  function loadCodes(force) {
    if (codesCache && !force) return Promise.resolve(codesCache);
    return FB.loadCodes().then(function (d) {
      codesCache = (d && typeof d === 'object') ? d : {};
      writeJsonCache(CODES_CACHE_KEY, codesCache);
      return codesCache;
    });
  }

  function genCodeStr() {
    var abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    var buf = new Uint8Array(8);
    if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(buf);
    else for (var i = 0; i < 8; i++) buf[i] = Math.floor(Math.random() * 256);
    var s = '';
    for (var j = 0; j < 8; j++) s += abc[buf[j] % abc.length];
    return 'NEB-' + s.slice(0, 4) + '-' + s.slice(4);
  }

  function renderCodes(body) {
    if (!auth.user || !isOwner()) { body.innerHTML = '<p class="empty-note">권한이 없어요.</p>'; return; }
    if (codesCache === null) {
      /* 지난번 목록이 있으면 먼저 보여 주고 새로 고칩니다 (무한 로딩 방지) */
      var cachedCodes = readJsonCache(CODES_CACHE_KEY);
      if (cachedCodes) { codesCache = cachedCodes; }
    }
    if (codesCache === null) {
      body.innerHTML = '<p class="empty-note">충전 코드 목록을 불러오는 중…</p>';
      var startedAt = codesLoadingAt || Date.now();
      /* ⏱ 8초가 지나도 응답이 없으면 무한 로딩 대신 안내 + 다시 시도 버튼 */
      clearTimeout(codesWatchdog);
      codesWatchdog = setTimeout(function () {
        if (codesCache !== null) return;
        if (!currentModal || currentModal.id !== 'admin' || adminTab !== 'codes') return;
        var el = $('#adminTabBody');
        if (!el) return;
        el.innerHTML = '<div class="codes-note">충전 코드 목록을 불러오지 못했어요 — 네트워크 상태를 확인한 뒤 다시 시도해 주세요.<div class="p-actions" style="margin-top:10px"><button class="solid-btn sm" id="codesRetry" type="button">' + ico('refresh') + ' 다시 시도</button></div></div>';
        var rb = $('#codesRetry');
        if (rb) rb.addEventListener('click', function () { codesCache = null; loadCodes(true).catch(function () { codesCache = {}; }).then(function () { if (currentModal && currentModal.id === 'admin') refreshModal(); }); });
      }, 8000);
      codesLoadingAt = startedAt;
      loadCodes(true).catch(function () { codesCache = {}; }).then(function () {
        clearTimeout(codesWatchdog);
        if (currentModal && currentModal.id === 'admin' && adminTab === 'codes') refreshModal();
      });
      return;
    }
    var codes = codesCache;
    var keys = Object.keys(codes).filter(function (k) { return codes[k] && typeof codes[k] === 'object'; })
      .sort(function (a, b) { return (codes[b].created || 0) - (codes[a].created || 0); });
    var listHtml = keys.length ? keys.map(function (k) {
      var c = codes[k];
      var usedN = c.usedBy && typeof c.usedBy === 'object' ? Object.keys(c.usedBy).length : 0;
      var exp = Number(c.expiresAt) || 0;
      var expTxt = !exp ? '무기한' : (Date.now() > exp ? ico('alarm') + ' 만료됨 (' + esc(nowDate(exp)) + ')' : '~' + esc(nowDate(exp)) + ' 까지');
      return '<div class="code-item' + (c.active === false ? ' is-off' : '') + '">' +
        '<div class="code-main"><b class="code-val">' + esc(k) + '</b>' +
          '<span class="code-reward">' + ico('ticket') + ' ' + fmt(c.tickets) + (c.stdTickets ? ' · ' + ico('galaxy') + ' ' + fmt(c.stdTickets) : '') + ' · <i class="jade" aria-hidden="true"></i> ' + fmt(c.gems) + '</span>' +
          '<i class="code-meta">' + usedN + '명 사용 · 1인 1회' + (c.created ? ' · ' + esc(nowDate(c.created)) : '') + (c.active === false ? ' · 사용 중지' : '') + '</i>' +
          '<i class="code-exp' + (exp && Date.now() > exp ? ' is-expired' : '') + '">' + ico('hourglass') + ' ' + expTxt + '</i></div>' +
        '<div class="code-btns">' +
          '<button class="ghost-btn sm" data-copycode="' + esc(k) + '" type="button">복사</button>' +
          '<button class="ghost-btn sm" data-togglecode="' + esc(k) + '" data-active="' + (c.active === false ? '0' : '1') + '" type="button">' + (c.active === false ? '다시 켜기' : '사용 중지') + '</button>' +
          '<button class="ghost-btn sm" data-delcode="' + esc(k) + '" type="button">삭제</button>' +
        '</div></div>';
    }).join('') : '<p class="empty-note">아직 만든 코드가 없어요. 위에서 새 코드를 만들어 친구에게 알려 주세요!</p>';

    var defKeys = Object.keys(DEFAULT_CODES);
    var defHtml = defKeys.map(function (k) {
      var d = DEFAULT_CODES[k];
      return '<div class="code-item default"><div class="code-main"><b class="code-val">' + esc(k) + '</b>' +
        '<span class="code-reward">' + ico('ticket') + ' ' + fmt(d.tickets) + (d.stdTickets ? ' · ' + ico('galaxy') + ' ' + fmt(d.stdTickets) : '') + ' · <i class="jade" aria-hidden="true"></i> ' + fmt(d.gems) + '</span>' +
        '<i class="code-meta">' + esc(d.label || '기본 코드') + ' · 1인 1회</i></div>' +
        '<div class="code-btns"><button class="ghost-btn sm" data-copycode="' + esc(k) + '" type="button">복사</button></div></div>';
    }).join('');

    body.innerHTML =
      '<div class="codes-note">친구에게 나눠줄 <b>충전 코드</b>를 만들어요. 받은 사람은 <b>' + ico('coupon') + ' 충전 코드 입력</b>에서 코드를 넣으면 <b>픽업 티켓 · 상시 티켓 · 은하옥</b>을 즉시 받아요. <b>모든 쿠폰은 1인 1회</b> — 같은 사람이 다시 입력하면 차단됩니다.</div>' +
      '<form class="code-gen" id="codeGenForm" novalidate>' +
        '<label>' + ico('ticket') + ' 픽업 티켓 <input id="genTickets" type="number" min="0" max="100000" step="1" value="20" /></label>' +
        '<label>' + ico('galaxy') + ' 상시 티켓 <input id="genStdTickets" type="number" min="0" max="100000" step="1" value="20" /></label>' +
        '<label>' + SUPP_ICON + ' 파트너 티켓 <input id="genSuppTickets" type="number" min="0" max="100000" step="1" value="0" /></label>' +
        '<label>' + SPEC_TICKET_ICON + ' 스페셜 티켓 <input id="genSpecTickets" type="number" min="0" max="100000" step="1" value="0" /></label>' +
        '<label><i class="jade" aria-hidden="true"></i> 은하옥 <input id="genGems" type="number" min="0" max="1000000" step="1" value="1600" /></label>' +
        '<label class="code-exp-f">' + ico('hourglass') + ' 유효기간 <input id="genExpires" type="datetime-local" /><small>비우면 무기한</small></label>' +
        '<button class="solid-btn" id="genBtn" type="submit">+ 새 코드 생성</button>' +
      '</form>' +
      '<p class="social-msg" id="codeMsg"></p>' +
      '<h3 class="sub-h">내가 만든 코드 <span class="cnt-pill">' + keys.length + '</span></h3>' +
      '<div class="code-list">' + listHtml + '</div>' +
      '<h3 class="sub-h">기본 코드 <span class="cnt-pill">' + defKeys.length + '</span></h3>' +
      '<div class="code-list">' + defHtml + '</div>';

    $('#codeGenForm', body).addEventListener('submit', function (ev) {
      ev.preventDefault();
      var tickets = Math.floor(Number($('#genTickets', body).value));
      var stdTickets = Math.floor(Number(($('#genStdTickets', body) || {}).value || 0));
      var suppTickets = Math.floor(Number(($('#genSuppTickets', body) || {}).value || 0));
      var specialTickets = Math.floor(Number(($('#genSpecTickets', body) || {}).value || 0));
      var gems = Math.floor(Number($('#genGems', body).value));
      var msg = $('#codeMsg', body), btn = $('#genBtn', body);
      msg.textContent = '';
      if (!(tickets >= 0) || !(stdTickets >= 0) || !(suppTickets >= 0) || !(specialTickets >= 0) || !(gems >= 0) || (tickets + stdTickets + suppTickets + specialTickets + gems <= 0)) { msg.textContent = '티켓 · 은하옥을 0 이상으로 입력해 주세요. (모두 0은 안 돼요)'; return; }
      if (tickets > 100000 || stdTickets > 100000 || gems > 1000000) { msg.textContent = '한 번에 너무 큰 값이에요. (티켓 각 100,000 / 은하옥 1,000,000 이하)'; return; }
      btn.disabled = true;
      var code = genCodeStr();
      var tries = 0;
      var reset = function (t) {
        btn.disabled = false;
        msg.textContent = t;
      };
      (function create() {
        FB.loadCode(code).then(function (existing) {
          if (existing && tries < 3) { tries++; code = genCodeStr(); return create(); }
          var expRaw = ($('#genExpires', body) || {}).value || '';
          var expTs = expRaw ? parseLocalDateTime(expRaw) : 0;
      var rec = { code: code, tickets: tickets, stdTickets: stdTickets, suppTickets: suppTickets, specialTickets: specialTickets, gems: gems, createdBy: auth.user.id, created: Date.now(), active: true };
      if (expTs && isFinite(expTs)) rec.expiresAt = expTs;
          return FB.saveCode(code, rec).then(function () {
            codesCache = null;
            return loadCodes(true).then(function () {
              toast('충전 코드를 만들었어요: ' + code, 'gold');
              refreshModal();
            }, function () {
              /* 저장은 됐지만 목록 재조회만 실패 — 생성 결과는 보여 준다 */
              codesCache = null;
              toast('충전 코드를 만들었어요: ' + code + ' (목록은 새로고침해 주세요)', 'gold');
              refreshModal();
            });
          }, function (e) {
            reset('코드를 서버에 저장하지 못했어요 — ' + (e && e.message ? e.message : '네트워크 오류') + ' · 잠시 후 다시 시도해 주세요.');
          });
        }, function () { reset('서버에 연결할 수 없어요. 잠시 후 다시 시도해 주세요.'); })
        .then(null, function (e) { reset('코드 생성 중 오류: ' + (e && e.message ? e.message : e)); });
      })();
    });
    $$('[data-copycode]', body).forEach(function (b) {
      b.addEventListener('click', function () {
        var code = b.dataset.copycode;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(code).then(function () { toast('코드를 복사했어요: ' + code); }, function () { toast('코드: ' + code); });
        } else toast('코드: ' + code);
      });
    });
    $$('[data-togglecode]', body).forEach(function (b) {
      b.addEventListener('click', function () {
        var code = b.dataset.togglecode;
        var nowActive = b.dataset.active === '0';
        b.disabled = true;
        FB.patchCode(code, { active: nowActive }).then(function () {
          return loadCodes(true);
        }).then(function () {
          toast(nowActive ? ('코드 ' + code + ' 를 다시 켰어요.') : ('코드 ' + code + ' 를 사용 중지했어요.'), 'gold');
          refreshModal();
        }, function () { b.disabled = false; toast('변경하지 못했어요.', 'warn'); });
      });
    });
    $$('[data-delcode]', body).forEach(function (b) {
      b.addEventListener('click', async function () {
        var code = b.dataset.delcode;
        if (!(await appConfirm({ title: '충전 코드 삭제', tone: 'danger', icon: ico('trash'), message: '코드 ' + code + ' 를 삭제할까요? (이미 사용한 사람의 기록은 남아요)', confirmLabel: '삭제', cancelLabel: '취소' }))) return;
        FB.deleteCode(code).then(function () {
          if (codesCache) delete codesCache[code];
          toast('코드를 삭제했어요.');
          refreshModal();
        }, function () { toast('삭제하지 못했어요.', 'warn'); });
      });
    });
  }

  /* ════════════════════════════════════════════════════════════════════
   *  📣 운영 통보 — /gacha/notices/{uid}
   *  · 계정 state 밖에 저장되므로 state 를 통째로 덮어써도 사라지지 않습니다.
   *  · 로그인 · 타이틀 닫기 · 창 복귀 때 확인해, 안 읽은 통보를 인앱 알림(appAlert)으로 띄우고
   *    확인을 누르면 서버에서 지웁니다.
   * ================================================================== */
  var sysNotices = { list: [], loaded: false, loading: null, showing: false, timer: null };
  function fmtNoticeAmounts(n) {
    var a = (n && n.amounts) || null;
    if (!a) return '';
    var rows = [];
    if (a.tickets) rows.push(ico('ticket') + ' 픽업 티켓 <b>' + fmt(a.tickets) + '장</b>');
    if (a.stdTickets) rows.push(ico('galaxy') + ' 상시 티켓 <b>' + fmt(a.stdTickets) + '장</b>');
    if (a.suppTickets) rows.push(SUPP_ICON + ' 파트너 티켓 <b>' + fmt(a.suppTickets) + '장</b>');
    if (a.specialTickets) rows.push(SPEC_TICKET_ICON + ' 스페셜 티켓 <b>' + fmt(a.specialTickets) + '장</b>');
    if (a.gems) rows.push('<i class="jade" aria-hidden="true"></i> 은하옥 <b>' + fmt(a.gems) + '개</b>');
    if (a.stamina) rows.push(ico('stamina') + ' 번개 에너지 <b>' + fmt(a.stamina) + '</b>');
    if (!rows.length) return '';
    return '<div class="sys-notice-amounts">' + rows.map(function (r) { return '<span>' + r + '</span>'; }).join('') + '</div>';
  }
  function loadSystemNotices(force) {
    if (!auth.user || !window.GachaFB || !FB.loadNotices) return Promise.resolve([]);
    if (sysNotices.loaded && !force) return Promise.resolve(sysNotices.list);
    if (sysNotices.loading && !force) return sysNotices.loading;
    var uid = auth.user.id;
    sysNotices.loading = FB.loadNotices(uid).then(function (map) {
      sysNotices.loading = null; sysNotices.loaded = true;
      var list = [];
      if (map && typeof map === 'object') {
        Object.keys(map).forEach(function (k) {
          var r = map[k];
          if (!r || typeof r !== 'object' || Array.isArray(r)) return;
          list.push({ id: String(r.id || k), ts: Number(r.ts) || 0, title: r.title || '안내', body: r.body || '', amounts: r.amounts || null });
        });
      }
      list.sort(function (a, b) { return a.ts - b.ts; });
      sysNotices.list = list;
      if (list.length) showSystemNotices();
      return list;
    }, function () { sysNotices.loading = null; return []; });
    return sysNotices.loading;
  }
  function showSystemNotices() {
    if (!auth.user || sysNotices.showing || !sysNotices.list.length) return;
    /* 타이틀 화면·다른 팝업과 겹치지 않게 잠시 미룹니다 */
    if (titleOn || appDlgOpen()) {
      clearTimeout(sysNotices.timer);
      sysNotices.timer = setTimeout(showSystemNotices, 1500);
      return;
    }
    var n = sysNotices.list[0];
    sysNotices.showing = true;
    var html = '<p class="adlg-msg">' + esc(String(n.body || '')).replace(/\n/g, '<br>') + '</p>' + fmtNoticeAmounts(n);
    appAlert({ title: n.title || '안내', icon: ico('megaphone'), tone: 'warn', html: html, confirmLabel: '확인했습니다' }).then(function () {
      if (window.GachaFB && FB.clearNotice) { try { FB.clearNotice(auth.user.id, n.id).catch(function () {}); } catch (e) {} }
      sysNotices.list.shift();
      sysNotices.showing = false;
      if (sysNotices.list.length) sysNotices.timer = setTimeout(showSystemNotices, 420);
    });
  }
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && auth.user) loadSystemNotices(true);
  });

  /* ════════════════════════════════════════════════════════════════════
   *  📬 우편함 — 관리자(Singmingee) 전체/개별 선물·메시지 발송 + 실시간 도착 알림
   *  · 저장: /gacha/mails/{mailId} = { id, ts, from, target, title, body, rewards{tickets,stdTickets,gems} }
   *  · target: 'all'(전체 유저) | '@아이디'(특정 유저) · rewards 전부 0 이면 일반 메시지 우편
   *  · 유저 상태: state.readMails[id] · state.claimedMails[id] · state.seenMailNotifs[id]
   * ================================================================== */
  var MAIL_KEYS = ['tickets', 'stdTickets', 'suppTickets', 'specialTickets', 'gems', 'stamina'];
  /* 🎨 아이콘은 "쓸 때" 만듭니다 — SUPP_ICON · SPEC_TICKET_ICON 은 파일 뒤쪽에서 선언되어
   *    로드 시점에 읽으면 undefined 가 되고, 우편 선물 요약에 'undefined 파트너 티켓' 처럼 보였습니다. */
  var MAIL_ICON_FALLBACK = {
    tickets: '<i class="tick pick" aria-hidden="true"></i>',
    stdTickets: '<i class="tick std" aria-hidden="true"></i>',
    suppTickets: '<i class="suppt" aria-hidden="true"></i>',
    specialTickets: '<i class="spect" aria-hidden="true"></i>',
    gems: '<i class="jade" aria-hidden="true"></i>',
    stamina: '<i class="ni ni-stamina" aria-hidden="true"></i>'
  };
  function mailIcon(k) {
    if (k === 'suppTickets' && SUPP_ICON) return SUPP_ICON;
    if (k === 'specialTickets' && SPEC_TICKET_ICON) return SPEC_TICKET_ICON;
    if (k === 'tickets') return (typeof PICK_ICON !== 'undefined' && PICK_ICON) || MAIL_ICON_FALLBACK.tickets;
    if (k === 'stdTickets') return (typeof STD_ICON !== 'undefined' && STD_ICON) || MAIL_ICON_FALLBACK.stdTickets;
    if (k === 'stamina') return ico('stamina');
    return MAIL_ICON_FALLBACK[k] || '';
  }
  var MAIL_NAME = { tickets: '픽업 티켓', stdTickets: '상시 티켓', suppTickets: '파트너 티켓', specialTickets: '스페셜 티켓', gems: '은하옥', stamina: '번개 에너지' };
  var mailState = {
    list: null,          // 내가 받은 우편 (정리된 배열)
    tree: {},            // 마지막으로 받은 /mails 전체 스냅샷 (SSE diff 기준)
    loading: false,
    loadAt: 0,           // 마지막 로드 시작 시각 (멈춘 로드 감지용)
    err: '',
    view: null,          // 펼쳐 둔 우편 id
    src: null,           // SSE EventSource
    pollTimer: null
  };
  var mailCompose = { target: 'all', to: '', title: '', body: '', tickets: 0, stdTickets: 0, suppTickets: 0, specialTickets: 0, gems: 0, stamina: 0, msg: '', msgKind: '', busy: false };

  function ensureMailState() {
    ['readMails', 'claimedMails', 'seenMailNotifs'].forEach(function (k) {
      if (!state[k] || typeof state[k] !== 'object' || Array.isArray(state[k])) state[k] = {};
    });
  }

  /* ════════════════════════════════════════════════════════════════════
   *  🛡️ 우편 수령 원장 — state 통짜 저장(PUT)과 분리된 /users/{uid}/mailState
   * --------------------------------------------------------------------
   *  · 유저 state 는 저장할 때마다 통째로 PUT 됩니다. 다른 기기·탭이 들고 있던
   *    **오래된 state** 가 나중에 저장되면 그 안에 없던 수령 기록(claimedMails)이
   *    통째로 사라져, 이미 받은 우편을 다시 받을 수 있었습니다(실제 재수령 사고).
   *  · 그래서 수령·읽음·알림 기록을 **키 단위 노드**에도 남깁니다. 이 노드는 통째 저장으로
   *    지워지지 않고, 수령 직전에 서버 원장을 먼저 확인해 이미 받은 우편은 지급하지 않습니다.
   *  · 로그인하면 원장을 state 로 병합해, 화면의 수령 상태도 즉시 복구됩니다.
   * ================================================================== */
  var MAIL_LEDGER_MAP = { claimed: 'claimedMails', read: 'readMails', seen: 'seenMailNotifs' };
  var mailLedger = { claimed: {}, read: {}, seen: {}, loaded: false, loading: null };
  function resetMailLedger() { mailLedger = { claimed: {}, read: {}, seen: {}, loaded: false, loading: null }; }
  /** 서버 원장 스냅샷 → 메모리 원장 + state 병합 (새로 추가된 기록 수를 돌려줍니다) */
  function mergeMailLedger(raw) {
    if (!raw || typeof raw !== 'object') return 0;
    var changed = 0;
    ensureMailState();
    Object.keys(MAIL_LEDGER_MAP).forEach(function (kind) {
      var m = raw[kind];
      if (!m || typeof m !== 'object' || Array.isArray(m)) return;
      Object.keys(m).forEach(function (id) {
        if (!m[id]) return;
        mailLedger[kind][id] = 1;
        if (!state[MAIL_LEDGER_MAP[kind]][id]) { state[MAIL_LEDGER_MAP[kind]][id] = true; changed += 1; }
      });
    });
    return changed;
  }
  function loadMailLedger(force) {
    if (!auth.user || !window.GachaFB || !FB.loadMailLedger) return Promise.resolve(mailLedger);
    if (mailLedger.loaded && !force) return Promise.resolve(mailLedger);
    if (mailLedger.loading && !force) return mailLedger.loading;
    var uid = auth.user.id;
    mailLedger.loading = FB.loadMailLedger(uid).then(function (raw) {
      mailLedger.loading = null; mailLedger.loaded = true;
      var changed = mergeMailLedger(raw);
      if (changed) {
        saveState({ immediate: true });
        updateMailBadge();
        if (currentModal && currentModal.id === 'mail') refreshModal();
      }
      /* 🔁 역방향 보강 — state 에만 있던 수령·읽음 기록을 원장에 올립니다(기존 유저 1회 마이그레이션).
       *   이렇게 해 두면 나중에 state 가 되돌아가도 원장이 재수령을 막아 줍니다. */
      try {
        ensureMailState();
        var server = (raw && typeof raw === 'object') ? raw : {};
        Object.keys(MAIL_LEDGER_MAP).forEach(function (kind) {
          var map = state[MAIL_LEDGER_MAP[kind]] || {}, have = server[kind] || {}, add = {};
          Object.keys(map).forEach(function (id) { if (map[id] && !have[id]) add[id] = Date.now(); });
          if (Object.keys(add).length) {
            Object.keys(add).forEach(function (id) { mailLedger[kind][id] = 1; });
            FB.patchMailLedger(uid, kind, add).catch(function () {});
          }
        });
      } catch (e) {}
      return mailLedger;
    }, function () { mailLedger.loading = null; return mailLedger; });
    return mailLedger.loading;
  }
  /** 원장에 기록 추가 (실패해도 화면·state 는 유지 — 다음 수령 때 서버 확인이 막아 줍니다) */
  function markMailLedger(kind, ids) {
    if (!auth.user || !ids || !ids.length || !MAIL_LEDGER_MAP[kind]) return Promise.resolve();
    var patch = {};
    ids.forEach(function (id) { if (id) { mailLedger[kind][id] = 1; patch[id] = Date.now(); } });
    if (!Object.keys(patch).length) return Promise.resolve();
    if (!window.GachaFB || !FB.patchMailLedger) return Promise.resolve();
    return FB.patchMailLedger(auth.user.id, kind, patch).catch(function () {});
  }
  /** 수령 전 서버 원장 확인 — 이미 받은 우편이면 true (다른 기기 수령 · 기록 유실 후 재수령 방지) */
  function mailAlreadyClaimedOnServer(id) {
    if (!auth.user || !window.GachaFB || !FB.loadMailLedgerKey) return Promise.resolve(false);
    if (mailLedger.claimed[id] || (state.claimedMails && state.claimedMails[id])) return Promise.resolve(!!mailLedger.claimed[id]);
    return FB.loadMailLedgerKey(auth.user.id, 'claimed', id).then(function (v) {
      if (!v) return false;
      mailLedger.claimed[id] = 1;
      ensureMailState();
      state.claimedMails[id] = true;
      return true;
    }, function () { return false; });
  }

  /** 선물 수량 정리 — 0/음수/NaN 은 버림 */
  function mailRewards(raw) {
    var out = {};
    MAIL_KEYS.forEach(function (k) {
      var n = Math.floor(Number(raw && raw[k]) || 0);
      if (n > 0) out[k] = n;
    });
    return out;
  }
  function mailHasGift(m) { return !!(m && m.rewards && Object.keys(m.rewards).length); }
  function mailGiftText(rewards) {
    var parts = [];
    MAIL_KEYS.forEach(function (k) {
      var n = Math.floor(Number(rewards && rewards[k]) || 0);
      if (n > 0) parts.push(mailIcon(k) + ' ' + MAIL_NAME[k] + ' +' + fmt(n));
    });
    return parts.join(' · ');
  }
  function mailGiftChips(rewards) {
    var parts = [];
    MAIL_KEYS.forEach(function (k) {
      var n = Math.floor(Number(rewards && rewards[k]) || 0);
      if (n > 0) parts.push('<span class="mg-chip ' + k + '">' + mailIcon(k) + ' ' + MAIL_NAME[k] + ' <b>+' + fmt(n) + '</b></span>');
    });
    return parts.join('');
  }

  /** /mails 스냅샷 → 정리된 배열 (id · key · 정리된 rewards) */
  function parseMails(obj) {
    var list = [];
    if (obj && typeof obj === 'object') {
      Object.keys(obj).forEach(function (k) {
        var r = obj[k];
        if (!r || typeof r !== 'object' || Array.isArray(r)) return;
        list.push({
          id: String(r.id || k),
          key: k,
          ts: Number(r.ts) || 0,
          from: String(r.from || 'Singmingee'),
          target: String(r.target || 'all'),
          title: String(r.title == null ? '' : r.title).slice(0, 80) || '(제목 없음)',
          body: String(r.body == null ? '' : r.body).slice(0, 2000),
          rewards: mailRewards(r.rewards)
        });
      });
    }
    list.sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); });
    return list;
  }

  function mailTargetsMe(m) {
    if (!auth.user) return false;
    if (m && m.targetId) return normId(m.targetId) === normId(auth.user.id);
    var t = normId(m && m.target ? m.target : 'all');
    return !t || t === 'all' || t === normId(auth.user.id);
  }
  function allMails() { return mailState.list || []; }
  function myMails() { return allMails().filter(mailTargetsMe); }
  function findMail(id) {
    var hit = null;
    allMails().forEach(function (m) { if (!hit && m.id === id) hit = m; });
    return hit;
  }
  function mailIsRead(m) { return !!(m && state.readMails && state.readMails[m.id]); }
  function mailIsClaimed(m) { return !!(m && state.claimedMails && state.claimedMails[m.id]); }
  /** 목록 상태 배지: 🎁 선물 미수령 / 💌 안 읽음 / ✓ 확인 완료 */
  function mailStatusOf(m) {
    if (mailHasGift(m) && !mailIsClaimed(m)) return { cls: 'gift', label: ico('gift') + ' 선물 미수령' };
    if (!mailIsRead(m)) return { cls: 'new', label: ico('mail-heart') + ' 안 읽음' };
    return { cls: 'done', label: '✓ 확인 완료' };
  }
  function mailPendingCount() {
    if (!auth.user) return 0;
    return myMails().filter(function (m) {
      return (mailHasGift(m) && !mailIsClaimed(m)) || !mailIsRead(m);
    }).length;
  }
  function mailWhen(ts) {
    if (!ts) return '';
    var d = new Date(ts);
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return (d.getMonth() + 1) + '.' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  /** 상단 📬 우편함 버튼의 알림 배지 (안 읽음 + 선물 미수령) */
  function updateMailBadge() {
    var dot = $('#mailDot');
    if (!dot) return;
    var n = mailPendingCount();
    dot.hidden = !(n > 0);
    dot.textContent = n > 99 ? '99+' : String(n || 0);
    var btn = $('#btnMail');
    if (btn) btn.classList.toggle('has-mail', n > 0);
  }

  /* ── 불러오기 · 실시간 구독 ──────────────────────────────────────────── */
  function loadMails(force) {
    if (!auth.user || !window.GachaFB) return Promise.resolve(mailState.list || []);
    if (!force && mailState.list) return Promise.resolve(mailState.list);
    mailState.loading = true;
    mailState.loadAt = Date.now();
    return FB.loadMails().then(function (obj) {
      mailState.loading = false;
      mailState.err = '';
      mailState.tree = (obj && typeof obj === 'object') ? obj : {};
      mailState.list = parseMails(mailState.tree);
      updateMailBadge();
      if (currentModal && currentModal.id === 'mail') refreshModal();
      return mailState.list;
    }, function (err) {
      mailState.loading = false;
      mailState.err = '우편을 불러오지 못했어요 — 네트워크 상태를 확인하고 다시 시도해 주세요.';
      /* 🛡️ 이미 받아 둔 목록은 지우지 않습니다 (잠깐 끊겼다고 우편함이 비지 않게) */
      if (!mailState.list) mailState.list = null;
      console.warn('mails load failed', err);
      if (currentModal && currentModal.id === 'mail') refreshModal();
      return mailState.list || [];
    });
  }

  /** /gacha/mails 실시간 구독(SSE) — 플레이 중 새 우편이 도착하면 바로 알림 */
  function subscribeMails() {
    if (!auth.user || mailState.src) return;
    if (!canOpenSSE()) { startMailPolling(); return; }   // 📡 연결 예산이 없으면 폴링으로
    try {
      var src = new EventSource(FB.BASE + '/mails.json');
      sseOpened();
      var onEvent = function (ev) {
        streamApply(mailState.tree, ev, function (next) {
          mailState.tree = (next && typeof next === 'object') ? next : {};
          mailState.list = parseMails(mailState.tree);
          updateMailBadge();
          scanMailNotifications();
          if (currentModal && currentModal.id === 'mail') refreshModal();
        });
      };
      src.addEventListener('put', onEvent);
      src.addEventListener('patch', onEvent);
      src.onerror = function () {
        /* EventSource 는 자동 재연결 — 그래도 막히면 폴링으로 보완 */
        if (src.readyState === 2) { try { src.close(); } catch (e) {} if (mailState.src === src) { mailState.src = null; sseClosed(); } startMailPolling(); }
      };
      mailState.src = src;
    } catch (e) {
      mailState.src = null;
      startMailPolling();
    }
  }

  var mailPollTried = false;
  function startMailPolling() {
    if (mailState.pollTimer || mailPollTried) return;
    mailPollTried = true;
    mailState.pollTimer = setInterval(function () {
      if (!auth.user || document.hidden) return;
      loadMails(true).then(function () { scanMailNotifications(); });
    }, 45000);
  }

  function stopMailsForUser() {
    if (mailState.src) { try { mailState.src.close(); } catch (e) {} mailState.src = null; }
    if (mailState.pollTimer) { clearInterval(mailState.pollTimer); mailState.pollTimer = null; }
    mailPollTried = false;
    mailState.list = null;
    mailState.tree = {};
    mailState.view = null;
    mailState.err = '';
    mailState.loading = false;
    resetMailLedger();
    hideMailNotif();
    updateMailBadge();
  }

  /** 로그인 직후: 우편 불러오기 → 아직 안 띄운 새 우편 알림 → 실시간 구독 */
  function startMailsForUser() {
    if (!auth.user) return;
    ensureMailState();
    updateMailBadge();
    /* 🛡️ 수령 원장을 먼저 불러와 state 로 병합 — 기록이 덮어써졌어도 화면이 바로 복구됩니다 */
    loadMailLedger(true);
    loadMails(true).then(function () {
      scanMailNotifications();
      subscribeMails();
    }, function () { subscribeMails(); startMailPolling(); });
  }

  /* ── 🔔 도착 알림 창 ────────────────────────────────────────────────── */
  /** 아직 알림을 띄우지 않은 새 우편 찾기 → 알림 표시 + seenMailNotifs 기록 */
  function scanMailNotifications() {
    if (!auth.user) return;
    ensureMailState();
    var fresh = myMails().filter(function (m) { return !state.seenMailNotifs[m.id]; });
    if (!fresh.length) return;
    if (titleOn) { titlePending.mail = true; return; }   // 타이틀 화면에서는 게임 시작 후 알림
    fresh.forEach(function (m) { state.seenMailNotifs[m.id] = true; });
    saveState();
    markMailLedger('seen', fresh.map(function (m) { return m.id; }));
    updateMailBadge();
    showMailNotif(fresh);
  }

  function hideMailNotif() {
    var el = $('#mailNotif');
    if (!el) return;
    el.classList.remove('is-on');
    el.hidden = true;
    el.innerHTML = '';
  }

  function showMailNotif(items) {
    if (!items || !items.length) return;
    var el = $('#mailNotif');
    if (!el) {
      el = document.createElement('div');
      el.id = 'mailNotif';
      el.className = 'mail-notif';
      el.setAttribute('role', 'alert');
      document.body.appendChild(el);
    }
    var first = items[0];
    var gifts = {};
    var hasGift = false;
    items.forEach(function (m) {
      if (!mailHasGift(m)) return;
      hasGift = true;
      MAIL_KEYS.forEach(function (k) { gifts[k] = (gifts[k] || 0) + (m.rewards[k] || 0); });
    });
    var extra = items.length > 1 ? '<i class="mn-more">외 ' + (items.length - 1) + '통</i>' : '';
    el.innerHTML =
      '<div class="mn-card' + (hasGift ? ' gift' : '') + '">' +
        '<span class="mn-ico" aria-hidden="true">' + (hasGift ? ico('gift') : ico('mail-heart')) + '</span>' +
        '<div class="mn-body">' +
          '<p class="mn-kicker">' + ico('mailbox') + ' 새 우편 도착' + extra + '</p>' +
          '<b class="mn-title">' + (hasGift ? ico('gift') + ' 우편함에 선물이 도착했습니다!' : ico('mail-heart') + ' 우편함에 메시지가 도착했습니다!') + '</b>' +
          '<p class="mn-sub">' + esc(first.title) + '</p>' +
          (hasGift ? '<p class="mn-gifts">' + mailGiftChips(gifts) + '</p>' : '') +
        '</div>' +
        '<div class="mn-actions">' +
          '<button type="button" class="solid-btn sm" data-mn="open">' + ico('mailbox') + ' 우편함 열기</button>' +
          '<button type="button" class="ghost-btn sm" data-mn="close">닫기</button>' +
        '</div>' +
      '</div>';
    el.hidden = false;
    el.onclick = function (ev) {
      var b = ev.target && ev.target.closest ? ev.target.closest('[data-mn]') : null;
      if (!b) return;
      if (b.dataset.mn === 'open') { hideMailNotif(); openMailbox(first.id); }
      else hideMailNotif();
    };
    requestAnimationFrame(function () { el.classList.add('is-on'); });
    if (window.Sound) { try { Sound.ui('on'); } catch (e) {} }
  }

  /* ── 📬 우편함 모달 ────────────────────────────────────────────────── */
  function openMailbox(mailId) {
    if (!auth.user) { showGate(); return; }
    mailState.view = mailId || null;
    openModal('mail', ico('mailbox') + ' 우편함', renderMailbox);
  }
  function refreshMailbox() {
    if (currentModal && currentModal.id === 'mail') refreshModal();
  }

  function mailboxItemHtml(m) {
    var st = mailStatusOf(m);
    var isOpen = mailState.view === m.id;
    var claimed = mailIsClaimed(m);
    var gift = mailHasGift(m);
    return '<div class="mail-item' + (isOpen ? ' is-open' : '') + (gift ? ' is-gift' : '') + '" data-mail-item="' + esc(m.id) + '">' +
      '<button type="button" class="mail-sum" data-mail-toggle="' + esc(m.id) + '">' +
        '<span class="mi-ico" aria-hidden="true">' + (gift ? ico('gift') : ico('mail-heart')) + '</span>' +
        '<span class="mi-main">' +
          '<b class="mi-title">' + esc(m.title) + '</b>' +
          '<i class="mi-meta">' + esc(m.from) + ' · ' + mailWhen(m.ts) + '</i>' +
        '</span>' +
        '<span class="mi-state ' + st.cls + '">' + st.label + '</span>' +
      '</button>' +
      (isOpen ? '<div class="mail-detail">' +
        (m.body ? '<p class="md-body">' + esc(m.body) + '</p>' : '') +
        (gift ? '<div class="md-gifts">' + mailGiftChips(m.rewards) + '</div>' : '<p class="md-nogift">첨부된 선물은 없어요.</p>') +
        '<div class="md-foot">' +
          (gift
            ? (claimed
              ? '<span class="md-done">✓ 선물 수령 완료</span>'
              : '<button type="button" class="solid-btn sm" data-mail-claim="' + esc(m.id) + '">' + ico('gift') + ' 선물 받기</button>')
            : '<span class="md-done">' + (mailIsRead(m) ? '✓ 확인한 메시지예요' : '확인하면 읽음 처리돼요') + '</span>') +
          '<span class="md-date">' + mailWhen(m.ts) + '</span>' +
        '</div>' +
      '</div>' : '') +
    '</div>';
  }

  function renderMailbox(body) {
    if (!auth.user) { body.innerHTML = '<p class="empty-note">로그인하면 우편함을 볼 수 있어요.</p>'; return; }
    ensureMailState();
    if (!mailState.list) {
      /* ⚠️ 한 번 실패했으면 자동 재시도를 반복하지 않고 바로 '다시 시도' 버튼을 줍니다 (무한 '불러오는 중' 방지) */
      if (mailState.err && !mailState.loading) {
        body.innerHTML = '<div class="mail-err">' + ico('warn') + ' <b>' + esc(mailState.err) + '</b>' +
          '<button type="button" class="ghost-btn sm" id="mailRetry">' + ico('refresh') + ' 다시 시도</button></div>';
        var rb0 = $('#mailRetry', body);
        if (rb0) rb0.addEventListener('click', function () {
          mailState.err = ''; rb0.disabled = true;
          body.innerHTML = '<p class="empty-note">우편함을 불러오는 중…</p>';
          loadMails(true).then(function () { refreshMailbox(); scanMailNotifications(); updateMailBadge(); });
        });
        return;
      }
      body.innerHTML = '<p class="empty-note">우편함을 불러오는 중…</p>';
      if (!mailState.loading) {
        loadMails(true).then(function () { refreshMailbox(); scanMailNotifications(); updateMailBadge(); });
      } else {
        setTimeout(refreshMailbox, 9000);
      }
      return;
    }
    var mine = myMails();
    var pend = mailPendingCount();
    var giftsLeft = mine.filter(function (m) { return mailHasGift(m) && !mailIsClaimed(m); }).length;
    body.innerHTML =
      '<div class="mail-head">' +
        '<div class="mail-hinfo">' +
          '<b>' + ico('mailbox') + ' 내 우편함</b>' +
          '<span>총 <b>' + mine.length + '</b>통 · 안 읽음/미수령 <b>' + pend + '</b>통' + (giftsLeft ? ' · ' + ico('gift') + ' 선물 미수령 <b>' + giftsLeft + '</b>통' : '') + '</span>' +
        '</div>' +
        '<div class="mail-actions">' +
          '<button type="button" class="solid-btn sm" id="mailClaimAll"' + (pend ? '' : ' disabled') + '>' + ico('inbox') + ' 전체 받기 / 모두 읽음</button>' +
          (isOwner() ? '<button type="button" class="ghost-btn sm owner" id="mailSendOpen">' + ico('mail') + ' 우편 보내기</button>' : '') +
          '<button type="button" class="ghost-btn sm" id="mailReload" title="새로고침">' + ico('refresh') + '</button>' +
        '</div>' +
      '</div>' +
      (mailState.err ? '<div class="mail-err">' + ico('warn') + ' <b>' + esc(mailState.err) + '</b><button type="button" class="ghost-btn sm" id="mailRetry">' + ico('refresh') + ' 다시 시도</button></div>' : '') +
      (mine.length
        ? '<div class="mail-list">' + mine.map(mailboxItemHtml).join('') + '</div>'
        : '<div class="mail-empty"><span aria-hidden="true">' + ico('mailbox') + '</span><b>' + (mailState.err ? '우편을 불러오지 못했어요' : '아직 도착한 우편이 없어요') + '</b><i>' + (mailState.err ? '아래 <b>다시 시도</b>를 눌러 주세요' : '관리자가 선물이나 메시지를 보내면 여기로 도착해요!') + '</i></div>') +
      (isOwner() ? '<p class="mail-owner-note">' + ico('crown') + ' Singmingee 전용 — <b>' + ico('mail') + ' 우편 보내기</b>로 전체/특정 유저에게 선물·메시지를 보낼 수 있어요.</p>' : '');

    var allBtn = $('#mailClaimAll', body);
    if (allBtn) allBtn.addEventListener('click', claimAllMails);
    var reloadBtn = $('#mailReload', body);
    if (reloadBtn) reloadBtn.addEventListener('click', function () { loadMails(true).then(function () { refreshMailbox(); }); });
    var retryBtn = $('#mailRetry', body);
    if (retryBtn) retryBtn.addEventListener('click', function () {
      mailState.err = '';
      retryBtn.disabled = true;
      loadMails(true).then(function () { refreshMailbox(); });
    });
    var sendBtn = $('#mailSendOpen', body);
    if (sendBtn) sendBtn.addEventListener('click', function () { openMailSend(); });
    $$('[data-mail-toggle]', body).forEach(function (b) {
      b.addEventListener('click', function () { toggleMailDetail(b.dataset.mailToggle); });
    });
    $$('[data-mail-claim]', body).forEach(function (b) {
      b.addEventListener('click', function () { claimMail(b.dataset.mailClaim); });
    });
  }

  /** 우편 펼치기/접기 — 펼치면 읽음 처리 */
  function toggleMailDetail(id) {
    ensureMailState();
    if (mailState.view === id) { mailState.view = null; refreshMailbox(); return; }
    mailState.view = id;
    var m = findMail(id);
    if (m && !mailIsRead(m)) {
      state.readMails[m.id] = true;
      saveState();
      markMailLedger('read', [m.id]);
      updateMailBadge();
    }
    refreshMailbox();
  }

  /** 🎁 선물 받기 — 즉시 지급 + Sound + 활동 로그 + saveState({immediate:true}) 로 중복 수령 방지 */
  function claimMail(id) {
    var m = findMail(id);
    if (!m || !auth.user) return Promise.resolve(false);
    ensureMailState();
    if (mailIsClaimed(m)) { toast('이미 받은 우편이에요.', 'warn'); return Promise.resolve(false); }
    if (!mailHasGift(m)) {
      state.readMails[m.id] = true;
      saveState({ immediate: true });
      markMailLedger('read', [m.id]);
      updateMailBadge();
      refreshMailbox();
      return Promise.resolve(false);
    }
    /* 🛡️ 서버 원장 확인 — 기록이 덮어써져 화면상 '미수령'이어도 이미 받은 우편은 지급하지 않습니다 */
    return mailAlreadyClaimedOnServer(m.id).then(function (already) {
      if (already) {
        ensureMailState();
        state.claimedMails[m.id] = true;
        state.readMails[m.id] = true;
        saveState({ immediate: true });
        updateMailBadge();
        refreshMailbox();
        toast('이미 받은 우편이에요 — 수령 기록을 복구했어요. (중복 지급 방지)', 'warn');
        return false;
      }
      return markMailLedger('claimed', [m.id]).then(function () { grantClaimedMail(m); return true; });
    });
  }
  /** 선물 지급 + 수령 기록 저장 (claimMail · claimAllMails 공통) */
  function grantClaimedMail(m) {
    MAIL_KEYS.forEach(function (k) {
      var n = m.rewards[k] || 0;
      if (!n) return;
      if (k === 'stamina') E.staminaGain(state, n, Date.now());   // ⚡ 번개 에너지 — 100 초과 적립 허용(최대 300)
      else if (k === 'gems') state.gems = (Number(state.gems) || 0) + n;
      else state[k] = (Number(state[k]) || 0) + n;
    });
    ensureMailState();
    state.claimedMails[m.id] = true;
    state.readMails[m.id] = true;
    markMailLedger('read', [m.id]);
    saveState({ immediate: true });
    renderStatus();
    updateMailBadge();
    if (window.Sound) { try { Sound.ui('on'); Sound.reveal.card('SSS'); } catch (e) {} }
    logActivity('mailClaim', '📬 우편 선물 수령 · ' + m.title + ' · ' + mailGiftText(m.rewards),
      { mailId: m.id, tickets: m.rewards.tickets || 0, stdTickets: m.rewards.stdTickets || 0, suppTickets: m.rewards.suppTickets || 0, specialTickets: m.rewards.specialTickets || 0, gems: m.rewards.gems || 0, stamina: m.rewards.stamina || 0 });
    toast('🎁 선물을 받았어요 · ' + mailGiftText(m.rewards), 'gold');
    refreshMailbox();
    return true;
  }

  /** 📥 전체 받기 / 모두 읽음 — 수령 전에 서버 원장을 먼저 확인해 중복 지급을 막습니다 */
  function claimAllMails() {
    if (!auth.user) return;
    ensureMailState();
    var uid = auth.user.id;
    var ready = (window.GachaFB && FB.loadMailLedger) ? FB.loadMailLedger(uid).then(function (raw) {
      mailLedger.loaded = true; mergeMailLedger(raw);
    }, function () {}) : Promise.resolve();
    return ready.then(function () { return doClaimAllMails(); });
  }
  function doClaimAllMails() {
    if (!auth.user) return;
    ensureMailState();
    var got = { tickets: 0, stdTickets: 0, suppTickets: 0, specialTickets: 0, gems: 0, stamina: 0 };
    var claimed = 0, readOnly = 0, skipped = 0;
    var claimedIds = [], readIds = [];
    myMails().forEach(function (m) {
      if (mailHasGift(m)) {
        if (mailIsClaimed(m)) return;
        if (mailLedger.claimed[m.id]) { skipped += 1; state.claimedMails[m.id] = true; state.readMails[m.id] = true; return; }   // 🛡️ 원장상 이미 수령
        MAIL_KEYS.forEach(function (k) { got[k] += m.rewards[k] || 0; });
        state.claimedMails[m.id] = true;
        state.readMails[m.id] = true;
        claimedIds.push(m.id); readIds.push(m.id);
        claimed += 1;
      } else if (!mailIsRead(m)) {
        if (mailLedger.read[m.id]) { state.readMails[m.id] = true; return; }
        state.readMails[m.id] = true;
        readIds.push(m.id);
        readOnly += 1;
      }
    });
    if (!claimed && !readOnly && !skipped) { toast('받을 우편이 없어요.'); markMailLedger('read', readIds); return; }
    markMailLedger('claimed', claimedIds);
    markMailLedger('read', readIds);
    if (claimed) {
      state.tickets = (Number(state.tickets) || 0) + got.tickets;
      state.stdTickets = (Number(state.stdTickets) || 0) + got.stdTickets;
      /* 🎫 파트너 티켓도 함께 지급 — 일괄 수령에서 빠져 "우편을 받았는데 파트너 티켓이 안 들어오던" 문제 수정 */
      state.suppTickets = (Number(state.suppTickets) || 0) + (got.suppTickets || 0);
      /* 🎫 스페셜 티켓도 함께 지급 — 일괄 수령에서 빠져 "우편을 받았는데 스페셜 티켓이 안 들어오던" 문제 수정 */
      state.specialTickets = (Number(state.specialTickets) || 0) + (got.specialTickets || 0);
      state.gems = (Number(state.gems) || 0) + got.gems;
      if (got.stamina) E.staminaGain(state, got.stamina, Date.now());   // ⚡ 번개 에너지 — 100 초과 적립 허용(최대 300)
      if (window.Sound) { try { Sound.ui('on'); Sound.reveal.card('SSS'); } catch (e) {} }
      logActivity('mailClaim', '📬 우편 ' + claimed + '통 선물 일괄 수령 · ' + mailGiftText(got),
        { mails: claimed, tickets: got.tickets, stdTickets: got.stdTickets, suppTickets: got.suppTickets || 0, specialTickets: got.specialTickets || 0, gems: got.gems, stamina: got.stamina || 0 });
    }
    saveState({ immediate: true });
    renderStatus();
    updateMailBadge();
    var msg = [];
    if (claimed) msg.push('선물 ' + claimed + '통 수령 · ' + mailGiftText(got));
    if (readOnly) msg.push('메시지 ' + readOnly + '통 읽음');
    if (skipped) msg.push('이미 받은 우편 ' + skipped + '통은 건너뜀');
    toast('📥 ' + msg.join(' · '), 'gold');
    refreshMailbox();
  }

  /* ── ✉️ 우편 보내기 (Singmingee 전용) ───────────────────────────────── */
  function openMailSend() {
    if (!isOwner()) { toast('우편 발송은 Singmingee 계정 전용이에요.', 'warn'); return; }
    mailCompose.msg = '';
    mailCompose.msgKind = '';
    openModal('mailsend', ico('mail') + ' 우편 보내기', renderMailSend);
  }

  function renderMailSend(box) {
    if (!auth.user || !isOwner()) {
      box.innerHTML = '<p class="empty-note">권한이 없어요. Singmingee 계정 전용 기능이에요.</p>';
      return;
    }
    var all = allMails();
    var recent = all.slice(0, 12);
    box.innerHTML =
      '<div class="codes-note">전체 유저 또는 <b>@아이디</b> 한 명에게 <b>메시지 + 선물</b>을 보냅니다. 선물 수량이 모두 0이면 <b>일반 메시지 우편</b>이 되고, 하나라도 있으면 <b>선물 우편</b>(' + ico('gift') + ')으로 도착 알림이 떠요. 저장 위치 <code>/gacha/mails</code></div>' +
      '<div class="mail-form">' +
        '<div class="mf-label">발송 대상</div>' +
        '<div class="mf-targets">' +
          '<button type="button" class="mf-tab' + (mailCompose.target === 'all' ? ' is-on' : '') + '" data-mtarget="all">' + ico('megaphone') + ' 전체 유저</button>' +
          '<button type="button" class="mf-tab' + (mailCompose.target === 'one' ? ' is-on' : '') + '" data-mtarget="one">' + ico('user') + ' 특정 유저</button>' +
        '</div>' +
        '<label class="mf-field mf-id"' + (mailCompose.target === 'one' ? '' : ' hidden') + '>@아이디' +
          '<input id="mfTo" list="mfUserList" maxlength="17" placeholder="예: seungmin304" value="' + esc(mailCompose.to) + '" />' +
        '</label>' +
        '<datalist id="mfUserList"></datalist>' +
        '<label class="mf-field">제목<input id="mfTitle" maxlength="60" placeholder="예: 신규 업데이트 기념 선물" value="' + esc(mailCompose.title) + '" /></label>' +
        '<label class="mf-field">메시지 내용<textarea id="mfBody" maxlength="800" rows="4" placeholder="유저에게 보여질 내용을 적어 주세요">' + esc(mailCompose.body) + '</textarea></label>' +
        '<div class="mf-label">선물 첨부 (선택)</div>' +
        '<div class="mf-gifts">' +
          '<label>' + ico('ticket') + ' 픽업 티켓<input id="mfTickets" type="number" min="0" max="99999" value="' + (mailCompose.tickets || 0) + '" /></label>' +
          '<label>' + ico('galaxy') + ' 상시 티켓<input id="mfStd" type="number" min="0" max="99999" value="' + (mailCompose.stdTickets || 0) + '" /></label>' +
          '<label>' + SUPP_ICON + ' 파트너 티켓<input id="mfSupp" type="number" min="0" max="99999" value="' + (mailCompose.suppTickets || 0) + '" /></label>' +
          '<label>' + SPEC_TICKET_ICON + ' 스페셜 티켓<input id="mfSpecTickets" type="number" min="0" max="99999" value="' + (mailCompose.specialTickets || 0) + '" /></label>' +
          '<label><i class="jade" aria-hidden="true"></i> 은하옥<input id="mfGems" type="number" min="0" max="9999999" value="' + (mailCompose.gems || 0) + '" /></label>' +
          '<label>' + ico('stamina') + ' 번개 에너지<input id="mfStamina" type="number" min="0" max="300" value="' + (mailCompose.stamina || 0) + '" title="최대 300/100 까지 초과 적립됩니다" /></label>' +
        '</div>' +
        '<div class="mf-send">' +
          '<button type="button" class="solid-btn" id="mfSend">' + ico('send') + ' 우편 발송</button>' +
          '<span class="mf-msg ' + (mailCompose.msgKind || '') + '" id="mfMsg">' + esc(mailCompose.msg) + '</span>' +
        '</div>' +
      '</div>' +
      '<p class="sub-h">최근 발송 우편 <span class="cnt-pill">' + all.length + '</span>' +
        ' <button type="button" class="ghost-btn sm" id="mfReload" title="목록 새로고침">' + ico('refresh') + '</button></p>' +
      (all.length
        ? '<div class="mail-sentlist">' + recent.map(function (m) {
            return '<div class="ms-row">' +
              '<span class="ms-ico" aria-hidden="true">' + (mailHasGift(m) ? ico('gift') : ico('mail-heart')) + '</span>' +
              '<span class="ms-main"><b>' + esc(m.title) + '</b><i>' + (m.target === 'all' ? ico('megaphone') + ' 전체' : esc(m.target)) + ' · ' + mailWhen(m.ts) + (mailHasGift(m) ? ' · ' + mailGiftText(m.rewards) : '') + '</i></span>' +
              '<button type="button" class="ghost-btn sm danger" data-mdel="' + esc(m.key) + '" title="이 우편 삭제">' + ico('trash') + '</button>' +
            '</div>';
          }).join('') + '</div>'
        : '<p class="empty-note">' + (mailState.list ? '아직 보낸 우편이 없어요.' : (mailState.err || '발송 목록을 불러오는 중…')) + '</p>');

    $$('[data-mtarget]', box).forEach(function (b) {
      b.addEventListener('click', function () {
        readComposeFromDom(box);
        mailCompose.target = b.dataset.mtarget === 'one' ? 'one' : 'all';
        refreshModal();
      });
    });
    var send = $('#mfSend', box);
    if (send) send.addEventListener('click', function () { doSendMail(box); });
    var reload = $('#mfReload', box);
    if (reload) reload.addEventListener('click', function () { loadMails(true).then(function () { refreshModal(); }); });
    $$('[data-mdel]', box).forEach(function (b) {
      b.addEventListener('click', function () { deleteMailRecord(b.dataset.mdel); });
    });

    // @아이디 자동완성 (기존 유저 목록) — 실패해도 무시
    if (window.GachaFB) {
      FB.loadUsers().then(function (users) {
        var dl = $('#mfUserList', box);
        if (!dl || !users) return;
        var ids = Object.keys(users).filter(function (k) { return users[k] && typeof users[k] === 'object'; }).sort();
        dl.innerHTML = ids.map(function (k) { return '<option value="@' + esc(k) + '">' + esc((users[k].nick || k)) + '</option>'; }).join('');
      }, function () {});
    }
  }

  function readComposeFromDom(box) {
    box = box || document.getElementById('modalBody');
    if (!box) return;
    var v = function (sel) { var el = $(sel, box); return el ? el.value : ''; };
    var n = function (sel) { var el = $(sel, box); return Math.max(0, Math.floor(Number(el && el.value) || 0)); };
    mailCompose.to = String(v('#mfTo') || '').trim();
    mailCompose.title = String(v('#mfTitle') || '').trim();
    mailCompose.body = String(v('#mfBody') || '').trim();
    mailCompose.tickets = n('#mfTickets');
    mailCompose.stdTickets = n('#mfStd');
    mailCompose.suppTickets = n('#mfSupp');
    mailCompose.specialTickets = n('#mfSpecTickets');
    mailCompose.gems = n('#mfGems');
    mailCompose.stamina = Math.min(STAMINA_CAP, n('#mfStamina'));
  }

  function doSendMail(box) {
    if (!isOwner()) { toast('우편 발송은 Singmingee 계정 전용이에요.', 'warn'); return; }
    readComposeFromDom(box);
    var msgEl = $('#mfMsg', box);
    var fail = function (t) {
      mailCompose.msg = t; mailCompose.msgKind = 'err';
      if (msgEl) { msgEl.textContent = t; msgEl.className = 'mf-msg err'; }
      toast(t, 'warn');
    };
    if (!mailCompose.title) return fail('제목을 입력해 주세요.');
    if (mailCompose.busy) return;
    var target = 'all';
    if (mailCompose.target !== 'one') { writeMail('all', ''); return; }

    /* 🎯 특정 유저 — @붙임/대소문자/닉네임 입력을 모두 받아 실제 계정을 찾아 보냅니다.
       (없는 아이디로 보내면 아무도 받지 못한 채 조용히 사라지던 문제 방지) */
    var typed = String(mailCompose.to || '').trim();
    if (!typed) return fail('보낼 유저의 @아이디(또는 닉네임)를 입력해 주세요.');
    mailCompose.busy = true;
    var btn = $('#mfSend', box);
    if (btn) { btn.disabled = true; btn.textContent = '발송 중…'; }
    resolveMailTarget(typed).then(function (hit) {
      if (!hit) {
        mailCompose.busy = false;
        if (btn) { btn.disabled = false; niText(btn, '우편 발송'); }
        fail('「' + typed + '」 유저를 찾을 수 없어요 — @아이디 또는 닉네임을 다시 확인해 주세요.');
        return;
      }
      writeMail('@' + hit.id, hit.id);
    }, function () {
      mailCompose.busy = false;
      if (btn) { btn.disabled = false; niText(btn, '우편 발송'); }
      fail('유저 정보를 확인하지 못했어요. 서버 연결을 확인해 주세요.');
    });
  }

  /** 입력값(@아이디 · 아이디 · 닉네임 · 대소문자 혼용) → 실제 유저 { id, nick } */
  function resolveMailTarget(typed) {
    var want = normId(typed);
    if (!want) return Promise.resolve(null);
    if (validId(want)) {
      return FB.loadUser(want).then(function (u) {
        if (u && typeof u === 'object' && (u.id || u.nick)) return { id: String(u.id || want).toLowerCase(), nick: u.nick || '' };
        return lookupByNick(want);
      }, function () { return lookupByNick(want); });
    }
    return lookupByNick(want);
  }
  function lookupByNick(want) {
    return FB.loadUsers().then(function (users) {
      if (!users || typeof users !== 'object') return null;
      var keys = Object.keys(users).filter(function (k) { return users[k] && typeof users[k] === 'object'; });
      var exact = keys.filter(function (k) { return String(k).toLowerCase() === want; })[0];
      if (exact) return { id: exact.toLowerCase(), nick: users[exact].nick || '' };
      var byNick = keys.filter(function (k) {
        return String(users[k].nick || '').trim().toLowerCase() === want;
      })[0];
      if (byNick) return { id: byNick.toLowerCase(), nick: users[byNick].nick || '' };
      return null;
    }, function () { return null; });
  }

  /** 실제 저장 — target '@아이디' 또는 'all' */
  function writeMail(target, targetId) {
    var box = document.getElementById('modalBody');
    var btn = box ? $('#mfSend', box) : null;
    var msgEl = box ? $('#mfMsg', box) : null;
    var fail = function (t) {
      mailCompose.msg = t; mailCompose.msgKind = 'err';
      if (msgEl) { msgEl.textContent = t; msgEl.className = 'mf-msg err'; }
      toast(t, 'warn');
    };
    var id = 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    var rec = {
      id: id,
      ts: Date.now(),
      from: 'Singmingee',
      target: target,
      targetId: targetId || '',
      title: mailCompose.title.slice(0, 60),
      body: mailCompose.body.slice(0, 800),
      rewards: { tickets: mailCompose.tickets, stdTickets: mailCompose.stdTickets, suppTickets: mailCompose.suppTickets, specialTickets: mailCompose.specialTickets, gems: mailCompose.gems, stamina: mailCompose.stamina }
    };
    FB.saveMail(id, rec).then(function () {
      mailCompose.busy = false;
      ensureMailState();
      state.seenMailNotifs[id] = true;      // 내가 보낸 우편으로 내 화면에 알림이 뜨지 않도록
      saveState();
      mailCompose.msg = ico('check') + ' 발송 완료 — ' + (target === 'all' ? ico('megaphone') + ' 전체 유저' : target) + (mailHasGift({ rewards: mailRewards(rec.rewards) }) ? ' · ' + mailGiftText(rec.rewards) : ' · 메시지만');
      mailCompose.msgKind = 'ok';
      mailCompose.title = '';
      mailCompose.body = '';
      mailCompose.tickets = 0;
      mailCompose.stdTickets = 0;
      mailCompose.suppTickets = 0;
      mailCompose.specialTickets = 0;
      mailCompose.gems = 0;
      mailCompose.stamina = 0;
      logActivity('mailSend', '✉️ 우편 발송 · ' + (target === 'all' ? '📢 전체 유저' : target) + ' · ' + rec.title +
        (mailHasGift({ rewards: mailRewards(rec.rewards) }) ? ' · ' + mailGiftText(rec.rewards) : ''),
        { mailId: id, target: target, title: rec.title, tickets: rec.rewards.tickets, stdTickets: rec.rewards.stdTickets, suppTickets: rec.rewards.suppTickets, gems: rec.rewards.gems, stamina: rec.rewards.stamina });
      toast('📬 우편을 보냈어요 — ' + (target === 'all' ? '전체 유저' : target), 'gold');
      loadMails(true).then(function () { refreshModal(); updateMailBadge(); });
    }, function () {
      mailCompose.busy = false;
      if (btn) { btn.disabled = false; niText(btn, '📨 우편 발송'); }
      fail('발송하지 못했어요. 서버 연결을 확인해 주세요.');
    });
  }

  async function deleteMailRecord(key) {
    if (!isOwner()) return;
    var m = null;
    allMails().forEach(function (x) { if (!m && x.key === key) m = x; });
    if (!(await appConfirm({ title: '우편 삭제', tone: 'danger', icon: ico('mail'), message: '우편 「' + (m ? m.title : key) + '」 을(를) 삭제할까요? 모든 유저의 우편함에서 사라집니다.', confirmLabel: '삭제', cancelLabel: '취소' }))) return;
    FB.deleteMail(key).then(function () {
      toast('우편을 삭제했어요.');
      loadMails(true).then(function () { refreshModal(); updateMailBadge(); });
    }, function () { toast('삭제하지 못했어요.', 'warn'); });
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  🌠 파트너(광추) — 도약 배너 · 뽑기 · 보유 · 장착 (v3.29)
   * ================================================================== */
  var supPulling = false;                    // 🌠 파트너 뽑기 진행 중
  var supReturn = null;                      // 🌠 화면에서 ← 돌아갈 모달 { id, title, render }
  var supForm = { editId: null, img: '', gradeFilter: 'all' };   // 👑 관리자 편집 중인 파트너 (null = 새로 추가)

  function supOwned(id) { return Math.max(0, Math.floor(Number((state.supporterInv || {})[id]) || 0)); }

  /** 보유 중인(레지스트리에 있는) 파트너 id 목록 — 높은 등급 순 */
  function supOwnedIds() {
    var inv = state.supporterInv || {};
    return Object.keys(inv).filter(function (id) { return (Number(inv[id]) || 0) > 0 && E.supporterById(id); })
      .sort(function (a, b) {
        var A = E.supporterById(a), B = E.supporterById(b);
        return rank(B.grade) - rank(A.grade) || A.name.localeCompare(B.name);
      });
  }
  /** 이 파트너가 장착된 카드 수 */
  function supEquippedCount(supId) {
    var eq = state.equippedSupporters || {}, n = 0;
    Object.keys(eq).forEach(function (cid) { if (eq[cid] === supId) n += 1; });
    return n;
  }
  function supEquippedCardsTotal() {
    var eq = state.equippedSupporters || {}, n = 0;
    Object.keys(eq).forEach(function (cid) { if (E.supporterById(eq[cid])) n += 1; });
    return n;
  }

  function supArtHtml(sup, cls) {
    var grade = (sup && sup.grade) || 'A';
    var meta = META[grade] || META['A'];
    var body = (sup && sup.img)
      ? '<img class="sa-img" src="' + esc(sup.img) + '" alt="' + esc((sup.name || '') + ' 일러스트') + '" />'
      : '<span class="sa-rays" aria-hidden="true"></span><i class="sa-ring" aria-hidden="true"></i><b class="sa-mark" aria-hidden="true">' + ico('warp') + '</b>';
    return '<div class="' + (cls || 'sup-art') + ' ' + gradeClass(grade) + '" style="--g:' + meta.color + '">' + body +
      '<span class="sa-grade">' + esc(grade) + '</span></div>';
  }

  /** 보너스 스탯 칩 (b = { hp, atk, def, match }) */
  function supBonusChips(b, cls) {
    if (!b) return '';
    var out = '';
    if (b.hp) out += '<span class="sb hp">' + ico('heart') + ' HP +' + fmt(b.hp) + '</span>';
    if (b.atk) out += '<span class="sb atk">' + ico('sword') + ' 공격 +' + fmt(b.atk) + '</span>';
    if (b.def) out += '<span class="sb def">' + ico('shield') + ' 방어 +' + fmt(b.def) + '</span>';
    if (b.match) out += '<span class="sb match">✦ 전용 일치 ×' + E.SUPPORTER_MATCH_MUL + '</span>';
    return out ? '<div class="sup-bonus' + (cls ? ' ' + cls : '') + '">' + out + '</div>' : '';
  }

  function supTargetLabel(sup) {
    if (!sup) return '';
    if (!sup.targetCardId) return '전체 공용';
    var c = E.BY_ID[sup.targetCardId];
    return (c ? c.name : sup.targetCardId) + ' 전용';
  }

  /* ── 🌠 도약 배너 무대 — 등록 0개면 준비 중(잠금), 1개 이상이면 실제 뽑기 ── */
  function supLockedHtml() {
    return '<div class="sup-art" aria-hidden="true">' +
        '<span class="sup-rays"></span><span class="sup-ring"></span>' +
        '<b class="sup-ico">' + ico('warp') + '</b><i class="sup-chip">SUPPORTER</i>' +
      '</div>' +
      '<div class="sup-copy">' +
        '<p class="eyebrow"><span class="pulse-dot"></span> DESTINY SUPPORTER</p>' +
        '<h2 class="sup-title">파트너 <small>· 광추 도약</small></h2>' +
        '<p class="sup-sub">카드 한 장에 파트너 하나 — 지금은 칸만 미리 열어 두었어요.</p>' +
        '<ul class="sup-facts">' +
          '<li><b>1</b><span>카드당 장착 슬롯</span></li>' +
          '<li><b>0</b><span>등록된 파트너</span></li>' +
          '<li><b>준비 중</b><span>관리자 등록 대기</span></li>' +
        '</ul>' +
        '<p class="sup-note">' + ico('warp') + ' <b>파트너</b>는 카드의 전투 스탯(HP·공격력·방어력)을 끌어올리는 장비형 슬롯이에요. ' +
          '관리자가 <b>파트너를 1개 이상 등록하면 이 탭이 바로 열립니다.</b></p>' +
        '<p class="sup-eta">' + ico('lock') + ' 아직 등록된 파트너가 없어요 — 관리자 등록 후 뽑기가 열립니다.</p>' +
      '</div>';
  }

  function renderSupporterStage() {
    /* 🗑️ 폐지된 별도 무대 — 이제 파트너 픽업/복각도 일반 배너와 같은 #heroStage 를 씁니다 */
    var host0 = $('#supporterStage');
    if (host0) { host0.hidden = true; host0.innerHTML = ''; }
    return;
    /* eslint-disable no-unreachable */
    var host = $('#supporterStage');
    if (!host) return;
    var list = E.supporters ? E.supporters() : [];
    if (!list.length) { host.innerHTML = supLockedHtml(); return; }
    /* ♻️ 복각 파트너 — 관리자가 1~3명 지정하면 유저가 골라 뽑을 수 있어요 */
    var rerunEndAt = Math.max(0, Number(bannerEnds.supporterRerun) || 0);
    var rerunLive = !rerunEndAt || Date.now() < rerunEndAt;
    var rerunList = rerunLive ? (E.supporterRerun ? E.supporterRerun() : []) : [];
    var rerunPick = null;
    if (rerunList.length) {
      for (var ri = 0; ri < rerunList.length; ri++) {
        if (rerunList[ri].id === state.suppRerunPick) { rerunPick = rerunList[ri]; break; }
      }
      if (!rerunPick) rerunPick = rerunList[0];
      if (E.setSupporterRerunPick) E.setSupporterRerunPick(state, rerunPick.id);
    }
    var pick = rerunPick || E.supporterPickup() || list[0];
    var owned = supOwnedIds().length;
    var equipped = supEquippedCardsTotal();
    var hard = CFG.hardPity;
    var stack = Math.max(0, Math.floor(Number(state.supPity) || 0));
    host.innerHTML =
      '<div class="sup-live">' +
        '<div class="sup-visual">' +
          supArtHtml(pick, 'sup-art live') +
          '<span class="sup-ribbon">' + (rerunPick ? ico('recycle') + ' 복각 파트너' : ico('warp') + ' 픽업 파트너') + '</span>' +
        '</div>' +
        '<div class="sup-copy">' +
          '<p class="eyebrow"><span class="pulse-dot"></span> DESTINY SUPPORTER · 광추 도약</p>' +
          '<p class="banner-timer" id="supTimer">' + supTimerText() + '</p>' +
          '<h2 class="sup-title">' + esc(pick.name) + ' <small>· ' + esc(pick.grade) + '</small></h2>' +
          '<p class="sup-sub">' + esc(pick.sub || supTargetLabel(pick)) + '</p>' +
          supBonusChips(pick.bonus, 'live') +
          (pick.effect ? '<p class="sup-effect">' + ico('warp') + ' <b>전용 효과</b> — ' + esc(pick.effect) + '</p>' : '') +
          '<p class="sup-target">' + ico('target') + ' 장착 대상 · <b>' + esc(supTargetLabel(pick)) + '</b>' +
            (pick.targetCardId ? ' (일치 시 보너스 ×' + E.SUPPORTER_MATCH_MUL + ')' : '') + '</p>' +
          '<ul class="sup-facts">' +
            '<li><b>' + fmt(list.length) + '</b><span>등록 파트너</span></li>' +
            '<li><b>75%</b><span>최고등급 픽업</span></li>' +
            '<li><b>' + hard + '</b><span>뽑 확정 천장</span></li>' +
            '<li><b>' + fmt(owned) + '</b><span>내 보유 종</span></li>' +
          '</ul>' +
          '<div class="sup-pull">' +
            '<button class="pull-btn" id="btnSupPull1" type="button"><span class="pb-top">1회 뽑기</span>' +
              '<span class="pb-cost">' + SUPP_ICON + ' ' + CFG.costSingle + '</span></button>' +
            '<button class="pull-btn primary" id="btnSupPull10" type="button"><span class="pb-shine" aria-hidden="true"></span>' +
              '<span class="pb-top">10회 뽑기</span><span class="pb-cost">' + SUPP_ICON + ' ' + CFG.costTen + '</span></button>' +
          '</div>' +
          '<p class="sup-stack">' + ico('warp') + ' 파트너 스택 <b>' + fmt(stack) + '</b> / ' + hard +
            (state.supGuaranteed ? ' · <b class="guar">✦ 확천 준비</b>' : '') +
            ' · 보유 <b>' + fmt(state.suppTickets || 0) + '</b> ' + SUPP_ICON + '</p>' +
          '<p class="sup-note-line">' + ico('brightstar') + ' 이 배너에서는 <b>SSS+ 등장 시에만 파트너</b>가 나오고, 그 아래 등급은 <b>일반 카드</b>가 나와요 · 파트너 티켓은 상점 · 은하옥 교환으로 모을 수 있어요 · 장착 <b>' + fmt(equipped) + '</b>장</p>' +
          '<button class="ghost-btn sm sup-mine" id="btnSupMine" type="button">' + ico('warp') + ' 내 파트너 (' + fmt(owned) + '종)</button>' +
          (rerunList.length ?
            '<div class="sup-rerun" id="supRerunRow">' +
              '<div class="sup-rerun-head"><b>' + ico('recycle') + ' 복각 파트너 선택</b>' +
                '<span>' + rerunList.length + '명 중 <b>뽑고 싶은 파트너</b>를 누르면 확률 UP · 최고 등급 등장 시 <b>픽업 75% / 픽뚫 25%</b>' +
                  (rerunEndAt ? ' · ' + ico('hourglass') + ' <b>' + fmtRemain(Math.max(0, rerunEndAt - Date.now())) + '</b> 후 종료' : '') + '</span></div>' +
              '<div class="sup-rerun-row">' + rerunList.map(function (x) {
                var on = rerunPick && rerunPick.id === x.id;
                return '<button class="sup-rerun-item' + (on ? ' is-on' : '') + ' ' + gradeClass(x.grade) + '" style="--g:' + META[x.grade].color + '" type="button" data-sup-rerun="' + esc(x.id) + '">' +
                  supArtHtml(x, 'srr-art') +
                  '<span class="srr-tx"><b>' + esc(x.name) + '</b><i>' + esc(x.grade) + (on ? ' · ✓ 선택됨' : '') + '</i></span>' +
                '</button>';
              }).join('') + '</div>' +
            '</div>' : '') +
        '</div>' +
      '</div>';
    var b1 = $('#btnSupPull1', host), b10 = $('#btnSupPull10', host);
    if (b1) b1.addEventListener('click', function () { doSupporterPull(1); });
    if (b10) b10.addEventListener('click', function () { doSupporterPull(10); });
    var mine = $('#btnSupMine', host);
    if (mine) mine.addEventListener('click', function () { openSupporterBox(); });
    $$('[data-sup-rerun]', host).forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.dataset.supRerun;
        if (!id) return;
        if (E.setSupporterRerunPick) E.setSupporterRerunPick(state, id);
        saveState({ immediate: true });
        if (window.Sound && window.Sound.ui) window.Sound.ui('tap');
        var s = E.supporterById(id);
        toast('♻️ 복각 파트너: ' + (s ? s.name : id) + ' — 최고 등급 등장 시 75% 확률!', 'gold');
        renderSupporterStage();
      });
    });
  }

  function supTimerText() {
    var end = Number(bannerEnds.supporter) || 0;
    if (!end) return ico('hourglass') + ' 상시 진행 중';
    var left = end - Date.now();
    if (left <= 0) return ico('alarm') + ' 종료됨';
    return ico('hourglass') + ' ' + fmtRemain(left) + ' 후 종료';
  }

  /* ── 🌠 파트너 뽑기 실행 ───────────────────────────────────────────── */
  async function doSupporterPull(n) {
    if (supPulling) return;
    /* 🛡️ 메인 픽업·상시·복각 탭이 선택돼 있으면 일반 뽑기로 (파트너 티켓이 새어 나가지 않게) */
    var domNow = selectedBannerDom();
    if (!isPartnerBanner(curBanner) && !isPartnerBanner(domNow)) { doPull(n); return; }
    if (!E.supportersOpen()) { toast('아직 등록된 파트너가 없어요. 관리자가 등록하면 열립니다.', 'warn'); return; }
    if (!auth.user) { showGate(); return; }
    var count = (n >= 10) ? 10 : 1;
    var cost = (count >= 10) ? CFG.costTen : CFG.costSingle;
    var bal = Number(state.suppTickets) || 0;
    if (bal < cost) {
      var shortfall = cost - bal;
      var gemNeed = shortfall * (CFG.gemPerSuppTicket || CFG.gemPerTicket);
      if (state.gems >= gemNeed) {
        var ok = await appExchangeConfirm({
          ticketName: '파트너 티켓', count: count, bal: bal, cost: cost,
          shortfall: shortfall, gemNeed: gemNeed, gems: state.gems
        });
        if (!ok) return;
        var ex = E.exchange(state, shortfall, 'supporter');
        if (ex.error) { toast('은하옥이 부족합니다.', 'warn'); return; }
        saveState();
        renderStatus();
      } else {
        toast('파트너 티켓이 부족해요 · ' + shortfall + '장 부족 (은하옥 ' + fmt(gemNeed) + ' 필요)', 'warn');
        return;
      }
    }
    supPulling = true;
    /* 🌠 파트너 픽업 배너 = 'pickup' · 파트너 복각 배너 = 'rerun' (복각 선택값은 복각 배너에서만 사용) */
    var supMode = (curBanner === 'supprerun') ? 'rerun' : 'pickup';
    var res = E.pullSupporters(state, count, null, supMode);
    if (res.error === 'SUPPORTER_LOCKED') {
      supPulling = false;
      toast('아직 등록된 파트너가 없어요.', 'warn');
      renderSupporterStage(); renderBanner();
      return;
    }
    if (res.error || !res.results || !res.results.length) {
      supPulling = false;
      toast('뽑기를 진행할 수 없습니다.', 'warn');
      return;
    }
    autoBragSssPlus(res.results, { kind: 'supporter' });
    var emberGain = 0, starGain = 0;
    res.results.forEach(function (r) {
      emberGain += (EMBER_PER_GRADE[r.grade] || 10);
      starGain += (STAR_PER_GRADE[r.grade] || 0);
    });
    state.embers = (state.embers || 0) + emberGain;
    state.starlight = (state.starlight || 0) + starGain;
    lastEmberGain = emberGain;
    lastStarGain = starGain;
    saveState();
    renderStatus();
    renderSupporterStage();
    logActivity('pull', '🌠 파트너 ' + count + '회 뽑기 · 최고 ' + res.results.reduce(function (a, b) { return rank(b.grade) > rank(a.grade) ? b : a; }, res.results[0]).grade,
      { count: count, banner: 'supporter', supporters: res.results.map(function (r) { return r.supporterId + ':' + r.grade; }) });
    /* 📢 실시간 대박 뽑기 알림 — SSS · SSS+ 파트너 */
    postLiveAnnounce(res.results.map(function (r) {
      var s = r.supporter || E.supporterById(r.supporterId);
      return { grade: r.grade, name: (s && s.name) || r.supporterId || '파트너' };
    }), 'supporter');
    if (window.Sound && window.Sound.ui) window.Sound.ui('banner');
    supPulling = false;
    /* 🌠 소환 연출만 파트너 전용(성좌 · 프리즘 궤도) — 공개·요약은 일반 뽑기와 똑같은 흐름 */
    var reveal = res.results.map(function (r) {
      if (r.kind === 'card') return r;
      var sup = r.supporter || E.supporterById(r.supporterId);
      var supCard = {};
      Object.keys(sup || {}).forEach(function (k) { supCard[k] = sup[k]; });
      supCard.__supporter = true;
      supCard.id = r.supporterId;
      supCard.title = supCard.sub || '';
      supCard.skills = [];
      supCard.stats = supCard.stats || { hp: 0, atk: 0, def: 0 };
      return {
        kind: 'supporter',
        cardId: r.supporterId,
        supporterId: r.supporterId,
        supporter: sup,
        card: supCard,
        name: r.name,
        grade: r.grade,
        featured: !!r.featured,
        guaranteed: !!r.guaranteed,
        isNew: !!r.isNew,
        banner: 'supporter',
        cycle: r.cycle || 0,
        t: r.t || Date.now()
      };
    });
    var hasTop = res.results.some(function (r) { return r.kind !== 'card' && r.grade === 'SSS+'; });
    Summon.start({ count: count, sssPlus: hasTop, theme: 'supporter' }).then(function (skipped) {
      showResults(reveal, { skip: !!skipped });
    });
  }

  /* ── 🌠 파트너 획득 결과 ───────────────────────────────────────────── */
  function showSupporterResults(results, count, opts) {
    opts = opts || {};
    supReturn = null;
    openModal('supresult', ico('warp') + ' 파트너 뽑기 결과', function (body) {
      var best = results.reduce(function (a, b) { return rank(b.grade) > rank(a.grade) ? b : a; }, results[0]);
      var supN = results.filter(function (r) { return r.kind !== 'card'; }).length;
      var cardN = results.length - supN;
      var cards = results.map(function (r) {
        /* 🌠 SSS+ 아래 등급 — 일반 카드 */
        if (r.kind === 'card') {
          var c = r.card || E.BY_ID[r.cardId];
          if (!c) return '';
          var ownC = ownedCount(c.id);
          return '<div class="sr-item ' + gradeClass(c.grade) + '" style="--g:' + META[c.grade].color + '">' +
              '<div class="sr-artwrap">' + thumbHtml(c) +
                (r.isNew ? '<b class="sr-new">NEW</b>' : '') +
                '<b class="sr-card-tag">' + ico('card') + ' 카드</b>' +
              '</div>' +
              '<div class="sr-info">' +
                '<div class="sr-head"><span class="sr-g">' + esc(c.grade) + '</span><b>' + esc(c.name) + '</b></div>' +
                '<p class="sr-sub">' + esc(c.title || '') + '</p>' +
                '<p class="sr-own">보유 <b>×' + fmt(ownC) + '</b> · ' + ico('bolt') + ' 강화 · ' + ico('growth') + ' 레벨업에 사용할 수 있어요</p>' +
              '</div>' +
            '</div>';
        }
        var sup = r.supporter || E.supporterById(r.supporterId);
        if (!sup) return '';
        var own = supOwned(sup.id);
        return '<div class="sr-item ' + gradeClass(sup.grade) + '" style="--g:' + META[sup.grade].color + '">' +
            '<div class="sr-artwrap">' + supArtHtml(sup, 'sr-art') +
              (r.isNew ? '<b class="sr-new">NEW</b>' : '') +
              (r.featured ? '<b class="sr-pick">픽업</b>' : '') +
            '</div>' +
            '<div class="sr-info">' +
              '<div class="sr-head"><span class="sr-g">' + esc(sup.grade) + '</span><b>' + esc(sup.name) + '</b>' +
                (r.guaranteed ? '<i class="sr-guar">✦ 확천</i>' : '') + '</div>' +
              '<p class="sr-sub">' + esc(sup.sub || '') + '</p>' +
              supBonusChips(sup.bonus) +
              (sup.effect ? '<p class="sr-effect">' + ico('warp') + ' ' + esc(sup.effect) + '</p>' : '') +
              '<p class="sr-own">' + esc(supTargetLabel(sup)) + ' · 보유 <b>×' + fmt(own) + '</b></p>' +
            '</div>' +
          '</div>';
      }).join('');
      var bestName = (best.kind === 'card') ? ((best.card && best.card.name) || best.name || '') : (best.name || '');
      body.innerHTML =
        '<p class="sr-lead">' + ico('warp') + ' ' + count + '회 뽑기 결과 · ' +
          '최고 등급 <b>' + esc(best.grade) + '</b> — ' + esc(bestName) + '!' +
          (lastEmberGain ? ' <span class="ember-gain">' + ico('sparkle') + ' 별빛 잔광 +' + fmt(lastEmberGain) + '</span>' : '') +
          (lastStarGain ? ' <span class="star-gain">' + STAR_ICON + ' 찬란한 별빛 +' + fmt(lastStarGain) + '</span>' : '') +
          ' <span class="sr-lead-note">' + (supN
            ? '파트너 <b>' + supN + '개</b> · 일반 카드 <b>' + cardN + '장</b> — 파트너는 카드 상세 · ' + ico('bolt') + ' 강화 · 배틀 준비의 ' + ico('warp') + ' 슬롯에서 장착할 수 있어요.'
            : 'SSS+ 등장 시에만 파트너가 나와요 — 이번에는 일반 카드 <b>' + cardN + '장</b>을 획득했어요.') + '</span></p>' +
        '<div class="sr-grid">' + cards + '</div>' +
        '<div class="p-actions">' +
          '<button class="solid-btn" id="srMine" type="button">' + ico('warp') + ' 내 파트너</button>' +
          '<button class="ghost-btn" id="srAgain" type="button">한 번 더</button>' +
        '</div>';
      var mine = $('#srMine', body);
      if (mine) mine.addEventListener('click', function () { openSupporterBox(); });
      var again = $('#srAgain', body);
      if (again) again.addEventListener('click', function () {
        var n = count;
        closeModal();
        doSupporterPull(n);
      });
    });
  }

  /* ── 🌠 보유 파트너 · 장착 화면 ─────────────────────────────────────── */
  /** 현재 모달을 기억해 두고 다른 화면으로 이동 (← 돌아오기용) */
  function supPushReturn() {
    if (!currentModal) return;
    supReturn = {
      id: currentModal.id,
      title: modalTitle ? modalTitle.textContent : '',
      render: currentModal.render
    };
  }
  function supBackButton(label) {
    return supReturn ? '<button class="ghost-btn sm" id="supBack" type="button">← ' + esc(label || '이전 화면') + '</button>' : '';
  }

  /** 🌠 내 파트너함 — 보유 목록 + 장착 현황 (카드 없이 여는 화면) */
  function openSupporterBox() {
    supPushReturn();
    openModal('supbox', ico('warp') + ' 내 파트너', renderSupporterBox);
  }
  function renderSupporterBox(body) {
    var ids = supOwnedIds();
    var list = (E.supporters ? E.supporters() : []).concat(E.specialPartners ? E.specialPartners() : []);
    var head = '<div class="sb-head">' +
        '<p class="sb-sum">보유 <b>' + fmt(ids.length) + '</b>종 · 장착 <b>' + fmt(supEquippedCardsTotal()) + '</b>장 · ' +
        '등록 <b>' + fmt(list.length) + '</b>종 <span class="sb-ticket">' + ico('ticket') + ' ' + fmt(state.tickets) + '</span></p>' +
        '<button class="solid-btn sm" id="sbGoto" type="button">' + ico('warp') + ' 파트너 뽑기</button>' +
      '</div>';
    if (!list.length) {
      body.innerHTML = head + '<p class="empty-note">아직 등록된 파트너가 없어요. 관리자가 등록하면 ' + ico('warp') + ' 탭에서 뽑을 수 있어요.</p>' + supBackButton();
      bindSupBack(body);
      return;
    }
    if (!ids.length) {
      body.innerHTML = head + '<p class="empty-note">아직 뽑은 파트너가 없어요. ' + ico('warp') + ' 파트너 뽑기에서 카드에 장착할 파트너를 모아 보세요!</p>' + supBackButton();
      bindSupBack(body);
      bindSbGoto(body);
      return;
    }
    body.innerHTML = head +
      '<div class="sb-list">' + ids.map(function (id) {
        var sup = E.supporterById(id);
        var eq = supEquippedCount(id);
        return '<div class="sb-row ' + gradeClass(sup.grade) + '" style="--g:' + META[sup.grade].color + '">' +
            supArtHtml(sup, 'sb-art') +
            '<div class="sb-main">' +
              '<div class="sb-name"><span class="sb-g">' + esc(sup.grade) + '</span><b>' + esc(sup.name) + '</b>' +
                '<i class="sb-x">×' + fmt(supOwned(id)) + '</i></div>' +
              '<p class="sb-sub">' + esc(sup.sub || supTargetLabel(sup)) + '</p>' +
              supBonusChips(sup.bonus) +
              (sup.effect ? '<p class="sb-effect">' + ico('warp') + ' ' + esc(sup.effect) + '</p>' : '') +
              '<p class="sb-eq">' + ico('target') + ' ' + esc(supTargetLabel(sup)) + ' · 장착 중 <b>' + fmt(eq) + '</b> / ' + fmt(supOwned(id)) + '</p>' +
            '</div>' +
            '<button class="ghost-btn sm sb-pick" type="button" data-sup-pick="' + esc(id) + '">장착할 카드 선택 →</button>' +
          '</div>';
      }).join('') + '</div>' + supBackButton();
    bindSupBack(body);
    bindSbGoto(body);
    $$('[data-sup-pick]', body).forEach(function (b) {
      b.addEventListener('click', function () {
        supPushReturn();
        var supId = b.dataset.supPick;
        openModal('supequip', ico('warp') + ' 장착할 카드 선택', function (bb) { renderSupporterEquipCard(bb, supId); });
      });
    });
  }
  function bindSbGoto(body) {
    var g = $('#sbGoto', body);
    if (g) g.addEventListener('click', function () {
      closeModal();
      setBanner('supporter');
      var st = $('#supporterStage');
      if (st && st.scrollIntoView) { try { st.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) {} }
    });
  }
  function bindSupBack(body) {
    var b = $('#supBack', body);
    if (b) b.addEventListener('click', function () {
      var r = supReturn;
      supReturn = null;
      if (r && r.render) openModal(r.id, r.title || '', r.render);
      else closeModal();
    });
  }

  /** 카드 → 파트너 선택 (카드 상세 · 배틀 준비의 🌠 슬롯) */
  function openSupporterPicker(cardId) {
    supPushReturn();
    openModal('suppicker', ico('warp') + ' 파트너 장착', function (body) { renderSupporterPicker(body, cardId); });
  }
  function renderSupporterPicker(body, cardId) {
    var card = E.BY_ID[cardId];
    var cur = E.equippedSupporter(state, cardId);
    if (card && E.canEquipSupporterOn && !E.canEquipSupporterOn(card)) {
      body.innerHTML = '<div class="sp-head"><p class="sp-card">' + ico('card') + ' <b>' + esc(card.name) + '</b> <span>' + esc(card.grade) + '</span></p></div>' +
        '<p class="empty-note">' + ico('lock') + ' <b>S등급 이상</b> 카드에만 파트너를 장착할 수 있어요. 이 카드는 ' + ico('bolt') + ' 강화 · ' + ico('growth') + ' 레벨업만 가능해요.</p>' +
        supBackButton('카드로 돌아가기');
      bindSupBack(body); return;
    }
    var ownedIds = supOwnedIds();
    var ids = ownedIds.slice();
    var blockedIds = {};
    var all = E.supporters ? E.supporters().length : 0;
    var head = '<div class="sp-head">' +
        (card ? '<p class="sp-card">' + ico('card') + ' <b>' + esc(card.name) + '</b> <span>' + esc(card.grade) + '</span> 카드에 장착할 파트너를 고르세요</p>' : '') +
        (cur ? '<p class="sp-now">현재 장착 · <b>' + esc(cur.name) + '</b> (' + esc(cur.grade) + ')</p>' : '<p class="sp-now is-empty">아직 장착된 파트너가 없어요</p>') +
      '</div>';
    if (!all) {
      body.innerHTML = head + '<p class="empty-note">아직 등록된 파트너가 없어요.</p>' + supBackButton('카드로 돌아가기');
      bindSupBack(body); return;
    }
    if (!ids.length) {
      body.innerHTML = head + '<p class="empty-note">보유한 파트너가 없어요. ' +
        '파트너는 <b>전용 대상 카드</b>에만 장착되며, 다른 파트너는 ' + ico('warp') + ' 뽑기로 모을 수 있어요.</p>' + supBackButton('카드로 돌아가기');
      bindSupBack(body); return;
    }
    body.innerHTML = head +
      '<div class="sp-list">' + ids.map(function (id) {
        var sup = E.supporterById(id);
        var b = E.supporterBonus(sup, cardId);
        var eq = supEquippedCount(id);
        var isOn = !!(cur && cur.id === id);
        var can = E.canEquipSupporter(sup, cardId);
        var req = (E.supporterRequireLabel ? E.supporterRequireLabel(sup) : '');
        return '<button class="sp-item' + (isOn ? ' is-on' : '') + (can ? '' : ' is-locked') + '" type="button" data-sup-eq="' + esc(id) + '" style="--g:' + META[sup.grade].color + '"' + (can ? '' : ' disabled aria-disabled="true"') + '>' +
            supArtHtml(sup, 'sp-art') +
            '<span class="sp-main">' +
              '<span class="sp-name"><i class="sp-g">' + esc(sup.grade) + '</i><b>' + esc(sup.name) + '</b>' +
                (isOn ? '<em class="sp-on">✓ 장착 중</em>' : '') + '</span>' +
              '<span class="sp-sub">' + esc(sup.sub || supTargetLabel(sup)) + '</span>' +
              supBonusChips(b, 'sm') +
              (sup.effect ? '<span class="sp-effect">' + ico('warp') + ' ' + esc(sup.effect) + '</span>' : '') +
              '<span class="sp-meta">' + (can ? '' : '<em class="sp-lock-win">' + ico('lock') + ' ' + esc(req) + '</em> ') + esc(supTargetLabel(sup)) + ' · 장착 ' + fmt(eq) + '/' + fmt(supOwned(id)) + '</span>' +
            '</span>' +
          '</button>';
      }).join('') + '</div>' +
      '<div class="p-actions">' + (cur ? '<button class="ghost-btn" id="spUnequip" type="button">' + ico('warp') + ' 장착 해제</button>' : '') + supBackButton('카드로 돌아가기') + '</div>';
    bindSupBack(body);
    var un = $('#spUnequip', body);
    if (un) un.addEventListener('click', function () { unequipSupporter(cardId); });
    $$('[data-sup-eq]', body).forEach(function (b) {
      b.addEventListener('click', function () {
        var sid = b.dataset.supEq, sp = E.supporterById(sid);
        if (!E.canEquipSupporter(sp, cardId)) {
          toast((E.supporterRequireLabel ? E.supporterRequireLabel(sp) : '전용 카드') + '에게만 장착할 수 있어요.', 'warn');
          return;
        }
        equipSupporter(cardId, sid);
      });
    });
  }

  /** 파트너 → 카드 선택 (파트너함에서 여는 화면) */
  function renderSupporterEquipCard(body, supId) {
    var sup = E.supporterById(supId);
    if (!sup) { body.innerHTML = '<p class="empty-note">파트너를 찾을 수 없어요.</p>'; return; }
    var reqLabel = (E.supporterRequireLabel ? E.supporterRequireLabel(sup) : '전체 카드');
    var restricted = !!(sup && (sup.targetCardId || (E.isAespaPartner && E.isAespaPartner(sup))));
    var owned = E.POOL.filter(function (c) { return !c.deleted && ownedCount(c.id) > 0; })
      .filter(function (c) { return !E.canEquipSupporterOn || E.canEquipSupporterOn(c); })
      .sort(function (a, b) {
        var ca = E.canEquipSupporter(sup, a.id) ? 1 : 0, cb = E.canEquipSupporter(sup, b.id) ? 1 : 0;
        return (cb - ca) || rank(b.grade) - rank(a.grade) || ownedCount(b.id) - ownedCount(a.id);
      });
    var head = '<div class="sp-head">' +
        '<div class="sp-sup">' + supArtHtml(sup, 'sp-art') +
          '<div><b>' + esc(sup.name) + '</b> <i>' + esc(sup.grade) + '</i>' +
          '<p>' + esc(supTargetLabel(sup)) + ' · 보유 ×' + fmt(supOwned(supId)) + ' · 장착 ' + fmt(supEquippedCount(supId)) + '</p></div>' +
        '</div>' +
        '<p class="sp-now">장착할 카드를 고르면 바로 적용돼요 (카드마다 1칸)</p>' +
      '</div>';
    if (!owned.length) {
      body.innerHTML = head + '<p class="empty-note">장착할 보유 카드가 없어요.' +
        (sup.targetCardId ? ' 이 파트너는 <b>' + esc(supTargetLabel(sup)) + '</b> 카드에만 장착할 수 있어요.' : '') + '</p>' + supBackButton('파트너함으로');
      bindSupBack(body); return;
    }
    body.innerHTML = head + (restricted ? '<p class="sp-now sp-lock-note">' + ico('lock') + ' 이 파트너는 <b>' + esc(reqLabel) + '</b> — 해당 카드에만 장착할 수 있어요.</p>' : '') +
      '<div class="sp-cardlist">' + owned.map(function (c) {
        var on = state.equippedSupporters[c.id] === supId;
        var other = E.equippedSupporter(state, c.id);
        var can = E.canEquipSupporter(sup, c.id);
        return '<button class="sp-carditem' + (on ? ' is-on' : '') + (can ? '' : ' is-locked') + '" type="button" data-sup-card="' + esc(c.id) + '" style="--g:' + META[c.grade].color + '"' + (can ? '' : ' disabled aria-disabled="true"') + '>' +
            thumbHtml(c) +
            '<span class="sp-cmain"><b>' + esc(c.name) + '<em class="sp-lock-win">' + ico('lock') + ' ' + esc(reqLabel) + ' 전용</em></b>' +
              '<i>' + esc(c.grade) + ' · Lv.' + Math.max(1, Math.min(10, ownedCount(c.id))) + (enhLevel(c.id) ? ' · ' + ico('bolt') + '+' + enhLevel(c.id) : '') + '</i>' +
              (on ? '<em class="sp-on">✓ 장착 중</em>' : (other ? '<em class="sp-other">' + esc(other.name) + ' 장착 중</em>' : '')) +
            '</span>' +
          '</button>';
      }).join('') + '</div>' + supBackButton('파트너함으로');
    bindSupBack(body);
    $$('[data-sup-card]', body).forEach(function (b) {
      b.addEventListener('click', function () {
        var cid = b.dataset.supCard;
        var cc = E.BY_ID[cid];
        if (!E.canEquipSupporter(sup, cid)) {
          toast(esc(reqLabel) + '에게만 장착할 수 있어요.', 'warn');
          return;
        }
        equipSupporter(cid, supId);
      });
    });
  }

  /** 🌠 카드에 파트너 장착 */
  function equipSupporter(cardId, supId) {
    var sup = E.supporterById(supId);
    var card = E.BY_ID[cardId];
    if (!sup || !card) return;
    if (supOwned(supId) <= 0) { toast('보유하지 않은 파트너예요.', 'warn'); return; }
    var _ec = E.BY_ID[cardId];
    if (_ec && E.canEquipSupporterOn && !E.canEquipSupporterOn(_ec)) { toast('S등급 이상 카드에만 파트너를 장착할 수 있어요. (이 카드: ' + _ec.grade + ')', 'warn'); return; }
    if (!E.canEquipSupporter(sup, cardId)) { toast('이 파트너는 ' + supTargetLabel(sup) + ' 카드에만 장착할 수 있어요.', 'warn'); return; }
    if (state.equippedSupporters[cardId] !== supId && supEquippedCount(supId) >= supOwned(supId)) {
      toast('보유 수(' + supOwned(supId) + ')만큼만 장착할 수 있어요. 다른 카드에서 해제해 주세요.', 'warn');
      return;
    }
    if (!state.equippedSupporters || typeof state.equippedSupporters !== 'object') state.equippedSupporters = {};
    state.equippedSupporters[cardId] = supId;
    saveState();
    renderStatus();
    var b = E.supporterBonus(sup, cardId);
    toast('🌠 ' + sup.name + ' → ' + card.name + ' 장착! (❤️+' + b.hp + ' ⚔️+' + b.atk + ' 🛡️+' + b.def + ')', 'gold');
    logActivity('card', '🌠 ' + card.grade + ' ' + card.name + '에 파트너 "' + sup.name + '" 장착',
      { card: card.name, supporter: sup.name, bonus: 'HP+' + b.hp + ' ATK+' + b.atk + ' DEF+' + b.def });
    refreshModal();   /* 카드 상세 · 강화 · 배틀 준비 · 장착 화면 모두 새로 그리면 스탯에 바로 반영 */
  }

  function unequipSupporter(cardId) {
    if (!state.equippedSupporters) return;
    var sup = E.equippedSupporter(state, cardId);
    delete state.equippedSupporters[cardId];
    saveState();
    renderStatus();
    toast(sup ? ('🌠 ' + sup.name + ' 장착을 해제했어요.') : '🌠 파트너 장착을 해제했어요.');
    refreshModal();
  }

  /* ── 👑 관리자: 🌠 파트너 추가 · 편집 · 삭제 · 픽업 지정 ─────────── */
  /* ── 관리자(👑 Singmingee 전용): 카드 편집/추가/숨김 · 현재 픽업 · 충전 코드 ──
   *  · /gacha/cardOverrides/{id}   등급·이름·부제·이미지 덮어쓰기 / deleted:true → 숨김
   *  · /gacha/customCards/{id}     관리자가 새로 추가한 카드 (사진/동영상 DataURL 또는 URL)
   *  · /gacha/config/pickupCardId  현재 픽업(SSS+) 카드
   *  · /gacha/codes/{code}         충전 코드 (위 renderCodes 참고)
   */
  var BASE_POOL = E.POOL.slice();
  var CARD_DEFAULTS = {};
  BASE_POOL.forEach(function (c) {
    CARD_DEFAULTS[c.id] = { grade: c.grade, name: c.name, title: c.title, featured: !!c.featured, img: c.img || null, mediaType: c.mediaType === 'video' ? 'video' : 'image', fit: c.fit || null, custom: false, offBanner: !!c.offBanner, hidden: !!c.hidden, position: c.position || null, element: c.element || null };
  });
  var cardOverrides = {};
  var customCards = {};
  var overridesSource = null;
  var pickupSource = null;
  var customSource = null;
  var supSource = null;              // 🌠 /gacha/supporters 스트리밍
  var supportersMap = {};            // 🌠 등록된 파트너 원본
  var supporterPickupId = null;      // 🌠 /gacha/config/supporterPickupId
  var supporterRerunIds = [];        // ♻️ /gacha/config/supporterRerunIds (최대 3명)
  var pickupId = null;          // /gacha/config/pickupCardId (null 이면 기본값)
  var pickupIds = [];            // ⭐⭐ /gacha/config/pickupCardIds — 메인 픽업 최대 2명 (더블 픽업)
  var pickupPvEnabled = true;    // 🎬 /gacha/config/pickupPvEnabled — 신규 픽업 PV 노출 (미설정 → ON)
  /* 🆕 v184 — /gacha/config/pickupUpdatedAt: 픽업을 새로 지정/변경한 시각(ms).
     2시간 동안 홈 「도약(뽑기)」 버튼에 작은 UP! 배지를 표시하고 지나면 자동으로 사라집니다. */
  var pickupUpdatedAt = 0;
  var PICKUP_UP_MS = 2 * 60 * 60 * 1000;
  var pickupUpTimer = null;
  function pickupUpLeftMs() {
    if (!(pickupUpdatedAt > 0)) return 0;
    return Math.max(0, PICKUP_UP_MS - (Date.now() - pickupUpdatedAt));
  }
  function updatePickupUpBadge() {
    var el = $('#homeWarpUp');
    var left = pickupUpLeftMs();
    if (el) el.hidden = !(left > 0);
    if (pickupUpTimer) { clearTimeout(pickupUpTimer); pickupUpTimer = null; }
    if (left > 0) {
      pickupUpTimer = setTimeout(function () {
        pickupUpTimer = null;
        updatePickupUpBadge();
        if (curScreen === 'home') { try { renderHome(); } catch (e) {} }
      }, Math.min(left + 80, 2147483000));
    }
  }
  function markPickupUpdated() {
    pickupUpdatedAt = Date.now();
    /* 서버 기록 — 실패해도 로컬 배지는 유지 */
    var job = FB.put('/config/pickupUpdatedAt', pickupUpdatedAt);
    if (job && job.catch) job.catch(function () {});
    updatePickupUpBadge();
    return job;
  }
  var bannerAuraMode = 'basic';  // ✨ /gacha/config/bannerAuraMode — 도약 피처드 카드 연출: off | basic | grand(화려함)
  function auraOn() { return bannerAuraMode === 'basic' || bannerAuraMode === 'grand'; }
  function auraHyper() { return bannerAuraMode === 'grand'; }
  /* 💾 마지막 픽업 설정 캐시 — 앱을 켜자마자 '기본 픽업 카드'가 잠깐 떴다가 실제 픽업으로
   *    바뀌던 깜빡임을 없앱니다 (localStorage · 12시간 안의 값만 사용) */
  var CFG_CACHE_KEY = 'nebulaGacha.pickupCfg.v1';
  var CFG_CACHE_TTL = 12 * 60 * 60 * 1000;
  var PICKUP_READY = false;     // 실제 픽업 설정을 반영했는지 (false → 홈 히어로는 스켈레톤)
  var offBannerIds = null;      // 🎯 /gacha/config/offBannerPool.ids (null = 관리자 설정 전)
  var rerunIds = [];             // 🔁 /gacha/config/rerunCardIds (최대 3명)
  var rerunTarget = null;        // 🔁 이 기기에서 선택된 복각 대상 (state.rerunPick)
  var patchNotesData = null;    // /gacha/config/patchNotes (null 이면 코드 기본값)
  var pnDraft = null;           // 관리자 편집 중인 패치노트 사본
  var pnMode = 'form';          // 관리자 편집 모드: 'form' | 'text'
  var adminTab = 'cards';
  var VIDEO_MAX_BYTES = 3 * 1024 * 1024;   // 동영상 DataURL 직접 저장은 3MB 이하만

  function defaultPickupId() {
    var fid = null, first = null;
    BASE_POOL.forEach(function (c) {
      var d = CARD_DEFAULTS[c.id];
      if (!d || d.grade !== 'SSS+') return;
      if (!first) first = c.id;
      if (d.featured && !fid) fid = c.id;
    });
    return fid || first;
  }

  /* 커스텀 카드 레코드 → 엔진 카드 객체 */
  function customToCard(id, rec) {
    var media = typeof rec.media === 'string' ? rec.media : '';
    var mediaType = rec.mediaType === 'video' ? 'video' : 'image';
    var fit = (rec.fit === 'contain' || rec.fit === 'cover') ? rec.fit : (mediaType === 'video' ? 'contain' : null);
    return {
      id: id,
      name: (typeof rec.name === 'string' && rec.name.trim()) ? rec.name.trim().slice(0, 30) : id,
      title: typeof rec.title === 'string' ? rec.title.trim().slice(0, 60) : '',
      grade: ORDER.indexOf(rec.grade) >= 0 ? rec.grade : 'E',
      featured: false,
      img: media,
      mediaType: mediaType,
      fit: fit === 'cover' ? null : fit,
      custom: true,
      offBanner: !!rec.offBanner,
      inGacha: rec.inGacha !== false,
      position: POS_KEYS[rec.position] ? rec.position : null,
      element: ELEM_KEY_OK[rec.element] ? rec.element : null,
      stats: normStats(rec.stats)
    };
  }

  /* 🛡️ 4대 포지션 (js/party.js 와 동일한 키) — 관리자 지정값 검증용 */
  var POS_KEYS = { dealer: 1, sub: 1, support: 1, healer: 1 };
  /* ⚡ 7속성 — 관리자 카드 편집에서 직접 지정 (js/newcontent.js 의 ELEMENTS 와 같은 키) */
  var ELEM_KEY_OK = { fire: 1, ice: 1, lightning: 1, wind: 1, quantum: 1, imaginary: 1, physical: 1 };
  var ELEM_LABEL = { fire: '화염', ice: '빙결', lightning: '번개', wind: '바람', quantum: '양자', imaginary: '허수', physical: '물리' };
  var ELEM_KEYS = ['fire', 'ice', 'lightning', 'wind', 'quantum', 'imaginary', 'physical'];
  function elemOf(card) {
    if (!card) return 'physical';
    if (card.element && ELEM_KEY_OK[card.element]) return card.element;
    try { if (window.NebulaNewContent && NebulaNewContent.elementKeyOf) return NebulaNewContent.elementKeyOf(card); } catch (e) {}
    return 'physical';
  }
  function elemSelectHtml(id, cur, auto) {
    var now = ELEM_KEY_OK[cur] ? cur : '';
    var opts = '<option value=""' + (now ? '' : ' selected') + '>자동 (' + ELEM_LABEL[elemOf(auto)] + ')</option>' +
      ELEM_KEYS.map(function (k) {
        return '<option value="' + k + '"' + (now === k ? ' selected' : '') + '>' + ELEM_LABEL[k] + '</option>';
      }).join('');
    return '<select data-ce-elem="' + esc(id) + '" title="카드 속성 — 적 약점과 같으면 강인성이 깎입니다">' + opts + '</select>';
  }
  function elemTagHtml(card) {
    if (!window.NebulaNewContent) return '';
    try { return NebulaNewContent.elementBadge(card, 'sm'); } catch (e) { return ''; }
  }

  /* 카드 풀 = 기본 98장(pool.js) + 커스텀 카드 → 오버라이드 적용 → 엔진 재구축 → 화면 갱신 */
  function refreshPool() {
    // 1) 풀 구성
    var list = BASE_POOL.slice();
    Object.keys(customCards || {}).forEach(function (id) {
      var rec = customCards[id];
      if (!rec || typeof rec !== 'object' || !rec.media) return;
      var card = customToCard(id, rec);
      list.push(card);
      CARD_DEFAULTS[id] = { grade: card.grade, name: card.name, title: card.title, featured: false, img: card.img, mediaType: card.mediaType, fit: card.fit, custom: true, offBanner: !!card.offBanner, position: card.position || null, element: card.element || null, stats: normStats(card.stats) };
    });
    /* 🌟 Special Warp 캐릭터 — 별 등급 카드로 카드 풀에 합칩니다 (도감 · 강화 · 레벨업 · 파티 · 배틀 · 자랑 공용) */
    if (window.SpecialEngine) {
      window.SpecialEngine.characters().forEach(function (sp) {
        if (!sp || !sp.id) return;
        list.push(sp);
        CARD_DEFAULTS[sp.id] = {
          grade: sp.grade, name: sp.name, title: sp.title, featured: false, img: sp.img,
          mediaType: sp.mediaType, fit: sp.fit, special: true, offBanner: false,
          position: sp.position || null, element: sp.element || null, stats: normStats(sp.stats)
        };
      });
    }
    Object.keys(CARD_DEFAULTS).forEach(function (id) {
      if (CARD_DEFAULTS[id].custom && !customCards[id]) delete CARD_DEFAULTS[id];
      if (CARD_DEFAULTS[id].special && !(window.SpecialEngine && window.SpecialEngine.charById(id))) delete CARD_DEFAULTS[id];
    });
    var pool = E.POOL;
    pool.length = 0;
    Array.prototype.push.apply(pool, list);

    // 2) 오버라이드(편집·숨김) 적용
    E.POOL.forEach(function (c) {
      var d = CARD_DEFAULTS[c.id];
      if (!d) return;
      if (d.special) return;   // 🌟 스페셜 카드는 전용 관리(👑 편집 → 스페셜)에서만 바꿉니다
      var o = cardOverrides[c.id];
      if (o && typeof o === 'object' && !Array.isArray(o)) {
        c.deleted = (o.deleted === true);
        /* 🙈 비공개 — 기본값이 hidden 인 카드(교정의 마법소녀)는 관리자가 공개로 바꾸기 전까지 뽑기·도감에 나오지 않아요 */
        c.hidden = (typeof o.hidden === 'boolean') ? o.hidden : !!d.hidden;
        /* 🎰 뽑기 등장 ON/OFF — 기본 true (관리자가 false 로 끈 카드만 제외) */
        c.inGacha = (o.inGacha === false) ? false : true;
        // offBanner: 명시적 true/false 가 있으면 그것을, 없으면 카드 자체 기본값 유지
        c.offBanner = (o.offBanner === true) ? true : ((o.offBanner === false) ? false : !!d.offBanner);
        c.grade = ORDER.indexOf(o.grade) >= 0 ? o.grade : d.grade;
        c.name = (typeof o.name === 'string' && o.name.trim()) ? o.name.trim().slice(0, 30) : d.name;
        c.title = (typeof o.title === 'string') ? o.title.trim().slice(0, 60) : d.title;
        if (typeof o.img === 'string' && o.img) {
          c.img = o.img; c.mediaType = 'image';
          c.fit = (o.fit === 'contain') ? 'contain' : null;
        } else {
          c.img = d.img; c.mediaType = d.mediaType || 'image'; c.fit = d.fit || null;
        }
        c.stats = normStats(o.stats) || d.stats || null;
        /* 🛡️ 포지션 — 관리자 지정(딜러·섭딜·서포터·힐러)이 있으면 자동 배정을 덮어씁니다 */
        c.position = POS_KEYS[o.position] ? o.position : null;
        /* ⚡ 속성 — 관리자 지정값 → 카드 기본값(pool.js / 스페셜 / 커스텀) 순서 */
        c.element = ELEM_KEY_OK[o.element] ? o.element : (d.element || null);
      } else {
        c.deleted = false; c.offBanner = !!d.offBanner; c.grade = d.grade; c.name = d.name; c.title = d.title;
        c.hidden = !!d.hidden;
        c.img = d.img; c.mediaType = d.mediaType || 'image'; c.fit = d.fit || null;
        c.stats = d.stats || null;
        c.position = POS_KEYS[d.position] ? d.position : null;
        c.element = d.element || null;
        c.inGacha = true;
      }
    });

    // 3) 엔진 재구축 (픽업 카드 포함) + 화면 갱신
    if (E.setOverrideLookup) E.setOverrideLookup(function (id) { return cardOverrides[id] || null; });
    /* ⭐⭐ 더블 픽업 — 메인 픽업 1~2명을 그대로 엔진에 반영 (없으면 기본 픽업) */
    var plist = (pickupIds && pickupIds.length) ? pickupIds.slice(0, 2) : (pickupId ? [pickupId] : []);
    var pTarget = (state && state.pickupPick) || null;
    if (E.setPickupList) E.setPickupList(plist.length ? plist : [defaultPickupId()], pTarget);
    else if (E.setPickup) E.setPickup(plist[0] || defaultPickupId());
    else if (E.rebuild) E.rebuild();
    renderBanner();
    renderStatus();
    if (currentModal && ['collection', 'profile', 'stats', 'friends', 'friendProfile', 'brags'].indexOf(currentModal.id) >= 0) {
      refreshModal();
    }
  }

  function applyCardOverrides(map) {
    cardOverrides = (map && typeof map === 'object' && !Array.isArray(map)) ? map : {};
    refreshPool();
  }

  function loadCardOverrides() {
    return FB.get('/cardOverrides').then(function (data) {
      applyCardOverrides(data || {});
      return cardOverrides;
    }, function () { return cardOverrides; });
  }

  function loadCustomCards() {
    return FB.get('/customCards').then(function (data) {
      customCards = (data && typeof data === 'object' && !Array.isArray(data)) ? data : {};
      refreshPool();
      return customCards;
    }, function () { return customCards; });
  }

  /* ── 🌠 파트너 (/gacha/supporters) — 등록 1개 이상이면 도약 탭 잠금 해제 ── */
  function applySupporters(map) {
    supportersMap = (map && typeof map === 'object' && !Array.isArray(map)) ? map : {};
    if (E.setSupporters) E.setSupporters(supportersMap);
    if (E.setSupporterPickup) E.setSupporterPickup(supporterPickupId);
    renderBanner();
    renderSupporterStage();
    if (currentModal && ['supbox', 'suppicker', 'supequip', 'carddetail'].indexOf(currentModal.id) >= 0) refreshModal();
  }
  function loadSupporters() {
    return FB.get('/supporters').then(function (data) {
      applySupporters(data || {});
      return supportersMap;
    }, function () { return supportersMap; });
  }
  /* 📡 실시간 소켓 대신 90초 폴링 — 연결 6개 제한을 저장용으로 비워 둡니다 */
  function subscribeSupporters() {
    pollWhenVisible('supporters', 90000, function () { loadSupporters(); });
  }

  function objSetPath(obj, path, value) {
    var segs = String(path || '/').split('/').filter(Boolean);
    if (!segs.length) return value;
    var cur = obj;
    for (var i = 0; i < segs.length - 1; i++) {
      if (!cur[segs[i]] || typeof cur[segs[i]] !== 'object') cur[segs[i]] = {};
      cur = cur[segs[i]];
    }
    if (value === null) delete cur[segs[segs.length - 1]];
    else cur[segs[segs.length - 1]] = value;
    return obj;
  }

  /* 일반 오브젝트용 스트리밍 이벤트 적용 (put/patch) */
  function streamApply(current, ev, onDone) {
    var msg;
    try { msg = JSON.parse(ev.data); } catch (e) { return; }
    if (!msg) return;
    var path = msg.path || '/';
    var data = msg.data;
    var copy = JSON.parse(JSON.stringify(current || {}));
    if (ev.type === 'put') {
      if (path === '/' || path === '') copy = (data && typeof data === 'object') ? data : {};
      else objSetPath(copy, path, data);
    } else if (ev.type === 'patch') {
      if (path === '/' || path === '') {
        if (data && typeof data === 'object') Object.keys(data).forEach(function (k) {
          if (data[k] === null) delete copy[k]; else copy[k] = data[k];
        });
      } else {
        Object.keys(data || {}).forEach(function (k) { objSetPath(copy, path + '/' + k, data[k]); });
      }
    }
    onDone(copy);
  }

  /** Firebase RTDB REST 스트리밍(SSE) — 다른 기기에서 편집하면 열린 화면에도 즉시 반영 */
  function subscribeCardOverrides() {
    pollWhenVisible('cardOverrides', 90000, function () { loadCardOverrides(); });
  }

  function subscribeCustomCards() {
    pollWhenVisible('customCards', 90000, function () { loadCustomCards(); });
  }

  /* ── 현재 픽업 설정 (/gacha/config/pickupCardId) + 📋 패치노트 (/gacha/config/patchNotes) ── */
  function applyPickupConfig(ids) {
    /* ⭐⭐ 더블 픽업 — 배열(pickupCardIds) 또는 문자열(pickupCardId · 옛 형식) 모두 받습니다 */
    var arr = Array.isArray(ids) ? ids.slice() : ((typeof ids === 'string' && ids) ? [ids] : []);
    arr = arr.filter(function (id) { return typeof id === 'string' && CARD_DEFAULTS[id]; }).slice(0, 2);
    pickupIds = arr;
    pickupId = arr[0] || null;
    PICKUP_READY = true;
    refreshPool();
    if (typeof curScreen !== 'undefined' && curScreen === 'home') renderHome();
  }

  /* 💾 픽업 설정 캐시 — Firebase 응답 전에 그려지던 기본 픽업 카드를 없앱니다 */
  function saveConfigCache() {
    if (!storageOK) return;
    try {
      localStorage.setItem(CFG_CACHE_KEY, JSON.stringify({
        pickupCardId: pickupId || null,
        pickupCardIds: (pickupIds || []).slice(0, 2),
        pickupPvEnabled: pickupPvEnabled !== false,
        pickupUpdatedAt: pickupUpdatedAt || 0,
        bannerAuraMode: bannerAuraMode,
        rerunCardIds: (rerunIds || []).slice(0, 3),
        supporterPickupId: supporterPickupId || null,
        supporterRerunIds: (supporterRerunIds || []).slice(0, 3),
        specialPickupId: specialPickupId || null,
        specialPartnerPickupId: specialPartnerPickupId || null,
        offBannerIds: (offBannerIds === null) ? null : offBannerIds.slice(),
        bannerEnds: {
          pickup: Number(bannerEnds.pickup) || 0, rerun: Number(bannerEnds.rerun) || 0,
          standard: Number(bannerEnds.standard) || 0, supporter: Number(bannerEnds.supporter) || 0
        },
        at: Date.now()
      }));
    } catch (e) {}
  }
  /** 앱 시작 시(첫 렌더 전) 저장해 둔 픽업 설정을 즉시 적용 — 깜빡임 0 */
  function applyCachedConfig() {
    var raw = null;
    try { raw = storageOK ? localStorage.getItem(CFG_CACHE_KEY) : null; } catch (e) { raw = null; }
    if (!raw) return false;
    var c = null;
    try { c = JSON.parse(raw); } catch (e) { c = null; }
    if (!c || typeof c !== 'object') return false;
    if (!(Number(c.at) > 0) || (Date.now() - Number(c.at)) > CFG_CACHE_TTL) return false;
    try {
      if (Array.isArray(c.pickupCardIds) && c.pickupCardIds.length) applyPickupConfig(c.pickupCardIds);
      else if (typeof c.pickupCardId === 'string' && CARD_DEFAULTS[c.pickupCardId]) applyPickupConfig(c.pickupCardId);
      if (typeof c.pickupPvEnabled === 'boolean') pickupPvEnabled = c.pickupPvEnabled;
      if (Number(c.pickupUpdatedAt) > 0) pickupUpdatedAt = Number(c.pickupUpdatedAt);
      if (c.bannerAuraMode === 'off' || c.bannerAuraMode === 'basic' || c.bannerAuraMode === 'grand') bannerAuraMode = c.bannerAuraMode;
      if (Array.isArray(c.rerunCardIds)) {
        rerunIds = c.rerunCardIds.filter(function (id) { return typeof id === 'string' && E.BY_ID[id]; }).slice(0, 3);
        rerunTarget = rerunIds[0] || null;
        if (E.setRerunList) E.setRerunList(rerunIds, rerunTarget);
      }
      if (typeof c.supporterPickupId === 'string' && c.supporterPickupId) {
        supporterPickupId = c.supporterPickupId;
        if (E.setSupporterPickup) E.setSupporterPickup(supporterPickupId);
      }
      if (Array.isArray(c.supporterRerunIds)) {
        supporterRerunIds = c.supporterRerunIds.filter(function (id) { return typeof id === 'string'; }).slice(0, 3);
        if (E.setSupporterRerun) E.setSupporterRerun(supporterRerunIds);
      }
      if (typeof c.offBannerIds === 'object') {
        if (c.offBannerIds === null) { offBannerIds = null; if (E.setOffBannerIds) E.setOffBannerIds(null); }
        else if (Array.isArray(c.offBannerIds)) {
          offBannerIds = c.offBannerIds.filter(function (id) { return typeof id === 'string' && E.BY_ID[id]; });
          if (E.setOffBannerIds) E.setOffBannerIds(offBannerIds);
        }
      }
      if (c.bannerEnds && typeof c.bannerEnds === 'object') applyBannerEnds(c.bannerEnds);
      PICKUP_READY = true;
      return true;
    } catch (e) { return false; }
  }

  /* ── 📋 패치노트 — 저장된 커스텀(/gacha/config/patchNotes)이 없으면 코드 기본값 표시 ── */
  /* ✨ 별빛 잔광 · 🛍️ 상점 교환 설정 */
  var EMBER_PER_GRADE = { 'E': 10, 'D': 10, 'C': 10, 'B': 10, 'A': 15, 'S': 20, 'SS': 30, 'SSS': 50, 'SSS+': 100 };
  var SHOP_LIMIT = 7;                       // 주기당 티켓 교환 최대 (각각)
  var SHOP_LIMIT_SPEC = 2;                  // 🌟 스페셜 티켓은 더 귀하게 — 15일 주기 2장
  function shopLimitOf(key) { return key === 'spec_ticket' ? SHOP_LIMIT_SPEC : SHOP_LIMIT; }
  var SHOP_CYCLE_MS = 15 * 24 * 60 * 60 * 1000;   // 15일 리셋
  var SHOP_PRICE = { pickup: 90, standard: 70, supporter: 90, spec: 600 };  // 1장당 별빛 잔광 (스페셜은 훨씬 귀하게 — 600)
  /* SVG 아이콘 (이모지 대체) */
  var PICK_ICON = '<i class="tick pick" aria-hidden="true"></i>';
  var STD_ICON = '<i class="tick std" aria-hidden="true"></i>';
  var EMB_ICON = '<i class="embre" aria-hidden="true"></i>';
  /* 🌟 찬란한 별빛 — S급 이상 뽑기에서만 적립 · 20개 = 티켓 1장 무제한 교환 */
  var STAR_PER_GRADE = { 'S': 4, 'SS': 8, 'SSS': 16, 'SSS+': 40 };
  var STAR_ICON = '<i class="star" aria-hidden="true"></i>';
  /* 🌠 파트너(광휘) 티켓 — 파트너 뽑기 재화 */
  var SUPP_ICON = '<i class="suppt" aria-hidden="true"></i>';
  var SPEC_TICKET_ICON = '<i class="spect" aria-hidden="true"></i>';
  function suppTicketHtml() { return SUPP_ICON; }
  var STAR_PRICE = 20;                      // 1장당 찬란한 별빛 (픽업/상시/파트너)
  var STAR_PRICE_SPEC = 120;                // 🌟 스페셜 티켓 1장당 찬란한 별빛 (더 귀하게)
  function starPriceOf(key) { return key === 'spec_ticket' ? STAR_PRICE_SPEC : STAR_PRICE; }

  var DEFAULT_PATCH_NOTES = [
    {
      tag: '최신 패치',
      title: '🎬 PV 애태우는 템포 · ⚔️ 전투·스마트 AUTO · 👤 내 프로필·칭호 · 🆕 UP! 배지',
      items: [
        { title: '⏳ PV가 애태우며 천천히 보여 줍니다', text: '약 5.6초이던 픽업 쇼케이스를 약 9초로 늘렸어요. 티저 컷 3연타는 컷당 약 1.4초로 여유 있게 늘어나 어두운 실루엣과 부분 크롭 위로 카메라가 천천히 훑고, 컷 사이에는 짧은 암전 비트로 리듬을 줍니다. 성운과 마법진 링 · 빛줄기가 서서히 조여들며 줌인되다가, 공개 직전 약 0.5초 동안은 빛이 응축된 채 심장 박동처럼 숨을 멎는 정지 서스펜스가 이어집니다.' },
        { title: '💥 짜잔! 클라이맥스와 사운드 싱크', text: '정지가 끝나면 억눌렸던 빛이 한 번에 터지며 스냅 줌아웃 · 3겹 충격파 · 임팩트 셰이크 · 3D 카드가 강렬하게 등장하고, 이어서 등급 · 속성 · 이름 슬램과 [지금 도약(워프)하러 가기] 버튼 · 부드러운 드리프트로 마무리됩니다. 사운드도 새 타임라인에 맞춰 컷 스윕 · 상승 라이저 · 정지 직전 0.5초 심장 박동 · 임팩트 붐과 크리스탈 화음 타이밍을 다시 맞췄어요.' },
        { title: '⚔️ 전투 아레나를 화면에 꽉 차게 · 적 약점/강인성 또렷하게', text: '아이패드 가로에서 전투 창이 1040px에 갇혀 좁아 보이던 것을 화면 전체 폭으로 펼쳤어요. 적 카드는 겹치지 않게 5마리까지 나란히 서고, 이름 · HP · 강인성 바와 수치 · 약점 속성 배지 · 다음 행동을 카드 안에서 정리했으며 선택한 적의 HUD도 강인성 · 약점 글자를 크게 키웠습니다. 턴 템포는 공격·스킬·막기마다 350~550ms 호흡을 주어 너무 빨리 지나가지 않으면서 답답하지 않게 조절했습니다.' },
        { title: '🤖 스마트 AUTO와 적 타겟 분산', text: 'AUTO를 켜면 상황에 맞춰 움직여요 — 강공격 예고 + 체력 위험 시 막기, 힐러·서포터는 아군이 다쳤을 때 회복·보호막 스킬과 필살기, 딜러·섭딜은 약점이 맞는 적을 우선해서 필살기·스킬·공격을 씁니다. 적은 특정 아군만 노리지 않고 최근 피격이 적은 아군 위주로 골고루 공격하며, 위험한 아군은 확률이 낮아집니다.' },
        { title: '👤 내 프로필 바로가기 · 칭호·테두리 설정', text: '홈 상단에 아바타(장착 테두리) · 닉네임 · 칭호 · [내 프로필] 배지가 붙은 큰 버튼을 눈에 띄게 두었어요. 내 프로필에는 4×2로 가지런한 스탯 카드, 밝아진 글씨, 역할별로 나눈 액션 버튼(일반 / 관리자 도구)과 함께 [🏅 칭호 · 테두리 설정] 버튼을 넣어 한 번에 고르고 장착할 수 있습니다. 상단 계정 칩에도 장착 칭호와 테두리가 표시돼요.' },
        { title: '🆕 새 픽업 2시간 UP! 배지', text: '관리자 편집에서 메인 · 스페셜 · 파트너 픽업을 새로 지정하거나 변경하면 홈의 [도약 (뽑기)] 버튼에 작고 선명한 UP! 배지가 2시간 동안 반짝입니다. 2시간이 지나면 저절로 사라져요.' },
        { title: '🖼️ 홈 지금 픽업 카드가 가려지지 않게', text: '홈 오른쪽 「지금 픽업」 카드 미리보기 위에 겹쳐 있던 이름 · 부제 글자를 걷어내 카드 그림이 시원하게 보입니다. 등급과 픽업 배지만 위쪽 모서리에 남기고, 이름과 설명은 카드 아래에 그대로 있어요.' },
        { title: '🔧 카드 목록 블러 버그 · 상단 가림 수정', text: '보유 카드 · 육성 목록에서 일부 카드(문성민 × 이로하 융합형 · 뽀뽀해 줄께~!! 등)가 뿌옇게 블러 처리되던 문제를 고쳤어요. 카드 배경 블러가 정면 이미지 위에 덮이던 것이 원인이었습니다. 또 상단 요약 · 티어 점프 바를 고정 헤더로 분리해 스크롤 목록 첫 줄(★5 카드)이 가려지지 않게 했습니다.' },
        { title: '← 카드 육성 상단에 [목록으로] · 시인성 UP', text: '카드 육성 화면 상단 헤더에 항상 보이는 [← 목록으로] 버튼을 넣었어요(도감에서 들어왔다면 [← 도감으로]). 누르면 목록으로 바로 돌아가고 ✕ 는 화면을 완전히 닫습니다. 속성 설명 · 스탯 라벨 · 고유 돌파 로드맵 글씨도 밝고 크게 정리했습니다.' }
      ]
    },
    {
      tag: '이전 패치',
      title: '🎬 신규 픽업 PV 대개편 — 카메라 무빙 · 다층 파티클 · 전용 사운드',
      items: [
        { title: '🎬 픽업 PV가 트레일러처럼 바뀌었습니다', text: '홈에 들어오면 재생되는 신규 픽업 쇼케이스가 4막 구성의 시네마틱으로 새로 만들어졌어요. 카드 아트의 서로 다른 부분을 빠르게 훑는 티저 컷 3연타 → 빛이 중앙으로 응축되는 차원 균열 → 스냅 줌아웃과 충격파 → 카드 공개와 이름이 꽂히는 타이포그래피 순서로 약 5.6초 동안 이어집니다.' },
        { title: '🎥 카메라가 실제로 움직입니다', text: '화면 전체를 하나의 카메라로 묶어 패닝 · 틸트 · 더치 앵글 회전 · 강한 줌인 · 순간 줌아웃 · 임팩트 진동을 넣었고, 카드가 공개된 뒤에는 숨 쉬듯 천천히 떠다닙니다. 배경 성운과 마법진 링은 원근이 살아 있는 채로 서로 다른 속도로 돌아 깊이감을 만듭니다.' },
        { title: '✨ 불티 · 유성 · 스피드라인 · 충격파', text: '뒤쪽에는 별과 유성 · 스피드라인이, 앞쪽에는 임팩트 불티와 퍼져 나가는 충격파 링 · 떠오르는 별가루가 그려집니다. 그림 해상도를 1.5배까지만 쓰고 가벼운 움직임만 사용해 휴대폰과 아이패드에서도 부드럽게 재생됩니다.' },
        { title: '🔊 PV 전용 사운드가 붙었습니다', text: '낮게 깔리는 저음 드론 위로 상승 라이저가 올라가고, 카드가 공개되는 순간 임팩트 붐과 크리스탈 화음이 터집니다. 설정의 뽑기 연출 볼륨과 음소거를 그대로 따르고, PV가 도는 동안에는 배경음악이 살짝 작아졌다가 끝나면 원래대로 돌아옵니다.' },
        { title: '⏭️ 건너뛰기 · 다시 보기 그대로', text: '오른쪽 위 [건너뛰기]를 누르면 바로 최종 화면으로 넘어가고, [지금 도약 하러 가기] 버튼으로 그 픽업으로 이동합니다. 픽업마다 한 번만 재생되고, 관리자 설정에서 끌 수 있는 것도 그대로예요.' },
        { title: '🖥️ 보유 카드 · 육성이 전체화면으로 바뀌었습니다', text: '가운데 작은 팝업이 아니라 화면 전체를 채우는 페이지로 열립니다. 아이패드 · 휴대폰에서 카드가 훨씬 크게 보이고 한 줄에 더 많이 담깁니다. 위쪽 요약(보유 종수 · 총 장수 · 최고 레벨 · 강화 대기)과 티어 점프 칩으로 ★5 · SSS+ · SS 구간을 바로 찾아갈 수 있어요.' },
        { title: '🎴 카드 타일은 핵심 정보만 크게', text: '카드마다 작은 회색 안내 문구를 없애고 이름 · 레벨 · 강화 · 보유 수량 · 장착 파트너 · 강화 가능 표시만 또렷하게 남겼습니다. 강화할 수 있는 카드에는 금빛 「강화」 배지가 붙습니다.' },
        { title: '🃏 카드 육성도 전체화면 · 좌우 2단', text: '왼쪽에는 카드 그림과 핵심 스탯 · 고유 스킬 · 장착 파트너, 오른쪽에는 강화 · 레벨업 · 파트너 · 분해 탭이 놓입니다. 아이패드 가로에서는 두 칸이 각자 스크롤돼 아래 버튼까지 편하게 닿고, 휴대폰에서는 위아래로 쌓여 수치가 큼직하게 보입니다. [← 보유 카드로]로 목록에 바로 돌아옵니다.' },
        { title: '✨ 모든 카드에 고유 돌파(강화) 효과', text: '103장 전 카드가 각자의 속성 · 포지션 · 고유 스킬에 맞는 돌파 효과를 갖습니다. ★5 · SSS+ 는 +1강부터 +10강까지 매 단계마다 능력치와 스킬 수치가 오르고, +1 · +3 · +6 · +10 에서 그 카드만의 기믹이 열립니다. SSS 이하 등급은 매 단계 기본 성장에 +1 · +3 · +6 · +10 고유 효과가 더해집니다. 표시만 되는 게 아니라 배틀 · 파티 · 친구 대전의 실제 능력치와 고유 스킬 피해 · 회복 · 보호막 · 지속 피해 · 기 회복 · 방어 관통에 그대로 반영됩니다.' },
        { title: '🧭 강화하면 뭐가 강해지는지 바로 보입니다', text: '강화 탭 맨 위에 총 보유 · 원본 1장 보호 · 강화용 중복 · +10까지 남은 장수를 정리했고, 버튼 바로 위에 「다음 +N강 달성 시」 카드로 능력치 상승분 · 스킬 계수 변화 · 이번 단계에서 열리는 돌파 효과를 적어 두었습니다. 그 아래로 +1~+10 돌파 로드맵이 활성 · 다음 목표 · 잠금으로 구분되어 나옵니다. 강화가 끝나면 방금 열린 효과가 알약 안내로 뜹니다.' },
        { title: '⚖️ 픽뚫 SSS+ 는 확실히 아래로', text: '픽뚫 SSS+ 의 기본 체급을 한정 · 상시 SSS+ 의 75% 로 맞추고, 돌파 상승폭도 72% 로 절제했습니다. 같은 카드 · 같은 강화 +10 에서 픽업 SSS+ 가 HP · 공격 · 방어 모두 75% 우위, 고유 스킬 피해도 84% 수준으로 벌어집니다 — 픽업을 뽑는 의미가 남습니다.' },
        { title: '📊 육성 탭마다 알찬 정보', text: '레벨업 탭에는 Lv.20 · 40 · 60 도달 시 예상 능력치와 필요한 경험치 · 물약 개수를 표로, 파트너 탭에는 보유 · 미보유 전체 파트너와 전용 제한 · 획득처를, 분해 탭에는 장당 단가와 분해 후 은하옥 변화 · 강화와 분해 중 무엇을 고를지 안내를 채웠습니다.' }
      ]
    },
    {
      tag: '이전 패치',
      title: '⭐⭐ 더블 픽업 · 🎬 픽업 쇼케이스 · 🎴 보유 카드 육성',
      items: [
        { title: '⭐⭐ 더블 픽업 — 메인 픽업 최대 2명', text: '도약 화면에서 메인 픽업 두 캐릭터를 나란히 보여 주고, 뽑고 싶은 캐릭터를 누르면 그 캐릭터가 확률 UP 대상이 됩니다. SSS+ 등장 시 선택한 캐릭터 50%(픽뚫 시 다음 SSS+는 선택한 캐릭터 100% 확정) · 74뽑 확률 UP · 90뽑 확정 천장은 두 픽업이 함께 씁니다.' },
        { title: '🏠 홈 · 타이틀 화면도 두 캐릭터를 함께', text: '더블 픽업일 때 홈 로비의 도약 카드와 시작 화면 배너에도 두 캐릭터가 나란히 표시됩니다.' },
        { title: '🎬 신규 픽업 등장 쇼케이스 — 홈에 들어오면 풀스크린으로', text: '새 픽업이 걸리면 홈 진입 직후 픽업 캐릭터가 조금씩 모습을 드러내는 빌드업 연출이 재생되고, 마지막에 전체 모습이 공개됩니다. 끝나면 [지금 도약(워프)하러 가기] 버튼으로 그 픽업에 바로 이동해요. 픽업마다 한 번만 재생됩니다(관리자 설정으로 끌 수 있어요).' },
        { title: '🎴 보유 카드 · 육성 — 티어별로 모아서 바로 육성', text: '홈 로비의 새 버튼에서 내가 보유한 카드만 티어 높은 순서(★5 → SSS+ → … → E)로 모아 봅니다. 카드를 누르면 레벨업 · 강화 · 파트너 장착 · 분해 육성 창이 바로 열립니다.' },
        { title: '✨ 도약 카드 연출 3단계 — 끔 · 기본 · 화려함', text: '도약 화면의 픽업 카드가 상하좌우로 부드럽게 떠다니고, 카드 주변을 도는 오로라 빛과 별빛 반짝임이 더해집니다. 화려함 모드에서는 다중 무지개·금빛 광륜 · 광선 레이 · 홀로그램 빛 스윕까지 들어가 훨씬 진한 연출이 되고, 다른 화면으로 가면 움직임이 멈춥니다.' },
        { title: '🔒 공식 주소에서만 이용', text: '다른 주소로 복제된 페이지나 다른 사이트에 끼워 넣은 화면에서는 계정과 뽑기 기록이 열리지 않습니다. 공식 주소(singmingee.github.io/gacha-game)에서 접속해 주세요.' },
        { title: '🎁 받을 보상 = 「보상 N」 · 새 기능 = 「UPDATE」', text: '배틀패스 · 출석처럼 지금 받을 보상이 있으면 금빛 · 에메랄드 「보상 N」 알약이, 새로 바뀐 기능에는 보라 · 핑크 「UPDATE」 배지가 뜹니다. 색과 글자가 완전히 달라져 헷갈리지 않습니다.' }
      ]
    },
    {
      tag: '최신 패치',
      title: '✨ 타이틀 · 홈 화면 새 단장 — 화려해진 시작 화면 · 여백 없는 홈 메뉴 · 선명한 UI',
      items: [
        { title: '🌌 타이틀 화면 — 더 화려해진 성운과 궤도', text: '시작 화면에 보라 · 청록 · 금빛 빛줄기가 층층이 흘러요. 아스트롤라베 궤도 링을 이중으로 키우고 그 위를 빛의 구체가 돌며, 밝은 별에는 4각 십자 반짝임이 켜지고 유성은 꼬리를 더 길게 끌고 지나갑니다.' },
        { title: '🃏 픽업 카드 · 로고 · 시작 버튼 연출', text: '지금 픽업 카드가 부드럽게 떠오르며 홀로그램 빛이 카드 위를 지나가요. 카드 뒤에는 은은한 오라가 번지고, NEBULA GACHA 로고에는 네온 헤일로와 광택이 흐르며, [클릭하여 게임 시작] 버튼에는 쉬머 빛이 지나갑니다. 휴대폰 · 아이패드에서는 움직임을 줄여 부드럽게 유지합니다.' },
        { title: '🏠 홈 메뉴 카드가 내용 높이에 딱 맞게', text: '옆 카드 높이에 맞춰 늘어나거나 아래에 비어 있던 공간을 없앴어요. 이제 카드는 내용만큼만 차지하고, 남는 자리는 다음 카드가 바로 이어 받습니다.' },
        { title: '🧩 커뮤니티는 한 줄 전체로', text: '업적 · 친구·대결 · 버그 제보 · 리더보드 · 자랑 피드 · 내 프로필 칩이 한 줄에 펼쳐지고, 마지막 줄에 큰 빈 칸이 남지 않습니다.' },
        { title: '🎨 버튼 · 카드 · 창 표면 통일', text: '상단 재화 바 · 홈 메뉴 · 버튼 · 목록 카드 · 팝업 창의 테두리와 색을 하나로 맞추고, 어둡고 탁했던 색감을 차분한 우주색으로 정돈했어요.' },
        { title: '🔆 글자 · 아이콘 대비 상향', text: '제목은 더 밝게, 보조 설명 · 라벨 · 버튼 글씨도 충분한 명도로 올려 어두운 화면에서도 또렷하게 읽힙니다. 버튼 경계도 뚜렷해져 누를 곳이 바로 보입니다.' },
        { title: '📣 업데이트 안내 팝업이 홈에서 떠요', text: '업데이트 안내 팝업이 시작 화면 위에 겹치지 않고, 홈에 들어온 뒤 한 번만 뜹니다.' },
        { title: '📋 패치노트 · 업데이트 안내 정리', text: '게임을 즐길 때 쓰지 않는 운영 도구 설명은 패치노트와 업데이트 안내에서 빼고, 달라진 것만 남겼어요. 이제 패치노트는 플레이에 관계된 내용만 보여 줍니다.' }
      ]
    },
    {
      tag: '이전 패치',
      title: '⚡ 7속성 · 약점 격파 전면 개편 — 내 카드 속성 · 약점 일치 깜빡임 · 실전 튜토리얼',
      items: [
        { title: '⚡ 모든 카드에 7속성 — 내 캐릭터도 약점을 노린다', text: '화염 · 빙결 · 번개 · 바람 · 양자 · 허수 · 물리 7속성이 게임의 모든 카드(기본 · 스페셜 ★5 · 커스텀 카드)에 7분의 1씩 고르게 배정됐어요. 도감 · 파티 편성 · 전투의 내 카드와 우측 하단 행동 HUD 에 속성 배지가 표시됩니다.' },
        { title: '🛡️ 강인성 게이지 · 약점 배지가 확실히 보이게', text: '적 카드/HUD 의 흰색 강인성 게이지를 두껍고 밝은 발광 바로 키우고 「강인성 45 / 45」 수치를 붙였어요. 약점 속성 배지도 크기와 대비를 올려 어두운 배경에서도 한눈에 읽힙니다.' },
        { title: '⚡ 약점 일치 = 약점 공략! 깜빡임', text: '지금 행동 차례인 내 카드의 속성이 조준 중인 적의 약점과 같으면, 그 적 카드와 HUD · 일치하는 약점 배지 · 강타/고유 스킬 버튼이 금빛으로 깜빡이며 「약점 공략!」 을 알려줘요. 다른 적을 누르면 즉시 새 타겟 기준으로 갱신됩니다.' },
        { title: '🎓 약점 격파 튜토리얼이 실제 전투 화면 그대로', text: '별도 팝업이 아니라 진짜 전투 아레나(내 파티 · 적 카드 · 강인성 게이지 · 2×2 커맨드) 위에서 4단계로 진행돼요. 강타를 직접 눌러 강인성을 0으로 만들어 약점 격파를 터뜨려야 다음 단계로 넘어갑니다 (건너뛰기 · 닫기 없음).' },
        { title: '📣 업데이트 안내 팝업 (What\'s New)', text: '큰 업데이트가 있을 때마다 로그인하면 무엇이 바뀌었는지 한 번에 보여 주는 팝업이 떠요 (버전당 1회). 자세한 내용은 [패치노트 보기] 로 바로 확인할 수 있고, 튜토리얼과는 겹치지 않게 순서대로 진행됩니다.' },
        { title: '🌀 성운의 심연 — 바로 다음 층으로', text: '층 클리어 승리 팝업에 「다음 N층 도전」 버튼이 가장 큰 버튼으로 생겼어요. 1~11층에서 누르면 바로 다음 층 전투로 이어집니다 (12층은 마지막 층).' },
        { title: '🔆 배틀 · 모험 탭 시인성 개선', text: '카드 배틀 / 모험 전환 버튼과 스토리 · 던전 · 보스 레이드 · 성운의 심연 · 협동 월드 보스 탭을 밝은 글씨 · 선명한 테두리 · 큰 아이콘 배지 · 모드별 포인트 컬러로 다시 만들었어요. 선택된 탭은 그라데이션과 발광 테두리로 바로 구분됩니다.' },
        { title: '✨ 타이틀 화면 연출 강화', text: '다중 아스트롤라베 궤도 링 · 별똥별 · 오로라 커튼 · 로고 호흡 글로우 · 손가락을 따라오는 별가루가 추가됐어요. 60fps 를 목표로 하되 기기가 느리면 자동으로 완화되고, 타이틀을 닫으면 애니메이션이 즉시 멈춥니다.' },
        { title: '🎤 WE ARE THE Aespa 파트너 — 산타 카리나 전용', text: 'WE ARE THE Aespa 파트너는 이제 산타 카리나 카드에만 장착할 수 있어요. 다른 카드에서는 「산타 카리나 전용」 배지와 함께 잠기고, 잘못 저장된 장착은 자동으로 해제됩니다.' }
      ]
    },
    {
      tag: '이전 패치',
      title: '🎨 도감 · 카드 육성 UI 전면 개편 — 분류 탭 · 정렬 · 4탭 육성 창',
      items: [
        { title: '📚 도감(보관함) 화면을 정리했습니다', text: '상단에 전체 / 캐릭터 / 파트너 / 강화가능 탭과 등급 필터, 정렬(등급순 · 레벨순 · 강화순 · 보유순 · 이름순)을 넣었어요. 카드 타일에는 등급(좌상단) · 중복 수량 ×N(우상단) · Lv.X 와 +강화(하단 상태줄) · 장착 파트너 배지가 서로 겹치지 않고 한눈에 읽히게 분리됐습니다. 파트너 탭에서는 보유 파트너와 장착 현황을 모아 볼 수 있어요.' },
        { title: '🃏 카드 육성 창이 2단 · 전용 4탭으로 바뀌었습니다', text: '카드를 누르면 왼쪽(모바일은 위쪽 컴팩트 카드)에 카드 아트 · 이름 · 포지션 · 고유 스킬 · 핵심 스탯(공격/방어/체력/전투력 · Lv · +강화 · 장착 파트너)이 정리되고, 오른쪽(모바일은 아래)에서 강화 · 레벨업 · 파트너 · 분해 4개 탭으로 나뉘어 서로 섞이지 않아요.' },
        { title: '⚡ 강화 탭', text: '같은 카드 중복 소모와 +0→+1 스탯 상승량 비교 카드, [1회 강화] / [최대 강화] 버튼, SSS+ 중첩 해금 능력 상태만 모았어요.' },
        { title: '🧪 레벨업 탭', text: '보유 물약(하급·중급·상급·특급) 현황과 [+1 Lv] / [+5 Lv] / [최대 Lv] 버튼, 다음 레벨 스탯 변화만 보여줘요.' },
        { title: '🤝 파트너 탭 · ♻️ 분해 탭', text: 'S~SSS+ 카드는 장착된 파트너 슬롯을 크게 보여주고 보유 파트너 목록에서 원클릭으로 장착/교체/해제해요 (하위 등급은 한 줄 안내). 분해 탭에서는 중복 1장 · 다중(장수 입력) · 중복 전부 · 전체 일괄 분해와 획득 은하옥을 미리 볼 수 있어요.' },
        { title: '🏠 홈 「도감 · 강화 · 레벨업」 카드', text: '이제 도감 화면이 먼저 열리고, 도감 상단의 카드 강화 / 중복 일괄 분해 버튼으로 기존 목록식 강화 · 레벨업 · 분해 창도 그대로 사용할 수 있어요. 강화 · 레벨업 · 파트너 장착 · 분해 로직과 저장은 이전과 100% 동일합니다.' },
        { title: '💬 브라우저 기본 확인창 → 게임 내 팝업', text: '티켓이 부족해 은하옥으로 교환할지 묻는 창을 포함해, 브라우저 기본 confirm/alert/prompt 로 뜨던 모든 확인창을 게임 UI 안의 자체 팝업(부족한 티켓 수 · 필요한 은하옥 · [취소] / [교환 후 뽑기])으로 바꿨어요. 팝업이 떠도 포커스를 빼앗지 않아 BGM 과 흐름이 끊기지 않습니다.' },
        { title: '⭐ Special Warp · Special Partner — 확천 없이 매 ★5마다 50:50', text: '★5가 픽뚫으로 나와도 다음 ★5를 100% 픽업으로 확정하지 않아요. 이제 매 ★5 등장 시마다 항상 50:50 확률로 픽업 / 픽뚫이 결정됩니다. (기존에 저장된 확천 상태도 스페셜 배너에서는 항상 50:50 적용) · 규칙 카드 · 확률표 · 뽑기 기록 문구도 모두 새 규칙으로 바뀌었어요.' },
        { title: '🛠️ 파티 편성에서 보유 카드가 빠지던 문제 수정', text: '보스 레이드 · 모험 · 일반 파티 편성 목록이 이제 내가 보유한 캐릭터 카드를 전부 보여 줘요. ★5 스페셜 캐릭터 · 커스텀 카드 · 영상 카드 · 숨김 처리된 보유 카드 · 풀에서 사라진 카드까지 빠짐없이 편성할 수 있고, 파티 편성 창을 열 때마다 포지션 필터도 전체로 초기화돼요. (전용 파트너(광추)만 제외)' },
        { title: '🆕 업데이트 배지 (NEW / UP)', text: '홈 로비와 주요 버튼 위에 이번 업데이트에서 바뀐 기능을 작은 NEW · UP 배지로 표시했어요. 도감 · 강화 · 레벨업, 모험(스토리), 설정, 뽑기(Special Warp · Special Partner) 버튼에 떠 있고, 눌러서 창을 열면 그 버튼의 배지가 사라지며 다음 새 버전이 올라오면 새로 바뀐 버튼에 다시 표시됩니다.' },
        { title: '🌐 Special Partner — 영문 표기 통일', text: 'Special Warp 와 짝을 맞춰 사이드바 배너 탭 · 메인 배너 제목 · 규칙 카드 · 확률표 · 기록 패널의 파트너 배너 이름을 모두 Special Partner 로 통일했어요.' }
      ]
    },
    {
      tag: '이전 패치',
      title: '📖 스토리 챕터 구조 개편 — 챕터 1(1~8장) · 챕터 2·3 예고 · ✨ 스페셜 SSS+ 픽뚫',
      items: [
        { title: '📖 스토리가 챕터 구조로 바뀌고, 챕터 2·3이 열렸습니다', text: '모험 → 스토리 맨 위에 챕터 카드가 생겼어요. 기존 1장~8장(24스테이지)은 「챕터 1 · 성운의 서막」이 되고, 이어서 「챕터 2 · 은하의 잔향」(9~16장)과 「챕터 3 · 심연의 역류」(17~24장)가 새로 열렸습니다. 챕터마다 8장 · 24스테이지, 모두 합쳐 72스테이지예요. 스테이지 번호(1-1 ~ 24-3)와 기존 클리어 기록 · 첫 클리어 보상은 그대로이고, 홈 화면의 스토리 진행도도 X/72로 정확히 집계됩니다.' },
        { title: '📚 챕터 2·3 — 이야기가 이어집니다', text: '챕터 2 「은하의 잔향」은 마지막 페이지가 넘어간 뒤, 지워졌던 자리(서가 · 항구 · 성좌 · 정류장 · 경매소 · 유원지 · 별의 무덤)를 잔향으로 다시 걷는 이야기예요. 챕터 3 「심연의 역류」는 성운이 거꾸로 흐르며 과거의 파티와 마주치는 8장입니다. 챕터가 올라갈수록 적이 확실히 강해지고, 보상도 그만큼 올라갑니다.' },
        { title: '🧩 새 챕터는 코드 한 줄로 열립니다', text: '스토리 데이터가 「챕터 → 장 → 스테이지」 3단 구조로 바뀌어서, 앞으로는 챕터 목록에 새 챕터와 장 · 스테이지를 적어 넣기만 하면 장 탭 · 전투 · 보상이 1~8장과 똑같이 동작합니다.' },
        { title: '✨ 스페셜 뽑기에서도 SSS+ 카드가 나옵니다', text: 'Special Warp · Special Partner에서 ★5가 나오지 않았을 때, 하위 등급뿐 아니라 게임에 있는 SSS+ 등급 카드들이 픽뚫로 등장합니다. ★5 확률(0.005%)과 200뽑 확정은 그대로이고, ? 확률표에도 SSS+ 픽뚫 풀이 표시됩니다.' }
      ]
    },
    {
      tag: '이전 패치',
      title: '⚙️ 사운드 세부 설정 · ✨ 찬란한 별빛 아이콘 정리 · 🍋 스페셜 비트 · ★5 극악 확률',
      items: [
        { title: '⚙️ 설정 창이 생겼습니다 — 소리를 종류별로 조절', text: '상단 메뉴의 설정을 누르면 전체 마스터, 배경음악, 뽑기·공개 연출음, 전투·미니게임 효과음, UI 클릭음 다섯 가지를 각각 켜고 끄거나 0~100%로 맞출 수 있습니다. 소리 테스트 버튼으로 바로 확인할 수 있고 기본값 복원도 있습니다. 설정은 이 기기에 저장되어 새로고침해도 그대로 유지됩니다.' },
        { title: '✨ 찬란한 별빛 아이콘이 다른 재화를 덮던 문제를 고쳤습니다', text: '홈 로비와 도약 화면에서 찬란한 별빛 알약의 아이콘이 크게 튀어나와 글자와 옆의 은하옥 칸을 가리던 문제를 고쳤습니다. 이제 모든 재화 알약이 같은 높이와 정렬로 나오고, 아이패드 가로(1024)에서는 세 칸씩 가지런히 놓입니다. 상점의 찬란한 별빛 탭도 함께 고쳤습니다.' },
        { title: '🍋 Special Warp·Special Partner에 전용 비트가 흐릅니다', text: 'Special Warp 또는 Special Partner 탭을 고르면 도약 배경음악 대신 132 BPM의 통통 튀는 트랩 비트(808 킥·클랩·하이햇·메탈릭 신스 리프)가 자연스럽게 이어집니다. 다른 탭이나 홈으로 나가면 원래 배경음악으로 돌아오고, 설정의 배경음악 볼륨과 음소거에도 함께 반응합니다.' },
        { title: '🎧 듣고 있던 음악을 멈추지 않습니다', text: '아이폰에서 사이트에 들어가면 Apple Music이나 Spotify에서 듣던 노래가 멈추던 문제를 고쳤습니다. 이제 게임 소리는 백그라운드 음악과 섞여 재생되고, 노래를 들으면서 게임하려면 설정에서 배경음악만 끄면 됩니다.' },
        { title: '★5는 이제 정말 극악입니다 — 200뽑 확정', text: 'Special Warp와 Special Partner의 ★5 기본 확률을 0.005%로 낮췄습니다. 1~179뽑에서는 사실상 나오지 않고 180뽑째부터 1뽑마다 확률이 올라 200뽑째에 100% 확정됩니다. 확률표와 배너 안내, 기록 화면의 문구도 모두 새 수치로 바뀌었습니다.' },
        { title: '🎫 스페셜 티켓이 훨씬 귀해졌습니다', text: '은하옥으로 바꿀 때 240개에서 800개, 별빛 잔광 상점에서는 140개에서 600개(15일 주기 2장까지), 찬란한 별빛으로는 30개에서 120개가 필요합니다. 스페셜 티켓 하나의 값어치가 확실히 올라갔습니다.' },
        { title: '🏠 홈 로비 메뉴 정리', text: '배틀패스와 커뮤니티를 나란히 놓아 빈칸이 생기지 않게 정리했고, 친구에게 공유하기는 아래쪽 한 줄 바(제목·주소·공유·주소 복사)로 슬림하게 줄였습니다.' }
      ]
    },
    {
      tag: "이전 패치",
      title: '전체 유저 리더보드 · 버그 제보 · SSS+ 연출 2막 · 복각 3명 수정',
      items: [
        { title: '전체 유저 리더보드가 열렸습니다', text: '홈 로비의 리더보드 카드나 커뮤니티의 리더보드 칩을 누르면 가입한 모든 유저가 1등부터 꼴등까지 한 목록으로 보입니다. 순위는 가장 강한 카드의 전투력(등급·레벨·강화 반영)을 먼저 비교하고, 같으면 등급, 레벨, 강화, 도감 수 순서로 정합니다. 1·2·3위는 금·은·동 왕관으로 강조하고, 맨 위 요약 카드에 내 순위와 내 최고 카드가 바로 나옵니다.' },
        { title: '각 유저의 가장 좋은 카드와 프로필', text: '목록마다 닉네임과 아이디, 순위, 그 사람이 가진 가장 좋은 카드의 미니 그림과 이름, 등급, 레벨, 강화, 전투력이 한 줄에 보입니다. 유저를 누르면 프로필 창이 열려 아바타와 한줄 소개, 가장 좋은 카드 크게 보기, 보유 카드 종류와 장수, 도감 달성률, 총 뽑기, SSS+ 획득, 카드 배틀 전적을 확인하고 친구 추가나 1대1 대결도 바로 걸 수 있습니다. 최고 카드 순과 보유 카드 수 순으로 정렬을 바꿀 수 있고 친구만 보기로 좁힐 수도 있습니다.' },
        { title: '복각 픽업에서 3명을 설정해도 1명만 보이던 문제를 고쳤습니다', text: '복각 픽업에 캐릭터를 3명까지 지정해도 뽑기 등장이 꺼진 카드가 조용히 빠져 1명만 보이던 문제를 고쳤습니다. 이제 복각으로 지정한 카드는 뽑기 등장 설정과 관계없이 복각 배너에 모두 나오고, 각 캐릭터를 직접 골라 뽑을 수 있습니다. 파트너 복각도 같은 방식으로 고쳤습니다.' },
        { title: '🎯 메인 픽업의 픽뚫 카드가 정해집니다', text: '메인 픽업에서 픽뚫로 나올 SSS+ 카드가 정해져 있어요. 정해진 카드만 픽뚫로 등장하고, 하나도 없으면 픽뚫 없이 현재 픽업만 나옵니다. 지정된 픽업 카드는 뽑기 등장이 꺼져 있어도 픽업으로는 계속 등장합니다.' },
        { title: 'SSS+ 연출이 두 막으로 바뀌었습니다', text: 'SSS+가 나오면 먼저 S, S, S, 더하기 글자가 촤라락 새겨지고 초신성처럼 터집니다. 그다음 곧바로 카드가 나오지 않고, 물음표가 새겨진 카드 뒷면이 나타나 1초 동안 점점 세게 떨리며 빛나 긴장을 끌어올린 뒤 3D로 휙 뒤집히면서 실제 카드가 공개됩니다. 연출 도중 SKIP을 누르면 바로 결과로 넘어갑니다.' },
        { title: '자랑 피드는 SSS+ 만 보입니다', text: '자랑 피드에는 SSS+ 등급 카드만 올라가고 보입니다. 예전에 올라온 SSS·SS·S 등급 항목은 피드에서 자동으로 걸러지고, SSS+ 아래 등급으로는 자랑을 올릴 수 없습니다.' },
        { title: '아이패드·아이폰 무음 스위치에서도 소리가 납니다', text: '무음 스위치를 켜 두거나 AirPods를 바꿔 끼워도 소리가 나도록 iOS 미디어 재생 채널을 함께 사용합니다. 잠겨 있던 오디오가 풀리는 순간 배경음악이 켜지지 않던 문제도 고쳤고, 상단 사운드 버튼을 누르면 즉시 소리가 깨어나며 확인음이 울립니다.' },
        { title: '버그 제보를 보낼 수 있습니다', text: '홈 로비 커뮤니티의 버그 제보를 누르면 뽑기, 전투, 우편과 쿠폰, 화면, 기타 중 하나를 골라 내용을 적어 보낼 수 있습니다. 보낼 때 아이디와 닉네임, 보낸 시각, 화면 크기와 버전이 함께 기록돼서 상황을 확인하기 쉬워요.' },
        { title: '홈 화면 픽업이 깜빡이던 문제를 고쳤습니다', text: '앱을 켤 때 지난 픽업이 잠깐 떴다가 실제 픽업으로 바뀌던 깜빡임을 없앴습니다. 마지막으로 받은 픽업 설정을 기억해 두었다가 첫 화면부터 실제 픽업을 보여 주고, 처음 접속한 기기에서는 기본 픽업 그림 대신 불러오는 중 표시를 보여 준 뒤 한 번에 실제 픽업을 그립니다.' }
      ]
    },

    {
      tag: "최신 패치",
      title: "🔊 사운드 완전 해결 · 💥 SSS+ 글씨 촤라락 · ⚔ 모바일 전투 정리",
      items: [
        { title: "🔊 사이트에서 소리가 안 나던 문제를 완전히 고쳤습니다", text: "예전 버전에 남아 있던 음소거 설정 때문에 사이트가 통째로 조용해지던 원인을 찾아 정리했어요 · 이제 처음 들어와도 항상 소리가 켜져 있고, 버튼 클릭 · 뽑기 · 전투 · 배경음악까지 모든 소리가 실제로 스피커로 나가는지 확인했습니다 · 휴대폰에서 소리가 잠깐 멈췄다가 다시 켜지는 순간에도 첫 소리를 놓치지 않고 이어서 재생돼요" },
        { title: "📱 아이폰 매너모드에서도 소리가 나요", text: "아이폰 · 아이패드(iOS 17 이상)에서는 게임 소리가 재생 모드로 동작하도록 설정해, 무음 스위치가 켜져 있어도 배경음악과 효과음이 정상적으로 나옵니다 · 다른 앱에 다녀오거나 화면을 껐다 켜도 소리가 자동으로 되살아납니다 · 타이틀 · 도약 배경음악과 버튼 · 전투 효과음 볼륨도 폰 스피커에서 또렷하게 들리도록 조정했어요" },
        { title: "💥 SSS+ 등장 연출 — S → S → S → + 글씨가 촤라락", text: "SSS+가 나오면 차원 균열과 실루엣 떨림에 이어, 거대한 S · S · S · + 네 글씨가 0.16초 간격으로 섬광과 함께 하나씩 새겨지며 빛줄기가 퍼집니다 · 글씨가 완성되는 순간 초신성 폭발과 함께 카드가 화려하게 등장해요 · 픽업은 황금 · 핑크, 상시는 청록 · 보라, 파트너는 황금 · 민트, 스페셜은 보라 · 시안 빛으로 배너마다 색이 달라집니다 · 오른쪽 위 SKIP은 그대로 동작해요" },
        { title: "⚔ 핸드폰 전투 화면을 깔끔하게 정리했습니다", text: "전투가 시작되면 맨 위의 번개 에너지 안내 상자를 숨겨 세로 공간을 넓혔어요(상단 ⚡ 현재 수량은 그대로 보입니다) · 행동 순서(NOW)는 잘리지 않는 한 줄로 분리해 옆으로 넘겨 볼 수 있고, 아군 카드의 SSS · SSS+ 등급 표시가 두 줄로 꺾이지 않습니다 · 내 파티 선공! 같은 중앙 안내도 적 진영 배지 · 카드와 겹치지 않는 자리에 띄웁니다" },
        { title: "📜 패치노트를 읽기 편하게 다시 정리했습니다", text: "패치노트에 깨진 아이콘 코드와 개발용 문구가 보이던 문제를 모두 정리했어요 · 이제 모든 업데이트가 깔끔한 문장과 아이콘으로 보입니다" }
      ]
    },
    {
      tag: "이전 패치",
      title: "📱 핸드폰 최적화 · 💾 저장 문제 해결 · ⭐ 스페셜 더 극악",
      items: [
        { title: "🎮 핸드폰(390×844) 레이아웃을 처음부터 다시 잡았습니다", text: "홈 로비 재화 7종이 한 줄에 하나씩 쌓여 화면을 다 먹던 문제, 메뉴 카드가 2px로 찌그러져 눌리지 않던 문제를 근본부터 고쳤어요 · 재화는 3열 납작 알약, 메뉴 카드는 2열 그리드로 바뀌었습니다 · 도약 화면은 배너 7탭을 4열 그리드로 펼치고, 1회 · 10회 뽑기 버튼을 배너 바로 아래로 올려 엄지로 바로 닿게 했어요 · 상점 · 우편함 · 강화 모달은 화면을 거의 다 쓰는 시트로 열리고, 상단 메뉴가 화면 밖으로 넘치지 않게 정리했습니다" },
        { title: "⚡ 버벅임 · 배터리 — 화면 그림을 절반만 그립니다", text: "휴대폰에서는 모든 화면 그림의 해상도를 1.5배까지만 쓰고, 탭이 가려지거나 모달 · 연출이 뜨면 그리기를 완전히 멈춥니다 · 타이틀 화면은 성운을 미리 그려 둔 조각으로 바꾸고 별 개수를 줄여 화면이 훨씬 부드러워졌어요 · 무거운 무지개 테두리 · 다중 흐림 그림자 · 흐린 배경 효과는 휴대폰에서 끄고, 미보유 카드의 흐림 효과도 제거했습니다 · 도감은 20장씩 나눠 그려 첫 화면이 즉시 뜨고, 긴 목록 사진은 필요할 때만 불러옵니다" },
        { title: "💾 저장이 안 되던 진짜 원인 — 7MB 사진", text: "서버에 7MB짜리 사진 한 장이 그대로 저장돼 있었어요 · 스페셜 탭을 열 때마다 7MB를 받아야 해서 휴대폰 회선에서는 시간 초과로 실패했고, 그 항목을 저장할 때는 15초 안에 7MB를 다시 보내야 해서 반드시 실패했습니다 · 그 사진을 720px JPEG(0.07MB)로 다시 저장해 7.03MB → 0.09MB(98.7% 감소)로 줄였습니다 · Special Partner 사진도 2.3MB → 0.12MB로 함께 정리했어요" },
        { title: "✨ 새 SSS+ 카드 「문성민 × 이로하 융합형」", text: "새 SSS+ 카드가 추가됐어요 · 혜성 흑랑: 일광의 인연 — 슈퍼 히어로 융합체 · 포지션 딜러, 고유 스킬 혜성 흑랑 · 일광의 인연(방어 관통 320% + 화상 3턴 + 공격 강화 30% + 받는 피해 증가) · 한정과 같은 100% 성능이에요" },
        { title: "🌟 스페셜 워프 ★5 확률을 더 극악하게", text: "1~99뽑 ★5 기본 확률을 0.3% → 0.05%로 낮췄어요 (1~99뽑 안에 ★5가 한 번이라도 나올 확률 약 4.8%) · 100뽑째부터 1뽑마다 확률 UP이 시작되어 119뽑 95.3%, 120뽑째 100% 확정은 그대로입니다 · 확률표 · 기록 · 도움말 문구도 모두 새 수치로 바뀌었습니다" },
        { title: "🎟 쿠폰 · 우편함 표시 오류 수정", text: "쿠폰을 만들 때 저장이 실패하면 버튼이 \"발급 중…\"에 멈춰 있던 문제, 우편함이 \"불러오는 중\"에서 멈추던 문제를 고쳤습니다 · 우편 선물에 파트너 · 스페셜 티켓이 빈 값으로 보이던 표시 오류와 전체 받기로 스페셜 티켓이 지급되지 않던 문제도 함께 고쳤어요" }
      ]
    },
    {
      tag: "이전 패치",
      title: "✨ ★5 전용 풀스크린 시네마틱 — 별 다섯 개가 촤라락 · 쿠폰 · 우편함 · 소리 수정",
      items: [
        { title: "🌟 ★★★★★ 전용 연출 — SSS+ 차원 균열과 완전히 다른 모션", text: "Special Warp · Special Partner에서 ★5(산타 카리나 같은 스페셜 캐릭터 · Special Partner)가 나오면 이제 SSS+와 똑같은 차원 균열이 아니라 ★5 전용 풀스크린 시네마틱(약 3.8초)이 따로 터집니다 · 0~1.1초 화면이 암전되며 황금 · 은하수 별빛 궤적이 중앙 성단으로 회전하며 빨려 들어가요" },
        { title: "✨ 별 다섯 개가 왼쪽에서 오른쪽으로 하나씩 점등", text: "1.1~2.6초 다섯 별이 별자리 궤적을 따라 하나씩 쨍하고 켜지며 커지고, 별끼리 빛줄기로 이어지며 중앙에는 초신성 링이 조여듭니다 · 별이 하나 켜질 때마다 맑은 차임 소리가 한 음씩 올라가요" },
        { title: "🎬 황금 · 무지개 프리즘 폭발 + ★★★★★ SPECIAL / PARTNER 배지", text: "2.6~3.8초 다섯 별이 동시에 황금 · 무지개 프리즘 섬광으로 터지고, 초신성 임팩트 사운드와 함께 ★★★★★ SPECIAL(캐릭터) 또는 ★★★★★ PARTNER(파트너) 배지 · 카드 · 이름 · 고유 스킬이 화려하게 등장합니다 · 오른쪽 위 SKIP으로 바로 넘길 수 있어요" },
        { title: "🎮 아이패드에서도 부드럽게", text: "별빛 궤적 · 별 점등 · 폭발 · 카드 등장 모두 가벼운 움직임만 써서 만들었어요 · 10연차에서 ★5가 여러 장이면 한 장씩 차례로 연출됩니다" },
        { title: "🎟️ 쿠폰 · 📬 우편함 버그 수정", text: "쿠폰을 만들 때 서버 저장이 실패하면 버튼이 \"발급 중…\"에 멈춰 있던 문제를 고쳤습니다 — 이제 실패 원인을 그대로 보여 주고 버튼도 바로 돌아옵니다 · 우편함이 \"불러오는 중\"에서 멈추던 문제도 고쳐, 실패하면 바로 [다시 시도] 버튼이 뜨고 이미 받아 둔 목록은 지우지 않아요 · 우편 선물에 파트너 · 스페셜 티켓이 빈 값으로 보이던 표시 오류, 전체 받기로 받을 때 스페셜 티켓이 지급되지 않던 문제도 함께 고쳤습니다" },
        { title: "🔊 소리 안 들리던 문제 수정 (아이패드 · 홈 화면 앱)", text: "홈 화면에 추가한 앱 · iOS 사파리에서 첫 터치에 소리가 나지 않던 문제를 고쳤습니다 — 터치 · 클릭마다 소리를 다시 깨우고, 짧은 무음 재생으로 재생 허용을 확정하며, 백그라운드에서 돌아오면 자동으로 재개합니다 · 모달 · 결과 화면을 닫은 뒤 배경음악이 계속 거의 들리지 않게 눌려 있던 문제도 화면 상태 기준으로 다시 계산하게 고쳤고, 느린 회선에서 멈춘 것처럼 보이지 않도록 읽기 · 쓰기 대기 시간과 읽기 1회 재시도를 넣었습니다" }
      ]
    },
    {
      tag: "이전 패치",
      title: "🌟 Special Warp — ★5만 스페셜 · 성단 소환 연출 · 더 귀해진 확률과 티켓",
      items: [
        { title: "★★★★★ 만 스페셜 — 그 아래는 일반 카드", text: "이제 Special Warp · Special Partner에서 ★5가 나올 때만 스페셜 캐릭터 · Special Partner가 등장하고, 그 아래 등급(SSS · SS · S · A · C · D · E)은 일반 카드 풀에서 그대로 나옵니다 · 파트너 뽑기에서 SSS+만 파트너인 것과 같은 구조예요 · 10연차에 ★5가 없으면 10장 모두 일반 카드입니다 (같은 스페셜 카드가 여러 장 나오던 문제 수정)" },
        { title: "🎬 성단 · 초신성 전용 소환 연출 + ★5 촤라락", text: "일반(⭐) · 상시(🌌) · 파트너(🌠)와 확실히 다른 보랏빛 성단 · 초신성 별자리 게이트가 열리고 일곱 별이 별자리를 잇습니다 · ★5가 나오면 클라이맥스에서 황금 · 무지개 별 다섯 개가 순서대로 촤라락 터지며 다섯 별 배너가 뜹니다 · 가벼운 움직임만 써서 아이패드에서도 부드럽습니다" },
        { title: "⏳ 더 귀해진 스페셜 — ★5 기본 0.3%", text: "1~99뽑 ★5 기본 확률을 0.6% → 0.3%로 낮췄어요 · 100뽑째부터 1뽑마다 확률이 올라 120뽑째 100% 확정, ★5 등장 시 50% 픽업 / 50% 픽뚫(픽뚫 뒤 확천)은 그대로입니다 · 확률표 · 기록 · 안내 문구도 새 수치로 바뀌었습니다" },
        { title: "🎫 스페셜 티켓 가격 조정", text: "은하옥 240개 = 스페셜 티켓 1장 · ✨ 별빛 잔광 상점 140 별빛(15일 5장 한도) · 🌟 찬란한 별빛 30개 = 1장 · 무료 충전(스페셜 +20) · 우편 · 쿠폰은 그대로예요 — 스페셜은 진짜 귀한 뽑기가 되었습니다" },
        { title: "📖 스토리 장 구간 탭 — 내리기 편하게", text: "🗺️ 모험 → 📖 스토리에서 8장(24스테이지)이 한꺼번에 길게 나오지 않습니다 · 위의 장 탭(1장 ~ 8장)에 장마다 클리어 수(3/3)가 표시되고, 한 번에 그 장만 보여 줘요 · 열면 아직 안 깬 다음 장이 자동으로 선택됩니다" },
      ]
    },
    {
      tag: "이전 패치",
      title: "💠 번개 소모 밸런스 조정 — 쉬움 10 · 보통 15 · 어려움 20",
      items: [
        { title: "💠 카드 배틀 번개 소모량을 다시 맞췄어요", text: "자동 충전이 하루 144개(10분당 1)인 점에 맞춰 🌱 쉬움 -10 · 🌀 보통 -15 · 🔥 어려움 -20 으로 조정했어요 · 너무 적게 소모해 무한 반복이 되지도, 너무 많이 소모해 하루에 몇 판 못 하지도 않게 잡았습니다 · 난이도 버튼의 번개 배지, 부족 안내, 상단 설명까지 모두 새 수치로 바뀌었습니다" },
        { title: "🎁 보상으로 받는 번개는 그대로", text: "업적 · 출석 · 패스 · 상점 · 우편으로 받는 번개 에너지는 그대로예요 · 자동 충전 최대 100, 보상 적립 최대 300 규칙도 바뀌지 않았습니다" }
      ]
    },
    {
      tag: "이전 패치",
      title: "🎲 배틀 시작 선공 룰렛 · 적 수·보스 강화 · 필살기 풀스크린 컷인",
      items: [
        { title: "🎲 모든 배틀 시작 전 선공/후공 룰렛", text: "카드 배틀 · 모험(스토리 · 던전 · 주간 보스) · 친구 1:1 대전까지, 싸움이 시작되기 직전에 무대 가운데 룰렛이 1.5~2.2초 빙글 돌며 감속하고 👥 내 파티 선공 / 👹 적 진영 선공 중 하나를 정해요 · 회전 틱과 당첨 순간에 효과음이 터지고, 결과 칸이 밝게 빛납니다" },
        { title: "⚔️ 결과가 실제 첫 턴에 그대로 반영", text: "내 파티 선공이면 리더(1번)부터 첫 턴을 시작하고, 적 진영 선공이면 적 1번이 먼저 공격 · 스킬을 쓰고 나서 내 파티 턴이 이어져요 · 왼쪽 NOW 행동 순서 열도 실제 차례와 똑같이 표시됩니다 · 친구 대전은 수락한 쪽이 결과를 한 번 정해 양쪽 화면에 같은 결과 · 같은 턴 순서로 진행돼요" },
        { title: "👥 난이도가 오를수록 적이 더 많이", text: "카드 배틀 🌱 쉬움 2명 · 🌀 보통 3명 → 보스 + 호위 4명 · 🔥 어려움 4 → 4 → 5 → 보스 + 호위 5명(총 18명)으로 늘었어요 · 🗼 던전도 보통 4명 · 어려움 5명이 몰려옵니다 · 적이 많아지면 카드가 자동으로 작아져 한 줄에 정리돼요" },
        { title: "🐉 상위 보스가 진짜 강해졌어요", text: "8~10번 상위 보스(풍선껌 해커 등)는 3페이즈로 진행되고, 각성하면 공격력 · 기 충전 · 스킬 연사가 크게 올라가요 · 단계가 높을수록 호위가 1명에서 4명까지 붙어 최대 5명이 함께 나옵니다 · 높은 단계일수록 스킬 위력도 함께 강해져요" },
        { title: "⚡ 필살기는 3.7초 풀스크린 컷인", text: "필살기를 쓰면 화면 전체가 암전되고 카드가 확대되며 필살기 이름이 꽂혀요 · 이어 빛과 광선이 응축되고 마지막에 섬광 · 강한 흔들림과 함께 본 무대 타격으로 이어집니다 · 👥 내 파티는 블루 · 시안 · 골드와 「내 파티 · ALLY ULTIMATE」 배지, 👹 적은 크림슨 · 퍼플과 「적 필살기 · ENEMY ULTIMATE」, 보스는 「보스 필살기 · BOSS ULTIMATE」 배지로 누가 썼는지 바로 알 수 있어요 · 오른쪽 위 SKIP으로 바로 넘길 수 있습니다" },
        { title: "✨ 전투가 훨씬 화려해졌어요", text: "속성과 역할에 맞춰 연속 참격 · 번개 낙하 · 메테오 · 폭발 링 · 힐 · 실드 별빛 파동이 터지고, 광역기는 적마다 물결처럼 연쇄됩니다 · 보스 페이즈가 바뀌면 오라가 폭발하는 각성 연출과 👑 보스 등장 문구가 뜨고, 필살기에는 화면이 크게 흔들려요 · 가벼운 움직임만 써서 아이패드 · 휴대폰에서도 끊기지 않습니다" }
      ]
    }
  ];

  /** 패치노트 문자열에서 HTML/코드 찌꺼기 제거 (깨진 <svg …> 코드가 화면에 보이지 않게) */
  function pnClean(str) {
    var s0 = String(str == null ? '' : str);
    s0 = s0.replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
      .replace(/<svg[^>]*>?/gi, ' ')
      .replace(/<\/?(?!b\b|br\b)[a-zA-Z][^>]*>/g, ' ')
      .replace(/&nbsp;/gi, ' ').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&#39;/gi, "'").replace(/&amp;/gi, '&');
    return s0.replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '');
  }

  /** 어떤 형태(배열/객체)로 저장돼 있어도 안전하게 정리 — 비었거나 잘못됐으면 null */
  function normalizePatchNotes(raw) {
    var arr = [];
    if (Array.isArray(raw)) arr = raw;
    else if (raw && typeof raw === 'object') {
      arr = Object.keys(raw).sort(function (a, b) { return (Number(a) || 0) - (Number(b) || 0); }).map(function (k) { return raw[k]; });
    }
    var out = [];
    arr.forEach(function (v) {
      if (!v || typeof v !== 'object' || out.length >= 6) return;
      var list = Array.isArray(v.items) ? v.items : (v.items && typeof v.items === 'object' ? Object.keys(v.items).sort(function (a, b) { return (Number(a) || 0) - (Number(b) || 0); }).map(function (k) { return v.items[k]; }) : []);
      var items = [];
      list.forEach(function (it) {
        if (!it || typeof it !== 'object' || items.length >= 12) return;
        var t = pnClean(it.title).slice(0, 110);
        var x = pnClean(it.text).slice(0, 700);
        if (!t && !x) return;
        items.push({ title: t, text: x });
      });
      var title = pnClean(v.title).slice(0, 160);
      var tag = pnClean(v.tag).slice(0, 24);
      if (!title && !items.length) return;
      out.push({ tag: tag, title: title, items: items });
    });
    return out.length ? out : null;
  }

  function getPatchNotes() {
    return normalizePatchNotes(patchNotesData) || DEFAULT_PATCH_NOTES;
  }
  /** 패치노트 서식 — <b>·<br> 만 실제 태그로 허용하고 나머지는 이스케이프 + 이모지→아이콘 */
  function pnFmt(str) {
    return pnClean(str).split(/(<\/?b>|<br\s*\/?>)/gi).map(function (seg) {
      if (/^<\/?b>$/i.test(seg)) return seg.toLowerCase();
      if (/^<br\s*\/?>$/i.test(seg)) return '<br>';
      return niRich(seg);
    }).join('');
  }

  function pnClone(list) { return JSON.parse(JSON.stringify(list || [])); }

  /** 패치노트 패널 다시 그리기 (기본값 또는 관리자 저장본) */
  function renderPatchNotes() {
    var host = $('#pnList');
    if (!host) return;
    var list = getPatchNotes();
    host.innerHTML = list.map(function (v, i) {
      var latest = i === 0;
      var open = i <= 1;           // 최신 + 바로 이전 업데이트만 펼침 · 그 이전은 접힌 제목(제목을 누르면 펼침)
      var tag = String(v.tag || '').trim();
      var items = (v.items || []).map(function (it) {
        return '<li><b>' + pnFmt(it.title || '') + '</b>' + (it.text ? '<span>' + pnFmt(it.text) + '</span>' : '') + '</li>';
      }).join('');
      return '<details class="pn-card' + (latest ? ' pn-latest' : (i === 1 ? ' pn-prev' : '')) + '"' + (open ? ' open' : '') + '>' +
        '<summary>' +
          (tag ? '<span class="pn-tag' + (latest ? ' latest' : '') + '">' + pnFmt(tag) + '</span>' : '') +
          '<b>' + pnFmt(v.title || '') + '</b>' +
          '<i class="pn-chev" aria-hidden="true">▾</i>' +
        '</summary>' +
        (items ? '<ul class="pn-list">' + items + '</ul>' : '') +
      '</details>';
    }).join('');
    var eb = $('#btnPatchEdit');
    if (eb) eb.hidden = !isOwner();
    bindPatchScroll();
    syncPatchNotesScroll();
  }

  /** 패치노트 내부 스크롤 높이 — 최신 카드 전체 + 바로 이전 카드 제목 줄까지 보이도록 자동 조정 (화면 크기·편집 내용과 무관하게 동작) */
  function syncPatchNotesScroll() {
    var host = $('#pnList');
    if (!host) return;
    var cards = Array.prototype.slice.call(host.querySelectorAll('.pn-card'));
    var hint = $('#pnScrollHint');
    host.style.maxHeight = '';
    var over = false;
    if (cards.length > 1) {
      var hostTop = host.getBoundingClientRect().top;
      var firstBottom = cards[0].getBoundingClientRect().bottom;
      var prevSum = cards[1].querySelector('summary');
      var sumH = prevSum ? prevSum.getBoundingClientRect().height : 40;
      var want = Math.ceil(firstBottom - hostTop + 8 + sumH + 14);   // 최신 전체 + 바로 이전 제목 + 살짝 여유
      var cap = Math.max(220, Math.min(Math.round((window.innerHeight || 800) * 0.52), 440));
      host.style.maxHeight = Math.min(want, cap) + 'px';
      over = host.scrollHeight > host.clientHeight + 2;
    } else {
      over = host.scrollHeight > host.clientHeight + 2;
    }
    host.classList.toggle('is-scrollable', over);
    if (hint) hint.hidden = !over;
  }

  var pnScrollBound = false;
  function bindPatchScroll() {
    if (pnScrollBound) return;
    pnScrollBound = true;
    var host = $('#pnList');
    if (host) {
      host.addEventListener('toggle', function () { syncPatchNotesScroll(); }, true);
      host.addEventListener('scroll', function () {
        var hint = $('#pnScrollHint');
        if (!hint || hint.hidden) return;
        hint.classList.toggle('at-end', host.scrollTop + host.clientHeight >= host.scrollHeight - 4);
      }, { passive: true });
    }
    var t = null;
    window.addEventListener('resize', function () {
      clearTimeout(t);
      t = setTimeout(syncPatchNotesScroll, 120);
    });
    if (document.fonts && document.fonts.ready && document.fonts.ready.then) {
      document.fonts.ready.then(function () { syncPatchNotesScroll(); });
    }
    window.addEventListener('load', function () { setTimeout(syncPatchNotesScroll, 60); });
  }

  function applyPatchNotes(raw) {
    patchNotesData = raw || null;
    renderPatchNotes();
  }

  function loadCardConfig() {
    return FB.get('/config').then(function (cfg) {
      /* ⭐⭐ 더블 픽업 — pickupCardIds(1~2명) 우선, 없으면 옛 단일 pickupCardId */
      var pidArr = [];
      if (cfg) {
        var pidRaw = cfg.pickupCardIds;
        if (Array.isArray(pidRaw)) pidArr = pidRaw.slice();
        else if (pidRaw && typeof pidRaw === 'object') pidArr = Object.keys(pidRaw).filter(function (k) { return !!pidRaw[k]; });
        if (!pidArr.length && typeof cfg.pickupCardId === 'string' && cfg.pickupCardId) pidArr = [cfg.pickupCardId];
      }
      applyPickupConfig(pidArr);
      /* 🎬 신규 픽업 PV 노출 여부 — 관리자가 끄지 않았으면 보여 줍니다 */
      pickupPvEnabled = !(cfg && cfg.pickupPvEnabled === false);
      pickupUpdatedAt = Number(cfg && cfg.pickupUpdatedAt) || 0;
      updatePickupUpBadge();
      /* ✨ 도약 피처드 카드 연출 — off / basic / grand (옛 bannerAuraEnabled true·false 도 그대로 호환) */
      var am = cfg ? cfg.bannerAuraMode : null;
      if (am === 'off' || am === 'basic' || am === 'grand') bannerAuraMode = am;
      else bannerAuraMode = !(cfg && cfg.bannerAuraEnabled === false) ? 'basic' : 'off';
      /* 🔁 복각 캐릭터 — 최대 3명 (새 형식 rerunCardIds 우선 · 옛 단일 rerunCardId 하위 호환) */
      var idsRaw = cfg ? cfg.rerunCardIds : null;
      var rArr = [];
      if (Array.isArray(idsRaw)) rArr = idsRaw.slice();
      else if (idsRaw && typeof idsRaw === 'object') rArr = Object.keys(idsRaw).filter(function (k) { return !!idsRaw[k]; });
      if (!rArr.length && cfg && typeof cfg.rerunCardId === 'string') rArr = [cfg.rerunCardId];
      rerunIds = rArr.filter(function (id) { return typeof id === 'string' && E.BY_ID[id]; }).slice(0, 3);
      rerunTarget = (state.rerunPick && rerunIds.indexOf(state.rerunPick) >= 0) ? state.rerunPick : (rerunIds[0] || null);
      if (E.setRerunList) E.setRerunList(rerunIds, rerunTarget);
      else if (E.setRerun) E.setRerun(rerunTarget);
      supporterPickupId = (cfg && typeof cfg.supporterPickupId === 'string' && cfg.supporterPickupId) ? cfg.supporterPickupId : null;
      /* 🌟 스페셜 픽업 지정 */
      specialPickupId = (cfg && typeof cfg.specialPickupId === 'string' && cfg.specialPickupId) ? cfg.specialPickupId : null;
      specialPartnerPickupId = (cfg && typeof cfg.specialPartnerPickupId === 'string' && cfg.specialPartnerPickupId) ? cfg.specialPartnerPickupId : null;
      if (SPE) { SPE.setCharPickup(specialPickupId); SPE.setPartnerPickup(specialPartnerPickupId); }
      if (E.setSupporterPickup) E.setSupporterPickup(supporterPickupId);
      /* ♻️ 파트너 복각 — 최대 3명 (문자열 배열 또는 { id: true } 객체 모두 허용) */
      var srrRaw = cfg ? cfg.supporterRerunIds : null;
      var srrArr = [];
      if (Array.isArray(srrRaw)) srrArr = srrRaw.slice();
      else if (srrRaw && typeof srrRaw === 'object') srrArr = Object.keys(srrRaw).filter(function (k) { return !!srrRaw[k]; });
      supporterRerunIds = srrArr.filter(function (id) { return typeof id === 'string'; }).slice(0, 3);
      if (E.setSupporterRerun) E.setSupporterRerun(supporterRerunIds);
      pickupSchedule = (cfg && cfg.pickupSchedule && typeof cfg.pickupSchedule === 'object') ? cfg.pickupSchedule : null;
      applyBannerEnds(cfg ? cfg.bannerEnds : null);
      /* 🎯 픽뚫(상시) 풀 — 관리자가 체크한 SSS+ 카드만 (offBannerPool.ids) */
      var obPool = cfg ? cfg.offBannerPool : null;
      if (obPool && typeof obPool === 'object' && Array.isArray(obPool.ids)) {
        offBannerIds = obPool.ids.filter(function (id) { return typeof id === 'string' && E.BY_ID[id]; });
      } else if (obPool && typeof obPool === 'object' && obPool.ids && typeof obPool.ids === 'object') {
        offBannerIds = Object.keys(obPool.ids).map(function (k) { return obPool.ids[k]; })
          .filter(function (id) { return typeof id === 'string' && E.BY_ID[id]; });
      } else offBannerIds = null;
      if (E.setOffBannerIds) E.setOffBannerIds(offBannerIds);
      applyPatchNotes(cfg ? cfg.patchNotes : null);
      applyBattlePassConfig(cfg ? cfg.battlePass : null);   // 🎖️ 배틀패스 시즌 (이름 · 종료 일시 · 시즌 ID)
      checkPickupSchedule();
      saveConfigCache();                                    // 💾 다음 접속 때 깜빡임 없이 바로 그리기
      if (curBanner === 'rerun' || curBanner === 'supporter' || curBanner === 'supprerun') { renderBanner(); renderStatus(); }
      return cfg;
    }, function () {
      /* 설정을 못 받아도 스켈레톤에 갇히지 않게 — 기본값으로 그리고 다음 폴링에서 갱신 */
      PICKUP_READY = true;
      if (typeof curScreen !== 'undefined' && curScreen === 'home') renderHome();
      return null;
    });
  }

  /* /gacha/config 전체를 SSE 구독 — pickupCardId·patchNotes 가 바뀌면 모든 화면에 즉시 반영 */
  function subscribePickupConfig() {
    pollWhenVisible('config', 60000, function () { loadCardConfig(); });
  }

  function refreshAdminKeepScroll() {
    if (!currentModal || currentModal.id !== 'admin') return;
    var top = $('#modalBody') ? $('#modalBody').scrollTop : 0;
    refreshModal();
    var mb = $('#modalBody'); if (mb) mb.scrollTop = top;
  }

  /* ── 관리자 통합 모달 (탭: 카드 편집 · 현재 픽업 · 새 카드 추가 · 충전 코드) ── */
  function loadPatchNotes(force) {
    if (!force && patchNotesLoaded) return Promise.resolve(patchNotesData);
    return FB.get('/config/patchNotes').then(function (data) {
      patchNotesData = data || null;
      patchNotesLoaded = true;
      renderPatchNotes();
      return patchNotesData;
    }, function () { patchNotesLoaded = true; return patchNotesData; });
  }
  var patchNotesLoaded = false;

  function openAdmin(tab) {
    if (!auth.user) { showGate(); return; }
    if (!isOwner()) { toast('관리자 편집은 Singmingee 계정 전용이에요.', 'warn'); return; }
    adminTab = tab || 'cards';
    if (adminTab === 'codes') codesCache = null;
    if (adminTab === 'patchnotes') {
      pnDraft = null; pnMode = 'form';
      loadPatchNotes(true).catch(function () {});   // 최신 저장본부터 편집
    }
    openModal('admin', ico('crown') + ' 관리자 편집', renderAdmin);
  }

  function renderAdmin(body) {
    if (!auth.user || !isOwner()) {
      body.innerHTML = '<p class="empty-note">권한이 없어요. Singmingee 계정 전용 기능이에요.</p>';
      return;
    }
    var tabs = [
      ['cards', ico('crown'), '카드 편집'],
      ['supporters', ico('warp'), '파트너'],
      ['special', ico('brightstar'), '스페셜'],
      ['pickup', ico('pickup'), '픽업 · 복각 · 종료'],
      ['battlepass', ico('pass'), '배틀패스'],
      ['add', ico('plus'), '새 카드 추가'],
      ['mail', ico('mail'), '우편 보내기'],
      ['patchnotes', ico('clipboard'), '패치노트'],
      ['bugs', ico('warn'), '버그 제보'],
      ['codes', ico('coupon'), '충전 코드'],
      ['flags', ico('potion'), '신규 기능 공개']
    ];
    body.innerHTML =
      '<div class="admin-head">' +
        '<div class="admin-head-tx"><b>' + ico('crown') + ' 관리자 편집 — 대시보드</b>' +
          '<i>Singmingee 전용 · 변경사항은 Firebase 에 즉시 저장되어 모든 유저 화면에 반영됩니다</i></div>' +
        '<div class="admin-head-chips">' +
          '<span class="admin-head-chip">' + ico('card') + ' 카드 <b>' + fmt(E.POOL.filter(function (c) { return !c.deleted; }).length) + '</b></span>' +
          '<span class="admin-head-chip">' + ico('warp') + ' 파트너 <b>' + fmt((E.supporters ? E.supporters().length : 0)) + '</b></span>' +
          '<span class="admin-head-chip">' + ico('pickup') + ' 픽업 <b>' + esc(((E.pickupCard && E.pickupCard()) || {}).name || '—') + '</b></span>' +
        '</div>' +
      '</div>' +
      '<div class="admin-tabs" role="tablist" aria-label="관리자 편집 메뉴">' +
        tabs.map(function (t) {
          return '<button type="button" role="tab" class="admin-tab' + (adminTab === t[0] ? ' is-on' : '') + '" data-atab="' + t[0] + '"><span>' + t[1] + '</span> ' + t[2] + '</button>';
        }).join('') +
      '</div>' +
      '<div id="adminTabBody" class="admin-tab-body"></div>';
    var adminModalEl = document.querySelector('#modalRoot .modal');
    if (adminModalEl) adminModalEl.classList.add('is-admin');
    $$('[data-atab]', body).forEach(function (b) {
      b.addEventListener('click', function () {
        adminTab = b.dataset.atab;
        if (adminTab === 'codes') codesCache = null;
        refreshModal();
        var mb = $('#modalBody'); if (mb) mb.scrollTop = 0;
      });
    });
    var box = $('#adminTabBody', body);
    if (bugOpenCount === null) loadBugReports(false).catch(function () {});
    if (adminTab === 'codes') renderCodes(box);
    else if (adminTab === 'supporters') renderSupportersTab(box);
    else if (adminTab === 'special') renderSpecialTab(box);
    else if (adminTab === 'pickup') renderPickupTab(box);
    else if (adminTab === 'battlepass') renderBpAdminTab(box);
    else if (adminTab === 'add') renderAddCardTab(box);
    else if (adminTab === 'mail') {
      /* 목록은 탭을 처음 열 때 한 번만 자동 로드 — 실패 시 반복 요청·재렌더로 입력을 지우지 않도록 */
      if (!mailState.list && !mailState.loadAt) {
        loadMails(true).then(function () { if (mailState.list) refreshAdminKeepScroll(); }, function () {});
      }
      renderMailSend(box);
    }
    else if (adminTab === 'patchnotes') renderPatchNotesTab(box);
    else if (adminTab === 'bugs') renderBugReportsTab(box);
    else if (adminTab === 'flags') {
      if (window.NebulaNewContent && window.NebulaNewContent.renderAdminFlags) window.NebulaNewContent.renderAdminFlags(box, refreshModal);
      else box.innerHTML = '<p class="empty-note">신규 기능 공개 설정 모듈을 불러오지 못했어요.</p>';
    }
    else renderCardEdit(box);
  }

  /* ── 🔁 복각 픽업 + ⏳ 배너 종료 시간 (관리자 설정) ───────────────────── */
  /** 🕒 datetime-local 값 파싱 — Safari(iPad/iPhone)는 초가 없는 "YYYY-MM-DDTHH:mm" 을
   *  Date.parse 로 못 읽어 NaN → 0(상시)이 되던 문제가 있어 직접 파싱합니다. */
  function parseLocalDateTime(raw) {
    var str = String(raw == null ? '' : raw).trim();
    if (!str) return 0;
    var m = /^(\d{4})-(\d{1,2})-(\d{1,2})[T ](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?/.exec(str);
    if (m) {
      var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6] || 0));
      var t = d.getTime();
      if (isFinite(t)) return t;
    }
    var fallback = Date.parse(str);
    return isFinite(fallback) ? fallback : 0;
  }
  function toLocalInput(ts) {
    if (!ts) return '';
    var d = new Date(Number(ts));
    return d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()) + 'T' + two(d.getHours()) + ':' + two(d.getMinutes());
  }
  var AURA_MODE_LABEL = { off: '끔', basic: '기본', grand: '화려함' };
  var AURA_MODE_DESC = { off: '부유·오로라 없음', basic: '잔잔한 부유 + 오로라', grand: '광륜·광선·홀로그램까지' };
  function bannerAdminHtml(ss) {
    var rc = rerunOpen() ? E.rerunCard() : null;
    var rows = [
      ['pickup', ico('pickup') + ' 메인 픽업'],
      ['rerun', ico('rerun') + ' 복각 픽업'],
      ['standard', ico('galaxy') + ' 상시 뽑기']
    ].map(function (r) {
      return '<label class="end-row"><b>' + r[1] + '</b>' +
        '<input type="datetime-local" id="end-' + r[0] + '" value="' + toLocalInput(bannerEnds[r[0]]) + '">' +
        '<button class="mini-btn" type="button" data-endclear="' + r[0] + '">비우기</button></label>';
    }).join('');
    return '<h3 class="sub-h" style="margin-top:20px">' + ico('rerun') + ' 복각 캐릭터 (최대 3명) <span class="cnt-pill" id="rerunCount">' + rerunDraft.length + ' / 3명</span></h3>' +      '<div class="codes-note">' + ico('rerun') + ' <b>복각 배너</b>에 걸릴 <b>SSS+ 캐릭터</b>를 <b>최대 3명</b>까지 고르세요 (누르면 선택/해제). 유저는 복각 배너에서 이 중 <b>뽑고 싶은 캐릭터를 직접 선택</b>하고, 뽑기 규칙은 ' + ico('pickup') + '픽업과 같은 <b>50% 픽뚫 · 실패 시 다음 SSS+ 확천</b>입니다 (픽업 티켓 · 천장 공유). 하나도 고르지 않으면 복각 탭이 잠깁니다. <code>/gacha/config/rerunCardIds</code> <span class="ce-owner">' + ico('crown') + ' Singmingee 전용</span></div>' +
      '<div class="pickup-grid" id="rerunGrid"></div>' +
      '<div class="p-actions"><button class="solid-btn sm" id="btnRerunSave" type="button">' + ico('rerun') + ' 복각 저장</button><button class="ghost-btn sm" id="btnRerunClear" type="button">' + ico('rerun') + ' 복각 전체 해제</button></div>' +
      '<h3 class="sub-h" style="margin-top:22px">' + ico('galaxy') + ' 픽뚫(상시) 풀 — 메인 픽업 SSS+ 픽뚫 카드 <span class="cnt-pill" id="offPoolCount">' + offPoolDraft.length + ' / ' + ss.length + '</span></h3>' +
      '<div class="codes-note">' + ico('target') + ' 여기서 <b>체크한 카드만</b> 메인 픽업에서 <b>SSS+ 픽뚫</b>로 등장합니다. 체크를 모두 해제하면 픽뚫 없이 <b>현재 픽업 100%</b>가 됩니다. 현재 픽업 카드는 픽뚫에서 자동으로 빠집니다. <code>/gacha/config/offBannerPool</code> <span class="ce-owner">' + ico('crown') + ' Singmingee 전용</span></div>' +
      '<div class="pickup-grid" id="offPoolGrid"></div>' +
      '<div class="p-actions"><button class="solid-btn sm" id="btnOffPoolSave" type="button">' + ico('target') + ' 픽뚫 풀 저장</button><button class="ghost-btn sm" id="btnOffPoolReset" type="button">' + ico('refresh') + ' 카드 기본값으로</button></div>' +
      '<h3 class="sub-h" style="margin-top:22px">' + ico('hourglass') + ' 배너 종료 시간 <span class="cnt-pill">1초 카운트다운</span></h3>' +
      '<div class="codes-note">배너 제목 위에 <b>' + ico('hourglass') + ' OO일 OO시간 OO분 OO초 후 종료</b>가 1초마다 갱신됩니다. 비워 두면 <b>상시 진행 중</b>, 지나면 <b>' + ico('alarm') + ' 종료됨</b>. <code>/gacha/config/bannerEnds</code></div>' +
      '<div class="end-grid">' + rows + '</div>' +
      '<div class="p-actions"><button class="solid-btn sm" id="btnEndSave" type="button">' + ico('hourglass') + ' 종료 시간 저장</button><button class="ghost-btn sm" id="btnEndClear" type="button">초기화(전체)</button></div>' +
      '<h3 class="sub-h" style="margin-top:22px">' + ico('warp') + ' 신규 픽업 등장 애니메이션 (PV) <span class="cnt-pill" id="pvStatePill">' + (pickupPvEnabled ? 'ON' : 'OFF') + '</span></h3>' +
      '<div class="codes-note">' + ico('warp') + ' 타이틀 화면을 터치해 <b>홈에 들어온 직후</b>, 지금 메인 픽업 캐릭터를 <b>풀스크린 빌드업 → 공개</b> 로 보여 주는 쇼케이스입니다. 끝나면 <b>[지금 도약(워프)하러 가기]</b> 버튼이 떠 바로 그 픽업으로 이동해요. <b>유저당 픽업마다 1회</b>만 재생되고, 픽업이 바뀌면 새로 1회 재생됩니다. 끄면 아예 나오지 않아요. <code>/gacha/config/pickupPvEnabled</code> <span class="ce-owner">' + ico('crown') + ' Singmingee 전용</span></div>' +
      '<div class="p-actions"><button class="' + (pickupPvEnabled ? 'solid-btn' : 'ghost-btn') + ' sm" id="btnPvToggle" type="button">' + ico('warp') + ' PV ' + (pickupPvEnabled ? 'ON — 누르면 끄기' : 'OFF — 누르면 켜기') + '</button>' +
        '<button class="ghost-btn sm" id="btnPvPreview" type="button">' + ico('image') + ' 테스트 미리보기</button></div>' +
      '<h3 class="sub-h" style="margin-top:22px">' + ico('sparkle') + ' 피처드 카드 부유 · 오로라 <span class="cnt-pill" id="auraStatePill">' + AURA_MODE_LABEL[bannerAuraMode] + '</span></h3>' +
      '<div class="codes-note">' + ico('sparkle') + ' 도약 화면 오른쪽 픽업 카드 연출을 3단계로 고르세요 — <b>끔</b>은 완전히 정지, <b>기본</b>은 잔잔한 부유 + 오로라, <b>화려함</b>은 다중 무지개·금빛 광륜 · 광선 레이 · 홀로그램 스윕까지 들어간 진한 연출이에요. 도약 화면이 아닐 때는 자동으로 멈춥니다. <code>/gacha/config/bannerAuraMode</code> <span class="ce-owner">' + ico('crown') + ' Singmingee 전용</span></div>' +
      '<div class="aura-modes" id="auraModes">' +
        ['off', 'basic', 'grand'].map(function (m) {
          return '<button class="aura-mode' + (bannerAuraMode === m ? ' is-on' : '') + '" type="button" data-aura="' + m + '">' +
            ico(m === 'off' ? 'ban' : (m === 'basic' ? 'sparkle' : 'brightstar')) + ' ' + AURA_MODE_LABEL[m] +
            '<i>' + AURA_MODE_DESC[m] + '</i></button>';
        }).join('') +
      '</div>' +
      scheduleAdminHtml(ss) +
      '<p class="social-msg" id="bannerMsg"></p>';
  }

  /* ── ⏰ 다음 픽업 자동 전환 예약 (관리자) ── */
  var rerunDraft = [];
  var offPoolDraft = [];          // 🎯 픽뚫 풀 편집용 임시 목록
  function scheduleAdminHtml(ss) {
    var sc = pickupSchedule || null;
    var cur = (E.pickupCard && E.pickupCard()) || null;
    var opts = '<option value="">— 선택 안 함 —</option>' + ss.map(function (c) {
      return '<option value="' + esc(c.id) + '"' + (sc && sc.pickupId === c.id ? ' selected' : '') + '>' + esc(c.name) + ' (' + esc(c.grade) + ')</option>';
    }).join('');
    var rOpts = '<option value="">— 선택 안 함 —</option>' + ss.map(function (c) {
      return '<option value="' + esc(c.id) + '"' + (sc && sc.rerunId === c.id ? ' selected' : '') + '>' + esc(c.name) + ' (' + esc(c.grade) + ')</option>';
    }).join('');
    var nowEnd = Number(bannerEnds.pickup) || 0;
    var status = sc && Number(sc.at)
      ? (ico('hourglass') + ' <b>' + new Date(Number(sc.at)).toLocaleString('ko-KR') + '</b> 에 ' + ico('pickup') + ' <b>' + esc(((E.BY_ID[sc.pickupId] || {}).name) || (sc.pickupId || '현재 픽업 유지')) + '</b> (으)로 전환' +
         (Number(sc.pickupEndsAt) ? ' · 새 종료 ' + esc(new Date(Number(sc.pickupEndsAt)).toLocaleString('ko-KR')) : ' · 새 종료 없음(상시)') +
         (sc.rerunId ? ' · 복각 → ' + esc(((E.BY_ID[sc.rerunId] || {}).name) || sc.rerunId) : ''))
      : '예약 없음 — 종료 시각이 지나면 현재 픽업이 그대로 유지됩니다.';
    return '<h3 class="sub-h" style="margin-top:22px">' + ico('alarm') + ' 다음 픽업 자동 전환 예약 <span class="cnt-pill">' + (sc && Number(sc.at) ? '예약됨' : '없음') + '</span></h3>' +
      '<div class="codes-note">' + ico('pickup') + ' <b>현재 픽업 종료 시각</b>(아래 ' + ico('hourglass') + ' 종료 시간의 메인 픽업)이 지나면, 여기 예약한 <b>다음 픽업 캐릭터 · 다음 종료 일시</b>가 자동으로 현재 픽업으로 승격되고 Firebase <code>/gacha/config/banner</code>에 반영되어 <b>모든 유저 화면에 즉시</b> 새 픽업이 표시됩니다. 전환은 <b>종료 시각 기준 1회만</b> 실행됩니다. 예약 설정 <span class="ce-owner">' + ico('crown') + ' Singmingee 전용</span></div>' +
      '<p class="sch-now">현재 예약 · ' + status + '</p>' +
      '<div class="sch-grid">' +
        '<label class="ce-f">다음 픽업 캐릭터<select id="schPick">' + opts + '</select></label>' +
        '<label class="ce-f">다음 픽업 종료 일시<input type="datetime-local" id="schEnd" value="' + (sc && Number(sc.pickupEndsAt) ? toLocalInput(Number(sc.pickupEndsAt)) : '') + '"></label>' +
        '<label class="ce-f">다음 복각 캐릭터 (선택)<select id="schRerun">' + rOpts + '</select></label>' +
      '</div>' +
      (nowEnd > Date.now()
        ? '<p class="sch-note">전환 기준 시각 · <b>' + esc(new Date(nowEnd).toLocaleString('ko-KR')) + '</b> (현재 ' + ico('pickup') + ' 픽업 종료)</p>'
        : '<p class="sch-note is-warn">' + ico('warn') + ' 현재 ' + ico('pickup') + ' 메인 픽업 종료 시간이 비어 있어 예약할 수 없어요 — 먼저 위 ' + ico('hourglass') + ' 종료 시간에서 <b>' + ico('pickup') + ' 메인 픽업</b>을 설정하고 저장해 주세요.</p>') +
      '<div class="p-actions"><button class="solid-btn sm" id="schSave" type="button"' + (nowEnd > Date.now() ? '' : ' disabled') + '>' + ico('alarm') + ' 자동 전환 예약 저장</button>' +
        '<button class="ghost-btn sm" id="schClear" type="button"' + (sc && Number(sc.at) ? '' : ' disabled') + '>예약 취소</button></div>';
  }

  function offPoolCandidates() {
    return (((E.BY_GRADE && E.BY_GRADE['SSS+']) ? E.BY_GRADE['SSS+'] : []).filter(function (c) { return c && !c.deleted; }));
  }
  /** 지금 실제로 픽뚫 풀에 들어 있는 카드 id */
  function offPoolEffective() {
    var out = [];
    offPoolCandidates().forEach(function (c) { if (E.offBannerFor && E.offBannerFor(c)) out.push(c.id); });
    return out;
  }

  function bindBannerAdmin(box) {
    var ss = (E.BY_GRADE && E.BY_GRADE['SSS+']) ? E.BY_GRADE['SSS+'] : [];
    var grid = $('#rerunGrid', box);
    function paintRerunGrid() {
      if (!grid) return;
      grid.innerHTML = '';
      ss.forEach(function (c) {
        var on = rerunDraft.indexOf(c.id) >= 0;
        var item = document.createElement('div');
        item.className = 'pickup-item' + (on ? ' is-on' : '');
        item.appendChild(buildCard(c, {}));
        if (c.inGacha === false) {
          var offTag = document.createElement('p');
          offTag.className = 'pickup-tags';
          offTag.innerHTML = '<i class="ptag off">뽑기 OFF · 복각으로는 등장</i>';
          item.appendChild(offTag);
        }
        var b = document.createElement('button');
        b.type = 'button';
        b.className = (on ? 'ghost-btn sm' : 'solid-btn sm') + ' pickup-btn';
        niText(b, on ? '✓ 복각 선택 (' + (rerunDraft.indexOf(c.id) + 1) + ')' : '🔁 복각으로 선택');
        b.addEventListener('click', function () {
          var i = rerunDraft.indexOf(c.id);
          if (i >= 0) rerunDraft.splice(i, 1);
          else if (rerunDraft.length >= 3) { var m = $('#bannerMsg', box); if (m) m.textContent = '복각 캐릭터는 최대 3명까지 선택할 수 있어요.'; return; }
          else rerunDraft.push(c.id);
          var cnt = $('#rerunCount', box); if (cnt) cnt.textContent = rerunDraft.length + ' / 3명';
          paintRerunGrid();
        });
        item.appendChild(b);
        grid.appendChild(item);
      });
    }
    paintRerunGrid();
    /* 🎯 픽뚫(상시) 풀 — SSS+ 카드 체크 UI */
    var obGrid = $('#offPoolGrid', box);
    function paintOffPool() {
      if (!obGrid) return;
      obGrid.innerHTML = '';
      var curPick = (E.pickupCard && E.pickupCard()) || null;
      offPoolCandidates().forEach(function (c) {
        var on = offPoolDraft.indexOf(c.id) >= 0;
        var item = document.createElement('div');
        item.className = 'pickup-item' + (on ? ' is-on' : '');
        item.appendChild(buildCard(c, {}));
        var tags = document.createElement('p');
        tags.className = 'pickup-tags';
        tags.innerHTML = (curPick && curPick.id === c.id ? '<i class="ptag pick">현재 픽업 · 자동 제외</i>' : '') +
          (c.inGacha === false ? '<i class="ptag off">뽑기 OFF</i>' : '');
        if (tags.innerHTML) item.appendChild(tags);
        var b = document.createElement('button');
        b.type = 'button';
        b.className = (on ? 'ghost-btn sm' : 'solid-btn sm') + ' pickup-btn';
        niText(b, on ? '✓ 픽뚫 ON' : '픽뚫 OFF');
        b.addEventListener('click', function () {
          var i = offPoolDraft.indexOf(c.id);
          if (i >= 0) offPoolDraft.splice(i, 1); else offPoolDraft.push(c.id);
          var cnt = $('#offPoolCount', box);
          if (cnt) cnt.textContent = offPoolDraft.length + ' / ' + offPoolCandidates().length;
          paintOffPool();
        });
        item.appendChild(b);
        obGrid.appendChild(item);
      });
    }
    paintOffPool();
    /* 🎬 신규 픽업 PV ON/OFF + 테스트 미리보기 */
    var pvToggle = $('#btnPvToggle', box);
    if (pvToggle) pvToggle.addEventListener('click', function () {
      var msg = $('#bannerMsg', box);
      var next = !pickupPvEnabled;
      pvToggle.disabled = true;
      FB.put('/config/pickupPvEnabled', next).then(function () {
        pickupPvEnabled = next;
        saveConfigCache();
        toast(next ? '🎬 신규 픽업 PV 를 켰어요 — 다음 접속(홈 진입) 때부터 보여 줍니다.' : '🎬 신규 픽업 PV 를 껐어요.', 'gold');
        refreshAdminKeepScroll();
      }, function () { pvToggle.disabled = false; if (msg) msg.textContent = 'PV 설정을 저장하지 못했어요. 서버 연결을 확인해 주세요.'; });
    });
    var pvPreview = $('#btnPvPreview', box);
    if (pvPreview) pvPreview.addEventListener('click', function () {
      if (window.Sound && window.Sound.ui) window.Sound.ui('open');
      var started = showPickupPv({ preview: true });
      if (!started) {
        var m = $('#bannerMsg', box);
        if (m) m.textContent = '지금은 미리보기를 열 수 없어요 — 메인 픽업이 지정되어 있는지 확인해 주세요.';
      }
    });
    /* ✨ 피처드 카드 부유 · 오로라 — 끔 / 기본 / 화려함 */
    $$('[data-aura]', box).forEach(function (b) {
      b.addEventListener('click', function () {
        var mode = b.getAttribute('data-aura');
        if (mode === bannerAuraMode) return;
        var msg = $('#bannerMsg', box);
        FB.put('/config/bannerAuraMode', mode)
          .then(function () { return FB.put('/config/bannerAuraEnabled', mode !== 'off'); })
          .then(function () {
            bannerAuraMode = mode;
            saveConfigCache();
            renderBanner();
            toast(mode === 'off' ? '✨ 도약 카드 연출을 껐어요 (정지).'
              : (mode === 'grand' ? '🌟 도약 카드 연출을 화려함으로 — 광륜 · 광선 · 홀로그램까지!' : '✨ 도약 카드 연출을 기본으로 되돌렸어요.'), 'gold');
            refreshAdminKeepScroll();
          }, function () { if (msg) msg.textContent = '설정을 저장하지 못했어요. 서버 연결을 확인해 주세요.'; });
      });
    });
    var obSave = $('#btnOffPoolSave', box);
    if (obSave) obSave.addEventListener('click', function () {
      var msg = $('#bannerMsg', box);
      var arr = offPoolDraft.slice(0, 100);
      obSave.disabled = true;
      FB.put('/config/offBannerPool', { ids: arr, at: Date.now() }).then(function () {
        offBannerIds = arr;
        if (E.setOffBannerIds) E.setOffBannerIds(arr);
        saveConfigCache();
        refreshPool();
        toast(arr.length ? ('🎯 픽뚫 카드 ' + arr.length + '장을 저장했어요.') : '🎯 픽뚫 없음으로 저장했어요 (현재 픽업 100%).', 'gold');
        refreshAdminKeepScroll();
      }, function () { obSave.disabled = false; if (msg) msg.textContent = '픽뚫 풀을 저장하지 못했어요. 서버 연결을 확인해 주세요.'; });
    });
    var obReset = $('#btnOffPoolReset', box);
    if (obReset) obReset.addEventListener('click', function () {
      var msg = $('#bannerMsg', box);
      obReset.disabled = true;
      FB.del('/config/offBannerPool').then(function () {
        offBannerIds = null;
        if (E.setOffBannerIds) E.setOffBannerIds(null);
        saveConfigCache();
        refreshPool();
        toast('🎯 픽뚫 풀을 카드 기본값으로 되돌렸어요.', 'gold');
        refreshAdminKeepScroll();
      }, function () { obReset.disabled = false; if (msg) msg.textContent = '초기화하지 못했어요.'; });
    });
    var rsave = $('#btnRerunSave', box);
    if (rsave) rsave.addEventListener('click', function () {
      var msg = $('#bannerMsg', box);
      var arr = rerunDraft.slice(0, 3);
      var jobs = [FB.put('/config/rerunCardIds', arr)];
      if (arr.length) jobs.push(FB.put('/config/rerunCardId', arr[0]));
      else jobs.push(FB.del('/config/rerunCardId'));
      Promise.all(jobs).then(function () {
        rerunIds = arr.slice();
        rerunTarget = (state.rerunPick && arr.indexOf(state.rerunPick) >= 0) ? state.rerunPick : (arr[0] || null);
        if (E.setRerunList) E.setRerunList(rerunIds, rerunTarget);
        renderBanner(); renderStatus();
        toast(arr.length ? ('🔁 복각 캐릭터 ' + arr.length + '명을 저장했어요.') : '🔁 복각을 전체 해제했어요.', 'gold');
        refreshAdminKeepScroll();
      }, function () { if (msg) msg.textContent = '저장하지 못했어요. 서버 연결을 확인해 주세요.'; });
    });
    var clearBtn = $('#btnRerunClear', box);
    if (clearBtn) clearBtn.addEventListener('click', function () {
      var msg = $('#bannerMsg', box);
      Promise.all([FB.del('/config/rerunCardIds'), FB.del('/config/rerunCardId')]).then(function () {
        rerunIds = []; rerunTarget = null; rerunDraft = [];
        if (E.setRerunList) E.setRerunList([], null);
        renderBanner(); renderStatus();
        toast('🔁 복각 픽업을 전체 해제했어요.', 'gold');
        refreshAdminKeepScroll();
      }, function () { if (msg) msg.textContent = '서버에 연결할 수 없어요.'; });
    });
    /* ⏰ 자동 전환 예약 */
    var schSave = $('#schSave', box);
    if (schSave) schSave.addEventListener('click', function () {
      var msg = $('#bannerMsg', box);
      var at = Number(bannerEnds.pickup) || 0;
      if (!at || at <= Date.now()) { if (msg) niText(msg, '먼저 ⭐ 메인 픽업 종료 시간을 미래로 설정해 주세요.'); return; }
      var pickId = ($('#schPick', box) || {}).value || '';
      var endRaw = ($('#schEnd', box) || {}).value || '';
      var endTs = endRaw ? parseLocalDateTime(endRaw) : 0;
      if (!isFinite(endTs) || endTs < 0) endTs = 0;
      var rerunNext = ($('#schRerun', box) || {}).value || '';
      var payload = { at: at, pickupId: pickId, pickupEndsAt: endTs, rerunId: rerunNext, setAt: Date.now() };
      schSave.disabled = true;
      FB.put('/config/pickupSchedule', payload).then(function () {
        pickupSchedule = payload;
        toast('⏰ 자동 전환 예약을 저장했어요 — ' + new Date(at).toLocaleString('ko-KR') + ' 에 적용됩니다.', 'gold');
        refreshAdminKeepScroll();
      }, function () { schSave.disabled = false; if (msg) msg.textContent = '예약을 저장하지 못했어요. 서버 연결을 확인해 주세요.'; });
    });
    var schClear = $('#schClear', box);
    if (schClear) schClear.addEventListener('click', function () {
      var msg = $('#bannerMsg', box);
      FB.del('/config/pickupSchedule').then(function () {
        pickupSchedule = null;
        toast('⏰ 자동 전환 예약을 취소했어요.', 'gold');
        refreshAdminKeepScroll();
      }, function () { if (msg) msg.textContent = '예약을 취소하지 못했어요.'; });
    });
    $$('[data-endclear]', box).forEach(function (b) {
      b.addEventListener('click', function () {
        var k = b.dataset.endclear;
        var inp = $('#end-' + k, box);
        if (inp) inp.value = '';
        bannerEnds[k] = 0;
        renderBannerTimer();
        var m = $('#bannerMsg', box);
        if (m) m.textContent = '[' + k + '] 종료 시간을 비웠어요 · 저장을 눌러 적용하세요.';
      });
    });
    var saveBtn = $('#btnEndSave', box);
    if (saveBtn) saveBtn.addEventListener('click', function () {
      var msg = $('#bannerMsg', box);
      var val = {};
      ['pickup', 'rerun', 'standard'].forEach(function (k) {
        var inp = $('#end-' + k, box);
        var v = inp && inp.value ? parseLocalDateTime(inp.value) : 0;
        val[k] = isFinite(v) && v > 0 ? v : 0;
      });
      /* 🩹 PATCH — 픽업·복각·상시만 바꾸고 파트너 · 스페셜 종료 시간은 그대로 둡니다.
       *    (예전 PUT 은 다른 배너 값을 통째로 지워서 '저장이 안 되는' 것처럼 보였습니다) */
      var patch = {};
      ['pickup', 'rerun', 'standard'].forEach(function (k) { patch[k] = val[k] || null; });
      FB.patch('/config/bannerEnds', patch).then(function () {
        ['pickup', 'rerun', 'standard'].forEach(function (k) { bannerEnds[k] = val[k] || 0; });
        renderBannerTimer();
        if (msg) niText(msg, '⏳ 배너 종료 시간을 저장했어요. 모든 사용자 화면에 바로 반영됩니다.');
        toast('⏳ 배너 종료 시간 저장 완료', 'gold');
        refreshAdminKeepScroll();
      }, function (err) {
        if (msg) msg.textContent = '저장하지 못했어요 — ' + ((err && err.message) || '서버 연결을 확인해 주세요.');
      });
    });
    var clearAll = $('#btnEndClear', box);
    if (clearAll) clearAll.addEventListener('click', function () {
      var msg = $('#bannerMsg', box);
      FB.del('/config/bannerEnds').then(function () {
        applyBannerEnds(null);
        ['pickup', 'rerun', 'standard'].forEach(function (k) { var i = $('#end-' + k, box); if (i) i.value = ''; });
        if (msg) msg.textContent = '전체 종료 시간을 초기화했어요 (상시 진행 중).';
        toast('⏳ 배너 종료 시간 초기화', 'gold');
      }, function () { if (msg) msg.textContent = '초기화하지 못했어요.'; });
    });
  }

  /* ── 탭 2: 현재 픽업 캐릭터 ── */
  function renderPickupTab(box) {
    var cur = E.pickupCard ? E.pickupCard() : null;
    var ss = (E.BY_GRADE && E.BY_GRADE['SSS+']) ? E.BY_GRADE['SSS+'] : [];
    /* 🙈 비공개 카드(교정의 마법소녀)도 관리자 그리드에는 보여야 설정할 수 있어요 */
    var ssAll = (E.POOL || []).filter(function (c) { return c && !c.deleted && c.grade === 'SSS+'; });
    if (ssAll.length) ss = ssAll;
    var curList = (E.pickupList ? E.pickupList() : (cur ? [cur] : [])).slice(0, 2);
    rerunDraft = (rerunIds || []).slice(0, 3);
    offPoolDraft = offBannerIds ? offBannerIds.slice() : offPoolEffective();
    box.innerHTML =
      '<div class="codes-note">메인 배너에 걸리는 <b>현재 픽업 캐릭터</b>를 고르세요. <b>최대 2명</b>까지 고를 수 있고, 2명을 고르면 <b>더블 픽업</b>이 돼요 — 유저는 배너에서 <b>뽑고 싶은 캐릭터를 직접 선택</b>한 뒤 1회/10회 뽑기를 진행합니다. 선택한 카드는 <b>SSS+ 50:50 픽업</b>과 <b>74뽑 UP · 90뽑 확정</b>의 대상이며(두 픽업이 <b>천장 공유</b> · 픽뚫 시 <b>선택한 캐릭터 100% 확정</b>), Firebase <code>/gacha/config/pickupCardIds</code>에 저장되어 <b>모든 사용자 · 모든 기기</b>의 배너와 픽업 대상이 즉시 바뀌어요. <span class="ce-owner">' + ico('crown') + ' Singmingee 전용</span></div>' +
      '<div class="pickup-current">' +
        '<div class="pickup-now" id="pickupNowCard"></div>' +
        '<div class="pickup-now-info">' +
          '<p class="p-eyebrow">CURRENT PICK-UP · 현재 픽업 <span class="cnt-pill" id="pickupCnt">' + curList.length + ' / 2명</span></p>' +
          '<h3 class="p-nick">' + (curList.length ? curList.map(function (c) { return esc(c.name) + ' <i>' + esc(c.grade) + '</i>'; }).join(' <span class="pickup-plus">+</span> ') : '픽업 없음') + '</h3>' +
          '<p class="p-rep-name">' + (curList.length ? curList.map(function (c) { return esc(c.title || ''); }).join(' · ') : '') + '</p>' +
          '<p class="pickup-hint">SSS+ 등급 카드만 픽업으로 설정할 수 있어요. 2명을 고르면 <b>더블 픽업</b>이 되고, 한 명만 고르면 기존과 같은 단일 픽업이에요. (한 번 더 누르면 선택 해제)</p>' +
          '<div class="p-actions"><button class="ghost-btn sm" id="btnPickupDefault" type="button">기본값(SSS+ 픽업 카드)으로 되돌리기</button></div>' +
        '</div>' +
      '</div>' +
      '<h3 class="sub-h">SSS+ 카드 중에서 선택 <span class="cnt-pill">' + ss.length + '장</span> <span class="cnt-pill" id="pickupSelCnt">' + curList.length + ' / 2명</span></h3>' +
      '<div class="pickup-grid" id="pickupGrid"></div>' +
      '<p class="social-msg" id="pickupMsg"></p>' +
      bannerAdminHtml(ss);
    curList.forEach(function (c) { $('#pickupNowCard', box).appendChild(buildCard(c, {})); });
    var pnBox = $('#pickupNowCard', box);
    if (pnBox) pnBox.classList.toggle('is-double', curList.length > 1);
    var grid = $('#pickupGrid', box);
    ss.forEach(function (c) {
      var idx = -1;
      curList.forEach(function (x, i) { if (x.id === c.id) idx = i; });
      var on = idx >= 0;
      var item = document.createElement('div');
      item.className = 'pickup-item' + (on ? ' is-on' : '');
      item.appendChild(buildCard(c, {}));
      var tags = document.createElement('p');
      tags.className = 'pickup-tags';
      tags.innerHTML = (c.hidden ? '<i class="ptag off">비공개</i>' : '') +
        (on ? '<i class="ptag pick">픽업 ' + (idx + 1) + '</i>' : '');
      if (tags.innerHTML) item.appendChild(tags);
      var b = document.createElement('button');
      b.type = 'button';
      b.className = (on ? 'ghost-btn sm' : 'solid-btn sm') + ' pickup-btn';
      niText(b, on ? '✓ 메인 픽업 ' + (idx + 1) + ' — 누르면 해제'
        : (curList.length >= 2 ? '＋ 2명까지 선택됨 (먼저 해제)' : '⭐ 메인 픽업으로 선택'));
      b.disabled = !on && curList.length >= 2;
      b.addEventListener('click', function () {
        var next = curList.map(function (x) { return x.id; });
        var at = next.indexOf(c.id);
        if (at >= 0) next.splice(at, 1);
        else if (next.length >= 2) { var m = $('#pickupMsg', box); if (m) m.textContent = '메인 픽업은 최대 2명까지 선택할 수 있어요. (더블 픽업)'; return; }
        else next.push(c.id);
        var msgEl = $('#pickupMsg', box);
        if (msgEl) msgEl.textContent = '';
        savePickupConfig(next).then(function (arr) {
          toast(arr.length > 1
            ? ('⭐⭐ 더블 픽업 저장 — ' + arr.map(function (id) { return (E.BY_ID[id] || {}).name || id; }).join(' + '))
            : (arr.length ? ('⭐ 현재 픽업 — ' + ((E.BY_ID[arr[0]] || {}).name || arr[0])) : '⭐ 픽업을 비웠어요 (기본값 사용)'), 'gold');
          refreshAdminKeepScroll();
        }, function () {
          if (msgEl) msgEl.textContent = '저장하지 못했어요. 서버 연결을 확인해 주세요.';
        });
      });
      item.appendChild(b);
      grid.appendChild(item);
    });
    bindBannerAdmin(box);
    $('#btnPickupDefault', box).addEventListener('click', function () {
      var def = defaultPickupId();
      var msgEl = $('#pickupMsg', box);
      pickupIds = [];
      savePickupConfig([]).then(function () {
        pickupId = null;
        refreshPool();
        var defCard = E.BY_ID[def];
        toast('⭐ 픽업을 기본값' + (defCard ? ' "' + defCard.name + '"' : '') + '(으)로 되돌렸어요.', 'gold');
        if (currentModal && currentModal.id === 'admin') refreshModal();
      }, function () { msgEl.textContent = '서버에 연결할 수 없어요. 잠시 후 다시 시도해 주세요.'; });
    });
  }

  function changePickup(id, msgEl) {
    var card = E.BY_ID[id];
    if (!card) return;
    if (card.grade !== 'SSS+') {
      if (msgEl) niText(msgEl, '픽업은 SSS+ 등급 카드만 설정할 수 있어요. 먼저 [👑 카드 편집]에서 등급을 SSS+로 바꿔 주세요.');
      return;
    }
    if (msgEl) msgEl.textContent = '';
    savePickupConfig([id]).then(function () {
      toast('⭐ 현재 픽업을 "' + card.name + '"(으)로 변경했어요. 모든 사용자에게 적용됩니다.', 'gold');
      refreshAdminKeepScroll();
    }, function () {
      if (msgEl) msgEl.textContent = '변경하지 못했어요. 서버 연결을 확인해 주세요.';
    });
  }

  /** ⭐⭐ 메인 픽업 1~2명 저장 — pickupCardIds(배열) + pickupCardId(호환 · 첫 번째) 동시 기록
   *  · 옛 단일 경로(/config/pickupCardId)를 쓰는 화면(자동 전환 예약 · 새 카드 픽업 체크)도 함께 정리합니다 */
  function savePickupConfig(ids) {
    var arr = (Array.isArray(ids) ? ids : [ids]).filter(function (id) {
      return typeof id === 'string' && CARD_DEFAULTS[id] && CARD_DEFAULTS[id].grade === 'SSS+';
    });
    arr = arr.filter(function (id, i) { return arr.indexOf(id) === i; }).slice(0, 2);
    var stamp = Date.now();
    var jobs;
    if (arr.length) {
      jobs = [FB.put('/config/pickupCardIds', arr), FB.put('/config/pickupCardId', arr[0])];
    } else {
      jobs = [FB.del('/config/pickupCardIds'), FB.del('/config/pickupCardId')];
    }
    jobs.push(FB.put('/config/pickupUpdatedAt', stamp));
    return Promise.all(jobs).then(function () {
      pickupIds = arr.slice();
      pickupId = arr[0] || null;
      pickupUpdatedAt = stamp;
      if (state && arr.indexOf(state.pickupPick) < 0) state.pickupPick = arr[0] || null;
      refreshPool();
      saveConfigCache();
      updatePickupUpBadge();
      if (curScreen === 'home') { try { renderHome(); } catch (e) {} }
      return arr;
    });
  }

  /** ⭐⭐ 유저: 더블 픽업 대상 선택 (state.pickupPick 저장 + 엔진 반영) */
  function pickMainPickup(id) {
    var list = E.pickupList ? E.pickupList() : [];
    if (!list.some(function (c) { return c.id === id; })) return null;
    state.pickupPick = id;
    if (E.setPickupTarget) E.setPickupTarget(id);
    saveState();
    return id;
  }

  /* ── 탭 3: ➕ 새 카드 추가 (/gacha/customCards) ── */
  function renderAddCardTab(box) {
    box.innerHTML =
      '<div class="codes-note">새 카드를 추가하면 Firebase <code>/gacha/customCards</code>에 저장되어 <b>모든 사용자의 뽑기 풀 · 도감 · 배너 · 자랑 피드</b>에 즉시 반영돼요. <b>사진</b>(자동 리사이즈·압축) 또는 <b>동영상</b>(mp4/webm, <b>3MB 이하 짧은 클립</b>은 DataURL 저장 / 큰 영상은 URL 입력)을 넣을 수 있어요. GIF도 지원해요. <span class="ce-owner">' + ico('crown') + ' Singmingee 전용</span></div>' +
      '<form class="ac-form" id="acForm" novalidate>' +
        '<div class="ac-grid">' +
          '<label class="ce-f">카드 이름 *<input id="acName" maxlength="24" placeholder="예: 신작 마법사" autocomplete="off" /></label>' +
          '<label class="ce-f">등급 *<select id="acGrade">' + ORDER.slice().reverse().map(function (g) { return '<option value="' + g + '">' + g + '</option>'; }).join('') + '</select></label>' +
        '</div>' +
        '<label class="ce-f">부제 · 설명<input id="acTitle" maxlength="48" placeholder="예: 오늘도 지각 직전" autocomplete="off" /></label>' +
        '<label class="ce-f">속성 (7속성)<select id="acElem" title="카드 속성 — 적 약점과 같으면 강인성이 깎입니다">' +
          '<option value="" selected>자동 (7속성 균등 배정)</option>' +
          ELEM_KEYS.map(function (k) { return '<option value="' + k + '">' + ELEM_LABEL[k] + '</option>'; }).join('') +
        '</select></label>' +
        '<label class="ce-f ce-f-feat ac-pick"><input type="checkbox" id="acPickup" /> ' + ico('pickup') + ' 픽업 여부 (SSS+ 등급 카드만 — 체크하면 현재 픽업으로 설정)</label>' +
        '<div class="ac-stats">' +
          '<div class="ac-stats-head">' + ico('chart') + ' 카드 스탯 직접 관리 <span>비워 두면 등급 기본값 자동 적용</span></div>' +
          statsInputsHtml('ac') +
          '<div id="acCmp">' + statsCompareHtml(null) + '</div>' +
        '</div>' +
        '<div class="ac-media">' +
          '<div class="ac-media-head">미디어 넣기 (사진 / 동영상 / GIF)</div>' +
          '<div class="ac-row">' +
            '<button class="solid-btn sm" id="acFileBtn" type="button">' + ico('folder') + ' 파일 선택</button>' +
            '<input type="file" id="acFile" accept="image/*,video/mp4,video/webm" hidden />' +
            '<span class="ac-hint">사진은 자동 압축 · 동영상 mp4/webm은 3MB 이하만</span>' +
          '</div>' +
          '<div class="ac-or">— 또는 —</div>' +
          '<div class="ac-row">' +
            '<input id="acUrl" class="ac-url" placeholder="https://.../clip.mp4 또는 이미지 주소" autocomplete="off" />' +
            '<select id="acUrlKind" title="URL 미디어 종류"><option value="auto">자동 판별</option><option value="image">이미지</option><option value="video">동영상(mp4/webm)</option></select>' +
          '</div>' +
          '<div class="ac-preview" id="acPreview"><span>아직 선택한 미디어가 없어요</span></div>' +
        '</div>' +
        '<p class="social-msg" id="acMsg"></p>' +
        '<div class="p-actions">' +
          '<button class="solid-btn" id="acSubmit" type="submit" disabled>' + ico('plus') + ' 카드 추가하기</button>' +
          '<button class="ghost-btn" id="acClear" type="button">선택 초기화</button>' +
        '</div>' +
      '</form>';

    var picked = null;   // { kind: 'image'|'video', dataUrl, fit, label }
    var msg = $('#acMsg', box);
    var preview = $('#acPreview', box);
    var submitBtn = $('#acSubmit', box);
    var fileInput = $('#acFile', box);

    function updateReady() {
      var url = $('#acUrl', box).value.trim();
      submitBtn.disabled = !(picked || url);
    }
    function setPreview(kind, src, label) {
      preview.innerHTML = '';
      var el;
      if (kind === 'video') {
        el = document.createElement('video');
        el.autoplay = true; el.loop = true; el.muted = true; el.playsInline = true;
        el.setAttribute('muted', ''); el.setAttribute('playsinline', '');
        el.src = src;
      } else {
        el = document.createElement('img');
        el.alt = '미리보기';
        el.src = src;
      }
      preview.appendChild(el);
      var cap = document.createElement('span');
      cap.textContent = label;
      preview.appendChild(cap);
      preview.classList.add('has-media');
    }

    /* 📊 스탯 입력 → 현재 픽업과 실시간 비교 */
    var acStatsBox = $('[data-stats="ac"]', box);
    function refreshAcCmp() {
      var host = $('#acCmp', box);
      if (host) host.innerHTML = statsCompareHtml(readStatsInputs(acStatsBox));
    }
    if (acStatsBox) {
      acStatsBox.addEventListener('input', refreshAcCmp);
      acStatsBox.addEventListener('change', refreshAcCmp);
    }

    $('#acFileBtn', box).addEventListener('click', function () { fileInput.click(); });
    $('#acUrl', box).addEventListener('input', function () { if ($('#acUrl', box).value.trim()) { picked = null; preview.innerHTML = '<span>URL로 추가할게요 (아래 [카드 추가하기])</span>'; preview.classList.remove('has-media'); } updateReady(); });
    fileInput.addEventListener('change', function () {
      var file = fileInput.files && fileInput.files[0];
      if (!file) return;
      msg.textContent = '';
      picked = null; updateReady();
      var type = (file.type || '').toLowerCase();
      var fname = (file.name || '').toLowerCase();
      var isVideo = /^video\/(mp4|webm)$/.test(type) || /\.(mp4|webm)$/.test(fname);
      var isGif = type === 'image/gif' || /\.gif$/.test(fname);
      if (isVideo) {
        if (file.size > VIDEO_MAX_BYTES) {
          msg.textContent = '동영상이 너무 커요 (' + (file.size / 1024 / 1024).toFixed(1) + 'MB). 3MB 이하의 짧은 클립만 직접 올릴 수 있어요 — 더 큰 영상은 [동영상 URL]로 입력해 주세요.';
          fileInput.value = '';
          return;
        }
        var vr = new FileReader();
        vr.onload = function () {
          picked = { kind: 'video', dataUrl: String(vr.result), fit: 'contain', label: '동영상 · ' + file.name + ' · ' + Math.round(file.size / 1024) + 'KB' };
          setPreview('video', picked.dataUrl, picked.label);
          updateReady();
        };
        vr.onerror = function () { msg.textContent = '동영상 파일을 읽지 못했어요.'; };
        vr.readAsDataURL(file);
        fileInput.value = '';
        return;
      }
      if (/^image\//.test(type) || /\.(gif|png|jpe?g|webp|bmp|avif)$/.test(fname)) {
        if (isGif) {
          if (file.size > VIDEO_MAX_BYTES) {
            msg.textContent = 'GIF가 너무 커요 (' + (file.size / 1024 / 1024).toFixed(1) + 'MB). 3MB 이하만 올릴 수 있어요 — 더 큰 파일은 [이미지 주소(URL)]로 입력해 주세요.';
            fileInput.value = '';
            return;
          }
          var gr = new FileReader();
          gr.onload = function () {
            picked = { kind: 'image', dataUrl: String(gr.result), fit: null, label: 'GIF · ' + file.name + ' · ' + Math.round(file.size / 1024) + 'KB' };
            setPreview('image', picked.dataUrl, picked.label);
            updateReady();
          };
          gr.onerror = function () { msg.textContent = 'GIF 파일을 읽지 못했어요.'; };
          gr.readAsDataURL(file);
          fileInput.value = '';
          return;
        }
        readImage(file, function (dataUrl, info) {
          var ratio = info && info.h ? info.w / info.h : 1;
          picked = { kind: 'image', dataUrl: dataUrl, fit: (ratio < 0.68 || ratio > 0.86) ? 'contain' : null, label: '사진(자동 압축) · ' + file.name + ' · ' + Math.round(file.size / 1024) + 'KB → ' + (info ? info.w + '×' + info.h : '') };
          setPreview('image', dataUrl, picked.label);
          updateReady();
        });
        fileInput.value = '';
        return;
      }
      msg.textContent = '지원하지 않는 파일 형식이에요. 사진(image/*)·GIF 또는 동영상(mp4/webm)만 올릴 수 있어요.';
      fileInput.value = '';
    });

    $('#acClear', box).addEventListener('click', function () {
      picked = null; fileInput.value = ''; $('#acUrl', box).value = '';
      preview.innerHTML = '<span>아직 선택한 미디어가 없어요</span>'; preview.classList.remove('has-media');
      msg.textContent = ''; updateReady();
    });

    $('#acForm', box).addEventListener('submit', function (ev) {
      ev.preventDefault();
      msg.textContent = '';
      var name = $('#acName', box).value.trim().slice(0, 24);
      var grade = $('#acGrade', box).value;
      var title = $('#acTitle', box).value.trim().slice(0, 48);
      var wantPickup = $('#acPickup', box).checked;
      if (!name) { msg.textContent = '카드 이름을 입력해 주세요.'; return; }
      if (ORDER.indexOf(grade) < 0) { msg.textContent = '등급을 선택해 주세요.'; return; }
      if (wantPickup && grade !== 'SSS+') { msg.textContent = '픽업은 SSS+ 등급 카드만 설정할 수 있어요. 등급을 SSS+로 선택해 주세요.'; return; }
      var media, mediaType, fit = null;
      if (picked) {
        media = picked.dataUrl; mediaType = picked.kind; fit = picked.fit;
      } else {
        var url = $('#acUrl', box).value.trim();
        if (!url) { msg.textContent = '사진·동영상 파일을 올리거나 미디어 URL을 입력해 주세요.'; return; }
        if (!/^https?:\/\//i.test(url)) { msg.textContent = '미디어 URL은 http:// 또는 https:// 로 시작해야 해요.'; return; }
        var kindPref = $('#acUrlKind', box).value;
        if (kindPref === 'video' || (kindPref === 'auto' && /\.(mp4|webm)([?#]|$)/i.test(url))) { mediaType = 'video'; fit = 'contain'; }
        else { mediaType = 'image'; fit = null; }
        media = url;
      }
      var id = 'custom_' + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36);
      var customStats = readStatsInputs(acStatsBox);
      var rec = { id: id, name: name, title: title, grade: grade, mediaType: mediaType, media: media, fit: fit, createdBy: auth.user.id, created: Date.now() };
      if (customStats) rec.stats = customStats;
      var acElem = ($('#acElem', box) || {}).value || '';
      if (ELEM_KEY_OK[acElem]) rec.element = acElem;
      submitBtn.disabled = true;
      /* 🗜️ 사진이 250KB 를 넘으면 저장 전에 자동 재압축 */
      var beforeKB = recImageBytes({ img: media });
      if (beforeKB > IMG_SAVE_LIMIT) msg.textContent = '사진 압축 중… (' + fmtKB(beforeKB) + ' → 250KB 이하)';
      shrinkImageDataUrl(media, IMG_SAVE_LIMIT).then(function (small) {
        rec.media = small;
        if (beforeKB > IMG_SAVE_LIMIT) msg.textContent = '저장 중… (' + fmtKB(recImageBytes({ img: small })) + ')';
        return FB.saveCustomCard(id, rec);
      }).then(function () {
        if (wantPickup) {
          return savePickupConfig([id]);
        }
      }).then(function () {
        return loadCustomCards();
      }).then(function () {
        adminTab = 'cards';
        refreshModal();
        var mb = $('#modalBody'); if (mb) mb.scrollTop = 0;
        toast('➕ 새 카드 "' + name + '" 를 추가했어요! 모든 사용자에게 적용됩니다.', 'gold');
      }, function (err) {
        console.warn('새 카드 추가 실패', err);
        submitBtn.disabled = false;
        msg.textContent = '추가하지 못했어요 — ' + fbErrText(err) + ' (사진 ' + fmtKB(recImageBytes({ img: rec.media })) + ')';
      });
    });
  }

  /* ── 탭 1: 카드 편집 (등급 · 이름 · 부제 · 이미지 · 픽업 · 숨김/복원) ── */
  async function deleteCard(id, msgEl) {
    var c = E.BY_ID[id];
    if (!c || c.deleted) return;
    var remain = E.POOL.filter(function (x) { return x.id !== id && !x.deleted && x.grade === c.grade; }).length;
    if (remain === 0) {
      if (msgEl) msgEl.textContent = '[' + c.grade + '] 등급의 마지막 카드는 숨길 수 없어요. 등급마다 최소 1장은 남겨 주세요.';
      return;
    }
    if (!(await appConfirm({ title: '카드 숨김', tone: 'danger', icon: ico('trash'), message: '"' + c.name + '" 카드를 삭제(숨김)할까요?\n모든 사용자의 뽑기 풀 · 도감 · 배너에서 즉시 제외되며, 아래 [숨김된 카드]에서 복원할 수 있어요.', confirmLabel: '숨기기', cancelLabel: '취소' }))) return;
    if (msgEl) msgEl.textContent = '';
    var cur = (cardOverrides[id] && typeof cardOverrides[id] === 'object') ? JSON.parse(JSON.stringify(cardOverrides[id])) : {};
    cur.deleted = true; cur.deletedBy = auth.user.id; cur.deletedAt = Date.now();
    var prev = JSON.parse(JSON.stringify(cardOverrides || {}));
    cardOverrides[id] = cur;
    FB.put('/cardOverrides/' + encodeURIComponent(id), cur).then(function () {
      if (pickupId === id || (pickupIds || []).indexOf(id) >= 0) {
        pickupIds = (pickupIds || []).filter(function (x) { return x !== id; });
        pickupId = pickupIds[0] || null;
        savePickupConfig(pickupIds).catch(function () {});
      }
      refreshPool();
      toast('🗑 "' + c.name + '" 카드를 숨겼어요. [👑 편집 > 숨김된 카드]에서 복원할 수 있어요.', 'gold');
      refreshAdminKeepScroll();
    }, function () {
      cardOverrides = prev;
      if (msgEl) msgEl.textContent = '삭제하지 못했어요. 서버 연결을 확인해 주세요.';
    });
  }

  function restoreCard(id, msgEl) {
    var cur = (cardOverrides[id] && typeof cardOverrides[id] === 'object') ? JSON.parse(JSON.stringify(cardOverrides[id])) : null;
    if (!cur || cur.deleted !== true) return;
    delete cur.deleted; delete cur.deletedBy; delete cur.deletedAt;
    var meaningful = (cur.grade || cur.name || cur.title || cur.img);
    var prev = JSON.parse(JSON.stringify(cardOverrides || {}));
    if (meaningful) cardOverrides[id] = cur; else delete cardOverrides[id];
    var op = meaningful ? FB.put('/cardOverrides/' + encodeURIComponent(id), cur) : FB.del('/cardOverrides/' + encodeURIComponent(id));
    op.then(function () {
      refreshPool();
      toast('♻️ "' + (E.BY_ID[id] ? E.BY_ID[id].name : id) + '" 카드를 복원했어요.', 'gold');
      refreshAdminKeepScroll();
    }, function () {
      cardOverrides = prev;
      if (msgEl) msgEl.textContent = '복원하지 못했어요. 서버 연결을 확인해 주세요.';
    });
  }

  function renderCardEdit(body) {
    if (!auth.user || !isOwner()) { body.innerHTML = '<p class="empty-note">권한이 없어요. Singmingee 계정 전용 기능이에요.</p>'; return; }
    var active = E.POOL.filter(function (c) { return !c.deleted; });
    var hidden = E.POOL.filter(function (c) { return c.deleted; });
    var changed = Object.keys(cardOverrides || {}).filter(function (id) { return CARD_DEFAULTS[id] && !cardOverrides[id].deleted; }).length;
    var curPickup = E.pickupCard ? E.pickupCard() : null;
    var order = active.slice().sort(function (a, b) {
      return (ORDER.indexOf(b.grade) - ORDER.indexOf(a.grade)) || (a.custom ? 1 : 0) - (b.custom ? 1 : 0) || a.id.localeCompare(b.id);
    });
    var rows = order.map(function (c) {
      var meta = META[c.grade];
      var isChanged = !!cardOverrides[c.id];
      var ov = cardOverrides[c.id] || {};
      var imgOver = !!(ov && typeof ov.img === 'string' && ov.img);
      var isPick = !!(curPickup && curPickup.id === c.id);
      var opts = ORDER.slice().reverse().map(function (g) {
        return '<option value="' + g + '"' + (g === c.grade ? ' selected' : '') + '>' + g + '</option>';
      }).join('');
      var autoPos = window.GachaParty ? GachaParty.autoPosition(c) : 'dealer';
      var posNow = c.position || autoPos;
      var posOpts = '<option value="auto"' + (c.position ? '' : ' selected') + '>자동 (' + (window.GachaParty ? GachaParty.meta(autoPos).name : '딜러') + ')</option>' +
        (window.GachaParty ? GachaParty.KEYS.map(function (k) {
          var m = GachaParty.POS[k];
          return '<option value="' + k + '"' + (c.position === k ? ' selected' : '') + '>' + m.name + '</option>';
        }).join('') : '');
      var posTag = (c.grade === 'SSS' || c.grade === 'SSS+') ? '<span class="ce-owner">' + ico('shield') + ' ' + (c.position ? '지정됨' : '임시 기본') + '</span>' : '';
      return '<div class="ce-item' + (isChanged ? ' is-changed' : '') + '" data-ce-item="' + esc(c.id) + '" style="--g:' + meta.color + '">' +
        '<div class="ce-thumb" data-ce-thumb="' + esc(c.id) + '"></div>' +
        '<div class="ce-fields">' +
          '<div class="ce-top">' +
            '<label class="ce-f ce-f-grade">등급<select data-ce-grade="' + esc(c.id) + '">' + opts + '</select></label>' +
            '<label class="ce-f ce-f-name">이름<input data-ce-name="' + esc(c.id) + '" maxlength="24" value="' + esc(c.name) + '" /></label>' +
            '<label class="ce-f ce-f-pos" title="파티 포지션 — SSS·SSS+ 카드는 여기서 직접 지정할 수 있어요">포지션<select data-ce-pos="' + esc(c.id) + '">' + posOpts + '</select></label>' +
            '<label class="ce-f ce-f-elem" title="카드 속성 — 적 약점과 같으면 강인성이 깎입니다">속성' + elemSelectHtml(c.id, c.element, c) + '</label>' +
            '<span class="ce-elem-tag" data-ce-elemtag="' + esc(c.id) + '">' + elemTagHtml(c) + '</span>' +
            posTag +
            (c.custom ? '<span class="ce-owner">' + ico('plus') + ' 새 카드' + (c.mediaType === 'video' ? ' · 동영상' : '') + '</span>' : '') +
            (c.hidden ? '<span class="ce-owner ce-private">' + ico('lock') + ' 비공개 — 관리자만 보임</span>' : '') +
            (CARD_DEFAULTS[c.id] && CARD_DEFAULTS[c.id].hidden
              ? '<button class="ghost-btn sm ce-vis' + (c.hidden ? '' : ' is-on') + '" data-ce-vis="' + esc(c.id) + '" type="button" title="비공개면 뽑기 풀 · 미보유 도감 · 일반 배너에 나오지 않아요. 공개로 바꾸면 모든 유저 화면에 바로 등장합니다.">' + ico(c.hidden ? 'unlock' : 'lock') + ' ' + (c.hidden ? '비공개 → 공개하기' : '공개 중 (누르면 비공개)') + '</button>'
              : '') +
            (isPick
              ? '<span class="ce-pick is-on">' + ico('pickup') + ' 현재 픽업</span>'
              : '<button class="ghost-btn sm ce-pick" data-ce-pick="' + esc(c.id) + '" type="button">' + ico('pickup') + ' 현재 픽업으로 설정</button>') +
            '<button class="ghost-btn sm ce-gacha' + (c.inGacha !== false ? ' is-on' : '') + '" data-ce-gacha="' + esc(c.id) + '" type="button" title="끄면 이 카드가 모든 뽑기(픽업 · 복각 · 상시 · 일반 등급)에서 나오지 않아요. 숨기지 않고 뽑기에서만 빼고 싶을 때 사용하세요.">' + ico('slot') + ' 뽑기 등장 ' + (c.inGacha !== false ? 'ON' : 'OFF') + '</button>' +
            (c.grade === 'SSS+'
              ? '<button class="ghost-btn sm ce-offb' + (c.offBanner ? ' is-on' : '') + '" data-ce-offb="' + esc(c.id) + '" type="button" title="켜면 이 카드가 SSS+ 픽뚫(상시) 풀에 포함됩니다. 끄면(기본) 현재 픽업만 등장.">' + ico('dice') + ' 픽뚫(상시) 풀 포함 ' + (c.offBanner ? 'ON' : 'OFF') + '</button>'
              : '') +
          '</div>' +
          '<label class="ce-f ce-f-title">부제 · 설명<input data-ce-title="' + esc(c.id) + '" maxlength="48" value="' + esc(c.title) + '" /></label>' +
          '<div class="ce-stats">' + statsInputsHtml('ce_' + c.id, c.stats) + '<div class="ce-cmp" data-ce-cmp="' + esc(c.id) + '">' + statsCompareHtml(c.stats) + '</div></div>' +
          '<div class="ce-img-row">' +
            '<button class="ghost-btn sm" data-ce-img="' + esc(c.id) + '" type="button">' + ico('image') + ' 이미지 변경</button>' +
            '<button class="ghost-btn sm" data-ce-imgreset="' + esc(c.id) + '" type="button"' + (imgOver ? '' : ' disabled') + '>이미지 기본값</button>' +
            '<span class="ce-flag">' + (imgOver ? '관리자 이미지 적용 중' : (c.mediaType === 'video' ? '동영상 카드' : '기본 이미지')) + '</span>' +
            '<input type="file" accept="image/*" hidden data-ce-file="' + esc(c.id) + '" />' +
          '</div>' +
          '<div class="ce-actions">' +
            '<button class="solid-btn sm" data-ce-save="' + esc(c.id) + '" type="button">저장</button>' +
            '<button class="ghost-btn sm" data-ce-reset="' + esc(c.id) + '" type="button"' + (isChanged ? '' : ' disabled') + '>기본값</button>' +
            '<button class="ghost-btn sm ce-del-btn" data-ce-del="' + esc(c.id) + '" type="button">' + ico('trash') + ' 삭제(숨김)</button>' +
            '<span class="ce-flag">' + (isChanged ? '● 변경됨 · 모든 사용자에게 적용 중' : '기본값') + '</span>' +
          '</div>' +
        '</div>' +
      '</div>';
    }).join('');

    var hiddenRows = hidden.map(function (c) {
      var meta = META[c.grade] || META['E'];
      return '<div class="ce-item is-hidden" data-ce-item="' + esc(c.id) + '" style="--g:' + meta.color + '">' +
        '<div class="ce-thumb" data-ce-thumb="' + esc(c.id) + '"></div>' +
        '<div class="ce-fields">' +
          '<div class="ce-top"><b class="ce-hidden-name">' + esc(c.name) + '</b> <span class="ce-hidden-meta">' + esc(c.grade) + ' · @' + esc(c.id) + (c.custom ? ' · 새 카드' : '') + '</span></div>' +
          '<p class="ce-hidden-note">모든 사용자의 뽑기 풀 · 도감 · 배너에서 숨겨진 상태예요.</p>' +
          '<div class="ce-actions"><button class="solid-btn sm" data-ce-restore="' + esc(c.id) + '" type="button">' + ico('recycle') + ' 복원하기</button></div>' +
        '</div>' +
      '</div>';
    }).join('');

    body.innerHTML =
      '<div class="codes-note">카드의 <b>등급 · 캐릭터 이름 · 부제(설명) · 이미지</b>를 편집하고, 필요 없는 카드는 <b>삭제(숨김)</b>할 수 있어요. <b>SSS+ 카드</b>의 <b>' + ico('dice') + ' 픽뚫(상시) 풀 포함</b>을 켠 카드만 SSS+ 등장 시 50% 픽뚫로 등장하며, 기본(OFF)에서는 <b>현재 픽업 SSS+ 카드만 100%</b> 등장해요. <b>저장</b>하면 Firebase <code>/gacha/cardOverrides</code>에 저장되어 <b>모든 사용자 · 모든 기기</b>의 뽑기 풀 · 도감 · 배너에 즉시 반영돼요. 새 카드 추가는 <b>' + ico('plus') + ' 새 카드 추가</b> 탭에서! <span class="ce-owner">' + ico('crown') + ' Singmingee 전용</span></div>' +
      '<div class="ce-toolbar">' +
        '<span class="ce-status">전체 <b>' + active.length + '</b>장 · 편집됨 <b>' + changed + '</b>장 · 숨김 <b>' + hidden.length + '</b>장</span>' +
        '<button class="ghost-btn sm" id="ceResetAll" type="button"' + (Object.keys(cardOverrides || {}).length ? '' : ' disabled') + '>전체 기본값 복원</button>' +
      '</div>' +
      '<p class="social-msg" id="ceMsg"></p>' +
      '<div class="ce-list">' + rows + '</div>' +
      (hidden.length ? '<h3 class="sub-h">' + ico('trash') + ' 숨김된 카드 <span class="cnt-pill">' + hidden.length + '</span></h3><div class="ce-list">' + hiddenRows + '</div>' : '');

    $$('[data-ce-thumb]', body).forEach(function (box) {
      var c = E.BY_ID[box.dataset.ceThumb];
      if (c) box.appendChild(buildCard(c, {}));
    });

    var msg = $('#ceMsg', body);

    /* ⚡ 속성 셀렉트 → 옆 배지 즉시 미리보기 */
    $$('[data-ce-elem]', body).forEach(function (sel) {
      sel.addEventListener('change', function () {
        var id = sel.getAttribute('data-ce-elem');
        var tag = $('[data-ce-elemtag="' + id + '"]', body);
        var card = E.BY_ID[id];
        if (!tag || !card || !window.NebulaNewContent) return;
        var preview = { id: id, element: ELEM_KEY_OK[sel.value] ? sel.value : (CARD_DEFAULTS[id] && CARD_DEFAULTS[id].element) || null, name: card.name };
        try { tag.innerHTML = NebulaNewContent.elementBadge(preview); } catch (e) {}
      });
    });

    /* 📊 스탯 입력 → 그 카드 vs 현재 픽업 실시간 비교 */
    $$('[data-stats]', body).forEach(function (host) {
      var id = String(host.dataset.stats || '').replace(/^ce_/, '');
      if (!id || id === 'ac') return;
      var upd = function () {
        var target = $('[data-ce-cmp="' + id + '"]', body);
        if (target) target.innerHTML = statsCompareHtml(readStatsInputs(host));
      };
      host.addEventListener('input', upd);
      host.addEventListener('change', upd);
    });

    function refreshKeepScroll() { refreshAdminKeepScroll(); }

    function buildRecord(id, opts) {
      var cur = (cardOverrides[id] && typeof cardOverrides[id] === 'object') ? cardOverrides[id] : {};
      var grade = opts && opts.grade !== undefined ? opts.grade : $('[data-ce-grade="' + id + '"]', body).value;
      var name = opts && opts.name !== undefined ? opts.name : $('[data-ce-name="' + id + '"]', body).value.trim().slice(0, 24);
      var title = opts && opts.title !== undefined ? opts.title : $('[data-ce-title="' + id + '"]', body).value.trim().slice(0, 48);
      var img = opts && opts.img !== undefined ? opts.img : ((typeof cur.img === 'string' && cur.img) ? cur.img : null);
      var fit = opts && opts.fit !== undefined ? opts.fit : ((typeof cur.img === 'string' && cur.img && cur.fit === 'contain') ? 'contain' : null);
      var defOff = !!(CARD_DEFAULTS[id] && CARD_DEFAULTS[id].offBanner);
      var defHidden = !!(CARD_DEFAULTS[id] && CARD_DEFAULTS[id].hidden);
      var hidden = (opts && opts.hidden !== undefined) ? !!opts.hidden
        : ((typeof cur.hidden === 'boolean') ? cur.hidden : defHidden);
      var offBanner = (opts && opts.offBanner !== undefined)
        ? !!opts.offBanner
        : ((cur.offBanner === true) ? true : ((cur.offBanner === false) ? false : defOff));
      /* 🎰 뽑기 등장 — 기본 ON, 끈 경우에만 false 로 기록 */
      var defInGacha = !(CARD_DEFAULTS[id] && CARD_DEFAULTS[id].inGacha === false);
      var inGacha = (opts && opts.inGacha !== undefined) ? !!opts.inGacha : (cur.inGacha !== false);
      var statsHost = $('[data-stats="ce_' + id + '"]', body);
      var customStats = (opts && opts.stats !== undefined) ? opts.stats : readStatsInputs(statsHost);
      var rec = { grade: grade, name: name, title: title, updatedBy: auth.user.id, updatedAt: Date.now() };
      /* 🛡️ 포지션 — 자동이면 기록하지 않고, 지정하면 자동/기본값과 다를 때만 저장 */
      var posSel = $('[data-ce-pos="' + id + '"]', body);
      var posVal = posSel ? posSel.value : 'auto';
      var defPos = (CARD_DEFAULTS[id] && CARD_DEFAULTS[id].position) || null;
      if (posVal !== 'auto' && posVal !== defPos) rec.position = posVal;
      /* ⚡ 속성 — 비우면 자동(기본값) 배정 */
      var elemSel = $('[data-ce-elem="' + id + '"]', body);
      var elemVal = elemSel ? elemSel.value : '';
      var defElem = (CARD_DEFAULTS[id] && CARD_DEFAULTS[id].element) || null;
      if (ELEM_KEY_OK[elemVal] && elemVal !== defElem) rec.element = elemVal;
      if (customStats) rec.stats = customStats;
      if (img) { rec.img = img; if (fit) rec.fit = fit; }
      // 픽뚫(상시) 풀: 카드 기본값과 다를 때만 명시적으로 기록 (true = 포함 / false = 제외)
      if (grade === 'SSS+' && offBanner !== defOff) rec.offBanner = offBanner;
      if (inGacha !== defInGacha) rec.inGacha = inGacha;
      /* 🙈 비공개/공개 — 카드 기본값과 다를 때만 기록 */
      if (hidden !== defHidden) rec.hidden = hidden;
      return rec;
    }

    function commitOverride(id, rec, okMsg) {
      var d = CARD_DEFAULTS[id];
      var prev = JSON.parse(JSON.stringify(cardOverrides || {}));
      var isDefault = (rec.grade === d.grade && rec.name === d.name && rec.title === d.title && !rec.img && rec.offBanner === undefined && rec.inGacha === undefined && rec.hidden === undefined && !rec.stats && !rec.position && rec.element === undefined);
      /* 🗜️ 저장 직전에 data:image 가 250KB 를 넘으면 자동 재압축 (예전 7MB 문자열 포함) */
      return compactRecordImage(rec).then(function (compact) {
        rec = compact || rec;
        var op;
        if (isDefault) {
          delete cardOverrides[id];
          op = FB.del('/cardOverrides/' + encodeURIComponent(id));
        } else {
          cardOverrides[id] = rec;
          op = FB.put('/cardOverrides/' + encodeURIComponent(id), rec);
        }
        return op.then(function () {
          try { refreshPool(); } catch (e) { console.warn('[pool] refresh', e); }
          toast(okMsg, 'gold');
          refreshKeepScroll();
        }, function (err) {
          cardOverrides = prev;
          if (msg) msg.textContent = '저장하지 못했어요 — ' + fbErrText(err) + ' (다시 시도해 주세요)';
          refreshKeepScroll();
        });
      });
    }

    $$('[data-ce-save]', body).forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.dataset.ceSave;
        var c = E.BY_ID[id];
        var rec = buildRecord(id);
        msg.textContent = '';
        if (ORDER.indexOf(rec.grade) < 0) { msg.textContent = '등급을 선택해 주세요.'; return; }
        if (!rec.name) { msg.textContent = '캐릭터 이름을 입력해 주세요.'; return; }
        if (rec.grade !== c.grade) {
          var remain = E.POOL.filter(function (x) { return x.id !== id && !x.deleted && x.grade === c.grade; }).length;
          if (remain === 0) {
            msg.textContent = '[' + c.grade + '] 등급에 다른 카드가 없어 옮길 수 없어요. 등급마다 최소 1장은 남겨 주세요.';
            return;
          }
        }
        b.disabled = true;
        commitOverride(id, rec, ico('crown') + ' "' + rec.name + '" 카드를 저장했어요. 모든 사용자에게 적용됩니다.');
      });
    });
    $$('[data-ce-del]', body).forEach(function (b) {
      b.addEventListener('click', function () { deleteCard(b.dataset.ceDel, msg); });
    });
    $$('[data-ce-restore]', body).forEach(function (b) {
      b.addEventListener('click', function () { restoreCard(b.dataset.ceRestore, msg); });
    });
    $$('[data-ce-reset]', body).forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.dataset.ceReset;
        b.disabled = true;
        var prev = JSON.parse(JSON.stringify(cardOverrides || {}));
        delete cardOverrides[id];
        FB.del('/cardOverrides/' + encodeURIComponent(id)).then(function () {
          refreshPool();
          toast('기본값으로 되돌렸어요.');
          refreshKeepScroll();
        }, function () {
          cardOverrides = prev; b.disabled = false; msg.textContent = '초기화하지 못했어요.';
        });
      });
    });
    $$('[data-ce-pick]', body).forEach(function (b) {
      b.addEventListener('click', function () { changePickup(b.dataset.cePick, msg); });
    });
    $$('[data-ce-gacha]', body).forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.dataset.ceGacha;
        var c = E.BY_ID[id];
        if (!c) return;
        var next = (c.inGacha === false);      // OFF → ON / ON → OFF
        b.disabled = true;
        commitOverride(id, buildRecord(id, { inGacha: next }), next
          ? ico('slot') + ' "' + c.name + '" 카드를 다시 뽑기에 등장시켰어요.'
          : ico('slot') + ' "' + c.name + '" 카드를 뽑기에서 제외했어요 (도감 · 보유 카드는 그대로).');
      });
    });
    /* 🙈 비공개 / 공개 토글 — 기본 비공개 카드(교정의 마법소녀 등)를 모든 유저에게 공개 */
    $$('[data-ce-vis]', body).forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.dataset.ceVis;
        var c = E.BY_ID[id];
        if (!c) return;
        var next = !!c.hidden;      // 비공개 → 공개 / 공개 → 비공개
        b.disabled = true;
        commitOverride(id, buildRecord(id, { hidden: !next }), next
          ? (ico('unlock') + ' "' + c.name + '" 카드를 공개했어요 — 뽑기 풀 · 미보유 도감 · 배너에 정상 등장합니다.')
          : (ico('lock') + ' "' + c.name + '" 카드를 비공개로 돌렸어요 — 관리자만 볼 수 있습니다.'));
      });
    });
    $$('[data-ce-offb]', body).forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.dataset.ceOffb;
        var c = E.BY_ID[id];
        if (!c) return;
        if (c.grade !== 'SSS+') { msg.textContent = '픽뚫(상시) 풀은 SSS+ 등급 카드만 설정할 수 있어요.'; return; }
        var next = !c.offBanner;
        b.disabled = true;
        commitOverride(id, buildRecord(id, { offBanner: next }), next
          ? ico('dice') + ' "' + c.name + '" 카드를 픽뚫(상시) 풀에 포함했어요. 이제 SSS+ 등장 시 50% 확률로 픽뚫이 나올 수 있어요.'
          : ico('dice') + ' "' + c.name + '" 카드를 픽뚫(상시) 풀에서 뺐어요.');
      });
    });
    $$('[data-ce-img]', body).forEach(function (b) {
      b.addEventListener('click', function () {
        var inp = $('[data-ce-file="' + b.dataset.ceImg + '"]', body);
        if (inp) inp.click();
      });
    });
    $$('[data-ce-file]', body).forEach(function (inp) {
      inp.addEventListener('change', function () {
        var file = inp.files && inp.files[0];
        if (!file) return;
        var id = inp.dataset.ceFile;
        if (!/^image\//.test(file.type)) { msg.textContent = '이미지 파일만 올릴 수 있어요.'; return; }
        msg.textContent = '';
        readImage(file, function (dataUrl, info) {
          var ratio = info && info.h ? info.w / info.h : 1;
          var rec = buildRecord(id, { img: dataUrl, fit: (ratio < 0.68 || ratio > 0.86) ? 'contain' : null });
          if (!rec.name) { msg.textContent = '캐릭터 이름을 입력해 주세요.'; return; }
          commitOverride(id, rec, ico('image') + ' "' + rec.name + '" 이미지를 저장했어요. 모든 사용자에게 적용됩니다.');
        });
        inp.value = '';
      });
    });
    $$('[data-ce-imgreset]', body).forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.dataset.ceImgreset;
        b.disabled = true;
        commitOverride(id, buildRecord(id, { img: null, fit: null }), ico('image') + ' 이미지를 기본값으로 되돌렸어요.');
      });
    });
    $('#ceResetAll', body).addEventListener('click', async function () {
      if (!(await appConfirm({ title: '카드 편집 초기화', tone: 'danger', icon: ico('refresh'), message: '편집·숨김한 모든 카드를 기본값으로 되돌릴까요? (모든 사용자에게 적용되며, 새로 추가한 카드는 [새 카드 추가]로 들어온 그대로 유지돼요)', confirmLabel: '되돌리기', cancelLabel: '취소' }))) return;
      FB.del('/cardOverrides').then(function () {
        cardOverrides = {};
        refreshPool();
        toast('모든 카드를 기본값으로 복원했어요.');
        refreshKeepScroll();
      }, function () { msg.textContent = '초기화하지 못했어요. 서버 연결을 확인해 주세요.'; });
    });
  }

  /* ── 👑 관리자: 🌠 파트너 CRUD + 픽업 · 종료 타이머 ─────────────── */
  function supGradeOptions(cur) {
    var minIdx = ORDER.indexOf(E.SUPPORTER_GRADE_MIN || 'A');
    return ORDER.filter(function (g) { return ORDER.indexOf(g) >= minIdx; }).reverse().map(function (g) {
      return '<option value="' + g + '"' + (g === cur ? ' selected' : '') + '>' + g + '</option>';
    }).join('');
  }
  function supTargetOptions(cur) {
    var cards = E.POOL.filter(function (c) { return !c.deleted; })
      .sort(function (a, b) { return rank(b.grade) - rank(a.grade) || a.name.localeCompare(b.name); });
    return '<option value=""' + (!cur ? ' selected' : '') + '>전체 공용 (모든 카드에 장착 가능)</option>' +
      cards.map(function (c) {
        return '<option value="' + esc(c.id) + '"' + (c.id === cur ? ' selected' : '') + '>[' + esc(c.grade) + '] ' + esc(c.name) + '</option>';
      }).join('');
  }

  /** 👑 파트너 등급 필터 칩 */
  function gradeFilterHtml(list) {
    var grades = ['all', 'SSS+', 'SSS', 'SS', 'S', 'A'];
    var counts = { all: list.length };
    list.forEach(function (x) { counts[x.grade] = (counts[x.grade] || 0) + 1; });
    var label = { all: '전체', 'SSS+': 'SSS+', SSS: 'SSS', SS: 'SS', S: 'S', A: 'A' };
    return '<div class="sup-filter">' + grades.map(function (g) {
      var n = counts[g] || 0;
      var on = (supForm.gradeFilter || 'all') === g;
      return '<button class="sup-fchip' + (on ? ' is-on' : '') + '" type="button" data-sv-grade="' + g + '"' + (n ? '' : ' disabled') + '>' +
        label[g] + ' <b>' + n + '</b></button>';
    }).join('') + '</div>';
  }

  function renderSupportersTab(box) {
    var list = E.supporters ? E.supporters() : [];
    var pick = E.supporterPickup();
    var pickId = pick ? pick.id : '';
    var edit = supForm.editId ? E.supporterById(supForm.editId) : null;
    var s = edit || {
      name: '', sub: '', desc: '', img: supForm.img || '', grade: 'SSS+',
      bonus: { hp: 0, atk: 0, def: 0 }, effect: '', targetCardId: ''
    };
    var end = Number(bannerEnds.supporter) || 0;

    var grades = ['SSS+', 'SSS', 'SS', 'S', 'A'];
    var gradeCounts = {};
    list.forEach(function (x) { gradeCounts[x.grade] = (gradeCounts[x.grade] || 0) + 1; });
    var filtered = (supForm.gradeFilter && supForm.gradeFilter !== 'all')
      ? list.filter(function (x) { return x.grade === supForm.gradeFilter; })
      : list;
    var listHtml = filtered.length
      ? filtered.map(function (x) {
          var on = x.id === pickId;
          var inG = x.inGacha !== false;
          var offPool = x.offBanner !== false;
          var isRerun = supporterRerunIds.indexOf(x.id) >= 0;
          return '<div class="sv-item' + (on ? ' is-pick' : '') + (inG ? '' : ' is-off') + ' ' + gradeClass(x.grade) + '" style="--g:' + META[x.grade].color + '">' +
              supArtHtml(x, 'sv-art') +
              '<div class="sv-main">' +
                '<div class="sv-name"><span class="sv-g">' + esc(x.grade) + '</span><b>' + esc(x.name) + '</b>' +
                  (on ? '<i class="sv-pick">' + ico('pickup') + ' 현재 픽업</i>' : '') +
                  (isRerun ? '<i class="sv-pick rerun">' + ico('recycle') + ' 복각 중</i>' : '') +
                  (offPool ? '<i class="sv-pick offpool">' + ico('target') + ' 픽뚫 풀</i>' : '<i class="sv-off">' + ico('target') + ' 픽뚫 제외</i>') +
                  (inG ? '' : '<i class="sv-off">' + ico('slot') + ' 뽑기 OFF</i>') + '</div>' +
                '<p class="sv-sub">' + esc(x.sub || '—') + '</p>' +
                supBonusChips(x.bonus, 'sm') +
                (x.effect ? '<p class="sv-effect">' + ico('warp') + ' ' + esc(x.effect) + '</p>' : '') +
                '<p class="sv-meta">' + ico('target') + ' ' + esc(supTargetLabel(x)) + ' · <code>' + esc(x.id) + '</code></p>' +
                '<div class="sv-toggles">' +
                  '<button class="sv-tg' + (inG ? ' on' : '') + '" type="button" data-sv-gacha="' + esc(x.id) + '" title="뽑기에서 이 파트너가 나올지">' + ico('slot') + ' 뽑기 등장 <b>' + (inG ? 'ON' : 'OFF') + '</b></button>' +
                  '<button class="sv-tg' + (offPool ? ' on' : '') + '" type="button" data-sv-offpool="' + esc(x.id) + '" title="최고 등급 픽뚫(상시) 풀에 포함할지">' + ico('target') + ' 픽뚫 풀 <b>' + (offPool ? 'ON' : 'OFF') + '</b></button>' +
                  '<button class="sv-tg rerun' + (isRerun ? ' on' : '') + '" type="button" data-sv-rerun="' + esc(x.id) + '" title="복각 후보로 지정 (최대 3명)">' + ico('recycle') + ' 복각 <b>' + (isRerun ? 'ON' : 'OFF') + '</b></button>' +
                '</div>' +
              '</div>' +
              '<div class="sv-acts">' +
                '<button class="' + (on ? 'ghost-btn sm' : 'solid-btn sm') + '" type="button" data-sv-pick="' + esc(x.id) + '"' + (on ? ' disabled' : '') + '>' + (on ? '✓ 픽업 중' : ico('pickup') + ' 픽업 지정') + '</button>' +
                '<button class="ghost-btn sm" type="button" data-sv-edit="' + esc(x.id) + '">' + ico('edit') + ' 수정</button>' +
                '<button class="ghost-btn sm danger" type="button" data-sv-del="' + esc(x.id) + '">' + ico('trash') + ' 삭제</button>' +
              '</div>' +
            '</div>';
        }).join('')
      : '<p class="empty-note">등록된 파트너가 <b>0개</b> — 지금은 ' + ico('warp') + ' 파트너 탭이 <b>' + ico('lock') + ' 준비 중</b>으로 잠겨 있어요. 아래에서 1개 이상 추가하면 즉시 잠금이 풀립니다.</p>';

    box.innerHTML =
      '<div class="codes-note">' + ico('warp') + ' <b>파트너(광추)</b>를 Firebase <code>/gacha/supporters</code>에 저장합니다. <b>1개 이상 등록하면 왼쪽 WARP 레일의 ' + ico('warp') + ' 파트너 탭 잠금이 즉시 풀려</b> 모든 사용자가 1회 / 10회 뽑기로 파트너를 얻고, 카드 상세 · ' + ico('bolt') + ' 강화 · 배틀 준비의 ' + ico('warp') + ' 장착 슬롯에서 카드에 장착할 수 있어요. 장착하면 보너스 <b>HP · 공격력 · 방어력</b>이 실제 배틀 스탯에 합산됩니다. <span class="ce-owner">' + ico('crown') + ' Singmingee 전용</span></div>' +
      '<h3 class="sub-h">등록된 파트너 <span class="cnt-pill">' + fmt(list.length) + '종</span></h3>' +
      gradeFilterHtml(list) +
      '<div class="sv-list">' + listHtml + '</div>' +
      '<h3 class="sub-h" style="margin-top:22px">' + ico('recycle') + ' 파트너 복각 <span class="cnt-pill">' + supporterRerunIds.length + ' / 3</span></h3>' +
      '<div class="codes-note">캐릭터 복각과 <b>똑같은 방식</b>이에요 — 아래 카드에서 <b>최대 3명</b>을 골라 <b>' + ico('recycle') + ' 복각 지정</b>하고 <b>종료 일시</b>를 정하세요. 유저는 <b>' + ico('warp') + ' 도약 → 파트너</b> 화면에서 이 중 <b>뽑고 싶은 파트너를 직접 선택</b>해 뽑습니다 (최고 등급 등장 시 <b>픽업 75% / 픽뚫 25%</b>). 종료 일시가 지나면 복각 선택이 사라지고 픽업 파트너가 다시 무대에 섭니다. <span class="ce-owner">' + ico('crown') + ' Singmingee 전용</span></div>' +
      '<div class="sup-rerun-admin">' +
        '<div class="end-grid"><label class="end-row"><b>' + ico('recycle') + ' 복각 종료 일시</b>' +
          '<input type="datetime-local" id="supRerunEnd" value="' + toLocalInput(Number(bannerEnds.supporterRerun) || 0) + '">' +
          '<button class="mini-btn" type="button" id="supRerunEndClear">비우기</button></label></div>' +
        '<div class="p-actions"><button class="solid-btn sm" id="supRerunEndSave" type="button">' + ico('recycle') + ' 복각 종료 일시 저장</button></div>' +
      '</div>' +
      '<h3 class="sub-h" style="margin-top:22px">' + (edit ? ico('edit') + ' 파트너 수정 — ' + esc(edit.name) : ico('plus') + ' 새 파트너 추가') + '</h3>' +
      '<form class="sv-form" id="svForm" novalidate>' +
        '<div class="sv-grid">' +
          '<label class="ce-f">이름 *<input id="svName" maxlength="24" placeholder="예: 황혼의 왕관" value="' + esc(s.name) + '" autocomplete="off" /></label>' +
          '<label class="ce-f">등급<select id="svGrade">' + supGradeOptions(s.grade) + '</select></label>' +
        '</div>' +
        '<label class="ce-f">부제 · 한 줄 설명<input id="svSub" maxlength="48" placeholder="예: 빛을 삼킨 자의 광추" value="' + esc(s.sub) + '" autocomplete="off" /></label>' +
        '<label class="ce-f">설명<input id="svDesc" maxlength="120" placeholder="예: 장착한 카드가 황혼의 가호를 받습니다" value="' + esc(s.desc) + '" autocomplete="off" /></label>' +
        '<div class="sv-bonus-form">' +
          '<div class="sv-bonus-head">' + ico('chart') + ' 보너스 스탯 <span>장착한 카드의 배틀 HP · 공격력 · 방어력에 <b>그대로 합산</b></span></div>' +
          '<div class="stat-inputs" id="svBonus">' +
            '<label class="si-f">HP<input type="number" min="0" max="99999" step="1" data-sv-stat="hp" placeholder="0" value="' + (s.bonus.hp || '') + '" /></label>' +
            '<label class="si-f">공격력<input type="number" min="0" max="99999" step="1" data-sv-stat="atk" placeholder="0" value="' + (s.bonus.atk || '') + '" /></label>' +
            '<label class="si-f">방어력<input type="number" min="0" max="99999" step="1" data-sv-stat="def" placeholder="0" value="' + (s.bonus.def || '') + '" /></label>' +
            '<span class="si-hint">전용 대상 카드에 장착하면 ×' + E.SUPPORTER_MATCH_MUL + ' 로 계산됩니다</span>' +
          '</div>' +
        '</div>' +
        '<label class="ce-f">전용 효과 설명<textarea id="svEffect" maxlength="160" rows="2" placeholder="예: 장착 카드의 고유 스킬 피해 +15% · 매 턴 HP 2% 회복">' + esc(s.effect) + '</textarea></label>' +
        '<label class="ce-f">전용 대상 카드<select id="svTarget">' + supTargetOptions(s.targetCardId) + '</select></label>' +
        '<div class="sv-media">' +
          '<div class="sv-media-head">' + ico('image') + ' 파트너 일러스트 (파일 업로드 또는 URL)</div>' +
          '<div class="ac-row">' +
            '<button class="solid-btn sm" id="svFileBtn" type="button">' + ico('folder') + ' 파일 선택</button>' +
            '<input type="file" id="svFile" accept="image/*" hidden />' +
            '<input id="svImg" class="ac-url" placeholder="https://.../supporter.jpg" value="' + esc(/^data:/.test(s.img) ? '' : (s.img || '')) + '" autocomplete="off" />' +
          '</div>' +
          '<div class="sv-preview" id="svPreview"></div>' +
        '</div>' +
        '<p class="social-msg" id="svMsg"></p>' +
        '<div class="p-actions">' +
          '<button class="solid-btn" id="svSave" type="submit">' + (edit ? ico('save') + ' 수정 저장' : ico('plus') + ' 파트너 추가') + '</button>' +
          '<button class="ghost-btn" id="svReset" type="button">' + (edit ? ico('edit') + ' 편집 취소' : '입력 초기화') + '</button>' +
        '</div>' +
      '</form>' +
      '<h3 class="sub-h" style="margin-top:22px">' + ico('hourglass') + ' 파트너 배너 종료 시간</h3>' +
      '<div class="codes-note">' + ico('warp') + ' 파트너 배너 위에 <b>' + ico('hourglass') + ' OO일 OO시간 OO분 OO초 후 종료</b>가 1초마다 갱신됩니다. 비워 두면 <b>상시 진행 중</b>, 지나면 <b>' + ico('alarm') + ' 종료됨</b>. <code>/gacha/config/bannerEnds/supporter</code></div>' +
      '<div class="end-grid"><label class="end-row"><b>' + ico('warp') + ' 파트너</b>' +
        '<input type="datetime-local" id="supEnd" value="' + toLocalInput(end) + '">' +
        '<button class="mini-btn" type="button" id="supEndClear">비우기</button></label></div>' +
      '<div class="p-actions"><button class="solid-btn sm" id="supEndSave" type="button">' + ico('hourglass') + ' 종료 시간 저장</button></div>';

    var msg = $('#svMsg', box);
    var preview = $('#svPreview', box);
    var fileInput = $('#svFile', box);

    function drawPreview() {
      if (!preview) return;
      var src = supForm.img || '';
      preview.innerHTML = src
        ? '<img src="' + esc(src) + '" alt="파트너 미리보기" />'
        : '<span>아직 선택한 일러스트가 없어요 (없으면 ' + ico('warp') + ' 기본 아이콘으로 표시)</span>';
      preview.classList.toggle('has-img', !!src);
    }
    drawPreview();

    function readForm() {
      var g = function (id) { var el = $('#' + id, box); return el ? el.value.trim() : ''; };
      var numOf = function (k) {
        var el = $('[data-sv-stat="' + k + '"]', box);
        var n = el ? Math.round(Number(el.value)) : 0;
        return (isFinite(n) && n > 0) ? Math.min(99999, n) : 0;
      };
      return {
        id: supForm.editId || null,
        name: g('svName'), sub: g('svSub'), desc: g('svDesc'), grade: $('#svGrade', box).value,
        bonus: { hp: numOf('hp'), atk: numOf('atk'), def: numOf('def') },
        effect: g('svEffect'), targetCardId: $('#svTarget', box).value,
        img: ($('#svImg', box).value.trim() || supForm.img || '')
      };
    }

    var urlInput = $('#svImg', box);
    if (urlInput) urlInput.addEventListener('input', function () {
      supForm.img = urlInput.value.trim();
      drawPreview();
    });
    var fileBtn = $('#svFileBtn', box);
    if (fileBtn && fileInput) fileBtn.addEventListener('click', function () { fileInput.click(); });
    if (fileInput) fileInput.addEventListener('change', function () {
      var f = fileInput.files && fileInput.files[0];
      if (!f) return;
      if (!/^image\//.test(f.type)) { if (msg) msg.textContent = '이미지 파일만 올릴 수 있어요.'; return; }
      readImage(f, function (dataUrl) {
        supForm.img = dataUrl;
        if (urlInput) urlInput.value = '';
        drawPreview();
        if (msg) niText(msg, '🖼️ 일러스트를 불러왔어요 — 저장을 누르면 적용됩니다.');
      });
      fileInput.value = '';
    });

    var reset = $('#svReset', box);
    if (reset) reset.addEventListener('click', function () {
      supForm.editId = null; supForm.img = '';
      refreshAdminKeepScroll();
    });

    var form = $('#svForm', box);
    if (form) form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var rec = readForm();
      if (!rec.name) { if (msg) msg.textContent = '파트너 이름을 입력해 주세요.'; return; }
      var id = rec.id || ('sup_' + Date.now().toString(36));
      /* 🖼️ 수정 시 새 이미지를 고르지 않으면 기존 이미지 유지 (사진이 사라지던 문제) */
      if (!rec.img && rec.id) {
        var prevSup = E.supporterById(rec.id) || {};
        if (typeof prevSup.img === 'string') rec.img = prevSup.img;
      }
      if (msg) msg.textContent = '저장 중…';
      var saveBtn = $('#svSave', box);
      if (saveBtn) saveBtn.disabled = true;
      var payload = {
        name: rec.name, sub: rec.sub, desc: rec.desc, grade: rec.grade,
        bonus: rec.bonus, effect: rec.effect, targetCardId: rec.targetCardId,
        img: rec.img || '', ts: rec.id ? ((E.supporterById(rec.id) || {}).ts || Date.now()) : Date.now()
      };
      /* 🗜️ 이미지 250KB 초과 시 저장 직전 재압축 + 성공/실패 문구에 실제 원인 표시 */
      compactRecordImage(payload, IMG_SAVE_LIMIT).then(function (compact) {
        payload = compact || payload;
        if (msg) msg.textContent = '저장 중… (' + fmtKB(recImageBytes(payload)) + ')';
        return FB.put('/supporters/' + encodeURIComponent(id), payload);
      }).then(function () {
        return FB.get('/supporters');            // 서버에 실제로 들어갔는지 재확인
      }).then(function (data) {
        applySupporters(data || {});
        supForm.editId = null; supForm.img = '';
        toast(rec.id ? ('🌠 "' + rec.name + '" 파트너를 수정했어요.') : ('🌠 "' + rec.name + '" 파트너를 추가했어요 — 탭 잠금이 풀렸습니다!'), 'gold');
        refreshAdminKeepScroll();
      }, function (err) {
        if (saveBtn) saveBtn.disabled = false;
        if (msg) msg.textContent = '저장하지 못했어요 — ' + fbErrText(err) + ' · 이미지 ' + fmtKB(recImageBytes(payload));
      });
    });

    $$('[data-sv-edit]', box).forEach(function (b) {
      b.addEventListener('click', function () {
        supForm.editId = b.dataset.svEdit;
        supForm.img = '';
        refreshAdminKeepScroll();
      });
    });
    /* 등급 필터 */
    $$('[data-sv-grade]', box).forEach(function (b) {
      b.addEventListener('click', function () {
        supForm.gradeFilter = b.dataset.svGrade || 'all';
        refreshAdminKeepScroll();
      });
    });
    /* ♻️ 복각 종료 일시 */
    var rerunEndSave = $('#supRerunEndSave', box);
    if (rerunEndSave) rerunEndSave.addEventListener('click', function () {
      var el = $('#supRerunEnd', box);
      var ts = parseLocalDateTime(el ? el.value : '');
      var job = ts ? FB.put('/config/bannerEnds/supporterRerun', ts) : FB.del('/config/bannerEnds/supporterRerun');
      rerunEndSave.disabled = true;
      job.then(function () {
        bannerEnds.supporterRerun = ts;
        rerunEndSave.disabled = false;
        renderBanner(); renderBannerTimer();
        toast(ts ? '♻️ 파트너 복각 종료 일시를 저장했어요 — ' + new Date(ts).toLocaleString('ko-KR') : '♻️ 파트너 복각을 상시로 되돌렸어요.', 'gold');
        refreshAdminKeepScroll();
      }, function () { rerunEndSave.disabled = false; if (msg) msg.textContent = '복각 종료 일시를 저장하지 못했어요.'; });
    });
    var rerunEndClear = $('#supRerunEndClear', box);
    if (rerunEndClear) rerunEndClear.addEventListener('click', function () {
      var el = $('#supRerunEnd', box);
      if (el) el.value = '';
    });
    /* 🎰 뽑기 등장 ON/OFF · 🎯 픽뚫 풀 ON/OFF — /supporters/{id} 에 바로 저장 */
    function patchSupporter(id, patch, okMsg) {
      var sup = E.supporterById(id);
      if (!sup) return;
      FB.put('/supporters/' + encodeURIComponent(id), Object.assign({}, sup, patch)).then(function () {
        return FB.get('/supporters');
      }).then(function (data) {
        applySupporters(data || {});
        renderBanner(); renderStatus();
        toast(okMsg, 'gold');
        refreshAdminKeepScroll();
      }, function () { if (msg) msg.textContent = '설정을 저장하지 못했어요. 서버 연결을 확인해 주세요.'; });
    }
    $$('[data-sv-gacha]', box).forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.dataset.svGacha;
        var sup = E.supporterById(id);
        if (!sup) return;
        var next = sup.inGacha === false;
        patchSupporter(id, { inGacha: next }, ico('slot') + ' ' + sup.name + ' — 뽑기 등장 ' + (next ? 'ON' : 'OFF'));
      });
    });
    $$('[data-sv-offpool]', box).forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.dataset.svOffpool;
        var sup = E.supporterById(id);
        if (!sup) return;
        var next = sup.offBanner === false;
        patchSupporter(id, { offBanner: next }, ico('target') + ' ' + sup.name + ' — 픽뚫 풀 ' + (next ? '포함' : '제외'));
      });
    });
    /* ♻️ 복각 지정 — 최대 3명 /gacha/config/supporterRerunIds */
    $$('[data-sv-rerun]', box).forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.dataset.svRerun;
        var sup = E.supporterById(id);
        if (!sup) return;
        var arr = supporterRerunIds.slice();
        var i = arr.indexOf(id);
        if (i >= 0) arr.splice(i, 1);
        else {
          if (arr.length >= 3) { toast('복각은 최대 3명까지 지정할 수 있어요. 먼저 하나를 해제해 주세요.', 'warn'); return; }
          arr.push(id);
        }
        b.disabled = true;
        var job = arr.length ? FB.put('/config/supporterRerunIds', arr) : FB.del('/config/supporterRerunIds');
        job.then(function () {
          supporterRerunIds = arr;
          if (E.setSupporterRerun) E.setSupporterRerun(arr);
          renderBanner(); renderStatus();
          toast(i >= 0 ? '♻️ 복각에서 ' + sup.name + ' 제외' : '♻️ ' + sup.name + ' 복각 지정 (' + arr.length + '/3)', 'gold');
          refreshAdminKeepScroll();
        }, function () { b.disabled = false; if (msg) msg.textContent = '복각 설정을 저장하지 못했어요.'; });
      });
    });
    $$('[data-sv-pick]', box).forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.dataset.svPick;
        var sup = E.supporterById(id);
        var stamp = Date.now();
        Promise.all([FB.put('/config/supporterPickupId', id), FB.put('/config/pickupUpdatedAt', stamp)]).then(function () {
          supporterPickupId = id;
          pickupUpdatedAt = stamp; saveConfigCache(); updatePickupUpBadge();
          if (E.setSupporterPickup) E.setSupporterPickup(id);
          renderBanner(); renderStatus();
          toast('🌠 파트너 픽업을 "' + (sup ? sup.name : id) + '"(으)로 지정했어요.', 'gold');
          refreshAdminKeepScroll();
        }, function () { if (msg) msg.textContent = '픽업을 변경하지 못했어요. 서버 연결을 확인해 주세요.'; });
      });
    });
    $$('[data-sv-del]', box).forEach(function (b) {
      b.addEventListener('click', async function () {
        var id = b.dataset.svDel;
        var sup = E.supporterById(id);
        if (!(await appConfirm({ title: '파트너 삭제', tone: 'danger', icon: ico('trash'), message: '"' + (sup ? sup.name : id) + '" 파트너를 삭제할까요?\n\n· 모든 사용자의 뽑기 목록에서 사라집니다 (이미 뽑은 파트너는 장착이 해제돼요).\n· 마지막 파트너를 지우면 탭이 다시 준비 중으로 잠깁니다.', confirmLabel: '삭제', cancelLabel: '취소' }))) return;
        b.disabled = true;
        FB.del('/supporters/' + encodeURIComponent(id)).then(function () {
          var jobs = [FB.get('/supporters')];
          if (pickId === id) jobs.push(FB.del('/config/supporterPickupId').then(function () { supporterPickupId = null; if (E.setSupporterPickup) E.setSupporterPickup(null); }));
          return Promise.all(jobs);
        }).then(function (res) {
          applySupporters((res && res[0]) || {});
          toast('🗑 파트너를 삭제했어요.', 'gold');
          refreshAdminKeepScroll();
        }, function () {
          b.disabled = false;
          if (msg) msg.textContent = '삭제하지 못했어요. 서버 연결을 확인해 주세요.';
        });
      });
    });

    var endSave = $('#supEndSave', box);
    if (endSave) endSave.addEventListener('click', function () {
      var inp = $('#supEnd', box);
      var v = inp && inp.value ? parseLocalDateTime(inp.value) : 0;
      var ts = isFinite(v) && v > 0 ? v : 0;
      (ts ? FB.put('/config/bannerEnds/supporter', ts) : FB.del('/config/bannerEnds/supporter')).then(function () {
        bannerEnds.supporter = ts;
        renderSupporterStage();
        renderBannerTimer();
        if (msg) niText(msg, ts ? '⏳ 파트너 배너 종료 시간을 저장했어요.' : '⏳ 종료 시간을 비웠어요 (상시 진행 중).');
        toast('⏳ 파트너 배너 종료 시간 ' + (ts ? '저장 완료' : '초기화'), 'gold');
      }, function () { if (msg) msg.textContent = '저장하지 못했어요. 서버 연결을 확인해 주세요.'; });
    });
    var endClear = $('#supEndClear', box);
    if (endClear) endClear.addEventListener('click', function () {
      var inp = $('#supEnd', box); if (inp) inp.value = '';
      bannerEnds.supporter = 0;
      renderSupporterStage(); renderBannerTimer();
      if (msg) msg.textContent = '[supporter] 종료 시간을 비웠어요 · 저장을 눌러 적용하세요.';
    });
  }

  /* ── 탭 4: 📋 패치노트 편집 (/gacha/config/patchNotes) ── */
  function notesToText(list) {
    return (list || []).map(function (v) {
      var head = '### [' + (v.tag || '') + '] ' + (v.title || '');
      var lines = (v.items || []).map(function (it) { return '- ' + (it.title || '') + ' :: ' + (it.text || ''); });
      return [head].concat(lines).join('\n');
    }).join('\n\n');
  }

  function textToNotes(txt) {
    var out = [];
    String(txt || '').split(/\r?\n/).forEach(function (raw) {
      var line = raw.trim();
      if (!line) return;
      if (line.charAt(0) === '#') {
        var m = /^#+\s*(?:\[([^\]]*)\])?\s*(.*)$/.exec(line) || [];
        out.push({ tag: String(m[1] || '').trim(), title: String(m[2] || '').trim(), items: [] });
        return;
      }
      if (!out.length) out.push({ tag: '', title: '', items: [] });
      var cur = out[out.length - 1];
      if (line.charAt(0) === '-' || line.charAt(0) === '*') {
        var body = line.replace(/^[-*]\s*/, '');
        var k = body.indexOf('::');
        if (k >= 0) cur.items.push({ title: body.slice(0, k).trim(), text: body.slice(k + 2).trim() });
        else cur.items.push({ title: body.trim(), text: '' });
        return;
      }
      if (cur.items.length) {
        var last = cur.items[cur.items.length - 1];
        last.text = (last.text ? last.text + ' ' : '') + line;
      }
    });
    return out;
  }

  function pnSyncFromDom(box) {
    if (!box || !pnDraft || pnMode !== 'form') return;
    $$('.pn-in', box).forEach(function (el) {
      var vi = +el.dataset.vi, f = el.dataset.f;
      if (!pnDraft[vi]) return;
      if (f === 'tag' || f === 'title') { pnDraft[vi][f] = el.value; return; }
      var ii = +el.dataset.ii;
      if (pnDraft[vi].items && pnDraft[vi].items[ii]) {
        if (f === 'ititle') pnDraft[vi].items[ii].title = el.value;
        else if (f === 'itext') pnDraft[vi].items[ii].text = el.value;
      }
    });
  }

  function renderPatchNotesTab(box) {
    if (!pnDraft) { pnDraft = pnClone(getPatchNotes()); pnMode = 'form'; }
    var hasCustom = !!normalizePatchNotes(patchNotesData);
    var forms = '';
    if (pnMode === 'text') {
      forms =
        '<p class="pn-help">텍스트로 한 번에 편집할 수 있어요. <code>### [태그] 버전 제목</code> 줄로 버전을 시작하고, <code>- 항목 제목 :: 설명</code> 줄로 항목을 추가하세요. 빈 줄은 무시돼요.</p>' +
        '<textarea class="pn-in pn-text-edit" id="pnTextArea" spellcheck="false" aria-label="패치노트 텍스트 편집">' + esc(notesToText(pnDraft)) + '</textarea>';
    } else {
      forms = '<div id="pnForms">' + pnDraft.map(function (v, vi) {
        return '<div class="pn-edit-card" data-vi="' + vi + '">' +
          '<div class="pn-edit-row">' +
            '<label>태그<input class="pn-in pn-in-tag" data-f="tag" data-vi="' + vi + '" maxlength="24" value="' + esc(v.tag || '') + '" placeholder="최신 패치" /></label>' +
            '<label class="grow">버전 제목<input class="pn-in" data-f="title" data-vi="' + vi + '" maxlength="140" value="' + esc(v.title || '') + '" placeholder="이번 업데이트 한 줄 요약" /></label>' +
            '<button class="ghost-btn sm" type="button" data-pn="delver" data-vi="' + vi + '" title="이 버전 삭제">' + ico('trash') + ' 버전 삭제</button>' +
          '</div>' +
          (v.items || []).map(function (it, ii) {
            return '<div class="pn-edit-item">' +
              '<div class="pn-edit-row">' +
                '<input class="pn-in" data-f="ititle" data-vi="' + vi + '" data-ii="' + ii + '" maxlength="80" value="' + esc(it.title || '') + '" placeholder="항목 제목 (예: 카드 배틀 밸런스 패치)" />' +
                '<button class="ghost-btn sm pn-ico" type="button" data-pn="up" data-vi="' + vi + '" data-ii="' + ii + '" title="위로"' + (ii === 0 ? ' disabled' : '') + '>↑</button>' +
                '<button class="ghost-btn sm pn-ico" type="button" data-pn="down" data-vi="' + vi + '" data-ii="' + ii + '" title="아래로"' + (ii === (v.items || []).length - 1 ? ' disabled' : '') + '>↓</button>' +
                '<button class="ghost-btn sm pn-ico" type="button" data-pn="delitem" data-vi="' + vi + '" data-ii="' + ii + '" title="항목 삭제">✕</button>' +
              '</div>' +
              '<textarea class="pn-in pn-textarea" rows="2" maxlength="400" data-f="itext" data-vi="' + vi + '" data-ii="' + ii + '" placeholder="설명">' + esc(it.text || '') + '</textarea>' +
            '</div>';
          }).join('') +
          '<button class="ghost-btn sm" type="button" data-pn="additem" data-vi="' + vi + '">+ 항목 추가</button>' +
        '</div>';
      }).join('') + '</div>' +
      '<button class="solid-btn sm" type="button" id="btnPnAddVer">+ 새 버전 추가</button>';
    }
    box.innerHTML =
      '<div class="codes-note">홈 화면 <b>' + ico('clipboard') + ' 패치노트</b>에 보이는 내용을 편집합니다. 저장하면 Firebase <code>/gacha/config/patchNotes</code>에 저장되어 <b>모든 사용자 화면</b>의 패치노트가 즉시 바뀌어요. 저장된 내용이 없으면 코드 기본 패치노트가 보여요. <span class="ce-owner">' + ico('crown') + ' Singmingee 전용</span></div>' +
      forms +
      '<p class="social-msg" id="pnMsg"></p>' +
      '<div class="pn-edit-actions">' +
        '<button class="solid-btn pn-save-btn" type="button" id="btnPnSave" data-pn-save="1">' + ico('save') + ' 패치노트 저장</button>' +
        '<button class="ghost-btn" type="button" id="btnPnMode">' + (pnMode === 'text' ? ico('clipboard') + ' 표 편집으로 돌아가기' : ico('memo') + ' 텍스트로 한 번에 편집') + '</button>' +
        '<button class="ghost-btn" type="button" id="btnPnReset" data-pn-reset="1"' + (hasCustom ? '' : ' disabled') + '>' + ico('counter') + ' 기본값으로 초기화</button>' +
      '</div>';
    var msgEl = $('#pnMsg', box);

    if (pnMode === 'form') {
      $$('.pn-in', box).forEach(function (el) {
        el.addEventListener('input', function () {
          var vi = +el.dataset.vi, f = el.dataset.f;
          if (!pnDraft[vi]) return;
          if (f === 'tag' || f === 'title') pnDraft[vi][f] = el.value;
          else {
            var ii = +el.dataset.ii;
            if (pnDraft[vi].items[ii]) {
              if (f === 'ititle') pnDraft[vi].items[ii].title = el.value;
              else if (f === 'itext') pnDraft[vi].items[ii].text = el.value;
            }
          }
        });
      });
      $$('[data-pn]', box).forEach(function (b) {
        b.addEventListener('click', function () {
          pnSyncFromDom(box);
          var vi = +b.dataset.vi, ii = +b.dataset.ii, kind = b.dataset.pn, v = pnDraft[vi];
          if (kind === 'delver') pnDraft.splice(vi, 1);
          else if (!v) return;
          else if (kind === 'additem') v.items.push({ title: '', text: '' });
          else if (kind === 'delitem') v.items.splice(ii, 1);
          else if (kind === 'up' && ii > 0) { var a = v.items[ii - 1]; v.items[ii - 1] = v.items[ii]; v.items[ii] = a; }
          else if (kind === 'down' && ii < v.items.length - 1) { var c = v.items[ii + 1]; v.items[ii + 1] = v.items[ii]; v.items[ii] = c; }
          refreshAdminKeepScroll();
        });
      });
      var addVer = $('#btnPnAddVer', box);
      if (addVer) addVer.addEventListener('click', function () {
        pnSyncFromDom(box);
        pnDraft.push({ tag: pnDraft.length ? '업데이트' : '최신 패치', title: '', items: [{ title: '', text: '' }] });
        refreshAdminKeepScroll();
      });
    } else {
      var ta = $('#pnTextArea', box);
      if (ta) ta.addEventListener('input', function () { pnDraft = textToNotes(ta.value); });
    }

    $('#btnPnMode', box).addEventListener('click', function () {
      if (pnMode === 'text') {
        pnDraft = textToNotes($('#pnTextArea', box).value);
        pnMode = 'form';
      } else {
        pnSyncFromDom(box);
        pnMode = 'text';
      }
      refreshAdminKeepScroll();
    });

    /* 저장/초기화는 모달에 한 번만 걸어 둔 이벤트 위임(bind)이 처리합니다 — 다시 그려져도 유지 */
    var saveBtn = $('#btnPnSave', box);
    if (saveBtn) saveBtn.disabled = false;
  }

  /** 📋 패치노트 저장 — Firebase 저장 → 서버 재조회 검증 → 화면 갱신 (실패 시 명확한 안내) */
  function savePatchNotesNow() {
    var body = modalBody;
    if (!body || !pnDraft) return;
    var box = $('#adminTabBody', body) || body;
    if (pnMode === 'text') {
      var ta = $('#pnTextArea', body);
      if (ta) pnDraft = textToNotes(ta.value);
    } else {
      pnSyncFromDom(box);
    }
    var clean = normalizePatchNotes(pnDraft);
    var msg = $('#pnMsg', body);
    if (!clean) {
      if (msg) msg.textContent = '저장할 내용이 없어요. 버전을 1개 이상, 항목 제목이나 설명을 입력해 주세요.';
      toast('저장할 내용이 없어요. (버전 1개 이상 · 제목/설명 입력)', 'warn');
      return;
    }
    if (msg) msg.textContent = '저장 중… (서버에 기록하고 다시 확인합니다)';
    var btn = $('[data-pn-save]', body);
    if (btn) btn.disabled = true;
    FB.put('/config/patchNotes', clean).then(function () {
      return FB.get('/config/patchNotes');       // ✅ 서버에 실제로 들어갔는지 재확인
    }).then(function (saved) {
      var norm = normalizePatchNotes(saved);
      if (!norm) throw new Error('verify-failed');
      patchNotesData = norm;
      pnDraft = pnClone(norm);
      pnMode = 'form';
      renderPatchNotes();
      refreshAdminKeepScroll();
      var m2 = $('#pnMsg') || $('#pnMsg', body);
      if (m2) niText(m2, '✅ 저장 완료 — 서버 /gacha/config/patchNotes 에 기록됐어요. (새로고침해도 유지)');
      toast('💾 패치노트를 저장했어요. 모든 사용자 화면에 즉시 반영됩니다.', 'gold');
    }, function (err) {
      console.warn('패치노트 저장 실패', err);
      var m2 = $('#pnMsg') || $('#pnMsg', body);
      if (m2) m2.textContent = '저장하지 못했어요. 서버 연결을 확인하고 다시 시도해 주세요.';
      toast('패치노트를 저장하지 못했어요. 다시 시도해 주세요.', 'warn');
    }).then(function () {
      var b2 = $('[data-pn-save]', modalBody);
      if (b2) b2.disabled = false;
    });
  }
  async function resetPatchNotesNow() {
    if (!(await appConfirm({ title: '패치노트 초기화', tone: 'danger', icon: ico('refresh'), message: '저장된 패치노트를 지우고 코드 기본값으로 되돌릴까요?', confirmLabel: '되돌리기', cancelLabel: '취소' }))) return;
    var msg = $('#pnMsg', modalBody);
    if (msg) msg.textContent = '초기화 중…';
    FB.del('/config/patchNotes').then(function () {
      return FB.get('/config/patchNotes');
    }).then(function (saved) {
      if (normalizePatchNotes(saved)) throw new Error('reset-failed');
      patchNotesData = null;
      pnDraft = pnClone(DEFAULT_PATCH_NOTES);
      pnMode = 'form';
      renderPatchNotes();
      refreshAdminKeepScroll();
      var m2 = $('#pnMsg');
      if (m2) niText(m2, '↩️ 기본값으로 초기화됐어요.');
      toast('↩️ 패치노트를 기본값으로 되돌렸어요.', 'gold');
    }, function () {
      var m2 = $('#pnMsg');
      if (m2) m2.textContent = '초기화하지 못했어요. 서버 연결을 확인해 주세요.';
    });
  }

  /* ── 이벤트 연결 ─────────────────────────────────────────────────────── */
  function bind() {
    $('#btnPull1').addEventListener('click', function () { pullFromCurrent(1); });
    $('#btnPull10').addEventListener('click', function () { pullFromCurrent(10); });
    var pullLogBtn = $('#btnPullLog');
    if (pullLogBtn) pullLogBtn.addEventListener('click', function () {
      if (!auth.user) { showGate(); return; }
      pullLogTab = (curBanner === 'supporter' || curBanner === 'supprerun') ? 'partner' : 'all';
      openModal('stats', ico('chart') + ' 뽑기 기록 · 통계', renderStats);
    });
    $('#tabPickup').addEventListener('click', function () { setBanner('pickup'); });
    var tabRerun = $('#tabRerun');
    if (tabRerun) tabRerun.addEventListener('click', function () { setBanner('rerun'); });
    $('#tabStandard').addEventListener('click', function () { setBanner('standard'); });
    var tabSup = $('#tabSupporter');
    if (tabSup) tabSup.addEventListener('click', function () { setBanner('supporter'); });
    var tabSupR = $('#tabSuppRerun');
    if (tabSupR) tabSupR.addEventListener('click', function () { setBanner('supprerun'); });
    var tabSpec = $('#tabSpecial');
    if (tabSpec) tabSpec.addEventListener('click', function () { setBanner('special'); });
    var tabSpecP = $('#tabSpecialPartner');
    if (tabSpecP) tabSpecP.addEventListener('click', function () { setBanner('specialpartner'); });
    $('#btnCharge').addEventListener('click', function () {
      if (!isOwner()) { toast('무료 충전은 Singmingee 계정 전용이에요. 충전 코드를 입력해 주세요.', 'warn'); return; }
      E.freeCharge(state);
      saveState();
      renderStatus();
      logActivity('freeCharge', '👑 무료 충전 · 🎫 +' + CFG.freeChargeTickets + ' · 🌌 +' + (CFG.freeChargeStdTickets != null ? CFG.freeChargeStdTickets : CFG.freeChargeTickets) + ' · 파트너 +' + (CFG.freeChargeStdTickets != null ? CFG.freeChargeStdTickets : CFG.freeChargeTickets) + ' · 스페셜 +' + (CFG.freeChargeSpecTickets != null ? CFG.freeChargeSpecTickets : CFG.freeChargeTickets) + ' · 은하옥 +' + fmt(CFG.freeChargeGems),
        { tickets: CFG.freeChargeTickets, stdTickets: (CFG.freeChargeStdTickets != null ? CFG.freeChargeStdTickets : CFG.freeChargeTickets), specialTickets: (CFG.freeChargeSpecTickets != null ? CFG.freeChargeSpecTickets : CFG.freeChargeTickets), gems: CFG.freeChargeGems });
      toast('무료 충전 완료 · 픽업 +' + CFG.freeChargeTickets + ' · 상시 +' + (CFG.freeChargeStdTickets != null ? CFG.freeChargeStdTickets : CFG.freeChargeTickets) + ' · 파트너 +' + (CFG.freeChargeStdTickets != null ? CFG.freeChargeStdTickets : CFG.freeChargeTickets) + ' · 스페셜 +' + (CFG.freeChargeSpecTickets != null ? CFG.freeChargeSpecTickets : CFG.freeChargeTickets) + ' · 은하옥 +' + fmt(CFG.freeChargeGems));
    });
    $('#btnRedeem').addEventListener('click', function () {
      if (!auth.user) { showGate(); return; }
      openModal('redeem', ico('coupon') + ' 충전 코드 입력', renderRedeem);
    });
    $('#btnCodes').addEventListener('click', function () { openAdmin('codes'); });
    $('#btnCardEdit').addEventListener('click', function () { openAdmin('cards'); });
    $('#btnAdmin').addEventListener('click', function () { openAdmin('cards'); });
    var usersLogBtn = $('#btnUsersLog');
    if (usersLogBtn) usersLogBtn.addEventListener('click', function () { openUserLog(); });
    var mailBtn = $('#btnMail');
    if (mailBtn) mailBtn.addEventListener('click', function () { openMailbox(); });
    var enhBtn = $('#btnEnhance');
    if (enhBtn) enhBtn.addEventListener('click', function () { openModal('collection', ico('book') + ' 도감 · 보유 현황', renderCollection); });
    var enhWide = $('#btnEnhanceWide');
    if (enhWide) enhWide.addEventListener('click', function () { openEnhance('enhance'); });
    var capBtn = $('#btnCapEnhance');
    if (capBtn) capBtn.addEventListener('click', function () { openEnhance('enhance'); });
    var patchEditBtn = $('#btnPatchEdit');
    if (patchEditBtn) patchEditBtn.addEventListener('click', function () { openAdmin('patchnotes'); });
    $('#btnExchange').addEventListener('click', function () {
      if (!auth.user) { showGate(); return; }
      openWallet('exchange', exKind);
    });
    var shopBtn = $('#btnShop');
    if (shopBtn) shopBtn.addEventListener('click', function () { openShop('ember'); });
    var pillEm = $('#pillEmbers');
    if (pillEm) pillEm.addEventListener('click', function () { openShop('ember'); });
    var pillStar = $('#pillStarlight');
    if (pillStar) pillStar.addEventListener('click', function () { openShop('star'); });
    /* 💰 재화 알약 클릭 — 은하옥→티켓 교환 + 충전 코드 입력 모달 */
    var pillT = $('#pillTickets');
    if (pillT) pillT.addEventListener('click', function () { openWallet('exchange', 'pickup'); });
    var pillS = $('#pillStdTickets');
    if (pillS) pillS.addEventListener('click', function () { openWallet('exchange', 'standard'); });
    var pillSup = $('#pillSuppTickets');
    if (pillSup) pillSup.addEventListener('click', function () { openWallet('exchange', 'supporter'); });
    var pillSpec = $('#pillSpecTickets');
    if (pillSpec) pillSpec.addEventListener('click', function () { openWallet('exchange', 'special'); });
    var pillG = $('#pillGems');
    if (pillG) pillG.addEventListener('click', function () { openWallet('exchange', exKind); });
    var pillSt = $('#pillStamina');
    if (pillSt) pillSt.addEventListener('click', function () {
      if (!auth.user) { showGate(); return; }
      if (window.Sound) window.Sound.ui('open');
      openModal('earn', ico('sword') + ' 배틀 · 모험', renderEarn);
    });

    $('#btnSkip').addEventListener('click', function () { Summon.skip(); });
    $('#summon').addEventListener('click', function (ev) {
      if (ev.target && ev.target.closest && ev.target.closest('#btnSkip')) return;
      if (Summon.isReady()) Summon.accept();
    });
    $('#summon').addEventListener('pointerdown', function (ev) {
      if (ev.target && ev.target.closest && ev.target.closest('#btnSkip')) return;
      if (Summon.isReady()) Summon.accept();
    });
    /* 🃏 결과 그리드 — 카드를 눌러서/키보드로 뒤집어 공개 */
    $('#resultsGrid').addEventListener('click', function (ev) {
      var w = ev.target && ev.target.closest ? ev.target.closest('.rcard') : null;
      if (w) flipResultCard(w);
    });
    $('#resultsGrid').addEventListener('keydown', function (ev) {
      if (ev.key !== 'Enter' && ev.key !== ' ' && ev.key !== 'Spacebar') return;
      var w = ev.target && ev.target.closest ? ev.target.closest('.rcard') : null;
      if (!w) return;
      ev.preventDefault();
      flipResultCard(w);
    });
    $('#btnCloseResults').addEventListener('click', closeResults);
    /* 🃏 한 장씩 단독 공개 — 카드 클릭 = 뒤집기, 그 뒤 탭 = 다음 카드 */
    var soloSlot = $('#soloSlot');
    if (soloSlot) soloSlot.addEventListener('click', function (ev) {
      ev.stopPropagation();
      soloAdvance();          // 카드는 자동으로 뒤집히고, 클릭은 다음 카드로
    });
    var soloStage = $('#soloStage');
    if (soloStage) soloStage.addEventListener('click', function (ev) {
      if (ev.target && ev.target.closest &&
        (ev.target.closest('#soloSlot') || ev.target.closest('#btnSoloNext') || ev.target.closest('#btnSoloSkip2'))) return;
      soloAdvance();
    });
    var soloNextBtn = $('#btnSoloNext');
    if (soloNextBtn) soloNextBtn.addEventListener('click', function (ev) { ev.stopPropagation(); soloAdvance(); });
    var soloSkipBtn = $('#btnSoloSkip2');
    if (soloSkipBtn) soloSkipBtn.addEventListener('click', function (ev) { ev.stopPropagation(); enterSummary(); });
    /* 🃏 SSS+ 풀스크린 시네마틱 — 감상 완료 / SKIP / 빈 곳 누르기 */
    var scGoBtn = $('#scGo');
    if (scGoBtn) scGoBtn.addEventListener('click', function (ev) { ev.stopPropagation(); closeSsspCinema(); });
    var scSkipBtn = $('#scSkip');
    if (scSkipBtn) scSkipBtn.addEventListener('click', function (ev) { ev.stopPropagation(); closeSsspCinema({ skipRest: true }); });
    var cinemaEl = $('#ssspCinema');
    if (cinemaEl) cinemaEl.addEventListener('click', function (ev) {
      var t = ev.target;
      if (t && t.closest && (t.closest('#scGo') || t.closest('#scSkip') || t.closest('.sc-cardwrap'))) return;
      if (!cinemaEl.classList.contains('is-ready')) return;
      closeSsspCinema();
    });
    /* ✨ ★5 풀스크린 시네마틱 — 감상 완료 / SKIP / 빈 곳 누르기 */
    var fcGoBtn = $('#fcGo');
    if (fcGoBtn) fcGoBtn.addEventListener('click', function (ev) { ev.stopPropagation(); closeSsspCinema(); });
    var fcSkipBtn = $('#fcSkip');
    if (fcSkipBtn) fcSkipBtn.addEventListener('click', function (ev) { ev.stopPropagation(); closeSsspCinema({ skipRest: true }); });
    var fiveEl = $('#fiveCinema');
    if (fiveEl) fiveEl.addEventListener('click', function (ev) {
      var t = ev.target;
      if (t && t.closest && (t.closest('#fcGo') || t.closest('#fcSkip') || t.closest('.fc-cardwrap'))) return;
      if (!fiveEl.classList.contains('is-ready')) return;
      closeSsspCinema();
    });
    $('#btnBrag').addEventListener('click', doBrag);
    $('#btnEarn').addEventListener('click', function () { openModal('earn', ico('sword') + ' 배틀 · 모험', renderEarn); });
    var guideBtn = $('#btnGuide');
    if (guideBtn) guideBtn.addEventListener('click', function () { startTour({ force: true }); });
    $('#btnLogout').addEventListener('click', logout);
    bindUpdateChecker();
    var setBtn = $('#btnSettings');
    if (setBtn) setBtn.addEventListener('click', function (ev) { ev.preventDefault(); openSettings(); });
    bindHomeNav();
    bindTitleScreen();
    /* 📋 패치노트 저장/초기화 — 다시 그려져도 살아남는 위임 방식 */
    modalBody.addEventListener('click', function (ev) {
      var t = ev.target;
      if (!t || !t.closest) return;
      if (t.closest('[data-pn-save]')) { savePatchNotesNow(); return; }
      if (t.closest('[data-pn-reset]')) { resetPatchNotesNow(); return; }
    });
    $('#btnPullAgain').addEventListener('click', function () {
      var n = lastPullCount;
      closeResults();
      setTimeout(function () { pullFromCurrent(n); }, 120);
    });

    $$('[data-open]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (!auth.user) { showGate(); return; }
        var id = b.dataset.open;
        if (id === 'rates') openModal('rates', '? 뽑기 확률 · 천장 규칙', renderRates);
        else if (id === 'collection') openModal('collection', ico('book') + ' 도감 · 보유 현황', renderCollection);
        else if (id === 'roster') openModal('roster', ico('card') + ' 보유 카드 · 육성', renderRoster, { full: true });
        else if (id === 'stats') openModal('stats', ico('chart') + ' 뽑기 기록 · 통계', renderStats);
        else if (id === 'ach') openModal('ach', ico('medal') + ' 업적', renderAchievements);
        else if (id === 'profile') openModal('profile', ico('user') + ' 내 프로필', renderProfile);
        else if (id === 'friends') { social.loaded = false; openModal('friends', ico('users') + ' 친구', renderFriends); }
        else if (id === 'brags') { brags = null; openModal('brags', ico('trophy') + ' 친구 자랑 피드', renderBrags); }
        else if (id === 'party') { if (window.GachaParty) GachaParty.open(); }
        else if (id === 'earn') openModal('earn', ico('sword') + ' 배틀 · 모험', renderEarn);
        else if (id === 'adventure') openModal('adventure', ico('map') + ' 모험 — 스토리 · 던전 · 보스 레이드', renderAdventure);
        else if (id === 'attendance') openAttendance();
        else if (id === 'leaderboard') openLeaderboard();
        else if (id === 'bug') openBugReport();
      });
    });

    document.addEventListener('keydown', function (ev) {
      var tourEl = $('#tutOverlay');
      if (tourEl && !tourEl.hidden) {
        if (ev.key === 'Escape') { ev.preventDefault(); endTour(true, false); return; }
        if (ev.key === 'ArrowRight') { ev.preventDefault(); if (tourIdx < TOUR_STEPS.length - 1) { tourIdx += 1; renderTour(); } return; }
        if (ev.key === 'ArrowLeft') { ev.preventDefault(); if (tourIdx > 0) { tourIdx -= 1; renderTour(); } return; }
      }
      if (ev.key === 'Escape') {
        if (!$('#summon').hidden) { Summon.skip(); return; }
        if (cinemaNow) { ev.preventDefault(); closeSsspCinema(); return; }
        if (soloState && !$('#results').hidden) { ev.preventDefault(); enterSummary(); return; }
        if (!$('#results').hidden) {
          /* 🃏 아직 안 뒤집은 카드가 있으면 닫지 않고 안내 */
          if (revealState && revealState.count < revealState.total) {
            ev.preventDefault();
            nudgeClosedCards();
            return;
          }
          closeResults(); return;
        }
        if (!modalRoot.hidden) { closeModal(); return; }
      }
      // 소환 클라이맥스: Space / Enter 로 "소환 열기"
      if (!$('#summon').hidden && (ev.key === ' ' || ev.key === 'Enter')) {
        if (Summon.isReady()) { ev.preventDefault(); Summon.accept(); return; }
      }
      // 🃏 단독 공개: Space / Enter / → 다음 카드(또는 뒤집기), Escape 는 요약으로
      if (soloState && !$('#results').hidden && !cinemaNow) {
        if (ev.key === ' ' || ev.key === 'Enter' || ev.key === 'ArrowRight') { ev.preventDefault(); soloAdvance(); return; }
      }
      // SSS+ / ★5 시네마틱: Space / Enter 로 감상 마치고 계속
      if (cinemaNow && (ev.key === ' ' || ev.key === 'Enter')) {
        var cineEl = $(cinemaNow.kind === 'five' ? '#fiveCinema' : '#ssspCinema');
        if (cineEl && cineEl.classList.contains('is-ready')) { ev.preventDefault(); closeSsspCinema(); return; }
      }
    });
  }

  /* ════════════════════════════════════════════════════════════════════
   *  🏠 홈 로비 ↔ 🌠 도약(뽑기) 화면 전환
   *   · 타이틀 → 홈 로비 → (🌠 도약 버튼) → 지금의 뽑기 화면
   * ==================================================================== */
  var curScreen = 'home';
  function setScreen(name, opts) {
    var want = (name === 'warp') ? 'warp' : 'home';
    curScreen = want;
    var homeEl = $('#homeScreen'), mainEl = $('#mainLayout');
    if (homeEl) homeEl.hidden = (want !== 'home');
    if (mainEl) mainEl.hidden = (want !== 'warp');
    document.body.classList.toggle('home-on', want === 'home');
    document.body.classList.toggle('warp-on', want === 'warp');
    if (want === 'home') renderHome();
    else { renderStatus(); renderBannerTimer(); }
    updateDealWidget();
    if (!(opts && opts.keepScroll)) { try { window.scrollTo(0, 0); } catch (e) {} }
    syncMainBgm();     /* 화면 이동 시 BGM 전환 (홈 → 도약 특수 배너 포함) */
  }
  function showHome() { setScreen('home'); }
  function showWarp(banner) {
    if (banner) setBanner(banner);
    setScreen('warp');
    try { document.body.classList.remove('home-on'); } catch (e) {}
  }

  /** 홈 로비의 카드 문구 · 재화 갱신 */
  function renderHome() {
    if (!auth.user) return;
    var nick = myNick() || auth.user.nick || auth.user.id;
    var eNick = $('#hNick'); if (eNick) eNick.textContent = nick;
    syncHomeMoney();
    updateStaminaUI();
    updatePickupUpBadge();
    renderHomeProfileBtn();

    /* 🌠 도약 카드 — 현재 픽업(더블 픽업이면 2명) + 티켓 */
    var feat = null;
    try { feat = E.pickupCard(); } catch (e) { feat = null; }
    var featList = [];
    try { featList = (E.pickupList ? E.pickupList() : []).filter(Boolean); } catch (e) { featList = []; }
    if (!featList.length && feat) featList = [feat];
    var isDoubleHome = featList.length > 1;
    if (isDoubleHome) feat = featList[0];
    /* ⏳ 실제 픽업 설정을 아직 못 받았으면 기본 픽업 카드(안경 쓴 천재 마법사)를 그리지 않고
     *    스켈레톤을 보여 준 뒤, 설정이 오면 한 번에 실제 픽업으로 그립니다 (깜빡임 제거) */
    var lbPending = !PICKUP_READY;
    var fArt = $('#hFeatureArt'), fName = $('#hFeatureName'), fSub = $('#hFeatureSub');
    var fBox = $('#hFeature');
    if (fBox) fBox.classList.toggle('is-loading', lbPending);
    if (fArt) {
      fArt.innerHTML = '';
      fArt.classList.toggle('is-double', isDoubleHome);
      if (lbPending) fArt.innerHTML = '<span class="hf-skel" aria-hidden="true"><i></i><b></b></span>';
      else if (isDoubleHome) {
        featList.forEach(function (c) {
          var mini = document.createElement('span');
          mini.className = 'hf-duo' + ((feat && feat.id === c.id) ? ' is-on' : '');
          mini.appendChild(buildCard(c, { locked: false }));
          fArt.appendChild(mini);
        });
      } else if (feat) fArt.appendChild(buildCard(feat, { locked: false }));
    }
    if (fName) fName.textContent = lbPending ? '픽업 불러오는 중…'
      : (isDoubleHome ? featList.map(function (c) { return c.name; }).join(' & ') : (feat ? feat.name : '진행 중인 픽업이 없어요'));
    if (fSub) fSub.textContent = lbPending ? '지금 열려 있는 픽업을 확인하고 있어요'
      : (isDoubleHome
        ? '⭐⭐ 더블 픽업 · 도약에서 뽑을 캐릭터 선택 · 74뽑 UP · ' + CFG.hardPity + '뽑 확정'
        : (feat ? ((feat.title || '') + ' · 74뽑 확률 UP · ' + CFG.hardPity + '뽑 확정') : '관리자가 픽업 캐릭터를 지정하면 여기에 보여요'));
    var wSub = $('#hWarpSub');
    if (wSub) wSub.innerHTML = ico('pickup') + ' ' + esc(lbPending ? '픽업 확인 중…'
      : (isDoubleHome ? (featList.map(function (c) { return c.name; }).join(' & ')) : (feat ? feat.name : '메인 픽업'))) + ' · ' + PICK_ICON + ' ' + fmt(state.tickets) + ' / ' + STD_ICON + ' ' + fmt(state.stdTickets || 0);

    /* 🎮 돈 벌기 */
    var earnSub = $('#hEarnSub');
    if (earnSub) earnSub.innerHTML = ico('sword') + ' 카드 배틀 · ' + ico('map') + ' 모험 — ' + ico('stamina') + ' 번개 <b data-stamina-cur>' + staminaLabel() + '</b> · 은하옥 <b>' + fmt(state.gems || 0) + '</b>';

    /* 🗺️ 모험 */
    var advSub = $('#hAdvSub');
    if (advSub) {
      var ast = (state.adventure && typeof state.adventure === 'object') ? state.adventure : {};
      var storyDone = Object.keys(ast.storyCleared || {}).length;
      var daily = ast.dungeonDaily || {};
      var todayKey = kstDayKey();
      var dunLeft = Math.max(0, 3 - (daily.day === todayKey ? (Number(daily.used) || 0) : 0));
      var nowTs = Date.now();
      var raidList = (window.GachaAdventure && GachaAdventure.raids) ? GachaAdventure.raids() : [];
      var raidReady = 0;
      raidList.forEach(function (r) {
        var st = (ast.bossRaids || {})[r.id] || {};
        if (!st.clearedAt || nowTs >= (Number(st.clearedAt) || 0) + 604800000) raidReady += 1;
      });
      var storyTotal = (window.GachaAdventure && GachaAdventure.storyTotal) ? GachaAdventure.storyTotal() : 24;
      advSub.innerHTML = ico('book') + ' 스토리 <b>' + storyDone + '/' + storyTotal + '</b> · ' + ico('tower') + ' 던전 <b>' + dunLeft + '/3</b> · ' + ico('dragon') + ' 레이드 <b>' + raidReady + '/' + (raidList.length || 10) + '</b>';
    }

    /* 🛡️ 파티 */
    var pSub = $('#hPartySub');
    if (pSub) {
      var ids = [];
      try { ids = (window.GachaParty && GachaParty.ids) ? GachaParty.ids(state) : []; } catch (e) { ids = []; }
      var lead = ids.length ? E.BY_ID[ids[0]] : null;
      pSub.innerHTML = ids.length ? '리더 <b>' + esc(lead ? lead.name : '-') + '</b> · ' + ids.length + '/4 편성' : '아직 비어 있어요 · ' + ico('sparkle') + ' 자동 편성으로 시작';
    }

    /* 🎴 보유 카드 · 육성 */
    var rSub = $('#hRosterSub');
    if (rSub) rSub.innerHTML = rosterSubText();

    /* 📖 도감 · 강화 */
    var cSub = $('#hCollSub');
    if (cSub) {
      var kinds = 0, maxLv = 0;
      E.POOL.forEach(function (c) {
        if (c.deleted || !ownedCount(c.id)) return;
        kinds += 1;
        if (cardLv(c.id) > maxLv) maxLv = cardLv(c.id);
      });
      cSub.innerHTML = '보유 <b>' + fmt(kinds) + '종</b> · 최고 Lv.<b>' + fmt(maxLv || 1) + '</b> · ' + ico('bolt') + ' 강화 대기 <b>' + fmt(enhanceableCount()) + '</b>종';
    }

    /* 🛍️ 상점 */
    var sSub = $('#hShopSub');
    if (sSub) sSub.innerHTML = EMB_ICON + ' ' + fmt(state.embers || 0) + ' · ' + STAR_ICON + ' ' + fmt(state.starlight || 0) + ' · ' + ico('fire') + ' 오늘의 특가 진행 중';

    /* 📅 출석 */
    var aSub = $('#hAttSub'), aInfo = attInfo();
    if (aSub) aSub.innerHTML = aInfo.claimedToday
      ? '오늘 완료 · 연속 <b>' + fmt(aInfo.streak) + '일</b> · 내일 또 만나요'
      : '<b>' + aInfo.dayIdx + '일차</b> 보상 <b><i class="jade" aria-hidden="true"></i> +' + fmt(aInfo.reward) + '</b> · <b>' + ico('stamina') + ' +' + fmt(aInfo.stamina) + '</b> 받기';
    updateAttDot();

    /* 🎖️ 배틀패스 */
    var bpSub = $('#hBpSub');
    if (bpSub) {
      var bpCur = bpLevel(), bpReady = bpClaimable().length, bpMs = bpReadyMissionCount();
      bpSub.innerHTML = 'Lv.<b>' + bpCur + '</b> / ' + BP_MAX_LEVEL +
        (bpPremiumOwned() ? ' · ' + ico('crown') + ' 성운 프리미엄' : '') +
        (bpReady ? ' · 받을 보상 <b>' + fmt(bpReady) + '개</b>' : (bpMs ? ' · 완료 미션 <b>' + fmt(bpMs) + '개</b>' : ' · 미션으로 EXP 모으기'));
    }
    updateBpDot();

    /* 🏅 커뮤니티 */
    var mSub = $('#hCommSub');
    if (mSub) {
      var pend = mailPendingCount();
      mSub.innerHTML = ico('medal') + ' 업적 ' + fmt(achClaimable()) + '개 수령 대기 · ' + ico('users') + ' 친구 신청 ' + fmt(incomingList().length) + ' · ' + ico('mailbox') + ' 우편 ' + fmt(pend);
    }

    /* 🔥 오늘의 특가 로테이션 위젯 · 🟢 접속자 */
    updateDealWidget();
    renderPresenceBadge();
    scheduleHomeGridLayout();
  }

  /* 🧱 홈 로비 메이슨리 배치 -------------------------------------------------
   *  2열 그리드에서 옆카드 높이에 맞춰 늘어나거나 아래에 텅 빈 칸이 남던 문제를
   *  없애기 위해, 카드마다 자기 내용 높이만큼(8px 격자)만 차지하도록 행 범위를 잡고
   *  빈 칸에는 다음 카드가 채워지게(dense) 배치합니다. 1열(휴대폰)에서는 그대로 둡니다. */
  var homeGridRAF = 0;
  function layoutHomeGrid() {
    var grid = document.querySelector('#homeScreen .home-grid');
    if (!grid || !grid.getClientRects().length) return;      // 홈이 가려져 있으면 건너뜀
    var cards = grid.querySelectorAll('.home-card');
    if (!cards.length) return;
    var cs = getComputedStyle(grid);
    var cols = (cs.gridTemplateColumns || '').trim().split(/\s+/).filter(Boolean);
    var twoCol = cols.length > 1;
    var gap = parseFloat(cs.rowGap) || 12;
    if (!twoCol) {
      grid.style.gridAutoRows = ''; grid.style.gridAutoFlow = ''; grid.style.rowGap = '';
      cards.forEach(function (c) { c.style.gridRowEnd = ''; c.style.marginBottom = ''; });
      return;
    }
    var unit = 8;
    /* 행 간격은 gap 대신 카드 아래 여백으로 줍니다 (행 단위를 작게 유지해 빈 칸을 최소화) */
    grid.style.gridAutoRows = unit + 'px';
    grid.style.gridAutoFlow = 'row dense';
    grid.style.rowGap = '0px';
    cards.forEach(function (c) {
      c.style.gridRowEnd = '';
      c.style.marginBottom = gap + 'px';
      var h = c.getBoundingClientRect().height;
      if (!h) return;
      c.style.gridRowEnd = 'span ' + Math.max(1, Math.ceil((h + gap) / unit));
    });
  }
  function scheduleHomeGridLayout() {
    if (homeGridRAF) return;
    homeGridRAF = requestAnimationFrame(function () { homeGridRAF = 0; layoutHomeGrid(); });
  }
  window.addEventListener('resize', function () { if (curScreen === 'home') scheduleHomeGridLayout(); });
  window.addEventListener('load', function () { scheduleHomeGridLayout(); });
  if (document.fonts && document.fonts.ready) { try { document.fonts.ready.then(scheduleHomeGridLayout); } catch (e) {} }
  /** 홈 로비 재화 알약 동기화 */
  function syncHomeMoney() {
    var map = [['#hTickets', state.tickets], ['#hStdTickets', state.stdTickets || 0], ['#hSuppTickets', state.suppTickets || 0], ['#hEmbers', state.embers || 0], ['#hStarlight', state.starlight || 0], ['#hGems', state.gems || 0]];
    map.forEach(function (p) { var el = $(p[0]); if (el) el.textContent = fmt(p[1]); });
    var cap = $('#hCap');
    if (cap) cap.textContent = fmt(ownedTotal());
  }
  function renderHomeBadges() { if (auth.user && curScreen === 'home') renderHome(); }

  /* 🔗 공유 — 게임 주소(서버 주소) 복사 · Web Share */
  function gameShareUrl() {
    try {
      if (location.protocol === 'http:' || location.protocol === 'https:') return location.origin + location.pathname;
    } catch (e) {}
    return 'https://singmingee.github.io/gacha-game/';
  }
  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve, reject) {
      try {
        var ta = document.createElement('textarea');
        ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select();
        var ok = document.execCommand('copy');
        document.body.removeChild(ta);
        ok ? resolve() : reject(new Error('copy failed'));
      } catch (e) { reject(e); }
    });
  }
  function copyGameUrl() {
    var url = gameShareUrl();
    copyText(url).then(function () {
      if (window.Sound && window.Sound.ui) window.Sound.ui('gold');
      toast('✅ 서버 주소가 복사되었습니다! 친구에게 붙여넣기 해 보세요 — ' + url, 'gold');
    }, function () {
      appPrompt({
        title: '친구에게 보낼 주소', icon: ico('link'),
        message: '아래 주소를 길게 눌러 복사해 친구에게 보내 주세요.',
        value: url, confirmLabel: '다시 복사', cancelLabel: '닫기'
      }).then(function (v) {
        if (v == null) return;
        copyText(url).then(function () {
          if (window.Sound && window.Sound.ui) window.Sound.ui('gold');
          toast('✅ 서버 주소가 복사되었습니다! 친구에게 붙여넣기 해 보세요 — ' + url, 'gold');
        }, function () {
          toast('주소를 길게 눌러 직접 복사해 주세요.', 'warn');
        });
      });
    });
  }

  /** 홈 로비 버튼 연결 (init 에서 1회) */
  function bindHomeNav() {
    var go = $('#homeWarp'); if (go) go.addEventListener('click', function () { if (window.Sound) window.Sound.ui('open'); showWarp('pickup'); });
    var fgo = $('#hFeatureGo'); if (fgo) fgo.addEventListener('click', function () { if (window.Sound) window.Sound.ui('open'); showWarp('pickup'); });
    var shop = $('#homeShop'); if (shop) shop.addEventListener('click', function () { openShop('ember'); });
    var hs = $('#hPillSuppTickets'); if (hs) hs.addEventListener('click', function () { openWallet('exchange', 'supporter'); });
    var hst = $('#hPillStamina'); if (hst) hst.addEventListener('click', function () {
      if (!auth.user) { showGate(); return; }
      if (window.Sound) window.Sound.ui('open');
      openModal('earn', ico('sword') + ' 배틀 · 모험', renderEarn);
    });
    var bpass = $('#btnHomeBpass'); if (bpass) bpass.addEventListener('click', function () { if (!auth.user) { showGate(); return; } if (window.Sound) window.Sound.ui('open'); openBattlePass(); });
    var coupon = $('#homeCoupon'); if (coupon) coupon.addEventListener('click', function () { if (!auth.user) { showGate(); return; } if (window.Sound) window.Sound.ui('open'); openShop('code'); });
    var tour = $('#homeTour'); if (tour) tour.addEventListener('click', function () { if (!auth.user) { showGate(); return; } if (window.Sound) window.Sound.ui('open'); startTour({ force: true }); });
    var pbadge = $('#presenceBadge');
    if (pbadge) pbadge.addEventListener('click', function () {
      if (!auth.user) { showGate(); return; }
      presencePoll();
      openModal('online', ico('online') + ' 실시간 접속자', renderOnline);
    });
    var dfBody = $('#dfBody');
    if (dfBody) dfBody.addEventListener('click', function () {
      if (!auth.user) { showGate(); return; }
      if (window.Sound) window.Sound.ui('open');
      openShop('ember');
    });
    var laClose = $('#liveAnnClose');
    if (laClose) laClose.addEventListener('click', function () {
      clearTimeout(liveAnn.timer);
      var el = $('#liveAnn');
      if (el) { el.hidden = true; el.classList.add('is-out'); }
      liveAnn.busy = false;
      liveAnnNext();
    });
    var att = $('#homeAttend'); if (att) att.addEventListener('click', function () { openAttendance(); });
    /* 🔗 친구에게 공유 — 서버 주소 복사 + Web Share */
    var shareUrlEl = $('#homeShareUrl');
    if (shareUrlEl) shareUrlEl.textContent = gameShareUrl().replace(/^https?:\/\//, '');
    var copyBtn = $('#homeCopyLink');
    if (copyBtn) copyBtn.addEventListener('click', function () { copyGameUrl(); });
    var shareBtn = $('#homeShare');
    if (shareBtn) shareBtn.addEventListener('click', function () {
      var url = gameShareUrl();
      if (navigator.share) {
        navigator.share({ title: 'NEBULA GACHA · 성운 뽑기', text: '성운 뽑기 카드 게임 — 같이 해요! ✦', url: url })
          .catch(function () { copyGameUrl(); });
      } else {
        copyGameUrl();
        toast('이 브라우저는 공유 창을 지원하지 않아 주소를 복사했어요.', 'gold');
      }
    });
    var advCard = $('#homeAdventure');
    if (advCard) advCard.addEventListener('click', function () {
      if (!auth.user) { showGate(); return; }
      if (window.Sound) window.Sound.ui('open');
      openModal('adventure', ico('map') + ' 모험 — 스토리 · 던전 · 보스 레이드', renderAdventure);
    });
    $$('[data-adv-go]').forEach(function (b) {
      b.addEventListener('click', function (ev) {
        ev.stopPropagation();
        if (!auth.user) { showGate(); return; }
        if (window.Sound) window.Sound.ui('open');
        var m = b.getAttribute('data-adv-go');
        openModal('adventure', ico('map') + ' 모험 — 스토리 · 던전 · 보스 레이드', function (body) {
          renderAdventure(body);
          if (window.GachaAdventure) GachaAdventure.setMode(m);
        });
      });
    });
    var attNav = $('#btnHomeAttend'); if (attNav) attNav.addEventListener('click', function () { openAttendance(); });
    var hb = $('#btnHome'); if (hb) hb.addEventListener('click', function () { if (!auth.user) { showGate(); return; } showHome(); });
    var prof = $('#userChip');
    if (prof) prof.addEventListener('click', function (ev) {
      if (ev.target && ev.target.closest && ev.target.closest('#btnLogout')) return;
      if (!auth.user) { showGate(); return; }
      openModal('profile', ico('user') + ' 내 프로필', renderProfile);
    });
    var hprof = $('#homeProfileBtn');
    if (hprof) hprof.addEventListener('click', function () {
      if (!auth.user) { showGate(); return; }
      if (window.Sound) window.Sound.ui('open');
      openModal('profile', ico('user') + ' 내 프로필', renderProfile);
    });
  }

  /* ════════════════════════════════════════════════════════════════════
   *  👤 내 프로필 — 닉네임 · 아바타(보유 카드/이니셜) · 한줄 소개
   *   · state.profile 에 저장 + /gacha/profiles/{id} 로 공개 동기화
   *   · 상단 계정 칩 · 친구 목록 · 자랑 피드 · 친구 대결 화면에 함께 반영
   * ==================================================================== */
  var AVATAR_COLORS = ['#ff6fb5', '#ffd166', '#7b6cff', '#5ce1b9', '#66c2ff', '#ff8f6f'];
  var PROFILES = {};              // /gacha/profiles 캐시 { id: { nick, avatar, bio, t } }
  var PROFILES_LOADED = false;

  function myProfile() {
    if (!state.profile || typeof state.profile !== 'object') {
      state.profile = { nick: '', avatar: { type: 'initial', cardId: '', color: '' }, bio: '', updatedAt: 0 };
    }
    if (!state.profile.avatar || typeof state.profile.avatar !== 'object') state.profile.avatar = { type: 'initial', cardId: '', color: '' };
    return state.profile;
  }
  function myNick() {
    var p = myProfile();
    return (p.nick && p.nick.trim()) ? p.nick : ((auth.user && auth.user.nick) || '');
  }
  /** 다른 유저의 공개 프로필 — 없으면 친구 기록의 닉네임으로 폴백 */
  function profileOf(uid, fallbackNick) {
    if (auth.user && uid === auth.user.id) return myProfile();
    var p = PROFILES[uid];
    if (p && typeof p === 'object') return p;
    return { nick: fallbackNick || uid, avatar: null, bio: '' };
  }
  function profileNick(uid, fallback) {
    var p = profileOf(uid, fallback);
    return (p && p.nick) || fallback || uid || '?';
  }
  /** 아바타 HTML — 아바타 설정값(닉네임 · {type,cardId,color})으로 그림 */
  function avatarSpecHtml(nick, av, extraCls, frameId) {
    nick = String(nick || '?');
    av = av || {};
    var color = (av && av.color) || '';
    var card = (av && av.type === 'card' && av.cardId && E.BY_ID[av.cardId]) ? E.BY_ID[av.cardId] : null;
    var src = '';
    if (card && card.mediaType !== 'video') {
      var srcs = artSources(card);
      src = (srcs && srcs[0]) || '';
    }
    var fr = '';
    if (frameId && ncOn('titlesFrames') && window.NebulaNewContent) fr = window.NebulaNewContent.frameClass(frameId);
    var cls = 'avatar' + (extraCls ? ' ' + extraCls : '') + (src ? ' has-art' : '') + (fr ? ' ' + fr : '');
    var style = '--ac:' + (color || (card ? META[card.grade].color : AVATAR_COLORS[0])) + ';';
    if (src) style += 'background-image:url(&quot;' + String(src).replace(/"/g, '%22') + '&quot;);';
    return '<span class="' + cls + '" style="' + style + '" title="' + esc(nick) + '">' +
      (src ? '<img src="' + esc(src) + '" alt="" loading="lazy" onerror="this.remove()" />' : '') +
      '<b>' + esc(nick.slice(0, 1) || '?') + '</b></span>';
  }
  function avatarHtml(uid, fallbackNick, extraCls) {
    var p = profileOf(uid, fallbackNick);
    return avatarSpecHtml(profileNick(uid, fallbackNick), (p && p.avatar) || null, extraCls, (p && p.frame) || '');
  }
  /** /gacha/profiles 전체를 한 번에 읽어 친구 · 자랑 피드에 최신 닉네임/아바타를 반영 */
  function loadProfiles(force) {
    if (PROFILES_LOADED && !force) return Promise.resolve(PROFILES);
    return FB.get('/profiles').then(function (map) {
      PROFILES = (map && typeof map === 'object' && !Array.isArray(map)) ? map : {};
      PROFILES_LOADED = true;
      return PROFILES;
    }, function () { PROFILES_LOADED = true; return PROFILES; });
  }
  /** 내 프로필을 서버에 공개 — alsoAccount 면 계정 닉네임도 함께 갱신 */
  function publishProfile(alsoAccount) {
    if (!auth.user) return Promise.resolve();
    var p = myProfile();
    var nick = myNick();
    var rec = { nick: nick, avatar: p.avatar || { type: 'initial' }, bio: p.bio || '', title: p.title || '', frame: p.frame || '', t: Date.now(), lb: lbSummary(state) };
    PROFILES[auth.user.id] = rec;
    var jobs = [FB.put('/profiles/' + encodeURIComponent(auth.user.id), rec).catch(function () {})];
    if (alsoAccount) jobs.push(FB.patchUser(auth.user.id, { nick: nick }).catch(function () {}));
    return Promise.all(jobs);
  }

  /* ── ✏️ 프로필 편집 모달 ─────────────────────────────────────────── */
  var profDraft = null;
  function openProfileEdit() {
    if (!auth.user) { showGate(); return; }
    var p = myProfile();
    profDraft = {
      nick: myNick(),
      bio: p.bio || '',
      title: p.title || '',
      frame: p.frame || '',
      avatar: {
        type: (p.avatar && p.avatar.type === 'card') ? 'card' : 'initial',
        cardId: (p.avatar && p.avatar.cardId) || '',
        color: (p.avatar && p.avatar.color) || AVATAR_COLORS[0]
      }
    };
    openModal('profileEdit', ico('edit') + ' 내 프로필 편집', renderProfileEdit);
  }
  function myCardsForAvatar() {
    return E.POOL.filter(function (c) { return !c.deleted && ownedCount(c.id) > 0; })
      .sort(function (a, b) {
        return rank(b.grade) - rank(a.grade) || String(a.name).localeCompare(String(b.name));
      });
  }
  function renderProfileEdit(body) {
    if (!auth.user || !profDraft) return;
    var d = profDraft;
    var cards = myCardsForAvatar();
    var isCard = d.avatar.type === 'card';
    var cardHtml = isCard ? (
      cards.length
        ? '<div class="pe-cards">' + cards.map(function (c) {
            var on = d.avatar.cardId === c.id;
            return '<button class="pe-card' + (on ? ' is-on' : '') + '" type="button" data-avcard="' + esc(c.id) + '">' +
              thumbHtml(c) + '<b>' + esc(c.name) + '</b><i>' + esc(c.grade) + (on ? ' · 선택됨' : '') + '</i></button>';
          }).join('') + '</div>'
        : '<p class="empty-note">아직 보유한 카드가 없어요 — 먼저 뽑기를 해 보세요! (이니셜 아바타는 바로 쓸 수 있어요)</p>'
    ) : (
      '<div class="pe-colors">' + AVATAR_COLORS.map(function (col) {
        var on = (d.avatar.color || AVATAR_COLORS[0]) === col;
        return '<button class="pe-color' + (on ? ' is-on' : '') + '" type="button" data-avcolor="' + esc(col) + '" style="--ac:' + esc(col) + '" aria-label="아바타 색 ' + esc(col) + '">' +
          '<span></span>' + (on ? '✓' : '') + '</button>';
      }).join('') + '</div>' +
      '<p class="pe-hint">이니셜 아바타는 닉네임 첫 글자와 선택한 색으로 표시돼요.</p>'
    );
    var mainCard = (d.avatar.type === 'card' && d.avatar.cardId && E.BY_ID[d.avatar.cardId]) ? E.BY_ID[d.avatar.cardId] : null;
    body.innerHTML =
      '<div class="pe-box">' +
        '<div class="pe-top" id="peTop">' +
          '<span class="pe-av">' + avatarSpecHtml(d.nick || auth.user.id, d.avatar, 'lg', d.frame || '') + '</span>' +
          '<div class="pe-top-tx">' +
            '<b id="pePrevNick">' + esc(d.nick || auth.user.id) + '</b>' +
            '<i>@' + esc(auth.user.id) + '</i>' +
            '<small id="pePrevBio">' + esc(d.bio || '한줄 소개를 넣어 나를 소개해 보세요') + '</small>' +
            (mainCard ? '<em id="pePrevCard">' + ico('image') + ' ' + esc(mainCard.name) + ' 일러스트</em>' : '<em id="pePrevCard"></em>') +
          '</div>' +
        '</div>' +
        '<label class="pe-f">닉네임 <span class="pe-count"><b id="peNickLen">' + String(d.nick || '').length + '</b>/12</span>' +
          '<input id="peNick" maxlength="12" value="' + esc(d.nick || '') + '" placeholder="친구들에게 보여질 닉네임" autocomplete="off" /></label>' +
        '<label class="pe-f">한줄 소개 · 칭호 <span class="pe-count"><b id="peBioLen">' + String(d.bio || '').length + '</b>/40</span>' +
          '<input id="peBio" maxlength="40" value="' + esc(d.bio || '') + '" placeholder="예: 성운을 걷는 뽑기 장인 ✦" autocomplete="off" /></label>' +
        '<div class="pe-modes">' +
          '<button class="pe-mode' + (!isCard ? ' is-on' : '') + '" type="button" data-avmode="initial">' + ico('text') + ' 이니셜 · 컬러</button>' +
          '<button class="pe-mode' + (isCard ? ' is-on' : '') + '" type="button" data-avmode="card">' + ico('image') + ' 보유 카드 일러스트</button>' +
        '</div>' +
        '<div class="pe-picker">' + cardHtml + '</div>' +
        (ncOn('titlesFrames') && window.NebulaNewContent ? window.NebulaNewContent.profilePickerHtml(d, state) : '') +
        '<p class="social-msg" id="peMsg"></p>' +
        '<div class="p-actions">' +
          '<button class="solid-btn" id="peSave" type="button">' + ico('save') + ' 저장하기</button>' +
          '<button class="ghost-btn" id="peCancel" type="button">취소</button>' +
        '</div>' +
        '<p class="pe-note">저장하면 <b>상단 계정 칩 · 친구 목록 · 자랑 피드 · 친구 대결 화면</b>에 새 닉네임과 아바타가 바로 반영되고 서버(계정)에도 저장돼요.</p>' +
      '</div>';

    var nickInp = $('#peNick', body), bioInp = $('#peBio', body);
    function repaintPreview() {
      var av = $('#peTop .pe-av', body);
      if (av) av.innerHTML = avatarSpecHtml(profDraft.nick || auth.user.id, profDraft.avatar, 'lg', profDraft.frame || '');
      var pn = $('#pePrevNick', body); if (pn) pn.textContent = profDraft.nick || auth.user.id;
      var pb = $('#pePrevBio', body); if (pb) pb.textContent = profDraft.bio || '한줄 소개를 넣어 나를 소개해 보세요';
      if (window.NebulaNewContent && ncOn('titlesFrames')) window.NebulaNewContent.applyProfilePreview($('#peTop', body), profDraft, auth.user.id);
    }
    if (window.NebulaNewContent && ncOn('titlesFrames')) {
      window.NebulaNewContent.bindProfilePicker(body, profDraft, repaintPreview);
      repaintPreview();
    }
    if (nickInp) nickInp.addEventListener('input', function () {
      profDraft.nick = nickInp.value;
      var l = $('#peNickLen', body); if (l) l.textContent = nickInp.value.length;
      repaintPreview();
    });
    if (bioInp) bioInp.addEventListener('input', function () {
      profDraft.bio = bioInp.value;
      var l = $('#peBioLen', body); if (l) l.textContent = bioInp.value.length;
      repaintPreview();
    });
    $$('[data-avmode]', body).forEach(function (b) {
      b.addEventListener('click', function () {
        var m = b.dataset.avmode === 'card' ? 'card' : 'initial';
        if (profDraft.avatar.type === m) return;
        profDraft.avatar.type = m;
        if (m === 'card' && !profDraft.avatar.cardId) {
          var c = myCardsForAvatar()[0];
          if (c) profDraft.avatar.cardId = c.id;
        }
        refreshModal();
      });
    });
    $$('[data-avcard]', body).forEach(function (b) {
      b.addEventListener('click', function () {
        profDraft.avatar.type = 'card';
        profDraft.avatar.cardId = b.dataset.avcard;
        refreshModal();
      });
    });
    $$('[data-avcolor]', body).forEach(function (b) {
      b.addEventListener('click', function () {
        profDraft.avatar.type = 'initial';
        profDraft.avatar.color = b.dataset.avcolor;
        refreshModal();
      });
    });
    $('#peSave', body).addEventListener('click', saveProfileDraft);
    $('#peCancel', body).addEventListener('click', function () { openModal('profile', ico('user') + ' 내 프로필', renderProfile); });
  }
  function saveProfileDraft() {
    if (!auth.user || !profDraft) return;
    var nick = String(profDraft.nick || '').replace(/[\r\n\t]/g, ' ').replace(/\s+/g, ' ').trim();
    if (nick.length < 2) { toast('닉네임은 2자 이상 입력해 주세요.', 'warn'); return; }
    if (nick.length > 12) nick = nick.slice(0, 12);
    var bio = String(profDraft.bio || '').replace(/[\r\n\t]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
    var av = profDraft.avatar || { type: 'initial' };
    if (av.type === 'card' && !(av.cardId && ownedCount(av.cardId))) av = { type: 'initial', cardId: '', color: av.color || AVATAR_COLORS[0] };
    var p = myProfile();
    p.nick = nick;
    p.bio = bio;
    if (ncOn('titlesFrames') && window.NebulaNewContent) {
      var t = window.NebulaNewContent.titleById(profDraft.title || '');
      var f = window.NebulaNewContent.frameById(profDraft.frame || '');
      p.title = (t && window.NebulaNewContent.titleUnlocked(t, state)) ? t.id : '';
      p.frame = (f && window.NebulaNewContent.frameUnlocked(f, state)) ? f.id : '';
    }
    p.avatar = { type: av.type === 'card' ? 'card' : 'initial', cardId: av.type === 'card' ? av.cardId : '', color: av.color || AVATAR_COLORS[0] };
    p.updatedAt = Date.now();
    auth.user.nick = nick;
    writeSession();
    saveState({ immediate: true });
    renderAccount();
    if (curScreen === 'home') renderHome();
    publishProfile(true);
    logActivity('profile', '👤 프로필 편집 — 닉네임 "' + nick + '"' + (bio ? ' · ' + bio : '') + (p.avatar.type === 'card' ? ' · 아바타 카드' : ' · 이니셜 아바타'),
      { nick: nick, bio: bio, avatar: p.avatar.type });
    if (window.Sound && window.Sound.ui) window.Sound.ui('gold');
    toast('👤 프로필을 저장했어요! 친구 목록 · 자랑 피드에도 바로 반영됩니다.', 'gold');
    openModal('profile', ico('user') + ' 내 프로필', renderProfile);
  }


  /* ════════════════════════════════════════════════════════════════════
   *  🏆 전체 유저 리더보드 — 1등부터 꼴등까지 · 최고 카드 · 프로필 조회
   *   · 데이터: /gacha/profiles/{id}.lb (내가 뽑기·강화·레벨업할 때마다 갱신)
   *   · 요약이 비어 있는 기존 유저는 /gacha/users/{id}/state 에서 안전하게 계산
   *   · 순위 기준: 가장 강한 카드의 전투력(등급·레벨·강화 반영) → 등급 → 레벨 → 강화 → 도감 수
   * ==================================================================== */
  var LB_TAB = 'power';          // 'power' | 'cards'
  var LB_FRIENDS_ONLY = false;
  var lbState = { list: null, loading: null, err: '' };
  var lbProfileView = null;
  var lbProfileMsg = '';

  /** 카드 하나의 전투력 — 레벨·강화 반영, 파트너 보너스는 공정 비교를 위해 제외 */
  function lbCardPower(card, lv, enh, copies) {
    try {
      var st = Battle.stats(card.grade, Math.max(1, Number(copies) || 1), 1, Number(enh) || 0, card, true, Math.max(1, Number(lv) || 1));
      return combatPower(st);
    } catch (e) { return 0; }
  }
  /** 보유 카드 중 가장 강한 카드 (전투력 → 등급 → 레벨 → 강화 → 중복) */
  function lbBestCard(st) {
    st = st || {};
    var owned = st.owned || {};
    var levels = st.cardLevels || {};
    var enhances = st.enhances || {};
    var best = null;
    E.POOL.forEach(function (c) {
      if (!c || c.deleted || !owned[c.id]) return;
      var lv = Math.max(1, Math.floor(Number(levels[c.id]) || 1));
      var enh = Math.max(0, Math.floor(Number(enhances[c.id]) || 0));
      var copies = Math.max(1, Math.floor(Number(owned[c.id]) || 1));
      var rec = { card: c, lv: lv, enh: enh, copies: copies, power: lbCardPower(c, lv, enh, copies) };
      if (!best) { best = rec; return; }
      var better = rec.power - best.power;
      if (!better) better = rank(rec.card.grade) - rank(best.card.grade);
      if (!better) better = rec.lv - best.lv;
      if (!better) better = rec.enh - best.enh;
      if (!better) better = rec.copies - best.copies;
      if (better > 0) best = rec;
    });
    return best;
  }
  /** 다른 유저가 보게 될 요약값 — /gacha/profiles/{id}.lb 로 공개 */
  function lbSummary(st) {
    st = st || state;
    var best = lbBestCard(st);
    var s = null;
    try { s = E.computeStats(st); } catch (e) { s = null; }
    var bs = st.battleStats || {};
    var as = st.adventureStats || {};
    var copies = 0;
    try { copies = E.ownedTotal(st) || 0; } catch (e) { copies = 0; }
    return {
      bestId: best ? best.card.id : '',
      bestGrade: best ? best.card.grade : '',
      bestLv: best ? best.lv : 0,
      bestEnh: best ? best.enh : 0,
      bestPower: best ? best.power : 0,
      kinds: s ? (s.ownedCount || 0) : 0,
      cardsTotal: s ? (s.totalCards || 0) : 0,
      copies: copies,
      pulls: s ? (s.totalPulls || 0) : 0,
      sssp: s ? (s.sssPlusCount || 0) : 0,
      wins: Math.max(0, Math.floor(Number(bs.wins) || 0)),
      losses: Math.max(0, Math.floor(Number(bs.losses) || 0)),
      advWins: Math.max(0, Math.floor(Number(as.wins) || 0)),
      at: Date.now()
    };
  }
  /* 내 요약은 항상 지금 상태에서 계산 (발행이 늦어도 내 순위는 정확) */
  var lbPubTimer = null, lbPubLast = 0;
  function schedulePublishProfile(delay) {
    if (!auth.user) return;
    clearTimeout(lbPubTimer);
    var wait = Math.max(0, delay == null ? 2500 : delay);
    if (Date.now() - lbPubLast < wait) wait = 0;
    lbPubTimer = setTimeout(function () {
      lbPubLast = Date.now();
      publishProfile(false).catch(function () {});
    }, wait);
  }
  /** 검증용(테스트) 계정 · 가입 흔적만 있는 계정은 순위에서 제외 */
  function lbHidden(uid, rec) {
    if (auth.user && uid === auth.user.id) return false;     // 내 계정은 항상 보임
    if (String(uid).toLowerCase() === 'singmingee') return false;   // 관리자(승민) 실제 계정도 순위에 포함
    if (isTestUserId(uid)) return true;
    var p = PROFILES[uid] || {};
    var nick = String(p.nick || (rec && rec.nick) || '').trim();
    if (!nick) return true;                                   // 닉네임도 프로필도 없는 잔여 계정
    if (/검증|테스트/i.test(nick)) return true;               // 남아 있는 검증용 계정 닉네임
    return false;
  }
  /** /gacha/profiles + /gacha/users 를 한 번에 읽어 리더보드 목록 구성 */
  function loadLeaderboard(force) {
    if (lbState.loading) return lbState.loading;
    if (lbState.list && !force) return Promise.resolve(lbState.list);
    lbState.err = '';
    lbState.loading = Promise.all([
      loadProfiles(true).catch(function () { return PROFILES; }),
      FB.loadUsers().catch(function () { return null; }),
      refreshSocial().catch(function () { return null; })
    ]).then(function (res) {
      var users = (res[1] && typeof res[1] === 'object') ? res[1] : null;
      var list = [];
      var source = users ? Object.keys(users) : Object.keys(PROFILES);
      source.forEach(function (uid) {
        var rec = (users && users[uid]) || null;
        if (users && !rec) return;                            // 프로필만 남은 계정은 제외
        if (lbHidden(uid, rec)) return;
        var p = PROFILES[uid] || {};
        var st = (rec && rec.state && typeof rec.state === 'object') ? rec.state : null;
        var lb = (p.lb && typeof p.lb === 'object' && (p.lb.bestId || p.lb.kinds)) ? p.lb : null;
        if (!lb) lb = lbSummary(st || {});
        /* 내 줄은 발행이 조금 늦어도 지금 내 상태로 계산해 정확하게 */
        if (auth.user && uid === auth.user.id) lb = lbSummary(state);
        var best = lb.bestId ? (E.BY_ID[lb.bestId] || null) : null;
        list.push({
          id: uid,
          nick: String(p.nick || (rec && rec.nick) || uid),
          avatar: p.avatar || null,
          bio: p.bio || '',
          title: p.title || '',
          frame: p.frame || '',
          lb: lb,
          best: best,
          me: !!(auth.user && uid === auth.user.id)
        });
      });
      if (!users) lbState.err = '유저 목록을 불러오지 못했어요 — 등록된 프로필만 보여 드려요.';
      lbState.list = list;
      lbState.loading = null;
      return list;
    }, function () {
      lbState.loading = null;
      lbState.err = '리더보드를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.';
      return [];
    });
    return lbState.loading;
  }
  function lbSortNum(a, b) { return (Number(b) || 0) - (Number(a) || 0); }
  function lbRanked(list, ignoreFilters) {
    var arr = (list || []).slice();
    if (LB_FRIENDS_ONLY && !ignoreFilters) {
      arr = arr.filter(function (r) { return r.me || (social.friends && social.friends[r.id]); });
    }
    if (LB_TAB === 'cards') {
      arr.sort(function (a, b) {
        return lbSortNum(a.lb.kinds, b.lb.kinds) || lbSortNum(a.lb.copies, b.lb.copies) ||
          lbSortNum(a.lb.bestPower, b.lb.bestPower) || String(a.id).localeCompare(String(b.id));
      });
    } else {
      arr.sort(function (a, b) {
        return lbSortNum(a.lb.bestPower, b.lb.bestPower) ||
          (rank(b.lb.bestGrade || 'E') - rank(a.lb.bestGrade || 'E')) ||
          lbSortNum(a.lb.bestLv, b.lb.bestLv) || lbSortNum(a.lb.bestEnh, b.lb.bestEnh) ||
          lbSortNum(a.lb.kinds, b.lb.kinds) || String(a.id).localeCompare(String(b.id));
      });
    }
    arr.forEach(function (r, i) { r.rank = i + 1; });
    return arr;
  }
  function lbCrown(rankNo) {
    if (rankNo === 1) return '<span class="lb-crown gold" title="1위">' + ico('crown') + '</span>';
    if (rankNo === 2) return '<span class="lb-crown silver" title="2위">' + ico('crown') + '</span>';
    if (rankNo === 3) return '<span class="lb-crown bronze" title="3위">' + ico('crown') + '</span>';
    return '';
  }
  function lbGradeChip(grade) {
    if (!grade) return '';
    var meta = META[grade] || null;
    return '<i class="lb-g ' + gradeClass(grade) + '" style="--g:' + (meta ? meta.color : '#8a94a6') + '">' + esc(grade) + '</i>';
  }
  function lbMiniCard(row) {
    if (!row.best) return '<span class="lb-mini none">' + ico('card') + '</span>';
    return '<span class="lb-mini">' + thumbHtml(row.best) + '</span>';
  }
  function lbPowerTxt(n) {
    return n > 0 ? fmt(n) : '—';
  }
  function openLeaderboard() {
    if (!auth.user) { showGate(); return; }
    openModal('leaderboard', ico('trophy') + ' 전체 리더보드', renderLeaderboard);
  }
  function renderLeaderboard(body) {
    if (!auth.user) return;
    if (!lbState.list && !lbState.loading) {
      body.innerHTML = '<p class="empty-note">리더보드를 불러오는 중…</p>';
      loadLeaderboard(true).then(function () {
        if (currentModal && currentModal.id === 'leaderboard') refreshModal();
      });
      return;
    }
    if (!lbState.list) { body.innerHTML = '<p class="empty-note">리더보드를 불러오는 중…</p>'; return; }
    var ranked = lbRanked(lbState.list);
    var total = ranked.length;
    var allRanked = lbRanked(lbState.list, true);       // 필터와 무관한 내 전체 순위
    var totalAll = allRanked.length;
    var mine = null;
    allRanked.forEach(function (r) { if (r.me) mine = r; });
    var myLb = lbSummary(state);
    var myBest = myLb.bestId ? (E.BY_ID[myLb.bestId] || null) : null;
    var top = ranked.slice(0, 3);
    var listHtml = ranked.length ? ranked.map(function (r) {
      var lb = r.lb || {};
      var isTop3 = r.rank <= 3;
      return '<button class="lb-row' + (r.me ? ' is-me' : '') + (isTop3 ? ' top' + r.rank : '') + '" type="button" data-lb="' + esc(r.id) + '">' +
        '<span class="lb-rank' + (isTop3 ? ' top' : '') + '">' + lbCrown(r.rank) + '<b>' + fmt(r.rank) + '</b></span>' +
        avatarSpecHtml(r.nick, r.avatar, 'lb-av', r.frame) +
        '<span class="lb-id"><b>' + esc(r.nick) + (ncOn('titlesFrames') ? ' ' + ncTitleBadgeRaw(r.title) : '') + (r.me ? ' <i class="lb-me">나</i>' : '') + '</b><i>@' + esc(r.id) + '</i></span>' +
        '<span class="lb-best">' + lbMiniCard(r) +
          '<span class="lb-best-tx"><b>' + esc(r.best ? r.best.name : '아직 카드가 없어요') + '</b>' +
            '<i>' + lbGradeChip(lb.bestGrade) + (lb.bestLv ? ' <em>Lv.' + fmt(lb.bestLv) + '</em>' : '') +
            (lb.bestEnh ? ' <em class="enh">+' + fmt(lb.bestEnh) + '</em>' : '') + '</i></span>' +
        '</span>' +
        '<span class="lb-power"><i>전투력</i><b>' + lbPowerTxt(lb.bestPower) + '</b></span>' +
      '</button>';
    }).join('') : '<p class="empty-note">아직 표시할 유저가 없어요.</p>';

    body.innerHTML =
      '<div class="lb-wrap">' +
        '<div class="lb-hero">' +
          '<div class="lb-hero-me">' +
            '<span class="lb-hero-av">' + avatarSpecHtml(myNick(), myProfile().avatar || {}, 'lg', myProfile().frame || '') + '</span>' +
            '<div class="lb-hero-tx"><i>내 순위</i><b>' + (mine ? '#' + fmt(mine.rank) : '—') + ' <span>/ ' + fmt(totalAll) + '명</span></b>' +
              '<small>' + esc(myNick()) + (ncOn('titlesFrames') ? ' ' + ncTitleBadgeRaw(myProfile().title) : '') + ' · @' + esc(auth.user.id) + '</small></div>' +
          '</div>' +
          '<div class="lb-hero-best">' +
            (myBest ? thumbHtml(myBest) : '') +
            '<div class="lb-hero-best-tx"><i>내 최고 카드</i><b>' + esc(myBest ? myBest.name : '아직 카드가 없어요') + '</b>' +
              '<small>' + (myBest ? lbGradeChip(myBest.grade) : '') + ' 전투력 <b>' + lbPowerTxt(myLb.bestPower) + '</b></small></div>' +
          '</div>' +
        '</div>' +
        '<p class="lb-rule">' + ico('medal') + ' <b>순위 기준</b> — 가장 강한 카드의 <b>전투력</b>(등급 · 레벨 · +강화 반영) → 등급 → 레벨 → 강화 → 도감 수 순으로 비교해요. ' +
          ico('users') + ' 지금 <b>' + fmt(total) + '명</b>이 순위에 있어요 (검증용 계정 제외).</p>' +
        '<div class="lb-tabs">' +
          '<button class="lb-tab' + (LB_TAB === 'power' ? ' is-on' : '') + '" type="button" data-lbsort="power">' + ico('trophy') + ' 최고 카드 순</button>' +
          '<button class="lb-tab' + (LB_TAB === 'cards' ? ' is-on' : '') + '" type="button" data-lbsort="cards">' + ico('book') + ' 보유 카드 수</button>' +
          '<button class="lb-tab friend' + (LB_FRIENDS_ONLY ? ' is-on' : '') + '" type="button" data-lbfriends="1">' + ico('users') + ' 친구만</button>' +
          '<button class="lb-tab refresh" type="button" data-lbrefresh="1" title="새로고침">' + ico('refresh') + '</button>' +
        '</div>' +
        (lbState.err ? '<p class="lb-err">' + ico('warn') + ' ' + esc(lbState.err) + '</p>' : '') +
        (top.length === 3 && LB_TAB === 'power' && !LB_FRIENDS_ONLY
          ? '<div class="lb-podium">' + [top[1], top[0], top[2]].map(function (r) {
              if (!r) return '';
              return '<button class="lb-pod' + (r.rank === 1 ? ' first' : '') + '" type="button" data-lb="' + esc(r.id) + '">' +
                lbCrown(r.rank) + avatarSpecHtml(r.nick, r.avatar, 'pod-av', r.frame) +
                '<b>' + esc(r.nick) + (ncOn('titlesFrames') ? ' ' + ncTitleBadgeRaw(r.title) : '') + '</b><i>' + (r.best ? esc(r.best.name) : '—') + '</i>' +
                '<span>' + lbPowerTxt(r.lb.bestPower) + '</span></button>';
            }).join('') + '</div>'
          : '') +
        '<div class="lb-list">' + listHtml + '</div>' +
        '<p class="lb-note">' + ico('tap') + ' 유저를 누르면 프로필 · 최고 카드 · 전적을 볼 수 있고, 친구 추가나 1:1 대결도 바로 걸 수 있어요.</p>' +
      '</div>';

    $$('[data-lbsort]', body).forEach(function (b) {
      b.addEventListener('click', function () {
        LB_TAB = b.dataset.lbsort === 'cards' ? 'cards' : 'power';
        if (window.Sound) window.Sound.ui('tap');
        refreshModal();
      });
    });
    var fb = $('[data-lbfriends]', body);
    if (fb) fb.addEventListener('click', function () { LB_FRIENDS_ONLY = !LB_FRIENDS_ONLY; refreshModal(); });
    var rb = $('[data-lbrefresh]', body);
    if (rb) rb.addEventListener('click', function () {
      lbState.list = null;
      loadLeaderboard(true).then(function () { refreshModal(); });
    });
    $$('[data-lb]', body).forEach(function (b) {
      b.addEventListener('click', function () { openUserProfile(b.dataset.lb); });
    });
  }
  /** 유저 프로필 조회 — 리더보드·친구 목록 어디서든 같은 창 */
  function openUserProfile(uid) {
    if (!uid) return;
    if (auth.user && uid === auth.user.id) { openModal('profile', ico('user') + ' 내 프로필', renderProfile); return; }
    lbProfileView = { id: uid, rec: null, sum: null, loading: true };
    (lbState.list || []).forEach(function (r) { if (r.id === uid) lbProfileView.sum = r; });
    openModal('userProfile', ico('user') + ' 유저 프로필', renderUserProfile);
    FB.loadUser(uid).then(function (rec) {
      lbProfileView.rec = rec || null;
      lbProfileView.loading = false;
      if (currentModal && currentModal.id === 'userProfile') refreshModal();
    }, function () {
      lbProfileView.loading = false;
      if (currentModal && currentModal.id === 'userProfile') refreshModal();
    });
  }
  function renderUserProfile(body) {
    if (!lbProfileView) return;
    var v = lbProfileView;
    var uid = v.id;
    var rec = v.rec;
    var st = (rec && rec.state && typeof rec.state === 'object') ? rec.state : null;
    var p = profileOf(uid, (rec && rec.nick) || uid);
    var lb = (p && p.lb && typeof p.lb === 'object' && (p.lb.bestId || p.lb.kinds)) ? p.lb : null;
    if (!lb) lb = lbSummary(st || {});
    var best = lb.bestId ? (E.BY_ID[lb.bestId] || null) : null;
    var winRate = (lb.wins + lb.losses) > 0 ? Math.round(lb.wins / (lb.wins + lb.losses) * 100) : null;
    var collect = lb.cardsTotal ? Math.round(lb.kinds / lb.cardsTotal * 100) : 0;
    var isFriend = !!(social.friends && social.friends[uid]);
    var isPending = !!(social.outgoing && social.outgoing[uid]);
    var rankNo = 0;
    lbRanked(lbState.list || [], true).forEach(function (r) { if (r.id === uid) rankNo = r.rank; });
    body.innerHTML =
      '<div class="lb-prof">' +
        '<div class="lb-prof-top">' +
          '<span class="lb-prof-av">' + avatarSpecHtml(p.nick || uid, p.avatar || null, 'lg', p.frame || '') + '</span>' +
          '<div class="lb-prof-id">' +
            '<p class="p-eyebrow">USER PROFILE · 유저 프로필' + (rankNo ? ' · 전체 ' + fmt(rankNo) + '위' : '') + '</p>' +
            '<h3>' + esc(p.nick || uid) + (ncOn('titlesFrames') ? ' ' + ncTitleBadgeRaw(p.title) : '') + ' <i>@' + esc(uid) + '</i></h3>' +
            '<p class="lb-prof-bio' + (p.bio ? '' : ' is-empty') + '">' + esc(p.bio || '아직 한줄 소개가 없어요') + '</p>' +
          '</div>' +
        '</div>' +
        (v.loading ? '<p class="empty-note">전적 · 도감을 불러오는 중…</p>' : '') +
        '<div class="lb-prof-best">' +
          '<div class="lb-prof-card" id="lbProfCard">' + (best ? '' : '<div class="rep-empty"><span>✦</span><b>아직 카드가 없어요</b><i>뽑기를 시작하면 최고 카드가 여기 보여요</i></div>') + '</div>' +
          '<div class="lb-prof-best-tx">' +
            '<i>가장 좋은 카드</i>' +
            '<b>' + esc(best ? best.name : '—') + '</b>' +
            '<p>' + (best ? lbGradeChip(best.grade) + ' <em>Lv.' + fmt(lb.bestLv) + '</em>' + (lb.bestEnh ? ' <em class="enh">+' + fmt(lb.bestEnh) + '</em>' : '') : '') + '</p>' +
            '<p class="lb-prof-power">전투력 <b>' + lbPowerTxt(lb.bestPower) + '</b></p>' +
          '</div>' +
        '</div>' +
        '<div class="p-stats lb-prof-stats">' +
          '<div class="ps"><i>보유 카드</i><b>' + fmt(lb.kinds) + '종</b></div>' +
          '<div class="ps"><i>보유 장수</i><b>' + fmt(lb.copies) + '장</b></div>' +
          '<div class="ps"><i>도감 달성</i><b>' + fmt(collect) + '%</b></div>' +
          '<div class="ps"><i>총 뽑기</i><b>' + fmt(lb.pulls) + '</b></div>' +
          '<div class="ps"><i>SSS+ 획득</i><b>' + fmt(lb.sssp) + '</b></div>' +
          '<div class="ps"><i>카드 배틀 전적</i><b>' + fmt(lb.wins) + '승 ' + fmt(lb.losses) + '패' + (winRate != null ? ' · ' + winRate + '%' : '') + '</b></div>' +
        '</div>' +
        '<div class="lb-prof-acts">' +
          (isFriend
            ? '<button class="solid-btn sm" type="button" data-lbduel="' + esc(uid) + '">' + ico('sword') + ' 1:1 대결</button>'
            : (isPending
              ? '<button class="ghost-btn sm" type="button" disabled>' + ico('users') + ' 친구 요청 보냄</button>'
              : '<button class="solid-btn sm" type="button" data-lbfriend="' + esc(uid) + '">' + ico('users') + ' 친구 추가</button>')) +
          '<button class="ghost-btn sm" type="button" data-lbclose="1">닫기</button>' +
        '</div>' +
        '<p class="social-msg" id="lbProfMsg">' + esc(lbProfileMsg || '') + '</p>' +
      '</div>';
    var cardBox = $('#lbProfCard', body);
    if (cardBox && best) cardBox.appendChild(buildCard(best, {}));
    var addB = $('[data-lbfriend]', body);
    if (addB) addB.addEventListener('click', function () {
      addB.disabled = true;
      lbProfileMsg = '';
      sendFriendRequest(uid).then(function () {
        lbProfileMsg = '@' + uid + ' 님에게 친구 요청을 보냈어요.';
        toast('친구 요청을 보냈어요!', 'gold');
        refreshModal();
      }, function (err) {
        addB.disabled = false;
        lbProfileMsg = errText(err);
        var m = $('#lbProfMsg', body); if (m) m.textContent = lbProfileMsg;
      });
    });
    var duelB = $('[data-lbduel]', body);
    if (duelB) duelB.addEventListener('click', function () {
      if (!window.GachaPvp) { toast('대결 모듈을 불러오지 못했어요. 새로고침 후 다시 시도해 주세요.', 'warn'); return; }
      GachaPvp.start({ id: uid, nick: profileNick(uid, (rec && rec.nick) || uid) });
    });
    var closeB = $('[data-lbclose]', body);
    if (closeB) closeB.addEventListener('click', closeModal);
  }


  /* ════════════════════════════════════════════════════════════════════
   *  🐛 버그 제보 — 유저가 적으면 /gacha/bugReports 에 저장,
   *  관리자(Singmingee)는 👑 편집 → 🐛 버그 제보 에서 열람·해결·삭제
   * ==================================================================== */
  var BUG_CATS = [
    { key: 'gacha', name: '뽑기 · 확률' },
    { key: 'battle', name: '전투 · 모험' },
    { key: 'mail', name: '우편 · 쿠폰 · 재화' },
    { key: 'ui', name: '화면 · 레이아웃' },
    { key: 'etc', name: '기타' }
  ];
  var bugDraft = { cat: 'gacha', text: '' };
  var bugSending = false;
  var bugOpenCount = null;
  var bugAdminList = null;

  function bugCatName(key) {
    for (var i = 0; i < BUG_CATS.length; i++) { if (BUG_CATS[i].key === key) return BUG_CATS[i].name; }
    return '기타';
  }
  function bugAssetVer() {
    try {
      var link = document.querySelector('link[href*="style.css?v="]');
      var m = link ? /v=(\d+)/.exec(link.getAttribute('href')) : null;
      return m ? m[1] : '?';
    } catch (e) { return '?'; }
  }
  function openBugReport() {
    if (!auth.user) { showGate(); return; }
    bugDraft = { cat: 'gacha', text: '' };
    openModal('bug', ico('warn') + ' 버그 제보', renderBugReport);
  }
  function renderBugReport(body) {
    if (!auth.user) return;
    body.innerHTML =
      '<div class="bug-box">' +
        '<p class="bug-hero">' + ico('warn') + ' <b>이상한 점을 알려 주세요</b>' +
          '<span>보내 주신 내용은 관리자만 볼 수 있어요. 어떤 상황이었는지 자세히 적어 주시면 큰 도움이 됩니다.</span></p>' +
        '<div class="bug-cats">' + BUG_CATS.map(function (c) {
          return '<button class="bug-cat' + (bugDraft.cat === c.key ? ' is-on' : '') + '" type="button" data-bugcat="' + c.key + '">' + esc(c.name) + '</button>';
        }).join('') + '</div>' +
        '<label class="bug-f">내용 <span class="pe-count"><b id="bugLen">' + String(bugDraft.text || '').length + '</b>/500</span>' +
          '<textarea id="bugText" maxlength="500" rows="5" placeholder="예) 10연차 뽑기에서 SSS+ 카드가 나왔는데 결과 화면이 멈췄어요. (아이패드 가로모드)"></textarea></label>' +
        '<p class="bug-auto">' + ico('clipboard') + ' 자동 첨부 · <b>@' + esc(auth.user.id) + '</b> · 화면 ' +
          '<b id="bugScreen">' + Math.round(window.innerWidth) + '×' + Math.round(window.innerHeight) + '</b> · 버전 v' + esc(bugAssetVer()) + '</p>' +
        '<p class="social-msg" id="bugMsg"></p>' +
        '<div class="p-actions"><button class="solid-btn" id="bugSend" type="button">' + ico('send') + ' 제보 보내기</button><button class="ghost-btn" id="bugClose" type="button">닫기</button></div>' +
        '<p class="bug-note">' + ico('bell') + ' 접수된 제보는 관리자가 확인하고 <b>해결 완료</b> 표시를 남깁니다.</p>' +
      '</div>';
    var ta = $('#bugText', body);
    if (ta) {
      ta.value = bugDraft.text || '';
      ta.addEventListener('input', function () {
        bugDraft.text = ta.value;
        var l = $('#bugLen', body); if (l) l.textContent = String(ta.value.length);
      });
    }
    $$('[data-bugcat]', body).forEach(function (b) {
      b.addEventListener('click', function () {
        bugDraft.cat = b.dataset.bugcat;
        var keep = ($('#bugText', body) || {}).value || '';
        bugDraft.text = keep;
        refreshModal();
      });
    });
    $('#bugClose', body).addEventListener('click', closeModal);
    $('#bugSend', body).addEventListener('click', function () {
      if (bugSending) return;
      var text = String((($('#bugText', body) || {}).value) || '').replace(/\s+/g, ' ').trim();
      var msg = $('#bugMsg', body);
      if (text.length < 5) { if (msg) msg.textContent = '내용을 5자 이상 적어 주세요.'; return; }
      bugSending = true;
      var btn = $('#bugSend', body);
      if (btn) btn.disabled = true;
      var rec = {
        uid: auth.user.id,
        nick: myNick() || auth.user.id,
        cat: bugDraft.cat,
        text: text.slice(0, 500),
        at: Date.now(),
        screen: Math.round(window.innerWidth) + 'x' + Math.round(window.innerHeight),
        ver: bugAssetVer(),
        ua: String(navigator.userAgent || '').slice(0, 180),
        status: 'open'
      };
      FB.post('/bugReports', rec).then(function () {
        bugSending = false;
        bugDraft = { cat: 'gacha', text: '' };
        bugOpenCount = null;
        if (window.Sound && window.Sound.ui) window.Sound.ui('gold');
        toast('🐛 버그 제보를 보냈어요. 확인하고 고칠게요!', 'gold');
        closeModal();
      }, function () {
        bugSending = false;
        if (btn) btn.disabled = false;
        if (msg) msg.textContent = '보내지 못했어요. 잠시 후 다시 시도해 주세요.';
      });
    });
  }

  /* ── 👑 관리자: 버그 제보 열람함 ─────────────────────────────────────── */
  function loadBugReports(force) {
    if (bugAdminList && !force) return Promise.resolve(bugAdminList);
    return FB.get('/bugReports').then(function (map) {
      var list = [];
      Object.keys(map || {}).forEach(function (k) {
        var r = map[k];
        if (!r || typeof r !== 'object') return;
        r.key = k;
        list.push(r);
      });
      list.sort(function (a, b) { return (Number(b.at) || 0) - (Number(a.at) || 0); });
      bugAdminList = list;
      var open = list.filter(function (r) { return r.status !== 'done'; }).length;
      bugOpenCount = open;
      var tab = $('[data-atab="bugs"]');
      if (tab) tab.innerHTML = '<span>' + ico('warn') + '</span> 버그 제보' + (open ? ' <i class="nav-dot gold" style="position:static">' + open + '</i>' : '');
      return list;
    }, function () { return bugAdminList || []; });
  }
  function bugTimeTxt(ts) {
    var t = Number(ts) || 0;
    if (!t) return '';
    try { return new Date(t).toLocaleString('ko-KR', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }); }
    catch (e) { return ''; }
  }
  function renderBugReportsTab(box) {
    if (!isOwner()) { box.innerHTML = '<p class="empty-note">관리자 전용이에요.</p>'; return; }
    if (!bugAdminList) {
      box.innerHTML = '<p class="empty-note">버그 제보를 불러오는 중…</p>';
      loadBugReports(true).then(function () {
        if (currentModal && currentModal.id === 'admin' && adminTab === 'bugs') refreshAdminKeepScroll();
      }, function () {});
      return;
    }
    var list = bugAdminList;
    var open = list.filter(function (r) { return r.status !== 'done'; }).length;
    var rows = list.length ? list.map(function (r) {
      var done = r.status === 'done';
      return '<div class="bug-row' + (done ? ' is-done' : '') + '">' +
        '<div class="bug-row-head">' +
          '<span class="bug-chip">' + esc(bugCatName(r.cat)) + '</span>' +
          '<b>' + esc(r.nick || r.uid || '?') + '</b><i>@' + esc(r.uid || '') + '</i>' +
          '<time>' + esc(bugTimeTxt(r.at)) + '</time>' +
          (done ? '<em class="bug-done">해결 완료</em>' : '<em class="bug-open">미해결</em>') +
        '</div>' +
        '<p class="bug-text">' + esc(r.text || '') + '</p>' +
        '<p class="bug-meta">화면 ' + esc(r.screen || '?') + ' · v' + esc(r.ver || '?') + (r.doneAt ? ' · 완료 ' + esc(bugTimeTxt(r.doneAt)) : '') + '</p>' +
        '<div class="bug-acts">' +
          '<button class="' + (done ? 'ghost-btn' : 'solid-btn') + ' sm" type="button" data-bugdone="' + esc(r.key) + '" data-todone="' + (done ? '0' : '1') + '">' + (done ? ico('refresh') + ' 미해결로' : ico('check') + ' 해결 완료') + '</button>' +
          '<button class="ghost-btn sm danger" type="button" data-bugdel="' + esc(r.key) + '">' + ico('trash') + ' 삭제</button>' +
        '</div>' +
      '</div>';
    }).join('') : '<p class="empty-note">아직 접수된 제보가 없어요.</p>';
    box.innerHTML =
      '<div class="codes-note">' + ico('warn') + ' 유저들이 보낸 <b>버그 제보</b>입니다. 최신순으로 보여 주고, <b>해결 완료</b> 표시나 <b>삭제</b>를 할 수 있어요. <code>/gacha/bugReports</code> <span class="ce-owner">' + ico('crown') + ' Singmingee 전용</span></div>' +
      '<h3 class="sub-h">접수된 제보 <span class="cnt-pill">' + list.length + '건 · 미해결 ' + open + '건</span></h3>' +
      '<div class="p-actions"><button class="ghost-btn sm" id="bugReload" type="button">' + ico('refresh') + ' 새로고침</button></div>' +
      '<div class="bug-list">' + rows + '</div>';
    var rl = $('#bugReload', box);
    if (rl) rl.addEventListener('click', function () { loadBugReports(true).then(function () { refreshAdminKeepScroll(); }); });
    $$('[data-bugdone]', box).forEach(function (b) {
      b.addEventListener('click', function () {
        var key = b.dataset.bugdone, toDone = b.dataset.todone === '1';
        b.disabled = true;
        var patch = { status: toDone ? 'done' : 'open', doneAt: toDone ? Date.now() : null, doneBy: toDone ? auth.user.id : null };
        FB.patch('/bugReports/' + encodeURIComponent(key), patch).then(function () {
          toast(toDone ? '✅ 해결 완료로 표시했어요.' : '↩️ 미해결로 되돌렸어요.', 'gold');
          loadBugReports(true).then(function () { refreshAdminKeepScroll(); });
        }, function () { b.disabled = false; toast('변경하지 못했어요.', 'warn'); });
      });
    });
    $$('[data-bugdel]', box).forEach(function (b) {
      b.addEventListener('click', async function () {
        var key = b.dataset.bugdel;
        if (!(await appConfirm({ title: '버그 제보 삭제', tone: 'danger', icon: ico('trash'), message: '이 버그 제보를 삭제할까요?', confirmLabel: '삭제', cancelLabel: '취소' }))) return;
        b.disabled = true;
        FB.del('/bugReports/' + encodeURIComponent(key)).then(function () {
          toast('🗑 제보를 삭제했어요.', 'gold');
          loadBugReports(true).then(function () { refreshAdminKeepScroll(); });
        }, function () { b.disabled = false; toast('삭제하지 못했어요.', 'warn'); });
      });
    });
  }

  /* ════════════════════════════════════════════════════════════════════
   *  🟢 실시간 접속자 수 — /gacha/presence 하트비트(20초) + 60초 이내만 활성
   * ==================================================================== */
  var presence = { beat: null, poll: null, list: {}, count: 0 };
  function presenceBeat() {
    if (!auth.user) return;
    FB.put('/presence/' + encodeURIComponent(auth.user.id), { t: Date.now(), nick: myNick() || auth.user.id })
      .catch(function () {});
  }
  function presenceLeave() {
    if (!auth.user) return;
    try {
      fetch(FB.BASE + '/presence/' + encodeURIComponent(auth.user.id) + '.json', { method: 'DELETE', keepalive: true })
        .catch(function () {});
    } catch (e) {}
  }
  function presencePoll() {
    if (!auth.user) return;
    FB.get('/presence').then(function (map) {
      var now = Date.now(), list = {};
      Object.keys(map || {}).forEach(function (id) {
        var r = map[id];
        var t = (r && typeof r === 'object') ? (Number(r.t) || 0) : (Number(r) || 0);
        if (!t || now - t > 65000) return;              // 활성 판정 65초 (하트비트 20초의 3배 이상)
        if (isTestUserId(id)) return;                   // 검증용 계정은 접속자 수에서 제외
        list[id] = { id: id, nick: (r && r.nick) || id, t: t };
      });
      if (auth.user) {
        list[auth.user.id] = { id: auth.user.id, nick: myNick() || auth.user.id, t: now, me: true };
      }
      presence.list = list;
      presence.count = Object.keys(list).length;
      renderPresenceBadge();
    }, function () {});
  }
  function renderPresenceBadge() {
    var el = $('#presenceCount');
    if (el) el.textContent = fmt(presence.count || 1);
    var badge = $('#presenceBadge');
    if (badge) badge.title = '실시간 접속자 ' + fmt(presence.count || 1) + '명 — 누르면 접속자 목록';
    var hb = $('#hOnline');
    if (hb) hb.textContent = fmt(presence.count || 1);
  }
  function startPresence() {
    stopPresence();
    if (!auth.user) return;
    presenceBeat();
    presencePoll();
    /* 💓 20초 하트비트 — 탭이 숨겨져 있어도 계속 보냅니다 (iPad PWA 백그라운드 복귀 대비) */
    presence.beat = setInterval(presenceBeat, 20000);
    /* 🔁 SSE 끊김 대비 15초 폴링 — 탭이 가려져 있으면 쉬고, 돌아올 때 한 번에 맞춥니다 */
    presence.poll = setInterval(function () { if (!document.hidden) presencePoll(); }, 15000);
    renderPresenceBadge();
  }
  /* 화면으로 돌아오면 즉시 하트비트 + 재집계 (백그라운드에서 오래 있다 와도 바로 정확해짐) */
  document.addEventListener('visibilitychange', function () {
    if (!auth.user) return;
    if (document.visibilityState === 'visible') { presenceBeat(); presencePoll(); }
  });
  window.addEventListener('focus', function () {
    if (!auth.user) return;
    presenceBeat(); presencePoll();
  });
  window.addEventListener('online', function () {
    if (!auth.user) return;
    presenceBeat(); presencePoll();
  });

  function stopPresence() {
    if (presence.beat) { clearInterval(presence.beat); presence.beat = null; }
    if (presence.poll) { clearInterval(presence.poll); presence.poll = null; }
    presence.list = {};
    presence.count = 0;
  }
  function renderOnline(body) {
    var now = Date.now();
    var ids = Object.keys(presence.list || {}).sort(function (a, b) {
      var A = presence.list[a], B = presence.list[b];
      if (A.me !== B.me) return A.me ? -1 : 1;
      return (B.t || 0) - (A.t || 0);
    });
    body.innerHTML =
      '<div class="on-box">' +
        '<p class="on-lead">' + ico('online') + ' 지금 <b>' + fmt(presence.count || 1) + '명</b>이 접속 중이에요 <span>· 20초마다 하트비트 · 최근 60초 이내만 표시</span></p>' +
        (ids.length ? '<div class="on-list">' + ids.map(function (id) {
          var u = presence.list[id];
          return '<div class="on-row">' + avatarHtml(id, u.nick) +
            '<span class="on-tx"><b>' + esc(profileNick(id, u.nick)) + '</b><i>@' + esc(id) + (u.me ? ' · 나' : '') + '</i></span>' +
            '<span class="on-live">' + (now - u.t < 25000 ? ico('online') + ' 접속 중' : ico('away') + ' ' + fmtAgo(u.t)) + '</span></div>';
        }).join('') + '</div>' : '<p class="empty-note">지금은 나만 접속 중이에요.</p>') +
        '<div class="p-actions"><button class="ghost-btn" type="button" id="onRefresh">↻ 새로고침</button><button class="ghost-btn" data-close="1" type="button">닫기</button></div>' +
      '</div>';
    var rf = $('#onRefresh', body);
    if (rf) rf.addEventListener('click', function () { presencePoll(); setTimeout(function () { if (currentModal && currentModal.id === 'online') refreshModal(); }, 500); });
  }

  /* ════════════════════════════════════════════════════════════════════
   *  📢 실시간 대박 뽑기 알림 — /gacha/liveAnnouncements 폴링
   *   · SSS · SSS+ (카드 · 파트너) 획득을 접속 중인 모두의 상단에 5초간 표시
   *   · 앱을 켠 뒤 새로 들어온 뽑기만 · 내 연출(소환/뒤집기/SSS+) 중엔 잠시 보류
   * ==================================================================== */
  var liveAnn = { startKey: '', primed: false, queue: [], busy: false, timer: null, poll: null, loginAt: 0 };
  function isRevealing() {
    var s = $('#summon'), r = $('#results'), c = $('#ssspCinema');
    return !!(tutActive || (s && !s.hidden) || (r && !r.hidden) || (c && !c.hidden));
  }
  function announceGradeOk(g) { return rank(String(g || '')) >= rank('SSS'); }
  /** 뽑기 결과 중 SSS / SSS+ 를 서버에 알림으로 올립니다 */
  function postLiveAnnounce(results, kind) {
    if (!auth.user || !results || !results.length) return;
    results.forEach(function (r) {
      if (!r || !announceGradeOk(r.grade)) return;
      var name = r.name || (r.card && r.card.name) || (r.supporter && r.supporter.name) || '???';
      var rec = {
        uid: auth.user.id, nick: myNick() || auth.user.id, grade: r.grade, name: String(name).slice(0, 40),
        cardId: r.id || r.cardId || '', kind: kind || 'card', t: Date.now()
      };
      try { FB.post('/liveAnnouncements', rec).catch(function () {}); } catch (e) {}
    });
  }
  function liveAnnPoll() {
    if (!auth.user || document.hidden) return;
    FB.getQuery('/liveAnnouncements', '?orderBy=' + encodeURIComponent('"$key"') + '&limitToLast=12')
      .then(function (obj) {
        var keys = Object.keys(obj || {}).sort();
        if (!keys.length) { liveAnn.primed = true; return; }
        if (!liveAnn.primed) {
          liveAnn.startKey = keys[keys.length - 1];
          liveAnn.primed = true;
          return;
        }
        var now = Date.now(), fresh = [];
        keys.forEach(function (k) {
          if (liveAnn.startKey && k <= liveAnn.startKey) return;
          var r = obj[k];
          if (!r || typeof r !== 'object') return;
          var t = Number(r.t) || 0;
          if (!t || now - t > 180000) return;              // 3분 지난 기록은 무시
          if (liveAnn.loginAt && t < liveAnn.loginAt - 5000) return;   // 앱 켜기 전 기록은 표시 안 함
          fresh.push({ key: k, uid: r.uid || '', nick: r.nick || r.uid || '누군가', grade: String(r.grade || ''), name: String(r.name || ''), kind: r.kind || 'card', me: !!(auth.user && r.uid === auth.user.id) });
        });
        liveAnn.startKey = keys[keys.length - 1];
        fresh.forEach(function (it) { liveAnn.queue.push(it); });
        if (fresh.length) liveAnnNext();
      }, function () {});
  }
  function liveAnnNext() {
    if (liveAnn.busy) return;
    if (!liveAnn.queue.length) return;
    var el = $('#liveAnn'), tx = $('#liveAnnTx');
    if (!el || !tx) { liveAnn.queue = []; return; }
    if (document.hidden) { setTimeout(liveAnnNext, 2000); return; }
    if (isRevealing()) { setTimeout(liveAnnNext, 1500); return; }
    var it = liveAnn.queue.shift();
    liveAnn.busy = true;
    tx.innerHTML = '<span class="la-kicker">' + ico('megaphone') + ' 실시간 뽑기 알림</span>' +
      '<span class="la-line">' + ico('sparkle') + ' <b>' + esc(it.me ? '내가' : profileNick(it.uid, it.nick) + '님이') + '</b> ' +
        (it.kind === 'supporter' ? '파트너 ' : '') +
        '<b class="la-grade ' + gradeClass(it.grade) + '">' + esc(it.grade) + ' ' + esc(it.name) + '</b>' +
        '을(를) 뽑았습니다!</span>';
    el.hidden = false;
    el.classList.remove('is-out');
    clearTimeout(liveAnn.timer);
    liveAnn.timer = setTimeout(function () {
      el.classList.add('is-out');
      liveAnn.timer = setTimeout(function () {
        el.hidden = true;
        liveAnn.busy = false;
        liveAnnNext();
      }, 420);
    }, 5000);
  }
  function startLiveAnnouncements() {
    stopLiveAnnouncements();
    if (!auth.user) return;
    liveAnn.loginAt = Date.now();
    liveAnn.primed = false;
    liveAnn.startKey = '';
    liveAnn.queue = [];
    liveAnn.busy = false;
    liveAnnPoll();
    liveAnn.poll = setInterval(function () { if (!document.hidden) liveAnnPoll(); }, 7000);
  }
  function stopLiveAnnouncements() {
    if (liveAnn.poll) { clearInterval(liveAnn.poll); liveAnn.poll = null; }
    clearTimeout(liveAnn.timer);
    liveAnn.queue = [];
    liveAnn.busy = false;
    var el = $('#liveAnn');
    if (el) { el.hidden = true; el.classList.add('is-out'); }
  }

  /* ════════════════════════════════════════════════════════════════════
   *  🔥 오늘의 특가 로테이션 위젯 (홈 로비 우측 하단 · 4.5초마다 부드럽게 교체)
   * ==================================================================== */
  var dealWidget = { idx: 0, rot: null, tick: null };
  function dealWidgetDeals() {
    return dailyDeals().list.filter(function (d) { return !!emberItemDef(d.key); });
  }
  function dealSlideHtml(d) {
    var def = emberItemDef(d.key);
    var price = dealPrice(def.price, d.disc);
    var left = Math.max(0, DEAL_LIMIT - dealBought(d.key));
    return '<span class="df-badge">-' + d.disc + '%</span>' +
      '<span class="df-ic">' + def.ico + '</span>' +
      '<span class="df-tx"><b>' + esc(def.name) + '</b>' +
        '<i>' + EMB_ICON + ' ' + fmt(price) + ' <s>' + fmt(def.price) + '</s>' +
        (left > 0 ? ' · 오늘 ' + left + '개 남음' : ' · 오늘 완료') + '</i></span>';
  }
  function dealWidgetPaint(animate) {
    var el = $('#dfSlide'), box = $('#dealFloat');
    if (!el || !box) return;
    var deals = dealWidgetDeals();
    if (!deals.length) { box.hidden = true; return; }
    var d = deals[dealWidget.idx % deals.length];
    var html = dealSlideHtml(d);
    if (!animate) { el.innerHTML = html; return; }
    el.classList.add('is-swap');
    setTimeout(function () {
      el.innerHTML = html;
      el.classList.remove('is-swap');
    }, 280);
  }
  function updateDealWidget() {
    var box = $('#dealFloat');
    if (!box) return;
    /* 🔥 오늘의 특가 — 팝업이 아닌 상설 인라인 배너 (닫기 없음) */
    var show = !!auth.user && curScreen === 'home' && dealWidgetDeals().length > 0;
    box.hidden = !show;
    if (!show) return;
    dealWidgetPaint(false);
    var t = $('#dfTimer');
    if (t) t.textContent = fmtDealLeft();
  }
  function startDealWidget() {
    if (dealWidget.rot) clearInterval(dealWidget.rot);
    if (dealWidget.tick) clearInterval(dealWidget.tick);
    dealWidget.idx = 0;
    updateDealWidget();
    dealWidget.rot = setInterval(function () {
      var box = $('#dealFloat');
      if (!box || box.hidden) return;
      dealWidget.idx += 1;
      dealWidgetPaint(true);
    }, 4500);
    dealWidget.tick = setInterval(function () {
      if (document.hidden) return;
      var box = $('#dealFloat');
      if (!box || box.hidden) return;
      var t = $('#dfTimer');
      if (t) t.textContent = fmtDealLeft();
    }, 1000);
  }

  /* ── ⏰ 픽업 자동 전환 예약 (관리자) ─────────────────────────────────── */
  var pickupSchedule = null;   // /gacha/config/pickupSchedule
  var scheduleTimer = null;
  function startScheduleWatch() {
    if (scheduleTimer) return;
    scheduleTimer = setInterval(function () {
      if (!document.hidden && auth.user && schedulePending()) checkPickupSchedule();
    }, 20000);
  }
  function schedulePending() {
    return !!(pickupSchedule && Number(pickupSchedule.at) > 0);
  }
  /** 예약 시각이 지났고 "지금 배너 종료 시각"과 정확히 같을 때만 1회 전환 (중복 방지) */
  function checkPickupSchedule() {
    var sc = pickupSchedule;
    if (!sc || !Number(sc.at)) return;
    var now = Date.now();
    if (now < Number(sc.at)) return;
    if (Number(bannerEnds.pickup) !== Number(sc.at)) return;    // 이미 전환됐거나 다른 이유로 바뀜
    var ends = { pickup: Number(sc.pickupEndsAt) || null, rerun: Number(bannerEnds.rerun) || null, standard: Number(bannerEnds.standard) || null };
    var jobs = [];
    if (sc.pickupId && E.BY_ID[sc.pickupId]) {
      jobs.push(savePickupConfig([sc.pickupId]));
    }
    jobs.push(FB.patch('/config/bannerEnds', ends).then(function () {
      ['pickup', 'rerun', 'standard'].forEach(function (k) { bannerEnds[k] = Number(ends[k]) || 0; });
      renderBannerTimer();
    }));
    if (sc.rerunId && E.BY_ID[sc.rerunId]) jobs.push(FB.put('/config/rerunCardId', sc.rerunId).then(function () { rerunId = sc.rerunId; if (E.setRerun) E.setRerun(sc.rerunId); }));
    Promise.all(jobs).then(function () {
      pickupSchedule = null;
      FB.del('/config/pickupSchedule').catch(function () {});
      refreshPool();
      renderBanner();
      toast('⏰ 픽업 기간이 끝나 예약된 다음 픽업으로 자동 전환했어요!', 'gold');
      logActivity('banner', '⏰ 픽업 자동 전환 — 예약된 다음 픽업이 적용됨');
    }, function () {});
  }

  /* ── 🔁 복각 캐릭터 선택 줄 (유저) — 1~3명 중 뽑고 싶은 캐릭터를 클릭 ── */
  function renderRerunPickRow(show) {
    var row = $('#rerunPickRow');
    if (!row) return;
    var list = (E.rerunList ? E.rerunList() : []);
    if (!show || !list.length) { row.hidden = true; row.innerHTML = ''; return; }
    var cur = (E.rerunCard && E.rerunCard()) || list[0];
    row.hidden = false;
    row.innerHTML =
      '<div class="rp-head"><b>' + ico('rerun') + ' 복각 캐릭터 선택</b>' +
        '<span>' + list.length + '명 중 <b>뽑고 싶은 캐릭터</b>를 누르면 그 캐릭터가 확률 UP 대상이 돼요 · SSS+ 등장 시 <b>50%</b> 확률 · 픽뚫 시 다음은 확천</span></div>' +
      '<div class="rp-row">' + list.map(function (c) {
        var on = !!(cur && cur.id === c.id);
        return '<button class="rp-item' + (on ? ' is-on' : '') + '" style="--g:' + META[c.grade].color + '" type="button" data-rpick="' + esc(c.id) + '">' +
          '<span class="rp-art">' + thumbHtml(c) + '</span>' +
          '<span class="rp-tx"><b>' + esc(c.name) + '</b><i>' + (on ? '✓ 선택됨 · 확률 UP' : '이 캐릭터 뽑기') + '</i></span>' +
        '</button>';
      }).join('') + '</div>';
    $$('[data-rpick]', row).forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.dataset.rpick;
        if (!id) return;
        state.rerunPick = id;
        rerunTarget = id;
        if (E.setRerunTarget) E.setRerunTarget(id);
        saveState();
        if (window.Sound && window.Sound.ui) window.Sound.ui('tap');
        var c = E.BY_ID[id];
        toast('🔁 복각 대상: ' + (c ? c.name : id) + ' — SSS+ 등장 시 50% 확률로 이 캐릭터!', 'gold');
        renderBanner(); renderStatus();
      });
    });
  }

  /* ── 디버그 · 검증용 API ─────────────────────────────────────────────── */
  window.GachaDebug = {
    get state() { return state; },
    engine: E,
    me: function () { return auth.user; },
    pull: function (n) { doPull(n || 1); },
    setTickets: function (n) { state.tickets = n; saveState(); renderStatus(); },
    setStdTickets: function (n) { state.stdTickets = n; saveState(); renderStatus(); },
    setStdPity: function (n) { state.stdPity = Math.max(0, n || 0); saveState(); renderStatus(); },
    tutorial: function () { return { active: tutActive, done: !!state.tutorialDone }; },
    finishTutorial: function () { finishTutorial(true); },
    setPity: function (n, guaranteed) {
      state.pity = Math.max(0, Math.min(CFG.hardPity - 1, n || 0));
      state.guaranteed = !!guaranteed;
      saveState(); renderStatus();
    },
    reset: function () { state = E.createState(); saveState(); renderStatus(); },
    simulate: function (pulls, seed) { return simulate(pulls, seed); },
    stats: function () { return E.computeStats(state); },
    battle: Battle,
    /* 🌠 파트너 · 🌟 찬란한 별빛 검증용 */
    supporters: function () { return E.supporters(); },
    suppRerun: function () { return (E.supporterRerun ? E.supporterRerun() : []).map(function (x) { return x.id; }); },
    suppRerunPick: function () { return state.suppRerunPick || null; },
    setSuppRerunPick: function (id) { if (E.setSupporterRerunPick) E.setSupporterRerunPick(state, id); saveState({ immediate: true }); return state.suppRerunPick; },
    suppPool: function () { return (E.supporterPool ? E.supporterPool() : []).map(function (x) { return x.id; }); },
    supporterPickup: function () { return E.supporterPickup(); },
    supporterInv: function () { return state.supporterInv || {}; },
    equippedSupporters: function () { return state.equippedSupporters || {}; },
    supPull: function (n) { doSupporterPull(n || 1); },
    openSupporterBox: function () { openSupporterBox(); },
    equipSup: function (cardId, supId) { equipSupporter(cardId, supId); return state.equippedSupporters; },
    unequipSup: function (cardId) { unequipSupporter(cardId); return state.equippedSupporters; },
    supBonus: function (cardId) { return E.equippedBonus(state, cardId); },
    battleStat: function (cardId) {
      var c = E.BY_ID[cardId];
      if (!c) return null;
      return Battle.stats(c.grade, state.owned[cardId] || 1, 1, enhLevel(cardId), c);
    },
    starlight: function () { return state.starlight || 0; },
    setStarlight: function (n) { state.starlight = Math.max(0, Math.floor(Number(n) || 0)); saveState(); renderStatus(); return state.starlight; },
    openShop: function (tab) { openShop(tab || 'star'); },
    /* 📬 우편 검증용 — 수령 원장 · 운영 통보 */
    mailLedger: function () { return JSON.parse(JSON.stringify(mailLedger)); },
    mailClaim: function (id) { return claimMail(id); },
    mailClaimAll: function () { return claimAllMails(); },
    loadMailLedger: function (force) { return loadMailLedger(force !== false); },
    notices: function () { return JSON.parse(JSON.stringify(sysNotices.list)); },
    loadNotices: function () { return loadSystemNotices(true); },
    /* ⚙️ 설정 · 🍋 스페셜 BGM 검증용 */
    settings: function () { openSettings(); return true; },
    /* 🔍 UI 검증용 임시 사용자 (메모리에만 — 서버 저장·계정 생성 없음, 네트워크 차단 상태에서만 사용) */
    mockUser: function (id, nick) {
      auth.user = { id: String(id || 'qa_preview'), nick: String(nick || '미리보기') };
      try { hideGate(); } catch (e) {}
      try { renderAccount(); } catch (e) {}
      showHome();
      return auth.user;
    },
    screen: function (name) { if (name) { if (name === 'warp') showWarp(); else showHome(); } return curScreen; },
    banner: function (b) { if (b) setBanner(b); return curBanner; },
    /* ⏰ 픽업 종료 · 🚀 업데이트 팝업 검증용 */
    bannerEnd: function (key, ts) {
      if (ts !== undefined) { bannerEnds[key] = Math.max(0, Number(ts) || 0); renderBannerTimer(); renderStatus(); }
      return { ends: JSON.parse(JSON.stringify(bannerEnds)), ended: bannerEnded(curBanner) };
    },
    pullButtons: function () {
      var b1 = $('#btnPull1'), b10 = $('#btnPull10'), lm = $('#stdLockMsg');
      return { b1: b1 ? b1.disabled : null, b10: b10 ? b10.disabled : null, msg: lm ? (lm.hidden ? '' : lm.textContent.trim()) : '' };
    },
    assetVersion: function () { return currentAssetVersion(); },
    showUpdate: function (ver) { return showUpdatePop(Number(ver) || (currentAssetVersion() + 1)); },
    updateVisible: function () { var el = $('#updatePop'); return el ? !el.hidden : null; },
    bgmPreview: function (on) { bgmPreview = !!on; syncMainBgm(); return bgmPreview; },
    bgm: function () {
      return {
        warp: !!(window.Sound && Sound.mainBgm.isOn()), title: !!(window.Sound && Sound.titleBgm.isOn()),
        special: !!(window.Sound && Sound.specialBgm && Sound.specialBgm.isOn()),
        mix: (window.Sound && Sound.mix) ? Sound.mix() : null
      };
    },
    openAdmin: function (tab) { openAdmin(tab || 'supporters'); },
    /* 🔧 검증용 — 스페셜 데이터를 서버에서 다시 읽습니다 */
    specialReload: function () { return loadSpecial(); },
    tour: function () { return TOUR_STEPS.map(function (t) { return t.title; }); },
    replayTour: function () { startTour({ force: true }); },
    /* 🎖️ 배틀패스 검증용 */
    bp: function () {
      var b = bpState();
      return {
        season: bpSeasonKey(), name: bpSeasonName(), endsAt: bpEndsAt(), ended: bpEnded(),
        xp: b.xp, level: bpLevel(), levelXp: bpLevelXp(), premium: bpPremiumOwned(),
        claimable: bpClaimable().length, readyMissions: bpReadyMissionCount(),
        daily: b.daily, weekly: b.weekly, claimedFree: b.claimedFree, claimedPrem: b.claimedPrem
      };
    },
    bpOpen: function () { openBattlePass(); },
    bpTab: function (t) { bpTab = t === 'track' ? 'track' : 'missions'; if (currentModal && currentModal.id === 'battlepass') refreshModal(); return bpTab; },
    bpBump: function (id, n) { bpBump(id, n || 1); return bpState().daily; },
    mission: function (id, n) { bpBump(id, n || 1); return true; },
    bpClaimMission: function (scope, id) { return bpClaimMission(scope || 'daily', id); },
    bpClaim: function (lv, track) { return bpClaim(lv, track || 'free'); },
    bpClaimAll: function () { return bpClaimAll(); },
    bpClaimMissions: function () { return bpClaimAllMissions(); },
    bpPremium: function (noConfirm) { return bpBuyPremium(noConfirm !== false); },
    bpSetXp: function (n) { var b = bpState(); b.xp = Math.max(0, Math.floor(Number(n) || 0)); saveState({ immediate: true }); updateBpDot(); if (currentModal && currentModal.id === 'battlepass') refreshModal(); return bpLevel(); },
    bpSetConfig: function (name, endsAt, newSeason) {
      var id = newSeason ? ('bp' + Date.now().toString(36)) : bpSeasonKey();
      var payload = { name: String(name || BP_DEFAULT_NAME).slice(0, 40), endsAt: Math.max(0, Number(endsAt) || 0), seasonId: id, setAt: Date.now() };
      return FB.put('/config/battlePass', payload).then(function () { applyBattlePassConfig(payload); return bpSeasonKey(); });
    },
    bpConfig: function () { return { name: bpSeasonName(), endsAt: bpEndsAt(), seasonId: bpSeasonKey() }; },
    /* 👤 프로필 · 🟢 접속자 · 📢 뽑기 알림 · 🔥 특가 위젯 검증용 */
    profile: function () { return myProfile(); },
    myNick: function () { return myNick(); },
    editProfile: function () { openProfileEdit(); },
    profiles: function () { return PROFILES; },
    setProfile: function (nick, bio, avatar) {
      var p = myProfile();
      if (nick != null) p.nick = String(nick).slice(0, 12);
      if (bio != null) p.bio = String(bio).slice(0, 40);
      if (avatar) p.avatar = avatar;
      p.updatedAt = Date.now();
      if (p.nick) auth.user.nick = p.nick;
      saveState({ immediate: true });
      renderAccount();
      if (curScreen === 'home') renderHome();
      publishProfile(true);
      return p;
    },
    presence: function () { return { count: presence.count, list: presence.list }; },
    presencePoll: function () { presencePoll(); },
    openOnline: function () { presencePoll(); openModal('online', ico('online') + ' 실시간 접속자', renderOnline); },
    liveAnn: function () { return { primed: liveAnn.primed, startKey: liveAnn.startKey, queue: liveAnn.queue.length, busy: liveAnn.busy }; },
    pushLiveAnn: function (rec) {
      var base = { t: Date.now(), uid: 'debug_bot', nick: '테스트봇', kind: 'card', grade: 'SSS+', name: '검증카드' };
      if (rec) Object.keys(rec).forEach(function (k) { base[k] = rec[k]; });
      return FB.post('/liveAnnouncements', base);
    },
    liveAnnPoll: function () { liveAnnPoll(); },
    deals: function () { return dailyDeals(); },
    itemLeft: function (key) { var d = emberItemDef(key); return d ? itemLimitLeft(d) : null; },
    shopBought: function () { return shopCycleInfo().bought; },
    cycleLeftMs: function () { return shopCycleInfo().remain; },
    dealWidget: function () { var b = $('#dealFloat'); return { hidden: b ? b.hidden : null, text: $('#dfSlide') ? $('#dfSlide').textContent.replace(/\s+/g, ' ').trim() : '' }; },
    rerun: function () { return { ids: rerunIds, target: rerunTarget, list: (E.rerunList ? E.rerunList() : []).map(function (c) { return c.id; }), card: (E.rerunCard() || {}).id || null }; },
    pickRerun: function (id) { state.rerunPick = id; if (E.setRerunTarget) E.setRerunTarget(id); saveState(); renderBanner(); return (E.rerunCard() || {}).id || null; },
    /* ⭐⭐ 더블 픽업 검증용 */
    pickupList: function () { return (E.pickupList ? E.pickupList() : []).map(function (c) { return c.id; }); },
    pickupIds: function () { return (pickupIds || []).slice(); },
    setPickupIds: function (ids) { return savePickupConfig(ids || []); },
    auraMode: function () { return bannerAuraMode; },
    setAuraMode: function (m) { if (['off', 'basic', 'grand'].indexOf(m) >= 0) { bannerAuraMode = m; renderBanner(); } return bannerAuraMode; },
    pickMain: function (id) { pickMainPickup(id); renderBanner(); renderStatus(); return state.pickupPick; },
    pickupPick: function () { return state.pickupPick || null; },
    hiddenIds: function () { return (E.POOL || []).filter(function (c) { return c && c.hidden && !c.deleted; }).map(function (c) { return c.id; }); },
    overrides: function () { return cardOverrides; },
    refreshPool: function () { refreshPool(); return true; },
    schedule: function () { return pickupSchedule; },
    checkSchedule: function () { checkPickupSchedule(); },
    /* 🌀 고유 스킬 검증용 */
    skills: SK,
    skill: function (id, enh) {
      var c = E.BY_ID[id];
      if (!c) return null;
      return skillOf(c, enh == null ? enhLevel(id) : enh);
    },
    summon: Summon,
    openUserLog: function () { openUserLog(); },
    patchNotes: function () { return getPatchNotes(); },
    savePatchNotes: function (list) {
      var clean = normalizePatchNotes(list);
      if (!clean) return Promise.reject(new Error('empty'));
      return FB.put('/config/patchNotes', clean).then(function () { return FB.get('/config/patchNotes'); }).then(function (v) {
        patchNotesData = v; patchNotesLoaded = true; renderPatchNotes();
        return normalizePatchNotes(v);
      });
    },
    resetPatchNotes: function () {
      return FB.del('/config/patchNotes').then(function () { return FB.get('/config/patchNotes'); }).then(function (v) {
        patchNotesData = null; patchNotesLoaded = true; renderPatchNotes();
        return v;
      });
    },
    mailbox: function (id) { openMailbox(id); },
    mails: function () { return myMails(); },
    mailState: function () { return mailState; },
    mailNotify: function (list) { showMailNotif(list || myMails()); },
    mailSend: function () { openMailSend(); },
    activity: function () { return actState; },
    log: function (type, summary, detail) { logActivity(type, summary, detail); return true; },
    showResults: function (list) { if (list && list.length) showResults(list); },
    /* ✨ ★5 전용 시네마틱 검증용 — 실제 픽업 카드로 연출만 재생 (티켓·state 소모 없음) */
    fivePreview: function (partner) {
      var p = partner ? SPE.partnerPickup() : SPE.charPickup();
      if (!p) return { error: 'no special ' + (partner ? 'partner' : 'character') };
      var r = {
        kind: partner ? 'partner' : 'character',
        cardId: p.id,
        name: p.name,
        card: partner ? SPE.partnerCard(p) : p,
        grade: p.grade || '★5',
        stars: p.stars || 5,
        featured: true,
        guaranteed: false,
        isNew: false,
        banner: partner ? 'specialpartner' : 'special',
        cycle: 0,
        t: Date.now()
      };
      showResults([r]);
      return { name: r.name, grade: r.grade, banner: r.banner };
    },
    /* 📦⚡♻️ 검증용 — 보유 카드 / 강화 / 분해 */
    ownedTotal: function () { return ownedTotal(); },
    cap: function () { return CARD_CAP; },
    enhances: function () { return state.enhances || {}; },
    enhLevel: function (id) { return enhLevel(id); },
    enhanceable: function () { return enhanceableList().map(function (c) { return c.id; }); },
    openEnhance: function (tab) { openEnhance(tab); },
    bulkEnhance: function () { return bulkEnhanceAll(); },
    cardDetail: function (id, tab) { openCardDetail(id, tab); },
    cardTab: function (tab) { if (tab) { cardTab = tab; cd2Refresh(); } return cardTab; },
    capBlock: function () { showCardCapModal(); },
    seedOwned: function (map, enh) {
      state.owned = {};
      Object.keys(map || {}).forEach(function (k) { if (E.BY_ID[k]) state.owned[k] = Math.max(0, Math.floor(Number(map[k]) || 0)); });
      state.enhances = {};
      Object.keys(enh || {}).forEach(function (k) { if (state.owned[k]) state.enhances[k] = Math.max(0, Math.min(ENH_MAX, Math.floor(Number(enh[k]) || 0))); });
      state.representative = null;
      saveState({ immediate: true });
      renderStatus();
      return ownedTotal();
    },
    fakeResults: function (grades) {
      var out = [];
      (grades || []).forEach(function (g, i) {
        var pool = E.BY_GRADE[g] || [];
        var c = pool[i % Math.max(1, pool.length)] || E.POOL[0];
        out.push({ card: c, cardId: c.id, name: c.name, title: c.title, grade: g, featured: false, guaranteed: false, banner: 'pickup', fromPity: false, cycle: 1, isNew: false, index: (state.totalPulls || 0) + i + 1, t: Date.now() });
      });
      showResults(out);
    }
  };

  /** 화면 안에서 엔진 불변식 검증 (도구: tools/simulate.js 와 같은 검사) */
  function simulate(pulls, seed) {
    var a = seed || 12345;
    function rnd() {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    var st = E.createState();
    st.tickets = pulls + 10;
    var maxCycle = 0, maxPickup = 0, sincePickup = 0, fails = [];
    var offratePending = false;
    for (var i = 0; i < pulls; i++) {
      var r = E.pullOnce(st, rnd);
      if (r.error) break;
      sincePickup += 1;
      if (r.cycle > maxCycle) maxCycle = r.cycle;
      if (r.cycle > CFG.hardPity) fails.push('pity>' + r.cycle);
      if (r.grade === 'SSS+') {
        if (offratePending && !r.featured) fails.push('guarantee-fail@' + r.index);
        if (r.featured) {
          if (sincePickup > maxPickup) maxPickup = sincePickup;
          if (sincePickup > CFG.hardPity) fails.push('pickup>' + sincePickup);
          sincePickup = 0;
          offratePending = false;
        } else {
          offratePending = true;
          sincePickup = 0;   // 픽뚫도 SSS+ 획득 → 다음 SSS+ 까지 다시 센다 (최대 160뽑)
        }
      }
    }
    var out = E.computeStats(st);
    return {
      pulls: pulls,
      maxCycle: maxCycle,
      maxPickup: maxPickup,
      fails: fails,
      counts: st.gradeCounts,
      sssPlus: out.sssPlusCount,
      avgCycle: +out.avgCycle.toFixed(2),
      pityShare: +(out.pityCount / Math.max(1, out.sssPlusCount) * 100).toFixed(1),
      fiftyRate: +(out.fiftyFiftyRate * 100).toFixed(2),
      pickup: out.pickupCount,
      offrate: out.offrateCount,
      guaranteed: out.guaranteedCount
    };
  }

  /* ════════════════════════════════════════════════════════════════════════
   *  계정 — 아이디·비밀번호(SHA-256 + 솔트) / 세션 자동 로그인 / 서버 저장
   * ══════════════════════════════════════════════════════════════════════ */

  function normId(v) { return String(v == null ? '' : v).trim().replace(/^@+/, '').toLowerCase(); }
  function validId(id) { return /^[a-z0-9_]{3,16}$/.test(id); }

  function hashPw(pw, salt) {
    var str = salt + '|' + pw;
    if (window.crypto && window.crypto.subtle && window.TextEncoder) {
      var data = new TextEncoder().encode(str);
      return window.crypto.subtle.digest('SHA-256', data).then(function (buf) {
        return Array.prototype.map.call(new Uint8Array(buf), function (b) {
          return ('0' + b.toString(16)).slice(-2);
        }).join('');
      });
    }
    // 보안 컨텍스트(https/localhost)가 아닐 때의 대체 해시
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return Promise.resolve('fnv1a-' + (h >>> 0).toString(16));
  }
  function newSalt() {
    var a = new Uint8Array(12);
    if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(a);
    else for (var i = 0; i < a.length; i++) a[i] = Math.floor(Math.random() * 256);
    return Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  }

  /** 👤 홈 히어로의 눈에 띄는 내 프로필 버튼 — 아바타(장착 테두리) · 닉네임 · 칭호 · 내 프로필 배지 */
  function renderHomeProfileBtn() {
    if (!auth.user) return;
    var p = myProfile();
    var avHost = $('#homeProfAv');
    if (avHost) avHost.innerHTML = avatarSpecHtml(myNick(), p.avatar || {}, 'md', p.frame || '');
    var nk = $('#homeProfNick'); if (nk) nk.textContent = myNick();
    var tt = $('#homeProfTitle');
    if (tt) {
      var t = (ncOn('titlesFrames') && p.title && window.NebulaNewContent) ? window.NebulaNewContent.titleById(p.title) : null;
      if (t) tt.innerHTML = window.NebulaNewContent.titleBadgeById(t.id);
      else tt.textContent = ncOn('titlesFrames') ? '칭호 · 테두리 설정하기' : '내 프로필 · 아바타';
    }
    var chip = $('#userChip');
    if (chip) {
      var framed = chip.querySelector('.uc-avatar');
      if (framed) {
        var fr = (ncOn('titlesFrames') && window.NebulaNewContent) ? window.NebulaNewContent.frameClass(p.frame || '') : '';
        framed.className = 'uc-avatar' + (framed.classList.contains('has-art') ? ' has-art' : '') + (fr ? ' ' + fr : '');
      }
    }
  }

  function renderAccount() {
    if (!auth.user) return;
    var nick = myNick();
    var av = myProfile().avatar || {};
    var card = (av.type === 'card' && av.cardId && E.BY_ID[av.cardId]) ? E.BY_ID[av.cardId] : null;
    var src = (card && card.mediaType !== 'video') ? ((artSources(card) || [])[0] || '') : '';
    var el = $('#ucAvatar');
    if (el) {
      el.classList.toggle('has-art', !!src);
      if (src) {
        el.style.background = '';
        el.style.backgroundImage = 'url("' + src + '")';
      } else {
        el.style.backgroundImage = '';
        el.style.background = 'linear-gradient(135deg,' + (av.color || '#ff6fb5') + ',#2a1b4d)';
      }
      el.innerHTML = '<b>' + esc((nick || '?').slice(0, 1)) + '</b>';
    }
    var nickEl = $('#ucNick');
    if (nickEl) {
      var tb = (ncOn('titlesFrames') && myProfile().title && window.NebulaNewContent) ? window.NebulaNewContent.titleBadgeById(myProfile().title) : '';
      nickEl.innerHTML = esc(nick) + (tb ? ' ' + tb : '');
    }
    var idEl = $('#ucId'); if (idEl) idEl.textContent = '@' + auth.user.id;
    renderHomeProfileBtn();
  }

  function showAuthTab(tab) {
    $$('.auth-tab').forEach(function (t) { t.classList.toggle('is-on', t.dataset.auth === tab); });
    $('#loginForm').hidden = tab !== 'login';
    $('#signupForm').hidden = tab !== 'signup';
    $('#loginErr').textContent = '';
    $('#signupErr').textContent = '';
  }
  function showGate() {
    $('#authGate').hidden = false;
    document.body.classList.add('auth-locked');
    showAuthTab('login');
    setTimeout(function () { var f = $('#loginId'); if (f) f.focus(); }, 60);
  }
  function hideGate() {
    $('#authGate').hidden = true;
    document.body.classList.remove('auth-locked');
  }
  function setBoot(on) { $('#boot').hidden = !on; }

  /* ── 🌌 BGM — 타이틀 화면(큰 소리) / 도약 화면(잔잔) 자동 전환 ───────── */
  var bgmDuck = { modal: false, pull: false };
  var bgmPreview = false;      // 검증용: 로그인 없이 BGM 전환을 시험할 때만 true (GachaDebug)
  function stopAllBgm() {
    try {
      if (window.Sound && window.Sound.mainBgm) window.Sound.mainBgm.stop(1.0);
      if (window.Sound && window.Sound.titleBgm) window.Sound.titleBgm.stop(1.0);
      if (window.Sound && window.Sound.specialBgm) window.Sound.specialBgm.stop(1.0);
    } catch (e) {}
  }
  function syncMainBgm() {
    if (!window.Sound || !window.Sound.mainBgm) return;
    try {
      if (!auth.user && !bgmPreview) { stopAllBgm(); return; }
      /* 🔊 덕킹 여부는 지금 화면 상태에서 다시 계산합니다 —
       *   플래그가 남아 BGM 이 계속 0.003(거의 무음)으로 죽어 있는 상태를 막습니다. */
      var pullOpen = false;
      try {
        /* 뽑기 연출 오버레이는 '도약' 화면 것입니다 — 홈으로 나오면 무시합니다(홈 BGM 이 멈지 않게) */
        pullOpen = (curScreen === 'warp') && (($('#results') && !$('#results').hidden) || ($('#summon') && !$('#summon').hidden) || !!cinemaNow);
      } catch (e) { pullOpen = false; }
      var modalOpen = false;
      try { modalOpen = !!(modalRoot && !modalRoot.hidden); } catch (e) { modalOpen = false; }
      /* 🧹 지나간 연출·모달의 덕킹 플래그 정리 — 남아 있으면 홈 BGM 이 0.1(거의 뮤음)로 굳습니다 */
      if (!pullOpen) bgmDuck.pull = false;
      if (!modalOpen) bgmDuck.modal = false;
      var duck = !!(bgmDuck.modal || bgmDuck.pull || pullOpen || modalOpen);
      /* 🏠 홈 = 메인 화면 — 타이틀에서 홈으로 넘어와도 같은 곡이 끊김 없이 이어집니다.
       *   (이전에는 홈 진입 순간 타이틀 BGM 을 끄고 '들릴 듯 말 듯'한 도약 앰비언트로 바꿔
       *    홈이 거의 무음처럼 들렸습니다. 홈은 이제 메인 테마가 계속 흐릅니다.) */
      var homeBgmOn = titleOn || curScreen === 'home';
      if (homeBgmOn) {
        window.Sound.mainBgm.stop(1.0);            // 도약 BGM 정지
        /* 🎧 모달·연출 중이면 작게 시작합니다. (예전에는 'duck'만 걸고 인스턴스가 없으면
         *   시작을 건너뛰어, 연출이 끝난 뒤에도 BGM 이 영영 뮤음으로 남았습니다.) */
        if (duck) window.Sound.titleBgm.duck(true);
        window.Sound.titleBgm.start();             // 타이틀 = 홈 메인 테마 (재생 중이면 그대로 이어짐)
        return;
      }
      window.Sound.titleBgm.stop(0.9);             // 타이틀 BGM 정지
      /* 🍋 Special Warp · Special Partner 탭에서는 전용 비트로 크로스페이드 */
      var specOn = (curScreen === 'warp') && (curBanner === 'special' || curBanner === 'specialpartner');
      if (specOn) {
        window.Sound.mainBgm.stop(1.1);
        if (duck) window.Sound.specialBgm.duck(true);
        window.Sound.specialBgm.start();
        return;
      }
      window.Sound.specialBgm.stop(0.9);
      if (duck) window.Sound.mainBgm.duck(true);
      window.Sound.mainBgm.start();              // 도약 BGM 은은하게 (모달 중이면 더 작게)
    } catch (e) {}
  }

  /* ════════════════════════════════════════════════════════════════════
   *  ✨ 타이틀 화면 — 성운 뽑기 시작 화면 스타일
   *   · 로그인/자동로그인 직후 타이틀 화면이 뜨고, 클릭하면 도약 화면으로 진입
   *   · 초보 튜토리얼/우편 도착 알림은 타이틀을 닫은 뒤에 뜨도록 미뤄요
   * ==================================================================== */
  var titleOn = false;
  var titlePending = { tutorial: false, mail: false };
  function renderTitleScreen() {
    var host = $('#tsBanner');
    var sub = $('#tsSub');
    var foot = $('#tsFoot');
    if (foot) foot.textContent = (auth.user ? '@' + auth.user.id + ' · ' : '') + '실제 결제가 없는 시뮬레이션 게임 · 진행도는 계정에 자동 저장';
    var pc = pickupBaselineCard();
    var plist = [];
    try { plist = (E.pickupList ? E.pickupList() : []).filter(Boolean); } catch (e) { plist = []; }
    if (!plist.length && pc) plist = [pc];
    var isDuo = plist.length > 1;
    if (sub) sub.textContent = plist.length
      ? ('지금 도약 — ' + plist.map(function (c) { return c.name; }).join(' & '))
      : '성운 너머, 나의 첫 뽑기';
    if (!host) return;
    host.innerHTML = '';
    if (!plist.length) { host.hidden = true; return; }
    host.hidden = false;
    host.classList.toggle('is-duo', isDuo);
    plist.forEach(function (c) {
      var art = document.createElement('span');
      art.className = 'ts-card';
      art.appendChild(buildCard(c, {}));
      host.appendChild(art);
    });
    var meta = document.createElement('span');
    meta.className = 'ts-meta';
    var leftTxt = '';
    if (!bannerEnds[curBanner]) leftTxt = '상시 진행';
    else {
      var left = Number(bannerEnds[curBanner]) - Date.now();
      leftTxt = left > 0 ? (ico('hourglass') + ' ' + fmtRemain(left) + ' 후 종료') : ico('alarm') + ' 종료됨';
    }
    meta.innerHTML = '<i>' + (isDuo ? 'DOUBLE PICK-UP' : 'LIMITED PICK-UP') + '</i>' +
      '<b>' + plist.map(function (c) { return esc(c.name); }).join(' & ') + '</b>' +
      '<span>' + esc(plist.map(function (c) { return c.title || ''; }).filter(Boolean).join(' · ')) + '</span>' +
      '<em>' + (isDuo ? '2명 픽업 · 선택한 캐릭터 50% · ' : '') + esc(plist[0].grade) + ' · 74뽑 확률 UP · ' + CFG.hardPity + '뽑 확정</em>' +
      '<span class="ts-left">' + leftTxt + '</span>';
    host.appendChild(meta);
  }
  /* ── 🌌 타이틀 라이브 배경 — 흐르는 성운 · 다층 별빛 · 유성 · 궤도 링 ── */
  var titleFx = {
    raf: 0, cv: null, stars: [], puffs: [], meteors: [], ring: 0, t: 0, w: 0, h: 0,
    reduced: false, paused: false, last: 0, lite: false, sprites: null, buckets: null,
    rings: [], aurora: [], ribbons: [], orbs: [], crosses: [],
    ptr: [], gap: 16, slow: 0, fps: 0, fpsT: 0, fpsN: 0
  };
  var titlePausedByHidden = false;
  function titleFxStop() {
    if (titleFx.raf) { cancelAnimationFrame(titleFx.raf); titleFx.raf = 0; }
  }
  /* 🛑 탭 숨김 · 모달 열림 동안 완전 정지 → 돌아오면 같은 자리에서 이어 그립니다 */
  function titleFxPause() { if (titleFx.paused) return; titleFx.paused = true; titleFxStop(); }
  function titleFxResume() {
    if (!titleFx.paused || !titleOn || titleFx.reduced || !titleFx.cv) return;
    titleFx.paused = false; titleFx.last = 0;
    if (!titleFx.raf) titleFx.raf = requestAnimationFrame(titleFxLoop);
  }
  /* 성운 덩어리 — 매 프레임 방사형 그라디언트를 다시 만드는 대신,
     색깔별로 한 번만 만들어 둔 작은 스프라이트를 확대해 그립니다 (훨씬 가볍습니다) */
  function titlePuffSprite(hue) {
    titleFx.sprites = titleFx.sprites || {};
    var key = 'h' + hue;
    if (titleFx.sprites[key]) return titleFx.sprites[key];
    var s = document.createElement('canvas');
    s.width = s.height = 96;
    var c = s.getContext('2d');
    if (c) {
      var g = c.createRadialGradient(48, 48, 0, 48, 48, 48);
      g.addColorStop(0, 'hsla(' + hue + ',85%,65%,1)');
      g.addColorStop(0.55, 'hsla(' + hue + ',85%,62%,.42)');
      g.addColorStop(1, 'hsla(' + hue + ',85%,60%,0)');
      c.fillStyle = g; c.fillRect(0, 0, 96, 96);
    }
    titleFx.sprites[key] = s;
    return s;
  }
  /** ✦ 4각 반짝이 십자 별 — 채우기 두 번으로 그리는 가벼운 스파클 (그라디언트 없음) */
  function titleSparkle(cx, x, y, r, a) {
    var q = r * 0.17;
    cx.globalAlpha = Math.max(0, Math.min(1, a));
    cx.fillStyle = 'rgba(255,255,255,.96)';
    cx.beginPath();
    cx.moveTo(x, y - r);
    cx.quadraticCurveTo(x + q, y - q, x + r, y);
    cx.quadraticCurveTo(x + q, y + q, x, y + r);
    cx.quadraticCurveTo(x - q, y + q, x - r, y);
    cx.quadraticCurveTo(x - q, y - q, x, y - r);
    cx.fill();
    cx.globalAlpha *= 0.55;
    cx.fillStyle = 'rgba(205,228,255,.9)';
    cx.beginPath(); cx.arc(x, y, Math.max(0.8, r * 0.2), 0, Math.PI * 2); cx.fill();
    cx.globalAlpha = 1;
  }
  function titleFxResize(cv) {
    var dpr = window.NebulaPerf ? window.NebulaPerf.dpr() : Math.min(window.devicePixelRatio || 1, 1.5);
    var w = cv.clientWidth || window.innerWidth || 800;
    var h = cv.clientHeight || window.innerHeight || 600;
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    var cx = cv.getContext('2d');
    cx.setTransform(dpr, 0, 0, dpr, 0, 0);
    titleFx.cv = cv; titleFx.lite = !!(window.NebulaPerf && window.NebulaPerf.mobile);
    titleFx.w = w; titleFx.h = h;
    /* 별 3층 + 부유 파티클 — 모바일은 개수를 줄이고 밝기 구간을 묶어 그립니다 */
    var n = titleFx.lite
      ? Math.round(Math.min(80, Math.max(46, (w * h) / 9000)))
      : Math.round(Math.min(260, Math.max(90, (w * h) / 7000)));
    titleFx.stars = [];
    for (var i = 0; i < n; i++) {
      var layer = i % 3;
      titleFx.stars.push({
        x: Math.random() * w, y: Math.random() * h,
        r: layer === 0 ? 0.6 + Math.random() * 0.5 : (layer === 1 ? 1 + Math.random() * 0.8 : 1.5 + Math.random() * 1.1),
        sp: (layer + 1) * 0.06, ph: Math.random() * Math.PI * 2, tw: 0.6 + Math.random() * 1.6,
        cross: i % 11 === 3
      });
    }
    /* ✦ 십자 별은 밝은 별 일부만 (그리는 개수를 미리 묶어 둡니다) */
    titleFx.crosses = [];
    var crossMax = titleFx.lite ? 9 : 22;
    for (var ci0 = 0; ci0 < titleFx.stars.length && titleFx.crosses.length < crossMax; ci0++) {
      if (titleFx.stars[ci0].cross) titleFx.crosses.push(titleFx.stars[ci0]);
    }
    titleFx.puffs = [];
    var nPuff = titleFx.lite ? 4 : 7;
    for (var p = 0; p < nPuff; p++) {
      titleFx.puffs.push({
        x: Math.random() * w, y: Math.random() * h,
        r: Math.max(w, h) * (0.22 + Math.random() * 0.3),
        vx: (Math.random() - 0.5) * 0.14, vy: (Math.random() - 0.5) * 0.1,
        hue: [200, 280, 320, 190][p % 4], a: 0.05 + Math.random() * 0.06
      });
    }
    titleFx.buckets = null;
    /* 🌠 아스트롤라베 — 서로 다른 기울기/속도로 도는 다중 궤도 링 */
    var base = Math.min(w, h);
    var ringDefs = [
      { radius: base * 0.34, flat: 0.32, tilt: -0.22, spin: 0.0016, alpha: 0.32, rgb: '170,205,255', lw: 1.6, ticks: 0, nodes: null },
      { radius: base * 0.44, flat: 0.23, tilt: 0.34, spin: -0.0011, alpha: 0.26, rgb: '205,175,255', lw: 1.4, ticks: titleFx.lite ? 0 : 36, nodes: [0, 0.9, 2.1, 3.0, 4.2, 5.3] },
      { radius: base * 0.54, flat: 0.17, tilt: 0.06, spin: 0.0008, alpha: 0.2, rgb: '255,195,235', lw: 1.2, ticks: 0, nodes: [0.4, 1.8, 3.4, 4.9], comet: true }
    ];
    titleFx.rings = ringDefs.map(function (d, i) {
      return {
        radius: d.radius, flat: d.flat, tilt: d.tilt, spin: d.spin, alpha: d.alpha, rgb: d.rgb, lw: d.lw,
        ph: i * 1.3, ticks: d.ticks, nodes: d.nodes,
        comet: d.comet ? { ang: 0, sp: 0.0042 } : null
      };
    });
    /* 💠 궤도를 도는 빛의 구체(플레어) — 링마다 다른 색으로 하나씩 */
    titleFx.orbs = [
      { ring: 0, ang: 0.5, sp: 0.0092, size: 17, hue: '190,225,255' },
      { ring: 1, ang: 2.7, sp: -0.0061, size: 14, hue: '255,214,160' },
      { ring: 2, ang: 4.3, sp: 0.0049, size: 12, hue: '255,170,235' }
    ];
    /* 오로라 띠 — 화면 위쪽을 천천히 흐르는 빛의 커튼 */
    titleFx.aurora = [];
    var nAur = titleFx.lite ? 2 : 3;
    for (var ai = 0; ai < nAur; ai++) {
      titleFx.aurora.push({
        x: (ai / nAur) * w, y: h * (0.12 + ai * 0.1),
        r: Math.max(w * 0.42, 320), amp: 18 + ai * 10,
        drift: (ai % 2 ? -0.16 : 0.12), hue: [195, 285, 325][ai % 3],
        a: 0.16 + ai * 0.03, ph: ai * 2.1
      });
    }
    /* 🌈 다층 네불라 빛줄기 — 보라 · 청록 · 금빛이 화면을 느리게 가로지릅니다 */
    titleFx.ribbons = [];
    var ribDefs = [
      { hue: '160,120,255', y: 0.30, amp: 0.052, sp: 0.00021, th: 0.085, a: 0.24, ph: 0.0, x0: -0.1 },
      { hue: '90,235,235', y: 0.56, amp: 0.042, sp: -0.00016, th: 0.066, a: 0.19, ph: 2.1, x0: 0.12 },
      { hue: '255,205,120', y: 0.74, amp: 0.032, sp: 0.00011, th: 0.048, a: 0.15, ph: 4.3, x0: -0.05 }
    ];
    var nRib = titleFx.lite ? 2 : 3;
    for (var rb = 0; rb < nRib; rb++) {
      var rd = ribDefs[rb];
      titleFx.ribbons.push({ hue: rd.hue, y: rd.y, amp: rd.amp, sp: rd.sp, th: rd.th, a: rd.a, ph: rd.ph, x0: rd.x0 });
    }
    titleFx.ptr = [];
    titleFx.gap = 16;
  }
  function titleFxDraw(cv) {
    var cx = cv.getContext('2d');
    if (!cx) return;
    var w = titleFx.w, h = titleFx.h, t = titleFx.t;
    var lite = titleFx.lite;
    var cxp = w * 0.5, cyp = h * 0.46;
    if (lite) {
      /* 📱 모바일 — CSS 그라디언트 배경을 그대로 보여 주고 캔버스는 투명하게 비웁니다 */
      cx.clearRect(0, 0, w, h);
    } else {
      /* 배경 — 짙은 우주 + 위쪽 푸른 기운 */
      var g = cx.createLinearGradient(0, 0, w * 0.3, h);
      g.addColorStop(0, '#05060f'); g.addColorStop(0.55, '#090b1e'); g.addColorStop(1, '#04050c');
      cx.fillStyle = g; cx.fillRect(0, 0, w, h);
    }
    cx.globalCompositeOperation = 'lighter';

    /* ① 중심 성운 글로우 — 로고 뒤로 은은하게 번지는 빛 (깊이감) */
    var cg2 = cx.createRadialGradient(cxp, cyp, 0, cxp, cyp, Math.min(w, h) * 0.62);
    cg2.addColorStop(0, 'rgba(150,120,255,' + (0.2 + 0.05 * Math.sin(t * 0.008)).toFixed(3) + ')');
    cg2.addColorStop(0.45, 'rgba(110,160,255,.07)');
    cg2.addColorStop(1, 'rgba(90,120,255,0)');
    cx.fillStyle = cg2;
    cx.fillRect(0, 0, w, h);
    /* ① 성운 덩어리 — 스프라이트 확대 + 느린 맥동 (오로라) */
    var pulse = 0.75 + 0.25 * Math.sin(t * 0.011);
    titleFx.puffs.forEach(function (p, i) {
      p.x += p.vx; p.y += p.vy;
      if (p.x < -p.r) p.x = w + p.r; if (p.x > w + p.r) p.x = -p.r;
      if (p.y < -p.r) p.y = h + p.r; if (p.y > h + p.r) p.y = -p.r;
      var sprite = titlePuffSprite(p.hue);
      cx.globalAlpha = p.a * (0.72 + 0.38 * Math.sin(t * 0.013 + i * 1.7)) * pulse;
      cx.drawImage(sprite, p.x - p.r, p.y - p.r, p.r * 2, p.r * 2);
    });
    /* ①-2 다층 네불라 빛줄기 — 넓은 발광 띠 + 흰 심지 (그라디언트 없이 lighter 합성으로 빛을 냅니다) */
    var ribs = titleFx.ribbons || [];
    for (var ri = 0; ri < ribs.length; ri++) {
      var RB = ribs[ri];
      var rSteps = lite ? 6 : 10;
      var rBaseY = h * RB.y, rAmp = h * RB.amp;
      cx.beginPath();
      for (var rs = 0; rs <= rSteps; rs++) {
        var rx = (rs / rSteps) * (w + 200) - 100;
        var ry = rBaseY + Math.sin(rx * 0.0017 + t * 0.006 + RB.ph) * rAmp + Math.sin(rx * 0.0039 - t * 0.0042 + RB.ph) * rAmp * 0.34;
        if (rs === 0) cx.moveTo(rx, ry); else cx.lineTo(rx, ry);
      }
      cx.lineCap = 'round'; cx.lineJoin = 'round';
      var rA = RB.a * (0.62 + 0.38 * Math.sin(t * 0.0065 + RB.ph));
      /* 넓은 띠 → 중간 → 심지 순서로 겹쳐 그려 가장자리를 부드럽게 퍼지게 합니다 */
      var passes = [[1, 0.5], [0.62, 0.62], [0.3, 0.7]];
      for (var rp = 0; rp < passes.length; rp++) {
        cx.globalAlpha = rA * passes[rp][1];
        cx.strokeStyle = 'rgba(' + RB.hue + ',1)';
        cx.lineWidth = Math.max(14, h * RB.th * passes[rp][0]);
        cx.stroke();
      }
      cx.globalAlpha = rA * 0.42;
      cx.strokeStyle = 'rgba(255,255,255,.9)';
      cx.lineWidth = Math.max(1.2, h * RB.th * 0.1);
      cx.stroke();
    }
    /* 오로라 띠 — 위쪽을 가로지르는 부드러운 빛의 커튼 */
    if (titleFx.aurora) {
      var aur = titleFx.aurora;
      cx.globalAlpha = 0.5;
      for (var ai = 0; ai < aur.length; ai++) {
        var A = aur[ai];
        var ay = A.y + Math.sin(t * 0.007 + A.ph) * A.amp;
        cx.globalAlpha = A.a * (0.55 + 0.45 * Math.sin(t * 0.009 + A.ph));
        cx.drawImage(titlePuffSprite(A.hue), (A.x + t * A.drift) % (w + A.r * 2) - A.r, ay - A.r * 0.5, A.r * 2, A.r);
      }
    }
    cx.globalAlpha = 1;

    /* ② 아스트롤라베 — 서로 다른 기울기로 도는 다중 궤도 링 · 눈금 · 성좌 노드 */
    var rings = titleFx.rings || [];
    for (var r = 0; r < rings.length; r++) {
      var R = rings[r];
      var ang = R.spin * t + R.ph;
      cx.save();
      cx.translate(cxp, cyp);
      cx.rotate(R.tilt);
      cx.scale(1, R.flat);
      cx.rotate(ang);
      /* 링 본체 — 넓은 발광 헤일로 + 이중 실선으로 빛나는 궤도 */
      cx.beginPath();
      cx.arc(0, 0, R.radius, 0, Math.PI * 2);
      cx.strokeStyle = 'rgba(' + R.rgb + ',' + (R.alpha * 0.24).toFixed(3) + ')';
      cx.lineWidth = R.lw * 7.5;
      cx.stroke();
      cx.beginPath();
      cx.arc(0, 0, R.radius * 1.016, 0, Math.PI * 2);
      cx.strokeStyle = 'rgba(' + R.rgb + ',' + (R.alpha * 0.72).toFixed(3) + ')';
      cx.lineWidth = Math.max(0.7, R.lw * 0.7);
      cx.stroke();
      cx.strokeStyle = 'rgba(' + R.rgb + ',' + R.alpha.toFixed(3) + ')';
      cx.lineWidth = R.lw;
      cx.beginPath();
      cx.arc(0, 0, R.radius, 0, Math.PI * 2);
      cx.stroke();
      /* 눈금 (가장 바깥 링만) */
      if (R.ticks && !lite) {
        cx.beginPath();
        for (var k = 0; k < R.ticks; k++) {
          var ta = (k / R.ticks) * Math.PI * 2;
          var r1 = R.radius - (k % 6 === 0 ? 9 : 4);
          cx.moveTo(Math.cos(ta) * r1, Math.sin(ta) * r1);
          cx.lineTo(Math.cos(ta) * R.radius, Math.sin(ta) * R.radius);
        }
        cx.strokeStyle = 'rgba(' + R.rgb + ',' + (R.alpha * 1.6).toFixed(3) + ')';
        cx.lineWidth = 1;
        cx.stroke();
      }
      /* 성좌 노드 + 이웃 연결선 */
      if (R.nodes && R.nodes.length > 1) {
        cx.beginPath();
        for (var n2 = 0; n2 < R.nodes.length; n2++) {
          var a1 = R.nodes[n2], a2 = R.nodes[(n2 + 1) % R.nodes.length];
          cx.moveTo(Math.cos(a1) * R.radius, Math.sin(a1) * R.radius);
          cx.lineTo(Math.cos(a2) * R.radius, Math.sin(a2) * R.radius);
        }
        cx.strokeStyle = 'rgba(' + R.rgb + ',' + (R.alpha * 0.85).toFixed(3) + ')';
        cx.lineWidth = 0.9;
        cx.stroke();
        cx.beginPath();
        for (var n3 = 0; n3 < R.nodes.length; n3++) {
          var na = R.nodes[n3];
          var nx = Math.cos(na) * R.radius, ny = Math.sin(na) * R.radius;
          var nr = 1.5 + 1.4 * (0.5 + 0.5 * Math.sin(t * 0.05 + n3));
          cx.moveTo(nx + nr, ny);
          cx.arc(nx, ny, nr, 0, Math.PI * 2);
        }
        cx.fillStyle = 'rgba(255,244,214,' + Math.min(1, R.alpha * 4.2).toFixed(3) + ')';
        cx.fill();
      }
      /* 링 위를 도는 혜성 — 밝은 점 + 꼬리 */
      if (R.comet) {
        var ca = R.comet.ang + t * R.comet.sp;
        var cxx = Math.cos(ca) * R.radius, cyy = Math.sin(ca) * R.radius;
        var cg = cx.createRadialGradient(cxx, cyy, 0, cxx, cyy, 26);
        cg.addColorStop(0, 'rgba(255,255,255,.95)');
        cg.addColorStop(0.35, 'rgba(190,220,255,.45)');
        cg.addColorStop(1, 'rgba(150,190,255,0)');
        cx.fillStyle = cg;
        cx.beginPath(); cx.arc(cxx, cyy, 26, 0, Math.PI * 2); cx.fill();
      }
      /* 💠 궤도를 도는 빛의 구체 — 밝은 플레어 + 잔광 */
      var orbs = titleFx.orbs || [];
      for (var oi = 0; oi < orbs.length; oi++) {
        var O = orbs[oi];
        if (O.ring !== r) continue;
        var oan = O.ang + t * O.sp;
        var oxp = Math.cos(oan) * R.radius, oyp = Math.sin(oan) * R.radius;
        var oR = O.size * 3.6;
        var ogr = cx.createRadialGradient(oxp, oyp, 0, oxp, oyp, oR);
        ogr.addColorStop(0, 'rgba(255,255,255,.98)');
        ogr.addColorStop(0.24, 'rgba(' + O.hue + ',.7)');
        ogr.addColorStop(1, 'rgba(' + O.hue + ',0)');
        cx.fillStyle = ogr;
        cx.beginPath(); cx.arc(oxp, oyp, oR, 0, Math.PI * 2); cx.fill();
      }
      cx.restore();
    }

    /* ③ 별빛 (반짝 + 아주 느린 표류) */
    if (lite) {
      if (!titleFx.buckets) titleFx.buckets = [[], [], [], [], [], []];
      for (var b = 0; b < 6; b++) titleFx.buckets[b].length = 0;
      titleFx.stars.forEach(function (s) {
        s.ph += 0.012 * s.tw;
        s.y += s.sp * 0.16;
        if (s.y > h + 2) { s.y = -2; s.x = Math.random() * w; }
        var a = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(s.ph));
        var kk = Math.min(5, Math.max(0, Math.floor(a * 6)));
        titleFx.buckets[kk].push(s);
      });
      for (var bi = 0; bi < 6; bi++) {
        var list = titleFx.buckets[bi];
        if (!list.length) continue;
        cx.fillStyle = 'rgba(220,235,255,' + ((bi + 0.5) / 6).toFixed(3) + ')';
        cx.beginPath();
        for (var si = 0; si < list.length; si++) {
          var st = list[si];
          cx.moveTo(st.x + st.r, st.y);
          cx.arc(st.x, st.y, st.r, 0, Math.PI * 2);
        }
        cx.fill();
      }
    } else {
      titleFx.stars.forEach(function (s) {
        s.ph += 0.012 * s.tw;
        s.y += s.sp * 0.16;
        if (s.y > h + 2) { s.y = -2; s.x = Math.random() * w; }
        var a = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(s.ph));
        cx.fillStyle = 'rgba(220,235,255,' + a.toFixed(3) + ')';
        cx.beginPath(); cx.arc(s.x, s.y, s.r, 0, Math.PI * 2); cx.fill();
        if (s.r > 2.1) {
          cx.fillStyle = 'rgba(180,210,255,' + (a * 0.05).toFixed(3) + ')';
          cx.beginPath(); cx.arc(s.x, s.y, s.r * 2.6, 0, Math.PI * 2); cx.fill();
        }
      });
    }

    /* ③-2 ✦ 십자 반짝이 별 — 밝은 별 몇 개만 4각으로 반짝입니다 */
    var crosses = titleFx.crosses || [];
    for (var ci = 0; ci < crosses.length; ci++) {
      var cs = crosses[ci];
      if (cs.y < -12 || cs.y > h + 12) continue;
      var cA = 0.3 + 0.7 * (0.5 + 0.5 * Math.sin(cs.ph));
      var cR = (cs.r + 2.6) * (0.68 + 0.5 * (0.5 + 0.5 * Math.sin(cs.ph * 0.72)));
      titleSparkle(cx, cs.x, cs.y, cR, cA);
    }

    /* ④ 별똥별 — 더 자주, 더 길게, 밝은 머리 + 부드러운 꼬리 */
    var shootChance = lite ? 0.012 : 0.02;
    var shootMax = lite ? 2 : 4;
    if (Math.random() < shootChance && titleFx.meteors.length < shootMax) {
      var fromLeft = Math.random() < 0.5;
      var sp = (lite ? 7 : 9) + Math.random() * 6;
      titleFx.meteors.push({
        x: fromLeft ? -60 : w + 60, y: Math.random() * h * 0.6 + h * 0.03,
        vx: (fromLeft ? 1 : -1) * sp, vy: sp * (0.28 + Math.random() * 0.3),
        life: 0, max: (lite ? 80 : 110) + Math.random() * 60,
        hue: Math.random() < 0.35 ? '255,214,150' : '200,228,255'
      });
    }
    titleFx.meteors = titleFx.meteors.filter(function (m) {
      m.life += 1; m.x += m.vx; m.y += m.vy;
      var fade = Math.max(0, 1 - m.life / m.max);
      var tail = lite ? 22 : 36;
      var lg = cx.createLinearGradient(m.x, m.y, m.x - m.vx * tail, m.y - m.vy * tail);
      lg.addColorStop(0, 'rgba(255,255,255,' + (0.98 * fade).toFixed(3) + ')');
      lg.addColorStop(0.18, 'rgba(' + m.hue + ',' + (0.68 * fade).toFixed(3) + ')');
      lg.addColorStop(1, 'rgba(' + m.hue + ',0)');
      cx.strokeStyle = lg; cx.lineWidth = 2.4; cx.lineCap = 'round';
      cx.beginPath(); cx.moveTo(m.x, m.y); cx.lineTo(m.x - m.vx * tail, m.y - m.vy * tail); cx.stroke();
      /* 유성 꼬리 심지 — 머리에서 가까운 구간만 더 밝게 */
      cx.strokeStyle = 'rgba(255,255,255,' + (0.8 * fade).toFixed(3) + ')'; cx.lineWidth = 1.1;
      cx.beginPath(); cx.moveTo(m.x, m.y); cx.lineTo(m.x - m.vx * tail * 0.42, m.y - m.vy * tail * 0.42); cx.stroke();
      var hg = cx.createRadialGradient(m.x, m.y, 0, m.x, m.y, 12);
      hg.addColorStop(0, 'rgba(255,255,255,' + (0.95 * fade).toFixed(3) + ')');
      hg.addColorStop(0.4, 'rgba(' + m.hue + ',' + (0.4 * fade).toFixed(3) + ')');
      hg.addColorStop(1, 'rgba(200,228,255,0)');
      cx.fillStyle = hg;
      cx.beginPath(); cx.arc(m.x, m.y, 12, 0, Math.PI * 2); cx.fill();
      return m.life < m.max && m.x > -160 && m.x < w + 160 && m.y < h + 120;
    });

    /* ⑤ 손가락 · 마우스를 따라오는 별가루 (터치 반응 파티클) */
    var parts = titleFx.ptr || [];
    if (parts.length) {
      for (var pi = parts.length - 1; pi >= 0; pi--) {
        var q = parts[pi];
        q.x += q.vx; q.y += q.vy;
        q.vx *= 0.975; q.vy = q.vy * 0.975 + 0.012;
        q.life += 1;
        var pa = Math.max(0, 1 - q.life / q.max);
        if (pa <= 0) { parts.splice(pi, 1); continue; }
        cx.fillStyle = 'rgba(' + q.rgb + ',' + (pa * 0.9).toFixed(3) + ')';
        cx.beginPath(); cx.arc(q.x, q.y, q.r * (0.4 + pa), 0, Math.PI * 2); cx.fill();
      }
    }
    cx.globalCompositeOperation = 'source-over';
  }
  /* 한 프레임 그리기 — 최대 30fps(모바일 24fps) 로 제한해 배터리를 아낍니다 */
  function titleFxLoop(ts) {
    if (!titleOn) { titleFx.raf = 0; return; }
    if (titleFx.paused || document.hidden) { titleFx.raf = 0; return; }
    titleFx.raf = requestAnimationFrame(titleFxLoop);
    /* 🎞 60fps 목표 — 프레임이 밀리면(느린 기기) 자동으로 30fps 로 완화합니다 */
    var dt = titleFx.last ? (ts - titleFx.last) : 16;
    if (dt > 52) { titleFx.slow += 1; if (titleFx.slow > 20 && titleFx.gap < 33) { titleFx.gap = 33; titleFx.slow = 0; } }
    else if (dt < 24) { titleFx.slow = Math.max(0, titleFx.slow - 1); }
    if (ts - titleFx.last < titleFx.gap) return;
    titleFx.last = ts;
    titleFx.t += 1;
    var _t0 = (window.performance && performance.now) ? performance.now() : 0;
    titleFxDraw(titleFx.cv);
    if (_t0) titleFx.drawMs = Math.round(((titleFx.drawMs || 0) * 0.85 + ((performance.now() - _t0) * 0.15)) * 100) / 100;
    titleFx.fpsN += 1;
    if (!titleFx.fpsT) titleFx.fpsT = ts;
    else if (ts - titleFx.fpsT > 1000) { titleFx.fps = Math.round((titleFx.fpsN * 1000) / (ts - titleFx.fpsT)); titleFx.fpsT = ts; titleFx.fpsN = 0; }
  }
  function titleFxStart() {
    var cv = $('#tsCanvas');
    if (!cv) return;
    titleFx.reduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    titleFxResize(cv);
    titleFxStop();
    titleFx.paused = false;
    if (titleFx.reduced) { titleFxDraw(cv); return; }   // 모션 최소화 설정 존중 — 정지 화면 1장
    if (window.NebulaPerf && window.NebulaPerf.paused()) { titleFx.paused = true; return; }
    titleFx.last = 0;
    titleFx.raf = requestAnimationFrame(titleFxLoop);
    if (!titleFx._bound) {
      titleFx._bound = true;
      window.addEventListener('resize', function () { if (titleOn) { titleFxResize(cv); titleFxDraw(cv); } });
      /* ✨ 손가락·마우스를 따라오는 별가루 (타이틀에서만 · 최대 90개) */
      var tsEl = $('#titleScreen');
      if (tsEl) {
        var spawn = function (ev) {
          if (!titleOn || titleFx.reduced) return;
          var rect = cv.getBoundingClientRect();
          var x = ev.clientX - rect.left, y = ev.clientY - rect.top;
          var arr = titleFx.ptr;
          if (arr.length > 90) return;
          var hue = Math.random() < 0.5 ? '190,220,255' : (Math.random() < 0.5 ? '255,214,150' : '255,170,225');
          arr.push({
            x: x, y: y,
            vx: (Math.random() - 0.5) * 1.6, vy: (Math.random() - 0.5) * 1.6 - 0.35,
            r: 1.2 + Math.random() * 2.2, life: 0, max: 36 + Math.random() * 34, rgb: hue
          });
        };
        tsEl.addEventListener('pointermove', spawn, { passive: true });
        tsEl.addEventListener('pointerdown', function (ev) {
          for (var i = 0; i < 10; i++) spawn(ev);
        }, { passive: true });
      }
      document.addEventListener('visibilitychange', function () {
        if (document.hidden) {
          if (titleFx.raf) { titlePausedByHidden = true; titleFxPause(); }
        } else if (titlePausedByHidden) {
          titlePausedByHidden = false;
          if (titleOn) titleFxResume();
        }
      });
      /* 모달·연출이 닫히면 멈춰 있던 배경을 다시 켭니다 */
      if (window.NebulaPerf) {
        window.NebulaPerf.register({
          name: 'title', active: function () { return titleOn; },
          pausedState: function () { return titleFx.paused; },
          pause: titleFxPause, resume: titleFxResume
        });
      }
    }
  }

  /* 검증용 — 타이틀 FX 상태(프레임 수 · rAF · fps · 파티클) 확인 */
  window.__titleFxDebug = function () {
    return { raf: titleFx.raf, t: titleFx.t, fps: titleFx.fps, drawMs: titleFx.drawMs, gap: titleFx.gap, rings: (titleFx.rings || []).length, ptr: (titleFx.ptr || []).length, meteors: titleFx.meteors.length, lite: titleFx.lite, ribbons: (titleFx.ribbons || []).length, orbs: (titleFx.orbs || []).length, crosses: (titleFx.crosses || []).length };
  };

  /* ═══════════════════════════════════════════════════════════════════
   *  🎬 신규 픽업 등장 PV — 타이틀 → 홈 진입 직후 풀스크린 쇼케이스
   *  · 👑 편집 → 픽업 탭에서 ON/OFF + 테스트 미리보기 (/gacha/config/pickupPvEnabled)
   *  · 픽업 조합(1~2명)마다 유저당 1회 (state.pickupPvSeen) — 새 픽업으로 바뀌면 다시 1회
   *  · What's New 팝업 · 튜토리얼과는 겹치지 않게 PV 가 끝난 뒤에 이어집니다
   * ================================================================= */
  var pvOpen = false;
  var pvCtrl = null;
  var pvKeyNow = '';
  var pvSeenOnClose = false;
  function pickupPvCards() { try { return (E.pickupList ? E.pickupList() : []).slice(0, 2); } catch (e) { return []; } }
  function pickupPvKeyOf(list) { return (list || []).map(function (c) { return c.id; }).slice().sort().join('|'); }
  function pickupPvWanted() {
    if (!auth.user) return false;
    if (!pickupPvEnabled) return false;
    if (pvOpen) return false;
    var list = pickupPvCards();
    if (!list.length) return false;
    var key = pickupPvKeyOf(list);
    if (!key) return false;
    if (state && state.pickupPvSeen === key) return false;
    return true;
  }
  function pvSkillLine(c) {
    try {
      var sk = window.GachaSkills && GachaSkills.info ? GachaSkills.info(c, 0, 1) : null;
      if (!sk) return '';
      return sk.name + ' · ' + (sk.detail || sk.tag || '');
    } catch (e) { return ''; }
  }
  var PV_POS_LABEL = { dealer: '딜러', sub: '섭딜', support: '서포터', healer: '힐러' };
  /** PV 엔진(js/pv.js)에 넘길 카드 정보 — 이름 · 등급 · 속성 · 포지션 · 아트 */
  function pvCardData(c, withSkill) {
    var meta = (typeof META !== 'undefined' && META[c.grade]) || {};
    var elem = '';
    try { elem = ELEM_LABEL[elemOf(c)] || ''; } catch (e) { elem = ''; }
    return {
      id: c.id, name: c.name || '', title: c.title || '', grade: c.grade || '',
      gradeColor: meta.color || '', img: c.img || '', mediaType: c.mediaType || 'image',
      elementLabel: elem, positionLabel: PV_POS_LABEL[c.position] || '',
      skill: withSkill ? pvSkillLine(c) : ''
    };
  }
  function closePickupPv(opts) {
    if (!pvOpen) return;
    pvOpen = false;
    if (pvCtrl) { try { pvCtrl.destroy(); } catch (e) {} pvCtrl = null; }
    var root = document.getElementById('pickupPvRoot');
    if (root && root.parentNode) root.parentNode.removeChild(root);
    document.body.classList.remove('pv-on');
    if (pvSeenOnClose && auth.user && pvKeyNow) {
      state.pickupPvSeen = pvKeyNow;
      saveState({ immediate: true });
    }
    pvSeenOnClose = false;
    if (window.Sound && window.Sound.bgmStart) { try { window.Sound.bgmStart('home'); } catch (e) {} }
    var after = (opts && typeof opts.after === 'function') ? opts.after : null;
    if (after) { try { after(); } catch (e) {} }
    /* PV 뒤에 미뤄 둔 안내(튜토리얼 · 우편)가 있으면 이어서 */
    if (typeof titlePending !== 'undefined' && typeof titlePending.pvDeferred === 'function') {
      var _pvNext = titlePending.pvDeferred;
      titlePending.pvDeferred = null;
      setTimeout(_pvNext, 350);
    }
    /* What's New · 튜토리얼은 PV 가 끝난 뒤에 이어서 */
    setTimeout(function () {
      if (window.NebulaNewContent && window.NebulaNewContent.maybeShowWhatsNew) {
        try { window.NebulaNewContent.maybeShowWhatsNew(); } catch (e) {}
      }
    }, 700);
  }
  function pvGoWarp() {
    var list = pickupPvCards();
    closePickupPv({ after: function () {
      try { setBanner('pickup'); } catch (e) {}
      showWarp('pickup');
      if (list.length) {
        pickMainPickup((E.pickupCard && E.pickupCard() || list[0]).id);
        renderBanner(); renderStatus();
      }
    } });
  }
  /** 신규 픽업 PV 재생 — opts.preview 면 관리자 미리보기(시청 기록 X)
   *  화면 연출은 js/pv.js (카메라 무빙 · 파티클 · 시네마틱) 가 맡고,
   *  이 함수는 열림/닫힘 · 시청 기록 · [도약으로 이동] 라우팅만 담당합니다. */
  function showPickupPv(opts) {
    opts = opts || {};
    var list = pickupPvCards();
    if (!list.length) return false;
    if (pvOpen) return false;
    if (!opts.preview && !pickupPvWanted()) return false;
    if (!window.NebulaPv || !window.NebulaPv.play) return false;
    pvOpen = true;
    pvKeyNow = pickupPvKeyOf(list);
    pvSeenOnClose = !opts.preview;
    var isDouble = list.length > 1;
    var root = document.createElement('div');
    root.id = 'pickupPvRoot';
    root.className = 'pv-root' + (isDouble ? ' is-double' : '') + (opts.preview ? ' is-preview' : '');
    document.body.appendChild(root);
    document.body.classList.add('pv-on');
    var cards = list.map(function (c, i) { return pvCardData(c, !isDouble || i === 0); });
    pvCtrl = window.NebulaPv.play({
      root: root,
      cards: cards,
      double: isDouble,
      preview: !!opts.preview,
      renderCard: function (card, i) {
        var el = buildCard(list[i] || list[0], {});
        el.classList.add('pv-card');
        return el;
      },
      onWarp: pvGoWarp,
      onHome: function () { closePickupPv(); }
    });
    if (!pvCtrl) {
      pvOpen = false;
      pvSeenOnClose = false;
      if (root && root.parentNode) root.parentNode.removeChild(root);
      document.body.classList.remove('pv-on');
      return false;
    }
    return true;
  }
  window.NebulaPickupPv = {
    isOpen: function () { return pvOpen; },
    show: showPickupPv,
    close: closePickupPv,
    skip: function () { if (pvCtrl && pvCtrl.skip) { try { pvCtrl.skip(); } catch (e) {} } },
    wanted: pickupPvWanted,
    enabled: function () { return !!pickupPvEnabled; },
    key: function () { return pickupPvKeyOf(pickupPvCards()); },
    seen: function () { return state ? state.pickupPvSeen : null; }
  };

  function showTitle() {
    var el = $('#titleScreen');
    if (!el) return;
    titleOn = true;
    el.hidden = false;
    document.body.classList.add('title-on');
    renderTitleScreen();
    titleFxStart();
    syncMainBgm();
  }
  function hideTitle(opts) {
    var el = $('#titleScreen');
    if (el) el.hidden = true;
    if (auth.user) showHome();   // ✨ 타이틀을 닫으면 🏠 홈 로비로 진입
    if (!titleOn && !(opts && opts.force)) { if (el && !el.hidden) el.hidden = true; return; }
    titleOn = false;
    document.body.classList.remove('title-on');
    titleFxStop();
    syncMainBgm();
    /* 타이틀을 닫은 뒤 미뤄 둔 안내(튜토리얼 · 우편) 실행 — 신규 픽업 PV 가 있으면 그것을 먼저 */
    setTimeout(function () {
      function runDeferred() {
        if (titlePending.tutorial) {
          titlePending.tutorial = false;
          if (state.totalPulls === 0 && !state.tutorialDone && !tutActive) startTutorial();
        }
        if (titlePending.mail) {
          titlePending.mail = false;
          scanMailNotifications();
        }
        showSystemNotices();
      }
      try {
        if (window.NebulaPickupPv && window.NebulaPickupPv.wanted && window.NebulaPickupPv.wanted()) {
          titlePending.pvDeferred = runDeferred;
          if (window.NebulaPickupPv.show({})) return;
          titlePending.pvDeferred = null;
        }
      } catch (e) { titlePending.pvDeferred = null; }
      runDeferred();
    }, 420);
  }
  function bindTitleScreen() {
    var el = $('#titleScreen');
    if (el) {
      el.addEventListener('pointerdown', function (ev) {
        if (window.Sound && window.Sound.ui) window.Sound.ui('open');
        hideTitle({ force: true });
      });
      el.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); hideTitle({ force: true }); }
      });
    }
    var home = $('#btnTitle');
    if (home) home.addEventListener('click', function () {
      if (!auth.user) { showGate(); return; }
      showTitle();
    });
  }

  function applyUser(rec) {
    auth.user = { id: rec.id, nick: rec.nick || rec.id };
    var st = rec.state ? JSON.parse(JSON.stringify(rec.state)) : E.createState();
    state = E.normalize(st);
    if (!state.profile.nick) state.profile.nick = auth.user.nick;
    ensureAchState();
    if (!staminaInfinite()) {
      E.staminaTick(state, Date.now()); // ⚡ 오프라인 경과 자동 충전 정산 (100 미만일 때만 · 100 이상이면 기준 시각만 갱신)
      saveState();                      // ⚡ 번개 에너지 등 신규 필드 · 오프라인 충전분 저장
    }
    social = { friends: {}, incoming: {}, outgoing: {}, loaded: false, loading: null };
    brags = null;
    codesCache = null;
    friendMsg = '';
    resetMailLedger();
    sysNotices = { list: [], loaded: false, loading: null, showing: false, timer: null };
    writeSession();
    renderAccount();
    applyRoleUI();
    hideGate();
    schedulePublishProfile(4000);   // 🏆 로그인하면 내 최고 카드 요약을 새로 발행
    try { applyUpdateBadges(); } catch (e) {}
    renderBanner();
    renderStatus();
    refreshSocial();
    updateFriendDot();
    ensureMailState();
    startMailsForUser();
    loadSystemNotices(true);   // 📣 운영 통보(회수·오류 안내) — 있으면 타이틀 뒤에 인앱 팝업으로
    if (window.GachaPvp) GachaPvp.onLogin(BattleBridge);   // ⚔️ 친구 대결 초대 폴링 시작
    if (window.NebulaNewContent && window.NebulaNewContent.onUserReady) window.NebulaNewContent.onUserReady();
    if (window.NebulaNewContent && window.NebulaNewContent.loadFlags) {
      window.NebulaNewContent.loadFlags(true).then(function () {
        if (currentModal && ['adventure', 'friends', 'profile', 'profileEdit', 'admin'].indexOf(currentModal.id) >= 0) refreshModal();
      }, function () {});
    }
    startScheduleWatch();                                  // ⏰ 픽업 자동 전환 예약 감시
    startPresence();                                       // 🟢 실시간 접속자 수
    startLiveAnnouncements();                              // 📢 실시간 대박 뽑기 알림
    startDealWidget();                                     // 🔥 오늘의 특가 로테이션
    loadProfiles().then(function () {
      if (!auth.user) return;
      publishProfile(false);
      if (currentModal && ['friends', 'brags', 'profile'].indexOf(currentModal.id) >= 0) refreshModal();
      if (curScreen === 'home') renderHome();
    });
    if (!state.totalPulls && !state.charges && !Object.keys(state.owned || {}).length) {
      // 신규 시작: 안내는 상시 뽑기 튜토리얼 오버레이에서 보여 줍니다
    } else {
      toast(auth.user.nick + ' 님, 다시 오신 걸 환영해요! (🎫 ' + fmt(state.tickets) + ' · 🌌 ' + fmt(state.stdTickets || 0) + ' · ' + fmt(state.gems) + ')', 'gold');
    }
    // ✨ 타이틀 화면 먼저 (클릭하면 도약 화면으로)
    showTitle();
    // 🎓 신규 유저 튜토리얼: 타이틀을 닫은 뒤에 안내
    if (state.totalPulls === 0 && !state.tutorialDone) {
      titlePending.tutorial = true;
    }
    syncMainBgm();   // 🌌 타이틀 화면 BGM 시작
  }

  /* ── 신규 유저 상시 뽑기 튜토리얼 ─────────────────────────────────────── */
  var tutActive = false;
  function positionTutBubble() {
    var bub = $('#tutBubble');
    if (!bub || bub.hidden) return;
    var btn = $('#btnPull10');
    if (!btn) return;
    var r = btn.getBoundingClientRect();
    var bw = bub.offsetWidth || 250;
    var left = r.left + r.width / 2 - bw / 2;
    left = Math.max(10, Math.min((window.innerWidth || 360) - bw - 10, left));
    bub.style.left = left + 'px';
    bub.style.top = Math.max(8, r.top - (bub.offsetHeight || 84) - 12 + (window.scrollY || 0)) + 'px';
  }
  /* ── 🎓 가이드 투어 (모든 핵심 기능을 한 번씩) ─────────────────────────── */
  /* ── 🎓 가이드 투어 — 현재 UI 전체를 순서대로 안내 (v3.29 개편) ───────── */
  var TOUR_STEPS = [
    {
      screen: 'home',
      sel: '.home-grid',
      title: ico('home') + ' 홈 로비 — 하고 싶은 것만 크게, 한눈에',
      html: '이제 게임에 들어오면 <b>' + ico('home') + ' 홈 로비</b>가 먼저 나옵니다. 복잡한 작은 버튼 대신 <b>큰 카드</b>로 핵심 기능만 모았어요.<br>' +
            '<b>' + ico('warp') + ' 도약(뽑기)</b> · <b>' + ico('gamepad') + ' 돈 벌기</b> · <b>' + ico('shield') + ' 파티 편성</b> · <b>' + ico('book') + ' 도감·강화·레벨업</b> · <b>' + ico('shop') + ' 상점</b> · <b>' + ico('calendar') + ' 출석</b> — 누르면 바로 열립니다.'
    },
    {
      screen: 'home',
      sel: '#homeWarp',
      title: ico('warp') + ' 도약 (뽑기) — 여기서 카드를 뽑아요',
      html: '가장 중요한 <b>' + ico('warp') + ' 도약</b> 카드! 현재 픽업 캐릭터와 보유 티켓이 카드에 바로 보이고, 누르면 <b>지금의 뽑기 화면</b>으로 들어갑니다.<br>' +
            '뽑기 화면 왼쪽 WARP 레일에서 <b>' + ico('pickup') + ' 픽업 · ' + ico('rerun') + ' 복각 · ' + ico('galaxy') + ' 상시 · ' + ico('warp') + ' 파트너</b>를 골라 뽑아요. 언제든 상단 <b>' + ico('home') + ' 홈</b>으로 돌아올 수 있어요.'
    },
    {
      screen: 'home',
      sel: '#homeAttend',
      title: ico('calendar') + ' 출석 보상 — KST 하루 1회 은하옥',
      html: '<b>7일 출석 보드</b>로 매일 은하옥을 받아요 — 1일차 +30 … 7일차 <b>+150</b>! 하루 1회, <b>한국 시간 자정</b>에 새로 열립니다.<br>' +
            '아직 안 받았으면 카드에 <b>NEW</b> 배지가 뜨고, 연속 출석이 끊기면 1일차부터 다시 시작해요.'
    },
    {
      screen: 'home',
      sel: '#btnEnhance',
      title: ico('book') + ' 도감 · ' + ico('bolt') + ' 강화 · ' + ico('growth') + ' 레벨업',
      html: '카드를 모았으면 여기서 키워요 — <b>' + ico('bolt') + ' 중복 강화(+0~+10)</b>와 <b>' + ico('growth') + ' 카드 레벨(Lv.1~Lv.60)</b>이 함께 쌓입니다.<br>' +
            '<b>' + ico('potion') + ' 레벨업 물약</b>은 <b>' + ico('shop') + ' 상점 → ' + ico('sparkle') + ' 별빛 잔광</b>에서 사서 <b>' + ico('growth') + ' 레벨업</b> 탭에서 사용! 레벨 1당 <b>HP +1.5% · 공격 +1.2% · 방어 +1.0%</b>가 배틀·파티·친구 대전에 그대로 반영돼요.'
    },
    {
      screen: 'home',
      sel: '#homeShop',
      title: ico('shop') + ' 상점 교환 — ' + ico('fire') + ' 오늘의 특가까지',
      html: '<b>' + ico('sparkle') + ' 별빛 잔광</b>으로 티켓 · ' + ico('potion') + ' 물약 · ' + ico('dice') + ' 랜덤 카드 상자 · ' + ico('sparkle') + ' 찬란한 별빛을 사고, <b>' + ico('brightstar') + ' 찬란한 별빛 1,600개</b>로 <b>상시(픽뚫) SSS+ 캐릭터</b>를 직접 고를 수 있어요.<br>' +
            '매일 KST 자정에 바뀌는 <b>' + ico('fire') + ' 오늘의 특가</b>(20~50% 랜덤 할인 · 하루 한도)도 꼭 확인!'
    },
    {
      screen: 'home',
      sel: '.comm-chips',
      title: ico('medal') + ' 업적 · ' + ico('users') + ' 친구·대결 · ' + ico('trophy') + ' 자랑 · ' + ico('mailbox') + ' 우편함',
      html: '<b>' + ico('medal') + ' 업적</b> 보상을 받고, <b>' + ico('users') + ' 친구</b>를 추가해 <b>' + ico('sword') + ' 1:1 실시간 대결</b>을 즐기고, <b>' + ico('trophy') + ' 자랑 피드</b>에 자랑하고 <b>' + ico('mailbox') + ' 우편함</b> 선물을 챙기세요.<br>' +
            '배지 숫자는 <b>받을 것 · 새 소식</b>이 있다는 뜻이에요.'
    },
    {
      screen: 'warp',
      sel: '.banner-tabs',
      title: ico('warp') + ' WARP 세로 도약 — ' + ico('pickup') + ' 픽업 · ' + ico('rerun') + ' 복각 · ' + ico('galaxy') + ' 상시 · ' + ico('warp') + ' 파트너',
      html: '왼쪽 세로 리스트에서 배너를 고르면 오른쪽 무대에 <b>일러스트 · ' + ico('hourglass') + ' 종료 카운트다운 · 이름/설명 · 1회/10회 뽑기</b>가 나옵니다.<br>' +
            ico('pickup') + ' <b>메인 픽업 · ' + ico('rerun') + ' 복각</b> — 같은 <b>픽업 티켓</b>을 쓰고 <b>74뽑부터 1뽑마다 +6% · 90뽑 확정 · 50:50 픽뚫(천장 공유)</b>. 1~73뽑 SSS+ 기본 확률은 <b>0.01%</b> 극악!<br>' +
            ico('galaxy') + ' <b>상시</b> — 픽뚫(상시) 풀 전용. 새 계정 <b>상시 티켓 30장</b> + 첫 SSS+ 전까지 <b>10연차 7장 초보 할인 · 50뽑 확정</b>.<br>' +
            ico('warp') + ' <b>파트너</b> — 광추 도약! 등록된 파트너가 있으면 카드에 장착할 파트너를 모읍니다.'
    },
    {
      screen: 'warp',
      sel: '.pull-row',
      title: ico('card') + ' 카드를 클릭해서 뒤집어 공개 — A급 이상 빛 · SSS+ 풀스크린',
      html: '뽑으면 결과가 <b>모두 뒷면</b>으로 깔려요. <b>카드를 하나씩 클릭(터치)</b>하면 <b>3D 플립</b>으로 뒤집히며 공개!<br>' +
            '· <b>A급 이상</b>은 등급별 <b>전용 빛 오라</b>가 카드 주변에서 퍼지고 (A 청록 · S 사파이어 · SS 바이올렛 · SSS 황금 · SSS+ 프리즘)<br>' +
            '· <b>SSS+</b>는 클릭 시 <b>화면 전체 시네마틱 연출</b> 뒤에 압도적으로 등장!<br>' +
            '<b>' + ico('sparkle') + ' 모두 한 번에 열기</b>로 일괄 공개도 가능해요.'
    },
    {
      screen: 'warp',
      sel: '#pillGems',
      title: ico('jade') + ' 상단 재화 알약 — 은하옥 · 별빛 잔광 · 찬란한 별빛',
      html: '맨 위 알약을 누르면 <b>' + ico('shop') + ' 상점 교환</b>이 열려요 — <b>' + ico('ticket') + ' 픽업 · ' + ico('galaxy') + ' 상시 · ' + ico('sparkle') + ' 별빛 잔광 · ' + ico('brightstar') + ' 찬란한 별빛 · ' + ico('jade') + ' 은하옥</b> 보유량이 한눈에!<br>' +
            '· <b>' + ico('ticket') + ' 은하옥 교환</b> — <b>은하옥 160 = 티켓 1장</b> · ' + ico('coupon') + ' <b>충전 코드</b> 입력도 이 창에서<br>' +
            '· <b>' + ico('sparkle') + ' 별빛 잔광</b> — 뽑기마다 적립(E~B +10 · A +15 · S +20 · SS +30 · SSS +50 · SSS+ +100)<br>' +
            '· <b>' + ico('brightstar') + ' 찬란한 별빛</b> — <b>S급 이상</b>에서만 적립 → <b>20개 = 티켓 1장 · 무제한</b>'
    },
    {
      screen: 'warp',
      sel: '#btnEarn',
      title: ico('coin') + ' 돈 벌기 · ' + ico('map') + ' 모험 — ' + ico('sword') + ' 카드 배틀 · ' + ico('book') + ' 스토리 · ' + ico('tower') + ' 던전 · ' + ico('dragon') + ' 보스 레이드',
      html: '<b>' + ico('sword') + ' 카드 배틀</b> — ' + ico('shield') + ' <b>4인 파티</b>로 <b>여러 명의 적</b>과 싸워요. 난이도에 따라 <b>1~3페이즈</b>가 이어지고, 적을 눌러 <b>타겟</b>을 바꾸거나 광역 스킬을 써 보세요. 승리 <b>' + ico('jade') + ' +50 / +110 / +300</b>.<br>' +
            '<b>' + ico('map') + ' 모험</b> — ' + ico('book') + ' <b>스토리</b>(챕터 1~3 · 각 8장 24스테이지 · 총 72스테이지 · 최초 클리어 은하옥+물약) · ' + ico('tower') + ' <b>던전</b>(하루 3회 · 물약/은하옥/유물 상자) · ' + ico('dragon') + ' <b>보스 레이드</b>(클리어할수록 강해지는 보스 · 7일 쿨타임)!<br>' +
            '<b>' + ico('sword') + ' 친구 대결</b> — ' + ico('users') + ' 친구 목록의 <b>' + ico('sword') + ' 대결</b> 버튼으로 <b>1:1 실시간 턴제 배틀</b>! 승리 <b>+60</b> · 참가 <b>+15</b>.'
    },
    {
      screen: 'warp',
      sel: '#btnPull10',
      title: ico('gift') + ' 준비 완료 — ' + ico('galaxy') + ' 상시 10회 뽑기 시작!',
      html: '지금 <b>7장 초보 할인</b>으로 <b>' + ico('galaxy') + ' 상시 10연차</b>를 뽑아 보세요 — <b>50뽑 안에 SSS+ 확정!</b><br>' +
            '카드를 클릭해 뒤집고, <b>A급 이상 빛</b>과 <b>SSS+ 풀스크린</b>을 직접 확인해 보세요. ' + ico('brightstar') + ' 찬란한 별빛도 함께 쌓입니다!'
    }
  ];
  var tourIdx = 0;
  var tourFirstRun = false;

  function tourBubbleOn() {
    var bub = $('#tutBubble');
    if (!bub) {
      bub = document.createElement('div');
      bub.id = 'tutBubble';
      bub.className = 'tut-bubble';
      bub.setAttribute('role', 'status');
      bub.innerHTML = '<span class="tut-bub-spark" aria-hidden="true">' + ico('sparkle') + '</span><b>처음엔 7장으로 10연차!</b><span>50뽑 안에 SSS+ 확정!</span><i class="tut-bub-arrow" aria-hidden="true">▼</i>';
      document.body.appendChild(bub);
    }
    bub.hidden = false;
    positionTutBubble();
    setTimeout(positionTutBubble, 120);
    setTimeout(positionTutBubble, 400);
  }

  function placeTour() {
    var step = TOUR_STEPS[tourIdx];
    var spot = $('#tourSpot'), card = $('#tutCard');
    if (!step || !spot || !card || !$('#tutOverlay') || $('#tutOverlay').hidden) return;
    var vw = window.innerWidth || 360, vh = window.innerHeight || 640;
    var el = step.sel ? document.querySelector(step.sel) : null;
    var r = null;
    if (el && el.getBoundingClientRect) {
      var rr = el.getBoundingClientRect();
      if (rr.width > 0 || rr.height > 0) r = rr; else el = null;
    }
    if (!r) {                       // 대상이 없으면 화면 중앙 카드
      spot.style.display = 'none';
      card.classList.add('is-center');
      card.style.left = '50%';
      card.style.top = '50%';
      card.style.marginLeft = '-' + Math.round((card.offsetWidth || 320) / 2) + 'px';
      card.style.marginTop = '-' + Math.round((card.offsetHeight || 200) / 2) + 'px';
      return;
    }
    card.classList.remove('is-center');
    card.style.marginLeft = ''; card.style.marginTop = '';
    var pad = 7;
    spot.style.display = 'block';
    spot.style.left = Math.round(r.left - pad) + 'px';
    spot.style.top = Math.round(r.top - pad) + 'px';
    spot.style.width = Math.round(r.width + pad * 2) + 'px';
    spot.style.height = Math.round(r.height + pad * 2) + 'px';

    var cw = Math.min(360, vw - 24);
    card.style.width = cw + 'px';
    var ch = card.offsetHeight || 190;
    var left = Math.max(12, Math.min(vw - cw - 12, r.left + r.width / 2 - cw / 2));
    var top;
    if (vh - r.bottom > ch + 20) top = r.bottom + 14;
    else if (r.top > ch + 20) top = r.top - ch - 14;
    else top = Math.max(12, (vh - ch) / 2);
    card.style.left = Math.round(left) + 'px';
    card.style.top = Math.round(top) + 'px';
  }

  function renderTour() {
    var step = TOUR_STEPS[tourIdx];
    var ov = $('#tutOverlay');
    if (!step || !ov) { endTour(true, false); return; }
    /* 🏠 홈 로비 / 🌠 도약 단계에 맞춰 화면을 먼저 옮깁니다 */
    var scr = step.screen === 'home' ? 'home' : 'warp';
    if (scr !== curScreen) setScreen(scr, { keepScroll: true });
    ov.hidden = false;
    tutActive = true;
    document.body.classList.add('tut-on');
    $('#tourStep').textContent = (tourIdx + 1) + ' / ' + TOUR_STEPS.length;
    $('#tourTitle').innerHTML = step.title;
    $('#tourBody').innerHTML = step.html;
    $('#tourPrev').disabled = (tourIdx === 0);
    var isLast = (tourIdx === TOUR_STEPS.length - 1);
    var next = $('#tourNext');
    niText(next, isLast ? '🌌 상시 10회 뽑기 시작!' : '다음 →');
    next.classList.toggle('is-go', isLast);
    var target = step.sel ? document.querySelector(step.sel) : null;
    if (target && target.scrollIntoView) {
      try { target.scrollIntoView({ block: 'center', behavior: 'auto' }); } catch (e) {}
    }
    placeTour();
    setTimeout(placeTour, 50);
    setTimeout(placeTour, 240);
  }

  function startTour(opts) {
    opts = opts || {};
    if (!auth.user) { toast('로그인하면 가이드를 볼 수 있어요.', 'warn'); return; }
    /* 📣 업데이트 안내 팝업 · 약점 격파 튜토리얼과 겹치지 않게 — 둘이 끝난 뒤에 가이드를 시작합니다 */
    if (window.NebulaNewContent && ((window.NebulaNewContent.isWhatsNewOpen && window.NebulaNewContent.isWhatsNewOpen()) ||
        (window.NebulaNewContent.isWeaknessTutOpen && window.NebulaNewContent.isWeaknessTutOpen()))) {
      var tries = (opts._waitTries || 0) + 1;
      if (tries <= 40) {
        setTimeout(function () {
          var o = {}; for (var k in opts) o[k] = opts[k];
          o._waitTries = tries;
          startTour(o);
        }, 1200);
        return;
      }
    }
    if (!opts.force && state.totalPulls === 0 && state.tutorialDone) return;
    tourFirstRun = !!opts.first;
    tourIdx = 0;
    setBanner('standard');
    closeModal();
    if (TOUR_STEPS[0] && TOUR_STEPS[0].screen === 'home') setScreen('home', { keepScroll: true });
    window.addEventListener('resize', placeTour);
    window.addEventListener('scroll', placeTour, true);
    renderTour();
    $('#tourNext').onclick = function () {
      if (tourIdx >= TOUR_STEPS.length - 1) { endTour(true, true); return; }
      tourIdx += 1;
      renderTour();
    };
    $('#tourPrev').onclick = function () {
      if (tourIdx > 0) { tourIdx -= 1; renderTour(); }
    };
    $('#tourSkip').onclick = function () {
      endTour(true, false);
      toast('가이드를 닫았어요. 상단 [🎓 가이드]로 언제든 다시 볼 수 있어요.');
    };
  }

  function endTour(done, showBubble) {
    var ov = $('#tutOverlay'); if (ov) ov.hidden = true;
    window.removeEventListener('resize', placeTour);
    window.removeEventListener('scroll', placeTour, true);
    document.body.classList.remove('tut-on');
    if (state && !state.tutorialDone && done) { state.tutorialDone = true; saveState(); }
    if (showBubble) {
      setBanner('standard');
      if (curScreen !== 'warp') setScreen('warp', { keepScroll: true });
      var pr = document.querySelector('.pull-row');
      if (pr && pr.scrollIntoView) { try { pr.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) { pr.scrollIntoView(); } }
      tourBubbleOn();
    } else {
      tutActive = false;
      var bub = $('#tutBubble'); if (bub) bub.hidden = true;
    }
  }

  function startTutorial() { startTour({ first: true, force: true }); }
  function finishTutorial(saveDone) { endTour(!!saveDone, false); }

  function signup(idRaw, pw, nick) {
    var id = normId(idRaw);
    return FB.loadUser(id).catch(function () { return null; }).then(function (existing) {
      if (existing && existing.hash) throw '이미 사용 중인 아이디예요. 다른 아이디를 쓰거나 로그인해 주세요.';
      var salt = newSalt();
      return hashPw(pw, salt).then(function (hash) {
        var now = Date.now();
        var fresh = E.createState();
        var rec = { id: id, nick: nick, salt: salt, hash: hash, created: now, updatedAt: now, state: fresh };
        return FB.saveUser(id, rec).then(function () {
          applyUser(rec);
          logActivity('signup', '@' + id + ' 회원가입 · 닉네임 ' + nick, { nick: nick });
          toast('@' + id + ' 계정으로 시작합니다! 🎉', 'gold');
        }, function () {
          throw '서버에 가입 정보를 저장하지 못했어요. 인터넷 연결을 확인해 주세요.';
        });
      });
    });
  }

  function login(idRaw, pw) {
    var id = normId(idRaw);
    if (!validId(id)) throw '아이디는 영문 소문자·숫자·밑줄 3~16자예요.';
    return FB.loadUser(id).then(function (rec) {
      if (!rec || !rec.hash) throw '그 아이디를 찾을 수 없어요. 아이디를 확인하거나 회원가입해 주세요.';
      return hashPw(pw, rec.salt || '').then(function (hash) {
        if (hash !== rec.hash) throw '비밀번호가 맞지 않아요.';
        applyUser(rec);
        logActivity('login', '@' + id + ' 로그인 · 🎫 ' + fmt(state.tickets) + ' · 🌌 ' + fmt(state.stdTickets || 0) + ' · <i class="jade" aria-hidden="true"></i> ' + fmt(state.gems),
          { tickets: state.tickets, stdTickets: state.stdTickets || 0, gems: state.gems });
        toast('@' + id + ' 로그인 완료 · 서버에서 기록을 불러왔어요.', 'gold');
      });
    }, function () {
      throw '서버에 연결할 수 없어요. 인터넷 연결을 확인해 주세요.';
    });
  }

  function logout() {
    if (auth.user) { logActivity('logout', '@' + auth.user.id + ' 로그아웃'); }
    if (auth.user) flushState();
    presenceLeave();
    stopPresence();
    stopLiveAnnouncements();
    clearTimeout(pushTimer);
    auth.user = null;
    state = E.createState();
    social = { friends: {}, incoming: {}, outgoing: {}, loaded: false, loading: null };
    brags = null;
    codesCache = null;
    try { if (storageOK) localStorage.removeItem(SESS_KEY); } catch (e) {}
    stopMailsForUser();
    if (window.GachaPvp) GachaPvp.onLogout();   // ⚔️ 친구 대결 초대 폴링 중지
    applyRoleUI();
    closeModal();
    var res = $('#results');
    if (res) { res.hidden = true; res.setAttribute('aria-hidden', 'true'); }
    var sm = $('#summon');
    if (sm) { sm.hidden = true; sm.setAttribute('aria-hidden', 'true'); }
    document.body.style.overflow = '';
    bgmDuck.modal = false; bgmDuck.pull = false;
    hideTitle({ force: true });
    stopAllBgm();
    renderBanner();
    renderStatus();
    showGate();
    toast('로그아웃했어요.');
  }

  function autoLogin() {
    var sess = readSession();
    if (!sess || !sess.id) { showGate(); return; }
    setBoot(true);
    FB.loadUser(sess.id).then(function (rec) {
      setBoot(false);
      if (!rec || !rec.hash) {
        try { if (storageOK) localStorage.removeItem(SESS_KEY); } catch (e) {}
        showGate();
        return;
      }
      applyUser(rec);
      toast('자동 로그인 · @' + rec.id + '님의 기록을 서버에서 불러왔어요.', 'gold');
    }, function (err) {
      setBoot(false);
      console.warn('자동 로그인 서버 연결 실패', err);
      if (sess.state) {
        applyUser({ id: sess.id, nick: sess.nick || sess.id, state: sess.state });
        toast('서버에 연결되지 않아 마지막 저장본으로 시작했어요.', 'warn');
      } else {
        showGate();
        toast('서버에 연결할 수 없어요. 잠시 후 다시 시도해 주세요.', 'warn');
      }
    });
  }

  function bindAuth() {
    $$('.auth-tab, .auth-link').forEach(function (b) {
      b.addEventListener('click', function () { showAuthTab(b.dataset.auth); });
    });
    $('#loginForm').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var errEl = $('#loginErr'), btn = $('#loginSubmit');
      var id = $('#loginId').value, pw = $('#loginPw').value;
      errEl.textContent = '';
      if (!id.trim() || !pw) { errEl.textContent = '아이디와 비밀번호를 입력해 주세요.'; return; }
      btn.disabled = true; btn.textContent = '로그인 중…';
      login(id, pw).then(function () {
        btn.disabled = false; btn.textContent = '로그인';
        $('#loginPw').value = '';
      }, function (err) {
        btn.disabled = false; btn.textContent = '로그인';
        errEl.textContent = errText(err);
      });
    });
    $('#signupForm').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var errEl = $('#signupErr'), btn = $('#signupSubmit');
      errEl.textContent = '';
      var id = $('#signupId').value, nick = $('#signupNick').value.trim();
      var pw = $('#signupPw').value, pw2 = $('#signupPw2').value;
      if (!validId(normId(id))) { errEl.textContent = '아이디는 영문 소문자·숫자·밑줄 3~16자로 만들어 주세요.'; return; }
      if (!nick) { errEl.textContent = '닉네임을 입력해 주세요.'; return; }
      if (nick.length > 12) { errEl.textContent = '닉네임은 12자 이하로 해 주세요.'; return; }
      if (pw.length < 4) { errEl.textContent = '비밀번호는 4자 이상으로 해 주세요.'; return; }
      if (pw !== pw2) { errEl.textContent = '비밀번호가 서로 달라요.'; return; }
      btn.disabled = true; btn.textContent = '가입 중…';
      signup(id, pw, nick).then(function () {
        btn.disabled = false; btn.textContent = '회원가입하고 시작하기';
        $('#signupPw').value = ''; $('#signupPw2').value = '';
      }, function (err) {
        btn.disabled = false; btn.textContent = '회원가입하고 시작하기';
        errEl.textContent = errText(err);
      });
    });
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  🌟 Special Warp & Special Partner (별 등급 ★1 ~ ★5) — 화면 · 뽑기 · 관리자
   * ------------------------------------------------------------------
   *  · 왼쪽 WARP 레일: #tabSpecial(Special Warp) · #tabSpecialPartner(Special Partner)
   *  · 일반/파트너(SSS+)와 완전히 분리: 전용 티켓(state.specialTickets) ·
   *    전용 스택(state.specialPity / state.spPartnerPity) · 전용 기록
   *  · 180뽑째부터 확률 UP(소프트 피티) → 200뽑 확정 · ★5 50:50 픽업/픽뚫 (기본 0.005%)
   *  · 스페셜 캐릭터는 실제 카드로 지급 → 도감 · 강화 · 레벨업 · 파티 · 배틀 · 자랑
   *  · Special Partner는 광추처럼 카드에 장착 (HP · 공격 · 방어 보너스)
   * ================================================================== */
  var SPE = window.SpecialEngine;
  var SPEC_ICON = '<i class="spect" aria-hidden="true"></i>';
  var specPulling = false;
  var specialCharsMap = {};
  var specialPartnersMap = {};
  var specialPickupId = null;
  var specialPartnerPickupId = null;
  var specialCharsSource = null;
  var specialPartnersSource = null;
  var SPEC_EMBER = { 5: 100, 4: 50, 3: 30, 2: 15, 1: 10 };
  /* ★5 아래는 일반 등급 — 일반 뽑기와 같은 감각의 별빛 잔광 */
  var SPEC_GRADE_EMBER = { 'A': 15, 'S': 20, 'SS': 30, 'SSS': 50, 'SSS+': 100 };
  var SPEC_STAR = { 5: 40, 4: 16, 3: 8, 2: 0, 1: 0 };

  function specKindOf(b) { return b === 'specialpartner' ? 'partner' : 'character'; }
  function isSpecialBanner(b) { return b === 'special' || b === 'specialpartner'; }
  function specHard() { return (SPE && SPE.CONFIG ? SPE.CONFIG.hardPity : 200); }
  function specSoft() { return (SPE && SPE.CONFIG ? SPE.CONFIG.softStart : 180); }
  function specOpen(kind) { return kind === 'partner' ? !!(SPE && SPE.partnersOpen()) : !!(SPE && SPE.charactersOpen()); }
  function specRateTxt(r) { return r >= 100 ? '100%' : (r < 1 ? r.toFixed(2) : r.toFixed(1)) + '%'; }
  function specStarsHtml(n, cls) {
    var out = '';
    for (var i = 1; i <= 5; i++) out += '<i' + (i <= n ? '' : ' class="off"') + '>★</i>';
    return '<span class="spec-stars' + (cls ? ' ' + cls : '') + '" aria-label="별 ' + n + '개">' + out + '</span>';
  }

  /* ── 데이터 (/gacha/specialCharacters · /gacha/specialPartners) ───────── */
  function applySpecialChars(map) {
    specialCharsMap = (map && typeof map === 'object' && !Array.isArray(map)) ? map : {};
    if (SPE) {
      SPE.setCharacters(specialCharsMap);
      SPE.setCharPickup(specialPickupId);
    }
    refreshPool();     // 스페셜 캐릭터를 카드 풀(=도감·파티·배틀)에 합칩니다
    renderBanner();
    renderStatus();
    if (currentModal && currentModal.id === 'admin' && adminTab === 'special') refreshAdminKeepScroll();
  }
  function applySpecialPartners(map) {
    specialPartnersMap = (map && typeof map === 'object' && !Array.isArray(map)) ? map : {};
    if (SPE) {
      SPE.setPartners(specialPartnersMap);
      SPE.setPartnerPickup(specialPartnerPickupId);
      if (E.setSpecialPartners) E.setSpecialPartners(SPE.partners());   // 카드 장착 슬롯 연결
    }
    renderBanner();
    renderStatus();
    if (currentModal && currentModal.id === 'admin' && adminTab === 'special') refreshAdminKeepScroll();
  }
  function loadSpecial() {
    return Promise.all([
      FB.get('/specialCharacters').then(function (d) { applySpecialChars(d || {}); return d; }, function () { return null; }),
      FB.get('/specialPartners').then(function (d) { applySpecialPartners(d || {}); return d; }, function () { return null; })
    ]);
  }
  /* 📡 스페셜 캐릭터 · 파트너도 90초 폴링 — 소켓을 열지 않아 저장용 연결을 남겨 둡니다 */
  function subscribeSpecial() {
    pollWhenVisible('special', 90000, function () { loadSpecial(); });
  }

  /* ── Special Partner 아트 (광추 스타일 · 별 등급) ─────────────────────────── */
  function specArtHtml(p, cls) {
    var grade = (p && p.grade) || '★1';
    var meta = META[grade] || META['★1'] || { color: '#ffd166' };
    var body = (p && p.img)
      ? '<img class="sa-img" src="' + esc(p.img) + '" alt="' + esc((p.name || '') + ' 일러스트') + '" />'
      : '<span class="sa-rays" aria-hidden="true"></span><i class="sa-ring" aria-hidden="true"></i><b class="sa-mark" aria-hidden="true">' + ico('warp') + '</b>';
    return '<div class="' + (cls || 'sup-art') + ' ' + gradeClass(grade) + '" style="--g:' + meta.color + '">' + body +
      '<span class="sa-grade">' + esc(grade) + '</span></div>';
  }
  function specTargetLabel(p) {
    if (!p) return '';
    if (!p.targetCardId) return '전체 공용';
    var c = E.BY_ID[p.targetCardId];
    return (c ? c.name : p.targetCardId) + ' 전용';
  }

  /* ── 배너 무대 ────────────────────────────────────────────────────────── */
  function renderSpecialBanner(isPartner) {
    var stageEl = $('#heroStage');
    if (stageEl) {
      stageEl.classList.add('is-special-mode');
      stageEl.classList.remove('is-partner-mode');
    }
    var hero = $('#heroArt');
    var eyebrow = document.querySelector('.hero .eyebrow');
    var factsEl = $('#heroFacts');
    var titleEl = $('#bannerTitle');
    var open = specOpen(isPartner ? 'partner' : 'character');
    var pick = open ? (isPartner ? SPE.partnerPickup() : SPE.charPickup()) : null;

    if (eyebrow) {
      eyebrow.innerHTML = '<span class="pulse-dot"></span> ' +
        (isPartner ? 'SPECIAL PARTNER · ★5 ONLY' : 'SPECIAL WARP · ★5 ONLY');
    }
    if (!open || !pick) {
      titleEl.textContent = isPartner ? 'Special Partner' : 'Special Warp';
      titleEl.classList.remove('long');
      $('#bannerSub').textContent = isPartner ? 'Special Partner 준비 중' : '스페셜 캐릭터 준비 중';
      $('#bannerNote').innerHTML = ico('lock') + ' 관리자가 ' + esc(isPartner ? 'Special Partner' : '스페셜 캐릭터') +
        '를 1명 이상 추가하면 이 칸이 자동으로 열립니다. (' + ico('crown') + ' 편집 → ' + ico('brightstar') + ' 스페셜)';
      if (factsEl) factsEl.innerHTML =
        '<li><b>★5</b><span>최고 등급</span></li>' +
        '<li><b>' + specSoft() + '</b><span>뽑부터 확률 UP</span></li>' +
        '<li><b>' + specHard() + '</b><span>뽑 확정</span></li>' +
        '<li><b>0</b><span>등록된 ' + (isPartner ? '파트너' : '캐릭터') + '</span></li>';
      if (hero) hero.innerHTML = '<div class="spec-lock">' + ico('lock') + '<b>COMING SOON</b>' +
        '<small>' + ico('crown') + ' 편집 → ' + ico('brightstar') + ' 스페셜에서 추가하면 바로 열립니다</small></div>';
      renderBannerTimer();
      return;
    }

    titleEl.textContent = pick.name;
    titleEl.classList.toggle('long', String(pick.name).length > 8);
    var sub = isPartner ? (pick.sub || specTargetLabel(pick)) : (pick.title || '');
    $('#bannerSub').textContent = sub ? (sub + ' — ' + pick.grade + (isPartner ? ' PARTNER' : ' SPECIAL')) : (pick.grade + ' SPECIAL');
    var line = [];
    if (isPartner) {
      var b = pick.bonus || {};
      if (b.hp) line.push('HP +' + fmt(b.hp));
      if (b.atk) line.push('공격 +' + fmt(b.atk));
      if (b.def) line.push('방어 +' + fmt(b.def));
    } else {
      var st = pick.stats || {};
      if (st.hp) line.push('HP ' + fmt(st.hp));
      if (st.atk) line.push('공격 ' + fmt(st.atk));
      if (st.def) line.push('방어 ' + fmt(st.def));
    }
    $('#bannerNote').innerHTML = specStarsHtml(pick.stars) + ' ' +
      (line.length ? esc(line.join(' · ')) + ' — ' : '') +
      (pick.effect ? esc(pick.effect) + ' — ' : (pick.desc ? esc(pick.desc) + ' — ' : '')) +
      '<b>★★★★★만 스페셜 ' + (isPartner ? '파트너' : '캐릭터') + '</b> — 그 아래 등급(SSS+~E)은 <b>일반 카드 풀</b>에서 그대로 나오고, <b>SSS+ 카드 전원은 픽뚫</b>로도 등장합니다 · ' +
      '★5 등장 시 <b>매번 50% 픽업 · 50% 픽뚫</b>(확천 없음 — 매 ★5마다 항상 50:50) · ' +
      '<b>' + specSoft() + '뽑째부터 확률 UP · ' + specHard() + '뽑 확정</b>';
    if (factsEl) {
      factsEl.innerHTML =
        '<li><b>★5</b><span>스페셜 등급</span></li>' +
        '<li><b>50<span>%</span></b><span>픽업 확률</span></li>' +
        '<li><b>' + specHard() + '</b><span>뽑 확정</span></li>';
    }
    if (hero) {
      hero.innerHTML = '';
      var wrap = document.createElement('div');
      wrap.className = 'spec-hero';
      if (isPartner) {
        wrap.innerHTML = specArtHtml(pick, 'sup-hero-art') +
          '<b class="spec-ribbon">' + ico('warp') + ' Special Partner</b>';
      } else {
        wrap.appendChild(buildCard(pick, {}));
        var rib = document.createElement('b');
        rib.className = 'spec-ribbon';
        niText(rib, ico('sparkle') + ' 픽업 스페셜');
        wrap.appendChild(rib);
      }
      hero.appendChild(wrap);
      addAuraStars(hero);
    }
    var rp = $('#rerunPickRow');
    if (rp) { rp.hidden = true; rp.innerHTML = ''; }
    renderBannerTimer();
  }

  /** renderStatus 안에서 쓰는 안내 문구 */
  function specHintText(lock, isPartner) {
    if (lock) return isPartner ? 'Special Partner 등록 대기 중' : '스페셜 캐릭터 등록 대기 중';
    var kind = isPartner ? 'partner' : 'character';
    var pity = SPE.pityOf(state, kind);
    var rate = SPE.rate5(pity);
    return '현재 ' + fmt(pity) + '뽑째 · 다음 ★5 ' + specRateTxt(rate) + ' · ' + specSoft() + '뽑부터 UP · ' + specHard() + '뽑 확정 · 매 ★5마다 항상 50:50 (확천 없음) · ★5 아래는 일반 카드(SSS+ 픽뚫 포함)';
  }

  /* ── 뽑기 실행 (탭 정합 가드 — 다른 배너 티켓이 새지 않게) ─────────────── */
  async function doSpecialPull(n) {
    if (specPulling) return;
    var domNow = selectedBannerDom();
    var banner = isSpecialBanner(domNow) ? domNow : (isSpecialBanner(curBanner) ? curBanner : null);
    if (!banner) {                       // 화면에 보이는 탭이 스페셜이 아니면 원래 배너로
      if (isPartnerBanner(domNow) || isPartnerBanner(curBanner)) doSupporterPull(n);
      else doPull(n);
      return;
    }
    var kind = specKindOf(banner);
    if (!auth.user) { showGate(); return; }
    if (!specOpen(kind)) {
      toast(kind === 'partner' ? '아직 등록된 Special Partner가 없어요. 관리자가 추가하면 열립니다.' : '아직 등록된 스페셜 캐릭터가 없어요. 관리자가 추가하면 열립니다.', 'warn');
      renderBanner(); renderStatus();
      return;
    }
    var count = (n >= 10) ? 10 : 1;
    var cost = (count >= 10) ? SPE.CONFIG.costTen : SPE.CONFIG.costSingle;
    var bal = Math.max(0, Number(state.specialTickets) || 0);
    if (bal < cost) {
      var shortfall = cost - bal;
      var gemNeed = shortfall * (CFG.gemPerSpecTicket || CFG.gemPerTicket || 240);
      if ((state.gems || 0) >= gemNeed) {
        var ok = await appExchangeConfirm({
          ticketName: '스페셜 티켓', count: count, bal: bal, cost: cost,
          shortfall: shortfall, gemNeed: gemNeed, gems: state.gems || 0
        });
        if (!ok) return;
        var ex = E.exchange(state, shortfall, 'special');
        if (ex.error) { toast('은하옥이 부족합니다.', 'warn'); return; }
        saveState();
        renderStatus();
      } else {
        toast('스페셜 티켓이 부족해요 · ' + shortfall + '장 부족 (은하옥 ' + fmt(gemNeed) + ' 필요) · 상점에서 교환할 수 있어요', 'warn');
        return;
      }
    }
    specPulling = true;
    var res = SPE.pullMany(state, count, null, kind, { ignoreCap: isOwner() });
    if (res.error === 'SPECIAL_LOCKED' || res.error === 'SPECIAL_PARTNER_LOCKED') {
      specPulling = false;
      toast('아직 등록된 스페셜 ' + (kind === 'partner' ? '파트너' : '캐릭터') + '가 없어요.', 'warn');
      renderBanner(); renderStatus();
      return;
    }
    if (res.error === 'CARD_CAP') {
      specPulling = false;
      showCardCapModal();
      return;
    }
    if (res.error || !res.results || !res.results.length) {
      specPulling = false;
      toast('뽑기를 진행할 수 없습니다.', 'warn');
      return;
    }
    var emberGain = 0, starGain = 0;
    res.results.forEach(function (r) {
      emberGain += (r.stars === 5 ? SPEC_EMBER[5] : (SPEC_GRADE_EMBER[r.grade] || SPEC_EMBER[1]));
      starGain += SPEC_STAR[r.stars] || 0;
    });
    state.embers = (state.embers || 0) + emberGain;
    state.starlight = (state.starlight || 0) + starGain;
    lastEmberGain = emberGain;
    lastStarGain = starGain;
    saveState();
    renderStatus();
    renderBanner();
    var bestR = res.results.reduce(function (a, b) { return (b.stars > a.stars) ? b : a; }, res.results[0]);
    logActivity('pull', (kind === 'partner' ? '🌟 Special Partner ' : '🌟 Special Warp ') + count + '회 뽑기 · 최고 ' + bestR.grade + ' ' + bestR.name,
      {
        count: count, banner: banner,
        cards: res.results.map(function (r) { return { n: r.name, g: r.grade, f: !!r.featured, nw: !!r.isNew }; })
      });
    postSpecialBrag(res.results);
    if (window.Sound && window.Sound.ambience) window.Sound.ambience.stop(0.45);
    bgmDuck.pull = true; syncMainBgm();
    var hasFive = res.results.some(function (r) { return r.stars === 5; });
    var reveal = res.results.map(function (r) {
      if (!r.partner) return r;          // ★5 아래 등급은 일반 카드 그대로
      return {
        kind: 'partner',
        cardId: r.cardId,
        name: r.name,
        card: SPE.partnerCard(r.partner),
        grade: r.grade,
        stars: r.stars,
        featured: !!r.featured,
        guaranteed: false,
        isNew: !!r.isNew,
        banner: 'specialpartner',
        cycle: r.cycle || 0,
        t: r.t
      };
    });
    Summon.start({ count: count, sssPlus: hasFive, theme: 'special', five: hasFive }).then(function (skipped) {
      showResults(reveal, { skip: !!skipped });
      specPulling = false;
    });
  }

  /** ★5 자동 자랑 — 자랑 피드(/gacha/brags)에 바로 등록 */
  function postSpecialBrag(results) {
    if (!auth.user || !results || !results.length) return;
    try { if (isTestUserId(auth.user.id)) return; } catch (e) {}
    var tops = results.filter(function (r) { return r && r.stars === 5; });
    if (!tops.length) return;
    var rep = E.representativeCard(state);
    tops.slice(0, 2).forEach(function (r) {
      var rec = {
        uid: auth.user.id,
        nick: auth.user.nick,
        cardId: r.cardId,
        cardName: r.name,
        grade: '★5',
        stars: 5,
        featured: !!r.featured,
        fresh: !!r.isNew,
        bestCardId: rep ? rep.id : null,
        bestGrade: rep ? rep.grade : null,
        auto: true,
        kind: r.partner ? 'specialPartner' : 'special',
        t: Date.now()
      };
      FB.addBrag(rec).then(function () { brags = null; }, function () {});
    });
  }

  /* ── 내 스페셜 보관함 (캐릭터 + 파트너) ─────────────────────────────────── */
  function openSpecialBox() {
    if (!auth.user) { showGate(); return; }
    openModal('specbox', ico('brightstar') + ' 내 스페셜', renderSpecialBox);
  }
  function renderSpecialBox(body) {
    var chars = (SPE.characters() || []).filter(function (c) { return ownedCount(c.id) > 0; });
    var parts = (SPE.partners() || []).filter(function (p) { return SPE.invOf(state, p.id) > 0; });
    var charHtml = chars.length ? chars.map(function (c) {
      var item = document.createElement('div');
      item.className = 'col-item';
      item.appendChild(buildCard(c, { count: ownedCount(c.id), enhance: enhLevel(c.id), cardLv: cardLv(c.id), showNew: false }));
      return item.outerHTML;
    }).join('') : '<p class="empty-note">아직 뽑은 스페셜 캐릭터가 없어요.</p>';
    var partHtml = parts.length ? parts.map(function (p) {
      return '<div class="sv-item">' + specArtHtml(p, 'sv-art') +
        '<div class="sv-main"><div class="sv-name">' + specStarsHtml(p.stars) + ' <b>' + esc(p.name) + '</b></div>' +
        '<p class="sv-sub">' + esc(p.sub || specTargetLabel(p)) + '</p>' + supBonusChips(p.bonus, 'sm') + '</div>' +
        '<div class="sv-acts"><span class="cnt-pill">×' + fmt(SPE.invOf(state, p.id)) + '</span></div></div>';
    }).join('') : '<p class="empty-note">아직 뽑은 Special Partner가 없어요.</p>';
    body.innerHTML =
      '<p class="sub-h">' + ico('brightstar') + ' 스페셜 캐릭터 <span class="cnt-pill">' + chars.length + '종</span></p>' +
      '<div class="col-grid">' + charHtml + '</div>' +
      '<p class="sub-h" style="margin-top:18px">' + ico('warp') + ' Special Partner <span class="cnt-pill">' + parts.length + '종</span></p>' +
      '<div class="sv-list">' + partHtml + '</div>' +
      '<div class="p-actions"><button class="ghost-btn" type="button" data-close="1">닫기</button></div>';
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  👑 관리자 — 🌟 스페셜 관리 탭 (Special Warp 캐릭터 · Special Partner)
   * ================================================================== */
  var specForm = { kind: 'character', editId: null, img: '', stars: 5 };

  function specRecord(kind, id) {
    return kind === 'partner' ? SPE.partnerById(id) : SPE.charById(id);
  }

  function renderSpecialTab(box) {
    var isP = specForm.kind === 'partner';
    var list = isP ? (SPE.partners() || []) : (SPE.characters() || []);
    var pick = isP ? SPE.partnerPickup() : SPE.charPickup();
    var pickId = pick ? pick.id : '';
    var edit = specForm.editId ? specRecord(specForm.kind, specForm.editId) : null;
    var end = isP ? Number(bannerEnds.specialPartner) || 0 : Number(bannerEnds.special) || 0;

    var rowHtml = list.length ? list.map(function (x) {
      var on = x.id === pickId;
      var inG = x.inGacha !== false;
      var offPool = x.offBanner !== false;
      return '<div class="sv-item' + (on ? ' is-pick' : '') + (inG ? '' : ' is-off') + ' ' + gradeClass(x.grade) + '" style="--g:' + (META[x.grade] || {}).color + '">' +
          (isP ? specArtHtml(x, 'sv-art') : '<span class="sv-art">' + thumbHtml(x) + '</span>') +
          '<div class="sv-main">' +
            '<div class="sv-name">' + specStarsHtml(x.stars) + ' <b>' + esc(x.name) + '</b>' +
              (on ? '<i class="sv-pick">' + ico('pickup') + ' 현재 픽업</i>' : '') +
              (offPool ? '<i class="sv-pick offpool">' + ico('target') + ' 픽뚫 풀</i>' : '<i class="sv-off">' + ico('target') + ' 픽뚫 제외</i>') +
              (inG ? '' : '<i class="sv-off">' + ico('slot') + ' 뽑기 OFF</i>') + '</div>' +
            '<p class="sv-sub">' + (isP ? '' : elemTagHtml(x) + ' ') + esc(isP ? (x.sub || specTargetLabel(x)) : (x.title || '—')) + '</p>' +
            (isP ? supBonusChips(x.bonus, 'sm') : '') +
            '<p class="sv-meta">' + (isP ? (ico('target') + ' ' + esc(specTargetLabel(x)) + ' · ') : '') +
              '<code>' + esc(x.id) + '</code></p>' +
            '<div class="sv-toggles">' +
              '<button class="sv-tg' + (inG ? ' on' : '') + '" type="button" data-spc-gacha="' + esc(x.id) + '">' + ico('slot') + ' 뽑기 등장 <b>' + (inG ? 'ON' : 'OFF') + '</b></button>' +
              '<button class="sv-tg' + (offPool ? ' on' : '') + '" type="button" data-spc-offpool="' + esc(x.id) + '">' + ico('target') + ' 픽뚫 풀 <b>' + (offPool ? 'ON' : 'OFF') + '</b></button>' +
            '</div>' +
          '</div>' +
          '<div class="sv-acts">' +
            '<button class="' + (on ? 'ghost-btn sm' : 'solid-btn sm') + '" type="button" data-spc-pick="' + esc(x.id) + '"' + (on ? ' disabled' : '') + '>' + (on ? '✓ 픽업 중' : ico('pickup') + ' 픽업 지정') + '</button>' +
            '<button class="ghost-btn sm" type="button" data-spc-edit="' + esc(x.id) + '">' + ico('edit') + ' 수정</button>' +
            '<button class="ghost-btn sm danger" type="button" data-spc-del="' + esc(x.id) + '">' + ico('trash') + ' 삭제</button>' +
          '</div>' +
        '</div>';
    }).join('') : '<p class="empty-note">등록된 ' + (isP ? 'Special Partner' : '스페셜 캐릭터') + '가 <b>0개</b> — 지금은 ' +
      (isP ? 'Special Partner' : 'Special Warp') + ' 칸이 ' + ico('lock') + ' <b>준비 중</b>으로 잠겨 있어요. 아래에서 1개 이상 추가하면 즉시 열립니다.</p>';

    var s = edit || {
      name: '', title: '', desc: '', img: specForm.img || '', grade: '★' + specForm.stars,
      stars: specForm.stars, position: '', stats: { hp: 0, atk: 0, def: 0 },
      skillName: '', bonus: { hp: 0, atk: 0, def: 0 }, effect: '', targetCardId: ''
    };
    var star = s.stars || specForm.stars || 5;

    var starPick = ['5', '4', '3', '2', '1'].map(function (n) {
      return '<button type="button" class="' + (String(star) === n ? 'is-on' : '') + '" data-spc-star="' + n + '">' + specStarsHtml(Number(n)) + ' ★' + n + '</button>';
    }).join('');

    var posOpts = [['', '자동'], ['dealer', '딜러'], ['sub', '섭딜'], ['support', '서포터'], ['healer', '힐러']].map(function (p) {
      return '<option value="' + p[0] + '"' + (s.position === p[0] ? ' selected' : '') + '>' + p[1] + '</option>';
    }).join('');

    var targetOpts = '<option value=""' + (!s.targetCardId ? ' selected' : '') + '>전체 공용 (모든 카드)</option>' +
      E.POOL.filter(function (c) { return !c.deleted; })
        .sort(function (a, b) { return rank(b.grade) - rank(a.grade) || a.name.localeCompare(b.name); })
        .map(function (c) {
          return '<option value="' + esc(c.id) + '"' + (c.id === s.targetCardId ? ' selected' : '') + '>[' + esc(c.grade) + '] ' + esc(c.name) + '</option>';
        }).join('');

    var kindStats = isP
      ? '<div class="sv-bonus-form"><div class="sv-bonus-head">' + ico('chart') + ' 장착 보너스 스탯 <span>장착한 카드의 배틀 HP · 공격력 · 방어력에 그대로 합산</span></div>' +
        '<div class="stat-inputs">' +
          '<label class="si-f">HP<input type="number" min="0" max="99999" step="1" data-spc-stat="hp" placeholder="0" value="' + ((s.bonus && s.bonus.hp) || '') + '" /></label>' +
          '<label class="si-f">공격력<input type="number" min="0" max="99999" step="1" data-spc-stat="atk" placeholder="0" value="' + ((s.bonus && s.bonus.atk) || '') + '" /></label>' +
          '<label class="si-f">방어력<input type="number" min="0" max="99999" step="1" data-spc-stat="def" placeholder="0" value="' + ((s.bonus && s.bonus.def) || '') + '" /></label>' +
        '</div></div>' +
        '<label class="ce-f">전용 효과 설명<textarea id="spcEffect" maxlength="160" rows="2" placeholder="예: 장착 카드의 고유 스킬 피해 +15%">' + esc(s.effect || '') + '</textarea></label>' +
        '<label class="ce-f">전용 대상 카드<select id="spcTarget">' + targetOpts + '</select></label>'
      : '<div class="sv-bonus-form"><div class="sv-bonus-head">' + ico('chart') + ' 카드 스탯 <span>비워 두면 별 등급 기본값으로 계산합니다</span></div>' +
        '<div class="stat-inputs">' +
          '<label class="si-f">HP<input type="number" min="0" max="99999" step="1" data-spc-stat="hp" placeholder="0" value="' + ((s.stats && s.stats.hp) || '') + '" /></label>' +
          '<label class="si-f">공격력<input type="number" min="0" max="99999" step="1" data-spc-stat="atk" placeholder="0" value="' + ((s.stats && s.stats.atk) || '') + '" /></label>' +
          '<label class="si-f">방어력<input type="number" min="0" max="99999" step="1" data-spc-stat="def" placeholder="0" value="' + ((s.stats && s.stats.def) || '') + '" /></label>' +
        '</div></div>' +
        '<div class="sv-grid">' +
          '<label class="ce-f">포지션<select id="spcPos">' + posOpts + '</select></label>' +
          '<label class="ce-f">고유 스킬 이름<input id="spcSkill" maxlength="24" placeholder="예: 은하의 별빛 참격" value="' + esc(s.skillName || '') + '" autocomplete="off" /></label>' +
          '<label class="ce-f">속성<select id="spcElem" title="카드 속성 — 적 약점과 같으면 강인성이 깎입니다">' +
            '<option value=""' + (ELEM_KEY_OK[s.element] ? '' : ' selected') + '>자동 (7속성 균등 배정)</option>' +
            ELEM_KEYS.map(function (k) { return '<option value="' + k + '"' + (s.element === k ? ' selected' : '') + '>' + ELEM_LABEL[k] + '</option>'; }).join('') +
          '</select></label>' +
        '</div>';

    box.innerHTML =
      '<div class="codes-note">' + ico('brightstar') + ' <b>Special Warp · Special Partner</b>는 <b>★★★★★ 만 스페셜 캐릭터 · Special Partner</b>로 나오고, ' +
        '그 아래 등급(SSS~E)은 <b>일반 카드 풀</b>에서 그대로 나옵니다. 일반 뽑기와 <b>완전히 분리된 전용 스택 · 전용 스페셜 티켓</b>을 씁니다. <b>1개 이상 등록하면 왼쪽 WARP 레일의 칸이 즉시 열립니다.</b> ' +
        '별 등급 ★1~★4로 등록한 캐릭터 · 파트너는 도감 · 보관함 표시용이라 이 배너에서는 나오지 않아요. ' +
        '저장 위치 <code>/gacha/specialCharacters</code> · <code>/gacha/specialPartners</code> <span class="ce-owner">' + ico('crown') + ' Singmingee 전용</span></div>' +
      '<div class="spc-active-row">' +
        '<span>' + ico('brightstar') + ' Special Warp : <b class="' + (SPE.charactersOpen() ? 'on' : 'off') + '">' + (SPE.charactersOpen() ? '활성' : '준비 중') + '</b> · ' + fmt((SPE.characters() || []).length) + '종</span>' +
        '<span>' + ico('warp') + ' Special Partner : <b class="' + (SPE.partnersOpen() ? 'on' : 'off') + '">' + (SPE.partnersOpen() ? '활성' : '준비 중') + '</b> · ' + fmt((SPE.partners() || []).length) + '종</span>' +
        '<span>' + ico('hourglass') + ' 픽업 종료 ' + (end ? toLocalInput(end) : '상시') + '</span>' +
      '</div>' +
      '<div class="spc-sub">' +
        '<button type="button" class="' + (!isP ? 'is-on' : '') + '" data-spc-kind="character">' + ico('brightstar') + ' Special Warp 캐릭터</button>' +
        '<button type="button" class="' + (isP ? 'is-on' : '') + '" data-spc-kind="partner">' + ico('warp') + ' Special Partner</button>' +
      '</div>' +
      '<h3 class="sub-h">등록된 ' + (isP ? 'Special Partner' : '스페셜 캐릭터') + ' <span class="cnt-pill">' + fmt(list.length) + '종</span></h3>' +
      '<div class="sv-list">' + rowHtml + '</div>' +
      '<h3 class="sub-h" style="margin-top:22px">' + ico('hourglass') + ' ' + (isP ? 'Special Partner' : 'Special Warp') + ' 배너 종료 시간</h3>' +
      '<div class="end-grid"><label class="end-row"><b>' + ico('hourglass') + ' 종료 일시</b>' +
        '<input type="datetime-local" id="spcEnd" value="' + toLocalInput(end) + '">' +
        '<button class="mini-btn" type="button" id="spcEndClear">비우기</button></label></div>' +
      '<div class="p-actions"><button class="solid-btn sm" id="spcEndSave" type="button">' + ico('hourglass') + ' 종료 시간 저장</button></div>' +
      '<h3 class="sub-h" style="margin-top:22px">' + (edit ? ico('edit') + ' 수정 — ' + esc(edit.name) : ico('plus') + ' 새 ' + (isP ? 'Special Partner' : '스페셜 캐릭터')) + '</h3>' +
      '<form class="sv-form" id="spcForm" novalidate>' +
        '<div class="sv-grid">' +
          '<label class="ce-f">이름 *<input id="spcName" maxlength="24" placeholder="예: 은하의 별빛 기사" value="' + esc(s.name) + '" autocomplete="off" /></label>' +
          '<label class="ce-f">' + (isP ? '부제 · 한 줄 설명' : '한 줄 수식어') + '<input id="spcTitle" maxlength="48" placeholder="예: 별이 내린 자의 검" value="' + esc(isP ? (s.sub || '') : (s.title || '')) + '" autocomplete="off" /></label>' +
        '</div>' +
        '<label class="ce-f">별 등급 — ★5가 최고 등급<input type="hidden" id="spcStars" value="' + star + '" />' +
          '<span class="spc-star-pick">' + starPick + '</span></label>' +
        '<label class="ce-f">설명<input id="spcDesc" maxlength="120" placeholder="카드 · 파트너 설명" value="' + esc(s.desc || '') + '" autocomplete="off" /></label>' +
        kindStats +
        '<div class="sv-media">' +
          '<div class="sv-media-head">' + ico('image') + ' 일러스트 (파일 업로드 · URL · 동영상 3MB 이하)</div>' +
          '<div class="ac-row">' +
            '<button class="solid-btn sm" id="spcFileBtn" type="button">' + ico('folder') + ' 파일 선택</button>' +
            '<input type="file" id="spcFile" accept="image/*,video/mp4,video/webm" hidden />' +
            '<input id="spcImg" class="ac-url" placeholder="https://.../special.jpg" value="' + esc(/^data:/.test(s.img || '') ? '' : (s.img || '')) + '" autocomplete="off" />' +
          '</div>' +
          '<div class="sv-preview" id="spcPreview"></div>' +
        '</div>' +
        '<p class="social-msg" id="spcMsg"></p>' +
        '<div class="p-actions">' +
          '<button class="solid-btn" id="spcSave" type="submit">' + (edit ? ico('save') + ' 수정 저장' : ico('plus') + ' 추가') + '</button>' +
          '<button class="ghost-btn" id="spcReset" type="button">' + (edit ? '편집 취소' : '입력 초기화') + '</button>' +
        '</div>' +
      '</form>';

    var msg = $('#spcMsg', box);
    var preview = $('#spcPreview', box);
    var fileInput = $('#spcFile', box);
    function drawPreview() {
      if (!preview) return;
      var src = specForm.img || '';
      var isVid = /^(data:video|.*\.(mp4|webm))/.test(src);
      preview.innerHTML = src
        ? (isVid ? '<video src="' + esc(src) + '" muted loop autoplay playsinline></video>' : '<img src="' + esc(src) + '" alt="미리보기" />')
        : '<span>아직 선택한 일러스트가 없어요 (없으면 기본 아이콘)</span>';
      preview.classList.toggle('has-img', !!src);
    }
    drawPreview();

    $$('[data-spc-kind]', box).forEach(function (b) {
      b.addEventListener('click', function () {
        specForm.kind = b.dataset.spcKind === 'partner' ? 'partner' : 'character';
        specForm.editId = null; specForm.img = '';
        refreshAdminKeepScroll();
      });
    });
    $$('[data-spc-star]', box).forEach(function (b) {
      b.addEventListener('click', function () {
        specForm.stars = Math.max(1, Math.min(5, Number(b.dataset.spcStar) || 5));
        var hid = $('#spcStars', box); if (hid) hid.value = String(specForm.stars);
        $$('[data-spc-star]', box).forEach(function (x) {
          x.classList.toggle('is-on', String(specForm.stars) === x.dataset.spcStar);
        });
      });
    });
    var urlInput = $('#spcImg', box);
    if (urlInput) urlInput.addEventListener('input', function () {
      specForm.img = urlInput.value.trim();
      drawPreview();
    });
    var fileBtn = $('#spcFileBtn', box);
    if (fileBtn && fileInput) fileBtn.addEventListener('click', function () { fileInput.click(); });
    if (fileInput) fileInput.addEventListener('change', function () {
      var f = fileInput.files && fileInput.files[0];
      if (!f) return;
      var fname = (f.name || '').toLowerCase();
      var isImg = /^image\//.test(f.type) || /\.(gif|png|jpe?g|webp|bmp|avif|heic|heif)$/.test(fname);
      var isGif = f.type === 'image/gif' || /\.gif$/.test(fname);
      var isVid = /^video\//.test(f.type) || /\.(mp4|webm)$/.test(fname);
      if (!isImg && !isVid) { if (msg) msg.textContent = '이미지 또는 mp4/webm 동영상만 올릴 수 있어요.'; return; }
      if (isVid) {
        if (f.size > VIDEO_MAX_BYTES) { if (msg) msg.textContent = '동영상은 3MB 이하만 올릴 수 있어요 (현재 ' + (f.size / 1024 / 1024).toFixed(1) + 'MB). 더 큰 영상은 동영상 URL로 입력해 주세요.'; fileInput.value = ''; return; }
        var vr = new FileReader();
        vr.onload = function () {
          specForm.img = String(vr.result || '');
          if (urlInput) urlInput.value = '';
          drawPreview();
          if (msg) niText(msg, '🎬 동영상을 불러왔어요 (' + Math.round(f.size / 1024) + 'KB) — 저장을 누르면 적용됩니다.');
        };
        vr.onerror = function () { if (msg) msg.textContent = '동영상 파일을 읽지 못했어요.'; };
        vr.readAsDataURL(f);
        fileInput.value = '';
        return;
      }
      if (isGif && f.size <= VIDEO_MAX_BYTES) {          // 움직이는 GIF는 원본 유지
        var gr = new FileReader();
        gr.onload = function () {
          specForm.img = String(gr.result || '');
          if (urlInput) urlInput.value = '';
          drawPreview();
          if (msg) niText(msg, '🖼️ GIF를 불러왔어요 (' + Math.round(f.size / 1024) + 'KB) — 저장을 누르면 적용됩니다.');
        };
        gr.onerror = function () { if (msg) msg.textContent = 'GIF 파일을 읽지 못했어요.'; };
        gr.readAsDataURL(f);
        fileInput.value = '';
        return;
      }
      /* 📐 iPad 고해상도 사진 → 최대 720px · JPEG 0.82 로 자동 압축 (저장 실패 방지) */
      if (msg) niText(msg, '🖼️ 사진을 720px · JPEG로 압축하는 중…');
      compressImageFile(f, function (dataUrl, info) {
        specForm.img = dataUrl;
        if (urlInput) urlInput.value = '';
        drawPreview();
        if (msg) niText(msg, '🖼️ 사진을 자동 압축했어요 (' + Math.round((info.before || f.size) / 1024) + 'KB → ' +
          Math.round((info.bytes || 0) / 1024) + 'KB · ' + info.w + '×' + info.h + ') — 저장을 누르면 적용됩니다.');
      }, { maxDim: 720, quality: 0.82, onError: function (t) { if (msg) msg.textContent = t; } });
      fileInput.value = '';
    });
    var reset = $('#spcReset', box);
    if (reset) reset.addEventListener('click', function () {
      specForm.editId = null; specForm.img = '';
      refreshAdminKeepScroll();
    });

    var form = $('#spcForm', box);
    if (form) form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var val = function (id) { var el = $('#' + id, box); return el ? el.value.trim() : ''; };
      var numOf = function (k) {
        var el = $('[data-spc-stat="' + k + '"]', box);
        var n = el ? Math.round(Number(el.value)) : 0;
        return (isFinite(n) && n > 0) ? Math.min(99999, n) : 0;
      };
      var name = val('spcName');
      if (!name) { if (msg) msg.textContent = '이름을 입력해 주세요.'; return; }
      var starVal = Math.max(1, Math.min(5, Number($('#spcStars', box) ? $('#spcStars', box).value : specForm.stars) || 5));
      var id = specForm.editId || ((isP ? 'spp_' : 'spc_') + Date.now().toString(36));
      var old = specForm.editId ? specRecord(specForm.kind, specForm.editId) : null;
      /* 🖼️ 수정할 때 새 이미지를 고르지 않아도 **기존 이미지를 지우지 않고 유지**합니다
       *    (예전에는 빈 값이 저장되어 사진이 사라졌어요) */
      var keptImg = val('spcImg') || specForm.img || ((old && typeof old.img === 'string') ? old.img : '');
      var payload = {
        name: name,
        desc: val('spcDesc'),
        stars: starVal,
        img: keptImg,
        mediaType: /^(data:video|.*\.(mp4|webm))/.test(keptImg) ? 'video' : 'image',
        ts: (old && old.ts) || Date.now()
      };
      if (isP) {
        payload.sub = val('spcTitle');
        payload.bonus = { hp: numOf('hp'), atk: numOf('atk'), def: numOf('def') };
        payload.effect = val('spcEffect');
        payload.targetCardId = ($('#spcTarget', box) || {}).value || '';
      } else {
        payload.title = val('spcTitle');
        payload.position = ($('#spcPos', box) || {}).value || '';
        payload.skillName = val('spcSkill');
        payload.stats = { hp: numOf('hp'), atk: numOf('atk'), def: numOf('def') };
        /* ⚡ 속성 — 관리자가 직접 지정 (비우면 자동 배정) */
        var elemVal = ($('#spcElem', box) || {}).value || '';
        if (ELEM_KEY_OK[elemVal]) payload.element = elemVal;
      }
      if (old) {
        payload.inGacha = old.inGacha !== false;
        payload.offBanner = old.offBanner !== false;
      }
      /* 📦 큰 이미지는 **저장을 막지 않고** 자동 재압축한다 (예전에는 여기서 막혀 저장 자체가 안 됐음) */
      var imgLen = payload.img ? payload.img.length : 0;
      var saveBtn = $('#spcSave', box);
      if (saveBtn) saveBtn.disabled = true;
      if (msg) msg.textContent = imgLen > IMG_SAVE_LIMIT * 1.333
        ? '이미지 압축 중… (' + fmtKB(imgLen * 0.75) + ' → 250KB 이하)'
        : '저장 중… (' + fmtKB(imgLen * 0.75) + ')';
      var path = (isP ? '/specialPartners/' : '/specialCharacters/') + encodeURIComponent(id);
      /* 🗜️ 이미 서버에 있던 7MB data:image 문자열도 저장 시점에 250KB 이하로 재압축합니다 */
      compactRecordImage(payload, IMG_SAVE_LIMIT).then(function (compact) {
        payload = compact || payload;
        if (msg) msg.textContent = '저장 중… (' + fmtKB(recImageBytes(payload)) + ')';
        /* 📌 이 항목 한 건만 저장(PUT /specialCharacters/{id}.json) — 다른 대용량 항목 때문에 전체가 실패하지 않게 */
        return FB.put(path, payload);
      }).then(function () {
        return isP ? FB.get('/specialPartners') : FB.get('/specialCharacters');
      }).then(function (data) {
        if (isP) applySpecialPartners(data || {}); else applySpecialChars(data || {});
        specForm.editId = null; specForm.img = '';
        toast((isP ? '🌟 "' : '🌟 "') + name + '" ' + (isP ? 'Special Partner' : '스페셜 캐릭터') +
          (old ? '를 수정했어요.' : '를 추가했어요 — 배너가 열렸습니다!'), 'gold');
        refreshAdminKeepScroll();
      }, function (err) {
        if (saveBtn) saveBtn.disabled = false;
        var why = fbErrText(err);
        if (msg) msg.textContent = '저장하지 못했어요 — ' + why + ' · 이미지 ' + fmtKB(recImageBytes(payload)) + ' · 다시 시도해 주세요.';
      });
    });

    $$('[data-spc-edit]', box).forEach(function (b) {
      b.addEventListener('click', function () {
        specForm.editId = b.dataset.spcEdit;
        specForm.img = '';
        var rec = specRecord(specForm.kind, specForm.editId);
        if (rec) specForm.stars = rec.stars || 5;
        refreshAdminKeepScroll();
      });
    });
    function patchRec(id, patch, okMsg) {
      var rec = specRecord(specForm.kind, id);
      if (!rec) return;
      var path = (isP ? '/specialPartners/' : '/specialCharacters/') + encodeURIComponent(id);
      /* 📌 바뀐 항목만 PATCH — 기존 레코드의 큰 이미지를 다시 보내지 않습니다 */
      FB.patch(path, patch).then(function () {
        return isP ? FB.get('/specialPartners') : FB.get('/specialCharacters');
      }).then(function (data) {
        if (isP) applySpecialPartners(data || {}); else applySpecialChars(data || {});
        toast(okMsg, 'gold');
        refreshAdminKeepScroll();
      }, function (err) { if (msg) msg.textContent = '설정을 저장하지 못했어요 — ' + fbErrText(err); });
    }
    $$('[data-spc-gacha]', box).forEach(function (b) {
      b.addEventListener('click', function () {
        var rec = specRecord(specForm.kind, b.dataset.spcGacha);
        if (!rec) return;
        var next = rec.inGacha === false;
        patchRec(rec.id, { inGacha: next }, ico('slot') + ' ' + rec.name + ' — 뽑기 등장 ' + (next ? 'ON' : 'OFF'));
      });
    });
    $$('[data-spc-offpool]', box).forEach(function (b) {
      b.addEventListener('click', function () {
        var rec = specRecord(specForm.kind, b.dataset.spcOffpool);
        if (!rec) return;
        var next = rec.offBanner === false;
        patchRec(rec.id, { offBanner: next }, ico('target') + ' ' + rec.name + ' — 픽뚫 풀 ' + (next ? '포함' : '제외'));
      });
    });
    $$('[data-spc-pick]', box).forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.dataset.spcPick;
        var rec = specRecord(specForm.kind, id);
        var path = isP ? '/config/specialPartnerPickupId' : '/config/specialPickupId';
        var stamp = Date.now();
        Promise.all([FB.put(path, id), FB.put('/config/pickupUpdatedAt', stamp)]).then(function () {
          if (isP) { specialPartnerPickupId = id; if (SPE.setPartnerPickup) SPE.setPartnerPickup(id); }
          else { specialPickupId = id; if (SPE.setCharPickup) SPE.setCharPickup(id); }
          pickupUpdatedAt = stamp; saveConfigCache(); updatePickupUpBadge();
          renderBanner(); renderStatus();
          toast('🌟 ' + (isP ? 'Special Partner' : 'Special Warp') + ' 픽업을 "' + (rec ? rec.name : id) + '"(으)로 지정했어요.', 'gold');
          refreshAdminKeepScroll();
        }, function () { if (msg) msg.textContent = '픽업을 변경하지 못했어요.'; });
      });
    });
    $$('[data-spc-del]', box).forEach(function (b) {
      b.addEventListener('click', async function () {
        var id = b.dataset.spcDel;
        var rec = specRecord(specForm.kind, id);
        if (!(await appConfirm({ title: isP ? 'Special Partner 삭제' : '스페셜 캐릭터 삭제', tone: 'danger', icon: ico('trash'), message: '"' + (rec ? rec.name : id) + '" ' + (isP ? 'Special Partner' : '스페셜 캐릭터') + '를 삭제할까요?\n\n· 뽑기 목록에서 사라집니다 (이미 뽑은 카드 · 파트너는 보유 목록에 남습니다).\n· 마지막 하나를 지우면 배너가 다시 준비 중으로 잠깁니다.', confirmLabel: '삭제', cancelLabel: '취소' }))) return;
        b.disabled = true;
        var path = (isP ? '/specialPartners/' : '/specialCharacters/') + encodeURIComponent(id);
        FB.del(path).then(function () {
          var jobs = [isP ? FB.get('/specialPartners') : FB.get('/specialCharacters')];
          var pickPath = isP ? '/config/specialPartnerPickupId' : '/config/specialPickupId';
          if ((isP ? specialPartnerPickupId : specialPickupId) === id) {
            jobs.push(FB.del(pickPath).then(function () {
              if (isP) { specialPartnerPickupId = null; if (SPE.setPartnerPickup) SPE.setPartnerPickup(null); }
              else { specialPickupId = null; if (SPE.setCharPickup) SPE.setCharPickup(null); }
            }));
          }
          return Promise.all(jobs);
        }).then(function (res) {
          var data = (res && res[0]) || {};
          if (isP) applySpecialPartners(data); else applySpecialChars(data);
          toast('🗑 ' + (isP ? 'Special Partner' : '스페셜 캐릭터') + '를 삭제했어요.', 'gold');
          refreshAdminKeepScroll();
        }, function () {
          b.disabled = false;
          if (msg) msg.textContent = '삭제하지 못했어요. 서버 연결을 확인해 주세요.';
        });
      });
    });

    var endSave = $('#spcEndSave', box);
    if (endSave) endSave.addEventListener('click', function () {
      var inp = $('#spcEnd', box);
      var ts = inp && inp.value ? parseLocalDateTime(inp.value) : 0;
      ts = isFinite(ts) && ts > 0 ? ts : 0;
      var path = isP ? '/config/bannerEnds/specialPartner' : '/config/bannerEnds/special';
      (ts ? FB.put(path, ts) : FB.del(path)).then(function () {
        if (isP) bannerEnds.specialPartner = ts; else bannerEnds.special = ts;
        renderBannerTimer();
        toast('⏳ 종료 시간 ' + (ts ? '저장 완료' : '초기화'), 'gold');
        refreshAdminKeepScroll();
      }, function () { if (msg) msg.textContent = '종료 시간을 저장하지 못했어요.'; });
    });
    var endClear = $('#spcEndClear', box);
    if (endClear) endClear.addEventListener('click', function () {
      var inp = $('#spcEnd', box); if (inp) inp.value = '';
    });
  }

  /* ── 공용 도우미 — 탭 상태 · 등급 목록 · 스택 카드 ─────────────────────── */
  /** 왼쪽 WARP 레일의 두 스페셜 칸 — 잠금/활성 + 부제 갱신 */
  function renderSpecTabState() {
    var cOpen = specOpen('character'), pOpen = specOpen('partner');
    var tc = $('#tabSpecial'), tp = $('#tabSpecialPartner');
    var lc = $('#tabSpecLock'), lp = $('#tabSpecPartnerLock');
    if (tc) { tc.classList.toggle('is-locked', !cOpen); tc.classList.toggle('is-open', cOpen); }
    if (tp) { tp.classList.toggle('is-locked', !pOpen); tp.classList.toggle('is-open', pOpen); }
    if (lc) lc.hidden = cOpen;
    if (lp) lp.hidden = pOpen;
    var sc = $('#tabSpecSub'), sp = $('#tabSpecPartnerSub');
    var cp = cOpen ? SPE.charPickup() : null;
    var pp = pOpen ? SPE.partnerPickup() : null;
    if (sc) sc.textContent = !cOpen ? '준비 중 · 관리자 추가 대기'
      : ((cp ? cp.name : (fmt((SPE.characters() || []).length) + '종')) + ' · 200뽑 확정');
    if (sp) sp.textContent = !pOpen ? '준비 중 · 관리자 추가 대기'
      : ((pp ? pp.name : (fmt((SPE.partners() || []).length) + '종')) + ' · 200뽑 확정');
  }

  /** 도감 등급 목록 — ★5~★1(카드가 있을 때만) 뒤에 E~SSS+ */
  function allGradeList() {
    var stars = ['★5', '★4', '★3', '★2', '★1'].filter(function (g) { return (E.BY_GRADE[g] || []).length; });
    return stars.concat(ORDER.slice().reverse());
  }

  /** 📊 뽑기 기록 — 스페셜 전용 스택 카드 */
  function specStackCard(kind) {
    var isP = kind === 'partner';
    var t = SPE.totalsOf(state, kind);
    var hard = specHard();
    return '<div class="plog-card special">' +
      '<div class="plc-head"><b>' + (isP ? ico('warp') + ' Special Partner' : ico('brightstar') + ' Special Warp') + ' (일반과 별도)</b>' +
        '<span class="plc-now">현재 <b>' + fmt(t.pity) + '</b>뽑째</span></div>' +
      '<div class="plc-bar special"><i style="width:' + Math.min(100, (t.pity / hard) * 100).toFixed(1) + '%"></i></div>' +
      '<p class="plc-note">누적 <b>' + fmt(t.total) + '뽑</b> · 다음 ★5 확률 <b>' + specRateTxt(t.rate) + '</b> · ' +
        '<b>' + specSoft() + '뽑부터 UP · ' + hard + '뽑 확정</b>' +
        ' · <b class="plc-guar">' + ico('sparkle') + ' 매 ★5마다 항상 50:50 (확천 없음)</b>' +
        ' · <b>★5 ' + fmt(t.counts['5'] || 0) + '</b> · SSS ' + fmt(t.counts['SSS'] || 0) + ' · SS ' + fmt(t.counts['SS'] || 0) +
        ' · S ' + fmt(t.counts['S'] || 0) + ' · A ' + fmt(t.counts['A'] || 0) +
        ' · 그 아래 ' + fmt((Number(t.counts['C']) || 0) + (Number(t.counts['D']) || 0) + (Number(t.counts['E']) || 0)) + '</p>' +
      '</div>';
  }

  /* ── 시작 ────────────────────────────────────────────────────────────── */
  applyCachedConfig();      /* 💾 저장된 픽업 설정을 첫 렌더 전에 즉시 적용 (기본 픽업 깜빡임 방지) */
  try { applyUpdateBadges(); } catch (e) {}
  renderBanner();
  renderStatus();
  renderPatchNotes();
  bind();
  setBanner(curBanner);
  bindAuth();
  /* 📡 부팅 로드 — 6개를 동시에 던지면 브라우저/회선 연결이 몰려 뒤따르는
   *    저장 요청이 줄을 설 수 있어, **한 줄로 차례대로** 읽습니다 (총 1~2초). */
  (function bootLoads() {
    var jobs = [
      function () { return loadCardOverrides(); },
      function () { return loadCustomCards(); },
      function () { return loadSupporters(); },
      function () { return loadSpecial(); },
      function () { return loadCardConfig(); }
    ];
    var i = 0;
    function next() {
      if (i >= jobs.length) return;
      var job = jobs[i++];
      var p;
      try { p = job(); } catch (e) { p = null; }
      if (p && p.then) p.then(next, next);
      else next();
    }
    next();
    subscribeCardOverrides();
    subscribeCustomCards();
    subscribeSupporters();
    subscribeSpecial();
    subscribePickupConfig();
  })();
  autoLogin();
})();
