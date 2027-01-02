use anchor_lang::prelude::*;
use anchor_spl::token::{Mint, Token, TokenAccount};

use crate::adapter::PositionView;
use crate::constants::*;
use crate::error::VaultError;
use crate::events::{ChangeCancelled, ChangeExecuted, ChangeProposed, GuardAction};
use crate::kamino::ReserveView;
use crate::state::{Change, PendingChange, Strategy, Vault};
use crate::nav;

/// What a key rotation signs in place of a change. A signed change is its Borsh bytes, which start with the variant
/// index (under 16), so the two can never be mistaken for each other.
pub const ROTATE_ACTION: &[u8] = b"hermes-vault:rotate-pq-key";

#[derive(Accounts)]
pub struct AdminOnly<'info> {
    pub admin: Signer<'info>,
    #[account(
        mut,
        seeds = [VAULT_SEED, vault.asset_mint.as_ref()],
        bump = vault.bump,
        has_one = admin @ VaultError::NotAdmin,
    )]
    pub vault: Box<Account<'info, Vault>>,
}

/// Checks a change makes sense before it waits out the timelock.
fn validate(vault: &Vault, change: &Change) -> Result<()> {
    match *change {
        Change::None => err!(VaultError::InvalidChange),
        Change::Allocator { key } | Change::Guardian { key } | Change::Admin { key } => {
            require!(key != Pubkey::default(), VaultError::InvalidChange);
            Ok(())
        }
        Change::Timelock { seconds } => {
            require!((MIN_TIMELOCK_SECONDS..=MAX_TIMELOCK_SECONDS).contains(&seconds), VaultError::TimelockOutOfRange);
            Ok(())
        }
        Change::WriteOff { index } => {
            let s = vault.strategy(index)?;
            require!(s.is_funded(), VaultError::StrategyNotFound);
            Ok(())
        }
        Change::RaiseDepositCap { cap } => {
            require!(cap > vault.deposit_cap, VaultError::InvalidChange);
            Ok(())
        }
        Change::WithdrawalFee { bps, wallet } => {
            require!(bps <= MAX_WITHDRAWAL_FEE_BPS, VaultError::FeeTooHigh);
            require!(wallet != Pubkey::default(), VaultError::InvalidChange);
            Ok(())
        }
        Change::RaiseStrategyCap { index, cap } => {
            require!(cap > vault.strategy(index)?.cap, VaultError::InvalidChange);
            Ok(())
        }
        Change::AddStrategy { index, kind, program, reserve, cap, .. } => {
            let slot = vault.strategies.get(index as usize).ok_or(VaultError::StrategyNotFound)?;
            require!(!slot.is_active(), VaultError::StrategySlotTaken);
            require!(
                !vault.strategies.iter().any(|s| s.is_active() && s.reserve == reserve),
                VaultError::StrategyDuplicate
            );
            require!(cap > 0, VaultError::InvalidChange);
            match kind {
                STRATEGY_KAMINO_LEND => require_keys_eq!(program, KAMINO_LEND_PROGRAM_ID, VaultError::InvalidChange),
                STRATEGY_ADAPTER => require!(program != Pubkey::default() && program != crate::ID, VaultError::InvalidChange),
                _ => return err!(VaultError::InvalidChange),
            }
            Ok(())
        }
    }
}

/// Proposes a change. Needs the admin's signature and a Winternitz signature from the admin's current post-quantum
/// key over the change and the next key. Executable after the timelock; the guardian can cancel it until then.
pub fn handle_propose_change(
    ctx: Context<AdminOnly>,
    change: Change,
    salt: u64,
    next_pq_key: [u8; 32],
    signature: Vec<u8>,
) -> Result<()> {
    let vault_key = ctx.accounts.vault.key();
    let vault = &mut ctx.accounts.vault;
    require!(vault.pending.change == Change::None, VaultError::ChangePending);
    validate(vault, &change)?;
    let action = anchor_lang::prelude::borsh::to_vec(&change).map_err(|_| VaultError::InvalidChange)?;
    let sequence = vault.pq_sequence;
    vault.authorize_pq(&vault_key, &action, salt, &next_pq_key, &signature)?;
    let eta = Clock::get()?.unix_timestamp.checked_add(vault.timelock_seconds).ok_or(VaultError::MathOverflow)?;
    vault.pending = PendingChange { change, eta };
    emit!(ChangeProposed { vault: vault_key, change, eta, pq_sequence: sequence });
    Ok(())
}

/// Moves the admin to its next post-quantum key without proposing anything, for when the current one may be exposed.
pub fn handle_rotate_pq_key(ctx: Context<AdminOnly>, salt: u64, next_pq_key: [u8; 32], signature: Vec<u8>) -> Result<()> {
    let vault_key = ctx.accounts.vault.key();
    let vault = &mut ctx.accounts.vault;
    vault.authorize_pq(&vault_key, ROTATE_ACTION, salt, &next_pq_key, &signature)
}

#[derive(Accounts)]
pub struct AdminOrGuardian<'info> {
    pub signer: Signer<'info>,
    #[account(mut, seeds = [VAULT_SEED, vault.asset_mint.as_ref()], bump = vault.bump)]
    pub vault: Box<Account<'info, Vault>>,
}

pub fn handle_cancel_change(ctx: Context<AdminOrGuardian>) -> Result<()> {
    let vault = &mut ctx.accounts.vault;
    vault.require_admin_or_guardian(&ctx.accounts.signer.key())?;
    require!(vault.pending.change != Change::None, VaultError::NoPendingChange);
    vault.pending = PendingChange::default();
    emit!(ChangeCancelled { vault: vault.key(), by: ctx.accounts.signer.key() });
    Ok(())
}

fn take_due(vault: &mut Vault) -> Result<Change> {
    let pending = vault.pending;
    require!(pending.change != Change::None, VaultError::NoPendingChange);
    require!(Clock::get()?.unix_timestamp >= pending.eta, VaultError::TimelockNotPassed);
    vault.pending = PendingChange::default();
    Ok(pending.change)
}

/// Executes a proposed change once its timelock has passed. A new strategy uses its own instruction.
pub fn handle_execute_change(ctx: Context<AdminOnly>) -> Result<()> {
    let vault = &mut ctx.accounts.vault;
    require!(
        !matches!(vault.pending.change, Change::AddStrategy { .. }),
        VaultError::WrongExecuteInstruction
    );
    let change = take_due(vault)?;
    match change {
        Change::Allocator { key } => vault.allocator = key,
        Change::Guardian { key } => vault.guardian = key,
        Change::Admin { key } => vault.pending_admin = key,
        Change::Timelock { seconds } => vault.timelock_seconds = seconds,
        Change::RaiseDepositCap { cap } => vault.deposit_cap = cap,
        Change::WriteOff { index } => {
            let s = vault.strategy_mut(index)?;
            s.written_off = true;
            s.enabled = false;
        }
        Change::RaiseStrategyCap { index, cap } => vault.strategy_mut(index)?.cap = cap,
        Change::WithdrawalFee { bps, wallet } => {
            vault.withdrawal_fee_bps = bps;
            vault.fee_wallet = wallet;
        }
        Change::None | Change::AddStrategy { .. } => return err!(VaultError::InvalidChange),
    }
    emit!(ChangeExecuted { vault: vault.key(), change });
    Ok(())
}

#[derive(Accounts)]
pub struct ExecuteAddKaminoStrategy<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(
        mut,
        seeds = [VAULT_SEED, vault.asset_mint.as_ref()],
        bump = vault.bump,
        has_one = admin @ VaultError::NotAdmin,
    )]
    pub vault: Box<Account<'info, Vault>>,
    /// CHECK: read and checked against the proposal by `ReserveView`.
    pub reserve: UncheckedAccount<'info>,
    pub collateral_mint: Box<Account<'info, Mint>>,
    #[account(
        init,
        payer = admin,
        seeds = [POSITION_SEED, vault.key().as_ref(), reserve.key().as_ref()],
        bump,
        token::mint = collateral_mint,
        token::authority = vault,
    )]
    pub position: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

/// Adds a Kamino Lend reserve the admin proposed, once the timelock has passed, and opens the vault's collateral
/// account for it.
pub fn handle_execute_add_kamino_strategy(ctx: Context<ExecuteAddKaminoStrategy>) -> Result<()> {
    let change = ctx.accounts.vault.pending.change;
    require!(change != Change::None, VaultError::NoPendingChange);
    let Change::AddStrategy { index, kind, program, market, reserve, receipt_mint, position, cap } = change else {
        return err!(VaultError::WrongExecuteInstruction);
    };
    require!(kind == STRATEGY_KAMINO_LEND, VaultError::WrongExecuteInstruction);
    require_keys_eq!(ctx.accounts.reserve.key(), reserve, VaultError::ReserveMismatch);
    require_keys_eq!(ctx.accounts.collateral_mint.key(), receipt_mint, VaultError::ReserveMismatch);
    require_keys_eq!(ctx.accounts.position.key(), position, VaultError::ReserveMismatch);
    let view = ReserveView::load(&ctx.accounts.reserve.to_account_info())?;
    let vault = &mut ctx.accounts.vault;
    let strategy = Strategy {
        kind,
        enabled: true,
        written_off: false,
        program,
        market,
        reserve,
        receipt_mint,
        position,
        receipt_amount: 0,
        cap,
    };
    view.check_strategy(&strategy, &vault.asset_mint)?;
    take_due(vault)?;
    vault.strategies[index as usize] = strategy;
    emit!(ChangeExecuted { vault: vault.key(), change });
    Ok(())
}

#[derive(Accounts)]
pub struct ExecuteAddAdapterStrategy<'info> {
    pub admin: Signer<'info>,
    #[account(
        mut,
        seeds = [VAULT_SEED, vault.asset_mint.as_ref()],
        bump = vault.bump,
        has_one = admin @ VaultError::NotAdmin,
    )]
    pub vault: Box<Account<'info, Vault>>,
    /// CHECK: must be the proposed program and executable.
    #[account(executable)]
    pub adapter_program: UncheckedAccount<'info>,
    /// CHECK: read and checked against the proposal by `PositionView`.
    pub adapter_position: UncheckedAccount<'info>,
    #[account(token::mint = vault.asset_mint)]
    pub inbox: Box<Account<'info, TokenAccount>>,
}

/// Adds an adapter strategy the admin proposed, once the timelock has passed. The adapter must already have opened
/// its position account for this vault and its inbox for the vault's asset.
pub fn handle_execute_add_adapter_strategy(ctx: Context<ExecuteAddAdapterStrategy>) -> Result<()> {
    let change = ctx.accounts.vault.pending.change;
    require!(change != Change::None, VaultError::NoPendingChange);
    let Change::AddStrategy { index, kind, program, market, reserve, receipt_mint, position, cap } = change else {
        return err!(VaultError::WrongExecuteInstruction);
    };
    require!(kind == STRATEGY_ADAPTER, VaultError::WrongExecuteInstruction);
    require_keys_eq!(ctx.accounts.adapter_program.key(), program, VaultError::AdapterAccountMismatch);
    require_keys_eq!(ctx.accounts.adapter_position.key(), reserve, VaultError::AdapterAccountMismatch);
    require_keys_eq!(ctx.accounts.inbox.key(), position, VaultError::AdapterAccountMismatch);
    let vault_key = ctx.accounts.vault.key();
    require_keys_neq!(ctx.accounts.inbox.owner, vault_key, VaultError::AdapterAccountMismatch);
    PositionView::load(&ctx.accounts.adapter_position.to_account_info(), &program, &vault_key, &ctx.accounts.vault.asset_mint)?;
    let vault = &mut ctx.accounts.vault;
    take_due(vault)?;
    vault.strategies[index as usize] = Strategy {
        kind,
        enabled: true,
        written_off: false,
        program,
        market,
        reserve,
        receipt_mint,
        position,
        receipt_amount: 0,
        cap,
    };
    emit!(ChangeExecuted { vault: vault_key, change });
    Ok(())
}

#[derive(Accounts)]
pub struct AcceptAdmin<'info> {
    pub pending_admin: Signer<'info>,
    #[account(
        mut,
        seeds = [VAULT_SEED, vault.asset_mint.as_ref()],
        bump = vault.bump,
        has_one = pending_admin @ VaultError::NotPendingAdmin,
    )]
    pub vault: Box<Account<'info, Vault>>,
}

pub fn handle_accept_admin(ctx: Context<AcceptAdmin>) -> Result<()> {
    let vault = &mut ctx.accounts.vault;
    require!(vault.pending_admin != Pubkey::default(), VaultError::NotPendingAdmin);
    vault.admin = vault.pending_admin;
    vault.pending_admin = Pubkey::default();
    Ok(())
}

/// Accepts a fall in the vault's value after a loss, so deposits can start again at the lower price. It can only
/// lower the recorded value, never raise it. Remaining accounts: one value account per funded strategy.
pub fn handle_acknowledge_nav<'info>(ctx: Context<'info, AdminOnly<'info>>) -> Result<()> {
    let clock = Clock::get()?;
    let vault_key = ctx.accounts.vault.key();
    let reading = nav::read(&ctx.accounts.vault, &vault_key, ctx.remaining_accounts, clock.slot)?;
    let vault = &mut ctx.accounts.vault;
    vault.last_total_assets = vault.last_total_assets.min(reading.computed);
    vault.last_nav_timestamp = clock.unix_timestamp;
    emit!(GuardAction { vault: vault_key, by: ctx.accounts.admin.key(), action: 8, index: 0, value: vault.last_total_assets });
    Ok(())
}
