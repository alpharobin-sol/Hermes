use anchor_lang::prelude::*;

#[constant]
pub const VAULT_SEED: &[u8] = b"vault";
#[constant]
pub const SHARES_SEED: &[u8] = b"shares";
#[constant]
pub const IDLE_SEED: &[u8] = b"idle";
#[constant]
pub const POSITION_SEED: &[u8] = b"position";
/// Signs calls into an adapter program for one strategy slot. It has no authority over the vault's funds.
#[constant]
pub const ADAPTER_AUTHORITY_SEED: &[u8] = b"adapter";

/// Strategies a vault can hold at once.
pub const MAX_STRATEGIES: usize = 4;

pub const BPS: u64 = 10_000;

/// Every change that adds risk waits at least this long between proposal and execution (24 hours).
#[constant]
pub const MIN_TIMELOCK_SECONDS: i64 = 86_400;
pub const MAX_TIMELOCK_SECONDS: i64 = 30 * 86_400;

/// The fastest the vault's value may grow between two readings and still be taken as it is: 100% a year. Anything
/// above that is capped for withdrawals until time catches up, so a bad price can't be drained in one go.
pub const MAX_YIELD_APR_BPS: u64 = 10_000;
pub const SECONDS_PER_YEAR: u64 = 31_536_000;

/// A drop larger than this since the last reading stops deposits until the admin acknowledges it. Withdrawals are
/// never stopped by it.
pub const MAX_NAV_DROP_BPS: u64 = 100;

/// The highest withdrawal fee a change can set: 0.5%. Whatever the admin wants above it needs a new program.
#[constant]
pub const MAX_WITHDRAWAL_FEE_BPS: u16 = 50;

/// Rounding slack, in the asset's base units, for each strategy read when bounding the vault's value.
pub const NAV_SLACK_PER_STRATEGY: u64 = 2;

/// Strategy kinds.
pub const STRATEGY_NONE: u8 = 0;
pub const STRATEGY_KAMINO_LEND: u8 = 1;
/// Any protocol, through a Hermes adapter program that follows `adapter::` (docs/VAULT.md, Adapters).
pub const STRATEGY_ADAPTER: u8 = 2;

/// Winternitz one-time signatures on admin proposals (docs/VAULT.md, Post-quantum).
/// Chain values are 24 bytes, digits are bytes (w = 256), the message digest is 24 bytes, plus 2 checksum digits.
pub const WOTS_N: usize = 24;
pub const WOTS_DIGEST_LEN: usize = 24;
pub const WOTS_CHAINS: usize = WOTS_DIGEST_LEN + 2;
pub const WOTS_SIGNATURE_LEN: usize = WOTS_CHAINS * WOTS_N;
pub const WOTS_CHAIN_STEPS: usize = 255;

/// Kamino Lend (klend) on mainnet.
pub const KAMINO_LEND_PROGRAM_ID: Pubkey = pubkey!("KLend2g3cP87fffoy8q1mQqGKjrxjC8boSyAYavgmjD");

/// The SPL Token program.
pub const TOKEN_PROGRAM_ID: Pubkey = pubkey!("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");

/// The instructions sysvar.
pub const INSTRUCTIONS_SYSVAR_ID: Pubkey = pubkey!("Sysvar1nstructions1111111111111111111111111");

/// The upgradeable loader, whose program data account names the program's upgrade authority.
pub const BPF_LOADER_UPGRADEABLE_ID: Pubkey = pubkey!("BPFLoaderUpgradeab1e11111111111111111111111");
