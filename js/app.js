/* =============================================================================
 *  js/app.js  ·  화면 렌더링 / 연출 / 모달 / 저장
 *  엔진 로직은 js/gacha.js, 데이터는 data/pool.js 에 있습니다.
 * ========================================================================== */
(function () {
  'use strict';

  var E = window.GachaEngine;
  var CFG = E.CONFIG;
  var META = window.GRADE_META;
  var ORDER = E.ORDER;
  var BANNER = window.BANNER;

  var STORE_KEY = 'nebulaGacha.state.v1';
  var IMG_KEY = 'nebulaGacha.images.v1';

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  function gradeClass(g) { return 'g-' + (g === 'SSS+' ? 'SSSplus' : g); }
  function rank(g) { return ORDER.indexOf(g); }
  function fmt(n) { return Number(n || 0).toLocaleString('ko-KR'); }
  function nowTime(t) {
    var d = new Date(t);
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  }
  function nowDate(t) {
    var d = new Date(t);
    return d.getMonth() + 1 + '/' + d.getDate() + ' ' + d.toTimeString().slice(0, 5);
  }

  /* ── 저장소 ──────────────────────────────────────────────────────────── */
  var storageOK = true;
  try { localStorage.setItem('__t', '1'); localStorage.removeItem('__t'); }
  catch (e) { storageOK = false; }

  function loadState() {
    if (!storageOK) return E.createState();
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (raw) return E.normalize(JSON.parse(raw));
    } catch (e) { console.warn('저장된 기록을 읽지 못했습니다.', e); }
    return E.createState();
  }
  var state = loadState();

  function saveState() {
    if (!storageOK) return;
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); }
    catch (e) { toast('저장 공간이 부족해 기록을 저장하지 못했습니다.', 'warn'); }
  }

  function loadImages() {
    if (!storageOK) return {};
    try { return JSON.parse(localStorage.getItem(IMG_KEY) || '{}') || {}; }
    catch (e) { return {}; }
  }
  var images = loadImages();

  function saveImages() {
    if (!storageOK) { toast('이 브라우저에서는 이미지를 저장할 수 없습니다.', 'warn'); return false; }
    try { localStorage.setItem(IMG_KEY, JSON.stringify(images)); return true; }
    catch (e) { toast('이미지 저장 공간이 가득 찼습니다. 일부를 초기화해 주세요.', 'warn'); return false; }
  }

  /* ── 카드 아트 (사진 or SVG 플레이스홀더) ───────────────────────────── */
  function placeholderSVG(card, meta) {
    var uid = 'p' + card.id.replace(/[^a-zA-Z0-9]/g, '');
    var g = meta.color, g2 = meta.color2;
    var rays = '';
    for (var i = 0; i < 18; i++) {
      var ang = (i * 360 / 18) * Math.PI / 180;
      rays += '<line x1="150" y1="168" x2="' + (150 + Math.cos(ang) * 215).toFixed(1) +
        '" y2="' + (168 + Math.sin(ang) * 255).toFixed(1) + '"/>';
    }
    var dots = '';
    for (var d = 0; d < 20; d++) {
      var dx = 14 + ((d * 61) % 272), dy = 14 + ((d * 97) % 300);
      dots += '<circle cx="' + dx + '" cy="' + dy + '" r="' + (d % 3 === 0 ? 1.5 : .8) +
        '" fill="#fff" opacity="' + (0.07 + (d % 4) * .05).toFixed(2) + '"/>';
    }
    function spark(x, y, sz, o) {
      return '<path d="M' + x + ' ' + (y - sz) +
        ' L' + (x + sz * .26) + ' ' + (y - sz * .26) +
        ' L' + (x + sz) + ' ' + y +
        ' L' + (x + sz * .26) + ' ' + (y + sz * .26) +
        ' L' + x + ' ' + (y + sz) +
        ' L' + (x - sz * .26) + ' ' + (y + sz * .26) +
        ' L' + (x - sz) + ' ' + y +
        ' L' + (x - sz * .26) + ' ' + (y - sz * .26) + ' Z" fill="#fff" opacity="' + o + '"/>';
    }

    return '' +
      '<svg viewBox="0 0 300 400" preserveAspectRatio="xMidYMid slice" class="ph-svg" role="img" aria-label="' + card.name + ' 이미지 대기 중 플레이스홀더">' +
      '<defs>' +
        '<linearGradient id="bg' + uid + '" x1="0.1" y1="0" x2="0.7" y2="1">' +
          '<stop offset="0" stop-color="' + g2 + '" stop-opacity=".7"/>' +
          '<stop offset="42%" stop-color="#1a2144"/>' +
          '<stop offset="100%" stop-color="#05060d"/>' +
        '</linearGradient>' +
        '<radialGradient id="halo' + uid + '" cx="50%" cy="36%" r="52%">' +
          '<stop offset="0" stop-color="' + g + '" stop-opacity=".95"/>' +
          '<stop offset="38%" stop-color="' + g + '" stop-opacity=".45"/>' +
          '<stop offset="72%" stop-color="' + g + '" stop-opacity=".12"/>' +
          '<stop offset="100%" stop-color="' + g + '" stop-opacity="0"/>' +
        '</radialGradient>' +
        '<linearGradient id="body' + uid + '" x1="0.15" y1="0" x2="0.5" y2="1">' +
          '<stop offset="0" stop-color="#9aa4e0"/>' +
          '<stop offset="34%" stop-color="#4b559a"/>' +
          '<stop offset="100%" stop-color="#1a2044"/>' +
        '</linearGradient>' +
        '<linearGradient id="hair' + uid + '" x1="0.2" y1="0" x2="0.8" y2="1">' +
          '<stop offset="0" stop-color="#3b4478"/>' +
          '<stop offset="55%" stop-color="#1b2141"/>' +
          '<stop offset="100%" stop-color="#0b0f22"/>' +
        '</linearGradient>' +
        '<linearGradient id="rim' + uid + '" x1="0" y1="0" x2="1" y2="1">' +
          '<stop offset="0" stop-color="' + g + '" stop-opacity="0"/>' +
          '<stop offset="50%" stop-color="' + g + '" stop-opacity="1"/>' +
          '<stop offset="100%" stop-color="#ffffff" stop-opacity=".85"/>' +
        '</linearGradient>' +
        '<radialGradient id="face' + uid + '" cx="50%" cy="45%" r="52%">' +
          '<stop offset="0" stop-color="#ffffff" stop-opacity=".45"/>' +
          '<stop offset="100%" stop-color="' + g + '" stop-opacity="0"/>' +
        '</radialGradient>' +
        '<linearGradient id="beam' + uid + '" x1="0" y1="0" x2="0" y2="1">' +
          '<stop offset="0" stop-color="' + g + '" stop-opacity="0"/>' +
          '<stop offset="45%" stop-color="#ffffff" stop-opacity=".16"/>' +
          '<stop offset="100%" stop-color="' + g + '" stop-opacity="0"/>' +
        '</linearGradient>' +
      '</defs>' +

      '<rect width="300" height="400" fill="url(#bg' + uid + ')"/>' +
      '<rect x="96" y="40" width="108" height="290" fill="url(#beam' + uid + ')"/>' +
      '<circle cx="150" cy="150" r="140" fill="url(#halo' + uid + ')"/>' +
      '<g stroke="' + g + '" stroke-width="1" opacity=".16">' + rays + '</g>' +
      '<circle cx="150" cy="150" r="98" fill="none" stroke="' + g + '" stroke-opacity=".38" stroke-dasharray="2 9"/>' +
      '<circle cx="150" cy="150" r="86" fill="none" stroke="' + g + '" stroke-opacity=".14"/>' +
      '<g opacity=".7">' + dots + '</g>' +

      /* ── 실루엣 ── */
      '<g>' +
        /* 뒤로 흐르는 장발 */
        '<path d="M150 94 C121 94 106 116 106 149 C106 185 102 217 94 243 C90 259 100 270 114 264 C120 232 124 199 124 172 L124 148 C124 120 135 103 150 103 C165 103 176 120 176 148 L176 172 C176 199 180 232 186 264 C200 270 210 259 206 243 C198 217 194 185 194 149 C194 116 179 94 150 94 Z" fill="url(#hair' + uid + ')"/>' +
        /* 코트 */
        '<path d="M150 186 C127 188 112 202 106 227 L96 344 L204 344 L194 227 C188 202 173 188 150 186 Z" fill="url(#body' + uid + ')"/>' +
        /* 어깨 갑주 */
        '<path d="M110 203 C97 212 91 226 90 243 L112 250 L121 221 Z" fill="' + g + '" opacity=".55"/>' +
        '<path d="M190 203 C203 212 209 226 210 243 L188 250 L179 221 Z" fill="' + g + '" opacity=".55"/>' +
        '<path d="M110 203 C97 212 91 226 90 243" fill="none" stroke="#fff" stroke-opacity=".45" stroke-width="1.2"/>' +
        '<path d="M190 203 C203 212 209 226 210 243" fill="none" stroke="#fff" stroke-opacity=".25" stroke-width="1.2"/>' +
        /* 코트 깃 */
        '<path d="M150 186 L131 208 L150 232 L169 208 Z" fill="#0d1126" opacity=".85"/>' +
        '<path d="M150 186 L131 208 L150 232 L169 208 Z" fill="none" stroke="' + g + '" stroke-opacity=".5" stroke-width="1.2"/>' +
        /* 목 */
        '<path d="M139 168 h22 v22 l-11 8 -11 -8 Z" fill="#0a0e1e"/>' +
        /* 머리 */
        '<ellipse cx="150" cy="141" rx="31" ry="37" fill="url(#hair' + uid + ')"/>' +
        '<ellipse cx="140" cy="148" rx="13" ry="18" fill="url(#face' + uid + ')" opacity=".32"/>' +
        /* 앞머리 */
        '<path d="M119 138 C119 107 132 93 150 93 C168 93 181 107 181 138 C174 119 165 111 155 107 C147 118 134 122 126 116 C122 122 120 130 119 138 Z" fill="#10152c"/>' +
        /* 머리 하이라이트 */
        '<path d="M126 120 C131 104 140 96 152 95" fill="none" stroke="' + g + '" stroke-opacity=".85" stroke-width="2" stroke-linecap="round"/>' +
        /* 림 라이트 */
        '<path d="M120 124 C115 152 120 172 133 187" fill="none" stroke="url(#rim' + uid + ')" stroke-width="2.8" stroke-linecap="round"/>' +
        '<path d="M106 226 C100 260 97 300 96 334" fill="none" stroke="url(#rim' + uid + ')" stroke-width="2.4" stroke-linecap="round"/>' +
        '<path d="M182 128 C186 150 183 166 175 179" fill="none" stroke="' + g + '" stroke-opacity=".32" stroke-width="1.6" stroke-linecap="round"/>' +
      '</g>' +

      /* 부유 파편 */
      '<g fill="' + g + '" opacity=".6">' +
        '<rect x="52" y="110" width="9" height="9" rx="2" transform="rotate(24 56 114)"/>' +
        '<rect x="236" y="188" width="12" height="12" rx="3" transform="rotate(-18 242 194)"/>' +
        '<rect x="202" y="292" width="7" height="7" rx="2" transform="rotate(40 205 295)"/>' +
      '</g>' +

      spark(58, 98, 9, .85) + spark(244, 124, 7, .7) + spark(74, 254, 6, .5) + spark(232, 288, 5, .45) +

      /* 이미지 대기 라벨 */
      '<g>' +
        '<rect x="99" y="288" width="102" height="19" rx="9.5" fill="#05060d" fill-opacity=".62" stroke="' + g + '" stroke-opacity=".45"/>' +
        '<text x="150" y="301" text-anchor="middle" font-family="Noto Sans KR, sans-serif" font-size="9" fill="#e8ecff" fill-opacity=".82" letter-spacing=".4">이미지 대기 중 · ' + card.grade + '</text>' +
      '</g>' +
      '</svg>';
  }

  function artSources(card) {
    if (images[card.id]) return [images[card.id]];
    if (card.img) return [card.img];
    if (CFG.autoDetectArt) {
      return CFG.cardArtExts.map(function (ext) { return CFG.cardArtDir + card.id + '.' + ext; });
    }
    return [];
  }

  function mountArt(container, card) {
    var meta = META[card.grade];
    var srcs = artSources(card);
    if (!srcs.length) {
      container.innerHTML = placeholderSVG(card, meta);
      return;
    }
    var i = 0;
    var img = new Image();
    img.alt = card.name + ' 일러스트';
    img.decoding = 'async';
    img.addEventListener('error', function () {
      i += 1;
      if (i < srcs.length) { img.src = srcs[i]; return; }
      img.remove();
      container.innerHTML = placeholderSVG(card, meta);
    });
    img.addEventListener('load', function () { container.classList.add('has-img'); });
    img.src = srcs[0];
    container.appendChild(img);
  }

  /** 카드 DOM 생성 */
  function buildCard(card, opts) {
    opts = opts || {};
    var meta = META[card.grade];
    var el = document.createElement('article');
    el.className = 'card ' + gradeClass(card.grade)
      + (meta.holo ? ' holo' : '')
      + (opts.locked ? ' locked' : '')
      + (opts.showNew ? ' has-new' : '');
    el.dataset.id = card.id;
    el.dataset.grade = card.grade;

    var art = document.createElement('div');
    art.className = 'card-art';
    if (opts.locked) art.innerHTML = placeholderSVG(card, meta);
    else mountArt(art, card);
    el.appendChild(art);

    var veil = document.createElement('div');
    veil.className = 'card-veil';
    el.appendChild(veil);

    var holo = document.createElement('div');
    holo.className = 'card-holo';
    el.appendChild(holo);

    if (opts.showNew) {
      var nb = document.createElement('span');
      nb.className = 'card-new';
      nb.textContent = 'NEW';
      el.appendChild(nb);
    }

    var gb = document.createElement('span');
    gb.className = 'card-grade';
    gb.textContent = card.grade;
    el.appendChild(gb);

    if (card.featured) {
      var pk = document.createElement('span');
      pk.className = 'card-pickup';
      pk.textContent = '픽업';
      el.appendChild(pk);
    }

    if (opts.count > 1) {
      var cc = document.createElement('span');
      cc.className = 'card-count';
      cc.textContent = '×' + opts.count;
      el.appendChild(cc);
    }

    var info = document.createElement('div');
    info.className = 'card-info';
    var bar = document.createElement('span');
    bar.className = 'card-bar';
    info.appendChild(bar);
    var nm = document.createElement('b');
    nm.textContent = opts.locked ? '???' : card.name;
    var ti = document.createElement('i');
    ti.textContent = opts.locked ? '미보유 · 등급 ' + card.grade : card.title;
    info.appendChild(nm);
    info.appendChild(ti);
    el.appendChild(info);

    return el;
  }

  /* ── 토스트 ──────────────────────────────────────────────────────────── */
  function toast(msg, kind) {
    var box = $('#toasts');
    var el = document.createElement('div');
    el.className = 'toast' + (kind ? ' ' + kind : '');
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(function () {
      el.style.opacity = '0';
      el.style.transform = 'translateY(8px)';
      setTimeout(function () { el.remove(); }, 260);
    }, 2400);
  }

  /* ── 배너 / 상태 렌더 ────────────────────────────────────────────────── */
  function renderBanner() {
    $('#bannerTitle').textContent = BANNER.title;
    $('#bannerSub').textContent = BANNER.subtitle;
    $('#bannerNote').textContent = BANNER.note;
    var hero = $('#heroArt');
    hero.innerHTML = '';
    var featured = E.BY_ID[BANNER.featuredId] || E.BY_GRADE['SSS+'][0];
    hero.appendChild(buildCard(featured, {}));
  }

  function renderStatus() {
    var pity = state.pity;
    var hard = CFG.hardPity;
    $('#pityNow').textContent = pity;
    var fill = $('#pityFill');
    fill.style.width = Math.min(100, (pity / hard) * 100) + '%';
    $('#pityBar').setAttribute('aria-valuenow', pity);
    $('#pityBar').classList.toggle('rising', pity >= CFG.softPityStart);

    var rate = E.sssPlusRate(pity);
    $('#pityRate').textContent = 'SSS+ ' + rate.toFixed(2) + '%';
    if (state.guaranteed) {
      $('#pityHint').textContent = '확천 상태 · 다음 SSS+ 100% 픽업';
    } else if (pity >= CFG.softPityStart) {
      $('#pityHint').textContent = '확률 상승 구간 · ' + (hard - pity) + '뽑 남음';
    } else {
      $('#pityHint').textContent = '다음 SSS+ 까지 ' + (hard - pity) + '뽑';
    }

    $('#badgeFifty').classList.toggle('is-on', !state.guaranteed);
    $('#badgeGuarantee').classList.toggle('is-on', !!state.guaranteed);
    $('.badge-row').classList.toggle('is-guaranteed', !!state.guaranteed);

    $('#curTickets').textContent = fmt(state.tickets);
    $('#curGems').textContent = fmt(state.gems);

    $('#btnPull1').disabled = state.tickets < CFG.costSingle;
    $('#btnPull10').disabled = state.tickets < CFG.costTen;

    renderRecent();
    renderMiniStats();
    renderLogPreview();
  }

  function renderRecent() {
    var box = $('#recentStrip');
    var list = state.history.slice(-12).reverse();
    box.innerHTML = '';
    if (!list.length) {
      box.innerHTML = '<p class="empty">아직 뽑기 기록이 없습니다. 1회 뽑기로 시작해 보세요.</p>';
      return;
    }
    list.forEach(function (h) {
      var card = E.BY_ID[h.id];
      if (!card) return;
      var el = document.createElement('div');
      el.className = 'rchip ' + gradeClass(h.g);
      el.innerHTML = '<span class="rg">' + h.g + '</span><span class="rn">' + card.name + '</span>'
        + (h.f ? '<span class="rf">★</span>' : '');
      el.title = card.name + ' · ' + h.g + (h.f ? ' · 픽업' : '');
      box.appendChild(el);
    });
  }

  function renderMiniStats() {
    var s = E.computeStats(state);
    var box = $('#miniStats');
    box.innerHTML =
      '<div class="ms"><i>총 뽑기</i><b>' + fmt(s.totalPulls) + '</b></div>' +
      '<div class="ms"><i>SSS+ 획득</i><b>' + s.sssPlusCount + '</b></div>' +
      '<div class="ms"><i>평균 천장</i><b>' + (s.avgCycle ? s.avgCycle.toFixed(1) : '—') + '</b></div>' +
      '<div class="ms"><i>반천장 승률</i><b>' + (s.fiftyFiftyAttempts ? Math.round(s.fiftyFiftyRate * 100) + '%' : '—') + '</b></div>' +
      '<div class="ms wide"><i>도감 완성도</i><b>' + s.ownedCount + ' / ' + s.totalCards + ' <small style="font-size:11px;color:#9aa3c7">(' + Math.round(s.ownedCount / s.totalCards * 100) + '%)</small></b></div>';
  }

  function renderLogPreview() {
    var box = $('#logPreview');
    var list = state.history.slice(-5).reverse();
    box.innerHTML = '';
    if (!list.length) {
      box.innerHTML = '<div class="tips">' +
        '<div class="tip"><b>80뽑 천장</b><span>80회 안에 SSS+가 없으면 80회째 반드시 등장</span></div>' +
        '<div class="tip"><b>50% 픽뚫</b><span>SSS+ 등장 시 픽업 50% · 상시(픽뚫) 50%</span></div>' +
        '<div class="tip"><b>160뽑 확천</b><span>픽뚫 1회 → 다음 SSS+는 100% 픽업</span></div>' +
        '</div>';
      return;
    }
    list.forEach(function (h) {
      var card = E.BY_ID[h.id];
      if (!card) return;
      var row = document.createElement('div');
      row.className = 'log-row ' + gradeClass(h.g);
      row.innerHTML =
        '<span class="li">#' + h.i + '</span>' +
        '<span class="ln">' + card.name + (h.f ? ' ★' : '') + '</span>' +
        '<span class="lg">' + h.g + '</span>' +
        '<span class="lt">' + (h.t ? nowTime(h.t) : '') + '</span>';
      box.appendChild(row);
    });
  }

  /* ── 소환 연출 ───────────────────────────────────────────────────────── */
  var FX_HTML = '' +
    '<div class="fx-rings"><i></i><i></i><i></i></div>' +
    '<div class="fx-beam"></div>' +
    '<div class="fx-core"><span></span></div>' +
    '<div class="fx-flash"></div>';

  var Summon = (function () {
    var canvas, ctx, raf = null, running = false, finishFn = null, timer = null;
    var particles = [], t0 = 0, duration = 1900, color = '#ff6fb5', color2 = '#ffd166';
    var dpr = 1, W = 0, H = 0;

    function resize() {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      W = canvas.clientWidth; H = canvas.clientHeight;
      canvas.width = Math.floor(W * dpr);
      canvas.height = Math.floor(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function makeParticles(n) {
      particles = [];
      for (var i = 0; i < n; i++) {
        particles.push(spawn(true));
      }
    }

    function spawn(initial) {
      var maxR = Math.hypot(W, H) * 0.62;
      return {
        a: Math.random() * Math.PI * 2,
        r: initial ? Math.random() * maxR : maxR * (0.85 + Math.random() * 0.4),
        speed: 160 + Math.random() * 420,
        w: 0.6 + Math.random() * 1.6,
        len: 40 + Math.random() * 150,
        hue: Math.random() < 0.25 ? color2 : color
      };
    }

    function frame(now) {
      if (!running) return;
      var t = now - t0;
      var cx = W / 2, cy = H / 2;
      ctx.clearRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'lighter';

      // 중심 글로우
      var gsz = 40 + Math.min(1, t / duration) * Math.min(W, H) * 0.55;
      var grd = ctx.createRadialGradient(cx, cy, 0, cx, cy, gsz);
      var alpha = 0.10 + Math.min(0.5, t / duration * 0.5);
      grd.addColorStop(0, 'rgba(255,255,255,' + alpha.toFixed(3) + ')');
      grd.addColorStop(0.35, hexA(color, alpha * 0.55));
      grd.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grd;
      ctx.beginPath(); ctx.arc(cx, cy, gsz, 0, Math.PI * 2); ctx.fill();

      var dt = 1 / 60;
      for (var i = 0; i < particles.length; i++) {
        var p = particles[i];
        p.r -= (p.speed * (1 + (1 - p.r / (Math.hypot(W, H) * 0.6)) * 2.4)) * dt;
        if (p.r < 12) { particles[i] = spawn(false); continue; }
        var x1 = cx + Math.cos(p.a) * p.r;
        var y1 = cy + Math.sin(p.a) * p.r;
        var x2 = cx + Math.cos(p.a) * (p.r + p.len * (p.r / (Math.hypot(W, H) * 0.5)));
        var y2 = cy + Math.sin(p.a) * (p.r + p.len * (p.r / (Math.hypot(W, H) * 0.5)));
        var op = Math.min(0.9, 0.15 + (1 - p.r / (Math.hypot(W, H) * 0.6)) * 0.85);
        var lg = ctx.createLinearGradient(x2, y2, x1, y1);
        lg.addColorStop(0, hexA(p.hue, 0));
        lg.addColorStop(1, hexA(p.hue, op));
        ctx.strokeStyle = lg;
        ctx.lineWidth = p.w;
        ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(x2, y2); ctx.lineTo(x1, y1); ctx.stroke();
      }

      // 회전하는 별가루 링
      var ringR = Math.min(W, H) * 0.34;
      for (var k = 0; k < 26; k++) {
        var ang = (k / 26) * Math.PI * 2 + t * 0.0022;
        var sx = cx + Math.cos(ang) * ringR;
        var sy = cy + Math.sin(ang) * ringR * 0.72;
        ctx.fillStyle = hexA(k % 3 === 0 ? '#ffffff' : color, 0.5);
        ctx.beginPath(); ctx.arc(sx, sy, k % 3 === 0 ? 2.1 : 1.2, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalCompositeOperation = 'source-over';

      if (t < duration) {
        raf = requestAnimationFrame(frame);
      }
    }

    function hexA(hex, a) {
      var h = hex.replace('#', '');
      if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
      var r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
      return 'rgba(' + r + ',' + g + ',' + b + ',' + Math.max(0, Math.min(1, a)).toFixed(3) + ')';
    }

    function start(grade, opts) {
      opts = opts || {};
      var meta = META[grade] || META['SSS+'];
      color = meta.color; color2 = meta.color2;
      var wrap = $('#summon');
      var fx = $('.summon-fx', wrap);
      fx.innerHTML = FX_HTML;                   // 애니메이션 재시작
      wrap.hidden = false;
      wrap.setAttribute('aria-hidden', 'false');
      wrap.classList.remove('skip');
      wrap.style.setProperty('--sc', color);
      $('#summonCaption').textContent = opts.label || (opts.count > 1 ? opts.count + '회 소환 중…' : '소환 중…');
      document.body.style.overflow = 'hidden';

      var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      duration = reduce ? 420 : 1900;

      canvas = $('#summonCanvas');
      ctx = canvas.getContext('2d');
      resize();
      makeParticles(reduce ? 40 : 150);
      running = true; t0 = performance.now();
      raf = requestAnimationFrame(frame);

      return new Promise(function (resolve) {
        finishFn = function () {
          running = false;
          if (raf) cancelAnimationFrame(raf);
          clearTimeout(timer);
          wrap.hidden = true;
          wrap.setAttribute('aria-hidden', 'true');
          document.body.style.overflow = '';
          finishFn = null;
          resolve();
        };
        timer = setTimeout(function () { if (finishFn) finishFn(); }, duration + 60);
      });
    }

    function skip() { if (finishFn) finishFn(); }

    window.addEventListener('resize', function () {
      if (running) resize();
    });

    return { start: start, skip: skip };
  })();

  /* ── 결과 화면 ───────────────────────────────────────────────────────── */
  var revealTimers = [];
  var lastPullCount = 10;

  function clearRevealTimers() {
    revealTimers.forEach(clearTimeout);
    revealTimers = [];
  }

  function showResults(results) {
    if (!results || !results.length) return;
    clearRevealTimers();
    var n = results.length;
    lastPullCount = n >= 10 ? 10 : 1;

    var counts = {};
    var newCount = 0;
    var best = results[0];
    results.forEach(function (r) {
      counts[r.grade] = (counts[r.grade] || 0) + 1;
      if (r.isNew) newCount++;
      if (rank(r.grade) > rank(best.grade)) best = r;
    });

    $('#resultsEyebrow').textContent = n + '회 뽑기 결과';
    var isHigh = rank(best.grade) >= rank('SSS');
    $('#resultsTitle').textContent = isHigh ? '✦ ' + best.grade + ' 획득!' : n + '회 뽑기 결과';
    var tally = ORDER.slice().reverse().filter(function (g) { return counts[g]; })
      .map(function (g) { return g + ' ×' + counts[g]; }).join(' · ');
    $('#resultsSummary').innerHTML = tally + (newCount ? ' &nbsp;·&nbsp; <b>NEW ' + newCount + '장</b>' : '');

    var grid = $('#resultsGrid');
    grid.className = 'results-grid' + (n === 1 ? ' single' : '');
    grid.innerHTML = '';

    results.forEach(function (r, i) {
      var wrap = document.createElement('div');
      wrap.className = 'rcard' + (r === best && rank(best.grade) >= rank('SS') ? ' best' : '');
      wrap.dataset.i = i;
      var inner = document.createElement('div');
      inner.className = 'rcard-inner';

      var back = document.createElement('div');
      back.className = 'rcard-face rcard-back';
      back.innerHTML = '<span>✦</span>';

      var front = document.createElement('div');
      front.className = 'rcard-face rcard-front ' + gradeClass(r.grade);
      front.style.setProperty('--g', META[r.grade].color);
      front.style.setProperty('--glow', META[r.grade].glow);
      front.appendChild(buildCard(r.card, { showNew: r.isNew, count: (state.owned[r.cardId] || 0) }));

      inner.appendChild(back);
      inner.appendChild(front);
      wrap.appendChild(inner);
      grid.appendChild(wrap);
    });

    var box = $('#results');
    box.hidden = false;
    box.setAttribute('aria-hidden', 'false');
    box.scrollTop = 0;
    document.body.style.overflow = 'hidden';
    $('#btnRevealAll').style.display = '';

    // 공개 순서: 낮은 등급 먼저, 최고 등급은 마지막
    var order = results.map(function (r, i) { return i; })
      .sort(function (a, b) { return rank(results[a].grade) - rank(results[b].grade); });
    var step = n === 1 ? 0 : Math.max(70, Math.min(130, 1400 / n));
    order.forEach(function (idx, k) {
      revealTimers.push(setTimeout(function () {
        flipCard(grid.querySelector('.rcard[data-i="' + idx + '"]'), results[idx]);
      }, 180 + k * step));
    });

    var total = 180 + order.length * step;
    revealTimers.push(setTimeout(function () { $('#btnRevealAll').style.display = 'none'; }, total + 700));

    if (rank(best.grade) >= rank('SSS')) {
      setTimeout(function () { toast('✦ ' + best.grade + ' · ' + best.name + ' 획득!', 'gold'); }, total + 200);
    }
  }

  function flipCard(wrap, result) {
    if (!wrap || wrap.classList.contains('flip')) return;
    wrap.classList.add('flip');
    if (result && result.grade === 'SSS+') {
      wrap.classList.add('best');
    }
  }

  function revealAll() {
    clearRevealTimers();
    $$('.rcard').forEach(function (w) { w.classList.add('flip'); });
    $('#btnRevealAll').style.display = 'none';
  }

  function closeResults() {
    clearRevealTimers();
    var box = $('#results');
    box.hidden = true;
    box.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
    renderStatus();
    saveState();
  }

  /* ── 뽑기 실행 ───────────────────────────────────────────────────────── */
  var pulling = false;

  function doPull(n) {
    if (pulling) return;
    var cost = n === 1 ? CFG.costSingle : CFG.costTen;
    if (state.tickets < cost) {
      toast('티켓이 부족합니다. [무료 충전]으로 충전해 주세요.', 'warn');
      return;
    }
    pulling = true;
    var res = E.pullMany(state, n);
    if (res.error || !res.results.length) {
      pulling = false;
      toast('뽑기를 진행할 수 없습니다.', 'warn');
      return;
    }
    var results = res.results;
    var best = results.reduce(function (a, b) { return rank(b.grade) > rank(a.grade) ? b : a; }, results[0]);

    saveState();
    renderStatus();

    Summon.start(best.grade, { count: n }).then(function () {
      showResults(results);
      pulling = false;
    });
  }

  /* ── 모달 ────────────────────────────────────────────────────────────── */
  var modalRoot = $('#modalRoot');
  var modalBody = $('#modalBody');
  var modalTitle = $('#modalTitle');
  var currentModal = null;

  function openModal(id, title, render) {
    currentModal = { id: id, render: render };
    modalTitle.textContent = title;
    modalRoot.hidden = false;
    document.body.style.overflow = 'hidden';
    render(modalBody);
  }
  function refreshModal() {
    if (currentModal) currentModal.render(modalBody);
  }
  function closeModal() {
    modalRoot.hidden = true;
    modalBody.innerHTML = '';
    currentModal = null;
    document.body.style.overflow = '';
  }

  modalRoot.addEventListener('click', function (ev) {
    if (ev.target.closest('[data-close]')) closeModal();
  });

  /* 확률표 */
  function renderRates(body) {
    var rows = E.rateTable().map(function (r) {
      var meta = r.meta;
      return '<div class="rate-row ' + gradeClass(r.grade) + '" style="--g:' + meta.color + '">' +
        '<span class="gchip">' + r.grade + '</span>' +
        '<span class="rdesc">' + r.desc + '</span>' +
        '<span class="rval">' + r.rate.toFixed(r.rate < 1 ? 2 : 1) + '%</span>' +
        '</div>';
    }).join('');

    var soft = '';
    for (var i = CFG.softPityStart + 1; i <= CFG.hardPity; i++) {
      var pct = E.sssPlusRate(i - 1);
      soft += '<span class="' + (pct >= 20 ? 'hot' : '') + '">' + i + '뽑<br>' + pct.toFixed(1) + '%</span>';
    }

    body.innerHTML =
      '<p class="sub-h">등급별 기본 확률</p>' +
      '<div class="rate-table">' + rows + '</div>' +
      '<p class="rate-note">표의 확률은 <b>천장 카운터가 0일 때</b> 기준입니다. 소프트 천장 구간에서는 SSS+ 확률이 올라가고, 나머지 등급은 같은 비율로 줄어듭니다. 합계 100%.</p>' +

      '<div class="rules">' +
        '<div class="rule"><h3>80뽑 천장 <em>반천장</em></h3><p>80회 안에 SSS+가 나오지 않으면 <b>80회째에 반드시 SSS+</b>가 등장합니다. SSS+를 획득하면 천장 카운터는 0으로 초기화됩니다.</p></div>' +
        '<div class="rule"><h3>50% 픽뚫 <em>50 : 50</em></h3><p>SSS+가 등장할 때 <b>50% 확률로 픽업(한정)</b>, <b>50% 확률로 상시(픽뚫)</b>가 나옵니다. 픽뚫이 나오면 곧바로 <b>확천 상태</b>가 됩니다.</p></div>' +
        '<div class="rule"><h3>160뽑 확천 <em>100%</em></h3><p>확천 상태에서는 다음 SSS+가 <b>100% 픽업</b>으로 확정됩니다. 따라서 최악의 경우에도 <b>최대 160뽑</b> 안에 픽업 SSS+를 획득합니다.</p></div>' +
      '</div>' +

      '<div class="rate-band">' +
        '<b>소프트 천장</b> · ' + (CFG.softPityStart + 1) + '뽑째부터 SSS+ 확률이 1뽑당 +' + CFG.softPityStep.toFixed(1) + '%p 상승합니다. (80뽑째 100%)' +
        '<div class="soft-grid">' + soft + '</div>' +
      '</div>' +
      '<p class="rate-note" style="margin-top:16px">이 페이지는 <b>실제 결제가 없는 시뮬레이션</b>입니다. 재화는 [무료 충전]으로만 얻을 수 있고, 모든 기록은 이 브라우저(localStorage)에만 저장됩니다.</p>';
  }

  /* 도감 */
  var colFilter = 'all';
  function renderCollection(body) {
    var s = E.computeStats(state);
    var chips = '<button class="chip ' + (colFilter === 'all' ? 'is-on' : '') + '" data-f="all">전체 <span class="cnt">' + s.ownedCount + '/' + s.totalCards + '</span></button>';
    ORDER.slice().reverse().forEach(function (g) {
      var pg = s.perGrade[g];
      chips += '<button class="chip ' + gradeClass(g) + ' ' + (colFilter === g ? 'is-on' : '') + '" data-f="' + g + '" style="--g:' + META[g].color + '">' +
        '<span style="color:' + META[g].color + ';font-family:var(--font-disp);font-weight:900">' + g + '</span> <span class="cnt">' + pg.owned + '/' + pg.total + '</span></button>';
    });

    var grades = colFilter === 'all' ? ORDER.slice().reverse() : [colFilter];
    var grid = '';
    grades.forEach(function (g) {
      var cards = E.BY_GRADE[g] || [];
      var own = cards.filter(function (c) { return state.owned[c.id]; }).length;
      grid += '<div class="col-group-title ' + gradeClass(g) + '" style="--g:' + META[g].color + '">' + g + ' · ' + own + '/' + cards.length + '</div>';
      cards.forEach(function (c) {
        var cnt = state.owned[c.id] || 0;
        var el = buildCard(c, { locked: !cnt, count: cnt });
        grid += el.outerHTML;
      });
    });

    body.innerHTML =
      '<div class="col-progress"><span>도감 완성도 <b style="color:#fff">' + Math.round(s.ownedCount / s.totalCards * 100) + '%</b></span>' +
      '<span class="bar"><i style="width:' + (s.ownedCount / s.totalCards * 100) + '%"></i></span>' +
      '<span>' + s.ownedCount + ' / ' + s.totalCards + '</span></div>' +
      '<div class="col-filters">' + chips + '</div>' +
      '<div class="col-grid">' + grid + '</div>';

    $$('.col-filters .chip', body).forEach(function (b) {
      b.addEventListener('click', function () { colFilter = b.dataset.f; refreshModal(); });
    });
  }

  /* 기록 · 통계 */
  function renderStats(body) {
    var s = E.computeStats(state);
    var counts = state.gradeCounts;
    var maxCount = Math.max.apply(null, ORDER.map(function (g) { return counts[g] || 0; }).concat([1]));

    var bars = ORDER.slice().reverse().map(function (g) {
      var c = counts[g] || 0;
      return '<div class="grade-bar ' + gradeClass(g) + '" style="--g:' + META[g].color + ';--glow:' + META[g].glow + '">' +
        '<span style="font-family:var(--font-disp);color:' + META[g].color + ';font-weight:900">' + g + '</span>' +
        '<span class="gb-track"><i class="gb-fill" style="width:' + (c / maxCount * 100) + '%"></i></span>' +
        '<span class="gb-val">' + fmt(c) + ' · ' + (s.totalPulls ? (c / s.totalPulls * 100).toFixed(2) : '0.00') + '%</span>' +
        '</div>';
    }).join('');

    var histRows = state.sssPlus.slice().reverse().map(function (e) {
      var kind = e.guaranteed ? '<span class="hres guar">확천 픽업</span>'
        : (e.featured ? '<span class="hres pick">픽업 50:50 승</span>' : '<span class="hres off">픽뚫 50:50 패</span>');
      return '<div class="hist-row ' + gradeClass('SSS+') + '" style="--g:' + META['SSS+'].color + '">' +
        '<span class="hg">#' + e.index + '</span>' +
        '<span class="hcy"><b>' + e.cycle + '</b>뽑</span>' +
        '<span>' + e.name + (e.fromPity ? ' <small style="color:#ffd166">· 천장</small>' : '') + '</span>' +
        kind + '</div>';
    }).join('') || '<p class="empty" style="color:#6d759b;font-size:12px">아직 SSS+ 획득 기록이 없습니다.</p>';

    body.innerHTML =
      '<div class="stat-grid">' +
        '<div class="stat"><i>총 뽑기</i><b>' + fmt(s.totalPulls) + '</b><small>회</small></div>' +
        '<div class="stat hi"><i>SSS+ 획득</i><b>' + s.sssPlusCount + '</b><small>장</small></div>' +
        '<div class="stat"><i>평균 천장</i><b>' + (s.sssPlusCount ? s.avgCycle.toFixed(1) : '—') + '</b><small>뽑 / SSS+</small></div>' +
        '<div class="stat"><i>반천장 승률</i><b>' + (s.fiftyFiftyAttempts ? Math.round(s.fiftyFiftyRate * 100) + '%' : '—') + '</b><small>' + s.fiftyFiftyWins + ' / ' + s.fiftyFiftyAttempts + ' (50:50)</small></div>' +
        '<div class="stat"><i>픽업 획득</i><b>' + s.pickupCount + '</b><small>확천 ' + s.guaranteedCount + ' 포함</small></div>' +
        '<div class="stat"><i>픽뚫</i><b>' + s.offrateCount + '</b><small>회</small></div>' +
        '<div class="stat"><i>최단 / 최장</i><b>' + (s.sssPlusCount ? s.bestCycle + ' / ' + s.worstCycle : '—') + '</b><small>뽑</small></div>' +
        '<div class="stat"><i>80천장 발동</i><b>' + s.pityCount + '</b><small>회</small></div>' +
        '<div class="stat wide"><i>도감</i><b>' + s.ownedCount + ' / ' + s.totalCards + '</b><small>(' + Math.round(s.ownedCount / s.totalCards * 100) + '%)</small></div>' +
      '</div>' +
      '<div class="grade-bars">' + bars + '</div>' +
      '<div class="hist"><h3>SSS+ 획득 내역</h3><div class="hist-list">' + histRows + '</div></div>' +
      '<div class="actions-row">' +
        '<button class="ghost-btn" id="btnResetAll">기록 · 재화 초기화</button>' +
      '</div>';

    $('#btnResetAll', body).addEventListener('click', function () {
      if (!window.confirm('뽑기 기록, 재화, 도감을 모두 초기화할까요? (업로드한 카드 이미지는 유지됩니다)')) return;
      state = E.createState();
      saveState();
      renderStatus();
      refreshModal();
      toast('기록을 초기화했습니다.');
    });
  }

  /* 카드 이미지 관리 */
  function renderImages(body) {
    var loaded = Object.keys(images).length;
    var items = E.POOL.map(function (c) {
      var has = !!images[c.id];
      return '<div class="img-item ' + gradeClass(c.grade) + '">' +
        '<div class="thumb" data-thumb="' + c.id + '">' + (has ? '' : placeholderSVG(c, META[c.grade])) + '</div>' +
        '<div class="meta"><b>' + c.name + '</b><span>' + c.grade + '</span></div>' +
        '<div class="meta" style="color:#6d759b;font-size:10px;font-family:var(--font-disp)">' + c.id + '</div>' +
        '<div class="row">' +
          '<button data-up="' + c.id + '">사진 선택</button>' +
          '<button data-rm="' + c.id + '" class="' + (has ? 'loaded' : '') + '">' + (has ? '초기화 ✓' : '초기화') + '</button>' +
        '</div>' +
        '<input type="file" accept="image/*" hidden data-input="' + c.id + '">' +
        '</div>';
    }).join('');

    body.innerHTML =
      '<div class="img-note">사진을 미리 넣어보는 화면입니다. 고른 이미지는 <b>이 브라우저에만</b> 저장되며(localStorage), 업로드한 카드는 배너 · 뽑기 결과 · 도감에 바로 반영됩니다.<br>' +
      '영구 반영은 저장소의 <code>assets/cards/</code> 폴더에 <code>[카드ID].webp</code>(또는 .png/.jpg)로 넣고 <code>data/pool.js</code>의 <code>img</code> 값을 경로로 바꾸면 됩니다.</div>' +
      '<p class="img-count">업로드된 이미지 <b style="color:#5ce1b9">' + loaded + '</b> / ' + E.POOL.length + '장' + (storageOK ? '' : ' · 이 브라우저는 저장이 지원되지 않습니다') + '</p>' +
      '<div class="img-grid">' + items + '</div>' +
      (loaded ? '<div class="actions-row"><button class="danger-btn" id="btnResetImages">업로드 이미지 전체 초기화</button></div>' : '');

    $$('[data-thumb]', body).forEach(function (thumb) {
      var id = thumb.dataset.thumb;
      if (images[id]) {
        var img = new Image();
        img.src = images[id];
        img.alt = '';
        thumb.appendChild(img);
      }
    });

    $$('[data-up]', body).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var inp = $('[data-input="' + btn.dataset.up + '"]', body);
        if (inp) inp.click();
      });
    });

    $$('[data-input]', body).forEach(function (inp) {
      inp.addEventListener('change', function () {
        var file = inp.files && inp.files[0];
        if (!file) return;
        if (!/^image\//.test(file.type)) { toast('이미지 파일만 올릴 수 있습니다.', 'warn'); return; }
        readImage(file, function (dataUrl) {
          images[inp.dataset.input] = dataUrl;
          if (!saveImages()) { delete images[inp.dataset.input]; return; }
          renderBanner();
          renderStatus();
          refreshModal();
          toast('이미지를 적용했습니다.');
        });
      });
    });

    $$('[data-rm]', body).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.dataset.rm;
        if (!images[id]) { toast('업로드된 이미지가 없습니다.'); return; }
        delete images[id];
        saveImages();
        renderBanner();
        renderStatus();
        refreshModal();
        toast('이미지를 초기화했습니다.');
      });
    });

    var resetAll = $('#btnResetImages', body);
    if (resetAll) resetAll.addEventListener('click', function () {
      if (!window.confirm('업로드한 카드 이미지를 모두 지울까요?')) return;
      images = {};
      saveImages();
      renderBanner();
      renderStatus();
      refreshModal();
      toast('업로드 이미지를 모두 초기화했습니다.');
    });
  }

  function readImage(file, cb) {
    var reader = new FileReader();
    reader.onload = function () {
      var img = new Image();
      img.onload = function () {
        var maxW = 560, maxH = 760;
        var scale = Math.min(1, maxW / img.width, maxH / img.height);
        var w = Math.max(1, Math.round(img.width * scale));
        var h = Math.max(1, Math.round(img.height * scale));
        var c = document.createElement('canvas');
        c.width = w; c.height = h;
        var cx = c.getContext('2d');
        cx.fillStyle = '#0a0c18';
        cx.fillRect(0, 0, w, h);
        cx.drawImage(img, 0, 0, w, h);
        try { cb(c.toDataURL('image/jpeg', 0.82)); }
        catch (e) { cb(reader.result); }
      };
      img.onerror = function () { toast('이미지를 읽지 못했습니다.', 'warn'); };
      img.src = reader.result;
    };
    reader.onerror = function () { toast('파일을 읽지 못했습니다.', 'warn'); };
    reader.readAsDataURL(file);
  }

  /* ── 이벤트 연결 ─────────────────────────────────────────────────────── */
  function bind() {
    $('#btnPull1').addEventListener('click', function () { doPull(1); });
    $('#btnPull10').addEventListener('click', function () { doPull(10); });
    $('#btnCharge').addEventListener('click', function () {
      E.freeCharge(state);
      saveState();
      renderStatus();
      toast('무료 충전 완료 · 🎫 ' + CFG.freeChargeTickets + ' · 💎 ' + fmt(CFG.freeChargeGems));
    });
    $('#btnExchange').addEventListener('click', function () {
      var r = E.exchange(state, 1);
      if (r.error) { toast('보석이 부족합니다. (티켓 1장 = 💎 ' + CFG.gemPerTicket + ')', 'warn'); return; }
      saveState();
      renderStatus();
      toast('보석 ' + CFG.gemPerTicket + ' → 티켓 1장 교환');
    });

    $('#btnSkip').addEventListener('click', function () { Summon.skip(); });
    $('#btnRevealAll').addEventListener('click', revealAll);
    $('#btnCloseResults').addEventListener('click', closeResults);
    $('#btnPullAgain').addEventListener('click', function () {
      var n = lastPullCount;
      closeResults();
      setTimeout(function () { doPull(n); }, 120);
    });

    $$('[data-open]').forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.dataset.open;
        if (id === 'rates') openModal('rates', '? 뽑기 확률 · 천장 규칙', renderRates);
        else if (id === 'collection') openModal('collection', '📖 도감 · 보유 현황', renderCollection);
        else if (id === 'stats') openModal('stats', '📊 뽑기 기록 · 통계', renderStats);
        else if (id === 'images') openModal('images', '🖼️ 카드 이미지 관리', renderImages);
      });
    });

    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape') {
        if (!$('#summon').hidden) { Summon.skip(); return; }
        if (!$('#results').hidden) { closeResults(); return; }
        if (!modalRoot.hidden) { closeModal(); return; }
      }
      if (ev.key === ' ' && !$('#results').hidden && ev.target === document.body) {
        ev.preventDefault(); revealAll();
      }
    });
  }

  /* ── 디버그 · 검증용 API ─────────────────────────────────────────────── */
  window.GachaDebug = {
    get state() { return state; },
    engine: E,
    pull: function (n) { doPull(n || 1); },
    setTickets: function (n) { state.tickets = n; saveState(); renderStatus(); },
    setPity: function (n, guaranteed) {
      state.pity = Math.max(0, Math.min(CFG.hardPity - 1, n || 0));
      state.guaranteed = !!guaranteed;
      saveState(); renderStatus();
    },
    reset: function () { state = E.createState(); saveState(); renderStatus(); },
    simulate: function (pulls, seed) { return simulate(pulls, seed); },
    stats: function () { return E.computeStats(state); }
  };

  /** 화면 안에서 엔진 불변식 검증 (도구: tools/simulate.js 와 같은 검사) */
  function simulate(pulls, seed) {
    var a = seed || 12345;
    function rnd() {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    var st = E.createState();
    st.tickets = pulls + 10;
    var maxCycle = 0, maxPickup = 0, sincePickup = 0, fails = [];
    var offratePending = false;
    for (var i = 0; i < pulls; i++) {
      var r = E.pullOnce(st, rnd);
      if (r.error) break;
      sincePickup += 1;
      if (r.cycle > maxCycle) maxCycle = r.cycle;
      if (r.cycle > 80) fails.push('pity>' + r.cycle);
      if (r.grade === 'SSS+') {
        if (offratePending && !r.featured) fails.push('guarantee-fail@' + r.index);
        if (r.featured) {
          if (sincePickup > maxPickup) maxPickup = sincePickup;
          if (sincePickup > 160) fails.push('pickup>' + sincePickup);
          sincePickup = 0;
          offratePending = false;
        } else {
          offratePending = true;
        }
      }
    }
    var out = E.computeStats(st);
    return {
      pulls: pulls,
      maxCycle: maxCycle,
      maxPickup: maxPickup,
      fails: fails,
      counts: st.gradeCounts,
      sssPlus: out.sssPlusCount,
      avgCycle: +out.avgCycle.toFixed(2),
      pityShare: +(out.pityCount / Math.max(1, out.sssPlusCount) * 100).toFixed(1),
      fiftyRate: +(out.fiftyFiftyRate * 100).toFixed(2),
      pickup: out.pickupCount,
      offrate: out.offrateCount,
      guaranteed: out.guaranteedCount
    };
  }

  /* ── 시작 ────────────────────────────────────────────────────────────── */
  renderBanner();
  renderStatus();
  bind();

  // 첫 방문 안내
  if (!state.totalPulls && !state.charges) {
    setTimeout(function () { toast('무료 티켓 ' + CFG.startTickets + '장이 지급되었습니다. 10회 뽑기를 눌러보세요!'); }, 700);
  }
})();
