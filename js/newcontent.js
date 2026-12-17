/* =============================================================================
 *  js/newcontent.js  ·  신규 4대 콘텐츠 (관리자 전용 프리뷰 → 전체 공개 플래그)
 * -----------------------------------------------------------------------------
 *  1. 성운의 심연   (abyss)         — 격주 시즌 · 12층 타워 · 별 평가 · 리더보드
 *  2. 속성 & 약점 격파 (weaknessBreak) — 7속성 · 적 약점 · 강인성 · 격파
 *  3. 칭호 & 테두리 (titlesFrames)   — 해금형 칭호 · 프로필 테두리
 *  4. 번개 품앗이 + 주말 월드 보스 (coopAndGift)
 *
 *  · 기능 플래그: /gacha/config/featureFlags  { abyss, weaknessBreak, titlesFrames, coopAndGift }
 *    기본값은 모두 false — 관리자(Singmingee)이거나 플래그가 true 일 때만 노출됩니다.
 *  · 의존: window.GachaBattleBridge · window.GachaTeamBattle · window.GachaFB
 * ========================================================================== */
(function (global) {
  'use strict';

  var FLAG_KEYS = ['abyss', 'weaknessBreak', 'titlesFrames', 'coopAndGift'];
  var FLAG_META = {
    abyss: { name: '성운의 심연', sub: '격주 리셋 12층 엔드게임 · 별 평가 · 심연 리더보드', ico: function () { return ico('swirl'); } },
    weaknessBreak: { name: '속성 & 약점 격파', sub: '7속성 배지 · 적 약점 · 강인성 게이지 · 약점 격파', ico: function () { return ico('bolt'); } },
    titlesFrames: { name: '칭호 & 프로필 테두리', sub: '해금형 칭호 10종 · 프로필 아바타 테두리 6종', ico: function () { return ico('medal'); } },
    coopAndGift: { name: '번개 품앗이 + 주말 월드 보스', sub: '친구 번개 +5 선물 · 협동 월드 보스 누적 딜', ico: function () { return ico('stamina'); } }
  };
  var FLAGS = { abyss: false, weaknessBreak: false, titlesFrames: false, coopAndGift: false };
  var flagsLoaded = false, flagsLoading = null;

  function BR() { return global.GachaBattleBridge || null; }
  function FB() { return global.GachaFB || null; }
  function isAdmin() {
    try { return !!(global.GachaBattleBridge && GachaBattleBridge.me && GachaBattleBridge.me() && /^singmingee$/i.test(GachaBattleBridge.me().id || '')); }
    catch (e) { return false; }
  }
  function flagOn(key) { return FLAGS[key] === true; }
  function isEnabled(key) { return isAdmin() || flagOn(key); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmt(n) { try { return Number(n || 0).toLocaleString('ko-KR'); } catch (e) { return String(n || 0); } }
  function two(n) { return (n < 10 ? '0' : '') + n; }
  function hash(s) { var h = 2166136261, str = String(s || ''); for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

  /* ── KST 날짜 키 ──────────────────────────────────────────────────────── */
  function kstDayKey(ts) {
    var d = new Date((ts == null ? Date.now() : ts) + 9 * 3600 * 1000);
    return d.getUTCFullYear() + '-' + two(d.getUTCMonth() + 1) + '-' + two(d.getUTCDate());
  }
  function kstDow(ts) {
    var d = new Date((ts == null ? Date.now() : ts) + 9 * 3600 * 1000);
    return d.getUTCDay();   // 0=일, 6=토
  }
  function isWeekendKst(ts) { var w = kstDow(ts); return w === 0 || w === 6; }
  function fmtLeft(ms) {
    var t = Math.max(0, Math.floor(ms / 1000));
    var d = Math.floor(t / 86400), h = Math.floor((t % 86400) / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
    if (d > 0) return d + '일 ' + two(h) + '시간 ' + two(m) + '분';
    if (h > 0) return h + '시간 ' + two(m) + '분 ' + two(s) + '초';
    return m + '분 ' + two(s) + '초';
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  🔐 기능 플래그 (/gacha/config/featureFlags)
   * ==================================================================== */
  function normFlags(raw) {
    var out = { abyss: false, weaknessBreak: false, titlesFrames: false, coopAndGift: false };
    if (raw && typeof raw === 'object') FLAG_KEYS.forEach(function (k) { out[k] = raw[k] === true; });
    return out;
  }
  function loadFlags(force) {
    if (flagsLoaded && !force) return Promise.resolve(FLAGS);
    if (flagsLoading && !force) return flagsLoading;
    var fb = FB(); if (!fb) return Promise.resolve(FLAGS);
    flagsLoading = fb.get('/config/featureFlags').then(function (data) {
      FLAGS = normFlags(data);
      flagsLoaded = true; flagsLoading = null;
      syncReplayButton();
      setTimeout(function () { maybeStartWeaknessTutorial(); }, 500);
      return FLAGS;
    }, function () { flagsLoading = null; syncReplayButton(); return FLAGS; });
    return flagsLoading;
  }
  function saveFlags() {
    var fb = FB(); if (!fb) return Promise.reject(new Error('Firebase 모듈 없음'));
    var payload = { abyss: !!FLAGS.abyss, weaknessBreak: !!FLAGS.weaknessBreak, titlesFrames: !!FLAGS.titlesFrames, coopAndGift: !!FLAGS.coopAndGift, updatedAt: Date.now() };
    return fb.put('/config/featureFlags', payload).then(function () {
      flagsLoaded = true;
      return FLAGS;
    });
  }
  function setFlag(key, val) {
    if (!isAdmin() || FLAG_KEYS.indexOf(key) < 0) return Promise.reject(new Error('권한이 없어요'));
    FLAGS[key] = !!val;
    return saveFlags();
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  ⚡ 속성 (7속성) — 결정론적 카드 속성 · 배지
   * ==================================================================== */
  var ELEM_ORDER = ['fire', 'ice', 'lightning', 'wind', 'quantum', 'imaginary', 'physical'];
  var ELEMENTS = {
    fire:      { key: 'fire',      name: '화염', color: '#ff6b4a', ico: 'fire' },
    ice:       { key: 'ice',       name: '빙결', color: '#6ee0ff', ico: 'snow' },
    lightning: { key: 'lightning', name: '번개', color: '#b48cff', ico: 'bolt' },
    wind:      { key: 'wind',      name: '바람', color: '#6cf2a4', ico: 'swirl' },
    quantum:   { key: 'quantum',   name: '양자', color: '#6c7dff', ico: 'orb' },
    imaginary: { key: 'imaginary', name: '허수', color: '#ffd35c', ico: 'sparkle' },
    physical:  { key: 'physical',  name: '물리', color: '#d9dee8', ico: 'impact' }
  };
  function elementOf(card) {
    if (!card) return ELEMENTS.physical;
    if (card.element && ELEMENTS[card.element]) return ELEMENTS[card.element];
    return ELEMENTS[ELEM_ORDER[hash(String(card.id || card.name || '?')) % ELEM_ORDER.length]];
  }
  function elementBadgeKey(key, extraCls) {
    var m = ELEMENTS[key]; if (!m) return '';
    return '<span class="nc-elem' + (extraCls ? ' ' + extraCls : '') + '" style="--ec:' + m.color + '" title="' + m.name + ' 속성">' +
      '<i class="nc-elem-ic" aria-hidden="true">' + ico(m.ico) + '</i>' + m.name + '</span>';
  }
  function elementBadge(card, extraCls) { return elementBadgeKey(elementOf(card).key, extraCls); }
  /** 적 약점 속성 2~3개 — 카드·인덱스·페이즈 기반 결정론 */
  function weaknessesFor(card, idx, phase, boss) {
    var seed = hash(String((card && card.id) || 'x') + ':' + (idx || 0) + ':' + (phase || 0));
    var n = boss ? 3 : (seed % 5 === 0 ? 3 : 2);
    var out = [];
    var cursor = seed % ELEM_ORDER.length;
    while (out.length < n) {
      var k = ELEM_ORDER[cursor % ELEM_ORDER.length];
      if (out.indexOf(k) < 0) out.push(k);
      cursor += 3;
      if (out.length < n && cursor > seed + 21) cursor = (seed + out.length) % ELEM_ORDER.length;
    }
    return out;
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  🏅 칭호 · 프로필 테두리
   * ==================================================================== */
  var TITLES = [
    { id: 'pioneer', name: '성운의 개척자', color: '#8fd4ff', desc: '누적 뽑기 1회 이상', check: function (s) { return (s.totalPulls || 0) >= 1; } },
    { id: 'lucky', name: '극악 비틱', color: '#ffd166', desc: '10연차에서 SSS+ 2장 이상 획득', check: function (s) { return hasTenPullDoubleSssp(s); } },
    { id: 'gum', name: '풍선껌 정복자', color: '#ff9ee0', desc: '주간 보스 10단계 격파', check: function (s) { return raidMaxLevel(s) >= 10; } },
    { id: 'abyss', name: '심연 정복자', color: '#b48cff', desc: '성운의 심연 12층 클리어', check: function (s) { return abyssClearedFloor(s, 12); } },
    { id: 'collector', name: '수집광', color: '#5ce1b9', desc: '서로 다른 카드 50종 보유', check: function (s) { return ownedKinds(s) >= 50; } },
    { id: 'veteran', name: '백전노장', color: '#ffb36b', desc: '배틀·모험 누적 100승', check: function (s) { return totalWins(s) >= 100; } },
    { id: 'regular', name: '성운의 단골', color: '#66c2ff', desc: '누적 뽑기 300회', check: function (s) { return (s.totalPulls || 0) >= 300; } },
    { id: 'worldbreaker', name: '월드 브레이커', color: '#ff6b6b', desc: '월드 보스 누적 딜 10만 이상', check: function (s) { return worldTotalDamage(s) >= 100000; } },
    { id: 'messenger', name: '번개 메신저', color: '#ffe66d', desc: '친구에게 번개 선물 10회 보내기', check: function (s) { return giftSentTotal(s) >= 10; } },
    { id: 'starhunter', name: '별의 사냥꾼', color: '#d0a6ff', desc: '심연 총 별 18개 이상', check: function (s) { return abyssTotalStars(s) >= 18; } }
  ];
  var FRAMES = [
    { id: '',       name: '기본 테두리', cls: '', desc: '기본 프로필 아바타' },
    { id: 'nebula', name: '성운의 금테', cls: 'nc-frame-nebula', color: '#ffd166', desc: '누적 뽑기 50회', check: function (s) { return (s.totalPulls || 0) >= 50; } },
    { id: 'abyss',  name: '심연의 오라', cls: 'nc-frame-abyss', color: '#b48cff', desc: '심연 6층 클리어', check: function (s) { return abyssClearedFloor(s, 6); } },
    { id: 'prism',  name: '별빛 프리즘', cls: 'nc-frame-prism', color: '#7ff0ff', desc: 'SSS+ 3종 보유', check: function (s) { return ssspKinds(s) >= 3; } },
    { id: 'flame',  name: '화염의 링', cls: 'nc-frame-flame', color: '#ff8f6f', desc: '월드 보스 누적 딜 1만 이상', check: function (s) { return worldTotalDamage(s) >= 10000; } },
    { id: 'coop',   name: '협동의 인연', cls: 'nc-frame-coop', color: '#6cf2a4', desc: '번개 선물 5회 보내기', check: function (s) { return giftSentTotal(s) >= 5; } }
  ];
  function hasTenPullDoubleSssp(s) {
    var hist = Array.isArray(s.history) ? s.history : [];
    var groups = {};
    hist.forEach(function (h) {
      if (!h || h.g !== 'SSS+') return;
      var block = Math.floor((Number(h.i) - 1) / 10);
      var key = (h.b || 'pickup') + ':' + block;
      groups[key] = (groups[key] || 0) + 1;
    });
    return Object.keys(groups).some(function (k) { return groups[k] >= 2; });
  }
  function raidMaxLevel(s) {
    var best = Number((s.adventure && s.adventure.stats && s.adventure.stats.raidMaxLevel) || 0);
    var br = (s.adventure && s.adventure.bossRaids) || {};
    Object.keys(br).forEach(function (k) { var r = br[k] || {}; if (r.conquered) best = Math.max(best, 10); if (Number(r.level) > 10) best = Math.max(best, 10); });
    return best;
  }
  function abyssStateOf(s) { return (s && s.ncAbyss && typeof s.ncAbyss === 'object') ? s.ncAbyss : {}; }
  function abyssClearedFloor(s, n) { var a = abyssStateOf(s); return !!(a.floorStars && a.floorStars[n]) || (a.bestFloor || 0) >= n; }
  function abyssTotalStars(s) {
    var a = abyssStateOf(s), n = 0; var fs = a.floorStars || {};
    Object.keys(fs).forEach(function (k) { n += Math.max(0, Math.min(3, Number(fs[k]) || 0)); });
    return n;
  }
  function ownedKinds(s) { try { return Object.keys(s.owned || {}).filter(function (k) { return s.owned[k] > 0; }).length; } catch (e) { return 0; } }
  function totalWins(s) { var b = s.battleStats || {}, a = s.adventureStats || {}; return (Number(b.wins) || 0) + (Number(a.wins) || 0); }
  function ssspKinds(s) {
    var n = 0, o = s.owned || {};
    Object.keys(o).forEach(function (id) { var c = global.GachaEngine && GachaEngine.BY_ID ? GachaEngine.BY_ID[id] : null; if (o[id] > 0 && c && c.grade === 'SSS+') n += 1; });
    return n;
  }
  function worldTotalDamage(s) { return Number(s && s.ncWorld && s.ncWorld.totalDamage) || 0; }
  function giftSentTotal(s) { return Number(s && s.ncGift && s.ncGift.sentTotal) || 0; }
  function titleById(id) { for (var i = 0; i < TITLES.length; i++) if (TITLES[i].id === id) return TITLES[i]; return null; }
  function frameById(id) { for (var i = 0; i < FRAMES.length; i++) if (FRAMES[i].id === (id || '')) return FRAMES[i]; return FRAMES[0]; }
  function titleUnlocked(t, s) { if (!t) return false; if (isAdmin()) return true; try { return !!t.check(s || (BR() && BR().state) || {}); } catch (e) { return false; } }
  function frameUnlocked(f, s) { if (!f) return false; if (f.id === '') return true; if (isAdmin()) return true; try { return !!f.check(s || (BR() && BR().state) || {}); } catch (e) { return false; } }
  function titleBadgeById(id) {
    var t = titleById(id); if (!t) return '';
    return '<span class="nc-title-badge" style="--tc:' + t.color + '" title="칭호 · ' + esc(t.name) + '">' + ico('medal') + '<b>' + esc(t.name) + '</b></span>';
  }
  function frameClass(id) { var f = frameById(id); return f && f.id ? f.cls : ''; }

  /* 프로필 편집 — 칭호 / 테두리 선택 UI */
  function profilePickerHtml(d, s) {
    if (!isEnabled('titlesFrames')) return '';
    var tHtml = TITLES.map(function (t) {
      var on = (d.title || '') === t.id; var ok = titleUnlocked(t, s);
      return '<button class="nc-pick-t' + (on ? ' is-on' : '') + (ok ? '' : ' is-lock') + '" type="button" data-nctitle="' + t.id + '" style="--tc:' + t.color + '"' + (ok ? '' : ' disabled') + '>' +
        '<span>' + ico('medal') + '</span><b>' + esc(t.name) + '</b><i>' + (ok ? (on ? '장착 중' : '해금') : ico('lock') + ' ' + esc(t.desc)) + '</i></button>';
    }).join('');
    var fHtml = FRAMES.map(function (f) {
      var on = (d.frame || '') === f.id; var ok = frameUnlocked(f, s);
      return '<button class="nc-pick-f' + (on ? ' is-on' : '') + (ok ? '' : ' is-lock') + '" type="button" data-ncframe="' + f.id + '" style="--fc:' + (f.color || '#8fa2d8') + '"' + (ok ? '' : ' disabled') + '>' +
        '<span class="nc-pick-ring ' + (f.cls || '') + '"></span><b>' + esc(f.name) + '</b><i>' + (ok ? (on ? '장착 중' : (f.id ? '해금' : '기본')) : ico('lock') + ' ' + esc(f.desc)) + '</i></button>';
    }).join('');
    return '<div class="nc-prof-pick">' +
      '<div class="nc-pp-head"><b>' + ico('medal') + ' 칭호 선택</b><span>' + (isAdmin() ? '관리자 테스트 — 전체 칭호 선택 가능' : '조건을 달성하면 해금돼요') + '</span></div>' +
      '<div class="nc-pp-grid">' + tHtml + '</div>' +
      '<div class="nc-pp-head"><b>' + ico('sparkle') + ' 프로필 테두리 선택</b><span>' + (isAdmin() ? '관리자 테스트 — 전체 테두리 선택 가능' : '해금한 테두리가 아바타에 빛나요') + '</span></div>' +
      '<div class="nc-pp-grid frames">' + fHtml + '</div>' +
      '<p class="nc-pp-note">' + ico('bulb') + ' 선택한 칭호와 테두리는 저장 후 <b>리더보드 · 자랑 피드 · 친구 목록 · 친구 1:1 대전</b>에 바로 표시돼요.</p>' +
    '</div>';
  }
  function bindProfilePicker(body, draft, onChange) {
    if (!body) return;
    body.querySelectorAll('[data-nctitle]').forEach(function (b) {
      b.addEventListener('click', function () { draft.title = b.getAttribute('data-nctitle') || ''; updatePickerState(body, draft); if (onChange) onChange(); });
    });
    body.querySelectorAll('[data-ncframe]').forEach(function (b) {
      b.addEventListener('click', function () { draft.frame = b.getAttribute('data-ncframe') || ''; updatePickerState(body, draft); if (onChange) onChange(); });
    });
  }
  function updatePickerState(body, draft) {
    body.querySelectorAll('[data-nctitle]').forEach(function (b) { b.classList.toggle('is-on', b.getAttribute('data-nctitle') === (draft.title || '')); });
    body.querySelectorAll('[data-ncframe]').forEach(function (b) { b.classList.toggle('is-on', b.getAttribute('data-ncframe') === (draft.frame || '')); });
  }
  function applyProfilePreview(host, d, uid) {
    if (!host) return;
    if (!isEnabled('titlesFrames')) return;
    var av = host.querySelector('.pe-av');
    if (av) {
      var ring = av.querySelector('.avatar'); if (ring) { ring.classList.remove('nc-frame-nebula','nc-frame-abyss','nc-frame-prism','nc-frame-flame','nc-frame-coop'); var c = frameClass(d.frame); if (c) ring.classList.add(c); }
    }
    var nick = host.querySelector('#pePrevNick');
    if (nick) {
      var old = nick.querySelector('.nc-title-badge'); if (old) old.parentNode.removeChild(old);
      var t = titleById(d.title);
      if (t) nick.insertAdjacentHTML('beforeend', ' ' + titleBadgeById(t.id));
    }
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  🌀 성운의 심연
   * ==================================================================== */
  var ABYSS_FLOORS = 12;
  var ABYSS_ANCHOR = Date.UTC(2026, 0, 5) - 9 * 3600 * 1000;   // 2026-01-05 00:00 KST (월요일)
  var ABYSS_PERIOD = 14 * 86400000;
  function abyssSeason(now) {
    now = now == null ? Date.now() : now;
    var idx = Math.floor((now - ABYSS_ANCHOR) / ABYSS_PERIOD);
    if (idx < 0) idx = 0;
    var start = ABYSS_ANCHOR + idx * ABYSS_PERIOD;
    var end = start + ABYSS_PERIOD;
    var d = new Date(start + 9 * 3600 * 1000);
    var id = 'AB-' + d.getUTCFullYear() + two(d.getUTCMonth() + 1) + two(d.getUTCDate());
    return { id: id, idx: idx, start: start, end: end, left: Math.max(0, end - now) };
  }
  function abyssState() {
    var st = BR().state;
    var sea = abyssSeason();
    if (!st.ncAbyss || typeof st.ncAbyss !== 'object') st.ncAbyss = {};
    var a = st.ncAbyss;
    if (a.seasonId !== sea.id) {
      a.seasonId = sea.id;
      a.floorStars = {}; a.bestFloor = 0; a.bestTurns = {}; a.cleared = {}; a.claimedTiers = {};
    }
    if (!a.floorStars || typeof a.floorStars !== 'object') a.floorStars = {};
    if (!a.bestTurns || typeof a.bestTurns !== 'object') a.bestTurns = {};
    if (!a.cleared || typeof a.cleared !== 'object') a.cleared = {};
    if (!a.claimedTiers || typeof a.claimedTiers !== 'object') a.claimedTiers = {};
    a.bestFloor = Math.max(0, Math.min(ABYSS_FLOORS, Math.floor(Number(a.bestFloor) || 0)));
    return a;
  }
  function abyssTotalStarsOf(a) {
    var n = 0; Object.keys(a.floorStars || {}).forEach(function (k) { n += Math.max(0, Math.min(3, Number(a.floorStars[k]) || 0)); }); return n;
  }
  function abyssFloorDef(floor) {
    var f = Math.max(1, Math.min(ABYSS_FLOORS, floor | 0));
    var count = f <= 2 ? 2 : (f <= 5 ? 3 : 4);
    var boss = (f === 3 || f === 6 || f === 9 || f === 12);
    var grade = f <= 4 ? 'SS' : (f <= 8 ? 'SSS' : 'SSS+');
    var pool = (BR().byGrade(grade) || []).filter(function (c) { return c && !c.deleted; });
    if (!pool.length) pool = (BR().pool() || []).filter(function (c) { return c && !c.deleted; });
    var gradeBoss = 'SSS+';
    var bossPool = (BR().byGrade(gradeBoss) || []).filter(function (c) { return c && !c.deleted; });
    if (!bossPool.length) bossPool = pool;
    var scaleBoss = f === 12 ? 1.45 : (f === 9 ? 1.3 : 1.0);
    var foes = [];
    for (var i = 0; i < count; i++) {
      var isBoss = boss && i === 0;
      var c = isBoss ? bossPool[(f * 3) % bossPool.length] : pool[(f * 5 + i * 7) % pool.length];
      var hpBase = 0.82 + 0.20 * (f - 1);
      var atkBase = 0.62 + 0.062 * (f - 1);
      foes.push({
        card: c, name: (isBoss ? '심연 수호자 · ' : '') + c.name,
        hpMul: (hpBase * ((f >= 10) ? 1.18 : 1)) * (isBoss ? 1.45 * scaleBoss : 1),
        atkMul: atkBase * (isBoss ? 1.16 : 1),
        defMul: isBoss ? 1.12 : 1.0,
        boss: isBoss,
        spGain: isBoss ? 18 : 12, skillCd: isBoss ? 1 : 2
      });
    }
    return {
      floor: f, count: count, boss: boss, foes: foes,
      turnLimit: Math.max(8, 9 + f),
      foeMul: 1.08 + 0.02 * f,
      skillMul: 1 + 0.05 * f
    };
  }
  var ABYSS_STAR_TIERS = [
    { stars: 6,  gems: 120, embers: 120 },
    { stars: 12, gems: 220, embers: 220, items: { lvup_m: 1 } },
    { stars: 18, gems: 350, embers: 350 },
    { stars: 24, gems: 500, embers: 500, items: { lvup_l: 1 } },
    { stars: 30, gems: 700, embers: 700, starlight: 15 },
    { stars: 36, gems: 1000, embers: 1000, cardBox: 1 }
  ];
  function abyssFirstReward(floor) {
    return {
      gems: 25 + floor * 8,
      embers: 20 + floor * 8,
      items: (floor % 2 === 0 ? { lvup_s: 1 } : {}),
      stamina: (floor % 3 === 0 ? 10 : 0),
      cardBox: (floor === 12 ? 1 : 0)
    };
  }
  function grantAbyssReward(r, label) {
    var st = BR().state, lines = [];
    if (!r) return lines;
    if (r.gems) { BR().addGems(r.gems); lines.push('<i class="jade" aria-hidden="true"></i> 은하옥 <b>+' + fmt(r.gems) + '</b>'); }
    if (r.embers) { st.embers = Math.max(0, (st.embers || 0) + r.embers); lines.push(ico('sparkle') + ' 별빛 잔광 <b>+' + fmt(r.embers) + '</b>'); }
    if (r.starlight) { st.starlight = Math.max(0, (st.starlight || 0) + r.starlight); lines.push(ico('brightstar') + ' 찬란한 별빛 <b>+' + fmt(r.starlight) + '</b>'); }
    Object.keys(r.items || {}).forEach(function (k) {
      BR().addItem(k, r.items[k]);
      lines.push(ico('potion') + ' ' + (k === 'lvup_x' ? '특급' : (k === 'lvup_l' ? '상급' : (k === 'lvup_m' ? '중급' : '하급'))) + ' 레벨업 물약 <b>×' + fmt(r.items[k]) + '</b>');
    });
    if (r.stamina && BR().addStamina) {
      var got = BR().addStamina(r.stamina);
      lines.push(ico('stamina') + ' 번개 에너지 <b>+' + fmt(got != null ? got : r.stamina) + '</b>');
    }
    if (r.cardBox && BR().grantCardBox) {
      var gotCards = BR().grantCardBox(r.cardBox, label || '심연 보상');
      if (gotCards && gotCards.length) lines.push(ico('dice') + ' ' + esc(gotCards[0].card.name) + ' <b>(' + esc(gotCards[0].card.grade) + ')</b>' + (gotCards[0].isNew ? ' · NEW' : ''));
    }
    BR().saveState({ immediate: true });
    return lines;
  }
  function abyssStarsHtml(n) {
    var out = '';
    for (var i = 0; i < 3; i++) out += '<span class="nc-star' + (i < n ? ' on' : '') + '">★</span>';
    return out;
  }
  var abyssLbCache = { seasonId: '', list: null, loading: null };
  function loadAbyssLeaderboard(force) {
    var sea = abyssSeason();
    if (abyssLbCache.seasonId === sea.id && abyssLbCache.list && !force) return Promise.resolve(abyssLbCache.list);
    if (abyssLbCache.loading && !force) return abyssLbCache.loading;
    var fb = FB(); if (!fb) return Promise.resolve([]);
    abyssLbCache.seasonId = sea.id;
    abyssLbCache.loading = fb.get('/abyssLeaderboard/' + sea.id).then(function (map) {
      var list = [];
      if (map && typeof map === 'object') {
        Object.keys(map).forEach(function (uid) {
          var r = map[uid]; if (!r || typeof r !== 'object') return;
          list.push({ uid: uid, nick: r.nick || uid, floor: Number(r.floor) || 0, stars: Number(r.stars) || 0, turns: Number(r.turns) || 0, t: r.t || 0 });
        });
      }
      list.sort(function (a, b) { return (b.floor - a.floor) || (b.stars - a.stars) || ((a.turns || 99) - (b.turns || 99)) || String(a.uid).localeCompare(String(b.uid)); });
      abyssLbCache.list = list; abyssLbCache.loading = null; return list;
    }, function () { abyssLbCache.loading = null; abyssLbCache.list = abyssLbCache.list || []; return abyssLbCache.list; });
    return abyssLbCache.loading;
  }
  function publishAbyss() {
    var fb = FB(), st = BR().state, me = BR().me && BR().me(); if (!fb || !me) return;
    var sea = abyssSeason(), a = abyssState();
    var rec = {
      uid: me.id, nick: (st.profile && st.profile.nick) || me.nick || me.id,
      floor: a.bestFloor || 0, stars: abyssTotalStarsOf(a), turns: Number(a.bestTurns[a.bestFloor]) || 0, t: Date.now()
    };
    fb.put('/abyssLeaderboard/' + sea.id + '/' + encodeURIComponent(me.id), rec).catch(function () {});
    abyssLbCache.seasonId = sea.id; abyssLbCache.list = null;
  }

  /* ── 심연 화면 ───────────────────────────────────────────────────────── */
  var advRoot = null, advMode = '', advRerender = null, advTimer = null;
  function stopAdvTimers() { if (advTimer) { clearInterval(advTimer); advTimer = null; } }
  function abyssHtml() {
    var sea = abyssSeason(), a = abyssState();
    var totalStars = abyssTotalStarsOf(a);
    var canAdmin = isAdmin();
    var floorsHtml = '';
    for (var f = 1; f <= ABYSS_FLOORS; f++) {
      var def = abyssFloorDef(f);
      var st = Number(a.floorStars[f]) || 0;
      var cleared = !!st;
      var unlocked = canAdmin || f === 1 || !!a.floorStars[f - 1];
      var rew = abyssFirstReward(f);
      var rewardChips = '<span class="nc-arw">' + ico('jade') + '+' + fmt(rew.gems) + '</span><span class="nc-arw">' + ico('sparkle') + '+' + fmt(rew.embers) + '</span>' +
        (rew.stamina ? '<span class="nc-arw">' + ico('stamina') + '+' + rew.stamina + '</span>' : '') +
        (rew.items && rew.items.lvup_s ? '<span class="nc-arw">' + ico('potion') + '×' + rew.items.lvup_s + '</span>' : '') +
        (rew.cardBox ? '<span class="nc-arw">' + ico('dice') + '×' + rew.cardBox + '</span>' : '');
      floorsHtml += '<div class="nc-floor' + (cleared ? ' is-clear' : '') + (unlocked ? '' : ' is-lock') + (def.boss ? ' is-boss' : '') + '">' +
        '<div class="nc-fl-top"><span class="nc-fl-no">' + (def.boss ? ico('crown') : ico('tower')) + ' <b>' + f + '</b>층</span>' +
          '<span class="nc-fl-stars" title="별 ' + st + '/3">' + abyssStarsHtml(st) + '</span></div>' +
        '<div class="nc-fl-sub">적 ' + def.count + '명 · ' + (def.boss ? '보스층' : '일반층') + ' · ' + def.turnLimit + '턴 제한' +
          (a.bestTurns[f] ? ' · 최소 ' + a.bestTurns[f] + '턴' : '') + '</div>' +
        '<div class="nc-fl-rw">' + rewardChips + (cleared ? '<span class="nc-fl-done">' + ico('check') + ' 첫 클리어 수령</span>' : '') + '</div>' +
        '<button class="' + (unlocked ? 'solid-btn' : 'ghost-btn') + ' sm nc-floor-go" type="button" data-abyss-floor="' + f + '"' + (unlocked ? '' : ' disabled') + '>' +
          (unlocked ? (cleared ? ico('rerun') + ' 재도전' : ico('sword') + ' 도전') : ico('lock') + ' 이전 층 클리어 필요') + '</button>' +
      '</div>';
    }
    var tiersHtml = ABYSS_STAR_TIERS.map(function (t) {
      var ok = totalStars >= t.stars, claimed = !!a.claimedTiers[t.stars];
      var chips = '<span class="nc-arw">' + ico('jade') + '+' + fmt(t.gems) + '</span><span class="nc-arw">' + ico('sparkle') + '+' + fmt(t.embers) + '</span>' +
        (t.starlight ? '<span class="nc-arw">' + ico('brightstar') + '+' + t.starlight + '</span>' : '') +
        (t.items && t.items.lvup_m ? '<span class="nc-arw">' + ico('potion') + '중급×1</span>' : '') +
        (t.items && t.items.lvup_l ? '<span class="nc-arw">' + ico('potion') + '상급×1</span>' : '') +
        (t.cardBox ? '<span class="nc-arw">' + ico('dice') + '카드 상자×1</span>' : '');
      return '<div class="nc-tier' + (ok ? ' is-ok' : '') + (claimed ? ' is-claimed' : '') + '">' +
        '<span class="nc-tier-star">★ ' + t.stars + '</span><div class="nc-tier-rw">' + chips + '</div>' +
        (claimed ? '<span class="nc-tier-state">' + ico('check') + ' 수령 완료</span>'
          : (ok ? '<button class="solid-btn sm" type="button" data-abyss-tier="' + t.stars + '">' + ico('gift') + ' 받기</button>'
                : '<span class="nc-tier-state">' + totalStars + ' / ' + t.stars + '</span>')) +
      '</div>';
    }).join('');
    var lb = abyssLbCache.seasonId === sea.id ? abyssLbCache.list : null;
    var lbHtml = lb && lb.length ? lb.slice(0, 20).map(function (r, i) {
      var me = BR().me && BR().me().id === r.uid;
      return '<div class="nc-lb-row' + (me ? ' is-me' : '') + '">' +
        '<span class="nc-lb-rank">' + (i + 1) + '</span>' +
        '<span class="nc-lb-nick"><b>' + esc(r.nick) + '</b><i>@' + esc(r.uid) + '</i></span>' +
        '<span class="nc-lb-stat">' + r.floor + '층</span>' +
        '<span class="nc-lb-stat star">★ ' + r.stars + '</span>' +
        '<span class="nc-lb-stat turns">' + (r.turns ? r.turns + '턴' : '—') + '</span>' +
      '</div>';
    }).join('') : '<p class="empty-note">' + (lb ? '아직 이번 시즌 심연 기록이 없어요 — 첫 기록을 세워 보세요!' : '심연 리더보드를 불러오는 중…') + '</p>';

    return '<div class="nc-abyss">' +
      '<div class="nc-abyss-head">' +
        '<div class="nc-ab-head-tx"><p class="nc-ab-kicker">' + ico('swirl') + ' NEBULA ABYSS · 성운의 심연</p>' +
          '<h3>격주 리셋 · 12층 엔드게임 타워</h3>' +
          '<p>4인 파티 그대로 도전! 승리(★1) · <b>제한 턴 이내 승리</b>(★1) · <b>아군 전원 생존</b>(★1)으로 별 3개를 노리세요.</p></div>' +
        '<div class="nc-ab-season"><span class="nc-ab-sid">' + ico('calendar') + ' 시즌 ' + esc(sea.id) + '</span>' +
          '<span class="nc-ab-timer">' + ico('hourglass') + ' 리셋까지 <b data-abyss-timer>' + fmtLeft(sea.left) + '</b></span>' +
          (isAdmin() ? '<span class="nc-admin-tag">' + ico('crown') + ' 관리자 테스트 — 전체 층 개방</span>' : '') + '</div>' +
      '</div>' +
      '<div class="nc-ab-summary">' +
        '<div class="nc-ab-sum"><i>최고 도달</i><b>' + (a.bestFloor || 0) + ' <small>/ ' + ABYSS_FLOORS + '층</small></b></div>' +
        '<div class="nc-ab-sum"><i>총 획득 별</i><b>★ ' + totalStars + ' <small>/ ' + (ABYSS_FLOORS * 3) + '</small></b></div>' +
        '<div class="nc-ab-sum"><i>이번 시즌 클리어</i><b>' + Object.keys(a.floorStars).length + ' <small>층</small></b></div>' +
        '<button class="ghost-btn sm nc-ab-refresh" type="button" data-abyss-refresh="1">' + ico('refresh') + ' 랭킹 새로고침</button>' +
      '</div>' +
      '<h4 class="nc-sec-title">' + ico('tower') + ' 1 ~ 12층 도전</h4>' +
      '<div class="nc-floor-grid">' + floorsHtml + '</div>' +
      '<h4 class="nc-sec-title">' + ico('gift') + ' 총 별 달성 보상</h4>' +
      '<div class="nc-tier-list">' + tiersHtml + '</div>' +
      '<h4 class="nc-sec-title">' + ico('trophy') + ' 이번 시즌 심연 리더보드 <span class="nc-sec-sub">최고 도달 층 → 총 별 → 최소 클리어 턴</span></h4>' +
      '<div class="nc-ab-lb">' + lbHtml + '</div>' +
    '</div>';
  }
  function bindAbyss(root, rerender) {
    root.querySelectorAll('[data-abyss-floor]').forEach(function (b) {
      b.addEventListener('click', function () { startAbyss(Number(b.getAttribute('data-abyss-floor')) || 1, root, rerender); });
    });
    root.querySelectorAll('[data-abyss-tier]').forEach(function (b) {
      b.addEventListener('click', function () { claimAbyssTier(Number(b.getAttribute('data-abyss-tier')) || 0, rerender); });
    });
    var rf = root.querySelector('[data-abyss-refresh]');
    if (rf) rf.addEventListener('click', function () { loadAbyssLeaderboard(true).then(function () { if (rerender) rerender(); }); });
    if (!abyssLbCache.list) loadAbyssLeaderboard(false).then(function () { if (advMode === 'abyss' && advRerender) { var sc = advRoot ? advRoot.querySelector('.adv-body') : null; advRerender(); } });
    stopAdvTimers();
    advTimer = setInterval(function () {
      var el = root.querySelector('[data-abyss-timer]'); if (el) el.textContent = fmtLeft(abyssSeason().left);
    }, 1000);
  }
  function claimAbyssTier(stars, rerender) {
    var a = abyssState(); var t = null;
    ABYSS_STAR_TIERS.forEach(function (x) { if (x.stars === stars) t = x; });
    if (!t) return;
    if (abyssTotalStarsOf(a) < t.stars) { BR().toast('아직 별이 부족해요 (' + abyssTotalStarsOf(a) + '/' + t.stars + ')', 'warn'); return; }
    if (a.claimedTiers[t.stars]) { BR().toast('이미 수령한 보상이에요.'); return; }
    a.claimedTiers[t.stars] = Date.now();
    var lines = grantAbyssReward({ gems: t.gems, embers: t.embers, items: t.items, starlight: t.starlight, cardBox: t.cardBox }, '심연 별 보상');
    BR().saveState({ immediate: true });
    BR().logActivity('adventure', '🌀 성운의 심연 ★' + t.stars + ' 보상 수령', { kind: 'abyss', stars: t.stars });
    BR().toast('★' + t.stars + ' 보상을 받았어요!', 'gold');
    if (rerender) rerender();
  }
  function startAbyss(floor, root, rerender) {
    if (!isEnabled('abyss')) return;
    if (!global.GachaTeamBattle) { BR().toast('배틀 모듈을 불러오지 못했어요.', 'warn'); return; }
    var a = abyssState();
    var unlocked = isAdmin() || floor === 1 || !!a.floorStars[floor - 1];
    if (!unlocked) { BR().toast('이전 층을 먼저 클리어해야 해요!', 'warn'); return; }
    try {
      var ids = global.GachaParty ? global.GachaParty.ids(BR().state) : [];
      if (!ids.length && !Object.keys(BR().state.owned || {}).length) { BR().toast('출전할 카드가 없어요. 뽑기로 카드를 먼저 모아 주세요!', 'warn'); return; }
    } catch (e) {}
    stopAdvTimers();
    var def = abyssFloorDef(floor);
    var cfg = {
      label: ico('swirl') + ' 성운의 심연 ' + floor + '층',
      icon: ico('swirl'),
      phases: [{ foes: def.foes, label: def.boss ? '심연 보스' : '심연의 수호자' }],
      foeMul: def.foeMul, skillMul: def.skillMul,
      tip: floor + '층 · 제한 ' + def.turnLimit + '턴 · 적 ' + def.count + '명' + (def.boss ? ' (보스)' : ''),
      onWin: function (S) {
        var live = abyssState();
        var turn = Math.max(1, Number(S && S.round) || 1);
        var allAlive = !!(S && S.allies && S.allies.every(function (u) { return u.alive; }));
        var stars = 1 + (turn <= def.turnLimit ? 1 : 0) + (allAlive ? 1 : 0);
        var prev = Number(live.floorStars[floor]) || 0;
        var firstClear = !live.cleared[floor];
        live.floorStars[floor] = Math.max(prev, stars);
        if (firstClear) live.cleared[floor] = Date.now();
        if (!live.bestTurns[floor] || turn < live.bestTurns[floor]) live.bestTurns[floor] = turn;
        live.bestFloor = Math.max(Number(live.bestFloor) || 0, floor);
        var lines = [];
        if (firstClear) {
          lines = grantAbyssReward(abyssFirstReward(floor), '심연 ' + floor + '층');
          BR().logActivity('adventure', '🌀 성운의 심연 ' + floor + '층 클리어 · 별 ' + stars + '/3 · ' + turn + '턴', { kind: 'abyss', floor: floor, stars: stars, turns: turn });
        }
        BR().recordResult('adventure', { win: true, mode: '심연 ' + floor + '층', reward: 0 });
        BR().saveState({ immediate: true });
        publishAbyss();
        return {
          title: ico('swirl') + ' 심연 ' + floor + '층 클리어!',
          lines: ['<b>별 평가</b> ' + abyssStarsHtml(stars) + ' — ' + [stars >= 1 ? '승리' : '', turn <= def.turnLimit ? def.turnLimit + '턴 이내 승리' : def.turnLimit + '턴 초과(' + turn + '턴)', allAlive ? '아군 전원 생존' : '아군 전사 발생'].filter(Boolean).join(' · ')]
            .concat(lines.length ? lines : [ico('check') + ' 첫 클리어 보상은 이미 받았어요 — 더 높은 별에 다시 도전해 보세요!']),
          epilogue: floor < ABYSS_FLOORS ? '다음 ' + (floor + 1) + '층이 열렸어요!' : '심연의 정점에 도달했어요!'
        };
      },
      onLose: function () {
        BR().recordResult('adventure', { win: false, mode: '심연 ' + floor + '층', reward: 0 });
      },
      onBack: function () {
        if (global.GachaTeamBattle) global.GachaTeamBattle.teardown();
        if (rerender) rerender();
      }
    };
    if (global.GachaTeamBattle) global.GachaTeamBattle.mount(root, BR());
    var ok = global.GachaTeamBattle.startCustom(cfg);
    if (!ok && rerender) rerender();
  }
  function seaKey() { return abyssSeason().id; }

  /* ══════════════════════════════════════════════════════════════════════
   *  🐉 주말 협동 월드 보스
   * ==================================================================== */
  var WB_MAX_HP = 5000000;
  var WB_NAME = '성운을 삼킨 심연룡';
  var WB_TIERS = [
    { dmg: 1000,   gems: 60,   embers: 80 },
    { dmg: 10000,  gems: 180,  embers: 200, items: { lvup_m: 1 } },
    { dmg: 50000,  gems: 400,  embers: 400, items: { lvup_l: 1 } },
    { dmg: 200000, gems: 800,  embers: 800, starlight: 10 },
    { dmg: 1000000, gems: 1500, embers: 1500, starlight: 30, cardBox: 1 }
  ];
  function worldSeason(now) {
    now = now == null ? Date.now() : now;
    var kst = now + 9 * 3600 * 1000;
    var d = new Date(kst);
    var dow = d.getUTCDay();
    var sinceMon = (dow + 6) % 7;
    var monKst = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - sinceMon * 86400000;
    var start = monKst - 9 * 3600 * 1000;
    var end = start + 7 * 86400000;
    var md = new Date(start + 9 * 3600 * 1000);
    var id = 'WB-' + md.getUTCFullYear() + two(md.getUTCMonth() + 1) + two(md.getUTCDate());
    return { id: id, start: start, end: end, left: Math.max(0, end - now), weekend: isWeekendKst(now), kstNow: kst };
  }
  function worldState() {
    var st = BR().state;
    if (!st.ncWorld || typeof st.ncWorld !== 'object') st.ncWorld = { totalDamage: 0, claimedTiers: {}, seasonDamage: {}, seasonClaimed: {} };
    var w = st.ncWorld;
    if (!w.claimedTiers || typeof w.claimedTiers !== 'object') w.claimedTiers = {};
    if (!w.seasonDamage || typeof w.seasonDamage !== 'object') w.seasonDamage = {};
    if (!w.seasonClaimed || typeof w.seasonClaimed !== 'object') w.seasonClaimed = {};
    w.totalDamage = Math.max(0, Math.floor(Number(w.totalDamage) || 0));
    return w;
  }
  var wbServerCache = { seasonId: '', data: null, loading: null };
  function defaultWb(sea) {
    return { seasonId: sea.id, bossName: WB_NAME, maxHp: WB_MAX_HP, remainingHp: WB_MAX_HP, totalDamage: 0, contributors: {}, startedAt: sea.start, updatedAt: Date.now() };
  }
  function loadWorldBoss(force) {
    var sea = worldSeason();
    if (wbServerCache.seasonId === sea.id && wbServerCache.data && !force) return Promise.resolve(wbServerCache.data);
    if (wbServerCache.loading && !force) return wbServerCache.loading;
    var fb = FB(); if (!fb) return Promise.resolve(defaultWb(sea));
    wbServerCache.seasonId = sea.id;
    wbServerCache.loading = fb.get('/worldBoss/' + sea.id).then(function (data) {
      var rec = (data && typeof data === 'object') ? data : defaultWb(sea);
      if (!rec.maxHp) rec.maxHp = WB_MAX_HP;
      if (rec.remainingHp == null) rec.remainingHp = Math.max(0, rec.maxHp - (Number(rec.totalDamage) || 0));
      if (!rec.contributors || typeof rec.contributors !== 'object') rec.contributors = {};
      rec.totalDamage = Math.max(0, Number(rec.totalDamage) || 0);
      wbServerCache.data = rec; wbServerCache.loading = null; return rec;
    }, function () { wbServerCache.loading = null; if (!wbServerCache.data) { wbServerCache.seasonId = sea.id; wbServerCache.data = defaultWb(sea); } return wbServerCache.data; });
    return wbServerCache.loading;
  }
  function wbRecord() { var sea = worldSeason(); if (wbServerCache.seasonId === sea.id && wbServerCache.data) return wbServerCache.data; return defaultWb(sea); }
  function submitWorldDamage(dmg) {
    dmg = Math.max(1, Math.floor(Number(dmg) || 0));
    var sea = worldSeason(), w = worldState(), me = BR().me && BR().me(); if (!me) return Promise.resolve(0);
    w.totalDamage += dmg;
    w.seasonDamage[sea.id] = (Number(w.seasonDamage[sea.id]) || 0) + dmg;
    BR().saveState({ immediate: true });
    var fb = FB(); if (!fb) return Promise.resolve(dmg);
    return loadWorldBoss(true).then(function () {
      var rec = wbServerCache.data || defaultWb(sea);
      rec.seasonId = sea.id; rec.bossName = rec.bossName || WB_NAME; rec.maxHp = Number(rec.maxHp) || WB_MAX_HP;
      rec.totalDamage = Math.max(0, Number(rec.totalDamage) || 0) + dmg;
      rec.remainingHp = Math.max(0, rec.maxHp - rec.totalDamage);
      rec.contributors = rec.contributors || {};
      var c = rec.contributors[me.id] || { uid: me.id, nick: (w && BR().state.profile && BR().state.profile.nick) || me.nick || me.id, damage: 0, hits: 0 };
      c.nick = (BR().state.profile && BR().state.profile.nick) || me.nick || me.id;
      c.damage = Math.max(0, Number(c.damage) || 0) + dmg;
      c.hits = Math.max(0, Number(c.hits) || 0) + 1;
      c.updatedAt = Date.now();
      rec.contributors[me.id] = c;
      rec.updatedAt = Date.now();
      wbServerCache.data = rec;
      return fb.put('/worldBoss/' + sea.id, rec).catch(function () { return rec; });
    }).then(function () { return dmg; });
  }
  function wbTierClaimed(seaId, dmg) { var w = worldState(); var sc = w.seasonClaimed[seaId] || {}; return !!sc[dmg]; }
  function claimWbTier(dmg, rerender) {
    var sea = worldSeason(), w = worldState(); var t = null;
    WB_TIERS.forEach(function (x) { if (x.dmg === dmg) t = x; });
    if (!t) return;
    var mine = Number(w.seasonDamage[sea.id]) || 0;
    if (mine < t.dmg) { BR().toast('내 누적 딜이 부족해요 (' + fmt(mine) + ' / ' + fmt(t.dmg) + ')', 'warn'); return; }
    if (wbTierClaimed(sea.id, dmg)) { BR().toast('이미 수령한 보상이에요.'); return; }
    w.seasonClaimed[sea.id] = w.seasonClaimed[sea.id] || {};
    w.seasonClaimed[sea.id][dmg] = Date.now();
    grantAbyssReward({ gems: t.gems, embers: t.embers, items: t.items, starlight: t.starlight, cardBox: t.cardBox }, '월드 보스 보상');
    BR().saveState({ immediate: true });
    BR().logActivity('adventure', '🐉 주말 협동 월드 보스 기여 보상 ' + fmt(t.dmg) + ' 딜 수령', { kind: 'worldboss', dmg: t.dmg });
    BR().toast('월드 보스 기여 보상을 받았어요!', 'gold');
    if (rerender) rerender();
  }
  function worldBossHtml() {
    var sea = worldSeason(), w = worldState(), rec = wbRecord();
    var maxHp = Number(rec.maxHp) || WB_MAX_HP;
    var total = Number(rec.totalDamage) || 0;
    var remain = Math.max(0, maxHp - total);
    var pct = Math.max(0, Math.min(100, total / maxHp * 100));
    var mineSeason = Number(w.seasonDamage[sea.id]) || 0;
    var canEnter = sea.weekend || isAdmin();
    var contribs = rec.contributors || {};
    var list = Object.keys(contribs).map(function (uid) { var c = contribs[uid] || {}; return { uid: uid, nick: c.nick || uid, damage: Number(c.damage) || 0, hits: Number(c.hits) || 0 }; })
      .sort(function (a, b) { return b.damage - a.damage || a.uid.localeCompare(b.uid); });
    var myRank = -1; list.forEach(function (r, i) { if (BR().me && BR().me().id === r.uid) myRank = i + 1; });
    var rowsHtml = list.length ? list.slice(0, 10).map(function (r, i) {
      var me = BR().me && BR().me().id === r.uid;
      return '<div class="nc-lb-row' + (me ? ' is-me' : '') + '">' +
        '<span class="nc-lb-rank">' + (i + 1) + '</span>' +
        '<span class="nc-lb-nick"><b>' + esc(r.nick) + '</b><i>@' + esc(r.uid) + '</i></span>' +
        '<span class="nc-lb-stat">' + fmt(r.damage) + '</span>' +
        '<span class="nc-lb-stat turns">' + r.hits + '회</span>' +
      '</div>';
    }).join('') : '<p class="empty-note">아직 이번 주 월드 보스에 기여한 유저가 없어요 — 첫 공격을 시작해 보세요!</p>';
    var tiersHtml = WB_TIERS.map(function (t) {
      var ok = mineSeason >= t.dmg, claimed = wbTierClaimed(sea.id, t.dmg);
      var chips = '<span class="nc-arw">' + ico('jade') + '+' + fmt(t.gems) + '</span><span class="nc-arw">' + ico('sparkle') + '+' + fmt(t.embers) + '</span>' +
        (t.starlight ? '<span class="nc-arw">' + ico('brightstar') + '+' + t.starlight + '</span>' : '') +
        (t.items && t.items.lvup_m ? '<span class="nc-arw">' + ico('potion') + '중급×1</span>' : '') +
        (t.items && t.items.lvup_l ? '<span class="nc-arw">' + ico('potion') + '상급×1</span>' : '') +
        (t.cardBox ? '<span class="nc-arw">' + ico('dice') + '카드 상자×1</span>' : '');
      return '<div class="nc-tier' + (ok ? ' is-ok' : '') + (claimed ? ' is-claimed' : '') + '">' +
        '<span class="nc-tier-star">' + fmt(t.dmg) + '</span><div class="nc-tier-rw">' + chips + '</div>' +
        (claimed ? '<span class="nc-tier-state">' + ico('check') + ' 수령 완료</span>'
          : (ok ? '<button class="solid-btn sm" type="button" data-wb-tier="' + t.dmg + '">' + ico('gift') + ' 받기</button>'
                : '<span class="nc-tier-state">' + fmt(mineSeason) + ' / ' + fmt(t.dmg) + '</span>')) +
      '</div>';
    }).join('');
    var nextOpen = '토·일 KST 00:00 ~ 23:59';
    return '<div class="nc-wb">' +
      '<div class="nc-wb-head">' +
        '<div class="nc-ab-head-tx"><p class="nc-ab-kicker">' + ico('dragon') + ' WEEKEND CO-OP · 주말 협동 월드 보스</p>' +
          '<h3>' + esc(rec.bossName || WB_NAME) + ' <em>' + ico('heart') + ' ' + fmt(maxHp) + ' HP</em></h3>' +
          '<p>이번 주말 모두가 같은 보스를 함께 공격해요 — 전투에서 입힌 누적 딜이 서버 월드 보스 HP에 합산됩니다.</p></div>' +
        '<div class="nc-ab-season"><span class="nc-ab-sid">' + ico('calendar') + ' 시즌 ' + esc(sea.id) + '</span>' +
          '<span class="nc-ab-timer">' + (sea.weekend ? ico('online') + ' <b>주말 개방 중</b>' : ico('hourglass') + ' 다음 주말 <b>' + fmtLeft(sea.left) + '</b> 후') + '</span>' +
          (isAdmin() && !sea.weekend ? '<span class="nc-admin-tag">' + ico('crown') + ' 관리자 테스트 모드 — 요일 무관 입장 가능</span>' : '') + '</div>' +
      '</div>' +
      '<div class="nc-wb-progress">' +
        '<div class="nc-wb-bar"><i style="width:' + pct.toFixed(2) + '%"></i></div>' +
        '<div class="nc-wb-nums"><span>공동 누적 딜 <b>' + fmt(total) + '</b></span><span>남은 HP <b>' + fmt(remain) + '</b> / ' + fmt(maxHp) + '</span><span>' + pct.toFixed(2) + '%</span></div>' +
      '</div>' +
      '<div class="nc-ab-summary">' +
        '<div class="nc-ab-sum"><i>내 주간 누적 딜</i><b>' + fmt(mineSeason) + '</b></div>' +
        '<div class="nc-ab-sum"><i>내 서버 순위</i><b>' + (myRank > 0 ? '#' + myRank : '—') + '</b></div>' +
        '<div class="nc-ab-sum"><i>내 통산 누적 딜</i><b>' + fmt(w.totalDamage) + '</b></div>' +
        '<button class="solid-btn nc-wb-go" type="button" data-wb-fight="1"' + (canEnter ? '' : ' disabled') + '>' + ico('sword') + (canEnter ? ' 월드 보스 도전' : '주말에 열려요') + '</button>' +
      '</div>' +
      '<p class="nc-wb-note">' + ico('bulb') + (sea.weekend ? '주말 개방 중 — 패배해도 입힌 딜은 누적됩니다!' : (isAdmin() ? '관리자 테스트 모드로 지금 입장할 수 있어요. 실제 유저 오픈은 ' + nextOpen + '입니다.' : '월드 보스는 ' + nextOpen + '에 열립니다.')) + '</p>' +
      '<h4 class="nc-sec-title">' + ico('gift') + ' 기여도 보상 <span class="nc-sec-sub">이번 주 내 누적 딜 기준</span></h4>' +
      '<div class="nc-tier-list">' + tiersHtml + '</div>' +
      '<h4 class="nc-sec-title">' + ico('trophy') + ' 서버 기여도 TOP 랭킹' +
        '<button class="ghost-btn sm nc-ab-refresh" type="button" data-wb-refresh="1">' + ico('refresh') + ' 새로고침</button></h4>' +
      '<div class="nc-ab-lb">' + rowsHtml + '</div>' +
    '</div>';
  }
  function bindWorldBoss(root, rerender) {
    var go = root.querySelector('[data-wb-fight]');
    if (go) go.addEventListener('click', function () { startWorldBoss(root, rerender); });
    root.querySelectorAll('[data-wb-tier]').forEach(function (b) {
      b.addEventListener('click', function () { claimWbTier(Number(b.getAttribute('data-wb-tier')) || 0, rerender); });
    });
    var rf = root.querySelector('[data-wb-refresh]');
    if (rf) rf.addEventListener('click', function () { loadWorldBoss(true).then(function () { if (rerender) rerender(); }); });
    if (!wbServerCache.data || wbServerCache.seasonId !== worldSeason().id) loadWorldBoss(false).then(function () { if (advMode === 'worldboss' && advRerender) advRerender(); });
  }
  function startWorldBoss(root, rerender) {
    if (!isEnabled('coopAndGift')) return;
    var sea = worldSeason();
    if (!sea.weekend && !isAdmin()) { BR().toast('협동 월드 보스는 주말(토·일 KST)에 열려요!', 'warn'); return; }
    if (!global.GachaTeamBattle) { BR().toast('배틀 모듈을 불러오지 못했어요.', 'warn'); return; }
    try {
      var ids = global.GachaParty ? global.GachaParty.ids(BR().state) : [];
      if (!ids.length && !Object.keys(BR().state.owned || {}).length) { BR().toast('출전할 카드가 없어요. 뽑기로 카드를 먼저 모아 주세요!', 'warn'); return; }
    } catch (e) {}
    stopAdvTimers();
    var pool = (BR().byGrade('SSS+') || []).filter(function (c) { return c && !c.deleted; });
    var bossCard = BR().card('sssp_off_08') || pool[0] || (BR().pool() || [])[0];
    if (!bossCard) { BR().toast('보스 카드를 찾을 수 없어요.', 'warn'); return; }
    var cfg = {
      label: ico('dragon') + ' 협동 월드 보스 · ' + WB_NAME,
      icon: ico('dragon'),
      phases: [{ foes: [{ card: bossCard, name: WB_NAME, hpMul: 18, atkMul: 1.0, defMul: 1.05, boss: true, spGain: 16, skillCd: 1 }], label: '월드 보스' }],
      foeMul: 1.15, skillMul: 1.1,
      tip: '주말 협동 월드 보스 — 공동 HP ' + fmt(WB_MAX_HP) + ' · 패배해도 입힌 딜은 누적됩니다' + (isAdmin() && !sea.weekend ? ' (관리자 테스트 모드)' : ''),
      onWin: function (S) {
        return worldBossResult(S, true, rerender);
      },
      onLose: function (S) {
        var res = worldBossResult(S, false, rerender);
        BR().recordResult('adventure', { win: false, mode: '월드 보스', reward: 0 });
        return res;
      },
      onBack: function () {
        if (global.GachaTeamBattle) global.GachaTeamBattle.teardown();
        if (rerender) rerender();
      }
    };
    global.GachaTeamBattle.mount(root, BR());
    var ok = global.GachaTeamBattle.startCustom(cfg);
    if (!ok && rerender) rerender();
  }
  function worldBossResult(S, won, rerender) {
    var foe = S && S.enemies && S.enemies[0];
    var dmg = 1;
    if (foe) dmg = Math.max(1, Math.round((Number(foe.maxHp) || 0) - Math.max(0, Number(foe.hp) || 0)));
    if (!foe) dmg = Math.max(1, Number(S && S.round) || 1);
    submitWorldDamage(dmg);
    if (won) {
      BR().recordResult('adventure', { win: true, mode: '월드 보스', reward: 0 });
      BR().logActivity('adventure', '🐉 주말 협동 월드 보스 공격 성공 · 딜 +' + fmt(dmg), { kind: 'worldboss', dmg: dmg });
    } else {
      BR().logActivity('adventure', '🐉 주말 협동 월드 보스 공격 · 딜 +' + fmt(dmg), { kind: 'worldboss', dmg: dmg });
    }
    var w = worldState();
    return {
      title: ico('dragon') + (won ? ' 월드 보스 격파!' : ' 월드 보스 공격 완료'),
      lines: [
        ico('impact') + ' 이번 전투 딜량 <b>' + fmt(dmg) + '</b> — 서버 월드 보스에 합산했어요!',
        ico('trophy') + ' 내 주간 누적 딜 <b>' + fmt(Number(w.seasonDamage[worldSeason().id]) || 0) + '</b> · 통산 <b>' + fmt(w.totalDamage) + '</b>',
        ico('bulb') + ' 협동 월드 보스 화면에서 기여도 보상을 받을 수 있어요.'
      ]
    };
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  🤝 친구 번개 품앗이 (+5 / 하루 1회 / 수령 상한 30)
   * ==================================================================== */
  var GIFT_AMOUNT = 5;
  var GIFT_CLAIM_DAILY_CAP = 30;
  function giftState() {
    var st = BR().state;
    if (!st.ncGift || typeof st.ncGift !== 'object') st.ncGift = { sent: {}, claimedDay: '', claimedCount: 0, sentTotal: 0 };
    var g = st.ncGift;
    if (!g.sent || typeof g.sent !== 'object') g.sent = {};
    if (g.claimedDay !== kstDayKey()) { g.claimedDay = kstDayKey(); g.claimedCount = 0; }
    g.sentTotal = Math.max(0, Math.floor(Number(g.sentTotal) || 0));
    g.claimedCount = Math.max(0, Math.floor(Number(g.claimedCount) || 0));
    return g;
  }
  function sentToday(fid) {
    var g = giftState(); var day = kstDayKey();
    return !!(g.sent[day] && g.sent[day][fid]);
  }
  function giftBtnHtml(fid) {
    if (!isEnabled('coopAndGift')) return '';
    var done = sentToday(fid);
    return '<button class="friend-gift nc-gift-btn' + (done ? ' is-done' : '') + '" data-ncgift="' + esc(fid) + '" type="button"' + (done ? ' disabled' : '') + ' title="' + esc(fid) + ' 님에게 번개 +5 선물 (하루 1회)">' +
      ico('stamina') + (done ? ' 오늘 선물 완료' : ' 번개 +5') + '</button>';
  }
  function sendGift(fid, nick) {
    if (!isEnabled('coopAndGift')) return Promise.resolve(false);
    if (!fid || fid === (BR().me() || {}).id) return Promise.resolve(false);
    if (sentToday(fid)) { BR().toast('오늘은 이미 이 친구에게 번개를 보냈어요.', 'warn'); return Promise.resolve(false); }
    var fb = FB(); if (!fb) return Promise.resolve(false);
    var g = giftState(), me = BR().me(), day = kstDayKey();
    var key = encodeURIComponent(me.id + '__' + day);
    var rec = { from: me.id, fromNick: (BR().state.profile && BR().state.profile.nick) || me.nick || me.id, amount: GIFT_AMOUNT, day: day, t: Date.now(), claimed: false };
    return fb.put('/gifts/' + encodeURIComponent(fid) + '/' + key, rec).then(function () {
      if (!g.sent[day]) g.sent[day] = {};
      g.sent[day][fid] = Date.now();
      g.sentTotal += 1;
      BR().saveState({ immediate: true });
      BR().logActivity('social', '⚡ @' + fid + ' 님에게 번개 +' + GIFT_AMOUNT + ' 선물', { target: '@' + fid, amount: GIFT_AMOUNT });
      BR().toast('@' + fid + ' 님에게 번개 +' + GIFT_AMOUNT + '을 보냈어요!', 'gold');
      return true;
    }, function () { BR().toast('번개 선물을 보내지 못했어요. 잠시 후 다시 시도해 주세요.', 'warn'); return false; });
  }
  var giftInbox = { list: null, loading: null };
  function loadGiftInbox(force) {
    var fb = FB(); if (!fb) return Promise.resolve([]);
    if (giftInbox.list && !force) return Promise.resolve(giftInbox.list);
    if (giftInbox.loading && !force) return giftInbox.loading;
    var me = BR().me(); if (!me) return Promise.resolve([]);
    giftInbox.loading = fb.get('/gifts/' + encodeURIComponent(me.id)).then(function (map) {
      var list = [];
      if (map && typeof map === 'object') {
        Object.keys(map).forEach(function (k) {
          var r = map[k]; if (!r || typeof r !== 'object' || r.claimed) return;
          list.push({ key: k, from: r.from || '', fromNick: r.fromNick || r.from || '', amount: Math.max(1, Number(r.amount) || GIFT_AMOUNT), day: r.day || '', t: Number(r.t) || 0 });
        });
      }
      list.sort(function (a, b) { return (b.t || 0) - (a.t || 0); });
      giftInbox.list = list; giftInbox.loading = null; return list;
    }, function () { giftInbox.loading = null; return giftInbox.list || []; });
    return giftInbox.loading;
  }
  function giftInboxHtml() {
    if (!isEnabled('coopAndGift')) return '';
    var g = giftState();
    var left = Math.max(0, GIFT_CLAIM_DAILY_CAP - (g.claimedCount || 0));
    return '<div class="nc-giftbox" id="ncGiftBox">' +
      '<div class="nc-gb-head"><span class="nc-gb-ic">' + ico('gift') + '</span>' +
        '<div class="nc-gb-tx"><b>번개 선물함</b><i>친구가 보낸 번개 — 하루 최대 ' + GIFT_CLAIM_DAILY_CAP + '개까지 받을 수 있어요 (오늘 수령 ' + fmt(g.claimedCount) + '/' + GIFT_CLAIM_DAILY_CAP + ' · 남은 ' + fmt(left) + ')</i></div></div>' +
      '<div class="nc-gb-body" id="ncGiftList"><p class="nc-gb-loading">선물함을 불러오는 중…</p></div>' +
    '</div>';
  }
  function mountGiftBox(host, refresh) {
    if (!host) return;
    loadGiftInbox(true).then(function (list) {
      if (!document.body.contains(host)) return;
      var g = giftState();
      var left = Math.max(0, GIFT_CLAIM_DAILY_CAP - (g.claimedCount || 0));
      var body = host.querySelector('#ncGiftList') || host;
      if (!list.length) {
        body.innerHTML = '<p class="empty-note">받은 번개 선물이 없어요. 친구 목록에서 친구에게 번개 +5를 보내 보세요!</p>';
        return;
      }
      var total = list.reduce(function (s, x) { return s + x.amount; }, 0);
      var claimable = Math.min(total, left);
      body.innerHTML =
        '<div class="nc-gift-list">' + list.slice(0, 8).map(function (x) {
          return '<span class="nc-gift-item">' + ico('stamina') + ' <b>@' + esc(x.from) + '</b> <em>+' + x.amount + '</em></span>';
        }).join('') + (list.length > 8 ? '<span class="nc-gift-more">외 ' + (list.length - 8) + '개</span>' : '') + '</div>' +
        '<div class="nc-gift-act">' +
          '<span class="nc-gift-total">받은 선물 <b>' + list.length + '개</b> · 합계 <b>' + ico('stamina') + ' +' + fmt(total) + '</b></span>' +
          '<button class="solid-btn sm" id="ncGiftClaimAll" type="button"' + (claimable > 0 ? '' : ' disabled') + '>' + ico('gift') + (claimable > 0 ? ' 일괄 수령 (+' + fmt(claimable) + ')' : ' 오늘 수령 한도 도달') + '</button>' +
        '</div>';
      var claimBtn = body.querySelector('#ncGiftClaimAll');
      if (claimBtn) claimBtn.addEventListener('click', function () { claimAllGifts(list, refresh); });
    });
  }
  function claimAllGifts(list, refresh) {
    if (!isEnabled('coopAndGift')) return;
    var g = giftState(), fb = FB(), me = BR().me(); if (!fb || !me) return;
    var left = Math.max(0, GIFT_CLAIM_DAILY_CAP - (g.claimedCount || 0));
    if (left < GIFT_AMOUNT) { BR().toast('오늘 받을 수 있는 번개 선물 한도를 다 채웠어요.', 'warn'); return; }
    var chosen = [], sum = 0;
    list.forEach(function (x) {
      if (sum + x.amount <= left) { chosen.push(x); sum += x.amount; }
    });
    if (!chosen.length) { BR().toast('오늘 수령 한도가 부족해요.', 'warn'); return; }
    var jobs = chosen.map(function (x) {
      return fb.patch('/gifts/' + encodeURIComponent(me.id) + '/' + encodeURIComponent(x.key), { claimed: true, claimedAt: Date.now() })
        .then(function () { return x; }, function () { return null; });
    });
    Promise.all(jobs).then(function (done) {
      var okList = done.filter(Boolean);
      var got = 0;
      okList.forEach(function (x) { got += x.amount; });
      if (got <= 0) { BR().toast('선물을 수령하지 못했어요. 잠시 후 다시 시도해 주세요.', 'warn'); return; }
      var added = BR().addStamina ? BR().addStamina(got) : got;
      g.claimedCount = Math.min(GIFT_CLAIM_DAILY_CAP, (g.claimedCount || 0) + got);
      giftInbox.list = null;
      BR().saveState({ immediate: true });
      BR().logActivity('social', '⚡ 친구 번개 선물 일괄 수령 · 번개 +' + fmt(got), { amount: got });
      BR().toast('번개 선물을 받았어요! ' + ico('stamina') + ' +' + fmt(added != null ? added : got), 'gold');
      if (refresh) refresh();
    });
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  👑 관리자 — 신규 기능 공개 설정
   * ==================================================================== */
  function renderAdminFlags(body, refresh) {
    if (!isAdmin()) { body.innerHTML = '<p class="empty-note">권한이 없어요.</p>'; return; }
    function paint() {
      var rows = FLAG_KEYS.map(function (k) {
        var m = FLAG_META[k], on = FLAGS[k] === true;
        return '<div class="nc-flag-row' + (on ? ' is-on' : '') + '" data-flag-row="' + k + '">' +
          '<span class="nc-flag-ic">' + m.ico() + '</span>' +
          '<span class="nc-flag-tx"><b>' + esc(m.name) + ' <em>' + (on ? '전체 유저 공개' : '관리자 전용') + '</em></b><i>' + esc(m.sub) + '</i></span>' +
          '<button class="nc-flag-sw' + (on ? ' is-on' : '') + '" type="button" data-flag-toggle="' + k + '" aria-pressed="' + (on ? 'true' : 'false') + '">' +
            '<span class="nc-fsw-knob"></span><b>' + (on ? '전체 공개' : '관리자 전용') + '</b></button>' +
        '</div>';
      }).join('');
      body.innerHTML =
        '<div class="nc-flag-admin">' +
          '<div class="codes-note">' + ico('potion') + ' <b>신규 기능 공개 설정</b> — 4개 신규 콘텐츠를 테스트한 뒤 원클릭으로 <b>관리자 전용 ↔ 전체 유저 공개</b>를 전환해요. 기본값은 모두 <b>false(관리자 전용)</b>이며, 꺼져 있으면 일반 유저 화면·전투·리더보드에 해당 기능이 전혀 보이지 않아요. <code>/gacha/config/featureFlags</code> <span class="ce-owner">' + ico('crown') + ' Singmingee 전용</span></div>' +
          (flagsLoaded ? '' : '<p class="empty-note">플래그를 불러오는 중…</p>') +
          '<div class="nc-flag-list">' + rows + '</div>' +
          '<p class="nc-flag-note">' + ico('bulb') + ' 토글은 즉시 Firebase에 저장돼요. 공개로 바꾼 기능은 모든 유저가 다음 화면 갱신부터 볼 수 있고, 다시 관리자 전용으로 되돌리면 즉시 숨겨집니다. (관리자 계정은 플래그와 무관하게 항상 미리보기로 볼 수 있어요.)</p>' +
        '</div>';
      body.querySelectorAll('[data-flag-toggle]').forEach(function (b) {
        b.addEventListener('click', function () {
          if (b.disabled) return;
          var k = b.getAttribute('data-flag-toggle');
          var next = !FLAGS[k];
          b.disabled = true;
          setFlag(k, next).then(function () {
            BR().toast((FLAG_META[k] ? FLAG_META[k].name : k) + ' — ' + (next ? '전체 유저 공개로 전환했어요!' : '관리자 전용으로 되돌렸어요.'), 'gold');
            paint();
            if (refresh) refresh();
          }, function (err) {
            FLAGS[k] = !next;
            b.disabled = false;
            BR().toast('플래그 저장 실패: ' + (err && err.message ? err.message : err), 'warn');
          });
        });
      });
    }
    if (!flagsLoaded) loadFlags(true).then(paint, paint);
    else paint();
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  🎓 약점 격파 필수 튜토리얼 (SKIP · 닫기 없음 · weaknessBreak 활성 시에만)
   * ==================================================================== */
  var wtut = { open: false, step: 0, tough: 39, max: 39, replay: false, msg: '', timer: null };
  var WTUT_ELEMS = ['fire', 'ice', 'lightning', 'wind', 'quantum', 'imaginary', 'physical'];
  function wtutEnabled() { return isEnabled('weaknessBreak'); }
  function maybeStartWeaknessTutorial() {
    if (wtut.open || !wtutEnabled()) return;
    var br = BR(); if (!br || !br.me || !br.me()) return;
    var st = br.state;
    if (!st || st.weaknessTutDone) return;
    if (document.getElementById('ncWeakTutRoot')) return;
    if (wtut.timer) clearTimeout(wtut.timer);
    wtut.timer = setTimeout(function () {
      wtut.timer = null;
      if (wtut.open || !wtutEnabled()) return;
      var br2 = BR(); if (!br2 || !br2.me || !br2.me()) return;
      var s = br2.state; if (!s || s.weaknessTutDone) return;
      startWeaknessTutorial({ replay: false, mandatory: true });
    }, 1100);
  }
  function weakAtkBtnHtml(kind, key, name, sub, isWeak) {
    var m = ELEMENTS[key];
    return '<button class="nc-wt-atkcard' + (isWeak ? ' is-weak' : '') + '" type="button" data-wt-atk="' + kind + '" style="--ec:' + m.color + '">' +
      '<span class="nc-wt-card-art">' + elementBadgeKey(key) + '</span>' +
      '<b>' + esc(name) + '</b><i>' + esc(sub) + '</i>' +
      '<span class="nc-wt-atk">' + ico('sword') + ' 공격</span></button>';
  }
  function wtutEnemyHtml(broken) {
    var tr = Math.max(0, Math.min(100, wtut.tough / wtut.max * 100));
    return '<div class="nc-wt-enemy' + (broken ? ' is-broken' : '') + '">' +
      '<div class="nc-wt-enemy-top"><span class="nc-wt-enemy-av">' + ico('ogre') + '</span>' +
        '<div class="nc-wt-enemy-tx"><b>심연의 수호자</b><i>' + (broken ? '격파 상태 · 1턴 행동 불가' : '적 약점 속성 3개 · 강인성 게이지') + '</i></div>' +
        (broken ? '<span class="nc-wt-stun">' + ico('hourglass') + ' 기절</span>' : '') + '</div>' +
      '<div class="nc-wt-weakrow">' + ['fire', 'lightning', 'ice'].map(function (k) { return elementBadgeKey(k); }).join('') + '</div>' +
      '<div class="nc-wt-tough"><span class="nc-wt-tough-lb">' + ico('shield') + ' 강인성</span>' +
        '<span class="nc-wt-tough-bar"><i style="width:' + tr + '%"></i></span>' +
        '<b>' + wtut.tough + ' / ' + wtut.max + '</b></div>' +
    '</div>';
  }
  function renderWeaknessTutorial() {
    var root = document.getElementById('ncWeakTutRoot');
    if (!root) return;
    var step = wtut.step;
    var html = '';
    if (step === 0) {
      html =
        '<p class="nc-wt-kicker">' + ico('bolt') + ' 약점 격파 필수 튜토리얼 · 1 / 4</p>' +
        '<h3>' + ico('sparkle') + ' 7속성 배지 읽는 법</h3>' +
        '<p class="nc-wt-desc">이제 모든 카드에 <b>속성</b>이 있어요. 카드 이름 옆과 전투 화면에서 이 배지를 보게 됩니다.</p>' +
        '<div class="nc-wt-elems">' + WTUT_ELEMS.map(function (k) {
          var m = ELEMENTS[k];
          return '<span class="nc-wt-elem" style="--ec:' + m.color + '">' + elementBadgeKey(k) + '<i>' + (k === 'fire' ? '불꽃' : k === 'ice' ? '얼음' : k === 'lightning' ? '전격' : k === 'wind' ? '질풍' : k === 'quantum' ? '양자' : k === 'imaginary' ? '허수' : '물리') + '</i></span>';
        }).join('') + '</div>' +
        '<p class="nc-wt-tip">' + ico('bulb') + ' 적마다 <b>약점 속성 2~3개</b>가 정해져 있어요. 내 카드의 속성이 적의 약점과 같으면 강인성을 깎을 수 있습니다!</p>' +
        '<div class="nc-wt-actions"><span class="nc-wt-step">1 / 4</span><button class="solid-btn" type="button" data-wt-next="1">다음 →</button></div>';
    } else if (step === 1) {
      html =
        '<p class="nc-wt-kicker">' + ico('bolt') + ' 약점 격파 필수 튜토리얼 · 2 / 4</p>' +
        '<h3>' + ico('target') + ' 적의 약점 속성과 강인성 게이지</h3>' +
        '<p class="nc-wt-desc">전투에서 적 카드 위에 <b>약점 속성 배지</b>와 <b>흰색 강인성 게이지</b>가 표시돼요.</p>' +
        wtutEnemyHtml(false) +
        '<ul class="nc-wt-list">' +
          '<li><b>' + ico('target') + ' 약점 속성</b> — 적 머리 위 3개 배지. 이 속성으로 공격하면 강인성이 깎여요.</li>' +
          '<li><b>' + ico('shield') + ' 강인성 게이지</b> — 흰색 막대. 0이 되면 <b>약점 격파</b>가 발동해요!</li>' +
          '<li><b>' + ico('ban') + ' 다른 속성</b> — 약점이 아닌 속성으로는 강인성이 줄지 않아요.</li>' +
        '</ul>' +
        '<div class="nc-wt-actions"><span class="nc-wt-step">2 / 4</span><button class="solid-btn" type="button" data-wt-next="2">다음 →</button></div>';
    } else if (step === 2) {
      html =
        '<p class="nc-wt-kicker">' + ico('bolt') + ' 약점 격파 필수 튜토리얼 · 3 / 4</p>' +
        '<h3>' + ico('sword') + ' 약점 속성 카드로 공격해서 강인성 0 만들기</h3>' +
        '<p class="nc-wt-desc">적의 약점은 <b>화염 · 번개 · 빙결</b>. 약점인 <b>화염 카드</b>를 눌러 3번 공격해 흰색 강인성 게이지를 0으로 만들어 보세요!</p>' +
        wtutEnemyHtml(false) +
        '<div class="nc-wt-cards">' +
          weakAtkBtnHtml('weak', 'fire', '불꽃 마도서', '화염 속성 · 적 약점 O', true) +
          weakAtkBtnHtml('wrong', 'wind', '질풍의 깃털', '바람 속성 · 적 약점 X', false) +
        '</div>' +
        (wtut.msg ? '<p class="nc-wt-msg" id="ncWtMsg">' + wtut.msg + '</p>' : '<p class="nc-wt-msg" id="ncWtMsg"></p>') +
        '<div class="nc-wt-actions"><span class="nc-wt-step">3 / 4</span><span class="nc-wt-noskip">' + ico('lock') + ' 이 단계를 완료해야 넘어갈 수 있어요</span></div>';
    } else {
      html =
        '<p class="nc-wt-kicker">' + ico('bolt') + ' 약점 격파 필수 튜토리얼 · 4 / 4</p>' +
        '<h3 class="nc-wt-breaktx">' + ico('impact') + ' 약점 격파 발동!</h3>' +
        wtutEnemyHtml(true) +
        '<div class="nc-wt-breakfx"><b>약점 격파!</b><span>추가 피해 <em>+1,240</em></span></div>' +
        '<ul class="nc-wt-list">' +
          '<li><b>' + ico('hourglass') + ' 1턴 행동 불가</b> — 격파된 적은 다음 턴을 그냥 건너뜁니다.</li>' +
          '<li><b>' + ico('impact') + ' 격파 추가 피해</b> — 강인성이 0이 되는 순간 큰 추가 피해가 들어갑니다.</li>' +
          '<li><b>' + ico('refresh') + ' 강인성 재충전</b> — 행동 불가 턴이 끝나면 흰색 강인성 게이지가 가득 다시 차요.</li>' +
        '</ul>' +
        '<p class="nc-wt-tip">' + ico('bulb') + ' 전투 중 적 카드 위 배지와 흰색 게이지를 보고, 약점 속성 카드로 집중 공격해 <b>약점 격파</b>를 노려 보세요!</p>' +
        '<div class="nc-wt-actions"><span class="nc-wt-step">4 / 4</span><button class="solid-btn" type="button" data-wt-done="1">' + ico('check') + ' 튜토리얼 완료</button></div>';
    }
    root.innerHTML = '<div class="nc-wt-scrim"></div><div class="nc-wt-card" role="dialog" aria-modal="true" aria-label="약점 격파 튜토리얼">' + html + '</div>';
    bindWeaknessTutorial(root);
  }
  function bindWeaknessTutorial(root) {
    root.querySelectorAll('[data-wt-next]').forEach(function (b) {
      b.addEventListener('click', function () {
        wtut.step = Math.max(0, Math.min(3, Number(b.getAttribute('data-wt-next')) || 0));
        wtut.msg = '';
        if (window.Sound && window.Sound.ui) { try { window.Sound.ui('tap'); } catch (e) {} }
        renderWeaknessTutorial();
      });
    });
    root.querySelectorAll('[data-wt-atk]').forEach(function (b) {
      b.addEventListener('click', function () {
        var kind = b.getAttribute('data-wt-atk');
        if (wtut.step !== 2) return;
        if (kind === 'wrong') {
          wtut.msg = ico('ban') + ' 바람 속성은 적의 약점이 아니에요! 강인성이 줄지 않았습니다. <b>화염 카드</b>로 공격해 보세요.';
          if (window.Sound && window.Sound.ui) { try { window.Sound.ui('warn'); } catch (e) {} }
          renderWeaknessTutorial();
          return;
        }
        wtut.tough = Math.max(0, wtut.tough - 13);
        wtut.msg = ico('check') + ' 화염 속성 적중! 강인성 -13 → <b>' + wtut.tough + ' / ' + wtut.max + '</b>';
        if (window.Sound && window.Sound.battle && window.Sound.battle.hit) { try { window.Sound.battle.hit(); } catch (e) {} }
        if (wtut.tough <= 0) {
          wtut.step = 3;
          wtut.msg = '';
          if (window.Sound && window.Sound.battle && window.Sound.battle.counter) { try { window.Sound.battle.counter(); } catch (e) {} }
          if (window.Sound && window.Sound.ui) { try { window.Sound.ui('gold'); } catch (e) {} }
        }
        renderWeaknessTutorial();
      });
    });
    var done = root.querySelector('[data-wt-done]');
    if (done) done.addEventListener('click', finishWeaknessTutorial);
  }
  function startWeaknessTutorial(opts) {
    if (!wtutEnabled()) return false;
    if (wtut.open) return false;
    wtut.open = true;
    wtut.step = 0;
    wtut.tough = 39; wtut.max = 39;
    wtut.msg = '';
    wtut.replay = !!(opts && opts.replay);
    var old = document.getElementById('ncWeakTutRoot');
    if (old) old.parentNode.removeChild(old);
    var root = document.createElement('div');
    root.id = 'ncWeakTutRoot';
    root.className = 'nc-wt-root';
    wtut.prevOverflow = document.body.style.overflow;
    document.body.appendChild(root);
    document.body.classList.add('nc-wt-on');
    renderWeaknessTutorial();
    if (window.Sound && window.Sound.ui) { try { window.Sound.ui('open'); } catch (e) {} }
    return true;
  }
  function finishWeaknessTutorial() {
    if (!wtut.open) return;
    var br = BR();
    if (br && br.state) {
      br.state.weaknessTutDone = true;
      if (br.saveState) br.saveState({ immediate: true });
      if (br.logActivity) br.logActivity('profile', '🎓 약점 격파 필수 튜토리얼 완료', { kind: 'weaknessTut' });
    }
    wtut.open = false;
    document.body.classList.remove('nc-wt-on');
    if (wtut.prevOverflow != null) document.body.style.overflow = wtut.prevOverflow;
    var el = document.getElementById('ncWeakTutRoot'); if (el) el.parentNode.removeChild(el);
    if (window.Sound && window.Sound.ui) { try { window.Sound.ui('gold'); } catch (e) {} }
    if (br && br.toast) br.toast('약점 격파 튜토리얼 완료! 이제 약점을 노려 격파해 보세요.', 'gold');
  }
  function syncReplayButton() {
    var btn = document.getElementById('ncWeakTutOpen');
    if (btn) btn.hidden = !wtutEnabled();
  }
  /* ESC 로 닫히지 않게 — 열려 있을 때 ESC 는 소비만 함 */
  document.addEventListener('keydown', function (ev) {
    if (wtut.open && (ev.key === 'Escape' || ev.key === 'Esc')) { ev.preventDefault(); ev.stopPropagation(); }
  }, true);
  function onUserReady() {
    syncReplayButton();
    loadFlags(true).then(function () {
      syncReplayButton();
      maybeStartWeaknessTutorial();
    }, function () {});
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  어드벤처 연결 · 초기화
   * ==================================================================== */
  function bindAdventure(root, mode, rerender) {
    stopAdvTimers();
    advRoot = root; advMode = mode; advRerender = rerender;
    if (mode === 'abyss') bindAbyss(root, rerender);
    else if (mode === 'worldboss') bindWorldBoss(root, rerender);
  }
  function init() {
    loadFlags(false);
    syncReplayButton();
    var btn = document.getElementById('ncWeakTutOpen');
    if (btn) btn.addEventListener('click', function () { startWeaknessTutorial({ replay: true }); });
    document.addEventListener('visibilitychange', function () { if (!document.hidden) loadFlags(true); });
  }

  global.NebulaNewContent = {
    FLAG_KEYS: FLAG_KEYS, FLAG_META: FLAG_META, FLAGS: function () { return FLAGS; },
    isAdmin: isAdmin, flagOn: flagOn, isEnabled: isEnabled, loadFlags: loadFlags, setFlag: setFlag, saveFlags: saveFlags,
    ELEMENTS: ELEMENTS, ELEM_ORDER: ELEM_ORDER, elementOf: elementOf, elementBadge: elementBadge, elementBadgeKey: elementBadgeKey,
    weaknessesFor: weaknessesFor,
    TITLES: TITLES, FRAMES: FRAMES, titleById: titleById, frameById: frameById, titleUnlocked: titleUnlocked, frameUnlocked: frameUnlocked,
    titleBadgeById: titleBadgeById, frameClass: frameClass,
    profilePickerHtml: profilePickerHtml, bindProfilePicker: bindProfilePicker, applyProfilePreview: applyProfilePreview,
    abyssSeason: abyssSeason, abyssHtml: abyssHtml, bindAdventure: bindAdventure, stopAdvTimers: stopAdvTimers, abyssFloorDef: abyssFloorDef,
    worldSeason: worldSeason, worldBossHtml: worldBossHtml,
    giftBtnHtml: giftBtnHtml, sendGift: sendGift, giftInboxHtml: giftInboxHtml, mountGiftBox: mountGiftBox, sentToday: sentToday,
    renderAdminFlags: renderAdminFlags,
    startWeaknessTutorial: startWeaknessTutorial, maybeStartWeaknessTutorial: maybeStartWeaknessTutorial,
    onUserReady: onUserReady, syncReplayButton: syncReplayButton, isWeaknessTutOpen: function () { return wtut.open; },
    /* 검증용 */
    debug: function () { return { flags: FLAGS, flagsLoaded: flagsLoaded, abyssLb: abyssLbCache, wb: wbServerCache, giftInbox: giftInbox }; }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})(window);
