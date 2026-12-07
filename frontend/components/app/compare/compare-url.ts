"use client"

import type { Horizon } from "../live-quotes"
import type { SortBy, View } from "../safety"

// Compare keeps what is on screen in the address, so Back from a route page, a reload, a shared link, a resize or a
// rotation lands on the same list: the token, the horizon, the view, the order and the picked route. On phones the
// route step is its own history entry, so Back returns to the list. The amount stays out of the address (a link
// shouldn't carry what someone holds) and lives in this tab's session storage instead.

export interface CompareParams {
  token: string | null
  horizon: Horizon | null
  view: View | null
  sort: SortBy | null
  route: string | null
  step: "route" | null
}

const HORIZONS: Horizon[] = ["1m", "6m", "1y"]
const SORT_TO_PARAM: Record<SortBy, string> = { safety: "score", apy: "apy", match: "match" }
const PARAM_TO_SORT: Record<string, SortBy> = { score: "safety", safety: "safety", apy: "apy", match: "match" }

// The defaults stay out of the address, so a plain /app reads as the first screen
const DEFAULTS = { horizon: "1y", view: "top-rated", sort: "safety" } as const

export function readCompareParams(): CompareParams {
  const params = new URLSearchParams(window.location.search)
  const horizon = params.get("horizon")
  const view = params.get("view")
  const sort = params.get("sort")
  return {
    token: params.get("token"),
    horizon: horizon && (HORIZONS as string[]).includes(horizon) ? (horizon as Horizon) : null,
    view: view === "all" ? "all" : view === "top-rated" ? "top-rated" : null,
    sort: sort ? (PARAM_TO_SORT[sort] ?? null) : null,
    route: params.get("route"),
    step: params.get("step") === "route" ? "route" : null,
  }
}

export function writeCompareParams(next: Partial<CompareParams>, mode: "replace" | "push" = "replace") {
  const params = new URLSearchParams(window.location.search)
  const set = (key: string, value: string | null, fallback?: string) => {
    if (value == null || value === fallback) params.delete(key)
    else params.set(key, value)
  }
  if ("token" in next) set("token", next.token ?? null, "SOL")
  if ("horizon" in next) set("horizon", next.horizon ?? null, DEFAULTS.horizon)
  if ("view" in next) set("view", next.view ?? null, DEFAULTS.view)
  if ("sort" in next) set("sort", next.sort ? SORT_TO_PARAM[next.sort] : null, SORT_TO_PARAM[DEFAULTS.sort])
  if ("route" in next) set("route", next.route ?? null)
  if ("step" in next) set("step", next.step ?? null)
  const query = params.toString()
  const url = `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`
  if (url === `${window.location.pathname}${window.location.search}${window.location.hash}`) return
  if (mode === "push") window.history.pushState(null, "", url)
  else window.history.replaceState(null, "", url)
}

const AMOUNT_KEY = "hermes.compare.amount"

export function readSavedAmount(token: string): string {
  try {
    const saved = JSON.parse(sessionStorage.getItem(AMOUNT_KEY) ?? "null")
    return saved && saved.token === token && typeof saved.amount === "string" ? saved.amount : ""
  } catch {
    return ""
  }
}

export function saveAmount(token: string, amount: string) {
  try {
    if (amount) sessionStorage.setItem(AMOUNT_KEY, JSON.stringify({ token, amount }))
    else sessionStorage.removeItem(AMOUNT_KEY)
  } catch {
    // Private windows can refuse storage: the amount just isn't kept
  }
}

// Phones and small tablets show one step at a time: the list, then the picked route
export const PHONE_QUERY = "(max-width: 1023px)"
export const isPhoneLayout = () => window.matchMedia(PHONE_QUERY).matches
