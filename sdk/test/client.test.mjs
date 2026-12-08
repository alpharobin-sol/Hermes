// Offline tests: a fake fetch stands in for Hermes, so CI needs no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Hermes, HermesError, DEFAULT_BASE_URL } from '../dist/esm/index.js';

function fake(status, body, headers = {}) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
  };
  return { fetch, calls };
}

const ok = (data) => ({ data, meta: { network: 'mainnet-beta', asOf: '2026-12-07T00:00:00.000Z' } });

test('builds each endpoint path and query', async () => {
  const { fetch, calls } = fake(200, ok([]));
  const h = new Hermes({ fetch, baseUrl: 'https://api.example/' });
  await h.routes({ token: 'SOL', topRated: true });
  await h.routes({ topRated: false });
  await h.route('jito sol');
  await h.history('jito', { days: 90 });
  await h.changes('kamino-sol');
  await h.protocols();
  await h.match({ token: 'USDC', risk: 'moderate', horizon: '6m', access: 'can-wait', amount: 100 });
  await h.fills();
  await h.status();
  await h.routes({ mint: 'J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn' });
  await h.methodology();
  assert.deepEqual(
    calls.map((c) => c.url),
    [
      'https://api.example/v1/routes?token=SOL&topRated=true',
      'https://api.example/v1/routes',
      'https://api.example/v1/routes/jito%20sol',
      'https://api.example/v1/routes/jito/history?days=90',
      'https://api.example/v1/routes/kamino-sol/changes',
      'https://api.example/v1/protocols',
      'https://api.example/v1/match?token=USDC&risk=moderate&horizon=6m&access=can-wait&amount=100',
      'https://api.example/v1/swaps/fills',
      'https://api.example/v1/status',
      'https://api.example/v1/routes?mint=J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn',
      'https://api.example/v1/methodology',
    ]
  );
});

test('builds a badge address without a request', () => {
  const { fetch, calls } = fake(200, ok({}));
  const h = new Hermes({ fetch, baseUrl: 'https://api.example/' });
  assert.equal(h.badgeUrl('jitosol'), 'https://api.example/v1/badge/jitosol.svg');
  assert.equal(h.badgeUrl('kamino lend'), 'https://api.example/v1/badge/kamino%20lend.svg');
  assert.equal(calls.length, 0);
});

test('defaults to the Hermes API and sends the key only when given', async () => {
  const plain = fake(200, ok({}));
  await new Hermes({ fetch: plain.fetch }).status();
  assert.ok(plain.calls[0].url.startsWith(DEFAULT_BASE_URL + '/v1/status'));
  assert.equal(plain.calls[0].init.headers['x-api-key'], undefined);

  const keyed = fake(200, ok({}));
  await new Hermes({ fetch: keyed.fetch, apiKey: 'k_partner_0123456789' }).status();
  assert.equal(keyed.calls[0].init.headers['x-api-key'], 'k_partner_0123456789');
});

test('returns the data and meta as sent', async () => {
  const body = ok([{ id: 'jito', apy: 0.0527 }]);
  const { fetch } = fake(200, body);
  assert.deepEqual(await new Hermes({ fetch }).routes(), body);
});

test("turns Hermes's errors into HermesError", async () => {
  const { fetch } = fake(404, { error: { code: 'not_found', message: 'Unknown route.' } });
  await assert.rejects(new Hermes({ fetch }).route('nope'), (e) => e instanceof HermesError && e.status === 404 && e.code === 'not_found' && e.message === 'Unknown route.');
});

test('reads when a rate limit resets', async () => {
  const { fetch } = fake(429, { error: { code: 'rate_limited', message: 'Too many requests.' } }, { 'ratelimit-reset': '42' });
  await assert.rejects(new Hermes({ fetch }).routes(), (e) => e.status === 429 && e.code === 'rate_limited' && e.retryAfter === 42);
});

test('names an answer that is not JSON', async () => {
  const { fetch } = fake(502, '<html>Bad gateway</html>');
  await assert.rejects(new Hermes({ fetch }).status(), (e) => e.status === 502 && e.code === 'http_502');
  const ok200 = fake(200, '<html>waking up</html>');
  await assert.rejects(new Hermes({ fetch: ok200.fetch }).status(), (e) => e.code === 'bad_response');
});

test('names a network failure and a timeout', async () => {
  const down = async () => {
    throw new TypeError('fetch failed');
  };
  await assert.rejects(new Hermes({ fetch: down }).status(), (e) => e.status === 0 && e.code === 'network');
  const slow = (_url, init) =>
    new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))));
  await assert.rejects(new Hermes({ fetch: slow, timeoutMs: 20 }).status(), (e) => e.status === 0 && e.code === 'timeout');
});

test('loads from CommonJS too', async () => {
  const { createRequire } = await import('node:module');
  const cjs = createRequire(import.meta.url)('../dist/cjs/index.js');
  assert.equal(typeof cjs.Hermes, 'function');
  assert.equal(cjs.default, cjs.Hermes);
});
