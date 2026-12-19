/* =============================================================================
 *  js/pvp.js  ·  ⚔️ 친구끼리 1:1 실시간 카드 배틀 대전 (PvP)
 * -----------------------------------------------------------------------------
 *  · 👥 친구 목록의 ⚔️ 대결 버튼 → 내 출전 카드 선택 → 신청
 *      → Firebase /gacha/pvpDuels/{duelId} 방 생성 + /gacha/pvpInbox/{상대} 초대
 *      → 상대 화면에 초대 배지 + 알림 모달 (수락 / 거절)
 *  · 수락하면 상대도 자기 출전 카드를 고르고, 곧바로 턴제 1:1 배틀 시작
 *  · ⚔️공격 / 🛡️막기 / 🌀고유 스킬 / ✨필살기 + 도트(화상·출혈·중독) · 보호막 · 반격 ·
 *    SSS+ 무적·반사·부활 · 기(SP) — 기존 배틀 규칙 그대로
 *  · 내 턴이 끝나면 배틀 상태를 Firebase 에 올리고(seq) 상대는 폴링으로 즉시 반영
 *  · 승리 +60 은하옥 · 패배(참가) +15 은하옥 · activityLogs 기록 · 한 판 더 / 나가기
 *
 *  의존: window.GachaFB (js/fb.js) · window.GachaBattleBridge (js/app.js)
 *        window.GachaParty (js/party.js)
 * ========================================================================== */
(function () {
  'use strict';
  function gl(g) { return (window.gradeLabel ? window.gradeLabel(g) : g); }

  var ROOT = '/pvpDuels';
  var INBOX = '/pvpInbox';
  var REWARD = { win: 60, lose: 15 };
  var REWARD_CREDITS = { win: 150, lose: 40 };   // 🪙 v188 성운 크레딧 보상
  var POLL_DUEL = 1600;
  var POLL_INBOX = 2500;          // v188: 7초 → 2.5초 (초대가 훨씬 빨리 뜨게)
  var INVITE_TTL = 15 * 60 * 1000;

  var B = null;                 // bridge
  var body = null;
  var P = {
    me: null, friend: null,
    duel: null, side: null,
    mounted: false, mode: null,
    pickCard: null,
    seq: 0, logN: 0,
    rrlLock: false, cutinLock: false, rrlShownFor: null,
    timer: null, busy: false,
    invite: null, inboxTimer: null, inboxBusy: false,
    seen: {}, notified: {}, dismissed: {}, shownResult: null,
    revenge: false,
    spec: null            // 👁️ v204 관전 상태 { id, timer, data, busy }
  };

  function FB() { return window.GachaFB; }
  function esc(s) { return B.esc(s); }
  function fmt(n) { return B.fmt(n); }
  function q(sel) { return body ? body.querySelector(sel) : document.querySelector(sel); }
  function qa(sel) { return body ? Array.prototype.slice.call(body.querySelectorAll(sel)) : []; }

  /* ── Firebase REST ───────────────────────────────────────────────────── */
  function get(path) {
    return fetch(FB().BASE + path + '.json', { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('fb ' + r.status);
      return r.text().then(function (t) { return t ? JSON.parse(t) : null; });
    });
  }
  function send(method, path, val) {
    var opt = { method: method, cache: 'no-store', headers: { 'Content-Type': 'application/json' } };
    if (val !== undefined) opt.body = JSON.stringify(val);
    return fetch(FB().BASE + path + '.json', opt).then(function (r) {
      if (!r.ok) throw new Error('fb ' + r.status);
      return r.text().then(function (t) { return t ? JSON.parse(t) : null; });
    });
  }
  function put(path, val) { return send('PUT', path, val); }
  function patch(path, val) { return send('PATCH', path, val); }
  function del(path) { return send('DELETE', path); }

  function newId() { return 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function otherSide(s) { return s === 'host' ? 'guest' : 'host'; }

  /* ── 출전 카드 정의 (강화 · 스킬 · SSS+ 중첩 · 전용 장비 · 파티 시너지) ──── */
  function fighterOf(cardId) {
    var st = B.state;
    var card = B.card(cardId);
    if (!card || !(st.owned || {})[cardId]) return null;
    var enh = B.enhLevel(cardId);
    var stats = B.stats(card, st.owned[cardId] || 1, 1, enh, card);
    var bonus = window.GachaParty ? GachaParty.bonus(st, B) : null;
    var inParty = window.GachaParty ? GachaParty.ids(st).indexOf(cardId) >= 0 : false;
    var pb = (inParty && bonus) ? {
      count: bonus.count, atkPct: bonus.atkPct, followPct: bonus.followPct, defDownPct: bonus.defDownPct,
      spStart: bonus.spStart, spPerTurn: bonus.spPerTurn, shieldPct: bonus.shieldPct, healPct: bonus.healPct
    } : { count: 0, atkPct: 0, followPct: 0, defDownPct: 0, spStart: 0, spPerTurn: 0, shieldPct: 0, healPct: 0 };
    var sk = B.skillOf(card, enh);
    var perk = B.perkOf(card);
    var sup = stats.sup;
    return {
      id: P.me.id, nick: P.me.nick,
      cardId: card.id, grade: card.grade, name: card.name,
      level: (stats.cardLv != null ? stats.cardLv : stats.level), enhance: stats.enhance,
      atk: Math.round(stats.atk * (1 + (pb.atkPct || 0) / 100)),
      def: stats.def, hp: stats.hp,
      sup: sup ? { name: sup.name, grade: sup.grade } : null,
      position: window.GachaParty ? GachaParty.of(card) : 'dealer',
      skill: sk ? { name: sk.name, cost: sk.cost, type: sk.type, detail: sk.detail } : null,
      perk: perk ? { name: perk.name, desc: perk.desc } : null,
      dupe: enh,
      party: pb
    };
  }
  function pvSkillIco(sk) {
    if (!sk) return ico('swirl');
    if (sk.type && window.GachaSkills && GachaSkills.TYPES[sk.type]) return GachaSkills.TYPES[sk.type].icon;
    return sk.icon || ico('swirl');
  }
  function runtimeOf(f) {
    if (!f) return null;
    var party = f.party || {};
    var rt = {
      hp: f.hp, maxHp: f.hp, atk: f.atk, def: f.def, sp: Math.min(100, party.spStart || 0),
      shield: 0, shieldT: 0, dodge: 0,
      atkUp: null, defUp: null, weak: null, vuln: null, counter: null, defDown: null,
      dots: [], guardCd: 0, guarding: false, revived: false, usedSkill: false, dupe: f.dupe || 0
    };
    if ((f.dupe || 0) >= 1) { rt.sp = Math.min(100, rt.sp + 25); rt.shield += Math.max(1, Math.round(f.hp * 0.12)); rt.shieldT = 99; }
    if (party.shieldPct) { rt.shield += Math.max(1, Math.round(f.hp * party.shieldPct / 100)); rt.shieldT = Math.max(rt.shieldT, 3); }
    return rt;
  }
  function emptyPartyBonus() {
    return { count: 0, atkPct: 0, followPct: 0, defDownPct: 0, spStart: 0, spPerTurn: 0, shieldPct: 0, healPct: 0 };
  }

  /* ── 배틀 계산 ───────────────────────────────────────────────────────── */
  function effAtk(u, f) {
    var v = f.atk;
    if (u.atkUp) v *= (1 + u.atkUp.p / 100);
    if (u.weak) v *= (1 - u.weak.p / 100);
    return Math.max(1, Math.round(v));
  }
  function effDef(u) {
    var d = u.def;
    if (u.defUp) d *= (1 + u.defUp.p / 100);
    if (u.defDown) d *= (1 - u.defDown.p / 100);
    return Math.max(0, Math.round(d));
  }
  function rollDmg(atk, def) {
    var v = atk * (0.9 + Math.random() * 0.2) * (100 / (100 + Math.max(0, def)));
    return Math.max(1, Math.round(v));
  }
  function absorb(u, dmg) {
    if (u.shield > 0) {
      var a = Math.min(u.shield, dmg);
      u.shield -= a; dmg -= a;
      if (u.shield <= 0) { u.shield = 0; u.shieldT = 0; }
      return { dmg: Math.max(0, dmg), absorbed: a };
    }
    return { dmg: Math.max(0, dmg), absorbed: 0 };
  }

  /** 피해 적용 — 무적 → 받피해 증가 → 보호막 → 부활 → 반사 → 반격 */
  function hit(tU, tF, raw, o) {
    o = o || {};
    var out = o.out || [];
    if (!tU || tU.hp <= 0) return { dmg: 0, absorbed: 0 };
    if (tU.dodge > 0 && !o.noDodge) {
      tU.dodge -= 1;
      out.push({ t: ico('pickup') + ' <b>' + esc(tF.name) + '</b> 공격을 완전히 무시!', k: 'buff' });
      return { dmg: 0, absorbed: 0, dodged: true };
    }
    var inc = tU.vuln ? Math.round(raw * (1 + tU.vuln.p / 100)) : raw;
    var res = absorb(tU, inc);
    var fatal = res.dmg > 0 && tU.hp - res.dmg <= 0;
    if (fatal && (tU.dupe || 0) >= 6 && !tU.revived) {
      tU.revived = true;
      tU.shield = 0; tU.shieldT = 0;
      tU.hp = Math.max(1, Math.round(tU.maxHp * 0.15));
      tU.sp = Math.min(100, 50);
      out.push({ t: ico('orb') + ' <b>' + esc(tF.name) + '</b> +6강 불사 부활! (HP 15% · 기 50)', k: 'buff' });
      return { dmg: res.dmg, absorbed: res.absorbed, revived: true };
    }
    tU.hp = Math.max(0, tU.hp - res.dmg);

    /* ⭐ 한정 SSS+ 특급 — 피해 반사 */
    var pd = B.perkData(tF.cardId) || {};
    if (pd.reflect && res.dmg > 0 && o.attackerU && o.attackerU.hp > 0) {
      var rf = Math.max(1, Math.round(res.dmg * pd.reflect));
      o.attackerU.hp = Math.max(0, o.attackerU.hp - rf);
      out.push({ t: ico('pickup') + ' <b>' + esc(tF.name) + '</b> 피해 반사 — <b>' + rf + '</b> 피해', k: 'crit' });
    }
    /* ↩️ 반격 태세 */
    if (tU.counter && tU.hp > 0 && res.dmg > 0 && !o.noCounter && o.attackerU && o.attackerU.hp > 0) {
      var cd = Math.max(1, Math.round(effAtk(tU, tF) * tU.counter.p / 100));
      hit(o.attackerU, o.attackerF, cd, { out: out, noCounter: true, noDodge: true });
      out.push({ t: ico('counter') + ' <b>' + esc(tF.name) + '</b> 반격 — <b>' + cd + '</b> 피해', k: 'crit' });
    }
    return res;
  }

  function tickUnit(u, f, out) {
    if (!u || u.hp <= 0) return;
    if (u.shieldT > 0) { u.shieldT -= 1; if (u.shieldT <= 0) { u.shield = 0; u.shieldT = 0; } }
    ['atkUp', 'defUp', 'weak', 'vuln', 'counter', 'defDown'].forEach(function (k) {
      if (u[k]) { u[k].t -= 1; if (u[k].t <= 0) u[k] = null; }
    });
    if (u.dots && u.dots.length) {
      var total = 0;
      u.dots.forEach(function (d) {
        var r = absorb(u, d.dmg);
        u.hp = Math.max(0, u.hp - r.dmg);
        total += r.dmg;
        d.turns -= 1;
      });
      u.dots = u.dots.filter(function (d) { return d.turns > 0; });
      if (total > 0) out.push({ t: ico('fire') + ' <b>' + esc(f.name) + '</b> 지속 피해 <b>' + total + '</b>', k: 'dot' });
    }
  }
  function dotText(k) { return k === 'burn' ? ico('fire') + ' 화상' : (k === 'bleed' ? ico('droplet') + ' 출혈' : ico('poison') + ' 중독'); }

  /**
   * 내 행동 확정 — 행동하는 쪽 클라이언트가 계산해 서버에 올립니다.
   * @return {{battle, logs, ended, turn, round}|null}
   */
  function resolveAction(duel, side, kind) {
    var battle = JSON.parse(JSON.stringify(duel.battle || {}));
    var opp = otherSide(side);
    var meF = duel[side], foeF = duel[opp];
    var self = battle[side], foe = battle[opp];
    if (!meF || !foeF || !self || !foe) return null;
    var logs = [];
    var add = function (t, k) { logs.push({ t: t, k: k || '' }); };
    var myName = esc(meF.nick || meF.id);
    var foeName = esc(foeF.nick || foeF.id);
    var out = [];
    var pb = meF.party || emptyPartyBonus();

    /* 내 턴 시작 — 지난 막기 만료 · 재정비 카운트 */
    if (self.guardCd > 0) self.guardCd -= 1;

    var sk = null, fx = null;
    if (kind === 'skill' && meF.skill) {
      var card = B.card(meF.cardId);
      sk = card ? B.skillOf(card, meF.enhance || 0) : null;
      fx = sk ? sk.fx : null;
      if (!sk || self.sp < sk.cost) return null;
    }

    if (kind === 'attack') {
      var guarded = foe.guarding;
      var dmg = rollDmg(effAtk(self, meF), effDef(foe));
      if (guarded) dmg = Math.max(1, Math.round(dmg * 0.45));
      self.sp = Math.min(100, self.sp + 14);
      add(ico('sword') + ' <b>' + myName + '</b> 공격!' + (guarded ? ' <i>(' + ico('shield') + ' 막기 중)</i>' : ''), 'dmg');
      var r = hit(foe, foeF, dmg, { out: out, attackerU: self, attackerF: meF });
      if (guarded) { foe.guarding = false; foe.guardCd = 1; }
      add((guarded ? ico('shield') + ' 막혔다! ' : ico('sword') + ' ') + '<b>' + r.dmg + '</b> 피해' + (r.absorbed ? ' (' + ico('shield') + ' ' + r.absorbed + ' 흡수)' : '') + ' · 기 +14', guarded ? 'block' : 'dmg');
      if (pb.followPct && foe.hp > 0) {
        var fd = Math.max(1, Math.round(effAtk(self, meF) * pb.followPct / 100));
        var fr = hit(foe, foeF, fd, { out: out, noDodge: true, attackerU: self, attackerF: meF });
        add(ico('target') + ' 섭딜 시너지 — 추격타 <b>' + fr.dmg + '</b> 피해', 'crit');
      }
      if (pb.defDownPct && foe.hp > 0) {
        foe.defDown = { p: Math.max(pb.defDownPct, foe.defDown ? foe.defDown.p : 0), t: 2 };
        add(ico('debuff') + ' 섭딜 시너지 — 상대 방어 -' + foe.defDown.p + '% (2턴)', 'buff');
      }
    } else if (kind === 'guard') {
      if (self.guardCd > 0) return null;
      self.guarding = true;
      self.guardCd = 1;
      self.sp = Math.min(100, self.sp + 10);
      add(ico('shield') + ' <b>' + myName + '</b> 막기 태세 — 다음 피해 50~60% 감소 · 기 +10', 'guard');
    } else if (kind === 'special') {
      if (self.sp < 100) return null;
      self.sp = 0;
      var pierce = foe.guarding;
      var sd = rollDmg(effAtk(self, meF) * 2.25, effDef(foe));
      if (pierce) sd = Math.round(sd * 1.18);
      add(ico('sparkle') + ' <b>' + myName + '</b> 필살기!' + (pierce ? ' <i>(방어 관통)</i>' : ''), 'crit');
      var sr = hit(foe, foeF, sd, { out: out, attackerU: self, attackerF: meF });
      if (pierce) { foe.guarding = false; foe.guardCd = 1; }
      add(ico('sparkle') + ' <b>' + sr.dmg + '</b> 피해!' + (sr.absorbed ? ' (' + ico('shield') + ' ' + sr.absorbed + ' 흡수)' : ''), 'crit');
      if (pb.followPct && foe.hp > 0) {
        var sd2 = Math.max(1, Math.round(effAtk(self, meF) * pb.followPct / 100));
        hit(foe, foeF, sd2, { out: out, noDodge: true, attackerU: self, attackerF: meF });
        add(ico('target') + ' 섭딜 시너지 — 추격타 <b>' + sd2 + '</b> 피해', 'crit');
      }
    } else if (kind === 'skill' && sk && fx) {
      self.sp = Math.max(0, self.sp - sk.cost);
      self.usedSkill = true;
      add(ico('swirl') + ' <b>' + myName + '</b> 「' + esc(sk.name) + '」 발동! <i>' + esc(sk.label) + '</i>', 'skill');
      var pp = B.perkData(meF.cardId) || {};
      if (fx.dmgPct) {
        var raw = effAtk(self, meF) * fx.dmgPct / 100;
        var dd = rollDmg(raw, effDef(foe));
        if (pp.crit) dd = Math.round(dd * 1.5);
        if (foe.guarding && !fx.pierce) dd = Math.max(1, Math.round(dd * 0.5));
        var kr = hit(foe, foeF, dd, { out: out, attackerU: self, attackerF: meF });
        if (fx.pierce) { foe.guarding = false; foe.guardCd = 1; }
        add((fx.pierce ? ico('dagger') + ' 방어를 뚫고 ' : ico('impact') + ' ') + '<b>' + kr.dmg + '</b> 피해!' + (kr.absorbed ? ' (' + ico('shield') + ' ' + kr.absorbed + ' 흡수)' : ''), (fx.pierce || pp.crit) ? 'crit' : 'dmg');
        if (fx.healFromDmg && kr.dmg > 0) {
          var healed = Math.round(kr.dmg * fx.healFromDmg);
          self.hp = Math.min(self.maxHp, self.hp + healed);
          add(ico('blood') + ' 흡혈 — <b>' + healed + '</b> HP 회복', 'heal');
        }
      }
      if (fx.healPct) {
        var b4 = self.hp;
        self.hp = Math.min(self.maxHp, self.hp + Math.round(self.maxHp * fx.healPct / 100));
        if (self.hp > b4) add(ico('heal') + ' 최대 HP의 ' + fx.healPct + '%인 <b>' + (self.hp - b4) + '</b> HP 회복', 'heal');
      }
      if (fx.shieldPct) {
        var sv = Math.max(1, Math.round(self.maxHp * fx.shieldPct / 100));
        self.shield += sv;
        self.shieldT = Math.max(self.shieldT || 0, fx.shieldTurns || 2);
        add(ico('shield') + ' 보호막 ' + sv + ' 생성 (' + self.shieldT + '턴)', 'shield');
      }
      if (fx.spGain) { self.sp = Math.min(100, self.sp + fx.spGain); add(ico('swirl') + ' 기 +' + fx.spGain, 'buff'); }
      if (fx.atkUp) { self.atkUp = { p: Math.max(fx.atkUp.p, self.atkUp ? self.atkUp.p : 0), t: fx.atkUp.turns }; add(ico('sword') + ' 내 공격력 +' + fx.atkUp.p + '% (' + fx.atkUp.turns + '턴)', 'buff'); }
      if (fx.defUp) { self.defUp = { p: Math.max(fx.defUp.p, self.defUp ? self.defUp.p : 0), t: fx.defUp.turns }; add(ico('wall') + ' 내 방어력 +' + fx.defUp.p + '% (' + fx.defUp.turns + '턴)', 'buff'); }
      if (fx.weak) { foe.weak = { p: Math.max(fx.weak.p, foe.weak ? foe.weak.p : 0), t: fx.weak.turns }; add(ico('debuff') + ' 상대 공격력 -' + fx.weak.p + '% (' + fx.weak.turns + '턴)', 'buff'); }
      if (fx.vuln) { foe.vuln = { p: Math.max(fx.vuln.p, foe.vuln ? foe.vuln.p : 0), t: fx.vuln.turns }; add(ico('target') + ' 상대가 받는 피해 +' + fx.vuln.p + '%', 'dmg'); }
      if (fx.counter) { self.counter = { p: fx.counter.p, t: fx.counter.turns }; add(ico('counter') + ' 반격 태세 (' + fx.counter.turns + '턴 · ' + fx.counter.p + '%)', 'counter'); }
      if (fx.dot && foe.hp > 0) {
        var per = fx.dot.maxHp
          ? Math.max(1, Math.round(foe.maxHp * fx.dot.p / 100))
          : Math.max(1, Math.round(effAtk(self, meF) * fx.dot.p / 100));
        foe.dots = foe.dots || [];
        foe.dots.push({ k: fx.dot.k, dmg: per, turns: Math.max(1, fx.dot.turns || 1) });
        add(dotText(fx.dot.k) + ' ' + fx.dot.turns + '턴 부여 (턴당 ' + per + ')', 'dot');
      }
      var ignoreNext = pp.ignoreNext || (meF.dupe || 0) >= 2;
      if (ignoreNext) { self.dodge = Math.max(self.dodge || 0, 1); add(ico('pickup') + ' 스킬 후 무적 — 다음 공격 1회 완전 무시', 'buff'); }
    } else {
      return null;
    }

    /* ✨ +4강 — 매 턴 추격 */
    if ((self.dupe || 0) >= 4 && self.hp > 0) {
      var h4 = Math.max(1, Math.round(self.maxHp * 0.06));
      var before4 = self.hp;
      self.hp = Math.min(self.maxHp, self.hp + h4);
      if (self.hp > before4) add(ico('sparkle') + ' +4강 — HP <b>' + (self.hp - before4) + '</b> 회복', 'heal');
      if (foe.hp > 0) {
        var d4 = Math.max(1, Math.round(effAtk(self, meF) * 0.12));
        foe.hp = Math.max(0, foe.hp - d4);
        add(ico('sparkle') + ' +4강 — 추격 <b>' + d4 + '</b> 피해', 'dmg');
      }
    }
    /* 💚 힐러 시너지 */
    if (pb.healPct && self.hp > 0) {
      var bh = self.hp;
      self.hp = Math.min(self.maxHp, self.hp + Math.round(self.maxHp * pb.healPct / 100));
      if (self.hp > bh) add(ico('heal') + ' 힐러 시너지 — HP <b>' + (self.hp - bh) + '</b> 회복', 'heal');
    }
    /* ✨ 서포터 시너지 — 매 턴 기 충전 */
    if (pb.spPerTurn) { self.sp = Math.min(100, self.sp + pb.spPerTurn); add(ico('sparkle') + ' 서포터 시너지 — 기 +' + pb.spPerTurn, 'buff'); }

    /* 턴 종료 — 도트 · 지속 효과 */
    tickUnit(foe, foeF, out);
    tickUnit(self, meF, out);
    out.forEach(function (o) { add(o.t, o.k); });

    var ended = null;
    if (foe.hp <= 0 && self.hp <= 0) ended = { winner: opp };
    else if (foe.hp <= 0) ended = { winner: side };
    else if (self.hp <= 0) ended = { winner: opp };

    return {
      battle: battle, logs: logs, ended: ended,
      turn: ended ? duel.turn : opp,
      round: side === 'guest' ? (Number(duel.round) || 1) + 1 : (Number(duel.round) || 1)
    };
  }

  /* ── 공통 UI ─────────────────────────────────────────────────────────── */
  function openScreen(id, title, render) {
    P.mounted = true;
    B.openModal(id, title, function (el) { body = el; render(el); });
  }
  function headHtml(title, sub) {
    return '<div class="pv-head"><h3>' + title + '</h3><p>' + sub + '</p></div>';
  }
  function fighterHtml(f, opts) {
    opts = opts || {};
    if (!f) return '<div class="pv-fighter is-empty"><span class="pv-f-empty">' + (opts.empty || '카드 선택 대기 중…') + '</span></div>';
    var md = f.position && window.GachaParty ? GachaParty.meta(f.position) : null;
    return '<div class="pv-fighter' + (opts.cls ? ' ' + opts.cls : '') + '">' +
      '<span class="pv-f-art" data-art="' + esc(f.cardId) + '"></span>' +
      '<div class="pv-f-info">' +
        '<div class="pv-f-name"><b>' + esc(f.nick || f.id) + (B.ncTitleBadge ? ' ' + B.ncTitleBadge(f.id, f.nick) : '') + '</b><span class="pv-f-card">' + esc(f.name) + '</span>' +
          '<span class="pv-f-grade ' + B.gradeClass(f.grade) + '">' + esc(gl(f.grade)) + '</span>' +
          (f.enhance ? '<span class="pv-f-enh">' + ico('bolt') + '+' + f.enhance + '</span>' : '') + '</div>' +
        '<div class="pv-f-stats"><span>' + ico('heart') + ' ' + fmt(f.hp) + '</span><span>' + ico('sword') + ' ' + fmt(f.atk) + '</span><span>' + ico('shield') + ' ' + fmt(f.def) + '</span>' +
          '<span>' + ico('slider') + ' Lv.' + (f.level || 1) + '</span>' +
          (md ? '<span class="pv-f-pos">' + md.icon + ' ' + md.name + '</span>' : '') + '</div>' +
        (f.sup ? '<div class="pv-f-sup">' + ico('warp') + ' ' + esc(f.sup.name) + '</div>' : '') +
        (f.skill ? '<div class="pv-f-skill">' + pvSkillIco(f.skill) + ' ' + esc(f.skill.name) + ' <i>기 ' + f.skill.cost + '</i></div>' : '') +
        (f.perk ? '<div class="pv-f-perk">' + (f.perk.icon || ico('pickup')) + ' ' + esc(f.perk.name) + '</div>' : '') +
      '</div>' +
    '</div>';
  }
  function fillArt() {
    qa('[data-art]').forEach(function (host) {
      var id = host.getAttribute('data-art');
      var c = B.card(id);
      if (!c) return;
      host.innerHTML = '';
      host.appendChild(B.buildCard(c, { enhance: B.enhLevel(id) }));
    });
  }
  function ownedCards() {
    var owned = B.state.owned || {};
    return (B.pool() || []).filter(function (c) { return c && !c.deleted && owned[c.id]; })
      .sort(function (a, b) { return B.rank(b.grade) - B.rank(a.grade) || (owned[b.id] || 0) - (owned[a.id] || 0); });
  }
  function pickGridHtml() {
    var list = ownedCards();
    return list.length ? list.map(function (c) {
      var enh = B.enhLevel(c.id);
      var sk = B.skillOf(c, enh);
      var md = window.GachaParty ? GachaParty.meta(GachaParty.of(c)) : null;
      return '<button class="pick-item' + (c.id === P.pickCard ? ' is-on' : '') + '" data-pick="' + esc(c.id) + '" type="button" style="--g:' + B.META[c.grade].color + '">' +
        '<span class="pick-art" data-art="' + esc(c.id) + '"></span>' +
        '<b class="pick-name">' + esc(c.name) + '</b>' +
        '<i class="pick-lv">' + esc(gl(c.grade)) + ' · Lv.' + Math.max(1, Math.min(10, (B.state.owned[c.id] || 1))) + (enh ? ' · ' + ico('bolt') + '+' + enh : '') + '</i>' +
        (sk ? '<span class="pick-skill">' + sk.icon + ' ' + esc(sk.name) + '</span>' : '') +
        (md ? '<span class="pv-pick-pos">' + md.icon + ' ' + md.name + '</span>' : '') +
        '</button>';
    }).join('') : '<p class="empty-note">출전할 카드가 없어요. 뽑기로 카드를 먼저 모아 주세요!</p>';
  }
  function defaultPick() {
    var list = ownedCards();
    if (!list.length) return null;
    var party = window.GachaParty ? GachaParty.ids(B.state) : [];
    if (party[0] && (B.state.owned || {})[party[0]] && B.card(party[0])) return party[0];
    return list[0].id;
  }

  /* ⚡ 타격 이펙트 · 섬광 · 흔들림 — transform/opacity 만 쓰는 가벼운 연출 */
  function hitFx(target, kind) {
    if (!target) return;
    var el = document.createElement('span');
    el.className = 'pkb-fx-el fx-' + (kind || 'burst');
    target.appendChild(el);
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 800);
  }
  function flashStage(hard) {
    var st = q('#pvStage');
    if (!st) return;
    st.classList.remove('is-flash', 'is-flash-hard');
    void st.offsetWidth;
    st.classList.add(hard ? 'is-flash-hard' : 'is-flash');
    setTimeout(function () { if (st) st.classList.remove('is-flash', 'is-flash-hard'); }, 540);
  }
  function quakeStage() {
    var st = q('#pvStage');
    if (!st) return;
    st.classList.remove('is-quake');
    void st.offsetWidth;
    st.classList.add('is-quake');
    setTimeout(function () { if (st) st.classList.remove('is-quake'); }, 480);
  }
  /** 친구 대전 중에도 모달을 크게 — 카드 배틀과 똑같은 포켓몬식 스테이지 */
  function setBattleModal(on) {
    var el = body && body.closest ? body.closest('.modal') : null;
    if (el) el.classList.toggle('is-battle', !!on);
  }

  /* ── ① 대결 신청 — 내 출전 카드 선택 ─────────────────────────────────── */
  function start(friend, opts) {
    if (!friend || !friend.id) return;
    var me = B.me();
    if (!me) { B.toast('로그인이 필요해요.', 'warn'); return; }
    P.me = { id: me.id, nick: me.nick || me.id };
    P.friend = { id: friend.id, nick: friend.nick || friend.id };
    P.side = 'host';
    P.duel = null;
    P.mode = 'pick';
    P.pickCard = defaultPick();
    P.shownResult = null;
    P.revenge = !!(opts && opts.revenge);
    openScreen('pvp', ico('sword') + (P.revenge ? ' 🥊 복수전 신청' : ' 친구 대결 신청'), renderPick);
  }

  function renderPick(el) {
    var f = P.friend || {};
    var list = ownedCards();
    var f2 = P.pickCard ? fighterOf(P.pickCard) : null;
    var pb = window.GachaParty ? GachaParty.bonus(B.state, B) : null;
    var note = (pb && pb.count > 1 && f2 && window.GachaParty.ids(B.state).indexOf(f2.cardId) >= 0)
      ? '<p class="pv-note">' + ico('users') + ' 파티 시너지 적용 — ' + [pb.atkPct ? '피해 +' + pb.atkPct + '%' : '', pb.followPct ? '추격타 +' + pb.followPct + '%' : '', pb.spStart ? '기 +' + pb.spStart : '', pb.healPct ? '회복 ' + pb.healPct + '%' : ''].filter(Boolean).join(' · ') + '</p>'
      : '';
    el.innerHTML = headHtml(ico('sword') + ' @' + esc(f.id) + ' 님에게 ' + (P.revenge ? '🥊 복수전 신청' : '대결 신청'),
      (P.revenge ? '🥊 방금 패배를 갚아 줄 카드를 1장 고르세요. ' : '출전할 카드를 1장 고르세요. ') + '<b>강화 레벨 · 고유 스킬 · ASTRA 중첩 해금 · 장비</b>까지 그대로 반영돼요.') +
      (f2 ? fighterHtml(f2, { cls: 'is-me' }) : '') + note +
      '<p class="bt-pick-sub">내 출전 카드 <span>(' + list.length + '종 보유)</span></p>' +
      '<div class="pick-grid pv-pickgrid">' + pickGridHtml() + '</div>' +
      '<div class="pv-row">' +
        '<button class="solid-btn' + (P.revenge ? ' pv-revenge' : '') + '" id="pvSend" type="button"' + (f2 ? '' : ' disabled') + '>' + (P.revenge ? '🥊 바로 복수전 신청 보내기' : ico('sword') + ' 대결 신청 보내기') + '</button>' +
        '<button class="ghost-btn" id="pvCancel" type="button">취소</button>' +
      '</div>' +
      '<p class="pv-tip">상대가 수락하면 상대도 자기 카드를 고르고 바로 ' + (P.revenge ? '복수전' : '배틀') + '이 시작돼요 · 승리 <b>+60 은하옥</b> · 참가 <b>+15 은하옥</b></p>';
    fillArt();
    qa('[data-pick]').forEach(function (b) {
      b.addEventListener('click', function () { P.pickCard = b.getAttribute('data-pick'); renderPick(el); });
    });
    var sendBtn = q('#pvSend');
    if (sendBtn) sendBtn.addEventListener('click', function () { createDuel(sendBtn); });
    var cancel = q('#pvCancel');
    if (cancel) cancel.addEventListener('click', function () { B.closeModal(); });
  }

  function createDuel(btn) {
    if (!P.pickCard) { B.toast('출전 카드를 선택해 주세요.', 'warn'); return; }
    var meF = fighterOf(P.pickCard);
    if (!meF) { B.toast('그 카드는 출전할 수 없어요.', 'warn'); return; }
    if (btn) { btn.disabled = true; btn.textContent = '신청 중…'; }
    var id = newId();
    var rev = !!P.revenge;
    var duel = {
      id: id, created: Date.now(), updated: Date.now(), status: 'pending',
      hostId: P.me.id, hostNick: P.me.nick,
      guestId: P.friend.id, guestNick: P.friend.nick || P.friend.id,
      host: meF, guest: null,
      rev: rev,
      turn: 'host', round: 1, seq: 1,
      battle: null,
      log: [{ n: 1, t: (rev ? '🥊 <b>' + esc(P.me.nick) + '</b> 님이 복수전을 신청했어요 — 수락을 기다리는 중…' : ico('send') + ' <b>' + esc(P.me.nick) + '</b> 님이 대결을 신청했어요 — 수락을 기다리는 중…'), k: 'wait' }],
      logN: 1,
      last: { seq: 1, by: 'host', kind: 'invite' }
    };
    P.duel = duel; P.side = 'host'; P.seq = 1; P.logN = 1;
    put(ROOT + '/' + id, duel)
      .then(function () { return put(INBOX + '/' + P.friend.id + '/' + id, { duelId: id, hostId: P.me.id, hostNick: P.me.nick, t: Date.now() }); })
      .then(function () {
        P.mode = 'wait';
        renderWait();
        startDuelPoll();
        B.logActivity('social', (rev ? '🥊 @' : '⚔️ @') + P.friend.id + ' 님에게 ' + (rev ? '복수전' : '친구 대결') + ' 신청 (' + gl(meF.grade) + ' ' + meF.name + ')',
          { target: '@' + P.friend.id, card: meF.name, grade: meF.grade, revenge: rev });
        B.toast('대결 신청을 보냈어요! 상대의 수락을 기다리는 중…', 'gold');
      }, function (err) {
        if (btn) { btn.disabled = false; niText(btn, P.revenge ? '🥊 바로 복수전 신청 보내기' : '⚔️ 대결 신청 보내기'); }
        B.toast('신청을 보내지 못했어요. 잠시 후 다시 시도해 주세요.', 'warn');
        console.warn('pvp create failed', err);
      });
  }

  /* ── ② 신청 대기 ─────────────────────────────────────────────────────── */
  function renderWait() {
    openScreen('pvp', ico('hourglass') + ' 대결 수락 대기', function (el) {
      var d = P.duel || {};
      el.innerHTML = headHtml(ico('hourglass') + (d.rev ? ' 🥊 복수전 신청 — 수락을 기다리는 중…' : ' 수락을 기다리는 중…'),
        '@' + esc(d.guestId || '') + ' 님이 수락하면 바로 ' + (d.rev ? '복수전' : '배틀') + '이 시작돼요.') +
        fighterHtml(d.host, { cls: 'is-me' }) +
        '<div class="pv-wait"><span class="pv-spin" aria-hidden="true"></span>' +
        '<p>상대 화면에 <b>초대 알림</b>이 떴어요 — 잠시만 기다려 주세요.</p>' +
        '<p class="pv-wait-sub">거절하거나 15분 안에 응답이 없으면 자동으로 취소돼요.</p></div>' +
        '<div class="pv-row"><button class="ghost-btn" id="pvWithdraw" type="button">신청 취소</button></div>';
      fillArt();
      var w = q('#pvWithdraw');
      if (w) w.addEventListener('click', function () { withdraw(); });
    });
  }

  function withdraw() {
    var d = P.duel;
    if (!d) return;
    patch(ROOT + '/' + d.id, { status: 'canceled', updated: Date.now() })
      .catch(function () {})
      .then(function () { return del(INBOX + '/' + d.guestId + '/' + d.id).catch(function () {}); })
      .then(function () {
        stopDuelPoll();
        P.duel = null;
        B.toast('대결 신청을 취소했어요.');
        B.closeModal();
      });
  }

  /* ── ③ 초대 수신 ─────────────────────────────────────────────────────── */
  /* ⚡ v208 — 초대함 폴링 절전: 친구·대결·접속자 창이 열려 있거나 대결 화면일 때만 2.5초,
   *  그 밖의 유휴 화면에서는 ~5초(틱 2회 중 1회), 실패하면 지수 백오프(+지터)로 더 쉽니다. */
  var inboxPollFast = false;
  function inboxFast() {
    if (P.mounted) return true;
    try {
      var mr = document.getElementById('modalRoot');
      if (mr && !mr.hidden) {
        var t = document.getElementById('modalTitle');
        var tx = t ? String(t.textContent || '') : '';
        if (tx.indexOf('친구') >= 0 || tx.indexOf('대결') >= 0 || tx.indexOf('접속자') >= 0) return true;
      }
    } catch (e) {}
    return false;
  }
  function pollInbox(force) {
    if (!B || !B.me() || P.inboxBusy) return;
    if (document.visibilityState === 'hidden') return;
    if (!force && P.inboxNextAt && Date.now() < P.inboxNextAt) return;
    if (force) P.inboxNextAt = 0;
    var me = B.me().id;
    P.inboxBusy = true;
    get(INBOX + '/' + me).then(function (map) {
      P.inboxBusy = false;
      P.inboxFail = 0;
      inboxPollFast = inboxFast();
      P.inboxNextAt = inboxPollFast ? 0 : (Date.now() + POLL_INBOX + 120);
      var arr = Object.keys(map || {}).map(function (k) { return map[k] || {}; })
        .filter(function (x) { return x && x.duelId && Date.now() - (x.t || 0) < INVITE_TTL; })
        .sort(function (a, b) { return (b.t || 0) - (a.t || 0); });
      updateBadge(arr.length);
      if (!arr.length) return;
      /* 🛡️ 전투(모달 is-battle) 중에는 끊지 않고 — 전투가 끝난 뒤에 다시 확인해서 띄웁니다 */
      var battleBusy = false;
      try {
        var mr = document.getElementById('modalRoot');
        var mm = mr && !mr.hidden ? mr.querySelector('.modal') : null;
        battleBusy = !!(mm && mm.classList.contains('is-battle'));
      } catch (e) {}
      if (battleBusy) return;
      /* 가장 최근 초대부터 — 이미 처리(수락/거절)된 항목이 맨 위에 남아 있으면 정리하고 다음을 봅니다 */
      var tried = 0;
      (function next() {
        if (tried >= arr.length || P.mounted) return;
        var top = arr[tried++];
        if (!top || P.seen[top.duelId]) return next();
        var dis = Number(P.dismissed[top.duelId] || 0);
        if (dis && Date.now() - dis < 45000) return next();       // 닫은 직후 45초 동안은 조용히 (배지는 유지)
        get(ROOT + '/' + top.duelId).then(function (duel) {
          if (!duel || duel.status !== 'pending' || duel.guestId !== me || duel.hostId === me) { cleanupInvite(top); return next(); }
          if (Date.now() - (duel.created || 0) > INVITE_TTL) { cleanupInvite(top); return next(); }
          if (P.mounted) return;                                     // 그새 다른 화면이 열렸으면 다음 폴링에
          P.seen[top.duelId] = 1;
          if (!P.notified[top.duelId]) {
            P.notified[top.duelId] = 1;
            B.toast('⚔️ @' + (duel.hostNick || duel.hostId) + ' 님의 대결 초대! 수락하면 바로 배틀이 시작돼요.', 'gold');
            try { if (window.Sound && window.Sound.ui) window.Sound.ui('gold'); } catch (e) {}
          }
          showInvite(duel);
        }, function () { next(); });
      })();
    }, function () {
      P.inboxBusy = false;
      P.inboxFail = Math.min(4, (P.inboxFail || 0) + 1);
      P.inboxNextAt = Date.now() + Math.round(Math.min(60000, POLL_INBOX * Math.pow(2, P.inboxFail)) * (0.8 + Math.random() * 0.4));
    });
  }
  function cleanupInvite(ptr) {
    if (!ptr || !ptr.duelId) return;
    var me = B.me();
    if (!me) return;
    del(INBOX + '/' + me.id + '/' + ptr.duelId).catch(function () {});
    get(ROOT + '/' + ptr.duelId).then(function (d) {
      if (d && d.status === 'pending') patch(ROOT + '/' + ptr.duelId, { status: 'canceled' }).catch(function () {});
    }).catch(function () {});
  }
  function updateBadge(n) {
    var dot = document.getElementById('pvpDot');
    if (!dot) return;
    dot.hidden = !n;
    dot.textContent = n > 9 ? '9+' : String(n);
    dot.title = n ? '받은 1:1 대결 초대 ' + n + '개' : '';
  }

  function showInvite(duel) {
    if (!duel || !duel.id) return;
    P.invite = duel;
    P.side = 'guest';
    var me = B.me();
    if (!me) return;
    P.me = { id: me.id, nick: me.nick || me.id };
    openScreen('pvp', ico('sword') + (duel.rev ? ' 🥊 복수전 신청' : ' 대결 초대'), function (el) {
      el.innerHTML = headHtml((duel.rev ? '🥊 ' : ico('sword') + ' ') + '@' + esc(duel.hostNick || duel.hostId) + (duel.rev ? ' 님의 복수전 신청!' : ' 님의 대결 초대!'),
        '수락하면 내 출전 카드를 고르고 바로 1:1 ' + (duel.rev ? '복수전' : '배틀') + '이 시작돼요.') +
        fighterHtml(duel.host, { cls: 'is-foe' }) +
        '<div class="pv-invite-meta"><span>' + ico('trophy') + ' 승리 +' + REWARD.win + ' 은하옥</span><span>' + ico('pass') + ' 참가 +' + REWARD.lose + ' 은하옥</span></div>' +
        '<div class="pv-row">' +
          '<button class="solid-btn" id="pvAccept" type="button">' + ico('check') + ' 수락하고 카드 선택</button>' +
          '<button class="ghost-btn" id="pvDecline" type="button">거절</button>' +
        '</div>';
      fillArt();
      var a = q('#pvAccept');
      if (a) a.addEventListener('click', function () {
        P.duel = duel;
        P.friend = { id: duel.hostId, nick: duel.hostNick };
        P.pickCard = defaultPick();
        P.mode = 'pick';
        P.invite = null;
        delete P.dismissed[duel.id];
        renderAcceptPick();
      });
      var d = q('#pvDecline');
      if (d) d.addEventListener('click', function () { decline(duel); });
    });
  }

  function decline(duel) {
    if (duel && duel.id) { delete P.dismissed[duel.id]; P.seen[duel.id] = 1; }
    patch(ROOT + '/' + duel.id, { status: 'declined', updated: Date.now() })
      .catch(function () {})
      .then(function () { return del(INBOX + '/' + duel.guestId + '/' + duel.id).catch(function () {}); })
      .then(function () {
        updateBadge(0);
        B.toast('대결 초대를 거절했어요.');
        B.closeModal();
      });
  }

  /* ── ④ 수락 후 카드 선택 → 배틀 시작 ────────────────────────────────── */
  function renderAcceptPick() {
    openScreen('pvp', ico('sword') + ' 출전 카드 선택', function (el) {
      var list = ownedCards();
      var f2 = P.pickCard ? fighterOf(P.pickCard) : null;
      el.innerHTML = headHtml(ico('sword') + ' 내 출전 카드 선택',
        '상대 <b>' + esc(P.duel && P.duel.host ? P.duel.host.name : '') + '</b> 와(과) 싸울 카드를 고르세요.') +
        fighterHtml(P.duel ? P.duel.host : null, { cls: 'is-foe' }) +
        (f2 ? fighterHtml(f2, { cls: 'is-me' }) : '') +
        '<p class="bt-pick-sub">출전 카드 <span>(' + list.length + '종 보유)</span></p>' +
        '<div class="pick-grid pv-pickgrid">' + pickGridHtml() + '</div>' +
        '<div class="pv-row">' +
          '<button class="solid-btn" id="pvStart" type="button"' + (f2 ? '' : ' disabled') + '>' + ico('sword') + ' 전투 시작!</button>' +
          '<button class="ghost-btn" id="pvBack" type="button">거절</button>' +
        '</div>';
      fillArt();
      qa('[data-pick]').forEach(function (b) {
        b.addEventListener('click', function () { P.pickCard = b.getAttribute('data-pick'); renderAcceptPick(); });
      });
      var st = q('#pvStart');
      if (st) st.addEventListener('click', function () { acceptAndStart(st); });
      var bk = q('#pvBack');
      if (bk) bk.addEventListener('click', function () { decline(P.duel); });
    });
  }

  function acceptAndStart(btn) {
    var d = P.duel;
    if (!d || !P.pickCard) return;
    var guest = fighterOf(P.pickCard);
    if (!guest) return;
    if (btn) { btn.disabled = true; btn.textContent = '전투 준비 중…'; }
    var battle = { host: runtimeOf(d.host), guest: runtimeOf(guest) };
    /* 🎡 선공 결정 — 수락한 쪽이 한 번 뽑아 duel.first 에 기록 → 양쪽이 같은 결과로 연출·턴 진행 */
    var first = Math.random() < 0.5 ? 'host' : 'guest';
    var firstNick = first === 'host' ? d.hostNick : P.me.nick;
    var upd = {
      guest: guest, status: 'battle', turn: first, first: first, round: 1, seq: 2,
      battle: battle, updated: Date.now(),
      log: [{ n: 2, t: ico('sword') + ' <b>' + esc(d.hostNick) + '</b> vs <b>' + esc(P.me.nick) + '</b> — ' + ico('sparkle') + ' 선공: <b>' + esc(firstNick) + '</b>', k: 'start' }],
      logN: 2,
      last: { seq: 2, by: 'guest', kind: 'start' }
    };
    patch(ROOT + '/' + d.id, upd)
      .then(function () { return del(INBOX + '/' + P.me.id + '/' + d.id).catch(function () {}); })
      .then(function () {
        delete P.dismissed[d.id];
        P.invite = null;
        P.duel = Object.assign({}, d, upd);
        P.side = 'guest'; P.seq = 2; P.logN = 2; P.mode = 'battle';
        renderBattle();
        startDuelPoll();
        bumpPresence();
        B.logActivity('social', '⚔️ @' + d.hostId + ' 님과 친구 대결 시작 (' + gl(guest.grade) + ' ' + guest.name + ')',
          { target: '@' + d.hostId, card: guest.name, grade: guest.grade });
        B.toast(first === 'guest' ? '배틀 시작! 내 턴이에요.' : '배틀 시작! 상대 턴이에요.', 'gold');
      }, function () {
        if (btn) { btn.disabled = false; niText(btn, '⚔️ 전투 시작!'); }
        B.toast('배틀을 시작하지 못했어요. 잠시 후 다시 시도해 주세요.', 'warn');
      });
  }

  /* ── ⑤ 배틀 화면 ─────────────────────────────────────────────────────── */
  function myTurn() { return !!(P.duel && P.duel.status === 'battle' && P.duel.turn === P.side); }
  function rt(side) { return P.duel && P.duel.battle ? (P.duel.battle[side] || {}) : {}; }
  function myF() { return P.duel ? P.duel[P.side] : null; }
  function foeF() { return P.duel ? P.duel[otherSide(P.side)] : null; }

  function statusChips(u) {
    if (!u) return '';
    var out = '';
    if (u.shield > 0) out += '<span class="tb-chip shield">' + ico('shield') + u.shield + (u.shieldT && u.shieldT < 90 ? '·' + u.shieldT : '') + '</span>';
    if (u.guarding) out += '<span class="tb-chip guard">' + ico('shield') + ' 막기</span>';
    else if (u.guardCd > 0) out += '<span class="tb-chip muted">' + ico('hourglass') + ' 재정비 ' + u.guardCd + '</span>';
    if (u.dodge > 0) out += '<span class="tb-chip buff">' + ico('pickup') + ' 무시 ' + u.dodge + '</span>';
    if (u.atkUp) out += '<span class="tb-chip buff">' + ico('sword') + '+' + u.atkUp.p + '%·' + u.atkUp.t + '</span>';
    if (u.defUp) out += '<span class="tb-chip buff">' + ico('wall') + '+' + u.defUp.p + '%·' + u.defUp.t + '</span>';
    if (u.defDown) out += '<span class="tb-chip debuff">' + ico('wall') + '-' + u.defDown.p + '%</span>';
    if (u.weak) out += '<span class="tb-chip debuff">' + ico('debuff') + '-' + u.weak.p + '%·' + u.weak.t + '</span>';
    if (u.vuln) out += '<span class="tb-chip debuff">' + ico('target') + '+' + u.vuln.p + '%·' + u.vuln.t + '</span>';
    if (u.counter) out += '<span class="tb-chip counter">' + ico('counter') + u.counter.p + '%·' + u.counter.t + '</span>';
    (u.dots || []).forEach(function (d) {
      var ic = d.k === 'burn' ? ico('fire') : (d.k === 'bleed' ? ico('droplet') : ico('poison'));
      out += '<span class="tb-chip dot">' + ic + d.dmg + '·' + d.turns + '</span>';
    });
    return out;
  }

  function renderBattle() {
    openScreen('pvp', ico('sword') + ' 친구 대결', function (el) {
      if (!P.duel) { el.innerHTML = '<p class="empty-note">대결 정보를 불러오지 못했어요.</p>'; return; }
      setBattleModal(true);
      var mine = myF(), theirs = foeF();
      var md = (mine && window.GachaParty) ? GachaParty.meta(mine.position || 'dealer') : null;
      el.innerHTML =
        '<div class="pkb pkb-duel" id="pvArena">' +
          '<div class="pkb-bar">' +
            '<span class="pv-turn" id="pvTurn">' + (myTurn() ? ico('online') + ' 내 턴' : ico('hourglass') + ' 상대 턴') + '</span>' +
            '<span class="pv-round">라운드 <b id="pvRound">' + (P.duel.round || 1) + '</b></span>' +
            '<span class="pv-reward">' + ico('trophy') + '+' + REWARD.win + ' · ' + ico('pass') + '+' + REWARD.lose + '</span>' +
            '<span class="pkb-bar-gap"></span>' +
            '<button class="pkb-auto" id="pvAuto" type="button" disabled title="친구 대전에서는 자동전투를 쓸 수 없어요">' +
              '<i>AUTO</i><em>친구 대전 불가</em></button>' +
            '<button class="tb-quit" id="pvLeave" type="button">나가기</button>' +
          '</div>' +
          '<div class="pkb-stage" id="pvStage">' +
            '<div class="pkb-foehud" id="pvFoeHud"></div>' +
            '<div class="pkb-foezone">' +
              '<div class="pkb-foes" id="pvFoeSide">' +
                '<div class="pkb-hero" id="pvFoeHero">' +
                  '<span class="pkb-hero-card" data-art="' + esc(theirs ? theirs.cardId : '') + '"></span>' +
                  '<span class="pkb-hero-plate">' + esc(theirs ? (theirs.nick || theirs.id) : '상대') + (theirs && B.ncTitleBadge ? ' ' + B.ncTitleBadge(theirs.id, theirs.nick) : '') + '</span>' +
                '</div>' +
              '</div>' +
              '<span class="pkb-platform foe" aria-hidden="true"></span>' +
            '</div>' +
            '<div class="pkb-allyzone">' +
              '<div class="pkb-active" id="pvMeSide">' +
                '<div class="pkb-hero" id="pvMeHero">' +
                  '<span class="pkb-hero-card" data-art="' + esc(mine ? mine.cardId : '') + '"></span>' +
                  '<span class="pkb-hero-plate">' + esc(mine ? (mine.nick || mine.id) : '나') + (mine && B.ncTitleBadge ? ' ' + B.ncTitleBadge(mine.id, mine.nick) : '') + '</span>' +
                '</div>' +
              '</div>' +
              '<span class="pkb-platform ally" aria-hidden="true"></span>' +
            '</div>' +
            '<div class="pkb-allyhud" id="pvMeHud">' +
              '<div class="pkb-hud ally">' +
                '<div class="pkb-hud-head"><b>' + esc(mine ? mine.name : '내 카드') + '</b>' +
                  '<span class="pkb-hud-lv">' + (md ? md.icon + ' ' + md.name + ' · ' : '') + esc(mine ? gl(mine.grade) : '') + '</span></div>' +
                '<div class="pkb-hpbar"><i id="pvMeHp" style="width:0%"></i></div>' +
                '<div class="pkb-hp-num"><b id="pvMeHpNow">0</b><span id="pvMeHpTxt">/ 0</span></div>' +
                '<div class="pkb-sp-row"><span class="pkb-spbar"><i id="pvMeSp" style="width:0%"></i></span>' +
                  '<em class="pkb-sp-txt" id="pvMeSpTxt">기 0%</em></div>' +
                '<div class="pkb-hud-chips" id="pvMeChips"></div>' +
                (mine && mine.skill ? '<p class="pkb-act-hint"><b>' + pvSkillIco(mine.skill) + ' ' + esc(mine.skill.name) + '</b> 기 ' + mine.skill.cost + ' 소모</p>' : '') +
              '</div>' +
            '</div>' +
            '<div class="tb-banner" id="pvBanner"></div>' +
          '</div>' +
          '<div class="pkb-footer">' +
            '<div class="pkb-dialog">' +
              '<span class="pkb-dlg-who" id="pvWho">' + ico('sword') + ' 친구 대결</span>' +
              '<div class="tb-logbox" id="pvLog"></div>' +
            '</div>' +
            '<div class="pkb-pad">' +
              '<button class="pkb-key atk" id="pvAtk" type="button">' + ico('sword') + ' 공격<small>피해 + 기 +14</small></button>' +
              '<button class="pkb-key guard" id="pvGuard" type="button">' + ico('shield') + ' 막기<small>피해 50~60% 감소</small></button>' +
              '<button class="pkb-key skill" id="pvSkill" type="button" disabled>' + ico('swirl') + ' 스킬</button>' +
              '<button class="pkb-key sp" id="pvSp" type="button" disabled>' + ico('sparkle') + ' 필살기</button>' +
            '</div>' +
          '</div>' +
        '<div class="tb-over" id="pvOver" hidden></div>' +
        '</div>';
      fillArt();
      q('#pvAtk').addEventListener('click', function () { act('attack'); });
      q('#pvGuard').addEventListener('click', function () { act('guard'); });
      q('#pvSkill').addEventListener('click', function () { act('skill'); });
      q('#pvSp').addEventListener('click', function () { act('special'); });
      q('#pvLeave').addEventListener('click', function () { leaveBattle(); });
      renderLogs(true);
      refreshBattle();
      /* 🎡 선공 룰렛 — 대결마다 한 번, 저장된 first 결과로 양쪽이 같은 연출 */
      playFirstRoulette();
    });
  }

  /** 🎡 선공 룰렛 — 수락한 쪽이 정해 둔 first 를 그대로 연출 (양쪽 화면 동일) */
  function playFirstRoulette() {
    if (!P.duel || P.duel.status !== 'battle') return;
    var key = P.duel.id + ':' + String(P.duel.seq || 0);
    if (P.rrlShownFor === key) return;
    P.rrlShownFor = key;
    var first = P.duel.first === 'guest' ? 'guest' : 'host';
    if (!window.GachaRoulette) return;
    P.rrlLock = true;
    window.GachaRoulette.play({ host: document.body, force: first === P.side ? 'ally' : 'foe' })
      .then(function () {
        P.rrlLock = false;
        var b = q('#pvBanner');
        if (b && P.duel) {
          var mineFirst = P.duel.turn === P.side;
          b.className = 'tb-banner is-on ' + (mineFirst ? 'buff' : 'warn');
          niText(b, mineFirst ? '내 턴부터 시작!' : '상대 턴부터 시작!');
        }
        refreshBattle();
      }, function () { P.rrlLock = false; });
  }

  function refreshBattle() {
    if (!P.duel) return;
    var rs = rt(P.side), rf = rt(otherSide(P.side));
    var r1 = (rs.hp || 0) / Math.max(1, rs.maxHp || 1), r2 = (rf.hp || 0) / Math.max(1, rf.maxHp || 1);
    var mh = q('#pvMeHp'), fh = q('#pvFoeHud .pkb-hpbar > i');
    if (mh) { mh.style.width = Math.max(0, r1 * 100) + '%'; mh.className = r1 <= 0.25 ? 'low' : (r1 <= 0.55 ? 'mid' : ''); }
    if (fh) { fh.style.width = Math.max(0, r2 * 100) + '%'; fh.className = r2 <= 0.25 ? 'low' : (r2 <= 0.55 ? 'mid' : ''); }
    var mt = q('#pvMeHpNow'); if (mt) mt.textContent = fmt(Math.max(0, Math.round(rs.hp || 0)));
    var mt2 = q('#pvMeHpTxt'); if (mt2) mt2.textContent = '/ ' + fmt(rs.maxHp || 0);
    var ft = q('#pvFoeHud .pkb-hp-num b'); if (ft) ft.textContent = fmt(Math.max(0, Math.round(rf.hp || 0)));
    var ft2 = q('#pvFoeHud .pkb-hp-num span'); if (ft2) ft2.textContent = '/ ' + fmt(rf.maxHp || 0);
    var sp = q('#pvMeSp'); if (sp) sp.style.width = Math.max(0, Math.min(100, rs.sp || 0)) + '%';
    var spt = q('#pvMeSpTxt');
    if (spt) {
      spt.textContent = '기 ' + Math.min(100, Math.floor(rs.sp || 0)) + '%';
      spt.classList.toggle('is-full', (rs.sp || 0) >= 100);
    }
    var mc = q('#pvMeChips'); if (mc) mc.innerHTML = statusChips(rs);
    renderFoeHud();

    var turnEl = q('#pvTurn');
    if (turnEl) niText(turnEl, P.duel.status === 'done' ? ico('trophy') + ' 종료' : (myTurn() ? ico('online') + ' 내 턴' : ico('hourglass') + ' 상대 턴'));
    var rEl = q('#pvRound'); if (rEl) rEl.textContent = P.duel.round || 1;
    var who = q('#pvWho');
    if (who) {
      who.className = 'pkb-dlg-who' + (myTurn() ? '' : ' is-foe');
      who.innerHTML = myTurn() ? ico('tap') + ' 내 차례 — 행동을 골라요' : ico('ogre') + ' 상대 차례 — 잠시 기다려요';
    }

    var mine = myF();
    var sk = mine ? B.skillOf(B.card(mine.cardId), mine.enhance || 0) : null;
    var lock = !myTurn() || P.busy || P.duel.status !== 'battle';
    var atk = q('#pvAtk'), gd = q('#pvGuard'), skb = q('#pvSkill'), spb = q('#pvSp');
    if (atk) {
      atk.disabled = lock;
      atk.classList.toggle('is-ready', !lock);
    }
    if (gd) {
      var cool = (rs.guardCd > 0 && !rs.guarding);
      gd.innerHTML = cool
        ? (ico('hourglass') + ' 재정비 ' + rs.guardCd + '<small>이번 턴은 막을 수 없어요</small>')
        : (ico('shield') + ' 막기<small>피해 50~60% 감소</small>');
      gd.disabled = lock || cool;
    }
    if (skb) {
      if (sk) {
        skb.innerHTML = sk.icon + ' ' + esc(sk.name.length > 8 ? sk.name.slice(0, 8) + '…' : sk.name) + '<small>기 ' + sk.cost + '</small>';
        skb.disabled = lock || (rs.sp || 0) < sk.cost;
        skb.classList.toggle('is-ready', !skb.disabled);
      } else { skb.disabled = true; skb.innerHTML = ico('swirl') + ' 스킬'; }
    }
    if (spb) {
      spb.innerHTML = ico('sparkle') + ' 필살기<small>기 ' + Math.min(100, Math.floor(rs.sp || 0)) + '% / 100%</small>';
      spb.disabled = lock || (rs.sp || 0) < 100;
      spb.classList.toggle('is-ready', !spb.disabled);
    }
    var arena = q('#pvArena');
    if (arena) {
      arena.classList.toggle('is-my-turn', myTurn());
      arena.classList.toggle('is-guarding', !!rs.guarding);
    }
  }

  /** 좌상단 상대 HUD — 이름 · 카드/등급 · HP 바 · 수치 · 상태 */
  function renderFoeHud() {
    var host = q('#pvFoeHud');
    if (!host) return;
    var rf = rt(otherSide(P.side));
    var theirs = foeF() || {};
    if (!host.firstChild) {
      host.innerHTML = '<div class="pkb-hud foe">' +
        '<div class="pkb-hud-head"><b>' + esc(theirs.name || '상대 카드') + '</b>' +
          '<span class="pkb-hud-lv">' + esc(gl(theirs.grade || '')) + (theirs.enhance ? ' · +' + theirs.enhance : '') + '</span></div>' +
        '<div class="pkb-hpbar"><i style="width:0%"></i></div>' +
        '<div class="pkb-hp-num"><b>0</b><span>/ 0</span></div>' +
        '<div class="pkb-hud-intent"></div>' +
        '<div class="pkb-hud-chips" id="pvFoeChips"></div>' +
        '<p class="pkb-act-hint">' + ico('user') + ' <b>@' + esc(theirs.nick || theirs.id || '') + '</b> 님의 카드</p>' +
      '</div>';
    }
    var it = host.querySelector('.pkb-hud-intent');
    if (it) {
      it.className = 'pkb-hud-intent' + (myTurn() ? '' : ' is-skill');
      it.innerHTML = myTurn() ? ico('online') + ' 내 턴' : ico('sword') + ' 상대가 행동 중';
    }
    var fc = q('#pvFoeChips');
    if (fc) fc.innerHTML = statusChips(rf);
  }

  function renderLogs(reset) {
    var box = q('#pvLog');
    if (!box || !P.duel) return;
    var all = (P.duel.log || []).slice();
    if (reset) {
      var recent = all.slice(-3).reverse();
      box.innerHTML = recent.map(function (l, i) {
        return '<p class="pkb-line' + (i === 0 ? ' is-last' : '') + ' ' + (l.k || '') + '">' + l.t + '</p>';
      }).join('');
    } else {
      var fresh = all.filter(function (l) { return (l.n || 0) > P.logN; });
      if (fresh.length) {
        var raw = all.slice(-3).reverse();
        box.innerHTML = raw.map(function (l, i) {
          return '<p class="pkb-line' + (i === 0 ? ' is-last' : '') + ' ' + (l.k || '') + '">' + l.t + '</p>';
        }).join('');
      }
    }
    if (all.length) P.logN = Math.max.apply(null, all.map(function (l) { return l.n || 0; }));
  }


  /* ── ⑥ 내 행동 ───────────────────────────────────────────────────────── */
  function act(kind) {
    if (!P.duel || P.duel.status !== 'battle' || P.busy) return;
    if (P.rrlLock || P.cutinLock) return;          // 룰렛·컷인 연출 중에는 입력 잠금
    if (!myTurn()) { B.toast('아직 상대 턴이에요.', 'warn'); return; }
    var mine = myF(), rs = rt(P.side);
    if (!mine) return;
    /* ⚡ 내 필살기 — 3.7초 풀스크린 컷인(내 파티 · ALLY ULTIMATE) 후 타격 */
    if (kind === 'special' && window.GachaBattleFx) {
      var cardF = B.card(mine.cardId);
      var skF = cardF ? B.skillOf(cardF, mine.enhance || 0) : null;
      P.cutinLock = true;
      window.GachaBattleFx.cutin({
        side: 'ally', pos: mine.position || 'dealer', card: cardF, enhance: mine.enhance || 0,
        title: (skF && skF.name) || '필살기',
        sub: (mine.nick || mine.id) + ' · 필살기',
        badge: '내 파티 · ALLY ULTIMATE'
      }, function () { P.cutinLock = false; actNow(kind); });
      return;
    }
    actNow(kind);
  }

  function actNow(kind) {
    if (!P.duel || P.duel.status !== 'battle' || P.busy) return;
    if (!myTurn()) return;
    var mine = myF(), rs = rt(P.side);
    if (!mine) return;
    var res = resolveAction(P.duel, P.side, kind);
    if (!res) { refreshBattle(); return; }

    P.busy = true;
    refreshBattle();
    var base = Number(P.duel.logN || 1);
    var newLogs = res.logs.map(function (l, i) { return { n: base + 1 + i, t: l.t, k: l.k }; });
    var logN = base + newLogs.length;
    var nextSeq = (Number(P.duel.seq) || 1) + 1;
    var upd = {
      battle: res.battle, turn: res.turn, round: res.round, seq: nextSeq,
      log: (P.duel.log || []).concat(newLogs).slice(-40),
      logN: logN, updated: Date.now(),
      last: { seq: nextSeq, by: P.side, kind: kind }
    };
    if (res.ended) {
      upd.status = 'done';
      upd.result = { winner: res.ended.winner, at: Date.now(), rounds: res.round };
    }
    P.duel = Object.assign({}, P.duel, upd);
    P.seq = nextSeq;
    renderLogs(false);
    animateLocal(kind, res);
    refreshBattle();

    patch(ROOT + '/' + P.duel.id, upd).then(function () {
      P.busy = false;
      if (res.ended) onDone(P.duel.result);
      else refreshBattle();
    }, function () {
      P.busy = false;
      B.toast('행동을 저장하지 못했어요 — 연결을 확인해 주세요.', 'warn');
    });
  }

  function animateLocal(kind, res) {
    var meEl = q('#pvMeHero'), foeEl = q('#pvFoeHero');
    if (meEl) {
      meEl.classList.remove('tb-dash', 'tb-dash-big');
      void meEl.offsetWidth;
      meEl.classList.add(kind === 'skill' || kind === 'special' ? 'tb-dash-big' : 'tb-dash');
    }
    if (window.Sound && window.Sound.battle) {
      try {
        if (kind === 'attack') window.Sound.battle.attack();
        else if (kind === 'guard') window.Sound.battle.guard();
        else window.Sound.battle.special();
      } catch (e) {}
    }
    var lastDmg = 0;
    res.logs.forEach(function (l) {
      var m = /<b>(\d+)<\/b> 피해/.exec(l.t);
      if (m) lastDmg += Number(m[1]);
    });
    setTimeout(function () {
      if (foeEl && lastDmg) {
        foeEl.classList.remove('is-hit'); void foeEl.offsetWidth; foeEl.classList.add('is-hit');
        hitFx(foeEl, kind === 'special' ? 'burst' : (kind === 'skill' ? 'beam' : 'slash'));
      }
      if (kind === 'special') { flashStage(true); quakeStage(); }
      else if (lastDmg > 0) { flashStage(false); }
      if (kind === 'guard' && meEl) hitFx(meEl, 'shield');
      var b = q('#pvBanner');
      if (b) {
        b.className = 'tb-banner is-on ' + (res.ended ? (res.ended.winner === P.side ? 'win' : 'lose') : (kind === 'guard' ? 'guard' : 'special'));
        niText(b, res.ended ? (res.ended.winner === P.side ? '🏆 승리!' : '💀 패배…') : (kind === 'guard' ? '🛡️ 막기 태세!' : '💥 ' + lastDmg + ' 피해!'));
      }
    }, 170);
  }


  /* ── ⑦ 상대 행동 반영 ───────────────────────────────────────────────── */
  function startDuelPoll() {
    stopDuelPoll();
    P.timer = setInterval(pollDuel, POLL_DUEL);
  }
  function stopDuelPoll() {
    if (P.timer) { clearInterval(P.timer); P.timer = null; }
  }
  function pollDuel() {
    if (!P.duel || !P.mounted || P.busy) return;
    if (document.visibilityState === 'hidden') return;
    var id = P.duel.id;
    get(ROOT + '/' + id).then(function (duel) {
      if (!duel || !P.duel || P.duel.id !== id) return;
      var prev = P.duel;

      if (prev.status === 'pending') {
        if (duel.status === 'declined') {
          stopDuelPoll(); P.duel = null;
          B.toast('상대가 대결 신청을 거절했어요.', 'warn');
          B.closeModal();
          return;
        }
        if (duel.status === 'canceled') {
          stopDuelPoll(); P.duel = null;
          B.toast('대결 신청이 취소됐어요.', 'warn');
          B.closeModal();
          return;
        }
        if (duel.status === 'battle') {
          P.duel = duel; P.mode = 'battle'; P.logN = 0;
          renderBattle();
          bumpPresence();
          B.toast('상대가 수락했어요! 배틀 시작!', 'gold');
          return;
        }
        if (Date.now() - (duel.created || 0) > INVITE_TTL) withdraw();
        return;
      }

      var changed = Number(duel.seq) !== Number(prev.seq) || (duel.log || []).length !== (prev.log || []).length;
      if (changed) {
        var oldSeq = Number(prev.seq) || 0;
        P.duel = duel;
        renderLogs(false);
        if (Number(duel.seq) > oldSeq && duel.last && duel.last.by !== P.side) {
          animateRemote(duel.last);
          try { if (window.Sound && window.Sound.battle) window.Sound.battle.hit(); } catch (e) {}
        }
        refreshBattle();
      }
      if (duel.status === 'done') { P.duel = duel; onDone(duel.result); return; }
      if (duel.status === 'canceled' || duel.status === 'left') {
        stopDuelPoll();
        B.toast('상대가 대결에서 나갔어요.', 'warn');
        showResultForfeit();
      }
    }, function () { /* 다음 폴링에서 재시도 */ });
  }
  function animateRemote(last) {
    var el = q('#pvMeHero');
    var b = q('#pvBanner');
    var paint = function () {
      if (el) { el.classList.remove('is-hit'); void el.offsetWidth; el.classList.add('is-hit'); hitFx(el, 'slash2'); }
      flashStage(false);
      if (b) { b.className = 'tb-banner is-on warn'; niText(b, '💥 상대의 공격!'); }
    };
    /* ⚡ 상대 필살기 — 적 필살기 풀스크린 컷인으로 누가 썼는지 확실히 알려 줍니다 */
    if (last && last.kind === 'special' && window.GachaBattleFx) {
      var theirs = foeF();
      var cardF = theirs ? B.card(theirs.cardId) : null;
      var skF = cardF ? B.skillOf(cardF, theirs.enhance || 0) : null;
      window.GachaBattleFx.cutin({
        side: 'foe', boss: false, card: cardF, enhance: theirs ? (theirs.enhance || 0) : 0,
        title: (skF && skF.name) || '필살기',
        sub: ((theirs && (theirs.nick || theirs.id)) || '상대') + ' · 적 필살기',
        badge: '적 필살기 · ENEMY ULTIMATE'
      }, paint);
      return;
    }
    paint();
  }


  /* ── ⑧ 결과 · 보상 ───────────────────────────────────────────────────── */
  function claimReward(duel, won) {
    if (!duel || !duel.id) return 0;
    var st = B.state;
    if (!st.pvpClaimed || typeof st.pvpClaimed !== 'object') st.pvpClaimed = {};
    if (st.pvpClaimed[duel.id]) return 0;
    var reward = won ? REWARD.win : REWARD.lose;
    var crReward = won ? REWARD_CREDITS.win : REWARD_CREDITS.lose;
    var oppId = P.side === 'host' ? duel.guestId : duel.hostId;
    var opp = P.side === 'host' ? (duel.guestNick || duel.guestId) : (duel.hostNick || duel.hostId);
    /* 📜 v204 대결 기록 — 상대 아이디·닉네임까지 저장해야 나중에 [🥊 바로 복수전] 신청 가능 */
    st.pvpClaimed[duel.id] = { t: Date.now(), win: !!won, gems: reward, credits: crReward, oppId: oppId || '', opp: opp || '' };
    var keys = Object.keys(st.pvpClaimed);
    if (keys.length > 80) keys.slice(0, keys.length - 80).forEach(function (k) { delete st.pvpClaimed[k]; });
    B.addGems(reward);
    st.credits = Math.max(0, (Number(st.credits) || 0) + crReward);   // 🪙 v188 친구 대결 보상 — 성운 크레딧
    B.logActivity('battle', '⚔️ 친구 대결 ' + (won ? '승리' : '패배') + ' vs @' + opp + ' · 은하옥 +' + fmt(reward) + ' · 성운 크레딧 +' + fmt(crReward),
      { opponent: '@' + opp, won: !!won, gems: reward, credits: crReward, mode: '친구 대결' });
    B.recordResult('battle', { win: !!won, mode: '친구 대결', reward: reward });
    return reward;
  }
  function onDone(result) {
    if (!P.duel || P.shownResult === P.duel.id) return;
    P.shownResult = P.duel.id;
    stopDuelPoll();
    bumpPresence();
    var won = !!(result && result.winner === P.side);
    var reward = claimReward(P.duel, won);
    showResult(won, reward, result || {});
  }
  function showResult(won, reward, result) {
    var d = P.duel || {};
    var opp = P.side === 'host' ? (d.guestNick || d.guestId) : (d.hostNick || d.hostId);
    var html = '<div class="bt-over-box ' + (won ? 'win' : 'lose') + '">' +
      '<span class="bt-over-emoji">' + (won ? ico('trophy') : ico('skull')) + '</span>' +
      '<h4>' + (won ? '승리!' : '패배…') + '</h4>' +
      '<p class="bt-over-sub">vs @' + esc(opp || '') + (result && result.rounds ? ' · ' + result.rounds + '라운드' : '') + '</p>' +
      (reward
        ? '<p class="bt-over-reward"><i class="jade" aria-hidden="true"></i> +' + fmt(reward) + ' 은하옥 · ' + ico('credit') + ' +' + fmt(won ? REWARD_CREDITS.win : REWARD_CREDITS.lose) + ' ' + (won ? '획득!' : '참가 보상!') + '</p>'
        : '<p class="bt-over-sub">보상은 이미 지급됐어요.</p>') +
      '<div class="bt-over-actions">' +
        (!won ? '<button class="solid-btn pv-revenge" id="pvRevenge" type="button">' + '🥊 바로 복수전</button>' : '') +
        '<button class="' + (won ? 'solid-btn' : 'ghost-btn') + '" id="pvAgain" type="button">' + ico('sword') + ' 다시 하기</button>' +
        '<button class="ghost-btn" id="pvExit" type="button">나가기</button>' +
      '</div>' +
      (!won ? '<p class="bt-over-sub pv-revenge-note">🥊 바로 복수전을 누르면 상대에게 즉시 재대결 신청이 보내져요.</p>' : '') +
    '</div>';
    var ov = q('#pvOver');
    if (ov) {
      ov.hidden = false;
      ov.innerHTML = html;
      bindResult(ov);
    } else {
      openScreen('pvp', ico('trophy') + ' 대결 결과', function (el) {
        el.innerHTML = html;
        bindResult(el);
      });
    }
  }
  function rematchOpponent(revenge) {
    var d = P.duel || {};
    var opp = P.side === 'host' ? { id: d.guestId, nick: d.guestNick } : { id: d.hostId, nick: d.hostNick };
    stopDuelPoll();
    bumpPresence();
    P.shownResult = null;
    B.closeModal();
    if (opp && opp.id) setTimeout(function () { start(opp, { revenge: !!revenge }); }, 320);
  }
  function bindResult(host) {
    var rev = host.querySelector('#pvRevenge');
    if (rev) rev.addEventListener('click', function () { rematchOpponent(true); });
    var again = host.querySelector('#pvAgain');
    if (again) again.addEventListener('click', function () { rematchOpponent(false); });
    var exit = host.querySelector('#pvExit');
    if (exit) exit.addEventListener('click', function () { bumpPresence(); B.closeModal(); });
  }
  function showResultForfeit() {
    P.shownResult = P.duel ? P.duel.id : null;
    var reward = claimReward(P.duel, true);
    showResult(true, reward, { rounds: P.duel ? P.duel.round : 0 });
  }

  function leaveBattle() {
    var d = P.duel;
    stopDuelPoll();
    if (!d) { B.closeModal(); return; }
    if (d.status === 'battle' && P.shownResult !== d.id) {
      var winner = otherSide(P.side);
      patch(ROOT + '/' + d.id, {
        status: 'done', updated: Date.now(), seq: (Number(d.seq) || 1) + 1,
        result: { winner: winner, at: Date.now(), byLeave: P.side }
      }).catch(function () {});
      claimReward(d, false);
      B.logActivity('battle', '⚔️ 친구 대결 기권 (vs @' + (P.side === 'host' ? d.guestId : d.hostId) + ')',
        { won: false, gems: REWARD.lose, mode: '친구 대결', forfeit: true });
      B.recordResult('battle', { win: false, mode: '친구 대결', reward: REWARD.lose });
      B.toast('대결에서 나왔어요 — 상대 승리로 기록됩니다.', 'warn');
    }
    P.duel = null;
    bumpPresence();
    B.closeModal();
  }

  /* ── 훅 ──────────────────────────────────────────────────────────────── */
  function onLogin(bridge) {
    if (bridge) B = bridge;
    var me = B && B.me();
    if (!me) return;
    P.me = { id: me.id, nick: me.nick || me.id };
    if (!document.getElementById('pvpDot')) {
      /* v188: 친구·대결 버튼은 커뮤니티 칩(.comm-chip[data-open="friends"]) — 셀렉터 오류로 배지가 생기지 않던 문제 수정 */
      var nav = document.querySelector('.comm-chip[data-open="friends"]') || document.querySelector('[data-open="friends"]') || document.querySelector('.nav-btn[data-open="friends"]');
      if (nav) {
        var dot = document.createElement('i');
        dot.className = 'nav-dot pvp';
        dot.id = 'pvpDot';
        dot.hidden = true;
        dot.textContent = '0';
        try { dot.style.cssText = 'background:linear-gradient(135deg,#ff8fb8,#ff5d8f);color:#2a0714;'; } catch (e) {}
        nav.appendChild(dot);
      }
    }
    P.seen = {}; P.notified = {}; P.dismissed = {}; P.inboxFail = 0; P.inboxNextAt = 0;
    if (!P.inboxTimer) {
      pollInbox(true);
      P.inboxTimer = setInterval(function () { pollInbox(); }, POLL_INBOX);
    }
    /* 화면으로 돌아오면 바로 초대 확인 */
    if (!P._visBound) {
      P._visBound = true;
      document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') pollInbox(true); });
      window.addEventListener('focus', function () { pollInbox(true); });
    }
  }
  function onLogout() {
    if (P.inboxTimer) { clearInterval(P.inboxTimer); P.inboxTimer = null; }
    stopDuelPoll();
    P.duel = null; P.invite = null; P.me = null; P.seen = {}; P.notified = {}; P.dismissed = {}; P.mounted = false; P.shownResult = null;
    updateBadge(0);
  }
  function teardown() {
    stopDuelPoll();
    stopSpectate();
    setBattleModal(false);
    /* ⏳ 수락 대기를 기다리지 않고 창을 닫으면 신청을 자동 취소 (유령 초대 방지) */
    if (P.duel && P.duel.status === 'pending' && P.side === 'host') {
      var d = P.duel;
      P.duel = null;
      patch(ROOT + '/' + d.id, { status: 'canceled', updated: Date.now() }).catch(function () {});
      del(INBOX + '/' + d.guestId + '/' + d.id).catch(function () {});
    }
    /* 📨 v188: 받은 초대 창을 그냥 닫았을 때(수락/거절 안 함) — 초대는 유지하고 45초 뒤 다시 알려 줍니다.
     *   (예전에는 한 번 본 초대가 영구히 다시 안 떠서, 잘못 닫으면 친구 목록을 직접 열지 않는 한 수락할 수 없었어요) */
    if (P.invite && P.invite.id && P.side === 'guest') {
      var inv = P.invite;
      P.dismissed[inv.id] = Date.now();
      B.toast('⚔️ 대결 초대가 유지되고 있어요 — 친구·대결에서도 수락할 수 있어요.', 'info');
    }
    P.invite = null;
    P.mounted = false;
    bumpPresence();
    P.rrlLock = false; P.cutinLock = false;
    if (window.GachaBattleFx && window.GachaBattleFx.dismiss) { try { window.GachaBattleFx.dismiss(); } catch (e) {} }
    if (window.GachaRoulette && window.GachaRoulette.clear) { try { window.GachaRoulette.clear(); } catch (e) {} }
    body = null;
    /* 닫은 뒤 바로 다음 초대가 있으면 이어서 확인 */
    setTimeout(function () { try { pollInbox(true); } catch (e) {} }, 700);
  }

  /* ── 친구 창의 「받은 대결 초대」 목록 ──────────────────────────────── */
  function pendingInvites() {
    if (!B || !B.me()) return Promise.resolve([]);
    var me = B.me().id;
    return get(INBOX + '/' + me).then(function (map) {
      var arr = Object.keys(map || {}).map(function (k) { return map[k] || {}; })
        .filter(function (x) { return x && x.duelId && Date.now() - (x.t || 0) < INVITE_TTL; })
        .sort(function (a, b) { return (b.t || 0) - (a.t || 0); });
      return Promise.all(arr.map(function (ptr) {
        return get(ROOT + '/' + ptr.duelId).then(function (d) {
          return (d && d.status === 'pending') ? d : null;
        }, function () { return null; });
      })).then(function (list) {
        return list.filter(function (x) { return !!x; });
      });
    }, function () { return []; });
  }
  /** 친구 모달 안의 초대 목록을 그리고, 수락하면 초대 창을 띄웁니다 */
  function renderInvitesInto(host, onChanged) {
    if (!host) return;
    pendingInvites().then(function (list) {
      if (!list.length) { host.innerHTML = ''; return; }
      host.innerHTML = '<h3 class="sub-h">' + ico('sword') + ' 받은 대결 초대 <span class="cnt-pill">' + list.length + '</span></h3>' +
        '<div class="pv-invite-list">' + list.map(function (d) {
          var h = d.host || {};
          return '<div class="pv-invite-item">' +
            (B.ncAvatar ? B.ncAvatar(d.hostId, d.hostNick || d.hostId) : '<span class="avatar">' + esc((d.hostNick || "?").slice(0, 1)) + '</span>') +
            '<div class="pv-invite-body"><b>@' + esc(d.hostId) + (B.ncTitleBadge ? ' ' + B.ncTitleBadge(d.hostId, d.hostNick) : '') + '</b>' +
              '<i>' + esc(gl(h.grade || '')) + ' ' + esc(h.name || '') + (h.enhance ? ' · ' + ico('bolt') + '+' + h.enhance : '') + '</i></div>' +
            '<button class="solid-btn sm" data-pv-accept="' + esc(d.id) + '" type="button">수락</button>' +
            '<button class="ghost-btn sm" data-pv-decline="' + esc(d.id) + '" type="button">거절</button>' +
          '</div>';
        }).join('') + '</div>';
      host.querySelectorAll('[data-pv-accept]').forEach(function (b) {
        b.addEventListener('click', function () {
          var id = b.getAttribute('data-pv-accept');
          var d = list.filter(function (x) { return x.id === id; })[0];
          if (d) showInvite(d);
        });
      });
      host.querySelectorAll('[data-pv-decline]').forEach(function (b) {
        b.addEventListener('click', function () {
          var id = b.getAttribute('data-pv-decline');
          var d = list.filter(function (x) { return x.id === id; })[0];
          if (!d) return;
          decline(d);
          if (onChanged) setTimeout(onChanged, 600);
        });
      });
    });
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  👁️ v204 관전 · 접속 상태 · 🥊 복수전 기록
   * ==================================================================== */
  /** 접속자 하트비트에 실리는 상태 — 1:1 대결 배틀 중이면 관전 가능 */
  function activity() {
    try {
      if (P.duel && P.duel.status === 'battle' && P.duel.id) return { kind: 'pvp', duelId: P.duel.id };
    } catch (e) {}
    return null;
  }
  function bumpPresence() {
    try { if (B && B.presenceBeat) B.presenceBeat(); } catch (e) {}
  }

  function specRuntime(duel, side) {
    var b = (duel && duel.battle && duel.battle[side]) ? duel.battle[side] : {};
    return { hp: Math.max(0, Number(b.hp) || 0), maxHp: Math.max(1, Number(b.maxHp) || 1), sp: Math.max(0, Math.min(100, Number(b.sp) || 0)) };
  }
  function specSideHtml(duel, side) {
    var f = duel[side] || {};
    var r = specRuntime(duel, side);
    var pct = Math.max(0, Math.min(100, Math.round(r.hp / r.maxHp * 100)));
    var cls = side === 'host' ? 'is-host' : 'is-guest';
    return '<div class="pv-spec-side ' + cls + '">' +
      '<div class="pv-spec-fighter">' +
        '<span class="pv-spec-art" data-art="' + esc(f.cardId || '') + '"></span>' +
        '<span class="pv-spec-id"><b>' + esc(f.nick || f.id || (side === 'host' ? '도전자' : '상대')) + (B.ncTitleBadge ? ' ' + B.ncTitleBadge(f.id, f.nick) : '') + '</b>' +
          '<i>' + esc(gl(f.grade || '')) + (f.enhance ? ' · +' + f.enhance : '') + ' · ' + esc(f.name || '') + '</i>' +
          '<em>' + esc(side === 'host' ? '도전자' : '상대') + ' @' + esc(f.id || '') + '</em></span>' +
      '</div>' +
      '<div class="pv-spec-hp"><i class="' + (pct <= 25 ? 'low' : '') + '" style="width:' + pct + '%"></i></div>' +
      '<div class="pv-spec-hp-num"><span>' + ico('heart') + ' HP ' + fmt(r.hp) + '</span><span>' + fmt(r.maxHp) + '</span></div>' +
      '<div class="pv-spec-sp"><i style="width:' + r.sp + '%"></i></div>' +
    '</div>';
  }
  function specPaint() {
    var sp = P.spec;
    if (!sp || !sp.el) return;
    var root = sp.el.querySelector('#pvSpecRoot') || sp.el;
    var duel = sp.data;
    if (!duel || !duel.id) {
      root.innerHTML = '<div class="pv-spec"><div class="pv-spec-msg">👁️ 대결을 찾을 수 없어요 — 이미 끝났거나 시작 전일 수 있어요.</div>' +
        '<div class="p-actions"><button class="ghost-btn" type="button" data-close="1">닫기</button></div></div>';
      return;
    }
    var status = duel.status || '';
    var isLive = status === 'battle';
    var done = status === 'done' || status === 'canceled' || status === 'declined' || status === 'left';
    var turnTxt = '';
    if (isLive) turnTxt = (duel.turn === 'host' ? (duel.hostNick || duel.hostId) : (duel.guestNick || duel.guestId)) + ' 턴';
    else if (status === 'pending') turnTxt = '수락 대기 중';
    else if (done) {
      var wn = duel.result && duel.result.winner;
      turnTxt = wn ? ('🏆 승리: @' + (wn === 'host' ? (duel.hostNick || duel.hostId) : (duel.guestNick || duel.guestId))) : '종료';
    }
    var logs = (duel.log || []).slice(-6).reverse();
    root.innerHTML =
      '<div class="pv-spec">' +
        '<div class="pv-spec-head"><span class="pv-spec-live">' + (isLive ? 'LIVE 관전 중' : (done ? '종료' : '대기')) + '</span>' +
          '<span>@' + esc(duel.hostNick || duel.hostId || '') + ' vs @' + esc(duel.guestNick || duel.guestId || '') + '</span></div>' +
        '<div class="pv-spec-arena">' +
          specSideHtml(duel, 'host') +
          '<div class="pv-spec-mid"><span class="pv-spec-vs">VS</span><span class="pv-spec-round">라운드 ' + (duel.round || 1) + '</span>' +
            '<span class="pv-spec-turn">' + esc(turnTxt) + '</span>' +
            '<span class="pv-spec-state' + (done ? ' done' : '') + '">' + (isLive ? '⚔️ 실시간 대결' : (done ? '🏁 대결 종료' : '⏳ 대기 중')) + '</span></div>' +
          specSideHtml(duel, 'guest') +
        '</div>' +
        '<div class="pv-spec-log">' + (logs.length ? logs.map(function (l) { return '<p>' + (l.t || '') + '</p>'; }).join('') : '<p>아직 기록이 없어요.</p>') + '</div>' +
        '<p class="pv-spec-note">' + ico('bulb') + ' 관전 전용 화면이에요 — 결과·보상에는 영향을 주지 않아요. 1.5초마다 자동으로 새로고침됩니다.</p>' +
        '<div class="p-actions"><button class="ghost-btn" type="button" data-close="1">닫기</button></div>' +
      '</div>';
    Array.prototype.forEach.call(root.querySelectorAll('[data-art]'), function (host) {
      var cid = host.getAttribute('data-art');
      var c = B.card(cid);
      if (!c) return;
      host.innerHTML = '';
      host.appendChild(B.buildCard(c, { enhance: B.enhLevel(cid) }));
    });
  }
  function specLoad() {
    var sp = P.spec;
    if (!sp || sp.busy) return;
    sp.busy = true;
    get(ROOT + '/' + encodeURIComponent(sp.id)).then(function (duel) {
      if (!P.spec || P.spec !== sp) return;
      sp.busy = false;
      sp.data = duel;
      specPaint();
    }, function () { if (P.spec === sp) sp.busy = false; });
  }
  function stopSpectate() {
    if (P.spec) {
      if (P.spec.timer) clearInterval(P.spec.timer);
      P.spec = null;
    }
  }
  /** 👁️ 관전 — 접속 중인 유저의 1:1 대결을 실시간으로 구경 (읽기 전용) */
  function spectate(duelId, meta) {
    if (!duelId || !B) return;
    stopSpectate();
    P.spec = { id: duelId, timer: null, busy: false, data: null, el: null, meta: meta || {} };
    B.openModal('pvpSpectate', '👁️ 관전 — 1:1 대결', function (el) {
      if (!P.spec) return;
      P.spec.el = el;
      el.innerHTML = '<div class="pv-spec" id="pvSpecRoot"><div class="pv-spec-msg">실시간 대결 현황을 불러오는 중…</div></div>';
      specLoad();
    });
    P.spec.timer = setInterval(function () {
      if (!P.spec) return;
      var mr = document.getElementById('modalRoot');
      if (!mr || mr.hidden) { stopSpectate(); return; }
      if (document.hidden) return;
      specLoad();
    }, 1500);
  }

  /** 📜 최근 1:1 대결 기록 (state.pvpClaimed 최신순 6개) */
  function historyRows() {
    try {
      var st = (B && B.state) ? B.state : {};
      var m = st.pvpClaimed || {};
      return Object.keys(m).map(function (k) {
        var v = m[k] || {};
        return { id: k, t: Number(v.t) || 0, win: !!v.win, oppId: v.oppId || '', opp: v.opp || '' };
      }).filter(function (x) { return x.t > 0; }).sort(function (a, b) { return b.t - a.t; }).slice(0, 6);
    } catch (e) { return []; }
  }
  function renderHistoryInto(host) {
    if (!host) return;
    var rows = historyRows();
    if (!rows.length) { host.innerHTML = ''; return; }
    host.innerHTML = '<h3 class="sub-h">' + ico('sword') + ' 최근 1:1 대결 기록 <span class="cnt-pill">' + rows.length + '</span></h3>' +
      '<div class="pv-hist">' + rows.map(function (r) {
        var d = new Date(r.t);
        var when = (d.getMonth() + 1) + '.' + d.getDate() + ' ' + (d.getHours() < 10 ? '0' : '') + d.getHours() + ':' + (d.getMinutes() < 10 ? '0' : '') + d.getMinutes();
        var oppTxt = r.opp ? esc(r.opp) : (r.oppId ? esc(r.oppId) : '상대');
        return '<div class="pv-hist-row ' + (r.win ? 'win' : 'lose') + '">' +
          '<span class="pv-hist-res">' + (r.win ? '승리' : '패배') + '</span>' +
          '<span class="pv-hist-tx"><b>vs @' + oppTxt + '</b><i>' + when + '</i></span>' +
          (!r.win && r.oppId ? '<button class="solid-btn sm pv-revenge pv-hist-rev" type="button" data-pv-revenge="' + esc(r.oppId) + '" data-pv-revnick="' + esc(r.opp || r.oppId) + '">🥊 바로 복수전</button>' : '') +
        '</div>';
      }).join('') + '</div>';
    Array.prototype.forEach.call(host.querySelectorAll('[data-pv-revenge]'), function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-pv-revenge');
        var nick = b.getAttribute('data-pv-revnick') || id;
        if (!id) return;
        start({ id: id, nick: nick }, { revenge: true });
      });
    });
  }

  window.GachaPvp = {
    start: start, showInvite: showInvite,
    onLogin: onLogin, onLogout: onLogout, teardown: teardown,
    isMounted: function () { return P.mounted || !!P.spec; },
    pollInbox: pollInbox,
    pendingInvites: pendingInvites,
    renderInvitesInto: renderInvitesInto,
    renderHistoryInto: renderHistoryInto,
    activity: activity,
    spectate: spectate, stopSpectate: stopSpectate,
    state: function () { return P; },
    bridge: function (b) { B = b; }
  };
  /* 🔎 검증용 */
  window.GachaPvpDebug = {
    duel: function () { return P.duel; },
    state: function () { return P; },
    act: act,
    resolve: function (duel, side, kind) { return resolveAction(duel, side, kind); },
    fighterOf: fighterOf,
    history: historyRows,
    spec: function () { return P.spec ? { id: P.spec.id, data: P.spec.data } : null; },
    onDone: onDone,
    reward: REWARD
  };
})();
