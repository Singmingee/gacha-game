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
        if (sub) sub.textContent = '보상 수령 ' + claimedCount() + ' / ' + MISSIONS.length;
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
  function renderModal(body) {
    var isOn = active();
    var rc = readyCount(), cc = claimedCount();
    var totalRewardTxt = '';
    var totalGems = 0, totalTickets = 0, totalCredits = 0;
    MISSIONS.forEach(function (m) { m.rewards.forEach(function (r) { if (r.kind === 'gems') totalGems += r.n; else if (r.kind === 'credits') totalCredits += r.n; else totalTickets += r.n; }); });
    totalRewardTxt = '은하옥 ' + fmt(totalGems) + ' · 뽑기권 ' + fmt(totalTickets) + '장 · 성운 크레딧 ' + fmt(totalCredits);
    body.innerHTML =
      '<div class="xm-box">' +
        '<div class="xm-hero">' +
          '<span class="xm-hero-art" aria-hidden="true">' + icoSafe('tree') + '</span>' +
          '<div class="xm-hero-tx">' +
            '<p class="xm-kicker">MERRY CHRISTMAS · 2026.12.18 ~ 12.31 23:59 KST</p>' +
            '<h3>🎄 크리스마스 기념 이벤트</h3>' +
            '<p class="xm-sub">미션을 깨고 <b>뽑기권</b>·<b>은하옥</b>·<b>성운 크레딧</b>을 받아가세요! 기간이 끝나면 자동으로 종료됩니다.</p>' +
            '<div class="xm-hero-pills">' +
              '<span class="xm-pill time">' + icoSafe('hourglass') + ' 남은 시간 <b data-xmas-left>' + (isOn ? leftText(leftMs()) : '00:00:00') + '</b></span>' +
              '<span class="xm-pill">' + icoSafe('gift') + ' 보상 수령 <b>' + fmt(cc) + ' / ' + fmt(MISSIONS.length) + '</b></span>' +
              '<span class="xm-pill rw">총 보상 <b>' + totalRewardTxt + '</b></span>' +
            '</div>' +
          '</div>' +
        '</div>' +
        (!isOn
          ? '<div class="xm-ended">' + icoSafe('alarm') + ' <b>크리스마스 이벤트가 종료되었어요.</b> 다음 이벤트를 기대해 주세요!</div>'
          : '<div class="xm-actions-top">' +
              '<button class="solid-btn xm-claim-all" id="xmClaimAll" type="button"' + (rc ? '' : ' disabled') + '>' + icoSafe('gift') + ' 받을 수 있는 보상 모두 받기' + (rc ? ' · ' + rc + '개' : '') + '</button>' +
              '<span class="xm-note">' + icoSafe('bulb') + ' 완료한 미션은 <b>받기</b>를 눌러야 보상이 들어와요.</span>' +
            '</div>') +
        '<div class="xm-list">' + MISSIONS.map(missionRowHtml).join('') + '</div>' +
        '<p class="xm-foot">' + icoSafe('calendar') + ' 이벤트 기간 : <b>2026년 12월 18일 ~ 12월 31일 23:59:59 (KST)</b> · 종료 시각이 지나면 자동으로 닫히고 보상을 받을 수 없어요 · 수령 기록은 계정에 저장됩니다.</p>' +
        '<div class="xm-btns"><button class="ghost-btn" type="button" data-close="1">닫기</button></div>' +
      '</div>';

    Array.prototype.forEach.call(body.querySelectorAll('[data-xm-claim]'), function (btn) {
      btn.addEventListener('click', function () { claim(btn.getAttribute('data-xm-claim')); });
    });
    var all = body.querySelector('#xmClaimAll');
    if (all) all.addEventListener('click', function () { claimAllReady(); });
  }
  function open() {
    var u = me(); if (!u) return;
    var b = BR(); if (!b || !b.openModal) return;
    uiSfx('open');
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
      ready: readyCount(), claimedCount: claimedCount(), modalOpen: modalIsOpen()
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
    START: XMAS_START, END: XMAS_END, MISSIONS: MISSIONS,
    active: active, leftMs: leftMs, leftText: leftText, leftShort: leftShort,
    bump: bump, claim: claim, claimAllReady: claimAllReady,
    open: open, refresh: refresh, onUserReady: onUserReady, loadLedger: loadLedger, debug: debug,
    isClaimed: function (key) { var m = missionByKey(key); return m ? isClaimed(m) : false; },
    prog: function (key) { var m = missionByKey(key); return m ? progOf(m) : 0; },
    readyCount: readyCount
  };
})(window);
