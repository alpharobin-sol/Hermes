"use client"

import type React from "react"

import type { YieldRoute } from "@/lib/api/yield-api"
import { RouteLogo } from "@/components/route-logo"
import { typeLabel } from "./rate-board"
import { Notice, Row, SeamArrow } from "./deposit-dialog"
import { QuoteStatus, ReviewTerms, type QuoteState } from "./review-terms"
import { ApprovalSteps, ChangeNote, LaterText, PartWay, stepStates, type Leg } from "./approval-steps"

// Made-up routes, quotes, builds and transactions, labelled as such on screen. Nothing here reaches a wallet, the API or
// the chain: the transaction links point at made-up signatures. Each frame is one moment of a review, built from the
// same parts as the live dialogs (deposit-dialog, pay-dialog, move-dialog, withdraw-dialog).
const NOW = Date.now()

const STAKING: YieldRoute = {
  id: "fixture-staking",
  protocol: "fixture",
  name: "Example Stake Pool",
  category: "liquid-staking",
  token: "SOL",
  receipt: "exSOL",
  apy: 0.0712,
  tvl: 410_000_000,
  risk: "low",
  safety: { score: 91, parts: [] },
  website: "https://example.com",
  source: "Fixture",
  updatedAt: new Date(NOW).toISOString(),
  deposit: "beta",
  depositCap: 50,
  exitCost: 0.0011,
  payWith: { steps: 1, solReserve: 0.01 },
}

const LENDING: YieldRoute = {
  ...STAKING,
  id: "fixture-lending",
  name: "Example Lending Reserve",
  category: "lending",
  token: "USDC",
  receipt: null,
  apy: 0.0644,
  safety: { score: 84, parts: [] },
  depositCap: 5_000,
  exitCost: 0,
  utilization: 0.71,
  withdrawable: 0.29,
  payWith: { steps: 2, solReserve: 0.012 },
}

// A position paid for in another token, where the swap and the deposit can share one transaction
const POSITION: YieldRoute = {
  ...LENDING,
  id: "project0-usdc",
  protocol: "project0",
  name: "Project 0 USDC",
  apy: 0.0702,
  safety: { score: 82, parts: [] },
  payWith: { steps: 1, solReserve: 0.012 },
}

// Made-up transactions: each link opens Solscan on a signature that doesn't exist
const SIG_1 = "fixture-step-1-made-up-signature"
const SIG_2 = "fixture-step-2-made-up-signature"

// Kamino Lend SOL to Kamino Lend USDC: a withdrawal, one swap and a deposit, the three-signature reroute from #124
const KAMINO_LEGS: Record<Leg, string> = {
  withdraw: "SOL out of Kamino Lend SOL",
  swap: "SOL to USDC on Jupiter",
  deposit: "USDC into Kamino Lend USDC",
}
const THREE: Leg[][] = [["withdraw"], ["swap"], ["deposit"]]
const TWO_FUSED: Leg[][] = [["withdraw", "swap"], ["deposit"]]

const PAY_LEGS: Partial<Record<Leg, string>> = { swap: "SOL to USDC on Jupiter", deposit: "USDC into Project 0" }
const WITHDRAW_LEGS: Partial<Record<Leg, string>> = { withdraw: "SOL out of Kamino Lend", swap: "SOL to USDC on Jupiter" }

const noop = () => {}

function Frame({
  id,
  title,
  caption,
  logo,
  heading,
  sub,
  children,
}: {
  id: string
  title: string
  caption: string
  logo: { id: string; name: string }
  heading: string
  sub: string
  children: React.ReactNode
}) {
  return (
    <section aria-labelledby={`${id}-title`} data-fixture={id} className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-col gap-1">
        <span className="eyebrow" data-made-up>
          Made-up data
        </span>
        <h2 id={`${id}-title`} className="text-title font-semibold">
          {title}
        </h2>
        <p className="text-small text-muted-foreground">{caption}</p>
      </div>
      <div className="rounded-card border border-gilt bg-card p-1 shadow-dialog">
        <div className="plaque-inner">
          <div className="flex items-start gap-3 border-b border-hairline p-5 pb-3.5">
            <RouteLogo routeId={logo.id} name={logo.name} className="size-11 text-lead" />
            <div className="flex min-w-0 flex-col gap-0.5">
              <p className="text-heading font-semibold">{heading}</p>
              <p className="text-small text-muted-foreground">{sub}</p>
            </div>
          </div>
          <div className="flex flex-col gap-4 p-5">{children}</div>
        </div>
      </div>
    </section>
  )
}

function Amounts({ pay, receive, failed, payLabel = "You pay", receiveLabel = "You receive", note }: {
  pay: string
  receive: string | null
  failed?: boolean
  payLabel?: string
  receiveLabel?: string
  note?: string
}) {
  return (
    <div className="flex flex-col">
      <div className="flex flex-col gap-1 rounded-field border border-border bg-background px-4 py-3.5">
        <span className="label-caps text-micro">{payLabel}</span>
        <span className="text-heading font-semibold">{pay}</span>
      </div>
      <SeamArrow />
      <div className="flex flex-col gap-1 rounded-field border border-gilt bg-accent px-4 py-3.5">
        <span className="label-caps text-micro">{receiveLabel}</span>
        {receive ? (
          <span className="text-heading font-semibold text-teal">{receive}</span>
        ) : (
          <span className={failed ? "text-body font-medium text-destructive" : "text-body text-muted-foreground"}>{failed ? "No quote" : "Getting a quote"}</span>
        )}
        {note && <span className="text-small text-muted-foreground">{note}</span>}
      </div>
    </div>
  )
}

const ready = (secondsOld: number, staleAfter: number): QuoteState => ({ kind: "ready", at: NOW - secondsOld * 1000, staleAfter })

// The reroute's header and figures, as the Reroute dialog shows them for Kamino Lend SOL to Kamino Lend USDC
const REROUTE = {
  logo: { id: "kamino-sol", name: "Kamino Lend" },
  heading: "Reroute from Kamino Lend",
  sub: "2.5 SOL in Kamino Lend · 5.12% APY",
}

function RerouteFigures({ tip = 0.0001 }: { tip?: number }) {
  return (
    <>
      <div className="flex flex-col gap-1 rounded-field border border-border bg-background px-4 py-3.5">
        <span className="label-caps text-micro">Amount</span>
        <span className="text-heading font-semibold">2.5 SOL</span>
      </div>
      <dl className="m-0 flex flex-col gap-2 text-small">
        <Row label="You get">≈ 412.37 USDC in Kamino Lend USDC</Row>
        <Row label="APY">
          5.12% → <span className="text-teal">7.84%</span>
        </Row>
        <Row label="Cost to reroute">0.09% (0.0023 SOL)</Row>
        <Row label="A year at today's rates">0.068 SOL more</Row>
        <Row label="Jito tip">{tip} SOL</Row>
      </dl>
    </>
  )
}

const CROSS_NOTE = (
  <Notice tone="plain">This swaps your SOL for USDC. From then on, what you hold moves with USDC&apos;s price.</Notice>
)

const PAY_PROJECT0 = {
  logo: { id: POSITION.id, name: POSITION.name },
  heading: `Deposit into ${POSITION.name}`,
  sub: `${typeLabel(POSITION)} · paid with SOL`,
}

const WITHDRAW = {
  logo: { id: "kamino-sol", name: "Kamino Lend" },
  heading: "Withdraw from Kamino Lend",
  sub: "2.5 SOL in Kamino Lend",
}

export function ReviewFixtures() {
  return (
    <div className="app-frame flex flex-col gap-8 pb-16 pt-8">
      <div className="flex max-w-2xl flex-col gap-2">
        <span className="eyebrow">Fixtures · made-up data</span>
        <h1 className="text-display-sm font-semibold">Review states</h1>
        <p className="text-body text-muted-foreground">
          Deposits, Pay with, withdrawals and reroutes with invented routes, quotes, builds and transactions, built from the
          same parts as the live dialogs. One, two and three wallet approvals, a build that changes the count, and a later
          step declined after an earlier one confirmed. Nothing here connects to a wallet, the API or the chain, and every
          Solscan link points at a made-up signature. Production builds don&apos;t serve this page.
        </p>
      </div>

      <div className="grid max-w-[952px] gap-8 md:grid-cols-2">
        <Frame
          id="one-approval-deposit"
          title="One approval, a direct deposit"
          caption="The deposit dialog: one wallet approval signs it."
          logo={{ id: STAKING.id, name: STAKING.name }}
          heading={`Deposit into ${STAKING.name}`}
          sub={typeLabel(STAKING)}
        >
          <Amounts pay="10 SOL" receive="≈ 9.2481 exSOL" payLabel="You deposit" />
          <QuoteStatus state={ready(4, 120_000)} stale={false} seconds={4} onRefresh={noop} />
          <dl className="m-0 flex flex-col gap-2 text-small">
            <Row label="Rate">Example Stake Pool rate, no slippage</Row>
          </dl>
          <ReviewTerms route={STAKING} approvals={1} approvalsNote="One approval in your wallet signs every transaction this deposit needs." />
          <button type="button" className="btn-primary pill-44 w-full text-body">
            Confirm deposit
          </button>
        </Frame>

        <Frame
          id="one-approval"
          title="One approval, withdraw and swap together"
          caption="Withdraw from Kamino Lend into USDC: the withdrawal and the swap fit one transaction."
          {...WITHDRAW}
        >
          <Amounts
            pay="2.5 SOL"
            payLabel="You withdraw"
            receive="≈ 412.37 USDC"
            receiveLabel="You get"
            note="Withdraws 2.5 SOL from Kamino Lend and swaps it on Jupiter, in one transaction."
          />
          <dl className="m-0 flex flex-col gap-2 text-small">
            <Row label="Withdraw">Kamino Lend</Row>
            <Row label="Swap">Jupiter via Example AMM</Row>
            <Row label="Cost to swap">0.08%</Row>
            <Row label="Minimum received">410.31 USDC</Row>
            <Row label="Jito tip">0.0001 SOL</Row>
            <Row label="Stays in your wallet">0.0001 SOL</Row>
          </dl>
          <ApprovalSteps steps={stepStates([["withdraw", "swap"]], { step: 1, phase: "ready" })} details={WITHDRAW_LEGS} />
          <button type="button" className="btn-primary pill-44 w-full text-body">
            Withdraw
          </button>
        </Frame>

        <Frame
          id="two-approvals"
          title="Two approvals"
          caption="Paid with SOL into a USDC reserve: the swap, then the deposit."
          logo={{ id: LENDING.id, name: LENDING.name }}
          heading={`Deposit into ${LENDING.name}`}
          sub={`${typeLabel(LENDING)} · paid with SOL`}
        >
          <Amounts pay="6.42 SOL" receive="≈ 1,000 USDC in Example Lending" />
          <QuoteStatus state={ready(9, 30_000)} stale={false} seconds={9} onRefresh={noop} />
          <dl className="m-0 flex flex-col gap-2 text-small">
            <Row label="Swap">Jupiter via Example AMM</Row>
            <Row label="Swap minimum">995.12 USDC</Row>
            <Row label="Price impact">0.04%</Row>
            <Row label="Slippage">0.50%</Row>
            <Row label="Rate">Variable, set by borrowing demand</Row>
          </dl>
          <ReviewTerms route={LENDING} networkNote="Solana's fee and a priority fee for each step, shown in your wallet." />
          <ApprovalSteps
            steps={stepStates([["swap"], ["deposit"]], { step: 1, phase: "ready" })}
            details={{ swap: "SOL to USDC on Jupiter", deposit: "USDC into Example Lending Reserve" }}
            note="The swap first. Once it lands, Hermes builds the deposit and your wallet asks again."
          />
          <button type="button" className="btn-primary pill-44 w-full text-body">
            Swap and deposit
          </button>
        </Frame>

        <Frame
          id="three-approvals"
          title="Three approvals"
          caption="Reroute Kamino Lend SOL to Kamino Lend USDC: withdraw, swap, deposit, one signature each."
          {...REROUTE}
        >
          <RerouteFigures />
          {CROSS_NOTE}
          <Notice tone="plain">A first Kamino deposit pays one-time account rent (about 0.03 SOL). Hermes shows it before you sign step 3.</Notice>
          <ApprovalSteps steps={stepStates(THREE, { step: 1, phase: "ready" })} details={KAMINO_LEGS} />
          <button type="button" className="btn-primary pill-44 w-full text-body">
            Reroute to Kamino Lend USDC
          </button>
        </Frame>

        <Frame
          id="changed-3-to-2"
          title="Built with fewer signatures"
          caption="Quoted as three signatures; the build fit the withdrawal and the swap into one. Shown before the wallet opens."
          {...REROUTE}
        >
          <RerouteFigures />
          {CROSS_NOTE}
          <ApprovalSteps steps={stepStates(TWO_FUSED, { step: 1, phase: "ready" })} details={KAMINO_LEGS} />
          <ChangeNote since="the quote" from={THREE} to={TWO_FUSED} rent="About 0.03 SOL at step 2, on a first Kamino deposit" tipSol={0.0001} />
          <button type="button" className="btn-primary pill-44 w-full text-body">
            Sign and reroute
          </button>
        </Frame>

        <Frame
          id="changed-1-to-2"
          title="Built with more signatures"
          caption="Quoted as one signature; the swap and the deposit didn't fit one transaction. Shown before the wallet opens."
          {...PAY_PROJECT0}
        >
          <Amounts pay="0.43 SOL" receive="≈ 70 USDC in Project 0" />
          <dl className="m-0 flex flex-col gap-2 text-small">
            <Row label="Swap">Jupiter via Example AMM</Row>
            <Row label="Swap minimum">69.65 USDC</Row>
            <Row label="Price impact">0.02%</Row>
            <Row label="Slippage">0.50%</Row>
            <Row label="Jito tip">0.0001 SOL</Row>
          </dl>
          <ReviewTerms route={POSITION} networkNote="Solana's fee and a priority fee for each step, plus the Jito tip above." />
          <ApprovalSteps
            steps={stepStates([["swap"], ["deposit"]], { step: 1, phase: "ready" })}
            details={PAY_LEGS}
            note="The swap first. Once it lands, Hermes builds the deposit and your wallet asks again."
          />
          <ChangeNote since="the quote" from={[["swap", "deposit"]]} to={[["swap"], ["deposit"]]} rent="If any, shown before step 2" tipSol={0.0001} />
          <button type="button" className="btn-primary pill-44 w-full text-body">
            Sign and deposit
          </button>
        </Frame>

        <Frame
          id="changed-2-to-1"
          title="Built with one signature, with rent"
          caption="Quoted as two signatures; the swap and a first deposit fit one transaction, which opens the account."
          {...PAY_PROJECT0}
        >
          <Amounts pay="0.62 SOL" receive="≈ 100 USDC in Project 0" />
          <dl className="m-0 flex flex-col gap-2 text-small">
            <Row label="Swap">Jupiter via Example AMM</Row>
            <Row label="Swap minimum">99.5 USDC</Row>
            <Row label="Price impact">0.02%</Row>
            <Row label="Slippage">0.50%</Row>
            <Row label="Jito tip">0.0002 SOL</Row>
            <Row label="Stays in your wallet">≈ 0.022 USDC</Row>
          </dl>
          <ReviewTerms route={POSITION} networkNote="Solana's fee and a priority fee, plus the Jito tip above." />
          <ApprovalSteps
            steps={stepStates([["swap", "deposit"]], { step: 1, phase: "ready" })}
            details={PAY_LEGS}
            note="The swap and the deposit in one transaction, one approval."
          />
          <ChangeNote since="the quote" from={[["swap"], ["deposit"]]} to={[["swap", "deposit"]]} rent="0.0124 SOL" tipSol={0.0002} />
          <button type="button" className="btn-primary pill-44 w-full text-body">
            Sign and deposit
          </button>
        </Frame>

        <Frame
          id="declined-1-of-3"
          title="Step 1 declined"
          caption="The first signature declined in the wallet: nothing was sent, as today."
          {...REROUTE}
        >
          <RerouteFigures />
          <ApprovalSteps steps={stepStates(THREE, { step: 1, phase: "declined" })} details={KAMINO_LEGS} />
          <Notice tone="error">You declined in your wallet. Nothing was sent.</Notice>
          <button type="button" className="btn-primary pill-44 w-full text-body">
            Try again
          </button>
        </Frame>

        <Frame
          id="declined-2-of-2"
          title="Step 2 of 2 declined"
          caption="Withdraw into USDC in two signatures: the withdrawal confirmed, then the swap was declined."
          {...WITHDRAW}
        >
          <Amounts pay="2.5 SOL" payLabel="You withdraw" receive="≈ 412.37 USDC" receiveLabel="You get" />
          <ApprovalSteps steps={stepStates([["withdraw"], ["swap"]], { step: 2, phase: "declined" }, [SIG_1])} details={WITHDRAW_LEGS} />
          <PartWay
            step={2}
            total={2}
            kind="declined"
            done={[{ legs: ["withdraw"], signature: SIG_1 }]}
            wallet={{ amount: "2.5", token: "SOL", approx: false }}
            later={<LaterText token="SOL" keep />}
          />
          <div className="flex flex-col gap-2">
            <button type="button" className="btn-primary pill-44 w-full text-body">
              Try step 2 again
            </button>
            <button type="button" className="btn-frame pill-44 w-full text-body">
              Keep it in my wallet
            </button>
          </div>
        </Frame>

        <Frame
          id="declined-2-of-3"
          title="Step 2 of 3 declined"
          caption="The reroute's withdrawal confirmed, then the swap was declined. The SOL waits in the wallet."
          {...REROUTE}
        >
          <RerouteFigures />
          <ApprovalSteps steps={stepStates(THREE, { step: 2, phase: "declined" }, [SIG_1])} details={KAMINO_LEGS} />
          <PartWay
            step={2}
            total={3}
            kind="declined"
            done={[{ legs: ["withdraw"], signature: SIG_1 }]}
            wallet={{ amount: "2.5", token: "SOL", approx: false }}
            later={<LaterText token="SOL" />}
          />
          <div className="flex flex-col gap-2">
            <button type="button" className="btn-primary pill-44 w-full text-body">
              Try step 2 again
            </button>
            <button type="button" className="btn-frame pill-44 w-full text-body">
              Leave it in my wallet
            </button>
          </div>
        </Frame>

        <Frame
          id="declined-3-of-3"
          title="Step 3 of 3 declined"
          caption="The withdrawal and the swap confirmed, then the deposit was declined. The USDC waits in the wallet."
          {...REROUTE}
        >
          <RerouteFigures />
          <ApprovalSteps steps={stepStates(THREE, { step: 3, phase: "declined" }, [SIG_1, SIG_2])} details={KAMINO_LEGS} />
          <PartWay
            step={3}
            total={3}
            kind="declined"
            done={[
              { legs: ["withdraw"], signature: SIG_1 },
              { legs: ["swap"], signature: SIG_2 },
            ]}
            wallet={{ amount: "412.3711", token: "USDC", approx: false }}
            later={<LaterText token="USDC" />}
          />
          <div className="flex flex-col gap-2">
            <button type="button" className="btn-primary pill-44 w-full text-body">
              Try step 3 again
            </button>
            <button type="button" className="btn-frame pill-44 w-full text-body">
              Leave it in my wallet
            </button>
          </div>
        </Frame>

        <Frame
          id="failed-2-of-2"
          title="Step 2 of 2 failed"
          caption="Pay with: the swap confirmed, then the deposit failed on-chain. The USDC waits in the wallet."
          logo={{ id: LENDING.id, name: LENDING.name }}
          heading={`Deposit into ${LENDING.name}`}
          sub={`${typeLabel(LENDING)} · paid with SOL`}
        >
          <Amounts pay="6.42 SOL" receive="≈ 1,000 USDC in Example Lending" />
          <ApprovalSteps
            steps={stepStates([["swap"], ["deposit"]], { step: 2, phase: "failed" }, [SIG_1])}
            details={{ swap: "SOL to USDC on Jupiter", deposit: "USDC into Example Lending Reserve" }}
          />
          <PartWay
            step={2}
            total={2}
            kind="failed"
            reason="Step 2 failed on-chain. Nothing was deposited."
            done={[{ legs: ["swap"], signature: SIG_1 }]}
            wallet={{ amount: "1000.42", token: "USDC", approx: true }}
            later={<LaterText token="USDC" />}
          />
          <div className="flex flex-col gap-2">
            <button type="button" className="btn-primary pill-44 w-full text-body">
              Try step 2 again
            </button>
            <button type="button" className="btn-frame pill-44 w-full text-body">
              Leave it in my wallet
            </button>
          </div>
        </Frame>

        <Frame
          id="stale-quote"
          title="Stale quote"
          caption="A swap quote past 30 seconds: refreshed before it can be confirmed."
          logo={{ id: STAKING.id, name: STAKING.name }}
          heading={`Deposit into ${STAKING.name}`}
          sub={typeLabel(STAKING)}
        >
          <Amounts pay="10 SOL" receive="≈ 9.2481 exSOL" />
          <QuoteStatus state={ready(47, 30_000)} stale seconds={47} onRefresh={noop} />
          <ReviewTerms route={STAKING} approvals={1} />
          <button type="button" className="btn-primary pill-44 w-full text-body">
            Get a new quote
          </button>
        </Frame>

        <Frame
          id="failed-quote"
          title="Failed quote"
          caption="No quote: the figures say so and nothing can be confirmed."
          logo={{ id: STAKING.id, name: STAKING.name }}
          heading={`Deposit into ${STAKING.name}`}
          sub={typeLabel(STAKING)}
        >
          <Amounts pay="10 SOL" receive={null} failed />
          <QuoteStatus state={{ kind: "failed", reason: "Price impact is 1.42% for exSOL. Try a smaller amount or another route." }} stale={false} seconds={null} onRefresh={noop} />
          <ReviewTerms route={STAKING} approvals={1} />
          <Notice tone="plain">Nothing was sent. Your wallet hasn&apos;t been asked for anything.</Notice>
          <button type="button" disabled className="btn-primary pill-44 w-full text-body">
            No quote to confirm
          </button>
        </Frame>
      </div>
    </div>
  )
}
