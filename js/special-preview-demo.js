/* =============================================================================
 *  js/special-preview-demo.js  ·  (검증 전용 · 배포본에는 없음)
 *  index-preview.html 에서만 사용 — Firebase 가 닿지 않는 환경에서도
 *  Special Warp 배너가 켜진 모습을 확인하기 위해 /specialCharacters ·
 *  /specialPartners 응답만 로컬 데모 데이터로 바꿔 끼웁니다.
 * ========================================================================== */
(function () {
  'use strict';
  var FB = window.GachaFB;
  if (!FB || typeof FB.get !== 'function') return;
  var orig = FB.get.bind(FB);
  var CHARS = {
    demo_sp5: {
      name: '은하의 별빛 기사', title: '별이 내린 자의 검', desc: '검증용 데모',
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
  FB.get = function (path) {
    if (path === '/specialCharacters') return Promise.resolve(CHARS);
    if (path === '/specialPartners') return Promise.resolve(PARTS);
    return orig.apply(FB, arguments);
  };
})();
