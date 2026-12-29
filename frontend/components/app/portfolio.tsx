"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { RotateCw, Share2 } from "lucide-react";

import { cn } from "@/lib/utils";
import { getFullUrl, YieldAPI, type YieldRoute } from "@/lib/api/yield-api";
import { isTopRated } from "@/lib/top-rated";
import { takePortfolioChanged } from "@/lib/portfolio-changed";
import { RouteLogo } from "@/components/route-logo";
import { formatTokenAmount } from "./tokens";
import { WithdrawDialog } from "./withdraw-dialog";
import { GiftDialog } from "./gift-dialog";
import { ShareCardDialog } from "./share-card-dialog";
import { SentLinks } from "./sent-links";
import { ClaimAPI, type ClaimTerms } from "@/lib/api/claim-api";
import { MoveDialog, moveTargets, moveTokens } from "./move-dialog";
import { PositionAlertToggle, useAlerts } from "./alerts";
import { signedPercent } from "./coingecko-market";
import { COINGECKO_URL, DataPoweredBy } from "./coingecko-credit";

// What the connected wallet holds in each route Hermes lists and what it has earned. The API reads it live from the
// chain, Kamino and Jupiter Lend, and keeps each wallet's answer a minute.

export interface Position {
  routeId: string;
  name: string;
  category: "liquid-staking" | "lending";
  token: string; // what value and earned are counted in
  holding: { amount: number; symbol: string };
  value: number | null;
  valueUsd: number | null;
  earned: number | null;
  earnedUsd: number | null;
  earnedNote: string | null;
  since: string | null;
  apy: number | null;
  safety: number | null;
  website: string;
  source: string;
  note: string | null;
  // A SOL position's dollar change since its deposits: the yield it earned and what SOL's price did to what went in
  sinceDeposit?: {
    costUsd: number;
    yieldUsd: number;
    solPriceUsd: number;
  } | null;
  sinceDepositNote?: string | null;
}

export interface Portfolio {
  address: string;
  positions: Position[];
  totalUsd: number | null; // null when a value couldn't be priced right now
  earnedUsd: number | null;
  prices: Partial<Record<"SOL" | "USDC" | "USDT" | "JupUSD", number>>; // USD
  priceSources?: Partial<
    Record<"SOL" | "USDC" | "USDT" | "JupUSD", "CoinGecko" | "Pyth" | "Jupiter">
  >; // where each price came from
  totalChange24h?: { usd: number; share: number } | null; // what the positions' value moved in 24 hours from prices alone
  solPriceUsd?: number | null; // what SOL's price did to the SOL positions since their deposits
  solPriceMissing?: string[]; // SOL positions left out of it
  unavailable: string[];
  history: boolean;
  updatedAt: string;
}

type State =
  | { status: "idle" | "loading" | "error"; portfolio: Portfolio | null }
  | { status: "ready"; portfolio: Portfolio };

export function usePortfolio(address: string | null, active: boolean) {
  const [state, setState] = useState<State>({
    status: "idle",
    portfolio: null,
  });
  const [tick, setTick] = useState(0);
  const refresh = useCallback(() => setTick((n) => n + 1), []);

  // A new wallet starts empty, never with the last wallet's positions
  useEffect(() => setState({ status: "idle", portfolio: null }), [address]);

  useEffect(() => {
    if (!address || !active) return;
    const controller = new AbortController();
    setState((prev) => ({
      status: "loading",
      portfolio: prev.portfolio?.address === address ? prev.portfolio : null,
    }));
    // A refresh (the button, or after a transaction) asks the API to read again, not to repeat its minute-old answer
    const fresh = takePortfolioChanged() || tick > 0;
    fetch(getFullUrl(`/api/portfolio/${address}${fresh ? "?fresh=1" : ""}`), {
      signal: controller.signal,
      cache: "no-store",
    })
      .then((res) => res.json())
      .then((json) => {
        if (json?.success && json.portfolio)
          setState({ status: "ready", portfolio: json.portfolio });
        else
          setState((prev) => ({ status: "error", portfolio: prev.portfolio }));
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setState((prev) => ({ status: "error", portfolio: prev.portfolio }));
      });
    return () => controller.abort();
  }, [address, active, tick]);

  return { ...state, refresh };
}

const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});

// "+$28.20", "−$1,600.00": a true minus sign
function signedUsd(value: number): string {
  return `${value >= 0 ? "+" : "−"}${formatUsd(Math.abs(value))}`;
}

// What the SOL positions made since their deposits, in two parts: the yield, and what SOL's own price did to what went
// in (each deposit at SOL's price the hour it landed, from CoinGecko). A new holder's first question when the dollar
// value drops: was it the route or SOL? Shown only when at least one SOL position can be split.
function SinceDeposit({ portfolio }: { portfolio: Portfolio }) {
  const split = portfolio.positions.filter((p) => p.sinceDeposit);
  if (!split.length || portfolio.solPriceUsd == null) return null;
  const yieldUsd = split.reduce((sum, p) => sum + p.sinceDeposit!.yieldUsd, 0);
  const priceUsd = portfolio.solPriceUsd;
  const missing = portfolio.solPriceMissing ?? [];
  const tone = (value: number) =>
    value >= 0 ? "text-success" : "text-warning";
  return (
    <section
      aria-label="Since you deposited"
      className="rounded-field bg-plate px-4 py-3.5"
    >
      <h3 className="label-caps text-micro">Since you deposited</h3>
      <dl className="m-0 mt-2 grid grid-cols-2 gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <dt className="text-micro text-muted-foreground">From the yield</dt>
          <dd
            className={cn(
              "m-0 truncate text-lead font-semibold tabular-nums",
              tone(yieldUsd),
            )}
          >
            {signedUsd(yieldUsd)}
          </dd>
        </div>
        <div className="flex min-w-0 flex-col gap-0.5">
          <dt className="text-micro text-muted-foreground">
            From SOL&apos;s price
          </dt>
          <dd
            className={cn(
              "m-0 truncate text-lead font-semibold tabular-nums",
              tone(priceUsd),
            )}
          >
            {signedUsd(priceUsd)}
          </dd>
        </div>
      </dl>
      <p className="mt-2 text-micro text-muted-foreground">
        On your SOL positions{split.length === 1 ? ` (${split[0].name})` : ""}:
        the yield at SOL&apos;s price now, and each deposit at SOL&apos;s price
        the hour it landed. Together they are the value now less what went in,
        in dollars.
        {missing.length > 0 &&
          ` Leaves out ${missing.join(" and ")}, where Hermes can't tell.`}{" "}
        <Link
          href="/docs/portfolio#yield-or-price"
          className="font-medium underline underline-offset-2"
        >
          How it&apos;s counted
        </Link>
      </p>
    </section>
  );
}

// What Hermes's route choice saved this wallet on deposits that landed (GET /api/portfolio/:address/saved): on each,
// the path Hermes took against the best other path it quoted, and no Hermes fee. Measured, never estimated.
function SavedCell({ address, quiet = false }: { address: string; quiet?: boolean }) {
  const [saved, setSaved] = useState<{ usd: number; routed: number; deposits: number } | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    fetch(getFullUrl(`/api/portfolio/${address}/saved`), { cache: "no-store", signal: controller.signal })
      .then((r) => r.json())
      .then((body) => setSaved(body?.saved ?? null))
      .catch(() => {})
    return () => controller.abort()
  }, [address])
  // Beside an empty portfolio it shows only when there is something to show
  if (quiet && !(saved && saved.usd > 0)) return null
  return (
    <div className="col-span-2 flex min-w-0 flex-col gap-1 px-4 py-3.5 @min-[44rem]:col-span-1">
      <dt className="label-caps text-micro">Saved by routing</dt>
      <dd className={cn("m-0 truncate text-heading font-semibold", saved && saved.usd > 0 ? "text-success" : "text-muted-foreground")}>
        {saved === null ? "—" : formatUsd(saved.usd)}
      </dd>
      <dd className="m-0 text-micro text-muted-foreground">
        {saved === null
          ? "Not known yet"
          : saved.routed > 0
            ? `Best route on ${saved.routed} of ${saved.deposits} transactions · 0% Hermes fee`
            : "Against the next best route · 0% Hermes fee"}
      </dd>
    </div>
  )
}

export function formatUsd(value: number): string {
  if (value !== 0 && Math.abs(value) < 0.01)
    return value < 0 ? "−<$0.01" : "<$0.01";
  return value < 0 ? `−${usd.format(-value)}` : usd.format(value);
}

function signed(value: number, token: string): string {
  return `${value < 0 ? "−" : "+"}${formatTokenAmount(Math.abs(value), token)} ${token}`;
}

// Read the positions again once a transaction lands, and once more a few seconds later: the RPC is several nodes, and
// the first read can reach one that hasn't seen the transaction yet
function afterTransaction(refresh: () => void) {
  refresh();
  setTimeout(refresh, 5_000);
}

// The positions table's columns once the positions run 704px wide (44rem): the route (and what it holds), then each
// number right-aligned in its own column, then the buttons. Safety gets its own column from 800px (50rem); narrower, it
// sits under the route's name as on phones, so a long name like Sanctum Infinity keeps its room beside a wider wallet
// card. One grid for the header and every row (subgrid), so the columns line up even when a row has one button.
function hasPriceSource(portfolio: Portfolio): boolean {
  return Object.keys(portfolio.priceSources ?? {}).length > 0;
}

// Where Portfolio's dollar values come from: CoinGecko, with Jupiter's price for any token CoinGecko didn't answer for.
// "Data powered by" beside CoinGecko's logo, the attribution CoinGecko's guide asks for.
function PriceCredit({ sources }: { sources: Portfolio["priceSources"] }) {
  const entries = Object.entries(sources ?? {});
  if (!entries.length) return null;
  const jupiter = entries
    .filter(([, source]) => source === "Jupiter")
    .map(([symbol]) => symbol);
  if (!entries.some(([, source]) => source === "CoinGecko")) {
    const names = [...new Set(entries.map(([, source]) => source))].sort();
    return <p>Prices from {names.join(" and ")}</p>;
  }
  return (
    <p className="flex flex-wrap items-center gap-x-4 gap-y-1">
      <DataPoweredBy url={COINGECKO_URL} />
      {jupiter.length > 0 && (
        <span>Jupiter&apos;s price for {jupiter.join(" and ")}</span>
      )}
    </p>
  );
}

const POSITION_COLUMNS =
  "@min-[44rem]:grid-cols-[minmax(0,3fr)_minmax(max-content,1fr)_minmax(max-content,1fr)_minmax(max-content,1fr)_max-content] @min-[50rem]:grid-cols-[minmax(0,3fr)_minmax(max-content,1fr)_minmax(max-content,1fr)_minmax(max-content,1fr)_minmax(max-content,1fr)_max-content]";
const POSITION_ROW =
  "@min-[44rem]:col-span-full @min-[44rem]:grid @min-[44rem]:grid-cols-subgrid @min-[44rem]:gap-x-4";

// Hermes proposes a reroute when a top rated route for the same token pays at least half a point more today
const SUGGEST_GAIN = 0.005;

function suggestion(
  routes: YieldRoute[],
  position: Position,
): YieldRoute | null {
  if (position.apy === null) return null;
  const best = moveTargets(routes, position)
    .filter(isTopRated)
    .reduce<YieldRoute | null>(
      (top, route) => (!top || route.apy > top.apy ? route : top),
      null,
    );
  return best && best.apy - position.apy >= SUGGEST_GAIN ? best : null;
}

// What the wallet has in Hermes's routes: the total, then one row per position with what it holds and its Safety
// Score, what it's worth and what it has earned
export function PortfolioSection({
  status,
  portfolio,
  onRefresh,
  onWithdrawn,
}: {
  status: State["status"];
  portfolio: Portfolio | null;
  onRefresh: () => void;
  onWithdrawn?: () => void; // after a withdrawal lands, so the wallet's balances refresh too
}) {
  const loading = status === "loading";
  // The position being withdrawn from. Kept while the dialog closes, so it doesn't empty mid-animation.
  const [withdrawing, setWithdrawing] = useState<Position | null>(null);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  // The position being moved, and the route proposed for it
  const [moving, setMoving] = useState<{
    position: Position;
    to: string | null;
  } | null>(null);
  const [moveOpen, setMoveOpen] = useState(false);
  // The position being gifted as a claim link, and which positions can be (staking tokens and Jupiter Lend, mainnet)
  const [gifting, setGifting] = useState<Position | null>(null);
  const [giftOpen, setGiftOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [claimTerms, setClaimTerms] = useState<ClaimTerms | null>(null);
  const positions = portfolio?.positions ?? [];
  const empty = positions.length === 0 && portfolio?.unavailable.length === 0
  const missingEarned = positions.some(
    (p) => p.earned === null && !p.earnedNote,
  );

  // Alerts that follow the wallet learn its routes here. Only a full read can take a route off.
  const { syncHeld } = useAlerts();
  useEffect(() => {
    if (portfolio)
      syncHeld(
        portfolio.positions.map((p) => p.routeId),
        portfolio.unavailable.length === 0,
      );
  }, [portfolio, syncHeld]);

  // Live routes, for moves and their proposals. Loaded once there is something to move.
  const [routes, setRoutes] = useState<YieldRoute[]>([]);
  const hasPositions = positions.length > 0;
  useEffect(() => {
    if (!hasPositions) return;
    const controller = new AbortController();
    YieldAPI.getRoutes(undefined, { signal: controller.signal })
      .then(setRoutes)
      .catch(() => {});
    return () => controller.abort();
  }, [hasPositions]);

  useEffect(() => {
    if (!hasPositions) return;
    ClaimAPI.terms()
      .then(setClaimTerms)
      .catch(() => {});
  }, [hasPositions]);
  const giftable = (p: Position) =>
    claimTerms?.routes.some((r) => r.routeId === p.routeId) ?? false;

  const openMove = (position: Position, to: string | null) => {
    setMoving({ position, to });
    setMoveOpen(true);
  };

  return (
    <section aria-label="Earning" className="@container flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="label-caps">Earning</h2>
        <div className="flex items-center gap-1">
          {portfolio && portfolio.positions.length > 0 && (
            <button
              type="button"
              onClick={() => setShareOpen(true)}
              className="btn-soft pill-32 text-small"
            >
              <Share2 className="size-4" aria-hidden />
              <span>Share card</span>
            </button>
          )}
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            aria-label="Refresh positions"
            className="grid size-9 place-items-center rounded-full text-muted-foreground hover:bg-secondary hover:text-foreground disabled:opacity-60"
          >
            <RotateCw className={cn("size-4", loading && "animate-spin")} />
          </button>
        </div>
      </div>

      {portfolio && empty ? (
        // Nothing to total yet: say so and give the way in, in place of a row of zeros
        <div className="flex flex-col items-center gap-2 rounded-field bg-background px-5 py-7 text-center">
          <p className="m-0 text-lead font-semibold">Nothing earning yet</p>
          <p className="m-0 max-w-[38ch] text-body text-muted-foreground">
            Pick a route and it shows here, with what it is worth and what it has earned.
          </p>
          <Link href="/app" className="btn-teal pill-44 mt-2 text-body">
            Compare routes
          </Link>
          <dl className="m-0 empty:hidden">
            <SavedCell address={portfolio.address} quiet />
          </dl>
        </div>
      ) : portfolio ? (
        // The totals, like the stat cards over Gloam's portfolio and Titan's profile: what the positions are worth, what
        // they have earned and how many routes hold them
        <dl className="m-0 grid grid-cols-2 gap-px overflow-hidden rounded-field bg-plate @min-[44rem]:grid-cols-4">
          <div className="flex min-w-0 flex-col gap-1 px-4 py-3.5">
            <dt className="label-caps text-micro">Value</dt>
            <dd className="m-0 truncate text-heading font-semibold">
              {portfolio.totalUsd !== null
                ? formatUsd(portfolio.totalUsd)
                : "—"}
            </dd>
            <dd className="m-0 text-micro text-muted-foreground">
              {portfolio.totalUsd === null ? (
                <>
                  Prices didn&apos;t load.{" "}
                  <button
                    type="button"
                    onClick={onRefresh}
                    className="font-medium underline underline-offset-2"
                  >
                    Try again
                  </button>
                </>
              ) : (
                <>
                  <span className="whitespace-nowrap">
                    {portfolio.prices.SOL
                      ? `≈ ${formatTokenAmount(portfolio.totalUsd / portfolio.prices.SOL, "SOL")} SOL`
                      : "In US dollars"}
                  </span>
                  {/* The move from prices alone: its own line in a narrow card, beside the SOL from the table's width */}
                  {portfolio.totalChange24h && portfolio.totalUsd > 0 && (
                    <span className="block whitespace-nowrap @min-[44rem]:inline">
                      <span className="hidden @min-[44rem]:inline"> · </span>
                      {signedPercent(portfolio.totalChange24h.share)} in 24h
                    </span>
                  )}
                </>
              )}
            </dd>
          </div>
          <div className="flex min-w-0 flex-col gap-1 px-4 py-3.5">
            <dt className="label-caps text-micro">Earned</dt>
            <dd
              className={cn(
                "m-0 truncate text-heading font-semibold",
                portfolio.earnedUsd === null
                  ? "text-muted-foreground"
                  : portfolio.earnedUsd >= 0
                    ? "text-success"
                    : "text-warning",
              )}
            >
              {portfolio.earnedUsd === null
                ? "—"
                : `${portfolio.earnedUsd >= 0 ? "+" : ""}${formatUsd(portfolio.earnedUsd)}`}
            </dd>
            <dd className="m-0 text-micro text-muted-foreground">
              {portfolio.earnedUsd === null
                ? "Not known for these positions yet"
                : "Value now less what went in"}
            </dd>
          </div>
          <div className="hidden min-w-0 flex-col gap-1 px-4 py-3.5 @min-[44rem]:flex">
            <dt className="label-caps text-micro">Routes</dt>
            <dd className="m-0 text-heading font-semibold">
              {positions.length}
            </dd>
            <dd className="m-0 text-micro text-muted-foreground">
              Held in this wallet
            </dd>
          </div>
          <SavedCell address={portfolio.address} />
        </dl>
      ) : status === "error" ? null : (
        <span
          aria-hidden="true"
          className="h-[88px] w-full animate-pulse rounded-field bg-plate"
        />
      )}

      {portfolio && <SinceDeposit portfolio={portfolio} />}

      {status === "error" && (
        <p className="text-small text-warning">
          Your positions didn&apos;t load.{" "}
          <button
            type="button"
            onClick={onRefresh}
            className="font-medium underline underline-offset-2"
          >
            Try again
          </button>
        </p>
      )}
      {portfolio && portfolio.unavailable.length > 0 && (
        <p className="text-small text-warning">
          {portfolio.unavailable.join(" and ")} didn&apos;t answer, so some
          positions may be missing.{" "}
          <button
            type="button"
            onClick={onRefresh}
            className="font-medium underline underline-offset-2"
          >
            Try again
          </button>
        </p>
      )}

      {positions.length > 0 && (
        // Phones and narrow cards: one stacked row per position. From 704px of positions (a laptop's Portfolio) a table, the
        // way Titan's and Gloam's portfolios list holdings: a column per number, right-aligned so they line up, and the
        // buttons at the end of the row.
        <div
          className={cn(
            "flex flex-col gap-1.5 @min-[44rem]:grid @min-[44rem]:gap-x-4 @min-[44rem]:gap-y-0.5",
            POSITION_COLUMNS,
          )}
        >
          <div
            aria-hidden="true"
            className={cn(
              POSITION_ROW,
              "label-caps hidden px-3 pb-1 text-micro",
            )}
          >
            <span>Route</span>
            <span className="text-right">APY</span>
            <span className="hidden text-right @min-[50rem]:block">Safety</span>
            <span className="text-right">Value</span>
            <span className="text-right">Earned</span>
            <span className="sr-only">Actions</span>
          </div>
          <ul
            className={cn(
              "m-0 flex list-none flex-col gap-1.5 p-0 @min-[44rem]:gap-y-0.5",
              POSITION_ROW,
            )}
          >
            {positions.map((p) => {
              const better = suggestion(routes, p);
              // No route to move into, in its own token or another: Withdraw alone. A USDT position, while USDT routes are
              // off, can still move into a SOL or USDC route. While the routes load, the button waits, turned off, so the
              // row doesn't shift.
              const reroutable =
                routes.length === 0 || moveTokens(routes, p).length > 0;
              const holding = `${formatTokenAmount(p.holding.amount, p.token)} ${p.holding.symbol}`;
              const value =
                p.valueUsd !== null
                  ? formatUsd(p.valueUsd)
                  : p.value !== null
                    ? `${formatTokenAmount(p.value, p.token)} ${p.token}`
                    : "—";
              const earned = p.earned !== null && (
                <span
                  className={cn(
                    "text-micro @min-[44rem]:text-body @min-[44rem]:font-medium",
                    p.earned >= 0 ? "text-success" : "text-warning",
                  )}
                >
                  {signed(p.earned, p.token)}
                </span>
              );
              return (
                <li
                  key={p.routeId}
                  className={cn(
                    "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2.5 rounded-field bg-background px-3 py-3",
                    POSITION_ROW,
                    "@min-[44rem]:rounded-row @min-[44rem]:bg-transparent @min-[44rem]:py-2.5 @min-[44rem]:transition-colors @min-[44rem]:hover:bg-plate",
                  )}
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <RouteLogo
                      routeId={p.routeId}
                      name={p.name}
                      className="size-9 shrink-0"
                    />
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span className="truncate text-body font-semibold">
                        {p.name}
                      </span>
                      <span className="truncate text-micro text-muted-foreground">
                        {holding}
                        {p.safety !== null && (
                          <span className="@min-[50rem]:hidden">
                            {" "}
                            · Safety {p.safety}
                          </span>
                        )}
                      </span>
                    </span>
                  </span>
                  <span className="hidden text-right text-body @min-[44rem]:block">
                    {p.apy !== null ? `${(p.apy * 100).toFixed(2)}%` : "—"}
                  </span>
                  <span className="hidden text-right text-body @min-[50rem]:block">
                    {p.safety ?? "—"}
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-0.5">
                    <span className="text-body font-semibold">{value}</span>
                    <span className="@min-[44rem]:hidden">{earned}</span>
                    {p.valueUsd !== null && p.value !== null && (
                      <span className="hidden text-micro text-muted-foreground @min-[44rem]:block">
                        ≈ {formatTokenAmount(p.value, p.token)} {p.token}
                      </span>
                    )}
                  </span>
                  <span
                    className="hidden flex-col items-end gap-0.5 @min-[44rem]:flex"
                    title={
                      p.earned === null
                        ? (p.earnedNote ?? undefined)
                        : undefined
                    }
                  >
                    {earned || (
                      <span className="text-body text-muted-foreground">—</span>
                    )}
                    {p.earned !== null && p.earnedUsd !== null && (
                      <span className="text-micro text-muted-foreground">
                        {formatUsd(p.earnedUsd)}
                      </span>
                    )}
                  </span>
                  <div className="col-span-full flex items-center gap-2 @min-[44rem]:col-span-1 @min-[44rem]:justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        setWithdrawing(p);
                        setWithdrawOpen(true);
                      }}
                      className="btn-soft pill-36 text-small"
                    >
                      Withdraw
                    </button>
                    {/* With a proposal below, its Reroute button is the one */}
                    {!better && reroutable && (
                      <button
                        type="button"
                        onClick={() => openMove(p, null)}
                        disabled={routes.length === 0}
                        className="btn-soft pill-36 text-small"
                      >
                        Reroute
                      </button>
                    )}
                    {giftable(p) && (
                      <button
                        type="button"
                        onClick={() => {
                          setGifting(p);
                          setGiftOpen(true);
                        }}
                        className="btn-soft pill-36 text-small"
                      >
                        Gift
                      </button>
                    )}
                  </div>
                  {/* The notes span the row without counting toward the columns' widths (contain-inline-size), so a long
                      note never stretches the numbers and squeezes the route's name */}
                  {(p.earnedNote || p.note) && (
                    <p className="col-span-full -mt-1 text-micro text-muted-foreground contain-inline-size @min-[44rem]:pl-12">
                      {p.note ?? p.earnedNote}
                    </p>
                  )}
                  {p.sinceDeposit &&
                    (Math.abs(p.sinceDeposit.yieldUsd) >= 0.005 ||
                      Math.abs(p.sinceDeposit.solPriceUsd) >= 0.005) && (
                      <p className="col-span-full -mt-1 text-micro text-muted-foreground contain-inline-size @min-[44rem]:pl-12">
                        Since you deposited:{" "}
                        <span className="whitespace-nowrap tabular-nums">
                          {signedUsd(p.sinceDeposit.yieldUsd)}
                        </span>{" "}
                        from the yield,{" "}
                        <span className="whitespace-nowrap tabular-nums">
                          {signedUsd(p.sinceDeposit.solPriceUsd)}
                        </span>{" "}
                        from SOL&apos;s price
                      </p>
                    )}
                  {better && p.apy !== null && (
                    <div className="col-span-full flex items-center gap-3 rounded-row bg-secondary px-3 py-2 contain-inline-size">
                      <span className="min-w-0 flex-1 text-small">
                        <span className="font-semibold">{better.name}</span>{" "}
                        pays{" "}
                        <span className="font-semibold text-ink">
                          {(better.apy * 100).toFixed(2)}%
                        </span>
                        , {((better.apy - p.apy) * 100).toFixed(2)} points more.
                        Top rated, Safety {better.safety?.score}.
                      </span>
                      <button
                        type="button"
                        onClick={() => openMove(p, better.id)}
                        className="btn-soft pill-32 shrink-0 bg-card text-small hover:bg-hairline"
                      >
                        Reroute
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <SentLinks onChanged={() => afterTransaction(onRefresh)} />

      {positions.length > 0 && (
        <PositionAlertToggle routes={positions.map((p) => p.routeId)} />
      )}

      {portfolio && (positions.length > 0 || hasPriceSource(portfolio)) && (
        <div className="space-y-2 text-micro text-muted-foreground">
          {positions.length > 0 && (
            <p>
              Live from your wallet, Kamino, Jupiter Lend and Project 0. Earned
              is what a position is worth now minus what you paid in, network
              fees aside.
              {missingEarned &&
                " Earned for staking tokens, Jupiter Lend and Project 0 is coming soon."}
              {portfolio.totalChange24h &&
                " The 24h move counts prices only, on what you hold now."}
            </p>
          )}
          <PriceCredit sources={portfolio.priceSources} />
        </div>
      )}
      {moving && (
        <MoveDialog
          position={moving.position}
          routes={routes}
          initialTo={moving.to}
          open={moveOpen}
          onOpenChange={setMoveOpen}
          onDone={() => {
            afterTransaction(onRefresh);
            onWithdrawn?.();
          }}
        />
      )}
      {portfolio && portfolio.positions.length > 0 && (
        <ShareCardDialog
          positions={portfolio.positions}
          open={shareOpen}
          onOpenChange={setShareOpen}
        />
      )}
      {gifting && (
        <GiftDialog
          position={gifting}
          capUsd={claimTerms?.capUsd ?? null}
          open={giftOpen}
          onOpenChange={setGiftOpen}
          onDone={() => afterTransaction(onRefresh)}
        />
      )}
      {withdrawing && (
        <WithdrawDialog
          position={withdrawing}
          open={withdrawOpen}
          onOpenChange={setWithdrawOpen}
          onDone={() => {
            afterTransaction(onRefresh);
            onWithdrawn?.();
          }}
        />
      )}
    </section>
  );
}
