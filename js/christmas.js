/* =============================================================================
 *  js/christmas.js  ·  🎄 크리스마스 기념 이벤트 (2026-12-18 00:00 ~ 2026-12-31 23:59:59 KST)
 * -----------------------------------------------------------------------------
 *  · 홈 상단 배너 (남은 기간 카운트다운) → 전용 이벤트 모달
 *  · 이벤트 전용 미션 8종: 접속 · 출석 · 도약(뽑기) · 배틀/모험 클리어 ·
 *    약점 격파 · 카드 강화/레벨업 · 스토리 클리어 · 전체 보상
 *  · 보상은 뽑기권(픽업·상시·장비 티켓)과 은하옥 중심 — 경제 밸런스를 해치지 않는 선
 *  · 진행도(state.xmas.done)와 수령 기록(state.xmas.claimed: 'C1'~'C8' 문자열 키)를
 *    Firebase RTDB(/gacha/users/{uid}/state + /gacha/users/{uid}/xmas)에 함께 저장해
 *    새로고침 · 재접속 · 동기화 후에도 초기화/중복 수령되지 않습니다.
 * ========================================================================== */
(function (global) {
  'use strict';

  var KST = 9 * 3600 * 1000;
  /* 기간: 2026-12-18 00:00:00 KST ~ 2026-12-31 23:59:59 KST */
  var XMAS_START = Date.UTC(2026, 11, 18, 0, 0, 0) - KST;
  var XMAS_END = Date.UTC(2026, 11, 31, 23, 59, 59) - KST;

  function icoSafe(name) {
    try { if (typeof global.ico === 'function') return global.ico(name); } catch (e) {}
    return '';
  }

  /* ── 미션 정의 (idx = 1-based, 수령 키는 'C' + idx) ───────────────────── */
  var MISSIONS = [
    { key: 'C1', id: 'login', ico: 'tree', name: '크리스마스 접속하기', sub: '이벤트 기간 중 접속하면 완료', goal: 1,
      rewards: [{ kind: 'gems', n: 80 }, { kind: 'credits', n: 400 }] },
    { key: 'C2', id: 'attend', ico: 'calendar', name: '출석 보상 받기', sub: '은하옥 출석 보상 1회 수령', goal: 1,
      rewards: [{ kind: 'stdTicket', n: 1 }, { kind: 'credits', n: 400 }] },
    { key: 'C3', id: 'pull', ico: 'warp', name: '도약(뽑기) 30회', sub: '어느 배너든 뽑기 30회', goal: 30,
      rewards: [{ kind: 'stdTicket', n: 2 }, { kind: 'credits', n: 700 }] },
    { key: 'C4', id: 'clear', ico: 'sword', name: '카드 배틀 · 모험 클리어 10회', sub: '카드 배틀 · 스토리 · 던전 · 레이드 승리', goal: 10,
      rewards: [{ kind: 'ticket', n: 2 }, { kind: 'credits', n: 700 }] },
    { key: 'C5', id: 'weak', ico: 'bolt', name: '약점 격파 15회', sub: '적의 약점 속성으로 강인성을 0으로', goal: 15,
      rewards: [{ kind: 'gems', n: 150 }, { kind: 'credits', n: 600 }] },
    { key: 'C6', id: 'upgrade', ico: 'wrench', name: '카드 강화 · 레벨업 10회', sub: '중복 강화 또는 레벨업 10회', goal: 10,
      rewards: [{ kind: 'suppTicket', n: 2 }, { kind: 'credits', n: 600 }] },
    { key: 'C7', id: 'story', ico: 'book', name: '스토리 스테이지 클리어 5회', sub: '스토리 첫 클리어 5스테이지', goal: 5,
      rewards: [{ kind: 'gems', n: 120 }, { kind: 'credits', n: 550 }] },
    { key: 'C8', id: 'all', ico: 'gift', name: '크리스마스 미션 올클리어', sub: '위 미션 7개 보상을 모두 받으면 완료', goal: 7,
      rewards: [{ kind: 'ticket', n: 1 }, { kind: 'gems', n: 150 }, { kind: 'credits', n: 1600 }] }
  ];

  var tickTimer = null;
  var ledgerLoading = null;

  function BR() { return global.GachaBattleBridge || null; }
  function FB() { return global.GachaFB || null; }
  function me() { var b = BR(); return (b && b.me) ? b.me() : null; }
  function st() { var b = BR(); return b ? b.state : null; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmt(n) { try { return Number(n || 0).toLocaleString('ko-KR'); } catch (e) { return String(n || 0); } }
  function two(n) { return (n < 10 ? '0' : '') + n; }
  function toast(m, k) { var b = BR(); if (b && b.toast) { try { b.toast(m, k); } catch (e) {} } }
  function uiSfx(k) { try { if (global.Sound && global.Sound.ui) global.Sound.ui(k); } catch (e) {} }

  function xm() {
    var s = st();
    if (!s) return { done: {}, claimed: {}, joinedAt: 0 };
    if (!s.xmas || typeof s.xmas !== 'object' || Array.isArray(s.xmas)) s.xmas = { done: {}, claimed: {}, joinedAt: 0 };
    var x = s.xmas;
    if (!x.done || typeof x.done !== 'object' || Array.isArray(x.done)) x.done = {};
    if (!x.claimed || typeof x.claimed !== 'object' || Array.isArray(x.claimed)) x.claimed = {};
    return x;
  }

  /* ── 기간 판정 · 카운트다운 ───────────────────────────────────────────── */
  function active(now) {
    now = (now == null) ? Date.now() : now;
    return now >= XMAS_START && now <= XMAS_END;
  }
  function leftMs(now) {
    now = (now == null) ? Date.now() : now;
    return Math.max(0, XMAS_END - now);
  }
  function leftText(ms) {
    var t = Math.max(0, Math.floor(ms / 1000));
    var d = Math.floor(t / 86400), h = Math.floor((t % 86400) / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
    return d > 0 ? (d + '일 ' + two(h) + ':' + two(m) + ':' + two(s)) : (two(h) + ':' + two(m) + ':' + two(s));
  }
  function leftShort(ms) {
    var t = Math.max(0, Math.floor(ms / 1000));
    var d = Math.floor(t / 86400), h = Math.floor((t % 86400) / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
    return d > 0 ? (d + '일 ' + two(h) + '시간 ' + two(m) + '분') : (two(h) + '시간 ' + two(m) + '분 ' + two(s) + '초');
  }

  /* ── 진행도 · 수령 상태 ───────────────────────────────────────────────── */
  function missionById(id) {
    for (var i = 0; i < MISSIONS.length; i++) if (MISSIONS[i].id === id) return MISSIONS[i];
    return null;
  }
  function missionByKey(key) {
    for (var i = 0; i < MISSIONS.length; i++) if (MISSIONS[i].key === key) return MISSIONS[i];
    return null;
  }
  function claimedCount(excludeAll) {
    var x = xm(), n = 0;
    MISSIONS.forEach(function (m) {
      if (excludeAll && m.id === 'all') return;
      if (x.claimed[m.key] === true) n += 1;
    });
    return n;
  }
  function progOf(m) {
    var x = xm();
    if (m.id === 'all') return Math.min(m.goal, claimedCount(true));
    var n = Math.max(0, Math.floor(Number(x.done[m.id]) || 0));
    return Math.min(m.goal, n);
  }
  function isClaimed(m) { return xm().claimed[m.key] === true; }
  function isReady(m) { return !isClaimed(m) && progOf(m) >= m.goal; }
  function readyCount() {
    var n = 0;
    MISSIONS.forEach(function (m) { if (isReady(m)) n += 1; });
    return n;
  }

  /* ── RTDB 원장 동기화 (state 통째 저장과 별개로 키 단위 기록) ─────────────── */
  function ledgerPath(uid, sub) {
    return '/users/' + encodeURIComponent(uid) + '/xmas' + (sub ? '/' + sub : '');
  }
  function patchLedger(sub, map) {
    var u = me(); var fb = FB();
    if (!u || !fb || !map || !Object.keys(map).length) return Promise.resolve();
    try { return fb.patch(ledgerPath(u.id, sub), map).catch(function () {}); }
    catch (e) { return Promise.resolve(); }
  }
  /** 서버 원장(/users/{uid}/xmas) → state.xmas 로 병합 (최댓값 · 합집합) */
  function mergeServerXmas(src) {
    if (!src || typeof src !== 'object' || Array.isArray(src)) return false;
    var x = xm(), changed = false;
    if (src.done && typeof src.done === 'object' && !Array.isArray(src.done)) {
      Object.keys(src.done).forEach(function (k) {
        var v = Math.max(0, Math.floor(Number(src.done[k]) || 0));
        if (v > (Number(x.done[k]) || 0)) { x.done[k] = v; changed = true; }
      });
    }
    if (src.claimed && typeof src.claimed === 'object' && !Array.isArray(src.claimed)) {
      Object.keys(src.claimed).forEach(function (k) {
        if (!src.claimed[k]) return;
        var key = String(k).indexOf('C') === 0 ? String(k) : ('C' + String(k));
        if (missionByKey(key) && x.claimed[key] !== true) { x.claimed[key] = true; changed = true; }
      });
    }
    if (!x.joinedAt && Number(src.joinedAt) > 0) { x.joinedAt = Number(src.joinedAt); changed = true; }
    return changed;
  }
  function loadLedger(force) {
    var u = me(); var fb = FB();
    if (!u || !fb) return Promise.resolve(false);
    if (ledgerLoading && !force) return ledgerLoading;
    ledgerLoading = fb.get(ledgerPath(u.id)).then(function (data) {
      ledgerLoading = null;
      var changed = mergeServerXmas(data);
      if (changed) { saveNow(); refresh(); if (modalIsOpen()) refreshModal(); }
      return changed;
    }, function () { ledgerLoading = null; return false; });
    return ledgerLoading;
  }
  function saveNow() {
    var b = BR();
    if (b && b.saveState) { try { b.saveState({ immediate: true }); } catch (e) {} }
  }

  /* ── 진행 적립 (앱 곳곳의 실제 플레이 훅에서 호출) ───────────────────────── */
  function bump(id, n) {
    var u = me(); if (!u) return;
    if (!active()) return;
    var m = missionById(id); if (!m || m.id === 'all') return;
    var x = xm();
    if (x.claimed[m.key] === true) return;             // 이미 받은 미션은 더 쌓지 않음
    var add = Math.max(1, Math.floor(Number(n) || 1));
    var cur = Math.max(0, Math.floor(Number(x.done[id]) || 0));
    var next = Math.min(m.goal, cur + add);
    if (next === cur) return;
    x.done[id] = next;
    if (!x.joinedAt) x.joinedAt = Date.now();
    var patch = {}; patch[id] = next;
    patchLedger('done', patch);
    saveNow();
    refresh();
    if (modalIsOpen()) refreshModal();
    if (next >= m.goal) {
      // 완료 순간은 조용히 알리기만 (수령은 사용자가 직접)
      try { if (global.Sound && global.Sound.ui) global.Sound.ui('gold'); } catch (e) {}
    }
  }

  /* ── 보상 지급 ────────────────────────────────────────────────────────── */
  function grantRewards(rewards) {
    var s = st(); var labels = [];
    if (!s) return labels;
    (rewards || []).forEach(function (r) {
      var n = Math.max(1, Math.floor(Number(r.n) || 1));
      if (r.kind === 'gems') { s.gems = Math.max(0, (Number(s.gems) || 0) + n); labels.push('<i class="jade" aria-hidden="true"></i> 은하옥 +' + fmt(n)); }
      else if (r.kind === 'ticket') { s.tickets = Math.max(0, (Number(s.tickets) || 0) + n); labels.push('픽업 티켓 ×' + fmt(n)); }
      else if (r.kind === 'stdTicket') { s.stdTickets = Math.max(0, (Number(s.stdTickets) || 0) + n); labels.push('상시 티켓 ×' + fmt(n)); }
      else if (r.kind === 'suppTicket') { s.suppTickets = Math.max(0, (Number(s.suppTickets) || 0) + n); labels.push('장비 티켓 ×' + fmt(n)); }
      else if (r.kind === 'credits') { s.credits = Math.max(0, (Number(s.credits) || 0) + n); labels.push(icoSafe('credit') + ' 성운 크레딧 +' + fmt(n)); }
    });
    return labels;
  }
  function rewardLabel(r) {
    var n = Math.max(1, Math.floor(Number(r.n) || 1));
    if (r.kind === 'gems') return '<i class="jade" aria-hidden="true"></i> 은하옥 +' + fmt(n);
    if (r.kind === 'ticket') return icoSafe('ticket') + ' 픽업 티켓 ×' + fmt(n);
    if (r.kind === 'stdTicket') return icoSafe('galaxy') + ' 상시 티켓 ×' + fmt(n);
    if (r.kind === 'suppTicket') return '<i class="suppt" aria-hidden="true"></i> 장비 티켓 ×' + fmt(n);
    if (r.kind === 'credits') return icoSafe('credit') + ' 성운 크레딧 +' + fmt(n);
    return '';
  }
  function rewardTextPlain(r) {
    var n = Math.max(1, Math.floor(Number(r.n) || 1));
    if (r.kind === 'gems') return '은하옥 +' + fmt(n);
    if (r.kind === 'ticket') return '픽업 티켓 ×' + fmt(n);
    if (r.kind === 'stdTicket') return '상시 티켓 ×' + fmt(n);
    if (r.kind === 'suppTicket') return '장비 티켓 ×' + fmt(n);
    if (r.kind === 'credits') return '성운 크레딧 +' + fmt(n);
    return '';
  }

  function claim(key) {
    var u = me(); if (!u) return false;
    var m = missionByKey(key); if (!m) return false;
    var b = BR();
    if (!active()) { toast('🎄 크리스마스 이벤트가 종료되었어요.', 'warn'); return false; }
    var x = xm();
    if (x.claimed[key] === true) { toast('이미 받은 미션이에요.', 'warn'); return false; }
    if (progOf(m) < m.goal) { toast('아직 미션을 완료하지 않았어요. (' + progOf(m) + ' / ' + m.goal + ')', 'warn'); return false; }
    /* 중복 수령 방지 — 같은 틱에 두 번 눌러도 여기서 이미 막힘 */
    x.claimed[key] = true;
    if (!x.joinedAt) x.joinedAt = Date.now();
    var labels = grantRewards(m.rewards);
    var patch = {}; patch[key] = true;
    patchLedger('claimed', patch);
    saveNow();
    if (b && b.renderStatus) { try { b.renderStatus(); } catch (e) {} }
    if (b && b.logActivity) {
      try { b.logActivity('event', '🎄 크리스마스 이벤트 미션 수령 — ' + m.name + ' · ' + m.rewards.map(rewardTextPlain).join(' · '), { mission: m.name, key: key, rewards: m.rewards }); } catch (e) {}
    }
    uiSfx('gold');
    toast('🎄 크리스마스 미션 완료! ' + labels.join(' · '), 'gold');
    refreshHome();
    if (modalIsOpen()) refreshModal();
    return true;
  }
  function claimAllReady() {
    var n = 0;
    MISSIONS.forEach(function (m) { if (isReady(m)) { if (claim(m.key)) n += 1; } });
    if (!n) toast('지금 받을 수 있는 크리스마스 보상이 없어요.', 'warn');
    return n;
  }
  function refreshHome() {
    var b = BR();
    if (b && b.renderHome) { try { b.renderHome(); } catch (e) {} }
    refresh();
  }
  function refreshModal() {
    var b = BR();
    if (b && b.refreshModal) { try { b.refreshModal(); } catch (e) {} }
  }
  /** 지금 열려 있는 모달이 크리스마스 이벤트 모달인지 (다른 모달을 다시 그리지 않게) */
  function modalIsOpen() {
    var root = document.getElementById('modalRoot');
    if (!root || root.hidden) return false;
    var t = document.getElementById('modalTitle');
    return !!(t && String(t.textContent || '').indexOf('크리스마스') >= 0);
  }

  /* ── 홈 배너 ──────────────────────────────────────────────────────────── */
  function setLeftAll(text) {
    var els = document.querySelectorAll('[data-xmas-left]');
    Array.prototype.forEach.call(els, function (el) { if (el.textContent !== text) el.textContent = text; });
  }
  function refresh() {
    if (xmUI.boxAnim && !modalIsOpen()) { clearBoxTimers(); xmUI.boxAnim = null; }
    var banner = document.getElementById('xmasBanner');
    var isOn = !!me() && active();
    if (banner) {
      banner.hidden = !isOn;
      if (isOn) {
        var rc = readyCount();
        var badge = banner.querySelector('[data-xmas-ready]');
        if (badge) {
          if (claimedCount() >= MISSIONS.length) { badge.textContent = '모든 보상 완료!'; badge.classList.remove('is-ready'); badge.classList.add('is-done'); }
          else if (rc > 0) { badge.textContent = '받을 보상 ' + rc + '개'; badge.classList.add('is-ready'); badge.classList.remove('is-done'); }
          else { badge.textContent = '참여하기'; badge.classList.remove('is-ready', 'is-done'); }
        }
        var sub = banner.querySelector('[data-xmas-prog]');
        if (sub) sub.textContent = '보상 수령 ' + claimedCount() + ' / ' + MISSIONS.length + ' · ❄️ 토큰 ' + xv().tokens;
      }
    }
    var ic = document.getElementById('xmasBannerIc');
    if (ic && !ic.innerHTML) ic.innerHTML = icoSafe('tree');
    if (isOn) setLeftAll(leftText(leftMs()));
    /* 모달이 열려 있을 때 — 종료되면 종료 화면으로 한 번만 다시 그리고, 아니면 카운트다운만 갱신 */
    if (modalIsOpen() && !active()) {
      var mb = document.getElementById('modalBody');
      if (mb && !mb.querySelector('.xm-ended')) refreshModal();
    }
  }
  function startTick() {
    if (tickTimer) return;
    tickTimer = setInterval(function () {
      if (document.hidden) return;
      refresh();
    }, 1000);
  }

  /* ── 이벤트 모달 ──────────────────────────────────────────────────────── */
  function missionRowHtml(m) {
    var claimed = isClaimed(m), ready = isReady(m), p = progOf(m);
    var pct = Math.round(p / m.goal * 100);
    return '<div class="xm-ms' + (claimed ? ' is-claimed' : (ready ? ' is-ready' : '')) + '" data-xm-row="' + m.key + '">' +
      '<span class="xm-ms-ic" aria-hidden="true">' + icoSafe(m.ico) + '</span>' +
      '<span class="xm-ms-tx">' +
        '<span class="xm-ms-title"><b>' + esc(m.name) + '</b>' + (claimed ? '<em class="xm-tag got">' + icoSafe('check') + ' 수령 완료</em>' : (ready ? '<em class="xm-tag ready">받을 수 있어요!</em>' : '')) + '</span>' +
        '<span class="xm-ms-sub">' + esc(m.sub || '') + '</span>' +
        '<span class="xm-ms-bar"><i style="width:' + pct + '%"></i></span>' +
        '<span class="xm-ms-meta"><small><b>' + fmt(p) + '</b> / ' + fmt(m.goal) + '</small>' +
          '<span class="xm-rws">' + m.rewards.map(function (r) { return '<span class="xm-rw">' + rewardLabel(r) + '</span>'; }).join('') + '</span></span>' +
      '</span>' +
      (claimed
        ? '<span class="xm-act got">' + icoSafe('check') + '</span>'
        : (ready
          ? '<button class="xm-claim" type="button" data-xm-claim="' + m.key + '">받기</button>'
          : '<span class="xm-act lock">' + icoSafe('lock') + '</span>')) +
    '</div>';
  }
  /* ══════════════════════════════════════════════════════════════════════
   *  🎄 v209 — 크리스마스 챌린지 · 눈꽃 토큰 · 산타의 선물 상자
   * ---------------------------------------------------------------------
   *  · 기존 state.xmas(미션 진행·수령) 는 그대로 두고, 신규 데이터는
   *    state.xmasEvent 하위에만 저장합니다 (v207 ETag 조건부 저장 보호)
   *  · 챌린지 5단계(겨울/선물 기믹) 첫 클리어 → 눈꽃 토큰 + 소량 보상
   *  · 매일 1회 [오늘의 눈꽃 토큰] +1 · 선물 상자 3종(3 · 5 · 9 토큰)
   *  · 은하옥 과잉 지급 금지 — 보상은 타이트하게
   * ==================================================================== */
  var xmTab = 'mission';
  var xmUI = { boxAnim: null, lastResult: null, timer: null };

  function hashStr(str) { var h = 2166136261, x = String(str || ''); for (var i = 0; i < x.length; i++) { h ^= x.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function kstDay(ts) { var d = new Date((ts == null ? Date.now() : ts) + KST); return d.getUTCFullYear() + '-' + two(d.getUTCMonth() + 1) + '-' + two(d.getUTCDate()); }
  function rndi(a, b) { return a + Math.floor(Math.random() * (b - a + 1)); }
  function xv() {
    var s = st();
    if (!s) return { tokens: 0, challenge: { cleared: {} }, box: { opened: 0, log: [] }, daily: { day: '', claimed: false }, badge: false };
    if (!s.xmasEvent || typeof s.xmasEvent !== 'object' || Array.isArray(s.xmasEvent)) s.xmasEvent = {};
    var v = s.xmasEvent;
    if (typeof v.tokens !== 'number' || !isFinite(v.tokens) || v.tokens < 0) v.tokens = 0;
    if (!v.challenge || typeof v.challenge !== 'object' || Array.isArray(v.challenge)) v.challenge = { cleared: {} };
    if (!v.challenge.cleared || typeof v.challenge.cleared !== 'object' || Array.isArray(v.challenge.cleared)) v.challenge.cleared = {};
    if (!v.box || typeof v.box !== 'object' || Array.isArray(v.box)) v.box = { opened: 0, log: [] };
    if (!Array.isArray(v.box.log)) v.box.log = [];
    if (typeof v.box.opened !== 'number') v.box.opened = 0;
    if (!v.daily || typeof v.daily !== 'object' || Array.isArray(v.daily)) v.daily = { day: '', claimed: false };
    if (typeof v.badge !== 'boolean') v.badge = false;
    return v;
  }
  function pickWinterCard(seed) {
    var pool = [];
    try { pool = (global.GachaEngine ? GachaEngine.POOL : []).filter(function (c) { return c && !c.deleted && /^(SS|SSS|SSS\+)$/.test(c.grade); }); } catch (e) { pool = []; }
    if (!pool.length) { try { pool = (global.GachaEngine ? GachaEngine.POOL : []).filter(function (c) { return c && !c.deleted; }); } catch (e) { pool = []; } }
    return pool[hashStr(seed) % pool.length] || { id: 'xm_enemy', name: '겨울 괴물', grade: 'SS', img: '' };
  }
  /* 챌린지 5단계 — i 는 적 슬롯 구분(카드 결정론적 선택) */
  var CHALLENGES = [
    { id: 'xm_c1', step: 1, name: '눈사람 실드 깨기', ico: 'snow', color: '#8fd4ff', gimmick: 'shield', token: 3,
      desc: '두 눈사람이 두꺼운 눈 보호막(+60%)을 두르고 있어요. 보호막을 깨부수고 쓰러뜨리세요!',
      short: '눈 보호막 +60% 적 2명',
      foes: [
        { i: 0, name: '눈사람 대장', grade: 'SSS', hpMul: 3.8, atkMul: 0.62, defMul: 1.0, boss: true, shieldPct: 60, spGain: 12, skillCd: 2 },
        { i: 1, name: '눈사람', grade: 'SS', hpMul: 3.0, atkMul: 0.55, defMul: 0.95, boss: false, shieldPct: 60, spGain: 10, skillCd: 2 }
      ],
      rewards: [{ kind: 'credits', n: 150 }, { kind: 'shards', n: 5 }] },
    { id: 'xm_c2', step: 2, name: '3턴 안에 선물 도둑 잡기', ico: 'hourglass', color: '#ffd166', gimmick: 'timed', limit: 3, token: 4,
      desc: '선물 도둑이 도망치기 전에 3라운드 안에 잡아야 해요! 빠르게 공격하세요.',
      short: '3라운드 제한 · 도둑 1명',
      foes: [
        { i: 0, name: '선물 도둑', grade: 'SSS', hpMul: 4.6, atkMul: 0.66, defMul: 0.85, boss: true, spGain: 10, skillCd: 3 }
      ],
      rewards: [{ kind: 'credits', n: 200 }, { kind: 'shards', n: 6 }, { kind: 'item', key: 'lvup_s', n: 1 }] },
    { id: 'xm_c3', step: 3, name: '촛불 요정의 행렬', ico: 'flame', color: '#ff9f6b', gimmick: 'heal', token: 5,
      desc: '촛불 요정 3명이 매 라운드 서로 불꽃을 나눠 체력을 회복(5%)합니다 — 한 명씩 빠르게 정리하세요.',
      short: '매 라운드 적 전체 +5% 회복 · 3명',
      foes: [
        { i: 0, name: '촛불 요정', grade: 'SSS', hpMul: 3.4, atkMul: 0.62, defMul: 0.95, boss: true, spGain: 12, skillCd: 2 },
        { i: 1, name: '촛불 요정', grade: 'SS', hpMul: 2.8, atkMul: 0.56, defMul: 0.9, boss: false, spGain: 10, skillCd: 2 },
        { i: 2, name: '촛불 요정', grade: 'SS', hpMul: 2.8, atkMul: 0.56, defMul: 0.9, boss: false, spGain: 10, skillCd: 2 }
      ],
      rewards: [{ kind: 'credits', n: 250 }, { kind: 'shards', n: 8 }, { kind: 'item', key: 'lvup_s', n: 1 }] },
    { id: 'xm_c4', step: 4, name: '얼음 성채의 정예', ico: 'shield', color: '#cbb8ff', gimmick: 'fort', token: 6,
      desc: '얼음 성채의 정예가 보호막(+45%)을 두르고 수호병 2명과 함께 나섭니다.',
      short: '정예 보호막 +45% · 수호병 2명',
      foes: [
        { i: 0, name: '얼음 성채 정예', grade: 'SSS+', hpMul: 5.6, atkMul: 0.72, defMul: 1.08, boss: true, shieldPct: 45, spGain: 14, skillCd: 1 },
        { i: 1, name: '수호병', grade: 'SS', hpMul: 2.6, atkMul: 0.55, defMul: 0.95, boss: false, spGain: 10, skillCd: 3 },
        { i: 2, name: '수호병', grade: 'SS', hpMul: 2.6, atkMul: 0.55, defMul: 0.95, boss: false, spGain: 10, skillCd: 3 }
      ],
      rewards: [{ kind: 'credits', n: 300 }, { kind: 'shards', n: 10 }, { kind: 'item', key: 'lvup_m', n: 1 }] },
    { id: 'xm_c5', step: 5, name: '산타의 시련', ico: 'crown', color: '#ff5fd2', gimmick: 'santa', token: 8,
      desc: '최종 보스! 산타는 2라운드마다 분노해 공격력이 오르고 체력을 회복(6%)합니다. 약점을 노려 격파하세요!',
      short: '2라운드마다 분노(공격↑ · 회복) · 최종 보스',
      foes: [
        { i: 0, name: '시련의 산타', grade: 'SSS+', hpMul: 7.6, atkMul: 0.82, defMul: 1.12, boss: true, spGain: 15, skillCd: 1 },
        { i: 1, name: '장난감 병정', grade: 'SS', hpMul: 2.4, atkMul: 0.52, defMul: 0.95, boss: false, spGain: 10, skillCd: 3 }
      ],
      rewards: [{ kind: 'credits', n: 500 }, { kind: 'shards', n: 14 }, { kind: 'item', key: 'lvup_m', n: 1 }, { kind: 'gems', n: 30 }] }
  ];
  /* 🎁 산타의 선물 상자 3종 (눈꽃 토큰 사용 · 꽝 없는 타이트 보상 풀) */
  var BOXES = [
    { id: 'small', name: '소박한 선물 상자', ico: 'gift', color: '#8fd4ff', price: 3, desc: '크레딧 + (경험치 물약 또는 유물 파편)',
      roll: function () {
        var r = { credits: rndi(250, 420), items: {} };
        if (Math.random() < 0.5) r.items.lvup_s = rndi(1, 3); else r.shards = rndi(4, 8);
        return r;
      } },
    { id: 'snow', name: '눈꽃 선물 상자', ico: 'snow', color: '#cbb8ff', price: 5, desc: '크레딧 · 유물 파편 · 경험치 물약 (+소량 은하옥)',
      roll: function () {
        var r = { credits: rndi(450, 780), shards: rndi(6, 12), items: { lvup_s: rndi(2, 4) } };
        if (Math.random() < 0.12) r.gems = rndi(12, 24);
        return r;
      } },
    { id: 'gold', name: '황금 선물 상자', ico: 'crown', color: '#ffd166', price: 9, desc: '크레딧 · 유물 파편 · 중급 물약 · 소량 은하옥 (+강화핵)',
      roll: function () {
        var r = { credits: rndi(900, 1400), shards: rndi(12, 22), items: { lvup_m: rndi(1, 3) } };
        if (Math.random() < 0.5) r.gems = rndi(20, 45);
        if (Math.random() < 0.25) r.items.relic_core = 1;
        return r;
      } }
  ];
  function boxById(id) { for (var i = 0; i < BOXES.length; i++) if (BOXES[i].id === id) return BOXES[i]; return null; }
  function chalById(id) { for (var i = 0; i < CHALLENGES.length; i++) if (CHALLENGES[i].id === id) return CHALLENGES[i]; return null; }
  function chalCleared(stage) { return !!xv().challenge.cleared[stage.id]; }
  function dailyState() { var v = xv(); var d = kstDay(); if (!v.daily || v.daily.day !== d) v.daily = { day: d, claimed: false }; return v.daily; }
  function claimDailyToken() {
    if (!me()) return false;
    if (!active()) { toast('🎄 크리스마스 이벤트가 종료되었어요.', 'warn'); return false; }
    var v = xv(); var dl = dailyState();
    if (dl.claimed) { toast('오늘의 눈꽃 토큰은 이미 받았어요. 내일 다시 받을 수 있어요!', 'warn'); return false; }
    dl.claimed = true; v.tokens += 1;
    saveNow(); uiSfx('gold');
    toast('❄️ 오늘의 눈꽃 토큰 +1! (보유 ' + v.tokens + '개)', 'gold');
    refreshHome(); if (modalIsOpen()) refreshModal();
    return true;
  }
  /** v209 확장 보상 지급 (gems · credits · shards · item · token) */
  function grantV209(rw) {
    var s = st(); if (!s) return [];
    var v = xv(); var labels = [];
    if (rw.credits) { s.credits = Math.max(0, Math.floor((Number(s.credits) || 0) + rw.credits)); labels.push('성운 크레딧 +' + fmt(rw.credits)); }
    if (rw.gems) { s.gems = Math.max(0, (Number(s.gems) || 0) + rw.gems); labels.push('은하옥 +' + fmt(rw.gems)); }
    if (rw.shards) { try { global.NebulaRelics.R(s).shards += rw.shards; } catch (e) { s.relics = s.relics || {}; s.relics.shards = (Number(s.relics.shards) || 0) + rw.shards; } labels.push('유물 파편 +' + fmt(rw.shards)); }
    if (rw.items) Object.keys(rw.items).forEach(function (k) {
      var n = Math.max(1, Math.floor(Number(rw.items[k]) || 1));
      s.items = s.items || {}; s.items[k] = (Math.floor(Number(s.items[k]) || 0)) + n;
      var nm = { lvup_s: '하급 레벨업 물약', lvup_m: '중급 레벨업 물약', lvup_l: '상급 레벨업 물약', lvup_x: '특급 레벨업 물약', relic_core: '유물 강화핵' }[k] || k;
      labels.push(nm + ' +' + fmt(n));
    });
    if (rw.tokens) { v.tokens += rw.tokens; labels.push('❄️ 눈꽃 토큰 +' + fmt(rw.tokens)); }
    return labels;
  }
  function rwText(rw) {
    var out = [];
    if (rw.tokens) out.push('❄️ 눈꽃 토큰 +' + rw.tokens);
    if (rw.credits) out.push('크레딧 +' + fmt(rw.credits));
    if (rw.shards) out.push('유물 파편 +' + fmt(rw.shards));
    if (rw.gems) out.push('은하옥 +' + fmt(rw.gems));
    if (rw.items) Object.keys(rw.items).forEach(function (k) { var nm = { lvup_s: '하급 물약', lvup_m: '중급 물약', lvup_l: '상급 물약', lvup_x: '특급 물약', relic_core: '유물 강화핵' }[k] || k; out.push(nm + ' +' + fmt(rw.items[k])); });
    return out;
  }
  function chalRewardRw(stage) { return { tokens: stage.token, credits: 0, shards: 0, items: {}, gems: 0 }; }
  function chalRewardsFull(stage) {
    var rw = { tokens: stage.token };
    stage.rewards.forEach(function (r) {
      if (r.kind === 'credits') rw.credits = (rw.credits || 0) + r.n;
      else if (r.kind === 'shards') rw.shards = (rw.shards || 0) + r.n;
      else if (r.kind === 'gems') rw.gems = (rw.gems || 0) + r.n;
      else if (r.kind === 'item') { rw.items = rw.items || {}; rw.items[r.key] = (rw.items[r.key] || 0) + r.n; }
    });
    return rw;
  }
  function challengeFoes(stage) {
    return stage.foes.map(function (f) {
      var c = pickWinterCard(stage.id + ':' + f.i);
      var o = { card: c, name: f.name, grade: f.grade, hpMul: f.hpMul, atkMul: f.atkMul, defMul: f.defMul, boss: !!f.boss, spGain: f.spGain || 12, skillCd: f.skillCd == null ? 2 : f.skillCd };
      if (f.shieldPct) o.shieldPct = f.shieldPct;
      return o;
    });
  }
  function startChallenge(idx) {
    var u = me(); var b = BR(); if (!u || !b) return false;
    if (!active()) { toast('🎄 크리스마스 이벤트가 종료되었어요.', 'warn'); return false; }
    var stage = CHALLENGES[idx]; if (!stage) return false;
    if (!global.GachaTeamBattle) { toast('배틀 모듈을 불러오지 못했어요.', 'warn'); return false; }
    var ov = document.getElementById('xmBattleOverlay');
    if (!ov) {
      ov = document.createElement('div'); ov.id = 'xmBattleOverlay'; ov.className = 'xm-battle-overlay';
      ov.innerHTML = '<div class="xm-battle-head"><b>' + icoSafe('tree') + ' 크리스마스 챌린지 · ' + esc(stage.name) + '</b><button class="ghost-btn sm" type="button" id="xmBattleQuit">' + icoSafe('ban') + ' 나가기</button></div><div class="xm-battle-panel" id="xmBattlePanel"></div>';
      document.body.appendChild(ov);
      var qb = ov.querySelector('#xmBattleQuit');
      if (qb) qb.addEventListener('click', function () { try { global.GachaTeamBattle.teardown(); } catch (e) {} endXmasBattle(); });
    } else {
      var hb = ov.querySelector('.xm-battle-head b'); if (hb) hb.innerHTML = icoSafe('tree') + ' 크리스마스 챌린지 · ' + esc(stage.name);
    }
    var panel = document.getElementById('xmBattlePanel');
    var cfg = {
      label: icoSafe('tree') + ' 크리스마스 챌린지 · ' + stage.name, icon: icoSafe('tree'),
      phases: [{ foes: challengeFoes(stage) }],
      foeMul: 0.9, skillMul: 0.9,
      rewardText: '❄️ 눈꽃 토큰 +' + stage.token + (chalCleared(stage) ? ' (첫 클리어 완료)' : ' (첫 클리어 보상)'),
      hideAgain: true,
      stripHtml: function (S) {
        return '<span class="tr-strip-boss" style="--bc:' + stage.color + '">' + icoSafe(stage.ico) + ' ' + esc(stage.name) + '</span>' +
          '<span class="tr-gm">' + icoSafe('bulb') + ' ' + esc(stage.short) + '</span>' +
          (stage.limit ? '<span class="tr-strip-round">라운드 <b>' + S.round + '</b> / ' + stage.limit + '</span>' : '');
      },
      onRoundEnd: function (S) {
        if (stage.limit && S.round > stage.limit && !S.over) { try { global.GachaTeamBattle.forceLose(); } catch (e) {} return; }
        if (stage.gimmick === 'heal') {
          S.enemies.forEach(function (f) { if (f.alive) f.hp = Math.min(f.maxHp, f.hp + Math.max(1, Math.round(f.maxHp * 0.05))); });
          try { S.log.push({ kind: 'heal', text: icoSafe('flame') + ' 촛불 요정들이 불꽃을 나눕니다 — 적 전체 +5% 회복' }); } catch (e) {}
        }
        if (stage.gimmick === 'santa' && S.round % 2 === 0) {
          var boss = S.enemies[0];
          if (boss && boss.alive) { boss.atkUp = { p: Math.min(45, (boss.atkUp ? boss.atkUp.p : 0) + 15), t: 99 }; boss.hp = Math.min(boss.maxHp, boss.hp + Math.round(boss.maxHp * 0.06)); }
          try { S.log.push({ kind: 'warn', text: icoSafe('warn') + ' 시련의 산타가 분노합니다! 공격력 상승 · 체력 +6% 회복' }); } catch (e) {}
        }
      },
      onWin: function (S) { lastXmasWon = true; return finishChallenge(stage, S); },
      onLose: function () { lastXmasWon = false; return { loseText: icoSafe('skull') + ' 챌린지 실패… ' + (stage.limit ? '라운드 제한(' + stage.limit + ')을 초과했어요. ' : '') + '파티를 강화해 다시 도전해 보세요!', lines: [] }; },
      onBack: function () { endXmasBattle(); }
    };
    try { global.GachaTeamBattle.mount(panel, b); } catch (e) { endXmasBattle(); return false; }
    var ok = global.GachaTeamBattle.startCustom(cfg);
    if (!ok) { endXmasBattle(); return false; }
    try { if (global.GachaTeamBattle.setAuto) global.GachaTeamBattle.setAuto(true); } catch (e) {}
    return true;
  }
  var lastXmasWon = false;
  function finishChallenge(stage, S) {
    var v = xv(); var first = !chalCleared(stage);
    var lines = [];
    if (first) {
      v.challenge.cleared[stage.id] = Date.now();
      var rw = chalRewardsFull(stage);
      var labels = grantV209(rw);
      lines.push('❄️ <b>눈꽃 토큰 +' + rw.tokens + '</b>');
      labels.forEach(function (t) { if (t.indexOf('눈꽃 토큰') < 0) lines.push(t); });
      if (stage.id === 'xm_c5' && !v.badge) { v.badge = true; lines.push(icoSafe('crown') + ' <b>크리스마스 한정 기념 배지 「시련의 산타 정복자」 획득!</b>'); }
      saveNow();
      var b = BR();
      if (b && b.logActivity) { try { b.logActivity('event', '🎄 크리스마스 챌린지 ' + stage.step + '단계 「' + stage.name + '」 첫 클리어 — 눈꽃 토큰 +' + rw.tokens, { stage: stage.id, token: rw.tokens }); } catch (e) {} }
      if (b && b.renderStatus) { try { b.renderStatus(); } catch (e) {} }
    } else {
      lines.push('이미 첫 클리어 보상을 받은 단계예요 — 추가 보상은 없어요.');
    }
    xmUI.lastResult = { stage: stage.id, first: first, lines: lines };
    uiSfx('gold');
    return {
      title: icoSafe('tree') + ' 챌린지 클리어! ' + stage.name, lines: lines,
      epilogue: '보유 눈꽃 토큰 <b>' + v.tokens + '개</b> — 선물 상자 탭에서 상자를 열어 보세요!',
      nextLabel: icoSafe('check') + ' 돌아가기',
      onNext: function () { endXmasBattle(); },
      onBack: function () { endXmasBattle(); }
    };
  }
  function endXmasBattle() {
    try { if (global.GachaTeamBattle) global.GachaTeamBattle.teardown(); } catch (e) {}
    var ov = document.getElementById('xmBattleOverlay'); if (ov && ov.parentNode) ov.parentNode.removeChild(ov);
    try { if (window.Sound && Sound.specialBgm) Sound.specialBgm.stop(0.2); } catch (e) {}
    xmUI.boxAnim = null; xmUI.lastResult = null;
    if (modalIsOpen()) refreshModal();
    refresh();
  }
  function clearBoxTimers() { if (xmUI.timer) { clearTimeout(xmUI.timer); xmUI.timer = null; } }
  function openBox(id) {
    var u = me(); if (!u) return null;
    if (!active()) { toast('🎄 크리스마스 이벤트가 종료되었어요.', 'warn'); return null; }
    var box = boxById(id); if (!box) return null;
    var v = xv();
    if (v.tokens < box.price) { toast('❄️ 눈꽃 토큰이 부족해요 (필요 ' + box.price + ' · 보유 ' + v.tokens + ')', 'warn'); return null; }
    if (xmUI.boxAnim) return null;
    v.tokens -= box.price;
    var rw = box.roll();
    var labels = grantV209(rw);
    v.box.opened = (v.box.opened || 0) + 1;
    v.box.log = [{ at: Date.now(), box: box.id, text: rwText(rw).join(' · ') }].concat(v.box.log || []).slice(0, 12);
    saveNow();
    var b = BR();
    if (b && b.logActivity) { try { b.logActivity('event', '🎁 ' + box.name + ' 열기 (-' + box.price + ' 토큰) — ' + rwText(rw).join(' · '), { box: box.id }); } catch (e) {} }
    if (b && b.renderStatus) { try { b.renderStatus(); } catch (e) {} }
    var reduced = false; try { reduced = !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) {}
    xmUI.boxAnim = { box: box.id, phase: reduced ? 'done' : 'shake', labels: labels, rw: rw, text: rwText(rw).join(' · ') };
    uiSfx('open');
    clearBoxTimers();
    if (!reduced) {
      xmUI.timer = setTimeout(function () {
        xmUI.timer = null; if (!xmUI.boxAnim || !modalIsOpen()) return;
        xmUI.boxAnim.phase = 'open'; uiSfx('gold'); refreshModal();
        xmUI.timer = setTimeout(function () {
          xmUI.timer = null; if (!xmUI.boxAnim || !modalIsOpen()) return;
          xmUI.boxAnim.phase = 'done'; refreshModal();
        }, 900);
      }, 850);
    }
    if (modalIsOpen()) refreshModal();
    return { ok: true, text: rwText(rw).join(' · ') };
  }
  function closeBoxAnim() { clearBoxTimers(); xmUI.boxAnim = null; if (modalIsOpen()) refreshModal(); refresh(); }

  function xmTabsHtml(v) {
    var tabs = [['mission', 'gift', '미션'], ['challenge', 'tree', '🎄 챌린지'], ['box', 'snow', '🎁 선물 상자']];
    return '<div class="xm-tabs" role="tablist">' + tabs.map(function (t) {
      return '<button class="xm-tab' + (xmTab === t[0] ? ' is-on' : '') + '" type="button" role="tab" aria-selected="' + (xmTab === t[0]) + '" data-xm-tab="' + t[0] + '">' + (t[1] === 'tree' ? '' : icoSafe(t[1])) + ' ' + t[2] + '</button>';
    }).join('') + '<span class="xm-token-pill" title="눈꽃 토큰 — 챌린지 첫 클리어 · 매일 1개로 모아 선물 상자를 여세요">❄️ 눈꽃 토큰 <b>' + fmt(v.tokens) + '</b></span></div>';
  }
  function xmChallengeHtml(v) {
    var dl = dailyState();
    return '<div class="xm-chal">' +
      '<div class="xm-chal-head"><b>🎄 크리스마스 챌린지 <small>5단계 · 첫 클리어 1회 보상</small></b>' +
        '<button class="solid-btn sm" type="button" id="xmDaily"' + (dl.claimed ? ' disabled' : '') + '>' + (dl.claimed ? '오늘의 토큰 수령 완료' : '❄️ 오늘의 눈꽃 토큰 +1 받기') + '</button></div>' +
      '<div class="xm-chal-list">' + CHALLENGES.map(function (s, i) {
        var done = chalCleared(s);
        return '<div class="xm-stage' + (done ? ' is-done' : '') + '" style="--sc:' + s.color + '">' +
          '<span class="xm-st-no">' + s.step + '</span>' +
          '<span class="xm-st-ic">' + icoSafe(s.ico) + '</span>' +
          '<span class="xm-st-tx"><b>' + esc(s.name) + '</b><i>' + esc(s.desc) + '</i>' +
            '<span class="xm-st-rw">' + (done ? '<em class="got">' + icoSafe('check') + ' 클리어 완료</em>' : '<em>첫 클리어</em>') + ' ❄️ 토큰 +' + s.token + ' · ' + rwText(chalRewardsFull(s)).filter(function (t) { return t.indexOf('눈꽃 토큰') < 0 && t.indexOf('크레딧') < 0 && t.indexOf('유물 파편') < 0 && t.indexOf('은하옥') < 0 && t.indexOf('물약') < 0; }).join('') + esc(rwText({ credits: chalRewardsFull(s).credits, shards: chalRewardsFull(s).shards, gems: chalRewardsFull(s).gems, items: chalRewardsFull(s).items }).join(' · ')) + '</span></span>' +
          '<button class="solid-btn sm xm-st-go" type="button" data-xm-chal="' + i + '">' + icoSafe('sword') + ' ' + (done ? '다시 도전' : '도전') + '</button>' +
        '</div>';
      }).join('') + '</div>' +
      '<p class="xm-foot-in">' + icoSafe('bulb') + ' 챌린지는 현재 파티로 도전합니다. 승리 시 첫 클리어 보상으로 <b>눈꽃 토큰</b>과 소량 보상이 지급되고, 5단계를 완료하면 <b>기념 배지</b>를 받아요.</p>' +
    '</div>';
  }
  function xmBoxHtml(v) {
    var anim = xmUI.boxAnim;
    var boxes = BOXES.map(function (b, i) {
      var can = v.tokens >= b.price;
      return '<div class="xm-boxcard" style="--bc:' + b.color + '">' +
        '<span class="xm-bc-ico">' + icoSafe(b.ico) + '</span>' +
        '<b>' + esc(b.name) + '</b><i>' + esc(b.desc) + '</i>' +
        '<span class="xm-bc-price">❄️ <b>' + b.price + '</b> 토큰</span>' +
        '<button class="solid-btn sm" type="button" data-xm-box="' + b.id + '"' + (can && !anim ? '' : ' disabled') + '>' + icoSafe('gift') + ' 상자 열기</button>' +
      '</div>';
    }).join('');
    var log = (v.box.log || []).slice(0, 5).map(function (l) { return '<li>' + esc(l.text) + '</li>'; }).join('');
    var fx = '';
    if (anim) {
      var bx = boxById(anim.box) || BOXES[0];
      fx = '<div class="xm-boxfx is-' + anim.phase + '" style="--bc:' + bx.color + '">' +
        '<div class="xm-giftbox" aria-hidden="true"><i class="gb-lid"></i><i class="gb-ribbon v"></i><i class="gb-ribbon h"></i><i class="gb-bow"></i><i class="gb-body"></i>' + (anim.phase === 'open' ? '<span class="gb-burst"></span>' : '') + '</div>' +
        (anim.phase === 'done'
          ? '<div class="xm-boxres"><b>' + icoSafe('sparkle') + ' ' + esc(bx.name) + ' 개봉!</b>' +
              '<ul>' + anim.labels.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul>' +
              '<div class="xm-boxres-acts"><button class="solid-btn sm" type="button" data-xm-box="' + bx.id + '"' + (v.tokens >= bx.price ? '' : ' disabled') + '>' + icoSafe('gift') + ' 한 번 더 (' + bx.price + '토큰)</button>' +
              '<button class="ghost-btn sm" type="button" id="xmBoxClose">확인</button></div></div>'
          : '<p class="xm-boxfx-tx">' + (anim.phase === 'shake' ? '상자가 흔들흔들… 리본이 풀리는 중!' : '펑! 🎉') + '</p>') +
      '</div>';
    }
    return '<div class="xm-boxwrap">' +
      '<div class="xm-boxgrid">' + boxes + '</div>' +
      (log ? '<div class="xm-boxlog"><b>최근 개봉 기록</b><ul>' + log + '</ul></div>' : '') +
      '<p class="xm-foot-in">' + icoSafe('bulb') + ' 눈꽃 토큰은 <b>챌린지 첫 클리어</b>와 <b>매일 1회</b> 받을 수 있어요. 모든 상자는 꽝 없이 보상이 들어 있고, 은하옥은 소량만 나옵니다.</p>' +
    '</div>' + fx;
  }
  function bindXmasTabs(body) {
    Array.prototype.forEach.call(body.querySelectorAll('[data-xm-tab]'), function (btn) {
      btn.addEventListener('click', function () { xmTab = btn.getAttribute('data-xm-tab'); if (!xmUI.boxAnim) { clearBoxTimers(); } refreshModal(); });
    });
    var dl = body.querySelector('#xmDaily'); if (dl) dl.addEventListener('click', function () { claimDailyToken(); });
    Array.prototype.forEach.call(body.querySelectorAll('[data-xm-chal]'), function (btn) {
      btn.addEventListener('click', function () { startChallenge(Number(btn.getAttribute('data-xm-chal')) || 0); });
    });
    Array.prototype.forEach.call(body.querySelectorAll('[data-xm-box]'), function (btn) {
      btn.addEventListener('click', function () { openBox(btn.getAttribute('data-xm-box')); });
    });
    var bc = body.querySelector('#xmBoxClose'); if (bc) bc.addEventListener('click', function () { closeBoxAnim(); });
  }

  function renderModal(body) {
    var isOn = active();
    var rc = readyCount(), cc = claimedCount();
    var v = xv();
    var totalRewardTxt = '';
    var totalGems = 0, totalTickets = 0, totalCredits = 0;
    MISSIONS.forEach(function (m) { m.rewards.forEach(function (r) { if (r.kind === 'gems') totalGems += r.n; else if (r.kind === 'credits') totalCredits += r.n; else totalTickets += r.n; }); });
    totalRewardTxt = '은하옥 ' + fmt(totalGems) + ' · 뽑기권 ' + fmt(totalTickets) + '장 · 성운 크레딧 ' + fmt(totalCredits);
    var chalDone = CHALLENGES.filter(function (s) { return chalCleared(s); }).length;
    var dl = dailyState();
    var bodyPanel = '';
    if (!isOn) bodyPanel = '<div class="xm-ended">' + icoSafe('alarm') + ' <b>크리스마스 이벤트가 종료되었어요.</b> 다음 이벤트를 기대해 주세요!</div>';
    else if (xmTab === 'challenge') bodyPanel = xmChallengeHtml(v);
    else if (xmTab === 'box') bodyPanel = xmBoxHtml(v);
    else bodyPanel = '<div class="xm-actions-top">' +
        '<button class="solid-btn xm-claim-all" id="xmClaimAll" type="button"' + (rc ? '' : ' disabled') + '>' + icoSafe('gift') + ' 받을 수 있는 보상 모두 받기' + (rc ? ' · ' + rc + '개' : '') + '</button>' +
        '<span class="xm-note">' + icoSafe('bulb') + ' 완료한 미션은 <b>받기</b>를 눌러야 보상이 들어와요.</span>' +
      '</div>' +
      '<div class="xm-list">' + MISSIONS.map(missionRowHtml).join('') + '</div>';
    body.innerHTML =
      '<div class="xm-box xm-v209">' +
        '<div class="xm-hero">' +
          '<span class="xm-hero-art" aria-hidden="true">' + icoSafe('tree') + '</span>' +
          '<div class="xm-hero-tx">' +
            '<p class="xm-kicker">MERRY CHRISTMAS · 2026.12.18 ~ 12.31 23:59 KST</p>' +
            '<h3>🎄 크리스마스 기념 이벤트' + (v.badge ? ' <span class="xm-badge">' + icoSafe('crown') + ' 시련의 산타 정복자</span>' : '') + '</h3>' +
            '<p class="xm-sub">미션을 깨고 <b>뽑기권</b>·<b>은하옥</b>·<b>성운 크레딧</b>을 받고, <b>챌린지</b>에서 모은 <b>❄️ 눈꽃 토큰</b>으로 <b>산타의 선물 상자</b>를 열어 보세요!</p>' +
            '<div class="xm-hero-pills">' +
              '<span class="xm-pill time">' + icoSafe('hourglass') + ' 남은 시간 <b data-xmas-left>' + (isOn ? leftText(leftMs()) : '00:00:00') + '</b></span>' +
              '<span class="xm-pill">' + icoSafe('gift') + ' 보상 수령 <b>' + fmt(cc) + ' / ' + fmt(MISSIONS.length) + '</b></span>' +
              '<span class="xm-pill">' + icoSafe('tree') + ' 챌린지 <b>' + chalDone + ' / ' + CHALLENGES.length + '</b></span>' +
              '<span class="xm-pill">❄️ 눈꽃 토큰 <b>' + fmt(v.tokens) + '</b></span>' +
              '<span class="xm-pill rw">총 보상 <b>' + totalRewardTxt + '</b></span>' +
            '</div>' +
          '</div>' +
        '</div>' +
        (isOn ? xmTabsHtml(v) : '') +
        bodyPanel +
        '<p class="xm-foot">' + icoSafe('calendar') + ' 이벤트 기간 : <b>2026년 12월 18일 ~ 12월 31일 23:59:59 (KST)</b> · 종료 시각이 지나면 자동으로 닫히고 보상을 받을 수 없어요 · 수령 기록은 계정에 저장됩니다.</p>' +
        '<div class="xm-btns"><button class="ghost-btn" type="button" data-close="1">닫기</button></div>' +
      '</div>';

    Array.prototype.forEach.call(body.querySelectorAll('[data-xm-claim]'), function (btn) {
      btn.addEventListener('click', function () { claim(btn.getAttribute('data-xm-claim')); });
    });
    var all = body.querySelector('#xmClaimAll');
    if (all) all.addEventListener('click', function () { claimAllReady(); });
    bindXmasTabs(body);
  }
  function open() {
    var u = me(); if (!u) return;
    var b = BR(); if (!b || !b.openModal) return;
    uiSfx('open');
    clearBoxTimers(); xmUI.boxAnim = null;
    loadLedger(false);
    b.openModal('xmas', '🎄 크리스마스 기념 이벤트', renderModal);
    startTick();
  }

  /* ── 로그인 직후 ──────────────────────────────────────────────────────── */
  function onUserReady() {
    var u = me(); if (!u) return;
    var x = xm();
    if (active()) {
      /* 이벤트 기간 중 접속 → '크리스마스 접속하기' 자동 완료 */
      if ((Number(x.done.login) || 0) < 1) bump('login', 1);
      /* 이벤트 기간 중 이미 출석 보상을 받아 둔 계정도 출석 미션 반영 */
      try {
        var a = st().attendance || {};
        if (a.last && a.last >= '2026-12-18' && a.last <= '2026-12-31' && (Number(x.done.attend) || 0) < 1) bump('attend', 1);
      } catch (e) {}
    }
    loadLedger(true);
    refresh();
    startTick();
  }

  function debug() {
    var x = xm();
    return {
      active: active(), start: XMAS_START, end: XMAS_END, leftMs: leftMs(), leftText: leftText(leftMs()),
      claimed: JSON.parse(JSON.stringify(x.claimed || {})), done: JSON.parse(JSON.stringify(x.done || {})),
      progress: MISSIONS.map(function (m) { return { key: m.key, id: m.id, prog: progOf(m), goal: m.goal, claimed: isClaimed(m), ready: isReady(m), rewards: m.rewards }; }),
      ready: readyCount(), claimedCount: claimedCount(), modalOpen: modalIsOpen(),
      tokens: xv().tokens, challengeCleared: JSON.parse(JSON.stringify(xv().challenge.cleared)), badge: xv().badge, boxOpened: xv().box.opened
    };
  }
  function debugXmas() {
    var v = xv();
    return {
      tokens: v.tokens, challengeCleared: JSON.parse(JSON.stringify(v.challenge.cleared)), badge: v.badge,
      challenges: CHALLENGES.map(function (s) { return { id: s.id, step: s.step, name: s.name, token: s.token, cleared: chalCleared(s) }; }),
      boxes: BOXES.map(function (b) { return { id: b.id, name: b.name, price: b.price }; }),
      daily: JSON.parse(JSON.stringify(dailyState())), boxLog: (v.box.log || []).slice(0, 5), boxOpened: v.box.opened,
      tab: xmTab, boxAnim: xmUI.boxAnim ? { box: xmUI.boxAnim.box, phase: xmUI.boxAnim.phase } : null,
      stateXmas: JSON.parse(JSON.stringify(st() && st().xmas || {}))
    };
  }

  /* ── 초기화 ───────────────────────────────────────────────────────────── */
  function init() {
    var banner = document.getElementById('xmasBanner');
    if (banner) banner.addEventListener('click', function () {
      if (!me()) return;
      uiSfx('open');
      open();
    });
    startTick();
    refresh();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  global.NebulaXmas = {
    START: XMAS_START, END: XMAS_END, MISSIONS: MISSIONS, CHALLENGES: CHALLENGES, BOXES: BOXES,
    active: active, leftMs: leftMs, leftText: leftText, leftShort: leftShort,
    bump: bump, claim: claim, claimAllReady: claimAllReady,
    open: open, refresh: refresh, onUserReady: onUserReady, loadLedger: loadLedger, debug: debug,
    /* 🎄 v209 */
    xv: xv, debugXmas: debugXmas, startChallenge: startChallenge, endXmasBattle: endXmasBattle,
    claimDailyToken: claimDailyToken, openBox: openBox, closeBoxAnim: closeBoxAnim,
    setTab: function (t) { xmTab = t; if (modalIsOpen()) refreshModal(); }, getTab: function () { return xmTab; },
    boxAnim: function () { return xmUI.boxAnim ? { box: xmUI.boxAnim.box, phase: xmUI.boxAnim.phase, labels: xmUI.boxAnim.labels.slice() } : null; },
    isClaimed: function (key) { var m = missionByKey(key); return m ? isClaimed(m) : false; },
    prog: function (key) { var m = missionByKey(key); return m ? progOf(m) : 0; },
    readyCount: readyCount
  };
})(window);
