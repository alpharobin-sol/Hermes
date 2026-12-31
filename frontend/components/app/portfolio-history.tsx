"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { storedPass } from "@/lib/history-pass";
import { cn } from "@/lib/utils";
import { radioKeys, radioTab } from "./spoken";
import { getFullUrl } from "@/lib/api/yield-api";
import { RouteLogo } from "@/components/route-logo";
import { formatTokenAmount } from "./tokens";
import { formatUsd } from "./portfolio";

// Every successful transaction of the connected wallet (GET /api/portfolio/:address/history), read from the chain,
// newest first: what left and reached the wallet and a link to it on Solscan. The ones Hermes built carry their
// route and Hermes's tag; the rest are named by what moved (Swap, Received, Sent). Spam airdrops are left out, and a
// token Jupiter doesn't verify shows as its shortened mint, never its claimed name.
//
// Open to the connected wallet, like a block explorer, and the API lets one visitor read only a few wallets an hour
// (backend/src/api/portfolio.ts).

interface Moved {
  symbol: string | null;
  mint: string;
  amount: number;
  direction: "in" | "out";
}

interface HistoryRoute {
  id: string;
  name: string;
}

export interface HistoryItem {
  id: string;
  action: string;
  viaHermes: boolean;
  route: HistoryRoute | null;
  from: HistoryRoute | null;
  usd: number | null;
  moved: Moved[];
  signature: string;
  at: string;
}

// The day on the row (Today shows the time); the full time is in its tooltip
function when(at: string): string {
  const date = new Date(at);
  const today = new Date();
  if (date.toDateString() === today.toDateString())
    return date.toLocaleTimeString(undefined, {
      hour: "2-digit",
      minute: "2-digit",
    });
  const sameYear = date.getFullYear() === today.getFullYear();
  return date.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    ...(sameYear ? {} : { year: "numeric" }),
  });
}

// Enough digits to read a small amount (0.00042 USDC), the usual two or four for the rest
function amountText(amount: number, entry: Moved): string {
  const symbol =
    entry.symbol ?? `${entry.mint.slice(0, 4)}…${entry.mint.slice(-4)}`;
  const digits = entry.symbol === "SOL" ? 4 : 2;
  const text =
    amount > 0 && amount < 10 ** -digits
      ? amount.toLocaleString(undefined, { maximumSignificantDigits: 3 })
      : formatTokenAmount(amount, entry.symbol === "SOL" ? "SOL" : "");
  return `${text} ${symbol}`;
}

// What left and what arrived, from the chain
function movedText(item: HistoryItem): string {
  const side = (direction: "in" | "out", sign: string) =>
    item.moved
      // SOL under 0.01 beside another token is the network fee or an account's rent, not what you moved
      .filter(
        (entry) =>
          !(
            entry.symbol === "SOL" &&
            entry.amount < 0.01 &&
            item.moved.some((other) => other.symbol !== "SOL")
          ),
      )
      .filter((entry) => entry.direction === direction)
      .map((entry) => `${sign}${amountText(entry.amount, entry)}`)
      .join(", ");
  return (
    [side("out", "−"), side("in", "+")].filter(Boolean).join(" → ") ||
    "Open on Solscan to see it"
  );
}

function title(item: HistoryItem): string {
  if (item.from && item.route)
    return `${item.action} · ${item.from.name} → ${item.route.name}`;
  return item.route ? `${item.action} · ${item.route.name}` : item.action;
}

type View = "hermes" | "all";

export function PortfolioHistory({ address }: { address: string }) {
  // What you did in Hermes first (owner's call, 31 Dec 2026); All adds every other transaction of the wallet
  const [view, setView] = useState<View>("hermes");
  const [items, setItems] = useState<HistoryItem[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  const load = useCallback(
    async (before?: string) => {
      const query = `?view=${view}${before ? `&before=${before}` : ""}`;
      // A pass from a sign-in or a transaction made here is sent along, so this wallet never counts against the
      // per-visitor limit; without one the API still answers for the connected wallet
      const pass = storedPass(address);
      const response = await fetch(
        getFullUrl(`/api/portfolio/${address}/history${query}`),
        {
          cache: "no-store",
          headers: pass ? { "x-history-pass": pass } : {},
        },
      );
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body?.success)
        throw new Error(
          body?.error ?? "Your history didn't load. Try again in a moment.",
        );
      return body.history as {
        items: HistoryItem[];
        next: string | null;
      } | null;
    },
    [address, view],
  );

  useEffect(() => {
    let live = true;
    setItems(null);
    setFailed(null);
    load()
      .then((history) => {
        if (!live) return;
        setItems(history?.items ?? []);
        setNext(history?.next ?? null);
      })
      .catch(
        (error) =>
          live &&
          setFailed(
            error instanceof Error
              ? error.message
              : "Your history didn't load.",
          ),
      );
    return () => {
      live = false;
    };
  }, [load]);

  const more = async () => {
    if (!next) return;
    setLoadingMore(true);
    try {
      const history = await load(next);
      setItems((current) => [...(current ?? []), ...(history?.items ?? [])]);
      setNext(history?.next ?? null);
    } catch (error) {
      setFailed(
        error instanceof Error ? error.message : "Your history didn't load.",
      );
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-title font-semibold">History</h2>
        <div
          role="radiogroup"
          onKeyDown={radioKeys}
          aria-label="Which transactions"
          className="segmented pill-32"
        >
          {(["hermes", "all"] as const).map((option, index) => (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={view === option}
              tabIndex={radioTab(view === option, index)}
              onClick={() => setView(option)}
              className={cn(
                "pill text-small font-medium transition-colors duration-150",
                view === option
                  ? "bg-secondary text-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {option === "hermes" ? "In Hermes" : "All"}
            </button>
          ))}
        </div>
      </div>

      {failed && items === null ? (
        <p className="m-0 text-small text-muted-foreground">{failed}</p>
      ) : items === null ? (
        <p className="m-0 text-small text-muted-foreground">Loading…</p>
      ) : items.length === 0 ? (
        <p className="m-0 text-small text-muted-foreground">
          {view === "hermes"
            ? "Nothing yet. Every deposit, withdrawal, Reroute and swap you make in Hermes shows here."
            : "Nothing yet. Every transaction this wallet makes shows here."}
        </p>
      ) : (
        <ol className="m-0 flex list-none flex-col gap-1 p-0">
          {items.map((item) => (
            <li key={item.id}>
              <a
                href={`https://solscan.io/tx/${item.signature}`}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-3 rounded-row px-3 py-2.5 transition-colors duration-150 hover:bg-plate"
              >
                {item.route ? (
                  <RouteLogo
                    routeId={item.route.id}
                    name={item.route.name}
                    className="size-9 shrink-0"
                  />
                ) : (
                  <span
                    aria-hidden="true"
                    className="size-9 shrink-0 rounded-full bg-secondary"
                  />
                )}
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="truncate text-body font-medium">
                    {title(item)}
                  </span>
                  <span className="truncate text-small text-muted-foreground">
                    {movedText(item)}
                  </span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-0.5 text-right">
                  {item.viaHermes && item.usd !== null ? (
                    <span className="text-small">{formatUsd(item.usd)}</span>
                  ) : null}
                  {item.viaHermes && view === "all" ? (
                    <span className="pill pill-20 bg-secondary text-micro text-muted-foreground">
                      Hermes
                    </span>
                  ) : null}
                  <span
                    className="inline-flex items-center gap-1 text-micro text-muted-foreground"
                    title={new Date(item.at).toLocaleString()}
                  >
                    {when(item.at)}
                    <ArrowUpRight className="size-3" aria-hidden="true" />
                    <span className="sr-only">Open on Solscan</span>
                  </span>
                </span>
              </a>
            </li>
          ))}
        </ol>
      )}

      {next && (
        <button
          type="button"
          onClick={more}
          disabled={loadingMore}
          className="btn-soft pill-40 self-center text-small"
        >
          {loadingMore ? "Loading…" : "Show more"}
        </button>
      )}
    </div>
  );
}
