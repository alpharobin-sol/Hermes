import { useEffect, useState } from "react"
import { ComputeBudgetProgram, SendTransactionError, type Connection, type PublicKey, type VersionedTransaction } from "@solana/web3.js"
import { isJitoProtected, JitoRefusal, sendToJito } from "./jito"
import { deviceClass, noteLanded, noteSent, reportRefusal, reportStep, viaOf, type SendReport } from "./api/usage"
import { sendPlan } from "./send-plan"

// Send a transaction through the wallet and follow it to the chain, without depending on the wallet's answer.
//
// On phones the wallet can send a transaction and its answer never reach the page: Chrome on Android talks to the
// wallet (Solflare, Phantom or any other) through Mobile Wallet Adapter or the wallet's own link, and the connection
// back can drop while the page sits behind the wallet. So Hermes asks the wallet and also watches the chain: the
// wallet's newest transactions, matched to this one by its blockhash or, since a wallet may refresh the blockhash and
// add its own checks, by carrying every one of its instructions. Whichever answers first settles it. A transaction
// that hasn't landed once its blockhash expires never can, so that is the end of the wait.
//
// A wallet's own send can fail on the wallet's side: Solflare answered a deposit on 6 Dec 2026 with -32603 "Internal
// error", a fault inside Solflare, though the transaction simulated cleanly. After such an error, that wallet only signs
// for the rest of the visit, and Hermes sends the signed transaction through its own RPC, again every round until it
// lands or expires, the way Jupiter's app sends its swaps. No double send: the error shows only once the first
// transaction's blockhash has expired, so it can never land beside the new one.
//
// A swap carries Jito's DontFront marker and a small tip (Engine II, 7 Dec 2026). The wallet signs it only, Hermes runs
// the network's test run, then sends it to Jito's block engine as a bundle of one (lib/jito.ts), where no one may
// bundle a trade in front of it. If it hasn't landed in 20 seconds, Hermes sends it the usual way too, so a slow
// auction never costs the swap, and if Jito can't be reached it goes the usual way at once. Mobile Wallet Adapter is
// the exception: its answer can drop on the way back from the wallet app, and a lost signature would leave nothing
// sent, so there the wallet sends the swap itself, marker and tip included.
//
// Every step is reported (Engine IV, 11 Dec 2026): the sign, the test run, the send to Jito, the wallet's own send,
// and how it ended, with the reason given, the send path, the wallet app and the kind of screen
// (backend/src/services/send-outcomes.ts). Hermes learns a send plan from them and every browser applies it
// (applySendPlan): when Jito keeps refusing or not answering, swaps go through the RPC at once and 1 in 5 still tries
// Jito; a wallet app whose own send keeps failing on a kind of screen signs only there, and Hermes sends.

export type SendOutcome =
  | { kind: "landed"; signature: string; failed: boolean } // on chain; failed: the program refused it, nothing moved
  | { kind: "declined" } // the wallet said no: nothing was sent
  // Nothing landed, and now nothing can: nothing moved. reason: the error that stopped it. via: who sent it, the wallet
  // or Hermes (after the wallet signed only).
  // hermesNext: the wallet's own send failed, so the next try has it sign only and Hermes send.
  | { kind: "expired"; reason: string | null; via: "wallet" | "hermes"; hermesNext: boolean }
  | { kind: "stopped" } // the dialog closed before an answer

interface SendOptions {
  connection: Connection
  sendTransaction: (transaction: VersionedTransaction, connection: Connection) => Promise<string>
  transaction: VersionedTransaction
  user: PublicKey
  lastValidBlockHeight: number
  signal?: AbortSignal
  onSigned?: (signature: string) => void // the wallet answered, or the chain showed it
  // The wallet's sign-only call and its name. With both, a wallet whose own send failed earlier in the visit signs
  // only, and Hermes sends.
  signTransaction?: (transaction: VersionedTransaction) => Promise<VersionedTransaction>
  walletName?: string
  // A transaction Hermes already sent itself: sent again each round until it lands or expires
  rebroadcast?: Uint8Array
  // The build's id (lib/api/usage.ts): a refusal in the network's test run is reported against it
  usageId?: string | null
  // Where to report how the send went: the flow, the route and the wallet app
  report?: SendReport
}

// False while Jito keeps failing for everyone: most swaps go the usual way then, so the dialogs don't promise Jito
export function jitoOn(): boolean {
  return sendPlan().jito === "on"
}

// The plan says this wallet app's own send keeps failing on this kind of screen: it signs only, and Hermes sends
function planSignsOnly(walletName: string | undefined): boolean {
  if (!walletName || walletName === MOBILE_WALLET_ADAPTER) return false
  const device = deviceClass()
  return sendPlan().signOnly.some((entry) => entry.wallet === walletName && entry.device === device)
}

// Errors a send step already reported, so how the send ended is reported once
const reported = new WeakSet<object>()
function markReported(err: unknown): void {
  if (err && typeof err === "object") reported.add(err)
}
const wasReported = (err: unknown) => Boolean(err && typeof err === "object" && reported.has(err))

// Wallets whose own send failed this visit. Hermes sends for them until the page reloads.
const walletSendFailed = new Set<string>()
// Wallets that failed to sign a swap for Jito this visit. They send their swaps themselves until the page reloads.
const signOnlyFailed = new Set<string>()

// The wallet that talks to Android wallet apps. Its answer can drop on the way back to the page.
const MOBILE_WALLET_ADAPTER = "Mobile Wallet Adapter"
// A swap goes to Jito alone at first. Not landed after this long, it goes the usual way too.
const JITO_ALONE_MS = 20_000
// After Jito couldn't be reached, swaps go the usual way for this long before Jito is tried again
const JITO_REST_MS = 60_000
let jitoDownUntil = 0

/**
 * Whether this wallet's swaps go through Jito: it can sign without sending, it isn't Mobile Wallet Adapter, and it
 * hasn't failed to sign a swap alone this visit. The dialogs say so.
 */
export function sendsThroughJito(walletName: string | undefined, canSignOnly: boolean): boolean {
  return canSignOnly && walletName !== MOBILE_WALLET_ADAPTER && !(walletName && signOnlyFailed.has(walletName))
}

// The network's test run refused a transaction before Hermes sent it
class NetworkRefusal extends Error {}

// The test run's error, worded the way the RPC words its own
function simulationReason(err: unknown): string {
  if (err === "BlockhashNotFound") return "Blockhash not found"
  const failed = (err as { InstructionError?: [number, unknown] } | null)?.InstructionError
  if (failed) {
    const [index, detail] = failed
    const custom = (detail as { Custom?: unknown } | null)?.Custom
    const what =
      typeof custom === "number" ? `custom program error: 0x${custom.toString(16)}` : typeof detail === "string" ? detail : JSON.stringify(detail)
    return `Error processing Instruction ${index}: ${what}`
  }
  return typeof err === "string" ? err : JSON.stringify(err)
}

/**
 * Send a transaction the wallet signed. A swap carrying Jito's marker gets the network's test run here (Jito skips
 * it), then goes to Jito's block engine. Anything else, or a swap while Jito can't be reached, goes through the app's
 * RPC with its test run. Resolves with the signature.
 */
export async function sendSigned(
  connection: Connection,
  signed: VersionedTransaction,
  usageId?: string | null,
  report?: SendReport
): Promise<string> {
  const raw = signed.serialize()
  // While Jito keeps failing for everyone (the send plan), most swaps skip it and 1 in probeEvery still tries it
  const plan = sendPlan()
  const skipJito = plan.jito === "probe" && Math.random() * plan.probeEvery >= 1
  if (!isJitoProtected(signed) || Date.now() < jitoDownUntil || skipJito) {
    try {
      const signature = await withFreshBlockhash(() => connection.sendRawTransaction(raw))
      noteSent(signature, "rpc")
      return signature
    } catch (err) {
      if (err instanceof SendTransactionError) {
        reportRefusal(usageId, slippageIn(err.logs) ? "slippage" : "other")
        reportStep(report, usageId, "end", "refused", { reason: refusal(err), via: "rpc" })
      } else {
        reportStep(report, usageId, "end", "send-failed", { reason: walletReason(err), via: "rpc" })
      }
      markReported(err)
      throw err
    }
  }
  const test = await withFreshBlockhash(async () => {
    const result = await connection.simulateTransaction(signed, { commitment: "confirmed" })
    if (result.value.err === "BlockhashNotFound") throw new BlockhashLag()
    return result
  }).catch((err) => {
    if (err instanceof BlockhashLag) return { value: { err: "BlockhashNotFound" as const, logs: null } }
    throw err
  })
  if (test.value.err) {
    console.warn("The network's test run refused the swap", test.value.err, test.value.logs)
    reportRefusal(usageId, slippageIn(test.value.logs) ? "slippage" : "other")
    const refused = new NetworkRefusal(simulationReason(test.value.err))
    reportStep(report, usageId, "end", "refused", { reason: refused.message, via: "jito" })
    markReported(refused)
    throw refused
  }
  try {
    const signature = await sendToJito(raw)
    noteSent(signature, "jito")
    reportStep(report, usageId, "jito", "accepted")
    return signature
  } catch (err) {
    console.warn("Jito couldn't take the swap, so it goes the usual way", err)
    reportStep(report, usageId, "jito", err instanceof JitoRefusal ? "refused" : "unreachable", { reason: walletReason(err) })
    jitoDownUntil = Date.now() + JITO_REST_MS
    try {
      const signature = await connection.sendRawTransaction(raw, { skipPreflight: true, maxRetries: 0 })
      noteSent(signature, "rpc")
      return signature
    } catch (sendErr) {
      reportStep(report, usageId, "end", "send-failed", { reason: walletReason(sendErr), via: "rpc" })
      markReported(sendErr)
      throw sendErr
    }
  }
}

// The browser's RPC can be a node behind the API's: a blockhash the API just read may not have reached it yet. Such a
// test run is tried again twice, 1.5 seconds apart, before it counts as refused. Nothing is sent by a refused one.
class BlockhashLag extends Error {}
const BLOCKHASH_TRIES = 3
const BLOCKHASH_WAIT_MS = 1_500
async function withFreshBlockhash<T>(run: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await run()
    } catch (err) {
      const lag = err instanceof BlockhashLag || (err instanceof SendTransactionError && /blockhash not found/i.test(err.transactionError.message))
      if (!lag || attempt >= BLOCKHASH_TRIES) throw err
      await new Promise((resolve) => setTimeout(resolve, BLOCKHASH_WAIT_MS))
    }
  }
}

/**
 * Sign several transactions at once (a pool update before a deposit, a split's parts), reporting a sign that failed
 * or was declined, as sendAndWatch does for one.
 */
export async function signAllReported<T>(signAll: (transactions: T[]) => Promise<T[]>, transactions: T[], report?: SendReport): Promise<T[]> {
  try {
    return await signAll(transactions)
  } catch (err) {
    const declined = isDeclined(err)
    reportStep(report, null, "end", declined ? "declined" : "sign-failed", { reason: declined ? null : walletReason(err) })
    throw err
  }
}

// Jupiter refused the swap for slippage: its minimum out would not be met (SlippageToleranceExceeded, 0x1771)
function slippageIn(logs: string[] | null | undefined): boolean {
  return (logs ?? []).some((line) => /^Program JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4 failed: custom program error: 0x1771/.test(line))
}

// Send a signed transaction again the way it went first, so a dropped copy doesn't strand it. A swap still waiting on
// Jito after JITO_ALONE_MS goes the usual way too. One that went the usual way first (the send plan skipped Jito, or
// Jito couldn't take it) stays off Jito.
function resend(connection: Connection, transaction: VersionedTransaction, raw: Uint8Array, sentAt: number, signature: string) {
  const usual = () => connection.sendRawTransaction(raw, { skipPreflight: true, maxRetries: 0 }).catch(() => {})
  if (!isJitoProtected(transaction) || Date.now() < jitoDownUntil || viaOf(signature) === "rpc") {
    void usual()
    return
  }
  sendToJito(raw).catch(() => {})
  if (Date.now() - sentAt > JITO_ALONE_MS) {
    noteSent(signature, "jito-rpc")
    void usual()
  }
}

// The short reason the network gave for refusing a transaction in its test run, without web3.js's log dump
function refusal(err: unknown): string {
  if (err instanceof NetworkRefusal) return err.message
  if (err instanceof SendTransactionError) {
    return (err.transactionError.message || "the network refused it").replace(/^Transaction simulation failed: /, "").replace(/\.$/, "")
  }
  return walletReason(err) ?? "it couldn't be sent"
}

// The wallet's error as the wallet gave it, with any detail it nests under it. Wallet adapters wrap the wallet's own
// error, so "Internal error" can carry a more specific message or data one or two levels down.
function walletReason(err: unknown): string | null {
  if (!err) return null
  const parts: string[] = []
  let current = err as { message?: unknown; data?: unknown; error?: unknown; cause?: unknown } | string | null | undefined
  for (let depth = 0; current && depth < 4; depth++) {
    const message = typeof current === "string" ? current : typeof current.message === "string" ? current.message : ""
    const data = typeof current === "object" && current.data != null ? (current.data as { message?: unknown } | string) : null
    const detail =
      typeof data === "string" ? data : data && typeof data.message === "string" ? data.message : data ? JSON.stringify(data).slice(0, 160) : ""
    for (const text of [message, detail]) {
      const clean = text.trim().replace(/\.$/, "")
      if (clean && !parts.some((part) => part.toLowerCase() === clean.toLowerCase())) parts.push(clean)
    }
    current = typeof current === "string" ? null : ((current.error ?? current.cause) as typeof current)
  }
  return parts.length ? parts.join(": ") : String(err)
}

// What to say when nothing landed and the reason is known: the reason itself, never a guess at whose fault it is.
// what: "the deposit" or "it". nothing: what didn't move, without a period. Null when the wallet never answered:
// each dialog says that its own way.
export function notSentText(outcome: Extract<SendOutcome, { kind: "expired" }>, what: string, nothing: string): string | null {
  const reason = outcome.reason ? outcome.reason.charAt(0).toUpperCase() + outcome.reason.slice(1) : null
  if (reason) return `${reason}. ${nothing}. Try again.`
  if (outcome.via === "hermes") return `${what.charAt(0).toUpperCase() + what.slice(1)} didn't land. ${nothing}. Try again.`
  return null
}

// How often the chain is read for the transaction: every second while it would normally land (a confirmation takes 1 to
// 2 seconds), so the dialog says so without waiting, then every 2.5 seconds
const POLL_MS = 2_500
const FAST_POLL_MS = 1_000
const FAST_FOR_MS = 30_000
// Blocks a blockhash stays valid. A wallet that refreshes the blockhash when it signs gets this many more.
const BLOCKHASH_LIFE = 150
// A block height this far from the transaction's own is the RPC's mistake, not the chain's. Then time decides.
const PLAUSIBLE_BLOCKS = 10_000
const FALLBACK_MS = 4 * 60_000
// 150 blocks take at least a minute, so nothing Hermes built can expire sooner. Whatever the RPC says, the wait lasts
// at least this long.
const MIN_WAIT_MS = 60_000

// The chain's block height. Read through getEpochInfo: publicnode (Oct 2026) answers getBlockHeight with the slot,
// about 22 million higher, which made every transaction look long expired.
async function blockHeight(connection: Connection): Promise<number> {
  return (await connection.getEpochInfo("confirmed")).blockHeight ?? Number.NaN
}
// After this long without the wallet's answer, a dialog says what it is waiting for
const SLOW_WALLET_MS = 20_000

// True once the wallet has kept the user waiting a while
export function useSlowWallet(waiting: boolean): boolean {
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    setSlow(false)
    if (!waiting) return
    const timer = setTimeout(() => setSlow(true), SLOW_WALLET_MS)
    return () => clearTimeout(timer)
  }, [waiting])
  return slow
}

// Codes wallets use when the user says no: 4001 (browser wallets), -3 (Mobile Wallet Adapter: not signed), and Mobile
// Wallet Adapter's cancelled association (the wallet was closed before it opened the request)
const DECLINED_CODES = new Set<unknown>([4001, -3, "ERROR_ASSOCIATION_CANCELLED"])

// The wallet said no, as opposed to losing its connection to the page. Wallet adapters wrap the wallet's own error,
// sometimes twice, so the whole chain is read.
export function isDeclined(err: unknown): boolean {
  let current = err as { code?: unknown; message?: unknown; error?: unknown; cause?: unknown } | null | undefined
  for (let depth = 0; current && depth < 4; depth++) {
    if (DECLINED_CODES.has(current.code)) return true
    const message = typeof current === "string" ? current : typeof current.message === "string" ? current.message : ""
    if (/reject|declin|denied|not signed|cancell?ed by (the )?user|user cancell?ed/i.test(message)) return true
    current = (current.error ?? current.cause) as typeof current
  }
  return false
}

const BASE58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"

// Base58, the way the RPC writes instruction data
function base58(bytes: Uint8Array): string {
  const digits: number[] = []
  for (const byte of bytes) {
    let carry = byte
    for (let j = 0; j < digits.length; j++) {
      carry += digits[j] * 256
      digits[j] = carry % 58
      carry = Math.floor(carry / 58)
    }
    while (carry > 0) {
      digits.push(carry % 58)
      carry = Math.floor(carry / 58)
    }
  }
  let zeros = 0
  while (zeros < bytes.length && bytes[zeros] === 0) zeros++
  return "1".repeat(zeros) + digits.reverse().map((digit) => BASE58[digit]).join("")
}

// Each instruction as its program and data, leaving out compute budget, which a wallet may change
function fingerprint(programs: string[], instructions: { programIdIndex: number; data: string }[]): string[] {
  const budget = ComputeBudgetProgram.programId.toBase58()
  return instructions.map((ix) => `${programs[ix.programIdIndex]}:${ix.data}`).filter((entry) => !entry.startsWith(`${budget}:`))
}

// Wait, but wake as soon as the page is back in view (the user returning from the wallet), the wallet answers, or
// the wait is stopped
function pause(ms: number, signal: AbortSignal | undefined, onWake: (wake: () => void) => void): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer)
      document.removeEventListener("visibilitychange", onVisible)
      signal?.removeEventListener("abort", done)
      resolve()
    }
    onWake(done)
    const onVisible = () => {
      if (document.visibilityState === "visible") done()
    }
    const timer = setTimeout(done, ms)
    document.addEventListener("visibilitychange", onVisible)
    signal?.addEventListener("abort", done)
  })
}

// Whether a landed transaction is this one: the same blockhash, or every one of its instructions. Read raw, so a
// version 1 transaction (some wallets send them) reads like any other. null: not readable yet. A public RPC is
// several nodes, and the one asked may not have the transaction another just listed.
async function isThisTransaction(connection: Connection, signature: string, transaction: VersionedTransaction): Promise<boolean | null> {
  const response = await fetch(connection.rpcEndpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "getTransaction",
      params: [signature, { encoding: "json", maxSupportedTransactionVersion: 1, commitment: "confirmed" }],
    }),
  })
  const message = (await response.json())?.result?.transaction?.message
  if (!message) return null
  if (message.recentBlockhash === transaction.message.recentBlockhash) return true
  const ours = fingerprint(
    transaction.message.staticAccountKeys.map((key) => key.toBase58()),
    transaction.message.compiledInstructions.map((ix) => ({ programIdIndex: ix.programIdIndex, data: base58(ix.data) }))
  )
  const landed = new Set(fingerprint(message.accountKeys ?? [], message.instructions ?? []))
  return ours.length > 0 && ours.every((entry) => landed.has(entry))
}

export async function sendAndWatch({
  connection,
  sendTransaction,
  transaction,
  user,
  lastValidBlockHeight,
  signal,
  onSigned,
  signTransaction,
  walletName,
  rebroadcast,
  usageId,
  report,
}: SendOptions): Promise<SendOutcome> {
  // The wallet opens first: a phone opens it only right after the tap
  const started = Date.now()
  let walletSignature: string | null = null
  let walletError: unknown = null
  // An answer that arrives mid-round skips the next pause. One that arrives during a pause ends it.
  let answered = false
  let wake = () => {}
  // A swap carrying Jito's marker is signed only and sent through Jito, unless the wallet answers through Mobile Wallet
  // Adapter or failed to sign one earlier in the visit
  const jito = isJitoProtected(transaction) && sendsThroughJito(walletName, Boolean(signTransaction))
  // A wallet whose own send failed earlier in the visit signs only, and Hermes sends
  const via: "wallet" | "hermes" =
    signTransaction && (jito || (walletName && (walletSendFailed.has(walletName) || planSignsOnly(walletName)))) ? "hermes" : "wallet"
  // Reports carry the wallet app's name
  const reportTo = report ? { ...report, wallet: report.wallet ?? walletName ?? null } : undefined
  // How the send ended, reported once: the result, the reason and the path
  const end = (outcome: SendOutcome, result: string, reason: string | null = null, sentBy: string | null = null): SendOutcome => {
    if (!wasReported(walletError)) {
      reportStep(reportTo, usageId, "end", result, { reason, via: viaOf(sentBy) ?? (via === "wallet" && !rebroadcast ? "wallet" : null) })
    }
    return outcome
  }
  // The signed bytes. Hermes sends them again each round once the first send went out.
  let raw: Uint8Array | null = null
  let sentAt = started
  const send =
    via === "hermes"
      ? async () => {
          let signed: VersionedTransaction
          try {
            signed = await signTransaction!(transaction)
          } catch (err) {
            // A wallet that can't sign a swap alone sends its swaps itself from now on
            if (jito && walletName && !isDeclined(err)) signOnlyFailed.add(walletName)
            throw err
          }
          raw = signed.serialize()
          sentAt = Date.now()
          // The first send keeps the network's test run, so a transaction that would fail never goes out
          return sendSigned(connection, signed, usageId, reportTo)
        }
      : async () => {
          let signature: string
          try {
            signature = await sendTransaction(transaction, connection)
          } catch (err) {
            // The wallet's own send, for the plan: which wallet apps fail to send, and on which screens
            if (!rebroadcast) {
              const declined = isDeclined(err)
              reportStep(reportTo, usageId, "wallet-send", declined ? "declined" : "failed", { reason: declined ? null : walletReason(err) })
            }
            throw err
          }
          if (rebroadcast) raw = rebroadcast
          else {
            noteSent(signature, "wallet")
            reportStep(reportTo, usageId, "wallet-send", "sent", { via: "wallet" })
          }
          return signature
        }
  // When the transaction went out: Hermes's send or the wallet's answer. The time from here to seeing it land is
  // reported with the signature, so Hermes can set its fees from how its swaps land (Engine IV).
  let wentOutAt: number | null = null
  const landedNow = (signature: string, err: unknown): SendOutcome => {
    if (wentOutAt !== null && signature === walletSignature) noteLanded(signature, Date.now() - wentOutAt)
    const failed = err !== null && err !== undefined
    return end({ kind: "landed", signature, failed }, failed ? "failed" : "landed", failed ? simulationReason(err) : null, signature)
  }
  send().then(
    (signature) => {
      wentOutAt = Date.now()
      walletSignature = signature
      onSigned?.(signature)
      answered = true
      wake()
    },
    (err) => {
      walletError = err
      answered = true
      wake()
    }
  )

  // The chain's slot as the wallet opens. The transaction can't land before it, whatever the phone's clock says.
  const startSlot = connection.getSlot("confirmed").catch(() => null)
  // Hermes's blockhash, and one more lifetime in case the wallet refreshed it
  const deadline = lastValidBlockHeight + BLOCKHASH_LIFE
  const checked = new Set<string>()
  const statusOf = async (signature: string) =>
    (await connection.getSignatureStatuses([signature], { searchTransactionHistory: true })).value[0]

  while (!signal?.aborted) {
    if (walletError && isDeclined(walletError)) return end({ kind: "declined" }, "declined")
    // Hermes's own send was refused in the network's test run, or the wallet failed to sign: nothing went out
    if (via === "hermes" && walletError && (!raw || walletError instanceof SendTransactionError || walletError instanceof NetworkRefusal)) {
      console.warn("The transaction couldn't be signed or sent", walletError)
      const outcome: SendOutcome = { kind: "expired", reason: refusal(walletError), via, hermesNext: !(walletName && signOnlyFailed.has(walletName)) }
      return end(outcome, raw ? "refused" : "sign-failed", outcome.reason)
    }
    try {
      // The wallet answered: follow its signature
      if (walletSignature) {
        const status = await statusOf(walletSignature)
        if (status?.confirmationStatus === "confirmed" || status?.confirmationStatus === "finalized") {
          return landedNow(walletSignature, status.err)
        }
      } else {
        // No answer: look for it among the wallet's transactions since the wallet opened
        const since = await startSlot
        const recent = await connection.getSignaturesForAddress(user, { limit: 10 }, "confirmed")
        for (const entry of recent) {
          if (checked.has(entry.signature)) continue
          if (since !== null && entry.slot < since - 10) continue
          const match = await isThisTransaction(connection, entry.signature, transaction)
          if (match) {
            onSigned?.(entry.signature)
            return landedNow(entry.signature, entry.err)
          }
          // Only a completed read rules a transaction out. One that failed or wasn't there yet is read again next round.
          if (match === false) checked.add(entry.signature)
        }
      }
      // Past the deadline: a last look for the wallet's signature, then nothing more can land. A height reading that
      // makes no sense next to the transaction's own falls back to time, so a bad RPC can't end the wait early.
      const waited = Date.now() - started
      const height = await blockHeight(connection)
      const past =
        waited > MIN_WAIT_MS && (Math.abs(height - lastValidBlockHeight) < PLAUSIBLE_BLOCKS ? height > deadline : waited > FALLBACK_MS)
      if (past) {
        if (walletSignature) {
          const status = await statusOf(walletSignature)
          if (status?.confirmationStatus === "confirmed" || status?.confirmationStatus === "finalized") {
            return landedNow(walletSignature, status.err)
          }
        }
        const reason = walletReason(walletError)
        // The whole error, for anyone reading the console: wallets put their detail in different places
        if (walletError) console.warn("The wallet's send failed", walletError)
        // The wallet's own send failed: from now on it signs and Hermes sends
        if (via === "wallet" && reason && walletName && signTransaction) walletSendFailed.add(walletName)
        const outcome: SendOutcome = { kind: "expired", reason, via, hermesNext: Boolean(walletName && walletSendFailed.has(walletName)) }
        if (walletError) return end(outcome, via === "wallet" ? "wallet-failed" : "send-failed", reason)
        return end(outcome, walletSignature ? "not-landed" : "no-answer", null, walletSignature)
      }
      // Not landed yet: Hermes sends its signed transaction again, so a dropped copy doesn't strand it
      if (raw && walletSignature) resend(connection, transaction, raw, sentAt, walletSignature)
    } catch (err) {
      // A failed read is not an answer. Try again on the next round.
      console.warn("Could not check the transaction yet", err)
    }
    if (answered) {
      answered = false
      continue
    }
    await pause(Date.now() - started < FAST_FOR_MS ? FAST_POLL_MS : POLL_MS, signal, (done) => {
      wake = done
    })
  }
  return { kind: "stopped" }
}
