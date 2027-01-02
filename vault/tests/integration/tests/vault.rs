//! The vault's flows end to end in LiteSVM: deposits and withdrawals, roles, the timelock, the post-quantum gate and
//! an adapter strategy. Run `anchor build` first.

use anchor_lang::prelude::Pubkey;
use hermes_vault::constants::*;
use hermes_vault::error::VaultError;
use hermes_vault::state::Change;
use solana_keypair::Keypair;
use solana_signer::Signer;
use vault_tests::*;

#[test]
fn only_the_upgrade_authority_creates_a_vault() {
    let mut env = Env::bare();
    let stranger = Keypair::new();
    env.svm.airdrop(&stranger.pubkey(), 10_000_000_000).unwrap();
    let ix = env.initialize_ix(&stranger.pubkey(), 1_000 * USDC, DAY);
    assert_vault_error(&env.send(&[ix], &stranger, &[]), VaultError::NotUpgradeAuthority);

    // A timelock under a day is refused
    let payer = env.payer.insecure_clone();
    let ix = env.initialize_ix(&payer.pubkey(), 1_000 * USDC, DAY - 1);
    assert_vault_error(&env.send(&[ix], &payer, &[]), VaultError::TimelockOutOfRange);

    let ix = env.initialize_ix(&payer.pubkey(), 1_000 * USDC, DAY);
    env.send(&[ix], &payer, &[]).unwrap();
    let v = env.vault_state();
    assert_eq!(v.admin, env.admin.pubkey());
    assert_eq!(v.allocator, env.allocator.pubkey());
    assert_eq!(v.guardian, env.guardian.pubkey());
    assert_eq!(v.virtual_offset, USDC);
    assert_eq!(v.pq_sequence, 0);
}

#[test]
fn deposit_and_withdraw_from_idle() {
    let mut env = Env::new();
    let alice = env.user(1_000 * USDC);
    env.deposit(&alice, 1_000 * USDC).unwrap();
    assert_eq!(env.balance(&alice.share_account), 1_000 * USDC);
    assert_eq!(env.balance(&env.idle.clone()), 1_000 * USDC);
    assert_eq!(env.vault_state().idle_assets, 1_000 * USDC);

    // Half out, then the rest
    env.withdraw(&alice, 500 * USDC, None).unwrap();
    assert_eq!(env.balance(&alice.asset_account), 500 * USDC);
    env.withdraw(&alice, 500 * USDC, None).unwrap();
    assert_eq!(env.balance(&alice.asset_account), 1_000 * USDC);
    assert_eq!(env.share_supply(), 0);
    assert_eq!(env.vault_state().idle_assets, 0);

    // Slippage limits hold
    env.deposit(&alice, 100 * USDC).unwrap();
    let ix = env.withdraw_ix(&alice, 100 * USDC, 100 * USDC + 1, None);
    assert_vault_error(&env.send(&[ix], &alice.key.insecure_clone(), &[]), VaultError::SlippageAssets);
    let ix = env.deposit_ix(&alice, 10 * USDC, 10 * USDC + 1);
    assert_vault_error(&env.send(&[ix], &alice.key.insecure_clone(), &[]), VaultError::SlippageShares);
}

#[test]
fn a_donation_does_not_move_the_share_price() {
    let mut env = Env::new();
    let alice = env.user(USDC);
    let bob = env.user(1_000 * USDC);
    env.deposit(&alice, 1).unwrap();
    // Someone sends tokens straight to the idle account: the vault doesn't count them
    let idle = env.idle;
    env.set_balance(&idle, 1 + 500 * USDC);
    env.deposit(&bob, 1_000 * USDC).unwrap();
    assert_eq!(env.balance(&bob.share_account), 1_000 * USDC);
    env.withdraw(&bob, 1_000 * USDC, None).unwrap();
    assert_eq!(env.balance(&bob.asset_account), 1_000 * USDC);
}

#[test]
fn the_cap_and_the_pause_stop_deposits_never_withdrawals() {
    let mut env = Env::new();
    let alice = env.user(2_000_000 * USDC);
    assert_vault_error(&env.deposit(&alice, 1_000_001 * USDC), VaultError::DepositCapExceeded);
    env.deposit(&alice, 1_000 * USDC).unwrap();

    let guardian = env.guardian.insecure_clone();
    let admin = env.admin.insecure_clone();
    env.set_paused(&guardian, true).unwrap();
    assert_vault_error(&env.deposit(&alice, USDC), VaultError::DepositsPaused);
    env.withdraw(&alice, 100 * USDC, None).unwrap();
    // Only the admin resumes
    assert_vault_error(&env.set_paused(&guardian, false), VaultError::NotAdmin);
    env.set_paused(&admin, false).unwrap();
    env.deposit(&alice, USDC).unwrap();

    // The cap comes down at once; raising it waits out the timelock, even for the admin
    assert_vault_error(&env.lower_deposit_cap(&guardian, 2_000_000 * USDC), VaultError::CapNotLowered);
    assert_vault_error(&env.lower_deposit_cap(&admin, 2_000_000 * USDC), VaultError::CapNotLowered);
    env.lower_deposit_cap(&guardian, 901 * USDC).unwrap();
    assert_vault_error(&env.deposit(&alice, 2 * USDC), VaultError::DepositCapExceeded);
    assert_vault_error(&env.propose(Change::RaiseDepositCap { cap: 900 * USDC }), VaultError::InvalidChange);
    env.propose(Change::RaiseDepositCap { cap: 2_000_000 * USDC }).unwrap();
    env.advance(DAY);
    env.execute(&admin).unwrap();
    env.deposit(&alice, 2 * USDC).unwrap();

    let stranger = env.user(0);
    assert_vault_error(&env.set_paused(&stranger.key.insecure_clone(), true), VaultError::NotAdminOrGuardian);
}

#[test]
fn proposals_need_the_post_quantum_signature_and_the_timelock() {
    let mut env = Env::new();
    let admin = env.admin.insecure_clone();
    let new_allocator = Pubkey::new_unique();
    let change = Change::Allocator { key: new_allocator };

    // A signature from another seed fails
    let sequence = env.vault_state().pq_sequence;
    let action = anchor_lang::prelude::borsh::to_vec(&change).unwrap();
    let (salt, next, bad) = hermes_vault::pq::signer::sign_action(&[7u8; 32], &env.vault, sequence, &action, PQ_MAX_COST);
    let ix = env.propose_ix_with(&admin.pubkey(), change, salt, next, bad);
    assert_vault_error(&env.send(&[ix], &admin, &[]), VaultError::PqSignatureInvalid);

    // A good signature over a different change fails
    let (salt, next, sig) = hermes_vault::pq::signer::sign_action(
        &env.pq_seed,
        &env.vault,
        sequence,
        &anchor_lang::prelude::borsh::to_vec(&Change::Guardian { key: new_allocator }).unwrap(),
        PQ_MAX_COST,
    );
    let ix = env.propose_ix_with(&admin.pubkey(), change, salt, next, sig.clone());
    assert_vault_error(&env.send(&[ix], &admin, &[]), VaultError::PqSignatureInvalid);

    // The allocator or the guardian can't propose, even with the signature
    let allocator = env.allocator.insecure_clone();
    let ix = env.propose_ix(&allocator.pubkey(), change);
    assert_vault_error(&env.send(&[ix], &allocator, &[]), VaultError::NotAdmin);

    let result = env.propose(change).unwrap();
    println!("propose_change with a Winternitz signature: {} compute units", result.compute_units_consumed);
    assert!(result.compute_units_consumed < 400_000);
    let v = env.vault_state();
    assert_eq!(v.pq_sequence, 1);
    assert_eq!(v.pq_key, hermes_vault::pq::signer::public_key(&env.pq_seed, &env.vault, 1));

    // One change at a time
    assert_vault_error(&env.propose(Change::Timelock { seconds: 2 * DAY }), VaultError::ChangePending);

    assert_vault_error(&env.execute(&admin), VaultError::TimelockNotPassed);
    env.advance(DAY - 10);
    assert_vault_error(&env.execute(&admin), VaultError::TimelockNotPassed);
    env.advance(10);
    env.execute(&admin).unwrap();
    assert_eq!(env.vault_state().allocator, new_allocator);
    assert_vault_error(&env.execute(&admin), VaultError::NoPendingChange);
}

#[test]
fn the_guardian_cancels_and_old_signatures_never_replay() {
    let mut env = Env::new();
    let admin = env.admin.insecure_clone();
    let guardian = env.guardian.insecure_clone();
    let change = Change::Timelock { seconds: 2 * DAY };
    let ix = env.propose_ix(&admin.pubkey(), change);
    env.send(std::slice::from_ref(&ix), &admin, &[]).unwrap();
    env.cancel(&guardian).unwrap();
    env.advance(DAY);
    assert_vault_error(&env.execute(&admin), VaultError::NoPendingChange);

    // The same signed proposal again: it names the key now in force as its next one
    assert_vault_error(&env.send(std::slice::from_ref(&ix), &admin, &[]), VaultError::PqKeyInvalid);

    // Rotating the key without a change also rolls it, and the old signature no longer checks out
    env.rotate_pq_key().unwrap();
    assert_eq!(env.vault_state().pq_sequence, 2);
    assert_vault_error(&env.send(&[ix], &admin, &[]), VaultError::PqSignatureInvalid);
    env.propose(change).unwrap();
    env.advance(DAY);
    env.execute(&admin).unwrap();
    assert_eq!(env.vault_state().timelock_seconds, 2 * DAY);

    // Timelocks outside a day to 30 days are refused at proposal
    assert_vault_error(&env.propose(Change::Timelock { seconds: 31 * DAY }), VaultError::TimelockOutOfRange);
}

#[test]
fn a_new_admin_must_accept() {
    let mut env = Env::new();
    let admin = env.admin.insecure_clone();
    let next = Keypair::new();
    env.svm.airdrop(&next.pubkey(), 1_000_000_000).unwrap();
    env.propose(Change::Admin { key: next.pubkey() }).unwrap();
    env.advance(DAY);
    env.execute(&admin).unwrap();
    assert_eq!(env.vault_state().admin, admin.pubkey());
    let ix = anchor_lang::solana_program::instruction::Instruction {
        program_id: VAULT_PROGRAM,
        accounts: anchor_lang::ToAccountMetas::to_account_metas(
            &hermes_vault::accounts::AcceptAdmin { pending_admin: next.pubkey(), vault: env.vault },
            None,
        ),
        data: anchor_lang::InstructionData::data(&hermes_vault::instruction::AcceptAdmin {}),
    };
    env.send(&[ix], &next, &[]).unwrap();
    let v = env.vault_state();
    assert_eq!(v.admin, next.pubkey());
    assert_eq!(v.pending_admin, Pubkey::default());
}

#[test]
fn an_adapter_strategy_end_to_end() {
    let mut env = Env::new();
    let alice = env.user(1_000 * USDC);
    let bob = env.user(1_000 * USDC);
    env.deposit(&alice, 1_000 * USDC).unwrap();
    let (_position, inbox) = env.add_adapter_strategy(0, 700 * USDC);
    let allocator = env.allocator.insecure_clone();
    let guardian = env.guardian.insecure_clone();

    // Within the cap only
    assert_vault_error(&env.allocate(&allocator, 0, 701 * USDC), VaultError::StrategyCapExceeded);
    let result = env.allocate(&allocator, 0, 600 * USDC).unwrap();
    println!("allocate into an adapter: {} compute units", result.compute_units_consumed);
    assert_eq!(env.balance(&inbox), 600 * USDC);
    assert_eq!(env.vault_state().idle_assets, 400 * USDC);
    assert_eq!(env.vault_state().strategies[0].receipt_amount, 600 * USDC);

    // The guardian can't allocate; a stranger can't deallocate
    assert_vault_error(&env.allocate(&guardian, 0, USDC), VaultError::NotAllocator);
    let stranger = env.user(0);
    assert_vault_error(&env.deallocate(&stranger.key.insecure_clone(), 0, USDC), VaultError::NotAllocatorOrGuardian);

    // The position earns 1 USDC in a day: Bob's deposit is priced at 1,001
    env.advance(DAY);
    env.set_balance(&inbox, 601 * USDC);
    env.deposit(&bob, 1_001 * USDC / 100).unwrap();
    let bob_shares = env.balance(&bob.share_account);
    assert!(bob_shares.abs_diff(10 * USDC) <= 100, "{bob_shares}");

    // Alice takes everything out: idle covers 410.01, the rest comes from the adapter
    let result = env.withdraw(&alice, 1_000 * USDC, Some(0)).unwrap();
    println!("withdraw pulling from an adapter: {} compute units", result.compute_units_consumed);
    let got = env.balance(&alice.asset_account);
    assert!(got > 1_000 * USDC + 900_000 && got <= 1_001 * USDC, "{got}");
    assert_eq!(env.vault_state().idle_assets, 0);

    // Without pull_from a withdrawal larger than idle fails
    assert_vault_error(&env.withdraw(&bob, bob_shares, None), VaultError::InsufficientIdle);

    // The guardian disables the strategy: no new allocations, but funds still come back
    env.set_strategy_enabled(&guardian, 0, false).unwrap();
    env.deposit(&bob, USDC).unwrap();
    assert_vault_error(&env.allocate(&allocator, 0, USDC / 2), VaultError::StrategyDisabled);
    let left = env.balance(&inbox);
    env.deallocate(&guardian, 0, left).unwrap();
    assert_eq!(env.balance(&inbox), 0);
    let bob_shares = env.balance(&bob.share_account);
    env.withdraw(&bob, bob_shares, None).unwrap();
    assert!(env.balance(&bob.asset_account) >= 1_000 * USDC - 20);
}

#[test]
fn only_an_executed_proposal_adds_a_strategy() {
    let mut env = Env::new();
    let (position, inbox) = env.init_adapter_position(0);
    // Nothing proposed
    assert_vault_error(&env.execute_add_adapter(position, inbox), VaultError::NoPendingChange);
    let change = Change::AddStrategy {
        index: 0,
        kind: STRATEGY_ADAPTER,
        program: ADAPTER_PROGRAM,
        market: Pubkey::default(),
        reserve: position,
        receipt_mint: Pubkey::default(),
        position: inbox,
        cap: 100 * USDC,
    };
    env.propose(change).unwrap();
    assert_vault_error(&env.execute_add_adapter(position, inbox), VaultError::TimelockNotPassed);
    env.advance(DAY);
    // Other accounts than proposed are refused
    let other_inbox = Pubkey::new_unique();
    let mint = env.mint;
    env.set_account(other_inbox, TOKEN_PROGRAM, token_account_data(&mint, &Pubkey::new_unique(), 0));
    assert_vault_error(&env.execute_add_adapter(position, other_inbox), VaultError::AdapterAccountMismatch);
    // The generic execute refuses a new strategy
    let admin = env.admin.insecure_clone();
    assert_vault_error(&env.execute(&admin), VaultError::WrongExecuteInstruction);
    env.execute_add_adapter(position, inbox).unwrap();
    let s = env.vault_state().strategies[0];
    assert_eq!(s.kind, STRATEGY_ADAPTER);
    assert!(s.enabled);
    assert_eq!(s.cap, 100 * USDC);

    // The same position can't be added twice
    let add = |program: Pubkey, reserve: Pubkey| Change::AddStrategy {
        index: 1,
        kind: STRATEGY_ADAPTER,
        program,
        market: Pubkey::default(),
        reserve,
        receipt_mint: Pubkey::default(),
        position: inbox,
        cap: 100 * USDC,
    };
    assert_vault_error(&env.propose(add(ADAPTER_PROGRAM, position)), VaultError::StrategyDuplicate);
    // Nor can the vault program itself be an adapter
    assert_vault_error(&env.propose(add(VAULT_PROGRAM, Pubkey::new_unique())), VaultError::InvalidChange);

    // Raising a cap waits out the timelock; lowering it doesn't
    env.propose(Change::RaiseStrategyCap { index: 0, cap: 200 * USDC }).unwrap();
    env.advance(DAY);
    env.execute(&admin).unwrap();
    assert_eq!(env.vault_state().strategies[0].cap, 200 * USDC);
    let guardian = env.guardian.insecure_clone();
    assert_vault_error(&env.lower_strategy_cap(&guardian, 0, 300 * USDC), VaultError::CapNotLowered);
    env.lower_strategy_cap(&guardian, 0, 50 * USDC).unwrap();
    assert_eq!(env.vault_state().strategies[0].cap, 50 * USDC);
}

#[test]
fn a_stale_or_wrong_value_account_is_refused() {
    let mut env = Env::new();
    let alice = env.user(1_000 * USDC);
    env.deposit(&alice, 1_000 * USDC).unwrap();
    env.add_adapter_strategy(0, 1_000 * USDC);
    let allocator = env.allocator.insecure_clone();
    env.allocate(&allocator, 0, 500 * USDC).unwrap();

    // A later slot without a refresh
    env.advance(60);
    let alice2 = env.user(10 * USDC);
    let ix = env.deposit_ix(&alice2, 10 * USDC, 0);
    assert_vault_error(&env.send(&[ix], &alice2.key.insecure_clone(), &[]), VaultError::AdapterPositionNotFresh);

    // Leaving the value account out
    let mut ix = env.deposit_ix(&alice2, 10 * USDC, 0);
    ix.accounts.pop();
    let mut ixs = env.refresh_ixs();
    ixs.push(ix);
    assert!(env.send(&ixs, &alice2.key.insecure_clone(), &[]).is_err());

    // Passing another account in its place
    let mut ix = env.deposit_ix(&alice2, 10 * USDC, 0);
    let last = ix.accounts.len() - 1;
    ix.accounts[last].pubkey = env.idle;
    let mut ixs = env.refresh_ixs();
    ixs.push(ix);
    assert_vault_error(&env.send(&ixs, &alice2.key.insecure_clone(), &[]), VaultError::AdapterAccountMismatch);

    // With the refresh it goes through
    env.deposit(&alice2, 10 * USDC).unwrap();
}

#[test]
fn a_jump_in_value_only_costs_the_depositor() {
    let mut env = Env::new();
    let alice = env.user(1_000 * USDC);
    env.deposit(&alice, 1_000 * USDC).unwrap();
    let (_, inbox) = env.add_adapter_strategy(0, 1_000 * USDC);
    let allocator = env.allocator.insecure_clone();
    env.allocate(&allocator, 0, 1_000 * USDC).unwrap();

    // A compromised adapter doubles its reported value within a day
    env.advance(DAY);
    env.set_balance(&inbox, 2_000 * USDC);
    // Withdrawals are priced at most at what 100% a year could have earned since the last deposit, two days ago
    // (the timelock, then this day): about 1,005.5
    env.withdraw(&alice, 100 * USDC, Some(0)).unwrap();
    let paid = env.balance(&alice.asset_account);
    assert!(paid <= 100 * USDC * 10_056 / 10_000, "paid {paid}");
    assert!(paid > 100 * USDC, "paid {paid}");

    // A deposit is priced at the full reported value, so the depositor gets fewer shares, never more
    let bob = env.user(100 * USDC);
    env.deposit(&bob, 100 * USDC).unwrap();
    let bob_shares = env.balance(&bob.share_account);
    assert!(bob_shares < 50 * USDC, "{bob_shares}");
}

#[test]
fn a_loss_stops_deposits_until_the_admin_accepts_it() {
    let mut env = Env::new();
    let alice = env.user(1_000 * USDC);
    env.deposit(&alice, 1_000 * USDC).unwrap();
    let (_, inbox) = env.add_adapter_strategy(0, 1_000 * USDC);
    let allocator = env.allocator.insecure_clone();
    env.allocate(&allocator, 0, 800 * USDC).unwrap();

    // The protocol loses a quarter of what the vault lent
    env.advance(60);
    env.set_balance(&inbox, 600 * USDC);
    let bob = env.user(100 * USDC);
    assert_vault_error(&env.deposit(&bob, 100 * USDC), VaultError::NavDropped);

    // Withdrawals still work, at the lower value: 800 of 1,000 left, so 100 shares pay about 80
    env.withdraw(&alice, 100 * USDC, None).unwrap();
    let got = env.balance(&alice.asset_account);
    assert!(got.abs_diff(80 * USDC) < 100_000, "{got}");

    // The admin accepts the loss: deposits start again at the lower price, about 1.25 shares per USDC
    env.acknowledge_nav().unwrap();
    env.deposit(&bob, 100 * USDC).unwrap();
    let bob_shares = env.balance(&bob.share_account);
    assert!(bob_shares.abs_diff(125 * USDC) < 500_000, "{bob_shares}");
}

#[test]
fn removing_a_strategy_needs_it_empty() {
    let mut env = Env::new();
    let alice = env.user(1_000 * USDC);
    env.deposit(&alice, 1_000 * USDC).unwrap();
    let (_, inbox) = env.add_adapter_strategy(0, 1_000 * USDC);
    let allocator = env.allocator.insecure_clone();
    let admin = env.admin.insecure_clone();
    env.allocate(&allocator, 0, 100 * USDC).unwrap();
    let remove = anchor_lang::InstructionData::data(&hermes_vault::instruction::RemoveStrategy { index: 0 });
    let ix = anchor_lang::solana_program::instruction::Instruction {
        program_id: VAULT_PROGRAM,
        accounts: anchor_lang::ToAccountMetas::to_account_metas(
            &hermes_vault::accounts::AdminOnly { admin: admin.pubkey(), vault: env.vault },
            None,
        ),
        data: remove,
    };
    assert_vault_error(&env.send(std::slice::from_ref(&ix), &admin, &[]), VaultError::StrategyNotEmpty);
    let left = env.balance(&inbox);
    env.deallocate(&allocator, 0, left).unwrap();
    env.send(&[ix], &admin, &[]).unwrap();
    assert!(!env.vault_state().strategies[0].is_active());
    assert_eq!(env.vault_state().idle_assets, 1_000 * USDC);
}

#[test]
fn a_strategy_that_breaks_is_written_off_and_withdrawals_go_on() {
    let mut env = Env::new();
    let alice = env.user(1_000 * USDC);
    let bob = env.user(1_000 * USDC);
    env.deposit(&alice, 1_000 * USDC).unwrap();
    let (_position, inbox) = env.add_adapter_strategy(0, 700 * USDC);
    let allocator = env.allocator.insecure_clone();
    let guardian = env.guardian.insecure_clone();
    let admin = env.admin.insecure_clone();
    env.allocate(&allocator, 0, 600 * USDC).unwrap();

    // The adapter stops answering: without a fresh value from it, nobody can withdraw, even from idle
    env.advance(60);
    let ix = env.withdraw_ix(&alice, 100 * USDC, 0, None);
    assert_vault_error(&env.send(&[ix], &alice.key.insecure_clone(), &[]), VaultError::AdapterPositionNotFresh);

    // Only the admin writes a strategy off, through a proposal and the timelock
    assert_vault_error(&env.propose(Change::WriteOff { index: 1 }), VaultError::StrategyNotFound);
    env.propose(Change::WriteOff { index: 0 }).unwrap();
    assert_vault_error(&env.execute(&admin), VaultError::TimelockNotPassed);
    env.advance(DAY);
    env.execute(&admin).unwrap();
    let s = env.vault_state().strategies[0];
    assert!(s.written_off && !s.enabled && s.receipt_amount == 600 * USDC);

    // Withdrawals go on at the value left: 400 idle for 1,000 shares, with the virtual unit on both sides
    env.withdraw(&alice, 500 * USDC, None).unwrap();
    let got = env.balance(&alice.asset_account);
    assert_eq!(got as u128, 500 * USDC as u128 * 401 / 1_001);

    // Deposits wait until the admin accepts the lower value, then price at it
    assert_vault_error(&env.deposit(&bob, 100 * USDC), VaultError::NavDropped);
    env.acknowledge_nav().unwrap();
    let idle = env.vault_state().idle_assets;
    env.deposit(&bob, 100 * USDC).unwrap();
    let bob_shares = env.balance(&bob.share_account);
    assert_eq!(bob_shares as u128, 100 * USDC as u128 * 501 * USDC as u128 / (idle + USDC) as u128);

    // It can't take funds again, and can't be removed while it holds any
    assert_vault_error(&env.set_strategy_enabled(&admin, 0, true), VaultError::StrategyWrittenOff);
    assert_vault_error(&env.remove_strategy(&admin, 0), VaultError::StrategyNotEmpty);

    // The protocol comes back: what it returns goes to every holder, and then the slot can be freed
    let left = env.balance(&inbox);
    let idle = env.vault_state().idle_assets;
    env.deallocate(&guardian, 0, left).unwrap();
    assert_eq!(env.vault_state().strategies[0].receipt_amount, 0);
    assert_eq!(env.vault_state().idle_assets, idle + 600 * USDC);
    env.remove_strategy(&admin, 0).unwrap();
    assert_eq!(env.vault_state().strategies[0].kind, STRATEGY_NONE);
}

#[test]
fn a_withdrawal_fee_is_capped_announced_and_collected() {
    let mut env = Env::new();
    let admin = env.admin.insecure_clone();
    let hermes = Keypair::new();
    let fee_account = env.asset_account(&hermes.pubkey());
    let idle = env.idle;
    let alice = env.user(1_000 * USDC);
    let bob = env.user(1_000 * USDC);
    let carol = env.user(100 * USDC);
    env.deposit(&alice, 1_000 * USDC).unwrap();
    env.deposit(&bob, 1_000 * USDC).unwrap();

    // Over 0.5%, or with no wallet, is refused
    let too_high = Change::WithdrawalFee { bps: MAX_WITHDRAWAL_FEE_BPS + 1, wallet: hermes.pubkey() };
    assert_vault_error(&env.propose(too_high), VaultError::FeeTooHigh);
    let no_wallet = Change::WithdrawalFee { bps: 10, wallet: Pubkey::default() };
    assert_vault_error(&env.propose(no_wallet), VaultError::InvalidChange);

    // 0.1%, waiting out the timelock: a withdrawal before then pays nothing
    env.propose(Change::WithdrawalFee { bps: 10, wallet: hermes.pubkey() }).unwrap();
    env.withdraw(&alice, 100 * USDC, None).unwrap();
    assert_eq!(env.balance(&alice.asset_account), 100 * USDC);
    assert_eq!(env.vault_state().fees_owed, 0);
    env.advance(DAY);
    env.execute(&admin).unwrap();
    let v = env.vault_state();
    assert_eq!((v.withdrawal_fee_bps, v.fee_wallet), (10, hermes.pubkey()));

    // The minimum counts what the user receives: 900 USDC less 0.9
    let ix = env.withdraw_ix(&alice, 900 * USDC, 900 * USDC, None);
    assert_vault_error(&env.send(&[ix], &alice.key.insecure_clone(), &[]), VaultError::SlippageAssets);
    let ix = env.withdraw_ix(&alice, 900 * USDC, 899_100_000, None);
    env.send(&[ix], &alice.key.insecure_clone(), &[]).unwrap();
    assert_eq!(env.balance(&alice.asset_account), 999_100_000);
    let v = env.vault_state();
    assert_eq!(v.fees_owed, 900_000);
    assert_eq!(v.idle_assets, 1_000 * USDC);
    assert_eq!(env.balance(&idle), 1_000 * USDC + 900_000);

    // Fees owed belong to no share: the next depositor and the holders who stay get the same price as before
    env.deposit(&carol, 100 * USDC).unwrap();
    assert_eq!(env.balance(&carol.share_account), 100 * USDC);
    env.withdraw(&bob, 1_000 * USDC, None).unwrap();
    assert_eq!(env.balance(&bob.asset_account), 999 * USDC);
    assert_eq!(env.vault_state().fees_owed, 1_900_000);

    // Only the fee wallet's account can receive them, and anyone can send them there
    assert_vault_error(&env.collect_fees(alice.asset_account, &carol.key.insecure_clone()), VaultError::TokenAccountMismatch);
    // Anchor refuses the idle account passed twice (2040, a duplicate mutable account)
    assert_eq!(error_code(&env.collect_fees(idle, &carol.key.insecure_clone())), Some(2040));
    env.collect_fees(fee_account, &carol.key.insecure_clone()).unwrap();
    assert_eq!(env.balance(&fee_account), 1_900_000);
    assert_eq!(env.vault_state().fees_owed, 0);
    assert_eq!(env.balance(&idle), 100 * USDC);
    assert_vault_error(&env.collect_fees(fee_account, &carol.key.insecure_clone()), VaultError::NoFeesOwed);

    // A frozen fee account (USDC's issuer can freeze any account) stops collecting, never a withdrawal
    let mut frozen = env.svm.get_account(&fee_account).unwrap();
    frozen.data[108] = 2;
    env.svm.set_account(fee_account, frozen).unwrap();
    env.withdraw(&carol, 100 * USDC, None).unwrap();
    assert_eq!(env.balance(&carol.asset_account), 99_900_000);
    assert!(env.collect_fees(fee_account, &carol.key.insecure_clone()).is_err());
    assert_eq!(env.vault_state().fees_owed, 100_000);
}
