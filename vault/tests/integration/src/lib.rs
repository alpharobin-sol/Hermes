#![allow(clippy::result_large_err, clippy::new_without_default)]
//! Helpers for the Hermes vault's integration tests: a LiteSVM with the vault and the mock adapter loaded, SPL token
//! accounts written directly, and builders for every instruction.

use anchor_lang::prelude::Pubkey;
use anchor_lang::solana_program::instruction::{AccountMeta, Instruction};
use anchor_lang::{AccountDeserialize, InstructionData, ToAccountMetas};
use hermes_vault::constants::*;
use hermes_vault::pq;
use hermes_vault::state::{Change, Vault};
use litesvm::types::{FailedTransactionMetadata, TransactionMetadata};
use litesvm::LiteSVM;
use solana_compute_budget_interface::ComputeBudgetInstruction;
use solana_keypair::Keypair;
use solana_signer::Signer;
use solana_transaction::Transaction;

pub use hermes_vault::ID as VAULT_PROGRAM;
pub use mock_adapter::ID as ADAPTER_PROGRAM;

pub const DECIMALS: u8 = 6;
pub const USDC: u64 = 1_000_000;
pub const DAY: i64 = 86_400;
/// Signers grind the salt until checking the signature costs at most this many hashes.
pub const PQ_MAX_COST: u32 = 2_000;

pub const TOKEN_PROGRAM: Pubkey = TOKEN_PROGRAM_ID;

pub fn program_path(name: &str) -> String {
    format!("{}/../../target/deploy/{name}.so", env!("CARGO_MANIFEST_DIR"))
}

// SPL token accounts, written byte for byte so the tests need no token client.

pub fn mint_data(decimals: u8, supply: u64, authority: &Pubkey) -> Vec<u8> {
    let mut d = vec![0u8; 82];
    d[0..4].copy_from_slice(&1u32.to_le_bytes());
    d[4..36].copy_from_slice(authority.as_ref());
    d[36..44].copy_from_slice(&supply.to_le_bytes());
    d[44] = decimals;
    d[45] = 1;
    d
}

pub fn token_account_data(mint: &Pubkey, owner: &Pubkey, amount: u64) -> Vec<u8> {
    let mut d = vec![0u8; 165];
    d[0..32].copy_from_slice(mint.as_ref());
    d[32..64].copy_from_slice(owner.as_ref());
    d[64..72].copy_from_slice(&amount.to_le_bytes());
    d[108] = 1;
    d
}

pub struct Env {
    pub svm: LiteSVM,
    pub payer: Keypair,
    pub admin: Keypair,
    pub allocator: Keypair,
    pub guardian: Keypair,
    pub mint: Pubkey,
    pub vault: Pubkey,
    pub share_mint: Pubkey,
    pub idle: Pubkey,
    pub pq_seed: [u8; 32],
    pub now: i64,
}

pub type TxResult = Result<TransactionMetadata, FailedTransactionMetadata>;

impl Env {
    /// A LiteSVM with both programs loaded and the payer as the vault program's upgrade authority. The vault is not
    /// created yet.
    pub fn bare() -> Self {
        Self::bare_with(|_| None)
    }

    /// Like `bare`, with `setup` run first on the LiteSVM. If it returns a mint, the vault is for that mint (one the
    /// setup loaded) instead of a new one.
    pub fn bare_with(setup: impl FnOnce(&mut LiteSVM) -> Option<Pubkey>) -> Self {
        let mut svm = LiteSVM::new();
        let fixture_mint = setup(&mut svm);
        let payer = Keypair::new();
        svm.airdrop(&payer.pubkey(), 100_000_000_000).unwrap();
        svm.add_program_from_file(VAULT_PROGRAM, program_path("hermes_vault")).expect("anchor build first");
        svm.add_program_from_file(ADAPTER_PROGRAM, program_path("mock_adapter")).expect("anchor build first");
        // Make the payer the vault program's upgrade authority: metadata is tag (4), slot (8), option (1), key (32).
        let (program_data, _) = Pubkey::find_program_address(&[VAULT_PROGRAM.as_ref()], &BPF_LOADER_UPGRADEABLE_ID);
        let mut account = svm.get_account(&program_data).unwrap();
        account.data[12] = 1;
        account.data[13..45].copy_from_slice(payer.pubkey().as_ref());
        svm.set_account(program_data, account).unwrap();

        let admin = Keypair::new();
        let allocator = Keypair::new();
        let guardian = Keypair::new();
        for k in [&admin, &allocator, &guardian] {
            svm.airdrop(&k.pubkey(), 10_000_000_000).unwrap();
        }
        let mint = fixture_mint.unwrap_or_else(Pubkey::new_unique);
        let mut env = Env {
            svm,
            payer,
            admin,
            allocator,
            guardian,
            mint,
            vault: Pubkey::default(),
            share_mint: Pubkey::default(),
            idle: Pubkey::default(),
            pq_seed: [42u8; 32],
            now: 1_800_000_000,
        };
        if fixture_mint.is_none() {
            env.set_account(mint, TOKEN_PROGRAM, mint_data(DECIMALS, 0, &Pubkey::new_unique()));
        }
        env.set_time(env.now);
        let (vault, _) = Pubkey::find_program_address(&[VAULT_SEED, mint.as_ref()], &VAULT_PROGRAM);
        env.vault = vault;
        env.share_mint = Pubkey::find_program_address(&[SHARES_SEED, vault.as_ref()], &VAULT_PROGRAM).0;
        env.idle = Pubkey::find_program_address(&[IDLE_SEED, vault.as_ref()], &VAULT_PROGRAM).0;
        env
    }

    /// A vault with a 1M USDC deposit cap and a one-day timelock.
    pub fn new() -> Self {
        Self::bare().initialized()
    }

    pub fn initialized(mut self) -> Self {
        let env = &mut self;
        let payer = env.payer.insecure_clone();
        let ix = env.initialize_ix(&payer.pubkey(), 1_000_000 * USDC, DAY);
        env.send(&[ix], &payer, &[]).expect("initialize");
        self
    }

    pub fn set_account(&mut self, address: Pubkey, owner: Pubkey, data: Vec<u8>) {
        let lamports = self.svm.minimum_balance_for_rent_exemption(data.len());
        self.svm
            .set_account(
                address,
                solana_account::Account { lamports, data, owner, executable: false, rent_epoch: 0 },
            )
            .unwrap();
    }

    pub fn set_time(&mut self, unix: i64) {
        let mut clock = self.svm.get_sysvar::<anchor_lang::prelude::Clock>();
        clock.unix_timestamp = unix;
        self.svm.set_sysvar(&clock);
        self.now = unix;
    }

    /// Moves time and the slot forward, as after `seconds` on mainnet.
    pub fn advance(&mut self, seconds: i64) {
        let slot = self.slot() + (seconds as u64 * 5 / 2).max(1);
        self.svm.warp_to_slot(slot);
        self.set_time(self.now + seconds);
        self.svm.expire_blockhash();
    }

    pub fn slot(&self) -> u64 {
        self.svm.get_sysvar::<anchor_lang::prelude::Clock>().slot
    }

    pub fn send(&mut self, ixs: &[Instruction], payer: &Keypair, signers: &[&Keypair]) -> TxResult {
        let mut all = vec![ComputeBudgetInstruction::set_compute_unit_limit(1_400_000)];
        all.extend_from_slice(ixs);
        let mut keys: Vec<&Keypair> = vec![payer];
        for s in signers {
            if s.pubkey() != payer.pubkey() {
                keys.push(s);
            }
        }
        let tx = Transaction::new_signed_with_payer(&all, Some(&payer.pubkey()), &keys, self.svm.latest_blockhash());
        let result = self.svm.send_transaction(tx);
        self.svm.expire_blockhash();
        result
    }

    pub fn vault_state(&self) -> Vault {
        let account = self.svm.get_account(&self.vault).unwrap();
        Vault::try_deserialize(&mut account.data.as_slice()).unwrap()
    }

    pub fn balance(&self, token_account: &Pubkey) -> u64 {
        let account = self.svm.get_account(token_account).unwrap();
        u64::from_le_bytes(account.data[64..72].try_into().unwrap())
    }

    pub fn set_balance(&mut self, token_account: &Pubkey, amount: u64) {
        let mut account = self.svm.get_account(token_account).unwrap();
        account.data[64..72].copy_from_slice(&amount.to_le_bytes());
        self.svm.set_account(*token_account, account).unwrap();
    }

    pub fn share_supply(&self) -> u64 {
        let account = self.svm.get_account(&self.share_mint).unwrap();
        u64::from_le_bytes(account.data[36..44].try_into().unwrap())
    }

    /// A funded user with an asset account holding `assets` and an empty share account.
    pub fn user(&mut self, assets: u64) -> User {
        let key = Keypair::new();
        self.svm.airdrop(&key.pubkey(), 10_000_000_000).unwrap();
        let asset_account = Pubkey::new_unique();
        let share_account = Pubkey::new_unique();
        self.set_account(asset_account, TOKEN_PROGRAM, token_account_data(&self.mint, &key.pubkey(), assets));
        self.set_account(share_account, TOKEN_PROGRAM, token_account_data(&self.share_mint, &key.pubkey(), 0));
        User { key, asset_account, share_account }
    }

    /// An empty token account for the vault's asset, owned by `owner`.
    pub fn asset_account(&mut self, owner: &Pubkey) -> Pubkey {
        let address = Pubkey::new_unique();
        self.set_account(address, TOKEN_PROGRAM, token_account_data(&self.mint, owner, 0));
        address
    }

    // Instruction builders.

    pub fn initialize_ix(&self, payer: &Pubkey, deposit_cap: u64, timelock_seconds: i64) -> Instruction {
        let (program_data, _) = Pubkey::find_program_address(&[VAULT_PROGRAM.as_ref()], &BPF_LOADER_UPGRADEABLE_ID);
        Instruction {
            program_id: VAULT_PROGRAM,
            accounts: hermes_vault::accounts::Initialize {
                payer: *payer,
                program_data,
                asset_mint: self.mint,
                vault: self.vault,
                share_mint: self.share_mint,
                idle: self.idle,
                token_program: TOKEN_PROGRAM,
                system_program: anchor_lang::system_program::ID,
            }
            .to_account_metas(None),
            data: hermes_vault::instruction::Initialize {
                args: hermes_vault::instructions::InitializeArgs {
                    admin: self.admin.pubkey(),
                    allocator: self.allocator.pubkey(),
                    guardian: self.guardian.pubkey(),
                    pq_key: pq::signer::public_key(&self.pq_seed, &self.vault, 0),
                    deposit_cap,
                    timelock_seconds,
                },
            }
            .data(),
        }
    }

    /// The value accounts a deposit or withdrawal passes: one per funded strategy, in slot order.
    pub fn value_accounts(&self) -> Vec<AccountMeta> {
        self.vault_state()
            .strategies
            .iter()
            .filter(|s| s.is_funded())
            .map(|s| AccountMeta::new_readonly(s.reserve, false))
            .collect()
    }

    /// Instructions that bring every funded adapter strategy's value up to date in this slot.
    pub fn refresh_ixs(&self) -> Vec<Instruction> {
        self.vault_state()
            .strategies
            .iter()
            .filter(|s| s.is_funded() && s.kind == STRATEGY_ADAPTER)
            .map(|s| Instruction {
                program_id: ADAPTER_PROGRAM,
                accounts: mock_adapter::accounts::Refresh { position: s.reserve, inbox: s.position }.to_account_metas(None),
                data: mock_adapter::instruction::HermesRefresh {}.data(),
            })
            .collect()
    }

    pub fn deposit_ix(&self, user: &User, assets: u64, min_shares: u64) -> Instruction {
        let mut accounts = hermes_vault::accounts::Deposit {
            user: user.key.pubkey(),
            vault: self.vault,
            asset_mint: self.mint,
            share_mint: self.share_mint,
            idle: self.idle,
            user_assets: user.asset_account,
            user_shares: user.share_account,
            token_program: TOKEN_PROGRAM,
        }
        .to_account_metas(None);
        accounts.extend(self.value_accounts());
        Instruction {
            program_id: VAULT_PROGRAM,
            accounts,
            data: hermes_vault::instruction::Deposit { assets, min_shares }.data(),
        }
    }

    pub fn deposit(&mut self, user: &User, assets: u64) -> TxResult {
        let mut ixs = self.refresh_ixs();
        ixs.push(self.deposit_ix(user, assets, 0));
        self.send(&ixs, &user.key, &[])
    }

    pub fn withdraw_ix(&self, user: &User, shares: u64, min_assets: u64, pull_from: Option<u8>) -> Instruction {
        let mut accounts = hermes_vault::accounts::Withdraw {
            user: user.key.pubkey(),
            vault: self.vault,
            asset_mint: self.mint,
            share_mint: self.share_mint,
            idle: self.idle,
            user_shares: user.share_account,
            user_assets: user.asset_account,
            token_program: TOKEN_PROGRAM,
        }
        .to_account_metas(None);
        accounts.extend(self.value_accounts());
        if let Some(index) = pull_from {
            accounts.extend(self.strategy_accounts(index));
        }
        Instruction {
            program_id: VAULT_PROGRAM,
            accounts,
            data: hermes_vault::instruction::Withdraw { shares, min_assets, pull_from }.data(),
        }
    }

    pub fn withdraw(&mut self, user: &User, shares: u64, pull_from: Option<u8>) -> TxResult {
        let mut ixs = self.refresh_ixs();
        ixs.push(self.withdraw_ix(user, shares, 0, pull_from));
        self.send(&ixs, &user.key, &[])
    }

    /// Pays the fees owed to `fee_account`. Anyone can send it.
    pub fn collect_fees(&mut self, fee_account: Pubkey, payer: &Keypair) -> TxResult {
        let accounts = hermes_vault::accounts::CollectFees {
            vault: self.vault,
            idle: self.idle,
            fee_account,
            token_program: TOKEN_PROGRAM,
        }
        .to_account_metas(None);
        let ix = Instruction { program_id: VAULT_PROGRAM, accounts, data: hermes_vault::instruction::CollectFees {}.data() };
        self.send(&[ix], payer, &[])
    }

    /// The accounts an adapter strategy's calls need: the program, the adapter authority, the position, the inbox,
    /// then the mock adapter's custody PDA.
    pub fn strategy_accounts(&self, index: u8) -> Vec<AccountMeta> {
        let s = self.vault_state().strategies[index as usize];
        if s.kind == STRATEGY_KAMINO_LEND {
            let reserve = self.svm.get_account(&s.reserve).unwrap();
            let supply = Pubkey::new_from_array(reserve.data[160..192].try_into().unwrap());
            let (authority, _) = Pubkey::find_program_address(&[b"lma", s.market.as_ref()], &KAMINO_LEND_PROGRAM_ID);
            return vec![
                AccountMeta::new(s.reserve, false),
                AccountMeta::new_readonly(s.market, false),
                AccountMeta::new_readonly(authority, false),
                AccountMeta::new_readonly(self.mint, false),
                AccountMeta::new(supply, false),
                AccountMeta::new(s.receipt_mint, false),
                AccountMeta::new(s.position, false),
                AccountMeta::new_readonly(KAMINO_LEND_PROGRAM_ID, false),
                AccountMeta::new_readonly(TOKEN_PROGRAM, false),
                AccountMeta::new_readonly(INSTRUCTIONS_SYSVAR_ID, false),
            ];
        }
        let (authority, _) = hermes_vault::adapter::authority(&self.vault, index);
        let (custody, _) = Pubkey::find_program_address(&[b"custody", self.vault.as_ref()], &ADAPTER_PROGRAM);
        vec![
            AccountMeta::new_readonly(s.program, false),
            AccountMeta::new_readonly(authority, false),
            AccountMeta::new(s.reserve, false),
            AccountMeta::new(s.position, false),
            AccountMeta::new_readonly(custody, false),
        ]
    }

    pub fn allocate(&mut self, signer: &Keypair, index: u8, amount: u64) -> TxResult {
        let mut accounts = hermes_vault::accounts::Allocate {
            allocator: signer.pubkey(),
            vault: self.vault,
            idle: self.idle,
            token_program: TOKEN_PROGRAM,
        }
        .to_account_metas(None);
        accounts.extend(self.strategy_accounts(index));
        let ix = Instruction {
            program_id: VAULT_PROGRAM,
            accounts,
            data: hermes_vault::instruction::Allocate { index, amount }.data(),
        };
        self.send(&[ix], signer, &[])
    }

    pub fn deallocate(&mut self, signer: &Keypair, index: u8, amount: u64) -> TxResult {
        let mut accounts = hermes_vault::accounts::Deallocate {
            signer: signer.pubkey(),
            vault: self.vault,
            idle: self.idle,
            token_program: TOKEN_PROGRAM,
        }
        .to_account_metas(None);
        accounts.extend(self.strategy_accounts(index));
        let ix = Instruction {
            program_id: VAULT_PROGRAM,
            accounts,
            data: hermes_vault::instruction::Deallocate { index, amount }.data(),
        };
        self.send(&[ix], signer, &[])
    }

    fn admin_only(&self, signer: &Pubkey) -> Vec<AccountMeta> {
        hermes_vault::accounts::AdminOnly { admin: *signer, vault: self.vault }.to_account_metas(None)
    }

    fn admin_or_guardian(&self, signer: &Pubkey) -> Vec<AccountMeta> {
        hermes_vault::accounts::AdminOrGuardian { signer: *signer, vault: self.vault }.to_account_metas(None)
    }

    /// A proposal signed with the admin's current post-quantum key.
    pub fn propose_ix(&self, signer: &Pubkey, change: Change) -> Instruction {
        let sequence = self.vault_state().pq_sequence;
        let action = anchor_lang::prelude::borsh::to_vec(&change).unwrap();
        let (salt, next_pq_key, signature) =
            pq::signer::sign_action(&self.pq_seed, &self.vault, sequence, &action, PQ_MAX_COST);
        self.propose_ix_with(signer, change, salt, next_pq_key, signature)
    }

    pub fn propose_ix_with(
        &self,
        signer: &Pubkey,
        change: Change,
        salt: u64,
        next_pq_key: [u8; 32],
        signature: Vec<u8>,
    ) -> Instruction {
        Instruction {
            program_id: VAULT_PROGRAM,
            accounts: self.admin_only(signer),
            data: hermes_vault::instruction::ProposeChange { change, salt, next_pq_key, signature }.data(),
        }
    }

    pub fn propose(&mut self, change: Change) -> TxResult {
        let admin = self.admin.insecure_clone();
        let ix = self.propose_ix(&admin.pubkey(), change);
        self.send(&[ix], &admin, &[])
    }

    pub fn rotate_pq_key(&mut self) -> TxResult {
        let admin = self.admin.insecure_clone();
        let sequence = self.vault_state().pq_sequence;
        let (salt, next_pq_key, signature) = pq::signer::sign_action(
            &self.pq_seed,
            &self.vault,
            sequence,
            hermes_vault::instructions::admin::ROTATE_ACTION,
            PQ_MAX_COST,
        );
        let ix = Instruction {
            program_id: VAULT_PROGRAM,
            accounts: self.admin_only(&admin.pubkey()),
            data: hermes_vault::instruction::RotatePqKey { salt, next_pq_key, signature }.data(),
        };
        self.send(&[ix], &admin, &[])
    }

    pub fn execute(&mut self, signer: &Keypair) -> TxResult {
        let ix = Instruction {
            program_id: VAULT_PROGRAM,
            accounts: self.admin_only(&signer.pubkey()),
            data: hermes_vault::instruction::ExecuteChange {}.data(),
        };
        self.send(&[ix], signer, &[])
    }

    pub fn cancel(&mut self, signer: &Keypair) -> TxResult {
        let ix = Instruction {
            program_id: VAULT_PROGRAM,
            accounts: self.admin_or_guardian(&signer.pubkey()),
            data: hermes_vault::instruction::CancelChange {}.data(),
        };
        self.send(&[ix], signer, &[])
    }

    pub fn guard(&mut self, signer: &Keypair, data: Vec<u8>) -> TxResult {
        let ix = Instruction { program_id: VAULT_PROGRAM, accounts: self.admin_or_guardian(&signer.pubkey()), data };
        self.send(&[ix], signer, &[])
    }

    pub fn set_paused(&mut self, signer: &Keypair, paused: bool) -> TxResult {
        self.guard(signer, hermes_vault::instruction::SetDepositsPaused { paused }.data())
    }

    pub fn lower_deposit_cap(&mut self, signer: &Keypair, cap: u64) -> TxResult {
        self.guard(signer, hermes_vault::instruction::LowerDepositCap { cap }.data())
    }

    pub fn lower_strategy_cap(&mut self, signer: &Keypair, index: u8, cap: u64) -> TxResult {
        self.guard(signer, hermes_vault::instruction::LowerStrategyCap { index, cap }.data())
    }

    pub fn set_strategy_enabled(&mut self, signer: &Keypair, index: u8, enabled: bool) -> TxResult {
        self.guard(signer, hermes_vault::instruction::SetStrategyEnabled { index, enabled }.data())
    }

    pub fn remove_strategy(&mut self, signer: &Keypair, index: u8) -> TxResult {
        let ix = Instruction {
            program_id: VAULT_PROGRAM,
            accounts: self.admin_only(&signer.pubkey()),
            data: hermes_vault::instruction::RemoveStrategy { index }.data(),
        };
        self.send(&[ix], signer, &[])
    }

    pub fn acknowledge_nav(&mut self) -> TxResult {
        let admin = self.admin.insecure_clone();
        let mut ixs = self.refresh_ixs();
        let mut accounts = self.admin_only(&admin.pubkey());
        accounts.extend(self.value_accounts());
        ixs.push(Instruction {
            program_id: VAULT_PROGRAM,
            accounts,
            data: hermes_vault::instruction::AcknowledgeNav {}.data(),
        });
        self.send(&ixs, &admin, &[])
    }

    /// Opens the mock adapter's position and inbox for strategy slot `index`, proposes it with a cap, waits out the
    /// timelock and adds it. Returns (position, inbox).
    pub fn add_adapter_strategy(&mut self, index: u8, cap: u64) -> (Pubkey, Pubkey) {
        let (position, inbox) = self.init_adapter_position(index);
        self.propose(Change::AddStrategy {
            index,
            kind: STRATEGY_ADAPTER,
            program: ADAPTER_PROGRAM,
            market: Pubkey::default(),
            reserve: position,
            receipt_mint: Pubkey::default(),
            position: inbox,
            cap,
        })
        .expect("propose adapter");
        self.advance(DAY);
        self.execute_add_adapter(position, inbox).expect("execute adapter");
        (position, inbox)
    }

    pub fn init_adapter_position(&mut self, index: u8) -> (Pubkey, Pubkey) {
        let (position, _) = Pubkey::find_program_address(&[b"position", self.vault.as_ref()], &ADAPTER_PROGRAM);
        let (custody, _) = Pubkey::find_program_address(&[b"custody", self.vault.as_ref()], &ADAPTER_PROGRAM);
        let (inbox, _) = Pubkey::find_program_address(&[b"inbox", self.vault.as_ref()], &ADAPTER_PROGRAM);
        let payer = self.payer.insecure_clone();
        let ix = Instruction {
            program_id: ADAPTER_PROGRAM,
            accounts: mock_adapter::accounts::InitPosition {
                payer: payer.pubkey(),
                asset_mint: self.mint,
                position,
                custody,
                inbox,
                token_program: TOKEN_PROGRAM,
                system_program: anchor_lang::system_program::ID,
            }
            .to_account_metas(None),
            data: mock_adapter::instruction::InitPosition { vault: self.vault, index, vault_idle: self.idle }.data(),
        };
        self.send(&[ix], &payer, &[]).expect("init adapter position");
        (position, inbox)
    }

    pub fn execute_add_adapter(&mut self, position: Pubkey, inbox: Pubkey) -> TxResult {
        let admin = self.admin.insecure_clone();
        let ix = Instruction {
            program_id: VAULT_PROGRAM,
            accounts: hermes_vault::accounts::ExecuteAddAdapterStrategy {
                admin: admin.pubkey(),
                vault: self.vault,
                adapter_program: ADAPTER_PROGRAM,
                adapter_position: position,
                inbox,
            }
            .to_account_metas(None),
            data: hermes_vault::instruction::ExecuteAddAdapterStrategy {}.data(),
        };
        self.send(&[ix], &admin, &[])
    }
}

pub struct User {
    pub key: Keypair,
    pub asset_account: Pubkey,
    pub share_account: Pubkey,
}

/// The vault's custom error code in a failed transaction, if any.
pub fn error_code(result: &TxResult) -> Option<u32> {
    let failed = result.as_ref().err()?;
    match &failed.err {
        solana_transaction_error::TransactionError::InstructionError(_, solana_instruction_error::InstructionError::Custom(code)) => {
            Some(*code)
        }
        _ => None,
    }
}

/// Asserts a transaction failed with this vault error.
pub fn assert_vault_error(result: &TxResult, error: hermes_vault::error::VaultError) {
    let want = 6000 + error as u32;
    match error_code(result) {
        Some(code) if code == want => {}
        _ => panic!("expected {error:?} ({want}), got {:?}", result.as_ref().map(|_| ()).map_err(|e| (&e.err, &e.meta.logs))),
    }
}
