/**
 * Portfolio's History shows only to the wallet's owner. The browser or the Android app asks the wallet to sign a short
 * text (no transaction, no fee): "Hermes: show my history", the wallet's address and the time. Hermes checks the
 * signature against the address, then hands back a pass for that address, good for 7 days: the address, when it ends
 * and an HMAC of both. Nothing is stored; a pass can't be made without the key, and a pass for one wallet opens no other.
 *
 * So the owner rarely signs for it (owner's ask, 30 Dec 2026: "make everything easier for users and difficult for
 * external actors"), two other proofs give the same pass with no extra step:
 *  - Sign In With Solana at connect, where the wallet supports it: the connect tap signs the sign-in text.
 *  - A Hermes transaction the device built and the wallet signed, once the chain shows it landed as built
 *    (claimFromBuild): the build's id goes only to the device that asked for it, and a signature only counts for the
 *    build whose instructions it carries, so nobody can claim one for a wallet that isn't theirs.
 */
import { createHmac, createPublicKey, randomBytes, timingSafeEqual, verify } from 'crypto';
import bs58 from 'bs58';
import { dbReady, pool } from './db';

const PASS_MS = 7 * 24 * 60 * 60 * 1000;
const SIGNED_WITHIN_MS = 10 * 60 * 1000;
// A key of its own, else one worked out from ADMIN_SECRET, else one for this run only (passes then end on a restart)
const key = (() => {
  if (process.env.HISTORY_PASS_SECRET) return process.env.HISTORY_PASS_SECRET;
  if (process.env.ADMIN_SECRET) return createHmac('sha256', process.env.ADMIN_SECRET).update('history-pass').digest('hex');
  return randomBytes(32).toString('hex');
})();

export function historyMessage(address: string, issued: string): string {
  return `Hermes: show my history\nWallet: ${address}\nIssued: ${issued}`;
}

// An Ed25519 public key as the DER Node reads: the fixed SPKI header, then the 32 bytes
const SPKI_HEADER = Buffer.from('302a300506032b6570032100', 'hex');

function decode(value: string): Buffer | null {
  try {
    const bytes = /^[1-9A-HJ-NP-Za-km-z]+$/.test(value) ? Buffer.from(bs58.decode(value)) : Buffer.from(value, 'base64');
    return bytes.length ? bytes : null;
  } catch {
    return null;
  }
}

// Sign In With Solana's text (the wallet writes it from Hermes's request): the site, the address on the second line,
// and when it was issued. Only Hermes's own sites count.
const SIGN_IN_DOMAINS = new Set(['hermesagg.xyz', 'www.hermesagg.xyz', ...(process.env.NODE_ENV === 'production' ? [] : ['localhost:3021', 'localhost:3000'])]);

function issuedFor(message: string): { address: string; issued: string } | null {
  const own = /^Hermes: show my history\nWallet: (\S+)\nIssued: (\S+)$/.exec(message);
  if (own) return { address: own[1], issued: own[2] };
  const lines = message.split('\n');
  const head = /^(\S+) wants you to sign in with your Solana account:$/.exec(lines[0] ?? '');
  const issued = lines.map((line) => /^Issued At: (\S+)$/.exec(line)).find(Boolean);
  if (!head || !SIGN_IN_DOMAINS.has(head[1]) || !lines[1] || !issued) return null;
  return { address: lines[1].trim(), issued: issued[1] };
}

function makePass(address: string): { pass: string; expires: string } {
  const expires = Date.now() + PASS_MS;
  const mac = createHmac('sha256', key).update(`${address}.${expires}`).digest('base64url');
  return { pass: `${expires}.${mac}`, expires: new Date(expires).toISOString() };
}

/** Checks the signed text; a pass for the address when it holds, else the reason */
export function openPass(address: string, message: string, signature: string): { pass: string; expires: string } | { error: string } {
  const issued = issuedFor(message);
  if (!issued || issued.address !== address) return { error: 'This text is not for this wallet.' };
  const at = Date.parse(issued.issued);
  if (!Number.isFinite(at) || Math.abs(Date.now() - at) > SIGNED_WITHIN_MS) return { error: 'This signature is too old. Sign again.' };
  let bytes = decode(signature);
  // Some wallets hand back the text with the signature after it: the signature is the last 64 bytes
  if (bytes && bytes.length > 64) bytes = bytes.subarray(bytes.length - 64);
  if (!bytes || bytes.length !== 64) return { error: 'This signature could not be read.' };
  let publicKey;
  try {
    publicKey = createPublicKey({ key: Buffer.concat([SPKI_HEADER, Buffer.from(bs58.decode(address))]), format: 'der', type: 'spki' });
  } catch {
    return { error: 'Invalid wallet address' };
  }
  if (!verify(null, Buffer.from(message, 'utf8'), publicKey, bytes)) return { error: 'The signature does not match this wallet.' };
  return makePass(address);
}

/**
 * A pass from a Hermes transaction: the build's id and its signature, once Hermes's record shows it landed as built
 * (confirmed or finalized, set only when the chain's transaction carries the build's own instructions)
 */
export async function claimFromBuild(
  buildId: string,
  signature: string
): Promise<({ address: string; pass: string; expires: string }) | 'pending' | null> {
  if (!(await dbReady()) || !pool) return null;
  const row = (
    await pool.query(
      `select t.status, t.signature, w.address from transactions t join wallets w on w.id = t.wallet_id where t.build_id = $1`,
      [buildId]
    )
  ).rows[0];
  if (!row || row.signature !== signature) return row && !row.signature ? 'pending' : null;
  if (row.status === 'confirmed' || row.status === 'finalized') return { address: row.address, ...makePass(row.address) };
  return ['initiated', 'signature_received'].includes(row.status) ? 'pending' : null;
}

/** True when the pass was made for this address and hasn't ended */
export function passHolds(address: string, pass: string | undefined): boolean {
  if (!pass) return false;
  const [expires, mac] = pass.split('.');
  if (!expires || !mac || !(Number(expires) > Date.now())) return false;
  const want = createHmac('sha256', key).update(`${address}.${expires}`).digest();
  let got: Buffer;
  try {
    got = Buffer.from(mac, 'base64url');
  } catch {
    return false;
  }
  return got.length === want.length && timingSafeEqual(got, want);
}
