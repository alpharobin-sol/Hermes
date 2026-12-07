"use client"

import { useId } from "react"
import Link from "next/link"
import { AlertCircle, Check, ExternalLink, Loader2, X } from "lucide-react"

import { cn } from "@/lib/utils"
import { explorerTxUrl } from "@/lib/network"

// The signatures a review asks for and where each one stands, shared by Reroute, Pay with and Withdraw: the list of
// signatures, the note when a build changes their number, and what is true after a later step stops. Kept free of wallet
// hooks, so the fixtures page renders them as they are (app/(app)/app/review-fixtures). The dialogs pass in what the
// quote, the build and each finish said; nothing here decides how a transaction is built or sent.

export type Leg = "withdraw" | "swap" | "deposit"
export type StepState = "waiting" | "building" | "wallet" | "confirming" | "confirmed" | "declined" | "failed"

export interface ApprovalStep {
  legs: Leg[] // what this signature carries, in order
  state: StepState
  signature?: string | null // a confirmed step's transaction
}

// Where a flow stands: the step in hand (from 1) and what is happening to it. "ready": built or quoted, not yet in the
// wallet. "done": every step confirmed.
export type Phase = "ready" | "building" | "wallet" | "confirming" | "declined" | "failed" | "done"

const LEG_WORD: Record<Leg, string> = { withdraw: "withdraw", swap: "swap", deposit: "deposit" }
const LEG_NOUN: Record<Leg, string> = { withdraw: "the withdrawal", swap: "the swap", deposit: "the deposit" }

const listText = (words: string[]) =>
  words.length < 2 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`
const capital = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`

// Up to 4 decimals, the way the dialogs show amounts
export const amountText = (value: string | number, digits = 4) =>
  Number(value).toLocaleString(undefined, { maximumFractionDigits: digits })

// "Withdraw and swap", "Withdraw, swap and deposit"
export const legsText = (legs: Leg[]) => capital(listText(legs.map((leg) => LEG_WORD[leg])))

export const signaturesText = (count: number) => `${count} signature${count === 1 ? "" : "s"}`

const sameLegs = (a: Leg[], b: Leg[]) => a.length === b.length && a.every((leg, i) => leg === b[i])

// Why the number of signatures changed, when the groups say: legs that now share one transaction, or legs that no
// longer fit one. Null when the groups don't tell.
export function changeReason(from: Leg[][], to: Leg[][]): string | null {
  if (to.length < from.length) {
    const joined = to.find((group) => group.length > 1 && !from.some((old) => sameLegs(old, group)))
    return joined ? `${capital(listText(joined.map((leg) => LEG_NOUN[leg])))} fit one transaction.` : null
  }
  if (to.length > from.length) {
    const split = from.find((group) => group.length > 1 && !to.some((now) => sameLegs(now, group)))
    return split ? `${capital(listText(split.map((leg) => LEG_NOUN[leg])))} didn't fit one transaction, so each takes its own signature.` : null
  }
  return null
}

// The groups once some are known (signed, or just built): the rest of the legs split to make up `total`, one leg a
// signature where there is room, else the remaining legs together
export function groupsAfter(legs: Leg[], known: Leg[][], total: number): Leg[][] {
  const rest = legs.slice(known.reduce((count, group) => count + group.length, 0))
  const left = total - known.length
  if (left <= 0 || rest.length === 0) return known
  if (left >= rest.length) return [...known, ...rest.map((leg) => [leg])]
  return [...known, ...rest.slice(0, left - 1).map((leg) => [leg]), rest.slice(left - 1)]
}

// Each signature's state: the ones before the step in hand confirmed, the one in hand as the phase says, the rest waiting
export function stepStates(groups: Leg[][], at: { step: number; phase: Phase }, signatures: (string | null | undefined)[] = []): ApprovalStep[] {
  return groups.map((legs, i) => {
    const step = i + 1
    if (at.phase === "done" || step < at.step) return { legs, state: "confirmed", signature: signatures[i] ?? null }
    if (step > at.step || at.phase === "ready") return { legs, state: "waiting" }
    return { legs, state: at.phase }
  })
}

const STATE_WORDS: Record<StepState, string> = {
  waiting: "Waiting",
  building: "Building",
  wallet: "In your wallet",
  confirming: "Confirming",
  confirmed: "Confirmed",
  declined: "Declined",
  failed: "Failed",
}

const STATE_TONES: Record<StepState, string> = {
  waiting: "text-muted-foreground",
  building: "text-muted-foreground",
  wallet: "font-medium text-foreground",
  confirming: "font-medium text-foreground",
  confirmed: "font-medium text-teal",
  declined: "font-medium text-destructive",
  failed: "font-medium text-destructive",
}

function Marker({ step, state }: { step: number; state: StepState }) {
  const busy = state === "building" || state === "wallet" || state === "confirming"
  const stopped = state === "declined" || state === "failed"
  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid size-6 shrink-0 place-items-center rounded-full border text-micro font-semibold",
        state === "confirmed"
          ? "border-teal-line bg-teal-surface text-teal"
          : stopped
            ? "border-destructive-line bg-destructive-surface text-destructive"
            : busy
              ? "border-foreground/30 text-foreground"
              : "border-border text-muted-foreground"
      )}
    >
      {state === "confirmed" ? (
        <Check className="size-3.5" strokeWidth={2.5} />
      ) : stopped ? (
        <X className="size-3.5" strokeWidth={2.5} />
      ) : busy ? (
        <Loader2 className="size-3.5 animate-spin" />
      ) : (
        step
      )}
    </span>
  )
}

function SolscanLink({ signature, className }: { signature: string; className?: string }) {
  return (
    <a
      href={explorerTxUrl(signature)}
      target="_blank"
      rel="noopener noreferrer"
      className={cn("inline-flex items-center gap-1 text-muted-foreground underline-offset-2 hover:text-teal hover:underline", className)}
    >
      View on Solscan <ExternalLink className="size-3" aria-hidden="true" />
    </a>
  )
}

/**
 * The signatures in order, what each carries and where it stands, in words as well as marks. `details` names what a
 * leg moves ("SOL out of Kamino Lend SOL"). The count is the build's once there is one, the quote's before.
 */
export function ApprovalSteps({
  steps,
  details,
  note,
  className,
}: {
  steps: ApprovalStep[]
  details?: Partial<Record<Leg, string>>
  note?: string
  className?: string
}) {
  const id = useId()
  // After a step stops, the ones after it haven't started; until then they are waiting their turn
  const stopped = steps.some((step) => step.state === "declined" || step.state === "failed")
  return (
    <div className={cn("flex flex-col gap-2", className)} data-approvals={steps.length}>
      <p id={id} className="m-0 flex items-baseline justify-between gap-4 text-small">
        <span className="text-muted-foreground">Wallet approvals</span>
        <span className="font-medium">{steps.length}</span>
      </p>
      <ol aria-labelledby={id} aria-live="polite" className="m-0 flex list-none flex-col gap-1.5 p-0">
        {steps.map((step, i) => (
          <li
            key={i}
            data-step={i + 1}
            data-state={step.state}
            className="flex items-start gap-3 rounded-row border border-hairline bg-background px-3 py-2.5"
          >
            <Marker step={i + 1} state={step.state} />
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <div className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 text-small font-semibold">
                  <span className="sr-only">Signature {i + 1}: </span>
                  <span data-label>{legsText(step.legs)}</span>
                </span>
                <span data-word className={cn("shrink-0 text-small", STATE_TONES[step.state])}>
                  {step.state === "waiting" && stopped ? "Not started" : STATE_WORDS[step.state]}
                </span>
              </div>
              {details &&
                step.legs.map((leg) =>
                  details[leg] ? (
                    <span key={leg} className="text-micro text-muted-foreground">
                      {details[leg]}
                    </span>
                  ) : null
                )}
              {step.state === "confirmed" && step.signature && <SolscanLink signature={step.signature} className="self-start text-micro" />}
            </div>
          </li>
        ))}
      </ol>
      {note && <p className="m-0 text-micro text-muted-foreground">{note}</p>}
    </div>
  )
}

/**
 * A build whose number of signatures differs from what was shown before it (the quote's, or the plan after step 1), shown
 * before the wallet opens: from how many to how many, why when the groups say, and the one-time rent and Jito tip that
 * now apply. The dialog holds the wallet back until the person signs again.
 */
export function ChangeNote({
  since,
  from,
  to,
  rent,
  tipSol,
}: {
  since: string // "the quote", "step 1"
  from: Leg[][]
  to: Leg[][]
  rent?: string | null // "0.0124 SOL", or when it is paid later, how it will be shown
  tipSol?: number | null
}) {
  const reason = changeReason(from, to)
  return (
    <div role="status" data-change-note className="flex flex-col gap-2 rounded-row border border-frame bg-secondary px-3.5 py-3 text-small">
      <p className="m-0 font-semibold">Changed since {since}</p>
      <p className="m-0">
        From {signaturesText(from.length)} to {to.length}.{reason && ` ${reason}`}
      </p>
      {(rent || (tipSol ?? 0) > 0) && (
        <dl className="m-0 flex flex-col gap-1">
          {rent && (
            <div className="flex justify-between gap-4" data-rent>
              <dt className="shrink-0 text-muted-foreground">One-time account rent</dt>
              <dd className="m-0 text-right font-medium">{rent}</dd>
            </div>
          )}
          {tipSol ? (
            <div className="flex justify-between gap-4" data-tip>
              <dt className="shrink-0 text-muted-foreground">Jito tip</dt>
              <dd className="m-0 text-right font-medium">{tipSol.toLocaleString(undefined, { maximumSignificantDigits: 2 })} SOL</dd>
            </div>
          ) : null}
        </dl>
      )}
      <p className="m-0 text-muted-foreground">Nothing is signed yet. Your wallet opens when you sign.</p>
    </div>
  )
}

/**
 * A later step declined in the wallet or failed: the steps that did confirm, with their transactions, the token now in
 * the wallet, and the two ways on. Funds are never described as lost, and nothing is retried unless the person asks.
 */
export function PartWay({
  step,
  total,
  kind,
  reason,
  done,
  wallet,
  later,
}: {
  step: number // the step that stopped
  total: number
  kind: "declined" | "failed"
  reason?: string | null // a failure's own words
  done: { legs: Leg[]; signature: string | null }[] // the confirmed steps, in order from step 1
  wallet: { amount: string | number; token: string; approx: boolean }
  later: React.ReactNode // how to use what waits in the wallet another time
}) {
  return (
    <div data-part-way className="flex flex-col gap-3 rounded-row border border-frame bg-secondary px-3.5 py-3 text-small" aria-live="polite">
      <div className="flex items-start gap-2.5">
        <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="m-0 font-semibold text-destructive">
            {kind === "declined"
              ? `You declined step ${step} of ${total} in your wallet. Nothing from step ${step} was sent.`
              : `Step ${step} of ${total} didn't go through.`}
          </p>
          {kind === "failed" && reason && <p className="m-0 select-text text-muted-foreground">{reason}</p>}
        </div>
      </div>

      <div className="flex flex-col gap-1">
        <p className="label-caps m-0">Done</p>
        <ul className="m-0 flex list-none flex-col gap-1 p-0" data-done>
          {done.map((item, i) => (
            <li key={i} className="flex flex-wrap items-baseline gap-x-2">
              <span>
                Step {i + 1}, {listText(item.legs.map((leg) => LEG_WORD[leg]))}: confirmed.
              </span>
              {item.signature && <SolscanLink signature={item.signature} />}
            </li>
          ))}
        </ul>
      </div>

      <div className="flex flex-col gap-1">
        <p className="label-caps m-0">In your wallet now</p>
        <p className="m-0 font-semibold" data-wallet>
          {wallet.approx ? "About " : ""}
          {amountText(wallet.amount)} {wallet.token}
        </p>
      </div>

      <div className="flex flex-col gap-1">
        <p className="label-caps m-0">What you can do</p>
        <ul className="m-0 flex list-disc flex-col gap-1 pl-4">
          <li>Try step {step} again. Hermes builds a fresh transaction and your wallet asks once more.</li>
          <li>{later}</li>
        </ul>
        <p className="m-0 text-muted-foreground">Nothing happens until you choose.</p>
      </div>
    </div>
  )
}

// The other way on: what waits in the wallet stays there, to deposit from the app another time. "keep": a withdrawal's
// payout, which is already where the person asked it to go, only in the route's own token.
export function LaterText({ token, keep = false }: { token: string; keep?: boolean }) {
  const app = (
    <Link href="/app" className="underline underline-offset-2 hover:text-teal">
      the app
    </Link>
  )
  return keep ? (
    <>
      Or keep the {token} in your wallet. You can deposit it again from {app} at any time.
    </>
  ) : (
    <>
      Or leave the {token} in your wallet and deposit it later from {app}.
    </>
  )
}
