import type { Metadata } from "next"
import Link from "next/link"
import { cookies } from "next/headers"
import { redirect } from "next/navigation"

import { Wordmark } from "@/components/app/layout/wordmark"
import { ACCESS_COOKIE, codeWorks, gateOn, normalizeCode, passWorks, safeNext } from "@/lib/access"
import { AccessForm } from "./access-form"

// Private beta gate (owner's call, 8 Dec 2026; remove before launch with proxy.ts and lib/access.ts)
export const metadata: Metadata = {
  title: "Private beta · Hermes",
  robots: { index: false, follow: false },
  alternates: { canonical: null },
}

export const dynamic = "force-dynamic"

export default async function AccessPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const { next: asked } = await searchParams
  const next = safeNext(typeof asked === "string" ? asked : undefined)
  // A pass already in this browser, or the gate off: straight on
  const jar = await cookies()
  const kept = jar.get(ACCESS_COOKIE)?.value
  if (!gateOn() || (await passWorks(kept))) redirect(next)
  // A cookie from before one browser per code holds the code itself: offer it, so a tester confirms rather than retypes
  const old = kept && (await codeWorks(kept)) ? normalizeCode(kept) : null
  const initial = old ? `HERMES-${old.slice(0, 4)}-${old.slice(4, 8)}-${old.slice(8)}` : ""

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[460px] select-none flex-col justify-center px-4 py-10">
      <Link href="/" aria-label="Hermes home" className="mx-auto mb-6 block w-fit">
        <Wordmark className="h-7 w-auto" />
      </Link>
      <section className="plaque arch [--arch:56px]">
        <div className="plaque-inner px-5 pb-6 pt-10 text-center md:px-6">
          <p className="eyebrow">Private beta</p>
          <h1 className="mt-2 font-display text-heading font-bold">Enter your access code</h1>
          <p className="mt-2 text-balance text-small text-muted-foreground">
            {initial
              ? "Each code now opens Hermes in one browser. Confirm your code to keep using it here."
              : "Hermes is in private beta. The app opens with a code until launch. Each code works in one browser."}
          </p>
          <AccessForm next={next} initial={initial} />
        </div>
      </section>
      <p className="mt-6 text-balance text-center text-small text-muted-foreground">
        No code yet? Follow{" "}
        <a href="https://x.com/Hermes_agg" target="_blank" rel="noopener noreferrer" className="text-foreground underline-offset-2 hover:underline">
          @Hermes_agg
        </a>{" "}
        for the launch, or read the{" "}
        <Link href="/docs" className="text-foreground underline-offset-2 hover:underline">
          Docs
        </Link>
      </p>
    </main>
  )
}
