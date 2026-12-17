/* =============================================================================
 *  tools/special-sim.js  ·  🌟 Special Warp 확률 검증 (20만 회 시뮬레이션)
 * -----------------------------------------------------------------------------
 *  · js/special.js 의 실제 엔진(rate5 · rollGrade · pullOnce)을 그대로 불러 씁니다.
 *  · 규칙: ★★★★★ 만 스페셜 캐릭터/파트너 풀 · 그 아래 등급(SSS~E)은 일반 카드 풀
 *  · v4.02: ★5 기본 0.005% · 180뽑부터 확률 UP · 200뽑 확정 (극극극악)
 *  · node tools/special-sim.js            → 기본 200,000회
 *  · node tools/special-sim.js 500000     → 횟수 지정
 *  · (node 가 없는 환경에서는 같은 페이지에서 특수 엔진을 불러 스크립트로 돌려도 됩니다)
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

['data/pool.js', 'js/gacha.js', 'js/special.js'].forEach((rel) => {
  const code = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  vm.runInContext(code, sandbox, { filename: rel });
});

const SE = sandbox.SpecialEngine;
const N = Math.max(1, Math.floor(Number(process.argv[2]) || 200000));
const NORMAL = ['SSS', 'SS', 'S', 'A', 'B', 'C', 'D', 'E'];

/* ── 테스트용 레지스트리: ★5 픽업 1 + 픽뚫 2 (스페셜은 ★5 만 뽑기 대상) ── */
SE.setCharacters({
  sp5_a: { name: '테스트 별의 정점 A', stars: 5, ts: 1, stats: { hp: 1200, atk: 260, def: 120 } },
  sp5_b: { name: '테스트 별의 정점 B', stars: 5, offBanner: true, ts: 2, stats: { hp: 1200, atk: 260, def: 120 } },
  sp5_c: { name: '테스트 별의 정점 C', stars: 5, offBanner: true, ts: 3, stats: { hp: 1200, atk: 260, def: 120 } }
});
SE.setCharPickup('sp5_a');

const state = { owned: {}, specialTickets: N + 10, updatedAt: 0 };
SE.ensureState(state, 'character');

const counts = {};
let fiveCycles = [];
let pityHist = {};
let guaranteedCount = 0;
let featuredCount = 0;
let offCount = 0;
let badNormal = 0;      // ★5 가 아닌 결과가 일반 카드가 아니면 증가
let maxGap = 0;
let sinceFive = 0;

for (let i = 0; i < N; i++) {
  const r = SE.pullOnce(state, Math.random, 'character');
  if (r.error) throw new Error('pull error: ' + r.error);
  counts[r.grade] = (counts[r.grade] || 0) + 1;
  sinceFive += 1;
  if (r.stars === 5) {
    fiveCycles.push(r.cycle);
    guaranteedCount += r.guaranteed ? 1 : 0;
    featuredCount += r.featured ? 1 : 0;
    offCount += r.featured ? 0 : 1;
    const bucket = r.cycle >= 200 ? '200' : (r.cycle >= 190 ? '190-199' : (r.cycle >= 180 ? '180-189' : '1-179'));
    pityHist[bucket] = (pityHist[bucket] || 0) + 1;
    if (sinceFive > maxGap) maxGap = sinceFive;
    sinceFive = 0;
  } else if (!NORMAL.includes(r.grade) || !r.card || r.card.special) {
    badNormal += 1;     // ★5 스페셜 카드가 하위 등급 대체로 나오면 여기서 잡힙니다
  }
}

const stars5 = counts['★5'] || 0;
const avgCycle = fiveCycles.reduce((a, b) => a + b, 0) / (fiveCycles.length || 1);
const sorted = fiveCycles.slice().sort((a, b) => a - b);
const pct = (q) => sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] : 0;
const fmtPct = (x) => (x * 100).toFixed(3) + '%';

console.log('=== Special Warp · ★5 확률 시뮬레이션 ===');
console.log('시뮬레이션 뽑기 수 : ' + N.toLocaleString('ko-KR'));
console.log('');
console.log('[등급 분포]');
['★5'].concat(NORMAL).forEach((g) => {
  if (!counts[g]) return;
  console.log('  ' + g + ' : ' + counts[g].toLocaleString('ko-KR') + '회 (' + fmtPct(counts[g] / N) + ')');
});
console.log('');
console.log('[★5 천장]');
console.log('  ★5 획득        : ' + stars5.toLocaleString('ko-KR') + '회');
console.log('  평균 획득 간격  : ' + avgCycle.toFixed(2) + '뽑');
console.log('  중간값(50%)     : ' + pct(0.5) + '뽑 · 90%: ' + pct(0.9) + '뽑 · 최악: ' + maxGap + '뽑');
console.log('  최단            : ' + (sorted[0] || 0) + '뽑');
console.log('  천장(200뽑) 비율: ' + fmtPct((fiveCycles.filter((c) => c >= 200).length) / (fiveCycles.length || 1)));
console.log('  구간 분포       : ' + Object.keys(pityHist).sort().map((k) => k + '=' + pityHist[k]).join(' · '));
console.log('');
console.log('[50:50 픽업 규칙]');
console.log('  픽업            : ' + featuredCount.toLocaleString('ko-KR') + '회 (' + fmtPct(featuredCount / (stars5 || 1)) + ')');
console.log('  픽뚫            : ' + offCount.toLocaleString('ko-KR') + '회 (' + fmtPct(offCount / (stars5 || 1)) + ')');
console.log('  확천 발동       : ' + guaranteedCount.toLocaleString('ko-KR') + '회');
console.log('');
console.log('[★5 아래 = 일반 카드]');
console.log('  하위 등급 결과가 일반 카드가 아닌 경우 : ' + badNormal + '회');
console.log('');
console.log('[소프트 피티 곡선]');
[178, 179, 180, 182, 185, 190, 195, 198, 199, 200].forEach((n) => {
  console.log('  ' + n + '뽑째 ★5 확률 : ' + SE.rate5(n - 1).toFixed(2) + '%');
});
console.log('');
const sumNormal = NORMAL.reduce((a, g) => a + (counts[g] || 0), 0);
const ok = badNormal === 0
  && maxGap <= 200
  && (fiveCycles.filter((c) => c >= 200).length === 0)
  && SE.rate5(199) === 100
  && Math.abs(SE.rate5(0) - 0.005) < 1e-9
  && NORMAL.every((g) => g === 'B' || (counts[g] || 0) > 0)
  && sumNormal + stars5 === N
  && Math.abs(featuredCount / (stars5 || 1) - 0.5) < 0.05;
console.log(ok ? '✅ 검증 통과 — ★5 기본 0.005% · 200뽑 이내 확정 · 하위 등급은 전부 일반 카드 · 픽업 50% 근사' : '❌ 검증 실패 — 수치 확인 필요');
process.exit(ok ? 0 : 1);
