import test from 'node:test';
import assert from 'node:assert/strict';
import { getRoute } from '../registry/routes';
import { record, valueStep } from './watch';
import type { Rate } from './rates';

const nysa = getRoute('nysa-rwa-prime')!;
const t0 = Date.UTC(2026, 11, 21, 0, 20);
const rate = (min: number, value: number): Rate => ({ apy: 0.1, tvl: 1, deposits: 419_000, tokenValue: value, source: 'test', updatedAt: t0 + min * 60_000 }) as Rate;

function run(id: string, values: number[]) {
  const config = { ...nysa, id };
  const found = [];
  values.forEach((v, i) => {
    const step = record(id, rate(i, v))!;
    const f = valueStep(config, step.before, step.after, null, 0.1);
    if (f) found.push(f.kind);
  });
  return found;
}

test('one high reading out of step never becomes a fall (Nysa RWA Prime, 21 Dec 2026)', () => {
  assert.deepEqual(run('nysa-a', [1.50939, 1.50939, 1.510836, 1.50941, 1.50941, 1.50942]), []);
});

test('a real fall that holds is still caught', () => {
  assert.deepEqual(run('nysa-b', [1.50939, 1.50939, 1.50939, 1.5080, 1.5080]), ['value-fall']);
});

test('learned lines: a quiet pool tightens inside an epoch, a busy route keeps its own wider outflow line', async () => {
  const { watchLines, valueMoveFinding } = await import('./watch');
  const quiet = { up: 0.0002, down: -0.00001, outflow: 0.01, inEpochUp: 0.00001, inEpochReadings: 3000, readings: 4000, since: null };
  const lines = watchLines(quiet);
  assert.equal(lines.jump, 0.0025);
  assert.equal(lines.inEpochJump, 0.0005);
  assert.equal(lines.outflow, 0.05);
  assert.equal(watchLines({ ...quiet, outflow: 0.08 }).outflow, 0.16);
  assert.equal(watchLines(null).outflow, 0.1);
  const subject = { name: 'testSOL', unit: 'SOL', staking: true };
  // 0.1% inside one epoch: under the old 0.25% line, over this pool's learned one
  const push = valueMoveFinding(subject, { at: 0, value: 1.0, epoch: 900 }, { at: 15_000, value: 1.001, epoch: 900 }, quiet, 0.07);
  assert.equal(push?.kind, 'value-jump');
  // the same move across an epoch update is staking, not a push
  assert.equal(valueMoveFinding(subject, { at: 0, value: 1.0, epoch: 900 }, { at: 15_000, value: 1.001, epoch: 901 }, quiet, 0.07), null);
});
