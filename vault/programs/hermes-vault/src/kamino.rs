//! Kamino Lend, built into the vault. The vault lends through a reserve's `deposit_reserve_liquidity` and takes its
//! funds back with `redeem_reserve_collateral`, holding the reserve's collateral token itself. It values that
//! collateral from the reserve account, read at the byte offsets of Kamino's published account layout, so no
//! Kamino code is linked into this program.

use anchor_lang::prelude::*;
use anchor_lang::solana_program::instruction::Instruction;
use anchor_lang::solana_program::program::invoke_signed;

use crate::constants::*;
use crate::error::VaultError;
use crate::state::Strategy;

/// sha256("account:Reserve")[..8]
const RESERVE_DISCRIMINATOR: [u8; 8] = [43, 242, 204, 202, 26, 247, 59, 127];
/// sha256("global:deposit_reserve_liquidity")[..8]
const DEPOSIT_RESERVE_LIQUIDITY: [u8; 8] = [169, 201, 30, 126, 6, 205, 102, 68];
/// sha256("global:redeem_reserve_collateral")[..8]
const REDEEM_RESERVE_COLLATERAL: [u8; 8] = [234, 117, 181, 125, 185, 142, 220, 29];

// Offsets in the Reserve account (8-byte discriminator included), checked against the mainnet USDC reserve.
const LAST_UPDATE_SLOT: usize = 16;
const LENDING_MARKET: usize = 32;
const LIQUIDITY_MINT: usize = 128;
const LIQUIDITY_SUPPLY_VAULT: usize = 160;
const TOTAL_AVAILABLE: usize = 224;
const BORROWED_SF: usize = 232;
const PROTOCOL_FEES_SF: usize = 344;
const REFERRER_FEES_SF: usize = 360;
const PENDING_REFERRER_FEES_SF: usize = 376;
const COLLATERAL_MINT: usize = 2560;
const COLLATERAL_SUPPLY: usize = 2592;
const MIN_RESERVE_LEN: usize = 2632;

/// Kamino's scaled fractions carry 60 fractional bits.
const FRACTION_BITS: u32 = 60;

fn read_u64(data: &[u8], at: usize) -> u64 {
    u64::from_le_bytes(data[at..at + 8].try_into().unwrap())
}

fn read_u128(data: &[u8], at: usize) -> u128 {
    u128::from_le_bytes(data[at..at + 16].try_into().unwrap())
}

fn read_pubkey(data: &[u8], at: usize) -> Pubkey {
    Pubkey::new_from_array(data[at..at + 32].try_into().unwrap())
}

/// The parts of a Kamino reserve the vault needs.
#[derive(Clone, Copy, Debug)]
pub struct ReserveView {
    pub last_update_slot: u64,
    pub lending_market: Pubkey,
    pub liquidity_mint: Pubkey,
    pub liquidity_supply_vault: Pubkey,
    pub collateral_mint: Pubkey,
    pub collateral_supply: u64,
    /// Everything the reserve's lenders own (lent out plus available, less Kamino's fees), in base units, rounded
    /// down. The same total Kamino prices its collateral from.
    pub total_liquidity: u128,
}

impl ReserveView {
    pub fn parse(data: &[u8]) -> Result<Self> {
        require!(data.len() >= MIN_RESERVE_LEN, VaultError::ReserveInvalid);
        require!(data[..8] == RESERVE_DISCRIMINATOR, VaultError::ReserveInvalid);
        let available = read_u64(data, TOTAL_AVAILABLE) as u128;
        let total_sf = (available << FRACTION_BITS)
            .checked_add(read_u128(data, BORROWED_SF))
            .and_then(|v| v.checked_sub(read_u128(data, PROTOCOL_FEES_SF)))
            .and_then(|v| v.checked_sub(read_u128(data, REFERRER_FEES_SF)))
            .and_then(|v| v.checked_sub(read_u128(data, PENDING_REFERRER_FEES_SF)))
            .ok_or(VaultError::ReserveInvalid)?;
        Ok(Self {
            last_update_slot: read_u64(data, LAST_UPDATE_SLOT),
            lending_market: read_pubkey(data, LENDING_MARKET),
            liquidity_mint: read_pubkey(data, LIQUIDITY_MINT),
            liquidity_supply_vault: read_pubkey(data, LIQUIDITY_SUPPLY_VAULT),
            collateral_mint: read_pubkey(data, COLLATERAL_MINT),
            collateral_supply: read_u64(data, COLLATERAL_SUPPLY),
            total_liquidity: total_sf >> FRACTION_BITS,
        })
    }

    pub fn load(info: &AccountInfo) -> Result<Self> {
        require_keys_eq!(*info.owner, KAMINO_LEND_PROGRAM_ID, VaultError::ReserveInvalid);
        let data = info.try_borrow_data()?;
        Self::parse(&data)
    }

    /// What collateral is worth in the asset, rounded down, as Kamino pays it out on redemption.
    pub fn collateral_to_liquidity(&self, collateral: u64) -> Result<u64> {
        if self.collateral_supply == 0 {
            return Ok(0);
        }
        let value = (collateral as u128)
            .checked_mul(self.total_liquidity)
            .ok_or(VaultError::MathOverflow)?
            / self.collateral_supply as u128;
        Ok(u64::try_from(value).map_err(|_| VaultError::MathOverflow)?)
    }

    /// Collateral to redeem for at least `liquidity` of the asset, rounded up.
    pub fn liquidity_to_collateral_ceil(&self, liquidity: u64) -> Result<u64> {
        require!(self.total_liquidity > 0, VaultError::InsufficientLiquidity);
        let c = crate::math::mul_div_ceil(liquidity as u128, self.collateral_supply as u128, self.total_liquidity)
            .ok_or(VaultError::MathOverflow)?;
        Ok(u64::try_from(c).map_err(|_| VaultError::MathOverflow)?)
    }

    /// Checks the reserve is the strategy's and lends the vault's asset.
    pub fn check_strategy(&self, strategy: &Strategy, asset_mint: &Pubkey) -> Result<()> {
        require_keys_eq!(self.lending_market, strategy.market, VaultError::ReserveMismatch);
        require_keys_eq!(self.collateral_mint, strategy.receipt_mint, VaultError::ReserveMismatch);
        require_keys_eq!(self.liquidity_mint, *asset_mint, VaultError::ReserveWrongMint);
        Ok(())
    }
}

/// The value of a Kamino strategy, from its reserve, which must have been refreshed in this slot.
pub fn strategy_value(strategy: &Strategy, reserve: &AccountInfo, asset_mint: &Pubkey, slot: u64) -> Result<u64> {
    require_keys_eq!(*reserve.key, strategy.reserve, VaultError::ReserveMismatch);
    let view = ReserveView::load(reserve)?;
    view.check_strategy(strategy, asset_mint)?;
    require_eq!(view.last_update_slot, slot, VaultError::ReserveNotFresh);
    view.collateral_to_liquidity(strategy.receipt_amount)
}

/// The accounts Kamino Lend needs for a deposit or a redemption, in the order a client passes them after any value
/// accounts: reserve, lending market, lending market authority, liquidity mint, liquidity supply, collateral mint,
/// the vault's collateral account, Kamino Lend, the token program and the instructions sysvar.
pub const KAMINO_ACCOUNTS: usize = 10;

pub struct KaminoCpi<'a, 'info> {
    pub reserve: &'a AccountInfo<'info>,
    pub lending_market: &'a AccountInfo<'info>,
    pub lending_market_authority: &'a AccountInfo<'info>,
    pub liquidity_mint: &'a AccountInfo<'info>,
    pub liquidity_supply: &'a AccountInfo<'info>,
    pub collateral_mint: &'a AccountInfo<'info>,
    pub collateral_account: &'a AccountInfo<'info>,
    pub program: &'a AccountInfo<'info>,
    pub token_program: &'a AccountInfo<'info>,
    pub instructions_sysvar: &'a AccountInfo<'info>,
}

impl<'a, 'info> KaminoCpi<'a, 'info> {
    /// Takes the accounts from a slice and checks each against the strategy. Kamino checks the lending market
    /// authority and the supply vault against the reserve itself.
    pub fn from_accounts(accounts: &'a [AccountInfo<'info>], strategy: &Strategy, asset_mint: &Pubkey) -> Result<Self> {
        require!(accounts.len() >= KAMINO_ACCOUNTS, VaultError::KaminoAccountMismatch);
        let cpi = Self {
            reserve: &accounts[0],
            lending_market: &accounts[1],
            lending_market_authority: &accounts[2],
            liquidity_mint: &accounts[3],
            liquidity_supply: &accounts[4],
            collateral_mint: &accounts[5],
            collateral_account: &accounts[6],
            program: &accounts[7],
            token_program: &accounts[8],
            instructions_sysvar: &accounts[9],
        };
        require!(strategy.kind == STRATEGY_KAMINO_LEND, VaultError::KaminoAccountMismatch);
        require_keys_eq!(*cpi.reserve.key, strategy.reserve, VaultError::KaminoAccountMismatch);
        require_keys_eq!(*cpi.lending_market.key, strategy.market, VaultError::KaminoAccountMismatch);
        require_keys_eq!(*cpi.liquidity_mint.key, *asset_mint, VaultError::KaminoAccountMismatch);
        require_keys_eq!(*cpi.collateral_mint.key, strategy.receipt_mint, VaultError::KaminoAccountMismatch);
        require_keys_eq!(*cpi.collateral_account.key, strategy.position, VaultError::KaminoAccountMismatch);
        require_keys_eq!(*cpi.program.key, KAMINO_LEND_PROGRAM_ID, VaultError::KaminoAccountMismatch);
        require_keys_eq!(*cpi.token_program.key, TOKEN_PROGRAM_ID, VaultError::KaminoAccountMismatch);
        require_keys_eq!(*cpi.instructions_sysvar.key, INSTRUCTIONS_SYSVAR_ID, VaultError::KaminoAccountMismatch);
        Ok(cpi)
    }

    /// Lends `amount` of the asset from the vault's idle account.
    pub fn deposit(
        &self,
        owner: &AccountInfo<'info>,
        idle: &AccountInfo<'info>,
        amount: u64,
        signer_seeds: &[&[&[u8]]],
    ) -> Result<()> {
        let mut data = DEPOSIT_RESERVE_LIQUIDITY.to_vec();
        data.extend_from_slice(&amount.to_le_bytes());
        let ix = Instruction {
            program_id: KAMINO_LEND_PROGRAM_ID,
            accounts: vec![
                AccountMeta::new_readonly(*owner.key, true),
                AccountMeta::new(*self.reserve.key, false),
                AccountMeta::new_readonly(*self.lending_market.key, false),
                AccountMeta::new_readonly(*self.lending_market_authority.key, false),
                AccountMeta::new_readonly(*self.liquidity_mint.key, false),
                AccountMeta::new(*self.liquidity_supply.key, false),
                AccountMeta::new(*self.collateral_mint.key, false),
                AccountMeta::new(*idle.key, false),
                AccountMeta::new(*self.collateral_account.key, false),
                AccountMeta::new_readonly(*self.token_program.key, false),
                AccountMeta::new_readonly(*self.token_program.key, false),
                AccountMeta::new_readonly(*self.instructions_sysvar.key, false),
            ],
            data,
        };
        invoke_signed(
            &ix,
            &[
                owner.clone(),
                self.reserve.clone(),
                self.lending_market.clone(),
                self.lending_market_authority.clone(),
                self.liquidity_mint.clone(),
                self.liquidity_supply.clone(),
                self.collateral_mint.clone(),
                idle.clone(),
                self.collateral_account.clone(),
                self.token_program.clone(),
                self.instructions_sysvar.clone(),
                self.program.clone(),
            ],
            signer_seeds,
        )?;
        Ok(())
    }

    /// Redeems `collateral` for the asset into the vault's idle account.
    pub fn redeem(
        &self,
        owner: &AccountInfo<'info>,
        idle: &AccountInfo<'info>,
        collateral: u64,
        signer_seeds: &[&[&[u8]]],
    ) -> Result<()> {
        let mut data = REDEEM_RESERVE_COLLATERAL.to_vec();
        data.extend_from_slice(&collateral.to_le_bytes());
        let ix = Instruction {
            program_id: KAMINO_LEND_PROGRAM_ID,
            accounts: vec![
                AccountMeta::new_readonly(*owner.key, true),
                AccountMeta::new_readonly(*self.lending_market.key, false),
                AccountMeta::new(*self.reserve.key, false),
                AccountMeta::new_readonly(*self.lending_market_authority.key, false),
                AccountMeta::new_readonly(*self.liquidity_mint.key, false),
                AccountMeta::new(*self.collateral_mint.key, false),
                AccountMeta::new(*self.liquidity_supply.key, false),
                AccountMeta::new(*self.collateral_account.key, false),
                AccountMeta::new(*idle.key, false),
                AccountMeta::new_readonly(*self.token_program.key, false),
                AccountMeta::new_readonly(*self.token_program.key, false),
                AccountMeta::new_readonly(*self.instructions_sysvar.key, false),
            ],
            data,
        };
        invoke_signed(
            &ix,
            &[
                owner.clone(),
                self.lending_market.clone(),
                self.reserve.clone(),
                self.lending_market_authority.clone(),
                self.liquidity_mint.clone(),
                self.collateral_mint.clone(),
                self.liquidity_supply.clone(),
                self.collateral_account.clone(),
                idle.clone(),
                self.token_program.clone(),
                self.instructions_sysvar.clone(),
                self.program.clone(),
            ],
            signer_seeds,
        )?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn reserve_bytes(available: u64, borrowed: u128, fees: u128, collateral_supply: u64) -> Vec<u8> {
        let mut d = vec![0u8; 8624];
        d[..8].copy_from_slice(&RESERVE_DISCRIMINATOR);
        d[LAST_UPDATE_SLOT..LAST_UPDATE_SLOT + 8].copy_from_slice(&7u64.to_le_bytes());
        d[TOTAL_AVAILABLE..TOTAL_AVAILABLE + 8].copy_from_slice(&available.to_le_bytes());
        d[BORROWED_SF..BORROWED_SF + 16].copy_from_slice(&(borrowed << 60).to_le_bytes());
        d[PROTOCOL_FEES_SF..PROTOCOL_FEES_SF + 16].copy_from_slice(&(fees << 60).to_le_bytes());
        d[COLLATERAL_SUPPLY..COLLATERAL_SUPPLY + 8].copy_from_slice(&collateral_supply.to_le_bytes());
        d
    }

    #[test]
    fn values_collateral_like_kamino() {
        // 5.93M available, 64.3M lent, 0.1M fees, 57.68M collateral: about 1.2177 USDC per collateral token
        let d = reserve_bytes(5_932_418_865_652, 64_404_170_396_649, 100_000_000_000, 57_679_620_740_348);
        let r = ReserveView::parse(&d).unwrap();
        assert_eq!(r.last_update_slot, 7);
        assert_eq!(r.total_liquidity, 5_932_418_865_652 + 64_404_170_396_649 - 100_000_000_000);
        let v = r.collateral_to_liquidity(1_000_000).unwrap();
        assert!((1_217_000..1_218_500).contains(&v), "{v}");
        // Redeeming the ceiling always covers what was asked
        for want in [1u64, 999, 1_000_000, 123_456_789] {
            let c = r.liquidity_to_collateral_ceil(want).unwrap();
            assert!(r.collateral_to_liquidity(c).unwrap() >= want);
        }
    }

    #[test]
    fn rejects_other_accounts() {
        let mut d = reserve_bytes(1, 0, 0, 1);
        d[0] ^= 1;
        assert!(ReserveView::parse(&d).is_err());
        assert!(ReserveView::parse(&d[..100]).is_err());
    }

    #[test]
    fn fees_above_liquidity_are_rejected() {
        let d = reserve_bytes(1, 0, 5, 1);
        assert!(ReserveView::parse(&d).is_err());
    }
}
