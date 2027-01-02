use anchor_lang::prelude::*;

#[error_code]
pub enum VaultError {
    #[msg("Only the admin can do this")]
    NotAdmin,
    #[msg("Only the allocator can do this")]
    NotAllocator,
    #[msg("Only the admin or the guardian can do this")]
    NotAdminOrGuardian,
    #[msg("Only the allocator or the guardian can do this")]
    NotAllocatorOrGuardian,
    #[msg("Only the pending admin can accept")]
    NotPendingAdmin,
    #[msg("Only the program's upgrade authority can create a vault")]
    NotUpgradeAuthority,
    #[msg("Deposits are paused")]
    DepositsPaused,
    #[msg("This deposit would take the vault over its cap")]
    DepositCapExceeded,
    #[msg("The amount must be more than zero")]
    ZeroAmount,
    #[msg("Fewer shares than the minimum you asked for")]
    SlippageShares,
    #[msg("Less than the minimum you asked for")]
    SlippageAssets,
    #[msg("Not enough in the vault's idle balance")]
    InsufficientIdle,
    #[msg("Not enough left in the strategy to cover this withdrawal")]
    InsufficientLiquidity,
    #[msg("The timelock must be between 24 hours and 30 days")]
    TimelockOutOfRange,
    #[msg("Another change is already waiting")]
    ChangePending,
    #[msg("No change is waiting")]
    NoPendingChange,
    #[msg("The timelock hasn't passed yet")]
    TimelockNotPassed,
    #[msg("This change is executed with its own instruction")]
    WrongExecuteInstruction,
    #[msg("This change isn't allowed")]
    InvalidChange,
    #[msg("No strategy in that slot")]
    StrategyNotFound,
    #[msg("That strategy slot is already taken")]
    StrategySlotTaken,
    #[msg("That reserve is already a strategy")]
    StrategyDuplicate,
    #[msg("The strategy doesn't take new allocations")]
    StrategyDisabled,
    #[msg("This would take the strategy over its cap")]
    StrategyCapExceeded,
    #[msg("The strategy still holds funds")]
    StrategyNotEmpty,
    #[msg("A cap can only be lowered here")]
    CapNotLowered,
    #[msg("A reserve account is missing, out of order or not the strategy's")]
    ReserveMismatch,
    #[msg("The reserve wasn't refreshed in this slot")]
    ReserveNotFresh,
    #[msg("The reserve account couldn't be read")]
    ReserveInvalid,
    #[msg("The reserve lends a different token than the vault holds")]
    ReserveWrongMint,
    #[msg("An account passed for Kamino Lend is wrong")]
    KaminoAccountMismatch,
    #[msg("The vault's value fell too far since its last reading: deposits wait for the admin")]
    NavDropped,
    #[msg("Arithmetic overflow")]
    MathOverflow,
    #[msg("The token account doesn't match")]
    TokenAccountMismatch,
    #[msg("The asset must have 12 decimals or fewer")]
    UnsupportedDecimals,
    #[msg("The post-quantum signature doesn't match the admin's current key")]
    PqSignatureInvalid,
    #[msg("The post-quantum signature has the wrong length")]
    PqSignatureLength,
    #[msg("The next post-quantum key can't be empty or the same as the current one")]
    PqKeyInvalid,
    #[msg("An account passed for the adapter is wrong")]
    AdapterAccountMismatch,
    #[msg("The adapter's position account couldn't be read")]
    AdapterPositionInvalid,
    #[msg("The adapter's position wasn't updated in this slot")]
    AdapterPositionNotFresh,
    #[msg("The adapter returned less than asked")]
    AdapterShortfall,
    #[msg("The strategy was written off and can't take funds again")]
    StrategyWrittenOff,
    #[msg("The withdrawal fee can't be above 0.5%")]
    FeeTooHigh,
    #[msg("No withdrawal fees are waiting to be collected")]
    NoFeesOwed,
}
