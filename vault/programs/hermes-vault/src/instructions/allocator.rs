use anchor_lang::prelude::*;
use anchor_spl::token::{Token, TokenAccount};

use crate::constants::*;
use crate::error::VaultError;
use crate::events::{Allocated, Deallocated};
use crate::ops;
use crate::state::Vault;

#[derive(Accounts)]
pub struct Allocate<'info> {
    pub allocator: Signer<'info>,
    #[account(
        mut,
        seeds = [VAULT_SEED, vault.asset_mint.as_ref()],
        bump = vault.bump,
        has_one = idle,
        has_one = allocator @ VaultError::NotAllocator,
    )]
    pub vault: Box<Account<'info, Vault>>,
    #[account(mut)]
    pub idle: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

/// Lends `amount` of idle funds to strategy `index`, within its cap. Remaining accounts: the strategy's accounts.
pub fn handle_allocate<'info>(ctx: Context<'info, Allocate<'info>>, index: u8, amount: u64) -> Result<()> {
    require!(amount > 0, VaultError::ZeroAmount);
    let strategy = *ctx.accounts.vault.strategy(index)?;
    require!(strategy.enabled, VaultError::StrategyDisabled);
    require!(amount <= ctx.accounts.vault.idle_assets, VaultError::InsufficientIdle);
    let slot = Clock::get()?.slot;
    let vault_info = ctx.accounts.vault.to_account_info();
    let idle_info = ctx.accounts.idle.to_account_info();
    let token_info = ctx.accounts.token_program.to_account_info();
    let moved = ops::allocate(
        &mut ctx.accounts.vault,
        &vault_info,
        &idle_info,
        &token_info,
        ctx.remaining_accounts,
        index,
        amount,
        slot,
    )?;
    require!(moved.value_after <= strategy.cap, VaultError::StrategyCapExceeded);
    emit!(Allocated { vault: vault_info.key(), index, assets: moved.assets, strategy_value: moved.value_after });
    Ok(())
}

#[derive(Accounts)]
pub struct Deallocate<'info> {
    /// The allocator or the guardian.
    pub signer: Signer<'info>,
    #[account(
        mut,
        seeds = [VAULT_SEED, vault.asset_mint.as_ref()],
        bump = vault.bump,
        has_one = idle,
    )]
    pub vault: Box<Account<'info, Vault>>,
    #[account(mut)]
    pub idle: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

/// Takes funds back from strategy `index` into idle: for Kamino, `amount` of collateral; for an adapter, `amount` of
/// the asset. Works on a disabled strategy too. Remaining accounts: the strategy's accounts.
pub fn handle_deallocate<'info>(ctx: Context<'info, Deallocate<'info>>, index: u8, amount: u64) -> Result<()> {
    require!(amount > 0, VaultError::ZeroAmount);
    ctx.accounts.vault.require_allocator_or_guardian(&ctx.accounts.signer.key())?;
    let slot = Clock::get()?.slot;
    let vault_info = ctx.accounts.vault.to_account_info();
    let idle_info = ctx.accounts.idle.to_account_info();
    let token_info = ctx.accounts.token_program.to_account_info();
    let moved = ops::pull(
        &mut ctx.accounts.vault,
        &vault_info,
        &idle_info,
        &token_info,
        ctx.remaining_accounts,
        index,
        ops::Pull::Units(amount),
        slot,
    )?;
    emit!(Deallocated { vault: vault_info.key(), index, assets: moved.assets, strategy_value: moved.value_after });
    Ok(())
}
