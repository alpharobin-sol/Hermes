import { test } from 'node:test';
import assert from 'node:assert/strict';
import { beatOf } from './swap';

test('the next best route shows only when it pays less', () => {
  assert.deepEqual(beatOf({ outAmount: 1_717_171_358n, alt: { label: 'Jupiter', outAmount: 1_717_131_717n } }), { label: 'Jupiter', bps: 0.23 });
  assert.equal(beatOf({ outAmount: 100n, alt: { label: 'DFlow', outAmount: 100n } }), undefined); // a tie
  assert.equal(beatOf({ outAmount: 100n, alt: { label: 'DFlow', outAmount: 120n } }), undefined); // the other paid more
  assert.equal(beatOf({ outAmount: 100n, alt: null }), undefined); // no other router asked
  assert.equal(beatOf({ outAmount: 1_164_631_778n, alt: { label: 'DFlow', outAmount: 1_164_630_862n } }), undefined); // under 0.01 bps
  assert.equal(beatOf({ outAmount: 100n, alt: { label: 'DFlow', outAmount: 1n } }), undefined); // an answer too far off to trust
});
