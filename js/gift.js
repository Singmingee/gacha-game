/* =============================================================================
 *  js/gift.js  ·  🎁 친구 선물 / 중복 카드 거래소 (v206)
 * -----------------------------------------------------------------------------
 *  · 친구와 하루 1회 선물 주고받기 — 보내기는 하루 1회 · 받기는 하루 3회 (KST 자정 리셋)
 *  · 보내기 종류
 *      1) 성운 크레딧 — 100 / 200 / 500 중 선택 (보유 크레딧 부족 시 차단)
 *      2) 중복 카드 1장 — 2장 이상 보유한 카드만 (전송 후에도 1장 이상 남는 카드)
 *         · 이벤트 한정 / 스페셜 / 비공개(hidden) / 산타 카리나 등은 잠금 · 마지막 1장 잠금
 *  · 저장: RTDB /gacha/gifts/{targetUid}/{giftId}
 *      { kind:'credits'|'card', amount|cardId, from, fromNick, to, t, day, claimed }
 *      ⚡ 같은 경로를 쓰는 번개 +5 선물은 kind 가 'lightning'(또는 없음) — 여기서는 credits/card 만 다룹니다.
 *  · 보내기 클릭 즉시 차감 + sentCount 증가 + saveState(immediate) 로 새로고침 리세마라 차단
 *  · 수령: 서버 상태를 다시 읽어 claimed 확인 → claimed=true 기록 → 크레딧/카드 지급
 *  · 의존: window.GachaBattleBridge (js/app.js) · window.GachaFB (js/fb.js) · window.GachaEngine
 * ========================================================================== */
(function (global) {
  'use strict';

  var CREDIT_AMOUNTS = [100, 200, 500];
  var SEND_DAILY_MAX = 1;
  var RECV_DAILY_MAX = 3;
  var KINDS = { credits: true, card: true };

  function BR() { return global.GachaBattleBridge || null; }
  function FB() { return global.GachaFB || null; }
  function EW() { return global.GachaEngine || null; }
  function st() { var b = BR(); return b ? b.state : null; }
  function me() { var b = BR(); return (b && b.me) ? b.me() : null; }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmt(n) { try { return Number(n || 0).toLocaleString('ko-KR'); } catch (e) { return String(n || 0); } }
  function two(n) { return (n < 10 ? '0' : '') + n; }
  function I(n) { try { if (typeof global.ico === 'function') return global.ico(n); } catch (e) {} return ''; }
  function toast(m, k) { var b = BR(); if (b && b.toast) { try { b.toast(m, k); } catch (e) {} } }
  function uiSfx(k) { try { if (global.Sound && global.Sound.ui) global.Sound.ui(k); } catch (e) {} }
  function enc(s) { return encodeURIComponent(String(s)); }

  /** KST 날짜 키 (YYYY-MM-DD) */
  function kstDayKey(ts) {
    var d = new Date((ts == null ? Date.now() : ts) + 9 * 3600 * 1000);
    return d.getUTCFullYear() + '-' + two(d.getUTCMonth() + 1) + '-' + two(d.getUTCDate());
  }
  function tsText(t) {
    var d = new Date(Number(t) || Date.now());
    return d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()) + ' ' + two(d.getHours()) + ':' + two(d.getMinutes());
  }
  function myNick() {
    var s = st(), m = me();
    if (s && s.profile && s.profile.nick && String(s.profile.nick).trim()) return String(s.profile.nick).trim();
    return (m && (m.nick || m.id)) || '플레이어';
  }
  function cardGl(g) { try { return global.gradeLabel ? global.gradeLabel(g) : g; } catch (e) { return g; } }
  function cardOf(id) { var e = EW(); return (e && e.BY_ID && e.BY_ID[id]) || null; }
  function cardCap() {
    try { if (global.GAME_CONFIG && global.GAME_CONFIG.cardCap) return global.GAME_CONFIG.cardCap; } catch (e) {}
    try { var e = EW(); if (e && e.CONFIG && e.CONFIG.cardCap) return e.CONFIG.cardCap; } catch (e) {}
    return 600;
  }
  function ownedTotal() {
    var s = st(), o = (s && s.owned) || {}, t = 0;
    Object.keys(o).forEach(function (k) { t += Math.max(0, Math.floor(Number(o[k]) || 0)); });
    return t;
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  state.gift — 보내기/받기 일일 카운터
   * ==================================================================== */
  function giftState() {
    var s = st();
    if (!s) return { sentDay: '', sentCount: 0, recvDay: '', recvCount: 0, sentTotal: 0, recvTotal: 0 };
    if (!s.gift || typeof s.gift !== 'object' || Array.isArray(s.gift)) {
      s.gift = { sentDay: '', sentCount: 0, recvDay: '', recvCount: 0, sentTotal: 0, recvTotal: 0 };
    }
    var g = s.gift;
    if (typeof g.sentDay !== 'string') g.sentDay = '';
    if (typeof g.recvDay !== 'string') g.recvDay = '';
    g.sentCount = Math.max(0, Math.floor(Number(g.sentCount) || 0));
    g.recvCount = Math.max(0, Math.floor(Number(g.recvCount) || 0));
    g.sentTotal = Math.max(0, Math.floor(Number(g.sentTotal) || 0));
    g.recvTotal = Math.max(0, Math.floor(Number(g.recvTotal) || 0));
    return g;
  }
  function sentToday() { var g = giftState(), d = kstDayKey(); return g.sentDay === d ? g.sentCount : 0; }
  function recvToday() { var g = giftState(), d = kstDayKey(); return g.recvDay === d ? g.recvCount : 0; }
  function sendLeft() { return Math.max(0, SEND_DAILY_MAX - sentToday()); }
  function recvLeft() { return Math.max(0, RECV_DAILY_MAX - recvToday()); }

  /* ══════════════════════════════════════════════════════════════════════
   *  보낼 수 있는 카드 판별
   * ==================================================================== */
  /** 카드를 선물할 수 없는 이유 (없으면 '') */
  function giftBlockReason(card) {
    if (!card) return '알 수 없는 카드';
    if (card.deleted) return '삭제된 카드';
    if (card.hidden) return '비공개 카드';
    if (card.isSpecial || card.special || /^★/.test(String(card.grade || ''))) return '스페셜 카드';
    if (card.eventOnly || card.exclusive || card.limitedOnly || card.noGift || card.bannerRole === 'special') return '이벤트 한정 카드';
    try { if (EW() && EW().isSantaKarinaCard && EW().isSantaKarinaCard(card)) return '이벤트 한정 카드'; } catch (e) {}
    if (/산타\s*카리나|santa[_\s-]?karina/i.test(String(card.name || '') + ' ' + String(card.id || '') + ' ' + String(card.title || ''))) return '이벤트 한정 카드';
    return '';
  }
  /** 중복(2장 이상) 보유 & 전송 가능한 카드 목록 — 등급 높은 순 */
  function giftableCards() {
    var s = st(); if (!s) return [];
    var o = s.owned || {}, out = [];
    var order = null;
    try { order = EW() && EW().ORDER; } catch (e) {}
    Object.keys(o).forEach(function (id) {
      var n = Math.floor(Number(o[id]) || 0);
      if (n < 2) return;
      var card = cardOf(id);
      if (!card) return;
      if (giftBlockReason(card)) return;
      out.push({ card: card, owned: n });
    });
    function rank(g) {
      if (order && order.indexOf) { var i = order.indexOf(g); if (i >= 0) return i; }
      return -1;
    }
    out.sort(function (a, b) {
      var d = rank(b.card.grade) - rank(a.card.grade);
      if (d) return d;
      return String(a.card.name || '').localeCompare(String(b.card.name || ''));
    });
    return out;
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  선물함 상태 (받은 선물 목록)
   * ==================================================================== */
  var inbox = { list: [], claimed: [], loaded: false, loading: null, at: 0 };
  var claimBusy = {};
  var sendBusy = false;

  function notifyChange() {
    try {
      var b = BR();
      if (b && b.refreshGiftBadge) b.refreshGiftBadge();
    } catch (e) {}
    try { if (typeof inbox.onChange === 'function') inbox.onChange(); } catch (e) {}
  }
  function unreadCount() { return inbox.list.length; }

  function normRecord(key, r) {
    if (!r || typeof r !== 'object') return null;
    if (!KINDS[r.kind]) return null;
    var rec = {
      key: key, kind: r.kind, from: r.from || '', fromNick: r.fromNick || r.from || '',
      to: r.to || '', t: Number(r.t) || 0, day: r.day || '', claimed: !!r.claimed,
      claimedAt: Number(r.claimedAt) || 0
    };
    if (r.kind === 'credits') rec.amount = Math.max(1, Math.floor(Number(r.amount) || 0));
    else rec.cardId = String(r.cardId || '');
    return rec;
  }

  function loadInbox(force) {
    var fb = FB(), m = me();
    if (!fb || !m) return Promise.resolve([]);
    if (inbox.loading && !force) return inbox.loading;
    if (inbox.loaded && !force && Date.now() - inbox.at < 25000) return Promise.resolve(inbox.list);
    if (!force && inbox.nextAt && Date.now() < inbox.nextAt) return Promise.resolve(inbox.list || []);
    inbox.loading = fb.get('/gifts/' + enc(m.id)).then(function (map) {
      inbox.fail = 0; inbox.nextAt = 0;
      var list = [], claimed = [];
      if (map && typeof map === 'object') {
        Object.keys(map).forEach(function (k) {
          var rec = normRecord(k, map[k]);
          if (!rec) return;                         // 번개 +5 선물 등 다른 종류는 제외
          if (rec.to && rec.to !== m.id) return;
          if (rec.claimed) claimed.push(rec); else list.push(rec);
        });
      }
      list.sort(function (a, b) { return (b.t || 0) - (a.t || 0); });
      claimed.sort(function (a, b) { return (b.claimedAt || b.t || 0) - (a.claimedAt || a.t || 0); });
      inbox.list = list; inbox.claimed = claimed;
      inbox.loaded = true; inbox.at = Date.now(); inbox.loading = null;
      notifyChange();
      return list;
    }, function () {
      inbox.loading = null;
      inbox.fail = Math.min(4, (inbox.fail || 0) + 1);
      inbox.nextAt = Date.now() + Math.round(Math.min(120000, 40000 * Math.pow(2, inbox.fail - 1)) * (0.8 + Math.random() * 0.4));
      return inbox.list || [];
    });
    return inbox.loading;
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  보내기
   * ==================================================================== */
  function newGiftId() {
    return 'g' + Date.now().toString(36) + Math.floor(Math.random() * 90000 + 10000).toString(36);
  }
  function rollbackSend(kind, amountOrCardId) {
    var s = st(), g = giftState();
    if (kind === 'credits') s.credits = Math.max(0, (Number(s.credits) || 0) + Math.floor(Number(amountOrCardId) || 0));
    else if (kind === 'card') s.owned[amountOrCardId] = (Math.floor(Number(s.owned[amountOrCardId]) || 0) + 1);
    g.sentCount = Math.max(0, g.sentCount - 1);
    g.sentTotal = Math.max(0, g.sentTotal - 1);
    try { BR().saveState({ immediate: true }); } catch (e) {}
  }
  function failSend(kind, amountOrCardId, msg) {
    rollbackSend(kind, amountOrCardId);
    toast(msg || '선물을 보내지 못했어요. 잠시 후 다시 시도해 주세요.', 'warn');
    return false;
  }

  function sendCredits(fid, amount) {
    var s = st(), m = me(), fb = FB();
    amount = Math.floor(Number(amount) || 0);
    if (!s || !m || !fb) return Promise.resolve(false);
    if (!fid) { toast('선물할 친구를 골라 주세요.', 'warn'); return Promise.resolve(false); }
    if (String(fid) === String(m.id)) { toast('본인에게는 선물을 보낼 수 없어요.', 'warn'); return Promise.resolve(false); }
    if (CREDIT_AMOUNTS.indexOf(amount) < 0) { toast('성운 크레딧은 100 · 200 · 500 중에서 고를 수 있어요.', 'warn'); return Promise.resolve(false); }
    if (sendBusy) return Promise.resolve(false);
    if (sendLeft() <= 0) { toast('선물 보내기는 하루 1회까지예요. 내일 다시 보내 주세요! (KST 자정 리셋)', 'warn'); return Promise.resolve(false); }
    if ((Number(s.credits) || 0) < amount) { toast('성운 크레딧이 부족해요 — 보유 ' + fmt(s.credits || 0) + ' · 필요 ' + fmt(amount), 'warn'); return Promise.resolve(false); }
    sendBusy = true;
    var g = giftState(), day = kstDayKey();
    /* 즉시 차감 + 카운터 증가 + 저장 → 새로고침 리세마라 차단 */
    s.credits = Math.max(0, (Number(s.credits) || 0) - amount);
    if (g.sentDay !== day) { g.sentDay = day; g.sentCount = 0; }
    g.sentCount += 1; g.sentTotal += 1;
    try { BR().saveState({ immediate: true }); BR().renderStatus(); } catch (e) {}
    var id = newGiftId();
    var rec = { kind: 'credits', amount: amount, from: m.id, fromNick: myNick(), to: fid, t: Date.now(), day: day, claimed: false };
    return fb.put('/gifts/' + enc(fid) + '/' + enc(id), rec).then(function () {
      sendBusy = false;
      uiSfx('gold');
      try { if (BR().logActivity) BR().logActivity('social', '🎁 @' + fid + ' 님에게 성운 크레딧 +' + fmt(amount) + ' 선물', { target: '@' + fid, amount: amount }); } catch (e) {}
      toast('🎁 @' + fid + ' 님에게 성운 크레딧 +' + fmt(amount) + '을 보냈어요!', 'gold');
      return true;
    }, function () {
      sendBusy = false;
      return failSend('credits', amount, '선물을 보내지 못했어요. 잠시 후 다시 시도해 주세요.');
    });
  }

  function sendCard(fid, cardId) {
    var s = st(), m = me(), fb = FB();
    if (!s || !m || !fb) return Promise.resolve(false);
    if (!fid) { toast('선물할 친구를 골라 주세요.', 'warn'); return Promise.resolve(false); }
    if (String(fid) === String(m.id)) { toast('본인에게는 선물을 보낼 수 없어요.', 'warn'); return Promise.resolve(false); }
    if (sendBusy) return Promise.resolve(false);
    if (sendLeft() <= 0) { toast('선물 보내기는 하루 1회까지예요. 내일 다시 보내 주세요! (KST 자정 리셋)', 'warn'); return Promise.resolve(false); }
    var card = cardOf(cardId);
    if (!card) { toast('선택한 카드를 찾을 수 없어요.', 'warn'); return Promise.resolve(false); }
    var owned = Math.floor(Number((s.owned || {})[cardId]) || 0);
    if (owned < 2) { toast('같은 카드를 2장 이상 보유해야 1장을 선물할 수 있어요. (마지막 1장은 보낼 수 없어요)', 'warn'); return Promise.resolve(false); }
    var block = giftBlockReason(card);
    if (block) { toast(block + '은(는) 선물할 수 없어요.', 'warn'); return Promise.resolve(false); }
    sendBusy = true;
    var g = giftState(), day = kstDayKey();
    /* 즉시 카드 1장 차감 + 카운터 증가 + 저장 */
    if (owned - 1 <= 0) delete s.owned[cardId]; else s.owned[cardId] = owned - 1;
    if (g.sentDay !== day) { g.sentDay = day; g.sentCount = 0; }
    g.sentCount += 1; g.sentTotal += 1;
    try { BR().saveState({ immediate: true }); BR().renderStatus(); } catch (e) {}
    var id = newGiftId();
    var rec = { kind: 'card', cardId: cardId, from: m.id, fromNick: myNick(), to: fid, t: Date.now(), day: day, claimed: false };
    return fb.put('/gifts/' + enc(fid) + '/' + enc(id), rec).then(function () {
      sendBusy = false;
      uiSfx('gold');
      try { if (BR().logActivity) BR().logActivity('social', '🎁 @' + fid + ' 님에게 [' + card.name + '] 카드 1장 선물', { target: '@' + fid, cardId: cardId }); } catch (e) {}
      toast('🎁 @' + fid + ' 님에게 [' + card.name + '] 카드 1장을 보냈어요!', 'gold');
      return true;
    }, function () {
      sendBusy = false;
      return failSend('card', cardId, '선물을 보내지 못했어요. 잠시 후 다시 시도해 주세요.');
    });
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  받기 (수령)
   * ==================================================================== */
  function claim(giftId) {
    var fb = FB(), m = me(), s = st();
    if (!fb || !m || !s || !giftId) return Promise.resolve(false);
    if (claimBusy[giftId]) return Promise.resolve(false);
    claimBusy[giftId] = true;
    var path = '/gifts/' + enc(m.id) + '/' + enc(giftId);
    /* ① 서버 상태를 다시 읽어 최신 레코드 확인 */
    return fb.get(path).then(function (raw) {
      var rec = normRecord(giftId, raw);
      if (!rec || (rec.to && rec.to !== m.id)) { claimBusy[giftId] = false; return { state: 'missing', rec: null }; }
      if (rec.claimed) return { state: 'already', rec: rec };
      if (recvLeft() <= 0) return { state: 'limit', rec: rec };
      if (rec.kind === 'card') {
        var c = cardOf(rec.cardId);
        if (!c) return { state: 'noc', rec: rec };
        if (ownedTotal() >= cardCap()) return { state: 'cap', rec: rec };
      }
      /* ② claimed=true 기록 후 서버 확인 */
      return fb.patch(path, { claimed: true, claimedAt: Date.now() }).then(function () {
        return fb.get(path).then(function (chk) {
          if (!chk || chk.claimed !== true) return { state: 'race', rec: rec };
          return { state: 'ok', rec: rec };
        });
      });
    }).then(function (res) {
      claimBusy[giftId] = false;
      if (!res) return false;
      if (res.state === 'missing' || res.state === 'noc') { toast('선물을 찾을 수 없어요.', 'warn'); loadInbox(true); return false; }
      if (res.state === 'already' || res.state === 'race') { toast('이미 받은 선물이에요.', 'warn'); loadInbox(true); return false; }
      if (res.state === 'limit') { toast('오늘 받을 수 있는 선물 3개를 모두 받았어요. 내일 다시 받아 주세요! (KST 자정 리셋)', 'warn'); return false; }
      if (res.state === 'cap') { toast('보유 카드 한도(' + fmt(cardCap()) + '장)가 가득 차서 카드 선물을 받을 수 없어요.', 'warn'); return false; }
      var rec = res.rec, g = giftState(), day = kstDayKey();
      if (g.recvDay !== day) { g.recvDay = day; g.recvCount = 0; }
      g.recvCount += 1; g.recvTotal += 1;
      var msg = '';
      if (rec.kind === 'credits') {
        s.credits = Math.max(0, (Number(s.credits) || 0) + rec.amount);
        msg = '🎁 @' + rec.from + ' 님의 선물을 받았어요! 성운 크레딧 +' + fmt(rec.amount);
        try { if (BR().logActivity) BR().logActivity('social', '🎁 @' + rec.from + ' 님의 성운 크레딧 +' + fmt(rec.amount) + ' 선물 수령', { from: '@' + rec.from, amount: rec.amount }); } catch (e) {}
      } else {
        var c = cardOf(rec.cardId);
        s.owned[rec.cardId] = Math.floor(Number((s.owned || {})[rec.cardId]) || 0) + 1;
        msg = '🎁 @' + rec.from + ' 님의 선물 — [' + (c ? c.name : rec.cardId) + '] 카드 1장을 받았어요!' + (c ? ' (' + cardGl(c.grade) + ')' : '');
        try { if (BR().logActivity) BR().logActivity('social', '🎁 @' + rec.from + ' 님의 [' + (c ? c.name : rec.cardId) + '] 카드 선물 수령', { from: '@' + rec.from, cardId: rec.cardId }); } catch (e) {}
      }
      try { BR().saveState({ immediate: true }); BR().renderStatus(); } catch (e) {}
      uiSfx('gold');
      toast(msg, 'gold');
      /* 로컬 목록 갱신 */
      inbox.list = (inbox.list || []).filter(function (x) { return x.key !== giftId; });
      inbox.loaded = false;
      notifyChange();
      loadInbox(true);
      return true;
    }, function () {
      claimBusy[giftId] = false;
      toast('선물을 받지 못했어요. 잠시 후 다시 시도해 주세요.', 'warn');
      return false;
    });
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  UI — 친구 모달 [🎁 선물하기] · [🎁 선물함] 탭 안에서 렌더
   * ==================================================================== */
  var sel = { friend: '', type: 'credits', amount: 100, cardId: '' };
  var panelOpts = null;

  function thumbHtml(card, cls) {
    var art = card && card.img ? card.img : '';
    var g = card ? String(card.grade || 'E') : 'E';
    var inner = art
      ? '<img src="' + esc(art) + '" alt="" loading="lazy" decoding="async" onerror="this.style.display=\'none\'" />'
      : '<span class="gf-th-ini">' + esc(String((card && card.name) || '?').slice(0, 1)) + '</span>';
    return '<span class="gf-th ' + (cls || '') + ' g-' + esc(g).replace(/[^A-Za-z0-9+]/g, '') + '">' + inner +
      '<i class="gf-th-grade">' + esc(cardGl(g)) + '</i></span>';
  }
  function counterHtml() {
    var s = sentToday(), r = recvToday();
    return '<div class="gift-counters">' +
      '<span class="gift-count send' + (s >= SEND_DAILY_MAX ? ' off' : '') + '">' + I('gift') + ' 오늘 보내기 <b>' + s + ' / ' + SEND_DAILY_MAX + '</b></span>' +
      '<span class="gift-count recv' + (r >= RECV_DAILY_MAX ? ' off' : '') + '">' + I('gift') + ' 오늘 받기 <b>' + r + ' / ' + RECV_DAILY_MAX + '</b></span>' +
    '</div>';
  }

  function friendsHtml(friends) {
    if (!friends || !friends.length) return '<p class="empty-note">아직 친구가 없어요. 먼저 친구를 추가하면 선물을 보낼 수 있어요!</p>';
    return '<div class="gift-friends" role="listbox" aria-label="선물할 친구">' + friends.map(function (f) {
      return '<button type="button" class="gift-fbtn' + (sel.friend === f.id ? ' is-on' : '') + '" data-gf="' + esc(f.id) + '">' +
        '<span class="gf-fav">' + esc(String(f.nick || f.id).slice(0, 1)) + '</span>' +
        '<span class="gf-fnick"><b>' + esc(f.nick || f.id) + '</b><i>@' + esc(f.id) + '</i></span>' +
      '</button>';
    }).join('') + '</div>';
  }
  function creditsBodyHtml() {
    var s = st() || {};
    var bal = Math.max(0, Math.floor(Number(s.credits) || 0));
    return '<div class="gift-amounts" role="group" aria-label="보낼 성운 크레딧">' + CREDIT_AMOUNTS.map(function (a) {
      return '<button type="button" class="gift-amt' + (sel.amount === a ? ' is-on' : '') + '" data-gamt="' + a + '">' + I('credit') + ' <b>' + fmt(a) + '</b></button>';
    }).join('') + '</div>' +
    '<p class="gift-bal">내 성운 크레딧 <b>' + I('credit') + ' ' + fmt(bal) + '</b>' + (bal < sel.amount ? ' · <em class="warn">보유 크레딧이 부족해요</em>' : '') + '</p>';
  }
  function cardsBodyHtml() {
    var list = giftableCards();
    if (!list.length) {
      return '<p class="empty-note gift-nocard">보낼 수 있는 중복 카드가 없어요 — 같은 카드를 <b>2장 이상</b> 보유하면 1장을 선물할 수 있어요.</p>';
    }
    return '<div class="gift-cardgrid" role="listbox" aria-label="선물할 중복 카드">' + list.map(function (x) {
      var c = x.card;
      return '<button type="button" class="gift-cardcell' + (sel.cardId === c.id ? ' is-on' : '') + '" data-gcard="' + esc(c.id) + '">' +
        thumbHtml(c, 'big') +
        '<span class="gcc-name">' + esc(c.name || c.id) + '</span>' +
        '<span class="gcc-own">보유 <b>' + x.owned + '장</b> → 보내면 <b>' + (x.owned - 1) + '장</b> 남음</span>' +
      '</button>';
    }).join('') + '</div>' +
    '<p class="gift-note">' + I('bulb') + ' 이벤트 한정 · 스페셜 · 비공개 카드와 마지막 1장(보유 1장)은 선물할 수 없어요.</p>';
  }

  function sendPanelHtml(friends) {
    var noFriends = !friends || !friends.length;
    if (noFriends) sel.friend = '';
    else if (!sel.friend || !friends.some(function (f) { return f.id === sel.friend; })) sel.friend = friends[0].id;
    var left = sendLeft();
    var disabled = noFriends || left <= 0;
    return '<div class="gift-wrap" data-gpanel="send">' +
      '<div class="gift-hd">' +
        '<div class="gift-hd-tx"><b>🎁 친구 선물 거래소</b><i>중복 카드 1장 또는 성운 크레딧을 친구에게 선물해요 · 보내기 하루 1회 · 받기 하루 3회 (KST 자정 리셋)</i></div>' +
        counterHtml() +
      '</div>' +
      (left <= 0 ? '<p class="gift-limitmsg">' + I('clock') + ' 오늘의 선물 보내기 <b>1 / 1</b>을 모두 사용했어요 — 내일 다시 보낼 수 있어요!</p>' : '') +
      '<h4 class="gift-sect">' + I('user') + ' 받는 친구</h4>' + friendsHtml(friends) +
      '<h4 class="gift-sect">' + I('gift') + ' 보낼 선물</h4>' +
      '<div class="gift-types" role="tablist">' +
        '<button type="button" class="gift-type' + (sel.type === 'credits' ? ' is-on' : '') + '" data-gtype="credits">' + I('credit') + ' 성운 크레딧</button>' +
        '<button type="button" class="gift-type' + (sel.type === 'card' ? ' is-on' : '') + '" data-gtype="card">' + I('card') + ' 중복 카드 1장</button>' +
      '</div>' +
      '<div class="gift-body">' + (sel.type === 'credits' ? creditsBodyHtml() : cardsBodyHtml()) + '</div>' +
      '<div class="gift-acts">' +
        '<button type="button" class="solid-btn gift-send-btn" data-gsend="1"' + (disabled ? ' disabled' : '') + '>' +
          I('gift') + (left <= 0 ? ' 오늘 보내기 완료' : (sel.type === 'credits' ? ' 성운 크레딧 선물 보내기' : ' 선택한 카드 선물 보내기')) +
        '</button>' +
      '</div>' +
    '</div>';
  }
  function inboxPanelHtml() {
    var list = inbox.list || [];
    var html = '<div class="gift-wrap" data-gpanel="inbox">' +
      '<div class="gift-hd">' +
        '<div class="gift-hd-tx"><b>🎁 선물함</b><i>친구가 보낸 선물을 받아요 · 받기는 하루 3회까지 · 받은 선물은 한 번만 수령됩니다</i></div>' +
        counterHtml() +
      '</div>';
    if (!inbox.loaded && !list.length) {
      html += '<p class="gift-inbox-loading">선물함을 불러오는 중…</p>';
    } else if (!list.length) {
      html += '<p class="empty-note gift-inbox-empty">받은 선물이 없어요. 친구 목록에서 [🎁 선물]을 눌러 먼저 선물을 보내 보세요!</p>';
    } else {
      html += '<div class="gift-inbox-list">' + list.map(function (rec) {
        var icon = rec.kind === 'credits'
          ? '<span class="gii-ic credit">' + I('credit') + '</span>'
          : (function () { var c = cardOf(rec.cardId); return thumbHtml(c || { id: rec.cardId, name: '카드', grade: 'E' }, 'sm'); })();
        var title = rec.kind === 'credits'
          ? '성운 크레딧 <b>+' + fmt(rec.amount) + '</b>'
          : (function () { var c = cardOf(rec.cardId); return '[' + esc(c ? c.name : rec.cardId) + '] 카드 <b>1장</b>' + (c ? ' <em class="gii-grade">' + esc(cardGl(c.grade)) + '</em>' : ''); })();
        var canClaim = recvLeft() > 0;
        return '<div class="gift-inbox-item" data-gid="' + esc(rec.key) + '">' +
          icon +
          '<div class="gii-tx"><b>@' + esc(rec.from) + ' 님의 선물</b><span>' + title + ' · <i>' + esc(tsText(rec.t)) + '</i></span></div>' +
          '<button type="button" class="solid-btn sm gift-claim-btn" data-gclaim="' + esc(rec.key) + '"' + (canClaim ? '' : ' disabled') + '>' + (canClaim ? '받기' : '오늘 한도') + '</button>' +
        '</div>';
      }).join('') + '</div>';
      if (recvLeft() <= 0) html += '<p class="gift-limitmsg">' + I('clock') + ' 오늘은 선물을 <b>3개</b> 모두 받았어요 — 내일 다시 받을 수 있어요!</p>';
    }
    if (inbox.claimed && inbox.claimed.length) {
      html += '<details class="gift-claimed"><summary>받은 선물 기록 (' + inbox.claimed.length + ')</summary><ul>' +
        inbox.claimed.slice(0, 12).map(function (rec) {
          var txt = rec.kind === 'credits'
            ? '성운 크레딧 +' + fmt(rec.amount)
            : (function () { var c = cardOf(rec.cardId); return '[' + esc(c ? c.name : rec.cardId) + '] 카드 1장'; })();
          return '<li><b>@' + esc(rec.from) + '</b> · ' + txt + ' · ' + esc(tsText(rec.claimedAt || rec.t)) + '</li>';
        }).join('') + '</ul></details>';
    }
    html += '</div>';
    return html;
  }

  function renderPanel(host, tab, friends, opts) {
    if (!host) return;
    if (tab === 'inbox') host.innerHTML = inboxPanelHtml();
    else host.innerHTML = sendPanelHtml(friends);
  }

  /** 친구 모달 [🎁 선물하기] / [🎁 선물함] 탭 마운트 */
  function mountTab(host, tab, friends, opts) {
    if (!host) return;
    opts = opts || {};
    panelOpts = { host: host, tab: tab, friends: friends || [], opts: opts };
    /* 이전 대상(친구 행 [🎁 선물] 클릭) 반영 */
    if (tab === 'gift' && opts.target) { sel.friend = opts.target; sel.type = 'credits'; }
    friends = friends || [];
    renderPanel(host, tab, friends, opts);
    if (host.__giftBound) return;
    host.__giftBound = true;
    host.addEventListener('click', function (ev) {
      var t = ev.target;
      if (!t || !t.closest) return;
      var b;
      if ((b = t.closest('[data-gf]'))) { sel.friend = b.getAttribute('data-gf'); uiSfx('tab'); renderPanel(host, tab, friends, opts); return; }
      if ((b = t.closest('[data-gtype]'))) { sel.type = b.getAttribute('data-gtype') === 'card' ? 'card' : 'credits'; uiSfx('tab'); renderPanel(host, tab, friends, opts); return; }
      if ((b = t.closest('[data-gamt]'))) { sel.amount = Number(b.getAttribute('data-gamt')) || 100; uiSfx('tab'); renderPanel(host, tab, friends, opts); return; }
      if ((b = t.closest('[data-gcard]'))) { sel.cardId = b.getAttribute('data-gcard'); uiSfx('tab'); renderPanel(host, tab, friends, opts); return; }
      if ((b = t.closest('[data-gsend]'))) {
        if (!sel.friend) { toast('선물할 친구를 골라 주세요.', 'warn'); return; }
        if (sendLeft() <= 0) { toast('선물 보내기는 하루 1회까지예요. 내일 다시 보내 주세요!', 'warn'); return; }
        b.disabled = true;
        var p;
        if (sel.type === 'credits') p = sendCredits(sel.friend, sel.amount);
        else {
          if (!sel.cardId) { toast('선물할 중복 카드를 골라 주세요.', 'warn'); b.disabled = false; return; }
          p = sendCard(sel.friend, sel.cardId);
        }
        p.then(function (ok) {
          if (ok && opts.refresh) opts.refresh();
          else if (!ok && host.isConnected) { renderPanel(host, tab, friends, opts); }
        });
        return;
      }
      if ((b = t.closest('[data-gclaim]'))) {
        var gid = b.getAttribute('data-gclaim');
        b.disabled = true;
        claim(gid).then(function (ok) {
          if (ok && opts.refresh) opts.refresh();
          else if (host.isConnected) renderPanel(host, tab, friends, opts);
        });
        return;
      }
    });
    if (tab === 'inbox') {
      loadInbox(true).then(function () {
        if (host.isConnected && panelOpts && panelOpts.host === host) renderPanel(host, tab, friends, opts);
      });
    }
  }

  /* 주기 갱신 — 로그인 상태 & 화면 표시 중일 때만 40초마다 선물함 확인 */
  var pollTimer = null;
  function startPoll() {
    if (pollTimer) return;
    pollTimer = setInterval(function () {
      try {
        if (document.hidden) return;
        if (!me() || !FB()) return;
        var mr = document.getElementById('modalRoot');
        if (mr && !mr.hidden && document.querySelector('#giftTabHost')) return;   // 열려 있으면 탭이 직접 갱신
        loadInbox(false);
      } catch (e) {}
    }, 40000);
  }

  global.NebulaGift = {
    CREDIT_AMOUNTS: CREDIT_AMOUNTS, SEND_DAILY_MAX: SEND_DAILY_MAX, RECV_DAILY_MAX: RECV_DAILY_MAX,
    kstDayKey: kstDayKey, giftState: giftState, sentToday: sentToday, recvToday: recvToday,
    sendLeft: sendLeft, recvLeft: recvLeft, giftBlockReason: giftBlockReason, giftableCards: giftableCards,
    sendCredits: sendCredits, sendCard: sendCard, claim: claim,
    loadInbox: loadInbox, unreadCount: unreadCount, mountTab: mountTab, startPoll: startPoll,
    /* 검증용 */
    debug: {
      inbox: function () { return JSON.parse(JSON.stringify({ list: inbox.list, claimed: inbox.claimed, loaded: inbox.loaded, at: inbox.at })); },
      sel: function () { return JSON.parse(JSON.stringify(sel)); },
      setSel: function (o) { if (o) Object.keys(o).forEach(function (k) { sel[k] = o[k]; }); return JSON.parse(JSON.stringify(sel)); },
      resetInboxCache: function () { inbox.loaded = false; inbox.at = 0; inbox.loading = null; return 1; }
    }
  };

  try { startPoll(); } catch (e) {}
})(typeof window !== 'undefined' ? window : globalThis);
