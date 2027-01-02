use anchor_lang::prelude::*;
use anchor_spl::token::{Mint, Token, TokenAccount};

use crate::constants::*;
use crate::error::VaultError;
use crate::state::{PendingChange, Strategy, Vault};

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Debug)]
pub struct InitializeArgs {
    pub admin: Pubkey,
    pub allocator: Pubkey,
    pub guardian: Pubkey,
    /// The admin's first Winternitz key (`pq::signer::public_key` for sequence 0).
    pub pq_key: [u8; 32],
    pub deposit_cap: u64,
    pub timelock_seconds: i64,
}

#[derive(Accounts)]
pub struct Initialize<'info> {
    /// Must be the program's upgrade authority, so nobody else can create the vault for an asset first.
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(
        seeds = [crate::ID.as_ref()],
        bump,
        seeds::program = BPF_LOADER_UPGRADEABLE_ID,
        constraint = program_data.upgrade_authority_address == Some(payer.key()) @ VaultError::NotUpgradeAuthority,
    )]
    pub program_data: Account<'info, ProgramData>,
    pub asset_mint: Box<Account<'info, Mint>>,
    #[account(
        init,
        payer = payer,
        space = 8 + Vault::INIT_SPACE,
        seeds = [VAULT_SEED, asset_mint.key().as_ref()],
        bump,
    )]
    pub vault: Box<Account<'info, Vault>>,
    #[account(
        init,
        payer = payer,
        seeds = [SHARES_SEED, vault.key().as_ref()],
        bump,
        mint::decimals = asset_mint.decimals,
        mint::authority = vault,
    )]
    pub share_mint: Box<Account<'info, Mint>>,
    #[account(
        init,
        payer = payer,
        seeds = [IDLE_SEED, vault.key().as_ref()],
        bump,
        token::mint = asset_mint,
        token::authority = vault,
    )]
    pub idle: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

pub fn handle_initialize(ctx: Context<Initialize>, args: InitializeArgs) -> Result<()> {
    require!(ctx.accounts.asset_mint.decimals <= 12, VaultError::UnsupportedDecimals);
    require!(
        (MIN_TIMELOCK_SECONDS..=MAX_TIMELOCK_SECONDS).contains(&args.timelock_seconds),
        VaultError::TimelockOutOfRange
    );
    require!(args.pq_key != [0u8; 32], VaultError::PqKeyInvalid);
    require!(
        args.admin != Pubkey::default() && args.allocator != Pubkey::default() && args.guardian != Pubkey::default(),
        VaultError::InvalidChange
    );
    let decimals = ctx.accounts.asset_mint.decimals;
    let vault = &mut ctx.accounts.vault;
    vault.version = 1;
    vault.bump = ctx.bumps.vault;
    vault.asset_decimals = decimals;
    vault.deposits_paused = false;
    vault.asset_mint = ctx.accounts.asset_mint.key();
    vault.share_mint = ctx.accounts.share_mint.key();
    vault.idle = ctx.accounts.idle.key();
    vault.admin = args.admin;
    vault.pending_admin = Pubkey::default();
    vault.allocator = args.allocator;
    vault.guardian = args.guardian;
    vault.pq_key = args.pq_key;
    vault.pq_sequence = 0;
    vault.deposit_cap = args.deposit_cap;
    vault.idle_assets = 0;
    vault.virtual_offset = 10u64.pow(decimals as u32);
    vault.timelock_seconds = args.timelock_seconds;
    vault.last_total_assets = 0;
    vault.last_nav_timestamp = Clock::get()?.unix_timestamp;
    vault.strategies = [Strategy::default(); MAX_STRATEGIES];
    vault.pending = PendingChange::default();
    vault.withdrawal_fee_bps = 0;
    vault.fee_wallet = Pubkey::default();
    vault.fees_owed = 0;
    vault.reserved = [0u8; 86];
    Ok(())
}
