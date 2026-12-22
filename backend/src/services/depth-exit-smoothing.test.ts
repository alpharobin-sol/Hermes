import { test } from 'node:test';
import assert from 'node:assert/strict';
import { medianExitSample, type Sweep } from './depth';

const SIZE = 10_000;

// A sweep with one point at SIZE: `out` SOL received and `impact` price impact.
const sweep = (at: number, out: number | null, impact: number | null): Sweep => ({
  at,
  points: [
    { size: 10, out: out === null ? null : out / 1000, impact },
    { size: SIZE, out, impact },
  ],
});

test('median over several sweeps is the central reading', () => {
  const sweeps = [sweep(1, 900, 0.02), sweep(2, 910, 0.03), sweep(3, 905, 0.025)];
  const r = medianExitSample(sweeps, SIZE)!;
  assert.equal(r.samples, 3);
  assert.equal(r.outSol, 905); // middle of 900, 905, 910
  assert.equal(r.impact, 0.025);
});

test('a single manipulated outlier does not move the median', () => {
  // Four honest readings around 900 SOL out, plus one manipulated spike pretending the pool is far deeper.
  const honest = [sweep(1, 900, 0.03), sweep(2, 902, 0.031), sweep(3, 898, 0.029), sweep(4, 901, 0.03)];
  const attacked = [...honest, sweep(5, 5000, 0.0001)];
  const clean = medianExitSample(honest, SIZE)!;
  const withSpike = medianExitSample(attacked, SIZE)!;
  // The spike (5000) lands at the top of the sorted set, so the median barely moves (900 -> 901), not toward 5000.
  assert.ok(Math.abs(withSpike.outSol - clean.outSol) <= 2, `median moved too far: ${clean.outSol} -> ${withSpike.outSol}`);
  assert.ok(withSpike.outSol < 1000, 'a single spike must not pull the median near the manipulated value');
});

test('even sample count averages the two middle readings', () => {
  const sweeps = [sweep(1, 900, 0.02), sweep(2, 910, 0.04)];
  const r = medianExitSample(sweeps, SIZE)!;
  assert.equal(r.outSol, 905);
  assert.equal(r.impact, 0.03);
});

test('sizes with no route (null) are ignored, and all-null yields undefined', () => {
  const mixed = [sweep(1, 900, 0.02), sweep(2, null, null), sweep(3, 910, 0.02)];
  const r = medianExitSample(mixed, SIZE)!;
  assert.equal(r.samples, 2);
  assert.equal(r.outSol, 905);
  assert.equal(medianExitSample([sweep(1, null, null)], SIZE), undefined);
  assert.equal(medianExitSample([], SIZE), undefined);
});

test('a zero or negative out is not a usable reading', () => {
  const r = medianExitSample([sweep(1, 0, 0.02), sweep(2, 900, 0.02), sweep(3, 902, 0.02)], SIZE)!;
  assert.equal(r.samples, 2);
  assert.equal(r.outSol, 901);
});
