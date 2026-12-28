import assert from 'node:assert/strict';

// Pure mirror check matching src/utils/attendance.ts formulas (no TS runtime needed)
function calcPercentage(present, total) {
  if (total <= 0) return 0;
  return (present / total) * 100;
}

function calculateBunkVerdict(present, total, targetPercent) {
  const safeTarget = Math.min(99, Math.max(1, targetPercent));
  const t = safeTarget / 100;
  if (total <= 0) return { status: 'empty', canBunk: 0, mustAttend: 0, percent: 0 };
  const percent = calcPercentage(present, total);
  const eps = 1e-9;
  if (present / total + eps >= t) {
    const canBunk = Math.max(0, Math.floor((present - t * total) / t + eps));
    return { status: canBunk === 0 ? 'borderline' : 'safe', canBunk, mustAttend: 0, percent };
  }
  const mustAttend = Math.max(1, Math.ceil((t * total - present) / (1 - t) - eps));
  return { status: 'danger', canBunk: 0, mustAttend, percent };
}

const tests = [
  ['total = 0 returns empty', () => {
    const v = calculateBunkVerdict(0, 0, 75);
    assert.equal(v.status, 'empty');
    assert.equal(v.percent, 0);
  }],
  ['30/40 at 75% is borderline (0 skips)', () => {
    const v = calculateBunkVerdict(30, 40, 75);
    assert.equal(v.status, 'borderline');
    assert.equal(v.canBunk, 0);
  }],
  ['30/41 at 75% requires 3 consecutive classes', () => {
    const v = calculateBunkVerdict(30, 41, 75);
    assert.equal(v.status, 'danger');
    assert.equal(v.mustAttend, 3);
    assert.equal(calcPercentage(33, 44), 75);
  }],
  ['30/35 at 75% allows exactly 5 skips', () => {
    const v = calculateBunkVerdict(30, 35, 75);
    assert.equal(v.status, 'safe');
    assert.equal(v.canBunk, 5);
    assert.equal(calcPercentage(30, 40), 75);
  }],
  ['0/5 at 65% requires 10 consecutive classes', () => {
    const v = calculateBunkVerdict(0, 5, 65);
    assert.equal(v.status, 'danger');
    assert.equal(v.mustAttend, 10);
    assert.ok(calcPercentage(10, 15) >= 65);
  }],
  ['target = 99% clamps safely without divide-by-zero', () => {
    const v = calculateBunkVerdict(9, 10, 99);
    assert.equal(v.status, 'danger');
    assert.ok(Number.isFinite(v.mustAttend) && v.mustAttend > 0);
  }],
  ['target = 100% clamps safely to 99%', () => {
    const v = calculateBunkVerdict(1, 2, 100);
    assert.ok(Number.isFinite(v.mustAttend));
  }],
];

let passed = 0;
for (const [name, fn] of tests) {
  fn();
  passed += 1;
  console.log(`PASS  ${name}`);
}
console.log(`\nMath Summary: ${passed}/${tests.length} passed`);
