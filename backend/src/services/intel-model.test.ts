import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRows, fit } from './intel-model';

const H = 3_600_000;

test('rows label trouble that follows within a day, and the fit scores those hours above calm ones', () => {
  // A route whose deposits slip a little two hours before each run
  const snaps = [];
  let deposits = 1000;
  for (let i = 0; i < 24 * 40; i++) {
    const day = Math.floor(i / 24);
    const hourOfDay = i % 24;
    if (day % 4 === 0 && hourOfDay === 10) deposits *= 0.97;
    if (day % 4 === 0 && hourOfDay === 12) deposits *= 0.7;
    if (day % 4 === 2 && hourOfDay === 0) deposits = 1000;
    snaps.push({ at: i * H, apy: 0.05, tvl: deposits, deposits, value: 1, withdrawable: deposits, safety: 90 });
  }
  const rows = buildRows(snaps, [], []);
  assert.ok(rows.some((r) => r.trouble));
  assert.ok(rows.some((r) => !r.trouble));
  const model = fit(rows);
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const troubled = mean(rows.filter((r) => r.trouble).map((r) => model.score(r.x)));
  const calm = mean(rows.filter((r) => !r.trouble).map((r) => model.score(r.x)));
  assert.ok(troubled > calm, `trouble ${troubled} over calm ${calm}`);
});
