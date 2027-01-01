//! The vault's value: idle plus every funded strategy, read live in the same transaction.

use anchor_lang::prelude::*;

use crate::constants::*;
use crate::error::VaultError;
use crate::math;
use crate::state::Vault;
use crate::{adapter, kamino};

pub struct NavReading {
    /// Idle plus each funded strategy at its live value.
    pub computed: u64,
    /// How many of the passed accounts the reading used: one per funded strategy, in slot order.
    pub accounts_used: usize,
    pub strategies_read: usize,
}

/// Reads the vault's value. The accounts start with one value account per funded strategy, in slot order: the
/// reserve for Kamino, the position account for an adapter. Each must be from the current slot.
pub fn read(vault: &Vault, vault_key: &Pubkey, accounts: &[AccountInfo], slot: u64) -> Result<NavReading> {
    let mut total = vault.idle_assets as u128;
    let mut used = 0usize;
    for strategy in vault.strategies.iter().filter(|s| s.is_funded()) {
        let account = accounts.get(used).ok_or(VaultError::ReserveMismatch)?;
        used += 1;
        let value = match strategy.kind {
            STRATEGY_KAMINO_LEND => kamino::strategy_value(strategy, account, &vault.asset_mint, slot)?,
            STRATEGY_ADAPTER => adapter::strategy_value(strategy, account, vault_key, &vault.asset_mint, slot)?,
            _ => return err!(VaultError::StrategyNotFound),
        };
        total = total.checked_add(value as u128).ok_or(VaultError::MathOverflow)?;
    }
    Ok(NavReading {
        computed: u64::try_from(total).map_err(|_| VaultError::MathOverflow)?,
        accounts_used: used,
        strategies_read: used,
    })
}

impl NavReading {
    fn upper_bound(&self, vault: &Vault, now: i64) -> Result<u64> {
        math::nav_upper_bound(vault.last_total_assets, now - vault.last_nav_timestamp, self.strategies_read)
            .ok_or_else(|| error!(VaultError::MathOverflow))
    }

    /// The value a deposit is priced at: the live value, which must not have fallen too far since the last reading.
    /// Pricing at the live value even above the bound means a jump can only cost the depositor, never other holders.
    pub fn for_deposit(&self, vault: &Vault) -> Result<u64> {
        require!(!math::nav_dropped(vault.last_total_assets, self.computed), VaultError::NavDropped);
        Ok(self.computed)
    }

    /// The value a withdrawal is priced at: the live value, capped at the most the vault could have earned since the
    /// last reading.
    pub fn for_withdraw(&self, vault: &Vault, now: i64) -> Result<u64> {
        Ok(self.computed.min(self.upper_bound(vault, now)?))
    }

    /// The value the vault records before this deposit or withdrawal changes it: the live value within the bound.
    /// A large drop isn't recorded until the admin acknowledges it, so deposits stay stopped until then.
    pub fn baseline(&self, vault: &Vault, now: i64) -> Result<u64> {
        let capped = self.computed.min(self.upper_bound(vault, now)?);
        Ok(if math::nav_dropped(vault.last_total_assets, capped) { vault.last_total_assets } else { capped })
    }
}
