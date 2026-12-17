/* =============================================================================
 *  js/perf.js  ·  📱 모바일 성능 코어 (v3.97)
 * -----------------------------------------------------------------------------
 *  · 모바일(좁은 화면)에서 캔버스 devicePixelRatio 상한을 1.5 로 제한
 *    → 390×844 화면에서 818×1772(2배) 대신 585×1266(1.5배) 로 그립니다.
 *  · 탭이 가려졌거나(document.hidden) 모달·연출이 떠 있는 동안에는
 *    캔버스 requestAnimationFrame 루프를 완전히 멈춥니다(cancelAnimationFrame).
 *  · 등록된 루프는 화면이 다시 돌아오면 스스로 이어서 그립니다.
 *  · prefers-reduced-motion 사용자 판정도 여기서 한 번만 계산합니다.
 * ========================================================================== */
(function (global) {
  'use strict';

  var mqMobile = global.matchMedia ? global.matchMedia('(max-width: 640px)') : null;
  var mqReduce = global.matchMedia ? global.matchMedia('(prefers-reduced-motion: reduce)') : null;

  /* 캔버스 루프 등록부 — { name, active(), pause(), resume() } */
  var loops = [];
  var lastPaused = null;

  var Perf = {
    /* 좁은 화면(아이폰 세로 · 소형 모바일)인가 */
    get mobile() { return !!(mqMobile && mqMobile.matches); },
    /* 화면 폭과 무관하게 터치 기기 + 좁은 화면이면 모바일 취급 */
    get coarse() {
      return !!(global.matchMedia && global.matchMedia('(pointer: coarse)').matches && (global.innerWidth || 9999) <= 900);
    },
    get reduced() { return !!(mqReduce && mqReduce.matches); },

    /* 📐 캔버스 픽셀 배율 — 모바일에서는 1.5 를 넘기지 않습니다 */
    dpr: function () {
      var raw = (global.devicePixelRatio || 1);
      var cap = Perf.mobile ? 1.5 : 2;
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

    /* 🛑 지금 캔버스 루프를 멈춰야 하는가 */
    paused: function () {
      if (document.hidden) return true;
      try {
        var mr = document.getElementById('modalRoot');
        if (mr && !mr.hidden) return true;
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

  document.addEventListener('visibilitychange', function () { Perf.sync(); });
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
    watch(document.getElementById('modalRoot'));
    Perf.sync();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(window);
