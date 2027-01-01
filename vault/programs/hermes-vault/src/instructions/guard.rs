//! Changes that only lower risk take effect at once. Raising risk goes through a proposal and the timelock.

use anchor_lang::prelude::*;

use crate::error::VaultError;
use crate::events::GuardAction;
use crate::instructions::admin::{AdminOnly, AdminOrGuardian};
use crate::state::Strategy;

const PAUSE: u8 = 1;
const UNPAUSE: u8 = 2;
const DEPOSIT_CAP: u8 = 3;
const STRATEGY_CAP: u8 = 4;
const DISABLE: u8 = 5;
const ENABLE: u8 = 6;
const REMOVE: u8 = 7;

/// The admin or the guardian pauses deposits; only the admin resumes them. Withdrawals are never paused.
pub fn handle_set_deposits_paused(ctx: Context<AdminOrGuardian>, paused: bool) -> Result<()> {
    let signer = ctx.accounts.signer.key();
    let vault = &mut ctx.accounts.vault;
    if paused {
        vault.require_admin_or_guardian(&signer)?;
    } else {
        vault.require_admin(&signer)?;
    }
    vault.deposits_paused = paused;
    emit!(GuardAction { vault: vault.key(), by: signer, action: if paused { PAUSE } else { UNPAUSE }, index: 0, value: 0 });
    Ok(())
}

/// The admin or the guardian lowers the deposit cap at once. Raising it is a proposal (`Change::RaiseDepositCap`).
pub fn handle_lower_deposit_cap(ctx: Context<AdminOrGuardian>, cap: u64) -> Result<()> {
    let signer = ctx.accounts.signer.key();
    let vault = &mut ctx.accounts.vault;
    vault.require_admin_or_guardian(&signer)?;
    require!(cap <= vault.deposit_cap, VaultError::CapNotLowered);
    vault.deposit_cap = cap;
    emit!(GuardAction { vault: vault.key(), by: signer, action: DEPOSIT_CAP, index: 0, value: cap });
    Ok(())
}

pub fn handle_lower_strategy_cap(ctx: Context<AdminOrGuardian>, index: u8, cap: u64) -> Result<()> {
    let signer = ctx.accounts.signer.key();
    let vault = &mut ctx.accounts.vault;
    vault.require_admin_or_guardian(&signer)?;
    let strategy = vault.strategy_mut(index)?;
    require!(cap <= strategy.cap, VaultError::CapNotLowered);
    strategy.cap = cap;
    emit!(GuardAction { vault: vault.key(), by: signer, action: STRATEGY_CAP, index, value: cap });
    Ok(())
}

/// The admin or the guardian stops new allocations to a strategy; only the admin turns them back on.
pub fn handle_set_strategy_enabled(ctx: Context<AdminOrGuardian>, index: u8, enabled: bool) -> Result<()> {
    let signer = ctx.accounts.signer.key();
    let vault = &mut ctx.accounts.vault;
    if enabled {
        vault.require_admin(&signer)?;
        require!(!vault.strategy(index)?.written_off, VaultError::StrategyWrittenOff);
    } else {
        vault.require_admin_or_guardian(&signer)?;
    }
    vault.strategy_mut(index)?.enabled = enabled;
    emit!(GuardAction { vault: vault.key(), by: signer, action: if enabled { ENABLE } else { DISABLE }, index, value: 0 });
    Ok(())
}

/// Frees an empty strategy slot.
pub fn handle_remove_strategy(ctx: Context<AdminOnly>, index: u8) -> Result<()> {
    let vault = &mut ctx.accounts.vault;
    let strategy = vault.strategy(index)?;
    require!(!strategy.holds_funds(), VaultError::StrategyNotEmpty);
    vault.strategies[index as usize] = Strategy::default();
    emit!(GuardAction { vault: vault.key(), by: ctx.accounts.admin.key(), action: REMOVE, index, value: 0 });
    Ok(())
}
