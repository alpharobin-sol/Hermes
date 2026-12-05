"use client"

import { useEffect, useRef, useState, type RefObject } from "react"
import Image from "next/image"
import Link from "next/link"
import { ArrowLeft, RotateCcw } from "lucide-react"

import { cn } from "@/lib/utils"
import type { YieldRoute } from "@/lib/api/yield-api"
import { routePath, typeLabel } from "@/lib/route-copy"
import { RouteLogo } from "@/components/route-logo"
import { AlertsProvider, RouteAlertToggle } from "@/components/app/alerts"
import { HORIZONS, estimatedReturn, formatEarned, type Horizon } from "@/components/app/live-quotes"
import {
  ACCESS,
  RISKS,
  compareMatch,
  fitsMatch,
  horizonLong,
  matchSummary,
  readMatch,
  saveMatch,
  type MatchPrefs,
} from "@/components/app/match"
import { LaunchApp } from "./launch-app"
import { LiveDot } from "./live-dot"

// The landing page's three questions: the app's Match, asked one at a time. The answers pick the live routes that
// fit and rank them by what each leaves over the time, exit costs taken off, with the same code the app uses, so the
// two always agree. Finishing saves the answers on this device, so Launch app opens the app on the same matches.

const TOKENS = [
  { symbol: "SOL", icon: "/brand-logos/solanaLogoMark.svg", example: 1 },
  { symbol: "USDC", icon: "/brand-logos/usdcLogoMark.svg", example: 100 },
  { symbol: "USDT", icon: "/brand-logos/tetherLogoMark.svg", example: 100 },
]

const HORIZON_HINTS: Record<Horizon, string> = {
  "1m": "The cost of getting out weighs most",
  "6m": "The rate and the exit both count",
  "1y": "The rate weighs most",
}

type Option = { value: string; label: string; hint: string }

const QUESTIONS: { key: keyof MatchPrefs; title: string; options: Option[] }[] = [
  { key: "risk", title: "How much risk will you take?", options: RISKS },
  {
    key: "horizon",
    title: "How long will you leave it?",
    options: HORIZONS.map((h) => ({ value: h.value, label: h.long, hint: HORIZON_HINTS[h.value] })),
  },
  { key: "access", title: "When might you need it back?", options: ACCESS },
]

const NUMERALS = ["I", "II", "III"]
const SHOWN = 3

const complete = (prefs: Partial<MatchPrefs>): prefs is MatchPrefs => !!prefs.risk && !!prefs.horizon && !!prefs.access

export function RouteFinder({ routes }: { routes: YieldRoute[] }) {
  const tokens = TOKENS.filter((token) => routes.some((route) => route.token === token.symbol))
  const [step, setStep] = useState(0)
  const [prefs, setPrefs] = useState<Partial<MatchPrefs>>({})
  const [token, setToken] = useState(tokens[0]?.symbol ?? "SOL")
  const heading = useRef<HTMLHeadingElement>(null)
  const moved = useRef(false)

  // Answers saved from an earlier visit (here or in the app) start selected
  useEffect(() => {
    const saved = readMatch()
    if (saved) setPrefs(saved)
  }, [])

  // Each new step takes the focus, so a keyboard or screen reader follows the quiz
  useEffect(() => {
    if (moved.current) heading.current?.focus()
  }, [step])

  const go = (next: number) => {
    moved.current = true
    setStep(next)
  }

  const answer = (key: keyof MatchPrefs, value: string) => {
    const next = { ...prefs, [key]: value }
    setPrefs(next)
    if (step < QUESTIONS.length - 1) return go(step + 1)
    if (!complete(next)) return
    saveMatch(next)
    // Open on the token with the most that fits, SOL first on a tie
    const counts = tokens.map((t) => routes.filter((route) => route.token === t.symbol && fitsMatch(route, next)).length)
    const most = Math.max(...counts)
    if (most > 0) setToken(tokens[counts.indexOf(most)].symbol)
    go(QUESTIONS.length)
  }

  return (
    <div className="plaque arch mx-auto max-w-[760px] border-gilt [--arch:40px] md:[--arch:72px]">
      <div className="plaque-inner px-5 pb-6 pt-8 sm:px-6 md:px-10 md:pb-9 md:pt-12">
        {step < QUESTIONS.length || !complete(prefs) ? (
          <QuestionStep
            index={step}
            value={prefs[QUESTIONS[step]?.key ?? "risk"]}
            heading={heading}
            onAnswer={answer}
            onBack={() => go(step - 1)}
          />
        ) : (
          <Results
            routes={routes}
            prefs={prefs}
            tokens={tokens}
            token={token}
            onToken={setToken}
            heading={heading}
            onRestart={() => go(0)}
          />
        )}
      </div>
    </div>
  )
}

function QuestionStep({
  index,
  value,
  heading,
  onAnswer,
  onBack,
}: {
  index: number
  value: string | undefined
  heading: RefObject<HTMLHeadingElement | null>
  onAnswer: (key: keyof MatchPrefs, value: string) => void
  onBack: () => void
}) {
  const question = QUESTIONS[index] ?? QUESTIONS[0]
  return (
    <div>
      <div className="flex min-h-8 items-center justify-between gap-3">
        <span className="label-roman">
          Question {NUMERALS[index]} of {NUMERALS[QUESTIONS.length - 1]}
        </span>
        {index > 0 && (
          <button
            type="button"
            onClick={onBack}
            className="inline-flex h-8 items-center gap-1.5 rounded-[2px] px-2 text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            Back
          </button>
        )}
      </div>
      <div
        role="progressbar"
        aria-label="Questions answered"
        aria-valuemin={0}
        aria-valuemax={QUESTIONS.length}
        aria-valuenow={index}
        className="mt-3 flex gap-1.5"
      >
        {QUESTIONS.map((q, i) => (
          <span key={q.key} className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-hairline">
            <span
              className={cn(
                "absolute inset-0 origin-left rounded-full bg-gilt transition-transform duration-500 ease-out motion-reduce:transition-none",
                i < index ? "scale-x-100" : "scale-x-0"
              )}
            />
          </span>
        ))}
      </div>

      <h3 ref={heading} tabIndex={-1} id={`finder-q${index}`} className="mt-6 font-display text-[30px] font-semibold leading-[1.08] outline-none md:text-[38px]">
        {question.title}
      </h3>

      <div
        role="radiogroup"
        aria-labelledby={`finder-q${index}`}
        className={cn("mt-5 grid gap-2", question.options.length === 3 ? "sm:grid-cols-3" : "sm:grid-cols-2")}
      >
        {question.options.map((option) => {
          const selected = option.value === value
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => onAnswer(question.key, option.value)}
              className={cn(
                "flex min-h-[72px] flex-col items-start justify-start gap-1 rounded-[4px] border px-4 py-3 text-left transition-colors",
                selected ? "border-foreground bg-secondary" : "border-border bg-background hover:bg-secondary/60"
              )}
            >
              <span className="text-[16px] font-semibold">{option.label}</span>
              <span className="text-[13px] leading-snug text-muted-foreground">{option.hint}</span>
            </button>
          )
        })}
      </div>

      <p className="m-0 mt-5 text-xs text-muted-foreground">Your answers stay on this device. No wallet needed.</p>
    </div>
  )
}

function Results({
  routes,
  prefs,
  tokens,
  token,
  onToken,
  heading,
  onRestart,
}: {
  routes: YieldRoute[]
  prefs: MatchPrefs
  tokens: typeof TOKENS
  token: string
  onToken: (symbol: string) => void
  heading: RefObject<HTMLHeadingElement | null>
  onRestart: () => void
}) {
  const fitting = (symbol: string) =>
    routes.filter((route) => route.token === symbol && fitsMatch(route, prefs)).sort(compareMatch(prefs.horizon))
  const matches = fitting(token)
  const shown = matches.slice(0, SHOWN)
  const best = shown[0] ?? null
  const example = tokens.find((t) => t.symbol === token)?.example ?? 1

  return (
    <div>
      <div className="flex min-h-8 items-center justify-between gap-3">
        <span className="label-roman flex items-center gap-2">
          <LiveDot />
          Your matches
        </span>
        <button
          type="button"
          onClick={onRestart}
          className="inline-flex h-8 items-center gap-1.5 rounded-[2px] px-2 text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          <RotateCcw className="size-3.5" aria-hidden="true" />
          Change answers
        </button>
      </div>

      <h3 ref={heading} tabIndex={-1} className="mt-3 font-display text-[30px] font-semibold leading-[1.08] outline-none md:text-[38px]">
        {matchSummary(prefs)}
      </h3>

      <div role="tablist" aria-label="Token" className="mt-5 inline-flex gap-0.5 rounded-[4px] border border-frame p-0.5">
        {tokens.map((t) => {
          const count = fitting(t.symbol).length
          return (
            <button
              key={t.symbol}
              type="button"
              role="tab"
              aria-selected={t.symbol === token}
              onClick={() => onToken(t.symbol)}
              className={cn(
                "inline-flex h-9 items-center gap-1.5 rounded-[2px] px-3 text-[13px] font-semibold transition-colors",
                t.symbol === token ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground"
              )}
            >
              <Image src={t.icon} alt="" width={16} height={16} className="size-4" />
              {t.symbol}
              <span className="text-[11px] font-medium text-muted-foreground">{count}</span>
            </button>
          )
        })}
      </div>

      <div role="tabpanel" aria-label={`${token} matches`}>
        {shown.length === 0 ? (
          <p className="m-0 mt-5 rounded-[4px] border border-hairline px-4 py-5 text-center text-sm text-muted-foreground">
            No {token} route fits these answers right now. Change an answer, or try another token.
          </p>
        ) : (
          <ul className="m-0 mt-4 list-none p-0">
            {shown.map((route) => {
              const left = estimatedReturn(route, example, undefined, prefs.horizon)
              const top = route === best
              return (
                <li key={route.id} className="border-t border-row-line first:border-t-0">
                  <Link href={routePath(route)} className="group flex items-center gap-3 py-3.5">
                    <RouteLogo routeId={route.id} name={route.name} className="size-10 text-sm" />
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="font-display text-[21px] font-bold leading-[1.1] underline-offset-4 group-hover:underline">
                          {route.name}
                        </span>
                        {top && (
                          <span className="rounded-[2px] border border-ink-line bg-ink-surface px-2 py-0.5 font-roman text-[10px] font-bold tracking-[0.1em] text-ink">
                            Best match
                          </span>
                        )}
                      </span>
                      <span className="text-[12px] text-muted-foreground">
                        {route.safety ? `Safety ${route.safety.score}` : "Not scored yet"} · {typeLabel(route)}
                      </span>
                    </span>
                    <span className="flex shrink-0 flex-col items-end gap-0.5">
                      {left === null ? (
                        <span className="font-roman text-[18px] font-bold">{(route.apy * 100).toFixed(2)}%</span>
                      ) : (
                        <span className={cn("whitespace-nowrap font-roman text-[18px] font-bold", top && "text-ink")}>
                          {formatEarned(left, token)} <span className="font-sans text-[11px] font-medium">{token}</span>
                        </span>
                      )}
                      <span className="whitespace-nowrap text-[11px] text-muted-foreground">
                        {left === null ? "APY · exit cost loading" : `${(route.apy * 100).toFixed(2)}% APY`}
                      </span>
                    </span>
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
        {shown.length > 0 && (
          <p className="m-0 mt-1 border-t border-row-line pt-3 text-xs leading-relaxed text-muted-foreground">
            What {example} {token} leaves after {horizonLong(prefs.horizon)} at today&apos;s APY, the cost of getting out
            taken off. Rates move, so this is today&apos;s picture, not a promise.
            {matches.length > SHOWN && ` ${matches.length - SHOWN} more ${matches.length - SHOWN === 1 ? "match" : "matches"} in the app.`}
          </p>
        )}
      </div>

      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-start">
        <LaunchApp href={`/app?sort=match&token=${token}`} className="h-12 px-6 text-[15px] sm:flex-none" />
        {best && (
          // Mounted only here, so the landing page reads no alert settings until someone finishes the quiz
          <AlertsProvider>
            <RouteAlertToggle route={best} className="min-w-0 flex-1 [&>button]:h-12" />
          </AlertsProvider>
        )}
      </div>
      {best && (
        <p className="m-0 mt-3 text-xs leading-relaxed text-muted-foreground">
          Alerts tell you when {best.name}&apos;s rate drops, a better top rated route opens or its score falls: on this
          device, by email or on Telegram.
        </p>
      )}
    </div>
  )
}
