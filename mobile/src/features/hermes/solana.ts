import {
  createSolanaRpc,
  getBase58Decoder,
  getBase64Encoder,
  getTransactionDecoder,
  type Signature,
  type SignatureBytes,
  type Transaction,
} from '@solana/kit'
import { createSolanaMainnet } from '@wallet-ui/react-native-kit'

// Hermes's routes are on mainnet, so the app is too: real funds. EXPO_PUBLIC_SOLANA_RPC_URL swaps the RPC.
const RPC_URL = process.env.EXPO_PUBLIC_SOLANA_RPC_URL || 'https://solana-rpc.publicnode.com'

export const cluster = createSolanaMainnet({ label: 'Mainnet', url: RPC_URL })
export const rpc = createSolanaRpc(RPC_URL)

// The wallet signs what Hermes built, unchanged: Hermes's API returns the transaction unsigned, in base64
export function decodeTransaction(base64: string): Transaction {
  return getTransactionDecoder().decode(getBase64Encoder().encode(base64))
}

export function signatureText(bytes: SignatureBytes): string {
  return getBase58Decoder().decode(bytes)
}

export async function minContextSlot(): Promise<bigint> {
  return rpc.getSlot({ commitment: 'confirmed' }).send()
}

export type Landing = 'confirmed' | 'failed' | 'expired'

// Follows a sent transaction until it lands, fails or its blockhash runs out. Block height comes from getEpochInfo:
// some public RPCs answer getBlockHeight with the slot, which would make every transaction look expired at once.
export async function followTransaction(signature: string, lastValidBlockHeight: number): Promise<Landing> {
  const started = Date.now()
  for (;;) {
    try {
      const { value } = await rpc.getSignatureStatuses([signature as Signature]).send()
      const status = value[0]
      if (status?.err) return 'failed'
      if (status?.confirmationStatus === 'confirmed' || status?.confirmationStatus === 'finalized') return 'confirmed'
      const { blockHeight } = await rpc.getEpochInfo({ commitment: 'confirmed' }).send()
      const height = Number(blockHeight)
      // 150 blocks take at least a minute, so nothing is called expired sooner
      if (Date.now() - started > 60_000 && height > lastValidBlockHeight) return 'expired'
    } catch {
      // A read that fails (the network waking up on the way back from the wallet) is tried again
    }
    if (Date.now() - started > 4 * 60_000) return 'expired'
    await new Promise((resolve) => setTimeout(resolve, 2000))
  }
}

// What a wallet says when the person declines or closes it, in every shape Mobile Wallet Adapter uses
export function isDeclined(error: unknown): boolean {
  const seen = new Set<unknown>()
  let current: unknown = error
  while (current && typeof current === 'object' && !seen.has(current)) {
    seen.add(current)
    const code = 'code' in current ? String((current as { code: unknown }).code) : ''
    const message = 'message' in current ? String((current as { message: unknown }).message) : ''
    if (code === '4001' || code === '-3' || code === 'ERROR_ASSOCIATION_CANCELLED') return true
    if (/declined|rejected|denied|cancell?ed by user|CancellationException/i.test(message)) return true
    current = 'cause' in current ? (current as { cause: unknown }).cause : null
  }
  return false
}

export function errorText(error: unknown): string {
  if (error instanceof Error && error.message) return error.message
  if (error && typeof error === 'object' && 'message' in error) return String((error as { message: unknown }).message)
  return typeof error === 'string' && error ? error : 'Something went wrong'
}
