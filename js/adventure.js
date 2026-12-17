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
  /** 적 수 채우기 — 4인 파티가 점사만으로 끝나지 않도록 3~4명 협공 */
  function padFoes(foes, want, scale) {
    var list = (foes || []).slice();
    var grades = ['SS', 'S', 'A', 'SSS'];
    var gi = 0;
    while (list.length < want) {
      list.push({ g: grades[gi % grades.length], i: gi + 3, hp: 0.9, atk: 0.9 });
      gi++;
    }
    return list;
  }

  function resolveFoes(foes, scale) {
    var sc = scale == null ? 1 : scale;
    return (foes || []).map(function (f) {
      return {
        card: foeCard(f),
        name: f.name || null,
        hpMul: (f.hp == null ? 1 : f.hp) * sc,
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
      return '<span class="adv-foe-chip' + (f.boss ? ' boss' : '') + '">' + (f.boss ? ico('crown') + ' ' : '') + esc(g) + '</span>';
    }).join('');
  }

  /* ── 보상 ────────────────────────────────────────────────────────────── */
  var ITEM_META = {
    lvup_s: { ico: ico('potion'), name: '하급 레벨업 물약' },
    lvup_m: { ico: ico('potion'), name: '중급 레벨업 물약' },
    lvup_l: { ico: ico('potion'), name: '상급 레벨업 물약' },
    lvup_x: { ico: ico('bolt'), name: '특급 경험치 물약' }
  };
  function itemName(k) { return (ITEM_META[k] && ITEM_META[k].name) || k; }
  function itemIco(k) { return (ITEM_META[k] && ITEM_META[k].ico) || ico('gift'); }

  function rewardHtml(r) {
    if (!r) return '';
    var out = [];
    if (r.gems) out.push('<span class="adv-rw gem"><i class="jade" aria-hidden="true"></i>+' + fmt(r.gems) + '</span>');
    if (r.embers) out.push('<span class="adv-rw ember">' + ico('sparkle') + '+' + fmt(r.embers) + '</span>');
    Object.keys(r.items || {}).forEach(function (k) {
      out.push('<span class="adv-rw item">' + itemIco(k) + ' ' + esc(itemName(k)) + ' ×' + fmt(r.items[k]) + '</span>');
    });
    if (r.cardBox) out.push('<span class="adv-rw box">' + ico('dice') + ' 카드 상자 ×' + fmt(r.cardBox) + '</span>');
    return out.join('');
  }
  function plainHtmlText(s) { return String(s == null ? '' : s).replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, '').replace(/\s{2,}/g, ' ').trim(); }
  function rewardTextPlain(r) {
    if (!r) return '';
    var out = [];
    if (r.gems) out.push('은하옥 +' + fmt(r.gems));
    if (r.embers) out.push('별빛 잔광 +' + fmt(r.embers));
    Object.keys(r.items || {}).forEach(function (k) { out.push(itemName(k) + ' ×' + fmt(r.items[k])); });
    if (r.cardBox) out.push('카드 상자 ×' + fmt(r.cardBox));
    return out.join(' · ');
  }
  function rewardTextShort(r) {
    if (!r) return '';
    var out = [];
    if (r.gems) out.push(ico('jade') + '+' + fmt(r.gems));
    if (r.embers) out.push(ico('sparkle') + '+' + fmt(r.embers));
    Object.keys(r.items || {}).forEach(function (k) { out.push(itemIco(k) + '×' + fmt(r.items[k])); });
    if (r.cardBox) out.push(ico('dice') + '×' + fmt(r.cardBox));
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
      lines.push(ico('sparkle') + ' 별빛 잔광 <b>+' + fmt(r.embers) + '</b>');
    }
    Object.keys(r.items || {}).forEach(function (k) {
      BR.addItem(k, r.items[k]);
      lines.push(itemIco(k) + ' ' + esc(itemName(k)) + ' <b>×' + fmt(r.items[k]) + '</b>');
    });
    if (r.cardBox) {
      var got = BR.grantCardBox(r.cardBox, label || '유물 상자');
      if (got && got.length) lines.push(ico('dice') + ' ' + esc(got[0].card.name) + ' <b>(' + esc(got[0].card.grade) + ')</b>' + (got[0].isNew ? ' · NEW' : '') + (got.length > 1 ? ' 외 ' + (got.length - 1) + '장' : ''));
    }
    BR.saveState({ immediate: true });
    return lines;
  }

  /* ── 📖 스토리 콘텐츠 ─────────────────────────────────────────────────── */
  var CHAPTERS = [
    {
      no: 1, name: '제1장 · 성운의 항구', sub: '표류하는 배가 처음 닿은 별빛 항구 — 작은 습격부터 시작됩니다.',
      stages: [
        { id: '1-1', name: '표류하는 항구', foes: [{ g: 'E', i: 0, hp: 0.8, atk: 0.8 }, { g: 'E', i: 1, hp: 0.8, atk: 0.8 }], reward: { gems: 60, items: { lvup_s: 2 } }, tip: '기본 공격만으로도 충분해요',
          intro: [{ who: ico('compass') + ' 내레이션', text: '성운의 끝, 표류 항구. 불시착한 파티는 아직 몸이 굳어 있다.' }, { who: ico('mascot') + ' 뭉치', text: '어서 와요! 여기선 카드가 곧 무기예요. 저기 그림자 같은 거, 먼저 치워 주실래요?' }], after: '항구 사람들이 박수를 쳤다. 그런데 바다는 아직 조용하지 않다.' },
        { id: '1-2', name: '별빛 등대', foes: [{ g: 'D', i: 0, hp: 0.85, atk: 0.85 }, { g: 'D', i: 1, hp: 0.85, atk: 0.85 }, { g: 'E', i: 0, hp: 0.8, atk: 0.8 }], reward: { gems: 70, items: { lvup_s: 2 } }, tip: '적이 3명 — 광역 스킬을 써 보세요',
          intro: [{ who: ico('compass') + ' 내레이션', text: '별빛 등대가 세 번 깜빡였다. 전설에 따르면, 별이 떨어진다는 신호다.' }, { who: ico('flame') + ' 등대지기', text: '세 번 깜빡이면 꼭 뭔가 내려와요. 오늘은 세 명이나 내려왔습니다.' }], after: '등대지기가 초를 하나 건네며 말했다. "다음엔 두 개로 해 주세요."' },
        { id: '1-3', name: '항구를 삼킨 그림자', boss: true, foes: [{ g: 'A', i: 0, hp: 1.15, atk: 1.05, boss: true }, { g: 'C', i: 0, hp: 0.9, atk: 0.9 }, { g: 'C', i: 1, hp: 0.9, atk: 0.9 }], reward: { gems: 150, items: { lvup_m: 1 }, embers: 40 }, tip: '챕터 보스 — 막기와 힐만 챙겨도 충분해요',
          intro: [{ who: ico('moon') + ' 그림자', text: '나는 이 항구를 삼킨 자... 네 파티의 그림자까지도 삼킬 수 있지.' }, { who: ico('mascot') + ' 뭉치', text: '저거 혼자 말이 많아요. 지금이 기회예요!' }], after: '그림자가 걷히자 항구에 별빛이 돌아왔다. 잊힌 성좌의 문이 열린다.' },
      ]
    },
    {
      no: 2, name: '제2장 · 잊힌 성좌', sub: '성좌의 문이 열리고, 별을 지키던 수호자가 길을 막습니다.',
      stages: [
        { id: '2-1', name: '잊힌 성좌의 문', foes: [{ g: 'C', i: 0, hp: 1.0, atk: 1.0 }, { g: 'C', i: 1, hp: 1.0, atk: 1.0 }, { g: 'B', i: 0, hp: 1.0, atk: 1.0 }], reward: { gems: 75, items: { lvup_m: 1 } }, tip: '여기서부터 적도 고유 스킬을 씁니다',
          intro: [{ who: ico('portal') + ' 문지기', text: '성좌의 문이다. 통과하려면... 음, 사실 그냥 지나가도 돼.' }, { who: ico('sword') + ' 리더', text: '그럼 왜 막고 있어?' }], after: '문지기는 낮잠을 청했다. 파티는 조용히 문을 통과했다.' },
        { id: '2-2', name: '별의 미궁', foes: [{ g: 'A', i: 1, hp: 1.05, atk: 1.0 }, { g: 'A', i: 2, hp: 1.05, atk: 1.0 }, { g: 'B', i: 1, hp: 1.0, atk: 1.0 }], reward: { gems: 85, items: { lvup_m: 1 } }, tip: '보통 난이도 — 막기로 스킬을 흘려보내요',
          intro: [{ who: ico('swirl') + ' 내레이션', text: '미궁에서 만난 모험가 셋이 전부 같은 자리를 돌고 있다.' }, { who: ico('compass') + ' 모험가 A', text: '여기서 30분째예요. 근데 방금 세 번째로 인사했어요.' }], after: '미궁의 주인을 쓰러뜨리자 길이 곧게 펴졌다. 모험가 셋은 눈물을 흘렸다.' },
        { id: '2-3', name: '성좌의 수호자', boss: true, foes: [{ g: 'SS', i: 0, hp: 1.3, atk: 1.1, boss: true }, { g: 'S', i: 0, hp: 1.0, atk: 1.0 }, { g: 'A', i: 0, hp: 1.0, atk: 1.0 }], reward: { gems: 170, items: { lvup_l: 1 }, embers: 60 }, tip: '챕터 보스 — 상급 물약으로 카드를 조금 키우고 오세요',
          intro: [{ who: ico('shield') + ' 수호자', text: '이 문을 지키는 게 내 숙명... 근데 너희, 왜 이렇게 강해?' }, { who: ico('heal') + ' 힐러', text: '숙명은 잠시 내려놓으시죠. 치료해 드릴게요.' }], after: '수호자가 문을 열어 주었다. "저쪽이 심연이에요. 조심하세요."' },
      ]
    },
    {
      no: 3, name: '제3장 · 심연의 왕좌', sub: '별을 먹는 존재가 왕좌에 앉아 있습니다. 성운의 끝은 여기입니다.',
      stages: [
        { id: '3-1', name: '심연으로 가는 길', foes: [{ g: 'S', i: 0, hp: 1.1, atk: 1.05 }, { g: 'A', i: 3, hp: 1.05, atk: 1.0 }, { g: 'A', i: 4, hp: 1.05, atk: 1.0 }], reward: { gems: 90, items: { lvup_m: 2 } }, tip: '타겟을 바꿔 하나씩 정리해요',
          intro: [{ who: ico('portal') + ' 내레이션', text: '심연으로 가는 길은 어둡다. 파티의 발소리만 크게 들린다.' }, { who: ico('sword') + ' 리더', text: '카드 챙겼지? 물약도 챙겼지?' }], after: '어둠 속에서 작은 불빛이 나타났다. 무너진 관측소다.' },
        { id: '3-2', name: '무너진 관측소', foes: [{ g: 'SS', i: 3, hp: 1.15, atk: 1.05 }, { g: 'SS', i: 4, hp: 1.15, atk: 1.05 }, { g: 'A', i: 1, hp: 1.0, atk: 1.0 }], reward: { gems: 100, items: { lvup_m: 2 } }, tip: '기(SP)를 아껴 필살기를 한 번 더',
          intro: [{ who: ico('signal') + ' 내레이션', text: '무너진 관측소에 마지막 기록이 남아 있다. "별을 먹는 자가 온다."' }, { who: ico('mascot') + ' 뭉치', text: '이거... 우리 얘기 같은데요?' }], after: '기록은 거기서 끊겨 있었다. 관측소의 시계는 아직 돌아가고 있다.' },
        { id: '3-3', name: '심연의 왕좌', boss: true, foes: [{ g: 'SSS', i: 0, hp: 1.4, atk: 1.12, boss: true }, { g: 'SS', i: 6, hp: 1.1, atk: 1.0 }, { g: 'SS', i: 7, hp: 1.1, atk: 1.0 }], reward: { gems: 190, items: { lvup_l: 1 }, embers: 80 }, tip: '챕터 보스 — 파티 포지션 시너지를 챙기면 한결 편해요',
          intro: [{ who: ico('crown') + ' 심연의 왕좌', text: '여기까지 왔군. 성운의 끝에서, 너희 파티의 한계를 보여라.' }, { who: ico('sword') + ' 리더', text: '한계는 우리가 정한다. 4인 파티, 전원 공격!' }], after: '성운의 끝에서 파티가 웃었다. 별빛이 다시 흐른다. — 하지만 이야기는 여기서 끝나지 않는다.' },
      ]
    },
    {
      no: 4, name: '제4장 · 얼어붙은 정류장', sub: '성운 열차가 멈춘 정류장. 시간이 얼어붙은 그곳에 무언가 남아 있습니다.',
      stages: [
        { id: '4-1', name: '얼어붙은 승강장', foes: [{ g: 'SS', i: 8, hp: 1.2, atk: 1.05 }, { g: 'S', i: 0, hp: 1.05, atk: 1.0 }, { g: 'S', i: 0, hp: 1.05, atk: 1.0 }], reward: { gems: 105, items: { lvup_m: 2 } }, tip: '얼음 조각이 스킬을 튕겨냅니다 — 막기로 버텨요',
          intro: [{ who: ico('snow') + ' 내레이션', text: '성운 열차가 멈췄다. 승강장 안내판에는 "다음 열차: 영원히"라고 적혀 있다.' }, { who: ico('mascot') + ' 뭉치', text: '저기... 얼음 속에 사람이 들어 있는 것 같은데요?' }], after: '열차는 다시 움직이지 않았다. 대신 얼음 속에서 무언가 깨어났다.' },
        { id: '4-2', name: '성에 갇힌 승객들', foes: [{ g: 'SS', i: 9, hp: 1.25, atk: 0.95 }, { g: 'SS', i: 10, hp: 1.25, atk: 0.95 }, { g: 'A', i: 2, hp: 1.0, atk: 0.95 }], reward: { gems: 115, items: { lvup_m: 2 } }, tip: '공격은 약한 대신 단단해요 — 스킬로 녹이세요',
          intro: [{ who: ico('snow') + ' 승객', text: '우리는 여기서 300년째 기다리는 중이에요. 카드 한 판 어때요?' }, { who: ico('target') + ' 섭딜', text: '...기다리면서 카드 배틀을 하셨다고요?' }], after: '얼음이 녹자 승객들이 하나둘 기지개를 켰다. 감사 인사 대신 카드 한 장을 건넸다.' },
        { id: '4-3', name: '얼어붙은 성좌', boss: true, foes: [{ g: 'SSS', i: 1, hp: 1.5, atk: 1.1, boss: true }, { g: 'SS', i: 11, hp: 1.1, atk: 1.0 }, { g: 'SS', i: 12, hp: 1.1, atk: 1.0 }], reward: { gems: 210, items: { lvup_l: 1 }, embers: 90 }, tip: '챕터 보스 — 힐과 막기를 번갈아 쓰면 안정적이에요',
          intro: [{ who: ico('snow') + ' 얼어붙은 성좌', text: '나는 이 정류장의 시간을 멈춘 자. 너희도 여기 남겠나?' }, { who: ico('heal') + ' 힐러', text: '저흰 다음 역이 있어서요.' }], after: '시간이 다시 흐르고, 열차가 긴 기적을 울렸다. 다음 역은 달빛 경매소다.' },
      ]
    },
    {
      no: 5, name: '제5장 · 달빛 경매소', sub: '달빛 아래 열린 경매소 — 여기서는 무엇이든 값이 매겨집니다.',
      stages: [
        { id: '5-1', name: '달빛 경매소 입장', foes: [{ g: 'SS', i: 13, hp: 1.25, atk: 1.05 }, { g: 'SS', i: 14, hp: 1.25, atk: 1.05 }, { g: 'A', i: 0, hp: 1.0, atk: 1.0 }], reward: { gems: 120, items: { lvup_m: 2 } }, tip: '입찰 대신 전투! 적이 3명이에요',
          intro: [{ who: ico('moon') + ' 경매사', text: '오늘의 경매품은... 어라, 손님들이 너무 강해 보이시네요.' }, { who: ico('sword') + ' 리더', text: '우린 사러 온 게 아니라 이기러 왔습니다.' }], after: '경매사가 웃으며 말했다. "이기는 분께 별빛 한 조각을 드리죠."' },
        { id: '5-2', name: '값을 매길 수 없는 것', foes: [{ g: 'SS', i: 15, hp: 1.35, atk: 1.05 }, { g: 'SS', i: 16, hp: 1.3, atk: 1.0 }, { g: 'S', i: 0, hp: 1.0, atk: 1.0 }], reward: { gems: 130, items: { lvup_m: 2 } }, tip: '단단한 적 — 방어를 뚫는 스킬이 잘 들어요',
          intro: [{ who: ico('flame') + ' 내레이션', text: '경매대 위에는 이름 없는 상자가 하나. 값을 매기려는 순간 모두가 멈췄다.' }, { who: ico('mascot') + ' 뭉치', text: '저거... 열면 안 되는 거 아니에요?' }], after: '상자는 열리지 않았다. 대신 경매소 전체가 잠시 조용해졌다.' },
        { id: '5-3', name: '경매사의 수호자', boss: true, foes: [{ g: 'SSS', i: 1, hp: 1.55, atk: 1.12, boss: true }, { g: 'SS', i: 17, hp: 1.15, atk: 1.0 }, { g: 'SS', i: 18, hp: 1.15, atk: 1.0 }], reward: { gems: 230, items: { lvup_l: 1 }, embers: 100 }, tip: '챕터 보스 — 조금 길게 싸워요, 힐 타이밍을 챙기세요',
          intro: [{ who: ico('shield') + ' 수호자', text: '경매는 끝났다. 이제 상자만 남았다.' }, { who: ico('target') + ' 섭딜', text: '상자는 안 봐도 돼요. 당신만 보면 되니까.' }], after: '상자는 결국 아무도 열지 못했다. 파티는 웃으며 경매소를 나왔다.' },
      ]
    },
    {
      no: 6, name: '제6장 · 무중력 유원지', sub: '중력이 사라진 유원지 — 여기서는 카드도, 파티도 둥둥 떠다닙니다.',
      stages: [
        { id: '6-1', name: '회전목마 정지', foes: [{ g: 'SS', i: 19, hp: 1.3, atk: 1.05 }, { g: 'SS', i: 20, hp: 1.25, atk: 1.0 }, { g: 'S', i: 0, hp: 1.05, atk: 1.0 }], reward: { gems: 135, items: { lvup_l: 1 } }, tip: '중력이 없어도 막기는 통합니다',
          intro: [{ who: ico('carnival') + ' 내레이션', text: '회전목마가 천천히 돌고 있다. 그런데 아무도 타고 있지 않다.' }, { who: ico('compass') + ' 뭉치', text: '저거... 스스로 도는 건가요?' }], after: '회전목마가 멈췄다. 관객석에서 박수 소리가 들렸다.' },
        { id: '6-2', name: '유령 관람차', foes: [{ g: 'SS', i: 21, hp: 1.35, atk: 1.05 }, { g: 'SS', i: 22, hp: 1.3, atk: 1.0 }, { g: 'SS', i: 23, hp: 1.3, atk: 1.0 }], reward: { gems: 145, items: { lvup_l: 1 } }, tip: '3명 모두 단단해요 — 타겟을 정해 하나씩',
          intro: [{ who: ico('carnival') + ' 관람차', text: '가장 높은 곳에서 성운이 한눈에 보입니다. 올라가 보실래요?' }, { who: ico('heal') + ' 힐러', text: '높은 곳은... 사양할게요.' }], after: '관람차가 한 바퀴 돌았다. 그 안에 아무도 없었지만, 웃음소리는 남았다.' },
        { id: '6-3', name: '유원지의 주인', boss: true, foes: [{ g: 'SSS', i: 0, hp: 1.6, atk: 1.15, boss: true }, { g: 'SS', i: 24, hp: 1.2, atk: 1.0 }, { g: 'SS', i: 25, hp: 1.2, atk: 1.0 }], reward: { gems: 250, items: { lvup_l: 2 }, embers: 110 }, tip: '챕터 보스 — 막기와 힐을 챙기면 충분히 깰 수 있어요',
          intro: [{ who: ico('carnival') + ' 유원지의 주인', text: '입장은 무료, 퇴장은 유료입니다.' }, { who: ico('sword') + ' 리더', text: '퇴장은 우리가 알아서 합니다.' }], after: '불이 꺼진 유원지에 별빛만 남았다. 다음 행선지는 별의 무덤이다.' },
      ]
    },
    {
      no: 7, name: '제7장 · 별의 무덤', sub: '꺼진 별들이 모이는 곳 — 아직 이름이 남아 있는 별도 있습니다.',
      stages: [
        { id: '7-1', name: '꺼진 별의 거리', foes: [{ g: 'SS', i: 26, hp: 1.35, atk: 1.05 }, { g: 'SS', i: 27, hp: 1.3, atk: 1.05 }, { g: 'SS', i: 28, hp: 1.3, atk: 1.05 }], reward: { gems: 150, items: { lvup_l: 1 } }, tip: '어두워도 스킬은 잘 보여요 — 광역으로 정리',
          intro: [{ who: ico('flame') + ' 내레이션', text: '꺼진 별들이 길을 이루고 있다. 별마다 작은 이름표가 붙어 있다.' }, { who: ico('mascot') + ' 뭉치', text: '이름을 부르면... 대답할까요?' }], after: '아무도 대답하지 않았다. 대신 길 끝에서 빛 하나가 깜빡였다.' },
        { id: '7-2', name: '이름을 잃은 별', foes: [{ g: 'SS', i: 29, hp: 1.4, atk: 1.05 }, { g: 'SS', i: 30, hp: 1.35, atk: 1.05 }, { g: 'SS', i: 31, hp: 1.35, atk: 1.05 }], reward: { gems: 160, items: { lvup_l: 1 } }, tip: '아주 단단해요 — 방어를 뚫는 스킬이 유효!',
          intro: [{ who: ico('brightstar') + ' 이름을 잃은 별', text: '이름을 잃으면 빛도 잃어. 너희는... 아직 빛나더라.' }, { who: ico('target') + ' 섭딜', text: '그럼 같이 빛나요.' }], after: '별이 이름을 되찾았다. 그리고 길을 열어 주었다.' },
        { id: '7-3', name: '무덤의 수호자', boss: true, foes: [{ g: 'SSS', i: 1, hp: 1.7, atk: 1.15, boss: true }, { g: 'SS', i: 32, hp: 1.2, atk: 1.0 }, { g: 'SS', i: 33, hp: 1.2, atk: 1.0 }], reward: { gems: 270, items: { lvup_l: 2 }, embers: 120 }, tip: '챕터 보스 — 막기로 기를 모아 필살기를 확실히 넣어요',
          intro: [{ who: ico('skull') + ' 수호자', text: '이 별들은 쉬어야 한다. 더는 싸우지 마라.' }, { who: ico('sword') + ' 리더', text: '우린 이 별들을 데리러 왔어. 싸우려고가 아니라.' }], after: '수호자는 잠시 생각하더니 길을 비켜 주었다. "마지막 페이지가 저기 있다."' },
      ]
    },
    {
      no: 8, name: '제8장 · 성운의 마지막 페이지', sub: '이야기의 마지막 장 — 여기서 성운의 모든 빛이 하나로 모입니다.',
      stages: [
        { id: '8-1', name: '마지막으로 가는 길', foes: [{ g: 'SSS', i: 0, hp: 1.4, atk: 1.1 }, { g: 'SS', i: 34, hp: 1.3, atk: 1.05 }, { g: 'SS', i: 35, hp: 1.3, atk: 1.05 }], reward: { gems: 165, items: { lvup_l: 2 } }, tip: '여기까지 왔어요 — 파티를 최대로 챙기고',
          intro: [{ who: ico('book') + ' 내레이션', text: '책장이 스스로 넘어간다. 마지막 페이지에는 아직 아무것도 쓰이지 않았다.' }, { who: ico('sword') + ' 리더', text: '그럼 우리가 쓰면 되지.' }], after: '페이지에 첫 문장이 나타났다. "네 명의 모험자가 있었다."' },
        { id: '8-2', name: '빈 페이지의 주인', foes: [{ g: 'SSS', i: 1, hp: 1.45, atk: 1.1 }, { g: 'SSS', i: 0, hp: 1.3, atk: 1.05 }, { g: 'SS', i: 36, hp: 1.25, atk: 1.05 }], reward: { gems: 180, items: { lvup_l: 2 } }, tip: 'SSS 2명 — 스킬과 필살기를 아껴 쓰세요',
          intro: [{ who: ico('page') + ' 빈 페이지의 주인', text: '너희 이야기를 지우면, 나는 완성된다.' }, { who: ico('heal') + ' 힐러', text: '우리 이야기는 아직 안 끝났어요.' }], after: '페이지 위에 두 번째 문장이 쓰였다. "그들은 지지 않았다."' },
        { id: '8-3', name: '성운의 마지막 페이지', boss: true, foes: [{ g: 'SSS+', i: 0, hp: 1.85, atk: 1.15, boss: true }, { g: 'SSS', i: 1, hp: 1.25, atk: 1.05 }, { g: 'SS', i: 37, hp: 1.2, atk: 1.05 }], reward: { gems: 300, items: { lvup_l: 2 }, embers: 160 }, tip: '최종 보스 — 막기·힐·필살기를 한 번씩만 잘 써도 이겨요!',
          intro: [{ who: ico('crown') + ' 마지막 페이지', text: '나는 성운의 끝이다. 너희가 여기 오면서 이야기는 이미 끝났다.' }, { who: ico('sword') + ' 리더', text: '아니. 여기서부터가 우리 이야기야. 4인 파티, 전원 공격!' }], after: '마지막 페이지가 환하게 빛났다. 성운에 다시 별이 떴다 — 그리고 이야기는 계속된다. ' + ico('galaxy') + ' TO BE CONTINUED · 추후 업데이트로 더 많은 이야기와 새로운 장이 계속 추가됩니다!' },
      ]
    },
  ];
  function allStages() {
    var out = [];
    CHAPTERS.forEach(function (ch) { ch.stages.forEach(function (s) { out.push(s); }); });
    return out;
  }
  /** 📖 장(챕터) 구간 탭 — 한 번에 한 장만 보여 줌 (8장이 세로로 길게 늘어서지 않게) */
  var storyCh = null;
  /** 아직 안 깬 다음 스테이지가 속한 장 — 전부 깼으면 마지막 장 */
  function nextStoryChapterIndex() {
    for (var i = 0; i < CHAPTERS.length; i++) {
      var ch = CHAPTERS[i];
      for (var j = 0; j < ch.stages.length; j++) {
        if (!storyCleared(ch.stages[j].id)) return i;
      }
    }
    return CHAPTERS.length - 1;
  }
  /** 🔁 이미 클리어한 스테이지 재도전 보상 — 소소하게 */
  var REPLAY_REWARD = { gems: 8, embers: 10 };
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
      id: 'potion', icon: ico('potion'), name: '물약의 성소', sub: '카드 레벨업 물약을 파밍하는 성소',
      tiers: [
        { key: 'easy', label: ico('sprout') + ' 쉬움', foes: [{ g: 'D', i: 0, hp: 0.9, atk: 0.85 }, { g: 'D', i: 1, hp: 0.9, atk: 0.85 }], reward: { items: { lvup_s: 3 } } },
        { key: 'normal', label: ico('fire') + ' 보통', foes: [{ g: 'A', i: 0, hp: 1.05, atk: 1.0 }, { g: 'A', i: 1, hp: 1.05, atk: 1.0 }, { g: 'S', i: 0, hp: 1.0, atk: 1.0 }], reward: { items: { lvup_m: 3 } } },
        { key: 'hard', label: ico('bolt') + ' 어려움', foes: [{ g: 'SS', i: 0, hp: 1.35, atk: 1.1 }, { g: 'SS', i: 1, hp: 1.35, atk: 1.1 }, { g: 'SSS', i: 0, hp: 1.4, atk: 1.15, boss: true }], reward: { items: { lvup_l: 2 }, gems: 40 } }
      ]
    },
    {
      id: 'gem', icon: ico('jade'), name: '성옥의 균열', sub: '은하옥이 흘러나오는 균열',
      tiers: [
        { key: 'easy', label: ico('sprout') + ' 쉬움', foes: [{ g: 'D', i: 1, hp: 0.95, atk: 0.9 }, { g: 'C', i: 0, hp: 0.95, atk: 0.9 }], reward: { gems: 45 } },
        { key: 'normal', label: ico('fire') + ' 보통', foes: [{ g: 'A', i: 2, hp: 1.1, atk: 1.0 }, { g: 'A', i: 3, hp: 1.1, atk: 1.0 }, { g: 'S', i: 0, hp: 1.05, atk: 1.05 }], reward: { gems: 80 } },
        { key: 'hard', label: ico('bolt') + ' 어려움', foes: [{ g: 'SS', i: 2, hp: 1.4, atk: 1.12 }, { g: 'SS', i: 3, hp: 1.4, atk: 1.12 }, { g: 'SSS', i: 1, hp: 1.45, atk: 1.18, boss: true }], reward: { gems: 130 } }
      ]
    },
    {
      id: 'relic', icon: ico('dice'), name: '유물 상자 던전', sub: '별빛 잔광과 랜덤 카드 상자가 잠들어 있어요',
      tiers: [
        { key: 'easy', label: ico('sprout') + ' 쉬움', foes: [{ g: 'C', i: 1, hp: 0.95, atk: 0.9 }, { g: 'C', i: 0, hp: 0.95, atk: 0.9 }], reward: { embers: 80 } },
        { key: 'normal', label: ico('fire') + ' 보통', foes: [{ g: 'S', i: 0, hp: 1.1, atk: 1.05 }, { g: 'A', i: 4, hp: 1.1, atk: 1.0 }, { g: 'A', i: 1, hp: 1.1, atk: 1.0 }], reward: { embers: 150 } },
        { key: 'hard', label: ico('bolt') + ' 어려움', foes: [{ g: 'SS', i: 4, hp: 1.4, atk: 1.12 }, { g: 'SS', i: 5, hp: 1.4, atk: 1.12 }, { g: 'SSS', i: 1, hp: 1.45, atk: 1.18, boss: true }], reward: { embers: 240, cardBox: 1, gems: 60 } }
      ]
    }
  ];

  /* ── 🐉 보스 레이드 콘텐츠 — 10종 보스 × Lv.1~10 ──────────────────────── */
  var RAID_MAX_LEVEL = 10;
  var RAIDS = [
    { id: 'fox',    icon: ico('fox'), name: '환락의 여우 가면',   cardId: 'sssp_off_01', img: 'assets/bosses/boss01.jpg', power: 1.00, sub: '웃음소리만 남기고 사라지는 가면 — 축제가 끝나면 파티의 기억을 먹습니다', pattern: '기만 · 혼란' },
    { id: 'moth',   icon: ico('butterfly'), name: '보랏빛 나비 사신',   cardId: 'sssp_off_03', img: 'assets/bosses/boss02.jpg', power: 1.06, sub: '나비 한 마리가 날개를 펴면, 그 아래에서 꽃이 피고 누군가 잠듭니다', pattern: '수면 · 지속 피해' },
    { id: 'star',   icon: ico('brightstar'), name: '별빛의 소녀',       cardId: 'sssp_off_04', img: 'assets/bosses/boss03.jpg', power: 1.12, sub: '밤하늘을 손에 쥔 소녀 — 별을 던지면 파티의 빛이 꺼집니다', pattern: '별 낙하 · 광역' },
    { id: 'veil',   icon: ico('flower'), name: '분홍 베일의 여신',   cardId: 'sssp_off_05', img: 'assets/bosses/boss04.jpg', power: 1.18, sub: '베일 아래에서 미소가 번집니다 — 그 미소를 본 자는 무릎을 꿇습니다', pattern: '매혹 · 공격 약화' },
    { id: 'web',    icon: ico('web'), name: '거미줄의 지배자',    cardId: 'sssp_off_06', img: 'assets/bosses/boss05.jpg', power: 1.24, sub: '도시 하나를 거미줄로 엮은 지배자 — 한 번 붙으면 빠져나올 수 없습니다', pattern: '속박 · 반격' },
    { id: 'deep',   icon: ico('wave'), name: '심해의 쌍검 수호자', cardId: 'sssp_02',     img: 'assets/bosses/boss06.jpg', power: 1.30, sub: '심해에서 올라온 쌍검 — 물이 아니라 압력으로 베어냅니다', pattern: '연격 · 방어 관통' },
    { id: 'rock',   icon: ico('music'), name: '락스타 트윈테일',    cardId: 'sssp_off_07', img: 'assets/bosses/boss07.jpg', power: 1.36, sub: '무대가 열리면 관객은 전부 전투원 — 앵콜은 없습니다', pattern: '광폭화 · 연속 스킬' },
    { id: 'queen',  icon: ico('card'), name: '가면의 트럼프 여왕', cardId: 'sss_01',      img: 'assets/bosses/boss08.jpg', power: 1.42, sub: '카드 한 장으로 운명을 바꾸는 여왕 — 패배한 자는 조커가 됩니다', pattern: '역전 · 강제 교대' },
    { id: 'umbrella', icon: ico('umbrella'), name: '검붉은 우산의 지배자', cardId: 'sss_06',  img: 'assets/bosses/boss09.jpg', power: 1.48, sub: '비가 내리면 우산을 펴세요 — 그 우산 아래는 이미 그녀의 영역입니다', pattern: '흡혈 · 약화' },
    { id: 'bubble', icon: ico('bubble'), name: '풍선껌 해커',        cardId: 'sssp_off_08', img: 'assets/bosses/boss10.jpg', power: 1.56, sub: '성운의 마지막 방화벽을 씹어 삼킨 최종 보스 — 껌을 불 때마다 세계가 다시 쓰입니다', pattern: '전체 강타 · 기 폭주 · 광폭화' }
  ];
  function raidById(id) { return RAIDS.filter(function (r) { return r.id === id; })[0] || null; }
  /** 🐉 보스 일러스트 카드 — 실제 그림을 그대로 쓰는 프록시 카드 */
  function raidBossCard(r) {
    if (r && r.img) {
      return { id: 'raid_' + r.id, name: r.name, title: r.pattern || '', grade: 'SSS+', img: r.img, deleted: false, boss: true };
    }
    return BR.card(r.cardId) || gradeCard('SSS+', 0);
  }
  /** 단계(Lv) · 보스별 보상 — 단계가 오를수록, 그리고 강한 보스일수록 확실히 커집니다 (7일 쿨타임) */
  var RAID_GEMS = [150, 240, 380, 550, 750, 900, 1050, 1200, 1400, 1650];   // Lv.1 ~ Lv.10 기본값
  function raidReward(level, power) {
    var lv = Math.max(1, Math.min(RAID_MAX_LEVEL, level));
    var bossBonus = 1 + 0.10 * Math.max(0, (power || 1) - 1) * 10;  // power 1.0 → 1.0, 1.56 → 1.56
    var gems = Math.round(RAID_GEMS[lv - 1] * bossBonus);
    if (level > RAID_MAX_LEVEL) gems += 200 * (level - RAID_MAX_LEVEL);
    var items = { lvup_l: 1 + Math.floor((lv - 1) / 2) };
    if (lv >= 5) items.lvup_m = 1;                 // 중급 물약도 함께
    if (lv >= 7) items.lvup_x = 1 + Math.floor((lv - 7) / 2);   // 7단계부터 특급 물약
    return {
      gems: gems,
      embers: Math.round((150 + 60 * (lv - 1)) * bossBonus),
      items: items
    };
  }
  /** 단계별 적 구성 — 단계가 오를수록 HP·공격력·스킬이 확실히(기하급수적으로) 강해집니다 */
  function raidFoes(r, level) {
    var lv = Math.max(1, Math.min(RAID_MAX_LEVEL, level)) - 1;
    var boss = raidBossCard(r);
    var idx = RAIDS.map(function (x) { return x.id; }).indexOf(r.id) + 1;   // 1 ~ 10
    var top = idx >= 8;                                                     // 8~10번 = 최상위 보스
    var phases = top ? 3 : 2;                                               // 최상위 보스는 3페이즈(각성)
    var minion = function (i, mul) {
      return {
        card: gradeCard('SS', i),
        hpMul: (0.9 + 0.18 * lv) * mul,
        atkMul: (0.85 + 0.16 * lv) * mul,
        boss: false
      };
    };
    var guard = function (i, m) {
      return { card: gradeCard('SS', i), hpMul: 0.95 + 0.18 * lv, atkMul: (0.9 + 0.15 * lv) * (m || 1), boss: false };
    };
    /* 보스 호위 — 단계가 오르면 1 → 2 → 3 → 4명 */
    var escorts = function () {
      var list = [guard(2, 1)];
      if (lv >= 1) list.push(guard(5, 1));
      if (lv >= 4) list.push(guard(8, 1));
      if (lv >= 8) list.push(guard(0, 1.05));
      return list;
    };
    /* 1페이즈 정예 — 단계가 오르면 2 → 3 → 4 → 5명 */
    var vanguard = function () {
      var list = [minion(0, 1), minion(1, 1)];
      if (lv >= 2) list.push(minion(2, 0.95));
      if (lv >= 5) list.push(minion(3, 0.95));
      if (lv >= 8) list.push(minion(4, 1.0));
      return list;
    };
    var bossFoe = function (mul, awake) {
      /* 최상위 보스는 공격력 상승 폭이 더 크고, 각성하면 한층 더 사나워집니다 */
      var atkExp = top ? 1.24 : 1.18;
      return {
        card: boss,
        name: r.name + (awake ? ' · 각성' : ''),
        hpMul: 2.4 * Math.pow(1.32, lv) * (r.power || 1) * (mul || 1),
        atkMul: 1.05 * Math.pow(atkExp, lv) * (0.9 + 0.1 * (r.power || 1)) * (awake ? (top ? 1.35 : 1.2) : 1),
        defMul: (1 + 0.10 * lv) * (0.95 + 0.05 * (r.power || 1)) * (awake ? 1.1 : 1),
        boss: true,
        /* 각성 패턴 — 기(SP)가 훨씬 빨리 차고 스킬 쿨이 짧아 연속 필살기를 씁니다 */
        spGain: awake ? (top ? 26 : 20) : (top ? 18 : 16),
        skillCd: awake ? 0 : 1
      };
    };
    var list = [
      /* 1페이즈 — 정예 호위 (최대 5명) */
      { foes: vanguard(), label: '정예 호위' },
      /* 2페이즈 — 보스 본체 + 호위 (최대 5명) */
      { foes: [bossFoe(1, false)].concat(escorts()), label: '보스' }
    ];
    if (phases === 3) {
      /* 3페이즈 — 각성 보스 + 재소환된 호위 (최대 5명) */
      var aFoes = [bossFoe(1.35, true), guard(3, 1.1), guard(6, 1.1)];
      if (lv >= 3) aFoes.push(guard(9, 1.1));
      if (lv >= 6) aFoes.push(guard(1, 1.15));
      list.push({ foes: aFoes, label: '각성' });
    }
    return { phases: list, skillMul: 1 + (top ? 0.20 : 0.12) * lv };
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
    showBriefing(ch, stage);
  }

  /** 📖 스테이지 진입 브리핑 — 짧은 스토리 대사 → 전투 시작 */
  function showBriefing(ch, stage) {
    if (!root) return;
    stopTick();
    var cleared = storyCleared(stage.id);
    var no = ch.no + '-' + (ch.stages.indexOf(stage) + 1);
    var intro = stage.intro || [];
    var dialogue = intro.map(function (l) {
      var sys = /내레이션/.test(l.who);
      return '<div class="adv-line' + (sys ? ' is-sys' : '') + '">' +
        '<span class="adv-who">' + l.who + '</span>' +
        '<span class="adv-say">' + esc(l.text) + '</span>' +
      '</div>';
    }).join('');
    root.innerHTML = '<div class="adv-wrap adv-brief">' +
      '<div class="adv-brief-head">' +
        '<p class="adv-brief-kicker">' + ico('book') + ' STORY · ' + esc(ch.name) + ' · ' + no + '</p>' +
        '<h3>' + (stage.boss ? ico('crown') + ' ' : '') + esc(stage.name) + (cleared ? ' <i class="adv-done">' + ico('check') + ' 클리어 완료</i>' : '') + '</h3>' +
        '<p class="adv-brief-sub">' + esc(stage.tip || '') + '</p>' +
      '</div>' +
      (dialogue ? '<div class="adv-dialog">' + dialogue + '</div>' : '') +
      '<div class="adv-brief-info">' +
        '<div class="adv-brief-row"><b>적 구성</b><span class="adv-stage-foes">' + foeChips(stage.foes) + '</span></div>' +
        '<div class="adv-brief-row"><b>보상</b><span class="adv-stage-rw">' +
          (cleared
            ? '<i class="adv-rw-first">' + ico('gift') + ' 첫 클리어: 수령 완료</i><i class="adv-rw-replay">' + ico('rerun') + ' 재도전: ' + rewardTextShort(REPLAY_REWARD) + '</i>'
            : '<i class="adv-rw-first">' + ico('gift') + ' 첫 클리어:</i>' + rewardHtml(stage.reward) + '<i class="adv-rw-replay">' + ico('rerun') + ' 재도전: ' + rewardTextShort(REPLAY_REWARD) + '</i>') +
        '</span></div>' +
      '</div>' +
      '<div class="adv-brief-acts">' +
        '<button class="solid-btn" id="advFight" type="button">' + ico('sword') + ' 전투 시작</button>' +
        '<button class="ghost-btn" id="advBack" type="button">← 스테이지 목록</button>' +
      '</div>' +
    '</div>';
    var fight = q('#advFight');
    if (fight) fight.addEventListener('click', function () { startStageBattle(ch, stage); });
    var back = q('#advBack');
    if (back) back.addEventListener('click', render);
  }

  function startStageBattle(ch, stage) {
    var cleared = storyCleared(stage.id);
    var cfg = {
      label: ico('book') + ' ' + ch.no + '-' + (ch.stages.indexOf(stage) + 1) + ' ' + stage.name,
      icon: ico('book'),
      phases: [{ foes: resolveFoes(stage.foes, stage.boss ? 1.35 : 1.18) }],
      foeMul: stage.boss ? 1.34 : 1.12,
      rewardText: cleared ? (ico('rerun') + ' 재도전 +' + fmt(REPLAY_REWARD.gems) + '<i class="jade" aria-hidden="true"></i>') : ('첫 클리어 <i class="jade" aria-hidden="true"></i>+' + fmt(stage.reward.gems || 0)),
      tip: stage.tip || '',
      onWin: function () {
        var a = adv();
        if (a.storyCleared[stage.id]) {
          var rep = grantReward(REPLAY_REWARD, ico('book') + ' 스토리 재도전');
          BR.recordResult('adventure', { win: true, mode: '스토리 ' + stage.id, reward: REPLAY_REWARD.gems });
          return { title: '승리! (재도전)', lines: rep.concat([ico('rerun') + ' 재도전 보상이에요 — 첫 클리어 보상은 이미 받았어요']), epilogue: stage.after };
        }
        a.storyCleared[stage.id] = Date.now();
        a.stats.storyWins = (a.stats.storyWins || 0) + 1;
        if (BR.mission) { BR.mission('adv', 1); }
        var lines = grantReward(stage.reward, ico('book') + ' 스토리 ' + stage.id);
        BR.logActivity('adventure', '📖 스토리 ' + ch.no + '-' + (ch.stages.indexOf(stage) + 1) + ' 「' + stage.name + '」 첫 클리어 · ' + rewardTextPlain(stage.reward),
          { kind: 'story', stage: stage.id, name: stage.name, gems: stage.reward.gems || 0, embers: stage.reward.embers || 0 });
        BR.recordResult('adventure', { win: true, mode: '스토리 ' + stage.id, reward: stage.reward.gems || 0 });
        return { title: ico('party') + ' 첫 클리어!', lines: lines.length ? lines : ['보상 없음'], epilogue: stage.after };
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
    if (BR.mission) { BR.mission('dun', 1); }
    BR.saveState({ immediate: true });
    var cfg = {
      label: ico('tower') + ' ' + dun.name + ' · ' + tier.label,
      icon: ico('tower'),
      /* 난이도가 오를수록 적이 더 많이 몰려옵니다 — 쉬움 2 · 보통 4 · 어려움 5(보스 + 호위 4) */
      phases: [{ foes: resolveFoes(padFoes(tier.foes, tier.key === 'hard' ? 5 : (tier.key === 'normal' ? 4 : 2),
        tier.key === 'hard' ? 1.32 : (tier.key === 'normal' ? 1.24 : 1.15))) }],
      foeMul: tier.key === 'hard' ? 1.45 : (tier.key === 'normal' ? 1.28 : 1.12),
      rewardText: '승리 보상 ' + rewardTextShort(tier.reward),
      tip: '던전 도전 횟수는 입장할 때 차감돼요 (남은 ' + dungeonLeft() + '회)',
      onWin: function () {
        var lines = grantReward(tier.reward, ico('tower') + ' ' + dun.name);
        adv().stats.dungeonWins = (adv().stats.dungeonWins || 0) + 1;
        if (BR.mission) { BR.mission('wdun', 1); }
        BR.saveState({ immediate: true });
        BR.logActivity('adventure', '🗼 ' + dun.name + ' (' + tier.label + ') 클리어 · ' + rewardTextPlain(tier.reward),
          { kind: 'dungeon', dungeon: dun.id, tier: tier.key, gems: tier.reward.gems || 0, embers: tier.reward.embers || 0 });
        BR.recordResult('adventure', { win: true, mode: dun.name + ' ' + plainHtmlText(tier.label), reward: tier.reward.gems || 0 });
        return { title: '던전 클리어!', lines: lines.length ? lines : ['보상 없음'] };
      },
      onLose: function () {
        BR.recordResult('adventure', { win: false, mode: dun.name + ' ' + plainHtmlText(tier.label), reward: 0 });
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
    var reward = raidReward(level, r.power);
    var cfg = {
      label: ico('dragon') + ' ' + r.name + ' Lv.' + level,
      icon: r.icon,
      phases: spec.phases,
      skillMul: spec.skillMul,
      foeMul: 1.55,
      rewardText: 'Lv.' + level + ' 격파 보상 ' + rewardTextShort(reward),
      tip: 'Lv.' + level + ' / ' + RAID_MAX_LEVEL + ' · ' + (r.pattern || '') +
        (level >= RAID_MAX_LEVEL ? ' — 최종 단계! 격파하면 ' + ico('trophy') + ' 정복' : ' — 격파하면 Lv.' + (level + 1) + ' 로 강화된 보스가 7일 뒤에 기다립니다'),
      onWin: function () {
        var live = raidOf(r.id);
        var lv = Math.max(level, live.level || 1);
        var rw = raidReward(lv, r.power);
        live.clearedAt = Date.now();
        var maxed = lv >= RAID_MAX_LEVEL;
        live.level = maxed ? RAID_MAX_LEVEL : (lv + 1);
        if (maxed) live.conquered = true;
        var a = adv();
        a.stats.raidWins = (a.stats.raidWins || 0) + 1;
        if (BR.mission) { BR.mission('wraid', 1); }
        a.stats.raidMaxLevel = Math.max(a.stats.raidMaxLevel || 0, lv);
        var lines = grantReward(rw, ico('dragon') + ' ' + r.name);
        BR.logActivity('adventure', '🐉 ' + r.name + ' Lv.' + lv + ' 격파' + (maxed ? ' · 🏆 정복' : ' · 다음 Lv.' + (lv + 1) + ' (7일 후)') + ' · ' + rewardTextPlain(rw),
          { kind: 'raid', boss: r.id, level: lv, gems: rw.gems || 0, embers: rw.embers || 0 });
        BR.recordResult('adventure', { win: true, mode: r.name + ' Lv.' + lv, reward: rw.gems || 0 });
        return {
          title: ico('dragon') + ' ' + esc(r.name) + ' Lv.' + lv + ' 격파!',
          lines: lines.concat([maxed
            ? ico('trophy') + ' <b>정복!</b> 이 보스의 최종 단계를 깼어요 — 7일 뒤 다시 도전할 수 있습니다'
            : ico('hourglass') + ' 다음 도전(Lv.' + (lv + 1) + ')까지 <b>7일</b> — 카운트다운은 모험 화면에서 확인하세요'])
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
        '<h3><span aria-hidden="true">' + ico('sword') + '</span> 모험 — 스토리 · 던전 · 보스 레이드</h3>' +
        '<p>' + ico('shield') + ' 내 <b>4인 파티</b>로 도전해요 · 스테이지 최초 클리어 보상 · 던전은 하루 3회 · 보스는 7일 쿨타임</p>' +
      '</div>' +
      '<button class="ghost-btn sm" id="advParty" type="button">' + ico('users') + ' 파티 편성' + (partyN ? ' <b>' + partyN + '/4</b>' : '') + '</button>' +
    '</div>' +
    '<div class="adv-tabs" role="tablist">' +
      '<button class="adv-tab' + (mode === 'story' ? ' is-on' : '') + '" data-advtab="story" type="button" role="tab">' + ico('book') + ' 스토리<em>' + sp.done + '/' + sp.total + '</em></button>' +
      '<button class="adv-tab' + (mode === 'dungeon' ? ' is-on' : '') + '" data-advtab="dungeon" type="button" role="tab">' + ico('tower') + ' 던전<em>' + dl + '/' + DUNGEON_DAILY + '</em></button>' +
      '<button class="adv-tab' + (mode === 'raid' ? ' is-on' : '') + '" data-advtab="raid" type="button" role="tab">' + ico('dragon') + ' 보스 레이드<em>' + raidReady + '/' + RAIDS.length + '</em></button>' +
    '</div>';
  }

  function storyHtml() {
    if (storyCh == null || storyCh < 0 || storyCh >= CHAPTERS.length) storyCh = nextStoryChapterIndex();
    var tabs = CHAPTERS.map(function (ch, i) {
      var done = ch.stages.filter(function (s) { return storyCleared(s.id); }).length;
      var all = done === ch.stages.length;
      return '<button class="adv-chap-tab' + (i === storyCh ? ' is-on' : '') + (all ? ' is-done' : '') + '" data-storych="' + (i + 1) + '" type="button" role="tab" aria-selected="' + (i === storyCh ? 'true' : 'false') + '">' +
        '<b>' + ch.no + '장</b><em>' + done + '/' + ch.stages.length + '</em>' +
      '</button>';
    }).join('');
    var ch = CHAPTERS[storyCh];
    var done = ch.stages.filter(function (s) { return storyCleared(s.id); }).length;
    var rows = ch.stages.map(function (s, i) {
      var cleared = storyCleared(s.id);
      return '<div class="adv-stage' + (cleared ? ' is-cleared' : '') + '">' +
        '<div class="adv-stage-no">' + ch.no + '-' + (i + 1) + '</div>' +
        '<div class="adv-stage-tx">' +
          '<b>' + (s.boss ? ico('crown') + ' ' : '') + esc(s.name) + (cleared ? ' <i class="adv-done">' + ico('check') + ' 클리어 완료</i>' : '') + '</b>' +
          '<span class="adv-stage-foes">' + foeChips(s.foes) + '</span>' +
          '<span class="adv-stage-rw">' + (cleared
            ? '<i class="adv-rw-first">' + ico('gift') + ' 첫 클리어: 수령 완료</i><i class="adv-rw-replay">' + ico('rerun') + ' 재도전: ' + rewardTextShort(REPLAY_REWARD) + '</i>'
            : '<i class="adv-rw-first">' + ico('gift') + ' 첫 클리어:</i>' + rewardHtml(s.reward) + '<i class="adv-rw-replay">' + ico('rerun') + ' 재도전: ' + rewardTextShort(REPLAY_REWARD) + '</i>') + '</span>' +
        '</div>' +
        '<button class="' + (cleared ? 'ghost-btn' : 'solid-btn') + ' sm adv-go" data-stage="' + esc(s.id) + '" type="button">' + (cleared ? '재도전' : '도전') + '</button>' +
      '</div>';
    }).join('');
    return '<div class="adv-chap-tabs" role="tablist" aria-label="스토리 장 선택">' + tabs + '</div>' +
      '<section class="adv-chap' + (done === ch.stages.length ? ' is-done' : '') + '">' +
        '<div class="adv-chap-head"><b>' + ico('book') + ' ' + esc(ch.name) + '</b><span>' + done + '/' + ch.stages.length + '</span></div>' +
        '<p class="adv-chap-sub">' + esc(ch.sub) + '</p>' +
        rows +
      '</section>' +
      '<div class="adv-next">' +
        '<b>' + ico('galaxy') + ' TO BE CONTINUED</b>' +
        '<p>추후 업데이트를 통해 <b>더 많은 스토리와 새로운 장</b>이 계속 추가됩니다!</p>' +
        '<i>다음 이야기에서 만나요 ✦</i>' +
      '</div>';
  }

  function dungeonHtml() {
    var left = dungeonLeft();
    return '<div class="adv-remain' + (left <= 0 ? ' is-out' : '') + '">' +
      ico('tower') + ' 오늘 남은 도전 <b>' + left + '</b> / ' + DUNGEON_DAILY + '회 · <i>KST 00:00 리셋</i>' +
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
    var ready = RAIDS.filter(function (r) { return raidLeft(r.id) <= 0; }).length;
    return '<div class="adv-remain' + (ready <= 0 ? ' is-out' : '') + '">' +
        ico('dragon') + ' 주간 보스 <b>' + RAIDS.length + '</b>종 · 지금 도전 가능 <b>' + ready + '</b>종 · 보스마다 <b>Lv.1 ~ ' + RAID_MAX_LEVEL + '</b> · 격파 후 <b>7일</b> 쿨타임' +
        (ready <= 0 ? ' <em>모두 쿨타임 중이에요 — 다음 도전까지 기다려 주세요!</em>' : '') +
      '</div>' +
      '<p class="adv-note">' + ico('dragon') + ' 보스를 격파하면 <b>Lv.1 → Lv.10</b>까지 HP·공격력·스킬이 <b>기하급수적으로</b> 강해지고 보상도 크게 올라가요 · Lv.' + RAID_MAX_LEVEL + ' 격파 시 <b>' + ico('trophy') + ' 정복</b> · 7~10단계는 <b>은하옥을 시원하게</b> 지급합니다</p>' +
    '<div class="adv-raid-grid">' + RAIDS.map(function (r) {
      var live = raidOf(r.id);
      var left = raidLeft(r.id);
      var lv = Math.max(1, Math.min(RAID_MAX_LEVEL, live.level || 1));
      var rw = raidReward(lv, r.power);
      var conquered = !!live.conquered && lv >= RAID_MAX_LEVEL;
      return '<section class="adv-raid' + (left > 0 ? ' is-locked' : '') + (conquered ? ' is-conquered' : '') + '">' +
        '<span class="adv-raid-art">' + (r.img
          ? '<img src="' + esc(r.img) + '" alt="' + esc(r.name) + ' 일러스트" loading="lazy">'
          : '') + '</span>' +
        '<div class="adv-raid-tx">' +
          '<b>' + r.icon + ' ' + esc(r.name) + ' <em>Lv.' + lv + '/' + RAID_MAX_LEVEL + '</em>' + (conquered ? ' <i class="adv-conquered">' + ico('trophy') + ' 정복</i>' : '') + '</b>' +
          '<i>' + esc(r.sub) + '</i>' +
          '<i class="adv-pattern">' + ico('target') + ' ' + esc(r.pattern || '') + '</i>' +
          '<span class="adv-raid-rw">' + rewardHtml(rw) + '</span>' +
          (left > 0
            ? '<span class="adv-lock">' + ico('hourglass') + ' 다음 도전까지 <b class="adv-lock-t" data-raidleft="' + esc(r.id) + '">' + fmtLeft(left) + '</b></span>'
            : '<span class="adv-ready">' + ico('check') + ' 지금 도전 가능</span>') +
        '</div>' +
        '<button class="' + (left > 0 ? 'ghost-btn' : 'solid-btn') + ' sm adv-go" data-raid="' + esc(r.id) + '" type="button"' + (left > 0 ? ' disabled' : '') + '>' + (left > 0 ? '대기 중' : '도전') + '</button>' +
      '</section>';
    }).join('') + '</div>';
  }

  function render() {
    if (!root) return;
    stopTick();
    var body = mode === 'story' ? storyHtml() : (mode === 'dungeon' ? dungeonHtml() : raidHtml());
    root.innerHTML = '<div class="adv-wrap">' + headerHtml() + '<div class="adv-body">' + body + '</div>' +
      '<p class="adv-tip">' + ico('bulb') + ' 전투는 <b>카드 배틀과 같은 규칙</b>이에요 — ' + ico('sword') + '공격 · ' + ico('shield') + '막기 · ' + ico('swirl') + '고유 스킬 · ' + ico('sparkle') + '필살기, 적을 눌러 <b>타겟</b> 지정!</p>' +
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
    qa('[data-storych]').forEach(function (b) {
      b.addEventListener('click', function () {
        var n = Number(b.getAttribute('data-storych')) || 1;
        storyCh = Math.max(0, Math.min(CHAPTERS.length - 1, n - 1));
        if (window.Sound) window.Sound.ui('tap');
        render();
      });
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
        if (!window.confirm(d.name + ' · ' + plainHtmlText(t.label) + '\n· 입장하면 오늘 도전 횟수가 1회 차감됩니다 (남은 ' + dungeonLeft() + '회 → ' + (dungeonLeft() - 1) + '회)\n· 승리해야 보상을 받아요. 도전할까요?')) return;
        playDungeon(d, t);
      });
    });
    qa('[data-raid]').forEach(function (b) {
      b.addEventListener('click', function () {
        var r = RAIDS.filter(function (x) { return x.id === b.getAttribute('data-raid'); })[0];
        if (r) playRaid(r);
      });
    });

  }

  /* ── 마운트 ──────────────────────────────────────────────────────────── */
  function mount(panel, bridge, opts) {
    BR = bridge;
    root = panel;
    mounted = true;
    storyCh = null;                 // 열 때마다 '아직 안 깬 다음 장'이 자동 선택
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
