/* =============================================================================
 *  js/deco.js  ·  🎨 꾸미기 상점 (v204)
 * -----------------------------------------------------------------------------
 *  · 세련된 배경 테마 10종 — 홈 · 도약 · 모달 전체 분위기 전환 (html[data-theme])
 *  · 닉네임 그라데이션 · 카드 테두리 오로라 — 성운 크레딧으로 구매 후 [적용하기]
 *  · 관리자(Singmingee) 계정은 구매 없이 전권 무료 체험 ([적용하기] 바로 사용)
 *    → 일반 유저 UI 에는 관리자 문구를 노출하지 않습니다.
 *  · 장착값은 state.profile.theme / nickGrad / cardAura, 보유는 state.unlockedDecos
 *  · 공개 프로필(/gacha/profiles/{id}) 에도 실려 홈 · 리더보드 · 미니 채팅 ·
 *    접속 중 목록에 닉네임 그라데이션이 자연스럽게 반영됩니다.
 * ========================================================================== */
(function (global) {
  'use strict';

  function BR() { return global.GachaBattleBridge || null; }
  function FB() { return global.GachaFB || null; }
  function ST() { var b = BR(); return b ? b.state : null; }
  function ME() { var b = BR(); try { return b && b.me ? b.me() : null; } catch (e) { return null; } }
  function isAdmin() {
    try { var me = ME(); return !!(me && /^singmingee$/i.test(me.id || '')); } catch (e) { return false; }
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmt(n) { try { return Number(n || 0).toLocaleString('ko-KR'); } catch (e) { return String(n || 0); } }
  function icoSafe(name) { try { if (typeof global.ico === 'function') return global.ico(name); } catch (e) {} return ''; }
  function toast(m, k) { var b = BR(); if (b && b.toast) { try { b.toast(m, k); } catch (e) {} } }
  function uiSfx(k) { try { if (global.Sound && global.Sound.ui) global.Sound.ui(k); } catch (e) {} }

  /* ── 🎨 배경 테마 10종 ────────────────────────────────────────────────── */
  var THEMES = [
    { id: 'nebula',   name: '네뷸라 나이트',     sub: '기본 · 깊은 우주의 보랏빛 별빛',       price: 0,     colors: ['#8b7dff', '#ff6fb5', '#5ce1b9'] },
    { id: 'aurora',   name: '오로라 프리즘',     sub: '청록과 보랏빛이 흐르는 오로라',        price: 2400,  colors: ['#3ef0c0', '#5aa8ff', '#a06bff'] },
    { id: 'rosegold', name: '로즈 골드 벨벳',    sub: '벨벳 같은 와인빛과 로즈 골드',         price: 3200,  colors: ['#ff9aa8', '#ffd3a5', '#b03060'] },
    { id: 'cyber',    name: '사이버 네온 시티',  sub: '네온 마젠타 · 전기 시안의 밤거리',     price: 4000,  colors: ['#ff3df0', '#25e8ff', '#7d5bff'] },
    { id: 'abyss',    name: '딥 오션 어비스',    sub: '깊은 바다의 고요한 블루',             price: 4800,  colors: ['#2a7dff', '#22d3ee', '#154a8a'] },
    { id: 'sunset',   name: '선셋 앰버',         sub: '해 질 녘 앰버와 자줏빛 노을',          price: 5600,  colors: ['#ff9d4d', '#ff5d73', '#7b3fa0'] },
    { id: 'frost',    name: '크리스탈 프로스트', sub: '얼음 결정처럼 맑은 크리스탈 블루',      price: 6400,  colors: ['#a8ecff', '#e6f4ff', '#7aa8ff'] },
    { id: 'blossom',  name: '체리 블라썸 미드나잇', sub: '자정에 흩날리는 벚꽃 핑크',       price: 7600,  colors: ['#ff9ecb', '#ffc2e0', '#8b5bff'] },
    { id: 'emerald',  name: '에메랄드 포레스트', sub: '숲 속 이끼와 에메랄드 빛',             price: 8800,  colors: ['#43e08a', '#c8f57a', '#1f7a5c'] },
    { id: 'eclipse',  name: '이클립스 골드',     sub: '개기일식의 검은 밤과 황금빛',          price: 12000, colors: ['#ffd166', '#ffb347', '#ff7a45'] }
  ];

  /* ── ✨ 닉네임 그라데이션 ─────────────────────────────────────────────── */
  var NICK_GRADS = [
    { id: 'ng_aurora', name: '오로라',   sub: '청록 → 하늘 → 보라',             price: 1200, colors: ['#5cf2d6', '#5aa8ff', '#b48cff'] },
    { id: 'ng_sunset', name: '선셋',     sub: '앰버 → 코랄 → 핑크',             price: 1600, colors: ['#ffd166', '#ff8f5c', '#ff5d8f'] },
    { id: 'ng_rose',   name: '로즈',     sub: '블러시 → 로즈 → 바이올렛',        price: 2000, colors: ['#ffb3c8', '#ff6fa5', '#d65bff'] },
    { id: 'ng_ocean',  name: '오션',     sub: '민트 → 아쿠아 → 코발트',          price: 2400, colors: ['#7ff0ff', '#4aa8ff', '#6c7dff'] },
    { id: 'ng_gold',   name: '골드',     sub: '샴페인 → 골드 → 앰버',            price: 2800, colors: ['#fff1b8', '#ffd166', '#ffb347'] },
    { id: 'ng_prism',  name: '프리즘',   sub: '무지개 5색 홀로그램',             price: 3600, colors: ['#ff8fb8', '#ffd166', '#7cf5c4'] }
  ];

  /* ── 🃏 카드 테두리 오로라 ────────────────────────────────────────────── */
  var CARD_AURAS = [
    { id: 'au_aurora', name: '오로라 오라',   sub: '청록 · 보라 · 핑크가 도는 오로라', price: 2000, colors: ['#7ff0ff', '#b48cff', '#ff9ecd'] },
    { id: 'au_gold',   name: '이클립스 골드', sub: '황금빛으로 타오르는 테두리',       price: 3500, colors: ['#ffd166', '#ff9a3d', '#fff1b8'] },
    { id: 'au_rose',   name: '크림슨 로즈',   sub: '붉은 장미빛과 자줏빛 오라',         price: 5000, colors: ['#ff5d8f', '#ff9ecd', '#b06bff'] }
  ];

  function themeById(id) { for (var i = 0; i < THEMES.length; i++) if (THEMES[i].id === id) return THEMES[i]; return null; }
  function gradById(id) { for (var i = 0; i < NICK_GRADS.length; i++) if (NICK_GRADS[i].id === id) return NICK_GRADS[i]; return null; }
  function auraById(id) { for (var i = 0; i < CARD_AURAS.length; i++) if (CARD_AURAS[i].id === id) return CARD_AURAS[i]; return null; }
  function listOf(kind) { return kind === 'theme' ? THEMES : (kind === 'grad' ? NICK_GRADS : (kind === 'aura' ? CARD_AURAS : [])); }
  function itemOf(kind, id) { return kind === 'theme' ? themeById(id) : (kind === 'grad' ? gradById(id) : (kind === 'aura' ? auraById(id) : null)); }
  function keyOf(kind, id) { return kind + ':' + id; }

  function unlockedMap(s) {
    s = s || ST() || {};
    if (!s.unlockedDecos || typeof s.unlockedDecos !== 'object' || Array.isArray(s.unlockedDecos)) s.unlockedDecos = {};
    return s.unlockedDecos;
  }
  /** 보유 여부 — 기본 테마(가격 0) · 관리자(Singmingee)는 항상 true */
  function owned(kind, id, s) {
    var it = itemOf(kind, id);
    if (!it) return false;
    if (kind === 'theme' && it.id === 'nebula') return true;
    if (isAdmin()) return true;
    s = s || ST() || {};
    return !!((s.unlockedDecos && typeof s.unlockedDecos === 'object') && s.unlockedDecos[keyOf(kind, id)]);
  }

  function profileOfState(s) {
    s = s || ST();
    if (!s) return {};
    if (!s.profile || typeof s.profile !== 'object') s.profile = {};
    return s.profile;
  }
  /** 지금 장착한 값 */
  function applied(s) {
    s = s || ST() || {};
    var p = s.profile || {};
    var th = themeById(p.theme) ? p.theme : 'nebula';
    return {
      theme: th,
      grad: (gradById(p.nickGrad) && owned('grad', p.nickGrad, s)) ? p.nickGrad : '',
      aura: (auraById(p.cardAura) && owned('aura', p.cardAura, s)) ? p.cardAura : ''
    };
  }
  function gradClass(gradId) { return gradById(gradId) ? 'nc-nick-grad nck-' + gradId : ''; }
  function auraClass(auraId) { return auraById(auraId) ? 'nc-aura-' + auraId : ''; }

  /** 🎨 지금 장착한 테마 · 그라데이션 · 카드를 문서 전체에 적용 */
  function applyAll() {
    try {
      var s = (global.GachaBattleBridge && GachaBattleBridge.state) ? GachaBattleBridge.state : null;
      var me = ME();
      var ap = (me && s) ? applied(s) : { theme: 'nebula', grad: '', aura: '' };
      var el = document.documentElement;
      if (el) {
        el.setAttribute('data-theme', ap.theme || 'nebula');
        if (ap.grad) el.setAttribute('data-nick-grad', ap.grad); else el.removeAttribute('data-nick-grad');
        if (ap.aura) el.setAttribute('data-card-aura', ap.aura); else el.removeAttribute('data-card-aura');
      }
      return ap;
    } catch (e) { return { theme: 'nebula', grad: '', aura: '' }; }
  }

  /* ── 💰 구매 · 장착 ──────────────────────────────────────────────────── */
  function buy(kind, id) {
    var b = BR(), s = ST();
    if (!s) return { error: '상태를 읽지 못했어요' };
    var it = itemOf(kind, id);
    if (!it) return { error: '상품을 찾지 못했어요' };
    if (owned(kind, id, s)) { toast('이미 보유한 상품이에요.', 'warn'); return { error: 'owned' }; }
    var price = Number(it.price) || 0;
    var have = Number(s.credits) || 0;
    if (have < price) {
      toast('성운 크레딧이 부족해요. (필요 ' + fmt(price) + ' · 보유 ' + fmt(have) + ')', 'warn');
      return { error: 'insufficient' };
    }
    s.credits = Math.max(0, have - price);
    unlockedMap(s)[keyOf(kind, id)] = Date.now();
    if (global.NebulaBounty) { try { global.NebulaBounty.bump('spend', price); } catch (e) {} }
    if (b && b.saveState) b.saveState({ immediate: true });
    if (b && b.logActivity) b.logActivity('shop', '🎨 꾸미기 상점 — ' + it.name + ' (' + (kind === 'theme' ? '테마' : (kind === 'grad' ? '닉네임 그라데이션' : '카드 테두리')) + ') 해금 (성운 크레딧 -' + fmt(price) + ')',
      { item: it.name, decoKind: kind, currency: 'credits', price: price });
    toast('🎨 ' + it.name + ' 해금! [적용하기]를 누르면 바로 장착돼요.', 'gold');
    uiSfx('gold');
    return { ok: true, item: it };
  }

  function equip(kind, id) {
    var b = BR(), s = ST();
    if (!s) return { error: '상태를 읽지 못했어요' };
    var it = itemOf(kind, id);
    if (!it) return { error: '상품을 찾지 못했어요' };
    if (!owned(kind, id, s)) return { error: 'not_owned' };
    var p = profileOfState(s);
    if (kind === 'theme') p.theme = (id === 'nebula') ? '' : id;
    else if (kind === 'grad') p.nickGrad = id;
    else if (kind === 'aura') p.cardAura = id;
    p.updatedAt = Date.now();
    if (b && b.saveState) b.saveState({ immediate: true });
    if (b && b.publishProfile) { try { b.publishProfile(false); } catch (e) {} }
    applyAll();
    try { if (b && b.renderHome) b.renderHome(); } catch (e) {}
    try { if (b && b.renderAccount) b.renderAccount(); } catch (e) {}
    toast('🎨 ' + it.name + ' 적용 완료!' + (kind === 'theme' ? ' 전체 화면 분위기가 바뀌었어요.' : (kind === 'grad' ? ' 닉네임이 반짝여요.' : ' 카드 테두리가 빛나요.')), 'gold');
    uiSfx('on');
    return { ok: true, item: it };
  }

  function unequip(kind) {
    var b = BR(), s = ST();
    if (!s) return { error: '상태를 읽지 못했어요' };
    var p = profileOfState(s);
    if (kind === 'theme') p.theme = '';
    else if (kind === 'grad') p.nickGrad = '';
    else if (kind === 'aura') p.cardAura = '';
    p.updatedAt = Date.now();
    if (b && b.saveState) b.saveState({ immediate: true });
    if (b && b.publishProfile) { try { b.publishProfile(false); } catch (e) {} }
    applyAll();
    try { if (b && b.renderHome) b.renderHome(); } catch (e) {}
    try { if (b && b.renderAccount) b.renderAccount(); } catch (e) {}
    return { ok: true };
  }

  /* ── 🛍️ 꾸미기 상점 UI ──────────────────────────────────────────────── */
  function swatchStyle(colors) {
    var c = colors || ['#8b7dff', '#ff6fb5', '#5ce1b9'];
    return '--c1:' + c[0] + ';--c2:' + (c[1] || c[0]) + ';--c3:' + (c[2] || c[0]) + ';';
  }
  function actionBtn(kind, id, isApplied, isOwned, credits, price) {
    var k = esc(keyOf(kind, id));
    if (isApplied) return '<button class="solid-btn sm deco-btn is-on" type="button" disabled data-deco-applied="' + k + '">' + icoSafe('check') + ' 적용 중</button>';
    if (isOwned) return '<button class="solid-btn sm deco-btn" type="button" data-deco-equip="' + k + '">' + icoSafe('sparkle') + ' 적용하기</button>';
    var can = credits >= price;
    return '<button class="solid-btn sm deco-btn buy" type="button" data-deco-buy="' + k + '"' + (can ? '' : ' disabled') + '>' +
      icoSafe('credit') + ' 구매 · ' + fmt(price) + '</button>';
  }

  function themeCardHtml(t, s, credits, admin) {
    var ap = applied(s);
    var isApplied = (ap.theme === t.id);
    var isOwned = owned('theme', t.id, s);
    var c = t.colors;
    return '<div class="deco-item deco-theme' + (isApplied ? ' is-applied' : '') + (isOwned ? ' is-owned' : '') + '" data-deco-item="' + esc(t.id) + '" style="' + swatchStyle(c) + '">' +
      '<span class="deco-swatch" style="background:radial-gradient(circle at 20% 15%,' + c[0] + '55,transparent 58%),radial-gradient(circle at 85% 20%,' + c[1] + '44,transparent 55%),linear-gradient(160deg,' + c[2] + '33,#080a16 78%);">' +
        '<i class="dot" style="background:' + c[0] + '"></i><i class="dot" style="background:' + c[1] + '"></i><i class="dot" style="background:' + c[2] + '"></i>' +
        '<em class="bar" style="background:linear-gradient(90deg,' + c[0] + ',' + c[1] + ')"></em>' +
      '</span>' +
      '<div class="deco-tx"><b>' + esc(t.name) + (isApplied ? ' <em class="deco-badge on">적용 중</em>' : (isOwned ? ' <em class="deco-badge">보유</em>' : '')) + '</b>' +
        '<i>' + esc(t.sub) + '</i>' +
        (isOwned ? '' : '<small>' + icoSafe('credit') + ' ' + fmt(t.price) + '</small>') +
      '</div>' +
      actionBtn('theme', t.id, isApplied, isOwned, credits, t.price) +
    '</div>';
  }
  function gradRowHtml(g, s, credits) {
    var ap = applied(s);
    var isApplied = (ap.grad === g.id);
    var isOwned = owned('grad', g.id, s);
    return '<div class="deco-item deco-row' + (isApplied ? ' is-applied' : '') + (isOwned ? ' is-owned' : '') + '" data-deco-item="' + esc(g.id) + '" style="' + swatchStyle(g.colors) + '">' +
      '<span class="deco-grad-preview nc-nick-grad nck-' + esc(g.id) + '">닉네임</span>' +
      '<div class="deco-tx"><b>' + esc(g.name) + (isApplied ? ' <em class="deco-badge on">적용 중</em>' : (isOwned ? ' <em class="deco-badge">보유</em>' : '')) + '</b>' +
        '<i>' + esc(g.sub) + '</i></div>' +
      actionBtn('grad', g.id, isApplied, isOwned, credits, g.price) +
    '</div>';
  }
  function auraRowHtml(a, s, credits) {
    var ap = applied(s);
    var isApplied = (ap.aura === a.id);
    var isOwned = owned('aura', a.id, s);
    return '<div class="deco-item deco-row' + (isApplied ? ' is-applied' : '') + (isOwned ? ' is-owned' : '') + '" data-deco-item="' + esc(a.id) + '" style="' + swatchStyle(a.colors) + '">' +
      '<span class="deco-aura-preview nc-aura-' + esc(a.id) + '"><i></i></span>' +
      '<div class="deco-tx"><b>' + esc(a.name) + (isApplied ? ' <em class="deco-badge on">적용 중</em>' : (isOwned ? ' <em class="deco-badge">보유</em>' : '')) + '</b>' +
        '<i>' + esc(a.sub) + '</i></div>' +
      actionBtn('aura', a.id, isApplied, isOwned, credits, a.price) +
    '</div>';
  }

  function renderShop(body, refresh) {
    if (!body) return;
    var s = ST();
    if (!s) { body.innerHTML = '<p class="empty-note">로그인이 필요해요.</p>'; return; }
    var credits = Number(s.credits) || 0;
    var admin = isAdmin();
    var total = THEMES.length + NICK_GRADS.length + CARD_AURAS.length;
    var ownedN = 0;
    THEMES.forEach(function (t) { if (owned('theme', t.id, s)) ownedN++; });
    NICK_GRADS.forEach(function (g) { if (owned('grad', g.id, s)) ownedN++; });
    CARD_AURAS.forEach(function (a) { if (owned('aura', a.id, s)) ownedN++; });
    var ap = applied(s);

    body.innerHTML =
      '<div class="deco-shop">' +
        '<div class="deco-head">' +
          '<b>' + icoSafe('sparkle') + ' 꾸미기 상점</b>' +
          '<span class="deco-sum">' + icoSafe('credit') + ' 성운 크레딧 <b>' + fmt(credits) + '</b> · 보유 <b>' + fmt(ownedN) + '</b>/' + total + '</span>' +
        '</div>' +
        (admin
          ? '<p class="deco-admin-note">' + icoSafe('crown') + ' <b>전권 체험</b> — 모든 테마와 꾸미기 아이템을 구매 없이 <b>[적용하기]</b>로 바로 사용할 수 있어요.</p>'
          : '<p class="deco-note">' + icoSafe('bulb') + ' <b>성운 크레딧</b>으로 구매하면 영구 보유 — <b>[적용하기]</b>를 누르면 바로 장착돼요. 테마는 <b>홈 · 도약 · 모달</b> 전체, 닉네임 그라데이션은 <b>홈 · 리더보드 · 미니 채팅 · 접속자 목록</b>, 카드 오로라는 <b>카드 전체</b>에 적용됩니다.</p>') +
        '<p class="deco-now">' + icoSafe('sparkle') + ' 지금 적용 — 테마 <b>' + esc((themeById(ap.theme) || THEMES[0]).name) + '</b>' +
          ' · 닉네임 <b>' + esc(ap.grad ? (gradById(ap.grad) || {}).name : '기본') + '</b>' +
          ' · 카드 오로라 <b>' + esc(ap.aura ? (auraById(ap.aura) || {}).name : '기본') + '</b></p>' +

        '<h4 class="deco-sec-h">' + icoSafe('sparkle') + ' 배경 테마 <span>10종</span></h4>' +
        '<div class="deco-grid">' + THEMES.map(function (t) { return themeCardHtml(t, s, credits, admin); }).join('') + '</div>' +

        '<h4 class="deco-sec-h">' + icoSafe('edit') + ' 닉네임 그라데이션 <span>' + NICK_GRADS.length + '종</span></h4>' +
        '<div class="deco-list">' + NICK_GRADS.map(function (g) { return gradRowHtml(g, s, credits); }).join('') + '</div>' +

        '<h4 class="deco-sec-h">' + icoSafe('card') + ' 카드 테두리 오로라 <span>' + CARD_AURAS.length + '종</span></h4>' +
        '<div class="deco-list">' + CARD_AURAS.map(function (a) { return auraRowHtml(a, s, credits); }).join('') + '</div>' +
        '<p class="deco-foot">꾸미기 아이템은 계정에 저장되며, 다시 접속해도 그대로 유지돼요.</p>' +
      '</div>';

    function bindSel(attr, fn) {
      Array.prototype.forEach.call(body.querySelectorAll('[' + attr + ']'), function (b) {
        b.addEventListener('click', function () {
          var raw = b.getAttribute(attr) || '';
          var i = raw.indexOf(':');
          if (i < 0) return;
          var r = fn(raw.slice(0, i), raw.slice(i + 1));
          if (r && r.ok && refresh) refresh();
        });
      });
    }
    bindSel('data-deco-buy', buy);
    bindSel('data-deco-equip', equip);
  }

  function onUserReady() { applyAll(); }

  function debug() {
    var s = ST() || {};
    return {
      themes: THEMES.map(function (t) { return { id: t.id, name: t.name, price: t.price }; }),
      grads: NICK_GRADS.map(function (g) { return { id: g.id, name: g.name, price: g.price }; }),
      auras: CARD_AURAS.map(function (a) { return { id: a.id, name: a.name, price: a.price }; }),
      applied: applied(s),
      admin: isAdmin(),
      htmlTheme: document.documentElement.getAttribute('data-theme'),
      htmlGrad: document.documentElement.getAttribute('data-nick-grad') || '',
      htmlAura: document.documentElement.getAttribute('data-card-aura') || ''
    };
  }

  global.NebulaDeco = {
    THEMES: THEMES, NICK_GRADS: NICK_GRADS, CARD_AURAS: CARD_AURAS,
    themeById: themeById, gradById: gradById, auraById: auraById,
    owned: owned, applied: applied, applyAll: applyAll,
    buy: buy, equip: equip, unequip: unequip,
    gradClass: gradClass, auraClass: auraClass,
    renderShop: renderShop, onUserReady: onUserReady, debug: debug
  };
})(window);
