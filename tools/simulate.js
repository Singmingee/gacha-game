/* =============================================================================
 *  tools/simulate.js  ·  뽑기 엔진 로직 검증 (node tools/simulate.js)
 *  - 새 천장 규칙: 80뽑 소프트 피티(확률 상승) + 160뽑 확정 / 50% 픽뚫 / 확천
 *  - 불변식 검사 + 확률·도달 분포 통계 + "운이 0인 계정" 강제 천장 검사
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
const CFG = ctx.GAME_CONFIG;
const HARD = CFG.hardPity;          // 160
const SOFT = CFG.softPityStart;     // 74

/* 시드 기반 난수 (재현 가능) */
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const failures = [];
const rng = mulberry32(20261216);
const N = 300000;
const state = E.createState();
state.tickets = N + 10;

let maxCycle = 0;
let maxToPickup = 0;
let sincePickup = 0;
let lastOffrate = null;
const cycles = [];

for (let i = 0; i < N; i++) {
  const r = E.pullOnce(state, rng);
  if (r.error) { failures.push('ticket error at ' + i); break; }
  sincePickup++;

  if (r.grade === 'SSS+') {
    cycles.push(r.cycle);
    if (r.cycle > maxCycle) maxCycle = r.cycle;

    /* 불변식 1: 하드 천장 160뽑을 넘길 수 없다 */
    if (r.cycle > HARD) failures.push(`pity overflow: cycle=${r.cycle} at pull ${r.index}`);
    /* 불변식 2: 천장 강제(fromPity)는 160뽑째에서만 */
    if (r.fromPity && r.cycle !== HARD) failures.push(`forced too early: cycle=${r.cycle} at ${r.index}`);
    /* 불변식 3: 159뽑 이하에서 SSS+ 가 나왔다면 강제가 아니어야 한다 */
    if (r.cycle === HARD && !r.fromPity) failures.push(`160th pull not forced at ${r.index}`);
    /* 불변식 4: 확천 상태에서는 반드시 픽업 */
    if (lastOffrate && !r.featured) failures.push(`guarantee violated at pull ${r.index} (cycle ${r.cycle})`);
    if (r.guaranteed && !r.featured) failures.push(`guaranteed result not featured at ${r.index}`);
    /* 불변식 5: 픽업까지 걸린 뽑기 수 ≤ 160 */
    if (r.featured) {
      if (sincePickup > maxToPickup) maxToPickup = sincePickup;
      if (sincePickup > HARD) failures.push(`pickup took ${sincePickup} pulls (pull ${r.index})`);
      sincePickup = 0;
      lastOffrate = null;
    } else {
      lastOffrate = r;   // 픽뚫 → 다음 SSS+ 는 확천
      sincePickup = 0;
    }
  }
  /* 픽뚫 후 다음 SSS+ 까지 160 초과 금지 */
  if (lastOffrate && state.pity > HARD) failures.push(`gap after offrate ${state.pity} at pull ${r.index}`);
}

/* ── 통계 ─────────────────────────────────────────────── */
const s = E.computeStats(state);
const counts = state.gradeCounts;
const pct = (n) => ((n / N) * 100).toFixed(3) + '%';
const line = (label, val) => console.log('  ' + label.padEnd(22, ' ') + val);
const sorted = cycles.slice().sort((a, b) => a - b);
const q = (p) => sorted[Math.floor(p * (sorted.length - 1))];
const band = (lo, hi) => cycles.filter((c) => c >= lo && c <= hi).length;

console.log('\n=== 시뮬레이션 결과 (' + N.toLocaleString() + '회 연속 뽑기) ===');
console.log('[등급 분포]');
E.ORDER.slice().reverse().forEach((g) => {
  line(g, String(counts[g]).padStart(7) + '   ' + pct(counts[g]));
});
console.log('[SSS+ 통계]');
line('SSS+ 획득', s.sssPlusCount);
line('평균 천장(뽑)', s.avgCycle.toFixed(2));
line('중앙값 / 최소 / 최대', q(0.5) + ' / ' + s.bestCycle + ' / ' + s.worstCycle);
line('도달 구간 분포', '≤80: ' + band(1, 80) + ' · 81~90: ' + band(81, 90) +
  ' · 91~100: ' + band(91, 100) + ' · 101~120: ' + band(101, 120) + ' · 121~159: ' + band(121, 159) +
  ' · 160: ' + band(160, 160));
line('80뽑 초과 비율', ((band(81, HARD) / cycles.length) * 100).toFixed(2) + '%');
line('160뽑 확정 발동', s.pityCount + ' (' + ((s.pityCount / s.sssPlusCount) * 100).toFixed(3) + '%)');
line('픽업', s.pickupCount);
line('픽뚫', s.offrateCount);
line('확천 획득', s.guaranteedCount);
line('반천장 승률', (s.fiftyFiftyRate * 100).toFixed(2) + '% (' + s.fiftyFiftyWins + '/' + s.fiftyFiftyAttempts + ')');
line('픽업까지 최대 뽑기', maxToPickup);
line('180일 환산 1회당', (s.totalPulls / s.sssPlusCount).toFixed(2) + '뽑/SSS+');

/* 소프트 피티 구간에 들어간 경우(74뽑까지 SSS+ 없음)의 도달 분포 */
const softArrivals = cycles.filter((c) => c >= SOFT).sort((a, b) => a - b);
const sq = (p) => softArrivals[Math.floor(p * (softArrivals.length - 1))];
console.log('[소프트 피티 진입 후 도달 분포] (' + softArrivals.length + '회)');
line('평균 / 중앙값', (softArrivals.reduce((a, b) => a + b, 0) / softArrivals.length).toFixed(2) + ' / ' + sq(0.5));
line('25% / 75% / 90%', sq(0.25) + ' / ' + sq(0.75) + ' / ' + sq(0.9));
line('80~95뽑 비율', ((softArrivals.filter((c) => c >= 80 && c <= 95).length / softArrivals.length) * 100).toFixed(2) + '%');

/* ── 확률 곡선 검증 ───────────────────────────────────── */
console.log('\n[SSS+ 확률 곡선 (%)]');
const marks = [1, 60, 73, 74, 78, 80, 85, 90, 100, 120, 140, 155, 159, 160];
console.log('  ' + marks.map((n) => n + '뽑 ' + E.sssPlusRate(n - 1).toFixed(2)).join(' · '));
let monoOK = true, underHundred = true;
for (let n = 2; n <= HARD; n++) {
  if (E.sssPlusRate(n - 1) + 1e-9 < E.sssPlusRate(n - 2)) monoOK = false;
  if (n <= 159 && E.sssPlusRate(n - 1) >= 100) underHundred = false;
}

console.log('\n[규칙 검증]');
console.log('  최대 천장 사이클        ' + maxCycle + ' (≤' + HARD + ' ' + (maxCycle <= HARD ? 'OK' : 'FAIL') + ')');
console.log('  최대 픽업 소요          ' + maxToPickup + ' (≤' + HARD + ' ' + (maxToPickup <= HARD ? 'OK' : 'FAIL') + ')');
console.log('  불변식 위반 건수        ' + failures.length + (failures.length ? ' FAIL' : ' OK'));
if (failures.length) failures.slice(0, 10).forEach((f) => console.log('   ! ' + f));
console.log('  확률 단조 증가          ' + (monoOK ? 'OK' : 'FAIL'));
console.log('  159뽑까지 100% 미만     ' + (underHundred ? 'OK' : 'FAIL'));
console.log('  160뽑째 100%             ' + (E.sssPlusRate(HARD - 1) === 100 ? 'OK' : 'FAIL'));
console.log('  80뽑째 확률              ' + E.sssPlusRate(79).toFixed(2) + '%');

/* ── 운이 0인 계정: 160뽑째 반드시 SSS+ 확정 ────────────── */
console.log('\n[160뽑 확정 강제 검사 — SSS+ 난수가 절대 안 걸리는 계정]');
const unluckyRng = (() => { let i = 0; return () => 0.999999; })();
const stForce = E.createState();
stForce.tickets = 1000;
let firstPlusAt = 0;
for (let i = 1; i <= HARD + 5; i++) {
  const r = E.pullOnce(stForce, unluckyRng);
  if (r.grade === 'SSS+' && !firstPlusAt) firstPlusAt = i;
  if (i === HARD - 1 && r.grade === 'SSS+') failures.push('159th pull was SSS+ without any luck');
}
console.log('  첫 SSS+ 도달            ' + firstPlusAt + '뽑 (160 ' + (firstPlusAt === HARD ? 'OK' : 'FAIL') + ')');
if (firstPlusAt !== HARD) failures.push('forced hard pity failed: first SSS+ at ' + firstPlusAt);

/* ── 확률표 검증 ──────────────────────────────────────── */
const sum = E.rateTable().reduce((a, b) => a + b.rate, 0);
console.log('  기본 확률 합계          ' + sum.toFixed(2) + '% ' + (Math.abs(sum - 100) < 0.001 ? 'OK' : 'FAIL'));


/* ── 상시 배너: 초보 50뽑 확정 → 이후 160뽑 확정 ───────── */
console.log('\n[상시 배너 천장]');
const stStd = E.createState();
stStd.stdTickets = 1000;
let firstStd = 0;
for (let i = 1; i <= 60; i++) {
  const r = E.pullOnce(stStd, unluckyRng, 'standard');
  if (r.error) { failures.push('standard error: ' + r.error); break; }
  if (r.grade === 'SSS+' && !firstStd) firstStd = i;
}
console.log('  초보 첫 SSS+ (난수 0)   ' + firstStd + '뽑 (50 ' + (firstStd === 50 ? 'OK' : 'FAIL') + ')');
if (firstStd !== 50) failures.push('standard beginner pity failed: ' + firstStd);
stStd.stdPity = 0; stStd.stdTickets = 1000;
let secondStd = 0;
for (let i = 1; i <= 170; i++) {
  const r = E.pullOnce(stStd, unluckyRng, 'standard');
  if (r.grade === 'SSS+' && !secondStd) secondStd = i;
}
console.log('  이후 두 번째 SSS+       ' + secondStd + '뽑 (160 ' + (secondStd === 160 ? 'OK' : 'FAIL') + ')');
if (secondStd !== 160) failures.push('standard hard pity failed: ' + secondStd);

/* ── 🔁 복각 배너 — 잠금/지정 캐릭터/한정 천장 공유 ─────────────────────── */
console.log('\n[복각 배너]');
const stR = E.createState();
stR.rerunTickets = 0; stR.tickets = 500; stR.stdTickets = 500;
E.setRerun(null);
console.log('  미지정 잠금            ' + (E.pullOnce(stR, mulberry32(1), 'rerun').error === 'RERUN_LOCKED' ? 'OK' : 'FAIL'));
if (E.pullOnce(stR, mulberry32(1), 'rerun').error !== 'RERUN_LOCKED') failures.push('rerun lock failed');
const rrId = (E.BY_GRADE['SSS+'][2] || {}).id;
E.setRerun(rrId);
const rr = E.rerunCard();
const rngR = mulberry32(2026);
let rrPlus = 0, rrWrong = 0, rrOff = 0;
for (let i = 0; i < 4000; i++) {
  const r = E.pullOnce(stR, rngR, 'rerun');
  if (r.error) { failures.push('rerun pull error ' + r.error); break; }
  if (r.banner !== 'rerun') failures.push('rerun banner tag wrong: ' + r.banner);
  if (r.grade === 'SSS+') {
    rrPlus++;
    if (r.featured) { if (!rr || r.cardId !== rr.id) rrWrong++; } else rrOff++;
  }
}
console.log('  지정 캐릭터             ' + (rr ? rr.id + ' (' + rr.name + ')' : 'none'));
console.log('  SSS+ 획득/오답           ' + rrPlus + ' / ' + rrWrong + ' (픽뚫 ' + rrOff + ')');
console.log('  한정 천장(state.pity)   ' + stR.pity + ' (공유 OK)');
console.log('  복각 누적 카운트         ' + JSON.stringify(stR.pullByBanner));
if (rrWrong) failures.push('rerun featured card wrong x' + rrWrong);
if (!stR.pullByBanner.rerun) failures.push('rerun counter missing');
E.setRerun(null);

/* ── 🔥 비틱 확률 — 첫 10연차에서 SSS+ / 10연차 다중 SSS+ ─────────────── */
console.log('\n[비틱 확률 — 계정마다 새 상태에서 10연차 1회]');
const BATCH = 200000;
let oneRun = mulberry32(424242);
let any = 0, two = 0, three = 0, maxInBatch = 0, earlyFirst = 0;
for (let i = 0; i < BATCH; i++) {
  const stB = E.createState();
  stB.tickets = 10; stB.stdTickets = 10;
  const out = E.pullMany(stB, 10, oneRun, 'pickup');
  if (out.error) { failures.push('batch error: ' + out.error); break; }
  const k = out.results.filter((r) => r.grade === 'SSS+').length;
  if (k >= 1) any++;
  if (k >= 2) two++;
  if (k >= 3) three++;
  if (k > maxInBatch) maxInBatch = k;
  const first = out.results.find((r) => r.grade === 'SSS+');
  if (first && first.cycle <= 15) earlyFirst++;
}
const pctOf = (a) => ((a / BATCH) * 100).toFixed(4) + '%';
console.log('  10연차 SSS+ 1장 이상     ' + any + ' / ' + BATCH + '  (' + pctOf(any) + ')');
console.log('  10연차 SSS+ 2장 이상     ' + two + '  (' + pctOf(two) + ')');
console.log('  10연차 SSS+ 3장 이상     ' + three + '  (' + pctOf(three) + ')');
console.log('  한 10연차 최대 SSS+      ' + maxInBatch + '장');
console.log('  15뽑 이내 SSS+ (비틱)     ' + earlyFirst + '  (' + pctOf(earlyFirst) + ')');
if (maxInBatch < 2) failures.push('multi-SSS+ in one 10-pull never happened');

/* ── 뽑기 기록(state.history / pullByBanner) 검증 ───────── */
console.log('\n[기록 저장 검증]');
const stLog = E.createState();
stLog.tickets = 100; stLog.stdTickets = 100;
const lr = mulberry32(777);
for (let i = 0; i < 30; i++) E.pullOnce(stLog, lr, i % 3 === 0 ? 'standard' : 'pickup');
const lastH = stLog.history[stLog.history.length - 1];
console.log('  history 마지막 항목     ' + JSON.stringify({ i: lastH.i, b: lastH.b, p: lastH.p, s: lastH.s }));
console.log('  pullByBanner            ' + JSON.stringify(stLog.pullByBanner));
const logOK = stLog.history.length === 30 && stLog.pullByBanner.pickup + stLog.pullByBanner.standard === 30 &&
  lastH.p != null && stLog.pullByBanner.standard === 10;
console.log('  누적 카운트 일치        ' + (logOK ? 'OK' : 'FAIL'));
if (!logOK) failures.push('history/pullByBanner bookkeeping failed');

process.exit(failures.length ? 1 : 0);
