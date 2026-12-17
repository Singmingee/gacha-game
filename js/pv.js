/* =============================================================================
 *  js/pv.js  ·  🎬 신규 픽업 등장 PV 2.0 — 카메라 무빙 · 다층 파티클 · 시네마틱
 * -----------------------------------------------------------------------------
 *  v182 의 단순한 페이드/확대 연출을 트레일러식 4막 구성으로 다시 만들었습니다.
 *
 *   1막 (0.1~1.9s)  티저 컷 3연타 — 카드 아트의 서로 다른 부분을 빠르게 훑는
 *                    패닝 · 틸트 · 더치 앵글 · 스캔라인 · 빛줄기 (하드 컷 + 섬광)
 *   2막 (1.9~3.2s)  차원 균열 — 빛이 중앙으로 응축되고 카메라가 강하게 줌인 +
 *                    진동, 성운/마법진 링이 원근(rotateX) 속에서 회전, 균열 폭발
 *   3막 (3.2~4.0s)  클라이맥스 — 스냅 줌아웃 + 충격파 링 + 임팩트 셰이크 +
 *                    3D 카드가 역동적으로 날아와 프레임을 채움
 *   4막 (4.0~5.6s)  키네틱 타이포 — 등급 · 속성/포지션 · 이름이 임팩트 모션으로
 *                    꽂히고, [도약으로 이동] 버튼이 빛나며 등장 (이후 부유 드리프트)
 *
 *  · 카메라는 rAF 타임라인 하나로 움직입니다 (perspective + translate3d + rotate + scale)
 *  · 입자는 캔버스 2장 (뒤: 별·유성·스피드라인 / 앞: 불티·충격파·별가루), DPR 상한 1.5
 *  · 사운드는 window.Sound.pv (js/sound.js) — 각 막의 큐를 화면과 같은 순간에 호출
 *  · 건너뛰기: 즉시 최종 포스터 상태로 (버튼 · 기록 저장은 호출한 쪽 담당)
 * ========================================================================== */
(function () {
  'use strict';

  /* ── 타임라인 (ms) — js/sound.js 의 큐 이름과 짝을 이룹니다 ───────────── */
  var T = {
    cut1: 110, cut2: 700, cut3: 1290,
    charge: 1900, rupture: 3060, impact: 3220,
    poster: 3960, grade: 4010, name: 4460, sub: 4740, skill: 4980, cta: 5330,
    end: 5620
  };

  var reduceMotion = false;
  try { reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) {}

  /* ── 작은 수학 도구 ──────────────────────────────────────────────────── */
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, u) { return a + (b - a) * u; }
  function seg(t, a, b) { return clamp((t - a) / (b - a || 1), 0, 1); }
  function easeOutCubic(u) { return 1 - Math.pow(1 - u, 3); }
  function easeOutQuart(u) { return 1 - Math.pow(1 - u, 4); }
  function easeInQuart(u) { return u * u * u * u; }
  function easeOutQuint(u) { return 1 - Math.pow(1 - u, 5); }
  function easeInOutSine(u) { return -(Math.cos(Math.PI * u) - 1) / 2; }
  function easeOutBack(u, k) {
    k = k == null ? 1.5 : k;
    var p = u - 1;
    return 1 + (k + 1) * p * p * p + k * p * p;
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }
  /* 부드러운 흔들림용 의사 노이즈 (프레임마다 튀지 않게 사인 합성) */
  function wob(t, a, b, c) {
    return Math.sin(t * a + 1.7) * 0.5 + Math.sin(t * b + 0.4) * 0.31 + Math.sin(t * c + 2.2) * 0.19;
  }

  /* ── 캔버스 입자 ─────────────────────────────────────────────────────── */
  function Fx(root) {
    this.back = document.createElement('canvas');
    this.back.className = 'pv2-cv back';
    this.front = document.createElement('canvas');
    this.front.className = 'pv2-cv front';
    root.appendChild(this.back);
    root.appendChild(this.front);
    this.bctx = this.back.getContext('2d');
    this.fctx = this.front.getContext('2d');
    this.stars = [];
    this.dust = [];
    this.meteors = [];
    this.sparks = [];
    this.rings = [];
    this.cracks = [];
    this.sparkles = [];
    this.resize();
  }
  Fx.prototype.resize = function () {
    var dpr = Math.min(1.5, window.devicePixelRatio || 1);
    var w = window.innerWidth || 1280, h = window.innerHeight || 800;
    this.w = w; this.h = h; this.dpr = dpr;
    [this.back, this.front].forEach(function (c) {
      c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    });
    this.bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.fctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.buildField();
  };
  Fx.prototype.buildField = function () {
    var w = this.w, h = this.h, i;
    this.stars = [];
    var n = reduceMotion ? 40 : 96;
    for (i = 0; i < n; i++) {
      this.stars.push({
        x: Math.random() * w, y: Math.random() * h,
        r: Math.random() * 1.5 + 0.35,
        a: Math.random() * 0.55 + 0.2,
        tw: Math.random() * 6.28,
        sp: 0.4 + Math.random() * 1.2,
        hue: Math.random() < 0.22 ? 'warm' : 'cool'
      });
    }
    this.dust = [];
    var dn = reduceMotion ? 16 : 42;
    for (i = 0; i < dn; i++) {
      this.dust.push({
        x: Math.random() * w, y: Math.random() * h,
        vx: (Math.random() - 0.5) * 0.9, vy: -0.25 - Math.random() * 0.8,
        r: Math.random() * 1.7 + 0.5, a: Math.random() * 0.22 + 0.06
      });
    }
    this.sparkles = [];
    for (i = 0; i < (reduceMotion ? 10 : 26); i++) {
      this.sparkles.push({
        x: Math.random() * w, y: Math.random() * h,
        vx: (Math.random() - 0.5) * 0.5, vy: -0.3 - Math.random() * 0.9,
        r: Math.random() * 1.9 + 0.6, a: 0, max: Math.random() * 0.5 + 0.3,
        life: Math.random() * 3, ttl: 2.4 + Math.random() * 2.6
      });
    }
  };
  Fx.prototype.meteor = function () {
    var w = this.w, h = this.h;
    this.meteors.push({
      x: Math.random() * w * 0.9 - w * 0.1, y: -40 - Math.random() * h * 0.3,
      vx: 320 + Math.random() * 380, vy: 240 + Math.random() * 260,
      life: 0, ttl: 0.9 + Math.random() * 0.5, len: 90 + Math.random() * 130
    });
  };
  /* 3막 임팩트 — 불티 폭발 + 충격파 링 */
  Fx.prototype.burst = function (cx, cy, power, now) {
    power = power || 1;
    now = now || 0;
    var n = Math.round((reduceMotion ? 26 : (this.lite ? 40 : 92)) * power);
    for (var i = 0; i < n; i++) {
      var ang = Math.random() * Math.PI * 2;
      var sp = (120 + Math.random() * 760) * power;
      this.sparks.push({
        x: cx, y: cy,
        vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 60,
        life: 0, ttl: 0.55 + Math.random() * 1.15,
        r: 0.8 + Math.random() * 1.9,
        g: 520 + Math.random() * 640,
        warm: Math.random() < 0.62, born: now
      });
    }
    this.rings.push({ x: cx, y: cy, born: now, delay: 0, ttl: 0.9, r0: 24, r1: Math.max(this.w, this.h) * 0.72, w: 3.4, warm: true });
    this.rings.push({ x: cx, y: cy, born: now, delay: 90, ttl: 1.15, r0: 10, r1: Math.max(this.w, this.h) * 0.46, w: 1.8, warm: false });
    if (!this.lite) this.rings.push({ x: cx, y: cy, born: now, delay: 200, ttl: 1.35, r0: 6, r1: Math.max(this.w, this.h) * 0.3, w: 1.2, warm: true });
  };
  /* 2막 균열 — 중앙에서 갈라져 나가는 빛의 금 */
  Fx.prototype.crack = function (cx, cy, now) {
    var arms = [];
    var n = reduceMotion ? 5 : 9;
    for (var i = 0; i < n; i++) {
      var ang = (i / n) * 6.2832 + Math.random() * 0.6;
      var pts = [], r = 0, step = 16 + Math.random() * 20;
      var wobble = 0.34 + Math.random() * 0.3;
      for (var k = 0; k < 8; k++) {
        r += step * (0.7 + Math.random() * 0.9);
        var a = ang + (Math.random() - 0.5) * wobble;
        pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
      }
      arms.push(pts);
    }
    this.cracks.push({ arms: arms, born: now || 0, ttl: 0.62 });
  };

  Fx.prototype.step = function (dt, t, cam, phase) {
    var i, p, x, y;
    var lite = !!this.lite;
    /* ── 뒤 레이어 ── */
    var b = this.bctx;
    b.clearRect(0, 0, this.w, this.h);
    b.save();
    var par = cam ? cam.x * 0.05 : 0, parY = cam ? cam.y * 0.05 : 0;
    var starN = lite ? Math.min(34, this.stars.length) : this.stars.length;
    for (i = 0; i < starN; i++) {
      var s = this.stars[i];
      var tw = 0.55 + 0.45 * Math.sin(t * 0.0013 * s.sp + s.tw);
      b.globalAlpha = s.a * tw * (phase === 'teaser' ? 0.9 : 1);
      b.fillStyle = s.hue === 'warm' ? '#ffe8c6' : '#dbe6ff';
      b.beginPath();
      b.arc(s.x + par, s.y + parY, s.r, 0, 6.2832);
      b.fill();
    }
    var dustN = lite ? Math.min(12, this.dust.length) : this.dust.length;
    for (i = 0; i < dustN; i++) {
      var d = this.dust[i];
      d.x += d.vx * dt * 60; d.y += d.vy * dt * 60;
      if (d.y < -10) { d.y = this.h + 10; d.x = Math.random() * this.w; }
      if (d.x < -10) d.x = this.w + 10; else if (d.x > this.w + 10) d.x = -10;
      b.globalAlpha = d.a;
      b.fillStyle = '#cfd8ff';
      b.beginPath(); b.arc(d.x + par * 0.6, d.y + parY * 0.6, d.r, 0, 6.2832); b.fill();
    }
    /* 유성 — 티저 구간 */
    if (phase === 'teaser' && !reduceMotion && !lite) {
      if (!this._mNext || t > this._mNext) {
        this.meteor();
        this._mNext = t + 620 + Math.random() * 520;
      }
      for (i = this.meteors.length - 1; i >= 0; i--) {
        var m = this.meteors[i];
        m.life += dt; m.x += m.vx * dt; m.y += m.vy * dt;
        p = 1 - m.life / m.ttl;
        if (p <= 0) { this.meteors.splice(i, 1); continue; }
        var nx = m.vx, ny = m.vy, nl = Math.sqrt(nx * nx + ny * ny) || 1;
        b.globalAlpha = 0.75 * p; b.strokeStyle = '#eaf1ff'; b.lineWidth = 1.8;
        b.beginPath(); b.moveTo(m.x, m.y); b.lineTo(m.x - nx / nl * m.len, m.y - ny / nl * m.len); b.stroke();
      }
    }
    /* 스피드라인 — 2막 응축 */
    if (phase === 'charge' && !reduceMotion && !lite) {
      var cx = this.w / 2, cy = this.h / 2;
      var maxR = Math.sqrt(cx * cx + cy * cy);
      var pr = this.chargeProg || 0;
      var lines = 34;
      for (i = 0; i < lines; i++) {
        var ang = (i / lines) * 6.2832 + t * 0.00022 + Math.sin(i * 3.1) * 0.4;
        var seed = (i * 0.6180339887) % 1;
        var r0 = maxR * (0.18 + 0.78 * ((seed + t * 0.00035 * (0.6 + seed)) % 1));
        var len = 26 + maxR * 0.22 * pr * (0.35 + seed);
        var a1 = Math.min(1, 0.3 + pr * 0.95);
        b.globalAlpha = a1 * (0.35 + seed * 0.65);
        b.strokeStyle = '#e6ecff'; b.lineWidth = 1.4 + seed * 2.2;
        b.beginPath();
        b.moveTo(cx + Math.cos(ang) * r0, cy + Math.sin(ang) * r0);
        b.lineTo(cx + Math.cos(ang) * (r0 + len), cy + Math.sin(ang) * (r0 + len));
        b.stroke();
      }
    }
    b.restore();

    /* ── 앞 레이어 ── */
    var f = this.fctx;
    f.clearRect(0, 0, this.w, this.h);
    f.save();
    /* 균열 — 루프를 따라 순식간에 갈라지는 빛 */
    for (i = this.cracks.length - 1; i >= 0; i--) {
      var ck = this.cracks[i];
      p = (t - ck.born) / 1000 / ck.ttl;
      if (p >= 1) { this.cracks.splice(i, 1); continue; }
      var reach = Math.min(1, p * 2.6);
      f.globalAlpha = (1 - p) * 0.95;
      f.strokeStyle = 'rgba(255,252,246,1)';
      f.lineCap = 'round';
      for (var ai = 0; ai < ck.arms.length; ai++) {
        var arm = ck.arms[ai];
        var upto = Math.max(2, Math.round(arm.length * reach));
        for (var w2 = 0; w2 < 2; w2++) {
          f.lineWidth = w2 ? 6 * (1 - p) : 1.6 * (1 - p * 0.5);
          f.globalAlpha = (1 - p) * (w2 ? 0.28 : 0.95);
          f.beginPath();
          f.moveTo(arm[0][0], arm[0][1]);
          for (var k2 = 1; k2 < upto; k2++) f.lineTo(arm[k2][0], arm[k2][1]);
          f.stroke();
        }
      }
      f.lineCap = 'butt';
    }
    /* 충격파 링 */
    for (i = this.rings.length - 1; i >= 0; i--) {
      var rg = this.rings[i];
      var rage = (t - rg.born - (rg.delay || 0)) / 1000;
      if (rage < 0) continue;
      p = rage / rg.ttl;
      if (p >= 1) { this.rings.splice(i, 1); continue; }
      var rad = lerp(rg.r0, rg.r1, easeOutQuart(p));
      var al = (1 - p) * (1 - p) * 0.85;
      f.globalAlpha = al;
      f.strokeStyle = rg.warm ? 'rgba(255,238,205,1)' : 'rgba(190,170,255,1)';
      f.lineWidth = rg.w * (1 - p * 0.7);
      f.beginPath(); f.arc(rg.x, rg.y, rad, 0, 6.2832); f.stroke();
      if (p < 0.5) {
        f.globalAlpha = al * 0.35;
        f.lineWidth = rg.w * 3.2 * (1 - p);
        f.beginPath(); f.arc(rg.x, rg.y, rad * 0.985, 0, 6.2832); f.stroke();
      }
    }
    /* 불티 */
    for (i = this.sparks.length - 1; i >= 0; i--) {
      var sp2 = this.sparks[i];
      var sage = (t - (sp2.born || 0)) / 1000;
      if (sage > sp2.ttl) { this.sparks.splice(i, 1); continue; }
      sp2.vy += sp2.g * dt;
      sp2.vx *= 0.985; sp2.vy *= 0.985;
      sp2.x += sp2.vx * dt; sp2.y += sp2.vy * dt;
      p = sage / sp2.ttl;
      f.globalAlpha = (1 - p) * 0.9;
      f.strokeStyle = sp2.warm ? 'rgba(255,' + Math.round(200 + 40 * (1 - p)) + ',150,1)' : 'rgba(190,200,255,1)';
      f.lineWidth = sp2.r * (1 - p * 0.6);
      f.beginPath();
      f.moveTo(sp2.x, sp2.y);
      f.lineTo(sp2.x - sp2.vx * 0.016, sp2.y - sp2.vy * 0.016);
      f.stroke();
    }
    /* 별가루 — 포스터에서 천천히 떠오름 */
    if ((phase === 'poster' || phase === 'reveal') && !lite) {
      for (i = 0; i < this.sparkles.length; i++) {
        var k = this.sparkles[i];
        k.life += dt;
        if (k.life > k.ttl) {
          k.life = 0; k.ttl = 2.4 + Math.random() * 2.6;
          k.x = Math.random() * this.w; k.y = this.h + 12;
        }
        k.x += k.vx * dt * 60; k.y += k.vy * dt * 60;
        var u = k.life / k.ttl;
        var alpha = Math.sin(Math.PI * u) * k.max;
        f.globalAlpha = alpha;
        f.fillStyle = '#ffeccd';
        f.beginPath(); f.arc(k.x, k.y, k.r, 0, 6.2832); f.fill();
      }
    }
    f.restore();
    f.globalAlpha = 1;
    b.globalAlpha = 1;
  };
  Fx.prototype.destroy = function () {
    try { this.back.remove(); this.front.remove(); } catch (e) {}
  };

  /* ── 카메라 ──────────────────────────────────────────────────────────── */
  function cameraAt(t, w, h) {
    var c = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, s: 1, shake: 0 };
    var u, e;
    if (t < T.cut1) {
      c.s = lerp(1.0, 1.03, easeOutCubic(seg(t, 0, T.cut1)));
      c.rz = lerp(-1.4, -0.4, seg(t, 0, T.cut1));
      return c;
    }
    if (t < T.charge) {
      /* 1막 — 컷마다 다른 패닝 · 틸트 · 더치 앵글, 전체적으로는 서서히 밀고 들어감 */
      e = seg(t, T.cut1, T.charge);
      c.s = 1.03 + 0.20 * (e * e * (3 - 2 * e));
      if (t < T.cut2) {
        u = seg(t, T.cut1, T.cut2);
        c.x = lerp(-0.030, 0.020, easeOutCubic(u)) * w;
        c.y = lerp(-0.016, 0.012, u) * h;
        c.rz = lerp(-2.9, -1.0, u);
        c.ry = lerp(-6.5, 4.5, u);
        c.rx = lerp(2.2, -1.4, u);
        c.z = lerp(-40, 70, u);
      } else if (t < T.cut3) {
        u = seg(t, T.cut2, T.cut3);
        c.x = lerp(0.034, -0.026, easeOutCubic(u)) * w;
        c.y = lerp(0.020, -0.014, u) * h;
        c.rz = lerp(3.0, 1.1, u);
        c.ry = lerp(7.5, -5.5, u);
        c.rx = lerp(-2.0, 1.6, u);
        c.z = lerp(-30, 60, u);
      } else {
        u = seg(t, T.cut3, T.charge);
        c.x = lerp(-0.020, 0.010, easeOutCubic(u)) * w;
        c.y = lerp(0.014, -0.006, u) * h;
        c.rz = lerp(-2.0, -0.2, u);
        c.ry = lerp(-4.5, 2.0, u);
        c.rx = lerp(1.2, -0.6, u);
        c.z = lerp(-20, 90, u);
      }
      return c;
    }
    if (t < T.rupture) {
      /* 2막 — 강한 줌인 + 고조되는 진동 */
      u = seg(t, T.charge, T.rupture);
      c.s = lerp(1.23, 2.02, easeInQuart(u));
      c.rz = lerp(-0.2, 0.4, u);
      c.rx = lerp(-0.6, 4.2, u);
      c.z = lerp(90, 320, u);
      c.shake = lerp(0, 9, Math.pow(u, 1.7));
      return c;
    }
    if (t < T.impact) {
      /* 균열 폭발 160ms — 화면이 빨려 들어갔다가 */
      u = seg(t, T.rupture, T.impact);
      c.s = lerp(2.02, 2.55, easeInQuart(u));
      c.rx = lerp(4.2, 0, u);
      c.z = 320;
      c.shake = lerp(9, 17, u);
      return c;
    }
    if (t < T.impact + 150) {
      /* 스냅 줌아웃 — 한 프레임짜리 트레일러 펀치 */
      u = seg(t, T.impact, T.impact + 150);
      c.s = lerp(2.55, 0.88, easeOutQuart(u));
      c.rz = lerp(0.6, -1.2, u);
      c.rx = lerp(0, -3.4, u);
      c.shake = 30 * (1 - u * 0.55);
      return c;
    }
    if (t < T.poster) {
      u = seg(t, T.impact + 150, T.poster);
      c.s = lerp(0.88, 1.0, easeOutCubic(u));
      c.rz = lerp(-1.2, 0, easeOutCubic(u));
      c.rx = lerp(-3.4, 0, easeOutCubic(u));
      c.shake = lerp(13, 1.4, easeOutCubic(u));
      return c;
    }
    /* 4막 — 숨 쉬듯 부유하는 드리프트 */
    var d = t - T.poster;
    c.s = 1 + 0.013 * Math.sin(d * 0.00082);
    c.x = 11 * Math.sin(d * 0.00047) ;
    c.y = 7 * Math.cos(d * 0.00039);
    c.ry = 3.2 * Math.sin(d * 0.00031);
    c.rx = -1.4 + 1.3 * Math.sin(d * 0.00043 + 1.1);
    c.rz = 0.5 * Math.sin(d * 0.00027);
    c.shake = 0.7;
    return c;
  }

  /* ── 티저 컷별 이미지 워크 (부분 크롭 → 패닝 · 줌) ───────────────────── */
  var SHOT_MOTION = [
    { s0: 1.86, s1: 2.06, x0: -24, x1: 10, y0: -20, y1: -6, r0: -1.6, r1: 0.8, oy: '24%', blur: 3.0 },
    { s0: 1.72, s1: 1.90, x0: 20, x1: -16, y0: 18, y1: 6, r0: 1.9, r1: -0.9, oy: '74%', blur: 2.6 },
    { s0: 1.26, s1: 1.10, x0: -5, x1: 3, y0: 5, y1: 0, r0: -1.0, r1: 0.2, oy: '50%', blur: 1.4, wide: true }
  ];

  /* ── 메인 재생 함수 ──────────────────────────────────────────────────── */
  var current = null;

  function play(opts) {
    var o = opts || {};
    var root = o.root;
    if (!root) return null;
    var cards = (o.cards || []).filter(Boolean).slice(0, 2);
    if (!cards.length) return null;
    var isDouble = cards.length > 1;
    var sound = window.Sound || null;
    var fired = {};
    var raf = 0, t0 = 0, elapsed = 0, running = true, done = false;
    var shown = false;

    root.classList.add('pv2-root');
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', '신규 픽업 쇼케이스');
    if (isDouble) root.classList.add('is-double');

    /* ① 뼈대 */
    var stage = document.createElement('div');
    stage.className = 'pv2-stage';
    var herobox = document.createElement('div');
    herobox.className = 'pv2-herobox';
    stage.appendChild(herobox);

    /* ② 타이포 */
    var typo = document.createElement('div');
    typo.className = 'pv2-typo';
    var topCard = cards[0];
    function uniq(list) {
      var out = [];
      list.forEach(function (v) { if (v && out.indexOf(v) < 0) out.push(v); });
      return out;
    }
    var gradeTxt = uniq(cards.map(function (c) { return c.grade || ''; })).join(' / ');
    var kindBits = ['NEW PICK-UP'];
    var elems = uniq(cards.map(function (c) { return c.elementLabel || ''; }));
    var poss = uniq(cards.map(function (c) { return c.positionLabel || ''; }));
    if (elems.length) kindBits.push(elems.join(' · '));
    if (poss.length) kindBits.push(poss.join(' · '));
    var nameHtml = cards.map(function (c, i) {
      return '<b' + (isDouble ? ' class="b' + i + '"' : '') + '>' + esc(c.name || '') + '</b>';
    }).join(isDouble ? '<br>' : '');
    var subHtml = cards.map(function (c) { return c.title ? esc(c.title) : ''; }).filter(Boolean).join(' · ');
    typo.innerHTML =
      '<div class="pv2-metaline">' +
        (gradeTxt ? '<span class="pv2-grade">' + esc(gradeTxt) + '</span>' : '') +
        '<span class="pv2-kind"><i></i>' + esc(kindBits.join(' · ')) + '<i></i></span>' +
      '</div>' +
      '<h2 class="pv2-name">' + nameHtml + '</h2>' +
      (subHtml ? '<p class="pv2-sub">' + subHtml + '</p>' : '') +
      (topCard.skill ? '<em class="pv2-skill">' + esc(topCard.skill) + '</em>' : '');
    stage.appendChild(typo);

    /* ③ 액션 */
    var actions = document.createElement('div');
    actions.className = 'pv2-actions';
    actions.innerHTML =
      '<button class="pv2-go" type="button" data-pv2="warp">✦ 지금 도약(워프)하러 가기 →</button>' +
      '<button class="pv2-home" type="button" data-pv2="home">홈으로</button>';

    /* ④ 캔버스 · 셰이더 요소 */
    var cam = document.createElement('div');
    cam.className = 'pv2-cam';
    cam.innerHTML =
      '<div class="pv2-lay pv2-sky" aria-hidden="true">' +
        '<i class="pv2-neb n1"></i><i class="pv2-neb n2"></i><i class="pv2-neb n3"></i><i class="pv2-grid"></i>' +
      '</div>' +
      '<div class="pv2-rings" aria-hidden="true">' +
        '<i class="pv2-ring r1"></i><i class="pv2-ring r2"></i><i class="pv2-ring r3"></i><i class="pv2-ring rune"></i>' +
      '</div>' +
      '<div class="pv2-shots pv2-lay" aria-hidden="true"></div>' +
      '<div class="pv2-core" aria-hidden="true"><i class="pv2-core-halo"></i><i class="pv2-core-flare"></i><i class="pv2-core-rot"></i><i class="pv2-core-dot"></i></div>' +
      '<div class="pv2-hero"></div>';
    var wash = document.createElement('div');
    wash.className = 'pv2-wash';
    wash.setAttribute('aria-hidden', 'true');
    var bars = document.createElement('div');
    bars.className = 'pv2-bars';
    bars.innerHTML = '<i class="top"></i><i class="bot"></i>';
    var grain = document.createElement('div');
    grain.className = 'pv2-grain';
    var flash = document.createElement('div');
    flash.className = 'pv2-flash';
    var skip = document.createElement('button');
    skip.className = 'pv2-skip';
    skip.type = 'button';
    skip.textContent = '건너뛰기 ▶▶';

    root.appendChild(wash);
    root.appendChild(bars);
    root.appendChild(cam);
    root.appendChild(grain);
    root.appendChild(flash);
    root.appendChild(stage);
    root.appendChild(actions);
    root.appendChild(skip);
    if (o.preview) {
      var ptag = document.createElement('p');
      ptag.className = 'pv2-preview-tag';
      ptag.textContent = '관리자 미리보기';
      root.appendChild(ptag);
    }

    var fx = new Fx(root);
    var washEl = wash;
    var skyEl = cam.querySelector('.pv2-sky');
    var ringsEl = cam.querySelector('.pv2-rings');
    var rings = [].slice.call(ringsEl.querySelectorAll('.pv2-ring'));
    var coreEl = cam.querySelector('.pv2-core');
    var coreHalo = cam.querySelector('.pv2-core-halo');
    var coreRot = cam.querySelector('.pv2-core-rot');
    var coreFlare = cam.querySelector('.pv2-core-flare');
    var coreDot = cam.querySelector('.pv2-core-dot');
    var shotsEl = cam.querySelector('.pv2-shots');
    var heroEl = cam.querySelector('.pv2-hero');

    /* ⑤ 배경 워시 · 티저 컷 — 카드 아트 */
    var artUrl = '';
    for (var ci = 0; ci < cards.length; ci++) {
      if (cards[ci].img && cards[ci].mediaType !== 'video') { artUrl = cards[ci].img; break; }
    }
    if (artUrl) {
      washEl.style.backgroundImage = 'url("' + artUrl.replace(/"/g, '\\"') + '")';
    }
    var shots = [];
    SHOT_MOTION.forEach(function (mo, idx) {
      var card = idx === 2 && isDouble ? cards[1] : cards[0];
      var shot = document.createElement('div');
      shot.className = 'pv2-shot';
      var media;
      if (card.mediaType === 'video' && card.img) {
        media = document.createElement('video');
        media.src = card.img;
        media.muted = true; media.loop = true; media.playsInline = true;
        media.setAttribute('muted', ''); media.setAttribute('playsinline', '');
        try { media.play().catch(function () {}); } catch (e) {}
      } else {
        media = document.createElement('img');
        media.src = card.img || '';
        media.alt = '';
        media.decoding = 'async';
      }
      media.className = 'pv2-shot-media';
      media.style.objectPosition = '50% ' + mo.oy;
      /* 마지막 컷은 조금 넓게 — 아트 전체 윤곽이 보이도록 (2배 크롭에서 1.3배로) */
      if (mo.wide) {
        media.style.width = '132%'; media.style.height = '132%';
        media.style.left = '-16%'; media.style.top = '-16%';
      }
      media.style.filter = 'blur(' + mo.blur + 'px) brightness(1.02) saturate(1.12) contrast(1.03)';
      shot.appendChild(media);
      var scrim = document.createElement('i');
      scrim.className = 'pv2-scrim';
      shot.appendChild(scrim);
      var scan = document.createElement('i');
      scan.className = 'pv2-scan';
      shot.appendChild(scan);
      var streak = document.createElement('i');
      streak.className = 'pv2-streak';
      shot.appendChild(streak);
      var tag = document.createElement('span');
      tag.className = 'pv2-shot-tag';
      tag.innerHTML = '<b>TEASER 0' + (idx + 1) + '</b><s></s><em>' + esc((card.name || '').slice(0, 14)) + '</em>';
      shot.appendChild(tag);
      var c1 = document.createElement('i'); c1.className = 'pv2-corner tl';
      var c2 = document.createElement('i'); c2.className = 'pv2-corner br';
      shot.appendChild(c1); shot.appendChild(c2);
      shotsEl.appendChild(shot);
      shots.push({ el: shot, media: media, mo: mo });
    });

    /* ⑥ 3D 카드 */
    var wraps = [];
    cards.forEach(function (card, i) {
      var wrap = document.createElement('div');
      wrap.className = 'pv2-cardwrap';
      var glow = document.createElement('i'); glow.className = 'pv2-cardglow';
      var ring = document.createElement('i'); ring.className = 'pv2-cardring';
      wrap.appendChild(glow);
      wrap.appendChild(ring);
      var cardEl = null;
      try { cardEl = o.renderCard ? o.renderCard(card, i) : null; } catch (e) { cardEl = null; }
      if (cardEl) {
        cardEl.classList.add('pv2-cardel');
        wrap.appendChild(cardEl);
      } else {
        var img = document.createElement('img');
        img.src = card.img || '';
        img.style.cssText = 'width:100%;height:100%;object-fit:cover;border-radius:22px';
        wrap.appendChild(img);
      }
      var beam = document.createElement('i'); beam.className = 'pv2-cardbeam';
      wrap.appendChild(beam);
      heroEl.appendChild(wrap);
      wraps.push({ wrap: wrap, glow: glow, ring: ring });
    });

    /* ⑦ 레이아웃 — 남은 공간에 카드가 꼭 맞게 (세로/가로 모두) */
    function layout() {
      /* 남은 높이 = 무대 높이 - 타이포 높이 - 간격 · 여백 → 그 안에 카드가 꼭 맞게 */
      var stg = stage, cs = null;
      try { cs = getComputedStyle(stg); } catch (e) { cs = null; }
      var padT = cs ? (parseFloat(cs.paddingTop) || 0) : 0;
      var padB = cs ? (parseFloat(cs.paddingBottom) || 0) : 0;
      var colGap = cs ? (parseFloat(cs.rowGap) || 0) : 0;
      var typoH = typo.offsetHeight || 0;
      var availH = Math.max(140, stg.clientHeight - padT - padB - typoH - colGap);
      var bw = Math.max(120, herobox.clientWidth || stg.clientWidth - 28);
      var bh = availH;
      var gap = isDouble ? Math.max(8, Math.min(26, bw * 0.028)) : 0;
      var hCard, wCard;
      var bhFit = Math.max(120, bh - 26);   // 3D 회전으로 카드가 살짝 커져도 타이포와 겹치지 않게
      if (isDouble) {
        wCard = Math.min((bw - gap) / 2, bhFit * 0.75);
        hCard = wCard / 0.75;
      } else {
        hCard = Math.min(bhFit, bw / 0.75);
        wCard = hCard * 0.75;
      }
      herobox.style.height = Math.round(hCard) + 'px';
      var box = herobox.getBoundingClientRect();
      heroEl.style.left = box.left + 'px';
      heroEl.style.top = box.top + 'px';
      heroEl.style.width = bw + 'px';
      heroEl.style.height = Math.round(hCard) + 'px';
      heroEl.style.gap = gap + 'px';
      wraps.forEach(function (w) {
        w.wrap.style.width = wCard + 'px';
        w.wrap.style.height = hCard + 'px';
      });
      impl.heroW = wCard; impl.heroH = hCard;
    }

    var impl = {};

    /* ⑧ 큐 — 화면과 같은 순간에 클래스 · 사운드 */
    var CUES = [
      { at: 0, key: 'open', cls: 'is-open' },
      { at: T.cut1, key: 'cut1', fn: cutFlash },
      { at: T.cut2, key: 'cut2', fn: cutFlash },
      { at: T.cut3, key: 'cut3', fn: cutFlash },
      { at: T.charge, key: 'charge', cls: 'is-charge' },
      { at: 2760, key: 'charge2' },
      { at: T.rupture, key: 'rupture', cls: 'is-rupture', fn: function () { flashOnce(); fx.crack(fx.w / 2, fx.h * 0.47, t); } },
      { at: T.impact, key: 'impact', cls: 'is-impact', fn: function () {
        flashOnce();
        fx.burst(fx.w / 2, fx.h * 0.47, 1, t);
        root.classList.add('is-reveal');
      } },
      { at: T.poster, key: 'poster', cls: 'is-poster' },
      { at: T.grade, key: 'grade', cls: 'is-post-meta' },
      { at: T.name, key: 'name', cls: 'is-post-name' },
      { at: T.sub, key: 'sub', cls: 'is-post-sub' },
      { at: T.skill, key: 'skill', cls: 'is-post-skill', fn: function () { if (!topCard.skill) return; } },
      { at: T.cta, key: 'cta', fn: showActions }
    ];
    function cutFlash() {
      flash.classList.remove('is-cut');
      void flash.offsetWidth;
      flash.classList.add('is-cut');
    }
    function flashOnce() {
      flash.classList.remove('is-hit');
      void flash.offsetWidth;
      flash.classList.add('is-hit');
    }
    function showActions() {
      shown = true;
      actions.classList.add('is-on');
    }

    /* ⑨ 프레임 루프 */
    var last = 0;
    function step(t) {
      elapsed = t;
      var dt = last ? Math.min(0.05, (t - last) / 1000) : 0.016;
      last = t;
      var i, e, u, p;

      /* 큐 */
      for (i = 0; i < CUES.length; i++) {
        var q = CUES[i];
        if (fired[q.key] || t < q.at) continue;
        fired[q.key] = true;
        if (q.cls) root.classList.add(q.cls);
        if (q.fn) { try { q.fn(); } catch (err) {} }
        if (sound && sound.pv && sound.pv.cue) { try { sound.pv.cue(q.key); } catch (err) {} }
      }

      /* 카메라 */
      var cam0 = cameraAt(t, fx.w, fx.h);
      var amp = reduceMotion ? cam0.shake * 0.15 : cam0.shake;
      var shx = amp * wob(t * 0.09, 0.011, 0.023, 0.047);
      var shy = amp * wob(t * 0.09 + 40, 0.013, 0.029, 0.041);
      var shz = amp * 0.055 * wob(t * 0.09 + 90, 0.017, 0.031, 0.053);
      cam.style.transform =
        'perspective(1200px) translate3d(' + (cam0.x + shx).toFixed(2) + 'px,' + (cam0.y + shy).toFixed(2) + 'px,' + cam0.z.toFixed(1) + 'px)' +
        ' rotateX(' + (cam0.rx + shz).toFixed(3) + 'deg)' +
        ' rotateY(' + cam0.ry.toFixed(3) + 'deg)' +
        ' rotateZ(' + (cam0.rz + shz * 0.6).toFixed(3) + 'deg)' +
        ' scale(' + cam0.s.toFixed(4) + ')';

      /* 배경 레이어 패럴랙스 */
      washEl.style.transform = 'translate3d(' + (cam0.x * 0.16).toFixed(2) + 'px,' + (cam0.y * 0.16).toFixed(2) + 'px,0) scale(' + (1.05 + (cam0.s - 1) * 0.06).toFixed(3) + ')';
      skyEl.style.transform = 'translate3d(' + (cam0.x * 0.34).toFixed(2) + 'px,' + (cam0.y * 0.34).toFixed(2) + 'px,0)';
      washEl.style.opacity = t < T.charge ? '0.26' : (t < T.impact ? '0.58' : '0.22');

      /* 워시 색이 2막에서 뜨겁게 */
      if (t >= T.charge && t < T.impact) {
        var cu = seg(t, T.charge, T.rupture);
        flash.style.opacity = '0';
        coreHalo.style.opacity = (0.25 + cu * 0.75).toFixed(3);
        coreHalo.style.transform = 'scale(' + (0.25 + cu * 0.85).toFixed(3) + ')';
        coreRot.style.opacity = (cu * 0.9).toFixed(3);
        coreRot.style.transform = 'rotate(' + (t * 0.09).toFixed(1) + 'deg) scale(' + (0.5 + cu * 0.8).toFixed(3) + ')';
        coreDot.style.opacity = (0.4 + cu * 0.6).toFixed(3);
        coreDot.style.transform = 'scale(' + (1 + cu * 2.4).toFixed(2) + ')';
        if (coreFlare) {
          coreFlare.style.opacity = (0.12 + cu * 0.88).toFixed(3);
          coreFlare.style.transform = 'scale(' + (0.35 + cu * 1.35).toFixed(3) + ') rotate(' + (cu * 22).toFixed(1) + 'deg)';
        }
      } else if (t >= T.charge - 1) {
        /* 클라이맥스 이후 코어는 폭발적으로 사라짐 */
        var fu = seg(t, T.impact, T.impact + 420);
        coreHalo.style.opacity = (1 - fu).toFixed(3);
        coreHalo.style.transform = 'scale(' + (1.1 + fu * 1.6).toFixed(3) + ')';
        coreRot.style.opacity = (0.9 * (1 - fu)).toFixed(3);
        coreDot.style.opacity = (1 - fu).toFixed(3);
        coreDot.style.transform = 'scale(' + (3.4 + fu * 6).toFixed(2) + ')';
        if (coreFlare) {
          coreFlare.style.opacity = (0.9 * (1 - fu)).toFixed(3);
          coreFlare.style.transform = 'scale(' + (1.7 + fu * 3).toFixed(2) + ')';
        }
      }
      fx.chargeProg = seg(t, T.charge + 200, T.rupture);

      /* 마법진 링 — 2막에서 원근 회전, 클라이맥스에서 퍼지며 사라짐 */
      if (t >= T.charge - 260) {
        var ru = seg(t, T.charge - 260, T.rupture + 120);
        var rOut = seg(t, T.impact, T.impact + 620);
        for (i = 0; i < rings.length; i++) {
          var base = rings[i];
          var size = [46, 68, 92, 106][i] * Math.min(fx.w, fx.h) / 100;
          var spin = t * (i === 3 ? 0.012 : (0.028 + i * 0.014)) * (i % 2 ? -1 : 1);
          var tilt = 70 + Math.sin(t * 0.0009 + i) * 6;
          base.style.width = size + 'px';
          base.style.height = size + 'px';
          base.style.marginLeft = (-size / 2) + 'px';
          base.style.marginTop = (-size / 2) + 'px';
          base.style.opacity = (ru * (i === 3 ? 0.85 : 0.7) * (1 - rOut)).toFixed(3);
          base.style.transform =
            'rotateX(' + tilt.toFixed(2) + 'deg) rotateZ(' + spin.toFixed(2) + 'deg)' +
            ' scale(' + (0.55 + ru * 0.55 + rOut * 0.9).toFixed(3) + ')';
        }
        ringsEl.style.opacity = '1';
      }

      /* 티저 컷 — 하드 컷 + 각 컷의 패닝/줌 */
      var cutIdx = t < T.cut2 ? 0 : (t < T.cut3 ? 1 : 2);
      var inTeaser = t >= T.cut1 && t < T.charge;
      for (i = 0; i < shots.length; i++) {
        var s = shots[i];
        var on = inTeaser && i === cutIdx;
        s.el.style.opacity = on ? '1' : '0';
        if (!on) continue;
        var span = i === 0 ? [T.cut1, T.cut2] : i === 1 ? [T.cut2, T.cut3] : [T.cut3, T.charge];
        var su = seg(t, span[0], span[1]);
        var mo = s.mo;
        s.media.style.transform =
          'translate3d(' + lerp(mo.x0, mo.x1, easeInOutSine(su)).toFixed(2) + '%,' + lerp(mo.y0, mo.y1, easeInOutSine(su)).toFixed(2) + '%,0)';
        /* 필터는 컷마다 한 번만 (매 프레임 filter 변경은 래스터를 다시 그립니다) */
      }
      shotsEl.style.opacity = inTeaser ? '1' : (seg(t, T.charge, T.charge + 320) < 1 ? (1 - seg(t, T.charge, T.charge + 320)).toFixed(3) : '0');

      /* 3D 카드 — 날아와 안착한 뒤 부유 */
      if (t >= T.impact) {
        heroEl.style.opacity = '1';
        var lu = seg(t, T.impact, T.impact + 640);
        var back = easeOutBack(lu, 1.25);
        var drift = Math.max(0, t - (T.impact + 640));
        for (i = 0; i < wraps.length; i++) {
          var side = isDouble ? (i === 0 ? -1 : 1) : 1;
          var baseRy = isDouble ? side * 7 : 0;
          var ry = lerp(isDouble ? side * 34 : 0, baseRy, back) + Math.sin(drift * 0.0009 + i * 1.7) * 3.4;
          var rx = lerp(-9, 0, back) + Math.cos(drift * 0.0011 + i) * 1.5 - 1.2;
          var rz = lerp(isDouble ? side * 4 : 0, 0, back) + Math.sin(drift * 0.0007 + i) * 0.9;
          var sc2 = lerp(1.30, 1, back) + Math.sin(drift * 0.00082 + i) * 0.008;
          var yy = lerp(38, 0, back) + Math.sin(drift * 0.0016 + i * 2.1) * 5;
          var zz = lerp(-460, 0, back);
          wraps[i].wrap.style.transform =
            'translate3d(0,' + yy.toFixed(2) + 'px,' + zz.toFixed(1) + 'px)' +
            ' rotateY(' + ry.toFixed(2) + 'deg) rotateX(' + rx.toFixed(2) + 'deg) rotateZ(' + rz.toFixed(2) + 'deg)' +
            ' scale(' + sc2.toFixed(4) + ')';
          wraps[i].wrap.style.opacity = seg(t, T.impact, T.impact + 55).toFixed(3);
          /* 안착 충격 링 */
          var rr = seg(t, T.impact + 120, T.impact + 900);
          wraps[i].ring.style.opacity = (rr > 0 && rr < 1) ? (0.9 * (1 - rr)).toFixed(3) : '0';
          wraps[i].ring.style.transform = 'scale(' + (1 + rr * 0.5).toFixed(3) + ')';
        }
        /* 타이포도 임팩트에 맞춰 살짝 흔들림 */
        var ta = (t < T.impact + 520) ? 7 * Math.exp(-(t - T.impact) / 170) : 0;
        typo.style.transform = 'translate3d(' + (ta * wob(t * 0.12, 0.02, 0.037, 0.061)).toFixed(2) + 'px,' + (ta * 0.7 * wob(t * 0.12 + 30, 0.019, 0.041, 0.057)).toFixed(2) + 'px,0)';
      }

      /* 입자 */
      var phase = t < T.charge ? 'teaser' : (t < T.impact ? 'charge' : (t < T.poster ? 'reveal' : 'poster'));
      fx.step(dt, t, cam0, phase);

      if (impl._pauseAt != null && t >= impl._pauseAt) {
        running = false;
        impl._pausedAt = (window.performance && performance.now) ? performance.now() : 0;
        if (raf) cancelAnimationFrame(raf);
        raf = 0;
        return;
      }
      if (!done && t > T.end + 2600) {
        done = true;
        running = false;
        if (raf) cancelAnimationFrame(raf);
        raf = 0;
      }
    }

    /* 성능 자동 감지 — 첫 1.6초 실측 fps 가 낮으면 라이트 모드로 내립니다 */
    var fpsN = 0, fpsT = 0;
    function frame(now) {
      if (!running) return;
      if (!t0) t0 = now;
      var el2 = now - t0;
      fpsN++;
      if (!fpsT) fpsT = now;
      if (!impl.lite && el2 > 400 && el2 < 2100 && now - fpsT > 520) {
        var fps = fpsN / ((now - fpsT) / 1000);
        fpsN = 0; fpsT = now;
        if (fps < 42) {
          impl.lite = true;
          root.classList.add('pv2-lite');
          try { fx.lite = true; } catch (e) {}
        }
      }
      step(el2);
      raf = requestAnimationFrame(frame);
    }

    /* ⑩ 버튼 · 스킵 */
    function onClick(ev) {
      var btn = ev.target && ev.target.closest ? ev.target.closest('[data-pv2]') : null;
      if (!btn) return;
      ev.preventDefault();
      ev.stopPropagation();
      var k = btn.getAttribute('data-pv2');
      if (sound && sound.ui) { try { sound.ui('tap'); } catch (e) {} }
      if (k === 'warp') { if (o.onWarp) o.onWarp(); return; }
      if (k === 'home') { if (o.onHome) o.onHome(); return; }
    }
    actions.addEventListener('click', onClick);
    skip.addEventListener('click', function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      if (sound && sound.ui) { try { sound.ui('tap'); } catch (e) {} }
      finish();
    });

    /* ⑪ 건너뛰기 → 최종 포스터로 즉시 */
    function finish() {
      fired = {};
      Object.keys(T).forEach(function () {});
      CUES.forEach(function (q) { fired[q.key] = true; });
      root.classList.add('is-open', 'is-charge', 'is-rupture', 'is-impact', 'is-reveal', 'is-poster', 'is-post-meta', 'is-post-name', 'is-post-sub', 'is-post-skill');
      shotsEl.style.opacity = '0';
      shots.forEach(function (s) { s.el.style.opacity = '0'; });
      heroEl.style.opacity = '1';
      wraps.forEach(function (w) {
        w.wrap.style.transform = 'translate3d(0,0,0) rotateY(' + (isDouble ? (w === wraps[0] ? -7 : 7) : 0) + 'deg) rotateX(-1.2deg) scale(1)';
        w.wrap.style.opacity = '1';
        w.ring.style.opacity = '0';
      });
      coreHalo.style.opacity = '0';
      coreDot.style.opacity = '0';
      if (coreFlare) coreFlare.style.opacity = '0';
      coreRot.style.opacity = '0';
      ringsEl.style.opacity = '0';
      typo.style.transform = 'none';
      cam.style.transform = 'perspective(1200px) translate3d(0,0,0) rotateX(-1.2deg) rotateY(0) rotateZ(0) scale(1)';
      showActions();
      running = false;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      if (sound && sound.pv) {
        try { sound.pv.cue('skip'); } catch (e) {}
        try { sound.pv.stop(0.35); } catch (e) {}
      }
      fx.destroy();
    }

    function destroy() {
      running = false;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      try { fx.destroy(); } catch (e) {}
      if (sound && sound.pv && sound.pv.stop) { try { sound.pv.stop(0.3); } catch (e) {} }
      current = null;
    }

    /* ⑫ 시작 */
    layout();
    var onResize = function () { try { layout(); fx.resize(); } catch (e) {} };
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);

    if (sound && sound.pv && sound.pv.start) { try { sound.pv.start({ double: isDouble }); } catch (e) {} }
    root.classList.add('is-open');
    t0 = 0;
    raf = requestAnimationFrame(frame);
    impl.skip = finish;
    impl.destroy = function () {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
      destroy();
    };
    impl.root = root;
    impl.isDone = function () { return shown; };
    impl.layout = layout;
    impl.now = function () { return elapsed; };
    /* 검증용 — 지정 시점의 프레임을 고정해 그립니다 (스크린샷 · 영상 비교용) */
    impl.pauseAt = function (at) { impl._pauseAt = at; return true; };
    impl.isPaused = function () { return !running; };
    impl.resume = function () {
      impl._pauseAt = null;
      if (running) return;
      /* 멈춰 있던 시간만큼 타임라인 기준점을 뒤로 밀어 이어서 재생 */
      if (impl._pausedAt) {
        var gap = ((window.performance && performance.now) ? performance.now() : 0) - impl._pausedAt;
        if (gap > 0 && gap < 600000) t0 += gap;
        impl._pausedAt = 0;
      }
      running = true; last = 0;
      raf = requestAnimationFrame(frame);
    };
    impl.freeze = function (at) {
      running = false;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      last = 0;
      step(at == null ? 0 : at);
      return elapsed;
    };
    current = impl;
    return impl;
  }

  window.NebulaPv = {
    play: play,
    isPlaying: function () { return !!current; },
    now: function () { return current ? current.now() : -1; },
    /* 검증용 — 시점 고정 */
    freeze: function (t) { return current ? current.freeze(t) : -1; },
    pauseAt: function (t) { return current ? current.pauseAt(t) : false; },
    isPaused: function () { return current ? current.isPaused() : true; },
    resume: function () { if (current) current.resume(); },
    timing: T
  };
})();
