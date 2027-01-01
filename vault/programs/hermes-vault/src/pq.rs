//! Post-quantum admin signatures: Winternitz one-time signatures (WOTS) over SHA-256, checked by the program itself.
//!
//! Solana's transaction signatures are Ed25519, which a large enough quantum computer could forge. So every admin
//! proposal also carries a hash-based signature, whose security rests on SHA-256 alone. A forger would need both the
//! admin multisig's keys and the admin's Winternitz seed.
//!
//! Parameters: 26 chains of 24-byte values, 255 steps each (one byte per digit). The message digest is 24 bytes of
//! SHA-256, followed by a 2-byte checksum so no digit can be raised without lowering another. Every hash is tweaked
//! with the vault, the key's sequence number, the chain and the step, so hashes from one key or vault never help
//! against another. A key signs once: each signed message names the next key, and the vault rolls to it.

use anchor_lang::prelude::*;
use solana_sha256_hasher::hashv;

use crate::constants::*;
use crate::error::VaultError;

const CHAIN_DOMAIN: &[u8] = b"hermes-wots-chain-v1";
const PUBLIC_KEY_DOMAIN: &[u8] = b"hermes-wots-pk-v1";
const MESSAGE_DOMAIN: &[u8] = b"hermes-vault-admin-v1";

pub type ChainValue = [u8; WOTS_N];

fn truncate(bytes: [u8; 32]) -> ChainValue {
    let mut out = [0u8; WOTS_N];
    out.copy_from_slice(&bytes[..WOTS_N]);
    out
}

/// A key's public seed: binds every chain hash to the vault and the key's sequence number.
fn public_seed(vault: &Pubkey, sequence: u64) -> ChainValue {
    truncate(hashv(&[CHAIN_DOMAIN, vault.as_ref(), &sequence.to_le_bytes()]).to_bytes())
}

/// One step along a chain: H(seed || chain || step || value), truncated. One contiguous 50-byte input keeps each
/// step to a single hash slice on chain.
fn chain_step(buf: &mut [u8; 2 * WOTS_N + 2], chain: u8, step: u8, value: &ChainValue) -> ChainValue {
    buf[WOTS_N] = chain;
    buf[WOTS_N + 1] = step;
    buf[WOTS_N + 2..].copy_from_slice(value);
    truncate(hashv(&[&buf[..]]).to_bytes())
}

fn step_buffer(vault: &Pubkey, sequence: u64) -> [u8; 2 * WOTS_N + 2] {
    let mut buf = [0u8; 2 * WOTS_N + 2];
    buf[..WOTS_N].copy_from_slice(&public_seed(vault, sequence));
    buf
}

/// The 26 digits a message hash signs: its first 24 bytes, then the checksum, high byte first.
pub fn digits(message_hash: &[u8; 32]) -> [u8; WOTS_CHAINS] {
    let mut d = [0u8; WOTS_CHAINS];
    d[..WOTS_DIGEST_LEN].copy_from_slice(&message_hash[..WOTS_DIGEST_LEN]);
    let checksum: u16 = d[..WOTS_DIGEST_LEN].iter().map(|&x| 255u16 - x as u16).sum();
    d[WOTS_DIGEST_LEN] = (checksum >> 8) as u8;
    d[WOTS_DIGEST_LEN + 1] = (checksum & 0xff) as u8;
    d
}

/// The 32-byte key the vault stores: a hash of the chain ends.
pub fn public_key_hash(vault: &Pubkey, sequence: u64, ends: &[ChainValue; WOTS_CHAINS]) -> [u8; 32] {
    let mut parts: Vec<&[u8]> = Vec::with_capacity(3 + WOTS_CHAINS);
    let seq = sequence.to_le_bytes();
    parts.push(PUBLIC_KEY_DOMAIN);
    parts.push(vault.as_ref());
    parts.push(&seq);
    for end in ends {
        parts.push(end);
    }
    hashv(&parts).to_bytes()
}

/// The message an admin action signs: the vault, the key's sequence number, the action, a salt and the next key.
pub fn message_hash(vault: &Pubkey, sequence: u64, action: &[u8], salt: u64, next_key: &[u8; 32]) -> [u8; 32] {
    hashv(&[MESSAGE_DOMAIN, vault.as_ref(), &sequence.to_le_bytes(), action, &salt.to_le_bytes(), next_key]).to_bytes()
}

/// How many hashes checking a signature of this message costs. The signer picks a salt that keeps it low.
pub fn verify_cost(message_hash: &[u8; 32]) -> u32 {
    digits(message_hash).iter().map(|&d| (WOTS_CHAIN_STEPS as u32) - d as u32).sum()
}

/// Checks a signature of `message_hash` against the stored key.
pub fn verify(vault: &Pubkey, sequence: u64, key: &[u8; 32], message_hash: &[u8; 32], signature: &[u8]) -> Result<()> {
    require_eq!(signature.len(), WOTS_SIGNATURE_LEN, VaultError::PqSignatureLength);
    let d = digits(message_hash);
    let mut buf = step_buffer(vault, sequence);
    let mut ends = [[0u8; WOTS_N]; WOTS_CHAINS];
    for (chain, end) in ends.iter_mut().enumerate() {
        let mut value: ChainValue = signature[chain * WOTS_N..(chain + 1) * WOTS_N].try_into().unwrap();
        for step in d[chain] as usize..WOTS_CHAIN_STEPS {
            value = chain_step(&mut buf, chain as u8, step as u8, &value);
        }
        *end = value;
    }
    require!(public_key_hash(vault, sequence, &ends) == *key, VaultError::PqSignatureInvalid);
    Ok(())
}

/// Checks an admin action's signature and rolls the vault to the next key.
pub fn authorize(
    vault_key: &Pubkey,
    key: &mut [u8; 32],
    sequence: &mut u64,
    action: &[u8],
    salt: u64,
    next_key: &[u8; 32],
    signature: &[u8],
) -> Result<()> {
    require!(*next_key != [0u8; 32] && next_key != key, VaultError::PqKeyInvalid);
    let hash = message_hash(vault_key, *sequence, action, salt, next_key);
    verify(vault_key, *sequence, key, &hash, signature)?;
    *key = *next_key;
    *sequence = sequence.checked_add(1).ok_or(VaultError::MathOverflow)?;
    Ok(())
}

/// Key generation and signing, for the admin's offline tools and the tests. Never compiled into the program.
#[cfg(not(target_os = "solana"))]
pub mod signer {
    use super::*;

    const SECRET_DOMAIN: &[u8] = b"hermes-wots-sk-v1";

    /// The one-time secret for `sequence`, derived from the admin's 32-byte seed. The seed never leaves the admin's
    /// offline machine.
    pub fn secret(seed: &[u8; 32], vault: &Pubkey, sequence: u64) -> [ChainValue; WOTS_CHAINS] {
        let mut sk = [[0u8; WOTS_N]; WOTS_CHAINS];
        for (chain, value) in sk.iter_mut().enumerate() {
            *value = truncate(
                hashv(&[SECRET_DOMAIN, seed, vault.as_ref(), &sequence.to_le_bytes(), &[chain as u8]]).to_bytes(),
            );
        }
        sk
    }

    fn walk(vault: &Pubkey, sequence: u64, chain: u8, mut value: ChainValue, from: usize, to: usize) -> ChainValue {
        let mut buf = step_buffer(vault, sequence);
        for step in from..to {
            value = chain_step(&mut buf, chain, step as u8, &value);
        }
        value
    }

    /// The key hash the vault stores for `sequence`.
    pub fn public_key(seed: &[u8; 32], vault: &Pubkey, sequence: u64) -> [u8; 32] {
        let sk = secret(seed, vault, sequence);
        let mut ends = [[0u8; WOTS_N]; WOTS_CHAINS];
        for (chain, end) in ends.iter_mut().enumerate() {
            *end = walk(vault, sequence, chain as u8, sk[chain], 0, WOTS_CHAIN_STEPS);
        }
        public_key_hash(vault, sequence, &ends)
    }

    pub fn sign(seed: &[u8; 32], vault: &Pubkey, sequence: u64, message_hash: &[u8; 32]) -> Vec<u8> {
        let sk = secret(seed, vault, sequence);
        let d = digits(message_hash);
        let mut signature = Vec::with_capacity(WOTS_SIGNATURE_LEN);
        for chain in 0..WOTS_CHAINS {
            signature.extend_from_slice(&walk(vault, sequence, chain as u8, sk[chain], 0, d[chain] as usize));
        }
        signature
    }

    /// Signs an action with the key for the vault's current sequence and names the next key. Tries salts until
    /// checking costs at most `max_cost` hashes.
    pub fn sign_action(
        seed: &[u8; 32],
        vault: &Pubkey,
        sequence: u64,
        action: &[u8],
        max_cost: u32,
    ) -> (u64, [u8; 32], Vec<u8>) {
        let next_key = public_key(seed, vault, sequence + 1);
        let mut salt = 0u64;
        loop {
            let hash = message_hash(vault, sequence, action, salt, &next_key);
            if verify_cost(&hash) <= max_cost {
                return (salt, next_key, sign(seed, vault, sequence, &hash));
            }
            salt += 1;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::signer::*;
    use super::*;

    #[test]
    fn signs_and_verifies_once() {
        let seed = [7u8; 32];
        let vault = Pubkey::new_unique();
        let mut key = public_key(&seed, &vault, 0);
        let mut seq = 0u64;
        let (salt, next, sig) = sign_action(&seed, &vault, seq, b"action one", 3_000);
        authorize(&vault, &mut key, &mut seq, b"action one", salt, &next, &sig).unwrap();
        assert_eq!(seq, 1);
        assert_eq!(key, public_key(&seed, &vault, 1));
        // The same signature can't be used again: the key and sequence moved on
        assert!(authorize(&vault, &mut key, &mut seq, b"action one", salt, &next, &sig).is_err());
    }

    #[test]
    fn rejects_a_changed_message_or_signature() {
        let seed = [9u8; 32];
        let vault = Pubkey::new_unique();
        let key = public_key(&seed, &vault, 0);
        let next = public_key(&seed, &vault, 1);
        let hash = message_hash(&vault, 0, b"raise cap", 0, &next);
        let sig = sign(&seed, &vault, 0, &hash);
        verify(&vault, 0, &key, &hash, &sig).unwrap();
        let other = message_hash(&vault, 0, b"raise cap!", 0, &next);
        assert!(verify(&vault, 0, &key, &other, &sig).is_err());
        let mut bad = sig.clone();
        bad[100] ^= 1;
        assert!(verify(&vault, 0, &key, &hash, &bad).is_err());
        assert!(verify(&vault, 0, &key, &hash, &sig[..WOTS_SIGNATURE_LEN - 1]).is_err());
        // Another vault or sequence doesn't accept it either
        assert!(verify(&Pubkey::new_unique(), 0, &key, &hash, &sig).is_err());
        assert!(verify(&vault, 1, &key, &hash, &sig).is_err());
    }

    #[test]
    fn checksum_blocks_raising_digits() {
        // Raising any message digit lowers the checksum, which would need a chain walked backwards
        let hash = [10u8; 32];
        let mut raised = hash;
        raised[0] = 11;
        let (a, b) = (digits(&hash), digits(&raised));
        let checksum = |d: &[u8; WOTS_CHAINS]| ((d[24] as u16) << 8) | d[25] as u16;
        assert!(checksum(&b) < checksum(&a));
    }

    #[test]
    fn next_key_rules() {
        let seed = [1u8; 32];
        let vault = Pubkey::new_unique();
        let mut key = public_key(&seed, &vault, 0);
        let mut seq = 0;
        let same = key;
        assert!(authorize(&vault, &mut key, &mut seq, b"x", 0, &same, &[0u8; WOTS_SIGNATURE_LEN]).is_err());
        assert!(authorize(&vault, &mut key, &mut seq, b"x", 0, &[0u8; 32], &[0u8; WOTS_SIGNATURE_LEN]).is_err());
    }
}
