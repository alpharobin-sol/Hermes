//! A Hermes vault adapter for tests, and the smallest example of the adapter standard (see docs/VAULT.md).
//!
//! It keeps what the vault deposits in its inbox and reports the inbox balance as the position's value. A real
//! adapter would lend the inbox's funds to its protocol in `hermes_deposit` and value the position from that
//! protocol's accounts in `hermes_refresh`. Never deployed.

use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount, Transfer};

declare_id!("7uGLmBLCk6XntrfbFvoPBRKCKfyTj5XDa4zJWfpXkqhY");

/// The Hermes vault program, whose adapter authority PDA alone may move funds.
pub const HERMES_VAULT_ID: Pubkey = pubkey!("D724FahDKbXGF7f5RmeuEB1WGAtY5GfgU6Awio17KjDD");

#[program]
pub mod mock_adapter {
    use super::*;

    /// Opens the position account and the inbox for one vault and strategy slot.
    pub fn init_position(ctx: Context<InitPosition>, vault: Pubkey, index: u8, vault_idle: Pubkey) -> Result<()> {
        let (authority, _) =
            Pubkey::find_program_address(&[b"adapter", vault.as_ref(), &[index]], &HERMES_VAULT_ID);
        let p = &mut ctx.accounts.position;
        p.vault = vault;
        p.asset_mint = ctx.accounts.asset_mint.key();
        p.value = 0;
        p.slot = Clock::get()?.slot;
        p.authority = authority;
        p.inbox = ctx.accounts.inbox.key();
        p.vault_idle = vault_idle;
        p.custody_bump = ctx.bumps.custody;
        Ok(())
    }

    /// Anyone can bring the position's value up to date.
    pub fn hermes_refresh(ctx: Context<Refresh>) -> Result<()> {
        let value = ctx.accounts.inbox.amount;
        let p = &mut ctx.accounts.position;
        p.value = value;
        p.slot = Clock::get()?.slot;
        Ok(())
    }

    /// The vault has moved `amount` into the inbox. A real adapter would lend it here.
    pub fn hermes_deposit(ctx: Context<Move>, _amount: u64) -> Result<()> {
        ctx.accounts.inbox.reload()?;
        let value = ctx.accounts.inbox.amount;
        let p = &mut ctx.accounts.position;
        p.value = value;
        p.slot = Clock::get()?.slot;
        Ok(())
    }

    /// Sends `amount` back to the vault's idle account, and only there.
    pub fn hermes_withdraw(ctx: Context<Move>, amount: u64) -> Result<()> {
        let vault = ctx.accounts.position.vault;
        let bump = [ctx.accounts.position.custody_bump];
        let seeds: &[&[u8]] = &[b"custody", vault.as_ref(), &bump];
        token::transfer(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.key(),
                Transfer {
                    from: ctx.accounts.inbox.to_account_info(),
                    to: ctx.accounts.vault_idle.to_account_info(),
                    authority: ctx.accounts.custody.to_account_info(),
                },
                &[seeds],
            ),
            amount,
        )?;
        ctx.accounts.inbox.reload()?;
        let value = ctx.accounts.inbox.amount;
        let p = &mut ctx.accounts.position;
        p.value = value;
        p.slot = Clock::get()?.slot;
        Ok(())
    }
}

/// The Hermes adapter position layout: vault, asset mint, value and slot first, then anything the adapter needs.
#[account]
#[derive(InitSpace)]
pub struct AdapterPosition {
    pub vault: Pubkey,
    pub asset_mint: Pubkey,
    pub value: u64,
    pub slot: u64,
    pub authority: Pubkey,
    pub inbox: Pubkey,
    pub vault_idle: Pubkey,
    pub custody_bump: u8,
}

#[derive(Accounts)]
#[instruction(vault: Pubkey)]
pub struct InitPosition<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    pub asset_mint: Account<'info, Mint>,
    #[account(init, payer = payer, space = 8 + AdapterPosition::INIT_SPACE, seeds = [b"position", vault.as_ref()], bump)]
    pub position: Account<'info, AdapterPosition>,
    /// CHECK: a PDA that owns the inbox.
    #[account(seeds = [b"custody", vault.as_ref()], bump)]
    pub custody: UncheckedAccount<'info>,
    #[account(
        init,
        payer = payer,
        seeds = [b"inbox", vault.as_ref()],
        bump,
        token::mint = asset_mint,
        token::authority = custody,
    )]
    pub inbox: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Refresh<'info> {
    #[account(mut, has_one = inbox)]
    pub position: Account<'info, AdapterPosition>,
    pub inbox: Account<'info, TokenAccount>,
}

/// The accounts the vault passes: its adapter authority (signer), the position, the inbox, its idle account and the
/// token program, then the adapter's own (here the inbox's custody PDA).
#[derive(Accounts)]
pub struct Move<'info> {
    pub authority: Signer<'info>,
    #[account(mut, has_one = authority, has_one = inbox, has_one = vault_idle)]
    pub position: Account<'info, AdapterPosition>,
    #[account(mut)]
    pub inbox: Account<'info, TokenAccount>,
    #[account(mut)]
    pub vault_idle: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
    /// CHECK: checked by its seeds.
    #[account(seeds = [b"custody", position.vault.as_ref()], bump = position.custody_bump)]
    pub custody: UncheckedAccount<'info>,
}
