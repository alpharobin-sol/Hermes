"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { storedPass } from "@/lib/history-pass";
import { cn } from "@/lib/utils";
import { radioKeys, radioTab } from "./spoken";
import { getFullUrl } from "@/lib/api/yield-api";
import { RouteLogo } from "@/components/route-logo";
import { BASE_TOKENS, formatTokenAmount } from "./tokens";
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
  icon: string | null;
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

// Hermes's own marks for its tokens (SOL wears Solana's mark on black, as everywhere in the app)
const OWN_ICONS = new Map(
  BASE_TOKENS.map((token) => [token.symbol, token.icon]),
);

function TokenIcon({
  entry,
  route,
  className,
}: {
  entry: Moved;
  route?: HistoryRoute | null;
  className?: string;
}) {
  const [broken, setBroken] = useState(false);
  const src = (entry.symbol && OWN_ICONS.get(entry.symbol)) || entry.icon;
  if (src && !broken)
    // eslint-disable-next-line @next/next/no-img-element
    return (
      <img
        src={src}
        alt=""
        onError={() => setBroken(true)}
        className={cn("rounded-full bg-secondary object-cover", className)}
      />
    );
  // A route's own receipt token (USD*, ONyc, PRIME) with no icon of its own wears its protocol's logo
  if (route)
    return (
      <RouteLogo routeId={route.id} name={route.name} className={className} />
    );
  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex items-center justify-center rounded-full bg-secondary text-micro font-semibold text-muted-foreground",
        className,
      )}
    >
      {(entry.symbol ?? entry.mint).slice(0, 2)}
    </span>
  );
}

// What moved, without the network fee and account rent (SOL under 0.01 beside another token)
function shown(item: HistoryItem): Moved[] {
  return item.moved.filter(
    (entry) =>
      !(
        entry.symbol === "SOL" &&
        entry.amount < 0.01 &&
        item.moved.some((other) => other.symbol !== "SOL")
      ),
  );
}

// The row's picture, after Jupiter's and Phantom's activity lists: a swap is the two tokens overlapping, what left
// behind what arrived; a Hermes route wears its protocol's logo as a badge on the token
function RowIcon({ item }: { item: HistoryItem }) {
  const moved = shown(item);
  const out = moved.find((entry) => entry.direction === "out");
  const into = moved.find((entry) => entry.direction === "in");
  const main = into ?? out;
  const route = item.route;
  if (out && into)
    return (
      <span className="relative size-10 shrink-0">
        <TokenIcon
          entry={out}
          route={route}
          className="absolute top-0 left-0 size-6"
        />
        <TokenIcon
          entry={into}
          route={route}
          className="absolute right-0 bottom-0 size-7 ring-2 ring-card"
        />
      </span>
    );
  return (
    <span className="relative size-10 shrink-0">
      {main ? (
        <TokenIcon entry={main} route={route} className="size-10" />
      ) : (
        <span className="block size-10 rounded-full bg-secondary" />
      )}
      {route && main && (OWN_ICONS.has(main.symbol ?? "") || main.icon) ? (
        <RouteLogo
          routeId={route.id}
          name={route.name}
          className="absolute -right-0.5 -bottom-0.5 size-4 ring-2 ring-card"
        />
      ) : null}
    </span>
  );
}

function dayLabel(at: string): string {
  const date = new Date(at);
  const today = new Date();
  const yesterday = new Date(today.getTime() - 86_400_000);
  if (date.toDateString() === today.toDateString()) return "Today";
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
  const sameYear = date.getFullYear() === today.getFullYear();
  return date.toLocaleDateString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    ...(sameYear ? {} : { year: "numeric" }),
  });
}

type View = "hermes" | "all";

function groups(items: HistoryItem[]): [string, HistoryItem[]][] {
  const out: [string, HistoryItem[]][] = [];
  for (const item of items) {
    const day = dayLabel(item.at);
    const last = out[out.length - 1];
    if (last && last[0] === day) last[1].push(item);
    else out.push([day, [item]]);
  }
  return out;
}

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
        <div className="flex flex-col gap-4">
          {groups(items).map(([day, list]) => (
            <section key={day} className="flex flex-col gap-1">
              <h3 className="label-caps m-0 px-3 text-muted-foreground">
                {day}
              </h3>
              <ol className="m-0 flex list-none flex-col p-0">
                {list.map((item) => {
                  const moved = shown(item);
                  const into = moved.filter(
                    (entry) => entry.direction === "in",
                  );
                  const out = moved.filter(
                    (entry) => entry.direction === "out",
                  );
                  const time = new Date(item.at).toLocaleTimeString(undefined, {
                    hour: "2-digit",
                    minute: "2-digit",
                  });
                  const detail =
                    item.from && item.route
                      ? `${item.from.name} → ${item.route.name}`
                      : item.route?.name;
                  const pair =
                    out.length && into.length
                      ? `${out[0].symbol ?? "Token"} → ${into[0].symbol ?? "Token"}`
                      : undefined;
                  return (
                    <li key={item.id}>
                      <a
                        href={`https://solscan.io/tx/${item.signature}`}
                        target="_blank"
                        rel="noreferrer"
                        title="Open on Solscan"
                        className="flex items-center gap-3 rounded-row px-3 py-2.5 transition-colors duration-150 hover:bg-plate"
                      >
                        <RowIcon item={item} />
                        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <span className="flex items-center gap-2">
                            <span className="truncate text-body font-medium">
                              {item.action}
                            </span>
                            {item.viaHermes && view === "all" ? (
                              <span className="pill pill-20 shrink-0 bg-secondary text-micro text-muted-foreground">
                                Hermes
                              </span>
                            ) : null}
                          </span>
                          <span className="truncate text-small text-muted-foreground">
                            {[detail ?? pair, time].filter(Boolean).join(" · ")}
                          </span>
                        </span>
                        <span className="flex shrink-0 flex-col items-end gap-0.5 text-right tabular-nums">
                          {into.length ? (
                            <span className="text-body font-medium">
                              {into
                                .map(
                                  (entry) =>
                                    `+${amountText(entry.amount, entry)}`,
                                )
                                .join(", ")}
                            </span>
                          ) : null}
                          {out.length ? (
                            <span
                              className={
                                into.length
                                  ? "text-small text-muted-foreground"
                                  : "text-body font-medium"
                              }
                            >
                              {out
                                .map(
                                  (entry) =>
                                    `−${amountText(entry.amount, entry)}`,
                                )
                                .join(", ")}
                            </span>
                          ) : null}
                          {!into.length && !out.length ? (
                            <span className="inline-flex items-center gap-1 text-small text-muted-foreground">
                              Solscan{" "}
                              <ArrowUpRight
                                className="size-3"
                                aria-hidden="true"
                              />
                            </span>
                          ) : item.usd !== null &&
                            !(into.length && out.length) ? (
                            <span className="text-small text-muted-foreground">
                              {formatUsd(item.usd)}
                            </span>
                          ) : null}
                        </span>
                      </a>
                    </li>
                  );
                })}
              </ol>
            </section>
          ))}
        </div>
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
