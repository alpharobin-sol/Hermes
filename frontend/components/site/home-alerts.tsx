"use client"

import { useState } from "react"
import { Mail, Send, Smartphone } from "lucide-react"

import { cn } from "@/lib/utils"

// How an alert reaches you, one channel at a time. The three are examples: they say what makes Hermes write (the limits
// in Docs, Alerts) and name no protocol, so nobody reads one as news about a real route.
const CHANNELS = [
  { id: "phone", label: "Phone", icon: Smartphone },
  { id: "email", label: "Email", icon: Mail },
  { id: "telegram", label: "Telegram", icon: Send },
] as const
type Channel = (typeof CHANNELS)[number]["id"]

const EXAMPLES = [
  { title: "A better SOL route", body: "It's top rated and pays at least a point more than the one you watch." },
  { title: "Your USDC route: withdrawals may wait", body: "5% or less of the reserve can be withdrawn right now." },
  { title: "Your SOL route left Top rated", body: "Its Safety Score fell below 80. Open Hermes to see why." },
]

export function HomeAlerts() {
  const [channel, setChannel] = useState<Channel>("phone")
  return (
    <div className="dawn flex min-h-[480px] flex-col px-4 pb-10 pt-6 md:min-h-[540px] md:px-10 md:pt-8">
      <div role="radiogroup" aria-label="Where alerts reach you" className="segmented pill-36 mx-auto bg-card">
        {CHANNELS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={channel === id}
            onClick={() => setChannel(id)}
            className={cn(
              "pill pill-32 gap-2 text-small font-semibold transition-colors",
              channel === id ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground"
            )}
          >
            <Icon className="size-4" aria-hidden="true" />
            {label}
          </button>
        ))}
      </div>

      <div className="mx-auto my-auto w-full max-w-[460px] py-8" aria-live="polite">
        {channel === "phone" && (
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {EXAMPLES.map((example) => (
              <li key={example.title} className="lit flex gap-3.5 rounded-card border border-border bg-card p-4 shadow-dialog">
                <AppIcon />
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-body font-semibold">{example.title}</span>
                  <span className="text-small text-muted-foreground">{example.body}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
        {channel === "email" && (
          <div className="lit overflow-hidden rounded-card border border-border bg-card shadow-dialog">
            <div className="flex items-center gap-3.5 border-b border-hairline p-4">
              <AppIcon />
              <span className="flex min-w-0 flex-col">
                <span className="text-body font-semibold">Hermes alerts</span>
                <span className="text-small text-muted-foreground">3 changes on your routes</span>
              </span>
            </div>
            <ul className="m-0 list-none px-4 py-1">
              {EXAMPLES.map((example) => (
                <li key={example.title} className="flex flex-col gap-0.5 border-b border-row-line py-3.5 last:border-b-0">
                  <span className="text-body font-semibold">{example.title}</span>
                  <span className="text-small text-muted-foreground">{example.body}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {channel === "telegram" && (
          <div className="flex items-end gap-2.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/mascot/tala-avatar.png" alt="" width={40} height={40} className="size-10 shrink-0 rounded-full" />
            <div className="lit flex min-w-0 flex-1 flex-col gap-3 rounded-card border border-border bg-card p-4 shadow-dialog">
              <span className="text-small font-semibold text-teal">Tala, the Hermes bot</span>
              {EXAMPLES.map((example) => (
                <span key={example.title} className="flex flex-col gap-0.5">
                  <span className="text-body font-semibold">{example.title}</span>
                  <span className="text-small text-muted-foreground">{example.body}</span>
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
      <p className="dawn-note m-0 text-center text-small font-medium">Examples of what Hermes sends</p>
    </div>
  )
}

function AppIcon() {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src="/brand/hermes-app-icon.svg" alt="" width={40} height={40} className="size-10 shrink-0 rounded-row" />
}
