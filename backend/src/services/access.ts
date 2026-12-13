import { createHash, createPrivateKey, generateKeyPairSync, randomBytes, sign, type KeyObject } from 'crypto';
import { dbReady, pool } from './db';
import { logger } from '../utils/logger';

/**
 * Private beta gate (owner's call, 8 Dec 2026; one browser per code since 11 Dec 2026). Remove at launch with
 * api/access.ts, the access_claims table and the site's gate (frontend/proxy.ts, lib/access.ts, app/access).
 *
 * Each code opens Hermes in one browser. The first browser to enter it claims it here, in the database, and gets a
 * pass signed with Hermes's own Ed25519 key. The site keeps the pass in a cookie and checks its signature with the
 * public key from GET /api/access/key, so a code passed on to someone else no longer opens the app in a second
 * browser. The code itself never goes into a cookie (the cookie used to hold it, so copying it shared the code).
 *
 * The list of code hashes is the site's (frontend/lib/access.ts): keep the two in step. APP_ACCESS_CODES on Render
 * adds codes, like the same setting on Vercel (set both).
 */

const CODE = /^[2-9ABCDEFGHJKMNPQRSTUVWXYZ]{12}$/;

const CODE_HASHES = new Set([
  'ef3e096fa907511490f37ce9a1c487570b6185c6d2403402c02fe5691ef66cd2',
  'a829d51fbd6c074fe3f62372d8a93148cfb10c3d0f25b54238b4de85a6de1f7c',
  'd690e6714a246f8ae2ced038caf812d82d555d301f2b53f1e6f4e07644439833',
  '845f4d40f9eaa1f87298adec6b4763323a18115ed1dfd1d4dad411662c0be895',
  '9d46a82eaa32fc4d0e8c1cf5132e649bb2e72bf0cc9f458c4af4e09a67bedbe1',
  'd320dca4dbb627024b71eb9facc3e37489970f826bc885b6a13b34cc6f698346',
  'a9f9fc404efb5c0bbe70fdf7436dc7110a2a7614f9c1cb43054a4d5a8ddad9d7',
  '614b2aeabef5d0508cd60afabf41829dbc44efe0d684a85d9527075cae73817d',
  '09c323206960a3dd6e754b2c9f794655d3fd8f711a0de54f7eb3072a8cd9077c',
  '159905ba8dc815148cdd8945197ef2496bf0ef69d4577d87c02589ae0b7d1aa3',
  '65371180df53ba31e5693da47d291b8694165e9dd0fcb0b4c848cc1d381dc37e',
  'd2a46c22bdb23f041dc7828bccab355ae3834c893ec9ad606fce5b9786989c23',
  'a32a3950bbfa6d0b89a4459f7a7f790f1c6edf85a09785e084d8528b9038bcef',
  '7300621fc6cb9d5efb07d327e2f9b8310a486d0d02e4ad756fbeb24195e4bc14',
  '7192e74d2f41fbb101b89959d5a376d6d1185ff65d8f434da78bbb76a8a1bf45',
  '9d50a2c5ea82c6c8938ceaf7ea0095b802329b5e1f61db02d3afaaca0d51e498',
  '14f1ea03b766b40bf1603af4e5cf1c51ab2b70e21d7768c95960dae0151c73b5',
  '0a0bbb4fdbc30378534eb2511637527e1790835ba036293fc4986b24664b608f',
  '428deea17ad82522aee76048aa769f9e87c371f679ae9db14a7e08d579762092',
  '0da68de48e9c5d29cbe7dc74ce7c48a32153c1c968ede424b547c34b51cb6285',
]);

// "hermes-aaaa bbbb cccc" and "HERMES-AAAA-BBBB-CCCC" both read as AAAABBBBCCCC, as on the site
export function normalizeCode(input: string): string | null {
  let code = input.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length === 18 && code.startsWith('HERMES')) code = code.slice(6);
  return CODE.test(code) ? code : null;
}

export function codeHash(code: string): string {
  return createHash('sha256').update(`hermes-access:${code}`).digest('hex');
}

function codeKnown(code: string): boolean {
  if (CODE_HASHES.has(codeHash(code))) return true;
  const extra = (process.env.APP_ACCESS_CODES ?? '').split(',').map(normalizeCode);
  return extra.includes(code);
}

interface SigningKey {
  privateKey: KeyObject;
  publicKey: string; // the raw 32 bytes, base64url, as a JWK's x
}

let signing: SigningKey | null = null;

// One Ed25519 pair, made once and kept in the database like the alert keys. Two instances racing keep whichever
// landed first.
async function signingKey(): Promise<SigningKey | null> {
  if (signing) return signing;
  if (!(await dbReady())) return null;
  try {
    const made = generateKeyPairSync('ed25519');
    const fresh = JSON.stringify({
      privateKey: made.privateKey.export({ format: 'pem', type: 'pkcs8' }),
      publicKey: made.publicKey.export({ format: 'jwk' }).x,
    });
    await pool!.query(`insert into app_settings (key, value) values ('access_signing', $1) on conflict (key) do nothing`, [fresh]);
    const result = await pool!.query(`select value from app_settings where key = 'access_signing'`);
    const stored = JSON.parse(result.rows[0].value);
    if (typeof stored?.privateKey === 'string' && typeof stored?.publicKey === 'string') {
      signing = { privateKey: createPrivateKey(stored.privateKey), publicKey: stored.publicKey };
    }
  } catch (error) {
    logger.warn(`Could not load the access key: ${error instanceof Error ? error.message : error}`);
  }
  return signing;
}

export async function accessPublicKey(): Promise<string | null> {
  return (await signingKey())?.publicKey ?? null;
}

export type ClaimResult =
  | { ok: true; pass: string }
  | { ok: false; reason: 'invalid' | 'used' | 'unavailable' };

// The pass: v1.<payload>.<signature>, both base64url. The payload names the code's hash (so removing a hash from the
// list still shuts the code out), when it was issued and a random part, and nothing about the browser or person.
function signPass(key: SigningKey, hash: string): string {
  const payload = Buffer.from(JSON.stringify({ c: hash, i: Date.now(), n: randomBytes(12).toString('base64url') })).toString('base64url');
  const signature = sign(null, Buffer.from(payload), key.privateKey).toString('base64url');
  return `v1.${payload}.${signature}`;
}

/**
 * Claim a code for the browser that entered it. A code already claimed is refused, whoever asks.
 */
export async function claimCode(input: string): Promise<ClaimResult> {
  const code = normalizeCode(input);
  if (!code || !codeKnown(code)) return { ok: false, reason: 'invalid' };
  const key = await signingKey();
  if (!key) return { ok: false, reason: 'unavailable' };
  const hash = codeHash(code);
  try {
    const claimed = await pool!.query(
      `insert into access_claims (code_hash) values ($1) on conflict (code_hash) do nothing returning code_hash`,
      [hash]
    );
    if (claimed.rowCount === 0) return { ok: false, reason: 'used' };
  } catch (error) {
    logger.warn(`Could not claim an access code: ${error instanceof Error ? error.message : error}`);
    return { ok: false, reason: 'unavailable' };
  }
  return { ok: true, pass: signPass(key, hash) };
}
