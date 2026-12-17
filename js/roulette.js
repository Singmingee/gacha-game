/* =============================================================================
 *  js/roulette.js  ·  🎡 배틀 시작 선공/후공 결정 룰렛
 * -----------------------------------------------------------------------------
 *  · 모든 배틀(카드 배틀 · 모험 스토리/던전/주간 보스 · 친구 1:1 대전)이
 *    시작되기 직전, 무대 위에 원형 포인터 룰렛을 띄워 1.5~2.15초 동안 빙글 돌린 뒤
 *    `내 파티 선공` / `적 진영 선공` 중 하나로 감속 정지합니다.
 *  · 결과는 미리 50:50 으로 정해지고, 그 칸 안쪽(칸 중앙 ±26°)으로 감속 정지합니다.
 *  · 친구 대전에서는 수락한 쪽이 결과를 Firebase 에 먼저 적어 두고, 양쪽 화면이
 *    같은 결과로 같은 연출을 재생합니다(GachaRoulette.play({ force }) ).
 *  · 성능 원칙: transform / opacity / clip-path 만 사용 (blur·필터·그림자 애니메이션 금지)
 *  · 사운드: js/sound.js — Sound.battle.rouletteStart() · rouletteTick() · rouletteResult(win)
 *
 *  사용
 *    GachaRoulette.play({ host: element })            -> Promise<'ally'|'foe'>
 *    GachaRoulette.play({ host: el, force: 'foe' })   -> 결과 고정(동기화·검증용)
 *    GachaRoulette.forceNext = 'ally'                 -> 다음 한 번만 결과 고정(검증용)
 *    GachaRoulette.busy()                             -> 연출 중 여부
 * ========================================================================== */
(function (global) {
  'use strict';

  var SEG = 24;                      // 눈금 24칸 (15°)
  var STEP = 360 / SEG;
  var TICK_MIN_MS = 42;              // 틱 사운드 최소 간격 (빠른 구간에서 폭주 방지)
  var current = null;                // 지금 떠 있는 룰렛

  function ico(name) {
    try { return global.ico ? global.ico(name) : ''; } catch (e) { return ''; }
  }
  function S() { return global.Sound && global.Sound.battle ? global.Sound.battle : null; }
  function sfx(fn, arg) {
    var b = S();
    if (!b || typeof b[fn] !== 'function') return;
    try { b[fn](arg); } catch (e) {}
  }
  function rnd(a, b) { return a + Math.random() * (b - a); }

  /* ── 룰렛 DOM ─────────────────────────────────────────────────────────── */
  function build(opts) {
    var el = document.createElement('div');
    el.className = 'rrl';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', '선공 결정 룰렛');
    el.innerHTML =
      '<div class="rrl-box">' +
        '<p class="rrl-kick">' + ico('sword') + ' BATTLE START</p>' +
        '<p class="rrl-title">선공 결정</p>' +
        '<div class="rrl-wheel">' +
          '<span class="rrl-pointer" aria-hidden="true"></span>' +
          '<div class="rrl-disc">' +
            '<span class="rrl-ticks" aria-hidden="true"></span>' +
            '<span class="rrl-core" aria-hidden="true"><span class="rrl-hl"></span></span>' +
            '<span class="rrl-lab ally"><b>' + ico('users') + ' 내 파티</b></span>' +
            '<span class="rrl-lab foe"><b>' + ico('ogre') + ' 적 진영</b></span>' +
          '</div>' +
          '<span class="rrl-hub" aria-hidden="true"><i>VS</i></span>' +
        '</div>' +
        '<p class="rrl-result" aria-live="polite">누가 먼저 움직일까요?</p>' +
      '</div>';
    return el;
  }

  function remove(el) {
    if (el && el.parentNode) el.parentNode.removeChild(el);
    if (current && current.el === el) current = null;
  }

  /* ── 메인 ─────────────────────────────────────────────────────────────── */
  function play(opt) {
    opt = opt || {};
    var host = opt.host || document.body;
    var winner = (opt.force === 'ally' || opt.force === 'foe')
      ? opt.force
      : (Roulette.forceNext === 'ally' || Roulette.forceNext === 'foe'
        ? Roulette.forceNext
        : (Math.random() < 0.5 ? 'ally' : 'foe'));
    Roulette.forceNext = null;

    /* 이미 떠 있는 룰렛은 정리 (중복 시작 방지) */
    if (current) { remove(current.el); }

    return new Promise(function (resolve) {
      var el = build(opt);
      var disc = el.querySelector('.rrl-disc');
      var resultEl = el.querySelector('.rrl-result');
      var hl = el.querySelector('.rrl-hl');
      var rafId = 0;
      var finished = false;
      var state = { el: el, done: false };
      current = state;

      function finish() {
        if (finished) return;
        finished = true;
        state.done = true;
        resolve(winner);
      }

      host.appendChild(el);
      /* 등장 */
      requestAnimationFrame(function () { el.classList.add('is-on'); });
      sfx('rouletteStart');

      /* 결과가 정해졌으니 그 칸(중앙 ±26°)으로 감속 정지 */
      var dur = rnd(1500, 2150);
      var turns = 4 + Math.floor(Math.random() * 2);          // 4~5바퀴
      var mid = winner === 'ally' ? 90 : 270;                  // 칸 중앙 (위=0°, 시계방향)
      var targetLocal = mid + rnd(-26, 26);                    // 포인터가 가리킬 각도
      var endRot = turns * 360 + ((360 - targetLocal) % 360);
      var t0 = 0, lastSeg = -1, lastTickAt = -999;

      function frame(now) {
        if (!t0) t0 = now;
        var p = Math.min(1, (now - t0) / dur);
        var eased = 1 - Math.pow(1 - p, 4);                    // easeOutQuart — 빠르게 돌다 감속
        var deg = endRot * eased;
        disc.style.transform = 'rotate(' + deg.toFixed(2) + 'deg)';
        var seg = Math.floor((((deg % 360) + 360) % 360) / STEP);
        if (seg !== lastSeg) {
          lastSeg = seg;
          if (now - lastTickAt >= TICK_MIN_MS) { lastTickAt = now; sfx('rouletteTick'); }
        }
        if (p < 1) { rafId = requestAnimationFrame(frame); return; }
        onStop();
      }

      function onStop() {
        el.classList.add('is-result', winner);
        hl.className = 'rrl-hl ' + winner;
        resultEl.className = 'rrl-result ' + winner;
        resultEl.innerHTML = winner === 'ally'
          ? ico('users') + ' <b>내 파티 선공!</b>'
          : ico('ogre') + ' <b>적 진영 선공!</b>';
        sfx('rouletteResult', winner === 'ally');
        /* 결과를 잠깐 보여 준 뒤 닫기 */
        setTimeout(function () {
          el.classList.remove('is-on');
          el.classList.add('is-out');
          setTimeout(function () { remove(el); finish(); }, 200);
        }, 720);
      }

      rafId = requestAnimationFrame(frame);
    });
  }

  var Roulette = {
    play: play,
    busy: function () { return !!(current && !current.done); },
    forceNext: null,
    /* 검증용 — 떠 있는 룰렛 강제 정리 */
    clear: function () { if (current) remove(current.el); }
  };

  global.GachaRoulette = Roulette;
})(window);
