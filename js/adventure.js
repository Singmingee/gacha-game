/* =============================================================================
 *  js/adventure.js  ·  ⚔️ 모험 — 📖 스토리 · 🗼 던전 · 🐉 보스 레이드
 * -----------------------------------------------------------------------------
 *  · 🛡️ 내 4인 파티(state.party)로 싸우는 턴제 배틀 — 전투는 js/btteam.js 의
 *    맞춤 적 모드(GachaTeamBattle.startCustom)를 그대로 사용합니다.
 *  · 📖 스토리: 챕터 3개 × 8장 × 3스테이지 = 72스테이지 · 최초 클리어 1회성 보상(은하옥 + 물약)
 *  · 🗼 던전: 물약 · 성옥 · 유물 상자 3종 × 쉬움/보통/어려움 · 하루 총 3회(KST 00:00 리셋)
 *  · 🐉 보스 레이드: 3종 보스 · 클리어할수록 다음 단계(Lv.2, Lv.3 …) 강화 · 클리어 후 7일 쿨타임
 *
 *  저장: state.adventure { storyCleared, dungeonDaily, bossRaids: { bossId: { level, clearedAt } } }
 *  의존: window.GachaBattleBridge (js/app.js 가 주입) · window.GachaTeamBattle (js/btteam.js)
 * ========================================================================== */
(function () {
  'use strict';
  function gl(g) { return (window.gradeLabel ? window.gradeLabel(g) : g); }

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
      return '<span class="adv-foe-chip' + (f.boss ? ' boss' : '') + '">' + (f.boss ? ico('crown') + ' ' : '') + esc(gl(g)) + '</span>';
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
  /** 🪙 v188 — 보상에 함께 지급되는 성운 크레딧 (명시값 우선 · 없으면 은하옥/별빛 잔광에서 자동 산정) */
  function creditOf(r) {
    if (!r) return 0;
    if (r.credits != null) return Math.max(0, Math.round(Number(r.credits) || 0));
    return Math.round((Number(r.gems) || 0) * 0.8 + (Number(r.embers) || 0) * 0.6 + 20);
  }
  function rewardTextShort(r) {
    if (!r) return '';
    var out = [];
    if (r.gems) out.push(ico('jade') + '+' + fmt(r.gems));
    if (r.embers) out.push(ico('sparkle') + '+' + fmt(r.embers));
    var cr = creditOf(r);
    if (cr > 0) out.push(ico('credit') + '+' + fmt(cr));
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
    var crGain = creditOf(r);
    if (crGain > 0) {
      st.credits = Math.max(0, (Number(st.credits) || 0) + crGain);
      lines.push(ico('credit') + ' 성운 크레딧 <b>+' + fmt(crGain) + '</b>');
    }
    Object.keys(r.items || {}).forEach(function (k) {
      BR.addItem(k, r.items[k]);
      lines.push(itemIco(k) + ' ' + esc(itemName(k)) + ' <b>×' + fmt(r.items[k]) + '</b>');
    });
    if (r.cardBox) {
      var got = BR.grantCardBox(r.cardBox, label || '유물 상자');
      if (got && got.length) lines.push(ico('dice') + ' ' + esc(got[0].card.name) + ' <b>(' + esc(gl(got[0].card.grade)) + ')</b>' + (got[0].isNew ? ' · NEW' : '') + (got.length > 1 ? ' 외 ' + (got.length - 1) + '장' : ''));
    }
    BR.saveState({ immediate: true });
    return lines;
  }

  /* ── 📖 스토리 콘텐츠 ───────────────────────────────────────────────────
   *  챕터(대단위) → 장(acts) → 스테이지 3단 구조입니다.
   *
   *  · CHAPTERS 의 한 항목 = 화면 위의 챕터 카드 하나입니다.
   *      { no: 1, name: '성운의 서막', span: '1~8장', sub: '…',
   *        acts: [ { no: 1, name: '제1장 · …', sub: '…', stages: [ … ] }, … ] }
   *  · 챕터 1 은 기존 1~8장(24스테이지)을 그대로 품습니다. 스테이지 id('1-1' … '8-3')를
   *    바꾸지 않아서 기존 유저의 진행도(state.adventure.storyCleared)가 100% 유지됩니다.
   *  · 새 챕터를 열려면 CHAPTERS 에 위 모양의 항목을 하나 더 추가하기만 하면 됩니다.
   *    acts 가 있으면 챕터 1 과 똑같이 장 탭·스테이지 목록·전투·보상이 바로 동작합니다.
   *  · 아직 준비 중인 챕터는 { no, name, soon: true, teaser: { … } } 로 두면
   *    잠금 카드 + 업데이트 예고 화면으로 보입니다. (acts 를 채우는 순간 자동으로 열립니다)
   */
  var CHAPTERS = [
    {
      no: 1, name: '성운의 서막', span: '1~8장', power: 0.82,
      sub: '표류하는 항구에서 성운의 마지막 페이지까지 — 8장 · 24스테이지',
      acts: [
        {
          no: 1, name: '제1장 · 성운의 항구', sub: '표류하는 배가 처음 닿은 별빛 항구 — 작은 습격부터 시작됩니다.',
          stages: [
            { id: '1-1', name: '표류하는 항구', foes: [{ g: 'E', i: 0, hp: 0.8, atk: 0.8 }, { g: 'E', i: 1, hp: 0.8, atk: 0.8 }], reward: { gems: 80, items: { lvup_s: 2 } }, tip: '기본 공격만으로도 충분해요',
              intro: [{ who: ico('compass') + ' 내레이션', text: '성운의 끝, 표류 항구. 불시착한 파티는 아직 몸이 굳어 있다.' }, { who: ico('mascot') + ' 뭉치', text: '어서 와요! 여기선 카드가 곧 무기예요. 저기 그림자 같은 거, 먼저 치워 주실래요?' }], after: '항구 사람들이 박수를 쳤다. 그런데 바다는 아직 조용하지 않다.' },
            { id: '1-2', name: '별빛 등대', foes: [{ g: 'D', i: 0, hp: 0.85, atk: 0.85 }, { g: 'D', i: 1, hp: 0.85, atk: 0.85 }, { g: 'E', i: 0, hp: 0.8, atk: 0.8 }], reward: { gems: 80, items: { lvup_s: 2 } }, tip: '적이 3명 — 광역 스킬을 써 보세요',
              intro: [{ who: ico('compass') + ' 내레이션', text: '별빛 등대가 세 번 깜빡였다. 전설에 따르면, 별이 떨어진다는 신호다.' }, { who: ico('flame') + ' 등대지기', text: '세 번 깜빡이면 꼭 뭔가 내려와요. 오늘은 세 명이나 내려왔습니다.' }], after: '등대지기가 초를 하나 건네며 말했다. "다음엔 두 개로 해 주세요."' },
            { id: '1-3', name: '항구를 삼킨 그림자', boss: true, foes: [{ g: 'A', i: 0, hp: 1.15, atk: 1.05, boss: true }, { g: 'C', i: 0, hp: 0.9, atk: 0.9 }, { g: 'C', i: 1, hp: 0.9, atk: 0.9 }], reward: { gems: 115, items: { lvup_m: 1 }, embers: 40 }, tip: '챕터 보스 — 막기와 힐만 챙겨도 충분해요',
              intro: [{ who: ico('moon') + ' 그림자', text: '나는 이 항구를 삼킨 자... 네 파티의 그림자까지도 삼킬 수 있지.' }, { who: ico('mascot') + ' 뭉치', text: '저거 혼자 말이 많아요. 지금이 기회예요!' }], after: '그림자가 걷히자 항구에 별빛이 돌아왔다. 잊힌 성흔의 문이 열린다.' },
          ]
        },
        {
          no: 2, name: '제2장 · 잊힌 성흔', sub: '성흔의 문이 열리고, 별을 지키던 수호자가 길을 막습니다.',
          stages: [
            { id: '2-1', name: '잊힌 성흔의 문', foes: [{ g: 'C', i: 0, hp: 1.0, atk: 1.0 }, { g: 'C', i: 1, hp: 1.0, atk: 1.0 }, { g: 'B', i: 0, hp: 1.0, atk: 1.0 }], reward: { gems: 85, items: { lvup_m: 1 } }, tip: '여기서부터 적도 고유 스킬을 씁니다',
              intro: [{ who: ico('portal') + ' 문지기', text: '성흔의 문이다. 통과하려면... 음, 사실 그냥 지나가도 돼.' }, { who: ico('sword') + ' 리더', text: '그럼 왜 막고 있어?' }], after: '문지기는 낮잠을 청했다. 파티는 조용히 문을 통과했다.' },
            { id: '2-2', name: '별의 미궁', foes: [{ g: 'A', i: 1, hp: 1.05, atk: 1.0 }, { g: 'A', i: 2, hp: 1.05, atk: 1.0 }, { g: 'B', i: 1, hp: 1.0, atk: 1.0 }], reward: { gems: 85, items: { lvup_m: 1 } }, tip: '보통 난이도 — 막기로 스킬을 흘려보내요',
              intro: [{ who: ico('swirl') + ' 내레이션', text: '미궁에서 만난 모험가 셋이 전부 같은 자리를 돌고 있다.' }, { who: ico('compass') + ' 모험가 A', text: '여기서 30분째예요. 근데 방금 세 번째로 인사했어요.' }], after: '미궁의 주인을 쓰러뜨리자 길이 곧게 펴졌다. 모험가 셋은 눈물을 흘렸다.' },
            { id: '2-3', name: '성흔의 수호자', boss: true, foes: [{ g: 'S', i: 0, hp: 1.3, atk: 1.1, boss: true }, { g: 'S', i: 0, hp: 1.0, atk: 1.0 }, { g: 'A', i: 0, hp: 1.0, atk: 1.0 }], reward: { gems: 115, items: { lvup_l: 1 }, embers: 60 }, tip: '챕터 보스 — 상급 물약으로 카드를 조금 키우고 오세요',
              intro: [{ who: ico('shield') + ' 수호자', text: '이 문을 지키는 게 내 숙명... 근데 너희, 왜 이렇게 강해?' }, { who: ico('heal') + ' 힐러', text: '숙명은 잠시 내려놓으시죠. 치료해 드릴게요.' }], after: '수호자가 문을 열어 주었다. "저쪽이 심연이에요. 조심하세요."' },
          ]
        },
        {
          no: 3, name: '제3장 · 심연의 왕좌', sub: '별을 먹는 존재가 왕좌에 앉아 있습니다. 성운의 끝은 여기입니다.',
          stages: [
            { id: '3-1', name: '심연으로 가는 길', foes: [{ g: 'S', i: 0, hp: 1.1, atk: 1.05 }, { g: 'A', i: 3, hp: 1.05, atk: 1.0 }, { g: 'A', i: 4, hp: 1.05, atk: 1.0 }], reward: { gems: 90, items: { lvup_m: 2 } }, tip: '타겟을 바꿔 하나씩 정리해요',
              intro: [{ who: ico('portal') + ' 내레이션', text: '심연으로 가는 길은 어둡다. 파티의 발소리만 크게 들린다.' }, { who: ico('sword') + ' 리더', text: '카드 챙겼지? 물약도 챙겼지?' }], after: '어둠 속에서 작은 불빛이 나타났다. 무너진 관측소다.' },
            { id: '3-2', name: '무너진 관측소', foes: [{ g: 'S', i: 3, hp: 1.15, atk: 1.05 }, { g: 'S', i: 4, hp: 1.15, atk: 1.05 }, { g: 'A', i: 1, hp: 1.0, atk: 1.0 }], reward: { gems: 90, items: { lvup_m: 2 } }, tip: '기(SP)를 아껴 필살기를 한 번 더',
              intro: [{ who: ico('signal') + ' 내레이션', text: '무너진 관측소에 마지막 기록이 남아 있다. "별을 먹는 자가 온다."' }, { who: ico('mascot') + ' 뭉치', text: '이거... 우리 얘기 같은데요?' }], after: '기록은 거기서 끊겨 있었다. 관측소의 시계는 아직 돌아가고 있다.' },
            { id: '3-3', name: '심연의 왕좌', boss: true, foes: [{ g: 'S', i: 0, hp: 1.4, atk: 1.12, boss: true }, { g: 'S', i: 6, hp: 1.1, atk: 1.0 }, { g: 'S', i: 7, hp: 1.1, atk: 1.0 }], reward: { gems: 120, items: { lvup_l: 1 }, embers: 80 }, tip: '챕터 보스 — 파티 포지션 시너지를 챙기면 한결 편해요',
              intro: [{ who: ico('crown') + ' 심연의 왕좌', text: '여기까지 왔군. 성운의 끝에서, 너희 파티의 한계를 보여라.' }, { who: ico('sword') + ' 리더', text: '한계는 우리가 정한다. 4인 파티, 전원 공격!' }], after: '성운의 끝에서 파티가 웃었다. 별빛이 다시 흐른다. — 하지만 이야기는 여기서 끝나지 않는다.' },
          ]
        },
        {
          no: 4, name: '제4장 · 얼어붙은 정류장', sub: '성운 열차가 멈춘 정류장. 시간이 얼어붙은 그곳에 무언가 남아 있습니다.',
          stages: [
            { id: '4-1', name: '얼어붙은 승강장', foes: [{ g: 'SS', i: 8, hp: 1.2, atk: 1.05 }, { g: 'S', i: 0, hp: 1.05, atk: 1.0 }, { g: 'S', i: 0, hp: 1.05, atk: 1.0 }], reward: { gems: 95, items: { lvup_m: 2 } }, tip: '얼음 조각이 스킬을 튕겨냅니다 — 막기로 버텨요',
              intro: [{ who: ico('snow') + ' 내레이션', text: '성운 열차가 멈췄다. 승강장 안내판에는 "다음 열차: 영원히"라고 적혀 있다.' }, { who: ico('mascot') + ' 뭉치', text: '저기... 얼음 속에 사람이 들어 있는 것 같은데요?' }], after: '열차는 다시 움직이지 않았다. 대신 얼음 속에서 무언가 깨어났다.' },
            { id: '4-2', name: '성에 갇힌 승객들', foes: [{ g: 'SS', i: 9, hp: 1.25, atk: 0.95 }, { g: 'SS', i: 10, hp: 1.25, atk: 0.95 }, { g: 'A', i: 2, hp: 1.0, atk: 0.95 }], reward: { gems: 95, items: { lvup_m: 2 } }, tip: '공격은 약한 대신 단단해요 — 스킬로 녹이세요',
              intro: [{ who: ico('snow') + ' 승객', text: '우리는 여기서 300년째 기다리는 중이에요. 카드 한 판 어때요?' }, { who: ico('target') + ' 섭딜', text: '...기다리면서 카드 배틀을 하셨다고요?' }], after: '얼음이 녹자 승객들이 하나둘 기지개를 켰다. 감사 인사 대신 카드 한 장을 건넸다.' },
            { id: '4-3', name: '얼어붙은 성흔', boss: true, foes: [{ g: 'SS', i: 1, hp: 1.5, atk: 1.1, boss: true }, { g: 'SS', i: 11, hp: 1.1, atk: 1.0 }, { g: 'SS', i: 12, hp: 1.1, atk: 1.0 }], reward: { gems: 125, items: { lvup_l: 1 }, embers: 90 }, tip: '챕터 보스 — 힐과 막기를 번갈아 쓰면 안정적이에요',
              intro: [{ who: ico('snow') + ' 얼어붙은 성흔', text: '나는 이 정류장의 시간을 멈춘 자. 너희도 여기 남겠나?' }, { who: ico('heal') + ' 힐러', text: '저흰 다음 역이 있어서요.' }], after: '시간이 다시 흐르고, 열차가 긴 기적을 울렸다. 다음 역은 달빛 경매소다.' },
          ]
        },
        {
          no: 5, name: '제5장 · 달빛 경매소', sub: '달빛 아래 열린 경매소 — 여기서는 무엇이든 값이 매겨집니다.',
          stages: [
            { id: '5-1', name: '달빛 경매소 입장', foes: [{ g: 'SS', i: 13, hp: 1.25, atk: 1.05 }, { g: 'SS', i: 14, hp: 1.25, atk: 1.05 }, { g: 'A', i: 0, hp: 1.0, atk: 1.0 }], reward: { gems: 95, items: { lvup_m: 2 } }, tip: '입찰 대신 전투! 적이 3명이에요',
              intro: [{ who: ico('moon') + ' 경매사', text: '오늘의 경매품은... 어라, 손님들이 너무 강해 보이시네요.' }, { who: ico('sword') + ' 리더', text: '우린 사러 온 게 아니라 이기러 왔습니다.' }], after: '경매사가 웃으며 말했다. "이기는 분께 별빛 한 조각을 드리죠."' },
            { id: '5-2', name: '값을 매길 수 없는 것', foes: [{ g: 'SS', i: 15, hp: 1.35, atk: 1.05 }, { g: 'SS', i: 16, hp: 1.3, atk: 1.0 }, { g: 'S', i: 0, hp: 1.0, atk: 1.0 }], reward: { gems: 100, items: { lvup_m: 2 } }, tip: '단단한 적 — 방어를 뚫는 스킬이 잘 들어요',
              intro: [{ who: ico('flame') + ' 내레이션', text: '경매대 위에는 이름 없는 상자가 하나. 값을 매기려는 순간 모두가 멈췄다.' }, { who: ico('mascot') + ' 뭉치', text: '저거... 열면 안 되는 거 아니에요?' }], after: '상자는 열리지 않았다. 대신 경매소 전체가 잠시 조용해졌다.' },
            { id: '5-3', name: '경매사의 수호자', boss: true, foes: [{ g: 'SS', i: 1, hp: 1.55, atk: 1.12, boss: true }, { g: 'SS', i: 17, hp: 1.15, atk: 1.0 }, { g: 'SS', i: 18, hp: 1.15, atk: 1.0 }], reward: { gems: 130, items: { lvup_l: 1 }, embers: 100 }, tip: '챕터 보스 — 조금 길게 싸워요, 힐 타이밍을 챙기세요',
              intro: [{ who: ico('shield') + ' 수호자', text: '경매는 끝났다. 이제 상자만 남았다.' }, { who: ico('target') + ' 섭딜', text: '상자는 안 봐도 돼요. 당신만 보면 되니까.' }], after: '상자는 결국 아무도 열지 못했다. 파티는 웃으며 경매소를 나왔다.' },
          ]
        },
        {
          no: 6, name: '제6장 · 무중력 유원지', sub: '중력이 사라진 유원지 — 여기서는 카드도, 파티도 둥둥 떠다닙니다.',
          stages: [
            { id: '6-1', name: '회전목마 정지', foes: [{ g: 'SS', i: 19, hp: 1.3, atk: 1.05 }, { g: 'SS', i: 20, hp: 1.25, atk: 1.0 }, { g: 'S', i: 0, hp: 1.05, atk: 1.0 }], reward: { gems: 100, items: { lvup_l: 1 } }, tip: '중력이 없어도 막기는 통합니다',
              intro: [{ who: ico('carnival') + ' 내레이션', text: '회전목마가 천천히 돌고 있다. 그런데 아무도 타고 있지 않다.' }, { who: ico('compass') + ' 뭉치', text: '저거... 스스로 도는 건가요?' }], after: '회전목마가 멈췄다. 관객석에서 박수 소리가 들렸다.' },
            { id: '6-2', name: '유령 관람차', foes: [{ g: 'SS', i: 21, hp: 1.35, atk: 1.05 }, { g: 'SS', i: 22, hp: 1.3, atk: 1.0 }, { g: 'SS', i: 23, hp: 1.3, atk: 1.0 }], reward: { gems: 105, items: { lvup_l: 1 } }, tip: '3명 모두 단단해요 — 타겟을 정해 하나씩',
              intro: [{ who: ico('carnival') + ' 관람차', text: '가장 높은 곳에서 성운이 한눈에 보입니다. 올라가 보실래요?' }, { who: ico('heal') + ' 힐러', text: '높은 곳은... 사양할게요.' }], after: '관람차가 한 바퀴 돌았다. 그 안에 아무도 없었지만, 웃음소리는 남았다.' },
            { id: '6-3', name: '유원지의 주인', boss: true, foes: [{ g: 'SS', i: 0, hp: 1.6, atk: 1.15, boss: true }, { g: 'SS', i: 24, hp: 1.2, atk: 1.0 }, { g: 'SS', i: 25, hp: 1.2, atk: 1.0 }], reward: { gems: 130, items: { lvup_l: 2 }, embers: 110 }, tip: '챕터 보스 — 막기와 힐을 챙기면 충분히 깰 수 있어요',
              intro: [{ who: ico('carnival') + ' 유원지의 주인', text: '입장은 무료, 퇴장은 유료입니다.' }, { who: ico('sword') + ' 리더', text: '퇴장은 우리가 알아서 합니다.' }], after: '불이 꺼진 유원지에 별빛만 남았다. 다음 행선지는 별의 무덤이다.' },
          ]
        },
        {
          no: 7, name: '제7장 · 별의 무덤', sub: '꺼진 별들이 모이는 곳 — 아직 이름이 남아 있는 별도 있습니다.',
          stages: [
            { id: '7-1', name: '꺼진 별의 거리', foes: [{ g: 'SS', i: 26, hp: 1.35, atk: 1.05 }, { g: 'SS', i: 27, hp: 1.3, atk: 1.05 }, { g: 'SS', i: 28, hp: 1.3, atk: 1.05 }], reward: { gems: 105, items: { lvup_l: 1 } }, tip: '어두워도 스킬은 잘 보여요 — 광역으로 정리',
              intro: [{ who: ico('flame') + ' 내레이션', text: '꺼진 별들이 길을 이루고 있다. 별마다 작은 이름표가 붙어 있다.' }, { who: ico('mascot') + ' 뭉치', text: '이름을 부르면... 대답할까요?' }], after: '아무도 대답하지 않았다. 대신 길 끝에서 빛 하나가 깜빡였다.' },
            { id: '7-2', name: '이름을 잃은 별', foes: [{ g: 'SS', i: 29, hp: 1.4, atk: 1.05 }, { g: 'SS', i: 30, hp: 1.35, atk: 1.05 }, { g: 'SS', i: 31, hp: 1.35, atk: 1.05 }], reward: { gems: 105, items: { lvup_l: 1 } }, tip: '아주 단단해요 — 방어를 뚫는 스킬이 유효!',
              intro: [{ who: ico('brightstar') + ' 이름을 잃은 별', text: '이름을 잃으면 빛도 잃어. 너희는... 아직 빛나더라.' }, { who: ico('target') + ' 섭딜', text: '그럼 같이 빛나요.' }], after: '별이 이름을 되찾았다. 그리고 길을 열어 주었다.' },
            { id: '7-3', name: '무덤의 수호자', boss: true, foes: [{ g: 'SS', i: 1, hp: 1.7, atk: 1.15, boss: true }, { g: 'SS', i: 32, hp: 1.2, atk: 1.0 }, { g: 'SS', i: 33, hp: 1.2, atk: 1.0 }], reward: { gems: 135, items: { lvup_l: 2 }, embers: 120 }, tip: '챕터 보스 — 막기로 기를 모아 필살기를 확실히 넣어요',
              intro: [{ who: ico('skull') + ' 수호자', text: '이 별들은 쉬어야 한다. 더는 싸우지 마라.' }, { who: ico('sword') + ' 리더', text: '우린 이 별들을 데리러 왔어. 싸우려고가 아니라.' }], after: '수호자는 잠시 생각하더니 길을 비켜 주었다. "마지막 페이지가 저기 있다."' },
          ]
        },
        {
          no: 8, name: '제8장 · 성운의 마지막 페이지', sub: '이야기의 마지막 장 — 여기서 성운의 모든 빛이 하나로 모입니다.',
          stages: [
            { id: '8-1', name: '마지막으로 가는 길', foes: [{ g: 'SS', i: 0, hp: 1.4, atk: 1.1 }, { g: 'SS', i: 34, hp: 1.3, atk: 1.05 }, { g: 'SS', i: 35, hp: 1.3, atk: 1.05 }], reward: { gems: 110, items: { lvup_l: 2 } }, tip: '여기까지 왔어요 — 파티를 최대로 챙기고',
              intro: [{ who: ico('book') + ' 내레이션', text: '책장이 스스로 넘어간다. 마지막 페이지에는 아직 아무것도 쓰이지 않았다.' }, { who: ico('sword') + ' 리더', text: '그럼 우리가 쓰면 되지.' }], after: '페이지에 첫 문장이 나타났다. "네 명의 모험자가 있었다."' },
            { id: '8-2', name: '빈 페이지의 주인', foes: [{ g: 'SS', i: 1, hp: 1.45, atk: 1.1 }, { g: 'SS', i: 0, hp: 1.3, atk: 1.05 }, { g: 'SS', i: 36, hp: 1.25, atk: 1.05 }], reward: { gems: 110, items: { lvup_l: 2 } }, tip: 'CELESTIA 2명 — 스킬과 필살기를 아껴 쓰세요',
              intro: [{ who: ico('page') + ' 빈 페이지의 주인', text: '너희 이야기를 지우면, 나는 완성된다.' }, { who: ico('heal') + ' 힐러', text: '우리 이야기는 아직 안 끝났어요.' }], after: '페이지 위에 두 번째 문장이 쓰였다. "그들은 지지 않았다."' },
            { id: '8-3', name: '성운의 마지막 페이지', boss: true, foes: [{ g: 'SS', i: 0, hp: 1.85, atk: 1.15, boss: true }, { g: 'SS', i: 1, hp: 1.25, atk: 1.05 }, { g: 'SS', i: 37, hp: 1.2, atk: 1.05 }], reward: { gems: 140, items: { lvup_l: 2 }, embers: 160 }, tip: '최종 보스 — 막기·힐·필살기를 한 번씩만 잘 써도 이겨요!',
              intro: [{ who: ico('crown') + ' 마지막 페이지', text: '나는 성운의 끝이다. 너희가 여기 오면서 이야기는 이미 끝났다.' }, { who: ico('sword') + ' 리더', text: '아니. 여기서부터가 우리 이야기야. 4인 파티, 전원 공격!' }], after: '마지막 페이지가 환하게 빛났다. 성운에 다시 별이 떴다 — 그리고 이야기는 계속된다. ' + ico('galaxy') + ' TO BE CONTINUED · 추후 업데이트로 더 많은 이야기와 새로운 장이 계속 추가됩니다!' },
          ]
        },
        ]
    },

    {
      no: 2, name: '은하의 잔향', span: '9~16장', power: 0.88,
      sub: '지워진 이야기가 잔향이 되어 되돌아옵니다 — 서가에서 기록자의 책상까지, 8장 · 24스테이지.',
      acts: [
        {
          no: 9, name: '제9장 · 잔향의 서가', sub: '지워진 책들이 모인 서가 — 넘긴 페이지가 거꾸로 되감깁니다.',
          stages: [
            { id: '9-1', name: '되감기는 서가', foes: [{ g: 'S', i: 3, hp: 1.05, atk: 1.02 }, { g: 'SS', i: 5, hp: 1.1, atk: 1.0 }, { g: 'S', i: 7, hp: 1.05, atk: 1.02 }], reward: { gems: 115, items: { lvup_l: 1 } }, tip: '책장이 스스로 넘어가요 — 3명이 한꺼번에',
              intro: [{ who: ico('scroll') + ' 내레이션', text: '책이 스스로 넘어간다. 읽던 문장이 한 줄씩 지워지고 있다.' }, { who: ico('mascot') + ' 뭉치', text: '우리 이야기도 저 안에 들어 있는 거 아니에요?' }], after: '서가 끝에서 책갈피 하나가 떨어진다. 제10장 · 지워진 항구라고 적혀 있다.' },
            { id: '9-2', name: '삭제된 색인', foes: [{ g: 'SS', i: 6, hp: 1.15, atk: 1.05 }, { g: 'S', i: 9, hp: 1.05, atk: 1.0 }, { g: 'SS', i: 10, hp: 1.12, atk: 1.03 }], reward: { gems: 115, items: { lvup_l: 1 } }, tip: '색인을 지키는 잔향 — 스킬을 아껴 쓰세요',
              intro: [{ who: ico('book') + ' 색인', text: '찾는 이름이 있나요? 그 이름은 지워졌습니다.' }, { who: ico('target') + ' 섭딜', text: '지워진 이름이 우리 이름이면 어떡해요.' }], after: '색인이 텅 비어 있었다. 대신 첫 줄에 표류하는 항구가 흐릿하게 남아 있었다.' },
            { id: '9-3', name: '서가의 사서', boss: true, foes: [{ g: 'SS', i: 2, hp: 1.4, atk: 1.1, boss: true }, { g: 'SS', i: 11, hp: 1.15, atk: 1.02 }, { g: 'SS', i: 12, hp: 1.15, atk: 1.02 }], reward: { gems: 145, embers: 120, items: { lvup_l: 2 } }, tip: '챕터 2 첫 보스 — 막기와 힐을 번갈아',
              intro: [{ who: ico('page') + ' 사서', text: '여기 있는 책은 전부 끝난 이야기예요. 당신들 이야기도 곧 끝나겠죠.' }, { who: ico('sword') + ' 리더', text: '끝났다고 쓴 사람이 누군데요.' }], after: '사서가 책갈피를 건네며 말한다. 다음 서가는 기억이 어긋나 있어요, 조심하세요.' },
          ]
        },
        {
          no: 10, name: '제10장 · 지워진 항구', sub: '처음 닿았던 항구 — 그런데 아무도 우리를 기억하지 못합니다.',
          stages: [
            { id: '10-1', name: '이름 잃은 부두', foes: [{ g: 'SS', i: 13, hp: 1.18, atk: 1.05 }, { g: 'S', i: 5, hp: 1.08, atk: 1.02 }, { g: 'S', i: 6, hp: 1.08, atk: 1.02 }], reward: { gems: 120, items: { lvup_l: 1 } }, tip: '잔향은 우리를 모릅니다 — 맞서야 해요',
              intro: [{ who: ico('compass') + ' 내레이션', text: '항구 사람들이 인사를 한다. 그런데 아무도 파티의 이름을 부르지 않는다.' }, { who: ico('heal') + ' 힐러', text: '저 사람들, 우리를 처음 보는 눈이에요.' }], after: '부두 끝에서 낡은 간판이 삐걱였다. 글자가 흐려져 지워진 항구로 보인다.' },
            { id: '10-2', name: '빈 등대', foes: [{ g: 'SS', i: 14, hp: 1.22, atk: 1.06 }, { g: 'SS', i: 15, hp: 1.2, atk: 1.05 }, { g: 'S', i: 9, hp: 1.08, atk: 1.0 }], reward: { gems: 120, items: { lvup_l: 1 } }, tip: '등대지기가 없어요 — 등대가 혼자 세 번 깜빡입니다',
              intro: [{ who: ico('flame') + ' 내레이션', text: '등대지기는 없다. 그런데 등대가 혼자 세 번 깜빡인다.' }, { who: ico('mascot') + ' 뭉치', text: '세 번이면 뭔가 내려온다는 거였죠? 저기 봐요!' }], after: '등대 불빛이 꺼졌다. 그 자리에 오래된 뱃사람의 그림자가 남아 있다.' },
            { id: '10-3', name: '지워진 항구의 그림자', boss: true, foes: [{ g: 'SS', i: 4, hp: 1.45, atk: 1.12, boss: true }, { g: 'SS', i: 16, hp: 1.2, atk: 1.05 }, { g: 'SS', i: 17, hp: 1.2, atk: 1.05 }], reward: { gems: 145, embers: 130, items: { lvup_l: 2 } }, tip: '1장 보스의 잔향 — 막기로 버티고 필살기',
              intro: [{ who: ico('moon') + ' 그림자', text: '너희가 나를 이겼다고? 그런 적 없다. 그런 기록은 없다.' }, { who: ico('sword') + ' 리더', text: '기록이 없으면 다시 만들면 되지.' }], after: '그림자가 걷히자 간판에 다시 표류하는 항구라고 쓰였다. 사람들이 파티의 이름을 불렀다.' },
          ]
        },
        {
          no: 11, name: '제11장 · 성흔의 뒷면', sub: '문이 안쪽으로 열리고, 별을 지키던 자리가 비어 있습니다.',
          stages: [
            { id: '11-1', name: '뒤집힌 문', foes: [{ g: 'SS', i: 18, hp: 1.24, atk: 1.06 }, { g: 'SS', i: 19, hp: 1.22, atk: 1.05 }, { g: 'S', i: 11, hp: 1.1, atk: 1.02 }], reward: { gems: 120, items: { lvup_l: 1 } }, tip: '문이 반대로 열립니다 — 뒤에서 오는 적을 조심',
              intro: [{ who: ico('portal') + ' 내레이션', text: '성흔의 문이 안쪽으로 열려 있다. 나가려는 사람처럼.' }, { who: ico('compass') + ' 모험가', text: '우리, 여기서 나온 적 있죠? 그런데 왜 다시 들어가요?' }], after: '문 안쪽에 문구가 뒤집혀 새겨져 있다. 거꾸로 읽으면 다시 오지 마세요.' },
            { id: '11-2', name: '거꾸로 도는 미궁', foes: [{ g: 'SS', i: 5, hp: 1.3, atk: 1.08 }, { g: 'SS', i: 20, hp: 1.22, atk: 1.05 }, { g: 'SS', i: 21, hp: 1.2, atk: 1.05 }], reward: { gems: 125, items: { lvup_l: 1 } }, tip: '미궁이 거꾸로 돕니다 — 타겟을 하나씩',
              intro: [{ who: ico('swirl') + ' 내레이션', text: '미궁이 거꾸로 돈다. 걸어 들어간 방향으로 되돌아 나온다.' }, { who: ico('target') + ' 섭딜', text: '30분째 같은 자리예요. 이번엔 인사도 안 하네요.' }], after: '미궁의 주인을 쓰러뜨리자 길이 곧게 펴졌다. 이번엔 돌아가는 길이 아니다.' },
            { id: '11-3', name: '뒷면의 수호자', boss: true, foes: [{ g: 'SS', i: 6, hp: 1.5, atk: 1.12, boss: true }, { g: 'SS', i: 22, hp: 1.25, atk: 1.06 }, { g: 'SS', i: 23, hp: 1.22, atk: 1.05 }], reward: { gems: 150, embers: 140, items: { lvup_l: 2 } }, tip: '수호자의 뒷면 — 단단해요, 방어 관통 스킬이 유효',
              intro: [{ who: ico('shield') + ' 수호자', text: '이 문은 열려선 안 된다. 내가 연 게 아니다.' }, { who: ico('heal') + ' 힐러', text: '그럼 닫아 드릴게요. 잠깐만요.' }], after: '문이 닫히는 순간, 안쪽에서 심연의 냄새가 났다. 파티는 서로의 얼굴을 봤다.' },
          ]
        },
        {
          no: 12, name: '제12장 · 얼어붙지 않은 정류장', sub: '시간이 멈추지 않는 정류장 — 열차는 계속 지나가기만 합니다.',
          stages: [
            { id: '12-1', name: '멈추지 않은 열차', foes: [{ g: 'SS', i: 7, hp: 1.32, atk: 1.08 }, { g: 'SS', i: 24, hp: 1.22, atk: 1.05 }, { g: 'S', i: 13, hp: 1.1, atk: 1.02 }], reward: { gems: 125, items: { lvup_l: 1 } }, tip: '열차가 계속 지나갑니다 — 3명이 동시에',
              intro: [{ who: ico('snow') + ' 내레이션', text: '열차가 멈추지 않는다. 정류장은 있는데, 서지 않는다.' }, { who: ico('mascot') + ' 뭉치', text: '여긴 얼음이 없어요! 얼음이 없는데 왜 더 추운 거죠?' }], after: '열차가 처음으로 천천히 지나갔다. 창문에 누군가 손을 흔들었다.' },
            { id: '12-2', name: '빈 승강장의 방송', foes: [{ g: 'SS', i: 8, hp: 1.35, atk: 1.1 }, { g: 'SS', i: 25, hp: 1.24, atk: 1.06 }, { g: 'SS', i: 26, hp: 1.22, atk: 1.05 }], reward: { gems: 130, items: { lvup_l: 1 } }, tip: '방송이 계속 말을 겁니다 — 스킬로 끊어요',
              intro: [{ who: ico('signal') + ' 방송', text: '잊혀진 승객 여러분, 다음 열차는 오지 않습니다. 다음 열차는 오지 않습니다.' }, { who: ico('heal') + ' 힐러', text: '저 방송... 우리한테 하는 말 같은데요.' }], after: '방송이 끊겼다. 승강장 시계가 흔들리며 처음으로 한 칸 움직였다.' },
            { id: '12-3', name: '시간의 잔향', boss: true, foes: [{ g: 'SS', i: 9, hp: 1.55, atk: 1.14, boss: true }, { g: 'SS', i: 10, hp: 1.3, atk: 1.08 }, { g: 'SS', i: 27, hp: 1.25, atk: 1.05 }], reward: { gems: 155, embers: 150, items: { lvup_l: 2 } }, tip: '시간의 잔향 — 막기로 기를 모아 필살기를 확실히',
              intro: [{ who: ico('hourglass') + ' 시간의 잔향', text: '너희가 시간을 되돌렸다면, 나는 멈출 이유가 없다.' }, { who: ico('sword') + ' 리더', text: '멈추라고 한 적 없어. 지나가기만 해.' }], after: '시간이 다시 흐르자 기적 소리가 났다. 다음 역은 달빛 경매소다.' },
          ]
        },
        {
          no: 13, name: '제13장 · 달빛 경매소의 빈자리', sub: '경매대는 비었고, 이름 없는 상자는 이미 팔렸습니다.',
          stages: [
            { id: '13-1', name: '텅 빈 경매대', foes: [{ g: 'SS', i: 11, hp: 1.38, atk: 1.1 }, { g: 'SS', i: 12, hp: 1.32, atk: 1.08 }, { g: 'SS', i: 28, hp: 1.24, atk: 1.05 }], reward: { gems: 130, items: { lvup_l: 1 } }, tip: '경매품이 전부 사라졌어요 — 3명 모두 단단합니다',
              intro: [{ who: ico('moon') + ' 내레이션', text: '경매대가 비어 있다. 좌석에는 아무도 없다. 값만 남아 있다.' }, { who: ico('mascot') + ' 뭉치', text: '이거... 다 팔린 거죠? 우리가 사려던 그 상자까지?' }], after: '경매판에 마지막 낙찰가가 적혀 있다. 값: 파티의 기억.' },
            { id: '13-2', name: '값을 매긴 자', foes: [{ g: 'SS', i: 13, hp: 1.42, atk: 1.12 }, { g: 'SS', i: 14, hp: 1.34, atk: 1.08 }, { g: 'SS', i: 29, hp: 1.26, atk: 1.06 }], reward: { gems: 130, items: { lvup_l: 1 } }, tip: '값을 매긴 자 — 방어를 뚫는 스킬로',
              intro: [{ who: ico('flame') + ' 값을 매긴 자', text: '값은 이미 치렀습니다. 이제 물건만 남았지.' }, { who: ico('target') + ' 섭딜', text: '우리가 언제 값을 치렀는데요.' }], after: '값을 매긴 자가 웃으며 사라졌다. 무대 위에는 영수증 한 장만 남았다.' },
            { id: '13-3', name: '경매사의 잔향', boss: true, foes: [{ g: 'SS', i: 15, hp: 1.58, atk: 1.14, boss: true }, { g: 'SS', i: 16, hp: 1.34, atk: 1.08 }, { g: 'SS', i: 17, hp: 1.32, atk: 1.08 }], reward: { gems: 160, embers: 160, items: { lvup_l: 2 } }, tip: '경매사의 잔향 — 길게 싸워요, 힐 타이밍을 챙기세요',
              intro: [{ who: ico('moon') + ' 경매사', text: '이름 없는 상자는 이미 팔렸어요. 값은 당신들의 기억입니다.' }, { who: ico('sword') + ' 리더', text: '기억은 안 팔아. 돌려받으러 왔어.' }], after: '경매사가 빈손으로 인사하며 사라졌다. 어딘가에서 회전목마 음악이 들려온다.' },
          ]
        },
        {
          no: 14, name: '제14장 · 멈춘 유원지', sub: '놀이기구가 멈춰 선 유원지 — 입장료는 기억, 퇴장료는 아직 없습니다.',
          stages: [
            { id: '14-1', name: '표를 파는 회전목마', foes: [{ g: 'SS', i: 18, hp: 1.4, atk: 1.1 }, { g: 'SS', i: 19, hp: 1.34, atk: 1.08 }, { g: 'SS', i: 30, hp: 1.26, atk: 1.06 }], reward: { gems: 135, items: { lvup_l: 2 } }, tip: '회전목마가 표 대신 기억을 받아요 — 광역으로 정리',
              intro: [{ who: ico('carnival') + ' 내레이션', text: '회전목마가 천천히 돌고 있다. 표를 사는 사람은 아무도 없다.' }, { who: ico('mascot') + ' 뭉치', text: '저기... 표 대신에 뭐가 나오는데요?' }], after: '회전목마가 멈추고, 목마 한 마리가 파티를 향해 고개를 숙였다.' },
            { id: '14-2', name: '관람차의 손님', foes: [{ g: 'SS', i: 20, hp: 1.44, atk: 1.12 }, { g: 'SS', i: 21, hp: 1.36, atk: 1.1 }, { g: 'SS', i: 22, hp: 1.34, atk: 1.08 }], reward: { gems: 135, items: { lvup_l: 2 } }, tip: '관람차 안의 손님 — 아주 단단합니다',
              intro: [{ who: ico('carnival') + ' 관람차', text: '가장 높은 곳에서 성운이 한눈에 보입니다. 올라가 보실래요?' }, { who: ico('heal') + ' 힐러', text: '높은 곳은 사양할게요... 저 안에 누가 타고 있는데요.' }], after: '관람차가 한 바퀴 돌았다. 내려온 손님은 아무 말 없이 사라졌다.' },
            { id: '14-3', name: '유원지의 새 주인', boss: true, foes: [{ g: 'SS', i: 23, hp: 1.62, atk: 1.16, boss: true }, { g: 'SS', i: 24, hp: 1.36, atk: 1.1 }, { g: 'SS', i: 25, hp: 1.34, atk: 1.08 }], reward: { gems: 160, embers: 170, items: { lvup_l: 2 } }, tip: '유원지의 새 주인 — 막기와 힐을 챙기면 충분히 깰 수 있어요',
              intro: [{ who: ico('carnival') + ' 새 주인', text: '입장은 무료, 퇴장은 기억입니다.' }, { who: ico('sword') + ' 리더', text: '퇴장은 우리가 알아서 할게요.' }], after: '유원지에 불이 켜졌다. 주인은 모자 하나를 남기고 사라졌다.' },
          ]
        },
        {
          no: 15, name: '제15장 · 되살아난 별의 무덤', sub: '꺼졌던 별이 다시 떠올라, 잊힌 이름들을 돌려달라고 합니다.',
          stages: [
            { id: '15-1', name: '이름을 돌려달라는 별', foes: [{ g: 'SS', i: 26, hp: 1.46, atk: 1.12 }, { g: 'SS', i: 27, hp: 1.38, atk: 1.1 }, { g: 'SS', i: 28, hp: 1.36, atk: 1.08 }], reward: { gems: 140, items: { lvup_l: 2 } }, tip: '별이 이름을 요구합니다 — 스킬을 아껴 필살기',
              intro: [{ who: ico('brightstar') + ' 별', text: '우리 이름을 기억해? 아니야. 너희가 지웠잖아.' }, { who: ico('target') + ' 섭딜', text: '지운 건 우리가 아니야. 처음부터 없었어.' }], after: '별들이 잠시 조용해졌다. 이름표 하나가 다시 빛났다.' },
            { id: '15-2', name: '무덤의 문장', foes: [{ g: 'SS', i: 29, hp: 1.5, atk: 1.14 }, { g: 'SS', i: 30, hp: 1.4, atk: 1.1 }, { g: 'SS', i: 31, hp: 1.38, atk: 1.1 }], reward: { gems: 140, items: { lvup_l: 2 } }, tip: '비문이 파티의 이름을 지우고 있어요 — 빨리 끝내요',
              intro: [{ who: ico('skull') + ' 비문', text: '여기 잠든 자들의 이름은 지워졌다. 너희도 곧.' }, { who: ico('heal') + ' 힐러', text: '이름은 제가 기억하고 있어요. 걱정 마세요.' }], after: '비문의 이름이 하나씩 되살아났다. 마지막 줄에 파티의 이름이 새겨졌다.' },
            { id: '15-3', name: '잔향의 수호자', boss: true, foes: [{ g: 'SS', i: 32, hp: 1.66, atk: 1.18, boss: true }, { g: 'SS', i: 33, hp: 1.4, atk: 1.1 }, { g: 'SS', i: 34, hp: 1.38, atk: 1.1 }], reward: { gems: 165, embers: 180, items: { lvup_l: 2 } }, tip: '무덤 수호자의 잔향 — 막기로 기를 모아 필살기',
              intro: [{ who: ico('skull') + ' 수호자', text: '이 별들은 쉬어야 한다. 너희가 다시 깨웠구나.' }, { who: ico('sword') + ' 리더', text: '우리가 깨운 게 아니야. 누군가 지웠어.' }], after: '수호자가 길을 비켜 주었다. 길 끝에 아주 낡은 책상 하나가 보인다.' },
          ]
        },
        {
          no: 16, name: '제16장 · 두 번째 마지막 페이지', sub: '누군가 우리 이야기를 다시 쓰고 있습니다. 결말을 서두르면서.',
          stages: [
            { id: '16-1', name: '다시 쓰이는 페이지', foes: [{ g: 'SS', i: 2, hp: 1.4, atk: 1.14 }, { g: 'SS', i: 35, hp: 1.38, atk: 1.1 }, { g: 'SS', i: 36, hp: 1.36, atk: 1.1 }], reward: { gems: 145, items: { lvup_l: 2 } }, tip: 'ASTRA 잔향이 섞여 있어요 — 필살기를 아끼세요',
              intro: [{ who: ico('book') + ' 내레이션', text: '페이지 위에 문장이 저절로 쓰인다. 그들은 여기서 — 다음 단어가 아직 없다.' }, { who: ico('mascot') + ' 뭉치', text: '여기서 뭐요? 여기서 뭐라고 쓰려는 거예요!' }], after: '페이지에 그들은 여기서 까지만 남았다. 파티는 그 뒤를 직접 걸어 나갔다.' },
            { id: '16-2', name: '기록자의 펜', foes: [{ g: 'SS', i: 3, hp: 1.45, atk: 1.16 }, { g: 'SS', i: 37, hp: 1.4, atk: 1.12 }, { g: 'SS', i: 38, hp: 1.38, atk: 1.1 }], reward: { gems: 145, items: { lvup_l: 2, lvup_x: 1 } }, tip: '펜이 스스로 씁니다 — 광역으로 끊어야 해요',
              intro: [{ who: ico('memo') + ' 펜', text: '지워진 이야기를 모으면 완결이 된다. 완결은 아름답다.' }, { who: ico('target') + ' 섭딜', text: '완결이 아름다운 건 읽는 사람한테만 그런 거죠.' }], after: '펜이 멈췄다. 잉크가 마르기 전에 파티는 책상을 넘어섰다.' },
            { id: '16-3', name: '기록자', boss: true, foes: [{ g: 'SS', i: 5, hp: 1.8, atk: 1.2, boss: true }, { g: 'SS', i: 6, hp: 1.45, atk: 1.14 }, { g: 'SS', i: 39, hp: 1.4, atk: 1.1 }], reward: { gems: 170, embers: 200, items: { lvup_l: 2, lvup_x: 1 } }, tip: '챕터 2 최종 보스 — 막기·힐·필살기를 한 번씩 잘 쓰면 이겨요',
              intro: [{ who: ico('crown') + ' 기록자', text: '이야기에는 끝이 필요해. 너희가 끝을 안 써 준다면, 내가 쓰지.' }, { who: ico('sword') + ' 리더', text: '우리 이야기는 우리가 쓴다. 4인 파티, 전원 공격!' }], after: '기록자가 물러나며 말했다. 좋아, 그럼 거꾸로 가 보자. — 성운이 뒤집히기 시작했다.' },
          ]
        },
      ]
    },
    {
      no: 3, name: '심연의 역류', span: '17~24장', power: 0.94,
      sub: '거꾸로 흐르는 성운을 따라 첫 페이지까지 — 과거의 파티와 마주하는 8장 · 24스테이지.',
      acts: [
        {
          no: 17, name: '제17장 · 거꾸로 선 성운', sub: '하늘과 땅이 바뀌었습니다. 걸어온 길이 거꾸로 흐릅니다.',
          stages: [
            { id: '17-1', name: '뒤집힌 하늘', foes: [{ g: 'SS', i: 40, hp: 1.5, atk: 1.14 }, { g: 'SS', i: 41, hp: 1.42, atk: 1.1 }, { g: 'SS', i: 42, hp: 1.4, atk: 1.1 }], reward: { gems: 150, items: { lvup_l: 2 } }, tip: '중력이 뒤집혔어요 — 막기는 여전히 통합니다',
              intro: [{ who: ico('galaxy') + ' 내레이션', text: '하늘이 아래에 있다. 발밑에 별이 있고, 머리 위로 길이 이어진다.' }, { who: ico('mascot') + ' 뭉치', text: '이러면... 넘어지는 건 위로 넘어지는 거예요?' }], after: '한 걸음 내디딜 때마다 기억이 하나씩 뒤로 돌아간다. 항구가 가까워진다.' },
            { id: '17-2', name: '역류의 강', foes: [{ g: 'SS', i: 43, hp: 1.54, atk: 1.16 }, { g: 'SS', i: 44, hp: 1.44, atk: 1.12 }, { g: 'SS', i: 7, hp: 1.42, atk: 1.12 }], reward: { gems: 150, items: { lvup_l: 2 } }, tip: '물이 거꾸로 흐릅니다 — 스킬을 아껴 필살기',
              intro: [{ who: ico('wave') + ' 내레이션', text: '강이 거꾸로 흐른다. 물결이 발목을 뒤로 잡아당긴다.' }, { who: ico('target') + ' 섭딜', text: '가고 싶은 곳은 반대인데, 물은 자꾸 원래대로 돌려놓네요.' }], after: '강을 건너자 물이 잠잠해졌다. 강 건너에 누군가 서 있다.' },
            { id: '17-3', name: '역류의 문지기', boss: true, foes: [{ g: 'SS', i: 8, hp: 1.7, atk: 1.2, boss: true }, { g: 'SS', i: 45, hp: 1.44, atk: 1.12 }, { g: 'SS', i: 46, hp: 1.42, atk: 1.1 }], reward: { gems: 175, embers: 210, items: { lvup_l: 2, lvup_x: 1 } }, tip: '챕터 3 첫 보스 — 방어 관통과 힐을 챙기세요',
              intro: [{ who: ico('portal') + ' 문지기', text: '여기서부터는 되돌아갈 수 없다. 이미 되돌아왔지만.' }, { who: ico('sword') + ' 리더', text: '말이 이상한데, 한 번만 비켜 줄래요?' }], after: '문지기가 비켜섰다. 문 너머에서 파티의 목소리가 들린다 — 어제의 목소리다.' },
          ]
        },
        {
          no: 18, name: '제18장 · 과거의 파티', sub: '되돌아간 시간 속의 파티 — 우리를 모르는 우리들.',
          stages: [
            { id: '18-1', name: '어제의 리더', foes: [{ g: 'SS', i: 9, hp: 1.55, atk: 1.16 }, { g: 'SS', i: 47, hp: 1.44, atk: 1.12 }, { g: 'SS', i: 48, hp: 1.42, atk: 1.1 }], reward: { gems: 150, items: { lvup_l: 2 } }, tip: '어제의 리더 — 같은 검을 씁니다, 막기로 흘려보내요',
              intro: [{ who: ico('sword') + ' 어제의 리더', text: '넌 나야? 아니, 난 아직 너가 아니야. 아직 아무것도 모르잖아.' }, { who: ico('sword') + ' 리더', text: '그래. 그래서 지금 너를 이겨야 해.' }], after: '어제의 리더가 검을 내려놓았다. 좋아, 이번엔 네가 이겨.' },
            { id: '18-2', name: '어제의 힐러', foes: [{ g: 'SS', i: 10, hp: 1.58, atk: 1.16 }, { g: 'SS', i: 49, hp: 1.46, atk: 1.12 }, { g: 'SS', i: 50, hp: 1.44, atk: 1.12 }], reward: { gems: 155, items: { lvup_l: 2 } }, tip: '힐러가 상대면 오래 걸려요 — 방어를 뚫는 스킬',
              intro: [{ who: ico('heal') + ' 어제의 힐러', text: '치료할 게 없는데? 너희는 다쳤잖아. 이상하다.' }, { who: ico('heal') + ' 힐러', text: '저 사람... 아직 아무도 치료해 본 적이 없어요.' }], after: '어제의 힐러가 처음으로 누군가를 치료했다. 손끝이 아주 서툴렀다.' },
            { id: '18-3', name: '어제의 파티', boss: true, foes: [{ g: 'SS', i: 11, hp: 1.75, atk: 1.22, boss: true }, { g: 'SS', i: 12, hp: 1.48, atk: 1.14 }, { g: 'SS', i: 13, hp: 1.46, atk: 1.14 }], reward: { gems: 175, embers: 225, items: { lvup_l: 2, lvup_x: 1 } }, tip: '네 명의 에코 — 한 명씩 정리해요',
              intro: [{ who: ico('users') + ' 어제의 파티', text: '네 명이 한 번도 져 본 적 없는 날이 있었다. 오늘이 그날이야.' }, { who: ico('sword') + ' 리더', text: '그날은 지나갔어. 지금은 우리가 네 명이야.' }], after: '에코들이 사라지고 빈자리에 짧은 박수가 남았다. 하늘에서 누가 보고 있다.' },
          ]
        },
        {
          no: 19, name: '제19장 · 되감기는 항구', sub: '삼켜졌던 항구가 다시 세워집니다 — 그림자와 함께.',
          stages: [
            { id: '19-1', name: '다시 서는 그림자', foes: [{ g: 'SS', i: 14, hp: 1.6, atk: 1.18 }, { g: 'SS', i: 51, hp: 1.48, atk: 1.14 }, { g: 'SS', i: 52, hp: 1.46, atk: 1.12 }], reward: { gems: 155, items: { lvup_l: 2 } }, tip: '그림자가 다시 일어납니다 — 광역으로 끊어요',
              intro: [{ who: ico('moon') + ' 내레이션', text: '삼켜졌던 항구가 다시 세워진다. 그림자도 함께.' }, { who: ico('mascot') + ' 뭉치', text: '이번엔 우리가 먼저 치워야죠!' }], after: '그림자가 다시 흩어졌다. 항구는 이번에도 별빛을 돌려받았다.' },
            { id: '19-2', name: '어두워지는 등대', foes: [{ g: 'SS', i: 15, hp: 1.62, atk: 1.18 }, { g: 'SS', i: 53, hp: 1.48, atk: 1.14 }, { g: 'SS', i: 54, hp: 1.46, atk: 1.12 }], reward: { gems: 155, items: { lvup_l: 2 } }, tip: '등대가 꺼지고 있어요 — 빨리 끝내야 합니다',
              intro: [{ who: ico('flame') + ' 등대지기', text: '세 번 깜빡이면 뭔가 내려와요. 오늘은... 네 번 깜빡였습니다.' }, { who: ico('heal') + ' 힐러', text: '네 번은 처음이네요. 아무래도 큰 게 옵니다.' }], after: '등대가 다시 켜졌다. 네 번째 깜빡임은 다시 오지 않았다.' },
            { id: '19-3', name: '삼켜지지 않은 항구', boss: true, foes: [{ g: 'SS', i: 16, hp: 1.82, atk: 1.24, boss: true }, { g: 'SS', i: 17, hp: 1.5, atk: 1.14 }, { g: 'SS', i: 55, hp: 1.48, atk: 1.12 }], reward: { gems: 180, embers: 240, items: { lvup_l: 2, lvup_x: 1 } }, tip: '1장 보스와 같은 힘 — 막기·힐·필살기 한 번씩',
              intro: [{ who: ico('moon') + ' 그림자', text: '이번엔 나를 삼키지 못해. 왜냐하면 너희가 여기 있으니까.' }, { who: ico('sword') + ' 리더', text: '그럼 이번에도 우리가 치울게.' }], after: '항구가 조용해졌다. 파티는 온 길을 계속 거꾸로 걸어 올라간다.' },
          ]
        },
        {
          no: 20, name: '제20장 · 닫히지 않는 문', sub: '성흔의 문이 닫히지 않습니다. 안쪽에서 무언가 나오려 합니다.',
          stages: [
            { id: '20-1', name: '열린 채인 문', foes: [{ g: 'SS', i: 18, hp: 1.64, atk: 1.18 }, { g: 'SS', i: 19, hp: 1.5, atk: 1.14 }, { g: 'SS', i: 56, hp: 1.48, atk: 1.12 }], reward: { gems: 160, items: { lvup_l: 2 } }, tip: '문이 닫히지 않아요 — 적이 계속 나옵니다',
              intro: [{ who: ico('portal') + ' 내레이션', text: '문이 닫히지 않는다. 안쪽에서 발소리가 겹쳐 들린다.' }, { who: ico('target') + ' 섭딜', text: '닫는 열쇠는 저 안에 있겠죠.' }], after: '문이 반쯤 닫혔다. 안쪽의 발소리가 조금 줄었다.' },
            { id: '20-2', name: '문지기의 마지막 인사', foes: [{ g: 'SS', i: 20, hp: 1.66, atk: 1.2 }, { g: 'SS', i: 21, hp: 1.52, atk: 1.14 }, { g: 'SS', i: 57, hp: 1.48, atk: 1.12 }], reward: { gems: 160, items: { lvup_l: 2 } }, tip: '문지기의 인사는 마지막 한 번 — 집중',
              intro: [{ who: ico('shield') + ' 문지기', text: '이 문을 지키는 게 내 숙명... 이번에도 그 말을 해야 하나.' }, { who: ico('heal') + ' 힐러', text: '이번엔 하지 않으셔도 돼요. 대신 잘 가세요.' }], after: '문지기가 문을 닫아 주었다. 문 너머가 조용해졌다.' },
            { id: '20-3', name: '닫히지 않는 문의 주인', boss: true, foes: [{ g: 'SS', i: 22, hp: 1.86, atk: 1.26, boss: true }, { g: 'SS', i: 23, hp: 1.54, atk: 1.16 }, { g: 'SS', i: 24, hp: 1.52, atk: 1.14 }], reward: { gems: 185, embers: 255, items: { lvup_l: 2, lvup_x: 1 } }, tip: '문의 주인 — 아주 단단해요, 방어 관통이 유효',
              intro: [{ who: ico('crown') + ' 문의 주인', text: '문을 닫으면 너희 첫 페이지도 닫힌다. 그래도 닫겠나?' }, { who: ico('sword') + ' 리더', text: '첫 페이지는 열어 둬야지. 거기서 시작했으니까.' }], after: '문이 완전히 닫혔다. 그 뒤로 심연이 조용히 물러난다.' },
          ]
        },
        {
          no: 21, name: '제21장 · 녹아내리는 정류장', sub: '300년간 얼어 있던 승객들이 하나둘 돌아옵니다.',
          stages: [
            { id: '21-1', name: '녹는 얼음', foes: [{ g: 'SS', i: 25, hp: 1.68, atk: 1.2 }, { g: 'SS', i: 26, hp: 1.54, atk: 1.16 }, { g: 'SS', i: 27, hp: 1.52, atk: 1.14 }], reward: { gems: 165, items: { lvup_l: 2, lvup_x: 1 } }, tip: '얼음이 녹으며 적이 나옵니다 — 광역으로 정리',
              intro: [{ who: ico('snow') + ' 내레이션', text: '얼음이 녹는다. 300년 동안 멈춰 있던 시간이 한꺼번에 흘러내린다.' }, { who: ico('mascot') + ' 뭉치', text: '사람들이 움직여요! 근데... 좀 화나 보이는데요?' }], after: '얼음이 다 녹았다. 승객들이 기지개를 켜고 파티를 봤다.' },
            { id: '21-2', name: '300년의 기다림', foes: [{ g: 'SS', i: 28, hp: 1.7, atk: 1.22 }, { g: 'SS', i: 29, hp: 1.56, atk: 1.16 }, { g: 'SS', i: 30, hp: 1.54, atk: 1.16 }], reward: { gems: 165, items: { lvup_l: 2, lvup_x: 1 } }, tip: '300년의 원한 — 길게 싸웁니다, 힐 타이밍',
              intro: [{ who: ico('snow') + ' 승객', text: '우리는 여기서 300년째 기다렸어요. 카드 한 판 어때요?' }, { who: ico('target') + ' 섭딜', text: '...그 말, 예전에도 들었는데요.' }], after: '승객들이 하나둘 카드를 내려놓았다. 기다림이 끝났다는 걸 알았다.' },
            { id: '21-3', name: '거꾸로 흐르는 시간의 왕', boss: true, foes: [{ g: 'SS', i: 31, hp: 1.9, atk: 1.28, boss: true }, { g: 'SS', i: 32, hp: 1.56, atk: 1.18 }, { g: 'SS', i: 33, hp: 1.54, atk: 1.16 }], reward: { gems: 190, embers: 270, items: { lvup_l: 2, lvup_x: 1 } }, tip: '시간의 왕 — 필살기를 아껴 확실히 넣으세요',
              intro: [{ who: ico('hourglass') + ' 시간의 왕', text: '나는 시간을 되돌린다. 너희가 이기면 나는 태어나지 않는다.' }, { who: ico('sword') + ' 리더', text: '그럼 태어나지 마. 우리가 대신 살아갈게.' }], after: '시간이 다시 앞으로 흐르기 시작했다. 시계 바늘이 처음으로 앞을 가리킨다.' },
          ]
        },
        {
          no: 22, name: '제22장 · 달빛이 꺼진 경매소', sub: '달이 진 경매소 — 이름 없는 상자가 마침내 열립니다.',
          stages: [
            { id: '22-1', name: '달 없는 경매', foes: [{ g: 'SS', i: 34, hp: 1.72, atk: 1.22 }, { g: 'SS', i: 35, hp: 1.58, atk: 1.16 }, { g: 'SS', i: 36, hp: 1.56, atk: 1.16 }], reward: { gems: 170, items: { lvup_l: 2, lvup_x: 1 } }, tip: '달이 없어 어둡습니다 — 스킬만 보고 판단해요',
              intro: [{ who: ico('moon') + ' 내레이션', text: '달이 진 경매소. 값이 매겨지지 않은 물건만 남아 있다.' }, { who: ico('mascot') + ' 뭉치', text: '값이 없으면... 공짜예요?' }], after: '경매대 위에 상자 하나가 남았다. 아직 열리지 않았다.' },
            { id: '22-2', name: '열린 상자', foes: [{ g: 'SS', i: 37, hp: 1.74, atk: 1.22 }, { g: 'SS', i: 38, hp: 1.58, atk: 1.18 }, { g: 'SS', i: 39, hp: 1.56, atk: 1.16 }], reward: { gems: 170, items: { lvup_l: 2, lvup_x: 1 } }, tip: '상자에서 나온 것 — 매우 단단합니다',
              intro: [{ who: ico('box') + ' 내레이션', text: '상자가 스스로 열렸다. 안에서는 아무것도 나오지 않았다.' }, { who: ico('heal') + ' 힐러', text: '아무것도 없는데... 왜 이렇게 무거운 느낌이죠?' }], after: '상자 안에는 파티의 첫 클리어 기록이 접혀 있었다. 아직 지워지지 않았다.' },
            { id: '22-3', name: '상자를 지킨 자', boss: true, foes: [{ g: 'SS', i: 40, hp: 1.94, atk: 1.3, boss: true }, { g: 'SS', i: 41, hp: 1.6, atk: 1.18 }, { g: 'SS', i: 42, hp: 1.58, atk: 1.16 }], reward: { gems: 190, embers: 285, items: { lvup_l: 2, lvup_x: 2 } }, tip: '상자의 주인 — 챕터 3 중반 최강',
              intro: [{ who: ico('shield') + ' 상자를 지킨 자', text: '이 상자는 열리면 안 되는 게 아니라, 열어야 하는 거였어.' }, { who: ico('target') + ' 섭딜', text: '그럼 왜 지키고 있었어요?' }], after: '상자의 주인이 물러났다. 기록은 파티의 손에 돌아왔다.' },
          ]
        },
        {
          no: 23, name: '제23장 · 유원지의 마지막 밤', sub: '불이 꺼진 유원지의 마지막 밤 — 입장료도 퇴장료도 없습니다.',
          stages: [
            { id: '23-1', name: '마지막 입장', foes: [{ g: 'SS', i: 43, hp: 1.76, atk: 1.24 }, { g: 'SS', i: 44, hp: 1.6, atk: 1.18 }, { g: 'SS', i: 45, hp: 1.58, atk: 1.16 }], reward: { gems: 175, items: { lvup_l: 2, lvup_x: 1 } }, tip: '마지막 입장 — 적이 3명, 모두 최상급',
              intro: [{ who: ico('carnival') + ' 내레이션', text: '유원지의 마지막 밤. 입장권을 파는 사람이 없다.' }, { who: ico('mascot') + ' 뭉치', text: '이번엔 진짜 공짜네요! 근데 왜 무섭죠?' }], after: '회전목마가 마지막으로 한 바퀴 돌았다.' },
            { id: '23-2', name: '불 꺼진 관람차', foes: [{ g: 'SS', i: 46, hp: 1.78, atk: 1.24 }, { g: 'SS', i: 47, hp: 1.62, atk: 1.18 }, { g: 'SS', i: 48, hp: 1.6, atk: 1.18 }], reward: { gems: 175, items: { lvup_l: 2, lvup_x: 1 } }, tip: '관람차가 멈춰 있습니다 — 하나씩 정리',
              intro: [{ who: ico('carnival') + ' 관람차', text: '가장 높은 곳에서 성운이 한눈에 보입니다. 마지막으로 올라가 보실래요?' }, { who: ico('heal') + ' 힐러', text: '이번엔... 올라가 볼게요.' }], after: '관람차가 멈췄다. 가장 높은 곳에서 파티는 처음으로 하늘을 똑바로 봤다.' },
            { id: '23-3', name: '유원지의 마지막 주인', boss: true, foes: [{ g: 'SS', i: 49, hp: 1.98, atk: 1.32, boss: true }, { g: 'SS', i: 50, hp: 1.62, atk: 1.2 }, { g: 'SS', i: 51, hp: 1.6, atk: 1.18 }], reward: { gems: 195, embers: 300, items: { lvup_l: 2, lvup_x: 2 } }, tip: '유원지의 마지막 주인 — 최종전 전 마지막 관문',
              intro: [{ who: ico('carnival') + ' 마지막 주인', text: '입장은 무료, 퇴장은 유료입니다. 오늘은... 둘 다 무료로 해 드리죠.' }, { who: ico('sword') + ' 리더', text: '그럼 마지막 인사만 하고 갈게요.' }], after: '유원지의 불이 하나둘 꺼졌다. 파티는 성운의 첫 페이지로 향한다.' },
          ]
        },
        {
          no: 24, name: '제24장 · 성운의 첫 페이지', sub: '이야기가 시작된 자리 — 여기서 모든 것을 다시 씁니다.',
          stages: [
            { id: '24-1', name: '첫 페이지의 문', foes: [{ g: 'SS', i: 52, hp: 1.8, atk: 1.26 }, { g: 'SS', i: 53, hp: 1.64, atk: 1.2 }, { g: 'SS', i: 54, hp: 1.62, atk: 1.18 }], reward: { gems: 175, items: { lvup_l: 2, lvup_x: 1 } }, tip: '첫 페이지 — 모든 것이 여기서 시작됐어요',
              intro: [{ who: ico('book') + ' 내레이션', text: '첫 페이지에는 아직 첫 문장만 남아 있다. 네 명의 모험자가 있었다.' }, { who: ico('mascot') + ' 뭉치', text: '여기서부터 다시 시작하는 거예요? 우리 이야기, 다시 써요!' }], after: '첫 문장 아래에 두 번째 문장이 쓰인다. 그들은 끝까지 걸었다.' },
            { id: '24-2', name: '심연의 왕좌, 다시', boss: true, foes: [{ g: 'SS', i: 55, hp: 2.05, atk: 1.34, boss: true }, { g: 'SS', i: 56, hp: 1.66, atk: 1.2 }, { g: 'SS', i: 57, hp: 1.64, atk: 1.2 }], reward: { gems: 200, embers: 320, items: { lvup_l: 2, lvup_x: 2 } }, tip: '왕좌가 다시 섰습니다 — 막기·힐·필살기를 한 번씩',
              intro: [{ who: ico('crown') + ' 심연의 왕좌', text: '여기까지 왔군. 성운의 끝에서, 다시 너희 파티의 한계를 보여라.' }, { who: ico('sword') + ' 리더', text: '한계는 우리가 정한다. 이번엔 처음부터 끝까지.' }], after: '왕좌가 부서졌다. 그 뒤에 아주 작은 의자가 하나 남아 있었다.' },
            { id: '24-3', name: '성운의 첫 페이지', boss: true, foes: [{ g: 'SS', i: 0, hp: 2.3, atk: 1.4, boss: true }, { g: 'SS', i: 1, hp: 1.72, atk: 1.24 }, { g: 'SS', i: 2, hp: 1.7, atk: 1.22 }], reward: { gems: 200, embers: 320, items: { lvup_l: 2, lvup_x: 3 } }, tip: '최종 보스 — 지금까지의 모든 것을 써 보세요',
              intro: [{ who: ico('galaxy') + ' 첫 페이지', text: '나는 처음이자 끝이다. 너희가 여기까지 걸어왔다면, 이미 나를 이긴 거다.' }, { who: ico('sword') + ' 리더', text: '그럼 마지막 문장은 우리가 쓴다. 4인 파티, 전원 공격!' }], after: '책이 스스로 첫 페이지로 넘어갔다. 네 명의 모험자가 있었다. 그리고 이야기는 계속된다. TO BE CONTINUED' },
          ]
        },
      ]
    }
  ];

  /* ── 챕터 · 장 · 스테이지 다루기 ──────────────────────────────────────── */
  function actsOf(ch) { return (ch && ch.acts) || []; }
  function actStages(a) { return (a && a.stages) || []; }
  function chapterStages(ch) {
    var out = [];
    actsOf(ch).forEach(function (a) { actStages(a).forEach(function (s) { out.push(s); }); });
    return out;
  }
  function chapterDone(ch) {
    var n = 0;
    chapterStages(ch).forEach(function (s) { if (storyCleared(s.id)) n += 1; });
    return n;
  }
  /** 준비 중(잠금) 챕터 — soon 이거나 아직 장이 하나도 없는 챕터 */
  function chapterLocked(ch) { return !ch || !!ch.soon || actsOf(ch).length === 0; }
  /** 지금 열려 있는(플레이 가능한) 모든 스테이지 */
  function allStages() {
    var out = [];
    CHAPTERS.forEach(function (ch) {
      if (chapterLocked(ch)) return;
      chapterStages(ch).forEach(function (s) { out.push(s); });
    });
    return out;
  }
  /** 스테이지 id → { ch, ci, act, ai, stage, no } */
  function findStage(id) {
    for (var i = 0; i < CHAPTERS.length; i++) {
      var acts = actsOf(CHAPTERS[i]);
      for (var j = 0; j < acts.length; j++) {
        var st = actStages(acts[j]);
        for (var k = 0; k < st.length; k++) {
          if (st[k].id === id) return { ch: CHAPTERS[i], ci: i, act: acts[j], ai: j, stage: st[k], no: k + 1 };
        }
      }
    }
    return null;
  }

  /** 📖 v187 — 다음 스토리 스테이지 (장 경계 1-3 → 2-1 · 챕터 경계 8-3 → 9-1 도 자연스럽게 연결)
   *  마지막 스테이지(24-3)면 null → 승리 팝업에 '다음 스테이지' 버튼을 띄우지 않습니다. */
  function nextStageOf(id) {
    var f = findStage(id);
    if (!f) return null;
    var acts = actsOf(f.ch);
    var cur = actStages(acts[f.ai]);
    if (f.no < cur.length) {
      return { ch: f.ch, ci: f.ci, act: f.act, ai: f.ai, stage: cur[f.no], no: f.no + 1 };
    }
    if (f.ai + 1 < acts.length) {
      var na = acts[f.ai + 1], ns = actStages(na);
      if (ns.length) return { ch: f.ch, ci: f.ci, act: na, ai: f.ai + 1, stage: ns[0], no: 1 };
    }
    for (var i = f.ci + 1; i < CHAPTERS.length; i++) {
      if (chapterLocked(CHAPTERS[i])) continue;
      var a2 = actsOf(CHAPTERS[i]);
      if (!a2.length) continue;
      var s2 = actStages(a2[0]);
      if (!s2.length) continue;
      return { ch: CHAPTERS[i], ci: i, act: a2[0], ai: 0, stage: s2[0], no: 1 };
    }
    return null;
  }
  /** 🟢 스토리 입장 번개 에너지 소모 (0 = 무료 · 돈벌이 모드라 소모 없음) */
  var STORY_STAMINA_COST = 0;

  /** 📖 화면에서 고른 위치 — { ch: 챕터 index, act: 장 index } */
  var storyPick = null;
  /** 아직 안 깬 다음 스테이지의 위치 — 전부 깼으면 마지막 오픈 챕터의 마지막 장 */
  function nextStoryPick() {
    for (var i = 0; i < CHAPTERS.length; i++) {
      var ch = CHAPTERS[i];
      if (chapterLocked(ch)) continue;
      var acts = actsOf(ch);
      for (var j = 0; j < acts.length; j++) {
        var st = actStages(acts[j]);
        for (var k = 0; k < st.length; k++) if (!storyCleared(st[k].id)) return { ch: i, act: j };
      }
    }
    for (var m = CHAPTERS.length - 1; m >= 0; m--) {
      if (chapterLocked(CHAPTERS[m])) continue;
      return { ch: m, act: Math.max(0, actsOf(CHAPTERS[m]).length - 1) };
    }
    return { ch: 0, act: 0 };
  }
  /** 고른 위치를 배열 범위 안으로 정리 (준비 중 챕터는 예고 화면을 보여 주려고 그대로 둡니다) */
  function storySel() {
    if (!storyPick || storyPick.ch == null || !CHAPTERS[storyPick.ch]) storyPick = nextStoryPick();
    var ci = Math.max(0, Math.min(CHAPTERS.length - 1, storyPick.ch || 0));
    var ch = CHAPTERS[ci];
    var acts = actsOf(ch);
    var ai = acts.length ? Math.max(0, Math.min(acts.length - 1, storyPick.act || 0)) : 0;
    storyPick = { ch: ci, act: ai };
    return { ch: ch, ci: ci, acts: acts, act: acts[ai] || null, ai: ai, locked: chapterLocked(ch) };
  }
  /** 챕터 카드를 눌렀을 때 — 그 챕터에서 아직 안 깬 첫 장으로 이동 */
  function pickChapter(ci) {
    var i = Math.max(0, Math.min(CHAPTERS.length - 1, ci));
    var acts = actsOf(CHAPTERS[i]);
    var ai = 0, found = false;
    for (var j = 0; j < acts.length && !found; j++) {
      var st = actStages(acts[j]);
      for (var k = 0; k < st.length; k++) {
        if (!storyCleared(st[k].id)) { ai = j; found = true; break; }
      }
    }
    storyPick = { ch: i, act: ai };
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
  /** 챕터별 요약 — 검증·확장용 (CHAPTERS 에 챕터를 추가하면 자동으로 늘어납니다) */
  function bookSummary() {
    return CHAPTERS.map(function (ch) {
      var st = chapterStages(ch);
      var done = BR ? st.filter(function (s) { return storyCleared(s.id); }).length : 0;
      return { no: ch.no, name: ch.name || '', span: ch.span || '', soon: chapterLocked(ch), acts: actsOf(ch).length, done: done, total: st.length };
    });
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

  /* 📖 스토리 스테이지 전투 — found = { ch(챕터), act(장), stage } */
  function playStage(found) {
    if (partyEmpty()) { toast('출전할 카드가 없어요. 뽑기로 카드를 먼저 모아 주세요!', 'warn'); return; }
    showBriefing(found);
  }

  /** 📖 스테이지 진입 브리핑 — 짧은 스토리 대사 → 전투 시작 */
  function showBriefing(found) {
    if (!root) return;
    stopTick();
    var ch = found.ch, act = found.act, stage = found.stage;
    var cleared = storyCleared(stage.id);
    var no = stage.id;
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
        '<p class="adv-brief-kicker">' + ico('book') + ' STORY · 챕터 ' + ch.no + ' · ' + esc(act.name) + ' · ' + no + '</p>' +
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
    if (fight) fight.addEventListener('click', function () { startStageBattle(found); });
    var back = q('#advBack');
    if (back) back.addEventListener('click', render);
  }

  /** 🟢 승리 팝업의 [다음 스테이지로] 버튼 문구 */
  function nextLabelFor(nxt) {
    if (!nxt || !nxt.stage) return '';
    return ico('sword') + ' 다음 스테이지로 (' + nxt.stage.id + ')';
  }

  /** 🟢 승리 팝업에서 바로 다음 스토리 스테이지 전투로 — 목록을 거치지 않습니다 */
  function goNextStage(nxt) {
    if (!nxt || !nxt.stage) return;
    try { if (window.GachaTeamBattle && GachaTeamBattle.teardown) GachaTeamBattle.teardown(); } catch (e) {}
    stopTick();
    storyPick = { ch: nxt.ci, act: nxt.ai };
    if (partyEmpty()) { toast('출전할 카드가 없어요. 뽑기로 카드를 먼저 모아 주세요!', 'warn'); render(); return; }
    /* ⚡ 번개 에너지(설정된 경우) — 부족하면 안내 후 스토리 목록으로 */
    if (STORY_STAMINA_COST > 0 && BR.spendStamina && !BR.spendStamina(STORY_STAMINA_COST)) { render(); return; }
    if (window.Sound && window.Sound.ui) { try { window.Sound.ui('open'); } catch (e) {} }
    startStageBattle(nxt);
  }

  function startStageBattle(found) {
    var ch = found.ch, stage = found.stage;
    var cleared = storyCleared(stage.id);
    /* 💰 스토리 난이도 — 돈벌이 모드로 무리 없이 깰 수 있게 완화 (챕터 1 0.82 → 챕터 2 0.88 → 챕터 3 0.94) */
    var cm = Math.max(0.5, Math.min(2, Number(ch.power) || 1));
    var cfg = {
      label: ico('book') + ' ' + stage.id + ' ' + stage.name,
      icon: ico('book'),
      phases: [{ foes: resolveFoes(stage.foes, (stage.boss ? 1.08 : 0.92) * cm) }],
      foeMul: (stage.boss ? 1.10 : 0.95) * cm,
      rewardText: cleared ? (ico('rerun') + ' 재도전 +' + fmt(REPLAY_REWARD.gems) + '<i class="jade" aria-hidden="true"></i>') : ('첫 클리어 <i class="jade" aria-hidden="true"></i>+' + fmt(stage.reward.gems || 0)),
      tip: stage.tip || '',
      onWin: function () {
        var a = adv();
        var nxt = nextStageOf(stage.id);
        if (a.storyCleared[stage.id]) {
          var rep = grantReward(REPLAY_REWARD, ico('book') + ' 스토리 재도전');
          BR.recordResult('adventure', { win: true, mode: '스토리 ' + stage.id, reward: REPLAY_REWARD.gems });
          var repOut = { title: '승리! (재도전)', lines: rep.concat([ico('rerun') + ' 재도전 보상이에요 — 첫 클리어 보상은 이미 받았어요']), epilogue: stage.after };
          if (nxt) { repOut.nextLabel = nextLabelFor(nxt); repOut.onNext = function () { goNextStage(nxt); }; }
          return repOut;
        }
        a.storyCleared[stage.id] = Date.now();
        a.stats.storyWins = (a.stats.storyWins || 0) + 1;
        if (BR.mission) { BR.mission('adv', 1); }
        if (window.NebulaXmas) { try { window.NebulaXmas.bump('story', 1); } catch (e) {} }   // 🎄 크리스마스 이벤트 — 스토리 클리어
        if (window.NebulaBounty) { try { window.NebulaBounty.bump('battle', 1); } catch (e) {} }   // 🎯 v203 오늘의 현상금 — 모험 승리
        var lines = grantReward(stage.reward, ico('book') + ' 스토리 ' + stage.id);
        BR.logActivity('adventure', '📖 스토리 ' + stage.id + ' 「' + stage.name + '」 첫 클리어 · ' + rewardTextPlain(stage.reward),
          { kind: 'story', stage: stage.id, name: stage.name, gems: stage.reward.gems || 0, embers: stage.reward.embers || 0 });
        BR.recordResult('adventure', { win: true, mode: '스토리 ' + stage.id, reward: stage.reward.gems || 0 });
        var out = { title: ico('party') + ' 첫 클리어!', lines: lines.length ? lines : ['보상 없음'], epilogue: stage.after };
        if (nxt) { out.nextLabel = nextLabelFor(nxt); out.onNext = function () { goNextStage(nxt); }; }
        return out;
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
    var NC = window.NebulaNewContent;
    var abyssOn = !!(NC && NC.isEnabled && NC.isEnabled('abyss'));
    var wbOn = !!(NC && NC.isEnabled && NC.isEnabled('coopAndGift'));
    if (!abyssOn && mode === 'abyss') mode = 'story';
    if (!wbOn && mode === 'worldboss') mode = 'story';
    return '<div class="adv-head">' +
      '<div class="adv-head-tx">' +
        '<h3><span aria-hidden="true">' + ico('sword') + '</span> 모험 — 스토리 · 던전 · 보스 레이드</h3>' +
        '<p>' + ico('shield') + ' 내 <b>4인 파티</b>로 도전해요 · 스테이지 최초 클리어 보상 · 던전은 하루 3회 · 보스는 7일 쿨타임</p>' +
      '</div>' +
      '<button class="ghost-btn sm" id="advParty" type="button">' + ico('users') + ' 파티 편성' + (partyN ? ' <b>' + partyN + '/4</b>' : '') + '</button>' +
    '</div>' +
    '<div class="adv-tabs' + ((abyssOn || wbOn) ? ' has-nc' : '') + '" role="tablist">' +
      '<button class="adv-tab' + (mode === 'story' ? ' is-on' : '') + '" data-advtab="story" type="button" role="tab"><span class="adv-tab-ic">' + ico('book') + '</span><b>스토리</b><em>' + sp.done + '/' + sp.total + '</em></button>' +
      '<button class="adv-tab' + (mode === 'dungeon' ? ' is-on' : '') + '" data-advtab="dungeon" type="button" role="tab"><span class="adv-tab-ic">' + ico('tower') + '</span><b>던전</b><em>' + dl + '/' + DUNGEON_DAILY + '</em></button>' +
      '<button class="adv-tab' + (mode === 'raid' ? ' is-on' : '') + '" data-advtab="raid" type="button" role="tab"><span class="adv-tab-ic">' + ico('dragon') + '</span><b>보스 레이드</b><em>' + raidReady + '/' + RAIDS.length + '</em></button>' +
      (abyssOn ? '<button class="adv-tab' + (mode === 'abyss' ? ' is-on' : '') + '" data-advtab="abyss" type="button" role="tab"><span class="adv-tab-ic">' + ico('swirl') + '</span><b>성운의 심연</b><em>' + (function () { try { return (BR.state.ncAbyss && BR.state.ncAbyss.bestFloor) || 0; } catch (e) { return 0; } })() + '/' + 12 + '</em></button>' : '') +
      (wbOn ? '<button class="adv-tab' + (mode === 'worldboss' ? ' is-on' : '') + '" data-advtab="worldboss" type="button" role="tab"><span class="adv-tab-ic">' + ico('dragon') + '</span><b>협동 월드 보스</b><em>' + (NC.worldSeason && NC.worldSeason().weekend ? '주말' : '준비') + '</em></button>' : '') +
    '</div>';
  }

  /* ── 📖 스토리 화면 — 챕터 카드 → (장 탭) → 스테이지 ─────────────────── */
  /** 챕터 선택 카드 — 📖 챕터 1 · 🔒 챕터 2 · 준비 중 … */
  function bookTabsHtml(pick) {
    return '<div class="adv-books" role="tablist" aria-label="스토리 챕터 선택">' +
      CHAPTERS.map(function (ch, i) {
        var soon = chapterLocked(ch);
        var st = chapterStages(ch), done = chapterDone(ch);
        var on = i === pick.ci;
        var allDone = !soon && st.length > 0 && done === st.length;
        var pct = st.length ? Math.round(done / st.length * 100) : 0;
        return '<button class="adv-book' + (on ? ' is-on' : '') + (soon ? ' is-soon' : '') + (allDone ? ' is-done' : '') + '" data-book="' + i + '" type="button" role="tab" aria-selected="' + (on ? 'true' : 'false') + '">' +
          '<span class="adv-book-top">' + (soon ? ico('lock') : ico('book')) + '<b>챕터 ' + ch.no + '</b></span>' +
          '<span class="adv-book-name">' + esc(ch.name || '') + '</span>' +
          (soon
            ? '<span class="adv-book-meta">준비 중</span>'
            : '<span class="adv-book-meta"><b>' + done + '/' + st.length + '</b>' + (ch.span ? ' · ' + esc(ch.span) : '') + '</span>' +
              '<span class="adv-book-bar" aria-hidden="true"><i style="width:' + pct + '%"></i></span>') +
        '</button>';
      }).join('') +
    '</div>';
  }
  /** 고른 챕터 요약 줄 */
  function bookNowHtml(pick) {
    var ch = pick.ch, st = chapterStages(ch), done = chapterDone(ch);
    return '<div class="adv-book-now">' +
      '<b>' + ico('book') + ' 챕터 ' + ch.no + ' · ' + esc(ch.name || '') + (ch.span ? ' <em>(' + esc(ch.span) + ')</em>' : '') + '</b>' +
      '<span>' + done + '/' + st.length + ' 클리어</span>' +
    '</div>';
  }
  /** 챕터 안의 장 탭 (1장~8장) — 장이 하나뿐인 챕터는 탭을 그리지 않습니다 */
  function actTabsHtml(acts, ai) {
    if (acts.length < 2) return '';
    return '<div class="adv-chap-tabs" role="tablist" aria-label="스토리 장 선택">' +
      acts.map(function (a, i) {
        var st = actStages(a);
        var done = st.filter(function (s) { return storyCleared(s.id); }).length;
        var all = st.length > 0 && done === st.length;
        return '<button class="adv-chap-tab' + (i === ai ? ' is-on' : '') + (all ? ' is-done' : '') + '" data-act="' + i + '" type="button" role="tab" aria-selected="' + (i === ai ? 'true' : 'false') + '">' +
          '<b>' + a.no + '장</b><em>' + done + '/' + st.length + '</em>' +
        '</button>';
      }).join('') +
    '</div>';
  }
  /** 고른 장의 스테이지 목록 */
  function actCardHtml(pick) {
    var a = pick.act;
    if (!a) return '';
    var st = actStages(a);
    var done = st.filter(function (s) { return storyCleared(s.id); }).length;
    var rows = st.map(function (s) {
      var cleared = storyCleared(s.id);
      return '<div class="adv-stage' + (cleared ? ' is-cleared' : '') + '">' +
        '<div class="adv-stage-no">' + esc(s.id) + '</div>' +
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
    return '<section class="adv-chap' + (done === st.length ? ' is-done' : '') + '">' +
      '<div class="adv-chap-head"><b>' + ico('book') + ' ' + esc(a.name) + '</b><span>' + done + '/' + st.length + '</span></div>' +
      '<p class="adv-chap-sub">' + esc(a.sub || '') + '</p>' +
      rows +
    '</section>';
  }
  /** 🔒 준비 중 챕터 — 추후 업데이트 예고 카드 */
  function teaserHtml(pick) {
    var ch = pick.ch;
    var t = ch.teaser || {};
    var points = t.points || [];
    var rewards = t.rewards || [];
    var prev = null;
    for (var i = pick.ci - 1; i >= 0; i--) { if (!chapterLocked(CHAPTERS[i])) { prev = i; break; } }
    return '<section class="adv-soon">' +
      '<div class="adv-soon-hero">' +
        '<span class="adv-soon-badge">' + ico('lock') + ' 추후 업데이트 예정</span>' +
        '<h4>' + ico('galaxy') + ' 챕터 ' + ch.no + ' · ' + esc(ch.name || '') + '</h4>' +
        '<p>' + esc(ch.sub || '') + '</p>' +
        (ch.span ? '<i class="adv-soon-span">' + esc(ch.span) + ' 예정</i>' : '') +
      '</div>' +
      (t.lead ? '<p class="adv-soon-lead">' + esc(t.lead) + '</p>' : '') +
      (points.length ? '<div class="adv-soon-block"><b>' + ico('clipboard') + ' 예상 콘텐츠</b><ul>' +
        points.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>' : '') +
      (rewards.length ? '<div class="adv-soon-block"><b>' + ico('gift') + ' 예상 보상</b><div class="adv-soon-rw">' +
        rewards.map(function (r) { return '<span>' + (r.ico ? ico(r.ico) + ' ' : '') + esc(r.text) + '</span>'; }).join('') + '</div></div>' : '') +
      '<p class="adv-soon-note">' + ico('hourglass') + ' 개발이 끝나면 이 챕터가 <b>자동으로 열립니다</b> — 지금까지의 클리어 기록과 보상은 그대로 이어져요.</p>' +
      (prev != null ? '<div class="adv-soon-foot"><button class="ghost-btn sm" data-book="' + prev + '" type="button">← 챕터 ' + CHAPTERS[prev].no + '로 돌아가기</button></div>' : '') +
    '</section>';
  }
  /** 🌌 마지막 오픈 챕터 아래의 후속 스토리 예고 */
  function tbcHtml(pick) {
    var next = null;
    for (var i = pick.ci + 1; i < CHAPTERS.length; i++) { if (chapterLocked(CHAPTERS[i])) { next = i; break; } }
    if (next == null) {
      /* 마지막 챕터 — 다음 이야기는 추후 업데이트로 (새 챕터를 CHAPTERS 에 추가하면 그 카드로 이어집니다) */
      return '<div class="adv-next">' +
        '<b>' + ico('galaxy') + ' TO BE CONTINUED</b>' +
        '<p>성운의 첫 페이지까지 모두 걸었어요 — <b>다음 이야기는 추후 업데이트</b>로 이어집니다.</p>' +
        '<i>다음 이야기에서 만나요 ✦</i>' +
      '</div>';
    }
    return '<div class="adv-next">' +
      '<b>' + ico('galaxy') + ' TO BE CONTINUED</b>' +
      '<p>다음 이야기는 <b>챕터 ' + CHAPTERS[next].no + ' · ' + esc(CHAPTERS[next].name || '') + '</b>에서 이어집니다.</p>' +
      '<button class="ghost-btn sm" data-book="' + next + '" type="button">' + ico('lock') + ' 챕터 ' + CHAPTERS[next].no + ' 예고 보기</button>' +
    '</div>';
  }

  function storyHtml() {
    var pick = storySel();
    if (pick.locked) return bookTabsHtml(pick) + teaserHtml(pick);
    var lastOpen = true;
    for (var i = pick.ci + 1; i < CHAPTERS.length; i++) { if (!chapterLocked(CHAPTERS[i])) lastOpen = false; }
    return bookTabsHtml(pick) +
      bookNowHtml(pick) +
      actTabsHtml(pick.acts, pick.ai) +
      actCardHtml(pick) +
      (lastOpen ? tbcHtml(pick) : '');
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
          ? '<img src="' + esc(r.img) + '" alt="' + esc(r.name) + ' 일러스트" loading="lazy" decoding="async">'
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
    var NC = window.NebulaNewContent;
    if (NC && NC.stopAdvTimers) NC.stopAdvTimers();
    var body;
    if (mode === 'abyss' && NC && NC.isEnabled('abyss')) body = NC.abyssHtml();
    else if (mode === 'worldboss' && NC && NC.isEnabled('coopAndGift')) body = NC.worldBossHtml();
    else body = mode === 'story' ? storyHtml() : (mode === 'dungeon' ? dungeonHtml() : raidHtml());
    root.innerHTML = '<div class="adv-wrap">' + headerHtml() + '<div class="adv-body">' + body + '</div>' +
      '<p class="adv-tip">' + ico('bulb') + ' 전투는 <b>카드 배틀과 같은 규칙</b>이에요 — ' + ico('sword') + '공격 · ' + ico('shield') + '막기 · ' + ico('swirl') + '고유 스킬 · ' + ico('sparkle') + '필살기, 적을 눌러 <b>타겟</b> 지정!</p>' +
    '</div>';
    bind();
    if ((mode === 'abyss' && NC && NC.isEnabled('abyss')) || (mode === 'worldboss' && NC && NC.isEnabled('coopAndGift'))) {
      if (NC && NC.bindAdventure) NC.bindAdventure(root, mode, function () { render(); });
    }
    if (mode === 'raid') {
      /* 남은 카운트다운 실시간 갱신 */
      tickTimer = setInterval(function () {
        if (document.hidden) return;                   // ⚡ v208 — 숨긴 탭에서는 갱신 정지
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
    qa('[data-book]').forEach(function (b) {
      b.addEventListener('click', function () {
        pickChapter(Number(b.getAttribute('data-book')) || 0);
        if (window.Sound) window.Sound.ui('tap');
        render();
      });
    });
    qa('[data-act]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (!storyPick) storyPick = nextStoryPick();
        storyPick.act = Number(b.getAttribute('data-act')) || 0;
        if (window.Sound) window.Sound.ui('tap');
        render();
      });
    });
    var p = q('#advParty');
    if (p) p.addEventListener('click', function () { if (window.GachaParty) window.GachaParty.open(); });
    qa('[data-stage]').forEach(function (b) {
      b.addEventListener('click', function () {
        var found = findStage(b.getAttribute('data-stage'));
        if (found) playStage(found);
      });
    });
    qa('[data-dun]').forEach(function (b) {
      b.addEventListener('click', async function () {
        var d = DUNGEONS.filter(function (x) { return x.id === b.getAttribute('data-dun'); })[0];
        if (!d) return;
        var t = d.tiers.filter(function (x) { return x.key === b.getAttribute('data-tier'); })[0];
        if (!t) return;
        if (dungeonLeft() <= 0) { toast('오늘 던전 도전 횟수를 모두 썼어요. KST 00:00에 다시 채워져요!', 'warn'); return; }
        var dd = window.GachaDialog;
        if (dd) {
          var okGo = await dd.ask({
            title: d.name + ' · ' + plainHtmlText(t.label), icon: ico('tower'), tone: 'gold',
            message: '입장하면 오늘 도전 횟수가 1회 차감됩니다 (남은 ' + dungeonLeft() + '회 → ' + (dungeonLeft() - 1) + '회)\n· 승리해야 보상을 받아요. 도전할까요?',
            confirmLabel: '도전', cancelLabel: '취소'
          });
          if (!okGo) return;
        }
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
    storyPick = null;               // 열 때마다 '아직 안 깬 다음 챕터 · 장'이 자동 선택
    if (opts && opts.mode) mode = opts.mode;
    render();
  }
  function teardown() {
    stopTick();
    if (window.NebulaNewContent && NebulaNewContent.stopAdvTimers) NebulaNewContent.stopAdvTimers();
    mounted = false;
    root = null;
  }

  window.GachaAdventure = {
    mount: mount, teardown: teardown,
    isActive: function () { return mounted; },
    setMode: function (m) { if (m) { mode = m; if (mounted) render(); } },
    mode: function () { return mode; },
    chapters: function () { return CHAPTERS; },
    /* 🔎 검증용 — 챕터별 진행도 요약 */
    books: function () { return bookSummary(); },
    storyTotal: function () { return allStages().length; },
    openBook: function (no) { pickChapter(Number(no || 1) - 1); if (mounted) render(); },
    openAct: function (no) { if (mounted) { if (!storyPick) storyPick = nextStoryPick(); storyPick.act = Math.max(0, Number(no || 1) - 1); render(); } },
    dungeons: function () { return DUNGEONS; },
    raids: function () { return RAIDS; },
    /* 🟢 v187 — 승리 팝업 [다음 스테이지로] 검증용 */
    nextOf: function (id) { var f = nextStageOf(id); return f ? { id: f.stage.id, ch: f.ch.no, act: f.act.no, name: f.stage.name } : null; },
    /* 🔎 검증용 */
    left: function () { return dungeonLeft(); },
    story: function () { return storyProgress(); },
    raidState: function (id) { return raidOf(id); },
    raidLeft: function (id) { return raidLeft(id); },
    clearStory: function (id) { adv().storyCleared[id] = Date.now(); BR.saveState({ immediate: true }); },
    resetDungeon: function () { var a = adv(); a.dungeonDaily = { day: kstDayKey(), used: 0 }; BR.saveState({ immediate: true }); },
    resetRaid: function (id) { var a = adv(); a.bossRaids[id] = { level: 1, clearedAt: 0 }; BR.saveState({ immediate: true }); },
    play: function (id) {
      var found = findStage(id);
      if (found) { playStage(found); return true; }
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
