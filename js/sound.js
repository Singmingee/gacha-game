/* =============================================================================
 *  js/sound.js  ·  NEBULA GACHA 사운드 엔진 (v1 · Web Audio API 실시간 합성)
 * -----------------------------------------------------------------------------
 *  · 외부 오디오 파일 0개 — 모든 소리를 브라우저에서 즉시 합성 (0ms 지연)
 *  · 브라우저 자동재생 정책: 첫 클릭/터치/키 입력에서 AudioContext 잠금 해제(resume)
 *  · 상단 네비게이션 🔊 사운드 / 🔇 음소거 토글 — 상태는 localStorage 에 저장
 *
 *  window.Sound 공개 API
 *    Sound.summon.start({sssPlus, theme})  뽑기 웅장한 BGM (9초 빌드업 → 클라이맥스 루프)
 *    Sound.summon.ready()                  클라이맥스 터치 대기 진입 (일찍 도달해도 안전)
 *    Sound.summon.open()                   화면 터치 → 폭발적 팡파르 전환
 *    Sound.summon.stop(fade)               SKIP / 결과 닫기 → 부드러운 페이드아웃
 *    Sound.reveal.suspense()               SSS+ 뒷면 떨림 — 두근… 두근… 두근두근! + 상승 톤
 *    Sound.reveal.flip(grade)              3D 플립 — SSS+ 무지개 팡파르 + 반짝이는 차임
 *    Sound.reveal.card(grade)              일반 카드 공개 — 등급별 차임
 *    Sound.battle.attack/guard/counter/special/charge/wall/damage/win/lose/start
 *    Sound.uno.play(card)/draw/shout/win/lose/result(isHumanWin)
 *    Sound.pv.start/cue/stop              신규 픽업 PV — 드론 · 라이저 · 임팩트 · 크리스탈 화음
 *    Sound.ui(kind)                        tap · banner · tab · open · close · on · off
 *    Sound.setMuted(bool) · Sound.toggle() · Sound.isMuted() · Sound.status()
 * ========================================================================== */
(function () {
  'use strict';

  /* 🔇 음소거 키 v2 — 예전 v1 키는 버전업과 함께 1회 초기화합니다.
     (이전 버전에서 남은 '1' 값 때문에 사이트 전체가 무음으로 굳는 문제 방지) */
  var LS_MUTED = 'nebulaGacha.sound.muted.v2';
  var LS_MUTED_OLD = 'nebulaGacha.sound.muted.v1';

  var ctx = null;
  var master = null, limiter = null, musicBus = null, sfxBus = null, reverb = null, noiseBuf = null;
  var analyser = null, meterData = null;
  var muted = readMuted();

  /* 🎚️ 세부 볼륨 믹서 (v4.02) — 마스터 · 배경음악 · 뽑기 연출 · 전투 · UI
     · 카테고리마다 dry 버스(catIn)와 리버브 센드 버스(catWet)를 따로 두어
       볼륨을 0으로 내리면 잔향까지 정확히 사라지고 다른 소리는 그대로 들립니다.
     · 상태는 localStorage 에 저장 — 기기·새로고침과 무관하게 유지 */
  var LS_MIX = 'nebulaGacha.sound.mix.v1';
  var MIX_CATS = ['master', 'bgm', 'gacha', 'battle', 'ui'];
  var mix = readMix();
  var catIn = null, catWet = null;      // 카테고리 게인 노드 (ensure() 에서 생성)
  var curCat = 'ui';                    // 지금 재생 중인 소리의 카테고리 (기본 UI)
  function defaultMix() {
    var o = {};
    MIX_CATS.forEach(function (k) { o[k] = { on: true, v: 1 }; });
    return o;
  }
  function readMix() {
    var base = defaultMix();
    try {
      var raw = localStorage.getItem(LS_MIX);
      if (!raw) return base;
      var got = JSON.parse(raw);
      MIX_CATS.forEach(function (k) {
        var g = got && got[k];
        if (!g) return;
        if (typeof g.on === 'boolean') base[k].on = g.on;
        var v = Number(g.v);
        if (isFinite(v)) base[k].v = Math.max(0, Math.min(1, v));
      });
    } catch (e) {}
    return base;
  }
  function writeMix() { try { localStorage.setItem(LS_MIX, JSON.stringify(mix)); } catch (e) {} }
  /** 카테고리의 실제 게인 (음소거·OFF·0% 면 0) */
  function mixGainOf(cat) {
    if (muted) return 0;
    if (cat === 'master') return mix.master.on ? mix.master.v : 0;
    var m = mix[cat] || { on: true, v: 1 };
    if (!m.on || m.v <= 0) return 0;
    return m.v;
  }
  function setNodeGain(node, v) {
    if (!node || !ctx) return;
    try {
      var t = ctx.currentTime;
      node.gain.cancelScheduledValues(t);
      node.gain.setValueAtTime(Math.max(0.0001, node.gain.value), t);
      node.gain.linearRampToValueAtTime(Math.max(0.0001, v), t + 0.12);
    } catch (e) { try { node.gain.value = Math.max(0.0001, v); } catch (e2) {} }
  }
  /** 카테고리 볼륨을 실제 그래프에 반영 */
  function applyMix(cat) {
    if (cat === 'master' || cat === 'all') {
      setNodeGain(master, mixGainOf('master'));
    }
    (cat === 'all' ? MIX_CATS.filter(function (k) { return k !== 'master'; }) : [cat]).forEach(function (k) {
      var g = mixGainOf(k);
      if (catIn && catIn[k]) setNodeGain(catIn[k], g);
      if (catWet && catWet[k]) setNodeGain(catWet[k], g);
    });
    try { specialAudioSync(); } catch (e) {}
    try { mainAudioSync(); } catch (e) {}
    try { homeAudioSync(); } catch (e) {}
  }
  function catBus(k) { return (catIn && catIn[k]) || sfxBus; }
  /** 어떤 버스 노드가 어느 카테고리인지 (명시 bus · 스코어 버스 포함) */
  function catOfBus(bus) {
    if (!bus) return curCat;
    if (catIn) { for (var k in catIn) { if (catIn[k] === bus) return k; } }
    return bus.__cat || curCat;
  }
  var unlocked = false;      // 오디오가 실제로 running 상태가 된 적이 있는가
  var score = null;          // 현재 뽑기 BGM 스코어
  var routeBus = null;       // 스케줄 중인 이벤트가 소리를 보낼 버스 (스코어/서스펜스 페이드용)
  var uiLast = 0;
  var pending = [];          // 잠금 해제 직후로 미뤄 둔 소리들 — running 이 되면 바로 재생
  var lastSoundError = '';
  var wakeTimer = 0;

  /* ── 작은 유틸 ─────────────────────────────────────────────────────── */
  function ep(v) { return v > 0.0001 ? v : 0.0001; }
  function readMuted() {
    try {
      var v = localStorage.getItem(LS_MUTED);
      if (v == null) {
        /* v1 시절 값은 믿지 않고 정리 (기본은 소리 켜짐) */
        try { localStorage.removeItem(LS_MUTED_OLD); } catch (e2) {}
        return false;
      }
      return v === '1';
    } catch (e) { return false; }
  }
  function writeMuted(v) { try { localStorage.setItem(LS_MUTED, v ? '1' : '0'); } catch (e) {} }
  function gainNode(v) { var g = ctx.createGain(); g.gain.value = v == null ? 1 : v; return g; }
  function osc(type, f) { var o = ctx.createOscillator(); o.type = type || 'sine'; o.frequency.value = f; return o; }
  function bq(type, f, q) {
    var b = ctx.createBiquadFilter();
    b.type = type; b.frequency.value = f;
    if (q != null) b.Q.value = q;
    return b;
  }
  function busOf(o) { return (o && o.bus) || routeBus || catBus(curCat); }
  function noteError(e) {
    lastSoundError = String((e && e.message) || e);
    try { if (window.console && console.warn) console.warn('[Sound]', e); } catch (e2) {}
  }

  /* ═══════════════════════════════════════════════════════════════════════
   *  🎚️ 채널 · 보이스 관리 (v187) — 연속 스킵·연타에도 소리가 깨지지 않게
   * ---------------------------------------------------------------------
   *  · 모든 음원(오실레이터 · 노이즈 버퍼)은 만들어지는 순간 채널 레지스트리에
   *    등록되고, 재생이 끝나면 onended 에서 스스로 빠지며 disconnect 됩니다.
   *  · 채널 — warp(뽑기 연출) · battle(전투) · ui(화면) · bgm(배경음악)
   *  · 채널마다 동시 발음 '이벤트'(play() 1회) 상한과 노드 상한을 두어, 스킵을
   *    초당 수십 번 눌러도 Web Audio 그래프가 무한정 불어나지 않습니다.
   *  · Sound.cancelChannel('warp') — 스킵 · 새 뽑기 시작 때 진행 중인 타이머와
   *    노드를 15ms 페이드로 즉시 정리합니다 (찌지직 끊김 없이).
   * ==================================================================== */
  var CHANNELS = ['warp', 'battle', 'ui', 'bgm'];
  var chVoices = {}, chEvents = {}, chTimers = {};
  var curCh = 'ui';            // 지금 만들고 있는 소리의 채널
  var curKey = '';             // 지금 만들고 있는 소리의 이름 (연타 쿨다운 키)
  var curEvt = null;           // 지금 재생 중인 발음 이벤트
  var schedScore = false;      // 🎬 v201 — 시네마틱 스코어를 미래 시각으로 대량 예약하는 중 (보이스 상한 정리 제외)
  var lastFire = {};           // key → ctx.currentTime (최소 간격)
  var MAX_EVENTS = 12;         // 채널별 동시 발음 이벤트 상한 (초과 시 가장 오래된 것 정리)
  var MAX_VOICES = 72;         // 채널별 동시 활성 노드 하드 상한
  var DEBOUNCE_MS = 35;        // 같은 효과음 최소 간격 (초고속 연타 방지)
  CHANNELS.forEach(function (k) { chVoices[k] = []; chEvents[k] = []; chTimers[k] = []; });
  function chList(map, ch) { return map[ch] || (map[ch] = []); }

  /** 채널 타이머 — 취소 시 함께 정리합니다. kind:'play' 는 버리고, 'stop'(노드 해제)은 즉시 실행 */
  function later(fn, ms, ch, kind) {
    var rec = { id: 0, ch: ch || curCh, kind: kind || 'play', fn: fn };
    rec.id = setTimeout(function () {
      var a = chList(chTimers, rec.ch);
      var i = a.indexOf(rec);
      if (i >= 0) a.splice(i, 1);
      try { fn(); } catch (e) { noteError(e); }
    }, ms);
    chList(chTimers, rec.ch).push(rec);
    return rec;
  }

  /** 음원 하나를 15ms 페이드로 끝냅니다 (딸깍 소리 없이) */
  function killVoice(rec, fade) {
    if (!rec || !ctx) return;
    var t = ctx.currentTime;
    var f = Math.max(0.005, fade == null ? 0.015 : fade);
    if (rec.amp) {
      try {
        var g = rec.amp.gain;
        g.cancelScheduledValues(t);
        g.setValueAtTime(Math.max(0.0001, g.value), t);
        g.exponentialRampToValueAtTime(0.0001, t + f);
      } catch (e) {}
    }
    try { rec.src.stop(t + f); } catch (e) {}
  }

  /** 음원 등록 — 재생이 끝나면 레지스트리에서 빠지고 연결도 확실히 해제됩니다 */
  function trackSrc(src, amp, ch) {
    if (!src || !ctx) return null;
    ch = ch || curCh;
    var rec = { src: src, amp: amp || null, ch: ch, at: ctx.currentTime, ev: curEvt, keep: schedScore, dead: false };
    var list = chList(chVoices, ch);
    list.push(rec);
    if (curEvt && curEvt.srcs) curEvt.srcs.push(rec);
    try {
      src.onended = function () {
        try { src.onended = null; } catch (e) {}
        var i = list.indexOf(rec);
        if (i >= 0) list.splice(i, 1);
        if (rec.ev && rec.ev.srcs) {
          var k = rec.ev.srcs.indexOf(rec);
          if (k >= 0) rec.ev.srcs.splice(k, 1);
        }
        try { src.disconnect(); } catch (e) {}
        if (amp) { try { amp.disconnect(); } catch (e) {} }
      };
    } catch (e) {}
    /* 🐛 v201 — 하드 상한은 '연타로 쌓인 짧은 효과음'만 정리합니다.
       시네마틱 스코어(schedScore)처럼 한 번에 미래 시각으로 대량 예약되는 음원까지
       정리하면 예약 즉시 stop 되어 소리가 통째로 사라집니다(플립 '펑!' 무음의 원인).
       keep 음원은 상한에서 제외하고, 이미 정리한 음원을 다시 죽이지도 않습니다. */
    if (!rec.keep) {
      var live = 0;
      for (var k = 0; k < list.length; k++) if (!list[k].keep && !list[k].dead) live++;
      var over = live - MAX_VOICES;
      for (var n = 0; n < list.length && over > 0; n++) {
        var oldRec = list[n];
        if (oldRec.keep || oldRec.dead) continue;
        oldRec.dead = true;
        killVoice(oldRec, 0.02);
        over--;
      }
    }
    return rec;
  }

  /** 발음 이벤트(play() 1회) 시작 · 종료 — 채널별 동시 발음 상한 관리 */
  function beginEvent(key, ch) {
    if (!ctx) return null;
    ch = ch || curCh;
    var ev = { ch: ch, key: key || '', srcs: [], at: ctx.currentTime };
    var list = chList(chEvents, ch);
    for (var i = list.length - 1; i >= 0; i--) { if (!list[i].srcs.length) list.splice(i, 1); }
    list.push(ev);
    while (list.length > MAX_EVENTS) cancelEvent(list.shift(), 0.02);
    curEvt = ev;
    return ev;
  }
  function endEvent() { curEvt = null; }
  function cancelEvent(ev, fade) {
    if (!ev || !ev.srcs) return;
    var srcs = ev.srcs.slice();
    for (var i = 0; i < srcs.length; i++) killVoice(srcs[i], fade);
  }

  /** 🛑 채널 전체 정리 — 진행 중인 타이머 · 이벤트 · 노드를 한 번에 끊습니다 */
  function cancelChannel(ch, fade) {
    ch = ch || 'warp';
    var f = fade == null ? 0.015 : fade;
    /* ① 먼저 예약된 타이머를 정리합니다. 'stop'(노드 해제) 타이머는 즉시 실행해
     *    누수가 없게 하고, 소리를 내는 타이머는 버립니다.
     *    (그룹 페이드아웃 타이머보다 먼저 비워야 디스커넥트가 페이드보다 앞서지 않습니다) */
    var timers = chList(chTimers, ch).slice();
    chTimers[ch] = [];
    timers.forEach(function (rec) {
      clearTimeout(rec.id);
      if (rec.kind === 'stop') { try { rec.fn(); } catch (e) {} }
    });
    /* ② 진행 중인 연주체(스코어 · 앰비언트 · 서스펜스 · PV · BGM) 정지 */
    if (ch === 'warp') {
      if (score) { try { score.stop(f); } catch (e) {} score = null; }
      try { ambienceStop(f); } catch (e) {}
      try { suspenseStop(f); } catch (e) {}
      try { pvStop(f); } catch (e) {}
      try { ssspCineStop(f); } catch (e) {}
    } else if (ch === 'bgm') {
      var kw = BGM.warp.want, kt = BGM.title.want, ks = BGM.special.want, kc = BGM.cw.want, kh = BGM.hl.want;
      try { bgmStop('warp', f); } catch (e) {}
      try { bgmStop('title', f); } catch (e) {}
      try { specialBgmStop(f); } catch (e) {}
      try { bgmStop('cw', f); } catch (e) {}
      try { bgmStop('hl', f); } catch (e) {}
      BGM.warp.want = kw; BGM.title.want = kt; BGM.special.want = ks; BGM.cw.want = kc; BGM.hl.want = kh;
    }
    /* ③ 이벤트 · 음원 — 하나씩 15ms 페이드로 끓고 stop() */
    var evs = chList(chEvents, ch).slice();
    chEvents[ch] = [];
    evs.forEach(function (ev) { cancelEvent(ev, f); });
    var vs = chList(chVoices, ch).slice();
    for (var i = 0; i < vs.length; i++) killVoice(vs[i], f);
    if (curEvt && curEvt.ch === ch) curEvt = null;
    return vs.length;
  }

  /* 🎧 iOS 오디오 깨우기 — <audio> 무한 루프를 쓰지 않습니다.
   *  예전에는 무음 WAV 를 loop 재생해 사파리를 '미디어 재생' 채널로 올렸는데,
   *  그 방식이 iOS 의 Now Playing 주도권을 가져가 **사용자가 듣던 Apple Music · Spotify 를
   *  일시정지**시켰습니다. 이제는 Web Audio(AudioContext) + audioSession 'ambient' 만 사용해
   *  다른 앱의 음악과 자연스럽게 섞여 재생됩니다. */
  function unlockMediaChannel() {
    ensureAudioSession();
    if (!ctx) ensure();
    if (!ctx) return false;
    if (ctx.state !== 'running') tryResume();
    return true;
  }

  /* iOS 17+ 오디오 세션 — 'ambient' 로 두면 다른 앱(Apple Music · Spotify)의 음악을
   *  멈추지 않고 그 위에 효과음/BGM 이 섞여 재생됩니다. ('playback' 은 Now Playing 을
   *  빼앗아 사용자의 노래를 일시정지시키므로 사용하지 않습니다.) */
  function ensureAudioSession() {
    try {
      var ses = navigator.audioSession;
      if (ses && ses.type !== 'ambient') ses.type = 'ambient';
    } catch (e) {}
  }

  /* ADSR — attack → hold → exponential release */
  function ampEnv(g, t, peak, attack, hold, release) {
    var at = t + Math.max(0.001, attack == null ? 0.006 : attack);
    var ht = at + Math.max(0.001, hold == null ? 0.02 : hold);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(ep(peak), at);
    g.gain.setValueAtTime(ep(peak), ht);
    g.gain.exponentialRampToValueAtTime(0.0001, ht + Math.max(0.02, release == null ? 0.2 : release));
  }

  /* 출력 연결 — 버스 + (선택) 리버브 센드 + (선택) 패닝 */
  function out(g, o) {
    o = o || {};
    var node = g;
    if (o.pan != null && ctx.createStereoPanner) {
      var p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, o.pan));
      node.connect(p); node = p;
    }
    var bus = busOf(o);
    node.connect(bus);
    if (o.wet) {
      var s = gainNode(o.wet);
      node.connect(s);
      /* 센드도 같은 카테고리의 wet 버스를 거칩니다 — 카테고리 볼륨 0이면 잔향까지 사라짐 */
      var wn = (catWet && catWet[catOfBus(bus)]) || reverb;
      s.connect(wn);
    }
  }

  /* ── 컨텍스트 준비 ─────────────────────────────────────────────────── */
  function makeNoise(sec) {
    var n = Math.floor(ctx.sampleRate * sec);
    var b = ctx.createBuffer(1, n, ctx.sampleRate);
    var d = b.getChannelData(0);
    for (var i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }
  function makeIR(sec, pow) {
    var n = Math.floor(ctx.sampleRate * sec);
    var b = ctx.createBuffer(2, n, ctx.sampleRate);
    var pre = Math.floor(ctx.sampleRate * 0.02);
    for (var c = 0; c < 2; c++) {
      var d = b.getChannelData(c);
      for (var i = 0; i < n; i++) {
        if (i < pre) { d[i] = 0; continue; }
        var k = (i - pre) / (n - pre);
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - k, pow);
      }
    }
    return b;
  }

  /* 대기 중인 소리 비우기 — AudioContext 가 running 이 된 순간 전부 실제 재생 */
  function flushPending() {
    if (!ctx || ctx.state !== 'running' || !pending.length) return;
    var list = pending; pending = [];
    for (var i = 0; i < list.length; i++) {
      try { list[i](ctx.currentTime); } catch (e) { noteError(e); }
    }
  }

  function onCtxState() {
    if (!ctx) return;
    if (ctx.state === 'running') {
      if (!unlocked) { unlocked = true; updateToggle(); }
      flushPending();
      if (!muted) {
        if (BGM.title.want && !BGM.title.inst) { try { titleBgmStart(); } catch (e) {} }
        if (BGM.home.want && !BGM.home.inst) { try { homeBgmStart(); } catch (e) {} }
        if (BGM.warp.want && !BGM.warp.inst) { try { mainBgmStart(); } catch (e) {} }
        if (BGM.special.want && !BGM.special.inst) { try { specialBgmStart(); } catch (e) {} }
        if (BGM.cw.want && !BGM.cw.inst) { try { bgmStart('cw'); } catch (e) {} }
        if (BGM.hl.want && !BGM.hl.inst) { try { bgmStart('hl'); } catch (e) {} }
      }
    }
  }

  /* resume 시도 — state 가 바뀌면 onCtxState 가 이어 받습니다 (iOS Safari 는 비동기로 풀림) */
  function tryResume() {
    if (!ctx) return;
    ensureAudioSession();
    if (ctx.state === 'running') { onCtxState(); return; }
    if (ctx.state === 'closed') return;
    try {
      var p = ctx.resume();
      if (p && p.then) { p.then(onCtxState).catch(function () {}); }
    } catch (e) {}
  }

  function ensure() {
    ensureAudioSession();
    /* iOS 가 메모리 압박 등으로 컨텍스트를 닫아 버린 경우 — 그래프를 새로 만들어 이어서 재생 */
    if (ctx && ctx.state === 'closed') {
      try {
        if (score) score.ended = true;
        if (amb) amb.ended = true;
        if (BGM.warp.inst) BGM.warp.inst.ended = true;
        if (BGM.title.inst) BGM.title.inst.ended = true;
        if (BGM.special.inst) BGM.special.inst.ended = true;
        if (BGM.cw.inst) BGM.cw.inst.ended = true;
        if (BGM.hl.inst) BGM.hl.inst.ended = true;
      } catch (e) {}
      score = null; amb = null; suspBus = null;
      BGM.warp.inst = null; BGM.title.inst = null; BGM.special.inst = null; BGM.cw.inst = null; BGM.hl.inst = null;
      ctx = null; master = null; limiter = null; musicBus = null; sfxBus = null; reverb = null; noiseBuf = null; catIn = null; catWet = null;
      analyser = null; meterData = null; unlocked = false;
      /* 새 컨텍스트에는 이전 그래프의 레지스트리가 의미 없습니다 — 비우고 시작 */
      CHANNELS.forEach(function (k) { chVoices[k] = []; chEvents[k] = []; chTimers[k] = []; });
      curEvt = null;
    }
    if (!ctx) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try { ctx = new AC(); } catch (e) { ctx = null; noteError(e); return null; }

      try {
        /* 🎛️ 글루 컴프레서 — 여러 악기를 하나로 묶어 주는 부드러운 컴프레션 */
        var comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -16; comp.knee.value = 18; comp.ratio.value = 3.8;
        comp.attack.value = 0.003; comp.release.value = 0.22;
        /* 🛡️ 마스터 리미터 (v187) — 연속 스킵으로 소리가 겹쳐도 출력 피크가
         *    0dBFS 를 넘지 않게 막는 마지막 방어선. 마스터 게인 뒤에 둡니다. */
        limiter = ctx.createDynamicsCompressor();
        limiter.threshold.value = -7; limiter.knee.value = 4; limiter.ratio.value = 16;
        limiter.attack.value = 0.001; limiter.release.value = 0.08;

        master = gainNode(mixGainOf('master') || 0.0001);
        musicBus = gainNode(0.8); musicBus.__cat = 'bgm';
        sfxBus = gainNode(1); sfxBus.__cat = 'gacha';
        catIn = {}; catWet = {};
        MIX_CATS.forEach(function (k) {
          if (k === 'master') return;
          catIn[k] = gainNode(mixGainOf(k));
          catWet[k] = gainNode(mixGainOf(k));
        });
        reverb = ctx.createConvolver();
        reverb.buffer = makeIR(2.6, 2.7);
        var wet = gainNode(0.62);

        /* 📊 미터는 마스터(출력) 뒤에 둡니다 — destination 으로 나가는 실제 신호의 RMS */
        analyser = ctx.createAnalyser();
        analyser.fftSize = 1024;
        meterData = new Float32Array(analyser.fftSize);

        musicBus.connect(catIn.bgm);
        sfxBus.connect(catIn.gacha);
        for (var ck in catIn) { catIn[ck].connect(comp); catWet[ck].connect(reverb); }
        reverb.connect(wet); wet.connect(comp);
        comp.connect(master);
        master.connect(limiter);
        limiter.connect(analyser);
        analyser.connect(ctx.destination);

        noiseBuf = makeNoise(2);

        if ('onstatechange' in ctx) ctx.onstatechange = function () { try { onCtxState(); } catch (e) {} };
      } catch (e) { noteError(e); }
    }
    if (ctx.state !== 'running') tryResume();
    else { if (!unlocked) unlocked = true; if (pending.length) flushPending(); }
    updateToggle();
    return ctx;
  }

  /** 첫 사용자 제스처에서 잠금 해제 — iOS/iPadOS Safari · PWA(standalone) 대응
   *  · 제스처 안에서 AudioContext 를 동기 생성하고 resume()
   *  · 무음 1샘플 버퍼를 재생해 "재생 허용" 상태로 확정
   *  · resume() 는 iOS 에서 비동기로 풀리므로, 완료 후 대기 중인 소리/BGM 을 켭니다
   * ------------------------------------------------------------------ */
  function wake() {
    ensureAudioSession();
    if (!ctx) return;
    tryResume();
  }

  function afterGestureResume() {
    try { specialResumeIfWanted(); } catch (e) {}
    try { mainBgmGestureKick(); } catch (e) {}
    if (!ctx || muted) return;
    if (ctx.state !== 'running') return;
    unlocked = true;
    if (BGM.title.want && !BGM.title.inst) { try { titleBgmStart(); } catch (e) {} }
    if (BGM.home.want && !BGM.home.inst) { try { homeBgmStart(); } catch (e) {} }
    if (BGM.warp.want && !BGM.warp.inst) { try { mainBgmStart(); } catch (e) {} }
    if (BGM.special.want && !BGM.special.inst) { try { specialBgmStart(); } catch (e) {} }
    flushPending();
  }

  function unlock() {
    /* 🎵 v210 — 제스처 안에서 메인 BGM <audio>.play() 를 동기 호출 (iOS/iPadOS 자동재생 잠금 해제) */
    try { mainBgmGestureKick(); } catch (e) {}
    /* 제스처 안에서 <audio> 무음 재생 → iOS 미디어 채널 확보 (무음 스위치 무시) */
    unlockMediaChannel();
    if (muted) { ensure(); return; }
    var c = ensure();
    if (!c) return;
    ensureAudioSession();
    /* 무음 1샘플 버퍼 재생 — iOS 에서 "이 페이지는 오디오 재생 허용" 확정 */
    try {
      var b = c.createBuffer(1, 1, c.sampleRate || 44100);
      var s = c.createBufferSource();
      s.buffer = b;
      s.connect(c.destination);
      s.start(0);
      if (s.stop) s.stop((c.currentTime || 0) + 0.001);
    } catch (e) {}
    if (c.state === 'running') { afterGestureResume(); return; }
    try {
      var p = c.resume();
      if (p && p.then) p.then(afterGestureResume).catch(function () {});
    } catch (e) {}
    /* statechange 이벤트가 오지 않는 경우를 대비해 짧게 몇 번 더 확인 */
    clearTimeout(wakeTimer);
    wakeTimer = setTimeout(function () {
      if (!ctx) return;
      if (ctx.state !== 'running') { tryResume(); }
      afterGestureResume();
      if (ctx.state !== 'running') wakeTimer = setTimeout(afterGestureResume, 180);
    }, 60);
  }
  /* iOS 는 제스처 종류를 가리므로 손가락 시작·끝, 마우스, 키, 클릭을 모두 잡습니다 (capture) */
  ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'mousedown', 'keydown', 'click'].forEach(function (ev) {
    try { window.addEventListener(ev, unlock, { capture: true, passive: true }); } catch (e) { window.addEventListener(ev, unlock, true); }
  });
  /* 🎵 v210 — 메인 BGM 자동재생이 막혔을 때 다음 첫 제스처에서 반드시 다시 재생 (1회성 재시도 포함) */
  ['pointerdown', 'touchstart', 'touchend', 'mousedown', 'keydown', 'click'].forEach(function (ev) {
    try { window.addEventListener(ev, mainBgmGestureKick, { capture: true, passive: true }); } catch (e) { window.addEventListener(ev, mainBgmGestureKick, true); }
  });
  /* 앱이 백그라운드에 있다 돌아오면 iOS 가 컨텍스트를 suspend(interrupted) 시킵니다 — 돌아오자마자 다시 깨웁니다 */
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { suspendAll(); return; }      // 🚫 백그라운드에서는 절대 소리 없음
    ensureAudioSession();
    try { specialResumeIfWanted(); } catch (e) {}
    if (!ctx) return;
    setNodeGain(master, mixGainOf('master'));      // 백그라운드에서 닫아 둔 마스터 복구
    if (muted) return;
    if (ctx.state !== 'running') tryResume();
    afterGestureResume();
  });
  window.addEventListener('pagehide', suspendAll);
  window.addEventListener('beforeunload', suspendAll);
  window.addEventListener('focus', wake);
  window.addEventListener('pageshow', wake);
  window.addEventListener('pointerdown', function () { ensureAudioSession(); if (ctx && ctx.state !== 'running') tryResume(); }, true);
  /* 페이지 로드 시점에도 audioSession 타입을 미리 지정 */
  ensureAudioSession();

  /** 🚫 창을 가리거나 닫으면 소리를 완전히 멈춥니다 — 백그라운드 재생 금지
   *  · 진행 중인 뽑기 BGM · 앰비언트 · 타이틀/도약/스페셜 BGM 을 모두 정지하고
   *    AudioContext 를 suspend 합니다 (재생 의사(want)는 기억).
   *  · 다시 창으로 돌아오면 음소거가 아닐 때만 resume + 원래 BGM 복귀. */
  function suspendAll() {
    try { if (score) { score.stop(0.1); } } catch (e) {}
    try { ambienceStop(0.1); } catch (e) {}
    try { pvStop(0.08); } catch (e) {}
    /* 🛑 창을 가릴 때 진행 중인 뽑기 연출음도 함께 정리 (복귀 시 겹쳐 터지지 않게) */
    try { cancelChannel('warp', 0.05); } catch (e) {}
    var kw = BGM.warp.want, kt = BGM.title.want, khw = BGM.home.want, ks = BGM.special.want, kc = BGM.cw.want, kh = BGM.hl.want;
    try { titleAudioStop(0.1); } catch (e) {}
    try { titleBgmStop(0.1); } catch (e) {}
    try { homeBgmStop(0.1); } catch (e) {}
    try { specialBgmStop(0.1); } catch (e) {}
    try { bgmStop('cw', 0.1); } catch (e) {}
    try { bgmStop('hl', 0.1); } catch (e) {}
    BGM.warp.want = kw; BGM.title.want = kt; BGM.home.want = khw; BGM.special.want = ks; BGM.cw.want = kc; BGM.hl.want = kh;
    try { if (suspBus) { suspBus.disconnect(); suspBus = null; } } catch (e) {}
    if (ctx && (ctx.state === 'running' || ctx.state === 'suspended')) {
      try { ctx.suspend(); } catch (e) {}
    }
  }

  /* ── 기본 악기 ─────────────────────────────────────────────────────── */
  /* 단일 톤 — 글라이드 · 필터 · 비브라토 지원 */
  function tone(o) {
    if (!ctx) return;
    var t = o.t, dur = o.dur || 0.3;
    var attack = o.attack == null ? 0.006 : o.attack;
    var hold = o.hold == null ? 0.012 : o.hold;
    var release = o.release == null ? dur : o.release;

    var g = gainNode(0);
    var src = osc(o.type || 'sine', o.f);
    src.frequency.setValueAtTime(Math.max(1, o.f), t);
    if (o.f2) src.frequency.exponentialRampToValueAtTime(Math.max(1, o.f2), t + (o.glide || Math.max(0.02, dur)));
    if (o.detune) src.detune.setValueAtTime(o.detune, t);

    var node = src;
    if (o.lp) {
      var f = bq('lowpass', o.lp, o.q == null ? 0.9 : o.q);
      if (o.lp2) f.frequency.exponentialRampToValueAtTime(Math.max(30, o.lp2), t + (o.glide || Math.max(0.05, dur)));
      node.connect(f); node = f;
    }
    if (o.hp) { var h = bq('highpass', o.hp, o.q); node.connect(h); node = h; }
    node.connect(g);

    ampEnv(g, t, o.gain == null ? 0.2 : o.gain, attack, hold, release);
    out(g, o);

    if (o.vib) {
      var lfo = osc('sine', o.vib.rate || 5);
      var lg = gainNode(o.vib.depth == null ? 4 : o.vib.depth);
      lfo.connect(lg); lg.connect(src.frequency);
      lfo.start(t); lfo.stop(t + attack + hold + release + 0.2);
      trackSrc(lfo, null);
    }
    trackSrc(src, g);
    src.start(t);
    src.stop(t + attack + hold + release + 0.15);
  }

  /* 노이즈 스웰/타격 — filter: lowpass|highpass|bandpass + 주파수 스윕 */
  function noise(o) {
    if (!ctx) return;
    var t = o.t, dur = o.dur || 0.2;
    var attack = o.attack == null ? 0.004 : o.attack;
    var hold = o.hold == null ? 0.008 : o.hold;
    var release = o.release == null ? dur : o.release;
    var src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;
    src.playbackRate.value = o.rate || 1;
    var node = src;
    if (o.filter) {
      var f = bq(o.filter, o.f || 1000, o.q == null ? 0.8 : o.q);
      if (o.f2) f.frequency.exponentialRampToValueAtTime(Math.max(30, o.f2), t + (o.glide || Math.max(0.03, dur)));
      node.connect(f); node = f;
    }
    var g = gainNode(0);
    node.connect(g);
    ampEnv(g, t, o.gain == null ? 0.15 : o.gain, attack, hold, release);
    out(g, o);
    trackSrc(src, g);
    try { src.start(t, Math.random() * 1.4); } catch (e) { src.start(t); }
    src.stop(t + attack + hold + release + 0.1);
  }

  /* FM 차임/벨 */
  function bell(t, f, v, dur, o) {
    if (!ctx) return;
    dur = dur || 1.6;
    o = o || {};
    var car = osc('sine', f);
    var mod = osc('sine', f * (o.ratio || 2.01));
    var mg = gainNode(0);
    mg.gain.setValueAtTime(f * (o.index || 1.6), t);
    mg.gain.exponentialRampToValueAtTime(f * 0.02, t + dur * 0.75);
    mod.connect(mg); mg.connect(car.frequency);

    var g = gainNode(0);
    car.connect(g);
    ampEnv(g, t, v == null ? 0.1 : v, 0.004, 0.02, dur);
    out(g, { wet: 0.55, bus: o.bus });
    trackSrc(car, g); trackSrc(mod, null);
    mod.start(t); mod.stop(t + dur + 0.2);
    car.start(t); car.stop(t + dur + 0.2);

    /* 반짝이는 배음 */
    tone({ t: t + 0.005, f: f * 2.76, dur: dur * 0.55, gain: (v == null ? 0.1 : v) * 0.22, type: 'sine', release: dur * 0.5, wet: 0.5, bus: o.bus });
  }

  /* 금관 — 톱니파 + 로우패스 스윕 */
  function brass(t, freqs, dur, v, o) {
    if (!ctx) return;
    o = o || {};
    var each = (v == null ? 0.14 : v) / Math.pow(Math.max(1, freqs.length), 0.62);
    freqs.forEach(function (f, i) {
      var g = gainNode(0);
      var src = osc('sawtooth', f);
      src.detune.setValueAtTime((i % 2 ? 5 : -5) + (Math.random() * 4 - 2), t);
      var lp = bq('lowpass', o.lp || 2200, 1.05);
      lp.frequency.setValueAtTime(o.lp || 2200, t);
      if (o.sweep) lp.frequency.exponentialRampToValueAtTime(Math.max(120, o.sweep), t + Math.min(1.2, dur * 0.7));
      src.connect(lp); lp.connect(g);
      ampEnv(g, t, each * (i === 0 ? 1.2 : 1), o.attack == null ? 0.03 : o.attack, o.hold == null ? 0.1 : o.hold, o.release == null ? dur : o.release);
      out(g, { wet: o.wet == null ? 0.42 : o.wet, bus: o.bus });
      trackSrc(src, g);
      src.start(t); src.stop(t + (o.attack || 0.03) + (o.hold || 0.1) + (o.release == null ? dur : o.release) + 0.2);
    });
  }

  /* 스트링/신스 패드 — 디튠 톱니 + 느린 어택 */
  function pad(t, freqs, dur, v, o) {
    if (!ctx) return;
    o = o || {};
    var each = (v == null ? 0.07 : v) / Math.pow(Math.max(1, freqs.length), 0.55);
    freqs.forEach(function (f, i) {
      [-6, 7].forEach(function (dt, k) {
        var g = gainNode(0);
        var src = osc(k ? 'sawtooth' : 'triangle', f);
        src.detune.setValueAtTime(dt + (Math.random() * 3 - 1.5), t);
        var lp = bq('lowpass', o.lp || 1200, 0.8);
        if (o.lp2) lp.frequency.exponentialRampToValueAtTime(Math.max(120, o.lp2), t + dur * 0.8);
        src.connect(lp); lp.connect(g);
        ampEnv(g, t, each * (k ? 0.6 : 1), o.attack == null ? 0.6 : o.attack, o.hold == null ? dur * 0.5 : o.hold, o.release == null ? dur * 0.6 : o.release);
        out(g, { wet: o.wet == null ? 0.5 : o.wet, bus: o.bus, pan: (i % 2 ? 0.22 : -0.22) });
        trackSrc(src, g);
        src.start(t); src.stop(t + (o.attack || 0.6) + (o.hold == null ? dur * 0.5 : o.hold) + (o.release == null ? dur * 0.6 : o.release) + 0.2);
      });
    });
  }

  /* 합창풍 — 비브라토 삼각파 + 포먼트 */
  function choir(t, freqs, dur, v, o) {
    if (!ctx) return;
    o = o || {};
    freqs.forEach(function (f) {
      var g = gainNode(0);
      var src = osc('triangle', f);
      var bp = bq('bandpass', 760, 1.4);
      src.connect(bp); bp.connect(g);
      var lfo = osc('sine', 4.6);
      var lg = gainNode(4.5);
      lfo.connect(lg); lg.connect(src.frequency);
      ampEnv(g, t, (v == null ? 0.05 : v) / Math.pow(freqs.length, 0.5), o.attack == null ? 0.4 : o.attack, o.hold == null ? dur * 0.5 : o.hold, o.release == null ? dur * 0.6 : o.release);
      out(g, { wet: 0.6, bus: o.bus });
      trackSrc(src, g); trackSrc(lfo, null);
      lfo.start(t); lfo.stop(t + dur + 0.4);
      src.start(t); src.stop(t + dur + 0.4);
    });
  }

  /* 파이프 오르간 — 배음이 풍성한 저역 화음 (v198 시네마틱) */
  function organ(t, freqs, dur, v, o) {
    if (!ctx) return;
    o = o || {};
    var each = (v == null ? 0.09 : v) / Math.pow(Math.max(1, freqs.length), 0.55);
    var HAR = [[1, 1], [2, 0.55], [3, 0.34], [4, 0.2], [6, 0.12]];
    freqs.forEach(function (f, i) {
      HAR.forEach(function (h) {
        tone({
          t: t + (h[0] > 1 ? 0.008 * h[0] : 0), f: f * h[0], dur: dur, gain: each * h[1],
          type: h[0] === 1 ? 'triangle' : 'sine',
          attack: o.attack == null ? 0.4 : o.attack, hold: o.hold == null ? dur * 0.45 : o.hold,
          release: o.release == null ? dur * 0.55 : o.release,
          wet: o.wet == null ? 0.72 : o.wet, bus: o.bus, pan: (i % 2 ? 0.18 : -0.18)
        });
      });
    });
  }

  /* 팀파니 / 심장 박동 한 방 */
  function thump(t, v, f1, f2, dur, o) {
    if (!ctx) return;
    f1 = f1 || 110; f2 = f2 || 45; dur = dur || 0.4;
    var g = gainNode(0);
    var src = osc('sine', f1);
    src.frequency.setValueAtTime(f1, t);
    src.frequency.exponentialRampToValueAtTime(Math.max(18, f2), t + dur * 0.85);
    src.connect(g);
    ampEnv(g, t, v == null ? 0.3 : v, 0.003, 0.015, dur);
    out(g, { wet: 0.22, bus: o && o.bus });
    trackSrc(src, g);
    src.start(t); src.stop(t + dur + 0.1);
    noise({ t: t, dur: Math.min(0.1, dur), gain: (v == null ? 0.3 : v) * 0.3, filter: 'lowpass', f: 1100, f2: 260, attack: 0.002, hold: 0.004, release: Math.min(0.1, dur), bus: o && o.bus });
  }

  /* 두근… (심장 박동 쌍) */
  function heartbeat(t, v, deep, o) {
    thump(t, v, deep ? 96 : 122, deep ? 34 : 46, 0.3, o);
    thump(t + 0.165, (v == null ? 0.2 : v) * 0.62, deep ? 84 : 108, deep ? 30 : 42, 0.26, o);
  }

  /* 🥁 v200 대북(Taiko) 어택 — 중저역 바디 + 단단한 스킨 노이즈 (태블릿 스피커에서도 들리는 110~440Hz) */
  function taiko(t, v, f, o) {
    if (!ctx) return;
    f = f || 92;
    v = v == null ? 0.22 : v;
    thump(t, v, f * 1.7, f * 0.42, 0.56, o);
    tone({ t: t, f: f, f2: f * 0.52, dur: 0.46, gain: v * 0.55, type: 'triangle', attack: 0.002, hold: 0.035, release: 0.4, wet: 0.34, bus: o && o.bus });
    tone({ t: t + 0.004, f: f * 1.5, f2: f * 0.9, dur: 0.22, gain: v * 0.26, type: 'sawtooth', lp: 900, lp2: 280, attack: 0.002, hold: 0.02, release: 0.2, wet: 0.3, bus: o && o.bus });
    noise({ t: t, dur: 0.1, gain: v * 0.5, filter: 'lowpass', f: 2800, f2: 420, q: 1.0, attack: 0.001, hold: 0.012, release: 0.085, wet: 0.3, bus: o && o.bus });
  }
  /* 🔔 v200 공(Gong) — 비화성 배음이 번지는 웅장한 여운 */
  function gong(t, v, f, dur, o) {
    if (!ctx) return;
    f = f || 110;
    v = v == null ? 0.12 : v;
    [[1, 1], [1.48, .62], [2.03, .48], [2.76, .34], [3.61, .24], [4.55, .16]].forEach(function (h, i) {
      bell(t + i * 0.012, f * h[0], v * h[1], (dur || 4.2) * (1 - i * 0.08), { ratio: 2.01, index: 1.5, wet: 0.72, bus: o && o.bus });
    });
    thump(t, v * 1.5, f * 1.5, f * 0.5, 0.95, o);
    noise({ t: t, dur: 1.25, gain: v * 0.36, filter: 'bandpass', f: 900, f2: 3600, q: 0.7, attack: 0.04, hold: 0.1, release: 1.05, wet: 0.6, bus: o && o.bus });
  }

  /* 심벌 크래시 */
  function crash(t, v, dur, o) {
    noise({ t: t, dur: dur || 1.8, gain: v == null ? 0.18 : v, filter: 'highpass', f: 3200, q: 0.6, attack: 0.004, hold: 0.03, release: dur || 1.8, wet: 0.5, bus: o && o.bus });
    noise({ t: t, dur: (dur || 1.8) * 0.6, gain: (v == null ? 0.18 : v) * 0.5, filter: 'bandpass', f: 7600, f2: 5200, q: 0.9, attack: 0.003, hold: 0.02, release: (dur || 1.8) * 0.55, bus: o && o.bus });
  }

  /* 라이저 — 상승 노이즈 + 상승 톤 */
  function riser(t, dur, v, f1, f2, o) {
    noise({ t: t, dur: dur * 0.98, gain: v == null ? 0.1 : v, filter: 'bandpass', f: f1 || 240, f2: f2 || 6000, q: 1.1, attack: dur * 0.5, hold: 0.03, release: dur * 0.48, wet: 0.4, bus: o && o.bus });
    tone({ t: t, f: (f1 || 240) * 0.5, f2: (f2 || 6000) * 0.16, dur: dur * 0.95, gain: (v == null ? 0.1 : v) * 0.45, type: 'sawtooth', lp: 1400, lp2: 6000, attack: dur * 0.6, hold: 0.02, release: dur * 0.35, wet: 0.35, bus: o && o.bus });
  }

  /* 짧은 플럭 (아르페지오/카드) */
  function pluck(t, f, v, dur, o) {
    o = o || {};
    tone({
      t: t, f: f, dur: dur || 0.42, gain: v == null ? 0.05 : v,
      type: 'triangle', lp: o.lp || 3400, lp2: o.lp2 || 900,
      attack: 0.004, hold: 0.01, release: dur || 0.42,
      wet: o.wet == null ? 0.4 : o.wet, bus: o.bus
    });
    tone({
      t: t, f: f * 2, dur: (dur || 0.42) * 0.5, gain: (v == null ? 0.05 : v) * 0.35,
      type: 'sine', attack: 0.003, hold: 0.006, release: (dur || 0.42) * 0.45,
      bus: o.bus
    });
  }

  /* 금속 가드 '팅!' */
  function metalPing(t, f, v, dur, o) {
    [1, 2.41, 3.13].forEach(function (k, i) {
      tone({ t: t, f: f * k, dur: (dur || 0.3) * (1 - i * 0.18), gain: (v == null ? 0.08 : v) * (i ? 0.45 : 1), type: i ? 'sine' : 'square', lp: 6400, attack: 0.002, hold: 0.008, release: (dur || 0.3) * (1 - i * 0.18), wet: 0.35, bus: o && o.bus });
    });
    noise({ t: t, dur: 0.05, gain: (v == null ? 0.08 : v) * 0.5, filter: 'highpass', f: 4200, attack: 0.001, hold: 0.003, release: 0.045, bus: o && o.bus });
  }

  /* ── 뽑기 웅장한 BGM 스코어 ────────────────────────────────────────── */
  var CHORDS = {
    pickup: [[146.83, 174.61, 220, 293.66], [116.54, 146.83, 174.61, 233.08], [87.31, 130.81, 174.61, 220], [130.81, 164.81, 196, 261.63]],
    standard: [[110, 130.81, 164.81, 220], [87.31, 130.81, 174.61, 220], [130.81, 164.81, 196, 261.63], [98, 123.47, 146.83, 196]]
  };
  var ARP = {
    pickup: [293.66, 349.23, 440, 523.25, 587.33, 698.46, 880, 1046.5],
    standard: [220, 261.63, 329.63, 392, 440, 523.25, 659.25, 880]
  };
  var SUB = { pickup: 36.71, standard: 55 };

  function Score(opts) {
    opts = opts || {};
    var self = this;
    this.sss = !!opts.sssPlus;
    this.theme = opts.theme === 'standard' ? 'standard' : 'pickup';
    this.chords = CHORDS[this.theme];
    this.arpNotes = ARP[this.theme];
    this.sub = SUB[this.theme];
    this.t0 = ctx.currentTime + 0.06;
    this.events = [];
    this.i = 0;
    this.looping = false;
    this.nextLoop = 9000;
    this.ended = false;
    this.readyDone = false;
    this.climaxChord = this.sss
      ? (this.theme === 'standard' ? [110, 164.81, 220, 246.94, 329.63] : [146.83, 174.61, 220, 293.66, 329.63, 587.33])
      : (this.theme === 'standard' ? [110, 164.81, 220, 261.63] : [146.83, 174.61, 220, 329.63]);
    this.loopChord = this.sss
      ? (this.theme === 'standard' ? [110, 164.81, 220, 329.63] : [146.83, 174.61, 220, 293.66])
      : (this.theme === 'standard' ? [110, 130.81, 164.81, 220] : [146.83, 174.61, 220, 293.66]);

    this.gainNode = gainNode(1);
    this.gainNode.__cat = 'gacha';       // 뽑기 연출음 카테고리
    this.gainNode.connect(catBus('gacha'));

    this.build();
    this.events.sort(function (a, b) { return a.at - b.at; });
    this.timer = setInterval(function () { self.tick(); }, 40);
    this.tick();
  }

  Score.prototype.push = function (ms, fn) {
    var ev = { at: ms, fn: fn };
    var n = this.events.length;
    if (!n || this.events[n - 1].at <= ms) { this.events.push(ev); return; }
    var idx = n;
    while (idx > this.i && this.events[idx - 1].at > ms) idx--;
    this.events.splice(idx, 0, ev);
  };

  Score.prototype.tick = function () {
    if (!ctx || this.ended) return;
    var el = (ctx.currentTime - this.t0) * 1000;
    var horizon = el + 180;
    routeBus = this.gainNode;
    var prevCh = curCh; curCh = 'warp';
    try {
      while (this.i < this.events.length && this.events[this.i].at <= horizon) {
        var ev = this.events[this.i++];
        try { ev.fn(this.t0 + Math.max(0, ev.at) / 1000); } catch (e) {}
      }
      if (this.looping) this.loopTick(el);
    } finally { routeBus = null; curCh = prevCh; }
  };

  Score.prototype.loopTick = function (el) {
    var self = this;
    var horizon = el + 300;
    while (this.nextLoop < horizon) {
      var ms = this.nextLoop;
      (function (ms) {
        self.push(ms, function (t) {
          var ch = self.loopChord;
          pad(t, ch, 4.9, self.sss ? 0.085 : 0.055, { attack: 1.0, hold: 2.3, release: 2.1, lp: self.sss ? 1250 : 950, lp2: 1800 });
          thump(t, self.sss ? 0.17 : 0.1, 92, 34, 0.9, { bus: self.gainNode });
          if (self.sss) {
            brass(t, [ch[1] * 2, ch[2] * 2, ch[3] * 2], 2.4, 0.05, { attack: 0.5, hold: 0.9, release: 1.3, lp: 2000 });
            choir(t, [ch[0] * 2, ch[2] * 2], 3.2, 0.035, { attack: 0.9 });
            bell(t + 0.12, ch[3] * 4, 0.035, 2.8);
          }
          bell(t + 2.3, ch[3] * 2, 0.028, 2.4);
        });
      })(ms);
      this.nextLoop += 4800;
    }
  };

  Score.prototype.build = function () {
    var self = this;
    var isStd = this.theme === 'standard';
    var CH = this.chords;

    /* ① 깊은 서브 베이스 드론 (0초 ~ 클라이맥스) */
    this.push(0, function (t) {
      var g = gainNode(0);
      var a = osc('sine', self.sub);
      var b = osc('sine', self.sub * 2); b.detune.value = 7;
      var c = osc('triangle', self.sub * 4); c.detune.value = -6;
      a.connect(g); b.connect(g); c.connect(g);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.24, t + 2.2);
      g.gain.linearRampToValueAtTime(0.31, t + 7.4);
      g.gain.linearRampToValueAtTime(0.36, t + 8.92);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 9.4);
      out(g, { wet: 0.14 });
      trackSrc(a, g); trackSrc(b, g); trackSrc(c, g);
      a.start(t); b.start(t); c.start(t);
      a.stop(t + 9.5); b.stop(t + 9.5); c.stop(t + 9.5);
    });

    /* ② 차원문 개방 — 바람/공기 스웰 + 낮은 종 */
    this.push(0, function (t) {
      noise({ t: t, dur: 1.6, gain: 0.05, filter: 'bandpass', f: 220, f2: 2600, q: 0.7, attack: 0.5, hold: 0.1, release: 1.2, wet: 0.5 });
      bell(t + 0.02, isStd ? 440 : 293.66, 0.05, 2.4, { ratio: 1.5, index: 1.2 });
    });

    /* ③ SSS+ 전조 — 0초 황금 섬광 + 장엄한 금관/차임 화음 */
    if (this.sss) {
      this.push(0, function (t) {
        thump(t, 0.4, 150, 30, 0.9);
        crash(t, 0.13, 1.8);
        brass(t, isStd ? [110, 164.81, 220, 277.18] : [146.83, 220, 293.66, 349.23], 1.5, 0.17, { attack: 0.015, hold: 0.18, release: 1.3, lp: 3400, sweep: 1400 });
        [587.33, 698.46, 880, 1174.66, 1396.91].forEach(function (f, i) {
          bell(t + i * 0.045, f, 0.055, 2.2);
        });
        noise({ t: t, dur: 0.9, gain: 0.05, filter: 'bandpass', f: 2400, f2: 9000, q: 0.6, attack: 0.01, hold: 0.05, release: 0.8, wet: 0.5 });
        choir(t + 0.05, isStd ? [220, 329.63, 440] : [146.83, 220, 293.66], 2.6, 0.045, { attack: 0.25 });
      });
      /* 전조 구간 내내 황금 반짝임 */
      for (var g = 1200; g < 8600; g += 1450) {
        (function (ms) {
          self.push(ms, function (t) {
            bell(t, self.arpNotes[(ms / 1450 | 0) % self.arpNotes.length] * 4, 0.018, 1.5, { ratio: 3.01, index: 0.8 });
          });
        })(g);
      }
    }

    /* ④ 화음 패드 — 1.4s / 2.6s / 3.8s / 5.0s */
    [1400, 2600, 3800, 5000].forEach(function (ms, i) {
      self.push(ms, function (t) {
        pad(t, CH[i], 2.6, 0.075, { attack: 0.55, hold: 1.1, release: 1.3, lp: 1000, lp2: 1900 });
        tone({ t: t, f: CH[i][0] / 2, dur: 2.4, gain: 0.12, type: 'sine', attack: 0.15, hold: 0.9, release: 1.2, wet: 0.2 });
        if (self.sss) brass(t + 0.02, [CH[i][1], CH[i][2], CH[i][3]], 1.8, 0.035, { attack: 0.3, hold: 0.6, release: 1.0, lp: 1500 });
      });
    });

    /* ⑤ 상승 아르페지오 — 점점 빨라지며 고음으로 */
    var at = 3300, k = 0;
    while (at < 8840) {
      var span = at < 5000 ? 300 : at < 6400 ? 220 : at < 7600 ? 160 : at < 8300 ? 120 : 92;
      var note = this.arpNotes[k % this.arpNotes.length] * (k >= 8 ? 2 : 1) * (k >= 20 ? 2 : 1);
      (function (ms, f, idx) {
        self.push(ms, function (t) {
          pluck(t, f, 0.032 + Math.min(0.03, idx * 0.0011), 0.5);
        });
      })(at, note, k);
      at += span; k++;
    }

    /* ⑥ 팀파니 · 심장 박동 — 점점 촘촘하고 강하게 */
    var beats = [2000, 2900, 3700, 4420, 5020, 5520, 5960, 6360, 6720, 7040, 7340, 7600, 7840, 8060, 8260, 8440, 8600, 8740];
    beats.forEach(function (ms, i) {
      self.push(ms, function (t) {
        heartbeat(t, 0.08 + i * 0.009, self.sss, { bus: self.gainNode });
      });
    });

    /* ⑦ 팀파니 롤 — 6.4s ~ 9.0s */
    var rollAt = 6400, rollN = 0;
    while (rollAt < 8930) {
      (function (ms, n) {
        self.push(ms, function (t) {
          var v = 0.05 + Math.min(0.1, n * 0.0045);
          thump(t, v, 104, 52, 0.16, { bus: self.gainNode });
        });
      })(rollAt, rollN);
      rollAt += rollAt < 7600 ? 92 : rollAt < 8500 ? 68 : 52;
      rollN++;
    }

    /* ⑧ 라이저 — 5.0s 부터 임계점까지 */
    this.push(5000, function (t) { riser(t, 3.85, 0.085, 260, 7200); });
    if (this.sss) this.push(1500, function (t) { riser(t, 2.6, 0.035, 120, 2200); });

    /* ⑨ 고음 현악 트레몰로 (긴장) */
    this.push(6800, function (t) {
      tone({ t: t, f: isStd ? 880 : 1174.66, dur: 2.0, gain: 0.035, type: 'sawtooth', lp: 3600, attack: 0.4, hold: 1.0, release: 0.8, wet: 0.5, vib: { rate: 9, depth: 7 } });
      if (self.sss) tone({ t: t, f: isStd ? 987.77 : 1318.51, dur: 2.0, gain: 0.028, type: 'sawtooth', lp: 4000, attack: 0.5, hold: 1.0, release: 0.8, wet: 0.5, vib: { rate: 11, depth: 9 } });
    });

    /* ⑩ 8.9s 숨 고르기 — 밀어 올리는 역방향 스웰 */
    this.push(8780, function (t) {
      noise({ t: t, dur: 0.2, gain: 0.09, filter: 'bandpass', f: 6000, f2: 320, q: 1.4, attack: 0.05, hold: 0.02, release: 0.14, wet: 0.4 });
    });

    /* ⑪ 9.0s 클라이맥스 — 임계점 돌파 + 터치 대기 루프 시작 */
    this.push(9000, function (t) {
      self.climax(t);
      self.looping = true;
      self.nextLoop = 9000;
    });
  };

  /* 클라이맥스 타격 (9초 / 조기 ready 공용) */
  Score.prototype.climax = function (t) {
    thump(t, this.sss ? 0.62 : 0.42, 160, 28, 1.1);
    crash(t, this.sss ? 0.24 : 0.14, this.sss ? 2.6 : 1.9);
    brass(t, this.climaxChord, 2.0, this.sss ? 0.2 : 0.11, { attack: 0.015, hold: 0.55, release: 1.6, lp: this.sss ? 3600 : 2600, sweep: 1100 });
    if (this.sss) {
      choir(t + 0.04, [this.climaxChord[0], this.climaxChord[2], this.climaxChord[3]], 3.0, 0.06, { attack: 0.3 });
      [1174.66, 1396.91, 1760, 2349.32].forEach(function (f, i) { bell(t + 0.05 + i * 0.06, f, 0.05, 2.6); });
    } else {
      bell(t + 0.03, this.theme === 'standard' ? 880 : 587.33, 0.07, 2.4);
    }
  };

  Score.prototype.ready = function () {
    if (this.ended || this.readyDone) return;
    this.readyDone = true;
    var el = (ctx.currentTime - this.t0) * 1000;
    this.events = this.events.slice(0, this.i);        // 남은 빌드업 이벤트 취소
    this.looping = true;
    if (el < 8950) {
      routeBus = this.gainNode;
      try { this.climax(ctx.currentTime + 0.01); } catch (e) {} finally { routeBus = null; }
      this.nextLoop = Math.max(9000, el + 420);
    } else {
      this.nextLoop = Math.max(this.nextLoop, el + 60);
    }
  };

  /* 터치해서 소환 열기 → 폭발적 팡파르 */
  Score.prototype.open = function () {
    if (this.ended) return;
    this.ended = true;
    this.looping = false;
    if (this.timer) { clearInterval(this.timer); this.timer = null; }

    var self = this;
    var t = ctx.currentTime + 0.02;
    routeBus = this.gainNode;
    try { this.fanfare(t); } catch (e) {} finally { routeBus = null; }

    /* 팡파르 여운 후 부드럽게 정리 */
    var g = this.gainNode.gain;
    try {
      g.cancelScheduledValues(t);
      g.setValueAtTime(0.9, t);
      g.setValueAtTime(0.9, t + 2.7);
      g.exponentialRampToValueAtTime(0.0001, t + 4.6);
    } catch (e) {}
    later(function () { try { self.gainNode.disconnect(); } catch (e) {} }, 5000, 'warp', 'stop');
  };

  Score.prototype.fanfare = function (t) {
    var sss = this.sss;
    var root = this.theme === 'standard' ? 110 : 146.83;     // A3 / D3
    var maj = [1, 1.5, 2, 2.5198, 3, 4, 5, 6, 8];            // major triad + octaves (배음 비율)

    crash(t, sss ? 0.3 : 0.2, sss ? 3.0 : 2.2);
    thump(t, sss ? 0.68 : 0.48, 170, 26, 1.3);
    for (var i = 0; i < 7; i++) thump(t + i * 0.07, 0.16 - i * 0.012, 120, 60, 0.18);

    /* 상승 3연타 팡파르 */
    var motif = [maj[4], maj[5], maj[6]];
    motif.forEach(function (m, i) {
      brass(t + i * 0.16, [root * m], 0.42, sss ? 0.2 : 0.13, { attack: 0.012, hold: 0.08, release: 0.3, lp: 4200, sweep: 2200 });
    });

    /* 장엄한 최종 화음 */
    brass(t + 0.52, [root, root * 1.5, root * 2, root * maj[4] / 2, root * 3], 2.4, sss ? 0.26 : 0.17, { attack: 0.02, hold: 0.8, release: 1.9, lp: sss ? 4200 : 3200, sweep: 1600 });
    brass(t + 0.52, [root * 4, root * 5], 1.8, sss ? 0.12 : 0.07, { attack: 0.03, hold: 0.5, release: 1.4, lp: 5200 });
    if (sss) choir(t + 0.55, [root * 2, root * 3, root * 4], 2.6, 0.07, { attack: 0.2 });

    /* 차임 폭포 */
    var chime = [root * 4, root * 5, root * 6, root * 8, root * 10];
    chime.forEach(function (f, i) { bell(t + 0.5 + i * 0.075, f, 0.055, 2.6); });
    bell(t + 0.9, root * 12, 0.035, 2.2);

    noise({ t: t + 0.5, dur: 1.2, gain: sss ? 0.06 : 0.04, filter: 'bandpass', f: 2200, f2: 9500, q: 0.6, attack: 0.05, hold: 0.1, release: 1.0, wet: 0.5 });
    noise({ t: t + 1.5, dur: 1.4, gain: 0.03, filter: 'highpass', f: 5200, attack: 0.2, hold: 0.1, release: 1.2, wet: 0.6 });
  };

  Score.prototype.stop = function (fade) {
    if (this._stopped) return;
    this._stopped = true;
    this.ended = true;
    this.looping = false;
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
    var self = this;
    var f = fade == null ? 0.55 : fade;
    var t = ctx.currentTime;
    var g = this.gainNode.gain;
    try {
      g.cancelScheduledValues(t);
      g.setValueAtTime(0.9, t);
      g.exponentialRampToValueAtTime(0.0001, t + Math.max(0.05, f));
    } catch (e) {}
    later(function () { try { self.gainNode.disconnect(); } catch (e) {} }, (f + 0.4) * 1000, 'warp', 'stop');
  };

  /* ── 재생 헬퍼 ─────────────────────────────────────────────────────── */
  /* ═══════════════════════════════════════════════════════════════════════
   *  🎧 앰비언트 — 1장씩 카드를 감상하는 동안 깔리는 은은한 몽환 패드/아르페지오
   *  · 소환 클라이맥스의 화성(CHORDS)을 그대로 이어받아, 팡파르 여운이 사라지는
   *    4.6초 사이에 크로스페이드로 겹쳐 올라옵니다(뚝 끊기지 않음).
   *  · 결과 모달을 닫거나 새 뽑기를 시작하면 부드럽게 페이드아웃 · 🔇 즉시 반영
   * ===================================================================== */
  var amb = null;

  function Ambience(opts) {
    opts = opts || {};
    var self = this;
    this.theme = opts.theme === 'standard' ? 'standard' : 'pickup';
    this.sss = !!opts.sssPlus;
    this.chords = CHORDS[this.theme];
    this.arp = ARP[this.theme];
    this.ended = false;
    this.ci = 0;
    this.nextAt = 900;                 // 첫 화음은 0.9초 뒤 (팡파르 여운과 겹치게)
    this.t0 = ctx.currentTime;
    this.gainNode = gainNode(0);
    this.gainNode.__cat = 'gacha';       // 결과 감상 앰비언트 = 뽑기 연출음
    this.gainNode.connect(catBus('gacha'));
    this.timer = setInterval(function () { self.tick(); }, 140);
    this.tick();
  }

  Ambience.prototype.tick = function () {
    if (!ctx || this.ended) return;
    var nowMs = (ctx.currentTime - this.t0) * 1000;
    var horizon = nowMs + 500;
    var prevCh = curCh; curCh = 'warp';
    while (!this.ended && this.nextAt < horizon) {
      var at = this.nextAt;
      try { this.schedule(at); } catch (e) {}
      this.nextAt += 3200;            // 3.2초마다 화성 이동
    }
    curCh = prevCh;
  };

  Ambience.prototype.schedule = function (ms) {
    var bus = this.gainNode;
    var t = this.t0 + Math.max(0, ms) / 1000;
    var ch = this.chords[this.ci % this.chords.length];
    var arp = this.arp;
    this.ci++;

    /* ① 따뜻한 패드 — 아주 여리게 깔리는 화성 */
    pad(t, [ch[0], ch[1], ch[2]], 4.4, this.sss ? 0.105 : 0.085,
      { attack: 1.5, hold: 1.8, release: 2.0, lp: 780, lp2: 1300, wet: 0.62, bus: bus });
    /* ② 낮은 숨결 (서브 톤) */
    tone({ t: t, f: ch[0] / 2, dur: 3.6, gain: 0.045, type: 'sine', attack: 1.1, hold: 1.4, release: 1.8, wet: 0.3, bus: bus });
    /* ③ 은은한 아르페지오 — 패드 사이를 흐르는 5음 */
    [0, 2, 4, 5, 7].forEach(function (k, i) {
      var f = arp[k % arp.length];
      bell(t + 0.35 + i * 0.52, f, i === 0 ? 0.026 : 0.019, 2.2, { ratio: 2.01, index: 1.1, bus: bus });
    });
    /* ④ 반짝임 — 두 화성마다 한 번, 아주 멀리 */
    if (this.ci % 2 === 0) {
      noise({ t: t + 1.2, dur: 2.4, gain: 0.013, filter: 'highpass', f: 5200, attack: 0.9, hold: 0.4, release: 1.8, wet: 0.7, bus: bus });
    }
    /* ⑤ SSS+ 결과라면 합창을 한 겹 더 */
    if (this.sss) choir(t + 0.2, [ch[1] * 2, ch[2] * 2], 3.0, 0.026, { attack: 0.9, bus: bus });
  };

  function ambienceStart(opts) {
    if (muted) return null;
    if (!ensure()) return null;
    if (ctx.state !== 'running') tryResume();
    if (amb) { ambienceStop(0.5); amb = null; }
    try {
      amb = new Ambience(opts);
      var fade = (opts && opts.fade != null) ? opts.fade : 2.6;
      var g = amb.gainNode.gain;
      g.setValueAtTime(0.0001, ctx.currentTime);
      g.linearRampToValueAtTime(0.9, ctx.currentTime + Math.max(0.2, fade));
    } catch (e) { amb = null; }
    return amb;
  }

  function ambienceStop(fade) {
    if (!amb || !ctx) return;
    var a = amb;
    amb = null;
    a.ended = true;
    if (a.timer) { clearInterval(a.timer); a.timer = null; }
    var ch = 'warp';
    var f = fade == null ? 1.1 : fade;
    var t = ctx.currentTime;
    try {
      var g = a.gainNode.gain;
      g.cancelScheduledValues(t);
      g.setValueAtTime(Math.max(0.0001, g.value), t);
      g.exponentialRampToValueAtTime(0.0001, t + Math.max(0.05, f));
    } catch (e) {}
    later(function () { try { a.gainNode.disconnect(); } catch (e) {} }, (f + 0.4) * 1000, ch, 'stop');
  }

  /* ═══════════════════════════════════════════════════════════════════════
   *  🌌 메인 화면 BGM — 성운 뽑기 로그인 화면 무드
   *  · 느리고 몽환적인 피아노 멜로디 + 따뜻한 스트링 패드 + 아주 여린 별빛 벨
   *  · 4마디(4.8초/마디) 무한 루프 · 볼륨은 아주 낮게(장시간 청취 기준)
   *  · 소환·1장 공개·모달에서는 부드럽게 덕킹, 메인으로 돌아오면 복귀
   * ===================================================================== */
  /* ═══════════════════════════════════════════════════════════════════════
   *  🌌 BGM 2종 — 타이틀(메인) 화면 / 도약(뽑기) 화면
   *   · 타이틀 BGM  : 시작 화면 감성 — 피아노+따뜻한 스트링+별빛 아르페지오,
   *                   또렷하고 풍성한 볼륨(GAIN 0.115)으로 크게
   *   · 도약 BGM    : 다른 화성·멜로디의 차분한 우주 앰비언트, 들릴 듯 말 듯(GAIN 0.03)
   *   · 두 곡은 같은 엔진(피아노/패드/별빛)을 쓰되 조성·멜로디·음량이 다릅니다
   * ======================================================================= */
  var WARP_CFG = {
    key: 'warp', gain: 0.42, duck: 0.07, bar: 4.8, lp: 1900, wet: 0.62, arp: false,
    chords: [
      [220.00, 261.63, 329.63, 493.88],       // Am9   (A3 C4 E4 B4)
      [174.61, 220.00, 261.63, 392.00],       // Fmaj7 (F3 A3 C4 G4)
      [196.00, 246.94, 329.63, 392.00],       // C/E   (G3 B3 E4 G4)
      [196.00, 293.66, 392.00, 440.00]        // Gadd9 (G3 D4 G4 A4)
    ],
    melody: [
      [[659.25, 0.05, 2.6], [587.33, 1.25, 2.4], [523.25, 2.45, 2.6], [493.88, 3.45, 1.6]],
      [[440.00, 0.25, 2.8], [523.25, 1.45, 2.2], [587.33, 2.65, 2.0], [659.25, 3.65, 1.4]],
      [[783.99, 0.10, 2.7], [659.25, 1.35, 2.2], [587.33, 2.55, 2.4], [523.25, 3.60, 1.5]],
      [[493.88, 0.25, 2.6], [587.33, 1.45, 2.2], [659.25, 2.55, 2.2], [783.99, 3.55, 1.8]]
    ]
  };
  var TITLE_CFG = {
    key: 'title', gain: 0.55, duck: 0.1, bar: 4.0, lp: 2600, wet: 0.52, arp: true,
    chords: [
      [261.63, 329.63, 392.00, 493.88],       // Cmaj7 (C4 E4 G4 B4)
      [246.94, 293.66, 392.00, 493.88],       // G/B   (B3 D4 G4 B4)
      [220.00, 261.63, 329.63, 440.00],       // Am    (A3 C4 E4 A4)
      [174.61, 261.63, 349.23, 440.00]        // Fmaj7 (F3 C4 F4 A4)
    ],
    melody: [
      [[783.99, 0.00, 1.5], [659.25, 0.75, 1.0], [587.33, 1.30, 1.2], [523.25, 2.00, 1.6], [659.25, 3.00, 1.0]],
      [[587.33, 0.00, 1.4], [523.25, 0.80, 1.0], [493.88, 1.35, 1.3], [392.00, 2.05, 1.7], [523.25, 3.10, 0.9]],
      [[659.25, 0.00, 1.5], [783.99, 0.78, 1.1], [880.00, 1.35, 1.2], [783.99, 2.05, 1.5], [659.25, 3.05, 1.0]],
      [[1046.50, 0.00, 1.3], [880.00, 0.80, 1.0], [783.99, 1.35, 1.2], [659.25, 2.05, 1.6], [587.33, 3.05, 1.1]]
    ]
  };

  /* 피아노 한 음 — 삼각파 본체 + 살짝 높은 사인 배음, 긴 감쇠 */
  function pianoNote(bus, t, f, v, dur) {
    tone({ t: t, f: f, dur: dur, gain: v, type: 'triangle', attack: 0.02, hold: 0.06, release: dur * 0.92, lp: 2200, wet: 0.55, bus: bus });
    tone({ t: t, f: f * 2.01, dur: dur * 0.7, gain: v * 0.16, type: 'sine', attack: 0.02, hold: 0.02, release: dur * 0.6, lp: 2600, wet: 0.45, bus: bus });
  }

  /** BGM 루프 엔진 — cfg(조성·멜로디·음량·컷오프)로 두 화면의 곡을 각각 만든다 */
  function BgmLoop(cfg) {
    var self = this;
    this.cfg = cfg;
    this.ended = false;
    this.t0 = ctx.currentTime;
    this.bar = 0;
    this.nextAt = 600;                      // 0.6초 뒤 첫 마디
    this.level = cfg.gain;
    this.gainNode = gainNode(0);
    this.gainNode.__cat = 'bgm';
    this.lp = bq('lowpass', cfg.lp, 0.55);
    this.gainNode.connect(this.lp);
    this.lp.connect(musicBus);
    this.timer = setInterval(function () { self.tick(); }, 200);
    this.tick();
  }
  BgmLoop.prototype.tick = function () {
    if (!ctx || this.ended) return;
    var nowMs = (ctx.currentTime - this.t0) * 1000;
    var horizon = nowMs + 1800;
    var prevCh = curCh; curCh = 'bgm';
    while (!this.ended && this.nextAt < horizon) {
      try { this.schedule(this.nextAt); } catch (e) {}
      this.nextAt += this.cfg.bar * 1000;
    }
    curCh = prevCh;
  };
  BgmLoop.prototype.schedule = function (ms) {
    var cfg = this.cfg;
    var bus = this.gainNode;
    var t = this.t0 + ms / 1000;
    var ci = this.bar % cfg.chords.length;
    var ch = cfg.chords[ci];
    var full = cfg.key === 'title';
    var padV = full ? 0.075 : 0.07;
    var melV = full ? 0.062 : 0.046;
    var bassV = full ? 0.055 : 0.046;

    /* ① 따뜻한 스트링 패드 */
    pad(t, [ch[1], ch[2], ch[3]], cfg.bar + 1.0, padV,
      { attack: 2.0, hold: 1.8, release: 2.4, lp: full ? 1500 : 760, lp2: full ? 1900 : 1200, wet: 0.72, bus: bus });
    /* ② 낮은 피아노 베이스 */
    pianoNote(bus, t + 0.04, ch[0] / 2, bassV, 3.2);
    /* ③ 멜로디 */
    cfg.melody[ci].forEach(function (n) { pianoNote(bus, t + n[1], n[0], melV, n[2]); });
    /* ④ 별빛 잔향 */
    [739.99, 880.00, 987.77].forEach(function (f, i) {
      tone({ t: t + 2.1 + i * 0.5, f: f, dur: 2.6, gain: full ? 0.012 : 0.008, type: 'sine', attack: 0.5, hold: 0.3, release: 2.2, lp: 2600, wet: 0.85, bus: bus });
    });
    /* ⑤ 타이틀만: 잔잔한 별빛 아르페지오 (8분음표) */
    if (cfg.arp) {
      var arp = [ch[0] * 2, ch[1] * 2, ch[2] * 2, ch[3] * 2];
      for (var k = 0; k < 8; k++) {
        var f2 = arp[k % arp.length] * (k >= 4 ? 2 : 1);
        tone({ t: t + 0.5 * k, f: f2, dur: 0.9, gain: 0.013, type: 'sine', attack: 0.06, hold: 0.04, release: 0.85, lp: 3200, wet: 0.7, bus: bus });
      }
    }
    /* ⑥ 가끔 멀리 스치는 바람 */
    if (this.bar % 2 === 1) {
      noise({ t: t + 1.4, dur: 3.2, gain: full ? 0.008 : 0.007, filter: 'lowpass', f: 1800, attack: 1.4, hold: 0.6, release: 2.4, wet: 0.8, bus: bus });
    }
    this.bar++;
  };


  /* ═══════════════════════════════════════════════════════════════════════
   *  🍋 SPECIAL BGM — Special Warp · Special Partner 전용 비트 (132 BPM)
   *  · 하이퍼팝/트랩 그루브: 싱코페이션 808 킥 + 서브 베이스(피치 드롭),
   *    2·4박 클랩/스네어, 16분 하이햇 + 3연음 롤, 톡 쏘는 메탈릭 신스 스탭
   *  · 4마디(약 7.3초) 루프 · 음정은 F# 마이너 계열 — 도약 BGM 과 확실히 다른 질감
   *  · 모든 소리는 bgm 카테고리 버스로 — 설정의 배경음악 볼륨/ON·OFF, 음소거에 함께 반응
   * ======================================================================= */
  var SPECIAL_CFG = { key: 'special', bpm: 132, barSec: 60 / 132 * 4, gain: 0.5, duck: 0.1, wet: 0.3 };
  var SP = SPECIAL_CFG;

  /* 짧고 톡 쏘는 메탈릭 신스 스탭 */
  function spStab(bus, t, f, v) {
    tone({ t: t, f: f, dur: 0.16, gain: v, type: 'square', lp: 5400, q: 1.2, attack: 0.002, hold: 0.008, release: 0.15, wet: SP.wet, bus: bus });
    tone({ t: t, f: f * 2, dur: 0.1, gain: v * 0.5, type: 'triangle', lp: 6800, attack: 0.001, hold: 0.005, release: 0.09, wet: SP.wet * 0.8, bus: bus });
    noise({ t: t, dur: 0.05, gain: v * 0.5, filter: 'highpass', f: 6200, attack: 0.001, hold: 0.004, release: 0.045, wet: 0.1, bus: bus });
  }
  /* 808 킥 + 서브 베이스 (피치 드롭) */
  function sp808(bus, t, v, f1) {
    f1 = f1 || 118;
    var g = gainNode(0);
    var o = osc('sine', f1);
    o.frequency.setValueAtTime(f1, t);
    o.frequency.exponentialRampToValueAtTime(38, t + 0.34);
    o.connect(g);
    ampEnv(g, t, v == null ? 0.5 : v, 0.002, 0.02, 0.38);
    out(g, { bus: bus });
    trackSrc(o, g);
    o.start(t); o.stop(t + 0.55);
    noise({ t: t, dur: 0.04, gain: 0.09, filter: 'lowpass', f: 2200, f2: 400, attack: 0.001, hold: 0.004, release: 0.035, bus: bus });
  }
  /* 날카로운 클랩 */
  function spClap(bus, t, v) {
    v = v == null ? 0.15 : v;
    noise({ t: t, dur: 0.13, gain: v, filter: 'bandpass', f: 1900, q: 1.1, attack: 0.001, hold: 0.01, release: 0.12, wet: 0.34, bus: bus });
    noise({ t: t + 0.011, dur: 0.06, gain: v * 0.55, filter: 'highpass', f: 3300, attack: 0.001, hold: 0.004, release: 0.055, wet: 0.22, bus: bus });
    tone({ t: t + 0.002, f: 220, f2: 150, dur: 0.07, gain: v * 0.28, type: 'triangle', lp: 1400, release: 0.06, bus: bus });
  }
  /* 16분 하이햇 — 세기별로 결이 다르게 */
  function spHat(bus, t, v, open) {
    noise({ t: t, dur: open ? 0.16 : 0.035, gain: v, filter: 'highpass', f: open ? 7200 : 8600, q: 0.7, attack: 0.001, hold: 0.004, release: open ? 0.15 : 0.03, bus: bus });
  }
  /* 스페셜 루프 엔진 — 4마디 패턴 */
  function SpecialBeat(cfg) {
    var self = this;
    this.cfg = cfg || SP;
    this.ended = false;
    this.t0 = ctx.currentTime;
    this.bar = 0;
    this.nextAt = 60;
    this.level = this.cfg.gain;
    this.gainNode = gainNode(0);
    this.gainNode.__cat = 'bgm';
    this.gainNode.connect(musicBus);
    this.timer = setInterval(function () { self.tick(); }, 120);
    this.tick();
  }
  SpecialBeat.prototype.tick = function () {
    if (!ctx || this.ended) return;
    var nowMs = (ctx.currentTime - this.t0) * 1000;
    var horizon = nowMs + 1000;
    var prevCh = curCh; curCh = 'bgm';
    while (!this.ended && this.nextAt < horizon) {
      try { this.schedule(this.nextAt); } catch (e) {}
      this.nextAt += this.cfg.barSec * 1000;
    }
    curCh = prevCh;
  };
  var SP_KICK = [[0, 6, 10], [0, 6, 9, 13], [0, 7, 10], [0, 6, 10, 14]];
  var SP_RIFF = [
    [[0, 369.99], [3, 440.00], [6, 554.37], [8, 659.25], [11, 554.37], [14, 440.00]],
    [[0, 369.99], [2, 415.30], [6, 493.88], [10, 554.37], [13, 493.88], [15, 659.25]],
    [[0, 440.00], [3, 554.37], [5, 659.25], [8, 739.99], [11, 659.25], [14, 554.37]],
    [[0, 493.88], [4, 587.33], [6, 739.99], [9, 659.25], [12, 554.37], [14, 440.00], [15, 415.30]]
  ];
  SpecialBeat.prototype.schedule = function (ms) {
    var bus = this.gainNode;
    var t = this.t0 + ms / 1000;
    var step = this.cfg.barSec / 16;
    var bar = this.bar % 4;
    var k = 0;

    /* ① 808 킥 (싱코페이션) */
    SP_KICK[bar].forEach(function (st) {
      sp808(bus, t + st * step, st === 0 ? 0.5 : 0.42, st === 0 ? 122 : 110);
      /* 서브 베이스 — 킥에 붙어 낮게 깔림 */
      tone({ t: t + st * step, f: 55, f2: 41.2, dur: 0.36, gain: 0.16, type: 'sine', attack: 0.004, hold: 0.05, release: 0.3, bus: bus });
    });
    /* ② 2·4박 클랩 */
    [4, 12].forEach(function (st) { spClap(bus, t + st * step, 0.16); });
    /* ③ 하이햇 — 16분 기본 + 엇갈린 액센트, 마지막 마디엔 3연음 롤 */
    for (k = 0; k < 16; k++) {
      var accent = (k % 4 === 2) ? 0.05 : (k % 2 === 0 ? 0.034 : 0.022);
      spHat(bus, t + k * step, accent, (bar === 1 || bar === 3) && k === 14);
    }
    if (bar === 3) {
      for (k = 0; k < 3; k++) {
        spHat(bus, t + 14 * step + k * (step / 3), 0.045 - k * 0.006, false);
      }
    }
    /* ④ 톡 쏘는 신스 스탭 리프 */
    SP_RIFF[bar].forEach(function (n) {
      spStab(bus, t + n[0] * step, n[1], 0.075);
    });
    /* ⑤ 마디 전환의 숨 — 4마디마다 아주 옅은 라이저 */
    if (bar === 3) {
      riser(t + 13 * step, step * 3, 0.03, 700, 5200, { bus: bus });
    }
    this.bar++;
  };

  /* ── BGM 상태(재생 여부·욕구·덕킹) ───────────────────────────────────── */
  /* ═══════════════════════════════════════════════════════════════════════
   *  💰 v190 — 성운 화폐전쟁 전용 BGM (잔잔하지만 지루하지 않은 전략/라운지 톤)
   *  · 8마디(4/4 · 약 77 BPM) 루프: 따뜻한 패드 + 워킹 베이스(4분) + 부드러운 아르페지오(8분)
   *    + 여린 멜로디 피아노(매 마디 변주) + 아주 작은 셰이커/킥
   *  · 8마디를 한 프레이즈로 보고, 두 번째 프레이즈는 아르페지오·멜로디를 한 옥타브 위로 올려
   *    같은 반주가 단조롭게 반복되지 않게 합니다
   *  · 모든 소리는 bgm 카테고리 버스 → 설정의 배경음악 볼륨/ON·OFF · 음소거 규칙을 그대로 따릅니다
   * ===================================================================== */
  var CW_CFG = {
    key: 'cw', gain: 0.5, duck: 0.09, wet: 0.42, beat: 0.78,
    bars: [
      { bass: 110.00, ch: [261.63, 329.63, 392.00, 493.88] },   /* Am7   A2 · A3 C4 E4 B4 */
      { bass: 87.31,  ch: [220.00, 261.63, 329.63, 440.00] },   /* Fmaj7 F2 · A3 C4 E4 A4 */
      { bass: 130.81, ch: [246.94, 329.63, 392.00, 493.88] },   /* Cmaj7 C3 · B3 E4 G4 B4 */
      { bass: 98.00,  ch: [220.00, 246.94, 293.66, 392.00] },   /* G/B   G2 · A3 B3 D4 G4 */
      { bass: 110.00, ch: [261.63, 329.63, 392.00, 523.25] },   /* Am7   A2 · A3 C4 E4 C5 */
      { bass: 87.31,  ch: [220.00, 261.63, 349.23, 440.00] },   /* Fmaj7 F2 · A3 C4 F4 A4 */
      { bass: 116.54, ch: [246.94, 293.66, 349.23, 440.00] },   /* Dm7   Bb2 · B3 D4 F4 A4 */
      { bass: 98.00,  ch: [246.94, 293.66, 392.00, 587.33] }    /* G7    G2 · B3 D4 G4 D5 */
    ],
    melodies: [
      [[659.25, 0.0, 1.2], [587.33, 1.0, 1.0], [523.25, 2.0, 1.2], [440.00, 3.0, 0.9]],
      [[440.00, 0.0, 1.4], [523.25, 1.2, 1.0], [587.33, 2.2, 1.2], [523.25, 3.2, 0.8]],
      [[783.99, 0.0, 1.2], [659.25, 1.1, 1.0], [587.33, 2.0, 1.2], [523.25, 3.1, 0.9]],
      [[587.33, 0.4, 1.0], [659.25, 1.4, 1.0], [783.99, 2.4, 1.4]],
      [[880.00, 0.0, 1.0], [783.99, 1.0, 1.0], [659.25, 2.0, 1.2], [587.33, 3.0, 1.0]],
      [[523.25, 0.0, 1.3], [659.25, 1.2, 1.0], [587.33, 2.2, 1.2]],
      [[587.33, 0.0, 1.2], [440.00, 1.2, 1.0], [523.25, 2.2, 1.0], [587.33, 3.2, 0.8]],
      [[659.25, 0.4, 1.0], [783.99, 1.4, 1.0], [659.25, 2.4, 1.0], [587.33, 3.2, 0.8]]
    ]
  };

  function CwBgmLoop(cfg) {
    var self = this;
    this.cfg = cfg;
    this.ended = false;
    this.t0 = ctx.currentTime;
    this.bar = 0;
    this.nextAt = 420;
    this.level = cfg.gain;
    this.gainNode = gainNode(0);
    this.gainNode.__cat = 'bgm';
    this.lp = bq('lowpass', 3000, 0.6);
    this.gainNode.connect(this.lp);
    this.lp.connect(musicBus);
    this.timer = setInterval(function () { self.tick(); }, 200);
    this.tick();
  }
  CwBgmLoop.prototype.tick = function () {
    if (!ctx || this.ended) return;
    var nowMs = (ctx.currentTime - this.t0) * 1000;
    var horizon = nowMs + 1800;
    var prevCh = curCh; curCh = 'bgm';
    while (!this.ended && this.nextAt < horizon) {
      try { this.schedule(this.nextAt); } catch (e) {}
      this.nextAt += this.cfg.beat * 4 * 1000;
    }
    curCh = prevCh;
  };
  CwBgmLoop.prototype.schedule = function (ms) {
    var cfg = this.cfg, bus = this.gainNode, t = this.t0 + ms / 1000, b = cfg.beat;
    var bi = this.bar % cfg.bars.length, bar = cfg.bars[bi], ch = bar.ch;
    var phrase = Math.floor(this.bar / cfg.bars.length);
    var hi = (phrase % 2 === 1);                     /* 두 번째 프레이즈 = 한 옥타브 위 변주 */

    /* ① 따뜻한 패드 — 4박을 길게 받쳐 주는 화성 */
    pad(t, [ch[0], ch[1], ch[2]], b * 4 + 0.9, 0.05,
      { attack: 0.9, hold: 1.8, release: 2.0, lp: 1500, lp2: 2200, wet: 0.6, bus: bus });

    /* ② 워킹 베이스 — 4분음표: 근음 → 5도 → 옥타브 → 4도 경과음(다음 마디로 이어짐) */
    var root = bar.bass;
    var walk = hi ? [root, root * 1.5, root * 2, root * 1.25] : [root, root * 1.5, root * 2, root * 1.335];
    for (var q = 0; q < 4; q++) {
      tone({ t: t + q * b, f: walk[q], dur: b * 0.9, gain: 0.078, type: 'triangle', attack: 0.02, hold: 0.05, release: b * 0.72, lp: 680, wet: 0.22, bus: bus });
      tone({ t: t + q * b, f: walk[q] * 2, dur: b * 0.45, gain: 0.017, type: 'sine', attack: 0.02, hold: 0.03, release: b * 0.4, lp: 1100, wet: 0.2, bus: bus });
    }

    /* ③ 부드러운 아르페지오 — 8분음표로 굴러가는 4화음 */
    var arp = [ch[0], ch[1], ch[2], ch[3], ch[2], ch[1], ch[2], ch[3]];
    for (var k = 0; k < 8; k++) {
      var f = arp[k] * (hi && k >= 4 ? 2 : 1);
      bell(t + k * b * 0.5, f, (k % 2 === 0 ? 0.024 : 0.016) * (hi ? 1.15 : 1), 1.35, { ratio: 2.0, index: 0.9, wet: 0.5, bus: bus });
    }

    /* ④ 멜로디 — 매 마디 조금씩 다른 잔잔한 피아노 선율 */
    var mel = cfg.melodies[bi];
    mel.forEach(function (n) {
      pianoNote(bus, t + n[1] * b, n[0] * (hi ? 2 : 1), hi ? 0.038 : 0.055, n[2] * b * 1.9);
    });

    /* ⑤ 아주 여린 리듬 — 1·3박 소프트 킥, 2·4박 셰이커 */
    thump(t, 0.06, 92, 44, 0.26, { bus: bus });
    thump(t + 2 * b, 0.04, 88, 44, 0.24, { bus: bus });
    [1, 3].forEach(function (s) {
      noise({ t: t + s * b, dur: 0.08, gain: 0.012, filter: 'highpass', f: 6500, attack: 0.004, hold: 0.01, release: 0.07, wet: 0.25, bus: bus });
    });

    /* ⑥ 프레이즈가 바뀔 때 멀리 스치는 별빛 */
    if (bi === 0) {
      noise({ t: t + 1.2, dur: 3.0, gain: 0.008, filter: 'highpass', f: 5400, attack: 1.2, hold: 0.5, release: 2.2, wet: 0.8, bus: bus });
    }
    this.bar++;
  };

  /* ═══════════════════════════════════════════════════════════════════════
   *  🎲 v205 — 성운 하이로우 전용 서스펜스 BGM (카지노 · 우주 서스펜스)
   *  · 묵직한 서브 베이스 드론 + 신스 아르페지오 + 심장박동 펄스(루브-덥)
   *  · 연승 텐션(0~3): 0 대기 · 1 (1~3연승) · 2 (4~5연승) · 3 (6~7연승)
   *    텐션이 오를수록 심장박동이 2배로 촘촘해지고, 아르페지오가 16분음표로
   *    촘촘해지며 필터가 열리고, 마디 끝 라이저·저음 스탭·크래시가 더해집니다.
   *  · 4마디 루프(Dm7 → B♭maj7 → Gm7 → A7) · 모든 소리는 bgm 버스로 나갑니다.
   * ===================================================================== */
  var HL_CFG = {
    key: 'hl', gain: 0.5, duck: 0.09, wet: 0.5, beat: 0.54,
    bars: [
      { root: 73.42, ch: [146.83, 174.61, 220.00, 261.63] },   /* Dm7    D2 · D3 F3 A3 C4 */
      { root: 58.27, ch: [116.54, 146.83, 174.61, 220.00] },   /* B♭maj7 B♭1 · B♭2 D3 F3 A3 */
      { root: 98.00, ch: [196.00, 233.08, 293.66, 349.23] },   /* Gm7    G2 · G3 B♭3 D4 F4 */
      { root: 55.00, ch: [110.00, 138.59, 164.81, 196.00] }    /* A7     A1 · A2 C#3 E3 G3 */
    ]
  };
  function hlTensionOf(streak) {
    var s = Math.max(0, Math.floor(Number(streak) || 0));
    if (s <= 0) return 0;
    if (s <= 3) return 1;
    if (s <= 5) return 2;
    return 3;
  }
  function HlBgmLoop(cfg) {
    var self = this;
    this.cfg = cfg;
    this.ended = false;
    this.t0 = ctx.currentTime;
    this.bar = 0;
    this.nextAt = 380;
    this.level = cfg.gain;
    this.streak = 0;
    this.tension = 0;
    this.gainNode = gainNode(0);
    this.gainNode.__cat = 'bgm';
    this.lp = bq('lowpass', 2200, 0.7);
    this.gainNode.connect(this.lp);
    this.lp.connect(musicBus);
    this.timer = setInterval(function () { self.tick(); }, 200);
    this.tick();
  }
  HlBgmLoop.prototype.setTension = function (streak) {
    this.streak = Math.max(0, Math.floor(Number(streak) || 0));
    this.tension = hlTensionOf(this.streak);
    try { if (this.lp) this.lp.frequency.value = 2200 + this.tension * 520; } catch (e) {}
    return this.tension;
  };
  HlBgmLoop.prototype.tick = function () {
    if (!ctx || this.ended) return;
    var nowMs = (ctx.currentTime - this.t0) * 1000;
    var horizon = nowMs + 1800;
    var prevCh = curCh; curCh = 'bgm';
    while (!this.ended && this.nextAt < horizon) {
      try { this.schedule(this.nextAt); } catch (e) {}
      this.nextAt += this.cfg.beat * 4 * 1000;
    }
    curCh = prevCh;
  };
  HlBgmLoop.prototype.schedule = function (ms) {
    var cfg = this.cfg, bus = this.gainNode, t = this.t0 + ms / 1000, b = cfg.beat;
    var bar = cfg.bars[this.bar % cfg.bars.length];
    var ch = bar.ch, T = this.tension || 0;
    /* ① 묵직한 서브 베이스 드론 */
    tone({ t: t, f: bar.root, dur: b * 4.2, gain: 0.12, type: 'sine', attack: 0.06, hold: b * 2.4, release: b * 1.7, wet: 0.08, bus: bus });
    tone({ t: t, f: bar.root * 2, dur: b * 4.0, gain: 0.03 + T * 0.004, type: 'triangle', lp: 360 + T * 90, attack: 0.14, hold: b * 2.0, release: b * 1.6, wet: 0.22, bus: bus });
    /* ② 심장박동 펄스 — 텐션이 오르면 2배로 촘촘하게 */
    for (var q = 0; q < 4; q++) {
      heartbeat(t + q * b, 0.15 + T * 0.03, true, { bus: bus });
      if (T >= 2) heartbeat(t + q * b + b * 0.5, 0.07 + T * 0.02, true, { bus: bus });
    }
    /* ③ 신스 아르페지오 — 기본 8분 · 텐션 2 이상은 16분 */
    var steps = T >= 2 ? 16 : 8;
    var stepLen = b / (steps / 4);
    var seq = T >= 2
      ? [ch[0], ch[1], ch[2], ch[3], ch[2], ch[1], ch[2], ch[3], ch[0], ch[2], ch[3], ch[2], ch[1], ch[3], ch[2], ch[1]]
      : [ch[0], ch[1], ch[2], ch[3], ch[2], ch[1], ch[2], ch[3]];
    for (var k = 0; k < steps; k++) {
      var f = seq[k] * (T >= 3 && k % 8 === 7 ? 2 : 1);
      tone({ t: t + k * stepLen, f: f, dur: stepLen * 1.35, gain: 0.024 + T * 0.007, type: 'sawtooth',
        lp: 760 + T * 640, lp2: 420 + T * 380, attack: 0.004, hold: 0.012, release: stepLen * 1.1, wet: 0.42, bus: bus });
      if (k % 4 === 0) bell(t + k * stepLen, f * 2, 0.017 + T * 0.004, 0.9, { ratio: 2.0, index: 0.9, wet: 0.5, bus: bus });
    }
    /* ④ 초침 틱 · 셰이커 — 텐션 1 이상 */
    if (T >= 1) {
      for (var h = 0; h < 8; h++) {
        noise({ t: t + h * b * 0.5, dur: 0.04, gain: 0.008 + T * 0.004, filter: 'highpass', f: 6200 + T * 500, attack: 0.001, hold: 0.003, release: 0.035, wet: 0.18, bus: bus });
      }
    }
    /* ⑤ 텐션 2 이상 — 마디 끝 라이저 */
    if (T >= 2) riser(t + b * 3, b, 0.016 + T * 0.006, 260, 2200 + T * 620, { bus: bus });
    /* ⑥ 텐션 3 — 저음 스탭 · 크래시로 6~7연승을 몰아붙임 */
    if (T >= 3) {
      brass(t, [ch[0], ch[1], ch[2]], b * 1.4, 0.042, { attack: 0.012, hold: 0.09, release: b, lp: 1900, wet: 0.5, bus: bus });
      crash(t, 0.028, b * 1.5, { bus: bus });
    }
    /* ⑦ 먼 우주 바람 */
    if (this.bar % 2 === 0) {
      noise({ t: t + 1.0, dur: 2.6, gain: 0.007, filter: 'bandpass', f: 320, f2: 1200, q: 0.8, attack: 1.0, hold: 0.4, release: 2.0, wet: 0.7, bus: bus });
    }
    this.bar++;
  };

  var BGM = {
    warp: { cfg: WARP_CFG, inst: null, want: false, duck: false },
    title: { cfg: TITLE_CFG, inst: null, want: false, duck: false },
    home: { cfg: TITLE_CFG, inst: null, want: false, duck: false, wantFresh: true, pendingSeek: false },
    special: { cfg: SPECIAL_CFG, inst: null, want: false, duck: false },
    cw: { cfg: CW_CFG, inst: null, want: false, duck: false },
    hl: { cfg: HL_CFG, inst: null, want: false, duck: false, streak: 0 }
  };

  function bgmStart(key) {
    if (key === 'home') key = 'title';          // 🏠 v188 — 'home' 은 타이틀(홈 메인 테마) BGM 의 별칭
    /* 🎵 v210 — 메인 화면(타이틀/홈) BGM 은 합성 BgmLoop 대신 mp3 HTMLAudio 로 재생 */
    if (key === 'title') return titleAudioStart();
    var b = BGM[key];
    if (!b) return null;
    b.want = true;                              /* 🔒 잠겨 있어도 '켜고 싶다'만 기억 */
    if (muted) return null;
    var c = ensure();
    if (!c) return null;
    if (b.inst) {                           // 이미 재생 중이면 덕킹만 해제
      bgmRamp(key, b.duck ? b.cfg.duck : b.cfg.gain, 1.2);
      return b.inst;
    }
    /* 🚫 잠긴(suspended) 컨텍스트에서 BgmLoop 를 먼저 만들어 두면 onCtxState 의
     *    'want && !inst' 조건이 거짓이 되어 영영 BGM 이 켜지지 않습니다.
     *    running 이 되는 순간(onCtxState · afterGestureResume)에서만 생성합니다. */
    if (c.state !== 'running') { tryResume(); return null; }
    try {
      b.inst = (key === 'cw') ? new CwBgmLoop(b.cfg) : (key === 'hl' ? new HlBgmLoop(b.cfg) : new BgmLoop(b.cfg));
      if (key === 'hl' && b.inst && b.inst.setTension) b.inst.setTension(b.streak || 0);
      var g = b.inst.gainNode.gain;
      g.setValueAtTime(0.0001, ctx.currentTime);
      g.linearRampToValueAtTime(b.duck ? b.cfg.duck : b.cfg.gain, ctx.currentTime + (key === 'title' ? 2.2 : (key === 'cw' ? 1.6 : (key === 'hl' ? 1.4 : 3.6))));
      b.inst.level = b.duck ? b.cfg.duck : b.cfg.gain;
    } catch (e) { b.inst = null; }
    return b.inst;
  }

  function bgmRamp(key, level, fade) {
    if (key === 'home') key = 'title';
    if (key === 'title') { titleAudioRamp(fade); return; }
    var b = BGM[key];
    if (!b || !b.inst || !ctx) return;
    var t = ctx.currentTime;
    var g = b.inst.gainNode.gain;
    try {
      g.cancelScheduledValues(t);
      g.setValueAtTime(Math.max(0.0001, g.value), t);
      g.linearRampToValueAtTime(Math.max(0.0001, level), t + Math.max(0.12, fade == null ? 0.8 : fade));
    } catch (e) {}
    b.inst.level = level;
  }

  function bgmDuck(key, on) {
    if (key === 'home') key = 'title';
    var b = BGM[key];
    if (!b) return;
    b.duck = !!on;
    if (key === 'title') {
      if (!b.inst) { if (!on) titleAudioStart(); return; }
      titleAudioRamp(on ? 0.7 : 1.4);
      return;
    }
    if (!b.inst) { if (!on) bgmStart(key); return; }
    bgmRamp(key, on ? b.cfg.duck : b.cfg.gain, on ? 0.7 : 1.4);
  }

  function bgmStop(key, fade) {
    if (key === 'home') key = 'title';
    if (key === 'title') { titleAudioStop(fade); return; }
    var b = BGM[key];
    if (!b) return;
    b.want = false;
    b.duck = false;
    if (!b.inst || !ctx) { b.inst = null; return; }
    var a = b.inst;
    b.inst = null;
    a.ended = true;
    if (a.timer) { clearInterval(a.timer); a.timer = null; }
    var ch = 'bgm';
    var f = fade == null ? 1.4 : fade;
    var t = ctx.currentTime;
    try {
      var g = a.gainNode.gain;
      g.cancelScheduledValues(t);
      g.setValueAtTime(Math.max(0.0001, g.value), t);
      g.exponentialRampToValueAtTime(0.0001, t + Math.max(0.05, f));
    } catch (e) {}
    later(function () { try { a.gainNode.disconnect(); } catch (e) {} }, (f + 0.4) * 1000, ch, 'stop');
  }

  /* ── 🎚️ HTMLAudio 페이드 헬퍼 (v210) ─────────────────────────────────────
   *  · 가벼운 타이머(40ms)로 audio.volume 을 페이드 — 이전 페이드 타이머는 항상 취소
   *  · easePow(선택, v211): 1=선형 / 2.2=p^2.2 아주 완만한 ease-in 곡선
   *  · Web Audio 그래프와 무관하게 동작 → AudioContext 가 잠겨 있어도 <audio> 는 재생 가능 */
  function audioFade(el, target, ms, done, easePow) {
    if (!el) return null;
    var st = el.__fade || (el.__fade = { timer: 0, seq: 0 });
    st.seq += 1;
    var mySeq = st.seq;
    if (st.timer) { clearTimeout(st.timer); st.timer = 0; }
    var from = 0; try { from = Number(el.volume) || 0; } catch (e) { from = 0; }
    target = Math.max(0, Math.min(1, Number(target) || 0));
    var dur = Math.max(0, Number(ms) || 0);
    var pow = (easePow && Number(easePow) > 0) ? Number(easePow) : 1;
    if (dur <= 0 || Math.abs(target - from) < 0.002) {
      try { el.volume = target; } catch (e) {}
      el.__fading = false;
      if (typeof done === 'function') { try { done(); } catch (e) {} }
      return st;
    }
    el.__fading = true;
    var nowFn = (typeof performance !== 'undefined' && performance.now) ? function () { return performance.now(); } : function () { return Date.now(); };
    var t0 = nowFn();
    function tick() {
      if (st.seq !== mySeq) return;
      var p = Math.min(1, (nowFn() - t0) / dur);
      var q = (pow === 1) ? p : Math.pow(p, pow);
      try { el.volume = Math.max(0, Math.min(1, from + (target - from) * q)); } catch (e) {}
      if (p >= 1) {
        st.timer = 0; el.__fading = false;
        if (typeof done === 'function') { try { done(); } catch (e) {} }
        return;
      }
      st.timer = setTimeout(tick, 40);
    }
    st.timer = setTimeout(tick, 40);
    return st;
  }
  function audioCancelFade(el) {
    if (!el || !el.__fade) return;
    if (el.__fade.timer) { clearTimeout(el.__fade.timer); el.__fade.timer = 0; }
    el.__fade.seq += 1;
    el.__fading = false;
  }

  /* ── 🎵 v210 메인 화면(타이틀/홈) BGM — 전용 mp3 (HTMLAudio) ────────────
   *  · 기존 합성 BgmLoop 대신 assets/audio/main_bgm.mp3 를 루프 재생
   *  · 첫 제스처(pointerdown/click 등) 안에서 동기 play() → iOS/iPadOS 자동재생 해제
   *  · 진입/복귀 시 페이드 인, 다른 전용 BGM 화면(스페셜·전투·화폐전쟁·하이로우)에선
   *    페이드 아웃 후 pause, 숨긴 탭에서도 pause → 복귀 시 부드럽게 재개
   *  · 음소거 · 배경음악/마스터 볼륨 설정과 연동 (기존 BGM 레벨 기준)
   * -------------------------------------------------------------------- */
  var MAIN_BGM_SRC = 'assets/audio/main_bgm.mp3?v=212';
  var MAIN_BGM_GAIN = 0.90;          /* v210 — 타이틀 main_bgm(정규화 -10.5 LUFS) 이 또렷하게 들리도록 0.9 */
  var mainAudio = null;
  var mainRetryArmed = false;
  function titleAudioVol() {
    var v = mixGainOf('bgm') * mixGainOf('master') * MAIN_BGM_GAIN;
    if (BGM.title && BGM.title.duck) v *= 0.3;
    return Math.max(0, Math.min(1, v));
  }
  function mainAudioEnsure() {
    if (mainAudio) return mainAudio;
    try {
      var a = new Audio();
      a.preload = 'metadata';
      a.loop = true;
      a.setAttribute('data-main-bgm', '1');
      a.src = MAIN_BGM_SRC;
      a.addEventListener('error', function () {});
      mainAudio = a;
    } catch (e) { mainAudio = null; }
    return mainAudio;
  }
  function mainAudioSync() {
    if (!mainAudio) return;
    var want = titleAudioVol();
    try {
      if (!mainAudio.__fading) mainAudio.volume = want;
      mainAudio.muted = !!muted || want <= 0;
    } catch (e) {}
  }
  function mainBgmArmRetry() {
    if (mainRetryArmed) return;
    mainRetryArmed = true;
    /* 자동재생 거부 → 다음 첫 제스처에서 다시 재생 (제스처 핸들러가 mainBgmGestureKick 호출) */
    setTimeout(function () { mainRetryArmed = false; }, 5000);
  }
  function titleAudioRamp(fade) {
    if (!BGM.title.inst) return;
    var target = titleAudioVol();
    BGM.title.inst.level = target;
    if (!mainAudio || mainAudio.paused) return;
    audioFade(mainAudio, target, Math.round((fade == null ? 0.8 : Number(fade)) * 1000));
  }
  function titleAudioStart() {
    var b = BGM.title;
    b.want = true;
    if (muted || mixGainOf('bgm') <= 0) return null;
    if (typeof document !== 'undefined' && document.hidden) return null;
    var a = mainAudioEnsure(); if (!a) return null;
    var target = titleAudioVol();
    var paused = true; try { paused = !!a.paused; } catch (e) { paused = true; }
    if (paused) {
      var inst = { audio: a, level: target, ended: false };
      b.inst = inst;
      try { a.muted = false; a.volume = 0; } catch (e) {}
      try {
        var pr = a.play();
        if (pr && pr.then) pr.then(function () {}, function () {
          /* 자동재생 거부 — want 는 유지하고 다음 제스처에서 다시 시도 */
          if (b.inst === inst) b.inst = null;
          mainBgmArmRetry();
        });
      } catch (e) { b.inst = null; mainBgmArmRetry(); return null; }
      audioFade(a, target, 1400);
      return inst;
    }
    if (!b.inst) b.inst = { audio: a, level: target, ended: false };
    b.inst.level = target;
    try { a.muted = !!muted || target <= 0; } catch (e) {}
    audioFade(a, target, 700);
    return b.inst;
  }
  function titleAudioStop(fade) {
    var b = BGM.title;
    b.want = false; b.duck = false;
    if (b.inst) b.inst.ended = true;
    b.inst = null;
    var a = mainAudio; if (!a) return;
    var f = (fade == null) ? 1200 : Math.max(0, Number(fade) * 1000);
    if (typeof document !== 'undefined' && document.hidden) {
      audioCancelFade(a);
      try { a.pause(); } catch (e) {}
      return;
    }
    audioFade(a, 0, f, function () {
      if (BGM.title.want) return;      /* 페이드 아웃 도중 다시 시작됐으면 멈추지 않음 */
      try { a.pause(); } catch (e) {}
    });
  }
  /** 제스처 핸들러 안에서 호출 — 메인 BGM 이 멈춰 있고 재생 의사가 있으면 동기 play() */
  function mainBgmGestureKick() {
    try {
      if (BGM.title.want && !muted && mixGainOf('bgm') > 0 && !(typeof document !== 'undefined' && document.hidden)) {
        var a = mainAudio;
        if (!a || a.paused) titleAudioStart();
      }
    } catch (e) {}
    /* 🍎 iOS/Safari — 로그인 클릭 같은 제스처 순간에 main_bgm 오디오 엘리먼트를 한 번 '재생 허가' 받아 둡니다.
     *   (타이틀이 곧바로 뜨자마자 프로그램으로 play() 해도 막히지 않게) */
    try {
      if (!BGM.title.want) {
        var am = mainAudioEnsure();
        if (am && !am.__blessed) {
          am.__blessed = true;
          try { am.volume = 0; var bp = am.play(); if (bp && bp.then) bp.then(function () { if (!BGM.title.want) { try { am.pause(); am.currentTime = 0; am.volume = 0; } catch (e) {} } }, function () {}); } catch (e) {}
        }
      }
    } catch (e) {}
    try { homeBgmGestureKick(); } catch (e) {}
  }

  /* ── 🏠 v210 홈 화면 플레이리스트 BGM — 조각들을 랜덤 시점 재생 ──────────
   *  · assets/audio/home_bgm_*.mp3 (연주 4조각 + 보컬 플레이리스트 2조각, ffmpeg 로 80kbps 분할)
   *  · v211 — 보컬 플레이리스트(home_bgm_v_1)에서 중국어 곡 구간만 덜어내고 나머지 곡은 유지
   *  · 홈에 들어올 때마다 랜덤 조각 선택 → loadedmetadata 시점에 랜덤 시작 위치로 점프 → 페이드 인
   *  · v211 — HOME_BGM_GAIN 0.25(잔잔하게) · 페이드 인 3.7초 ease-in(p^2.2) · seek(seeked) 완료 후 volume 0 부터 시작
   *  · 조각이 끝나기 약 2초 전(또는 ended) 다음 랜덤 조각으로 페이드 아웃/인 교차 재생
   *  · <audio preload="none"> — 홈 진입/제스처 때만 스트리밍 로드 (state · localStorage 저장 0)
   *  · 타이틀 화면은 main_bgm.mp3 유지 (이 플레이리스트는 홈 전용)                  */
  var HOME_BGM_SRCS = [
    'assets/audio/home_bgm_1.mp3?v=212', 'assets/audio/home_bgm_2.mp3?v=212',
    'assets/audio/home_bgm_3.mp3?v=212', 'assets/audio/home_bgm_4.mp3?v=212',
    'assets/audio/home_bgm_v_1.mp3?v=212', 'assets/audio/home_bgm_v_2.mp3?v=212'
  ];
  var HOME_BGM_GAIN = 0.25;          /* v211 — 홈 플레이리스트는 더 잔잔하게 (0.50 → 0.25) */
  var HOME_BGM_FADE_IN = 3700;       /* v211 — 홈 진입 페이드 인 3.7초 */
  var HOME_BGM_FADE_CURVE = 2.2;     /* v211 — ease-in(p^2.2): 첫 1초는 속삭이듯 작게, 이후 서서히 */
  var homeAudio = null;
  var homeTrack = -1;
  var homeSwitching = false;
  var homeMetaCount = 0;
  var homePlayToken = 0;
  var homeRangeOk = null;          /* null=미확인 · true=206 스트리밍 가능 · false=Range 미지원 서버(Worker 에셋 등) */
  var homeRangeProbing = null;
  var homeBlobUrls = {};
  var homeBlobLoading = {};
  var homeBlobOrder = [];
  var homeCurIsBlob = false;
  /** v211 — 랜덤 시점 점프(seek)가 끝난 뒤에 volume 0 → ease-in 곡선으로 서서히 페이드 인 */
  function homeFadeInAfterSeek(a, token, fadeMs) {
    if (!a) return;
    var begun = false;
    var begin = function () {
      if (begun) return; begun = true;
      try { a.removeEventListener('seeked', begin); } catch (e) {}
      var stopLock = function () {
        if (!BGM.home) return;
        BGM.home.lockFade = false;
        /* v211 — 페이드 인 도중 덕킹이 풀렸다면(lockFade 로 건너뛴 duck 해제) 지금 목표 볼륨으로 맞춰 줌 */
        try {
          if (BGM.home.want && homeAudio && !homeAudio.paused && !muted && mixGainOf('bgm') > 0) {
            var tv = homeBgmTargetVol();
            if (Math.abs((Number(homeAudio.volume) || 0) - tv) > 0.001) audioFade(homeAudio, tv, 500);
          }
        } catch (e) {}
      };
      if (token != null && token !== homePlayToken) { stopLock(); return; }
      if (!BGM.home || !BGM.home.want) { stopLock(); return; }
      if (muted || mixGainOf('bgm') <= 0) { stopLock(); return; }
      try { a.volume = 0; a.muted = false; } catch (e) {}
      try {
        var p = a.play();
        if (p && p.catch) p.catch(function () {});
      } catch (e) {}
      audioFade(a, homeBgmTargetVol(), fadeMs == null ? HOME_BGM_FADE_IN : fadeMs, stopLock, HOME_BGM_FADE_CURVE);
    };
    try { a.addEventListener('seeked', begin); } catch (e) {}
    /* seeked 가 오지 않는 환경 대비 — 그래도 그때까지 volume 은 0 이라 소리 튐 없음 */
    setTimeout(begin, 800);
  }
  function homeBgmTargetVol() {
    var v = mixGainOf('bgm') * mixGainOf('master') * HOME_BGM_GAIN;
    if (BGM.home && BGM.home.duck) v *= 0.3;
    return Math.max(0, Math.min(1, v));
  }
  function homePickTrack(avoid) {
    var n = HOME_BGM_SRCS.length;
    var i = Math.floor(Math.random() * n) % n;
    if (n > 1 && i === avoid) i = (i + 1 + Math.floor(Math.random() * (n - 1))) % n;
    return i;
  }
  function homeSeekRandom(a) {
    var dur = 0; try { dur = Number(a.duration) || 0; } catch (e) { dur = 0; }
    var max = Math.max(0, dur - 30);
    var t = max > 0 ? Math.floor(Math.random() * max) : 0;
    try { a.currentTime = t; } catch (e) {}
    return t;
  }
  function homeAudioSync() {
    if (!homeAudio) return;
    var want = homeBgmTargetVol();
    try {
      if (!homeAudio.__fading) homeAudio.volume = want;
      homeAudio.muted = !!muted || want <= 0;
    } catch (e) {}
  }
  /* 🔎 Range(206) 지원 확인 — GitHub Pages 는 206, Cloudflare Worker 에셋은 200(전체)을 돌려줘
   *    currentTime 점프가 안 됩니다. 미지원이면 같은 조각을 Blob URL 로 받아 시점 점프를 살립니다. */
  function homeProbeRange() {
    if (homeRangeOk !== null) return Promise.resolve(homeRangeOk);
    if (homeRangeProbing) return homeRangeProbing;
    try {
      homeRangeProbing = fetch(HOME_BGM_SRCS[0], { headers: { Range: 'bytes=0-1' }, cache: 'force-cache' })
        .then(function (r) {
          homeRangeOk = !!(r && r.status === 206);
          try { if (r && r.body && r.body.cancel) r.body.cancel(); } catch (e) {}
          return homeRangeOk;
        }, function () { homeRangeOk = true; return true; })
        .then(function (v) { homeRangeProbing = null; return v; });
    } catch (e) { homeRangeOk = true; homeRangeProbing = null; return Promise.resolve(true); }
    return homeRangeProbing;
  }
  function homeBlobUrl(track, cb) {
    if (homeBlobUrls[track]) { cb(homeBlobUrls[track]); return; }
    if (homeBlobLoading[track]) { homeBlobLoading[track].then(function (u) { cb(u); }); return; }
    try {
      homeBlobLoading[track] = fetch(HOME_BGM_SRCS[track]).then(function (r) {
        if (!r || !r.ok) throw new Error('fetch');
        return r.blob();
      }).then(function (blob) {
        var u = URL.createObjectURL(blob);
        homeBlobUrls[track] = u;
        homeBlobOrder.push(track);
        while (homeBlobOrder.length > 2) {
          var old = homeBlobOrder.shift();
          if (old !== track && homeBlobUrls[old]) { try { URL.revokeObjectURL(homeBlobUrls[old]); } catch (e) {} delete homeBlobUrls[old]; }
        }
        homeBlobLoading[track] = null;
        return u;
      }, function () { homeBlobLoading[track] = null; return null; });
      homeBlobLoading[track].then(function (u) { cb(u); });
    } catch (e) { cb(null); }
  }
  function homeBgmEnsure() {
    if (homeAudio) return homeAudio;
    try {
      var a = new Audio();
      a.preload = 'none';
      a.loop = false;
      a.setAttribute('data-home-bgm', '1');
      a.addEventListener('loadedmetadata', function () {
        homeMetaCount += 1;
        if (!BGM.home || !BGM.home.want || !BGM.home.pendingSeek) return;
        if (homeRangeOk === false && !homeCurIsBlob) return;   /* Range 미지원 → Blob 도착 후 점프 */
        BGM.home.pendingSeek = false;
        BGM.home.lockFade = true;         /* v211 — seek~ease-in 페이드가 끝날 때까지 다른 호출이 덮어쓰지 않음 */
        try { a.volume = 0; } catch (e) {}
        homeSeekRandom(a);
        try { a.muted = false; } catch (e) {}
        /* v211 — currentTime 점프(seeked)가 끝난 뒤에 volume 0 에서 ease-in 페이드 인 시작 */
        homeFadeInAfterSeek(a, homePlayToken, HOME_BGM_FADE_IN);
      });
      a.addEventListener('ended', function () {
        if (!BGM.home || !BGM.home.want) return;
        if (muted || mixGainOf('bgm') <= 0) return;
        if (typeof document !== 'undefined' && document.hidden) return;
        homeNextChunk();
      });
      a.addEventListener('timeupdate', function () {
        if (!BGM.home || !BGM.home.want || homeSwitching) return;
        if (muted || mixGainOf('bgm') <= 0) return;
        if (typeof document !== 'undefined' && document.hidden) return;
        var dur = Number(a.duration) || 0, t = Number(a.currentTime) || 0;
        if (dur > 40 && (dur - t) <= 2.0) homeNextChunk();
      });
      a.addEventListener('error', function () {});
      homeAudio = a;
    } catch (e) { homeAudio = null; }
    return homeAudio;
  }
  function homeApplySrc(src, isBlob, token) {
    var a = homeAudio; if (!a) return;
    if (token !== homePlayToken || !BGM.home || !BGM.home.want) { homeSwitching = false; return; }
    homeCurIsBlob = !!isBlob;
    try { a.src = src; a.load(); } catch (e) {}
    try { a.volume = 0; a.muted = false; } catch (e) {}
    BGM.home.pendingSeek = true;
    try {
      var p = a.play();
      if (p && p.catch) p.catch(function () {});
    } catch (e) { BGM.home.pendingSeek = false; homeSwitching = false; return; }
    homeSwitching = false;
    /* loadedmetadata 가 오지 않는 환경 대비 안전장치 */
    setTimeout(function () {
      if (token === homePlayToken && BGM.home && BGM.home.pendingSeek && BGM.home.want && homeAudio && !homeAudio.paused && (homeRangeOk !== false || homeCurIsBlob)) {
        BGM.home.pendingSeek = false;
        BGM.home.lockFade = true;
        try { homeAudio.volume = 0; } catch (e) {}
        homeSeekRandom(homeAudio);
        homeFadeInAfterSeek(homeAudio, token, HOME_BGM_FADE_IN);
      }
    }, 1800);
  }
  function homePlayTrack(track) {
    var a = homeBgmEnsure(); if (!a) return;
    homeTrack = track;
    var token = ++homePlayToken;
    homeSwitching = true;
    homeApplySrc(HOME_BGM_SRCS[track], false, token);   /* 제스처 안에서 즉시 동기 play() (iOS 자동재생 해제) */
    homeProbeRange().then(function (ok) {
      if (ok || token !== homePlayToken || !BGM.home || !BGM.home.want) return;
      homeBlobUrl(track, function (u) {
        if (token !== homePlayToken || !BGM.home || !BGM.home.want) return;
        if (u) homeApplySrc(u, true, token);
        else { homeRangeOk = true; homeApplySrc(HOME_BGM_SRCS[track], false, token); }
      });
    });
  }
  /** 다음 랜덤 조각으로 페이드 아웃 → (랜덤 시점) → 페이드 인 */
  function homeNextChunk() {
    if (homeSwitching) return false;
    if (!BGM.home || !BGM.home.want) return false;
    if (muted || mixGainOf('bgm') <= 0) return false;
    if (typeof document !== 'undefined' && document.hidden) return false;
    var a = homeAudio; if (!a) return false;
    homeSwitching = true;
    var next = homePickTrack(homeTrack);
    var swap = function () {
      if (!BGM.home || !BGM.home.want) { homeSwitching = false; return; }
      try { a.pause(); } catch (e) {}
      homePlayTrack(next);
    };
    var paused = true; try { paused = !!a.paused; } catch (e) { paused = true; }
    if (paused) { swap(); return true; }
    audioFade(a, 0, 1500, swap);
    return true;
  }
  function homeBgmStart() {
    var b = BGM.home;
    b.want = true;
    if (muted || mixGainOf('bgm') <= 0) return null;
    if (typeof document !== 'undefined' && document.hidden) return null;
    var a = homeBgmEnsure(); if (!a) return null;
    var target = homeBgmTargetVol();
    var paused = true; try { paused = !!a.paused; } catch (e) { paused = true; }
    if (!b.inst) b.inst = { audio: a, level: target, ended: false };
    b.inst.level = target;
    /* v211 — seek 대기/3.7초 ease-in 페이드 인 도중에는 다시 불려도 600ms 페이드로 덮어쓰지 않음 */
    if (b.pendingSeek || b.lockFade) return b.inst;
    if (paused) {
      if (b.wantFresh || homeTrack < 0 || !a.src) {
        b.wantFresh = false;
        homePlayTrack(homePickTrack(homeTrack));
      } else {
        try {
          var p = a.play();
          if (p && p.catch) p.catch(function () {});
        } catch (e) {}
        audioFade(a, target, 900);
      }
    } else {
      audioFade(a, target, 600);
    }
    return b.inst;
  }
  function homeBgmStop(fade) {
    var b = BGM.home;
    b.want = false; b.duck = false; b.wantFresh = true; b.pendingSeek = false; b.lockFade = false;
    homeSwitching = false;
    homePlayToken += 1;
    if (b.inst) b.inst.ended = true;
    b.inst = null;
    var a = homeAudio; if (!a) return;
    if (typeof document !== 'undefined' && document.hidden) {
      audioCancelFade(a);
      try { a.pause(); } catch (e) {}
      return;
    }
    var f = (fade == null) ? 900 : Math.max(0, Number(fade) * 1000);
    audioFade(a, 0, f, function () {
      if (BGM.home && BGM.home.want) return;
      try { a.pause(); } catch (e) {}
    });
  }
  function homeBgmDuck(on) {
    var b = BGM.home;
    b.duck = !!on;
    if (!b.inst) { if (!on) homeBgmStart(); return; }
    if (b.pendingSeek || b.lockFade) return;     /* v211 — 첫 진입 ease-in 페이드 인은 건드리지 않음 */
    if (homeAudio && !homeAudio.paused) audioFade(homeAudio, homeBgmTargetVol(), on ? 600 : 1200);
  }
  function homeBgmRamp(fade) {
    if (!BGM.home.inst) return;
    if (BGM.home.pendingSeek || BGM.home.lockFade) return;
    var target = homeBgmTargetVol();
    BGM.home.inst.level = target;
    if (!homeAudio || homeAudio.paused) return;
    audioFade(homeAudio, target, Math.round((fade == null ? 0.8 : Number(fade)) * 1000));
  }
  function homeBgmGestureKick() {
    try {
      if (!BGM.home.want || muted || mixGainOf('bgm') <= 0) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      var a = homeAudio;
      if (!a || a.paused) homeBgmStart();
    } catch (e) {}
  }

  /* ── 🍋 스페셜 뽑기 BGM — Special Warp · Special Partner 전용 곡 ────────── */
  /* ── 🎵 v211 스페셜 뽑기 BGM — 탭별 1:1 전용 곡 ─────────────────────────────
   *  · 0 = LEMONADE (special_bgm.mp3) → 스페셜 파트너/장비 워프 탭 (specialpartner)
   *  · 1 = Kiss n tell (special_bgm_2.mp3) → 산타 카리나 스페셜 캐릭터 워프 탭 (special)
   *  · 배너 진입 시 약 1.3초 페이드 인 · 탭을 바꾸면 페이드 아웃 → 전환 → 페이드 인 (겹침 0)
   *  · 뽑기 연출(summonSceneOn) 중에도 stop 하지 않고 가볍게 duck 만 해 계속 들림
   *  · 곡이 끝나면 같은 곡을 처음부터 부드럽게 다시 재생
   *  · ★5 카드 공개 화면(openFiveCinema)에서는 Kiss n tell 을 인트로 0초가 아닌
   *    KISS_N_TELL_START_SEC('Dee-da-da-dee' 훅) 지점부터 페이드 인 · 그 화면에 머무는 동안 훅 구간 반복
   *  · ★5 화면을 떠나면(감상 완료 · SKIP · 다음 카드) kissStop(): ~0.35초 페이드 아웃 후 pause
   *  · 결과 화면에선 배너 BGM 정지 · 배너로 완전히 돌아오면 그 탭의 전용 곡을 부드럽게 재개
   *  · 이탈 시 약 0.75초 페이드 아웃 후 pause (숨긴 탭에서는 즉시 정지)
   *  · 볼륨은 기존 BGM 레벨의 약 0.58 배 — 다른 화면 BGM 은 그대로
   *  · 음소거 · BGM 볼륨 설정(mix)과 연동, play() rejection 안전 catch
   * -------------------------------------------------------------------- */
  var SPECIAL_BGM_SRCS = ['assets/audio/special_bgm.mp3?v=212', 'assets/audio/special_bgm_2.mp3?v=212'];
  var SPECIAL_BGM_GAIN = 0.58;
  /* ⭐ v211 — Kiss n tell 시작 지점(초). 인트로(0~7s)가 아니라 'Dee-da-da-dee' 훅이 시작되는 곳.
   *   · special_bgm_2.mp3: 0~7.0s 인트로 → 7.0~22.7s 1절 → 23.3s~ 훅(Dee-da-da-dee ... I wanna kiss n tell)
   *   · 한 곳에서 미세 조정: 이 상수만 바꾸면 됩니다. */
  var KISS_N_TELL_START_SEC = 22.9;
  var KISS_N_TELL_FADE_IN = 1300;
  /* 🍋 v211 — LEMONADE 시작 지점(초). 'I'll make it LEMONADE, no way, no way' 훅이 시작되는 곳.
   *   · special_bgm.mp3: 0~7s 인트로 → 7~60s 빌드업/1절 → 60s 후렴 → 67.8s "I'll make it LEMONADE" → 69.8s "No way, no way"
   *   · 한 곳에서 미세 조정: 이 상수만 바꾸면 됩니다. */
  var LEMONADE_START_SEC = 67.25;
  var LEMONADE_FADE_IN = 1200;
  function specialRevealStartSec() { return specialTrack === 0 ? LEMONADE_START_SEC : KISS_N_TELL_START_SEC; }
  var specialAudio = null;
  var specialTrack = -1;
  var specialNeedPick = true;
  var specialSwitching = false;
  var specialKissScreen = false;      /* ★5 공개 화면 모드(훅 반복) vs 배너 모드 */
  function specialBgmVol() {
    var v = mixGainOf('bgm') * mixGainOf('master') * SPECIAL_BGM_GAIN;
    if (BGM.special && BGM.special.duck) v *= 0.4;
    return Math.max(0, Math.min(1, v));
  }
  function specialAudioApplyTrack(i) {
    if (!specialAudio) return;
    specialTrack = i;
    try {
      specialAudio.src = SPECIAL_BGM_SRCS[i];
      specialAudio.load();
    } catch (e) {}
  }
  /** 현재 트랙을 startSec 지점으로 옮겨 volume 0 → 페이드 인 재생 (메타데이터 로드 → seek → play 순서 보장) */
  function specialPlayFrom(startSec, fadeInMs) {
    var a = specialAudio; if (!a) return false;
    if (muted || mixGainOf('bgm') <= 0) return false;
    if (typeof document !== 'undefined' && document.hidden) return false;
    audioCancelFade(a);
    try { a.volume = 0; a.muted = false; } catch (e) {}
    var gone = false;
    var go = function () {
      if (gone) return; gone = true;
      try { a.removeEventListener('loadedmetadata', go); } catch (e) {}
      try { a.currentTime = startSec; } catch (e) {}
      try {
        var p = a.play();
        if (p && p.catch) p.catch(function () {});
      } catch (e) { return; }
      audioFade(a, specialBgmVol(), fadeInMs == null ? 900 : fadeInMs);
    };
    if (a.readyState >= 1) { go(); return true; }
    try { a.addEventListener('loadedmetadata', go); } catch (e) {}
    try { a.load(); } catch (e) {}
    setTimeout(go, 1000);      /* 메타데이터가 늦게 와도 volume 0 인 채로 시작 */
    return true;
  }
  /** ★5/파트너 공개 화면에 머무는 동안 곡 끝자락 → 훅 지점으로 부드럽게 되감기 */
  function specialReplayKissHook() {
    var a = specialAudio; if (!a) return false;
    if (specialSwitching) return false;
    if (muted || mixGainOf('bgm') <= 0) return false;
    if (typeof document !== 'undefined' && document.hidden) return false;
    specialSwitching = true;
    audioFade(a, 0, 220, function () {
      specialSwitching = false;
      specialPlayFrom(specialRevealStartSec(), specialTrack === 0 ? LEMONADE_FADE_IN : KISS_N_TELL_FADE_IN);
    });
    return true;
  }
  /** 탭 전환 크로스페이드: 현재 곡 페이드 아웃 → 종료 → 다음 곡 처음부터 페이드 인 (겹침 0) */
  function specialCrossfadeNext(forceTrack, outMs, inMs) {
    if (specialSwitching) return false;
    if (muted || mixGainOf('bgm') <= 0) return false;
    if (typeof document !== 'undefined' && document.hidden) return false;
    var a = specialAudioEnsure(); if (!a) return false;
    var next = (typeof forceTrack === 'number') ? forceTrack : ((specialTrack === 0) ? 1 : 0);
    if (!a.src) {
      specialAudioApplyTrack(next);
      try { a.currentTime = 0; } catch (e) {}
      specialAudioPlay(inMs == null ? 1200 : inMs);
      return true;
    }
    specialSwitching = true;
    var switchNow = function () {
      try { a.pause(); } catch (e) {}
      specialAudioApplyTrack(next);
      try { a.currentTime = 0; } catch (e) {}
      specialSwitching = false;
      specialAudioPlay(inMs == null ? 1200 : inMs);
    };
    var paused = true; try { paused = !!a.paused; } catch (e) { paused = true; }
    if (paused) { switchNow(); return true; }
    audioFade(a, 0, outMs == null ? 700 : outMs, switchNow);
    return true;
  }
  function specialAudioEnsure() {
    if (specialAudio) return specialAudio;
    try {
      var a = new Audio();
      a.preload = 'auto';
      a.loop = false;
      a.setAttribute('data-special-bgm', '1');
      a.addEventListener('ended', function () {
        /* 곡이 끝나면: ★5/파트너 공개 화면이면 훅부터 다시 / 배너면 그 탭의 전용 곡을 처음부터 다시 */
        if (!BGM.special.want || muted || mixGainOf('bgm') <= 0) return;
        if (typeof document !== 'undefined' && document.hidden) return;
        if (specialKissScreen) specialPlayFrom(specialRevealStartSec(), specialTrack === 0 ? LEMONADE_FADE_IN : KISS_N_TELL_FADE_IN);
        else specialPlayFrom(0, 900);
      });
      a.addEventListener('timeupdate', function () {
        /* ★5/파트너 공개 화면: 끝나기 약 1.8초 전에 그 곡의 훅 지점으로 부드럽게 되감기 */
        if (!BGM.special.want || specialSwitching) return;
        if (muted || mixGainOf('bgm') <= 0) return;
        if (typeof document !== 'undefined' && document.hidden) return;
        if (!specialKissScreen) return;
        var dur = Number(a.duration) || 0, t = Number(a.currentTime) || 0;
        var st0 = specialRevealStartSec();
        if (dur > st0 + 20 && (dur - t) <= 1.8) specialReplayKissHook();
      });
      a.addEventListener('error', function () {});
      specialAudio = a;
    } catch (e) { specialAudio = null; }
    return specialAudio;
  }
  function specialAudioSync() {
    if (!specialAudio) return;
    var v = specialBgmVol();
    try {
      specialAudio.muted = !!muted || v <= 0;
      if (!specialAudio.__fading) specialAudio.volume = v;
    } catch (e) {}
  }
  function specialAudioPlay(fadeInMs) {
    var a = specialAudio;
    if (!a) return false;
    if (muted || mixGainOf('bgm') <= 0) return false;
    if (typeof document !== 'undefined' && document.hidden) return false;
    try { a.muted = false; a.volume = 0; } catch (e) {}
    try {
      var p = a.play();
      if (p && p.catch) p.catch(function () {});
    } catch (e) { return false; }
    audioFade(a, specialBgmVol(), fadeInMs == null ? 1300 : fadeInMs);
    return true;
  }
  function specialAudioTryPlay() {
    var a = specialAudioEnsure();
    if (!a) return false;
    specialAudioSync();
    if (muted || mixGainOf('bgm') <= 0) return false;
    if (typeof document !== 'undefined' && document.hidden) return false;
    var paused = true; try { paused = !!a.paused; } catch (e) { paused = true; }
    if (paused) return specialAudioPlay(900);
    audioFade(a, specialBgmVol(), 450);
    return true;
  }
  /** ⭐ v211 — ★5/파트너 공개 화면 전용: 지정 트랙을 훅 지점부터 페이드 인 (idx 0=LEMONADE · 1=Kiss n tell) */
  function specialRevealPlay(idx, startSec, fadeInMs) {
    if (muted || mixGainOf('bgm') <= 0) return false;
    if (typeof document !== 'undefined' && document.hidden) return false;
    var a = specialAudioEnsure(); if (!a) return false;
    BGM.special.want = true;
    if (!BGM.special.inst) BGM.special.inst = { audio: a, level: specialBgmVol(), ended: false };
    BGM.special.inst.level = specialBgmVol();
    specialSwitching = false;
    var paused = true; try { paused = !!a.paused; } catch (e) { paused = true; }
    if (specialKissScreen && specialTrack === idx && !paused) {
      /* 이미 같은 공개 화면 곡 재생 중 — 볼륨만 자연스럽게 복구 */
      audioFade(a, specialBgmVol(), 500);
      return true;
    }
    var beginReveal = function () {
      audioCancelFade(a);
      try { a.pause(); } catch (e) {}
      specialKissScreen = true;
      specialTrack = idx;
      specialAudioApplyTrack(idx);
      try { a.volume = 0; } catch (e) {}
      specialPlayFrom(startSec, fadeInMs == null ? KISS_N_TELL_FADE_IN : fadeInMs);
    };
    if (paused) { beginReveal(); return true; }
    /* 배너 곡 재생 중 → 짧게 페이드 아웃 후 훅 지점부터 전환 (겹침 0) */
    audioFade(a, 0, 420, beginReveal);
    return true;
  }
  /** 산타 카리나 스페셜 캐릭터 ★5 공개 화면: Kiss n tell (22.9s 훅부터) */
  function specialKissPlay() { return specialRevealPlay(1, KISS_N_TELL_START_SEC, KISS_N_TELL_FADE_IN); }
  /** 스페셜 파트너 ★5 공개 화면: LEMONADE ('I'll make it LEMONADE, no way' 훅부터) */
  function specialLemonadePlay() { return specialRevealPlay(0, LEMONADE_START_SEC, LEMONADE_FADE_IN); }
  /** ★5 공개 화면을 떠날 때: Kiss n tell 짧게 페이드 아웃(기본 0.35초) 후 pause */
  function specialKissStop(fade) {
    var a = specialAudio;
    specialSwitching = false;
    specialNeedPick = true;
    specialKissScreen = false;
    if (!a) return;
    var f = (fade == null) ? 350 : Math.max(0, Number(fade) * 1000);
    audioCancelFade(a);
    if (typeof document !== 'undefined' && document.hidden) { try { a.pause(); } catch (e) {} return; }
    audioFade(a, 0, f, function () {
      try { a.pause(); } catch (e) {}
    });
  }
  /** 배너 진입/복귀: prefer(0=LEMONADE · 1=Kiss n tell) 곡으로 부드럽게 재생/전환 */
  function specialBgmStart(prefer) {
    var b = BGM.special;
    b.want = true;
    if (prefer === 0 || prefer === 1) b.trackPref = prefer;
    if (muted || mixGainOf('bgm') <= 0) return null;
    if (typeof document !== 'undefined' && document.hidden) return null;
    var a = specialAudioEnsure();
    if (!a) return null;
    specialKissScreen = false;
    var wantTrack = (b.trackPref === 0 || b.trackPref === 1) ? b.trackPref : 0;
    if (!b.inst) b.inst = { audio: a, level: specialBgmVol(), ended: false };
    b.inst.level = specialBgmVol();
    var paused = true; try { paused = !!a.paused; } catch (e) { paused = true; }
    if (!a.src || specialTrack !== wantTrack) {
      if (!a.src || paused) {
        specialSwitching = false;
        specialNeedPick = false;
        specialAudioApplyTrack(wantTrack);
        try { a.currentTime = 0; } catch (e) {}
        try { a.volume = 0; } catch (e) {}
        audioCancelFade(a);
        specialAudioPlay(1300);           /* 진입 페이드 인 (~1.3초) */
      } else {
        specialCrossfadeNext(wantTrack, 700, 1200);   /* 탭 전환 크로스페이드 */
      }
      return b.inst;
    }
    /* 같은 곡이 이미 재생 중이면 볼륨만 복구 (duck 해제 등) */
    specialSwitching = false;
    if (paused) { audioCancelFade(a); specialAudioPlay(1300); }
    else audioFade(a, specialBgmVol(), 500);
    return b.inst;
  }
  function specialBgmStop(fade) {
    var b = BGM.special;
    b.want = false;
    b.duck = false;
    if (b.inst) b.inst.ended = true;
    b.inst = null;
    specialSwitching = false;
    specialKissScreen = false;
    var a = specialAudio;
    if (a) {
      if (typeof document !== 'undefined' && document.hidden) {
        audioCancelFade(a);
        try { a.pause(); } catch (e) {}
      } else {
        var f = (fade == null) ? 750 : Math.max(0, Number(fade) * 1000);
        audioFade(a, 0, f, function () {
          if (BGM.special.want) return;
          try { a.pause(); } catch (e) {}
        });
      }
    }
    specialNeedPick = true;
  }
  /** 숨긴 탭에서 돌아왔을 때 스페셜 화면이면 이어서 재생 */
  function specialResumeIfWanted() {
    if (!BGM.special.want || muted || mixGainOf('bgm') <= 0) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    if (specialKissScreen) { specialKissPlay(); return; }
    specialAudioTryPlay();
  }
  function specialBgmState() {
    return {
      src: specialAudio ? String(specialAudio.src || '') : '',
      track: specialTrack,
      kiss: specialTrack === 1,
      kissScreen: !!specialKissScreen,
      kissStart: KISS_N_TELL_START_SEC,
      lemonadeStart: LEMONADE_START_SEC,
      trackPref: (BGM.special && (BGM.special.trackPref === 0 || BGM.special.trackPref === 1)) ? BGM.special.trackPref : null,
      paused: specialAudio ? !!specialAudio.paused : null,
      time: specialAudio ? Number(specialAudio.currentTime || 0) : 0,
      volume: specialAudio ? Number(specialAudio.volume || 0) : 0,
      target: specialBgmVol(),
      scale: SPECIAL_BGM_GAIN,
      fading: !!(specialAudio && specialAudio.__fading),
      switching: !!specialSwitching,
      wanted: !!BGM.special.want,
      tracks: SPECIAL_BGM_SRCS.slice()
    };
  }

  /* 레거시 이름 유지 (메인 = 도약 화면 BGM) */
  function mainBgmStart() { return bgmStart('warp'); }
  function mainBgmRamp(level, fade) { bgmRamp('warp', level, fade); }
  function mainBgmDuck(on) { bgmDuck('warp', on); }
  function mainBgmStop(fade) { bgmStop('warp', fade); }
  function titleBgmStart() { return bgmStart('title'); }
  function titleBgmDuck(on) { bgmDuck('title', on); }
  function titleBgmStop(fade) { bgmStop('title', fade); }

  function play(fn, key) {
    if (muted) return;
    var myCat = curCat, myCh = curCh, myKey = key || curKey || '';
    var inner = fn;
    fn = function (t) {
      var prevCat = curCat; curCat = myCat;
      var prevCh = curCh; curCh = myCh;
      beginEvent(myKey, myCh);
      try { inner(t); } catch (e) { noteError(e); } finally { endEvent(); curCat = prevCat; curCh = prevCh; }
    };
    ensureAudioSession();
    var c = ensure();                        // 컨텍스트 보장 + suspend/interrupted 면 resume 시도
    if (!c) return;                          // Web Audio 미지원
    /* 🔁 초고속 연타 방지 — 같은 효과음이 35ms 안에 다시 불리면 무시합니다.
     *    (스킵·결과 닫기 연타로 수십 개가 한꺼번에 울리던 클리핑 원인) */
    if (myKey) {
      var nowS = ctx.currentTime;
      var last = lastFire[myKey];
      if (last != null && (nowS - last) * 1000 < DEBOUNCE_MS) return;
      lastFire[myKey] = nowS;
    }
    if (c.state === 'running') {
      try { fn(ctx.currentTime); } catch (e) { noteError(e); }
      return;
    }
    /* 🔓 아직 잠겨 있을 때(iOS 첫 터치 직후 · 백그라운드 복귀 직후 · resume 비동기)
       — 소리를 버리지 않고 대기열에 넣어 두었다가 running 이 되는 순간 바로 재생합니다. */
    pending.push(fn);
    if (pending.length > 10) pending.shift();   // 대기열이 한꺼번에 터지지 않게 작게 유지
    tryResume();
    later(function () {
      var i = pending.indexOf(fn);
      if (i < 0) return;                     // 그 사이 flushPending 으로 재생됨
      if (ctx && ctx.state === 'running') { flushPending(); return; }
      tryResume();
      later(function () {
        var j = pending.indexOf(fn);
        if (j < 0) return;
        if (ctx && ctx.state === 'running') flushPending();
        else pending.splice(j, 1);           // 끝내 깨우지 못하면 정리 (다음 제스처에 새로 재생)
      }, 420);
    }, 120, myCh);
  }

  /* ── ⑤ UI 클릭감 ───────────────────────────────────────────────────── */
  function ui(kind) {
    if (muted) return;
    if (!ctx && !ensure()) return;
    var now = ctx.currentTime;
    if (kind === 'tap' && now - uiLast < 0.035) return;
    uiLast = now;
    play(function () {
      var t = ctx.currentTime + 0.004;
      if (kind === 'banner') {
        noise({ t: t, dur: 0.3, gain: 0.08, filter: 'bandpass', f: 620, f2: 2900, q: 1.1, attack: 0.02, hold: 0.02, release: 0.26, wet: 0.25 });
        tone({ t: t + 0.02, f: 523.25, dur: 0.2, gain: 0.05, type: 'triangle', release: 0.18 });
        return;
      }
      if (kind === 'tab') {
        tone({ t: t, f: 740, dur: 0.09, gain: 0.05, type: 'triangle', release: 0.08 });
        tone({ t: t + 0.045, f: 1108.73, dur: 0.11, gain: 0.04, type: 'triangle', release: 0.1 });
        return;
      }
      if (kind === 'open') {
        tone({ t: t, f: 392, f2: 587.33, dur: 0.2, gain: 0.065, type: 'triangle', release: 0.18 });
        noise({ t: t, dur: 0.14, gain: 0.03, filter: 'highpass', f: 2600, release: 0.12 });
        return;
      }
      if (kind === 'close') {
        tone({ t: t, f: 523.25, f2: 349.23, dur: 0.18, gain: 0.055, type: 'triangle', release: 0.16 });
        return;
      }
      if (kind === 'on') {
        tone({ t: t, f: 659.25, dur: 0.13, gain: 0.05, type: 'triangle', release: 0.12 });
        tone({ t: t + 0.08, f: 987.77, dur: 0.2, gain: 0.05, type: 'triangle', release: 0.18 });
        return;
      }
      if (kind === 'off') {
        tone({ t: t, f: 493.88, dur: 0.13, gain: 0.045, type: 'triangle', release: 0.12 });
        tone({ t: t + 0.08, f: 329.63, dur: 0.18, gain: 0.045, type: 'triangle', release: 0.16 });
        return;
      }
      /* 기본 마이크로 클릭 */
      noise({ t: t, dur: 0.03, gain: 0.06, filter: 'highpass', f: 3400, attack: 0.001, hold: 0.004, release: 0.025 });
      tone({ t: t, f: 1180, dur: 0.05, gain: 0.04, type: 'sine', release: 0.045 });
    });
  }

  /* ── ② SSS+ 뒷면 떨림 & 3D 플립 / 카드 공개 ───────────────────────── */
  var suspBus = null;

  function suspense() {
    if (muted) return;
    if (!ensure()) return;
    if (ctx.state !== 'running') { tryResume(); }
    if (suspBus) { try { suspBus.disconnect(); } catch (e) {} suspBus = null; }
    suspBus = gainNode(1);
    suspBus.connect(sfxBus);
    var g = suspBus;
    var t = ctx.currentTime + 0.02;
    var prev = routeBus;
    routeBus = g;
    try {
      /* 두근… 두근… 두근두근! (점점 빨라지고 커짐) */
      [[0, 0.1], [0.62, 0.14], [1.14, 0.18], [1.42, 0.2], [1.6, 0.24]].forEach(function (b) {
        heartbeat(t + b[0], b[1], true);
      });
      /* 상승 톤 */
      tone({ t: t, f: 155, f2: 520, dur: 1.78, gain: 0.055, type: 'sawtooth', lp: 700, lp2: 3600, attack: 0.1, hold: 1.0, release: 0.6, wet: 0.45, vib: { rate: 6.5, depth: 6 } });
      tone({ t: t, f: 233, f2: 784, dur: 1.75, gain: 0.03, type: 'triangle', attack: 0.3, hold: 0.8, release: 0.6, wet: 0.5 });
      /* 긴장감 셰이커 */
      noise({ t: t, dur: 1.75, gain: 0.035, filter: 'highpass', f: 2600, f2: 7200, attack: 0.4, hold: 0.6, release: 0.7, wet: 0.3 });
      bell(t + 1.3, 1568, 0.03, 1.2, { ratio: 3.01, index: 0.7 });
    } finally { routeBus = prev; }
  }

  function suspenseStop(fade) {
    if (!suspBus || !ctx) return;
    var g = suspBus, t = ctx.currentTime;
    var f = fade == null ? 0.09 : fade;
    suspBus = null;
    try {
      g.gain.cancelScheduledValues(t);
      g.gain.setValueAtTime(Math.max(0.0001, g.gain.value), t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(0.01, f));
    } catch (e) {}
    later(function () { try { g.disconnect(); } catch (e) {} }, (f + 0.05) * 1000, 'warp', 'stop');
  }

  function revealFlip(grade) {
    suspenseStop();
    play(function () {
      var t = ctx.currentTime + 0.01;
      if (grade === 'SSS+') {
        /* 무지개 팡파르 + 반짝이는 차임 코드 */
        thump(t, 0.42, 132, 32, 0.8);
        crash(t, 0.24, 2.4);
        var seq = [587.33, 698.46, 880, 1046.5, 1174.66, 1396.91, 1760, 2093];
        seq.forEach(function (f, i) { bell(t + i * 0.052, f, 0.07, 2.0); });
        brass(t, [146.83, 220, 293.66, 369.99, 440], 1.5, 0.16, { attack: 0.02, hold: 0.3, release: 1.3, lp: 3600 });
        noise({ t: t, dur: 0.95, gain: 0.06, filter: 'bandpass', f: 2000, f2: 9500, q: 0.6, attack: 0.02, hold: 0.06, release: 0.85, wet: 0.35 });
        bell(t + 0.3, 2637, 0.04, 1.6);
        bell(t + 0.42, 3136, 0.028, 1.4);
      } else {
        var ladder = ['E', 'D', 'C', 'B', 'A', 'S', 'SS', 'SSS'];
        var idx = Math.max(0, ladder.indexOf(grade));
        pluck(t, 523.25, 0.07, 0.32, { lp: 5200 });
        for (var i = 0; i <= idx; i++) {
          tone({ t: t + 0.03 + i * 0.05, f: 523.25 * Math.pow(2, i * 2 / 12), dur: 0.34, gain: 0.04, type: 'triangle', release: 0.3 });
        }
        if (idx >= 5) bell(t + 0.16, 1174.66, 0.055, 1.6);
      }
    });
  }

  function revealCard(grade) {
    play(function () {
      var t = ctx.currentTime + 0.01;
      noise({ t: t, dur: 0.09, gain: 0.05, filter: 'highpass', f: 3000, f2: 1200, attack: 0.002, hold: 0.01, release: 0.08 });
      pluck(t + 0.01, 392, 0.05, 0.26, { lp: 3600 });
      var ladder = ['E', 'D', 'C', 'B', 'A', 'S', 'SS', 'SSS'];
      var idx = Math.max(0, ladder.indexOf(grade));
      for (var i = 0; i <= Math.min(4, idx); i++) {
        tone({ t: t + 0.04 + i * 0.055, f: 587.33 * Math.pow(2, i * 2 / 12), dur: 0.3, gain: 0.032, type: 'triangle', release: 0.26 });
      }
      if (idx >= 4) bell(t + 0.2, 1318.51, 0.04, 1.4);
    });
  }

  /* ── ②-b SSS+ 풀스크린 시네마틱 ────────────────────────────────────────
   *  0.0~1.3s  암전 · 차원 균열 (드론 · 유리 갈라짐 · 라이저)
   *  1.3~3.1s  정체 숨긴 실루엣 맥동 — 심장 박동이 빨라지고 크레센도 상승
   *  3.1~3.4s  화이트/골드 폭발 — 금관 클라이맥스 + 크래시 + 차임 캐스케이드
   *  4.1s~     감상용 은은한 프리즘 아르페지오
   * -------------------------------------------------------------------- */
  function revealCinematic() { return ssspCineStart(); }

  /* ── ②-b v189 · SSS+ 전용 「웅장한」 시네마틱 스코어 ─────────────────────
   *  · 깊은 서브베이스 드론 위로 고조되는 와이드 패드/브라스/콰이어
   *  · S · S · S · + 네 번의 묵직한 팀파니 + 금속 임팩트 (글자 타이밍 0.82/0.98/1.14/1.30s)
   *  · 2.86s 3D 플립 — 크래시 + 메이저 코드 크레센도 + 차임 캐스케이드
   *  · 이후 감상용 여운 패드·아르페지오, 종료 시 부드럽게 페이드아웃
   *  · 도약 BGM 은 재생 중일 때만 잠시 눌러 두고(0.03) 끝나면 원래 음량으로
   * -------------------------------------------------------------------- */
  var cineBus = null;
  var cineStartedAt = 0;

  function ssspCineDuck(on) {
    try {
      var b = BGM.warp;
      if (!ctx || !b || !b.inst) return;
      bgmRamp('warp', on ? 0.03 : b.cfg.gain, on ? 0.4 : 1.2);
    } catch (e) {}
  }

  function ssspCineStop(fade) {
    var g = cineBus;
    cineBus = null;
    ssspCineDuck(false);
    if (!g || !ctx) return;
    var t = ctx.currentTime;
    var f = fade == null ? 0.5 : fade;
    try {
      g.gain.cancelScheduledValues(t);
      g.gain.setValueAtTime(Math.max(0.0001, g.gain.value), t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(0.06, f));
    } catch (e) {}
    later(function () { try { g.disconnect(); } catch (e) {} }, (f + 0.5) * 1000, 'warp', 'stop');
  }

  function ssspCineStart() {
    if (muted) return false;
    if (!ensure()) return false;
    if (ctx.state !== 'running') { tryResume(); }
    if (cineBus) return true;                       // 이미 재생 중 — 중복 재생 금지
    cineStartedAt = Date.now();
    var t = ctx.currentTime + 0.03;
    var bus = gainNode(0.0001);
    try { bus.__cat = 'gacha'; bus.connect(catBus('gacha')); } catch (e) { return false; }
    cineBus = bus;
    try {
      bus.gain.setValueAtTime(0.0001, t);
      bus.gain.linearRampToValueAtTime(1.0, t + 0.4);
    } catch (e) {}
    ssspCineDuck(true);

    var prevCh = curCh, prevRoute = routeBus, prevSched = schedScore;
    curCh = 'warp';
    routeBus = bus;
    schedScore = true;                             /* 🎬 v201 — 대량 예약 스코어: 보이스 상한 정리에서 제외 */
    try {
      /* ① 딥 스페이스 암전 — 40~80Hz 서브베이스 드론 + 중력 서브 드롭 */
      tone({ t: t, f: 36.71, dur: 5.8, gain: 0.2, type: 'sine', attack: 1.0, hold: 3.8, release: 1.7, wet: 0.2, bus: bus });
      tone({ t: t, f: 41.2, dur: 5.6, gain: 0.12, type: 'sine', attack: 1.2, hold: 3.4, release: 1.6, wet: 0.2, bus: bus });
      tone({ t: t + 0.04, f: 55, dur: 5.5, gain: 0.13, type: 'sine', attack: 1.2, hold: 3.2, release: 1.6, wet: 0.24, bus: bus });
      tone({ t: t + 0.08, f: 73.42, dur: 5.2, gain: 0.08, type: 'sawtooth', lp: 160, lp2: 620, attack: 1.4, hold: 2.6, release: 1.5, wet: 0.42, bus: bus });
      /* 중력 수축 — 바닥을 쓸고 내려앉는 서브 드롭 */
      tone({ t: t + 0.02, f: 94, f2: 27, dur: 2.3, gain: 0.26, type: 'sine', attack: 0.06, hold: 0.3, release: 1.9, wet: 0.18, bus: bus });
      tone({ t: t + 0.85, f: 62, f2: 24.5, dur: 1.45, gain: 0.22, type: 'sine', attack: 0.05, hold: 0.2, release: 1.15, wet: 0.16, bus: bus });

      /* 🥁 v200 — 구형 iPad·아이폰 내장 스피커에서도 크게 들리는 110~220Hz 중저역 브라스 드론 + 여린 대북 */
      brass(t + 0.1, [110, 164.81, 220], 3.2, 0.065, { attack: 1.1, hold: 1.2, release: 1.4, lp: 320, sweep: 1500, wet: 0.58, bus: bus });
      brass(t + 0.5, [130.81, 196], 2.9, 0.05, { attack: 1.0, hold: 1.1, release: 1.3, lp: 420, sweep: 2100, wet: 0.55, bus: bus });
      choir(t + 0.25, [146.83, 220, 293.66, 369.99], 3.0, 0.03, { attack: 1.0, wet: 0.8, bus: bus });
      pad(t + 0.3, [110, 164.81, 246.94], 3.0, 0.06, { attack: 1.0, lp: 500, lp2: 2200, wet: 0.64, bus: bus });
      taiko(t + 0.18, 0.09, 84, { bus: bus });
      taiko(t + 0.86, 0.11, 82, { bus: bus });

      /* ② 파이프 오르간 · 저역 브라스 화음 스웰 + 성운 소용돌이 라이저 */
      organ(t + 0.18, [110, 164.81, 220], 3.1, 0.085, { attack: 1.0, hold: 1.3, release: 1.3, wet: 0.72, bus: bus });
      brass(t + 0.25, [65.41, 98, 130.81], 3.0, 0.12, { attack: 0.9, hold: 1.0, release: 1.5, lp: 900, wet: 0.55, bus: bus });
      pad(t + 0.05, [146.83, 220, 293.66], 3.4, 0.085, { attack: 0.95, lp: 600, lp2: 3400, wet: 0.66, bus: bus });
      pad(t + 1.02, [174.61, 261.63, 349.23, 440], 2.3, 0.085, { attack: 0.65, hold: 0.85, release: 1.05, lp: 900, lp2: 4600, wet: 0.66, bus: bus });
      organ(t + 1.28, [146.83, 220, 293.66], 1.55, 0.075, { attack: 0.42, hold: 0.45, release: 0.62, wet: 0.7, bus: bus });
      choir(t + 0.45, [220, 293.66, 440], 3.1, 0.036, { attack: 1.2, wet: 0.8, bus: bus });
      choir(t + 1.35, [293.66, 369.99, 440], 1.25, 0.032, { attack: 0.5, hold: 0.4, release: 0.6, wet: 0.8, bus: bus });
      riser(t + 0.05, 2.4, 0.06, 100, 8200, { bus: bus });
      noise({ t: t + 0.15, dur: 2.45, gain: 0.028, filter: 'highpass', f: 2600, f2: 9800, attack: 0.9, hold: 0.35, release: 0.95, wet: 0.42, bus: bus });

      /* 33 A · S · T · R · A — 점층적으로 음정과 타격감이 올라가는 팀파니 5연타 */
      var LET = [0.82, 0.98, 1.14, 1.30, 1.46];
      var TIMP = [55, 61.74, 65.41, 73.42, 82.41];
      var CHIME = [523.25, 659.25, 783.99, 987.77, 1174.66];
      LET.forEach(function (d, i) {
        thump(t + d, 0.32 + i * 0.07, 106 - i * 5, 28, 0.62 + i * 0.12, { bus: bus });
        bell(t + d, TIMP[i], 0.075 + i * 0.012, 1.15 + i * 0.22, { ratio: 2.01, index: 1.25, wet: 0.55, bus: bus });
        bell(t + d + 0.008, CHIME[i] * 2, 0.032 + i * 0.006, 1.1 + i * 0.18, { ratio: 3.01, index: 0.8, wet: 0.55, bus: bus });
        metalPing(t + d, 1568 + i * 392, 0.017 + i * 0.003, 0.3 + i * 0.025, { bus: bus });
        noise({ t: t + d, dur: 0.1, gain: 0.045 + i * 0.012, filter: 'bandpass', f: 2000 + i * 900, f2: 7600, q: 1.1, attack: 0.002, hold: 0.01, release: 0.09, wet: 0.3, bus: bus });
        if (i >= 2) brass(t + d, [TIMP[i], TIMP[i] * 2], 0.34, 0.05 + i * 0.014, { attack: 0.012, hold: 0.08, release: 0.26, lp: 2000 + i * 500, wet: 0.45, bus: bus });
        /* 🥁 v200 — 대북 어택 + 중저역(110~440Hz) 브라스 워크스 + 공(Gong) 배음으로 타격감 강화 */
        taiko(t + d, 0.17 + i * 0.05, 80 + i * 7, { bus: bus });
        brass(t + d, [110 * Math.pow(2, i / 12), 164.81 * Math.pow(2, i / 12), 220 * Math.pow(2, i / 12), 329.63 * Math.pow(2, i / 12)],
          0.46, 0.06 + i * 0.016, { attack: 0.008, hold: 0.07, release: 0.36, lp: 1600 + i * 520, sweep: 3400 + i * 300, wet: 0.52, bus: bus });
        gong(t + d, 0.03 + i * 0.01, 82.41 * Math.pow(2, i / 12), 1.7 + i * 0.22, { bus: bus });
        if (i === 4) { crash(t + d, 0.17, 1.9, { bus: bus }); gong(t + d, 0.08, 110, 2.8, { bus: bus }); }
      });

      /* 33-b 팀파니 롤 + 금관 상승 + 노이즈 빌드업 — 초신성 직전까지 조여 오는 긴장 */
      [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].forEach(function (i) {
        var p2 = i / 11;
        thump(t + 0.82 + p2 * 1.28, 0.13 + p2 * 0.12, 86 - p2 * 20, 30, 0.18 + p2 * 0.1, { bus: bus });
        /* 🥁 v200 — 대북 롤 크레센도 (중저역 바디로 작은 스피커에서도 긴장이 차오름) */
        if (i % 2 === 0) taiko(t + 0.82 + p2 * 1.28, 0.05 + p2 * 0.15, 70 + p2 * 26, { bus: bus });
      });
      noise({ t: t + 1.5, dur: 0.62, gain: 0.05, filter: 'bandpass', f: 900, f2: 4200, q: 0.9, attack: 0.46, hold: 0.02, release: 0.14, wet: 0.3, bus: bus });
      [0, 1, 2].forEach(function (k) {
        brass(t + 1.46 + k * 0.2, [110 * Math.pow(2, k / 12), 164.81 * Math.pow(2, k / 12), 220 * Math.pow(2, k / 12)],
          0.42, 0.07 + k * 0.02, { attack: 0.1, hold: 0.12, release: 0.24, lp: 2400 + k * 800, wet: 0.55, bus: bus });
        /* v200 디튠드 중저역 브라스 한 겹 더 + 합창 상승 */
        brass(t + 1.46 + k * 0.2, [146.83 * Math.pow(2, k / 12), 196 * Math.pow(2, k / 12), 293.66 * Math.pow(2, k / 12)],
          0.46, 0.06 + k * 0.02, { attack: 0.08, hold: 0.14, release: 0.26, lp: 1200, sweep: 4200 + k * 600, wet: 0.58, bus: bus });
        choir(t + 1.4 + k * 0.2, [220 * Math.pow(2, k / 12), 293.66 * Math.pow(2, k / 12), 440 * Math.pow(2, k / 12)], 0.6, 0.03 + k * 0.012, { attack: 0.18, hold: 0.18, release: 0.32, wet: 0.78, bus: bus });
      });
      riser(t + 1.5, 0.62, 0.06, 120, 5200, { bus: bus });
      gong(t + 2.12, 0.12, 110, 4.2, { bus: bus });

      /* 34 초신성 폭발 (2.12s) — 중력 드롭 + 공(Gong) + 심벌 크래시 + 합주 코드 */
      var nova = t + 2.12;
      tone({ t: nova, f: 66, f2: 22, dur: 1.9, gain: 0.34, type: 'sine', attack: 0.004, hold: 0.16, release: 1.65, wet: 0.2, bus: bus });
      thump(nova, 0.42, 124, 26, 0.95, { bus: bus });
      taiko(nova, 0.4, 74, { bus: bus });
      taiko(nova + 0.12, 0.22, 86, { bus: bus });
      crash(nova, 0.19, 2.8, { bus: bus });
      bell(nova, 82.41, 0.11, 3.4, { ratio: 2.4, index: 1.7, wet: 0.7, bus: bus });
      brass(nova, [146.83, 220, 293.66, 369.99, 440], 2.3, 0.16, { attack: 0.02, hold: 0.4, release: 1.9, lp: 4000, wet: 0.6, bus: bus });
      /* v200 — 중저역 브라스 스웰 스윕 + 두꺼운 합창 2겹 + 공 여운 */
      brass(nova, [110, 164.81, 220, 293.66], 2.6, 0.15, { attack: 0.02, hold: 0.5, release: 2.1, lp: 520, sweep: 3800, wet: 0.58, bus: bus });
      choir(nova, [146.83, 220, 293.66, 369.99], 2.7, 0.05, { attack: 0.24, wet: 0.8, bus: bus });
      organ(nova, [146.83, 293.66, 440], 2.4, 0.075, { attack: 0.05, hold: 0.7, release: 1.6, wet: 0.7, bus: bus });
      choir(nova, [293.66, 369.99, 440], 2.6, 0.045, { attack: 0.26, wet: 0.78, bus: bus });
      gong(nova, 0.11, 110, 4.6, { bus: bus });

      /* 35 3D 플립 (3.16s) — 클라이맥스 '펑!' 폭발 임팩트는 app.js 가 is-flip 을 붙이는
         바로 그 순간 Sound.ssspCinema.flip() → ssspCineFlipImpact() 로 터뜨립니다 (v201).
         (미리 예약해 두면 보이스 상한·타이밍 어긋남에 취약해 정확한 시점에 직접 호출) */
      var hit = t + 3.16;

      /* 36 감상 여운 — 길게 이어지는 패드 + 은은한 아르페지오 */
      pad(hit + 2.2, [146.83, 220, 293.66, 440], 7.6, 0.058, { attack: 1.4, hold: 4.0, release: 2.7, lp: 2300, wet: 0.7, bus: bus });
      organ(hit + 2.4, [146.83, 220, 293.66], 5.4, 0.038, { attack: 1.6, hold: 1.6, release: 2.4, wet: 0.75, bus: bus });
      [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98].forEach(function (f, i) {
        bell(hit + 1.0 + i * 0.62, f, 0.03, 2.7, { bus: bus });
        pluck(hit + 1.0 + i * 0.62, f / 2, 0.022, 0.95, { lp: 2500, bus: bus });
      });
    } finally {
      schedScore = prevSched;
      routeBus = prevRoute;
      curCh = prevCh;
    }
    return true;
  }

  /* ── ②-b-2 v201 — ASTRA 3D 플립 '펑!' 임팩트 (정확한 플립 타이밍 전용) ──────
   *  app.js 가 #ssspCinema 에 is-impact / is-flip 을 붙이는 바로 그 순간
   *  Sound.ssspCinema.flip() 으로 호출됩니다 — 미리 예약하지 않고 제때 터뜨려
   *  보이스 상한·오디오 지연과 무관하게 확실히 들리게 합니다.
   *  · ① 저중역 펀치 : 서브 드롭 + 팀파니 + 대북 3연타
   *  · ② 노이즈 버스트 : 심벌 크래시 2겹 + 광대역 폭발 노이즈
   *  · ③ 승전 화음 : 금관 8성 + 합창 2겹 + 오르간 + 공(Gong) + 패드
   *  · ④ 스타라이트 차임 : 고역 반짝이는 차임 캐스케이드 + 하이 스파클
   *  · 시네마틱 버스(cineBus)로 라우팅 — 종료 페이드 · 볼륨 믹서 · 마스터 리미터 유지
   * ------------------------------------------------------------------------ */
  function ssspCineFlipImpact() {
    if (muted) return false;
    if (!ensure()) return false;
    if (ctx.state !== 'running') { tryResume(); }
    var t = ctx.currentTime + 0.008;
    var prevCh = curCh, prevRoute = routeBus, prevSched = schedScore;
    var bus = cineBus || catBus('gacha');
    curCh = 'warp';
    routeBus = bus;
    schedScore = true;
    try {
      /* ① 저중역 펀치 — 배를 밀어내는 서브 드롭 + 팀파니 + 대북 */
      thump(t, 0.62, 150, 26, 1.3, { bus: bus });
      tone({ t: t, f: 64, f2: 21, dur: 2.1, gain: 0.42, type: 'sine', attack: 0.004, hold: 0.18, release: 1.8, wet: 0.2, bus: bus });
      tone({ t: t, f: 58.27, dur: 3.6, gain: 0.17, type: 'sine', attack: 0.01, hold: 0.9, release: 2.6, wet: 0.55, bus: bus });
      taiko(t, 0.6, 70, { bus: bus });
      taiko(t + 0.085, 0.4, 84, { bus: bus });
      taiko(t + 0.17, 0.24, 96, { bus: bus });

      /* ② 노이즈 버스트 — 심벌 크래시 + 광대역 폭발 ('펑!') */
      crash(t, 0.26, 3.4, { bus: bus });
      crash(t + 0.08, 0.18, 2.8, { bus: bus });
      noise({ t: t, dur: 0.42, gain: 0.24, filter: 'bandpass', f: 520, f2: 9200, q: 0.55, attack: 0.002, hold: 0.05, release: 0.36, wet: 0.4, bus: bus });
      noise({ t: t, dur: 0.85, gain: 0.12, filter: 'lowpass', f: 5200, f2: 420, q: 0.7, attack: 0.002, hold: 0.06, release: 0.78, wet: 0.35, bus: bus });

      /* ③ 승전 화음 — 금관 · 합창 · 오르간 · 공 */
      brass(t, [73.42, 110, 146.83], 3.3, 0.13, { attack: 0.015, hold: 0.75, release: 2.5, lp: 1700, wet: 0.5, bus: bus });
      brass(t, [110, 164.81, 220, 277.18, 329.63, 440], 3.3, 0.23, { attack: 0.015, hold: 0.85, release: 2.6, lp: 640, sweep: 4800, wet: 0.6, bus: bus });
      brass(t, [146.83, 220, 293.66, 369.99, 440, 587.33], 2.9, 0.21, { attack: 0.025, hold: 0.65, release: 2.4, lp: 4600, wet: 0.6, bus: bus });
      choir(t, [146.83, 220, 293.66, 369.99, 440], 3.4, 0.07, { attack: 0.22, wet: 0.8, bus: bus });
      choir(t, [293.66, 369.99, 440, 587.33], 3.2, 0.06, { attack: 0.26, wet: 0.78, bus: bus });
      organ(t, [146.83, 220, 293.66, 440, 587.33, 739.99], 3.4, 0.11, { attack: 0.035, hold: 1.0, release: 2.3, wet: 0.72, bus: bus });
      gong(t, 0.15, 110, 5.4, { bus: bus });
      pad(t, [110, 146.83, 220, 293.66], 4.0, 0.075, { attack: 0.07, hold: 1.6, release: 2.1, lp: 1800, wet: 0.6, bus: bus });
      pad(t, [146.83, 293.66, 440, 587.33], 3.6, 0.095, { attack: 0.06, hold: 1.4, release: 1.9, lp: 2800, wet: 0.6, bus: bus });

      /* ④ 스타라이트 차임 — 반짝이는 고역 차임 캐스케이드 */
      bell(t + 0.005, 1174.66, 0.075, 2.9, { bus: bus });
      bell(t + 0.02, 1876.96, 0.06, 2.4, { ratio: 2.01, index: 1.2, wet: 0.55, bus: bus });
      [1567.98, 1975.53, 2349.32, 2793.83, 3135.96, 3729.31, 4186.01].forEach(function (f, i) {
        bell(t + 0.055 + i * 0.062, f, 0.062 - i * 0.005, 2.4, { bus: bus });
        metalPing(t + 0.05 + i * 0.062, f, 0.018, 0.26, { bus: bus });
      });
      noise({ t: t + 0.04, dur: 1.3, gain: 0.075, filter: 'highpass', f: 5200, f2: 9800, attack: 0.02, hold: 0.12, release: 1.1, wet: 0.5, bus: bus });
    } catch (e) { noteError(e); }
    finally {
      schedScore = prevSched;
      routeBus = prevRoute;
      curCh = prevCh;
    }
    return true;
  }

  /* ── ②-b ASTRA 글씨 촤라락 — A → S → T → R → A 0.16초 간격 스탬프 차임 ───
   *  app.js 가 글자마다 0.16초 간격으로 호출합니다. 마지막 'A' 는 살짝 더 크게. */
  function revealLetter(i) {
    if (muted) return;
    if (!ensure()) return;
    if (ctx.state !== 'running') tryResume();
    i = Math.max(0, Math.min(4, i | 0));
    play(function () {
      var t = ctx.currentTime + 0.004;
      var notes = [523.25, 659.25, 783.99, 987.77, 1174.66];
      var f = notes[i];
      var bus = cineBus || undefined;
      thump(t, 0.24 + i * 0.055, 118 + i * 12, 44, 0.32 + i * 0.03, { bus: bus });
      bell(t, f / 2, 0.05 + i * 0.008, 1.2 + i * 0.15, { ratio: 2.01, index: 1.1, wet: 0.55, bus: bus });
      pluck(t, f, 0.09 + i * 0.012, 0.6, { lp: 5400, bus: bus });
      bell(t + 0.006, f * 2, 0.045 + i * 0.006, 1.05 + i * 0.12, { ratio: 3.01, index: 0.95, wet: 0.5, bus: bus });
      metalPing(t, f * 3, 0.036 + i * 0.005, 0.2 + i * 0.02, { bus: bus });
      noise({ t: t, dur: 0.11, gain: 0.05 + i * 0.013, filter: 'bandpass', f: 2100 + i * 950, f2: 7800, q: 1.1, attack: 0.002, hold: 0.01, release: 0.1, wet: 0.3, bus: bus });
      tone({ t: t, f: 82.41 * Math.pow(2, i * 2 / 12), dur: 0.3, gain: 0.09 + i * 0.02, type: 'triangle', attack: 0.004, hold: 0.03, release: 0.28, wet: 0.35, bus: bus });
      if (i >= 2) brass(t, [f / 4, f / 2], 0.3, 0.045 + i * 0.015, { attack: 0.01, hold: 0.07, release: 0.24, lp: 2200 + i * 450, wet: 0.45, bus: bus });
      /* v200 — 글자마다 대북 + 110~440Hz 중저역 브라스 + 공 배음 (작은 스피커에서도 묵직하게) */
      taiko(t, 0.16 + i * 0.05, 78 + i * 8, { bus: bus });
      brass(t, [110 * Math.pow(2, i * 2 / 12), 164.81 * Math.pow(2, i * 2 / 12), 220 * Math.pow(2, i * 2 / 12), 329.63 * Math.pow(2, i * 2 / 12)],
        0.42, 0.06 + i * 0.016, { attack: 0.008, hold: 0.07, release: 0.33, lp: 1500 + i * 480, sweep: 3200 + i * 420, wet: 0.52, bus: bus });
      gong(t, 0.03 + i * 0.012, 82.41 * Math.pow(2, i * 2 / 12), 1.5 + i * 0.25, { bus: bus });
      if (i === 4) { crash(t, 0.17, 1.8, { bus: bus }); bell(t + 0.02, 2349.32, 0.04, 1.8, { bus: bus }); gong(t, 0.085, 110, 2.8, { bus: bus }); }
    });
  }

  /* ── ②-c ★5 풀스크린 시네마틱 (별 다섯 개 촤라락) ─────────────────────
   *  0.0~1.05s  별빛 수렴 — 은은한 패드 · 바람 · 상승 라이저
   *  1.10~2.40s  별 점등 — 맑은 차임 5연타 (0.24초 간격 · 한 옥타브씩 상승)
   *  2.60s       초신성 임팩트 — 크래시 · 금관 클라이맥스 · 차임 캐스케이드
   *  3.3s~       감상 여운 — 반짝이는 아르페지오
   * ------------------------------------------------------------------ */
  var fiveStarCount = 0;
  /* ⭐ v210 — 별 1~5개가 하나씩 점등될 때마다 호출되는 상승 차임 (app.js 가 별 등장 타이밍에 5회 호출) */
  function revealFiveStar(i, opts) {
    i = Math.max(0, Math.min(4, i | 0));
    fiveStarCount += 1;
    if (muted) return;
    if (!ensure()) return;
    if (ctx.state !== 'running') { tryResume(); }
    opts = opts || {};
    var chime = opts.partner ? [880, 987.77, 1108.73, 1318.51, 1760] : [1046.5, 1174.66, 1318.51, 1567.98, 2093];
    var f = chime[i];
    play(function () {
      var t = ctx.currentTime + 0.004;
      var bus = cineBus || undefined;
      /* ★ 하나씩 점등 — 맑고 선명한 상승 차임 + 반짝이는 배음 + 짧은 공명 (MAX_VOICES 정리 대상에서 보호) */
      bell(t, f, 0.09 + i * 0.008, 1.7, { bus: bus });
      bell(t + 0.012, f * 2, 0.032 + i * 0.003, 1.05, { ratio: 3.01, index: 0.5, bus: bus });
      bell(t + 0.02, f * 1.5, 0.042, 1.25, { ratio: 2.01, index: 0.9, wet: 0.55, bus: bus });
      pluck(t, f / 2, 0.05 + i * 0.006, 0.72, { lp: 4200, bus: bus });
      metalPing(t, f * 1.5, 0.022 + i * 0.003, 0.22, { bus: bus });
      tone({ t: t, f: f / 4, dur: 0.34, gain: 0.055 + i * 0.008, type: 'triangle', attack: 0.004, hold: 0.03, release: 0.3, wet: 0.35, bus: bus });
      if (i >= 3) bell(t + 0.05, f * 2, 0.03, 1.5, { bus: bus });
      if (i === 4) { crash(t, 0.06, 1.3, { bus: bus }); gong(t, 0.03, 146.83, 1.8, { bus: bus }); }
    });
  }
  function revealFive(opts) {
    opts = opts || {};
    if (muted) return;
    if (!ensure()) return;
    if (ctx.state !== 'running') { tryResume(); }
    suspenseStop();
    /* 🎬 v201/v210 — 대량 예약 스코어는 보이스 상한(MAX_VOICES) 정리에서 제외해 예약음이 잘리지 않게 */
    var prevSched5 = schedScore;
    schedScore = true;
    try {
    play(function () {
      var t = ctx.currentTime + 0.03;

      /* ① 별빛이 중앙 성단으로 빨려 들어오는 바람 + 은은한 패드 */
      pad(t, opts.partner ? [110, 164.81, 220] : [98, 146.83, 196], 1.25, 0.075, { attack: 0.45, lp: 780, wet: 0.6 });
      riser(t + 0.02, 1.0, 0.055, 240, 5600);
      noise({ t: t, dur: 1.05, gain: 0.028, filter: 'highpass', f: 2400, f2: 7600, attack: 0.4, hold: 0.25, release: 0.45, wet: 0.45 });

      /* ② 별 다섯 개 점등 차임은 v210 부터 revealFiveStar(i) 가 별 등장 순간마다 따로 재생
       *    (한 번에 예약하면 보이스 상한 정리에서 별 소리가 잘려 사라지던 버그 수정) */

      /* ③ 초신성 임팩트 (2.60s) — 다섯 별 동시 폭발 */
      var hit = t + 2.60;
      thump(hit, 0.48, 155, 26, 1.25);
      crash(hit, 0.19, 2.7);
      brass(hit, [130.81, 196, 261.63, 329.63, 523.25], 2.0, 0.18, { attack: 0.012, hold: 0.4, release: 1.8, lp: 4600, wet: 0.55 });
      choir(hit, [261.63, 329.63, 392, 523.25], 2.3, 0.05, { attack: 0.28, wet: 0.72 });
      bell(hit + 0.01, 2093, 0.05, 2.6);
      [2093, 2637, 3135.96, 4186, 5274].forEach(function (f, i) {
        bell(hit + 0.05 + i * 0.07, f, 0.042 - i * 0.005, 2.0);
      });

      /* ④ 감상 여운 — 반짝이는 아르페지오 */
      [1046.5, 1318.51, 1567.98, 2093, 2637].forEach(function (f, i) {
        bell(hit + 0.95 + i * 0.24, f, 0.03, 2.2);
        pluck(hit + 0.95 + i * 0.24, f / 2, 0.02, 0.8, { lp: 3000 });
      });
    });
    } finally { schedScore = prevSched5; }
  }

  /* ── ③ ⚔️ 카드 배틀 효과음 ─────────────────────────────────────────── */
  var Battle = {
    start: function () {
      play(function () {
        var t = ctx.currentTime + 0.01;
        riser(t, 0.55, 0.07, 300, 3800);
        thump(t + 0.5, 0.28, 150, 40, 0.6);
        brass(t + 0.5, [146.83, 220, 293.66], 0.9, 0.09, { attack: 0.02, hold: 0.15, release: 0.7, lp: 2600 });
      });
    },
    attack: function () {
      play(function () {
        var t = ctx.currentTime + 0.004;
        /* 날카로운 베기 */
        noise({ t: t, dur: 0.17, gain: 0.17, filter: 'highpass', f: 5600, f2: 900, q: 0.8, attack: 0.004, hold: 0.012, release: 0.15 });
        tone({ t: t, f: 940, f2: 170, dur: 0.16, gain: 0.07, type: 'sawtooth', lp: 2800, release: 0.14 });
        /* 임팩트 히트 */
        thump(t + 0.045, 0.24, 150, 48, 0.24);
      });
    },
    hit: function () {
      play(function () {
        var t = ctx.currentTime + 0.004;
        thump(t, 0.26, 120, 40, 0.3);
        noise({ t: t, dur: 0.18, gain: 0.12, filter: 'lowpass', f: 1400, f2: 320, q: 0.7, attack: 0.002, hold: 0.01, release: 0.16 });
      });
    },
    guard: function () {
      play(function () {
        var t = ctx.currentTime + 0.004;
        metalPing(t, 1568, 0.09, 0.34);
        noise({ t: t, dur: 0.07, gain: 0.05, filter: 'highpass', f: 5200, attack: 0.001, hold: 0.005, release: 0.06 });
      });
    },
    counter: function () {
      play(function () {
        var t = ctx.currentTime + 0.004;
        metalPing(t, 1318.51, 0.115, 0.5);
        thump(t + 0.04, 0.34, 130, 34, 0.5);
        noise({ t: t + 0.04, dur: 0.22, gain: 0.13, filter: 'bandpass', f: 2600, f2: 900, q: 0.8, attack: 0.003, hold: 0.01, release: 0.2 });
        metalPing(t + 0.13, 1975.53, 0.07, 0.4);
      });
    },
    wall: function () {
      play(function () {
        var t = ctx.currentTime + 0.004;
        metalPing(t, 987.77, 0.07, 0.4);
        thump(t, 0.16, 180, 70, 0.3);
        noise({ t: t + 0.05, dur: 0.2, gain: 0.05, filter: 'bandpass', f: 1200, f2: 2600, q: 1.2, attack: 0.01, hold: 0.03, release: 0.18 });
      });
    },
    special: function () {
      play(function () {
        var t = ctx.currentTime + 0.01;
        /* 차징 */
        riser(t, 0.62, 0.11, 260, 6800);
        tone({ t: t, f: 220, f2: 880, dur: 0.6, gain: 0.05, type: 'square', lp: 2600, lp2: 6000, attack: 0.05, hold: 0.2, release: 0.3, wet: 0.4 });
        /* 폭발 + 레이저 피니시 */
        var x = t + 0.62;
        thump(x, 0.55, 170, 26, 0.95);
        crash(x, 0.2, 1.6);
        noise({ t: x, dur: 0.55, gain: 0.2, filter: 'lowpass', f: 3600, f2: 480, q: 0.9, attack: 0.003, hold: 0.03, release: 0.5 });
        tone({ t: x, f: 1800, f2: 90, dur: 0.4, gain: 0.1, type: 'sawtooth', lp: 4200, lp2: 700, release: 0.38, wet: 0.3 });
        bell(x + 0.05, 1760, 0.05, 1.6);
      });
    },
    charge: function () {
      play(function () {
        var t = ctx.currentTime + 0.01;
        /* 적 강공격 예고 — 불길한 상승 2음 + 전기 스파크 */
        tone({ t: t, f: 146.83, dur: 0.4, gain: 0.07, type: 'sawtooth', lp: 900, attack: 0.02, hold: 0.2, release: 0.2, wet: 0.3 });
        tone({ t: t + 0.26, f: 207.65, dur: 0.55, gain: 0.08, type: 'sawtooth', lp: 1200, attack: 0.02, hold: 0.25, release: 0.3, wet: 0.3 });
        noise({ t: t + 0.1, dur: 0.5, gain: 0.05, filter: 'bandpass', f: 3800, f2: 2200, q: 2.2, attack: 0.03, hold: 0.1, release: 0.4 });
        thump(t + 0.26, 0.16, 100, 52, 0.3);
      });
    },
    damage: function () {
      play(function () {
        var t = ctx.currentTime + 0.004;
        thump(t, 0.22, 140, 44, 0.28);
        noise({ t: t, dur: 0.22, gain: 0.1, filter: 'lowpass', f: 1100, f2: 260, q: 0.8, attack: 0.002, hold: 0.01, release: 0.2 });
        tone({ t: t, f: 220, f2: 110, dur: 0.16, gain: 0.05, type: 'triangle', release: 0.14 });
      });
    },
    /* 💚 힐 · ✨ 버프 — 모험/카드 배틀 공용 */
    heal: function () {
      play(function () {
        var t = ctx.currentTime + 0.01;
        [880, 1174.7, 1568].forEach(function (f, i) {
          tone({ t: t + i * 0.055, f: f, dur: 0.5, gain: 0.055, type: 'sine', attack: 0.01, hold: 0.06, release: 0.42 });
        });
        metalPing(t + 0.02, 2093, 0.06, 0.14);
      });
    },
    buff: function () {
      play(function () {
        var t = ctx.currentTime + 0.01;
        riser(t, 0.42, 0.05, 620, 2500);
        brass(t + 0.34, [392, 523.25], 0.5, 0.06, { attack: 0.02, hold: 0.1, release: 0.4, lp: 3200 });
      });
    },
    win: function () {
      play(function () {
        var t = ctx.currentTime + 0.01;
        var root = 146.83;
        crash(t, 0.14, 1.6);
        thump(t, 0.3, 150, 38, 0.7);
        [0, 0.16, 0.32].forEach(function (d, i) {
          brass(t + d, [root * [4, 5, 6][i]], 0.4, 0.13, { attack: 0.012, hold: 0.08, release: 0.3, lp: 3800 });
        });
        brass(t + 0.48, [root, root * 1.5, root * 2, root * 3, root * 4], 1.6, 0.17, { attack: 0.02, hold: 0.4, release: 1.3, lp: 3600 });
        [1174.66, 1468.33, 1760].forEach(function (f, i) { bell(t + 0.5 + i * 0.07, f, 0.05, 1.8); });
      });
    },
    lose: function () {
      play(function () {
        var t = ctx.currentTime + 0.01;
        thump(t, 0.3, 120, 30, 1.1);
        [[0, 220], [0.3, 174.61], [0.62, 146.83]].forEach(function (n, i) {
          brass(t + n[0], [n[1], n[1] * 1.5], 1.0, 0.09, { attack: 0.05, hold: 0.2, release: 0.8, lp: 1400 });
        });
        tone({ t: t, f: 73.42, dur: 1.8, gain: 0.1, type: 'sine', attack: 0.1, hold: 0.6, release: 1.1, wet: 0.3 });
        noise({ t: t + 0.1, dur: 1.4, gain: 0.03, filter: 'lowpass', f: 700, f2: 200, attack: 0.2, hold: 0.3, release: 1.0 });
      });
    },

    /* ⚡ 필살기 풀스크린 컷인 — 2.5초 차징(긴장 상승) */
    ultimateCharge: function (dark) {
      play(function () {
        var t = ctx.currentTime + 0.01;
        riser(t, 2.35, 0.07, dark ? 120 : 190, 6600);
        tone({ t: t, f: dark ? 61.74 : 73.42, dur: 2.3, gain: 0.07, type: 'sawtooth', lp: 620, lp2: 2600, attack: 0.35, hold: 1.1, release: 0.85, wet: 0.35 });
        [0.35, 0.85, 1.35, 1.85].forEach(function (d, i) {
          thump(t + d, 0.1 + i * 0.035, dark ? 96 : 110, 44, 0.24);
        });
        heartbeat(t + 1.5, 0.17, true);
        if (dark) {
          tone({ t: t + 0.4, f: 233.08, f2: 116.54, dur: 1.9, gain: 0.045, type: 'sawtooth', lp: 1500, attack: 0.2, hold: 0.9, release: 0.8, wet: 0.4 });
        }
      });
    },

    /* 🎡 선공/후공 룰렛 — 시작 · 회전 틱 · 결과 */
    rouletteStart: function () {
      play(function () {
        var t = ctx.currentTime + 0.01;
        riser(t, 0.45, 0.05, 260, 2600);
        thump(t + 0.02, 0.16, 180, 70, 0.3);
      });
    },
    rouletteTick: function () {
      play(function () {
        var t = ctx.currentTime + 0.002;
        metalPing(t, 1760, 0.026, 0.05);
      });
    },
    rouletteResult: function (allyFirst) {
      play(function () {
        var t = ctx.currentTime + 0.005;
        if (allyFirst) {
          /* 내 파티 선공 — 밝게 올라가는 4음 + 종소리 */
          [523.25, 659.25, 783.99, 1046.5].forEach(function (f, i) {
            pluck(t + i * 0.075, f, 0.06, 0.5, { lp: 4200 });
          });
          bell(t + 0.27, 1568, 0.05, 1.3);
          thump(t + 0.02, 0.24, 120, 44, 0.5);
          crash(t + 0.27, 0.09, 1.0);
        } else {
          /* 적 진영 선공 — 낮고 무거운 경고 */
          tone({ t: t, f: 146.83, dur: 0.5, gain: 0.09, type: 'sawtooth', lp: 900, release: 0.42, wet: 0.3 });
          tone({ t: t + 0.2, f: 110, dur: 0.75, gain: 0.1, type: 'sawtooth', lp: 1200, release: 0.6, wet: 0.32 });
          thump(t, 0.38, 150, 38, 0.7);
          noise({ t: t + 0.16, dur: 0.42, gain: 0.05, filter: 'bandpass', f: 900, f2: 400, q: 1.4, attack: 0.02, hold: 0.08, release: 0.32 });
        }
      });
    }
  };

  /* ── ④ 🃏 원카드 효과음 ────────────────────────────────────────────── */
  var Uno = {
    play: function (card) {
      play(function () {
        var t = ctx.currentTime + 0.004;
        /* 찰진 스냅 + 착지 */
        noise({ t: t, dur: 0.06, gain: 0.14, filter: 'highpass', f: 2800, attack: 0.001, hold: 0.004, release: 0.05 });
        tone({ t: t, f: 620, f2: 280, dur: 0.1, gain: 0.055, type: 'triangle', release: 0.09 });
        thump(t + 0.02, 0.1, 170, 90, 0.12);
        if (!card) return;
        var r = card.rank, joker = (card.suit === 'BJ' || card.suit === 'CJ');
        if (joker) {
          /* 조커 — 반짝이는 아르페지오 */
          [1046.5, 1318.51, 1567.98, 2093].forEach(function (f, i) { bell(t + 0.05 + i * 0.05, f, 0.05, 1.4); });
          noise({ t: t + 0.03, dur: 0.4, gain: 0.04, filter: 'bandpass', f: 3000, f2: 8000, q: 0.8, attack: 0.02, hold: 0.05, release: 0.35 });
        } else if (r === '7') {
          /* 7 — 무늬 변경: 밝은 차임 상승 */
          [783.99, 987.77, 1174.66].forEach(function (f, i) { tone({ t: t + 0.05 + i * 0.045, f: f, dur: 0.3, gain: 0.045, type: 'triangle', release: 0.26 }); });
        } else if (r === 'J') {
          /* 점프 — 빠른 하강 두 음 */
          tone({ t: t + 0.03, f: 880, f2: 660, dur: 0.14, gain: 0.05, type: 'triangle', release: 0.12 });
          tone({ t: t + 0.12, f: 660, f2: 440, dur: 0.16, gain: 0.045, type: 'triangle', release: 0.14 });
        } else if (r === 'Q') {
          /* 방향 전환 — 소용돌이 글리산도 */
          tone({ t: t + 0.03, f: 440, f2: 880, dur: 0.3, gain: 0.045, type: 'triangle', release: 0.26, vib: { rate: 14, depth: 22 } });
          tone({ t: t + 0.03, f: 659.25, f2: 329.63, dur: 0.3, gain: 0.032, type: 'sine', release: 0.26 });
        } else if (r === 'K') {
          /* 한 번 더 — 두 번 노크 */
          thump(t + 0.03, 0.16, 160, 80, 0.16);
          thump(t + 0.16, 0.16, 160, 80, 0.16);
        } else if (r === '2' || r === 'A') {
          /* 공격 카드 — 묵직한 타격 */
          thump(t + 0.04, 0.22, 140, 46, 0.3);
          noise({ t: t + 0.04, dur: 0.14, gain: 0.08, filter: 'lowpass', f: 1600, f2: 400, release: 0.12 });
        }
      });
    },
    draw: function () {
      play(function () {
        var t = ctx.currentTime + 0.004;
        noise({ t: t, dur: 0.16, gain: 0.05, filter: 'bandpass', f: 900, f2: 2600, q: 1.4, attack: 0.02, hold: 0.03, release: 0.13, wet: 0.2 });
        tone({ t: t + 0.06, f: 523.25, dur: 0.1, gain: 0.022, type: 'sine', release: 0.09 });
      });
    },
    shout: function () {
      play(function () {
        var t = ctx.currentTime + 0.01;
        /* 원카드! — 밝고 힘찬 3화음 스탭 + 종 */
        brass(t, [293.66, 369.99, 440], 0.5, 0.12, { attack: 0.012, hold: 0.1, release: 0.4, lp: 3800 });
        bell(t + 0.02, 1174.66, 0.06, 1.4);
        bell(t + 0.14, 1760, 0.04, 1.2);
        noise({ t: t, dur: 0.3, gain: 0.05, filter: 'highpass', f: 3600, attack: 0.005, hold: 0.05, release: 0.25 });
      });
    },
    win: function () {
      play(function () {
        var t = ctx.currentTime + 0.01;
        crash(t, 0.12, 1.4);
        [0, 0.14, 0.28].forEach(function (d, i) {
          tone({ t: t + d, f: [587.33, 739.99, 880][i], dur: 0.3, gain: 0.06, type: 'triangle', release: 0.26 });
        });
        brass(t + 0.42, [293.66, 440, 587.33, 880], 1.3, 0.14, { attack: 0.02, hold: 0.3, release: 1.0, lp: 3400 });
        bell(t + 0.45, 1760, 0.05, 1.6);
      });
    },
    lose: function () {
      play(function () {
        var t = ctx.currentTime + 0.01;
        [[0, 392], [0.24, 329.63], [0.5, 261.63]].forEach(function (n) {
          tone({ t: t + n[0], f: n[1], dur: 0.6, gain: 0.06, type: 'triangle', release: 0.5, wet: 0.3 });
        });
        tone({ t: t, f: 98, dur: 1.2, gain: 0.09, type: 'sine', attack: 0.05, hold: 0.4, release: 0.8, wet: 0.3 });
      });
    },
    result: function (humanWon) {
      if (humanWon) Uno.win(); else Uno.lose();
    }
  };

  /* ── 🔊/🔇 토글 ────────────────────────────────────────────────────── */
  function updateToggle() {
    try {
      var btn = document.getElementById('btnSound');
      if (!btn) return;
      btn.classList.toggle('is-muted', muted);
      btn.setAttribute('aria-pressed', muted ? 'false' : 'true');
      btn.title = muted ? '음소거 상태 — 눌러서 소리 켜기' : '사운드 켜짐 — 눌러서 음소거';
      var icon = btn.querySelector('span');
      if (icon && typeof ico === 'function') icon.innerHTML = ico(muted ? 'sound-off' : 'sound-on');
      var label = btn.querySelector('[data-sound-label]');
      if (label) label.textContent = muted ? '음소거' : '사운드';
    } catch (e) {}
  }

  function setMuted(v, silent) {
    muted = !!v;
    writeMuted(muted);
    ensureAudioSession();
    if (!muted) { ensure(); tryResume(); }
    if (master && ctx) {
      var t = ctx.currentTime;
      try {
        master.gain.cancelScheduledValues(t);
        master.gain.setValueAtTime(Math.max(0.0001, master.gain.value), t);
        master.gain.linearRampToValueAtTime(Math.max(0.0001, mixGainOf('master')), t + 0.18);
      } catch (e) { master.gain.value = Math.max(0.0001, mixGainOf('master')); }
    }
    if (muted && score) { score.stop(0.3); score = null; }
    if (muted) pvStop(0.18);
    if (muted) ambienceStop(0.12);
    if (muted) {
      var keepWarp = BGM.warp.want, keepTitle = BGM.title.want, keepHome = BGM.home.want, keepSpec = BGM.special.want, keepCw = BGM.cw.want, keepHl = BGM.hl.want;
      mainBgmStop(0.25); titleBgmStop(0.25); homeBgmStop(0.25); specialBgmStop(0.25); bgmStop('cw', 0.25); bgmStop('hl', 0.25);
      BGM.warp.want = keepWarp; BGM.title.want = keepTitle; BGM.home.want = keepHome; BGM.special.want = keepSpec; BGM.cw.want = keepCw; BGM.hl.want = keepHl;   // 음소거는 재생 의사(want)를 지우지 않음
    } else {
      if (BGM.title.want) { titleBgmStart(); bgmRamp('title', BGM.title.duck ? BGM.title.cfg.duck : BGM.title.cfg.gain, 1.0); }
      if (BGM.home.want) { homeBgmStart(); }
      if (BGM.warp.want) { mainBgmStart(); bgmRamp('warp', BGM.warp.duck ? BGM.warp.cfg.duck : BGM.warp.cfg.gain, 1.2); }
      if (BGM.special.want) { specialBgmStart(); }
      if (BGM.cw.want) { bgmStart('cw'); bgmRamp('cw', BGM.cw.duck ? BGM.cw.cfg.duck : BGM.cw.cfg.gain, 1.2); }
      if (BGM.hl.want) { bgmStart('hl'); bgmRamp('hl', BGM.hl.duck ? BGM.hl.cfg.duck : BGM.hl.cfg.gain, 1.2); }
    }
    updateToggle();
    if (!silent) ui(muted ? 'off' : 'on');
  }

  function toggle() {
    /* 🔊 버튼은 그 자체가 제스처 — 누른 즉시 오디오 세션·미디어 채널을 깨우고 확인 차임을 냅니다 */
    ensureAudioSession();
    unlockMediaChannel();
    if (!ctx) ensure();
    if (!muted) {
      /* 음소거로 가기 전에 '끄는 소리' 를 먼저 재생 */
      try { ui('off'); } catch (e) {}
      setMuted(true, true);
      updateToggle();
      return;
    }
    setMuted(false, true);                  // master gain 복구 + ensure/tryResume
    if (ensure()) { tryResume(); }
    try { ui('on'); } catch (e) {}          // 확인 차임 (잠겨 있으면 대기열 → running 즉시 재생)
    updateToggle();
  }

  function bindToggle() {
    var btn = document.getElementById('btnSound');
    if (!btn) return;
    if (btn.dataset.bound === '1') { updateToggle(); return; }
    btn.dataset.bound = '1';
    btn.addEventListener('click', function (ev) {
      ev.preventDefault();
      toggle();
    });
    updateToggle();
  }

  /* ── ⑤ 일반 버튼 마이크로 클릭 (위임) ──────────────────────────────── */
  function bindClicks() {
    if (document.documentElement.dataset.soundClicks === '1') return;
    document.documentElement.dataset.soundClicks = '1';
    document.addEventListener('click', function (ev) {
      if (muted) return;
      var el = ev.target && ev.target.closest ? ev.target.closest('button, [role="tab"], .banner-tab, .auth-tab, .earn-tab, .nav-btn, a[href]') : null;
      if (!el) return;
      if (el.id === 'btnSound' || el.closest('#btnSound')) return;
      if (el.closest('#summon, #results, .battle, .ocg, .modal-root, #authGate')) return;
      if (el.hasAttribute('data-nosfx')) return;
      ui('tap');
    }, true);
  }

  /* ═══════════════════════════════════════════════════════════════════════
   *  🎬 신규 픽업 PV 전용 사운드 — 서브 드론 + 라이저 + 정점 무음/심장 박동 + 임팩트 붐 + 크리스탈 화음
   *  ---------------------------------------------------------------------
   *  · v184 — 9초 타임라인에 맞춰 드론은 정점 정지(5.8s) 직전에 끝나고, 정지
   *    0.52s 동안은 심장 박동만 남긴 뒤 6.32s 임팩트에서 한 번에 터집니다
   *  · js/pv.js 가 각 막을 지나는 순간 Sound.pv.cue('cut1' | 'charge' | …) 를
   *    호출합니다 — 화면과 소리가 같은 프레임에서 출발합니다 (별도 타임라인 없음)
   *  · 전용 게인 버스(pvBus) 하나로 묶어 SKIP · 종료 때 한 번에 페이드아웃
   *  · 🔇 음소거 · ⚙️ 오디오 믹서(뽑기 연출) · 🎧 앰비언트와 배경음악의 볼륨을
   *    그대로 존중합니다 (PV 동안 앰비언트·홈 BGM 은 잠시 눌러 두었다가 되돌림)
   * ===================================================================== */
  var pvVo = null;

  function pvDrone(t, dur, v) {
    var g = gainNode(0);
    var a = osc('sine', 36.71);
    var b = osc('sine', 55); b.detune.setValueAtTime(6, t);
    var c = osc('triangle', 73.42); c.detune.setValueAtTime(-7, t);
    var lp = bq('lowpass', 200, 0.9);
    a.connect(g); b.connect(g); c.connect(lp); lp.connect(g);
    var peak = v == null ? 0.20 : v;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak * 0.55, t + 1.4);
    g.gain.linearRampToValueAtTime(peak, t + dur * 0.72);
    g.gain.linearRampToValueAtTime(0.0001, t + dur);
    lp.frequency.setValueAtTime(170, t);
    try { lp.frequency.exponentialRampToValueAtTime(820, t + dur * 0.8); } catch (e) {}
    out(g, { wet: 0.28 });
    trackSrc(a, g); trackSrc(b, g); trackSrc(c, g);
    [a, b, c].forEach(function (o) { o.start(t); o.stop(t + dur + 0.2); });
  }

  function pvStart(opts) {
    opts = opts || {};
    if (muted) return null;
    if (!ensure()) return null;
    if (ctx.state !== 'running') tryResume();
    if (pvVo) pvStop(0.12);
    var v = { g: gainNode(0), ended: false, t0: ctx.currentTime + 0.02, ambDuck: false, bgmDuck: false };
    v.g.__cat = 'gacha';
    v.g.connect(catBus('gacha'));
    v.g.gain.setValueAtTime(0.0001, v.t0);
    v.g.gain.linearRampToValueAtTime(1, v.t0 + 0.22);
    pvVo = v;
    var t = v.t0;
    routeBus = v.g;
    try {
      /* v184 — 드론은 정점 정지(freeze, 5.8s) 직전에 자연히 사라져 '숨을 멎는' 브레이크를 만듭니다 */
      pvDrone(t, 5.72, 0.21);
      /* 아주 옅은 공기 — 성운의 숨결 */
      noise({ t: t + 0.1, dur: 5.2, gain: 0.028, filter: 'highpass', f: 2600, attack: 1.5, hold: 2.0, release: 1.7, wet: 0.65 });
      /* 첫 티저 전 상승 준비음 */
      tone({ t: t + 0.02, f: 73.42, f2: 110, dur: 0.55, gain: 0.1, type: 'sawtooth', lp: 420, lp2: 900, attack: 0.06, hold: 0.12, release: 0.42, wet: 0.2 });
    } catch (e) { noteError(e); } finally { routeBus = null; }
    /* 🎧 앰비언트 · 🏠 홈 배경음악은 PV 동안만 살짝 눌러 둡니다 (음소거 아님) */
    try {
      if (amb && amb.gainNode) {
        var ag = amb.gainNode.gain, now = ctx.currentTime;
        ag.cancelScheduledValues(now);
        ag.setValueAtTime(Math.max(0.0001, ag.value), now);
        ag.linearRampToValueAtTime(0.18, now + 0.6);
        v.ambDuck = true;
      }
    } catch (e) {}
    try {
      if (BGM.title.inst) { BGM.title.duck = true; bgmRamp('title', BGM.title.cfg.duck, 0.9); v.bgmDuck = true; }
    } catch (e) {}
    return v;
  }

  function pvCut(t, i) {
    /* 컷 전환 스윕 — 암전 비트와 함께 천천히 지나가는 바람 + 낮은 타격 + 잔향 (컷마다 다르게) */
    var f1 = [620, 980, 520][i] || 800;
    var f2 = [3200, 4400, 2400][i] || 3000;
    noise({ t: t, dur: 0.52, gain: 0.075, filter: 'bandpass', f: f1, f2: f2, q: 1.1, attack: 0.09, hold: 0.03, release: 0.42, wet: 0.42 });
    thump(t, 0.125, 136 - i * 12, 42, 0.28);
    tone({ t: t + 0.01, f: 1480 + i * 300, dur: 0.32, gain: 0.018, type: 'sine', attack: 0.006, hold: 0.02, release: 0.32, wet: 0.45 });
    tone({ t: t + 0.010, f: 2960 + i * 560, dur: 0.14, gain: 0.009, type: 'triangle', lp: 7000, attack: 0.003, hold: 0.008, release: 0.14, wet: 0.3 });
    if (i === 2) noise({ t: t + 0.02, dur: 0.6, gain: 0.032, filter: 'highpass', f: 5200, attack: 0.14, hold: 0.03, release: 0.5, wet: 0.4 });
  }

  function pvCharge(t, late) {
    if (!late) {
      /* 임계점(4.48s) → 정점 정지(5.80s)까지 1.32s 동안 서서히 조여드는 라이저 */
      riser(t, 1.28, 0.082, 200, 7200);
      thump(t, 0.16, 92, 34, 0.9);
      heartbeat(t + 0.10, 0.085, true);
      tone({ t: t, f: 587.33, f2: 1174.66, dur: 1.26, gain: 0.03, type: 'sawtooth', lp: 1700, lp2: 5400, attack: 0.7, hold: 0.16, release: 0.32, wet: 0.45, vib: { rate: 7, depth: 6 } });
      return;
    }
    /* 정지 직전 — 박동이 빨라지다가 5.8s 에 뚝 멎습니다 */
    riser(t, 0.56, 0.072, 700, 9200);
    heartbeat(t, 0.125, true);
    heartbeat(t + 0.21, 0.15, true);
    heartbeat(t + 0.43, 0.17, true);
    noise({ t: t + 0.1, dur: 0.48, gain: 0.05, filter: 'bandpass', f: 2800, f2: 1100, q: 1.4, attack: 0.18, hold: 0.04, release: 0.26 });
  }

  function pvFreeze(t) {
    /* 정점 정지 — 숨을 멎은 0.52초. 라이저와 드론이 끝난 자리에 심장 박동 둘만 남습니다 */
    heartbeat(t + 0.015, 0.17, true);
    heartbeat(t + 0.285, 0.15, true);
    thump(t + 0.02, 0.10, 72, 28, 0.42);
    tone({ t: t, f: 1174.66, dur: 0.5, gain: 0.010, type: 'sine', attack: 0.16, hold: 0.05, release: 0.34, wet: 0.6 });
  }

  function pvRupture(t) {
    /* 균열(6.04s) — 응축된 빛이 터지기 280ms 전의 역방향 스웰, 곧바로 임팩트(6.32s)로 */
    noise({ t: t, dur: 0.26, gain: 0.115, filter: 'bandpass', f: 6800, f2: 420, q: 1.5, attack: 0.05, hold: 0.01, release: 0.20, wet: 0.35 });
    thump(t, 0.21, 130, 40, 0.28);
    tone({ t: t, f: 1760, f2: 3520, dur: 0.24, gain: 0.032, type: 'sawtooth', lp: 5400, attack: 0.02, hold: 0.02, release: 0.2, wet: 0.3 });
  }

  function pvImpact(t) {
    /* 클라이맥스 — 서브 붐 + 심벌 + 금관 화음 + 합창 + 차임 폭포 */
    thump(t, 0.62, 176, 24, 1.25);
    thump(t + 0.02, 0.3, 120, 34, 0.6);
    crash(t, 0.26, 2.7);
    var ch = [146.83, 220, 293.66, 440, 587.33];
    brass(t + 0.01, ch, 2.1, 0.19, { attack: 0.015, hold: 0.5, release: 1.7, lp: 3800, sweep: 1500 });
    brass(t + 0.01, [1174.66, 1568], 1.4, 0.055, { attack: 0.03, hold: 0.3, release: 1.1, lp: 6200 });
    choir(t + 0.05, [293.66, 440, 587.33], 3.0, 0.055, { attack: 0.28 });
    /* 짜잔! — 크리스탈 화음이 임팩트와 같은 프레임에 바로 터짐 */
    [1046.5, 1318.51, 1568, 2093, 2637.02, 3135.96].forEach(function (f, i) {
      bell(t + 0.018 + i * 0.056, f, 0.056 - i * 0.004, 2.7);
    });
    [2093, 2637.02, 3135.96].forEach(function (f, i) {
      bell(t + 0.34 + i * 0.07, f * 0.5, 0.032, 2.2);
    });
    noise({ t: t + 0.02, dur: 0.9, gain: 0.07, filter: 'bandpass', f: 2600, f2: 9800, q: 0.55, attack: 0.01, hold: 0.08, release: 0.8, wet: 0.6 });
    tone({ t: t, f: 58.27, f2: 29.14, dur: 1.5, gain: 0.16, type: 'sine', attack: 0.004, hold: 0.2, release: 1.3, wet: 0.2 });
  }

  function pvShimmer(t) {
    /* 크리스탈린 화음 — 카드가 안착한 뒤 반짝이는 유리 같은 화음 */
    [1046.5, 1318.51, 1568, 2093, 2637.02, 3135.96].forEach(function (f, i) {
      bell(t + i * 0.068, f, 0.036 - i * 0.003, 2.4, { ratio: 2.01, index: 1.2 });
    });
    noise({ t: t, dur: 1.1, gain: 0.024, filter: 'highpass', f: 6200, attack: 0.14, hold: 0.1, release: 0.95, wet: 0.7 });
    pad(t, [293.66, 440, 587.33], 2.6, 0.05, { attack: 0.5, hold: 1.0, release: 1.6, lp: 1600, wet: 0.55 });
  }

  function pvGrade(t) {
    thump(t, 0.2, 128, 48, 0.34);
    metalPing(t + 0.01, 1568, 0.05, 0.34);
    tone({ t: t, f: 880, dur: 0.22, gain: 0.035, type: 'triangle', lp: 5200, attack: 0.004, hold: 0.03, release: 0.2, wet: 0.4 });
  }

  function pvName(t) {
    thump(t, 0.26, 140, 38, 0.5);
    brass(t + 0.01, [293.66, 440, 587.33], 0.9, 0.1, { attack: 0.012, hold: 0.18, release: 0.8, lp: 4200, sweep: 2600 });
    noise({ t: t, dur: 0.3, gain: 0.045, filter: 'highpass', f: 4200, attack: 0.006, hold: 0.02, release: 0.26, wet: 0.45 });
  }

  function pvSoft(t, f) {
    pluck(t, f, 0.045, 0.5, { wet: 0.5 });
    bell(t + 0.03, f * 2, 0.022, 1.8);
  }

  function pvCta(t) {
    [659.25, 880, 1174.66].forEach(function (f, i) { bell(t + i * 0.07, f, 0.045, 2.0); });
    noise({ t: t, dur: 0.6, gain: 0.022, filter: 'highpass', f: 5600, attack: 0.16, hold: 0.06, release: 0.45, wet: 0.6 });
  }

  function pvCue(name) {
    var v = pvVo;
    if (!v || v.ended || !ctx || muted) return;
    var t = ctx.currentTime + 0.012;
    routeBus = v.g;
    try {
      switch (name) {
        case 'open': break;
        case 'cut1': pvCut(t, 0); break;
        case 'cut2': pvCut(t, 1); break;
        case 'cut3': pvCut(t, 2); break;
        case 'charge': pvCharge(t, false); break;
        case 'charge2': pvCharge(t, true); break;
        case 'freeze': pvFreeze(t); break;
        case 'rupture': pvRupture(t); break;
        case 'impact': pvImpact(t); break;
        case 'poster': pvShimmer(t); break;
        case 'grade': pvGrade(t); break;
        case 'name': pvName(t); break;
        case 'sub': pvSoft(t, 587.33); break;
        case 'skill': pvSoft(t, 783.99); break;
        case 'cta': pvCta(t); break;
        case 'skip':
          bell(t, 1046.5, 0.05, 1.6);
          bell(t + 0.07, 1568, 0.04, 1.5);
          break;
        default: break;
      }
    } catch (e) { noteError(e); } finally { routeBus = null; }
  }

  function pvStop(fade) {
    var v = pvVo;
    if (!v) return;
    pvVo = null;
    v.ended = true;
    var f = fade == null ? 0.5 : fade;
    var t = ctx ? ctx.currentTime : 0;
    try {
      var g = v.g.gain;
      g.cancelScheduledValues(t);
      g.setValueAtTime(Math.max(0.0001, g.value), t);
      g.exponentialRampToValueAtTime(0.0001, t + Math.max(0.05, f));
    } catch (e) {}
    later(function () { try { v.g.disconnect(); } catch (e) {} }, (f + 0.5) * 1000, 'warp', 'stop');
    /* 눌러 두었던 앰비언트 · 홈 BGM 을 원래대로 */
    if (v.ambDuck) {
      try {
        if (amb && amb.gainNode) {
          var ag = amb.gainNode.gain, now = ctx.currentTime;
          ag.cancelScheduledValues(now);
          ag.setValueAtTime(Math.max(0.0001, ag.value), now);
          ag.linearRampToValueAtTime(0.9, now + 0.9);
        }
      } catch (e) {}
    }
    if (v.bgmDuck) {
      try {
        if (BGM.title.inst) { BGM.title.duck = false; bgmRamp('title', BGM.title.cfg.gain, 1.2); }
      } catch (e) {}
    }
  }

  /* ═══════════════════════════════════════════════════════════════════════
   *  💰 v190 — 성운 화폐전쟁 액션 효과음 (Sound.cw)
   *  · 구매 · 합체 · 판매 · 경험치/레벨업 · 리롤 · 잠금 · 합성 · 장착 · 증강체 · 라운드 시작
   *  · 모두 짧고 깔끔하게 합성하며, 마스터 리미터와 'ui' 카테고리(SFX) 설정을 그대로 따릅니다
   * ===================================================================== */
  var Cw = {
    buy: function () { play(function (t) {
      tone({ t: t, f: 987.77, dur: 0.12, gain: 0.075, type: 'triangle', attack: 0.004, hold: 0.03, release: 0.1, wet: 0.3 });
      bell(t + 0.045, 1318.51, 0.055, 0.8, { ratio: 2.0, index: 1.1 });
      bell(t + 0.10, 1975.53, 0.038, 0.7, { ratio: 2.2, index: 1.3, wet: 0.45 });
    }); },
    merge: function () { play(function (t) {
      [659.25, 783.99, 987.77, 1318.51, 1567.98].forEach(function (f, i) {
        bell(t + i * 0.055, f, i === 4 ? 0.06 : 0.05, i === 4 ? 1.5 : 1.0, { ratio: 2.01, index: 1.2 });
      });
      noise({ t: t + 0.05, dur: 0.34, gain: 0.022, filter: 'highpass', f: 6200, attack: 0.05, hold: 0.05, release: 0.28, wet: 0.7 });
    }); },
    sell: function () { play(function (t) {
      bell(t, 1567.98, 0.055, 0.5, { ratio: 2.4, index: 1.7 });
      bell(t + 0.05, 1174.66, 0.05, 0.6, { ratio: 2.4, index: 1.6 });
      bell(t + 0.10, 1567.98, 0.04, 0.75, { ratio: 2.0, index: 1.3, wet: 0.5 });
      bell(t + 0.16, 2093.0, 0.028, 0.6, { ratio: 2.4, index: 1.5, wet: 0.5 });
    }); },
    xp: function () { play(function (t) {
      tone({ t: t, f: 523.25, f2: 783.99, dur: 0.24, gain: 0.078, type: 'triangle', attack: 0.01, hold: 0.05, release: 0.17, wet: 0.35 });
      bell(t + 0.14, 1046.5, 0.04, 0.8, { ratio: 2.0, index: 1.0 });
    }); },
    levelup: function () { play(function (t) {
      [523.25, 659.25, 783.99, 1046.5, 1318.51].forEach(function (f, i) {
        tone({ t: t + i * 0.07, f: f, dur: 0.36, gain: 0.085, type: 'triangle', attack: 0.008, hold: 0.05, release: 0.3, lp: 4400, wet: 0.45 });
        bell(t + i * 0.07, f * 2, 0.034, 1.1, { ratio: 2.0, index: 1.1 });
      });
      noise({ t: t + 0.12, dur: 0.5, gain: 0.028, filter: 'highpass', f: 5400, attack: 0.1, hold: 0.1, release: 0.4, wet: 0.7 });
      thump(t, 0.16, 120, 52, 0.3);
    }); },
    reroll: function () { play(function (t) {
      for (var i = 0; i < 3; i++) {
        noise({ t: t + i * 0.05, dur: 0.07, gain: 0.05 - i * 0.01, filter: 'bandpass', f: 2600 - i * 420, q: 1.2, attack: 0.003, hold: 0.02, release: 0.05, wet: 0.3 });
      }
      tone({ t: t + 0.15, f: 880, dur: 0.18, gain: 0.05, type: 'sine', attack: 0.01, hold: 0.02, release: 0.14, wet: 0.4 });
    }); },
    lock: function () { play(function (t) {
      thump(t, 0.12, 250, 130, 0.09);
      noise({ t: t + 0.008, dur: 0.05, gain: 0.045, filter: 'bandpass', f: 3300, q: 1.5, attack: 0.002, hold: 0.01, release: 0.04, wet: 0.2 });
    }); },
    craft: function () { play(function (t) {
      thump(t, 0.14, 180, 84, 0.16);
      [783.99, 987.77, 1174.66, 1567.98].forEach(function (f, i) { bell(t + 0.07 + i * 0.06, f, 0.05, 1.1, { ratio: 2.01, index: 1.2 }); });
      noise({ t: t + 0.07, dur: 0.3, gain: 0.02, filter: 'highpass', f: 5600, attack: 0.03, hold: 0.04, release: 0.26, wet: 0.6 });
    }); },
    equip: function () { play(function (t) {
      tone({ t: t, f: 392, dur: 0.14, gain: 0.078, type: 'triangle', attack: 0.006, hold: 0.03, release: 0.1, wet: 0.25 });
      bell(t + 0.05, 1046.5, 0.042, 0.7, { ratio: 2.0, index: 1.0 });
    }); },
    augment: function () { play(function (t) {
      [587.33, 739.99, 880, 1174.66].forEach(function (f, i) {
        tone({ t: t + i * 0.06, f: f, dur: 0.32, gain: 0.07, type: 'triangle', attack: 0.02, hold: 0.05, release: 0.26, lp: 3600, wet: 0.5 });
      });
      bell(t + 0.27, 1760, 0.04, 1.4, { ratio: 2.0, index: 1.0 });
    }); },
    round: function () { play(function (t) {
      tone({ t: t, f: 220, f2: 330, dur: 0.26, gain: 0.075, type: 'triangle', attack: 0.02, hold: 0.06, release: 0.2, wet: 0.3 });
      bell(t + 0.1, 880, 0.042, 0.9, { ratio: 2.0, index: 1.0 });
      noise({ t: t, dur: 0.16, gain: 0.028, filter: 'bandpass', f: 900, q: 0.8, attack: 0.02, hold: 0.02, release: 0.14, wet: 0.3 });
    }); },
    tierup: function () { play(function (t) {
      [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98].forEach(function (f, i) { bell(t + i * 0.075, f, 0.055, 1.5, { ratio: 2.01, index: 1.15 }); });
      noise({ t: t + 0.1, dur: 0.7, gain: 0.024, filter: 'highpass', f: 6000, attack: 0.15, hold: 0.12, release: 0.55, wet: 0.75 });
    }); },
    fail: function () { play(function (t) {
      tone({ t: t, f: 392, f2: 293.66, dur: 0.42, gain: 0.07, type: 'triangle', attack: 0.02, hold: 0.08, release: 0.34, wet: 0.4 });
      tone({ t: t + 0.2, f: 293.66, f2: 220, dur: 0.46, gain: 0.065, type: 'triangle', attack: 0.02, hold: 0.08, release: 0.36, wet: 0.4 });
    }); }
  };

  /* ═══════════════════════════════════════════════════════════════════════
   *  🎲 v200 — 성운 하이로우 효과음 (Sound.hl)
   *  · start · suspense(0.65초 심장박동 lub-dub) · win · push · lose · cash · jackpot
   *  · 모두 짧고 깔끔하게 합성하며, 마스터 리미터와 'ui'(SFX) 설정을 따릅니다
   * ===================================================================== */
  var Hl = {
    start: function () { play(function (t) {
      thump(t, 0.18, 150, 60, 0.3);
      bell(t + 0.03, 523.25, 0.05, 0.9, { ratio: 2.01, index: 1.1 });
      bell(t + 0.09, 783.99, 0.05, 1.0, { ratio: 2.01, index: 1.1 });
      noise({ t: t, dur: 0.22, gain: 0.02, filter: 'bandpass', f: 1600, f2: 3600, q: 1.0, attack: 0.03, hold: 0.02, release: 0.16, wet: 0.3 });
    }); },
    suspense: function (streak) {
      /* v205 — 연승 텐션에 비례해 심장박동·드럼롤 틱·라이저가 강해지는 0.65초 서스펜스 */
      var T = hlTensionOf(streak == null ? 1 : streak);
      play(function (t) {
        if (T >= 3) {
          heartbeat(t + 0.01, 0.25, true); heartbeat(t + 0.15, 0.22, true);
          heartbeat(t + 0.29, 0.27, true); heartbeat(t + 0.43, 0.24, true);
        } else {
          heartbeat(t + 0.02, 0.2 + T * 0.03, true);
          heartbeat(t + 0.23, 0.24 + T * 0.03, true);
          heartbeat(t + 0.44, 0.2 + T * 0.03, true);
        }
        /* 드럼롤 — 점점 촘촘해지는 틱 (텐션 1~3에서 개수·볼륨 상승) */
        var n = 9 + T * 4;
        for (var i = 0; i < n; i++) {
          var tt = t + 0.02 + i * (0.58 / n);
          var amp = 0.016 + T * 0.006 + (i / n) * (0.016 + T * 0.006);
          noise({ t: tt, dur: 0.05, gain: amp, filter: 'bandpass', f: 1300 + i * 150, q: 1.3, attack: 0.001, hold: 0.004, release: 0.045, wet: 0.18 });
          if (i % 2 === 0) pluck(tt, 150 + i * 9 + T * 24, 0.018 + T * 0.004, 0.09, { lp: 2400, wet: 0.2 });
        }
        riser(t, 0.6, 0.03 + T * 0.011, 180 + T * 40, 1250 + T * 420);
        noise({ t: t, dur: 0.58, gain: 0.018 + T * 0.004, filter: 'bandpass', f: 560, f2: 2500 + T * 300, q: 1.0, attack: 0.3, hold: 0.04, release: 0.24, wet: 0.3 });
      });
    },
    win: function (streak) {
      streak = Math.max(1, Math.min(7, Math.floor(Number(streak) || 1)));
      play(function (t) {
        var scale = [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98, 2093];
        var base = scale[Math.min(scale.length - 1, streak - 1)];
        thump(t, 0.24, 150, 48, 0.4);
        bell(t, base, 0.08, 1.3, { ratio: 2.0, index: 1.1, wet: 0.5 });
        bell(t + 0.06, base * 1.5, 0.055, 1.1, { ratio: 2.0, index: 1.0, wet: 0.5 });
        bell(t + 0.12, base * 2, 0.045, 1.0, { ratio: 2.4, index: 1.2, wet: 0.5 });
        pluck(t, base, 0.055, 0.5, { lp: 5400 });
        if (streak >= 3) brass(t, [base / 4, base / 2], 0.42, 0.05 + streak * 0.01, { attack: 0.012, hold: 0.08, release: 0.34, lp: 2400 + streak * 320, wet: 0.5 });
        if (streak >= 4) crash(t, 0.06 + streak * 0.012, 1.1);
      });
    },
    push: function () { play(function (t) {
      tone({ t: t, f: 440, f2: 392, dur: 0.26, gain: 0.06, type: 'triangle', attack: 0.01, hold: 0.05, release: 0.2, wet: 0.4 });
      bell(t + 0.1, 659.25, 0.045, 0.7, { ratio: 2.0, index: 0.9 });
    }); },
    lose: function () { play(function (t) {
      thump(t, 0.34, 120, 34, 0.7);
      tone({ t: t, f: 196, f2: 98, dur: 0.5, gain: 0.085, type: 'sawtooth', lp: 900, lp2: 220, attack: 0.008, hold: 0.1, release: 0.4, wet: 0.35 });
      tone({ t: t + 0.16, f: 146.83, f2: 73.42, dur: 0.55, gain: 0.08, type: 'triangle', attack: 0.01, hold: 0.1, release: 0.45, wet: 0.35 });
      noise({ t: t, dur: 0.4, gain: 0.04, filter: 'lowpass', f: 600, f2: 120, q: 0.7, attack: 0.004, hold: 0.05, release: 0.35, wet: 0.25 });
    }); },
    cash: function () { play(function (t) {
      [783.99, 1046.5, 1318.51, 1567.98, 2093].forEach(function (f, i) {
        bell(t + i * 0.055, f, 0.06, 1.3, { ratio: 2.01, index: 1.1 });
      });
      thump(t + 0.05, 0.18, 150, 60, 0.35);
      noise({ t: t + 0.05, dur: 0.45, gain: 0.025, filter: 'highpass', f: 6000, attack: 0.08, hold: 0.06, release: 0.3, wet: 0.6 });
    }); },
    jackpot: function () { play(function (t) {
      thump(t, 0.44, 140, 30, 1.0);
      crash(t, 0.16, 2.2);
      bell(t, 82.41, 0.1, 3.0, { ratio: 2.4, index: 1.6, wet: 0.65 });
      brass(t, [146.83, 220, 293.66, 369.99, 440], 1.9, 0.14, { attack: 0.02, hold: 0.32, release: 1.5, lp: 4200, wet: 0.55 });
      [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98, 2093, 2637].forEach(function (f, i) {
        bell(t + 0.09 + i * 0.07, f, 0.05, 1.9, { ratio: 2.01, index: 1.05 });
      });
      noise({ t: t + 0.1, dur: 1.2, gain: 0.03, filter: 'highpass', f: 5600, attack: 0.2, hold: 0.2, release: 0.8, wet: 0.65 });
    }); },
    stop: function () { /* 짧은 효과음은 자연 감쇠 — 별도 정리 없음 */ }
  };

  /* ── 공개 API ──────────────────────────────────────────────────────── */
  function cancelSummonSfx(fade) { return cancelChannel('warp', fade == null ? 0.015 : fade); }

  var Sound = {
    summon: {
      start: function (opts) {
        opts = opts || {};
        if (muted) return;
        if (!ensure()) return;
        if (ctx.state !== 'running') tryResume();
        /* 🔁 연속 스킵 → 새 뽑기 — 이전 연출의 잔여 노드·타이머를 먼저 정리해
         *   두 번의 뽑기 소리가 겹치지 않게 합니다 (클리핑·깨짐 방지) */
        cancelChannel('warp');
        try { score = new Score(opts); } catch (e) { score = null; noteError(e); }
      },
      ready: function () { if (score) score.ready(); },
      open: function () { if (score) score.open(); },
      stop: function (fade) { if (score) { score.stop(fade); score = null; } },
      /* ⏭️ 스킵 — 진행 중인 소환·연출 사운드를 15ms 페이드로 즉시 정리 */
      cancel: function () { return cancelSummonSfx(); },
      isPlaying: function () { return !!score && !score.ended; }
    },
    reveal: {
      suspense: suspense,
      suspenseStop: suspenseStop,
      flip: revealFlip,
      card: revealCard,
      cinematic: revealCinematic,
      five: revealFive,
      fiveStar: revealFiveStar,
      letter: revealLetter
    },
    /* 🎼 v189 — SSS+ 전용 웅장한 시네마틱 스코어 (시작/종료) */
    ssspCinema: {
      start: function () { return ssspCineStart(); },
      stop: function (fade) { return ssspCineStop(fade); },
      flip: function () { return ssspCineFlipImpact(); },   /* 💥 v201 — 3D 플립 '펑!' 임팩트 (is-flip 순간 호출) */
      isOn: function () { return !!cineBus; },
      level: function () { return cineBus ? cineBus.gain.value : 0; }
    },
    /* 🌌 도약(뽑기) 화면 BGM — 들릴 듯 말 듯 */
    /* 🏠🌌 v188 — 홈/뽑기 BGM 단독 재생 검증·제어용 공개 API ('home' = 타이틀·홈 메인 테마) */
    bgmStart: function (key) { return bgmStart(key); },
    bgmStop: function (key, fade) { return bgmStop(key, fade); },
    bgmDuck: function (key, on) { return bgmDuck(key, on); },
    mainBgm: {
      start: function () { return mainBgmStart(); },
      duck: function (on) { mainBgmDuck(!!on); },
      stop: function (fade) { mainBgmStop(fade); },
      isOn: function () { return !!BGM.warp.inst; },
      level: function () { return BGM.warp.inst ? BGM.warp.inst.level : 0; }
    },
    /* 🏠 v210 홈 화면 플레이리스트 BGM — 랜덤 조각 + 랜덤 시점 재생 */
    homeBgm: {
      start: function () { return homeBgmStart(); },
      duck: function (on) { homeBgmDuck(!!on); },
      stop: function (fade) { homeBgmStop(fade); },
      isOn: function () { return !!BGM.home.inst; },
      level: function () { return BGM.home.inst ? BGM.home.inst.level : 0; },
      next: function () { return homeNextChunk(); },
      src: function () { return homeAudio ? String(homeAudio.src || '') : ''; },
      paused: function () { return homeAudio ? !!homeAudio.paused : null; },
      volume: function () { return homeAudio ? Number(homeAudio.volume || 0) : 0; },
      target: homeBgmTargetVol,
      time: function () { return homeAudio ? Number(homeAudio.currentTime || 0) : 0; },
      duration: function () { return homeAudio ? Number(homeAudio.duration || 0) : 0; },
      track: function () { return homeTrack; },
      tracks: function () { return HOME_BGM_SRCS.slice(); },
      seekRandom: function () { return homeAudio ? homeSeekRandom(homeAudio) : -1; },
      kick: homeBgmGestureKick
    },
    /* 🍋 스페셜 뽑기 BGM — Special Warp · Special Partner */
    specialBgm: {
      start: function (prefer) { return specialBgmStart(prefer); },
      duck: function (on) { var b = BGM.special; b.duck = !!on; if (specialAudio) audioFade(specialAudio, specialBgmVol(), on ? 500 : 800); specialAudioSync(); if (b.inst) b.inst.level = specialBgmVol(); },
      stop: function (fade) { specialBgmStop(fade); },
      isOn: function () { return !!BGM.special.inst; },
      level: function () { return BGM.special.inst ? BGM.special.inst.level : 0; },
      /* 🎵 v211 — 탭별 1:1 전용 곡(0=LEMONADE · 1=Kiss n tell) · 탭 전환 크로스페이드 · ★5 공개 화면은 훅 지점부터 */
      next: function () { return specialCrossfadeNext(); },
      switchTo: function (i) { return specialCrossfadeNext(Number(i) === 1 ? 1 : 0, 600, 1100); },
      replay: function () { return specialPlayFrom(0, 900); },
      kissNTell: function () { return specialKissPlay(); },
      lemonade: function () { return specialLemonadePlay(); },
      kissStop: function (fade) { return specialKissStop(fade); },
      kissStart: KISS_N_TELL_START_SEC,
      lemonadeStart: LEMONADE_START_SEC,
      gainScale: SPECIAL_BGM_GAIN,
      state: specialBgmState
    },
    /* 💰 v190 — 성운 화폐전쟁 전용 BGM (잔잔한 전략/라운지 톤) */
    cwBgm: {
      start: function () { return bgmStart('cw'); },
      duck: function (on) { bgmDuck('cw', !!on); },
      stop: function (fade) { bgmStop('cw', fade); },
      isOn: function () { return !!BGM.cw.inst; },
      level: function () { return BGM.cw.inst ? BGM.cw.inst.level : 0; }
    },
    /* 💰 v190 — 성운 화폐전쟁 액션 효과음 */
    cw: Cw,
    /* 🎲 v205 — 성운 하이로우 전용 서스펜스 BGM (연승 텐션 0~3 레이어) */
    hlBgm: {
      start: function () { return bgmStart('hl'); },
      duck: function (on) { bgmDuck('hl', !!on); },
      stop: function (fade) { bgmStop('hl', fade); },
      tension: function (streak) {
        var b = BGM.hl;
        b.streak = Math.max(0, Math.floor(Number(streak) || 0));
        if (b.inst && b.inst.setTension) { try { b.inst.setTension(b.streak); } catch (e) {} }
        return hlTensionOf(b.streak);
      },
      isOn: function () { return !!BGM.hl.inst; },
      level: function () { return BGM.hl.inst ? BGM.hl.inst.level : 0; },
      tensionLevel: function () { return BGM.hl.inst ? (BGM.hl.inst.tension || 0) : hlTensionOf(BGM.hl.streak || 0); },
      streak: function () { return BGM.hl.streak || 0; }
    },
    hl: Hl,
    /* ✨ 타이틀(메인) 화면 BGM — 크고 풍성하게 */
    titleBgm: {
      start: function () { return titleBgmStart(); },
      duck: function (on) { titleBgmDuck(!!on); },
      stop: function (fade) { titleBgmStop(fade); },
      isOn: function () { return !!BGM.title.inst; },
      level: function () { return BGM.title.inst ? BGM.title.inst.level : 0; },
      /* 🎵 v210 — 메인화면 mp3 BGM 상태 (검증용) */
      src: function () { return mainAudio ? String(mainAudio.src || '') : ''; },
      paused: function () { return mainAudio ? !!mainAudio.paused : null; },
      volume: function () { return mainAudio ? Number(mainAudio.volume || 0) : 0; },
      target: titleAudioVol,
      time: function () { return mainAudio ? Number(mainAudio.currentTime || 0) : 0; },
      kick: mainBgmGestureKick
    },
    /* 🎧 1장씩 감상용 은은한 배경음 (소환 클라이맥스 여운 → 크로스페이드) */
    ambience: {
      start: function (opts) { return ambienceStart(opts); },
      stop: function (fade) { ambienceStop(fade); },
      isOn: function () { return !!amb; }
    },
    battle: Battle,
    uno: Uno,
    /* 🛑 채널 단위 일괄 정리 — 'warp' 뽑기 연출 · 'battle' 전투 · 'ui' 화면 · 'bgm' 배경음악.
     *   스킵·새 뽑기·화면 전환에서 진행 중인 타이머·이벤트·노드를 15ms 페이드로 정리합니다. */
    cancelChannel: function (ch, fade) { return cancelChannel(ch, fade); },
    cancelSummonSfx: cancelSummonSfx,
    /* 🎬 신규 픽업 PV 전용 사운드 — js/pv.js 가 막마다 cue() 를 호출 */
    pv: {
      start: pvStart,
      cue: pvCue,
      stop: pvStop,
      isOn: function () { return !!pvVo; }
    },
    ui: ui,
    /* 🎚️ 세부 볼륨 믹서 */
    mixCats: function () { return MIX_CATS.slice(); },
    mix: function () {
      var o = {};
      MIX_CATS.forEach(function (k) { o[k] = { on: !!mix[k].on, v: mix[k].v }; });
      return o;
    },
    setMix: function (cat, patch, opts) {
      opts = opts || {};
      if (!mix[cat]) return false;
      if (patch && typeof patch.on === 'boolean') mix[cat].on = patch.on;
      if (patch && patch.v != null) {
        var v = Number(patch.v);
        if (isFinite(v)) mix[cat].v = Math.max(0, Math.min(1, v / (opts.percent ? 100 : 1)));
      }
      writeMix();
      if (cat === 'master' || !muted) ensure();
      applyMix(cat === 'master' ? 'master' : cat);
      if (!opts.silent) {
        /* 배경음악을 끄면 재생도 멈추고(의사는 기억), 다시 켜면 이어서 재생 */
        if (cat === 'bgm') {
          if (mixGainOf('bgm') <= 0) {
            var kw = BGM.warp.want, kt = BGM.title.want, khw = BGM.home.want, ks = BGM.special.want, kc = BGM.cw.want, kh2 = BGM.hl.want, ka = !!amb;
            mainBgmStop(0.25); titleAudioStop(0.25); homeBgmStop(0.25); specialBgmStop(0.25); bgmStop('cw', 0.25); bgmStop('hl', 0.25);
            ambienceStop(0.2);
            BGM.warp.want = kw; BGM.title.want = kt; BGM.home.want = khw; BGM.special.want = ks; BGM.cw.want = kc; BGM.hl.want = kh2;
            if (ka) ambienceStart({ fade: 0.4 });
          } else {
            if (BGM.title.want) { titleBgmStart(); bgmRamp('title', BGM.title.duck ? BGM.title.cfg.duck : BGM.title.cfg.gain, 1.0); }
            if (BGM.home.want) { homeBgmStart(); }
            if (BGM.warp.want) { mainBgmStart(); bgmRamp('warp', BGM.warp.duck ? BGM.warp.cfg.duck : BGM.warp.cfg.gain, 1.2); }
            if (BGM.special.want) { specialBgmStart(); }
            if (BGM.cw.want) { bgmStart('cw'); bgmRamp('cw', BGM.cw.duck ? BGM.cw.cfg.duck : BGM.cw.cfg.gain, 1.2); }
            if (BGM.hl.want) { bgmStart('hl'); bgmRamp('hl', BGM.hl.duck ? BGM.hl.cfg.duck : BGM.hl.cfg.gain, 1.2); }
          }
        } else if (cat === 'gacha' && mixGainOf('gacha') <= 0) {
          if (score) { score.stop(0.25); score = null; }
        }
        try { ui('on'); } catch (e) {}
      }
      return true;
    },
    resetMix: function (opts) {
      mix = defaultMix();
      writeMix();
      ensure();
      applyMix('all');
      setMuted(false, true);
      if (!(opts && opts.silent)) { try { ui('on'); } catch (e) {} }
      return this.mix();
    },
    /* 🔈 소리 테스트 — iOS 미디어 채널/AudioContext 를 깨우고 확인 차임을 재생 */
    testSound: function () {
      try { unlockMediaChannel(); } catch (e) {}
      if (muted) return false;
      ensure();
      tryResume();
      try {
        if (ctx && ctx.state === 'running') {
          var t = ctx.currentTime + 0.02;
          [523.25, 659.25, 783.99, 1046.5].forEach(function (f, i) { bell(t + i * 0.11, f, 0.075, 1.5); });
          thump(t, 0.16, 140, 60, 0.3);
        } else {
          setTimeout(function () { try { Sound.testSound(); } catch (e) {} }, 220);
        }
      } catch (e) {}
      return true;
    },
    unlock: function () { try { unlock(); } catch (e) {} },
    context: function () { return ctx; },
    isMuted: function () { return muted; },
    setMuted: function (v) { setMuted(v); },
    toggle: toggle,
    status: function () {
      return {
        muted: muted,
        unlocked: unlocked,
        ctxState: ctx ? ctx.state : 'none',
        sampleRate: ctx ? ctx.sampleRate : 0,
        audioSession: (function () { try { return (navigator.audioSession && navigator.audioSession.type) || 'unsupported'; } catch (e) { return 'unsupported'; } })(),
        masterGain: master ? Math.round(master.gain.value * 1000) / 1000 : 0,
        mix: (function () { var o = {}; MIX_CATS.forEach(function (k) { o[k] = { on: mix[k].on, v: mix[k].v, gain: Math.round(mixGainOf(k) * 1000) / 1000 }; }); return o; })(),
        specialSrc: function () { return specialAudio ? specialAudio.src : ''; },
        specialPaused: function () { return specialAudio ? specialAudio.paused : null; },
        specialTime: function () { return specialAudio ? specialAudio.currentTime : 0; },
        specialWanted: function () { return !!BGM.special.want; },
        specialState: specialBgmState,
        specialTracks: function () { return SPECIAL_BGM_SRCS.slice(); },
        specialPick: function (i) { specialNeedPick = false; specialAudioApplyTrack(i); },
        catGains: catIn ? (function () { var o = {}; for (var k in catIn) o[k] = Math.round(catIn[k].gain.value * 1000) / 1000; return o; })() : null,
        warpBgmGain: BGM.warp.cfg.gain,
        titleBgmGain: BGM.title.cfg.gain,
        pending: pending.length,
        lastError: lastSoundError,
        summonPlaying: !!score && !score.ended,
        ambienceOn: !!amb,        mediaUnlock: !!(ctx && ctx.state === 'running'),
        bgmInsts: (BGM.title.inst ? 1 : 0) + (BGM.warp.inst ? 1 : 0),
        mainBgmOn: !!BGM.warp.inst,
        mainBgmLevel: BGM.warp.inst ? BGM.warp.inst.level : 0,
        cwBgmOn: !!BGM.cw.inst,
        cwBgmLevel: BGM.cw.inst ? BGM.cw.inst.level : 0,
        hlBgmOn: !!BGM.hl.inst,
        hlBgmLevel: BGM.hl.inst ? BGM.hl.inst.level : 0,
        hlBgmTension: BGM.hl.inst ? (BGM.hl.inst.tension || 0) : 0,
        titleBgmOn: !!BGM.title.inst,
        titleBgmLevel: BGM.title.inst ? BGM.title.inst.level : 0,
        /* 🎵 v210 — 메인/스페셜 mp3 BGM 진단 */
        mainAudioSrc: mainAudio ? String(mainAudio.src || '') : '',
        mainAudioPaused: mainAudio ? !!mainAudio.paused : null,
        mainAudioVolume: mainAudio ? Number(mainAudio.volume || 0) : 0,
        mainAudioTarget: titleAudioVol(),
        mainAudioTime: mainAudio ? Number(mainAudio.currentTime || 0) : 0,
        mainAudioFading: !!(mainAudio && mainAudio.__fading),
        homeAudioSrc: homeAudio ? String(homeAudio.src || '') : '',
        homeAudioPaused: homeAudio ? !!homeAudio.paused : null,
        homeAudioVolume: homeAudio ? Number(homeAudio.volume || 0) : 0,
        homeAudioTarget: homeBgmTargetVol(),
        homeAudioTime: homeAudio ? Number(homeAudio.currentTime || 0) : 0,
        homeAudioDuration: homeAudio ? Number(homeAudio.duration || 0) : 0,
        homeTrack: homeTrack,
        homeTracks: HOME_BGM_SRCS.slice(),
        homeMetaCount: homeMetaCount,
        homePendingSeek: !!(BGM.home && BGM.home.pendingSeek),
        homeRangeOk: homeRangeOk,
        homeIsBlob: homeCurIsBlob,
        specialScale: SPECIAL_BGM_GAIN,
        fiveStarChimes: fiveStarCount,
        scoreEvents: score ? score.events.length : 0,
        /* 🎚️ v187 진단 — 마스터 리미터 · 동시 발음 · 타이머 (검증용) */
        limiter: limiter ? {
          connected: true,
          threshold: limiter.threshold.value,
          knee: limiter.knee.value,
          ratio: limiter.ratio.value,
          attack: limiter.attack.value,
          release: limiter.release.value
        } : null,
        voices: (function () { var o = {}; CHANNELS.forEach(function (k) { o[k] = chVoices[k].length; }); return o; })(),
        events: (function () { var o = {}; CHANNELS.forEach(function (k) { o[k] = chEvents[k].filter(function (e) { return e.srcs.length; }).length; }); return o; })(),
        timers: (function () { var o = {}; CHANNELS.forEach(function (k) { o[k] = chTimers[k].length; }); return o; })(),
        debounceMs: DEBOUNCE_MS,
        maxEvents: MAX_EVENTS,
        maxVoices: MAX_VOICES
      };
    },
    /* 검증용: 마스터(리미터 통과) 출력의 순간 최대 진폭 — 1.0 이상이면 디지털 클리핑 */
    peak: function () {
      if (!ctx || !analyser) return 0;
      try {
        analyser.getFloatTimeDomainData(meterData);
        var p = 0;
        for (var i = 0; i < meterData.length; i++) { var v = meterData[i] < 0 ? -meterData[i] : meterData[i]; if (v > p) p = v; }
        return p;
      } catch (e) { return 0; }
    },
    /* 검증용: 마스터 버스 출력 레벨(RMS) — 실제로 소리가 나는지 확인 */
    meter: function () {
      if (!ctx || !analyser) return 0;
      try {
        analyser.getFloatTimeDomainData(meterData);
        var sum = 0;
        for (var i = 0; i < meterData.length; i++) sum += meterData[i] * meterData[i];
        return Math.sqrt(sum / meterData.length);
      } catch (e) { return 0; }
    }
  };

  /* 🎚️ 공개 API 호출에 카테고리를 붙입니다 — 내부의 수많은 합성 호출을 건드리지 않고도
   *   뽑기 연출 · 전투 · UI 소리가 각자의 볼륨 버스로 정확히 흘러갑니다. */
  (function tagCategories() {
    function wrapGroup(obj, cat, ch) {
      if (!obj) return;
      Object.keys(obj).forEach(function (k) {
        var v = obj[k];
        if (typeof v !== 'function') return;
        obj[k] = function () {
          var prev = curCat, prevCh = curCh, prevKey = curKey;
          curCat = cat; curCh = ch; curKey = ch + '.' + k;
          try { return v.apply(this, arguments); } finally { curCat = prev; curCh = prevCh; curKey = prevKey; }
        };
      });
    }
    wrapGroup(Sound.summon, 'gacha', 'warp');
    wrapGroup(Sound.reveal, 'gacha', 'warp');
    wrapGroup(Sound.pv, 'gacha', 'warp');
    wrapGroup(Sound.battle, 'battle', 'battle');
    wrapGroup(Sound.uno, 'battle', 'battle');
    wrapGroup(Sound.cw, 'ui', 'ui');
    wrapGroup(Sound.hl, 'ui', 'ui');
    var rawUi = Sound.ui;
    Sound.ui = function (kind) {
      var prev = curCat, prevCh = curCh, prevKey = curKey;
      curCat = 'ui'; curCh = 'ui'; curKey = 'ui.' + (kind || 'tap');
      try { return rawUi.apply(this, arguments); } finally { curCat = prev; curCh = prevCh; curKey = prevKey; }
    };
  })();

  window.Sound = Sound;

  function boot() {
    bindToggle();
    bindClicks();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  /* 다른 스크립트가 늦게 토글을 그려도 상태 유지 */
  setTimeout(bindToggle, 1200);
})();
