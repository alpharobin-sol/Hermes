use anchor_lang::prelude::*;

use crate::state::Change;

#[event]
pub struct Deposited {
    pub vault: Pubkey,
    pub user: Pubkey,
    pub assets: u64,
    pub shares: u64,
    pub total_assets: u64,
}

#[event]
pub struct Withdrawn {
    pub vault: Pubkey,
    pub user: Pubkey,
    /// What the user received, the fee taken off.
    pub assets: u64,
    /// What the vault kept for Hermes.
    pub fee: u64,
    pub shares: u64,
    pub total_assets: u64,
}

#[event]
pub struct FeesCollected {
    pub vault: Pubkey,
    pub wallet: Pubkey,
    pub amount: u64,
}

#[event]
pub struct Allocated {
    pub vault: Pubkey,
    pub index: u8,
    pub assets: u64,
    pub strategy_value: u64,
}

#[event]
pub struct Deallocated {
    pub vault: Pubkey,
    pub index: u8,
    pub assets: u64,
    pub strategy_value: u64,
}

#[event]
pub struct ChangeProposed {
    pub vault: Pubkey,
    pub change: Change,
    pub eta: i64,
    pub pq_sequence: u64,
}

#[event]
pub struct ChangeCancelled {
    pub vault: Pubkey,
    pub by: Pubkey,
}

#[event]
pub struct ChangeExecuted {
    pub vault: Pubkey,
    pub change: Change,
}

#[event]
pub struct GuardAction {
    pub vault: Pubkey,
    pub by: Pubkey,
    /// What was done: pause, unpause, deposit cap, strategy cap, disable, enable, remove, acknowledge.
    pub action: u8,
    pub index: u8,
    pub value: u64,
}
