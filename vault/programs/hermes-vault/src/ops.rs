//! Moving funds between the vault's idle account and a strategy. Used by allocate, deallocate and withdraw.

use anchor_lang::prelude::*;
use anchor_spl::token::{self, Transfer};

use crate::adapter::AdapterCpi;
use crate::constants::*;
use crate::error::VaultError;
use crate::kamino::{KaminoCpi, ReserveView};
use crate::state::Vault;

/// The amount in an SPL token account.
pub fn token_amount(info: &AccountInfo) -> Result<u64> {
    require_keys_eq!(*info.owner, TOKEN_PROGRAM_ID, VaultError::TokenAccountMismatch);
    let data = info.try_borrow_data()?;
    require!(data.len() >= 72, VaultError::TokenAccountMismatch);
    Ok(u64::from_le_bytes(data[64..72].try_into().unwrap()))
}

pub struct Moved {
    /// How much left or reached the idle account.
    pub assets: u64,
    /// The strategy's value after the move.
    pub value_after: u64,
}

/// Lends `amount` from idle into strategy `index`. The caller checks roles, the cap and `enabled`.
#[allow(clippy::too_many_arguments)]
pub fn allocate<'info>(
    vault: &mut Vault,
    vault_info: &AccountInfo<'info>,
    idle: &AccountInfo<'info>,
    token_program: &AccountInfo<'info>,
    accounts: &[AccountInfo<'info>],
    index: u8,
    amount: u64,
    slot: u64,
) -> Result<Moved> {
    let strategy = *vault.strategy(index)?;
    let vault_key = *vault_info.key;
    let asset_mint = vault.asset_mint;
    let bump = [vault.bump];
    let seeds: &[&[u8]] = &[VAULT_SEED, asset_mint.as_ref(), &bump];
    let idle_before = token_amount(idle)?;
    let value_after = match strategy.kind {
        STRATEGY_KAMINO_LEND => {
            let cpi = KaminoCpi::from_accounts(accounts, &strategy, &asset_mint)?;
            let collateral_before = token_amount(cpi.collateral_account)?;
            cpi.deposit(vault_info, idle, amount, &[seeds])?;
            let minted = token_amount(cpi.collateral_account)?
                .checked_sub(collateral_before)
                .ok_or(VaultError::MathOverflow)?;
            let s = vault.strategy_mut(index)?;
            s.receipt_amount = s.receipt_amount.checked_add(minted).ok_or(VaultError::MathOverflow)?;
            let view = ReserveView::load(cpi.reserve)?;
            view.collateral_to_liquidity(s.receipt_amount)?
        }
        STRATEGY_ADAPTER => {
            let cpi = AdapterCpi::from_accounts(accounts, &strategy, &vault_key, index)?;
            token::transfer(
                CpiContext::new_with_signer(
                    *token_program.key,
                    Transfer { from: idle.clone(), to: cpi.inbox.clone(), authority: vault_info.clone() },
                    &[seeds],
                ),
                amount,
            )?;
            cpi.deposit(&vault_key, idle, token_program, amount)?;
            let value = cpi.value_now(&strategy, &vault_key, &asset_mint, slot)?;
            vault.strategy_mut(index)?.receipt_amount = value;
            value
        }
        _ => return err!(VaultError::StrategyNotFound),
    };
    // Kamino takes only what mints whole collateral, so up to a base unit may stay behind. Never more than asked.
    let left = idle_before.checked_sub(token_amount(idle)?).ok_or(VaultError::MathOverflow)?;
    require!(left <= amount, VaultError::MathOverflow);
    vault.idle_assets = vault.idle_assets.checked_sub(left).ok_or(VaultError::InsufficientIdle)?;
    Ok(Moved { assets: left, value_after })
}

/// What to take back from a strategy.
pub enum Pull {
    /// At least this much of the asset (a withdrawal covering a shortfall).
    AtLeast(u64),
    /// Kamino: this much collateral. Adapter: this much of the asset.
    Units(u64),
}

/// Takes funds back from strategy `index` into idle. Never needs `enabled`.
#[allow(clippy::too_many_arguments)]
pub fn pull<'info>(
    vault: &mut Vault,
    vault_info: &AccountInfo<'info>,
    idle: &AccountInfo<'info>,
    token_program: &AccountInfo<'info>,
    accounts: &[AccountInfo<'info>],
    index: u8,
    pull: Pull,
    slot: u64,
) -> Result<Moved> {
    let strategy = *vault.strategy(index)?;
    let vault_key = *vault_info.key;
    let asset_mint = vault.asset_mint;
    let bump = [vault.bump];
    let seeds: &[&[u8]] = &[VAULT_SEED, asset_mint.as_ref(), &bump];
    let idle_before = token_amount(idle)?;
    let value_after = match strategy.kind {
        STRATEGY_KAMINO_LEND => {
            let cpi = KaminoCpi::from_accounts(accounts, &strategy, &asset_mint)?;
            let collateral = match pull {
                Pull::AtLeast(assets) => ReserveView::load(cpi.reserve)?.liquidity_to_collateral_ceil(assets)?,
                Pull::Units(collateral) => collateral,
            }
            .min(strategy.receipt_amount);
            require!(collateral > 0, VaultError::InsufficientLiquidity);
            let collateral_before = token_amount(cpi.collateral_account)?;
            cpi.redeem(vault_info, idle, collateral, &[seeds])?;
            let burned = collateral_before
                .checked_sub(token_amount(cpi.collateral_account)?)
                .ok_or(VaultError::MathOverflow)?;
            let s = vault.strategy_mut(index)?;
            s.receipt_amount = s.receipt_amount.checked_sub(burned).ok_or(VaultError::MathOverflow)?;
            ReserveView::load(cpi.reserve)?.collateral_to_liquidity(s.receipt_amount)?
        }
        STRATEGY_ADAPTER => {
            let cpi = AdapterCpi::from_accounts(accounts, &strategy, &vault_key, index)?;
            let amount = match pull {
                Pull::AtLeast(assets) | Pull::Units(assets) => assets,
            };
            require!(amount > 0, VaultError::ZeroAmount);
            cpi.withdraw(&vault_key, idle, token_program, amount)?;
            let value = cpi.value_now(&strategy, &vault_key, &asset_mint, slot)?;
            vault.strategy_mut(index)?.receipt_amount = value;
            value
        }
        _ => return err!(VaultError::StrategyNotFound),
    };
    let received = token_amount(idle)?.checked_sub(idle_before).ok_or(VaultError::MathOverflow)?;
    if let Pull::AtLeast(assets) = pull {
        require!(received >= assets, VaultError::InsufficientLiquidity);
    }
    vault.idle_assets = vault.idle_assets.checked_add(received).ok_or(VaultError::MathOverflow)?;
    Ok(Moved { assets: received, value_after })
}
