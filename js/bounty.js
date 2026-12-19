/* =============================================================================
 *  js/bounty.js  ·  🎯 매일 랜덤 「현상금 미션 3종」 (v203)
 * -----------------------------------------------------------------------------
 *  · 매일 KST 자정(YYYY-MM-DD)마다 유저별로 랜덤 3종이 배정됩니다
 *    — 유저 id + 날짜 해시로 고르므로 같은 날 같은 유저는 항상 같은 3종 ·
 *      유저마다 다르게 배정됩니다 (친구와 다른 현상금을 받는 재미).
 *  · 기존 배틀패스 / 크리스마스 미션과 원장 분리 — state.bounty + RTDB
 *    /gacha/users/{uid}/bounty 노드에 함께 저장해 새로고침 · 재접속 ·
 *    다른 기기에서도 진행도가 유지되고 중복 수령이 막힙니다.
 *  · 미션 풀은 실제 게임 액션과 연동 (bump):
 *      battle(카드 배틀·모험 승리) · weak(약점 격파) · pull(뽑기) ·
 *      cwRound(화폐전쟁 라운드 통과) · cwPlay(화폐전쟁 플레이) ·
 *      highlow(하이로우 도전) · highlowWin(하이로우 승리) ·
 *      spend(성운 크레딧·은하옥 사용)
 *  · 보상: 은하옥 + 성운 크레딧 (3개 올클리어 보너스 포함) — 적정 수준
 *  · 홈 카드 [🎯 오늘의 현상금 (0/3)] → 전용 모달 (진행도 바 · 받기 · 올클 보너스)
 * ========================================================================== */
(function (global) {
  'use strict';

  var KST = 9 * 3600 * 1000;
  var STORE_MAX = 3;

  function BR() { return global.GachaBattleBridge || null; }
  function FB() { return global.GachaFB || null; }
  function me() { var b = BR(); return (b && b.me) ? b.me() : null; }
  function st() { var b = BR(); return b ? b.state : null; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmt(n) { try { return Number(n || 0).toLocaleString('ko-KR'); } catch (e) { return String(n || 0); } }
  function two(n) { return (n < 10 ? '0' : '') + n; }
  function icoSafe(name) { try { if (typeof global.ico === 'function') return global.ico(name); } catch (e) {} return ''; }
  function toast(m, k) { var b = BR(); if (b && b.toast) { try { b.toast(m, k); } catch (e) {} } }
  function uiSfx(k) { try { if (global.Sound && global.Sound.ui) global.Sound.ui(k); } catch (e) {} }

  function kstDayKey(ts) {
    var d = new Date((ts == null ? Date.now() : ts) + KST);
    return d.getUTCFullYear() + '-' + two(d.getUTCMonth() + 1) + '-' + two(d.getUTCDate());
  }
  function leftMs(ts) {
    var now = (ts == null ? Date.now() : ts);
    return Math.max(0, 86400000 - ((now + KST) % 86400000));
  }
  function leftText(ms) {
    var t = Math.max(0, Math.floor(ms / 1000));
    var h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
    return two(h) + ':' + two(m) + ':' + two(s);
  }

  /* ── 해시 · 시드 난수 ─────────────────────────────────────────────────── */
  function hashStr(s) {
    var h = 2166136261, str = String(s || '');
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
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

  /* ── 현상금 미션 풀 (실제 게임 액션과 연동) ─────────────────────────────── */
  var POOL = [
    { id: 'battle',   ico: 'sword',    name: '카드 배틀 · 모험 승리', sub: '카드 배틀 · 스토리 · 던전 · 레이드 승리', goals: [2, 3],   gems: [40, 60], credits: [400, 550] },
    { id: 'weak',     ico: 'bolt',     name: '약점 격파',           sub: '적의 약점 속성으로 강인성을 0으로',     goals: [3, 5],   gems: [40, 60], credits: [350, 500] },
    { id: 'pull',     ico: 'warp',     name: '도약(뽑기)',          sub: '어느 배너든 뽑기',                      goals: [5, 10],  gems: [30, 50], credits: [350, 500] },
    { id: 'cwRound',  ico: 'coin',     name: '화폐전쟁 라운드 통과', sub: '성운 화폐전쟁에서 노드(라운드) 통과',   goals: [4, 6],   gems: [40, 60], credits: [400, 550] },
    { id: 'cwPlay',   ico: 'gamepad',  name: '화폐전쟁 한 판',       sub: '성운 화폐전쟁 플레이 (결산까지)',       goals: [1, 2],   gems: [30, 50], credits: [300, 450] },
    { id: 'highlow',  ico: 'dice',     name: '하이로우 도전',        sub: '성운 하이로우 라운드 시작',              goals: [2, 3],   gems: [30, 50], credits: [300, 450] },
    { id: 'highlowWin', ico: 'trophy', name: '하이로우 승리',        sub: '성운 하이로우 한 판 정산 승리',          goals: [1, 2],   gems: [50, 70], credits: [400, 550] },
    { id: 'spend',    ico: 'credit',   name: '크레딧 · 은하옥 사용', sub: '성운 크레딧 또는 은하옥 소비',           goals: [200, 300], gems: [30, 50], credits: [300, 450] }
  ];
  var BONUS = { gems: 100, credits: 1000 };
  function poolById(id) { for (var i = 0; i < POOL.length; i++) if (POOL[i].id === id) return POOL[i]; return null; }

  /* ── 오늘의 3종 배정 (유저 id + KST 날짜 해시 → 결정적) ─────────────────── */
  function rollDefs(uid, day) {
    var rng = mulberry32(hashStr('bounty|' + String(uid || 'guest') + '|' + day));
    var idxs = POOL.map(function (_, i) { return i; });
    for (var i = idxs.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1));
      var t = idxs[i]; idxs[i] = idxs[j]; idxs[j] = t;
    }
    var picked = idxs.slice(0, STORE_MAX).sort(function (a, b) { return a - b; });
    return picked.map(function (pi) {
      var m = POOL[pi];
      var gi = Math.floor(rng() * m.goals.length);
      if (gi >= m.goals.length) gi = 0;
      return { id: m.id, goal: m.goals[gi], gi: gi, gems: m.gems[gi], credits: m.credits[gi] };
    });
  }

  /* ── state.bounty ─────────────────────────────────────────────────────── */
  function bn() {
    var s = st();
    if (!s) return { day: '', ids: [], goals: {}, prog: {}, claimed: {}, bonusClaimed: false };
    if (!s.bounty || typeof s.bounty !== 'object' || Array.isArray(s.bounty)) s.bounty = {};
    var b = s.bounty;
    if (!Array.isArray(b.ids)) b.ids = [];
    if (!b.goals || typeof b.goals !== 'object' || Array.isArray(b.goals)) b.goals = {};
    if (!b.prog || typeof b.prog !== 'object' || Array.isArray(b.prog)) b.prog = {};
    if (!b.claimed || typeof b.claimed !== 'object' || Array.isArray(b.claimed)) b.claimed = {};
    if (typeof b.day !== 'string') b.day = '';
    b.bonusClaimed = b.bonusClaimed === true;
    return b;
  }
  function saveNow() {
    var b = BR();
    if (b && b.saveState) { try { b.saveState({ immediate: true }); } catch (e) {} }
  }
  function ledgerPath(uid, sub) { return '/users/' + encodeURIComponent(uid) + '/bounty' + (sub ? '/' + sub : ''); }
  function ledgerPut(map) {
    var u = me(), f = FB();
    if (!u || !f) return Promise.resolve();
    try { return f.put(ledgerPath(u.id), map).catch(function () {}); } catch (e) { return Promise.resolve(); }
  }
  function ledgerPatch(sub, map) {
    var u = me(), f = FB();
    if (!u || !f) return Promise.resolve();
    try { return f.patch(ledgerPath(u.id, sub), map).catch(function () {}); } catch (e) { return Promise.resolve(); }
  }

  /** KST 날짜가 바뀌었으면 오늘의 현상금 3종을 새로 배정 */
  function ensureToday(force) {
    var u = me(); if (!u) return false;
    var b = bn();
    var today = kstDayKey();
    if (!force && b.day === today && b.ids.length === STORE_MAX) return false;
    var defs = rollDefs(u.id, today);
    b.day = today;
    b.ids = defs.map(function (d) { return d.id; });
    b.goals = {}; b.rewards = {}; b.prog = {}; b.claimed = {}; b.bonusClaimed = false;
    defs.forEach(function (d) {
      b.goals[d.id] = d.goal;
      b.rewards[d.id] = { gems: d.gems, credits: d.credits };
    });
    saveNow();
    ledgerPut({ day: today, ids: b.ids, goals: b.goals, rewards: b.rewards, prog: {}, claimed: {}, bonusClaimed: false, at: Date.now() });
    return true;
  }

  var ledgerLoading = null;
  /** 서버 원장(/users/{uid}/bounty) → state.bounty 병합 (같은 날짜만 · 최댓값 · 합집합) */
  function mergeServer(src) {
    if (!src || typeof src !== 'object' || Array.isArray(src)) return false;
    var b = bn(), today = kstDayKey(), changed = false;
    if (src.day !== today) return false;
    if (b.day !== today) {
      /* 다른 기기에서 오늘 날짜로 이미 배정한 경우 — 그 배정을 그대로 수용 */
      if (Array.isArray(src.ids) && src.ids.length === STORE_MAX && src.ids.every(function (id) { return poolById(id); })) {
        b.day = today; b.ids = src.ids.slice();
        b.goals = {}; b.rewards = {}; b.prog = {}; b.claimed = {}; b.bonusClaimed = false;
        b.ids.forEach(function (id) {
          var m = poolById(id);
          var g = Math.max(1, Math.floor(Number(src.goals && src.goals[id]) || m.goals[0]));
          b.goals[id] = g;
          var def = rollDefs(me() ? me().id : '', today).filter(function (d) { return d.id === id; })[0];
          b.rewards[id] = (src.rewards && src.rewards[id]) ? { gems: Number(src.rewards[id].gems) || (def ? def.gems : 30), credits: Number(src.rewards[id].credits) || (def ? def.credits : 300) } : { gems: def ? def.gems : 30, credits: def ? def.credits : 300 };
        });
        changed = true;
      } else return false;
    }
    if (src.prog && typeof src.prog === 'object') {
      Object.keys(src.prog).forEach(function (k) {
        if (b.ids.indexOf(k) < 0) return;
        var v = Math.max(0, Math.floor(Number(src.prog[k]) || 0));
        if (v > (Number(b.prog[k]) || 0)) { b.prog[k] = Math.min(b.goals[k] || v, v); changed = true; }
      });
    }
    if (src.claimed && typeof src.claimed === 'object') {
      Object.keys(src.claimed).forEach(function (k) {
        if (src.claimed[k] && b.ids.indexOf(k) >= 0 && b.claimed[k] !== true) { b.claimed[k] = true; changed = true; }
      });
    }
    if (src.bonusClaimed === true && !b.bonusClaimed) { b.bonusClaimed = true; changed = true; }
    return changed;
  }
  function loadLedger(force) {
    var u = me(); var f = FB();
    if (!u || !f) return Promise.resolve(false);
    if (ledgerLoading && !force) return ledgerLoading;
    ledgerLoading = f.get(ledgerPath(u.id)).then(function (data) {
      ledgerLoading = null;
      var changed = mergeServer(data);
      if (data && data.day !== kstDayKey()) { ledgerPut(snap()); }      // 지난 날짜 원장 → 오늘 것으로 정리
      if (changed) { saveNow(); refresh(); if (modalIsOpen()) refreshModal(); }
      return changed;
    }, function () { ledgerLoading = null; return false; });
    return ledgerLoading;
  }
  function snap() {
    var b = bn();
    return { day: b.day, ids: b.ids.slice(), goals: JSON.parse(JSON.stringify(b.goals || {})), rewards: JSON.parse(JSON.stringify(b.rewards || {})), prog: JSON.parse(JSON.stringify(b.prog || {})), claimed: JSON.parse(JSON.stringify(b.claimed || {})), bonusClaimed: !!b.bonusClaimed };
  }

  /* ── 진행도 · 수령 상태 ───────────────────────────────────────────────── */
  function defOf(id) {
    var b = bn(), m = poolById(id);
    if (!m || b.ids.indexOf(id) < 0) return null;
    var rw = (b.rewards && b.rewards[id]) || { gems: m.gems[0], credits: m.credits[0] };
    return { id: id, ico: m.ico, name: m.name, sub: m.sub, goal: Math.max(1, Math.floor(Number(b.goals[id]) || m.goals[0])), gems: Math.max(1, Math.floor(Number(rw.gems) || m.gems[0])), credits: Math.max(1, Math.floor(Number(rw.credits) || m.credits[0])) };
  }
  function defs() { return bn().ids.map(defOf).filter(Boolean); }
  function progOf(id) { var b = bn(), d = defOf(id); if (!d) return 0; return Math.min(d.goal, Math.max(0, Math.floor(Number(b.prog[id]) || 0))); }
  function isClaimed(id) { return bn().claimed[id] === true; }
  function isReady(id) { var d = defOf(id); return !!d && !isClaimed(id) && progOf(id) >= d.goal; }
  function completeCount() {
    var n = 0;
    defs().forEach(function (d) { if (isClaimed(d.id) || progOf(d.id) >= d.goal) n += 1; });
    return n;
  }
  function claimedCount() {
    var n = 0;
    bn().ids.forEach(function (id) { if (isClaimed(id)) n += 1; });
    return n;
  }
  function readyCount() {
    var n = 0;
    bn().ids.forEach(function (id) { if (isReady(id)) n += 1; });
    return n;
  }
  function bonusReady() { return !bn().bonusClaimed && claimedCount() >= STORE_MAX; }

  /* ── 진행 적립 (앱 곳곳의 실제 플레이 훅에서 호출) ─────────────────────── */
  function bump(id, n) {
    var u = me(); if (!u) return;
    if (ensureToday(false)) { refresh(); if (modalIsOpen()) refreshModal(); }
    var d = defOf(id); if (!d) return;
    var b = bn();
    if (b.claimed[id] === true) return;                      // 이미 받은 미션은 더 쌓지 않음
    var add = Math.max(1, Math.floor(Number(n) || 1));
    var cur = Math.max(0, Math.floor(Number(b.prog[id]) || 0));
    var next = Math.min(d.goal, cur + add);
    if (next === cur) return;
    b.prog[id] = next;
    var patch = {}; patch[id] = next;
    ledgerPatch('prog', patch);
    saveNow();
    refresh();
    if (modalIsOpen()) refreshModal();
    if (next >= d.goal) { try { if (global.Sound && global.Sound.ui) global.Sound.ui('gold'); } catch (e) {} }
  }

  /* ── 보상 지급 ────────────────────────────────────────────────────────── */
  function grantRewards(gems, credits) {
    var s = st(); if (!s) return [];
    gems = Math.max(0, Math.floor(Number(gems) || 0));
    credits = Math.max(0, Math.floor(Number(credits) || 0));
    var labels = [];
    if (gems) { s.gems = Math.max(0, (Number(s.gems) || 0) + gems); labels.push('<i class="jade" aria-hidden="true"></i> 은하옥 +' + fmt(gems)); }
    if (credits) { s.credits = Math.max(0, (Number(s.credits) || 0) + credits); labels.push(icoSafe('credit') + ' 성운 크레딧 +' + fmt(credits)); }
    return labels;
  }
  function rewardLabel(d) {
    return '<span class="bn-rw gems"><i class="jade" aria-hidden="true"></i> +' + fmt(d.gems) + '</span>' +
      '<span class="bn-rw credits">' + icoSafe('credit') + ' +' + fmt(d.credits) + '</span>';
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
  function modalIsOpen() {
    var root = document.getElementById('modalRoot');
    if (!root || root.hidden) return false;
    var t = document.getElementById('modalTitle');
    return !!(t && String(t.textContent || '').indexOf('현상금') >= 0);
  }

  function claim(id) {
    var u = me(); if (!u) return false;
    if (ensureToday(false)) { refresh(); }
    var d = defOf(id); if (!d) return false;
    var b = bn();
    if (b.claimed[id] === true) { toast('이미 받은 현상금이에요.', 'warn'); return false; }
    if (progOf(id) < d.goal) { toast('아직 현상금을 완료하지 않았어요. (' + progOf(id) + ' / ' + d.goal + ')', 'warn'); return false; }
    b.claimed[id] = true;
    var labels = grantRewards(d.gems, d.credits);
    var patch = {}; patch[id] = true;
    ledgerPatch('claimed', patch);
    saveNow();
    var br = BR();
    if (br && br.renderStatus) { try { br.renderStatus(); } catch (e) {} }
    if (br && br.logActivity) { try { br.logActivity('bounty', '🎯 오늘의 현상금 수령 — ' + d.name + ' (' + d.goal + ') · 은하옥 +' + d.gems + ' · 성운 크레딧 +' + d.credits, { bounty: d.id, gems: d.gems, credits: d.credits }); } catch (e) {} }
    uiSfx('gold');
    toast('🎯 현상금 완료! ' + labels.join(' · '), 'gold');
    refreshHome();
    if (modalIsOpen()) refreshModal();
    return true;
  }
  function claimBonus() {
    var u = me(); if (!u) return false;
    var b = bn();
    if (b.bonusClaimed) { toast('이미 받은 올클리어 보너스예요.', 'warn'); return false; }
    if (claimedCount() < STORE_MAX) { toast('현상금 3개를 모두 받으면 올클리어 보너스를 받을 수 있어요.', 'warn'); return false; }
    b.bonusClaimed = true;
    var labels = grantRewards(BONUS.gems, BONUS.credits);
    ledgerPatch('', { bonusClaimed: true, day: b.day });
    saveNow();
    var br = BR();
    if (br && br.renderStatus) { try { br.renderStatus(); } catch (e) {} }
    if (br && br.logActivity) { try { br.logActivity('bounty', '🎯 오늘의 현상금 올클리어 보너스 — 은하옥 +' + BONUS.gems + ' · 성운 크레딧 +' + BONUS.credits, { bonus: true, gems: BONUS.gems, credits: BONUS.credits }); } catch (e) {} }
    uiSfx('gold');
    toast('🏆 오늘의 현상금 올클리어! ' + labels.join(' · '), 'gold');
    refreshHome();
    if (modalIsOpen()) refreshModal();
    return true;
  }
  function claimAllReady() {
    var n = 0;
    defs().forEach(function (d) { if (isReady(d.id) && claim(d.id)) n += 1; });
    if (bonusReady() && claimBonus()) n += 1;
    if (!n) toast('지금 받을 수 있는 현상금 보상이 없어요.', 'warn');
    return n;
  }

  /* ── 홈 카드 ──────────────────────────────────────────────────────────── */
  function setTextAll(sel, text) {
    Array.prototype.forEach.call(document.querySelectorAll(sel), function (el) { if (el.textContent !== text) el.textContent = text; });
  }
  var tickTimer = null;
  function refresh() {
    var card = document.getElementById('homeBounty');
    if (!card) return;
    var u = me();
    if (!u) { card.hidden = true; return; }
    card.hidden = false;
    /* 🌙 KST 자정을 넘겨 열려 있던 경우 — 새 3종 재배정 + 모달이 열려 있으면 다시 그리기 */
    if (ensureToday(false) && modalIsOpen()) { try { refreshModal(); } catch (e) {} }
    var cc = completeCount(), cl = claimedCount(), rc = remainingReady(), br = bonusReady();
    var total = defs().length || STORE_MAX;
    setTextAll('[data-bn-count]', '(' + cc + '/' + total + ')');
    setTextAll('[data-bn-claimed]', fmt(cl) + ' / ' + fmt(total));
    var dot = document.getElementById('bountyDot');
    if (dot) {
      if (br) { dot.hidden = false; dot.textContent = '올클 보너스'; dot.className = 'nav-dot reward bounty-dot is-ready'; }
      else if (rc > 0) { dot.hidden = false; dot.textContent = '받을 보상 ' + rc + '개'; dot.className = 'nav-dot reward bounty-dot is-ready'; }
      else if (cc >= total) { dot.hidden = false; dot.textContent = '완료'; dot.className = 'nav-dot reward bounty-dot is-done'; }
      else { dot.hidden = true; }
    }
    card.classList.toggle('is-ready', rc > 0 || br);
    var sub = document.getElementById('hBountySub');
    if (sub) {
      var names = defs().map(function (d) { return d.name; });
      sub.innerHTML = (cc >= total
        ? (cl >= total ? (bn().bonusClaimed ? '오늘 현상금 <b>올클리어 완료!</b> · 내일 자정에 새로운 3종' : '<b>3개 완료</b> · 올클리어 보너스를 받아가세요!') : '3개 완료 · 보상을 받아가세요!')
        : (names.length ? names.join(' · ') : '매일 KST 자정 랜덤 3종 · 은하옥 · 성운 크레딧'));
    }
    setTextAll('[data-bn-left]', leftText(leftMs()));
  }
  function remainingReady() { return Math.max(0, readyCount()); }
  function startTick() {
    if (tickTimer) return;
    tickTimer = setInterval(function () {
      if (document.hidden) return;
      refresh();
    }, 1000);
  }

  /* ── 전용 모달 ────────────────────────────────────────────────────────── */
  function rowHtml(d) {
    var claimed = isClaimed(d.id), ready = isReady(d.id), p = progOf(d.id);
    var pct = Math.round(p / d.goal * 100);
    return '<div class="bn-ms' + (claimed ? ' is-claimed' : (ready ? ' is-ready' : '')) + '" data-bn-row="' + esc(d.id) + '">' +
      '<span class="bn-ms-ic" aria-hidden="true">' + icoSafe(d.ico) + '</span>' +
      '<span class="bn-ms-tx">' +
        '<span class="bn-ms-title"><b>' + esc(d.name) + '</b>' + (claimed ? '<em class="bn-tag got">' + icoSafe('check') + ' 수령 완료</em>' : (ready ? '<em class="bn-tag ready">받을 수 있어요!</em>' : '')) + '</span>' +
        '<span class="bn-ms-sub">' + esc(d.sub) + ' · <b>' + fmt(p) + ' / ' + fmt(d.goal) + '</b></span>' +
        '<span class="bn-ms-bar"><i style="width:' + pct + '%"></i></span>' +
        '<span class="bn-ms-meta"><span class="bn-rws">' + rewardLabel(d) + '</span></span>' +
      '</span>' +
      (claimed
        ? '<span class="bn-act got">' + icoSafe('check') + '</span>'
        : (ready
          ? '<button class="bn-claim" type="button" data-bn-claim="' + esc(d.id) + '">보상 받기</button>'
          : '<span class="bn-act lock">' + icoSafe('lock') + '</span>')) +
    '</div>';
  }
  function renderModal(body) {
    if (!body) return;
    if (!me()) { body.innerHTML = '<p class="empty-note">로그인이 필요해요.</p>'; return; }
    ensureToday(false);
    var b = bn();
    var list = defs();
    var cc = completeCount(), cl = claimedCount(), rc = remainingReady(), br = bonusReady();
    var tg = 0, tc = 0;
    list.forEach(function (d) { tg += d.gems; tc += d.credits; });
    body.innerHTML =
      '<div class="bn-box">' +
        '<div class="bn-hero">' +
          '<span class="bn-hero-art" aria-hidden="true">🎯</span>' +
          '<div class="bn-hero-tx">' +
            '<p class="bn-kick">DAILY BOUNTY · ' + esc(b.day || kstDayKey()) + ' (KST)</p>' +
            '<h3>🎯 오늘의 현상금 <em data-bn-count>(' + cc + '/' + (list.length || STORE_MAX) + ')</em></h3>' +
            '<p class="bn-sub">매일 KST 자정마다 나에게만 랜덤으로 배정되는 <b>현상금 미션 3종</b>! 3개를 모두 받으면 <b>올클리어 보너스</b>까지 받을 수 있어요.</p>' +
            '<div class="bn-hero-pills">' +
              '<span class="bn-pill time">' + icoSafe('hourglass') + ' 초기화까지 <b data-bn-left>' + leftText(leftMs()) + '</b></span>' +
              '<span class="bn-pill">' + icoSafe('gift') + ' 보상 수령 <b data-bn-claimed>' + fmt(cl) + ' / ' + fmt(list.length || STORE_MAX) + '</b></span>' +
              '<span class="bn-pill rw">은하옥 <b>' + fmt(tg) + '</b> · 크레딧 <b>' + fmt(tc) + '</b> + 올클 보너스</span>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="bn-actions-top">' +
          '<button class="solid-btn bn-claim-all" id="bnClaimAll" type="button"' + ((rc || br) ? '' : ' disabled') + '>' + icoSafe('gift') + ' 받을 수 있는 보상 모두 받기' + ((rc + (br ? 1 : 0)) ? ' · ' + (rc + (br ? 1 : 0)) + '개' : '') + '</button>' +
          '<span class="bn-note">' + icoSafe('bulb') + ' 미션을 완료하면 <b>보상 받기</b>를 눌러야 보상이 들어와요.</span>' +
        '</div>' +
        '<div class="bn-list">' + list.map(rowHtml).join('') + '</div>' +
        '<div class="bn-bonus' + (b.bonusClaimed ? ' is-claimed' : (br ? ' is-ready' : '')) + '" data-bn-bonus="1">' +
          '<span class="bn-bonus-ic" aria-hidden="true">' + icoSafe('trophy') + '</span>' +
          '<span class="bn-bonus-tx"><b>🏆 3개 올클리어 보너스</b><small>현상금 3개 보상을 모두 받으면 <i class="jade" aria-hidden="true"></i> 은하옥 +' + fmt(BONUS.gems) + ' · ' + icoSafe('credit') + ' 성운 크레딧 +' + fmt(BONUS.credits) + '</small></span>' +
          (b.bonusClaimed
            ? '<span class="bn-act got">' + icoSafe('check') + '</span>'
            : (br ? '<button class="bn-claim bonus" type="button" id="bnClaimBonus">보너스 받기</button>' : '<span class="bn-act lock">' + icoSafe('lock') + '</span>')) +
        '</div>' +
        '<p class="bn-foot">' + icoSafe('calendar') + ' 현상금은 매일 <b>KST 00:00</b>에 유저별로 랜덤 3종이 새로 배정됩니다 · 진행도와 수령 기록은 계정에 저장되어 새로고침 · 재접속 후에도 유지됩니다 · 기존 배틀패스 · 이벤트 미션과 별도 기록입니다.</p>' +
        '<div class="bn-btns"><button class="ghost-btn" type="button" data-close="1">닫기</button></div>' +
      '</div>';
    Array.prototype.forEach.call(body.querySelectorAll('[data-bn-claim]'), function (btn) {
      btn.addEventListener('click', function () { claim(btn.getAttribute('data-bn-claim')); });
    });
    var all = body.querySelector('#bnClaimAll');
    if (all) all.addEventListener('click', function () { claimAllReady(); });
    var bonusBtn = body.querySelector('#bnClaimBonus');
    if (bonusBtn) bonusBtn.addEventListener('click', function () { claimBonus(); });
  }
  function open() {
    var u = me(); if (!u) return;
    var b = BR(); if (!b || !b.openModal) return;
    uiSfx('open');
    ensureToday(false);
    loadLedger(false);
    b.openModal('bounty', '🎯 오늘의 현상금', renderModal);
    startTick();
  }

  /* ── 로그인 직후 ──────────────────────────────────────────────────────── */
  function onUserReady() {
    var u = me(); if (!u) return;
    ensureToday(false);
    loadLedger(true);
    refresh();
    startTick();
  }

  function debug() {
    var b = bn();
    return {
      day: b.day, ids: b.ids.slice(), goals: JSON.parse(JSON.stringify(b.goals || {})), rewards: JSON.parse(JSON.stringify(b.rewards || {})),
      prog: JSON.parse(JSON.stringify(b.prog || {})), claimed: JSON.parse(JSON.stringify(b.claimed || {})), bonusClaimed: !!b.bonusClaimed,
      complete: completeCount(), claimedCount: claimedCount(), ready: remainingReady(), bonusReady: bonusReady(), leftMs: leftMs(), modalOpen: modalIsOpen(),
      defs: defs()
    };
  }

  function init() {
    var card = document.getElementById('homeBounty');
    if (card) {
      card.addEventListener('click', function (ev) {
        if (ev.target && ev.target.closest && ev.target.closest('#btnHomeBounty')) { /* 버튼이 카드 전체 덮음 */ }
        if (!me()) return;
        open();
      });
    }
    startTick();
    refresh();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  global.NebulaBounty = {
    POOL: POOL, BONUS: BONUS,
    ensureToday: ensureToday, bump: bump, claim: claim, claimBonus: claimBonus, claimAllReady: claimAllReady,
    open: open, refresh: refresh, onUserReady: onUserReady, loadLedger: loadLedger, debug: debug,
    kstDayKey: kstDayKey, leftMs: leftMs, rollDefs: rollDefs
  };
})(window);
