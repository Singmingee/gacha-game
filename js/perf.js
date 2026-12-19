/* =============================================================================
 *  js/perf.js  ·  📱 성능 코어 (v3.97 → v200)
 * -----------------------------------------------------------------------------
 *  · 캔버스 devicePixelRatio 상한을 1.5 로 제한 (구형 iPad 2x → 1.5x, 픽셀 44% 절감)
 *    · ⚡ 저사양(렉 방지) 모드(body.lite-mode)에서는 1.0 으로 낮춥니다.
 *  · 탭이 가려졌거나(document.hidden) 모달·전체화면 연출이 떠 있는 동안에는
 *    캔버스 requestAnimationFrame 루프를 완전히 멈춥니다(cancelAnimationFrame).
 *  · 등록된 루프는 화면이 다시 돌아오면 스스로 이어서 그립니다.
 *  · prefers-reduced-motion · 저사양 모드(localStorage 저장) 판정을 제공합니다.
 * ========================================================================== */
(function (global) {
  'use strict';

  var mqMobile = global.matchMedia ? global.matchMedia('(max-width: 640px)') : null;
  var mqReduce = global.matchMedia ? global.matchMedia('(prefers-reduced-motion: reduce)') : null;
  var LS_LITE = 'nebulaGacha.liteMode';
  var liteOn = false;

  /* 캔버스 루프 등록부 — { name, active(), pause(), resume() } */
  var loops = [];
  var lastPaused = null;

  function readLite() {
    try { return global.localStorage && global.localStorage.getItem(LS_LITE) === '1'; } catch (e) { return false; }
  }
  function applyLiteClass() {
    try {
      if (!document.body) return;
      document.body.classList.toggle('lite-mode', liteOn);
      if (document.documentElement) document.documentElement.classList.toggle('lite-mode', liteOn);
    } catch (e) {}
  }

  var Perf = {
    /* 좁은 화면(아이폰 세로 · 소형 모바일)인가 */
    get mobile() { return !!(mqMobile && mqMobile.matches); },
    /* 화면 폭과 무관하게 터치 기기 + 좁은 화면이면 모바일 취급 */
    get coarse() {
      return !!(global.matchMedia && global.matchMedia('(pointer: coarse)').matches && (global.innerWidth || 9999) <= 900);
    },
    get reduced() { return !!(mqReduce && mqReduce.matches); },
    /* ⚡ 저사양(렉 방지) 모드 — 설정에서 켜고 localStorage 에 저장 */
    lite: function () { return liteOn; },
    setLite: function (on, opts) {
      liteOn = !!on;
      applyLiteClass();
      if (!(opts && opts.silent)) {
        try { if (global.localStorage) global.localStorage.setItem(LS_LITE, liteOn ? '1' : '0'); } catch (e) {}
      }
      Perf.sync();
      try { global.dispatchEvent(new CustomEvent('nebula:lite', { detail: { lite: liteOn } })); } catch (e) {}
      return liteOn;
    },
    toggleLite: function () { return Perf.setLite(!liteOn); },

    /* 📐 캔버스 픽셀 배율 — 모든 기기 1.5 상한 · 저사양 모드는 1.0 */
    dpr: function () {
      var raw = (global.devicePixelRatio || 1);
      var cap = liteOn ? 1.0 : 1.5;
      return Math.min(raw, cap);
    },
    /* 캔버스 크기를 한 번에 맞춥니다 (CSS 픽셀 기준 크기 유지) */
    fit: function (canvas, w, h) {
      if (!canvas) return 1;
      var ratio = Perf.dpr();
      var cw = Math.max(1, Math.round((w || canvas.clientWidth || 1) * ratio));
      var ch = Math.max(1, Math.round((h || canvas.clientHeight || 1) * ratio));
      if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
      return ratio;
    },

    /* 🛑 지금 캔버스 루프를 멈춰야 하는가 — 모달 · 전체화면 연출 · 숨김 탭 */
    paused: function () {
      if (document.hidden) return true;
      try {
        var mr = document.getElementById('modalRoot');
        if (mr && !mr.hidden) return true;
        var ids = ['ssspCinema', 'fiveCinema', 'pickupPvRoot', 'pvRoot', 'cwRoot', 'hlRoot'];
        for (var i = 0; i < ids.length; i++) {
          var e = document.getElementById(ids[i]);
          if (e && !e.hidden && e.style.display !== 'none') return true;
        }
        if (document.body && document.body.classList && document.body.classList.contains('modal-open')) return true;
      } catch (e) {}
      return false;
    },

    register: function (loop) {
      if (!loop || typeof loop.pause !== 'function') return;
      loops.push(loop);
      return loop;
    },

    /* 등록된 모든 루프를 현재 상태에 맞춰 정지/재개 */
    sync: function () {
      var pause = Perf.paused();
      /* ⚡ v208 — CSS 무한 애니메이션 일시정지용 클래스 (perf.css) */
      try { document.documentElement.classList.toggle('perf-paused', pause); } catch (e) {}
      if (pause === lastPaused) return;
      lastPaused = pause;
      for (var i = 0; i < loops.length; i++) {
        var l = loops[i];
        try {
          if (pause) { if (l.active && l.active()) l.pause(); }
          else if (l.active && l.active() && l.pausedState && l.pausedState()) l.resume();
        } catch (e) {}
      }
    }
  };

  global.NebulaPerf = Perf;

  document.addEventListener('visibilitychange', function () {
    /* ⚡ v208 — 탭이 가려진 동안 CSS 무한 애니메이션을 멈춥니다 (perf.css html.tab-hidden) */
    try { document.documentElement.classList.toggle('tab-hidden', document.hidden); } catch (e) {}
    Perf.sync();
  });
  global.addEventListener('pagehide', function () { Perf.sync(); });
  global.addEventListener('focus', function () { Perf.sync(); });
  if (mqMobile && mqMobile.addEventListener) mqMobile.addEventListener('change', function () { Perf.sync(); });

  /* 모달이 열리고 닫힐 때 바로 반영 (hidden 속성 변화 감시) */
  function watch(el) {
    if (!el || !global.MutationObserver) return;
    new MutationObserver(function () { Perf.sync(); })
      .observe(el, { attributes: true, attributeFilter: ['hidden'] });
  }
  function boot() {
    liteOn = readLite();
    applyLiteClass();
    try { document.documentElement.classList.toggle('tab-hidden', !!document.hidden); } catch (e) {}
    watch(document.getElementById('modalRoot'));
    Perf.sync();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(window);
