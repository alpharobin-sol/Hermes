"use client"

import type React from "react"
import Link from "next/link"
import { ArrowRight } from "lucide-react"

import { cn } from "@/lib/utils"
import type { YieldRoute } from "@/lib/api/yield-api"
import { exitStat, routePath, typeLabel } from "@/lib/route-copy"
import { IS_DEVNET } from "@/lib/network"
import { Medallion, formatApy } from "@/components/app/rate-board"
import { SCORE_EXCLUDES, riskLevel } from "@/components/app/safety"
import { NetText, projectedNet } from "@/components/app/compare/figures"

// The landing page's two worked examples, from the same live routes as the comparison above them: one route's Route
// score with the source of every part, and two routes side by side as Compare and the review show them.

// "14:20 UTC, 7 Dec": when the API read the route
function readAt(iso: string): string | null {
  const at = new Date(iso)
  if (Number.isNaN(at.getTime())) return null
  const time = at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" })
  const day = at.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })
  return `${time} UTC, ${day}`
}

export function ScoreExample({ route }: { route: YieldRoute }) {
  const safety = route.safety!
  const level = riskLevel(route)
  const exit = exitStat(route)
  const read = readAt(route.updatedAt)
  // Deductions arrive as 0 or less: show the ones that took points off, so the parts add up to the score
  const deductions = (safety.deductions ?? []).filter((deduction) => deduction.points < 0)

  return (
    <article aria-labelledby="score-example-title" className="panel overflow-hidden">
      <header className="flex items-start justify-between gap-4 border-b border-hairline p-4 md:p-6">
        <div className="flex min-w-0 items-center gap-3">
          <Medallion route={route} />
          <div className="flex min-w-0 flex-col">
            <h3 id="score-example-title" className="text-title font-semibold">
              {route.name}
            </h3>
            <p className="text-small text-muted-foreground">
              {typeLabel(route)}
              {route.receipt ? ` · ${route.receipt}` : ""}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-end">
          <p className="m-0 flex items-baseline gap-1">
            <span className="figure text-heading font-semibold">{safety.score}</span>
            <span className="text-small text-muted-foreground">/100</span>
          </p>
          <span className="inline-flex items-center gap-1.5 text-small text-muted-foreground">
            <span aria-hidden="true" className={cn("size-1.5 rounded-full", level.color)} />
            {level.label} risk
          </span>
        </div>
      </header>

      <dl className="m-0">
        {safety.parts.map((part) => (
          <div key={part.key} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-6 gap-y-1 border-b border-row-line px-4 py-3.5 md:px-6">
            <dt className="text-body font-semibold">{part.label}</dt>
            <dd className="m-0 text-right">
              <span className="figure text-body font-semibold">{part.points}</span>
              <span className="text-small text-muted-foreground"> / {part.max}</span>
            </dd>
            <dd className="col-span-2 m-0 flex flex-col gap-0.5">
              <span className="text-small text-muted-foreground">{part.detail}</span>
              <span className="text-micro text-muted-foreground">Source: {part.source}</span>
            </dd>
          </div>
        ))}
        {deductions.map((deduction) => (
          <div key={deduction.key} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-6 gap-y-1 border-b border-row-line px-4 py-3.5 md:px-6">
            <dt className="text-body font-semibold">{deduction.label}</dt>
            <dd className="m-0 text-right text-body font-semibold text-destructive">
              <span className="figure">−{-deduction.points}</span> points
            </dd>
            <dd className="col-span-2 m-0 flex flex-col gap-0.5">
              <span className="text-small text-muted-foreground">{deduction.detail}</span>
              <span className="text-micro text-muted-foreground">Source: {deduction.source}</span>
            </dd>
          </div>
        ))}
        {exit && (
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-6 gap-y-1 border-b border-row-line bg-plate px-4 py-3.5 md:px-6">
            <dt className="text-body font-semibold">Exit today</dt>
            <dd className="m-0 text-right">
              <span className="figure text-body font-semibold">{exit.value}</span>
            </dd>
            <dd className="col-span-2 m-0 text-small text-muted-foreground">
              {exit.label}.{" "}
              {route.category === "liquid-staking"
                ? "Source: a Jupiter swap quote back to SOL against the pool's value, read every 30 minutes."
                : "Lending pays back at face value when the reserve has room."}
            </dd>
          </div>
        )}
      </dl>

      <footer className="flex flex-col gap-3 p-4 md:flex-row md:items-center md:justify-between md:p-6">
        <p className="m-0 text-small text-muted-foreground">
          Not counted: {SCORE_EXCLUDES.toLowerCase().replace(/^doesn't count /, "")}.{read ? ` Read ${read}.` : ""}
        </p>
        <Link href={routePath(route)} className="inline-flex shrink-0 items-center gap-1.5 text-body font-semibold hover:text-teal">
          {route.name}&apos;s page
          <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      </footer>
    </article>
  )
}

const PROOF_AMOUNT = 10

function ProofRow({ label, note, children }: { label: string; note?: string; children: [React.ReactNode, React.ReactNode] }) {
  return (
    <div className="grid grid-cols-[minmax(0,0.9fr)_minmax(0,1fr)_minmax(0,1fr)] items-baseline gap-x-4 border-b border-row-line px-4 py-3 last:border-b-0 md:px-6">
      <dt className="flex flex-col text-small text-muted-foreground">
        {label}
        {note && <span className="text-micro">{note}</span>}
      </dt>
      <dd className="m-0 min-w-0 text-body font-medium">{children[0]}</dd>
      <dd className="m-0 min-w-0 text-body font-medium">{children[1]}</dd>
    </div>
  )
}

export function ProofCompare({ pair }: { pair: [YieldRoute, YieldRoute] }) {
  const [a, b] = pair
  const token = a.token
  const amount = token === "SOL" ? PROOF_AMOUNT : 1000
  const cell = (route: YieldRoute) => ({
    net: projectedNet(route, amount, undefined, "1y"),
    exit: exitStat(route),
    level: riskLevel(route),
  })
  const [ca, cb] = [cell(a), cell(b)]
  const limit = (route: YieldRoute) =>
    route.deposit === "beta" && !IS_DEVNET && route.depositCap != null ? `${route.depositCap.toLocaleString("en-US")} ${route.token}` : "None set"

  return (
    <figure className="m-0 flex flex-col gap-3">
      <div className="overflow-hidden rounded-card border border-border bg-card shadow-dialog">
        <div className="grid grid-cols-[minmax(0,0.9fr)_minmax(0,1fr)_minmax(0,1fr)] gap-x-4 border-b border-hairline px-4 py-4 md:px-6">
          <span className="label-caps self-end">
            {amount.toLocaleString("en-US")} {token}, 1 year
          </span>
          {[a, b].map((route) => (
            <Link key={route.id} href={routePath(route)} className="group flex min-w-0 flex-col gap-2">
              <Medallion route={route} className="size-9" />
              <span className="flex flex-col">
                <span className="truncate text-body font-semibold group-hover:underline">{route.name}</span>
                <span className="truncate text-small text-muted-foreground">{typeLabel(route)}</span>
              </span>
            </Link>
          ))}
        </div>
        <dl className="m-0">
          <ProofRow label="Current APY">
            <span className="figure">{formatApy(a)}</span>
            <span className="figure">{formatApy(b)}</span>
          </ProofRow>
          <ProofRow label="Projected net" note="after exit cost">
            <NetText figure={ca.net} token={token} className="font-semibold text-teal" />
            <NetText figure={cb.net} token={token} className="font-semibold text-teal" />
          </ProofRow>
          <ProofRow label="Exit">
            {[ca, cb].map((c, i) =>
              c.exit ? (
                <span key={i} className="flex flex-col">
                  <span className="figure">{c.exit.value}</span>
                  <span className="text-micro font-normal text-muted-foreground">{c.exit.label}</span>
                </span>
              ) : (
                <span key={i} className="text-muted-foreground">Not read yet</span>
              )
            ) as [React.ReactNode, React.ReactNode]}
          </ProofRow>
          <ProofRow label="Route score">
            {[a, b].map((route, i) => {
              const level = [ca, cb][i].level
              return route.safety ? (
                <span key={route.id} className="flex flex-col">
                  <span className="figure">{route.safety.score}/100</span>
                  <span className="inline-flex items-center gap-1.5 text-micro font-normal text-muted-foreground">
                    <span aria-hidden="true" className={cn("size-1.5 rounded-full", level.color)} />
                    {level.label} risk
                  </span>
                </span>
              ) : (
                <span key={route.id} className="text-muted-foreground">Not scored</span>
              )
            }) as [React.ReactNode, React.ReactNode]}
          </ProofRow>
          <ProofRow label="Limit in beta" note="per deposit">
            <span>{limit(a)}</span>
            <span>{limit(b)}</span>
          </ProofRow>
          <ProofRow label="Hermes fee">
            <span>None</span>
            <span>None</span>
          </ProofRow>
          <ProofRow label="Wallet approvals">
            {[a, b].map((route) =>
              route.deposit ? (
                <span key={route.id} className="figure">1</span>
              ) : (
                <span key={route.id} className="text-muted-foreground">In its own app</span>
              )
            ) as [React.ReactNode, React.ReactNode]}
          </ProofRow>
        </dl>
      </div>
      <figcaption className="text-small text-muted-foreground">
        Live figures for both routes. Network costs are paid in SOL and shown in your wallet. {SCORE_EXCLUDES}.
      </figcaption>
    </figure>
  )
}
