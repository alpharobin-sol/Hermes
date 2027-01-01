// Tests for the Solana activity page's data: CoinGecko's answers parsed and checked, Hermes's formulas, and stake by
// country. Pure functions only: no network, no database. Run with `npm test`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCoinMarkets, parseDailyCandles, parsePools, parseTokens, isAddress, num } from './solana-activity-normalize';
import {
  byAsset,
  byDex,
  changePct,
  DAY_MS,
  herfindahl,
  liquidityThen,
  liquiditySeries,
  overview,
  pairLinks,
  poolMetrics,
  PoolView,
  ratio,
  startOfDay,
  volumeSeries,
  windowVolume,
} from './solana-activity-metrics';
import { byCountry, countryOf, ipv4, parseCountryCsv } from './stake-geo';

const SOL = 'So11111111111111111111111111111111111111112';
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const JITO = 'J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn';
const POOL_A = 'Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE';
const POOL_B = '8sLbNZoA1cfnvMJLPfp98ZLAnFSYCFApfJKMbiXNLwxj';
const POOL_C = '3ne4mWqdYuNiYrYZC9TrA3FcfuFdErghH97vNPbjicr1';

const poolRow = (address: string, overrides: Record<string, unknown> = {}, rel: Record<string, unknown> = {}) => ({
  id: `solana_${address}`,
  type: 'pool',
  attributes: {
    address,
    name: 'SOL / USDC',
    reserve_in_usd: '1000000.5',
    pool_created_at: '2024-01-01T00:00:00Z',
    volume_usd: { h1: '100', h6: '600', h24: '2400' },
    price_change_percentage: { h1: '0.1', h6: '-1', h24: '2.5' },
    base_token_price_usd: '55.5',
    quote_token_price_usd: '1',
    transactions: { h6: { buys: 30, sells: 20 }, h24: { buys: 100, sells: 100, buyers: 40, sellers: 50, unique_traders: 80 } },
    ...overrides,
  },
  relationships: {
    base_token: { data: { id: `solana_${SOL}`, type: 'token' } },
    quote_token: { data: { id: `solana_${USDC}`, type: 'token' } },
    dex: { data: { id: 'orca', type: 'dex' } },
    ...rel,
  },
});

const included = [
  { id: `solana_${SOL}`, type: 'token', attributes: { address: SOL, symbol: 'SOL', name: 'Wrapped SOL', decimals: 9, coingecko_coin_id: 'wrapped-solana' } },
  { id: `solana_${USDC}`, type: 'token', attributes: { address: USDC, symbol: 'USDC', name: 'USD Coin', decimals: 6, coingecko_coin_id: 'usd-coin' } },
  { id: 'orca', type: 'dex', attributes: { name: 'Orca' } },
];

// ---- Normalization ----

test('numbers: strings and numbers parse, junk stays null, never zero', () => {
  assert.equal(num('12.5'), 12.5);
  assert.equal(num(3), 3);
  assert.equal(num(null), null);
  assert.equal(num(''), null);
  assert.equal(num('abc'), null);
  assert.equal(num('Infinity'), null);
  assert.equal(isAddress(SOL), true);
  assert.equal(isAddress('0x88e6a0c2ddd26feeb64f039a2c41296fcb3f5640'), false);
  assert.equal(isAddress('solana_abc'), false);
});

test('pools: a good pool parses with tokens, DEX and every field', () => {
  const parsed = parsePools({ data: [poolRow(POOL_A)], included }, 1000);
  assert.equal(parsed.pools.length, 1);
  const pool = parsed.pools[0];
  assert.equal(pool.address, POOL_A);
  assert.equal(pool.dexId, 'orca');
  assert.equal(pool.baseMint, SOL);
  assert.equal(pool.quoteMint, USDC);
  assert.equal(pool.liquidityUsd, 1000000.5);
  assert.deepEqual(pool.volumeUsd, { h1: 100, h6: 600, h24: 2400 });
  assert.equal(pool.tx24h?.buys, 100);
  assert.equal(pool.tx24h?.traders, 80);
  assert.equal(pool.createdAt, Date.parse('2024-01-01T00:00:00Z'));
  assert.equal(pool.observedAt, 1000);
  assert.equal(parsed.tokens.get(SOL)?.coinId, 'wrapped-solana');
  assert.equal(parsed.dexes.get('orca'), 'Orca');
  assert.equal(parsed.rejected.total, 0);
});

test('pools: bad rows are rejected by reason, never kept as zeros', () => {
  const rows = [
    poolRow(POOL_A, { reserve_in_usd: '-97.3' }), // CoinGecko returned this for a new pool
    poolRow(POOL_B, { reserve_in_usd: null }),
    poolRow(POOL_C, { reserve_in_usd: '0' }),
    { ...poolRow(POOL_A), id: `eth_${POOL_A}` },
    poolRow('not-an-address'),
    poolRow(POOL_B, {}, { base_token: { data: { id: 'solana_xyz' } } }),
    poolRow(POOL_C, {}, { quote_token: { data: { id: `solana_${SOL}` } } }), // the same token on both sides
    'junk',
  ];
  const parsed = parsePools({ data: rows, included }, 1000);
  assert.equal(parsed.pools.length, 0);
  assert.equal(parsed.received, 8);
  assert.deepEqual(parsed.rejected.toJSON(), { 'no-liquidity': 2, 'bad-number': 1, 'not-solana': 1, 'bad-address': 1, 'bad-token': 2, 'bad-row': 1 });
});

test('pools: a missing volume or count stays null', () => {
  const parsed = parsePools({ data: [poolRow(POOL_A, { volume_usd: { h24: null }, transactions: {} })], included: [] }, 1);
  assert.equal(parsed.pools[0].volumeUsd.h24, null);
  assert.equal(parsed.pools[0].tx24h, null);
});

test('pools: names from token creators lose control characters and are capped', () => {
  const parsed = parsePools({ data: [poolRow(POOL_A, { name: `A\u0000B\n${'x'.repeat(200)}` })], included: [] }, 1);
  assert.equal(parsed.pools[0].name!.includes('\u0000'), false);
  assert.equal(parsed.pools[0].name!.length, 80);
});

test('tokens, markets and candles parse and reject junk', () => {
  const tokens = parseTokens(
    {
      data: [
        { id: `solana_${JITO}`, type: 'token', attributes: { address: JITO, symbol: 'JitoSOL', coingecko_coin_id: 'jito-staked-sol', price_usd: '73.08', total_reserve_in_usd: '4483173.4', volume_usd: { h24: '2169728' }, market_cap_usd: null } },
        { id: 'solana_bad', type: 'token', attributes: { address: 'bad' } },
      ],
    },
    5
  );
  assert.equal(tokens.assets.length, 1);
  assert.equal(tokens.assets[0].liquidityUsd, 4483173.4);
  assert.equal(tokens.assets[0].marketCapUsd, null);
  assert.equal(tokens.rejected.total, 1);

  const markets = parseCoinMarkets([{ id: 'jito-staked-sol', current_price: 73, price_change_percentage_7d_in_currency: -4.2 }, { id: 'BAD ID' }]);
  assert.equal(markets.length, 1);
  assert.equal(markets[0].changePct.d7, -4.2);
  assert.equal(markets[0].changePct.d30, null);

  const day = Date.UTC(2026, 11, 10) / 1000;
  const candles = parseDailyCandles({
    data: { attributes: { ohlcv_list: [[day + 86400, 1, 1, 1, 2, 50], [day, 1, 1, 1, 1, 100], [day, 1, 1, 1, 1, -1], [0, 1, 1, 1, 1, 1], [day + 172800, 1, 1, 1, 0, 5], 'x'] } },
  });
  assert.deepEqual(candles.map((c) => c.volumeUsd), [100, 50]);
  assert.equal(candles[0].day, day * 1000);
});

// ---- Formulas ----

const NOW = Date.UTC(2026, 11, 15, 12);
const TODAY = startOfDay(NOW);

function view(address: string, opts: { liquidity?: number; dex?: string; base?: string; quote?: string; h24?: number | null; days?: Record<number, number>; createdAt?: number | null; readings?: { at: number; usd: number; round: number }[]; tx6?: number; tx24?: number } = {}): PoolView {
  const candles = Object.entries(opts.days ?? {}).map(([ago, volume]) => ({ day: TODAY - Number(ago) * DAY_MS, closeUsd: 1, volumeUsd: volume }));
  return {
    obs: {
      address,
      name: address.slice(0, 4),
      dexId: opts.dex ?? 'orca',
      baseMint: opts.base ?? SOL,
      quoteMint: opts.quote ?? USDC,
      liquidityUsd: opts.liquidity ?? 1_000_000,
      volumeUsd: { h1: null, h6: null, h24: opts.h24 === undefined ? 500_000 : opts.h24 },
      priceChangePct: { h1: null, h6: null, h24: null },
      basePriceUsd: null,
      quotePriceUsd: null,
      tx6h: opts.tx6 === undefined ? null : { buys: opts.tx6, sells: 0, buyers: null, sellers: null, traders: null },
      tx24h: opts.tx24 === undefined ? null : { buys: opts.tx24 / 2, sells: opts.tx24 / 2, buyers: null, sellers: null, traders: null },
      createdAt: opts.createdAt === undefined ? Date.UTC(2024, 0, 1) : opts.createdAt,
      observedAt: NOW,
    },
    firstSeenAt: NOW - 10 * DAY_MS,
    sources: ['top'],
    candles: opts.days ? { candles: candles.sort((a, b) => a.day - b.day), fetchedAt: TODAY + 3600_000 } : null,
    readings: opts.readings ?? [],
  };
}

const days = (from: number, to: number, value: number) => Object.fromEntries(Array.from({ length: to - from + 1 }, (_, i) => [from + i, value]));

test('ratios and changes never divide by zero', () => {
  assert.equal(ratio(5, 0), null);
  assert.equal(ratio(5, null), null);
  assert.equal(changePct(110, 100), 10.000000000000009);
  assert.equal(changePct(5, 0), null);
  assert.equal(changePct(null, 10), null);
});

test('7d volume: the last 7 full days against the 7 before', () => {
  const v = view(POOL_A, { days: { ...days(1, 7, 200_000), ...days(8, 14, 100_000), 0: 999_999 } });
  const w = windowVolume(v, '7d');
  assert.equal(w.usd, 1_400_000); // today's partial day is left out
  assert.equal(w.previousUsd, 700_000);
  assert.equal(Math.round(w.changePct!), 100);
  assert.equal(w.complete, true);
  assert.equal(w.basis, 'full-days');
});

test('7d volume: a day with no candle counts as zero once the pool existed, unknown before', () => {
  const traded = windowVolume(view(POOL_A, { days: { 1: 100_000, 3: 100_000, 8: 200_000, 14: 1 } }), '7d');
  assert.equal(traded.usd, 200_000);
  assert.equal(traded.complete, true);
  const young = windowVolume(view(POOL_A, { days: { 1: 100_000, 2: 100_000 }, createdAt: TODAY - 3 * DAY_MS }), '7d');
  assert.equal(young.usd, null);
  assert.equal(young.changePct, null);
  assert.equal(young.complete, false);
});

test('a change needs the earlier period above the floor', () => {
  const tiny = windowVolume(view(POOL_A, { days: { ...days(1, 7, 10_000), ...days(8, 14, 10) } }), '7d');
  assert.equal(tiny.changePct, null); // $70 the week before is under $100,000
  assert.equal(tiny.usd, 70_000);
});

test('24h volume is rolling, its change compares full days', () => {
  const w = windowVolume(view(POOL_A, { h24: 123, days: { 1: 60_000, 2: 30_000 } }), '24h');
  assert.equal(w.usd, 123);
  assert.equal(w.basis, 'rolling-24h');
  assert.equal(Math.round(w.changePct!), 100);
  const missing = windowVolume(view(POOL_A, { h24: null }), '24h');
  assert.equal(missing.usd, null);
});

test('liquidity change uses the reading closest to 24 hours earlier, or none', () => {
  const readings = [
    { at: NOW - DAY_MS - 30 * 60_000, usd: 800_000, round: 1 },
    { at: NOW - DAY_MS + 10 * 60_000, usd: 900_000, round: 2 },
    { at: NOW - HOUR, usd: 950_000, round: 3 },
  ];
  assert.equal(liquidityThen(readings, NOW)?.usd, 900_000);
  assert.equal(liquidityThen([{ at: NOW - 2 * HOUR, usd: 1, round: 1 }], NOW), null);
  const m = poolMetrics(view(POOL_A, { liquidity: 990_000, readings }), '24h', NOW);
  assert.equal(Math.round(m.liquidityChange24hPct!), 10);
});
const HOUR = 3600_000;

test('turnover, activity trend and buy share', () => {
  const m = poolMetrics(view(POOL_A, { liquidity: 2_000_000, days: { ...days(1, 7, 400_000), ...days(8, 14, 400_000) }, tx6: 50, tx24: 100 }), '7d', NOW);
  assert.equal(m.dailyTurnover, 0.2); // 400k a day on 2M
  assert.equal(m.activityTrendPct, 100); // 50 in 6h × 4 = 200 against 100
  assert.equal(m.buyShare24h, 0.5);
  const none = poolMetrics(view(POOL_A, { tx24: 0, tx6: 0 }), '24h', NOW);
  assert.equal(none.activityTrendPct, null);
  assert.equal(none.buyShare24h, null);
});

test('overview: sums, coverage, concentration and changes over pools that have both values', () => {
  const pools = [
    view(POOL_A, { liquidity: 6_000_000, dex: 'orca', days: { ...days(1, 7, 200_000), ...days(8, 14, 100_000) } }),
    view(POOL_B, { liquidity: 3_000_000, dex: 'raydium', days: { ...days(1, 7, 100_000), ...days(8, 14, 100_000) } }),
    view(POOL_C, { liquidity: 1_000_000, dex: 'raydium', base: JITO, quote: SOL }), // no candles
  ];
  const o = overview(pools, '7d', NOW);
  assert.equal(o.pools, 3);
  assert.equal(o.assets, 3);
  assert.equal(o.dexes, 2);
  assert.equal(o.liquidityUsd, 10_000_000);
  assert.equal(o.volumeUsd, 2_100_000); // the pool without candles adds nothing, never a zero
  assert.equal(Math.round(o.volumeChangePct!), 50); // 2.1M against 1.4M
  assert.equal(o.coverage.withWindow, 2);
  assert.equal(o.coverage.confidence, 'partial');
  assert.equal(o.top5LiquidityShare, 1);
  assert.equal(o.dexConcentration, herfindahl([6, 4]));
  assert.equal(o.dexConcentration, 5200);
  assert.equal(o.liquidityChange24hPct, null);

  // One pool of three with a full week: too few to speak for the dataset, so no change
  const thin = overview([pools[0], view(POOL_B), view(POOL_C)], '7d', NOW);
  assert.equal(thin.volumeChangePct, null);
  assert.equal(thin.coverage.withWindow, 1);

  const empty = overview([], '7d', NOW);
  assert.equal(empty.liquidityUsd, null);
  assert.equal(empty.volumeUsd, null);
  assert.equal(empty.coverage.confidence, 'none');
});

test('by DEX and by token', () => {
  const pools = [
    view(POOL_A, { liquidity: 6_000_000, dex: 'orca' }),
    view(POOL_B, { liquidity: 3_000_000, dex: 'raydium' }),
    view(POOL_C, { liquidity: 1_000_000, dex: 'raydium', base: JITO, quote: SOL }),
  ];
  const dexes = byDex(pools, '24h', NOW);
  assert.deepEqual(dexes.map((d) => [d.dexId, d.pools, d.liquidityShare]), [['orca', 1, 0.6], ['raydium', 2, 0.4]]);
  const tokens = byAsset(pools, '24h', new Map(), new Map(), new Map());
  const sol = tokens.find((t) => t.mint === SOL)!;
  assert.equal(sol.pools, 3);
  assert.equal(sol.liquidityInPoolsUsd, 10_000_000);
  assert.equal(tokens.find((t) => t.mint === JITO)!.pools, 1);
});

test('series: daily volume by day and liquidity rounds that read most pools', () => {
  const pools = [view(POOL_A, { days: { 1: 10, 2: 20 } }), view(POOL_B, { days: { 1: 5 } })];
  const series = volumeSeries(pools, 3, NOW);
  assert.deepEqual(series.map((d) => [d.volumeUsd, d.pools]), [[0, 0], [20, 1], [15, 2]]);

  const withReadings = [
    view(POOL_A, { readings: [{ at: NOW - 2 * HOUR, usd: 100, round: 1 }, { at: NOW - HOUR, usd: 110, round: 2 }] }),
    view(POOL_B, { readings: [{ at: NOW - 2 * HOUR, usd: 50, round: 1 }] }),
  ];
  // Round 2 read one pool of two: left out, so it doesn't show as a fall
  assert.deepEqual(liquiditySeries(withReadings, NOW).map((p) => p.liquidityUsd), [150]);
});

test('links join pools of the same pair, deepest first', () => {
  const pools = [
    view(POOL_A, { liquidity: 6_000_000, dex: 'orca' }),
    view(POOL_B, { liquidity: 3_000_000, dex: 'raydium' }),
    view(POOL_C, { liquidity: 1_000_000, base: JITO }),
  ];
  const tokens = new Map([[SOL, { mint: SOL, symbol: 'SOL', name: null, coinId: 'x', decimals: 9 }], [USDC, { mint: USDC, symbol: 'USDC', name: null, coinId: 'y', decimals: 6 }]]);
  const links = pairLinks(pools, tokens);
  assert.deepEqual(links, [{ from: POOL_A, to: POOL_B, pair: 'SOL / USDC', weightUsd: 3_000_000 }]);
});

// ---- Stake by country ----

test('IPv4 parsing and country lookup', async () => {
  assert.equal(ipv4('1.2.3.4'), 16909060);
  assert.equal(ipv4('256.1.1.1'), null);
  assert.equal(ipv4('1.2.3'), null);
  assert.equal(ipv4('::1'), null);
  async function* lines() {
    yield '1.0.0.0,1.0.0.255,AU';
    yield '::,::ffff,ZZ';
    yield '2.0.0.0,2.255.255.255,DE';
    yield '0.0.0.0,0.255.255.255,ZZ';
    yield 'junk';
  }
  const table = await parseCountryCsv(lines(), '2026-12');
  assert.equal(table.rows, 3);
  assert.equal(countryOf(table, '2.10.0.1'), 'DE');
  assert.equal(countryOf(table, '1.0.0.7'), 'AU');
  assert.equal(countryOf(table, '1.0.1.0'), null); // a gap
  assert.equal(countryOf(table, '0.1.2.3'), null); // ZZ: reserved
  assert.equal(countryOf(table, '9.9.9.9'), null);
});

test('stake by country: shares of the located stake, the rest named', () => {
  const geo = byCountry([
    { country: 'DE', lamports: 6e9 },
    { country: 'DE', lamports: 2e9 },
    { country: 'US', lamports: 2e9 },
    { country: null, lamports: 10e9 },
    { country: 'NL', lamports: 0 },
  ]);
  assert.equal(geo.totalStakeSol, 20);
  assert.equal(geo.validators, 4);
  assert.deepEqual(geo.countries.map((c) => [c.code, c.share, c.validators, c.rank]), [['DE', 0.8, 2, 1], ['US', 0.2, 1, 2]]);
  assert.equal(geo.unlocated.share, 0.5);
  assert.equal(geo.concentration.hhi, 6800);
  assert.equal(byCountry([]).concentration.top1Share, null);
});
