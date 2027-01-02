//! Share price and value bounds. Every rounding favours the vault over the person depositing or withdrawing, so
//! nobody can take value from other holders one base unit at a time.

use crate::constants::*;

/// a * b / c, rounded down. None on overflow or c == 0.
pub fn mul_div_floor(a: u128, b: u128, c: u128) -> Option<u128> {
    if c == 0 {
        return None;
    }
    a.checked_mul(b).map(|p| p / c)
}

/// a * b / c, rounded up. None on overflow or c == 0.
pub fn mul_div_ceil(a: u128, b: u128, c: u128) -> Option<u128> {
    if c == 0 {
        return None;
    }
    let p = a.checked_mul(b)?;
    Some(p / c + u128::from(p % c != 0))
}

/// Shares minted for a deposit, rounded down.
pub fn shares_for_deposit(assets: u64, total_assets: u64, total_shares: u64, virtual_offset: u64) -> Option<u64> {
    let shares = mul_div_floor(
        assets as u128,
        total_shares as u128 + virtual_offset as u128,
        total_assets as u128 + virtual_offset as u128,
    )?;
    u64::try_from(shares).ok()
}

/// What burning shares is worth rounded down, rounded down.
pub fn assets_for_shares(shares: u64, total_assets: u64, total_shares: u64, virtual_offset: u64) -> Option<u64> {
    let assets = mul_div_floor(
        shares as u128,
        total_assets as u128 + virtual_offset as u128,
        total_shares as u128 + virtual_offset as u128,
    )?;
    u64::try_from(assets).ok()
}

/// The highest value the vault may be taken at: its last reading plus the most it could have earned since, at
/// `MAX_YIELD_APR_BPS`, plus rounding slack.
/// The fee kept from a withdrawal worth `assets`, rounded down so it's never above the rate.
pub fn withdrawal_fee(assets: u64, fee_bps: u16) -> Option<u64> {
    u64::try_from(mul_div_floor(assets as u128, fee_bps as u128, BPS as u128)?).ok()
}

pub fn nav_upper_bound(last_total: u64, elapsed_seconds: i64, strategies_read: usize) -> Option<u64> {
    let elapsed = elapsed_seconds.max(0) as u128;
    let growth = mul_div_floor(
        last_total as u128,
        MAX_YIELD_APR_BPS as u128 * elapsed,
        BPS as u128 * SECONDS_PER_YEAR as u128,
    )?;
    let slack = NAV_SLACK_PER_STRATEGY as u128 * strategies_read as u128;
    let bound = (last_total as u128).checked_add(growth)?.checked_add(slack)?;
    Some(u64::try_from(bound).unwrap_or(u64::MAX))
}

/// True when the value fell by more than `MAX_NAV_DROP_BPS` since the last reading.
pub fn nav_dropped(last_total: u64, total: u64) -> bool {
    if total >= last_total {
        return false;
    }
    let floor = mul_div_floor(last_total as u128, (BPS - MAX_NAV_DROP_BPS) as u128, BPS as u128).unwrap_or(0);
    (total as u128) < floor
}

#[cfg(test)]
mod tests {
    use super::*;

    const V: u64 = 1_000_000;

    #[test]
    fn first_deposit_is_one_to_one() {
        assert_eq!(shares_for_deposit(5_000_000, 0, 0, V), Some(5_000_000));
        assert_eq!(assets_for_shares(5_000_000, 5_000_000, 5_000_000, V), Some(5_000_000));
    }

    #[test]
    fn deposit_then_withdraw_never_gains() {
        // A vault with yield: 1,000 USDC of shares worth 1,050 USDC
        let (ta, ts) = (1_050_000_000u64, 1_000_000_000u64);
        for assets in [1u64, 7, 999, 1_000_001, 123_456_789, 10_000_000_000] {
            let shares = shares_for_deposit(assets, ta, ts, V).unwrap();
            let back = assets_for_shares(shares, ta + assets, ts + shares, V).unwrap();
            assert!(back <= assets, "deposit {assets} came back as {back}");
        }
    }

    #[test]
    fn rounding_down_on_tiny_deposits() {
        // A share worth more than a base unit rounds a 1-unit deposit down to nothing
        assert_eq!(shares_for_deposit(1, 3_000_000_000, 1_000_000_000, V), Some(0));
    }

    #[test]
    fn donation_attack_is_blunted_by_the_offset() {
        // The first depositor puts in 1 unit, then something raises total assets by 1,000 USDC without minting shares.
        // The next depositor of 1,000 USDC still gets about half the shares, not zero.
        let ts = shares_for_deposit(1, 0, 0, V).unwrap();
        let ta = 1 + 1_000_000_000;
        let victim = shares_for_deposit(1_000_000_000, ta, ts, V).unwrap();
        assert!(victim > 0);
        let victim_value = assets_for_shares(victim, ta + 1_000_000_000, ts + victim, V).unwrap();
        assert!(victim_value > 990_000, "victim kept {victim_value}");
    }

    #[test]
    fn upper_bound_grows_with_time() {
        assert_eq!(nav_upper_bound(0, 100, 0), Some(0));
        assert_eq!(nav_upper_bound(1_000_000_000, 0, 1), Some(1_000_000_002));
        // A year at 100% doubles it
        assert_eq!(nav_upper_bound(1_000_000_000, SECONDS_PER_YEAR as i64, 0), Some(2_000_000_000));
        // Negative elapsed (clock skew) adds nothing
        assert_eq!(nav_upper_bound(1_000_000_000, -5, 0), Some(1_000_000_000));
    }

    #[test]
    fn withdrawal_fee_rounds_down() {
        assert_eq!(withdrawal_fee(1_000_000_000, 10), Some(1_000_000));
        assert_eq!(withdrawal_fee(999, 10), Some(0));
        assert_eq!(withdrawal_fee(u64::MAX, MAX_WITHDRAWAL_FEE_BPS), Some(u64::MAX / 200));
        assert_eq!(withdrawal_fee(1_000_000, 0), Some(0));
    }

    #[test]
    fn drop_check() {
        assert!(!nav_dropped(1_000_000, 1_000_000));
        assert!(!nav_dropped(1_000_000, 990_000));
        assert!(nav_dropped(1_000_000, 989_999));
        assert!(!nav_dropped(0, 0));
    }

    #[test]
    fn mul_div() {
        assert_eq!(mul_div_floor(7, 3, 2), Some(10));
        assert_eq!(mul_div_ceil(7, 3, 2), Some(11));
        assert_eq!(mul_div_ceil(6, 3, 2), Some(9));
        assert_eq!(mul_div_floor(1, 1, 0), None);
        assert_eq!(mul_div_floor(u128::MAX, 2, 1), None);
    }
}
