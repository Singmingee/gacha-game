/* =============================================================================
 *  js/expedition.js  ·  🚀 v209 원정 파견 (방치형 수확)
 * -----------------------------------------------------------------------------
 *  · 4개 원정 구역 : 성운 광맥(성운 크레딧) / 기억의 서고(EXP 물약) /
 *                    유물 잔해 지대(유물 파편) / 별빛 균열(유물 강화핵 + 소량 은하옥)
 *  · 기간 2 · 4 · 8 · 12시간 (길수록 효율 미세 상승 · 경제는 타이트)
 *  · 구역마다 2~3장 파견 · 같은 카드를 두 원정에 동시 중복 파견 불가
 *  · 권장 역할/속성 카드 +25% (최대 +50%) · [추천 자동 배치]
 *  · state.expeditions 저장(ETag) · 완료 시 홈 배지 · [모두 수령] · [같은 조합 다시 보내기]
 *  · 카운트다운: document.hidden 이면 갱신 정지 · 값이 바뀔 때만 textContent 갱신
 * ========================================================================== */
(function (global) {
  'use strict';

  function BR() { return global.GachaBattleBridge || null; }
  function NC() { return global.NebulaNewContent || null; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmt(n) { try { return Number(n || 0).toLocaleString('ko-KR'); } catch (e) { return String(n || 0); } }
  function two(n) { return (n < 10 ? '0' : '') + n; }
  function cardById(id) {
    try { if (global.GachaEngine && GachaEngine.BY_ID) return GachaEngine.BY_ID[id] || null; } catch (e) {}
    var br = BR(); return br && br.card ? br.card(id) : null;
  }
  function roleOf(card) { try { return (global.GachaParty && GachaParty.of) ? GachaParty.of(card) : ((card && card.position) || 'dealer'); } catch (e) { return 'dealer'; } }
  function roleNameOf(card) { try { return (global.GachaParty && GachaParty.meta) ? GachaParty.meta(roleOf(card)).name : '딜러'; } catch (e) { return '딜러'; } }
  function elemOf(card) { try { var nc = NC(); return (nc && nc.elementOf) ? nc.elementOf(card) : null; } catch (e) { return null; } }
  function elemKeyOf(card) { var e = elemOf(card); return e ? e.key : ''; }

  var HOURS = [2, 4, 8, 12];
  var EFF = { 2: 0, 4: 0.07, 8: 0.14, 12: 0.21 };
  var ZONE_ORDER = ['mine', 'archive', 'ruins', 'rift'];
  var ZONES = {
    mine: {
      id: 'mine', name: '성운 광맥', ico: 'credit', color: '#ffd166', need: 2,
      desc: '별의 가루가 묻어 있는 광맥 — 파견 기간 동안 성운 크레딧을 캐냅니다.',
      recText: '딜러 · 강타', recRole: 'dealer', recElem: 'physical'
    },
    archive: {
      id: 'archive', name: '기억의 서고', ico: 'book', color: '#8fd4ff', need: 2,
      desc: '잊혀진 기록이 잠든 서고 — 카드 경험치 물약(기억의 책)을 찾아옵니다.',
      recText: '서포터 · 성광', recRole: 'support', recElem: 'imaginary'
    },
    ruins: {
      id: 'ruins', name: '유물 잔해 지대', ico: 'gem', color: '#cbb8ff', need: 3,
      desc: '부서진 유물이 흩어진 잔해 — 유물 파편을 모아 옵니다.',
      recText: '섭딜 · 균열', recRole: 'sub', recElem: 'quantum'
    },
    rift: {
      id: 'rift', name: '별빛 균열', ico: 'sparkle', color: '#ff8f6b', need: 3,
      desc: '별빛이 새어 나오는 균열 — 유물 강화핵과 소량의 은하옥을 얻습니다.',
      recText: '힐러 · 빙결', recRole: 'healer', recElem: 'ice'
    }
  };
  function E(state) {
    var st = state || (BR() ? BR().state : null);
    if (!st) return null;
    if (!st.expeditions || typeof st.expeditions !== 'object' || Array.isArray(st.expeditions)) st.expeditions = {};
    var e = st.expeditions;
    if (!e.zones || typeof e.zones !== 'object' || Array.isArray(e.zones)) e.zones = {};
    if (!e.last || typeof e.last !== 'object' || Array.isArray(e.last)) e.last = {};
    if (typeof e.seenAt !== 'number' || !isFinite(e.seenAt) || e.seenAt < 0) e.seenAt = 0;
    return e;
  }
  /** 시간 조작 방지 — 지금까지 본 가장 늦은 시각(보수적 Math.max 클램프) */
  function nowMs() {
    var e = E();
    var now = Date.now();
    if (e) { if (now < e.seenAt) now = e.seenAt; else e.seenAt = now; }
    return now;
  }
  function activeZoneOfCard(cardId, exceptZone) {
    var e = E(); if (!e) return null;
    var keys = Object.keys(e.zones);
    for (var i = 0; i < keys.length; i++) {
      var zid = keys[i]; if (zid === exceptZone) continue;
      var z = e.zones[zid]; if (!z || !Array.isArray(z.cards)) continue;
      if (z.cards.indexOf(cardId) >= 0) return zid;
    }
    return null;
  }
  function isComplete(z, now) { return !!(z && z.startedAt && (z.durationMs > 0) && (now == null ? nowMs() : now) >= (Number(z.startedAt) || 0) + (Number(z.durationMs) || 0)); }
  function leftMs(z, now) { if (!z) return 0; return Math.max(0, (Number(z.startedAt) || 0) + (Number(z.durationMs) || 0) - (now == null ? nowMs() : now)); }
  function hms(ms) {
    var t = Math.max(0, Math.floor(ms / 1000));
    var h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
    return two(h) + ':' + two(m) + ':' + two(s);
  }
  function durText(ms) { return (ms / 3600000) + '시간'; }
  function matchOf(card, zone) {
    if (!card || !zone) return false;
    var r = roleOf(card) === zone.recRole;
    var e = elemKeyOf(card) === zone.recElem;
    return r || e;
  }
  function bonusOf(zone, cardIds) {
    if (!zone) return 0;
    var n = 0;
    (cardIds || []).forEach(function (id) { var c = cardById(id); if (c && matchOf(c, zone)) n += 1; });
    return Math.min(50, n * 25);
  }
  function rewardFor(zoneId, durationMs, bonusPct) {
    var h = durationMs / 3600000;
    var mult = 1 + (EFF[h] || 0) + (bonusPct || 0) / 100;
    if (zoneId === 'mine') return { credits: Math.round(45 * h * mult / 5) * 5 };
    if (zoneId === 'archive') return { items: { lvup_s: Math.max(1, Math.round(1.1 * h * mult)) } };
    if (zoneId === 'ruins') return { shards: Math.max(1, Math.round(3 * h * mult)) };
    if (zoneId === 'rift') return { items: { relic_core: Math.max(1, Math.round(0.42 * h * mult)) }, gems: Math.max(1, Math.round(2.2 * h * mult)) };
    return {};
  }
  function rewardText(rw) {
    var out = [];
    if (rw.credits) out.push(ico('credit') + ' 성운 크레딧 +' + fmt(rw.credits));
    if (rw.gems) out.push('<i class="jade" aria-hidden="true"></i> 은하옥 +' + fmt(rw.gems));
    if (rw.shards) out.push(ico('gem') + ' 유물 파편 +' + fmt(rw.shards));
    if (rw.items) Object.keys(rw.items).forEach(function (k) {
      var n = rw.items[k];
      if (k === 'lvup_s') out.push(ico('potion') + ' 하급 레벨업 물약 +' + fmt(n));
      if (k === 'relic_core') out.push(ico('gem') + ' 유물 강화핵 +' + fmt(n));
    });
    return out.join(' · ');
  }
  function rewardPlain(rw) {
    var out = [];
    if (rw.credits) out.push('성운 크레딧 +' + fmt(rw.credits));
    if (rw.gems) out.push('은하옥 +' + fmt(rw.gems));
    if (rw.shards) out.push('유물 파편 +' + fmt(rw.shards));
    if (rw.items) Object.keys(rw.items).forEach(function (k) { out.push((k === 'lvup_s' ? '하급 레벨업 물약' : (k === 'relic_core' ? '유물 강화핵' : k)) + ' +' + fmt(rw.items[k])); });
    return out.join(' · ');
  }

  /* ── 파견 / 수령 ─────────────────────────────────────────────────────── */
  function dispatch(zoneId, cardIds, hours) {
    var br = BR(); var st = br ? br.state : null; var e = E(st); if (!e) return { ok: false, msg: '상태 없음' };
    var zone = ZONES[zoneId]; if (!zone) return { ok: false, msg: '알 수 없는 원정 구역이에요.' };
    if (e.zones[zoneId]) return { ok: false, msg: '이 구역은 이미 파견 중이에요.' };
    if (HOURS.indexOf(Number(hours)) < 0) return { ok: false, msg: '기간은 2 · 4 · 8 · 12시간 중에서 고르세요.' };
    var ids = (cardIds || []).filter(function (x, i, a) { return typeof x === 'string' && x && a.indexOf(x) === i; });
    if (ids.length !== zone.need) return { ok: false, msg: zone.name + '에는 카드 ' + zone.need + '장을 배치해야 해요.' };
    var owned = st.owned || {};
    for (var i = 0; i < ids.length; i++) {
      if (!owned[ids[i]] || owned[ids[i]] <= 0) return { ok: false, msg: '보유하지 않은 카드예요.' };
      var busy = activeZoneOfCard(ids[i], zoneId);
      if (busy) return { ok: false, msg: '「' + (cardById(ids[i]) || {}).name + '」 카드는 이미 ' + ZONES[busy].name + '에 파견 중이에요.' };
    }
    var now = nowMs();
    var bonus = bonusOf(zone, ids);
    e.zones[zoneId] = { cards: ids, startedAt: now, durationMs: Number(hours) * 3600000, bonusPct: bonus };
    try { br.saveState({ immediate: true }); } catch (err) {}
    return { ok: true, zone: e.zones[zoneId], bonusPct: bonus };
  }
  function claim(zoneId, silent) {
    var br = BR(); var st = br ? br.state : null; var e = E(st); if (!e) return { ok: false, msg: '상태 없음' };
    var z = e.zones[zoneId]; if (!z) return { ok: false, msg: '파견 중인 원정이 없어요.' };
    var now = nowMs();
    if (!isComplete(z, now)) return { ok: false, msg: '아직 수령할 수 없어요.' };
    var zone = ZONES[zoneId];
    var rw = rewardFor(zoneId, z.durationMs, z.bonusPct || 0);
    if (rw.credits) st.credits = Math.max(0, Math.floor((Number(st.credits) || 0) + rw.credits));
    if (rw.gems) st.gems = Math.max(0, (Number(st.gems) || 0) + rw.gems);
    if (rw.shards) { try { global.NebulaRelics.R(st).shards += rw.shards; } catch (err) { if (!st.relics) st.relics = {}; st.relics.shards = (st.relics.shards || 0) + rw.shards; } }
    if (rw.items) Object.keys(rw.items).forEach(function (k) { if (br.addItem) br.addItem(k, rw.items[k]); else { st.items = st.items || {}; st.items[k] = (st.items[k] || 0) + rw.items[k]; } });
    e.last[zoneId] = { cards: z.cards.slice(), durationMs: z.durationMs };
    delete e.zones[zoneId];
    try { br.saveState({ immediate: true }); } catch (err) {}
    try { if (br.logActivity) br.logActivity('expedition', '🚀 원정 파견 수령 — ' + zone.name + ' (' + durText(z.durationMs) + ') · ' + rewardPlain(rw), { zone: zoneId, hours: z.durationMs / 3600000, bonusPct: z.bonusPct || 0 }); } catch (err) {}
    if (!silent && br.toast) br.toast('🚀 ' + zone.name + ' 수령 완료 — ' + rewardPlain(rw), 'gold');
    if (br.renderStatus) try { br.renderStatus(); } catch (err) {}
    return { ok: true, reward: rw, text: rewardPlain(rw), zone: zoneId };
  }
  function claimableZones() {
    var e = E(); if (!e) return [];
    var now = nowMs();
    return ZONE_ORDER.filter(function (zid) { return e.zones[zid] && isComplete(e.zones[zid], now); });
  }
  function claimAll() {
    var br = BR();
    var list = claimableZones(); if (!list.length) { if (br && br.toast) br.toast('수령할 수 있는 원정이 없어요.', 'warn'); return { count: 0 }; }
    var texts = [];
    list.forEach(function (zid) { var r = claim(zid, true); if (r.ok) texts.push(ZONES[zid].name + ' — ' + r.text); });
    if (br && br.toast) br.toast('🚀 원정 ' + texts.length + '곳 일괄 수령! ' + texts.join(' / '), 'gold');
    return { count: texts.length, texts: texts };
  }
  function resend(zoneId) {
    var e = E(); if (!e) return { ok: false };
    var last = e.last[zoneId]; if (!last) return { ok: false, msg: '다시 보낼 조합이 없어요.' };
    return dispatch(zoneId, last.cards, Math.round((last.durationMs || 7200000) / 3600000));
  }
  function cancel(zoneId) {
    var br = BR(); var e = E(); if (!e || !e.zones[zoneId]) return false;
    delete e.zones[zoneId];
    try { br.saveState({ immediate: true }); } catch (err) {}
    return true;
  }
  /** 추천 자동 배치 — 다른 원정에 없는 카드 중 권장 역할/속성 → 등급 순 */
  function recommendCards(zoneId, excludeIds) {
    var br = BR(); var st = br ? br.state : null; if (!st) return [];
    var zone = ZONES[zoneId]; if (!zone) return [];
    var owned = st.owned || {}, ex = excludeIds || [];
    var list = [];
    try {
      var all = (global.GachaParty && GachaParty.ownedList) ? GachaParty.ownedList(br) : [];
      all.forEach(function (x) { if (x && x.card && x.id) list.push(x); });
    } catch (err) { list = []; }
    if (!list.length) Object.keys(owned).forEach(function (id) { if (owned[id] > 0) { var c = cardById(id); if (c) list.push({ id: id, card: c, position: roleOf(c) }); } });
    var pool = list.filter(function (x) {
      if (ex.indexOf(x.id) >= 0) return false;
      if (activeZoneOfCard(x.id, zoneId)) return false;
      return true;
    });
    function score(x) {
      var m = matchOf(x.card, zone) ? 1 : 0;
      var rk = 0; try { rk = (global.GachaBattleBridge && BR().rank) ? BR().rank(x.card.grade) : 0; } catch (e) { rk = 0; }
      var roleMatch = roleOf(x.card) === zone.recRole ? 1 : 0;
      var elemMatch = elemKeyOf(x.card) === zone.recElem ? 1 : 0;
      return m * 100000 + roleMatch * 2000 + elemMatch * 1500 + rk * 100 + (x.owned || 1);
    }
    pool.sort(function (a, b) { return score(b) - score(a); });
    return pool.slice(0, zone.need).map(function (x) { return x.id; });
  }
  function autoAssign(zoneId) {
    var need = ZONES[zoneId].need;
    var pick = recommendCards(zoneId, UI.sel[zoneId] || []);
    UI.sel[zoneId] = pick.slice(0, need);
    return pick;
  }

  /* ── UI ──────────────────────────────────────────────────────────────── */
  var BRIDGE = null, root = null, mounted = false;
  var UI = { sel: {}, hours: {}, picker: '', flash: '' };
  var tickTimer = null;
  var lastText = {};
  function q(sel) { return root ? root.querySelector(sel) : null; }
  function qa(sel) { return root ? Array.prototype.slice.call(root.querySelectorAll(sel)) : []; }

  function selectedFor(zoneId) {
    var zone = ZONES[zoneId];
    var arr = (UI.sel[zoneId] || []).filter(function (id) { return id; });
    return arr.slice(0, zone.need);
  }
  function hoursFor(zoneId) { return UI.hours[zoneId] || 4; }

  function render() {
    if (!root) return;
    var br = BR(); if (!br) return;
    var st = br.state, e = E(st);
    var now = nowMs();
    var cards = ZONE_ORDER.map(function (zid) { return zoneCardHtml(zid, now); }).join('');
    var claimN = claimableZones().length;
    root.innerHTML = '<div class="exp-wrap">' +
      '<div class="exp-head">' +
        '<div class="exp-head-tx"><b>' + ico('rocket') + ' 원정 파견</b><i>카드를 보내 <b>2 · 4 · 8 · 12시간</b> 뒤 보상을 받아요 — 길수록 효율이 조금 더 오릅니다.</i></div>' +
        '<div class="exp-head-acts">' +
          '<span class="exp-eco">' + ico('bulb') + ' 권장 역할/속성 카드 <b>+25%</b> (최대 <b>+50%</b>)</span>' +
          '<button class="solid-btn sm" type="button" id="expClaimAll"' + (claimN ? '' : ' disabled') + '>' + ico('gift') + ' 모두 수령' + (claimN ? ' (' + claimN + ')' : '') + '</button>' +
        '</div>' +
      '</div>' +
      '<div class="exp-zones">' + cards + '</div>' +
      '<p class="exp-note">' + ico('warn') + ' 같은 카드는 두 원정에 동시에 파견할 수 없어요 (전투 · 스토리에는 그대로 사용 가능). 파견 중인 카드는 다른 구역에서 <b>파견 중</b> 배지로 표시됩니다.</p>' +
    '</div>';
    bind();
  }

  function zoneCardHtml(zoneId, now) {
    var br = BR(); var st = br.state, e = E(st);
    var zone = ZONES[zoneId];
    var active = e.zones[zoneId] || null;
    var sel = active ? active.cards.slice() : selectedFor(zoneId);
    var hours = active ? Math.round((active.durationMs || 0) / 3600000) : hoursFor(zoneId);
    var banner = '';
    var slots = '';
    var need = zone.need;
    for (var i = 0; i < need; i++) {
      var id = sel[i] || '';
      var c = id ? cardById(id) : null;
      if (c) {
        var match = matchOf(c, zone);
        slots += '<span class="exp-slot is-filled' + (match ? ' is-match' : '') + '"' + (active ? '' : ' data-expslot="' + zoneId + ':' + i + '" role="button" tabindex="0"') + '>' +
          '<b>' + esc(c.name) + '</b><i>' + esc(roleNameOf(c)) + ' · ' + esc(elemOf(c) ? elemOf(c).name : '') + '</i>' +
          (match ? '<em>' + ico('sparkle') + ' 권장 +25%</em>' : '') +
          (active ? '' : '<span class="exp-slot-x" data-expslotclear="' + zoneId + ':' + i + '" role="button" aria-label="빼기">✕</span>') +
        '</span>';
      } else {
        slots += '<span class="exp-slot is-empty"' + (active ? '' : ' data-expslot="' + zoneId + ':' + i + '" role="button" tabindex="0"') + '><b>＋</b><i>' + (active ? '빈 슬롯' : '카드 선택') + '</i></span>';
      }
    }
    if (active) {
      var left = leftMs(active, now), done = isComplete(active, now);
      var total = active.durationMs || 1, prog = Math.min(100, Math.max(0, (1 - left / total) * 100));
      var rw = rewardFor(zoneId, active.durationMs, active.bonusPct || 0);
      banner = '<div class="exp-active' + (done ? ' is-done' : '') + '">' +
        '<div class="exp-prog"><i style="width:' + prog.toFixed(1) + '%"></i></div>' +
        '<div class="exp-status">' +
          (done ? '<b class="exp-ready">' + ico('gift') + ' 수령 가능!</b>' : '<b>' + ico('hourglass') + ' 파견 중 · 남은 시간 <span data-expleft="' + zoneId + '">' + hms(left) + '</span></b>') +
          '<em>총 <b>' + durText(active.durationMs) + '</b> · 보너스 <b>+' + (active.bonusPct || 0) + '%</b></em>' +
        '</div>' +
        '<p class="exp-rw">' + ico('gift') + ' ' + rewardText(rw) + '</p>' +
        '<div class="exp-acts">' +
          '<button class="solid-btn sm" type="button" data-expclaim="' + zoneId + '"' + (done ? '' : ' disabled') + '>' + ico('gift') + (done ? ' 수령' : ' 파견 완료 대기') + '</button>' +
          (done ? '<button class="ghost-btn sm" type="button" data-expresend="' + zoneId + '">' + ico('rerun') + ' 같은 조합 다시 보내기</button>' : '') +
          '<button class="ghost-btn sm" type="button" data-expcancel="' + zoneId + '">' + ico('ban') + ' 중도 취소</button>' +
        '</div>' +
      '</div>';
    } else {
      var bonus = bonusOf(zone, sel);
      var preview = rewardFor(zoneId, hours * 3600000, bonus);
      var hourBtns = HOURS.map(function (h) {
        return '<button class="exp-hbtn' + (hours === h ? ' is-on' : '') + '" type="button" data-exphours="' + zoneId + ':' + h + '">' + h + '시간<small>효율 +' + Math.round(EFF[h] * 100) + '%</small></button>';
      }).join('');
      var ready = sel.filter(Boolean).length === need;
      banner = '<div class="exp-setup">' +
        '<div class="exp-hours"><small>' + ico('hourglass') + ' 파견 기간</small>' + hourBtns + '</div>' +
        '<div class="exp-bonusrow"><span class="exp-bonus' + (bonus >= 50 ? ' max' : (bonus > 0 ? ' on' : '')) + '">' + ico('sparkle') + ' 권장 보너스 <b>+' + bonus + '%</b> <small>/ 최대 +50%</small></span>' +
          '<button class="ghost-btn sm" type="button" data-expauto="' + zoneId + '">' + ico('sparkle') + ' 추천 자동 배치</button></div>' +
        '<p class="exp-rw">' + ico('gift') + ' 예상 보상 <b>' + rewardText(preview) + '</b></p>' +
        '<div class="exp-acts"><button class="solid-btn sm" type="button" data-expsend="' + zoneId + '"' + (ready ? '' : ' disabled') + '>' + ico('rocket') + ' 파견 보내기 (' + sel.filter(Boolean).length + '/' + need + ')</button></div>' +
      '</div>';
    }
    var pickerHtml = '';
    if (UI.picker === zoneId && !active) pickerHtml = pickerHtmlFor(zoneId, sel);
    return '<section class="exp-zone' + (active ? ' is-active' : '') + '" style="--zc:' + zone.color + '" data-expzone="' + zoneId + '">' +
      '<div class="exp-z-head"><span class="exp-z-ico">' + ico(zone.ico) + '</span><div class="exp-z-tx"><h3>' + esc(zone.name) + '</h3><p>' + esc(zone.desc) + '</p></div>' +
        '<span class="exp-z-rec">' + ico('sparkle') + ' 권장 <b>' + esc(zone.recText) + '</b> · ' + need + '장</span></div>' +
      '<div class="exp-slots">' + slots + '</div>' +
      pickerHtml + banner +
    '</section>';
  }
  function pickerHtmlFor(zoneId, sel) {
    var br = BR(); var st = br.state;
    var zone = ZONES[zoneId];
    var all = [];
    try { all = (global.GachaParty && GachaParty.ownedList) ? GachaParty.ownedList(br) : []; } catch (e) { all = []; }
    if (!all.length) return '<p class="empty-note">보유한 카드가 없어요.</p>';
    var html = all.map(function (x) {
      var busy = activeZoneOfCard(x.id, zoneId);
      var picked = sel.indexOf(x.id) >= 0;
      var match = matchOf(x.card, zone);
      var el = elemOf(x.card);
      var rk = 0; try { rk = BR().rank(x.card.grade); } catch (e) { rk = 0; }
      return '<button class="exp-cpick' + (picked ? ' is-picked' : '') + (busy ? ' is-busy' : '') + (match ? ' is-match' : '') + '" type="button" data-expcard="' + zoneId + ':' + esc(x.id) + '" data-rk="' + rk + '">' +
        '<b>' + esc(x.card.name) + '</b>' +
        '<i>' + esc(roleNameOf(x.card)) + (el ? ' · ' + esc(el.name) : '') + '</i>' +
        (match ? '<em>' + ico('sparkle') + ' 권장</em>' : '') +
        (busy ? '<span class="exp-busy-badge">' + ico('rocket') + ' ' + esc(ZONES[busy].name) + ' 파견 중</span>' : '') +
        (picked ? '<span class="exp-picked-badge">' + ico('check') + ' 선택됨</span>' : '') +
      '</button>';
    }).join('');
    return '<div class="exp-picker"><div class="exp-pick-head"><b>' + (zoneId === UI.picker ? '배치할 카드 선택' : '') + '</b><button class="ghost-btn sm" type="button" id="expPickClose">닫기</button></div><div class="exp-cpicks">' + html + '</div></div>';
  }

  function bind() {
    var br = BR(); if (!root || !br) return;
    var e = E(br.state);
    qa('[data-exphours]').forEach(function (b) {
      b.addEventListener('click', function () {
        var p = b.getAttribute('data-exphours').split(':');
        UI.hours[p[0]] = Number(p[1]) || 4; if (window.Sound) window.Sound.ui('tap'); render();
      });
    });
    qa('[data-expslot]').forEach(function (b) {
      b.addEventListener('click', function (ev) {
        if (ev.target.closest && ev.target.closest('[data-expslotclear]')) return;
        UI.picker = b.getAttribute('data-expslot').split(':')[0]; render();
      });
    });
    qa('[data-expslotclear]').forEach(function (b) {
      b.addEventListener('click', function (ev) {
        ev.stopPropagation();
        var p = b.getAttribute('data-expslotclear').split(':');
        var zid = p[0], idx = Number(p[1]);
        var arr = (UI.sel[zid] || []).slice(); arr.splice(idx, 1); UI.sel[zid] = arr.filter(Boolean); render();
      });
    });
    qa('[data-expcard]').forEach(function (b) {
      b.addEventListener('click', function () {
        var p = b.getAttribute('data-expcard').split(':');
        var zid = p[0], cid = p[1];
        var zone = ZONES[zid];
        var busy = activeZoneOfCard(cid, zid);
        if (busy) { if (br.toast) br.toast('「' + (cardById(cid) || {}).name + '」 카드는 이미 ' + ZONES[busy].name + '에 파견 중이에요. 한 카드를 두 원정에 동시 파견할 수 없어요.', 'warn'); return; }
        var arr = selectedFor(zid);
        var at = arr.indexOf(cid);
        if (at >= 0) arr.splice(at, 1);
        else { if (arr.length >= zone.need) { if (br.toast) br.toast(zone.name + '은(는) 최대 ' + zone.need + '장까지 배치할 수 있어요. 먼저 한 장을 빼 주세요.', 'warn'); return; } arr.push(cid); }
        UI.sel[zid] = arr; if (window.Sound) window.Sound.ui('tap'); render();
      });
    });
    qa('[data-expauto]').forEach(function (b) {
      b.addEventListener('click', function () {
        var zid = b.getAttribute('data-expauto');
        autoAssign(zid);
        if (br.toast) br.toast(ZONES[zid].name + ' 추천 자동 배치 완료! (권장 카드 우선)', 'gold');
        render();
      });
    });
    qa('[data-expsend]').forEach(function (b) {
      b.addEventListener('click', function () {
        var zid = b.getAttribute('data-expsend');
        var res = dispatch(zid, selectedFor(zid), hoursFor(zid));
        if (!res.ok) { if (br.toast) br.toast(res.msg, 'warn'); return; }
        UI.sel[zid] = []; UI.picker = '';
        if (br.toast) br.toast('🚀 ' + ZONES[zid].name + ' 파견 완료! ' + durText(res.zone.durationMs) + ' 후 수령할 수 있어요. (보너스 +' + res.bonusPct + '%)', 'gold');
        try { if (window.Sound && window.Sound.ui) window.Sound.ui('gold'); } catch (err) {}
        render(); refreshHome();
      });
    });
    qa('[data-expclaim]').forEach(function (b) {
      b.addEventListener('click', function () {
        var zid = b.getAttribute('data-expclaim');
        var res = claim(zid, false);
        if (!res.ok) { if (br.toast) br.toast(res.msg, 'warn'); return; }
        try { if (window.Sound && window.Sound.ui) window.Sound.ui('gold'); } catch (err) {}
        render(); refreshHome();
      });
    });
    qa('[data-expresend]').forEach(function (b) {
      b.addEventListener('click', function () {
        var zid = b.getAttribute('data-expresend');
        var res = resend(zid);
        if (!res.ok) { if (br.toast) br.toast(res.msg || '다시 보낼 수 없어요.', 'warn'); return; }
        if (br.toast) br.toast('🚀 같은 조합으로 ' + ZONES[zid].name + '에 다시 파견했어요!', 'gold');
        render(); refreshHome();
      });
    });
    qa('[data-expcancel]').forEach(function (b) {
      b.addEventListener('click', function () {
        var zid = b.getAttribute('data-expcancel');
        if (!cancel(zid)) return;
        if (br.toast) br.toast(ZONES[zid].name + ' 파견을 취소했어요 (보상 없음).', 'warn');
        render(); refreshHome();
      });
    });
    var ca = q('#expClaimAll'); if (ca) ca.addEventListener('click', function () { claimAll(); render(); refreshHome(); });
    var pc = q('#expPickClose'); if (pc) pc.addEventListener('click', function () { UI.picker = ''; render(); });
  }

  /* ── 카운트다운 (표시 중일 때만 · 숨긴 탭 정지 · 값 변경 시에만 DOM 쓰기) ── */
  function tick() {
    if (document.hidden || !mounted || !root) return;
    var e = E(); if (!e) return;
    var now = nowMs();
    var any = false, becameDone = false;
    qa('[data-expleft]').forEach(function (el) {
      var zid = el.getAttribute('data-expleft');
      var z = e.zones[zid]; if (!z) return;
      any = true;
      var left = leftMs(z, now);
      var txt = hms(left);
      if (lastText[zid] !== txt) { lastText[zid] = txt; el.textContent = txt; }
      if (left <= 0) becameDone = true;
    });
    if (becameDone) render();
    if (!any) stopTick();
  }
  function startTick() { stopTick(); tickTimer = setInterval(tick, 1000); }
  function stopTick() { if (tickTimer) { clearInterval(tickTimer); tickTimer = null; } }

  /* ── 홈 배지 ─────────────────────────────────────────────────────────── */
  function refreshHome() {
    if (typeof document === 'undefined') return;
    var n = claimableZones().length;
    var dot = document.getElementById('expDot');
    if (dot) { dot.hidden = !n; dot.textContent = n ? ('수령 ' + n) : ''; }
    var chip = document.querySelector('[data-v209-go="expedition"]');
    if (chip) {
      var e = E();
      var busyN = e ? Object.keys(e.zones).length : 0;
      chip.classList.toggle('has-ready', n > 0);
      var lb = chip.querySelector('.exp-chip-state');
      if (lb) lb.textContent = n ? ('수령 ' + n) : (busyN ? ('파견 ' + busyN) : '');
    }
    /* 홈이 보이는 동안 완료를 감지해 배지 갱신 (숨긴 탭 정지) */
    if (!homeTimer && n === 0) {
      homeTimer = setInterval(function () {
        if (document.hidden) return;
        var nn = claimableZones().length;
        if (nn > 0) { stopHomeTimer(); refreshHome(); }
      }, 5000);
    }
    if (n > 0) stopHomeTimer();
  }
  var homeTimer = null;
  function stopHomeTimer() { if (homeTimer) { clearInterval(homeTimer); homeTimer = null; } }

  /* ── 모달 ────────────────────────────────────────────────────────────── */
  function open() {
    var br = BR(); if (!br) return;
    UI.picker = ''; lastText = {};
    br.openModal('expedition', ico('rocket') + ' 원정 파견', function (body) {
      var panel = document.createElement('div');
      panel.className = 'v209-panel'; panel.id = 'v209Panel';
      body.appendChild(panel);
      mount(panel, br);
    }, { full: true });
  }
  function mount(panel, bridge) {
    BRIDGE = bridge || BR(); root = panel; mounted = true;
    render(); startTick();
  }
  function teardown() { stopTick(); mounted = false; root = null; }

  /* ── 검증 API ────────────────────────────────────────────────────────── */
  function debugApi() {
    return {
      ZONES: ZONES, ZONE_ORDER: ZONE_ORDER, HOURS: HOURS,
      rewardFor: rewardFor, bonusOf: bonusOf, dispatch: dispatch, claim: claim, claimAll: claimAll, resend: resend, cancel: cancel,
      recommendCards: recommendCards, autoAssign: autoAssign, activeZoneOfCard: activeZoneOfCard,
      zones: function () { return JSON.parse(JSON.stringify(E().zones)); }, last: function () { return JSON.parse(JSON.stringify(E().last)); },
      claimable: claimableZones, leftMs: function (zid) { var z = E().zones[zid]; return z ? leftMs(z) : 0; },
      completed: function (zid, ms) { var z = E().zones[zid]; if (!z) return false; z.startedAt = nowMs() - (z.durationMs + (ms || 1000)); return true; },
      tickNow: tick, render: render, isActive: function () { return mounted; },
      setSel: function (zid, ids) { UI.sel[zid] = (ids || []).slice(); }, setHours: function (zid, h) { UI.hours[zid] = h; }, setPicker: function (zid) { UI.picker = zid || ''; }
    };
  }

  global.NebulaExpedition = {
    ZONES: ZONES, ZONE_ORDER: ZONE_ORDER, HOURS: HOURS,
    E: E, dispatch: dispatch, claim: claim, claimAll: claimAll, resend: resend, cancel: cancel,
    rewardFor: rewardFor, bonusOf: bonusOf, recommendCards: recommendCards, activeZoneOfCard: activeZoneOfCard,
    claimableZones: claimableZones, refreshHome: refreshHome,
    open: open, mount: mount, teardown: teardown, isActive: function () { return mounted; },
    debug: debugApi()
  };
})(window);
