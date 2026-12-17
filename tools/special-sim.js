/* =============================================================================
 *  tools/special-sim.js  ·  🌟 Special Warp 확률 검증 (20만 회 시뮬레이션)
 * -----------------------------------------------------------------------------
 *  · js/special.js 의 실제 엔진(rate5 · rollStar · pullOnce)을 그대로 불러 씁니다.
 *  · node tools/special-sim.js            → 기본 200,000회
 *  · node tools/special-sim.js 500000     → 횟수 지정
 * ========================================================================== */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const sandbox = { console };
sandbox.window = sandbox;
sandbox.GRADE_META = {};
sandbox.GAME_CONFIG = { cardCap: 200 };
sandbox.globalThis = sandbox;
vm.createContext(sandbox);

['data/pool.js', 'js/special.js'].forEach((rel) => {
  const code = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  vm.runInContext(code, sandbox, { filename: rel });
});

const SE = sandbox.SpecialEngine;
const N = Math.max(1, Math.floor(Number(process.argv[2]) || 200000));

/* ── 테스트용 레지스트리: ★5 픽업 1 + 픽뚫 2 + ★4/★3/★2/★1 각 1 ── */
SE.setCharacters({
  sp5_a: { name: '테스트 별의 정점 A', stars: 5, ts: 1 },
  sp5_b: { name: '테스트 별의 정점 B', stars: 5, offBanner: true, ts: 2 },
  sp5_c: { name: '테스트 별의 정점 C', stars: 5, offBanner: true, ts: 3 },
  sp4: { name: '테스트 ★4', stars: 4, ts: 4 },
  sp3: { name: '테스트 ★3', stars: 3, ts: 5 },
  sp2: { name: '테스트 ★2', stars: 2, ts: 6 },
  sp1: { name: '테스트 ★1', stars: 1, ts: 7 }
});
SE.setCharPickup('sp5_a');

const state = { owned: {}, specialTickets: N + 10, updatedAt: 0 };
SE.ensureState(state, 'character');

let starCounts = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
let fiveCycles = [];
let pityHist = {};
let guaranteedCount = 0;
let featuredCount = 0;
let offCount = 0;

let rng = Math.random;
let lastFiveAt = 0;
let sinceFive = 0;
let maxGap = 0;

for (let i = 0; i < N; i++) {
  const r = SE.pullOnce(state, rng, 'character');
  if (r.error) throw new Error('pull error: ' + r.error);
  starCounts[r.stars] += 1;
  sinceFive += 1;
  if (r.stars === 5) {
    fiveCycles.push(r.cycle);
    guaranteedCount += r.guaranteed ? 1 : 0;
    featuredCount += r.featured ? 1 : 0;
    offCount += r.featured ? 0 : 1;
    const bucket = r.cycle >= 120 ? '120' : (r.cycle >= 110 ? '110-119' : (r.cycle >= 100 ? '100-109' : (r.cycle >= 74 ? '74-99' : '1-73')));
    pityHist[bucket] = (pityHist[bucket] || 0) + 1;
    if (sinceFive > maxGap) maxGap = sinceFive;
    sinceFive = 0;
  }
}

const stars5 = starCounts[5];
const avgCycle = fiveCycles.reduce((a, b) => a + b, 0) / (fiveCycles.length || 1);
const sorted = fiveCycles.slice().sort((a, b) => a - b);
const pct = (q) => sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] : 0;
const fmtPct = (x) => (x * 100).toFixed(3) + '%';

console.log('=== Special Warp · ★5 확률 시뮬레이션 ===');
console.log('시뮬레이션 뽑기 수 : ' + N.toLocaleString('ko-KR'));
console.log('');
console.log('[별 등급 분포]');
[5, 4, 3, 2, 1].forEach((s) => {
  console.log('  ★' + s + ' : ' + starCounts[s].toLocaleString('ko-KR') + '회 (' + fmtPct(starCounts[s] / N) + ')');
});
console.log('');
console.log('[★5 천장]');
console.log('  ★5 획득        : ' + stars5.toLocaleString('ko-KR') + '회');
console.log('  평균 획득 간격  : ' + avgCycle.toFixed(2) + '뽑');
console.log('  중간값(50%)     : ' + pct(0.5) + '뽑 · 90%: ' + pct(0.9) + '뽑 · 최악: ' + maxGap + '뽑');
console.log('  최단            : ' + (sorted[0] || 0) + '뽑');
console.log('  천장(120뽑) 비율: ' + fmtPct((fiveCycles.filter((c) => c >= 120).length) / (fiveCycles.length || 1)));
console.log('  구간 분포       : ' + Object.keys(pityHist).sort().map((k) => k + '=' + pityHist[k]).join(' · '));
console.log('');
console.log('[50:50 픽업 규칙]');
console.log('  픽업            : ' + featuredCount.toLocaleString('ko-KR') + '회 (' + fmtPct(featuredCount / (stars5 || 1)) + ')');
console.log('  픽뚫            : ' + offCount.toLocaleString('ko-KR') + '회 (' + fmtPct(offCount / (stars5 || 1)) + ')');
console.log('  확천 발동       : ' + guaranteedCount.toLocaleString('ko-KR') + '회');
console.log('');
console.log('[소프트 피티 곡선]');
[95, 99, 100, 101, 105, 110, 115, 118, 119, 120].forEach((n) => {
  console.log('  ' + n + '뽑째 ★5 확률 : ' + SE.rate5(n - 1).toFixed(2) + '%');
});
console.log('');
const ok = maxGap <= 120 && (stars5 / N) > 0.007 && (stars5 / N) < 0.02 && Math.abs(featuredCount / (stars5 || 1) - 0.5) < 0.05 && (fiveCycles.filter((c) => c >= 120).length === 0);
console.log(ok ? '✅ 검증 통과 — 120뽑 이내 ★5 확정 · 픽업 50% 근사' : '❌ 검증 실패 — 수치 확인 필요');
process.exit(ok ? 0 : 1);
