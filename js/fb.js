/* =============================================================================
 *  js/fb.js  ·  Firebase Realtime Database (REST) — /gacha/ 네임스페이스 전용
 * -----------------------------------------------------------------------------
 *  card-game 데이터와 섞이지 않도록 모든 경로가 /gacha/ 아래에 있습니다.
 *
 *    /gacha/users/{id}                회원 계정 + 진행도(state) + friends
 *    /gacha/friendRequests/{to}/{from} 친구 요청 (보낸 사람 → 받는 사람)
 *    /gacha/brags/{key}               뽑기 자랑 피드 (좋아요/부러워요 포함)
 *    /gacha/mails/{mailId}            📬 우편함 — 관리자 전체/개별 선물·메시지
 *
 *  REST API 만 사용하므로 SDK 없이 정적 페이지에서 바로 동작합니다.
 * ========================================================================== */
(function () {
  'use strict';

  var BASE = 'https://card-game-e5dc6-default-rtdb.firebaseio.com/gacha';
  function enc(s) { return encodeURIComponent(s); }
  function url(path) { return BASE + path + '.json'; }

  /* ═══════════════════════════════════════════════════════════════════
   *  🛡️ 공식 도메인 잠금 — 복제 사이트 · 무단 임베드 방지
   *  · 공식 주소(깃허브 페이지 · 워커)와 로컬 테스트 주소에서만 DB 를 씁니다
   *  · 그 밖의 도메인 · file:// · iframe 안에서는 요청을 아예 보내지 않습니다
   * ================================================================= */
  var ALLOWED_HOSTS = [
    'singmingee.github.io',
    'gacha-game.seungmin091108.workers.dev',
    'localhost', '127.0.0.1', '[::1]', '::1'
  ];
  function hostCheck() {
    try {
      if (location.protocol === 'file:') return { allowed: false, host: 'file' };
      var h = String(location.hostname || '').toLowerCase();
      var ok = ALLOWED_HOSTS.some(function (x) { return h === x; });
      return { allowed: ok, host: h };
    } catch (e) { return { allowed: false, host: '' }; }
  }
  var HOST = hostCheck();
  var EMBEDDED = (function () { try { return window.top !== window.self; } catch (e) { return true; } })();
  window.NebulaHostGuard = {
    allowed: HOST.allowed, host: HOST.host, embedded: EMBEDDED,
    usable: HOST.allowed && !EMBEDDED,
    allowedHosts: ALLOWED_HOSTS.slice(),
    message: '이 게임은 공식 서버(singmingee.github.io/gacha-game)에서만 이용할 수 있습니다.'
  };
  function guardBlocked() { return !(HOST.allowed && !EMBEDDED); }

  /** 공통 요청 — 큰 이미지(100~200KB base64) 저장도 끊기지 않도록 쓰기는 15초, 읽기는 9초 타임아웃(AbortController)
   *  · 읽기(GET)는 한 번 더 재시도 — 느린 회선에서 한 번 끊겼다고 쿠폰·우편함이 통째로 실패하지 않게
   *  · v3.97: 본문이 큰 쓰기(사진)는 전송량에 비례해 타임아웃을 늘리고(최대 60초),
   *          끊긴 PUT/PATCH 는 같은 값이라 한 번 더 보냅니다(서버가 두 번 받아도 결과가 같음) */
  function request(path, opts, retry, bust, meta) {
    /* 🛡️ 공식 도메인이 아니면 DB 요청 자체를 보내지 않습니다 */
    if (guardBlocked()) return Promise.reject(new Error('HOST_LOCKED'));
    opts = opts || {};
    opts.cache = 'no-store';
    var ctl = null;
    try { if (typeof AbortController !== 'undefined') ctl = new AbortController(); } catch (e) { ctl = null; }
    if (ctl) opts.signal = ctl.signal;
    var isWrite = opts.method && opts.method !== 'GET';
    var bodyLen = opts.body ? String(opts.body).length : 0;
    /* 100KB 당 1초 여유 — 250KB 사진이면 약 17~18초, 상한 60초 */
    var budget = isWrite ? Math.min(60000, 15000 + Math.round(bodyLen / 102400) * 1000)
                         : 20000;
    var timer = setTimeout(function () { if (ctl) { try { ctl.abort(); } catch (e) {} } }, budget);
    var done = function () { clearTimeout(timer); };
    var timedOut = false;
    var full = url(path) + (bust ? '?_r=' + Date.now().toString(36) : '');
    return fetch(full, opts).then(function (r) {
      done();
      if (!r.ok) {
        return r.text().then(function (t) {
          var e = new Error('firebase ' + r.status + ' ' + (r.statusText || '') + (t ? ' ' + t.slice(0, 160) : ''));
          e.status = r.status;
          throw e;
        });
      }
      return r.text().then(function (t) {
        var val = null;
        if (t) {
          try { val = JSON.parse(t); } catch (e) {
            /* 🛡️ 빈 노드는 Firebase 가 'null' 을 돌려줍니다. 그 외 해석할 수 없는 본문(프록시·캡티브 포털
             *  오류 페이지 등)은 '데이터 없음'이 아니라 **오류**로 올려 보냅니다 — 목록이 통째로 비는 문제 방지 */
            if (t.trim() === 'null') val = null;
            else throw new Error('firebase 응답을 해석하지 못했어요');
          }
        }
        if (meta) {
          return {
            data: val,
            etag: (r.headers && r.headers.get) ? r.headers.get('ETag') : null,
            status: r.status
          };
        }
        return val;
      });
    }, function (err) {
      done();
      var aborted = err && (err.name === 'AbortError' || /aborted/i.test(String(err.message || '')));
      if (aborted) timedOut = true;
      /* 읽기는 한 번, PUT/PATCH(같은 값을 다시 써도 결과가 같은 쓰기)도 한 번만 다시 시도
       *  · 재시도는 **주소에 시간표를 붙여** 브라우저가 끊긴 연결을 재사용하지 않고
       *    새 연결로 보내게 합니다 (멈춘 소켓을 그대로 쓰면 또 타임아웃됩니다) */
      var idem = !isWrite || opts.method === 'PUT' || opts.method === 'PATCH';
      if (idem && !retry) {
        /* ⏱️ v208 — 재시도 간격에 지터(420~820ms)를 더해 여러 탭·기기가 같은 순간에 몰리지 않게 */
        var wait = 420 + Math.floor(Math.random() * 400);
        return new Promise(function (res) { setTimeout(res, wait); }).then(function () {
          var o = {};
          Object.keys(opts).forEach(function (k) { if (k !== 'signal') o[k] = opts[k]; });
          return request(path, o, true, true, meta);
        });
      }
      if (timedOut) {
        throw new Error('시간 초과 — 서버 응답이 없습니다' +
          (isWrite && bodyLen > 2000 ? ' (전송량 ' + Math.round(bodyLen / 1024) + 'KB)' : '') +
          '. 잠시 후 다시 시도해 주세요');
      }
      throw err || new Error('network');
    });
  }

  /* 🧩 v208 — 같은 경로의 GET 이 이미 날아가 있으면 새 요청을 만들지 않고 그 Promise 를 함께 씁니다
   *  (여러 패널이 동시에 /users · /presence · /config 를 읽을 때 중복 GET 방지).
   *  쓰기(PUT/PATCH/POST/DELETE)가 시작되면 진행 중 GET 은 합치지 않도록 표를 비웁니다. */
  var inflightGet = {};
  function coalesce(key, start) {
    if (inflightGet[key]) return inflightGet[key];
    var p;
    try { p = start(); } catch (e) { return Promise.reject(e); }
    inflightGet[key] = p;
    var done = function () { if (inflightGet[key] === p) delete inflightGet[key]; };
    p.then(done, done);
    return p;
  }
  function clearInflightForWrite() { inflightGet = {}; }
  function get(path) { return coalesce('g:' + path, function () { return request(path, { method: 'GET' }); }); }
  /** 쿼리 문자열까지 붙여서 조회 — 예: getQuery('/activityLogs', '?orderBy=%22%24key%22&limitToLast=500')
   *  · URL 은 반드시 {@code 경로.json?쿼리} 순서 (.json 뒤에 쿼리가 붙으면 301 리다이렉트로 멈춥니다)
   *  · 9초 타임아웃으로 무한 대기 방지 */
  function getQuery(path, query) {
    return coalesce('q:' + path + '?' + (query || ''), function () { return getQueryRaw(path, query); });
  }
  function getQueryRaw(path, query) {
    var full = BASE + path + '.json' + (query || '');
    var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    /* 큰 로그(수백 KB)도 끊기지 않도록 20초까지 기다립니다 (이전 9초 → 느린 회선에서 조회 실패 원인) */
    var timer = setTimeout(function () { if (ctl) { try { ctl.abort(); } catch (e) {} } }, 20000);
    var opts = { method: 'GET', cache: 'no-store' };
    if (ctl) opts.signal = ctl.signal;
    return fetch(full, opts).then(function (r) {
      clearTimeout(timer);
      if (!r.ok) {
        return r.text().then(function (t) {
          throw new Error('firebase ' + r.status + (t ? ' ' + t.slice(0, 120) : ''));
        });
      }
      return r.text().then(function (t) {
        if (!t) return null;
        try { return JSON.parse(t); } catch (e) {
          if (t.trim() === 'null') return null;
          throw new Error('firebase 응답을 해석하지 못했어요');
        }
      });
    }, function (err) {
      clearTimeout(timer);
      throw err;
    });
  }
  /** ⚡ v208 — 조건부 GET: 이전 ETag 를 If-None-Match 로 보내 바뀌지 않았으면 304(본문 없음).
   *  반환 { notModified:true, etag, data:undefined } 또는 { notModified:false, etag, data } */
  function getConditional(path, etag) {
    if (guardBlocked()) return Promise.reject(new Error('HOST_LOCKED'));
    var headers = { 'X-Firebase-ETag': 'true' };
    if (etag) headers['If-None-Match'] = etag;
    var ctl = null;
    try { if (typeof AbortController !== 'undefined') ctl = new AbortController(); } catch (e) { ctl = null; }
    var opts = { method: 'GET', headers: headers, cache: 'no-store' };
    if (ctl) opts.signal = ctl.signal;
    var timer = setTimeout(function () { if (ctl) { try { ctl.abort(); } catch (e) {} } }, 20000);
    return fetch(url(path), opts).then(function (r) {
      clearTimeout(timer);
      if (r.status === 304) {
        return { notModified: true, etag: (r.headers && r.headers.get) ? (r.headers.get('ETag') || etag) : etag, data: undefined };
      }
      if (!r.ok) {
        return r.text().then(function (t) {
          var e = new Error('firebase ' + r.status + ' ' + (r.statusText || '') + (t ? ' ' + t.slice(0, 160) : ''));
          e.status = r.status; throw e;
        });
      }
      return r.text().then(function (t) {
        var val = null;
        if (t) {
          try { val = JSON.parse(t); } catch (e) {
            if (t.trim() === 'null') val = null; else throw new Error('firebase 응답을 해석하지 못했어요');
          }
        }
        return { notModified: false, etag: (r.headers && r.headers.get) ? r.headers.get('ETag') : null, data: val };
      });
    }, function (err) { clearTimeout(timer); throw err; });
  }

  function put(path, val) {
    clearInflightForWrite();
    return request(path, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(val)
    });
  }
  function patch(path, val) {
    clearInflightForWrite();
    return request(path, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(val)
    });
  }
  function post(path, val) {
    clearInflightForWrite();
    return request(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(val)
    });
  }
  function del(path) { clearInflightForWrite(); return request(path, { method: 'DELETE' }); }

  /* ── users ── */
  function loadUser(id) { return get('/users/' + enc(id)); }
  function saveUser(id, obj) { return put('/users/' + enc(id), obj); }
  function patchUser(id, obj) { return patch('/users/' + enc(id), obj); }
  function loadUsers() { return get('/users'); }
  function loadFriends(id) { return get('/users/' + enc(id) + '/friends'); }

  /** 진행도(state) 전체 교체 — 배열이 줄어들 때도 안전하도록 PUT 사용
   *  🛡️ v207 — ETag 조건부 저장: etag 가 있으면 If-Match 로 보내, 그 사이 다른 기기/탭이
   *  state 를 바꿨을 때(412) 낡은 상태로 서버를 덮어쓰지 않고 충돌을 감지합니다.
   *  반환: { data, etag, status } (서버가 새 ETag 를 돌려주면 다음 저장에 그대로 사용) */
  function putState(id, state, etag) {
    var headers = { 'Content-Type': 'application/json', 'X-Firebase-ETag': 'true' };
    if (etag) headers['If-Match'] = etag;
    return request('/users/' + enc(id) + '/state', {
      method: 'PUT', headers: headers, body: JSON.stringify(state)
    }, false, false, true);
  }
  /** state 노드와 그 ETag 를 함께 GET — 로그인/부팅 시 서버 최신 상태와 조건부 저장 기준을 잡습니다 */
  function loadStateWithEtag(id) {
    return request('/users/' + enc(id) + '/state', {
      method: 'GET', headers: { 'X-Firebase-ETag': 'true' }
    }, false, false, true);
  }
  /** 탭을 닫는 순간에도 저장이 빠지지 않도록 keepalive 로 전송 — etag 가 있으면 If-Match 로만 저장 */
  function putStateKeepalive(id, state, etag) {
    if (guardBlocked()) return Promise.resolve();
    try {
      var headers = { 'Content-Type': 'application/json' };
      if (etag) headers['If-Match'] = etag;
      return fetch(url('/users/' + enc(id) + '/state'), {
        method: 'PUT',
        headers: headers,
        body: JSON.stringify(state),
        keepalive: true
      }).catch(function () {});
    } catch (e) { return Promise.resolve(); }
  }
  function addFriend(meId, friendId, info) {
    return put('/users/' + enc(meId) + '/friends/' + enc(friendId), info);
  }
  function removeFriend(meId, friendId) {
    return del('/users/' + enc(meId) + '/friends/' + enc(friendId));
  }

  /* ── friendRequests ── */
  function loadRequests() { return get('/friendRequests'); }
  function sendRequest(toId, fromId, req) {
    return put('/friendRequests/' + enc(toId) + '/' + enc(fromId), req);
  }
  function removeRequest(toId, fromId) {
    return del('/friendRequests/' + enc(toId) + '/' + enc(fromId));
  }

  /* ── brags ── */
  function loadBrags() { return get('/brags'); }
  function addBrag(brag) { return post('/brags', brag); }
  function removeBrag(key) { return del('/brags/' + enc(key)); }
  function setReaction(key, type, uid, val) {
    return put('/brags/' + enc(key) + '/' + enc(type) + '/' + enc(uid), val);
  }
  function clearReaction(key, type, uid) {
    return del('/brags/' + enc(key) + '/' + enc(type) + '/' + enc(uid));
  }

  /* ── mails (📬 우편함 — 관리자 전체/개별 선물·메시지) ── */
  function loadMails() { return get('/mails'); }
  function loadMail(id) { return get('/mails/' + enc(id)); }
  function saveMail(id, rec) { return put('/mails/' + enc(id), rec); }
  function deleteMail(id) { return del('/mails/' + enc(id)); }

  /* ── 📬 우편 수령 원장 (/users/{uid}/mailState) ──────────────────────
   *  · 유저 state 는 통째로 PUT 되므로, 다른 기기의 오래된 state 가 덮어쓰면 우편 수령 기록이 사라져
   *    같은 우편을 다시 받을 수 있었습니다. 수령·읽음·알림 기록을 **키 단위 노드**에 따로 남겨
   *    통째 저장으로는 지워지지 않게 하고, 수령 전에 이 원장을 먼저 확인합니다. */
  function loadMailLedger(uid) { return get('/users/' + enc(uid) + '/mailState'); }
  function loadMailLedgerKey(uid, kind, id) { return get('/users/' + enc(uid) + '/mailState/' + enc(kind) + '/' + enc(id)); }
  function patchMailLedger(uid, kind, map) { return patch('/users/' + enc(uid) + '/mailState/' + enc(kind), map || {}); }

  /* ── 📣 운영 통보 (/notices/{uid}) — 관리자 → 특정 유저, 계정 state 밖에 저장 ── */
  function loadNotices(uid) { return get('/notices/' + enc(uid)); }
  function clearNotice(uid, id) { return del('/notices/' + enc(uid) + '/' + enc(id)); }

  /* ── customCards (관리자 새 카드 추가) ── */
  function loadCustomCards() { return get('/customCards'); }
  function saveCustomCard(id, rec) { return put('/customCards/' + enc(id), rec); }
  function deleteCustomCard(id) { return del('/customCards/' + enc(id)); }

  /* ── codes (충전 코드) ── */
  function loadCodes() { return get('/codes'); }
  function loadCode(code) { return get('/codes/' + enc(code)); }
  function saveCode(code, rec) { return put('/codes/' + enc(code), rec); }
  function patchCode(code, obj) { return patch('/codes/' + enc(code), obj); }
  function deleteCode(code) { return del('/codes/' + enc(code)); }

  window.GachaFB = {
    BASE: BASE,
    hostAllowed: HOST.allowed && !EMBEDDED, hostName: HOST.host, guardBlocked: guardBlocked,
    get: get, getQuery: getQuery, getConditional: getConditional, put: put, patch: patch, post: post, del: del,
    loadUser: loadUser, saveUser: saveUser, patchUser: patchUser, loadUsers: loadUsers,
    loadFriends: loadFriends, putState: putState, loadStateWithEtag: loadStateWithEtag, putStateKeepalive: putStateKeepalive,
    addFriend: addFriend, removeFriend: removeFriend,
    loadRequests: loadRequests, sendRequest: sendRequest, removeRequest: removeRequest,
    loadBrags: loadBrags, addBrag: addBrag, removeBrag: removeBrag,
    setReaction: setReaction, clearReaction: clearReaction,
    loadCodes: loadCodes, loadCode: loadCode, saveCode: saveCode, patchCode: patchCode, deleteCode: deleteCode,
    loadMails: loadMails, loadMail: loadMail, saveMail: saveMail, deleteMail: deleteMail,
    loadMailLedger: loadMailLedger, loadMailLedgerKey: loadMailLedgerKey, patchMailLedger: patchMailLedger,
    loadNotices: loadNotices, clearNotice: clearNotice,
    loadCustomCards: loadCustomCards, saveCustomCard: saveCustomCard, deleteCustomCard: deleteCustomCard
  };
})();
