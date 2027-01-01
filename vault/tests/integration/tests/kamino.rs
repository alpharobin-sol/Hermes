//! The vault lending through Kamino Lend's main-market USDC reserve, run against a copy of mainnet state. Fetch it
//! first with `scripts/fixtures.sh`; without it these tests say so and pass.

use std::path::PathBuf;

use anchor_lang::prelude::Pubkey;
use anchor_lang::solana_program::instruction::{AccountMeta, Instruction};
use anchor_lang::{InstructionData, ToAccountMetas};
use base64::Engine;
use hermes_vault::constants::*;
use hermes_vault::error::VaultError;
use hermes_vault::state::Change;
use litesvm::LiteSVM;
use solana_signer::Signer;
use vault_tests::*;

const RESERVE: Pubkey = anchor_lang::prelude::pubkey!("D6q6wuQSrifJKZYpR1M8R4YawnLDtDsMmWM1NbBmgJ59");
const MARKET: Pubkey = anchor_lang::prelude::pubkey!("7u3HeHxYDLhnCoErrtycNokbQYbWGzLs6JSDqGAv5PfF");
const USDC_MINT: Pubkey = anchor_lang::prelude::pubkey!("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");

fn fixtures() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../fixtures")
}

fn load_account(svm: &mut LiteSVM, key: &str) {
    let text = std::fs::read_to_string(fixtures().join(format!("{key}.json"))).unwrap();
    let json: serde_json::Value = serde_json::from_str(&text).unwrap();
    let account = &json["account"];
    let data = base64::engine::general_purpose::STANDARD.decode(account["data"][0].as_str().unwrap()).unwrap();
    let owner: Pubkey = account["owner"].as_str().unwrap().parse().unwrap();
    svm.set_account(
        key.parse().unwrap(),
        solana_account::Account {
            lamports: account["lamports"].as_u64().unwrap(),
            data,
            owner,
            executable: false,
            rent_epoch: 0,
        },
    )
    .unwrap();
}

/// A vault on mainnet USDC with Kamino Lend and the main market's USDC reserve loaded, the clock at the reserve's
/// last update. None when the fixtures haven't been fetched.
fn env() -> Option<Env> {
    if !fixtures().join("klend.so").exists() {
        eprintln!("Kamino fixtures missing: run vault/scripts/fixtures.sh to run these tests");
        return None;
    }
    let env = Env::bare_with(|svm| {
        svm.add_program_from_file(KAMINO_LEND_PROGRAM_ID, fixtures().join("klend.so")).unwrap();
        let extra = std::fs::read_to_string(fixtures().join("reserve-accounts.txt")).unwrap();
        for key in [RESERVE.to_string(), MARKET.to_string(), USDC_MINT.to_string()]
            .into_iter()
            .chain(extra.lines().map(str::to_string))
        {
            load_account(svm, &key);
        }
        let reserve = svm.get_account(&RESERVE).unwrap();
        let slot = u64::from_le_bytes(reserve.data[16..24].try_into().unwrap());
        svm.warp_to_slot(slot);
        Some(USDC_MINT)
    });
    Some(env.initialized())
}

fn collateral_mint(env: &Env) -> Pubkey {
    let reserve = env.svm.get_account(&RESERVE).unwrap();
    Pubkey::new_from_array(reserve.data[2560..2592].try_into().unwrap())
}

fn position(env: &Env) -> Pubkey {
    Pubkey::find_program_address(&[POSITION_SEED, env.vault.as_ref(), RESERVE.as_ref()], &VAULT_PROGRAM).0
}

fn add_kamino(env: &mut Env, cap: u64) {
    let receipt_mint = collateral_mint(env);
    let position = position(env);
    env.propose(Change::AddStrategy {
        index: 0,
        kind: STRATEGY_KAMINO_LEND,
        program: KAMINO_LEND_PROGRAM_ID,
        market: MARKET,
        reserve: RESERVE,
        receipt_mint,
        position,
        cap,
    })
    .unwrap();
    env.advance(DAY);
    let admin = env.admin.insecure_clone();
    let ix = Instruction {
        program_id: VAULT_PROGRAM,
        accounts: hermes_vault::accounts::ExecuteAddKaminoStrategy {
            admin: admin.pubkey(),
            vault: env.vault,
            reserve: RESERVE,
            collateral_mint: receipt_mint,
            position,
            token_program: TOKEN_PROGRAM,
            system_program: anchor_lang::system_program::ID,
        }
        .to_account_metas(None),
        data: hermes_vault::instruction::ExecuteAddKaminoStrategy {}.data(),
    };
    env.send(&[ix], &admin, &[]).unwrap();
}

/// Someone else deposits 1 USDC straight into the reserve, which brings it up to date in this slot the way
/// `refresh_reserve` would, interest included.
fn poke(env: &mut Env) {
    let user = env.user(USDC);
    let collateral = Pubkey::new_unique();
    let mint = collateral_mint(env);
    env.set_account(collateral, TOKEN_PROGRAM, token_account_data(&mint, &user.key.pubkey(), 0));
    let mut accounts = env.strategy_accounts(0);
    // Kamino's own deposit: owner, reserve, market, authority, liquidity mint, supply, collateral mint, source,
    // destination, collateral token program, liquidity token program, instructions sysvar
    let owner = AccountMeta::new_readonly(user.key.pubkey(), true);
    accounts.truncate(6);
    let mut metas = vec![owner, accounts[0].clone(), accounts[1].clone(), accounts[2].clone(), accounts[3].clone()];
    metas.push(accounts[4].clone());
    metas.push(accounts[5].clone());
    metas.push(AccountMeta::new(user.asset_account, false));
    metas.push(AccountMeta::new(collateral, false));
    metas.push(AccountMeta::new_readonly(TOKEN_PROGRAM, false));
    metas.push(AccountMeta::new_readonly(TOKEN_PROGRAM, false));
    metas.push(AccountMeta::new_readonly(INSTRUCTIONS_SYSVAR_ID, false));
    let mut data = vec![169, 201, 30, 126, 6, 205, 102, 68];
    data.extend_from_slice(&USDC.to_le_bytes());
    let ix = Instruction { program_id: KAMINO_LEND_PROGRAM_ID, accounts: metas, data };
    env.send(&[ix], &user.key.insecure_clone(), &[]).expect("poke the reserve");
}

fn reserve_value(env: &Env, collateral: u64) -> u64 {
    let account = env.svm.get_account(&RESERVE).unwrap();
    hermes_vault::kamino::ReserveView::parse(&account.data).unwrap().collateral_to_liquidity(collateral).unwrap()
}

#[test]
fn lends_to_kamino_and_withdraws_through_it() {
    let Some(mut env) = env() else { return };
    let alice = env.user(10_000 * USDC);
    let bob = env.user(1_000 * USDC);
    env.deposit(&alice, 10_000 * USDC).unwrap();
    add_kamino(&mut env, 50_000 * USDC);
    let allocator = env.allocator.insecure_clone();
    let guardian = env.guardian.insecure_clone();

    // Kamino refreshes its own reserve inside the deposit
    let result = env.allocate(&allocator, 0, 6_000 * USDC).unwrap();
    println!("allocate into Kamino Lend: {} compute units", result.compute_units_consumed);
    let s = env.vault_state().strategies[0];
    let position = position(&env);
    assert_eq!(env.balance(&position), s.receipt_amount);
    let value = reserve_value(&env, s.receipt_amount);
    assert!((6_000 * USDC - 2..=6_000 * USDC).contains(&value), "{value}");
    assert_eq!(env.vault_state().idle_assets, 4_000 * USDC);

    // A day later, without a refresh in this slot, the reserve's value can't be read
    env.advance(DAY);
    assert_vault_error(&env.deposit(&bob, 1_000 * USDC), VaultError::ReserveNotFresh);

    // Once refreshed, the day's interest counts: Bob gets fewer shares than USDC
    poke(&mut env);
    let nav = 4_000 * USDC + reserve_value(&env, s.receipt_amount);
    assert!(nav > 10_000 * USDC, "{nav}");
    env.deposit(&bob, 1_000 * USDC).unwrap();
    assert!(env.balance(&bob.share_account) < 1_000 * USDC);

    // Alice takes everything out: 5,000 idle, the rest redeemed from Kamino
    let ix = env.withdraw_ix(&alice, 10_000 * USDC, 10_000 * USDC, Some(0));
    let result = env.send(&[ix], &alice.key.insecure_clone(), &[]).unwrap();
    println!("withdraw redeeming from Kamino Lend: {} compute units", result.compute_units_consumed);
    let got = env.balance(&alice.asset_account);
    assert!(got > 10_000 * USDC, "{got}");
    // Kamino redeems whole collateral units, so a few base units may stay idle
    assert!(env.vault_state().idle_assets <= 2);

    // The guardian pulls the rest back to idle
    let left = env.vault_state().strategies[0].receipt_amount;
    env.deallocate(&guardian, 0, left).unwrap();
    assert_eq!(env.vault_state().strategies[0].receipt_amount, 0);
    assert_eq!(env.balance(&position), 0);
    let bob_shares = env.balance(&bob.share_account);
    env.withdraw(&bob, bob_shares, None).unwrap();
    assert!(env.balance(&bob.asset_account) >= 1_000 * USDC - 2);
}

#[test]
fn kamino_accounts_must_be_the_strategys() {
    let Some(mut env) = env() else { return };
    let alice = env.user(1_000 * USDC);
    env.deposit(&alice, 1_000 * USDC).unwrap();
    add_kamino(&mut env, 500 * USDC);
    let allocator = env.allocator.insecure_clone();
    assert_vault_error(&env.allocate(&allocator, 0, 501 * USDC), VaultError::StrategyCapExceeded);

    // Send the collateral to another account than the vault's position
    let mut accounts = hermes_vault::accounts::Allocate {
        allocator: allocator.pubkey(),
        vault: env.vault,
        idle: env.idle,
        token_program: TOKEN_PROGRAM,
    }
    .to_account_metas(None);
    let mut strategy = env.strategy_accounts(0);
    strategy[6].pubkey = Pubkey::new_unique();
    accounts.extend(strategy);
    let ix = Instruction {
        program_id: VAULT_PROGRAM,
        accounts,
        data: hermes_vault::instruction::Allocate { index: 0, amount: 100 * USDC }.data(),
    };
    assert_vault_error(&env.send(&[ix], &allocator, &[]), VaultError::KaminoAccountMismatch);

}

#[test]
fn a_kamino_strategy_must_match_its_reserve() {
    let Some(mut env) = env() else { return };
    // The proposal names another market than the reserve's: execution reads the reserve and refuses it
    env.propose(Change::AddStrategy {
        index: 0,
        kind: STRATEGY_KAMINO_LEND,
        program: KAMINO_LEND_PROGRAM_ID,
        market: Pubkey::new_unique(),
        reserve: RESERVE,
        receipt_mint: collateral_mint(&env),
        position: position(&env),
        cap: USDC,
    })
    .unwrap();
    env.advance(DAY);
    let admin = env.admin.insecure_clone();
    let ix = Instruction {
        program_id: VAULT_PROGRAM,
        accounts: hermes_vault::accounts::ExecuteAddKaminoStrategy {
            admin: admin.pubkey(),
            vault: env.vault,
            reserve: RESERVE,
            collateral_mint: collateral_mint(&env),
            position: position(&env),
            token_program: TOKEN_PROGRAM,
            system_program: anchor_lang::system_program::ID,
        }
        .to_account_metas(None),
        data: hermes_vault::instruction::ExecuteAddKaminoStrategy {}.data(),
    };
    assert_vault_error(&env.send(&[ix], &admin, &[]), VaultError::ReserveMismatch);
    // A Kamino strategy must name Kamino Lend's program
    env.cancel(&admin).unwrap();
    let change = Change::AddStrategy {
        index: 0,
        kind: STRATEGY_KAMINO_LEND,
        program: Pubkey::new_unique(),
        market: MARKET,
        reserve: RESERVE,
        receipt_mint: collateral_mint(&env),
        position: position(&env),
        cap: USDC,
    };
    assert_vault_error(&env.propose(change), VaultError::InvalidChange);
}
