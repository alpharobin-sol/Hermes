use anchor_lang::prelude::*;
use anchor_spl::token::{self, Burn, Mint, MintTo, Token, TokenAccount, Transfer};

use crate::constants::*;
use crate::error::VaultError;
use crate::events::{Deposited, FeesCollected, Withdrawn};
use crate::state::Vault;
use crate::{math, nav, ops};

#[derive(Accounts)]
pub struct Deposit<'info> {
    pub user: Signer<'info>,
    #[account(
        mut,
        seeds = [VAULT_SEED, vault.asset_mint.as_ref()],
        bump = vault.bump,
        has_one = asset_mint,
        has_one = share_mint,
        has_one = idle,
    )]
    pub vault: Box<Account<'info, Vault>>,
    pub asset_mint: Box<Account<'info, Mint>>,
    #[account(mut)]
    pub share_mint: Box<Account<'info, Mint>>,
    #[account(mut)]
    pub idle: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = asset_mint, token::authority = user)]
    pub user_assets: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = share_mint)]
    pub user_shares: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

/// Deposits `assets` and mints shares at the vault's live value. Remaining accounts: one value account per funded
/// strategy, in slot order, each refreshed in this slot.
pub fn handle_deposit<'info>(ctx: Context<'info, Deposit<'info>>, assets: u64, min_shares: u64) -> Result<()> {
    let vault = &ctx.accounts.vault;
    require!(!vault.deposits_paused, VaultError::DepositsPaused);
    require!(assets > 0, VaultError::ZeroAmount);
    let clock = Clock::get()?;
    let reading = nav::read(vault, &vault.key(), ctx.remaining_accounts, clock.slot)?;
    require_eq!(reading.accounts_used, ctx.remaining_accounts.len(), VaultError::ReserveMismatch);
    let total = reading.for_deposit(vault)?;
    let baseline = reading.baseline(vault, clock.unix_timestamp)?;
    let after = total.checked_add(assets).ok_or(VaultError::MathOverflow)?;
    require!(after <= vault.deposit_cap, VaultError::DepositCapExceeded);
    let shares = math::shares_for_deposit(assets, total, ctx.accounts.share_mint.supply, vault.virtual_offset)
        .ok_or(VaultError::MathOverflow)?;
    require!(shares > 0, VaultError::ZeroAmount);
    require!(shares >= min_shares, VaultError::SlippageShares);

    token::transfer(
        CpiContext::new(
            ctx.accounts.token_program.key(),
            Transfer {
                from: ctx.accounts.user_assets.to_account_info(),
                to: ctx.accounts.idle.to_account_info(),
                authority: ctx.accounts.user.to_account_info(),
            },
        ),
        assets,
    )?;
    let asset_mint = vault.asset_mint;
    let bump = [vault.bump];
    let seeds: &[&[u8]] = &[VAULT_SEED, asset_mint.as_ref(), &bump];
    token::mint_to(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            MintTo {
                mint: ctx.accounts.share_mint.to_account_info(),
                to: ctx.accounts.user_shares.to_account_info(),
                authority: ctx.accounts.vault.to_account_info(),
            },
            &[seeds],
        ),
        shares,
    )?;

    let vault = &mut ctx.accounts.vault;
    vault.idle_assets = vault.idle_assets.checked_add(assets).ok_or(VaultError::MathOverflow)?;
    vault.last_total_assets = baseline.checked_add(assets).ok_or(VaultError::MathOverflow)?;
    vault.last_nav_timestamp = clock.unix_timestamp;
    emit!(Deposited { vault: vault.key(), user: ctx.accounts.user.key(), assets, shares, total_assets: after });
    Ok(())
}

#[derive(Accounts)]
pub struct Withdraw<'info> {
    pub user: Signer<'info>,
    #[account(
        mut,
        seeds = [VAULT_SEED, vault.asset_mint.as_ref()],
        bump = vault.bump,
        has_one = asset_mint,
        has_one = share_mint,
        has_one = idle,
    )]
    pub vault: Box<Account<'info, Vault>>,
    pub asset_mint: Box<Account<'info, Mint>>,
    #[account(mut)]
    pub share_mint: Box<Account<'info, Mint>>,
    #[account(mut)]
    pub idle: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = share_mint, token::authority = user)]
    pub user_shares: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = asset_mint)]
    pub user_assets: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

/// Burns `shares` and pays what they're worth from idle, less the withdrawal fee, which stays in idle as `fees_owed`.
/// `min_assets` is checked against what the user receives. Never paused. When idle is short, `pull_from` names the
/// strategy to take the rest from. Remaining accounts: one value account per funded strategy in slot order, then,
/// with `pull_from`, that strategy's accounts (Kamino Lend's ten, or the adapter's).
pub fn handle_withdraw<'info>(
    ctx: Context<'info, Withdraw<'info>>,
    shares: u64,
    min_assets: u64,
    pull_from: Option<u8>,
) -> Result<()> {
    require!(shares > 0, VaultError::ZeroAmount);
    let clock = Clock::get()?;
    let vault_key = ctx.accounts.vault.key();
    let reading = nav::read(&ctx.accounts.vault, &vault_key, ctx.remaining_accounts, clock.slot)?;
    let total = reading.for_withdraw(&ctx.accounts.vault, clock.unix_timestamp)?;
    let baseline = reading.baseline(&ctx.accounts.vault, clock.unix_timestamp)?;
    let assets = math::assets_for_shares(shares, total, ctx.accounts.share_mint.supply, ctx.accounts.vault.virtual_offset)
        .ok_or(VaultError::MathOverflow)?;
    let fee = math::withdrawal_fee(assets, ctx.accounts.vault.withdrawal_fee_bps).ok_or(VaultError::MathOverflow)?;
    let paid = assets - fee;
    require!(paid > 0, VaultError::ZeroAmount);
    require!(paid >= min_assets, VaultError::SlippageAssets);

    if assets > ctx.accounts.vault.idle_assets {
        let index = pull_from.ok_or(VaultError::InsufficientIdle)?;
        let shortfall = assets - ctx.accounts.vault.idle_assets;
        let strategy_accounts = &ctx.remaining_accounts[reading.accounts_used..];
        let vault_info = ctx.accounts.vault.to_account_info();
        let idle_info = ctx.accounts.idle.to_account_info();
        let token_info = ctx.accounts.token_program.to_account_info();
        ops::pull(
            &mut ctx.accounts.vault,
            &vault_info,
            &idle_info,
            &token_info,
            strategy_accounts,
            index,
            ops::Pull::AtLeast(shortfall),
            clock.slot,
        )?;
        require!(ctx.accounts.vault.idle_assets >= assets, VaultError::InsufficientLiquidity);
    } else {
        require_eq!(reading.accounts_used, ctx.remaining_accounts.len(), VaultError::ReserveMismatch);
    }

    token::burn(
        CpiContext::new(
            ctx.accounts.token_program.key(),
            Burn {
                mint: ctx.accounts.share_mint.to_account_info(),
                from: ctx.accounts.user_shares.to_account_info(),
                authority: ctx.accounts.user.to_account_info(),
            },
        ),
        shares,
    )?;
    let asset_mint = ctx.accounts.vault.asset_mint;
    let bump = [ctx.accounts.vault.bump];
    let seeds: &[&[u8]] = &[VAULT_SEED, asset_mint.as_ref(), &bump];
    token::transfer(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            Transfer {
                from: ctx.accounts.idle.to_account_info(),
                to: ctx.accounts.user_assets.to_account_info(),
                authority: ctx.accounts.vault.to_account_info(),
            },
            &[seeds],
        ),
        paid,
    )?;

    // The whole value of the shares leaves `idle_assets`; the fee part stays in the idle account as fees owed.
    let vault = &mut ctx.accounts.vault;
    vault.idle_assets = vault.idle_assets.checked_sub(assets).ok_or(VaultError::InsufficientIdle)?;
    vault.fees_owed = vault.fees_owed.checked_add(fee).ok_or(VaultError::MathOverflow)?;
    vault.last_total_assets = baseline.saturating_sub(assets);
    vault.last_nav_timestamp = clock.unix_timestamp;
    emit!(Withdrawn {
        vault: vault_key,
        user: ctx.accounts.user.key(),
        assets: paid,
        fee,
        shares,
        total_assets: total.saturating_sub(assets),
    });
    Ok(())
}

#[derive(Accounts)]
pub struct CollectFees<'info> {
    #[account(
        mut,
        seeds = [VAULT_SEED, vault.asset_mint.as_ref()],
        bump = vault.bump,
        has_one = idle,
    )]
    pub vault: Box<Account<'info, Vault>>,
    #[account(mut)]
    pub idle: Box<Account<'info, TokenAccount>>,
    #[account(
        mut,
        constraint = fee_account.mint == vault.asset_mint @ VaultError::TokenAccountMismatch,
        constraint = fee_account.owner == vault.fee_wallet @ VaultError::TokenAccountMismatch,
    )]
    pub fee_account: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

/// Pays the fees owed to the fee wallet's token account. Anyone may call it: the destination is fixed by the vault.
/// Withdrawals never wait on it, so a fee account that is closed or frozen can't stop them.
pub fn handle_collect_fees(ctx: Context<CollectFees>) -> Result<()> {
    let amount = ctx.accounts.vault.fees_owed;
    require!(amount > 0, VaultError::NoFeesOwed);
    let asset_mint = ctx.accounts.vault.asset_mint;
    let bump = [ctx.accounts.vault.bump];
    let seeds: &[&[u8]] = &[VAULT_SEED, asset_mint.as_ref(), &bump];
    token::transfer(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            Transfer {
                from: ctx.accounts.idle.to_account_info(),
                to: ctx.accounts.fee_account.to_account_info(),
                authority: ctx.accounts.vault.to_account_info(),
            },
            &[seeds],
        ),
        amount,
    )?;
    let vault = &mut ctx.accounts.vault;
    vault.fees_owed = 0;
    emit!(FeesCollected { vault: vault.key(), wallet: vault.fee_wallet, amount });
    Ok(())
}
