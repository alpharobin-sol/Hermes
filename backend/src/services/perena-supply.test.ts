import { test } from 'node:test';
import assert from 'node:assert/strict';
import { daysToRebuild } from './supply-history';
import { apyFromAnchors } from './perena';

const NOW = Date.UTC(2027, 0, 2, 11);
const day = (age: number) => new Date(NOW - age * 86_400_000).toISOString().slice(0, 10);
const month = Array.from({ length: 30 }, (_, i) => day(i));

test('a full month needs no rebuild, and today is never counted as missing', () => {
  assert.equal(daysToRebuild(month, NOW), 0);
  assert.equal(daysToRebuild(month.slice(1), NOW), 0);
});

test('a rebuild goes back to the oldest missing day, and no further', () => {
  assert.equal(daysToRebuild(month.filter((d) => ![day(1), day(2), day(3)].includes(d)), NOW), 3);
  assert.equal(daysToRebuild([], NOW), 29);
});

test("USD*'s APY comes from the newest price the vault keeps that is a week old", () => {
  // Read from the vault on 2 Jan 2027
  const now = 1_798_886_731;
  const anchors = [{ price: 1.124888, at: 1_798_647_307 }, { price: 1.122827, at: 1_798_042_507 }];
  const result = apyFromAnchors(1.125634, now, anchors)!;
  assert.ok(result.days > 9.7 && result.days < 9.8);
  assert.ok(result.apy > 9.5 && result.apy < 10);
});

test('no price a week old, or an empty one, gives no APY', () => {
  assert.equal(apyFromAnchors(1.12, 1_798_886_731, [{ price: 1.11, at: 1_798_886_731 - 86_400 }, { price: 0, at: 0 }, { price: NaN, at: NaN }]), null);
});
