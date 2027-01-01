//! The Hermes adapter interface, so the vault can lend through any protocol.
//!
//! An adapter is a Hermes program that deploys the vault's funds into one protocol. The vault allowlists it (the
//! program, its position account and its inbox token account) through a timelocked, post-quantum-signed proposal,
//! then talks to it in three ways:
//!
//! - Deposit: the vault moves the amount from its idle account to the adapter's inbox itself, then calls
//!   `hermes_deposit(amount)`.
//! - Withdraw: the vault calls `hermes_withdraw(amount)` and counts what lands in its idle account.
//! - Value: the adapter keeps a position account (layout below) with what the vault's position is worth and the slot
//!   it was worked out in. Anyone can ask the adapter to bring it up to date; the vault reads it only when it's from
//!   the current slot.
//!
//! Every call is signed by a per-slot adapter authority PDA of this program, never by the vault account, so an
//! adapter can never move the vault's idle funds, mint shares or touch another strategy.

use anchor_lang::prelude::*;
use anchor_lang::solana_program::instruction::Instruction;
use anchor_lang::solana_program::program::invoke_signed;

use crate::constants::*;
use crate::error::VaultError;
use crate::state::Strategy;

/// sha256("account:AdapterPosition")[..8]
pub const ADAPTER_POSITION_DISCRIMINATOR: [u8; 8] = [111, 146, 212, 92, 30, 187, 93, 29];
/// sha256("global:hermes_deposit")[..8]
pub const HERMES_DEPOSIT: [u8; 8] = [6, 189, 137, 182, 186, 77, 21, 237];
/// sha256("global:hermes_withdraw")[..8]
pub const HERMES_WITHDRAW: [u8; 8] = [194, 44, 62, 20, 80, 136, 208, 43];

/// The position account an adapter keeps for the vault:
/// discriminator (8), vault (32), asset mint (32), value in the asset's base units (u64), slot (u64).
pub const POSITION_LEN: usize = 88;
const POSITION_VAULT: usize = 8;
const POSITION_MINT: usize = 40;
const POSITION_VALUE: usize = 72;
const POSITION_SLOT: usize = 80;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct PositionView {
    pub vault: Pubkey,
    pub asset_mint: Pubkey,
    pub value: u64,
    pub slot: u64,
}

impl PositionView {
    pub fn parse(data: &[u8]) -> Result<Self> {
        require!(data.len() >= POSITION_LEN, VaultError::AdapterPositionInvalid);
        require!(data[..8] == ADAPTER_POSITION_DISCRIMINATOR, VaultError::AdapterPositionInvalid);
        Ok(Self {
            vault: Pubkey::new_from_array(data[POSITION_VAULT..POSITION_VAULT + 32].try_into().unwrap()),
            asset_mint: Pubkey::new_from_array(data[POSITION_MINT..POSITION_MINT + 32].try_into().unwrap()),
            value: u64::from_le_bytes(data[POSITION_VALUE..POSITION_VALUE + 8].try_into().unwrap()),
            slot: u64::from_le_bytes(data[POSITION_SLOT..POSITION_SLOT + 8].try_into().unwrap()),
        })
    }

    /// Reads an adapter's position account and checks it belongs to the program and serves this vault's asset.
    pub fn load(info: &AccountInfo, program: &Pubkey, vault: &Pubkey, asset_mint: &Pubkey) -> Result<Self> {
        require_keys_eq!(*info.owner, *program, VaultError::AdapterPositionInvalid);
        let view = Self::parse(&info.try_borrow_data()?)?;
        require_keys_eq!(view.vault, *vault, VaultError::AdapterPositionInvalid);
        require_keys_eq!(view.asset_mint, *asset_mint, VaultError::AdapterPositionInvalid);
        Ok(view)
    }
}

/// The value of an adapter strategy, from its position account, which must be from this slot.
pub fn strategy_value(
    strategy: &Strategy,
    position: &AccountInfo,
    vault: &Pubkey,
    asset_mint: &Pubkey,
    slot: u64,
) -> Result<u64> {
    require_keys_eq!(*position.key, strategy.reserve, VaultError::AdapterAccountMismatch);
    let view = PositionView::load(position, &strategy.program, vault, asset_mint)?;
    require_eq!(view.slot, slot, VaultError::AdapterPositionNotFresh);
    Ok(view.value)
}

/// The adapter authority for a strategy slot.
pub fn authority(vault: &Pubkey, index: u8) -> (Pubkey, u8) {
    Pubkey::find_program_address(&[ADAPTER_AUTHORITY_SEED, vault.as_ref(), &[index]], &crate::ID)
}

/// Accounts for a call into an adapter, in the order a client passes them: the adapter program, the adapter
/// authority, the position account, the inbox, then whatever the adapter needs for its protocol.
pub const ADAPTER_FIXED_ACCOUNTS: usize = 4;

pub struct AdapterCpi<'a, 'info> {
    pub program: &'a AccountInfo<'info>,
    pub authority: &'a AccountInfo<'info>,
    pub position: &'a AccountInfo<'info>,
    pub inbox: &'a AccountInfo<'info>,
    pub rest: &'a [AccountInfo<'info>],
    pub authority_bump: u8,
    pub index: u8,
}

impl<'a, 'info> AdapterCpi<'a, 'info> {
    pub fn from_accounts(
        accounts: &'a [AccountInfo<'info>],
        strategy: &Strategy,
        vault: &Pubkey,
        index: u8,
    ) -> Result<Self> {
        require!(strategy.kind == STRATEGY_ADAPTER, VaultError::AdapterAccountMismatch);
        require!(accounts.len() >= ADAPTER_FIXED_ACCOUNTS, VaultError::AdapterAccountMismatch);
        let (expected_authority, authority_bump) = authority(vault, index);
        require_keys_eq!(*accounts[0].key, strategy.program, VaultError::AdapterAccountMismatch);
        require_keys_eq!(*accounts[1].key, expected_authority, VaultError::AdapterAccountMismatch);
        require_keys_eq!(*accounts[2].key, strategy.reserve, VaultError::AdapterAccountMismatch);
        require_keys_eq!(*accounts[3].key, strategy.position, VaultError::AdapterAccountMismatch);
        Ok(Self {
            program: &accounts[0],
            authority: &accounts[1],
            position: &accounts[2],
            inbox: &accounts[3],
            rest: &accounts[ADAPTER_FIXED_ACCOUNTS..],
            authority_bump,
            index,
        })
    }

    fn call(
        &self,
        discriminator: [u8; 8],
        vault: &Pubkey,
        idle: &AccountInfo<'info>,
        token_program: &AccountInfo<'info>,
        amount: u64,
    ) -> Result<()> {
        let mut data = discriminator.to_vec();
        data.extend_from_slice(&amount.to_le_bytes());
        let mut metas = vec![
            AccountMeta::new_readonly(*self.authority.key, true),
            AccountMeta::new(*self.position.key, false),
            AccountMeta::new(*self.inbox.key, false),
            AccountMeta::new(*idle.key, false),
            AccountMeta::new_readonly(*token_program.key, false),
        ];
        let mut infos = vec![
            self.authority.clone(),
            self.position.clone(),
            self.inbox.clone(),
            idle.clone(),
            token_program.clone(),
        ];
        for info in self.rest {
            // Never pass on a signature: the adapter gets only the authority's
            metas.push(if info.is_writable {
                AccountMeta::new(*info.key, false)
            } else {
                AccountMeta::new_readonly(*info.key, false)
            });
            infos.push(info.clone());
        }
        infos.push(self.program.clone());
        let ix = Instruction { program_id: *self.program.key, accounts: metas, data };
        let index = [self.index];
        let bump = [self.authority_bump];
        let seeds: &[&[u8]] = &[ADAPTER_AUTHORITY_SEED, vault.as_ref(), &index, &bump];
        invoke_signed(&ix, &infos, &[seeds])?;
        Ok(())
    }

    /// Calls `hermes_deposit(amount)` once the vault has moved the amount into the inbox.
    pub fn deposit(&self, vault: &Pubkey, idle: &AccountInfo<'info>, token_program: &AccountInfo<'info>, amount: u64) -> Result<()> {
        self.call(HERMES_DEPOSIT, vault, idle, token_program, amount)
    }

    /// Calls `hermes_withdraw(amount)`: the adapter sends the amount to the vault's idle account.
    pub fn withdraw(&self, vault: &Pubkey, idle: &AccountInfo<'info>, token_program: &AccountInfo<'info>, amount: u64) -> Result<()> {
        self.call(HERMES_WITHDRAW, vault, idle, token_program, amount)
    }

    /// The position after a call, which the adapter must have brought up to date in this slot.
    pub fn value_now(&self, strategy: &Strategy, vault: &Pubkey, asset_mint: &Pubkey, slot: u64) -> Result<u64> {
        strategy_value(strategy, self.position, vault, asset_mint, slot)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_a_position() {
        let vault = Pubkey::new_unique();
        let mint = Pubkey::new_unique();
        let mut d = vec![0u8; POSITION_LEN];
        d[..8].copy_from_slice(&ADAPTER_POSITION_DISCRIMINATOR);
        d[8..40].copy_from_slice(vault.as_ref());
        d[40..72].copy_from_slice(mint.as_ref());
        d[72..80].copy_from_slice(&1_234u64.to_le_bytes());
        d[80..88].copy_from_slice(&99u64.to_le_bytes());
        assert_eq!(PositionView::parse(&d).unwrap(), PositionView { vault, asset_mint: mint, value: 1_234, slot: 99 });
        d[3] ^= 1;
        assert!(PositionView::parse(&d).is_err());
    }
}
