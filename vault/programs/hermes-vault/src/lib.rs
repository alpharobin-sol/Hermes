//! Hermes vault: holds one asset, lends it to allowlisted strategies and pays it back on demand.
//!
//! - Users deposit the asset for shares and withdraw at any time. Shares are priced from idle funds plus each
//!   strategy's live value, read in the same transaction. The vault keeps a fee on each withdrawal, set by a
//!   timelocked admin change and never above 0.5%, and `collect_fees` pays it to Hermes's fee wallet.
//! - The allocator moves funds between idle and the strategies, within each strategy's cap.
//! - The admin (a multisig) adds strategies and raises caps through proposals that wait out a timelock. Every proposal
//!   also carries a hash-based (Winternitz) signature that the program checks itself.
//! - The guardian can only lower risk: pause deposits, lower caps, disable strategies, pull funds back to idle and
//!   cancel proposals. Nobody can pause withdrawals.
//! - Strategies are Kamino Lend reserves, built in, or Hermes adapter programs, which let the vault lend through any
//!   protocol behind the same checks.

use anchor_lang::prelude::*;

pub mod adapter;
pub mod constants;
pub mod error;
pub mod events;
pub mod instructions;
pub mod kamino;
pub mod math;
pub mod nav;
pub mod ops;
pub mod pq;
pub mod state;

use instructions::*;
use state::Change;

declare_id!("D724FahDKbXGF7f5RmeuEB1WGAtY5GfgU6Awio17KjDD");

#[program]
pub mod hermes_vault {
    use super::*;

    pub fn initialize(ctx: Context<Initialize>, args: InitializeArgs) -> Result<()> {
        instructions::initialize::handle_initialize(ctx, args)
    }

    pub fn deposit<'info>(ctx: Context<'info, Deposit<'info>>, assets: u64, min_shares: u64) -> Result<()> {
        instructions::user::handle_deposit(ctx, assets, min_shares)
    }

    pub fn withdraw<'info>(
        ctx: Context<'info, Withdraw<'info>>,
        shares: u64,
        min_assets: u64,
        pull_from: Option<u8>,
    ) -> Result<()> {
        instructions::user::handle_withdraw(ctx, shares, min_assets, pull_from)
    }

    pub fn collect_fees(ctx: Context<CollectFees>) -> Result<()> {
        instructions::user::handle_collect_fees(ctx)
    }

    pub fn allocate<'info>(ctx: Context<'info, Allocate<'info>>, index: u8, amount: u64) -> Result<()> {
        instructions::allocator::handle_allocate(ctx, index, amount)
    }

    pub fn deallocate<'info>(ctx: Context<'info, Deallocate<'info>>, index: u8, amount: u64) -> Result<()> {
        instructions::allocator::handle_deallocate(ctx, index, amount)
    }

    pub fn propose_change(
        ctx: Context<AdminOnly>,
        change: Change,
        salt: u64,
        next_pq_key: [u8; 32],
        signature: Vec<u8>,
    ) -> Result<()> {
        instructions::admin::handle_propose_change(ctx, change, salt, next_pq_key, signature)
    }

    pub fn rotate_pq_key(ctx: Context<AdminOnly>, salt: u64, next_pq_key: [u8; 32], signature: Vec<u8>) -> Result<()> {
        instructions::admin::handle_rotate_pq_key(ctx, salt, next_pq_key, signature)
    }

    pub fn cancel_change(ctx: Context<AdminOrGuardian>) -> Result<()> {
        instructions::admin::handle_cancel_change(ctx)
    }

    pub fn execute_change(ctx: Context<AdminOnly>) -> Result<()> {
        instructions::admin::handle_execute_change(ctx)
    }

    pub fn execute_add_kamino_strategy(ctx: Context<ExecuteAddKaminoStrategy>) -> Result<()> {
        instructions::admin::handle_execute_add_kamino_strategy(ctx)
    }

    pub fn execute_add_adapter_strategy(ctx: Context<ExecuteAddAdapterStrategy>) -> Result<()> {
        instructions::admin::handle_execute_add_adapter_strategy(ctx)
    }

    pub fn accept_admin(ctx: Context<AcceptAdmin>) -> Result<()> {
        instructions::admin::handle_accept_admin(ctx)
    }

    pub fn acknowledge_nav<'info>(ctx: Context<'info, AdminOnly<'info>>) -> Result<()> {
        instructions::admin::handle_acknowledge_nav(ctx)
    }

    pub fn set_deposits_paused(ctx: Context<AdminOrGuardian>, paused: bool) -> Result<()> {
        instructions::guard::handle_set_deposits_paused(ctx, paused)
    }

    pub fn lower_deposit_cap(ctx: Context<AdminOrGuardian>, cap: u64) -> Result<()> {
        instructions::guard::handle_lower_deposit_cap(ctx, cap)
    }

    pub fn lower_strategy_cap(ctx: Context<AdminOrGuardian>, index: u8, cap: u64) -> Result<()> {
        instructions::guard::handle_lower_strategy_cap(ctx, index, cap)
    }

    pub fn set_strategy_enabled(ctx: Context<AdminOrGuardian>, index: u8, enabled: bool) -> Result<()> {
        instructions::guard::handle_set_strategy_enabled(ctx, index, enabled)
    }

    pub fn remove_strategy(ctx: Context<AdminOnly>, index: u8) -> Result<()> {
        instructions::guard::handle_remove_strategy(ctx, index)
    }
}
