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
