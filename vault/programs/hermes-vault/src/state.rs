use anchor_lang::prelude::*;

use crate::constants::*;
use crate::error::VaultError;

/// One vault per asset. The vault account is also the authority of its idle token account, its share mint and every
/// position it holds in a Kamino reserve, so nothing else can move the vault's funds. It keeps a fee on each
/// withdrawal, set by a timelocked admin change, and pays it out to Hermes's fee wallet with `collect_fees`.
#[account]
#[derive(InitSpace)]
pub struct Vault {
    pub version: u8,
    pub bump: u8,
    pub asset_decimals: u8,
    pub deposits_paused: bool,
    pub asset_mint: Pubkey,
    pub share_mint: Pubkey,
    /// The vault's own token account for the asset.
    pub idle: Pubkey,
    /// A multisig. Proposes every change that adds risk, each one also signed with the post-quantum key below, then
    /// executes it after the timelock.
    pub admin: Pubkey,
    /// Set by an executed admin change; becomes the admin when it accepts. Default when none.
    pub pending_admin: Pubkey,
    /// Moves funds between idle and the allowlisted strategies, within their caps. Can't take funds out of the vault.
    pub allocator: Pubkey,
    /// Pauses deposits, lowers caps, disables strategies, pulls funds back to idle and cancels pending changes.
    /// Can't add risk and can't stop withdrawals.
    pub guardian: Pubkey,
    /// A hash of the admin's current Winternitz public key. Every proposal carries a one-time signature from it and
    /// names the next key, so the key changes with every use.
    pub pq_key: [u8; 32],
    /// How many post-quantum signatures the vault has accepted. Part of every signed message and hash, so a signature
    /// can't be replayed.
    pub pq_sequence: u64,
    /// The most the vault may hold in all, in the asset's base units. 0 closes deposits.
    pub deposit_cap: u64,
    /// The vault's own accounting of its idle balance. Tokens sent to the idle account without a deposit aren't
    /// counted, so nobody can move the share price by donating.
    pub idle_assets: u64,
    /// Virtual shares and assets added to both sides of the share price, one whole unit of the asset.
    pub virtual_offset: u64,
    pub timelock_seconds: i64,
    /// The vault's value after the last deposit or withdrawal, and when, for the bounds on how fast it may move.
    pub last_total_assets: u64,
    pub last_nav_timestamp: i64,
    pub strategies: [Strategy; MAX_STRATEGIES],
    pub pending: PendingChange,
    /// The share of each withdrawal the vault keeps for Hermes, in basis points. Set only by an executed
    /// `Change::WithdrawalFee`, never above `MAX_WITHDRAWAL_FEE_BPS`. 0 until then.
    pub withdrawal_fee_bps: u16,
    /// Where the withdrawal fees go: `collect_fees` pays them to this wallet's token account for the asset.
    pub fee_wallet: Pubkey,
    /// Fees taken and not yet collected. They stay in the idle account but belong to no share, so they're outside
    /// `idle_assets` and the vault's value. A withdrawal never needs the fee wallet's account.
    pub fees_owed: u64,
    pub reserved: [u8; 86],
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Default, InitSpace, PartialEq, Eq, Debug)]
pub struct Strategy {
    /// `STRATEGY_NONE` for an empty slot, `STRATEGY_KAMINO_LEND` or `STRATEGY_ADAPTER`.
    pub kind: u8,
    /// Takes new allocations. Disabling never blocks withdrawals or deallocations.
    pub enabled: bool,
    /// Counted at nothing after an executed `Change::WriteOff`, so a strategy that can no longer be read never stops
    /// withdrawals. Its funds can still be pulled back to idle; it can't be enabled again.
    pub written_off: bool,
    /// Kamino Lend's program, or the adapter program.
    pub program: Pubkey,
    /// Kamino: the lending market. Adapter: unused.
    pub market: Pubkey,
    /// Kamino: the reserve, whose exchange rate values the position. Adapter: its position account, which the
    /// adapter keeps up to date and the vault reads.
    pub reserve: Pubkey,
    /// Kamino: the reserve's collateral mint. Adapter: unused.
    pub receipt_mint: Pubkey,
    /// Kamino: the vault's collateral token account. Adapter: the token account the vault sends deposits to.
    pub position: Pubkey,
    /// Kamino: the collateral the vault holds here, by its own accounting. Adapter: the position's value at the last
    /// allocation or deallocation.
    pub receipt_amount: u64,
    /// The most the vault may hold in this strategy, in the asset's base units.
    pub cap: u64,
}

impl Strategy {
    pub fn is_active(&self) -> bool {
        self.kind != STRATEGY_NONE
    }

    /// A deposit or withdrawal must pass this strategy's value account.
    pub fn is_funded(&self) -> bool {
        self.holds_funds() && !self.written_off
    }

    /// Still holds something, counted or written off. Only an empty strategy can be removed.
    pub fn holds_funds(&self) -> bool {
        self.is_active() && self.receipt_amount > 0
    }
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, InitSpace, PartialEq, Eq, Debug, Default)]
pub enum Change {
    #[default]
    None,
    Allocator {
        key: Pubkey,
    },
    Guardian {
        key: Pubkey,
    },
    Admin {
        key: Pubkey,
    },
    Timelock {
        seconds: i64,
    },
    RaiseDepositCap {
        cap: u64,
    },
    RaiseStrategyCap {
        index: u8,
        cap: u64,
    },
    WriteOff {
        index: u8,
    },
    AddStrategy {
        index: u8,
        kind: u8,
        program: Pubkey,
        market: Pubkey,
        reserve: Pubkey,
        receipt_mint: Pubkey,
        position: Pubkey,
        cap: u64,
    },
    /// Sets the withdrawal fee and the wallet it goes to. Added last so earlier variants keep their Borsh index.
    WithdrawalFee {
        bps: u16,
        wallet: Pubkey,
    },
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, InitSpace, PartialEq, Eq, Debug, Default)]
pub struct PendingChange {
    pub change: Change,
    /// When it may be executed (unix seconds).
    pub eta: i64,
}

impl Vault {
    pub fn strategy(&self, index: u8) -> Result<&Strategy> {
        let s = self.strategies.get(index as usize).ok_or(VaultError::StrategyNotFound)?;
        require!(s.is_active(), VaultError::StrategyNotFound);
        Ok(s)
    }

    pub fn strategy_mut(&mut self, index: u8) -> Result<&mut Strategy> {
        let s = self.strategies.get_mut(index as usize).ok_or(VaultError::StrategyNotFound)?;
        require!(s.is_active(), VaultError::StrategyNotFound);
        Ok(s)
    }

    /// Checks a post-quantum signature over an admin action and rolls to the next key.
    pub fn authorize_pq(
        &mut self,
        vault_key: &Pubkey,
        action: &[u8],
        salt: u64,
        next_key: &[u8; 32],
        signature: &[u8],
    ) -> Result<()> {
        crate::pq::authorize(vault_key, &mut self.pq_key, &mut self.pq_sequence, action, salt, next_key, signature)
    }

    pub fn require_admin(&self, key: &Pubkey) -> Result<()> {
        require_keys_eq!(*key, self.admin, VaultError::NotAdmin);
        Ok(())
    }

    pub fn require_admin_or_guardian(&self, key: &Pubkey) -> Result<()> {
        require!(*key == self.admin || *key == self.guardian, VaultError::NotAdminOrGuardian);
        Ok(())
    }

    pub fn require_allocator_or_guardian(&self, key: &Pubkey) -> Result<()> {
        require!(*key == self.allocator || *key == self.guardian, VaultError::NotAllocatorOrGuardian);
        Ok(())
    }
}
