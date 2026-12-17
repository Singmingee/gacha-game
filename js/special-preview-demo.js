/* =============================================================================
 *  js/special-preview-demo.js  ·  (검증 전용 · 실제 배포본에는 포함되지 않음)
 *  index-preview.html 에서만 사용합니다.
 *  Firebase 가 닿지 않는 검증 환경에서도
 *   ① Special Warp · 스페셜 파트너 데이터 (로컬 데모)
 *   ② 오프라인 로그인용 세션 (로컬 전용 상태 · 서버 저장은 원래 경로 그대로)
 *  을 끼워 넣어 배너가 켜진 모습과 ★5 뽑기 화면을 확인할 수 있게 합니다.
 * ========================================================================== */
(function () {
  'use strict';
  var FB = window.GachaFB;
  if (!FB || typeof FB.get !== 'function') return;

  var CHARS = {
    demo_sp5: {
      name: '은하의 별빛 기사', title: '별이 내린 자의 검',
      stars: 5, position: 'dealer', stats: { hp: 2400, atk: 460, def: 190 },
      skillName: '은하 참격', inGacha: true, offBanner: false, ts: 1765941000000
    },
    demo_sp4: {
      name: '별빛 궁수', title: '별을 쏘는 손', stars: 4, position: 'sub',
      stats: { hp: 1900, atk: 380, def: 140 }, inGacha: true, offBanner: true, ts: 1765941060000
    }
  };
  var PARTS = {
    demo_pp5: {
      name: '별의 왕관', sub: '빛을 삼킨 자의 왕관', stars: 5,
      bonus: { hp: 600, atk: 90, def: 40 }, effect: '장착 카드의 고유 스킬 피해 +15%',
      inGacha: true, offBanner: true, ts: 1765941120000
    },
    demo_pp4: {
      name: '작은 별의 반지', stars: 4, bonus: { hp: 260, atk: 40, def: 18 },
      inGacha: true, offBanner: true, ts: 1765941180000
    }
  };

  var orig = FB.get.bind(FB);
  FB.get = function (path) {
    if (path === '/specialCharacters') return Promise.resolve(CHARS);
    if (path === '/specialPartners') return Promise.resolve(PARTS);
    return orig.apply(FB, arguments);
  };

  /* 오프라인 로그인용 세션 — 이미 로그인 세션이 있으면 건드리지 않습니다 */
  try {
    var KEY = 'nebulaGacha.session.v2';
    var cur = null;
    try { cur = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { cur = null; }
    if (!cur || !cur.id || !cur.state) {
      var E = window.GachaEngine;
      var st = E.createState();
      st.specialTickets = 30;     // 스페셜 티켓 30장
      st.specialPity = 118;       // 다음 뽑기에서 ★5 확정 (천장 검증)
      st.tickets = 10;
      st.gems = 500;
      st.totalPulls = 0;
      localStorage.setItem(KEY, JSON.stringify({ id: 'zz_spec_demo', nick: '스페셜검증', state: st }));
    }
  } catch (e) {}
})();
