/* =============================================================================
 *  js/chat.js  ·  💬 미니 채팅 / 이모티콘 라운지 (v203)
 * -----------------------------------------------------------------------------
 *  · 접속 중인 친구들끼리 가볍게 한 줄 톡 + 반응 이모티콘 8종을 남기는 라운지
 *  · RTDB /gacha/chat — 최근 40건만 보관, 초과분은 자동 정리(오래된 것부터 삭제)
 *  · 도배 방지 쿨다운 2초 · 메시지 최대 80자 · 닉네임 + 장착 칭호 표시
 *  · 홈 카드(미리보기) → 전용 모달 패널 (홈 레이아웃을 덮지 않음)
 * ========================================================================== */
(function (global) {
  'use strict';

  var PATH = '/chat';
  var MAX_KEEP = 40;
  var MAX_LEN = 80;
  var COOLDOWN_MS = 2000;
  var POLL_OPEN_MS = 2500;
  var POLL_HOME_MS = 10000;

  var EMOTES = [
    { e: '✨', label: '별빛' },
    { e: '🎲', label: '도박' },
    { e: '🌌', label: '가챠' },
    { e: '⚔️', label: '전투' },
    { e: '🏆', label: '승리' },
    { e: '💀', label: '패배' },
    { e: '🔥', label: '연승' },
    { e: '💎', label: '떴다' }
  ];

  var cache = [];            // [{ key, uid, nick, title, text, at }] 오래된 → 최신
  var loadedAt = 0;
  var loading = null;
  var lastSentAt = 0;
  var draft = '';
  var pollTimer = null;
  var coolTimer = null;
  var pollCount = 0;
  var listDirty = true;
  var failCount = 0, nextAt = 0;   // ⚡ v208 — 실패 시 지수 백오프(+지터)

  function BR() { return global.GachaBattleBridge || null; }
  function FB() { return global.GachaFB || null; }
  function me() { var b = BR(); return (b && b.me) ? b.me() : null; }
  function st() { var b = BR(); return b ? b.state : null; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function two(n) { return (n < 10 ? '0' : '') + n; }
  function icoSafe(name) { try { if (typeof global.ico === 'function') return global.ico(name); } catch (e) {} return ''; }
  function toast(m, k) { var b = BR(); if (b && b.toast) { try { b.toast(m, k); } catch (e) {} } }
  function uiSfx(k) { try { if (global.Sound && global.Sound.ui) global.Sound.ui(k); } catch (e) {} }
  function hhmm(ts) { var d = new Date(ts || Date.now()); return two(d.getHours()) + ':' + two(d.getMinutes()); }

  function myNick() {
    var b = BR();
    var s = st();
    if (s && s.profile && s.profile.nick && String(s.profile.nick).trim()) return String(s.profile.nick).trim();
    try { return (b && b.nick && b.nick()) || (me() ? me().nick : '') || '플레이어'; } catch (e) { return '플레이어'; }
  }
  function myTitleName() {
    try {
      var s = st();
      var tid = s && s.profile && s.profile.title;
      if (!tid) return '';
      if (global.NebulaNewContent && global.NebulaNewContent.titleById) {
        var t = global.NebulaNewContent.titleById(tid);
        if (t && t.name) return t.name;
      }
    } catch (e) {}
    return '';
  }
  /** 🎨 v204 내 닉네임 그라데이션 id (꾸미기 상점에서 장착) */
  function myGrad() {
    try {
      var s = st();
      return String((s && s.profile && s.profile.nickGrad) || '');
    } catch (e) { return ''; }
  }
  function gradCls(g) {
    try {
      if (g && global.NebulaDeco && global.NebulaDeco.gradClass) return global.NebulaDeco.gradClass(g);
    } catch (e) {}
    return '';
  }

  function parseMap(map) {
    var out = [];
    if (!map || typeof map !== 'object') return out;
    Object.keys(map).forEach(function (k) {
      var m = map[k];
      if (!m || typeof m !== 'object') return;
      var text = String(m.text == null ? '' : m.text).slice(0, MAX_LEN);
      if (!text) return;
      out.push({
        key: k, uid: String(m.uid || ''), nick: String(m.nick || '플레이어').slice(0, 24),
        title: String(m.title || '').slice(0, 30), grad: String(m.grad || '').slice(0, 24), text: text, at: Math.max(0, Number(m.at) || 0)
      });
    });
    out.sort(function (a, b) { return (a.at - b.at) || (a.key < b.key ? -1 : (a.key > b.key ? 1 : 0)); });
    return out;
  }

  function load(force) {
    var f = FB();
    if (!f) return Promise.resolve(false);
    if (loading && !force) return loading;
    loading = f.get(PATH).then(function (map) {
      loading = null; failCount = 0; nextAt = 0;
      var next = parseMap(map);
      listDirty = JSON.stringify(next.map(function (m) { return m.key + ':' + m.at; })) !== JSON.stringify(cache.map(function (m) { return m.key + ':' + m.at; }));
      cache = next;
      loadedAt = Date.now();
      refreshPreview();
      if (modalIsOpen() && listDirty) renderList();
      return true;
    }, function () {
      loading = null;
      failCount = Math.min(4, failCount + 1);
      nextAt = Date.now() + Math.round(Math.min(60000, POLL_OPEN_MS * Math.pow(2, failCount)) * (0.8 + Math.random() * 0.4));
      return false;
    });
    return loading;
  }

  /** 오래된 메시지부터 자동 정리 — 최근 40건만 서버에 보관 */
  function prune() {
    var f = FB();
    if (!f) return Promise.resolve(0);
    return f.get(PATH).then(function (map) {
      var all = parseMap(map);
      var extra = all.length - MAX_KEEP;
      if (extra <= 0) return 0;
      var dels = all.slice(0, extra).map(function (m) { return f.del(PATH + '/' + encodeURIComponent(m.key)).catch(function () {}); });
      return Promise.all(dels).then(function () { return extra; });
    }, function () { return 0; });
  }

  function cooldownLeft() {
    var last = lastSentAt;
    for (var i = cache.length - 1; i >= 0; i--) {
      if (cache[i].uid === (me() ? me().id : '')) { last = Math.max(last, cache[i].at); break; }
    }
    return Math.max(0, COOLDOWN_MS - (Date.now() - last));
  }

  function normalizeText(raw) {
    return String(raw == null ? '' : raw).replace(/\s+/g, ' ').trim();
  }

  /** 메시지 발송 — 쿨다운 2초 · 80자 제한 */
  function send(raw) {
    var u = me();
    if (!u) { toast('로그인이 필요해요.', 'warn'); return false; }
    var f = FB();
    if (!f) { toast('연결을 확인해 주세요.', 'warn'); return false; }
    var text = normalizeText(raw);
    if (!text) { toast('보낼 메시지를 입력해 주세요.', 'warn'); return false; }
    if (text.length > MAX_LEN) text = text.slice(0, MAX_LEN);
    var wait = cooldownLeft();
    if (wait > 0) {
      toast('도배 방지 쿨다운 — ' + Math.ceil(wait / 100) / 10 + '초 후에 다시 보낼 수 있어요.', 'warn');
      return false;
    }
    lastSentAt = Date.now();
    var rec = { uid: u.id, nick: myNick(), title: myTitleName(), grad: myGrad(), text: text, at: lastSentAt };
    draft = '';
    var optInput = document.getElementById('chInput');
    if (optInput) optInput.value = '';
    updateCounter();
    updateSendBtn();
    f.post(PATH, rec).then(function (res) {
      var key = (res && res.name) ? res.name : ('l' + Date.now());
      /* 낙관적 반영 — 서버 응답을 기다리지 않고 목록에 바로 표시 */
      cache.push({ key: key, uid: rec.uid, nick: rec.nick, title: rec.title, grad: rec.grad, text: rec.text, at: rec.at });
      cache.sort(function (a, b) { return (a.at - b.at) || (a.key < b.key ? -1 : 1); });
      refreshPreview();
      if (modalIsOpen()) { renderList(); }
      uiSfx('tap');
      /* 서버 정리 후 로컬 캐시도 최근 40건으로 맞춰 홈 미리보기·목록의 건수를 일치시킵니다 */
      prune().then(function (n) {
        if (n > 0 && cache.length > MAX_KEEP) {
          cache = cache.slice(cache.length - MAX_KEEP);
          refreshPreview();
          if (modalIsOpen()) renderList();
        }
      });
    }, function () {
      toast('메시지를 보내지 못했어요 — 연결을 확인해 주세요.', 'warn');
    });
    return true;
  }

  /* ── UI ──────────────────────────────────────────────────────────────── */
  function modalIsOpen() {
    var root = document.getElementById('modalRoot');
    if (!root || root.hidden) return false;
    var t = document.getElementById('modalTitle');
    return !!(t && String(t.textContent || '').indexOf('미니 채팅') >= 0);
  }

  function msgHtml(m, myId) {
    var mine = myId && m.uid === myId;
    var initial = String(m.nick || '?').slice(0, 1);
    var isEmoteOnly = EMOTES.some(function (x) { return m.text === (x.e + ' ' + x.label) || m.text === x.e; });
    var gc = gradCls(m.grad);
    return '<li class="ch-msg' + (mine ? ' is-me' : '') + (isEmoteOnly ? ' is-emote' : '') + '" data-ch-uid="' + esc(m.uid) + '">' +
      '<span class="ch-av" aria-hidden="true">' + esc(initial) + '</span>' +
      '<span class="ch-bubble">' +
        '<span class="ch-meta"><b class="ch-nick' + (gc ? ' ' + gc : '') + '">' + esc(m.nick) + '</b>' + (m.title ? '<em class="ch-title">' + esc(m.title) + '</em>' : '') + (mine ? '<em class="ch-me">나</em>' : '') + '<time class="ch-time">' + hhmm(m.at) + '</time></span>' +
        '<span class="ch-text">' + esc(m.text) + '</span>' +
      '</span>' +
    '</li>';
  }

  function renderList() {
    var body = document.getElementById('modalBody');
    if (!body) return;
    var listEl = body.querySelector('#chList');
    if (!listEl) return;
    var myId = me() ? me().id : '';
    if (!cache.length) {
      listEl.innerHTML = '<li class="ch-empty">' + icoSafe('bubble') + ' 아직 메시지가 없어요 — 첫 한 줄 톡을 남겨 보세요!</li>';
    } else {
      listEl.innerHTML = cache.map(function (m) { return msgHtml(m, myId); }).join('');
    }
    listEl.scrollTop = listEl.scrollHeight;
    listDirty = false;
    var cnt = body.querySelector('#chCountInfo');
    if (cnt) cnt.textContent = cache.length + ' / ' + MAX_KEEP + '건 보관';
  }

  function updateCounter() {
    var inp = document.getElementById('chInput');
    var c = document.getElementById('chCount');
    if (inp && c) c.textContent = String((inp.value || '').length) + ' / ' + MAX_LEN;
  }
  function updateSendBtn() {
    var btn = document.getElementById('chSend');
    if (!btn) return;
    var wait = cooldownLeft();
    btn.disabled = wait > 0;
    var w = btn.querySelector('.ch-cool');
    if (w) w.textContent = wait > 0 ? (Math.ceil(wait / 100) / 10 + '초') : '';
  }
  function emoteInsert(e) {
    var inp = document.getElementById('chInput');
    if (!inp) return;
    var token = e.e + ' ' + e.label;
    var cur = String(inp.value || '').trim();
    var next = (cur ? (cur + ' ') : '') + token;
    if (next.length > MAX_LEN) next = next.slice(0, MAX_LEN);
    inp.value = next; draft = next;
    updateCounter();
    try { inp.focus(); } catch (err) {}
  }
  function renderModal(body) {
    if (!body) return;
    if (!me()) { body.innerHTML = '<p class="empty-note">로그인이 필요해요.</p>'; return; }
    var myId = me() ? me().id : '';
    var chips = EMOTES.map(function (x, i) {
      return '<button type="button" class="ch-emote" data-ch-emote="' + i + '" title="' + esc(x.label + ' 이모티콘 넣기') + '"><span class="ch-em-e">' + x.e + '</span><small>' + esc(x.label) + '</small></button>';
    }).join('');
    body.innerHTML =
      '<div class="ch-box">' +
        '<div class="ch-hero">' +
          '<span class="ch-hero-ic" aria-hidden="true">' + icoSafe('bubble') + '</span>' +
          '<div class="ch-hero-tx">' +
            '<p class="ch-kick">MINI CHAT LOUNGE</p>' +
            '<h3>💬 미니 채팅 라운지</h3>' +
            '<p class="ch-sub">접속 중인 친구들과 <b>한 줄 톡</b>과 <b>반응 이모티콘</b>을 남겨 보세요. 최근 ' + MAX_KEEP + '건만 보관되고 오래된 메시지는 자동 정리됩니다.</p>' +
            '<div class="ch-pills">' +
              '<span class="ch-pill">' + icoSafe('bubble') + ' <b id="chCountInfo">' + cache.length + ' / ' + MAX_KEEP + '건 보관</b></span>' +
              '<span class="ch-pill">⏱ 도배 방지 <b>2초</b> 쿨다운</span>' +
              '<span class="ch-pill">✏️ 한 줄 <b>' + MAX_LEN + '자</b>까지</span>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<ul class="ch-list" id="chList" aria-live="polite"></ul>' +
        '<div class="ch-emotes" role="group" aria-label="이모티콘">' + chips + '</div>' +
        '<div class="ch-inputrow">' +
          '<input id="chInput" class="ch-input" type="text" maxlength="' + MAX_LEN + '" autocomplete="off" placeholder="한 줄 톡을 입력하세요 (' + MAX_LEN + '자까지)" aria-label="채팅 메시지" value="' + esc(draft) + '" />' +
          '<button id="chSend" class="solid-btn ch-send" type="button">' + icoSafe('next') + ' 보내기 <span class="ch-cool"></span></button>' +
        '</div>' +
        '<div class="ch-under"><span class="ch-count" id="chCount">' + String((draft || '').length) + ' / ' + MAX_LEN + '</span><span class="ch-note">' + icoSafe('bulb') + ' 이모티콘을 누르면 입력창에 들어가요 · Enter 로 바로 보내기</span></div>' +
        '<div class="ch-btns"><button class="ghost-btn" type="button" data-close="1">닫기</button></div>' +
      '</div>';

    var inp = body.querySelector('#chInput');
    var btn = body.querySelector('#chSend');
    if (inp) {
      inp.addEventListener('input', function () { draft = inp.value; updateCounter(); });
      inp.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); draft = inp.value; if (send(inp.value)) updateSendBtn(); } });
    }
    if (btn) btn.addEventListener('click', function () { if (inp && send(inp.value)) updateSendBtn(); });
    Array.prototype.forEach.call(body.querySelectorAll('[data-ch-emote]'), function (b) {
      b.addEventListener('click', function () {
        var i = Number(b.getAttribute('data-ch-emote'));
        if (EMOTES[i]) emoteInsert(EMOTES[i]);
      });
    });
    renderList();
    updateCounter();
    updateSendBtn();
    load(true);
  }
  function open() {
    var u = me(); if (!u) return;
    var b = BR(); if (!b || !b.openModal) return;
    uiSfx('open');
    load(true);
    b.openModal('chat', '💬 미니 채팅 라운지', renderModal);
    startPoll();
  }

  /* ── 홈 카드 미리보기 ─────────────────────────────────────────────────── */
  function refreshPreview() {
    var cardEl = document.getElementById('homeChat');
    if (cardEl) cardEl.hidden = !me();
    var sub = document.getElementById('hChatSub');
    if (sub) {
      if (!cache.length) sub.innerHTML = '접속 중인 친구들과 한 줄 톡 · 이모티콘 8종 · 최근 40건 보관';
      else {
        var last = cache[cache.length - 1];
        var t = String(last.text || '');
        if (t.length > 26) t = t.slice(0, 26) + '…';
        var gcl = gradCls(last.grad);
        sub.innerHTML = '<b' + (gcl ? ' class="' + gcl + '"' : '') + '>' + esc(last.nick) + '</b> : ' + esc(t) + ' <span class="ch-sub-n">· ' + cache.length + '건</span>';
      }
    }
    var card = document.getElementById('homeChat');
    if (card) card.classList.toggle('has-msgs', cache.length > 0);
  }
  function refresh() { refreshPreview(); if (modalIsOpen() && listDirty) renderList(); }

  /* ── 폴링 — 모달이 열려 있으면 2.5초마다, 홈에서는 10초마다 ──────────────── */
  function startPoll() {
    if (!coolTimer) coolTimer = setInterval(function () { if (!document.hidden && modalIsOpen()) updateSendBtn(); }, 250);
    if (pollTimer) return;
    pollTimer = setInterval(function () {
      if (document.hidden || !me()) return;
      if (!modalIsOpen() && Date.now() < nextAt) return;   // ⚡ v208 — 실패 직후엔 백오프만큼 쉽니다
      if (modalIsOpen()) { pollCount = 0; load(true); updateSendBtn(); }
      else if (global.document.getElementById('homeScreen') && !global.document.getElementById('homeScreen').hidden) {
        pollCount += 1;
        if (pollCount >= Math.round(POLL_HOME_MS / POLL_OPEN_MS)) { pollCount = 0; load(true); }
      }
    }, POLL_OPEN_MS);
  }

  function onUserReady() {
    cache = []; draft = ''; lastSentAt = 0;
    loadedAt = 0;
    if (!me()) return;
    refreshPreview();
    load(true);
    startPoll();
  }

  function debug() {
    return {
      count: cache.length, maxKeep: MAX_KEEP, maxLen: MAX_LEN, cooldownMs: COOLDOWN_MS,
      cooldownLeft: cooldownLeft(), lastSentAt: lastSentAt, draft: draft, modalOpen: modalIsOpen(),
      emotes: EMOTES.map(function (x) { return x.e + ' ' + x.label; }),
      messages: cache.map(function (m) { return { key: m.key, uid: m.uid, nick: m.nick, title: m.title, grad: m.grad, text: m.text, at: m.at }; })
    };
  }

  function init() {
    var card = document.getElementById('homeChat');
    if (card) card.addEventListener('click', function () { if (!me()) return; open(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  global.NebulaChat = {
    PATH: PATH, MAX_KEEP: MAX_KEEP, MAX_LEN: MAX_LEN, COOLDOWN_MS: COOLDOWN_MS, EMOTES: EMOTES,
    send: send, open: open, load: load, prune: prune, refresh: refresh, onUserReady: onUserReady,
    debug: debug, cooldownLeft: cooldownLeft
  };
})(window);
