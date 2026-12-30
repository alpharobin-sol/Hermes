"use client"

import { useEffect, useMemo, useState, type ReactNode } from "react"
import { X } from "lucide-react"
import { adminFetch, AdminApiError } from "@/lib/admin/api"
import { ago, dateTime, exactTime, num, pct, usd } from "@/lib/admin/format"
import { protocolName } from "@/lib/protocol-logos"
import {
  eventLabel,
  KIND_LABEL,
  query,
  stopLabel,
  TX_STATUS_LABEL,
  type InsightTx,
  type TransactionDetail,
  type TransactionsData,
  type TxStatus,
} from "@/lib/admin/insights"
import { cn } from "@/lib/utils"
import {
  CopyButton,
  DefinitionsNote,
  ExportButton,
  FilterBar,
  mintLabel,
  RouteLabel,
  Select,
  SignatureLink,
  StatusBadge,
  useInsightFilters,
  useQueryState,
  useRouteBook,
  WalletLink,
} from "../insights-kit"
import { eventDetails } from "./activity"
import { Badge, EmptyNote, ErrorNote, Facts, GUTTER, inputClass, Notice, PageHeader, Panel, RoleNote, Stat, StatStrip, Table, Td, useAdminAction, useAdminData, useCan } from "../ui"

// Every transaction Hermes built, from the build to what the chain says: the summary for the range, the list, and one
// transaction in full with what moved in and out of the wallet. A signature never counts as success on its own.

const STATUSES = Object.keys(TX_STATUS_LABEL) as TxStatus[]
const SENT_VIA: Record<string, string> = { jito: "Jito", "jito-rpc": "Jito, then the RPC", rpc: "The RPC", wallet: "The wallet" }

const SOURCE: Record<string, string> = { android: "Android app", web: "Website" }

const sol = (lamports: number | null) => (lamports == null ? "–" : `${num(lamports / 1e9, 6)} SOL`)
const seconds = (s: number | null) => (s == null ? "–" : s < 120 ? `${num(s)} s` : `${num(s / 60, 1)} min`)

export function TransactionsPage() {
  const { filters, set, api } = useInsightFilters("7")
  const { get } = useQueryState()
  const book = useRouteBook()
  const list = {
    status: get("status") || undefined,
    family: get("family") || undefined,
    route: get("route") || undefined,
    wallet: get("wallet") || undefined,
    flagged: get("flagged") || undefined,
    source: get("source") || undefined,
    q: get("q") || undefined,
  }
  const id = get("id")
  const path = `/insights/transactions${query({ ...api, ...list })}`

  const [older, setOlder] = useState<InsightTx[]>([])
  const [olderNext, setOlderNext] = useState<number | null | undefined>(undefined)
  const [moreError, setMoreError] = useState<string | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  useEffect(() => {
    setOlder([])
    setOlderNext(undefined)
    setMoreError(null)
  }, [path])

  const { data, error, loading, reload } = useAdminData<TransactionsData>(path, older.length ? undefined : 30_000)
  const rows = useMemo(() => {
    const first = data?.transactions ?? []
    const ids = new Set(first.map((tx) => tx.id))
    return [...first, ...older.filter((tx) => !ids.has(tx.id))]
  }, [data, older])
  const next = olderNext === undefined ? data?.next ?? null : olderNext

  async function showOlder() {
    if (!next) return
    setLoadingMore(true)
    setMoreError(null)
    try {
      const page = await adminFetch<TransactionsData>(`/insights/transactions${query({ ...api, ...list, before: next })}`)
      setOlder((current) => [...current, ...page.transactions])
      setOlderNext(page.next)
    } catch (err) {
      setMoreError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoadingMore(false)
    }
  }

  const off = error instanceof AdminApiError && error.status === 503

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Transactions" note="Every transaction Hermes built, checked against the chain" />
      <FilterBar filters={filters} set={set} protocols={book.protocols} />
      {off ? <Notice tone="info">The records need DATABASE_URL on the API. Nothing is recorded until it is set.</Notice> : <ErrorNote error={error} />}
      {id && !off && <Detail id={id} book={book} onClose={() => set({ id: null })} onChanged={reload} />}
      {!off && (
        <div className={cn(`flex flex-col ${GUTTER} transition-opacity duration-150`, loading && "opacity-60")}>
          {data && <Summary data={data} status={list.status} onStatus={(status) => set({ status })} />}
          <List
            rows={rows}
            book={book}
            loaded={!!data}
            list={list}
            set={set}
            next={next}
            loadingMore={loadingMore}
            moreError={moreError}
            onMore={showOlder}
            openId={id}
            exportQuery={query({ ...api, ...list })}
          />
          <DefinitionsNote definitions={data?.definitions} keys={["success", "deposits", "withdrawals", "internal", "timezone"]} />
        </div>
      )}
    </div>
  )
}

function Summary({ data, status, onStatus }: { data: TransactionsData; status: string | undefined; onStatus: (status: string | null) => void }) {
  const s = data.summary
  const failed = (s.byStatus.failed ?? 0) + (s.byStatus.expired ?? 0)
  return (
    <>
      <StatStrip label="Transactions in this range" className="md:grid-cols-5">
        <Stat label="Users" value={num(s.wallets)} sub="Wallets these were built for" />
        <Stat label="Users who landed one" value={num(s.walletsLanded)} sub={s.wallets ? `${pct(s.walletsLanded / s.wallets, 0)} of them` : "None yet"} />
        <Stat label="Built" value={num(s.total)} sub="Every status" />
        <Stat label="Succeeded" tone={s.succeeded ? "good" : undefined} value={num(s.succeeded)} sub="Confirmed or finalized" />
        <Stat label="Success rate" value={pct(s.successRate, 0)} sub="Of those that reached an end" />
        <Stat label="Failed or never landed" tone={failed ? "warning" : undefined} value={num(failed)} sub={`${num(s.byStatus.failed ?? 0)} failed on chain`} />
        <Stat label="Waiting on a check" tone={s.pending ? "warning" : undefined} value={num(s.pending)} sub="Built, signed or retrying" />
        <Stat label="Build to landing" value={seconds(s.landedMedianSeconds)} sub="Median, signing included" />
        <Stat label="Amount off" tone={s.amountMismatch ? "warning" : undefined} value={num(s.amountMismatch)} sub="Deposits that moved another amount" />
        <Stat label="Chain reads retried" value={num(s.retries)} sub="Attempts across these rows" />
      </StatStrip>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter by status">
        {STATUSES.filter((key) => (s.byStatus[key] ?? 0) > 0).map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={status === key}
            onClick={() => onStatus(status === key ? null : key)}
            className={cn("btn-soft pill-28 gap-2 text-small", status === key && "bg-hairline")}
          >
            <StatusBadge status={key} />
            <span className="tabular-nums text-muted-foreground">{num(s.byStatus[key] ?? 0)}</span>
          </button>
        ))}
      </div>
    </>
  )
}

function List({
  rows,
  book,
  loaded,
  list,
  set,
  next,
  loadingMore,
  moreError,
  onMore,
  openId,
  exportQuery,
}: {
  rows: InsightTx[]
  book: ReturnType<typeof useRouteBook>
  loaded: boolean
  list: { status?: string; family?: string; route?: string; wallet?: string; flagged?: string; source?: string; q?: string }
  set: (patch: Record<string, string | number | null | undefined | false>) => void
  next: number | null
  loadingMore: boolean
  moreError: string | null
  onMore: () => void
  openId: string
  exportQuery: string
}) {
  const [search, setSearch] = useState(list.q ?? "")
  const [wallet, setWallet] = useState(list.wallet ?? "")
  useEffect(() => setSearch(list.q ?? ""), [list.q])
  useEffect(() => setWallet(list.wallet ?? ""), [list.wallet])
  const filtered = !!(list.status || list.family || list.route || list.wallet || list.flagged || list.source || list.q)
  const routes = [...book.routes.entries()].sort((a, b) => a[1].name.localeCompare(b[1].name))

  return (
    <Panel
      title="Transactions"
      note="Newest first, times in UTC. Open one for everything the chain said. Download takes every transaction these filters match"
      action={<ExportButton kind="transactions" query={exportQuery} />}
      bodyClassName="flex flex-col gap-4"
    >
      <div className="flex flex-wrap items-center gap-2">
        <form
          className="flex min-w-0 flex-[1_1_14rem]"
          onSubmit={(e) => {
            e.preventDefault()
            set({ q: search.trim() || null })
          }}
        >
          <label htmlFor="tx-search" className="sr-only">
            Transaction ID, signature or build id
          </label>
          <input
            id="tx-search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="HX- ID, signature or build id"
            autoComplete="off"
            spellCheck={false}
            className={cn(inputClass, "h-8 min-w-0 rounded-full px-3 font-mono text-small")}
          />
        </form>
        <form
          className="flex min-w-0 flex-[1_1_14rem]"
          onSubmit={(e) => {
            e.preventDefault()
            set({ wallet: wallet.trim() || null })
          }}
        >
          <label htmlFor="tx-wallet" className="sr-only">
            Wallet address
          </label>
          <input
            id="tx-wallet"
            value={wallet}
            onChange={(e) => setWallet(e.target.value)}
            placeholder="Wallet address, then Enter"
            autoComplete="off"
            spellCheck={false}
            className={cn(inputClass, "h-8 min-w-0 rounded-full px-3 font-mono text-small")}
          />
        </form>
        <Select
          label="Status"
          value={list.status ?? ""}
          onChange={(status) => set({ status })}
          options={[{ value: "", label: "Every status" }, { value: "pending", label: "Waiting on a check" }, ...STATUSES.map((key) => ({ value: key, label: TX_STATUS_LABEL[key] }))]}
        />
        <Select
          label="Kind"
          value={list.family ?? ""}
          onChange={(family) => set({ family })}
          options={[
            { value: "", label: "Every kind" },
            { value: "deposit", label: "Deposits" },
            { value: "withdrawal", label: "Withdrawals" },
            { value: "reroute", label: "Reroutes" },
            { value: "claim-link", label: "Claim links" },
            { value: "step", label: "Steps of a flow" },
          ]}
        />
        <Select
          label="From"
          value={list.source ?? ""}
          onChange={(source) => set({ source })}
          options={[
            { value: "", label: "Website and app" },
            { value: "web", label: "Website" },
            { value: "android", label: "Android app" },
          ]}
        />
        <Select
          label="Route"
          value={list.route ?? ""}
          onChange={(route) => set({ route })}
          options={[{ value: "", label: "Every route" }, ...routes.map(([routeId, r]) => ({ value: routeId, label: `${r.name} ${r.token}` }))]}
        />
        <Select
          label="Flags"
          value={list.flagged ?? ""}
          onChange={(flagged) => set({ flagged })}
          options={[
            { value: "", label: "Flagged or not" },
            { value: "amount", label: "Amount off" },
            { value: "any", label: "Anything to look at" },
          ]}
        />
        {filtered && (
          <button type="button" onClick={() => set({ status: null, family: null, route: null, wallet: null, flagged: null, source: null, q: null })} className="btn-soft pill-32 text-small">
            Clear
          </button>
        )}
      </div>

      {rows.length ? (
        <Table
          head={["Transaction ID", "Time (UTC)", "Kind", "Route", "Wallet", "Asked", "Verified", "Status", "Signature", "From", "Sent by", "Landed"]}
          align={["left", "left", "left", "left", "left", "right", "right", "left", "left", "left", "left", "right"]}
        >
          {rows.map((tx) => (
            <tr key={tx.id} className={cn(String(tx.id) === openId && "bg-plate")}>
              <Td>
                <button
                  type="button"
                  onClick={() => set({ id: tx.id })}
                  aria-label={`Open transaction ${tx.ref}`}
                  className="whitespace-nowrap text-left font-mono text-small underline-offset-4 hover:underline"
                >
                  {tx.ref}
                </button>
              </Td>
              <Td className="whitespace-nowrap tabular-nums">
                {exactTime(tx.createdAt)}
                {Date.now() - Date.parse(tx.createdAt) < 86_400_000 && <div className="text-micro text-muted-foreground">{ago(tx.createdAt)}</div>}
              </Td>
              <Td className="font-medium">{KIND_LABEL[tx.kind] ?? tx.kind}</Td>
              <Td>
                <RouteLabel id={tx.route} book={book} />
                {tx.fromRoute && (
                  <span className="mt-0.5 flex items-center gap-1 text-micro text-muted-foreground">
                    from <RouteLabel id={tx.fromRoute} book={book} />
                  </span>
                )}
              </Td>
              <Td>
                <WalletLink address={tx.wallet} walletClass={tx.walletClass} />
              </Td>
              <Td className="text-right tabular-nums">
                {num(tx.requested, 6)} <span className="text-muted-foreground">{tx.token}</span>
                <div className="text-micro text-muted-foreground">{usd(tx.usd)}</div>
              </Td>
              <Td className="text-right tabular-nums">
                {tx.verifiedAmount != null ? (
                  <>
                    {num(tx.verifiedAmount, 6)} <span className="text-muted-foreground">{tx.token}</span>
                    <div className="text-micro text-muted-foreground">{usd(tx.verifiedUsd)}</div>
                  </>
                ) : (
                  <span className="text-muted-foreground">–</span>
                )}
              </Td>
              <Td>
                <span className="flex flex-col gap-0.5">
                  <StatusBadge status={tx.status} />
                  {tx.amountMismatch && <Badge tone="warning">Amount off</Badge>}
                  {tx.stop && (
                    <span className="block max-w-[16rem] truncate text-micro text-muted-foreground" title={tx.stop.reason ?? undefined}>
                      {stopLabel(tx.stop)}
                    </span>
                  )}
                </span>
              </Td>
              <Td>
                <SignatureLink signature={tx.signature} explorer={tx.explorer} />
              </Td>
              <Td className="whitespace-nowrap text-muted-foreground">{tx.source ? SOURCE[tx.source] : "–"}</Td>
              <Td className="text-muted-foreground">{tx.sentVia ? (SENT_VIA[tx.sentVia] ?? tx.sentVia) : "–"}</Td>
              <Td className="text-right tabular-nums text-muted-foreground">{seconds(tx.landedSeconds)}</Td>
            </tr>
          ))}
        </Table>
      ) : loaded ? (
        <EmptyNote>{filtered ? "No transaction matches these filters in this range" : "No transaction in this range"}</EmptyNote>
      ) : (
        <EmptyNote>Loading</EmptyNote>
      )}

      {moreError && <Notice tone="critical">{moreError}</Notice>}
      {next && (
        <div>
          <button type="button" onClick={onMore} disabled={loadingMore} className="btn-soft pill-36 text-small disabled:opacity-60">
            {loadingMore ? "Loading" : "Show older"}
          </button>
        </div>
      )}
    </Panel>
  )
}

const VERIFY_RESULT: Record<string, (status: string) => string> = {
  settled: (status) => `Read again. It is now: ${TX_STATUS_LABEL[status as TxStatus]?.toLowerCase() ?? status}`,
  not_found: () => "The chain has no transaction with this signature yet. Nothing changed",
  no_signature: () => "No signature was reported for this build, so there is nothing to read",
  unchanged: (status) => `Already settled as ${TX_STATUS_LABEL[status as TxStatus]?.toLowerCase() ?? status}. Nothing changed`,
}

function Detail({ id, book, onClose, onChanged }: { id: string; book: ReturnType<typeof useRouteBook>; onClose: () => void; onChanged: () => void }) {
  const { data, error, loading, reload } = useAdminData<TransactionDetail>(`/insights/transactions/${encodeURIComponent(id)}`)
  const can = useCan("operator")
  const action = useAdminAction()
  const [answer, setAnswer] = useState<string | null>(null)
  useEffect(() => setAnswer(null), [id])

  async function readAgain() {
    if (!data) return
    setAnswer(null)
    const result = await action.run<{ result: string; status: string }>(`/insights/transactions/${data.id}/verify`, "POST")
    if (!result) return
    setAnswer((VERIFY_RESULT[result.result] ?? (() => result.result))(result.status))
    void reload()
    onChanged()
  }

  const route = data ? book.routes.get(data.route) : null
  const fields: { label: ReactNode; value: ReactNode; sub?: ReactNode }[] = data
    ? [
        {
          label: "Transaction ID",
          value: (
            <span className="inline-flex items-center gap-0.5 font-mono text-small">
              {data.ref}
              <CopyButton value={data.ref} label="Copy transaction ID" />
            </span>
          ),
        },
        { label: "Status", value: <StatusBadge status={data.status} />, sub: data.amountMismatch ? "The amount moved differs from the amount asked" : undefined },
        { label: "Kind", value: KIND_LABEL[data.kind] ?? data.kind, sub: data.family ? `Counted as a ${data.family}` : "Not counted on its own" },
        { label: "Route", value: <RouteLabel id={data.route} book={book} />, sub: data.fromRoute ? `From ${book.routes.get(data.fromRoute)?.name ?? data.fromRoute}` : data.protocol ? protocolName(data.protocol) : undefined },
        { label: "Wallet", value: <WalletLink address={data.wallet} walletClass={data.walletClass} /> },
        { label: "Signature", value: <SignatureLink signature={data.signature} explorer={data.explorer} /> },
        {
          label: "Build id",
          value: data.buildId ? (
            <span className="inline-flex items-center gap-0.5 font-mono text-small">
              {data.buildId}
              <CopyButton value={data.buildId} label="Copy build id" />
            </span>
          ) : (
            "–"
          ),
          sub: `${data.ref}, ${data.fingerprintSize} instructions fingerprinted`,
        },
        {
          label: "Token",
          value: data.token,
          sub: data.mint ? (
            <span className="inline-flex items-center gap-1.5">
              <span className="font-mono">{`${data.mint.slice(0, 4)}…${data.mint.slice(-4)}`}</span>
              <CopyButton value={data.mint} label="Copy mint" />
            </span>
          ) : undefined,
        },
        { label: "Asked", value: `${num(data.requested, 9)} ${data.token}`, sub: data.usd != null ? `${usd(data.usd)} at build` : "No price at build" },
        {
          label: "Price",
          value: data.priceSource ? data.priceSource.charAt(0).toUpperCase() + data.priceSource.slice(1) : "–",
          sub: data.priceAt ? exactTime(data.priceAt) : undefined,
        },
        {
          label: "Verified on chain",
          value: data.verifiedAmount != null ? `${num(data.verifiedAmount, 9)} ${data.token}` : "–",
          sub: data.verifiedUsd != null ? usd(data.verifiedUsd) : data.family === "reroute" ? "Reroutes keep the amount asked" : undefined,
        },
        { label: "Network fee", value: sol(data.feeLamports) },
        { label: "Slot", value: data.slot != null ? num(data.slot) : "–", sub: data.blockTime ? `Landed ${exactTime(data.blockTime)}` : undefined },
        { label: "Built", value: exactTime(data.createdAt), sub: data.landedSeconds != null ? `Landed ${seconds(data.landedSeconds)} later` : undefined },
        { label: "From", value: data.source ? SOURCE[data.source] : "–", sub: data.source ? undefined : "Not recorded" },
        { label: "Sent by", value: data.sentVia ? (SENT_VIA[data.sentVia] ?? data.sentVia) : "–" },
        { label: "Read by", value: data.provider ?? "–", sub: data.verifiedAt ? exactTime(data.verifiedAt) : "Not read yet" },
        { label: "Chain reads retried", value: num(data.attempts), sub: `Last change ${ago(data.updatedAt)}` },
      ]
    : []

  return (
    <Panel
      title={data ? `${KIND_LABEL[data.kind] ?? data.kind}${route ? ` into ${route.name} ${route.token}` : ""}` : "Transaction"}
      note={data ? `${data.ref} · built ${exactTime(data.createdAt)}` : loading ? "Loading" : undefined}
      action={
        <button
          type="button"
          onClick={onClose}
          aria-label="Close this transaction"
          className="inline-flex size-8 items-center justify-center rounded-full text-muted-foreground transition-colors duration-150 hover:bg-secondary hover:text-foreground"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      }
      bodyClassName="flex flex-col gap-5"
    >
      <ErrorNote error={error} />
      {data && (
        <>
          <Facts items={fields} className="md:grid-cols-3 xl:grid-cols-4" />
          {data.failure && <Notice tone="critical">{data.failure}</Notice>}
          {data.stop && (
            <Notice tone={data.stop.result === "declined" ? "info" : "warning"}>
              {stopLabel(data.stop)}
              {data.stop.reason ? `: ${data.stop.reason}` : ""}
            </Notice>
          )}

          <div className={`grid grid-cols-[minmax(0,1fr)] ${GUTTER} xl:grid-cols-2`}>
            <section className="min-w-0">
              <h3 className="mb-2 text-small font-semibold">What moved in and out of the wallet</h3>
              {data.transfers.length ? (
                <Table head={["Token", "Amount", "Direction"]} align={["left", "right", "left"]}>
                  {data.transfers.map((t) => (
                    <tr key={`${t.mint}-${t.direction}`}>
                      <Td>
                        <span className="inline-flex items-center gap-0.5">
                          <span className="font-medium" title={t.mint}>
                            {mintLabel(t.mint)}
                          </span>
                          <CopyButton value={t.mint} label="Copy mint" />
                        </span>
                      </Td>
                      <Td className="text-right tabular-nums">{num(Math.abs(t.amount), t.decimals)}</Td>
                      <Td className="text-muted-foreground">{t.direction === "in" ? "Into the wallet" : "Out of the wallet"}</Td>
                    </tr>
                  ))}
                </Table>
              ) : (
                <EmptyNote>{data.status === "confirmed" || data.status === "finalized" ? "Nothing moved for this wallet" : "Recorded once it lands"}</EmptyNote>
              )}
            </section>
            <section className="min-w-0">
              <h3 className="mb-2 text-small font-semibold">Its stages</h3>
              {data.events.length ? (
                <ol className="flex flex-col gap-2.5">
                  {data.events.map((event) => {
                    const details = eventDetails(event)
                    return (
                      <li key={event.id} className="flex items-baseline gap-3 text-small">
                        <span className="w-44 shrink-0 tabular-nums text-muted-foreground" title={ago(event.at)}>
                          {exactTime(event.at)}
                        </span>
                        <span className="min-w-0">
                          <span className="font-medium">{eventLabel(event.name)}</span>
                          {details && <span className="block truncate text-micro text-muted-foreground">{details}</span>}
                        </span>
                      </li>
                    )
                  })}
                </ol>
              ) : (
                <EmptyNote>No stage written yet</EmptyNote>
              )}
            </section>
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" onClick={readAgain} disabled={!can || action.busy} className="btn-soft pill-36 text-small disabled:opacity-60">
                {action.busy ? "Reading" : "Read it again"}
              </button>
              <span className="text-small text-muted-foreground">Reads this signature from the chain now and settles what the check left</span>
            </div>
            <RoleNote min="operator" />
            {action.error && <Notice tone="critical">{action.error}</Notice>}
            {answer && <Notice tone="info">{answer}</Notice>}
          </div>
        </>
      )}
    </Panel>
  )
}
