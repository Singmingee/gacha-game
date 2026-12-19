/* =============================================================================
 *  js/battlefx.js  ·  ⚡ 전투 연출 — 필살기 풀스크린 컷인 · 보스 각성
 * -----------------------------------------------------------------------------
 *  · 카드 배틀(js/btteam.js) · 친구 대전(js/pvp.js) 이 함께 씁니다.
 *  · cutin(): 필살기 발동 순간 화면 전체를 덮는 3.7초 시네마틱.
 *      0.0~1.2s  암전 + 카드 줌인 + 필살기 이름 컷인
 *      1.2~2.6s  등급·포지션 색의 빛·광선 에너지 응축
 *      2.6~3.7s  임팩트 섬광 → 본 무대 타격으로 자연스럽게 연결
 *    · 아군은 블루/시안·골드 + 「내 파티 · ALLY ULTIMATE」 배지
 *    · 적은 크림슨/다크퍼플 + 「적 필살기 · ENEMY ULTIMATE」,
 *      보스는 「보스 필살기 · BOSS ULTIMATE」 배지로 100% 구분됩니다.
 *    · 오른쪽 위 SKIP 버튼으로 바로 임팩트로 넘어갈 수 있습니다.
 *  · 성능: transform / opacity / clip-path 만 사용 (blur·backdrop-filter 없음)
 *
 *  사용
 *    GachaBattleFx.cutin({ side:'ally'|'foe', boss:bool, card, enhance, name, title, sub,
 *                          badge, stage, onImpact })
 *    GachaBattleFx.awaken(stageEl, '각성')
 * ========================================================================== */
(function (global) {
  'use strict';

  var ALLY = {
    dealer:  { cut: '#ffb24d', a: 'rgba(255, 178, 77, .42)', b: '#ffe3b0', bg: '#0a1024' },
    sub:     { cut: '#8fb6ff', a: 'rgba(143, 182, 255, .42)', b: '#dbe7ff', bg: '#0a1024' },
    support: { cut: '#66e0ff', a: 'rgba(102, 224, 255, .42)', b: '#d6f7ff', bg: '#081622' },
    healer:  { cut: '#7dffbe', a: 'rgba(125, 255, 190, .42)', b: '#dcffee', bg: '#08181a' }
  };
  var FOE = { cut: '#ff4b63', a: 'rgba(255, 75, 99, .42)', b: '#ffc9d2', bg: '#150510' };
  var BOSS = { cut: '#ff3b6b', a: 'rgba(170, 60, 255, .46)', b: '#ffd0dd', bg: '#12030f' };

  var liveCutin = null;

  function ico(n) { try { return global.ico ? global.ico(n) : ''; } catch (e) { return ''; } }
  function S() { return global.Sound && global.Sound.battle ? global.Sound.battle : null; }
  function sfx(fn, arg) {
    var b = S();
    if (!b || typeof b[fn] !== 'function') return;
    try { b[fn](arg); } catch (e) {}
  }

  function colors(opt) {
    if (opt.side === 'foe') return opt.boss ? BOSS : FOE;
    return ALLY[opt.pos] || ALLY.dealer;
  }

  function cutin(opt, onImpact) {
    opt = opt || {};
    var impact = typeof onImpact === 'function' ? onImpact : (opt.onImpact || function () {});
    var done = false;
    var hitAt = opt.impactAt || 2600;
    var total = opt.duration || 3800;

    /* 이미 떠 있는 컷인은 정리 */
    if (liveCutin) { liveCutin.remove(); liveCutin = null; }

    var c = colors(opt);
    var el = document.createElement('div');
    el.className = 'cutin';
    el.setAttribute('data-side', opt.side === 'foe' ? 'foe' : 'ally');
    el.setAttribute('data-boss', opt.boss ? '1' : '0');
    el.style.setProperty('--cut', c.cut);
    el.style.setProperty('--cut-a', c.a);
    el.style.setProperty('--cut-b', c.b);
    el.style.setProperty('--cut-bg', c.bg);

    var badge = opt.badge || (opt.side === 'foe'
      ? (opt.boss ? '보스 필살기 · BOSS ULTIMATE' : '적 필살기 · ENEMY ULTIMATE')
      : '내 파티 · ALLY ULTIMATE');
    var kicker = opt.side === 'foe'
      ? (opt.boss ? ico('crown') + ' BOSS ULTIMATE' : ico('ogre') + ' ENEMY ULTIMATE')
      : ico('sparkle') + ' ALLY ULTIMATE';

    el.innerHTML =
      '<div class="cutin-veil"></div>' +
      '<div class="cutin-band"></div>' +
      '<div class="cutin-rays"></div>' +
      '<p class="cutin-kicker">' + kicker + '</p>' +
      '<span class="cutin-badge">' + (opt.side === 'foe' ? ico('skull') + ' ' : ico('users') + ' ') + esc(badge) + '</span>' +
      '<div class="cutin-card"><span class="cutin-art"></span></div>' +
      '<div class="cutin-name"><b>' + esc(opt.title || '필살기') + '</b><i>' + esc(opt.sub || '') + '</i></div>' +
      '<div class="cutin-ring"></div>' +
      '<div class="cutin-flash"></div>' +
      '<button class="cutin-skip" type="button">SKIP</button>';

    document.body.appendChild(el);
    liveCutin = el;

    /* 카드 아트 */
    var artHost = el.querySelector('.cutin-art');
    if (artHost && opt.card) {
      try {
        if (global.GachaBattleBridge && opt.card) artHost.appendChild(global.GachaBattleBridge.buildCard(opt.card, { enhance: opt.enhance || 0 }));
      } catch (e) {}
      if (!artHost.firstChild && opt.card.img) {
        artHost.innerHTML = '<img src="' + esc(opt.card.img) + '" alt="" decoding="async" />';
      }
    }

    var timers = [];
    function at(ms, fn) { timers.push(setTimeout(fn, ms)); }
    function clearAll() { timers.forEach(clearTimeout); timers = []; }

    function fireImpact() {
      if (done) return;
      done = true;
      el.classList.add('is-impact');
      sfx('special');
      if (opt.stage) {
        opt.stage.classList.remove('is-quake-hard');
        void opt.stage.offsetWidth;
        opt.stage.classList.add('is-quake-hard');
      }
      impact();
    }
    function close() {
      clearAll();
      el.classList.add('is-out');
      setTimeout(function () {
        if (el.parentNode) el.parentNode.removeChild(el);
        if (liveCutin === el) liveCutin = null;
      }, 280);
    }

    var skip = el.querySelector('.cutin-skip');
    if (skip) {
      skip.addEventListener('click', function (ev) {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        clearAll();
        fireImpact();
        setTimeout(close, 420);
      });
    }

    sfx('ultimateCharge', opt.side === 'foe');
    at(1200, function () { el.classList.add('is-gather'); });
    at(hitAt, fireImpact);
    at(total - 200, function () { el.classList.add('is-out'); });
    at(total, function () {
      if (el.parentNode) el.parentNode.removeChild(el);
      if (liveCutin === el) liveCutin = null;
    });
  }

  /* 🔥 보스 각성 — 무대 위 오라 폭발 + 문구 */
  function awaken(hostEl, word, sub) {
    if (!hostEl) return;
    var old = hostEl.querySelector('.pkb-awaken');
    if (old && old.parentNode) old.parentNode.removeChild(old);
    var el = document.createElement('div');
    el.className = 'pkb-awaken';
    el.innerHTML =
      '<span class="pkb-awaken-aura"></span>' +
      '<span class="pkb-awaken-word">' + esc(word || '각성') + '<small>' + esc(sub || 'AWAKENING') + '</small></span>';
    hostEl.appendChild(el);
    sfx('counter');
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 1300);
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  global.GachaBattleFx = {
    cutin: cutin,
    awaken: awaken,
    busy: function () { return !!liveCutin; },
    dismiss: function () {
      if (liveCutin && liveCutin.parentNode) liveCutin.parentNode.removeChild(liveCutin);
      liveCutin = null;
    }
  };
})(window);
