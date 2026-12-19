/* =============================================================================
 *  js/admin.js  ·  🛡️ v209 관리자 — 플레이어 관리 (Singmingee 전용)
 * -----------------------------------------------------------------------------
 *  · 유저 목록/검색 (닉네임·아이디) · 온라인 표시 · 보유 재화 요약 · 차단 배지
 *  · 재화 지급/회수 : 티켓(픽업 · 상시 · 장비 · 스페셜) · 은하옥 · 성운 크레딧
 *      → 유저 state 는 v207 ETag 조건부 저장(If-Match · 412 시 재시도 ≤ 3)으로만 수정
 *  · 차단(Ban) : /moderation/{uid} { banned, banReason, banUntil(0=영구), forceLogoutAt, updatedAt, updatedBy }
 *      기간 — 영구 · 1시간 · 24시간 · 7일 · 차단 해제 · 강제 추방(Kick: forceLogoutAt=now)
 *  · 모든 조작은 /adminActions 에 기록 (최근 100건 표시)
 *  · 이 탭은 Singmingee 관리자에게만 보입니다 (일반 UI·패치노트·업데이트 팝업 비노출)
 * ========================================================================== */
(function (global) {
  'use strict';

  function BR() { return global.GachaBattleBridge || null; }
  function FB() { return global.GachaFB || null; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmt(n) { try { return Number(n || 0).toLocaleString('ko-KR'); } catch (e) { return String(n || 0); } }
  function ico(name) { return (typeof global.ico === 'function') ? global.ico(name) : ''; }
  function enc(s) { return encodeURIComponent(String(s)); }
  function isOwnerMe() { var br = BR(); var me = br && br.me ? br.me() : null; return !!(me && String(me.id || '').toLowerCase() === 'singmingee'); }

  var KINDS = [
    { key: 'tickets',        label: '픽업 티켓',     ico: 'ticket', max: 99999 },
    { key: 'stdTickets',     label: '상시 티켓',     ico: 'ticket', max: 99999 },
    { key: 'suppTickets',    label: '장비 티켓',     ico: 'ticket', max: 99999 },
    { key: 'specialTickets', label: '스페셜 티켓',   ico: 'ticket', max: 99999 },
    { key: 'gems',           label: '은하옥',        ico: 'gem',    max: 9999999 },
    { key: 'credits',        label: '성운 크레딧',   ico: 'credit', max: 99999999 }
  ];
  var KIND_BY = {}; KINDS.forEach(function (k) { KIND_BY[k.key] = k; });
  var REASONS = ['버그 보상', '이벤트 지급', '보상 회수', '운영 보정', '신고 처리', '기타'];
  var BAN_REASONS = ['버그 악용', '비매너 행위', '욕설 · 모욕', '운영 정책 위반', '기타'];
  var BAN_DURS = [
    { key: 'perm', label: '영구', ms: 0 },
    { key: '1h', label: '1시간', ms: 3600000 },
    { key: '24h', label: '24시간', ms: 86400000 },
    { key: '7d', label: '7일', ms: 7 * 86400000 }
  ];

  var AP = { q: '', users: null, presence: {}, actions: [], loading: false, err: '', sel: null, kind: 'tickets', amt: 10, reason: REASONS[0], banReason: BAN_REASONS[0], banDur: '1h', confirm: null, busy: false, msg: '', lastRefresh: 0 };

  function normUsers(raw) { return (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {}; }
  function presenceOf(uid) {
    var p = AP.presence && AP.presence[uid]; if (!p) return null;
    var at = Number(p.at || p.t || p.ts || 0);
    return (at && Date.now() - at < 75000) ? p : null;
  }
  function stateOfUser(u) { return (u && u.state && typeof u.state === 'object') ? u.state : {}; }
  function loadAll(silent) {
    var fb = FB(); if (!fb) return Promise.resolve();
    AP.loading = true; AP.err = '';
    if (!silent) renderTab();
    Promise.all([
      fb.loadUsers().catch(function (e) { throw e; }),
      Promise.resolve().then(function () { return fb.get('/presence'); }).catch(function () { return {}; }),
      Promise.resolve().then(function () { return fb.get('/adminActions'); }).catch(function () { return {}; })
    ]).then(function (res) {
      AP.users = normUsers(res[0]);
      AP.presence = (res[1] && typeof res[1] === 'object') ? res[1] : {};
      var acts = (res[2] && typeof res[2] === 'object') ? res[2] : {};
      AP.actions = Object.keys(acts).map(function (k) { var a = acts[k] || {}; a._k = k; return a; }).sort(function (a, b) { return (Number(b.at) || 0) - (Number(a.at) || 0); }).slice(0, 100);
      AP.loading = false; AP.lastRefresh = Date.now();
      renderTab();
    }, function (e) {
      AP.loading = false; AP.err = '플레이어 목록을 불러오지 못했어요. (' + (e && e.message ? e.message : e) + ')';
      renderTab();
    });
  }
  function rowsFiltered() {
    var users = AP.users || {};
    var q = String(AP.q || '').trim().toLowerCase();
    var list = Object.keys(users).map(function (uid) { var u = users[uid] || {}; return { uid: u.id || uid, nick: u.nick || (u.id || uid), u: u }; });
    if (q) list = list.filter(function (r) { return String(r.uid).toLowerCase().indexOf(q) >= 0 || String(r.nick).toLowerCase().indexOf(q) >= 0; });
    list.sort(function (a, b) { var oa = presenceOf(a.uid) ? 0 : 1, ob = presenceOf(b.uid) ? 0 : 1; if (oa !== ob) return oa - ob; return (Number(b.u.createdAt) || 0) - (Number(a.u.createdAt) || 0); });
    return list;
  }
  function coinsHtml(st) {
    return '<span class="ap-cur">' + ico('ticket') + ' <b>' + fmt(st.tickets || 0) + '</b></span>' +
      '<span class="ap-cur">상시 <b>' + fmt(st.stdTickets || 0) + '</b></span>' +
      '<span class="ap-cur">장비 <b>' + fmt(st.suppTickets || 0) + '</b></span>' +
      '<span class="ap-cur">스페셜 <b>' + fmt(st.specialTickets || 0) + '</b></span>' +
      '<span class="ap-cur">' + ico('gem') + ' <b>' + fmt(st.gems || 0) + '</b></span>' +
      '<span class="ap-cur">' + ico('credit') + ' <b>' + fmt(st.credits || 0) + '</b></span>';
  }
  function renderTab() {
    var box = document.getElementById('adminTabBody'); if (!box) return;
    var br = BR(); var me = br && br.me ? br.me() : null;
    if (!isOwnerMe()) { box.innerHTML = '<p class="empty-note">권한이 없어요. Singmingee 계정 전용 기능이에요.</p>'; return; }
    AP.me = me ? me.id : 'singmingee';
    var list = rowsFiltered();
    var rowsHtml = list.slice(0, 120).map(function (r) {
      var st = stateOfUser(r.u);
      var on = !!presenceOf(r.uid);
      var isMe = r.uid === AP.me;
      var mod = r.u.moderation || null;
      return '<button class="ap-row' + (AP.sel === r.uid ? ' is-sel' : '') + (isMe ? ' is-me' : '') + '" type="button" data-aprow="' + esc(r.uid) + '">' +
        '<span class="ap-ava' + (on ? ' is-on' : '') + '" aria-hidden="true">' + esc(String(r.nick || r.uid).slice(0, 1).toUpperCase()) + '</span>' +
        '<span class="ap-who"><b>' + esc(r.nick) + '</b><i>@' + esc(r.uid) + (isMe ? ' · 나' : '') + (on ? ' · <em class="ap-on">온라인</em>' : ' · <em class="ap-off">오프라인</em>') + '</i></span>' +
        '<span class="ap-coins">' + coinsHtml(st) + '</span>' +
      '</button>';
    }).join('') || '<p class="empty-note">' + (AP.loading ? '불러오는 중…' : '검색 결과가 없어요.') + '</p>';

    var selHtml = '';
    if (AP.sel && AP.users && AP.users[AP.sel]) {
      var u = AP.users[AP.sel]; var st = stateOfUser(u);
      var mod = u.moderation || null;
      var isMe = AP.sel === AP.me;
      var cur = Math.max(0, Number(st[AP.kind]) || 0);
      var delta = AP.confirm ? AP.confirm : null;
      selHtml = '<section class="ap-panel" data-apuid="' + esc(AP.sel) + '">' +
        '<div class="ap-panel-head"><span class="ap-ava big' + (presenceOf(AP.sel) ? ' is-on' : '') + '">' + esc(String(u.nick || AP.sel).slice(0, 1).toUpperCase()) + '</span>' +
          '<div><b>' + esc(u.nick || AP.sel) + ' <small>@' + esc(AP.sel) + '</small></b>' +
            '<i>' + (mod && mod.banned ? '<em class="ap-banned">' + ico('ban') + ' 차단 ' + esc(mod.banReason || '') + ' · ' + esc(mod.banUntil ? new Date(mod.banUntil).toLocaleString('ko-KR') : '영구') + '</em>' : '<em class="ap-clean">정상</em>') + '</i></div>' +
          (isMe ? '<span class="ap-selfnote">' + ico('lock') + ' 본인 계정은 조작할 수 없어요</span>' : '') +
        '</div>' +
        '<div class="ap-balance">' + KINDS.map(function (k) { return '<span class="ap-bal' + (AP.kind === k.key ? ' is-on' : '') + '"><i>' + esc(k.label) + '</i><b>' + fmt(st[k.key] || 0) + '</b></span>'; }).join('') + '</div>' +
        '<div class="ap-form">' +
          '<div class="ap-frow"><label>재화</label><select id="apKind">' + KINDS.map(function (k) { return '<option value="' + k.key + '"' + (AP.kind === k.key ? ' selected' : '') + '>' + esc(k.label) + '</option>'; }).join('') + '</select>' +
            '<label>수량</label><input id="apAmt" type="number" min="1" max="' + (KIND_BY[AP.kind].max) + '" value="' + AP.amt + '" inputmode="numeric" />' +
            '<label>사유</label><select id="apReason">' + REASONS.map(function (r) { return '<option' + (AP.reason === r ? ' selected' : '') + '>' + esc(r) + '</option>'; }).join('') + '</select></div>' +
          '<p class="ap-preview">' + ico('bolt') + ' 지급 → <b>' + fmt(cur) + '</b> → <b class="ap-after">' + fmt(cur + Math.max(0, AP.amt)) + '</b> · 회수 → <b class="ap-after">' + fmt(Math.max(0, cur - Math.max(0, AP.amt))) + '</b> (0 미만 불가)</p>' +
          '<div class="ap-acts">' +
            '<button class="solid-btn sm" type="button" id="apGive"' + (isMe ? ' disabled' : '') + '>' + ico('plus') + ' 지급</button>' +
            '<button class="ghost-btn sm danger" type="button" id="apTake"' + (isMe ? ' disabled' : '') + '>' + ico('minus') + ' 회수</button>' +
          '</div>' +
        '</div>' +
        (delta ? '<div class="ap-confirm" role="alertdialog"><p>' + ico('warn') + ' <b>@' + esc(AP.sel) + '</b> · ' + esc(delta.kindLabel) + ' <b>' + (delta.op === 'give' ? '+' : '-') + fmt(delta.amt) + '</b><br/>' +
          '<span>' + fmt(delta.before) + ' → <b>' + fmt(delta.after) + '</b> · 사유: ' + esc(delta.reason) + '</span></p>' +
          '<div class="ap-acts"><button class="solid-btn sm" type="button" id="apConfirmGo">' + ico('check') + ' 확인</button><button class="ghost-btn sm" type="button" id="apConfirmNo">취소</button></div></div>' : '') +
        '<div class="ap-mod">' +
          '<b>' + ico('ban') + ' 계정 제재</b>' +
          '<div class="ap-frow"><label>사유</label><select id="apBanReason">' + BAN_REASONS.map(function (r) { return '<option' + (AP.banReason === r ? ' selected' : '') + '>' + esc(r) + '</option>'; }).join('') + '</select>' +
            '<label>기간</label><select id="apBanDur">' + BAN_DURS.map(function (d) { return '<option value="' + d.key + '"' + (AP.banDur === d.key ? ' selected' : '') + '>' + esc(d.label) + '</option>'; }).join('') + '</select></div>' +
          '<div class="ap-acts">' +
            '<button class="ghost-btn sm danger" type="button" id="apBan"' + (isMe ? ' disabled' : '') + '>' + ico('ban') + ' 차단</button>' +
            '<button class="ghost-btn sm" type="button" id="apKick"' + (isMe ? ' disabled' : '') + '>' + ico('away') + ' 강제 추방</button>' +
            '<button class="ghost-btn sm" type="button" id="apUnban"' + ((isMe || !mod || !mod.banned) ? ' disabled' : '') + '>' + ico('check') + ' 차단 해제</button>' +
          '</div>' +
        '</div>' +
      '</section>';
    }

    var actsHtml = AP.actions.slice(0, 30).map(function (a) {
      var when = a.at ? new Date(a.at).toLocaleString('ko-KR') : '';
      return '<li><b>' + esc(a.action || '') + '</b> <span>@' + esc(a.targetUid || '') + '</span> <i>' + esc(a.detail || '') + '</i>' + (a.reason ? ' <em>[' + esc(a.reason) + ']</em>' : '') + '<small>' + esc(when) + '</small></li>';
    }).join('') || '<li class="empty">기록이 없어요.</li>';

    box.innerHTML = '<div class="ap-wrap">' +
      '<div class="ap-head"><div class="ap-head-tx"><b>' + ico('users') + ' 플레이어 관리</b><i>재화 지급 · 회수 (ETag 조건부 저장) · 차단 · 강제 추방 — 모든 조작은 로그에 남습니다</i></div>' +
        '<div class="ap-head-act"><input id="apSearch" type="search" placeholder="닉네임 · 아이디 검색" value="' + esc(AP.q) + '" /><button class="ghost-btn sm" type="button" id="apReload">' + ico('refresh') + ' 새로고침</button></div></div>' +
      (AP.err ? '<p class="ap-err">' + ico('warn') + ' ' + esc(AP.err) + '</p>' : '') +
      (AP.msg ? '<p class="ap-msg">' + ico('check') + ' ' + esc(AP.msg) + '</p>' : '') +
      '<div class="ap-grid">' +
        '<div class="ap-list"><div class="ap-list-head"><span>플레이어 <b>' + fmt(list.length) + '</b>명</span><span>접속 중 <b>' + fmt(Object.keys(AP.presence || {}).filter(function (k) { return !!presenceOf(k); }).length) + '</b></span></div>' + rowsHtml + '</div>' +
        '<div class="ap-side">' + (selHtml || '<p class="ap-empty">' + ico('tap') + ' 왼쪽에서 플레이어를 고르면 재화 지급/회수 · 차단/추방을 할 수 있어요.</p>') + '</div>' +
      '</div>' +
      '<details class="ap-log"><summary>' + ico('clipboard') + ' 최근 관리자 조작 기록 (' + fmt(AP.actions.length) + ')</summary><ul>' + actsHtml + '</ul></details>' +
    '</div>';
    bindTab(box);
  }
  function bindTab(box) {
    var br = BR(); var fb = FB(); if (!br || !fb) return;
    var search = box.querySelector('#apSearch');
    if (search) search.addEventListener('input', function () { AP.q = search.value || ''; renderTab(); var s = document.getElementById('apSearch'); if (s) { s.focus(); try { s.setSelectionRange(s.value.length, s.value.length); } catch (e) {} } });
    var rl = box.querySelector('#apReload'); if (rl) rl.addEventListener('click', function () { loadAll(false); });
    box.querySelectorAll('[data-aprow]').forEach(function (b) { b.addEventListener('click', function () { AP.sel = b.getAttribute('data-aprow'); AP.confirm = null; AP.msg = ''; renderTab(); }); });
    var kd = box.querySelector('#apKind'); if (kd) kd.addEventListener('change', function () { AP.kind = kd.value; AP.confirm = null; renderTab(); });
    var am = box.querySelector('#apAmt'); if (am) am.addEventListener('input', function () { AP.amt = Math.max(0, Math.floor(Number(am.value) || 0)); updatePreview(); });
    var rs = box.querySelector('#apReason'); if (rs) rs.addEventListener('change', function () { AP.reason = rs.value; });
    var brn = box.querySelector('#apBanReason'); if (brn) brn.addEventListener('change', function () { AP.banReason = brn.value; });
    var bd = box.querySelector('#apBanDur'); if (bd) bd.addEventListener('change', function () { AP.banDur = bd.value; });
    var give = box.querySelector('#apGive'); if (give) give.addEventListener('click', function () { prepConfirm('give'); });
    var take = box.querySelector('#apTake'); if (take) take.addEventListener('click', function () { prepConfirm('take'); });
    var cgo = box.querySelector('#apConfirmGo'); if (cgo) cgo.addEventListener('click', function () { runConfirm(); });
    var cno = box.querySelector('#apConfirmNo'); if (cno) cno.addEventListener('click', function () { AP.confirm = null; renderTab(); });
    var ban = box.querySelector('#apBan'); if (ban) ban.addEventListener('click', function () { doBan(); });
    var unban = box.querySelector('#apUnban'); if (unban) unban.addEventListener('click', function () { doUnban(); });
    var kick = box.querySelector('#apKick'); if (kick) kick.addEventListener('click', function () { doKick(); });
  }
  function updatePreview() {
    var box = document.getElementById('adminTabBody'); if (!box || !AP.sel) return;
    var u = AP.users && AP.users[AP.sel]; if (!u) return;
    var cur = Math.max(0, Number(stateOfUser(u)[AP.kind]) || 0);
    var els = box.querySelectorAll('.ap-after');
    if (els[0]) els[0].textContent = fmt(cur + Math.max(0, AP.amt));
    if (els[1]) els[1].textContent = fmt(Math.max(0, cur - Math.max(0, AP.amt)));
  }
  function prepConfirm(op) {
    if (!AP.sel) return;
    var u = AP.users && AP.users[AP.sel]; if (!u) return;
    var amt = Math.max(1, Math.floor(Number(AP.amt) || 0));
    if (AP.amt !== amt) { AP.amt = amt; }
    var cur = Math.max(0, Number(stateOfUser(u)[AP.kind]) || 0);
    var after = op === 'give' ? Math.min(KIND_BY[AP.kind].max, cur + amt) : Math.max(0, cur - amt);
    AP.confirm = { op: op, kind: AP.kind, kindLabel: KIND_BY[AP.kind].label, amt: amt, reason: AP.reason, before: cur, after: after };
    renderTab();
  }
  function logAction(entry) {
    var fb = FB(); var br = BR(); var me = br && br.me ? br.me() : { id: 'singmingee', nick: 'Singmingee' };
    var rec = { at: Date.now(), by: me.id || 'singmingee', byNick: me.nick || me.id || 'Singmingee', targetUid: entry.targetUid, targetNick: entry.targetNick || '', action: entry.action, detail: entry.detail || '', reason: entry.reason || '' };
    AP.actions.unshift(rec);
    try { return Promise.resolve(fb.post('/adminActions', rec)).catch(function () { return null; }); } catch (e) { return Promise.resolve(null); }
  }
  function logActivity(act) { try { var br = BR(); if (br && br.logActivity) br.logActivity('admin', '🛡️ ' + act.action + ' — @' + act.targetUid + (act.detail ? ' · ' + act.detail : '') + (act.reason ? ' [' + act.reason + ']' : ''), { targetUid: act.targetUid }); } catch (e) {} }

  function runConfirm() {
    var c = AP.confirm; if (!c || !AP.sel || AP.busy) return;
    var uid = AP.sel; var fb = FB(); var br = BR();
    if (uid === (br && br.me ? br.me().id : '') && String(uid).toLowerCase() === 'singmingee') { AP.msg = '본인 계정은 조작할 수 없어요.'; AP.confirm = null; renderTab(); return; }
    AP.busy = true;
    var attempt = 0;
    function once() {
      attempt += 1;
      return Promise.resolve(fb.loadStateWithEtag(uid)).then(function (res) {
        var st = (res && res.data && typeof res.data === 'object') ? res.data : (res && res.state ? res.state : null);
        var etag = res && res.etag;
        if (!st) throw new Error('유저 기록(state)을 찾을 수 없어요.');
        var cur = Math.max(0, Math.floor(Number(st[c.kind]) || 0));
        var next = c.op === 'give' ? Math.min(KIND_BY[c.kind].max, cur + c.amt) : Math.max(0, cur - c.amt);
        st[c.kind] = next;
        st.updatedAt = Date.now();
        return Promise.resolve(fb.putState(uid, st, etag)).then(function (pr) {
          return { ok: true, next: next, etag: pr && pr.etag };
        });
      }).catch(function (err) {
        var isPre = err && (err.status === 412 || err.code === 'PRECONDITION_FAILED' || (fb.isPreconditionError && fb.isPreconditionError(err)));
        if (isPre && attempt < 3) return once();
        throw err;
      });
    }
    once().then(function (r) {
      AP.busy = false;
      var act = { targetUid: uid, targetNick: (AP.users[uid] && AP.users[uid].nick) || uid, action: c.op === 'give' ? '지급' : '회수', detail: c.kindLabel + ' ' + (c.op === 'give' ? '+' : '-') + fmt(c.amt) + ' (' + fmt(c.before) + '→' + fmt(r.next) + ')', reason: c.reason };
      logAction(act); logActivity(act);
      AP.msg = '완료 — @' + uid + ' ' + act.detail + ' [' + act.reason + ']';
      AP.confirm = null;
      /* 목록 갱신 */
      if (AP.users[uid]) { if (!AP.users[uid].state) AP.users[uid].state = {}; AP.users[uid].state[c.kind] = r.next; }
      renderTab();
    }, function (err) {
      AP.busy = false;
      AP.msg = '실패 — ' + (err && err.message ? err.message : err);
      AP.confirm = null; renderTab();
    });
  }
  function doBan() {
    var uid = AP.sel; if (!uid || AP.busy) return;
    var br = BR(); var fb = FB();
    if (uid === (br && br.me ? br.me().id : '')) { AP.msg = '본인 계정은 차단할 수 없어요.'; renderTab(); return; }
    var dur = BAN_DURS.filter(function (d) { return d.key === AP.banDur; })[0] || BAN_DURS[1];
    var now = Date.now();
    var banUntil = dur.ms ? (now + dur.ms) : 0;
    AP.busy = true;
    Promise.resolve(fb.get('/moderation/' + enc(uid))).catch(function () { return null; }).then(function (cur) {
      var prev = (cur && typeof cur === 'object') ? cur : {};
      var rec = { banned: true, banReason: AP.banReason, banUntil: banUntil, forceLogoutAt: Number(prev.forceLogoutAt) || 0, updatedAt: now, updatedBy: (br && br.me ? br.me().id : 'singmingee') };
      return Promise.resolve(fb.put('/moderation/' + enc(uid), rec)).then(function () { return rec; });
    }).then(function (rec) {
      AP.busy = false;
      if (AP.users && AP.users[uid]) AP.users[uid].moderation = rec;
      var act = { targetUid: uid, targetNick: (AP.users[uid] && AP.users[uid].nick) || uid, action: '차단', detail: dur.label + (rec.banUntil ? ' (' + new Date(rec.banUntil).toLocaleString('ko-KR') + '까지)' : ' (영구)'), reason: AP.banReason };
      logAction(act); logActivity(act);
      AP.msg = '차단 완료 — @' + uid + ' · ' + dur.label + ' · ' + AP.banReason;
      /* 강제 추방 시각도 함께 기록해 현재 접속 중이면 즉시 이탈 */
      return Promise.resolve(fb.patch('/moderation/' + enc(uid), { forceLogoutAt: Date.now() })).catch(function () {}).then(function () { return Promise.resolve(fb.del('/presence/' + enc(uid))).catch(function () {}); });
    }).then(function () { renderTab(); }, function (err) { AP.busy = false; AP.msg = '차단 실패 — ' + (err && err.message ? err.message : err); renderTab(); });
  }
  function doUnban() {
    var uid = AP.sel; if (!uid || AP.busy) return;
    var fb = FB(); AP.busy = true;
    Promise.resolve(fb.get('/moderation/' + enc(uid))).catch(function () { return null; }).then(function (cur) {
      var prev = (cur && typeof cur === 'object') ? cur : {};
      var rec = { banned: false, banReason: '', banUntil: 0, forceLogoutAt: Number(prev.forceLogoutAt) || 0, updatedAt: Date.now(), updatedBy: (BR() && BR().me() ? BR().me().id : 'singmingee') };
      return Promise.resolve(fb.put('/moderation/' + enc(uid), rec)).then(function () { return rec; });
    }).then(function (rec) {
      AP.busy = false;
      if (AP.users && AP.users[uid]) AP.users[uid].moderation = rec;
      var act = { targetUid: uid, targetNick: (AP.users[uid] && AP.users[uid].nick) || uid, action: '차단 해제', detail: '계정 정상화', reason: '' };
      logAction(act); logActivity(act);
      AP.msg = '차단 해제 완료 — @' + uid; renderTab();
    }, function (err) { AP.busy = false; AP.msg = '차단 해제 실패 — ' + (err && err.message ? err.message : err); renderTab(); });
  }
  function doKick() {
    var uid = AP.sel; if (!uid || AP.busy) return;
    var fb = FB(); AP.busy = true;
    var now = Date.now();
    Promise.resolve(fb.get('/moderation/' + enc(uid))).catch(function () { return null; }).then(function (cur) {
      var prev = (cur && typeof cur === 'object' && !Array.isArray(cur)) ? cur : {};
      var rec = { banned: prev.banned === true, banReason: prev.banReason || '', banUntil: Number(prev.banUntil) || 0, forceLogoutAt: now, updatedAt: now, updatedBy: (BR() && BR().me() ? BR().me().id : 'singmingee') };
      return Promise.resolve(fb.put('/moderation/' + enc(uid), rec)).then(function () { return Promise.resolve(fb.del('/presence/' + enc(uid))).catch(function () {}); }).then(function () { return rec; });
    }).then(function (rec) {
      AP.busy = false;
      if (AP.users && AP.users[uid]) AP.users[uid].moderation = rec;
      var act = { targetUid: uid, targetNick: (AP.users[uid] && AP.users[uid].nick) || uid, action: '강제 추방', detail: '즉시 로그아웃', reason: '' };
      logAction(act); logActivity(act);
      AP.msg = '강제 추방 완료 — @' + uid + ' (다음 확인 시 즉시 로그아웃)'; renderTab();
    }, function (err) { AP.busy = false; AP.msg = '강제 추방 실패 — ' + (err && err.message ? err.message : err); renderTab(); });
  }

  /* app.js renderAdmin 탭 분기에서 호출 */
  function renderPlayersTab(box) {
    if (!isOwnerMe()) { if (box) box.innerHTML = '<p class="empty-note">권한이 없어요. Singmingee 계정 전용 기능이에요.</p>'; return; }
    AP.confirm = null; AP.msg = ''; AP.err = '';
    renderTab();
    loadAll(false);
  }

  function debugApi() {
    return {
      AP: AP, loadAll: loadAll, renderTab: renderTab, renderPlayersTab: renderPlayersTab,
      prepConfirm: prepConfirm, runConfirm: runConfirm, doBan: doBan, doUnban: doUnban, doKick: doKick,
      select: function (uid) { AP.sel = uid; renderTab(); },
      setKind: function (k) { if (KIND_BY[k]) AP.kind = k; },
      setAmt: function (n) { AP.amt = Math.max(0, Math.floor(Number(n) || 0)); },
      setReason: function (r) { AP.reason = r; },
      setBan: function (reason, dur) { AP.banReason = reason; AP.banDur = dur; },
      actions: function () { return AP.actions.slice(); }, rows: rowsFiltered,
      KINDS: KINDS, REASONS: REASONS, BAN_DURS: BAN_DURS
    };
  }

  global.NebulaAdmin = { renderPlayersTab: renderPlayersTab, debug: debugApi() };
})(window);
