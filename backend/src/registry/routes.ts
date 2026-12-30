import { SolanaNetwork } from '../config/runtime';
import { depositBlock, globalControls, routeControl, RouteControl } from '../services/controls';
import { activeHold } from '../services/holds';

/**
 * HERMES ROUTE REGISTRY
 * Every yield route Hermes shows, where its rate comes from, and whether Hermes can deposit into it.
 * A route gets a deposit status only after it passes the gate in docs/INTEGRATIONS.md.
 */

export type Category = 'liquid-staking' | 'lending';

// live: passed every step in docs/INTEGRATIONS.md, including a real deposit by the owner
// beta: deposit is built and simulated, waiting on that real deposit
export type DepositStatus = 'live' | 'beta';

export type InputToken = 'SOL' | 'USDC' | 'USDT' | 'JupUSD';

export interface TokenInfo {
  symbol: string;
  mint: string;
  decimals: number;
}

export const TOKENS: Record<InputToken, TokenInfo> = {
  SOL: { symbol: 'SOL', mint: 'So11111111111111111111111111111111111111112', decimals: 9 },
  USDC: { symbol: 'USDC', mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', decimals: 6 },
  USDT: { symbol: 'USDT', mint: 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', decimals: 6 },
  // Jupiter's stablecoin. Read from Jupiter Lend's earn tokens on 18 Dec 2026.
  JupUSD: { symbol: 'JupUSD', mint: 'JuprjznTrTSp2UFa3ZBUFgwdAmtZCq4MQCwysN55USD', decimals: 6 },
};

// Kamino Lend main market, and the reserve Hermes uses for each token (the largest one for that token)
export const KAMINO_MAIN_MARKET = '7u3HeHxYDLhnCoErrtycNokbQYbWGzLs6JSDqGAv5PfF';
const KAMINO_RESERVES: Partial<Record<InputToken, string>> = {
  SOL: 'd4A2prbA2whesmvHaL88BH6Ewn5N4bTSU2Ze8P6Bc4Q',
  USDC: 'D6q6wuQSrifJKZYpR1M8R4YawnLDtDsMmWM1NbBmgJ59',
  USDT: 'H3t6qZ1JkguCNTi9uzVKqQ7dvt2cum4XiXWom6Gn5e5S',
};

// Jupiter Lend Earn: the jl token a deposit mints, and the DefiLlama Earn pool that tracks its deposits
const JUPITER_LEND: Record<InputToken, { receipt: TokenInfo; defillamaPool: string }> = {
  SOL: {
    receipt: { symbol: 'jlWSOL', mint: '2uQsyo1fXXQkDtcpXnLofWy88PxcvnfH2L8FPSE62FVU', decimals: 9 },
    defillamaPool: '19721758-74e1-4a0c-acf8-6903257b80e5',
  },
  USDC: {
    receipt: { symbol: 'jlUSDC', mint: '9BEcn9aPEmhSPbPQeFGjidRiEKki46fVQDyPpSQXPA2D', decimals: 6 },
    defillamaPool: 'd783c8df-e2ed-44b4-8317-161ccc1b5f06',
  },
  USDT: {
    receipt: { symbol: 'jlUSDT', mint: 'Cmn4v2wipYV41dkakDvCgFJpxhtaaKt11NyWV8pjSE8A', decimals: 6 },
    defillamaPool: 'a2fbc7ec-22c2-43fe-aa42-49f854aa940d',
  },
  // Read from Jupiter Lend's earn tokens on 18 Dec 2026 (6.59% on $34.4M of JupUSD that day)
  JupUSD: {
    receipt: { symbol: 'jlJupUSD', mint: '7GxATsNMnaC88vdwd2t3mwrFuQwwGvmYPrUQ4D6FotXk', decimals: 6 },
    defillamaPool: '0dbb5021-00c7-40e2-9e2b-a757f4305ebf',
  },
};

// Kamino lending vaults: one deposit spread across several Kamino Lend reserves by a curator. The deposit mints vault
// shares and stakes them in the vault's farm, so nothing reaches the wallet. The farm and shares mint are fixed here:
// a Kamino transaction that touches another farm or mint is refused.
const STEAKHOUSE_USDC = {
  vault: 'HDsayqAsDWy3QvANGqh2yNraqcD8Fnjgh73Mhb3WRS5E',
  farm: '9FVjHqduhDPMVqvu3cXiEBjU6nvxvGdCCLRwd9WpVRZj',
  shares: { symbol: 'kVUSDC', mint: '7D8C5pDFxug58L9zkwK7bCiDg4kD4AygzbcZUmf5usHS', decimals: 6 },
};

// Nysa's RWA Prime: a Kamino vault Nysa curates, lending USDC to Kamino markets whose borrowers post tokenized
// real-world assets (USDY, nOPAL, sUSDai). Read from the vault's account on 15 Dec 2026.
const NYSA_RWA_PRIME = {
  vault: '2Qxsj1hi95avkp7sANDmbVT5TwqRPGsutuvJasJK9xL7',
  farm: '5DPcFdBaExLt9RmmyVqS8QhW6XZXjCYYB6t7ezpVjoBW',
  shares: { symbol: 'kVUSDC', mint: '7rphNCChfanMF3fwTx9Jhqi2VbmCyvW63adEMsxLhfs3', decimals: 6 },
};

// Project 0 (formerly marginfi): its main group and the bank Hermes lends each token to. Hermes opens one account per
// token for the wallet, a PDA at a fixed index, so a Project 0 position from Hermes never shares an account with loans.
export const PROJECT0_GROUP = '4qp6Fx6tnZkY5Wropq9wUYgtFxXKwE6viZxFHg3rdAG8';
const PROJECT0_BANKS: Partial<Record<InputToken, { bank: string; accountIndex: number }>> = {
  USDC: { bank: '2s37akK2eyBbp8DZgCm7RtsaEz8eJP3Nxd4urLHQv7yB', accountIndex: 4801 },
  USDT: { bank: 'HmpMfL8942u22htC4EMiWgLX931g3sacXFR6KjuLgKLV', accountIndex: 4802 },
};

// Where a route's APY and TVL come from. Each kind has one fetcher in services/rates.ts.
export type RateSource =
  // SPL stake pool account on chain (SPL program or Sanctum's forks). APY over the last `epochs` epochs, the window the
  // protocol's own app shows (Sanctum's apps: 10); over the last epoch without it.
  | { kind: 'stake-pool'; pool: string; epochs?: number }
  | { kind: 'infinity' } // Sanctum Infinity's pool account on chain (INF)
  | { kind: 'marinade' } // Marinade's API
  | { kind: 'defillama'; project: string; symbol: string } // yields.llama.fi pool on Solana, only where no live source exists
  | { kind: 'kamino'; reserve: string } // Kamino Lend main market reserve
  | { kind: 'kamino-vault'; vault: string } // Kamino lending vault
  | { kind: 'project0'; bank: string } // Project 0 bank account on chain
  | { kind: 'jupiter-lend'; mint: string } // Jupiter Lend earn token
  | { kind: 'hastra' } // Hastra's PRIME pool on chain: its stored price, supply and backing
  | { kind: 'onre' } // OnRe's market stats on chain: ONyc's NAV, APY, supply and TVL
  | { kind: 'perena' }; // Perena's API for USD*'s price and APY, its supply on chain

// A deposit straight into the protocol. LST deposits are quoted against Jupiter on mainnet.
export type DirectDeposit =
  | { kind: 'spl-stake-pool'; pool: string } // SPL stake pool that mints the receipt
  | { kind: 'marinade' } // Marinade liquid staking program, mainnet only
  | { kind: 'kamino-lend'; market: string; reserve: string } // supply to a Kamino Lend reserve, mainnet only
  | { kind: 'kamino-vault'; vault: string; farm: string; shares: TokenInfo } // deposit into a Kamino vault, mainnet only
  | { kind: 'project0'; group: string; bank: string; accountIndex: number } // lend to a Project 0 bank, mainnet only
  | { kind: 'jupiter-lend' } // supply to Jupiter Lend Earn for its jl token, mainnet only
  | { kind: 'hastra' } // USDC into wYLDS, staked for PRIME, in one transaction (services/hastra.ts), mainnet only
  | { kind: 'onre' } // USDC into ONyc through OnRe's permissionless offer (services/onre.ts), mainnet only
  | { kind: 'perena' }; // USDC into USD* and back through Perena's vault, with Perena's vault SDK (services/perena.ts), mainnet only

export interface RouteConfig {
  id: string; // unique, used by the deposit API
  protocol: string; // shared by every route of one protocol
  name: string;
  category: Category;
  token: InputToken; // what the user deposits
  receipt?: TokenInfo; // what lands in the user's wallet, when it is a token
  direct?: DirectDeposit;
  website: string;
  source: RateSource;
  // First day DefiLlama recorded the protocol's deposits. Fixed, so the Safety Score's track record needs no live fetch.
  trackedSince: string;
  trackedFrom?: string; // where trackedSince comes from, when not DefiLlama's first record
  curator?: string; // a vault's curator, who picks the reserves it lends to
  defillamaPool?: string; // DefiLlama pool for deposit history (Safety Score outflows), until Hermes keeps its own
  depositAccount?: string; // The token account that holds the route's deposits: its balance history is read from the chain for outflows
  // Names in DefiLlama's hacks list for the protocol and the team that runs it. Their incidents lower the Safety Score.
  incidents: string[];
  deposit: Partial<Record<SolanaNetwork, DepositStatus>>;
}

const lst = (symbol: string, mint: string): TokenInfo => ({ symbol, mint, decimals: 9 });

// Sanctum's apps, and the apps of LSTs Sanctum runs (Jupiter, Drift, Helius, Bybit), show APY over the last 10 epochs
export const SANCTUM_EPOCHS = 10;

export const ROUTES: RouteConfig[] = [
  // Liquid staking: SOL in, LST out
  {
    id: 'jito',
    protocol: 'jito',
    incidents: ['Jito'],
    name: 'Jito',
    category: 'liquid-staking',
    token: 'SOL',
    receipt: lst('JitoSOL', 'J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn'),
    direct: { kind: 'spl-stake-pool', pool: 'Jito4APyf642JPZPx3hGc6WWJ8zPKtRbRs4P815Awbb' }, // same address on devnet
    website: 'https://www.jito.network/staking',
    source: { kind: 'stake-pool', pool: 'Jito4APyf642JPZPx3hGc6WWJ8zPKtRbRs4P815Awbb' },
    trackedSince: '2022-11-24',
    defillamaPool: '0e7d0722-9054-4907-8593-567b353c0900',
    deposit: { 'mainnet-beta': 'beta', devnet: 'beta' },
  },
  {
    id: 'marinade',
    protocol: 'marinade',
    incidents: ['Marinade'],
    name: 'Marinade',
    category: 'liquid-staking',
    token: 'SOL',
    receipt: lst('mSOL', 'mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So'),
    direct: { kind: 'marinade' },
    website: 'https://marinade.finance',
    source: { kind: 'marinade' },
    trackedSince: '2021-08-26',
    defillamaPool: 'b3f93865-5ec8-4662-90a0-11808e0aa2bd',
    deposit: { 'mainnet-beta': 'beta' },
  },
  {
    id: 'binance',
    protocol: 'binance',
    incidents: ['Binance', 'Binance Bridge'],
    name: 'Binance',
    category: 'liquid-staking',
    token: 'SOL',
    receipt: lst('BNSOL', 'BNso1VUJnh4zcfpZa6986Ea66P6TCp59hvtNJ8b1X85'),
    website: 'https://www.binance.com',
    source: { kind: 'stake-pool', pool: 'Hr9pzexrBge3vgmBNRR8u42CNQgBXdHm4UkUN2DH4a7r' },
    trackedSince: '2024-09-12',
    defillamaPool: '9e709e57-84eb-496b-82ce-2e8f6a17db1b',
    deposit: { 'mainnet-beta': 'beta' },
  },
  {
    id: 'jupiter',
    protocol: 'jupiter',
    incidents: ['Jupiter'],
    name: 'Jupiter',
    category: 'liquid-staking',
    token: 'SOL',
    receipt: lst('jupSOL', 'jupSoLaHXQiZZTSfEWMTRRgpnyFm8f6sZdosWBjx93v'),
    website: 'https://jup.ag',
    source: { kind: 'stake-pool', pool: '8VpRhuxa7sUUepdY3kQiTmX9rS5vx4WgaXiAnXq4KCtr', epochs: SANCTUM_EPOCHS },
    trackedSince: '2024-08-16',
    defillamaPool: '52bd72a7-9e81-4112-abb4-71673e8de9bf',
    deposit: { 'mainnet-beta': 'beta' },
  },
  {
    id: 'drift',
    protocol: 'drift',
    incidents: ['Drift Trade'],
    name: 'Drift',
    category: 'liquid-staking',
    token: 'SOL',
    receipt: lst('dSOL', 'Dso1bDeDjCQxTrWHqUUi63oBvV7Mdm6WaobLbQ7gnPQ'),
    website: 'https://www.drift.trade',
    source: { kind: 'stake-pool', pool: '9mhGNSPArRMHpLDMSmxAvuoizBqtBGqYdT8WGuqgxNdn', epochs: SANCTUM_EPOCHS },
    trackedSince: '2024-08-26',
    defillamaPool: '296651fc-25f6-4434-b8ec-17c2af9808da',
    deposit: { 'mainnet-beta': 'beta' },
  },
  {
    id: 'helius',
    protocol: 'helius',
    incidents: ['Helius'],
    name: 'Helius',
    category: 'liquid-staking',
    token: 'SOL',
    receipt: lst('hSOL', 'he1iusmfkpAdwvxLNGV8Y1iSbj4rUy6yMhEA3fotn9A'),
    website: 'https://www.helius.dev',
    source: { kind: 'stake-pool', pool: '3wK2g8ZdzAH8FJ7PKr2RcvGh7V9VYson5hrVsJM5Lmws', epochs: SANCTUM_EPOCHS },
    trackedSince: '2024-08-16',
    defillamaPool: 'd7e101d6-8e6c-4348-9c5f-62398872a301',
    deposit: { 'mainnet-beta': 'beta' },
  },
  {
    id: 'sanctum-infinity',
    protocol: 'sanctum',
    incidents: ['Sanctum'],
    name: 'Sanctum Infinity',
    category: 'liquid-staking',
    token: 'SOL',
    receipt: lst('INF', '5oVNBeEEQvYi1cX3ir8Dx5n1P7pdxydbGF2X4TxVusJm'),
    website: 'https://app.sanctum.so',
    source: { kind: 'infinity' },
    trackedSince: '2024-03-25',
    defillamaPool: '3075a746-bdd1-4aac-bcd5-b035abee2622',
    deposit: { 'mainnet-beta': 'beta' },
  },
  {
    id: 'bybit',
    protocol: 'bybit',
    incidents: ['Bybit'],
    name: 'Bybit',
    category: 'liquid-staking',
    token: 'SOL',
    receipt: lst('bbSOL', 'Bybit2vBJGhPF52GBdNaQfUJ6ZpThSgHBobjWZpLPb4B'),
    website: 'https://www.bybit.com',
    source: { kind: 'stake-pool', pool: '2aMLkB5p5gVvCwKkdSo5eZAL1WwhZbxezQr1wxiynRhq', epochs: SANCTUM_EPOCHS },
    trackedSince: '2024-09-25',
    defillamaPool: 'f76cc844-73a2-4cc7-8de7-f9fb874c626d',
    deposit: { 'mainnet-beta': 'beta' },
  },
  {
    id: 'jpool',
    protocol: 'jpool',
    incidents: ['JPool'],
    name: 'JPool',
    category: 'liquid-staking',
    token: 'SOL',
    receipt: lst('JSOL', '7Q2afV64in6N6SeZsAAB81TJzwDoD6zpqmHkzi9Dcavn'),
    website: 'https://jpool.one',
    source: { kind: 'stake-pool', pool: 'CtMyWsrUtAwXWiGr9WjHT5fC3p3fgV8cyGpLTo2LJzG1' },
    trackedSince: '2022-01-01',
    defillamaPool: '177d0a37-d0fb-4b18-b290-f46bbe8d307f',
    deposit: { 'mainnet-beta': 'beta' },
  },
  {
    id: 'blazestake',
    protocol: 'blazestake',
    incidents: ['BlazeStake', 'SolBlaze'],
    name: 'BlazeStake',
    category: 'liquid-staking',
    token: 'SOL',
    receipt: lst('bSOL', 'bSo13r4TkiE4KumL71LsHTPpL2euBYLFx6h9HP3piy1'),
    website: 'https://stake.solblaze.org',
    source: { kind: 'stake-pool', pool: 'stk9ApL5HeVAwPLr3TLhDXdZS8ptVu7zp6ov8HFDuMi' },
    trackedSince: '2023-05-04',
    defillamaPool: '387d6732-59f0-4ae0-8a88-aba75a5cbe4a',
    deposit: { 'mainnet-beta': 'beta' },
  },

  // Lending: supply a token, earn the borrow interest
  ...(['SOL', 'USDC', 'USDT'] as InputToken[]).map((token): RouteConfig => (
    {
      id: `kamino-${token.toLowerCase()}`,
      protocol: 'kamino',
      incidents: ['Kamino'],
      name: 'Kamino Lend',
      category: 'lending',
      token,
      // The deposit is a position in the user's Kamino account, not a token in the wallet
      direct: { kind: 'kamino-lend', market: KAMINO_MAIN_MARKET, reserve: KAMINO_RESERVES[token]! },
      website: 'https://app.kamino.finance',
      source: { kind: 'kamino', reserve: KAMINO_RESERVES[token]! },
      trackedSince: '2023-10-12',
      deposit: { 'mainnet-beta': 'beta' },
    }
  )),

  // Jupiter Lend Earn, JupUSD included (Jupiter's own stablecoin, 18 Dec 2026)
  ...(['SOL', 'USDC', 'USDT', 'JupUSD'] as InputToken[]).map((token): RouteConfig => (
    {
      id: `jupiter-lend-${token.toLowerCase()}`,
      protocol: 'jupiter-lend',
      incidents: ['Jupiter', 'Jupiter Lend'],
      name: 'Jupiter Lend',
      category: 'lending',
      token,
      // The deposit mints a jl token into the wallet. It grows in value as interest accrues.
      receipt: JUPITER_LEND[token].receipt,
      direct: { kind: 'jupiter-lend' },
      website: 'https://jup.ag/lend/earn',
      source: { kind: 'jupiter-lend', mint: TOKENS[token].mint },
      trackedSince: '2025-08-19',
      defillamaPool: JUPITER_LEND[token].defillamaPool,
      deposit: { 'mainnet-beta': 'beta' },
    }
  )),

  // Project 0 (formerly marginfi): the deposit is a position in the wallet's own Project 0 account
  ...(['USDC', 'USDT'] as InputToken[]).map((token): RouteConfig => {
    const { bank, accountIndex } = PROJECT0_BANKS[token]!;
    return {
      id: `project0-${token.toLowerCase()}`,
      protocol: 'project0',
      incidents: ['marginfi', 'Project 0'],
      name: 'Project 0',
      category: 'lending',
      token,
      direct: { kind: 'project0', group: PROJECT0_GROUP, bank, accountIndex },
      website: 'https://app.0.xyz',
      source: { kind: 'project0', bank },
      // The same program as marginfi, which DefiLlama first recorded on this date
      trackedSince: '2023-02-22',
      trackedFrom: "DefiLlama's first record, as marginfi",
      deposit: { 'mainnet-beta': 'beta' },
    };
  }),

  // Lending vaults: Kamino spreads the deposit across Kamino Lend reserves the curator picks
  {
    id: 'steakhouse-usdc',
    protocol: 'kamino',
    incidents: ['Kamino', 'Steakhouse'],
    name: 'Steakhouse USDC',
    category: 'lending',
    token: 'USDC',
    curator: 'Steakhouse Financial',
    direct: { kind: 'kamino-vault', ...STEAKHOUSE_USDC },
    website: `https://kamino.com/earn/lend/${STEAKHOUSE_USDC.vault}`,
    source: { kind: 'kamino-vault', vault: STEAKHOUSE_USDC.vault },
    // DefiLlama lists the vault only since Oct 2026. Kamino's history starts the day the vault opened.
    trackedSince: '2025-04-02',
    trackedFrom: "Kamino's vault history",
    deposit: { 'mainnet-beta': 'beta' },
  },
  {
    id: 'nysa-rwa-prime',
    protocol: 'nysa',
    incidents: ['Kamino', 'Nysa'],
    name: 'Nysa RWA Prime',
    category: 'lending',
    token: 'USDC',
    curator: 'Nysa',
    direct: { kind: 'kamino-vault', ...NYSA_RWA_PRIME },
    website: 'https://app.nysa.finance/earn',
    source: { kind: 'kamino-vault', vault: NYSA_RWA_PRIME.vault },
    // The vault opened on 15 Oct 2026. Kamino's history starts that day.
    trackedSince: '2026-10-15',
    trackedFrom: "Kamino's vault history",
    deposit: { 'mainnet-beta': 'beta' },
  },
  // Hastra's PRIME: USDC wrapped into wYLDS and staked in the PRIME pool, which earns from home equity loans Figure
  // makes on Provenance. PRIME sits in the wallet and rises in wYLDS as Hastra posts each new price.
  {
    id: 'hastra-prime',
    protocol: 'hastra',
    incidents: ['Hastra', 'Figure'],
    name: 'Hastra PRIME',
    category: 'lending',
    token: 'USDC',
    receipt: { symbol: 'PRIME', mint: '3b8X44fLF9ooXaUm3hhSgjpmVs6rZZ3pPoGnGahc3Uu7', decimals: 6 },
    direct: { kind: 'hastra' },
    website: 'https://hastra.io',
    source: { kind: 'hastra' },
    // The PRIME pool's first deposit, read on chain
    trackedSince: '2025-11-26',
    trackedFrom: 'the PRIME pool on chain',
    depositAccount: 'FvkbfMm98jefJWrqkvXvsSZ9RFaRBae8k6c1jaYA5vY3',
    deposit: { 'mainnet-beta': 'beta' },
  },
  // Perena's USD*: USDC deposited into Perena's USD* vault at its share price. Perena puts the USDC into delta-neutral
  // positions on exchanges, lending and tokenized assets; the share price rises as they earn. USD* sits in the wallet
  // and comes out through the vault (Jupiter's market for it is thin), so it's a position for withdrawals.
  {
    id: 'perena-usd-star',
    protocol: 'perena',
    incidents: ['Perena'],
    name: 'Perena USD*',
    category: 'lending',
    token: 'USDC',
    receipt: { symbol: 'USD*', mint: 'star9agSpjiFe3M49B3RniVU4CMBBEK3Qnaqn3RGiFM', decimals: 6 },
    direct: { kind: 'perena' },
    website: 'https://perena.org',
    source: { kind: 'perena' },
    // DefiLlama lists Perena from 31 Jan 2025
    trackedSince: '2025-01-31',
    trackedFrom: "DefiLlama's Perena listing",
    deposit: { 'mainnet-beta': 'beta' },
  },
  // OnRe's ONyc: USDC minted into ONyc at its NAV through OnRe's permissionless offer. ONyc earns from reinsurance
  // premiums OnRe, a reinsurer licensed in Bermuda, collects; its NAV rises daily. ONyc sits in the wallet.
  {
    id: 'onre-onyc',
    protocol: 'onre',
    incidents: ['OnRe', 'Onre'],
    name: 'OnRe ONyc',
    category: 'lending',
    token: 'USDC',
    receipt: { symbol: 'ONyc', mint: '5Y8NV33Vv7WbnLfq3zBcKSdYPrk7g2KoiQoe7M2tcxp5', decimals: 9 },
    direct: { kind: 'onre' },
    website: 'https://onre.finance',
    source: { kind: 'onre' },
    // ONyc launched on Solana in mid 2025 (OnRe's docs)
    trackedSince: '2025-06-01',
    trackedFrom: "OnRe's market stats on chain",
    // DefiLlama's ONyc pool (same APY, 11.02% on 28 Dec 2026): deposit history for outflows until Hermes's own covers two weeks
    defillamaPool: '7083d6a5-e3cb-4eeb-8204-f1b735e4ecbb',
    deposit: { 'mainnet-beta': 'beta' },
  },
];

// Routes whose receipt is valued at the protocol's own price and sold on Jupiter to come out: PRIME and ONyc
export function pricedReceipt(route: RouteConfig): boolean {
  return route.source.kind === 'hastra' || route.source.kind === 'onre';
}

// Routes whose deposit leaves a token in the wallet: staking tokens, jl tokens, PRIME and ONyc. They come out by selling that
// token, so withdrawals, Reroutes, Pay with and the hold-back treat them alike.
export function holdsReceipt(route: RouteConfig): boolean {
  return route.category === 'liquid-staking' || route.direct?.kind === 'jupiter-lend' || pricedReceipt(route);
}

export function getRoute(id: string): RouteConfig | undefined {
  return ROUTES.find((route) => route.id === id.toLowerCase());
}

// Off Hermes (owner's calls: USDT on 6 Dec 2026, "do away with USDT for now", then 12 Dec 2026, "We're not working
// with USDT"; the six routes below on 12 Dec 2026, "We're removing Steakhouse, BlazeSOL, JPool, Binance SOL, Drift,
// Bybit"). They act as delisted: off the site, the app, the sitemap, the public API, Tala and the admin's views, closed
// to new deposits, Pay with and Reroutes, and left out of the background reads that only serve listed routes (the
// watch, collateral, swap depth, the Market check). They stay in this registry only so anyone who already holds one
// still sees it in Portfolio with Withdraw, and gets its alerts: withdrawals never stop.
export const TOKENS_OFF_SITE: ReadonlySet<InputToken> = new Set<InputToken>(['USDT']);
export const ROUTES_OFF_SITE: ReadonlySet<string> = new Set(['binance', 'drift', 'bybit', 'jpool', 'blazestake', 'steakhouse-usdc']);

// Why a route is off Hermes, or null when it is on
function offSiteReason(route: RouteConfig): string | null {
  if (TOKENS_OFF_SITE.has(route.token)) return `Hermes no longer offers ${route.token} routes`;
  if (ROUTES_OFF_SITE.has(route.id)) return `Hermes no longer offers ${route.name}`;
  return null;
}

export function offHermes(route: RouteConfig): boolean {
  return offSiteReason(route) !== null;
}

// The routes Hermes offers: every list people or the admin see, and every background read that serves them
export const HERMES_ROUTES: RouteConfig[] = ROUTES.filter((route) => !offHermes(route));

// A route's control from the admin, with a route off Hermes read as delisted
// and a hold from the minute watch (services/watch.ts) read as paused, with Hermes's reason
export function listingControl(route: RouteConfig): RouteControl {
  const control = routeControl(route.id);
  const off = offSiteReason(route);
  if (control.status !== 'delisted' && off) return { ...control, status: 'delisted', reason: off };
  const hold = control.status === 'live' ? activeHold(route.id) : null;
  return hold ? { ...control, status: 'paused', reason: hold.reason } : control;
}

// Why no deposit can be built into this route right now (maintenance, a pause, delisted, off Hermes)
export function routeDepositBlock(route: RouteConfig): string | null {
  const blocked = depositBlock(route.id, route.name);
  const off = offSiteReason(route);
  if (blocked || !off) return blocked;
  return `${off}. Withdrawals stay open.`;
}

export function depositStatus(route: RouteConfig, network: SolanaNetwork): DepositStatus | null {
  return route.deposit[network] ?? null;
}

// Largest single deposit into a mainnet route while it is in beta, in the deposit token. Null: no Hermes cap (owner's
// call, 28 Dec 2026, for SOL and USDC; it was 50 SOL and 10,000 USDC). What still limits a deposit: the room under the
// protocol's own limit (deposit.ts), 1% of price impact on a swap, and the balance. The admin can set a cap again without
// a redeploy (Controls), or one on a single route.
export const BETA_DEPOSIT_CAPS: Record<InputToken, number | null> = {
  SOL: null,
  USDC: null,
  USDT: 10_000,
  JupUSD: 10_000,
};

export function betaCap(token: InputToken): number | null {
  // A saved null means no cap, so only a token the admin never set falls back to the default
  const saved = globalControls().betaCaps?.[token];
  return saved === undefined ? BETA_DEPOSIT_CAPS[token] : saved;
}

export function depositCap(route: RouteConfig, network: SolanaNetwork): number | null {
  const beta = network === 'mainnet-beta' && route.deposit[network] === 'beta' ? betaCap(route.token) : null;
  const own = routeControl(route.id).cap;
  if (beta === null) return own;
  return own === null ? beta : Math.min(beta, own);
}
