/* =============================================================================
 *  tools/simulate.js  ·  뽑기 엔진 로직 검증 (node tools/simulate.js)
 *  - 80천장 / 50% 픽뚫 / 160확천 규칙 불변식 검사 + 확률 분포 통계
 * ========================================================================== */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '..');
const ctx = { console, Math, Date, JSON, Object, Array, Number };
ctx.globalThis = ctx;
vm.createContext(ctx);
['data/pool.js', 'js/gacha.js'].forEach((f) => {
  vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });
});
const E = ctx.GachaEngine;

/* 시드 기반 난수 (재현 가능) */
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rng = mulberry32(20261216);
const N = 300000;
const state = E.createState();
state.tickets = N + 10;

const failures = [];
let maxCycle = 0;
let maxToPickup = 0;
let sincePickup = 0;
let lastOffrate = null;
let pickupAfterGuaranteeChecked = 0;

for (let i = 0; i < N; i++) {
  const r = E.pullOnce(state, rng);
  if (r.error) { failures.push('ticket error at ' + i); break; }
  sincePickup++;
  if (r.cycle > maxCycle) maxCycle = r.cycle;

  if (r.grade === 'SSS+') {
    /* 불변식 1: 80뽑 초과 금지 */
    if (r.cycle > 80) failures.push(`pity overflow: cycle=${r.cycle} at pull ${r.index}`);
    /* 불변식 2: 확천 상태에서는 반드시 픽업 */
    if (lastOffrate && !r.featured) {
      failures.push(`guarantee violated at pull ${r.index} (cycle ${r.cycle})`);
    }
    if (r.guaranteed) {
      pickupAfterGuaranteeChecked++;
      if (!r.featured) failures.push(`guaranteed result not featured at ${r.index}`);
    }
    /* 불변식 3: 픽업까지 걸린 뽑기 수 ≤ 160 */
    if (r.featured) {
      if (sincePickup > maxToPickup) maxToPickup = sincePickup;
      if (sincePickup > 160) failures.push(`pickup took ${sincePickup} pulls (pull ${r.index})`);
      sincePickup = 0;
      lastOffrate = null;
    } else {
      lastOffrate = r;
      /* 픽뚫 직후 픽업까지의 상한은 80 (확천) */
      sincePickup = 0; // 픽뚫 다음 SSS+까지의 거리는 확천 상한으로 검사
      lastOffrate = r;
      sincePickup = 0;
    }
  }
  /* 픽뚫 후 다음 SSS+ 까지 80 초과 금지 */
  if (lastOffrate) {
    const gap = state.pity; // 픽뚫 이후 쌓인 수
    if (gap > 80) failures.push(`gap after offrate ${gap} at pull ${r.index}`);
  }
}

/* ── 통계 ─────────────────────────────────────────────── */
const s = E.computeStats(state);
const counts = state.gradeCounts;
const pct = (n) => ((n / N) * 100).toFixed(3) + '%';
const line = (label, val) => console.log('  ' + label.padEnd(22, ' ') + val);

console.log('\n=== 시뮬레이션 결과 (' + N.toLocaleString() + '회) ===');
console.log('[등급 분포]');
E.ORDER.slice().reverse().forEach((g) => {
  line(g, String(counts[g]).padStart(7) + '   ' + pct(counts[g]));
});
console.log('[SSS+ 통계]');
line('SSS+ 획득', s.sssPlusCount);
line('평균 천장(뽑)', s.avgCycle.toFixed(2));
line('최소 / 최대', s.bestCycle + ' / ' + s.worstCycle);
line('80천장 발동', s.pityCount + ' (' + ((s.pityCount / s.sssPlusCount) * 100).toFixed(1) + '%)');
line('픽업', s.pickupCount);
line('픽뚫', s.offrateCount);
line('확천 획득', s.guaranteedCount);
line('반천장 승률', (s.fiftyFiftyRate * 100).toFixed(2) + '% (' + s.fiftyFiftyWins + '/' + s.fiftyFiftyAttempts + ')');
line('픽업까지 최대 뽑기', maxToPickup);
line('180일 환산 1회당', (s.totalPulls / s.sssPlusCount).toFixed(2) + '뽑/SSS+');

console.log('\n[규칙 검증]');
console.log('  최대 천장 사이클        ' + maxCycle + ' (≤80 ' + (maxCycle <= 80 ? 'OK' : 'FAIL') + ')');
console.log('  최대 픽업 소요          ' + maxToPickup + ' (≤160 ' + (maxToPickup <= 160 ? 'OK' : 'FAIL') + ')');
console.log('  불변식 위반 건수        ' + failures.length);
if (failures.length) failures.slice(0, 10).forEach((f) => console.log('   ! ' + f));

/* ── 확률표 검증 ──────────────────────────────────────── */
const sum = E.rateTable().reduce((a, b) => a + b.rate, 0);
console.log('  기본 확률 합계          ' + sum.toFixed(2) + '% ' + (Math.abs(sum - 100) < 0.001 ? 'OK' : 'FAIL'));

/* 몬테카를로: 10연차 1만 회 중 SSS+ 포함 비율 */
const st2 = E.createState();
st2.tickets = 1e9;
let withPlus = 0, tens = 10000;
for (let i = 0; i < tens; i++) {
  const res = E.pullMany(st2, 10, rng);
  if (res.results.some((r) => r.grade === 'SSS+')) withPlus++;
}
console.log('  10연차 SSS+ 포함률      ' + ((withPlus / tens) * 100).toFixed(2) + '%');

process.exit(failures.length ? 1 : 0);
