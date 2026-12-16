/* =============================================================================
 *  js/adventure.js  ·  ⚔️ 모험 — 📖 스토리 · 🗼 던전 · 🐉 보스 레이드
 * -----------------------------------------------------------------------------
 *  · 🛡️ 내 4인 파티(state.party)로 싸우는 턴제 배틀 — 전투는 js/btteam.js 의
 *    맞춤 적 모드(GachaTeamBattle.startCustom)를 그대로 사용합니다.
 *  · 📖 스토리: 3챕터 × 4스테이지 = 12스테이지 · 최초 클리어 1회성 보상(은하옥 + 물약)
 *  · 🗼 던전: 물약 · 성옥 · 유물 상자 3종 × 쉬움/보통/어려움 · 하루 총 3회(KST 00:00 리셋)
 *  · 🐉 보스 레이드: 3종 보스 · 클리어할수록 다음 단계(Lv.2, Lv.3 …) 강화 · 클리어 후 7일 쿨타임
 *
 *  저장: state.adventure { storyCleared, dungeonDaily, bossRaids: { bossId: { level, clearedAt } } }
 *  의존: window.GachaBattleBridge (js/app.js 가 주입) · window.GachaTeamBattle (js/btteam.js)
 * ========================================================================== */
(function () {
  'use strict';

  var BR = null;          // GachaBattleBridge
  var root = null;        // 마운트된 패널
  var mounted = false;
  var mode = 'story';     // story | dungeon | raid
  var tickTimer = null;

  var RAID_COOLDOWN = 604800000;   // 7일

  function B() { return BR; }
  function esc(s) { return BR ? BR.esc(s) : String(s == null ? '' : s); }
  function fmt(n) { return BR ? BR.fmt(n) : String(n || 0); }
  function q(sel) { return root ? root.querySelector(sel) : null; }
  function qa(sel) { return root ? Array.prototype.slice.call(root.querySelectorAll(sel)) : []; }
  function toast(m, k) { if (BR && BR.toast) BR.toast(m, k); }

  /* ── KST 날짜 (던전 일일 리셋) ────────────────────────────────────────── */
  function two(n) { return (n < 10 ? '0' : '') + n; }
  function kstDayKey(ts) {
    var d = new Date((ts == null ? Date.now() : ts) + 9 * 3600 * 1000);
    return d.getUTCFullYear() + '-' + two(d.getUTCMonth() + 1) + '-' + two(d.getUTCDate());
  }

  /* ── 상태 ────────────────────────────────────────────────────────────── */
  function adv() {
    var st = BR.state;
    if (!st.adventure || typeof st.adventure !== 'object') {
      st.adventure = { storyCleared: {}, dungeonDaily: { day: '', used: 0 }, bossRaids: {} };
    }
    var a = st.adventure;
    if (!a.storyCleared || typeof a.storyCleared !== 'object') a.storyCleared = {};
    if (!a.dungeonDaily || typeof a.dungeonDaily !== 'object') a.dungeonDaily = { day: '', used: 0 };
    if (typeof a.dungeonDaily.used !== 'number' || !isFinite(a.dungeonDaily.used)) a.dungeonDaily.used = 0;
    if (!a.bossRaids || typeof a.bossRaids !== 'object') a.bossRaids = {};
    if (!a.stats || typeof a.stats !== 'object') a.stats = { storyWins: 0, dungeonWins: 0, raidWins: 0, raidMaxLevel: 0 };
    ['storyWins', 'dungeonWins', 'raidWins', 'raidMaxLevel'].forEach(function (k) {
      if (typeof a.stats[k] !== 'number' || !isFinite(a.stats[k])) a.stats[k] = 0;
    });
    Object.keys(a.bossRaids).forEach(function (k) {
      var r = a.bossRaids[k];
      if (!r || typeof r !== 'object') { a.bossRaids[k] = { level: 1, clearedAt: 0 }; return; }
      if (typeof r.level !== 'number' || r.level < 1) r.level = 1;
      if (typeof r.clearedAt !== 'number') r.clearedAt = 0;
    });
    return a;
  }
  function storyCleared(id) { return !!adv().storyCleared[id]; }
  function dungeonLeft() {
    var a = adv();
    if (a.dungeonDaily.day !== kstDayKey()) { a.dungeonDaily.day = kstDayKey(); a.dungeonDaily.used = 0; }
    return Math.max(0, DUNGEON_DAILY - (a.dungeonDaily.used || 0));
  }
  function raidOf(id) {
    var a = adv();
    if (!a.bossRaids[id]) a.bossRaids[id] = { level: 1, clearedAt: 0 };
    return a.bossRaids[id];
  }
  /** 다음 도전까지 남은 ms (0 = 지금 도전 가능) */
  function raidLeft(id) {
    var r = raidOf(id);
    if (!r.clearedAt) return 0;
    return Math.max(0, (r.clearedAt + RAID_COOLDOWN) - Date.now());
  }
  function fmtLeft(ms) {
    var t = Math.max(0, Math.floor(ms / 1000));
    var d = Math.floor(t / 86400), h = Math.floor((t % 86400) / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
    if (d > 0) return d + '일 ' + two(h) + '시간 ' + two(m) + '분';
    if (h > 0) return h + '시간 ' + two(m) + '분 ' + two(s) + '초';
    return m + '분 ' + two(s) + '초';
  }

  /* ── 카드 해석 (등급 + 순번 → 실제 카드) ──────────────────────────────── */
  function gradeCard(grade, idx) {
    var list = (BR.byGrade(grade) || []).filter(function (c) { return c && !c.deleted; });
    if (!list.length) list = (BR.pool() || []).filter(function (c) { return c && !c.deleted; });
    if (!list.length) return null;
    return list[(idx || 0) % list.length];
  }
  function foeCard(f) {
    if (f.id) return BR.card(f.id) || gradeCard(f.g || 'SS', 0);
    return gradeCard(f.g || 'E', f.i || 0);
  }
  /** 스테이지 정의 → 전투용 적 목록 */
  function resolveFoes(foes) {
    return (foes || []).map(function (f) {
      return {
        card: foeCard(f),
        name: f.name || null,
        hpMul: f.hp == null ? 1 : f.hp,
        atkMul: f.atk == null ? 1 : f.atk,
        defMul: f.def == null ? 1 : f.def,
        boss: !!f.boss
      };
    }).filter(function (f) { return !!f.card; });
  }
  function foeChips(foes) {
    return (foes || []).map(function (f) {
      var c = foeCard(f);
      var g = c ? c.grade : '?';
      return '<span class="adv-foe-chip' + (f.boss ? ' boss' : '') + '">' + (f.boss ? '👑 ' : '') + esc(g) + '</span>';
    }).join('');
  }

  /* ── 보상 ────────────────────────────────────────────────────────────── */
  var ITEM_META = {
    lvup_s: { ico: '🧪', name: '하급 레벨업 물약' },
    lvup_m: { ico: '🧪', name: '중급 레벨업 물약' },
    lvup_l: { ico: '🧪', name: '상급 레벨업 물약' },
    lvup_x: { ico: '⚡', name: '특급 경험치 물약' }
  };
  function itemName(k) { return (ITEM_META[k] && ITEM_META[k].name) || k; }
  function itemIco(k) { return (ITEM_META[k] && ITEM_META[k].ico) || '🎁'; }

  function rewardHtml(r) {
    if (!r) return '';
    var out = [];
    if (r.gems) out.push('<span class="adv-rw gem"><i class="jade" aria-hidden="true"></i>+' + fmt(r.gems) + '</span>');
    if (r.embers) out.push('<span class="adv-rw ember">✨+' + fmt(r.embers) + '</span>');
    Object.keys(r.items || {}).forEach(function (k) {
      out.push('<span class="adv-rw item">' + itemIco(k) + ' ' + esc(itemName(k)) + ' ×' + fmt(r.items[k]) + '</span>');
    });
    if (r.cardBox) out.push('<span class="adv-rw box">🎲 카드 상자 ×' + fmt(r.cardBox) + '</span>');
    return out.join('');
  }
  function rewardTextShort(r) {
    if (!r) return '';
    var out = [];
    if (r.gems) out.push('💎+' + fmt(r.gems));
    if (r.embers) out.push('✨+' + fmt(r.embers));
    Object.keys(r.items || {}).forEach(function (k) { out.push(itemIco(k) + '×' + fmt(r.items[k])); });
    if (r.cardBox) out.push('🎲×' + fmt(r.cardBox));
    return out.join(' · ');
  }
  /** 보상 실제 지급 — 지급한 항목을 사람이 읽는 줄로 돌려줍니다 */
  function grantReward(r, label) {
    var lines = [];
    if (!r) return lines;
    var st = BR.state;
    if (r.gems) { BR.addGems(r.gems); lines.push('<i class="jade" aria-hidden="true"></i> 은하옥 <b>+' + fmt(r.gems) + '</b>'); }
    if (r.embers) {
      st.embers = Math.max(0, (st.embers || 0) + r.embers);
      lines.push('✨ 별빛 잔광 <b>+' + fmt(r.embers) + '</b>');
    }
    Object.keys(r.items || {}).forEach(function (k) {
      BR.addItem(k, r.items[k]);
      lines.push(itemIco(k) + ' ' + esc(itemName(k)) + ' <b>×' + fmt(r.items[k]) + '</b>');
    });
    if (r.cardBox) {
      var got = BR.grantCardBox(r.cardBox, label || '유물 상자');
      if (got && got.length) lines.push('🎲 ' + esc(got[0].card.name) + ' <b>(' + esc(got[0].card.grade) + ')</b>' + (got[0].isNew ? ' · NEW' : '') + (got.length > 1 ? ' 외 ' + (got.length - 1) + '장' : ''));
    }
    BR.saveState({ immediate: true });
    return lines;
  }

  /* ── 📖 스토리 콘텐츠 ─────────────────────────────────────────────────── */
  var CHAPTERS = [
    {
      no: 1, name: '제1장 · 성운의 항구', sub: '표류하는 배가 처음 닿은 별빛 항구 — 작은 습격부터 시작됩니다.',
      stages: [
        { id: '1-1', name: '표류하는 항구', foes: [{ g: 'E', i: 0, hp: 0.8, atk: 0.8 }, { g: 'E', i: 1, hp: 0.8, atk: 0.8 }], reward: { gems: 40, items: { lvup_s: 1 } }, tip: '기본 공격만으로도 충분해요' },
        { id: '1-2', name: '별빛 등대', foes: [{ g: 'D', i: 0, hp: 0.85, atk: 0.85 }, { g: 'D', i: 1, hp: 0.85, atk: 0.85 }, { g: 'E', i: 0, hp: 0.8, atk: 0.8 }], reward: { gems: 45, items: { lvup_s: 1 } }, tip: '적이 3명 — 광역 스킬을 써 보세요' },
        { id: '1-3', name: '성운 해적의 습격', foes: [{ g: 'C', i: 0, hp: 0.95, atk: 0.95 }, { g: 'D', i: 1, hp: 0.9, atk: 0.9 }, { g: 'D', i: 0, hp: 0.9, atk: 0.9 }], reward: { gems: 50, items: { lvup_s: 2 } }, tip: '막기로 기를 모아 필살기를 노려요' },
        { id: '1-4', name: '항구를 삼킨 그림자', boss: true, foes: [{ g: 'A', i: 0, hp: 1.25, atk: 1.15, boss: true }, { g: 'C', i: 1, hp: 0.9, atk: 0.9 }, { g: 'C', i: 0, hp: 0.9, atk: 0.9 }], reward: { gems: 150, items: { lvup_m: 1 }, embers: 40 }, tip: '챕터 보스 — 파티 포지션 시너지를 챙기세요' }
      ]
    },
    {
      no: 2, name: '제2장 · 잊힌 성좌', sub: '성좌의 문이 열리고, 별을 지키던 수호자가 길을 막습니다.',
      stages: [
        { id: '2-1', name: '잊힌 성좌의 문', foes: [{ g: 'C', i: 0, hp: 1.05, atk: 1.0 }, { g: 'C', i: 1, hp: 1.05, atk: 1.0 }, { g: 'B', i: 0, hp: 1.0, atk: 1.0 }], reward: { gems: 70, items: { lvup_m: 1 } }, tip: '여기서부터 적도 고유 스킬을 씁니다' },
        { id: '2-2', name: '별의 미궁', foes: [{ g: 'A', i: 1, hp: 1.1, atk: 1.0 }, { g: 'A', i: 2, hp: 1.1, atk: 1.0 }, { g: 'S', i: 0, hp: 1.0, atk: 1.0 }], reward: { gems: 80, items: { lvup_m: 1 } }, tip: 'S급 적의 스킬을 막기로 흘려보내세요' },
        { id: '2-3', name: '은하의 폭풍', foes: [{ g: 'S', i: 0, hp: 1.15, atk: 1.05 }, { g: 'S', i: 0, hp: 1.15, atk: 1.05 }, { g: 'A', i: 3, hp: 1.1, atk: 1.05 }], reward: { gems: 90, items: { lvup_m: 2 } }, tip: '힐러 시너지가 없으면 오래 버티기 힘들어요' },
        { id: '2-4', name: '성좌의 수호자', boss: true, foes: [{ g: 'SS', i: 0, hp: 1.45, atk: 1.15, boss: true }, { g: 'S', i: 0, hp: 1.1, atk: 1.0 }, { g: 'S', i: 0, hp: 1.1, atk: 1.0 }], reward: { gems: 170, items: { lvup_l: 1 }, embers: 60 }, tip: '챕터 보스 — 상급 물약으로 카드를 키우고 오세요' }
      ]
    },
    {
      no: 3, name: '제3장 · 심연의 왕좌', sub: '별을 먹는 존재가 왕좌에 앉아 있습니다. 성운의 끝은 여기입니다.',
      stages: [
        { id: '3-1', name: '심연으로 가는 길', foes: [{ g: 'S', i: 0, hp: 1.3, atk: 1.1 }, { g: 'SS', i: 1, hp: 1.2, atk: 1.05 }, { g: 'SS', i: 2, hp: 1.2, atk: 1.05 }], reward: { gems: 90, items: { lvup_m: 2 } }, tip: 'SS 적 2명 — 타겟을 바꿔 하나씩 정리' },
        { id: '3-2', name: '무너진 관측소', foes: [{ g: 'SS', i: 3, hp: 1.3, atk: 1.1 }, { g: 'SS', i: 4, hp: 1.3, atk: 1.1 }, { g: 'SS', i: 5, hp: 1.3, atk: 1.1 }], reward: { gems: 100, items: { lvup_l: 1 } }, tip: '3연전 — 기(SP)를 아껴 필살기를 한 번 더' },
        { id: '3-3', name: '별을 먹는 자', foes: [{ g: 'SSS', i: 0, hp: 1.4, atk: 1.15 }, { g: 'SS', i: 6, hp: 1.3, atk: 1.1 }, { g: 'SS', i: 7, hp: 1.3, atk: 1.1 }], reward: { gems: 110, items: { lvup_l: 1 } }, tip: 'SSS가 버티는 동안 잡몹을 먼저 정리하세요' },
        { id: '3-4', name: '심연의 왕좌', boss: true, foes: [{ g: 'SSS+', i: 2, hp: 1.7, atk: 1.2, boss: true }, { g: 'SS', i: 8, hp: 1.2, atk: 1.05 }, { g: 'SS', i: 9, hp: 1.2, atk: 1.05 }], reward: { gems: 190, items: { lvup_l: 2 }, embers: 80 }, tip: '최종 보스 — 4인 파티를 최대로 키우고 도전!' }
      ]
    }
  ];
  function allStages() {
    var out = [];
    CHAPTERS.forEach(function (ch) { ch.stages.forEach(function (s) { out.push(s); }); });
    return out;
  }
  function storyProgress() {
    var total = allStages().length, done = 0;
    if (BR) {
      allStages().forEach(function (s) { if (storyCleared(s.id)) done += 1; });
    }
    return { done: done, total: total };
  }

  /* ── 🗼 던전 콘텐츠 ──────────────────────────────────────────────────── */
  var DUNGEON_DAILY = 3;
  var DUNGEONS = [
    {
      id: 'potion', icon: '🧪', name: '물약의 성소', sub: '카드 레벨업 물약을 파밍하는 성소',
      tiers: [
        { key: 'easy', label: '🌱 쉬움', foes: [{ g: 'D', i: 0, hp: 0.9, atk: 0.85 }, { g: 'D', i: 1, hp: 0.9, atk: 0.85 }], reward: { items: { lvup_s: 2 } } },
        { key: 'normal', label: '🔥 보통', foes: [{ g: 'A', i: 0, hp: 1.05, atk: 1.0 }, { g: 'A', i: 1, hp: 1.05, atk: 1.0 }, { g: 'S', i: 0, hp: 1.0, atk: 1.0 }], reward: { items: { lvup_m: 2 } } },
        { key: 'hard', label: '⚡ 어려움', foes: [{ g: 'SS', i: 0, hp: 1.35, atk: 1.1 }, { g: 'SS', i: 1, hp: 1.35, atk: 1.1 }, { g: 'SSS', i: 0, hp: 1.4, atk: 1.15, boss: true }], reward: { items: { lvup_l: 2 } } }
      ]
    },
    {
      id: 'gem', icon: '💎', name: '성옥의 균열', sub: '은하옥이 흘러나오는 균열',
      tiers: [
        { key: 'easy', label: '🌱 쉬움', foes: [{ g: 'D', i: 1, hp: 0.95, atk: 0.9 }, { g: 'C', i: 0, hp: 0.95, atk: 0.9 }], reward: { gems: 30 } },
        { key: 'normal', label: '🔥 보통', foes: [{ g: 'A', i: 2, hp: 1.1, atk: 1.0 }, { g: 'A', i: 3, hp: 1.1, atk: 1.0 }, { g: 'S', i: 0, hp: 1.05, atk: 1.05 }], reward: { gems: 55 } },
        { key: 'hard', label: '⚡ 어려움', foes: [{ g: 'SS', i: 2, hp: 1.4, atk: 1.12 }, { g: 'SS', i: 3, hp: 1.4, atk: 1.12 }, { g: 'SSS', i: 1, hp: 1.45, atk: 1.18, boss: true }], reward: { gems: 90 } }
      ]
    },
    {
      id: 'relic', icon: '🎲', name: '유물 상자 던전', sub: '별빛 잔광과 랜덤 카드 상자가 잠들어 있어요',
      tiers: [
        { key: 'easy', label: '🌱 쉬움', foes: [{ g: 'C', i: 1, hp: 0.95, atk: 0.9 }, { g: 'C', i: 0, hp: 0.95, atk: 0.9 }], reward: { embers: 60 } },
        { key: 'normal', label: '🔥 보통', foes: [{ g: 'S', i: 0, hp: 1.1, atk: 1.05 }, { g: 'A', i: 4, hp: 1.1, atk: 1.0 }, { g: 'A', i: 1, hp: 1.1, atk: 1.0 }], reward: { embers: 110 } },
        { key: 'hard', label: '⚡ 어려움', foes: [{ g: 'SS', i: 4, hp: 1.4, atk: 1.12 }, { g: 'SS', i: 5, hp: 1.4, atk: 1.12 }, { g: 'SSS', i: 1, hp: 1.45, atk: 1.18, boss: true }], reward: { embers: 180, cardBox: 1 } }
      ]
    }
  ];

  /* ── 🐉 보스 레이드 콘텐츠 ───────────────────────────────────────────── */
  var RAIDS = [
    { id: 'dragon', icon: '🐉', name: '성운을 삼킨 고룡', cardId: 'sssp_02', g: 'SSS+', sub: '별을 통째로 삼킨 고룡 — 브레스 한 번에 파티가 녹습니다' },
    { id: 'abyss', icon: '🌑', name: '심연의 군주', cardId: 'sssp_off_08', g: 'SSS+', sub: '심연에서 올라온 군주 — 회복과 보호막을 두르고 버팁니다' },
    { id: 'judge', icon: '⚡', name: '무한의 재판관', cardId: 'sssp_01', g: 'SSS+', sub: '성운의 법을 집행하는 재판관 — 스킬 연타가 무섭습니다' }
  ];
  function raidBossCard(r) { return BR.card(r.cardId) || gradeCard(r.g || 'SSS+', 0); }
  /** 단계(Lv)별 보상 — 1단계 120💎 + 잔광 120 + 상급 물약 1, 단계마다 소폭 상승 */
  function raidReward(level) {
    var lv = Math.max(1, level);
    return {
      gems: 120 + 30 * (lv - 1),
      embers: 120 + 30 * (lv - 1),
      items: { lvup_l: 1 + Math.floor((lv - 1) / 3) }
    };
  }
  /** 단계별 적 구성 — 단계가 오를수록 HP·공격력이 확실히 강해집니다 */
  function raidFoes(r, level) {
    var lv = Math.max(1, level - 1);
    var boss = raidBossCard(r);
    var minion = function (i, mul) {
      return { card: gradeCard('SS', i), hpMul: 0.85 + 0.1 * lv * mul, atkMul: 0.8 + 0.09 * lv * mul, boss: false };
    };
    return {
      phases: [
        { foes: [minion(0, 1), minion(1, 1)] },
        {
          foes: [
            {
              card: boss,
              name: r.name,
              hpMul: 2.0 * (1 + 0.55 * lv),
              atkMul: 1.1 * (1 + 0.20 * lv),
              defMul: 1 + 0.12 * lv,
              boss: true
            },
            { card: gradeCard('SS', 2), hpMul: 0.9 + 0.1 * lv, atkMul: 0.85 + 0.09 * lv, boss: false }
          ]
        }
      ],
      skillMul: 1 + 0.10 * (level - 1)
    };
  }

  /* ── 전투 시작 ───────────────────────────────────────────────────────── */
  function startBattle(cfg, onBack) {
    if (!window.GachaTeamBattle) { toast('배틀 모듈을 불러오지 못했어요. 새로고침 후 다시 시도해 주세요.', 'warn'); return; }
    cfg.onBack = function () {
      stopTick();
      if (window.GachaTeamBattle) GachaTeamBattle.teardown();
      onBack();
    };
    window.GachaTeamBattle.mount(root, BR);
    var ok = window.GachaTeamBattle.startCustom(cfg);
    if (!ok) { onBack(); }
  }
  function partyEmpty() {
    try {
      var ids = window.GachaParty ? window.GachaParty.ids(BR.state) : [];
      if (ids && ids.length) return false;
    } catch (e) {}
    var owned = Object.keys(BR.state.owned || {}).length;
    return owned === 0;
  }

  /* 📖 스토리 스테이지 전투 */
  function playStage(ch, stage) {
    if (partyEmpty()) { toast('출전할 카드가 없어요. 뽑기로 카드를 먼저 모아 주세요!', 'warn'); return; }
    var cleared = storyCleared(stage.id);
    var cfg = {
      label: '📖 ' + ch.no + '-' + (ch.stages.indexOf(stage) + 1) + ' ' + stage.name,
      icon: '📖',
      phases: [{ foes: resolveFoes(stage.foes) }],
      rewardText: cleared ? '✅ 클리어 완료' : ('첫 클리어 <i class="jade" aria-hidden="true"></i>+' + fmt(stage.reward.gems || 0)),
      tip: stage.tip || '',
      onWin: function () {
        var a = adv();
        if (a.storyCleared[stage.id]) {
          return { title: '승리!', lines: ['이미 첫 클리어 보상을 받은 스테이지예요. (재도전 보상 없음)'] };
        }
        a.storyCleared[stage.id] = Date.now();
        a.stats.storyWins = (a.stats.storyWins || 0) + 1;
        var lines = grantReward(stage.reward, '📖 스토리 ' + stage.id);
        BR.logActivity('adventure', '📖 스토리 ' + ch.no + '-' + (ch.stages.indexOf(stage) + 1) + ' 「' + stage.name + '」 첫 클리어 · ' + rewardTextShort(stage.reward),
          { kind: 'story', stage: stage.id, name: stage.name, gems: stage.reward.gems || 0, embers: stage.reward.embers || 0 });
        BR.recordResult('adventure', { win: true, mode: '스토리 ' + stage.id, reward: stage.reward.gems || 0 });
        return { title: '🎉 첫 클리어!', lines: lines.length ? lines : ['보상 없음'] };
      },
      onLose: function () {
        BR.recordResult('adventure', { win: false, mode: '스토리 ' + stage.id, reward: 0 });
      }
    };
    startBattle(cfg, render);
  }

  /* 🗼 던전 입장 — 입장할 때 도전 횟수를 차감합니다 */
  function playDungeon(dun, tier) {
    if (partyEmpty()) { toast('출전할 카드가 없어요. 뽑기로 카드를 먼저 모아 주세요!', 'warn'); return; }
    if (dungeonLeft() <= 0) { toast('오늘 던전 도전 횟수를 모두 썼어요. KST 00:00에 다시 채워져요!', 'warn'); return; }
    var a = adv();
    a.dungeonDaily.day = kstDayKey();
    a.dungeonDaily.used = Math.max(0, Math.floor(a.dungeonDaily.used || 0)) + 1;
    BR.saveState({ immediate: true });
    var cfg = {
      label: '🗼 ' + dun.name + ' · ' + tier.label,
      icon: '🗼',
      phases: [{ foes: resolveFoes(tier.foes) }],
      rewardText: '승리 보상 ' + rewardTextShort(tier.reward),
      tip: '던전 도전 횟수는 입장할 때 차감돼요 (남은 ' + dungeonLeft() + '회)',
      onWin: function () {
        var lines = grantReward(tier.reward, '🗼 ' + dun.name);
        adv().stats.dungeonWins = (adv().stats.dungeonWins || 0) + 1;
        BR.saveState({ immediate: true });
        BR.logActivity('adventure', '🗼 ' + dun.name + ' (' + tier.label + ') 클리어 · ' + rewardTextShort(tier.reward),
          { kind: 'dungeon', dungeon: dun.id, tier: tier.key, gems: tier.reward.gems || 0, embers: tier.reward.embers || 0 });
        BR.recordResult('adventure', { win: true, mode: dun.name + ' ' + tier.label, reward: tier.reward.gems || 0 });
        return { title: '던전 클리어!', lines: lines.length ? lines : ['보상 없음'] };
      },
      onLose: function () {
        BR.recordResult('adventure', { win: false, mode: dun.name + ' ' + tier.label, reward: 0 });
      }
    };
    startBattle(cfg, function () { render(); });
  }

  /* 🐉 보스 레이드 — 단계 클리어 시 레벨 +1 · 7일 쿨타임 */
  function playRaid(r) {
    if (partyEmpty()) { toast('출전할 카드가 없어요. 뽑기로 카드를 먼저 모아 주세요!', 'warn'); return; }
    if (raidLeft(r.id) > 0) { toast('아직 재도전 대기 중이에요 — ' + fmtLeft(raidLeft(r.id)) + ' 뒤에 다시 도전할 수 있어요.', 'warn'); return; }
    var raid = raidOf(r.id);
    var level = Math.max(1, raid.level || 1);
    var spec = raidFoes(r, level);
    var reward = raidReward(level);
    var cfg = {
      label: '🐉 ' + r.name + ' Lv.' + level,
      icon: r.icon,
      phases: spec.phases,
      skillMul: spec.skillMul,
      rewardText: 'Lv.' + level + ' 격파 보상 ' + rewardTextShort(reward),
      tip: 'Lv.' + level + ' — 클리어하면 Lv.' + (level + 1) + ' 로 강화된 보스가 7일 뒤에 기다립니다',
      onWin: function () {
        var live = raidOf(r.id);
        var lv = Math.max(level, live.level || 1);
        var rw = raidReward(lv);
        live.clearedAt = Date.now();
        live.level = lv + 1;
        var a = adv();
        a.stats.raidWins = (a.stats.raidWins || 0) + 1;
        a.stats.raidMaxLevel = Math.max(a.stats.raidMaxLevel || 0, lv);
        var lines = grantReward(rw, '🐉 ' + r.name);
        BR.logActivity('adventure', '🐉 ' + r.name + ' Lv.' + lv + ' 격파 · 다음 Lv.' + (lv + 1) + ' (7일 후) · ' + rewardTextShort(rw),
          { kind: 'raid', boss: r.id, level: lv, gems: rw.gems || 0, embers: rw.embers || 0 });
        BR.recordResult('adventure', { win: true, mode: r.name + ' Lv.' + lv, reward: rw.gems || 0 });
        return {
          title: '🐉 ' + esc(r.name) + ' Lv.' + lv + ' 격파!',
          lines: lines.concat(['⏳ 다음 도전(Lv.' + (lv + 1) + ')까지 <b>7일</b> — 카운트다운은 모험 화면에서 확인하세요'])
        };
      },
      onLose: function () {
        BR.recordResult('adventure', { win: false, mode: r.name + ' Lv.' + level, reward: 0 });
      }
    };
    startBattle(cfg, render);
  }

  /* ── 화면 ────────────────────────────────────────────────────────────── */
  function headerHtml() {
    var sp = storyProgress(), dl = dungeonLeft();
    var raidReady = RAIDS.filter(function (r) { return raidLeft(r.id) <= 0; }).length;
    var partyN = 0;
    try { partyN = (window.GachaParty ? window.GachaParty.ids(BR.state) : []).length; } catch (e) { partyN = 0; }
    return '<div class="adv-head">' +
      '<div class="adv-head-tx">' +
        '<h3><span aria-hidden="true">⚔️</span> 모험 — 스토리 · 던전 · 보스 레이드</h3>' +
        '<p>🛡️ 내 <b>4인 파티</b>로 도전해요 · 스테이지 최초 클리어 보상 · 던전은 하루 3회 · 보스는 7일 쿨타임</p>' +
      '</div>' +
      '<button class="ghost-btn sm" id="advParty" type="button">👥 파티 편성' + (partyN ? ' <b>' + partyN + '/4</b>' : '') + '</button>' +
    '</div>' +
    '<div class="adv-tabs" role="tablist">' +
      '<button class="adv-tab' + (mode === 'story' ? ' is-on' : '') + '" data-advtab="story" type="button" role="tab">📖 스토리<em>' + sp.done + '/' + sp.total + '</em></button>' +
      '<button class="adv-tab' + (mode === 'dungeon' ? ' is-on' : '') + '" data-advtab="dungeon" type="button" role="tab">🗼 던전<em>' + dl + '/' + DUNGEON_DAILY + '</em></button>' +
      '<button class="adv-tab' + (mode === 'raid' ? ' is-on' : '') + '" data-advtab="raid" type="button" role="tab">🐉 보스 레이드<em>' + raidReady + '/' + RAIDS.length + '</em></button>' +
    '</div>';
  }

  function storyHtml() {
    return CHAPTERS.map(function (ch) {
      var done = ch.stages.filter(function (s) { return storyCleared(s.id); }).length;
      var rows = ch.stages.map(function (s, i) {
        var cleared = storyCleared(s.id);
        return '<div class="adv-stage' + (cleared ? ' is-cleared' : '') + '">' +
          '<div class="adv-stage-no">' + ch.no + '-' + (i + 1) + '</div>' +
          '<div class="adv-stage-tx">' +
            '<b>' + (s.boss ? '👑 ' : '') + esc(s.name) + (cleared ? ' <i class="adv-done">✅ 클리어 완료</i>' : '') + '</b>' +
            '<span class="adv-stage-foes">' + foeChips(s.foes) + '</span>' +
            '<span class="adv-stage-rw">' + (cleared ? '<i>첫 클리어 보상 수령 완료</i>' : rewardHtml(s.reward)) + '</span>' +
          '</div>' +
          '<button class="' + (cleared ? 'ghost-btn' : 'solid-btn') + ' sm adv-go" data-stage="' + esc(s.id) + '" type="button">' + (cleared ? '재도전' : '도전') + '</button>' +
        '</div>';
      }).join('');
      return '<section class="adv-chap' + (done === ch.stages.length ? ' is-done' : '') + '">' +
        '<div class="adv-chap-head"><b>📖 ' + esc(ch.name) + '</b><span>' + done + '/' + ch.stages.length + '</span></div>' +
        '<p class="adv-chap-sub">' + esc(ch.sub) + '</p>' +
        rows +
      '</section>';
    }).join('');
  }

  function dungeonHtml() {
    var left = dungeonLeft();
    return '<div class="adv-remain' + (left <= 0 ? ' is-out' : '') + '">' +
      '🗼 오늘 남은 도전 <b>' + left + '</b> / ' + DUNGEON_DAILY + '회 · <i>KST 00:00 리셋</i>' +
      (left <= 0 ? ' <em>오늘은 다 썼어요 — 내일 다시 채워져요!</em>' : '') +
    '</div>' +
    DUNGEONS.map(function (d) {
      var tiers = d.tiers.map(function (t) {
        var dis = left <= 0;
        return '<button class="adv-diff ' + t.key + '" data-dun="' + d.id + '" data-tier="' + t.key + '" type="button"' + (dis ? ' disabled' : '') + '>' +
          '<b>' + t.label + '</b>' +
          '<span class="adv-diff-rw">' + rewardHtml(t.reward) + '</span>' +
          '<i class="adv-diff-foes">' + foeChips(t.foes) + '</i>' +
        '</button>';
      }).join('');
      return '<section class="adv-dun">' +
        '<div class="adv-dun-head"><span class="adv-dun-ic">' + d.icon + '</span><div><b>' + esc(d.name) + '</b><i>' + esc(d.sub) + '</i></div></div>' +
        '<div class="adv-diff-grid">' + tiers + '</div>' +
      '</section>';
    }).join('');
  }

  function raidHtml() {
    return '<p class="adv-note">🐉 보스를 격파하면 <b>Lv.1 → Lv.2 → Lv.3 …</b> 보스의 HP·공격력·스킬이 강해지고 보상도 올라가요 · 격파한 보스는 <b>7일 뒤</b> 다시 도전할 수 있습니다</p>' +
    RAIDS.map(function (r) {
      var live = raidOf(r.id);
      var left = raidLeft(r.id);
      var boss = raidBossCard(r);
      var lv = Math.max(1, live.level || 1);
      var rw = raidReward(lv);
      var art = boss ? '' : '';
      return '<section class="adv-raid' + (left > 0 ? ' is-locked' : '') + '">' +
        '<div class="adv-raid-art" data-raidart="' + esc(r.id) + '">' + art + '</div>' +
        '<div class="adv-raid-tx">' +
          '<b>' + r.icon + ' ' + esc(r.name) + ' <em>Lv.' + lv + '</em></b>' +
          '<i>' + esc(r.sub) + '</i>' +
          '<span class="adv-raid-rw">' + rewardHtml(rw) + '</span>' +
          (left > 0
            ? '<span class="adv-lock">⏳ 다음 도전까지 <b class="adv-lock-t" data-raidleft="' + esc(r.id) + '">' + fmtLeft(left) + '</b></span>'
            : '<span class="adv-ready">✅ 지금 도전 가능' + (live.clearedAt ? ' — Lv.' + lv + ' 도전!' : '') + '</span>') +
        '</div>' +
        '<button class="' + (left > 0 ? 'ghost-btn' : 'solid-btn') + ' sm adv-go" data-raid="' + esc(r.id) + '" type="button"' + (left > 0 ? ' disabled' : '') + '>' + (left > 0 ? '대기 중' : '도전') + '</button>' +
      '</section>';
    }).join('');
  }

  function render() {
    if (!root) return;
    stopTick();
    var body = mode === 'story' ? storyHtml() : (mode === 'dungeon' ? dungeonHtml() : raidHtml());
    root.innerHTML = '<div class="adv-wrap">' + headerHtml() + '<div class="adv-body">' + body + '</div>' +
      '<p class="adv-tip">💡 전투는 <b>카드 배틀과 같은 규칙</b>이에요 — ⚔️공격 · 🛡️막기 · 🌀고유 스킬 · ✨필살기, 적을 눌러 <b>타겟</b> 지정!</p>' +
    '</div>';
    bind();
    if (mode === 'raid') {
      /* 남은 카운트다운 실시간 갱신 */
      tickTimer = setInterval(function () {
        var any = false;
        qa('[data-raidleft]').forEach(function (el) {
          var id = el.getAttribute('data-raidleft');
          var left = raidLeft(id);
          if (left > 0) { el.textContent = fmtLeft(left); any = true; }
          else { any = true; render(); }
        });
        if (!any) stopTick();
      }, 1000);
    }
  }

  function stopTick() { if (tickTimer) { clearInterval(tickTimer); tickTimer = null; } }

  function bind() {
    qa('[data-advtab]').forEach(function (b) {
      b.addEventListener('click', function () { mode = b.getAttribute('data-advtab'); if (window.Sound) window.Sound.ui('tap'); render(); });
    });
    var p = q('#advParty');
    if (p) p.addEventListener('click', function () { if (window.GachaParty) window.GachaParty.open(); });
    qa('[data-stage]').forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-stage');
        var found = null;
        CHAPTERS.forEach(function (ch) { ch.stages.forEach(function (s) { if (s.id === id) found = { ch: ch, s: s }; }); });
        if (found) playStage(found.ch, found.s);
      });
    });
    qa('[data-dun]').forEach(function (b) {
      b.addEventListener('click', function () {
        var d = DUNGEONS.filter(function (x) { return x.id === b.getAttribute('data-dun'); })[0];
        if (!d) return;
        var t = d.tiers.filter(function (x) { return x.key === b.getAttribute('data-tier'); })[0];
        if (!t) return;
        if (dungeonLeft() <= 0) { toast('오늘 던전 도전 횟수를 모두 썼어요. KST 00:00에 다시 채워져요!', 'warn'); return; }
        if (!window.confirm('🗼 ' + d.name + ' · ' + t.label + '\n· 입장하면 오늘 도전 횟수가 1회 차감됩니다 (남은 ' + dungeonLeft() + '회 → ' + (dungeonLeft() - 1) + '회)\n· 승리해야 보상을 받아요. 도전할까요?')) return;
        playDungeon(d, t);
      });
    });
    qa('[data-raid]').forEach(function (b) {
      b.addEventListener('click', function () {
        var r = RAIDS.filter(function (x) { return x.id === b.getAttribute('data-raid'); })[0];
        if (r) playRaid(r);
      });
    });
    /* 🐉 보스 아트 */
    qa('[data-raidart]').forEach(function (host) {
      var r = RAIDS.filter(function (x) { return x.id === host.getAttribute('data-raidart'); })[0];
      if (!r) return;
      var c = raidBossCard(r);
      if (!c || !BR.buildCard) return;
      host.innerHTML = '';
      try { host.appendChild(BR.buildCard(c, {})); } catch (e) {}
    });
  }

  /* ── 마운트 ──────────────────────────────────────────────────────────── */
  function mount(panel, bridge, opts) {
    BR = bridge;
    root = panel;
    mounted = true;
    if (opts && opts.mode) mode = opts.mode;
    render();
  }
  function teardown() {
    stopTick();
    mounted = false;
    root = null;
  }

  window.GachaAdventure = {
    mount: mount, teardown: teardown,
    isActive: function () { return mounted; },
    setMode: function (m) { if (m) { mode = m; if (mounted) render(); } },
    mode: function () { return mode; },
    chapters: function () { return CHAPTERS; },
    dungeons: function () { return DUNGEONS; },
    raids: function () { return RAIDS; },
    /* 🔎 검증용 */
    left: function () { return dungeonLeft(); },
    story: function () { return storyProgress(); },
    raidState: function (id) { return raidOf(id); },
    raidLeft: function (id) { return raidLeft(id); },
    clearStory: function (id) { adv().storyCleared[id] = Date.now(); BR.saveState({ immediate: true }); },
    resetDungeon: function () { var a = adv(); a.dungeonDaily = { day: kstDayKey(), used: 0 }; BR.saveState({ immediate: true }); },
    resetRaid: function (id) { var a = adv(); a.bossRaids[id] = { level: 1, clearedAt: 0 }; BR.saveState({ immediate: true }); },
    play: function (id) {
      var found = null;
      CHAPTERS.forEach(function (ch) { ch.stages.forEach(function (s) { if (s.id === id) found = { ch: ch, s: s }; }); });
      if (found) { playStage(found.ch, found.s); return true; }
      return false;
    },
    playDungeon: function (dId, tier) {
      var d = DUNGEONS.filter(function (x) { return x.id === dId; })[0];
      if (!d) return false;
      var t = d.tiers.filter(function (x) { return x.key === (tier || 'easy'); })[0];
      playDungeon(d, t);
      return true;
    },
    playRaid: function (id) {
      var r = RAIDS.filter(function (x) { return x.id === id; })[0];
      if (!r) return false;
      playRaid(r);
      return true;
    }
  };
})();
