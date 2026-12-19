/* =============================================================================
 *  js/party.js  ·  👥 4인 파티 편성 + 4대 포지션 (⚔️ 딜러 · 🎯 섭딜 · ✨ 서포터 · 💚 힐러)
 * -----------------------------------------------------------------------------
 *  · E ~ SS 등급 카드: 고유 스킬 타입에 맞춰 포지션 자동 배정 (딜러·섭딜·서포터·힐러)
 *  · SSS ~ SSS+ 등급 카드: 같은 규칙의 임시 기본 포지션 + 👑 관리자 편집에서 직접 지정
 *      (/gacha/cardOverrides/{id}.position · /gacha/customCards/{id}.position, SSE 실시간 반영)
 *  · 파티는 최대 4인 (state.party = [cardId, ...]) — 1번 슬롯이 출전 리더 카드
 *  · 포지션 시너지: 딜러 = 파티 피해 +15% · 섭딜 = 추격타 +12% & 적 방어 -8%
 *                   서포터 = 기 충전 · 보호막 · 힐러 = 턴마다 아군 회복
 *
 *  의존: window.GachaBattleBridge (js/app.js 가 주입) · window.GachaSkills (data/skills.js)
 * ========================================================================== */
(function () {
  'use strict';
  function gl(g) { return (window.gradeLabel ? window.gradeLabel(g) : g); }

  /* ── 포지션 메타 ─────────────────────────────────────────────────────── */
  var POS = {
    dealer:  { key: 'dealer',  name: '딜러',   icon: ico('sword'), color: '#ff9aa8', tag: '주력 피해', synergy: '파티 피해 +15%' },
    sub:     { key: 'sub',     name: '섭딜',   icon: ico('target'), color: '#ffcf6b', tag: '추격 · 약화', synergy: '추격타 +12% · 적 방어 -8%' },
    support: { key: 'support', name: '서포터', icon: ico('sparkle'), color: '#8fd4ff', tag: '기 · 보호막', synergy: '아군 기 충전 · 보호막' },
    healer:  { key: 'healer',  name: '힐러',   icon: ico('heal'), color: '#7ff0b0', tag: '회복', synergy: '턴마다 아군 회복' }
  };
  var KEYS = ['dealer', 'sub', 'support', 'healer'];
  var MAX = 4;

  /* 고유 스킬 타입 → 포지션 (E~SS 자동 배정 · SSS+ 기본값) */
  var TYPE_MAP = {
    heal: 'healer',
    shield: 'support', buffDef: 'support', sp: 'support', counter: 'support', weaken: 'support',
    buffAtk: 'dealer',
    vuln: 'sub', burn: 'sub', bleed: 'sub', poison: 'sub'
  };

  function hashOf(s) {
    var h = 2166136261, str = String(s || '');
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function specOf(card) {
    var SK = window.GachaSkills;
    if (!SK || !SK.spec || !card) return null;
    try { return SK.spec(card); } catch (e) { return null; }
  }
  /** 카드의 자동 포지션 — 스킬 타입 기준, 강타·관통·흡혈은 id 해시로 딜러/섭딜/서포터에 고르게 분배 */
  function autoPosition(card) {
    if (!card) return 'dealer';
    var sp = specOf(card);
    var mapped = sp && TYPE_MAP[sp.type];
    if (mapped) return mapped;
    var h = hashOf(card.id) % 100;
    if (h < 60) return 'dealer';
    if (h < 90) return 'sub';
    return 'support';
  }
  /** 최종 포지션 — 관리자 지정(position) 우선, 없으면 자동 */
  function of(card) {
    var p = card && card.position;
    if (p && POS[p]) return p;
    return autoPosition(card);
  }
  function isManual(card) { return !!(card && card.position && POS[card.position]); }
  function meta(key) { return POS[key] || POS.dealer; }
  function badge(card, extra) {
    var k = of(card), m = POS[k];
    return '<span class="pos-badge ' + k + (extra ? ' ' + extra : '') + '" title="' +
      esc(m.name + ' · ' + m.synergy + (isManual(card) ? ' (관리자 지정)' : '')) + '">' +
      '<i aria-hidden="true">' + m.icon + '</i>' + m.name + '</span>';
  }
  function elemBadge(card, extra) {
    var NC = window.NebulaNewContent;
    if (!NC || !NC.isEnabled || !NC.isEnabled('weaknessBreak')) return '';
    return NC.elementBadge(card, extra);
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmt(n) { return Number(n || 0).toLocaleString('ko-KR'); }

  /* ── 파티 데이터 ─────────────────────────────────────────────────────── */
  function ids(state) {
    var raw = state && state.party;
    var arr = [];
    if (Array.isArray(raw)) arr = raw.slice();
    else if (raw && typeof raw === 'object') {
      Object.keys(raw).sort().forEach(function (k) { arr.push(raw[k]); });
    }
    var out = [], seen = {};
    arr.forEach(function (id) {
      if (typeof id !== 'string' || !id || seen[id]) return;
      seen[id] = 1;
      out.push(id);
    });
    return out.slice(0, MAX);
  }
  function setIds(state, list) {
    state.party = (list || []).filter(function (x) { return typeof x === 'string' && x; }).slice(0, MAX);
    return state.party;
  }
  /** 실제 출전 가능한 파티(보유·미삭제 카드만) */
  function members(state, BR) {
    BR = BR || window.GachaBattleBridge;
    var owned = (state && state.owned) || {};
    return ids(state).map(function (id) {
      var card = BR && BR.card ? BR.card(id) : null;
      if (!owned[id] || owned[id] <= 0) return null;
      if (!card) card = fallbackCard(id);
      if (!card) return null;
      var enh = BR.enhLevel ? BR.enhLevel(id) : 0;
      var st = BR.stats ? BR.stats(card, owned[id] || 1, 1, enh, card) : { hp: 0, atk: 0, def: 0, level: 1 };
      return {
        id: id, card: card, owned: owned[id] || 1, enh: enh,
        position: of(card), stats: st, manual: isManual(card)
      };
    }).filter(Boolean);
  }
  /** 포지션 시너지 — 파티 구성원 수만큼 중첩 */
  function bonus(state, BR) {
    var list = members(state, BR);
    var b = {
      count: list.length,
      atkPct: 0, followPct: 0, defDownPct: 0,
      spStart: 0, spPerTurn: 0, shieldPct: 0, healPct: 0,
      counts: { dealer: 0, sub: 0, support: 0, healer: 0 },
      members: list
    };
    list.forEach(function (m) {
      b.counts[m.position] += 1;
      if (m.position === 'dealer') b.atkPct += 15;
      else if (m.position === 'sub') { b.followPct += 12; b.defDownPct += 8; }
      else if (m.position === 'support') { b.spStart += 15; b.spPerTurn += 9; b.shieldPct += 12; }
      else if (m.position === 'healer') b.healPct += 8;
    });
    b.defDownPct = Math.min(24, b.defDownPct);
    b.atkPct = Math.min(60, b.atkPct);
    /* 🌌 성흔 유대 — 같은 성흔 2/3/4명 */
    try {
      b.destiny = (BR && BR.destinySynergy) ? BR.destinySynergy(list.map(function (m) { return m.id; })) : null;
    } catch (e) { b.destiny = null; }
    return b;
  }
  /** 파티 시너지 요약 한 줄 */
  /** 🌌 성흔 유대 패널 — 지금 파티에 모인 성흔와 단계 + 궁합 칩 (탭하면 설명 팝업) */
  function dzModText(bonus) {
    if (!bonus) return '';
    var out = [];
    var labels = { atk: '공격 +', hp: '체력 +', def: '방어 +', cr: '치명타 확률 +', cd: '치명타 피해 +', spd: '속도 +', heal: '치유량 +', brk: '격파 효율 +', spStart: '시작 기 +', spPerTurn: '매 턴 기 +' };
    Object.keys(labels).forEach(function (k) { if (bonus[k]) out.push(labels[k] + bonus[k] + ((k === 'spd' || k === 'spStart' || k === 'spPerTurn') ? '' : '%')); });
    if (bonus.dr) out.push('받는 피해 -' + bonus.dr + '%');
    if (bonus.shieldPct) out.push('보호막 +' + bonus.shieldPct + '%');
    if (bonus.regen) out.push('턴 회복 +' + bonus.regen + '%');
    return out.join(' · ');
  }
  function destinyBoardHtml(b) {
    var dz = b && b.destiny;
    if (!dz) return '';
    var present = dz.list.filter(function (x) { return x.count > 0; });
    var pairHtml = (dz.pairs && dz.pairs.length)
      ? '<div class="dz-pairs">' + dz.pairs.map(function (p) {
          return '<button class="dz-pair-chip" type="button" data-dz-help="1" style="--dc:' + p.a.color + '" title="' + esc(p.name + ' — ' + p.desc) + ' · 눌러서 설명 보기">' +
            '<span class="dzp-ic">' + ico(p.a.ico) + '<em>+</em>' + ico(p.b.ico) + '</span>' +
            '<b>궁합 · ' + esc(p.name) + '</b><i>' + esc(p.desc) + '</i></button>';
        }).join('') + '</div>'
      : '';
    if (!present.length) return '<div class="pp-dz"><p class="pp-dz-empty">' + ico('moon') + ' 성흔 유대 — 같은 성흔 카드 <b>2명</b> 또는 <b>궁합 성흔(짝)</b>을 모으면 실제 전투 스탯이 강해져요. <button class="dz-help-link" type="button" data-dz-help="1">성흔 조합 보기 →</button></p></div>';
    present.sort(function (a, c) { return c.count - a.count; });
    return '<div class="pp-dz">' +
      present.map(function (x) {
        var d = x.destiny, on = x.lv > 0;
        var pips = '';
        for (var i = 0; i < 3; i++) pips += '<i class="' + (x.lv > i ? 'on' : '') + '"></i>';
        var eff = x.bonus ? dzModText(x.bonus) : '';
        return '<button class="pp-dz-chip' + (on ? ' on' : '') + '" type="button" data-dz-help="1" style="--dc:' + d.color + '" title="' + esc(d.name + ' · ' + d.desc) + ' · 눌러서 설명 보기">' +
          '<i class="dz-ic" aria-hidden="true">' + ico(d.ico) + '</i>' +
          '<b>' + esc(d.name) + '</b><em>' + x.count + '명</em>' +
          '<span class="dz-pips">' + pips + '</span>' +
          (on ? '<i class="dz-eff">' + esc(eff) + '</i>' : '<i class="dz-eff">2명 필요</i>') +
        '</button>';
      }).join('') + pairHtml + '</div>';
  }

  function summaryHtml(b) {
    if (!b || !b.count) return '<p class="pp-empty">편성된 파티가 없어요. 아래에서 카드를 골라 4인 파티를 만들어 보세요!</p>';
    var chips = [];
    if (b.atkPct) chips.push('<span class="pp-syn dealer">' + ico('sword') + ' 파티 피해 +' + b.atkPct + '%</span>');
    if (b.followPct) chips.push('<span class="pp-syn sub">' + ico('target') + ' 추격타 +' + b.followPct + '% · 적 방어 -' + b.defDownPct + '%</span>');
    if (b.spStart) chips.push('<span class="pp-syn support">' + ico('sparkle') + ' 기 +' + b.spStart + ' 시작 · 매 턴 +' + b.spPerTurn + ' · 보호막 ' + b.shieldPct + '%</span>');
    if (b.healPct) chips.push('<span class="pp-syn healer">' + ico('heal') + ' 턴마다 아군 회복 ' + b.healPct + '%</span>');
    if (b.destiny && b.destiny.active && b.destiny.active.length && window.NebulaNewContent && NebulaNewContent.destinyChipsHtml) {
      chips.push(window.NebulaNewContent.destinyChipsHtml(b.members.map(function (m) { return m.id; })));
    } else if (b.destiny && b.destiny.mods) {
      var dm = b.destiny.mods;
      var modTxt = dzModText(dm);
      if (modTxt) chips.push('<span class="pp-syn destiny">' + ico('d_ruin') + ' 성흔 유대 · ' + esc(modTxt) + '</span>');
    }
    return '<div class="pp-syn-row">' + chips.join('') + '</div>' + destinyBoardHtml(b);
  }

  /* ── 👥 파티 편성 화면 ──────────────────────────────────────────────── */
  var UI = { slot: 0, filter: 'all', view: 'slots' };

  /** 🛠️ 현재 카드 풀(E.POOL)에 없거나 풀에서 사라진 보유 카드용 최소 카드 정보 */
  function fallbackCard(id) {
    if (typeof id !== 'string' || !id) return null;
    return {
      id: id, name: '알 수 없는 카드', title: '보유 중이지만 현재 카드 풀에 없는 카드',
      grade: 'E', img: '', mediaType: 'image', custom: true, orphan: true, stats: null
    };
  }
  /** 전용 장비(광추) id 인지 — 장비는 캐릭터 파티 편성에서 제외 */
  function isSupporterId(BR, id) {
    try {
      if (BR && BR.E && BR.E.supporterById && BR.E.supporterById(id)) return true;
      if (BR && BR.E && BR.E.supporterIds) return BR.E.supporterIds.indexOf(id) >= 0;
    } catch (e) {}
    return false;
  }
  /** 👥 파티 편성 후보 — 내가 보유한 모든 캐릭터 카드 (★5 스페셜 · 커스텀 · 영상 · 숨김 · 풀에서 사라진 카드까지 전부) */
  function ownedList(BR) {
    var state = BR.state;
    var owned = state.owned || {};
    var out = [];
    var seen = {};
    function add(c) {
      if (!c || !c.id || seen[c.id]) return;
      if (!owned[c.id] || owned[c.id] <= 0) return;
      if (isSupporterId(BR, c.id)) return;
      seen[c.id] = 1;
      out.push({ card: c, id: c.id, owned: owned[c.id] || 1, enh: BR.enhLevel(c.id), position: of(c) });
    }
    (BR.pool() || []).forEach(add);
    /* 🛠️ 풀에 없는 보유 카드(예: 풀에서 사라진 커스텀 카드 · 숨김 처리된 카드)도 빠짐없이 */
    Object.keys(owned).forEach(function (id) {
      if (seen[id] || !owned[id] || owned[id] <= 0) return;
      if (isSupporterId(BR, id)) return;
      var c = BR.card ? BR.card(id) : null;
      add(c || fallbackCard(id));
    });
    out.sort(function (a, b) {
      var d = BR.rank(b.card.grade) - BR.rank(a.card.grade);
      if (d) return d;
      var p = KEYS.indexOf(a.position) - KEYS.indexOf(b.position);
      if (p) return p;
      return String(a.card.name).localeCompare(String(b.card.name), 'ko');
    });
    return out;
  }

  function slotCardHtml(BR, member, idx) {
    if (!member) {
      return '<button class="pp-slot is-empty' + (UI.slot === idx ? ' is-on' : '') + '" data-slot="' + idx + '" type="button">' +
        '<span class="pp-slot-no">' + (idx + 1) + (idx === 0 ? ' · 리더' : '') + '</span>' +
        '<span class="pp-slot-plus">＋</span>' +
        '<span class="pp-slot-empty">' + (idx === 0 ? '리더 카드 선택' : '카드 선택') + '</span>' +
        '</button>';
    }
    var m = meta(member.position);
    var dzHtml = '';
    if (BR && BR.destiny) { try { var d = BR.destiny(member.card); if (d) dzHtml = '<span class="pp-dzmini" style="--dc:' + d.color + '" title="' + esc('성흔 · ' + d.name) + '">' + ico(d.ico) + esc(d.name) + '</span>'; } catch (e) {} }
    var relicHtml = ''; try { relicHtml = (BR.relicMini ? BR.relicMini(member.card) : ''); } catch (e) {}
    return '<button class="pp-slot' + (UI.slot === idx ? ' is-on' : '') + ' ' + member.position + '" data-slot="' + idx + '" type="button" style="--p:' + m.color + '">' +
      '<span class="pp-slot-no">' + (idx + 1) + (idx === 0 ? ' · 리더' : '') + '</span>' +
      '<span class="pp-slot-art" data-art="' + esc(member.id) + '"></span>' +
      '<span class="pp-slot-name">' + esc(member.card.name) + '</span>' +
      '<span class="pp-slot-lv">' + esc(gl(member.card.grade)) + ' · Lv.' + (member.stats.cardLv != null ? member.stats.cardLv : member.stats.level) + (member.enh ? ' · ' + ico('bolt') + '+' + member.enh : '') + '</span>' +
      '<span class="pp-slot-pos">' + m.icon + ' ' + m.name + (member.manual ? ' ' + ico('crown') : '') + elemBadge(member.card, 'sm') + dzHtml + '</span>' +
      (relicHtml ? '<span class="pp-slot-relic">' + relicHtml + '</span>' : '') +
      '<span class="pp-slot-clear" data-clear="' + idx + '" role="button" aria-label="빼기">✕</span>' +
      '</button>';
  }

  function renderParty(body) {
    var BR = window.GachaBattleBridge;
    if (!BR) return;
    var list = members(BR.state, BR);
    var b = bonus(BR.state, BR);
    var slots = '';
    for (var i = 0; i < MAX; i++) slots += slotCardHtml(BR, list[i] || null, i);

    var all = ownedList(BR);
    var filtered = UI.filter === 'all' ? all : all.filter(function (x) { return x.position === UI.filter; });
    var inParty = {};
    list.forEach(function (m) { inParty[m.id] = true; });

    var tabs = '<button class="chip ' + (UI.filter === 'all' ? 'is-on' : '') + '" data-pf="all" type="button">전체 <span class="cnt">' + all.length + '</span></button>' +
      KEYS.map(function (k) {
        var m = POS[k];
        var n = all.filter(function (x) { return x.position === k; }).length;
        return '<button class="chip ' + k + ' ' + (UI.filter === k ? 'is-on' : '') + '" data-pf="' + k + '" type="button" style="--p:' + m.color + '">' +
          m.icon + ' ' + m.name + ' <span class="cnt">' + n + '</span></button>';
      }).join('');

    var grid = filtered.length ? filtered.map(function (x) {
      var m = meta(x.position);
      var st = BR.stats(x.card, x.owned, 1, x.enh, x.card);
      var dzC = ''; if (BR.destiny) { try { var dd = BR.destiny(x.card); if (dd) dzC = '<span class="pp-dzmini" style="--dc:' + dd.color + '">' + ico(dd.ico) + esc(dd.name) + '</span>'; } catch (e) {} }
      return '<button class="pp-card' + (inParty[x.id] ? ' is-picked' : '') + '" data-card="' + esc(x.id) + '" type="button" style="--g:' + BR.META[x.card.grade].color + ';--p:' + m.color + '">' +
        (inParty[x.id] ? '<span class="pp-card-on">' + ico('check') + ' 편성됨</span>' : '') +
        '<span class="pp-card-art" data-art="' + esc(x.id) + '"></span>' +
        '<b class="pp-card-name">' + esc(x.card.name) + '</b>' +
        '<i class="pp-card-lv">' + esc(gl(x.card.grade)) + ' · Lv.' + ((BR.state.cardLevels && BR.state.cardLevels[x.id]) ? BR.state.cardLevels[x.id] : 1) + ' · ' + ico('bolt') + '+' + x.enh + '</i>' +
        '<span class="pp-card-chips"><span class="pp-card-pos">' + m.icon + ' ' + m.name + '</span>' + elemBadge(x.card, 'sm') + dzC + '</span>' +
        '<span class="pp-card-stat">' + ico('heart') + fmt(st.hp) + ' · ' + ico('sword') + fmt(st.atk) + '</span>' +
        '</button>';
    }).join('') : '<p class="empty-note">조건에 맞는 보유 카드가 없어요.</p>';

    var activeName = list[UI.slot] ? list[UI.slot].card.name : null;

    body.innerHTML =
      '<div class="pp pp2">' +
        '<p class="pp-desc"><b>최대 4인</b> 파티를 꾸려 카드 배틀에 출전해요. <b>1번 슬롯이 리더(출전) 카드</b>이고, 나머지는 포지션 시너지로 함께 싸웁니다. 카드를 누르면 선택한 슬롯에 배치돼요.</p>' +
        '<div class="pp-slots">' + slots + '</div>' +
        '<div class="pp-tools">' +
          '<button class="ghost-btn sm" id="ppAuto" type="button">' + ico('sparkle') + ' 자동 편성</button>' +
          '<button class="ghost-btn sm" id="ppClear" type="button">' + ico('broom') + ' 전체 비우기</button>' +
          '<button class="ghost-btn sm" id="ppDzHelp" type="button">' + ico('moon') + ' 성흔 시너지</button>' +
          '<span class="pp-hint">' + (UI.slot === 0 ? '리더' : (UI.slot + 1) + '번') + ' 슬롯 선택됨 · 아래 카드를 누르면 배치' + (activeName ? ' (' + esc(activeName) + ')' : '') + '</span>' +
        '</div>' +
        summaryHtml(b) +
        '<div class="pp-tabs">' + tabs + '</div>' +
        '<div class="pp-grid">' + grid + '</div>' +
        '<p class="pp-note">' + ico('sword') + ' <b>딜러</b> 주력 피해 +15% · ' + ico('target') + ' <b>섭딜</b> 추격타 +12% · 적 방어 -8% · ' + ico('sparkle') + ' <b>서포터</b> 기 충전·보호막 · ' + ico('heal') + ' <b>힐러</b> 턴마다 아군 회복<br>' +
        '포지션은 카드의 고유 스킬에 맞춰 자동 배정되며, <b>CELESTIA · ASTRA</b> 카드는 ' + ico('crown') + ' 관리자 편집에서 직접 지정할 수 있어요.</p>' +
      '</div>';

    // 카드 아트
    body.querySelectorAll('[data-art]').forEach(function (host) {
      var id = host.getAttribute('data-art');
      var card = BR.card(id);
      if (!card) return;
      host.innerHTML = '';
      host.appendChild(BR.buildCard(card, { enhance: BR.enhLevel(id) }));
    });

    // 슬롯 선택
    body.querySelectorAll('[data-slot]').forEach(function (el) {
      el.addEventListener('click', function (ev) {
        if (ev.target.closest('[data-clear]')) return;
        UI.slot = Math.max(0, Math.min(MAX - 1, Number(el.getAttribute('data-slot')) || 0));
        renderParty(body);
      });
    });
    body.querySelectorAll('[data-clear]').forEach(function (el) {
      el.addEventListener('click', function (ev) {
        ev.stopPropagation();
        var idx = Number(el.getAttribute('data-clear'));
        var cur = ids(BR.state);
        cur.splice(idx, 1);
        setIds(BR.state, cur);
        BR.saveState({ immediate: true });
        renderParty(body);
      });
    });
    // 카드 배치
    body.querySelectorAll('[data-card]').forEach(function (el) {
      el.addEventListener('click', function () {
        var cid = el.getAttribute('data-card');
        var cur = ids(BR.state);
        var at = cur.indexOf(cid);
        if (at >= 0) cur.splice(at, 1);                 // 이미 편성된 카드 → 빼기
        else {
          if (cur.length <= UI.slot) { while (cur.length < UI.slot) cur.push(''); cur[UI.slot] = cid; }
          else cur[UI.slot] = cid;                      // 선택한 슬롯 교체
        }
        setIds(BR.state, cur.filter(Boolean));
        BR.saveState({ immediate: true });
        if (at < 0) UI.slot = Math.min(MAX - 1, ids(BR.state).length);
        renderParty(body);
      });
    });
    body.querySelectorAll('[data-pf]').forEach(function (el) {
      el.addEventListener('click', function () { UI.filter = el.getAttribute('data-pf'); renderParty(body); });
    });
    /* 🌌 성흔 시너지 칩 · 궁합 칩 — 탭하면 설명 팝업 */
    body.querySelectorAll('[data-dz-help]').forEach(function (el) {
      el.addEventListener('click', function (ev) {
        ev.preventDefault(); ev.stopPropagation();
        if (window.NebulaNewContent && NebulaNewContent.openDestinyHelp) NebulaNewContent.openDestinyHelp(ids(BR.state));
      });
    });
    var auto = body.querySelector('#ppAuto');
    if (auto) auto.addEventListener('click', function () {
      var pick = [];
      KEYS.forEach(function (k) {
        var best = all.filter(function (x) { return x.position === k && pick.indexOf(x.id) < 0; })[0];
        if (best) pick.push(best.id);
      });
      all.forEach(function (x) { if (pick.length < MAX && pick.indexOf(x.id) < 0) pick.push(x.id); });
      setIds(BR.state, pick.slice(0, MAX));
      BR.saveState({ immediate: true });
      BR.toast('파티를 자동 편성했어요!', 'gold');
      renderParty(body);
    });
    var clear = body.querySelector('#ppClear');
    if (clear) clear.addEventListener('click', function () {
      setIds(BR.state, []);
      BR.saveState({ immediate: true });
      renderParty(body);
    });
    var dzHelpBtn = body.querySelector('#ppDzHelp');
    if (dzHelpBtn) dzHelpBtn.addEventListener('click', function () {
      if (window.NebulaNewContent && NebulaNewContent.openDestinyHelp) NebulaNewContent.openDestinyHelp(ids(BR.state));
    });
  }

  function open() {
    var BR = window.GachaBattleBridge;
    if (!BR) return;
    UI.slot = 0;
    UI.filter = 'all';     /* 열 때마다 전체 보기 — 이전 포지션 필터 때문에 카드가 빠져 보이지 않게 */
    BR.openModal('party', ico('users') + ' 4인 파티 편성', renderParty);
  }

  window.GachaParty = {
    POS: POS, KEYS: KEYS, MAX: MAX,
    ownedList: ownedList, fallbackCard: fallbackCard,
    of: of, meta: meta, badge: badge, autoPosition: autoPosition, isManual: isManual,
    ids: ids, setIds: setIds, members: members, bonus: bonus, summaryHtml: summaryHtml,
    open: open, render: renderParty
  };
})();
