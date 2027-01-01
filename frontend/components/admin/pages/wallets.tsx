"use client"

import { useEffect, useState, type FormEvent } from "react"
import Link from "next/link"
import { ChevronLeft, ExternalLink, Search } from "lucide-react"

import { cn } from "@/lib/utils"
import { AdminApiError } from "@/lib/admin/api"
import { ago, dateTime, num, shortAddress, usd } from "@/lib/admin/format"
import { protocolName } from "@/lib/protocol-logos"
import { eventLabel, KIND_LABEL, query, stopLabel, type WalletClass, type WalletHoldings, type WalletDirectory, type WalletProfile } from "@/lib/admin/insights"
import { useAdminHref } from "../admin-shell"
import {
  ClassTag,
  CopyButton,
  EventProps,
  mintLabel,
  ProtocolLabel,
  RouteLabel,
  Select,
  SignatureLink,
  StatusBadge,
  ExportButton,
  useQueryState,
  useRouteBook,
  When,
} from "../insights-kit"
import {
  EmptyNote,
  ErrorNote,
  GUTTER,
  inputClass,
  Notice,
  PageHeader,
  Panel,
  RoleNote,
  Segmented,
  Stat,
  StatStrip,
  Table,
  Td,
  useAdminAction,
  useAdminData,
  useCan,
} from "../ui"

// Every wallet Hermes has a record of, and each one's own page: what it did in the app (after Accept All), every
// transaction built for it and what the chain says, the protocols and tokens it used. A wallet is not a person, and
// nothing here says who owns one. Opening a wallet is logged in the audit log.

const SORTS = [
  { value: "last_active", label: "Last active" },
  { value: "first_seen", label: "First seen" },
  { value: "volume", label: "Volume" },
  { value: "transactions", label: "Transactions" },
  { value: "interactions", label: "Interactions" },
]
const CLASSES: { value: WalletClass; label: string; title: string }[] = [
  { value: "user", label: "User", title: "Counted in every figure" },
  { value: "internal", label: "Internal", title: "The team's own wallet, left out of counts" },
  { value: "test", label: "Test", title: "A test wallet, left out of counts" },
]
// The directory's own parameters, kept when a wallet opens so the way back keeps them
const DIRECTORY_KEYS = ["q", "class", "protocol", "activity", "seen", "sort", "page"] as const

const looksLikeAddress = (value: string) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value)
const recordsOff = (error: unknown) => error instanceof AdminApiError && error.status === 503
const OFF_NOTE = "The records need DATABASE_URL on the API. Once it is set, wallets appear as they use Hermes"

export function WalletsPage() {
  const { get } = useQueryState()
  const address = get("address")
  return address ? <Profile address={address} /> : <Directory />
}

// ---------- The directory ----------

function Directory() {
  const { get, set } = useQueryState()
  const href = useAdminHref()
  const book = useRouteBook()
  const q = get("q")
  const cls = get("class") || "all"
  const protocol = get("protocol")
  const activity = get("activity") || "any"
  const seen = get("seen") || "0"
  const sort = get("sort") || "last_active"
  const page = Math.max(0, Number(get("page")) || 0)
  const [text, setText] = useState(q)
  useEffect(() => setText(q), [q])

  const params = {
    q: q || undefined,
    class: cls !== "all" ? cls : undefined,
    protocol: protocol || undefined,
    activity: activity !== "any" ? activity : undefined,
    seen: seen !== "0" ? seen : undefined,
    sort: sort !== "last_active" ? sort : undefined,
    page: page || undefined,
  }
  const { data, error, loading } = useAdminData<WalletDirectory>(`/insights/wallets${query(params)}`, 60_000)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const value = text.trim()
    // A whole address opens that wallet; anything shorter searches by its start
    if (looksLikeAddress(value) && value.length >= 32) set({ address: value })
    else set({ q: value, page: null })
  }
  const pick = (key: string, value: string, fallback: string) => set({ [key]: value === fallback ? null : value, page: null })
  const first = data && data.total ? data.page * data.pageSize + 1 : 0
  const last = data ? Math.min(data.total, data.page * data.pageSize + data.wallets.length) : 0
  const filtered = !!(q || cls !== "all" || protocol || activity !== "any" || seen !== "0")

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Wallets" note="Every wallet Hermes has a record of. Open one for its activity and transactions" />

      <div className="flex flex-col gap-3 rounded-card border border-hairline bg-card px-4 py-3 shadow-card sm:px-5">
        <form onSubmit={submit} role="search" className="flex min-w-0 items-center gap-2">
          <label htmlFor="wallet-search" className="sr-only">
            Find a wallet
          </label>
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <input
              id="wallet-search"
              type="search"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="A wallet address, or its first letters"
              autoComplete="off"
              spellCheck={false}
              className={cn(inputClass, "pl-9 font-mono text-small sm:text-body")}
            />
          </div>
          <button type="submit" className="btn-frame pill-36 text-small">
            Find
          </button>
        </form>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5">
          <Select
            label="Kind of wallet"
            value={cls}
            onChange={(value) => pick("class", value, "all")}
            options={[
              { value: "all", label: "Every wallet" },
              { value: "user", label: "Users" },
              { value: "internal", label: "Internal" },
              { value: "test", label: "Test" },
            ]}
          />
          <Select
            label="Protocol"
            value={protocol}
            onChange={(value) => pick("protocol", value, "")}
            options={[{ value: "", label: "Every protocol" }, ...book.protocols.map((id) => ({ value: id, label: protocolName(id) }))]}
          />
          <Select
            label="What it did"
            value={activity}
            onChange={(value) => pick("activity", value, "any")}
            options={[
              { value: "any", label: "Any activity" },
              { value: "deposited", label: "Has deposited" },
              { value: "transacted", label: "Built a transaction" },
              { value: "browsing", label: "No transaction yet" },
            ]}
          />
          <Select
            label="Last active"
            value={seen}
            onChange={(value) => pick("seen", value, "0")}
            options={[
              { value: "0", label: "Any time" },
              { value: "1", label: "Active in a day" },
              { value: "7", label: "Active in 7 days" },
              { value: "30", label: "Active in 30 days" },
              { value: "90", label: "Active in 90 days" },
            ]}
          />
          <Select label="Sort" value={sort} onChange={(value) => pick("sort", value, "last_active")} options={SORTS.map((s) => ({ value: s.value, label: `By ${s.label.toLowerCase()}` }))} />
          {filtered && (
            <button type="button" onClick={() => set({ q: null, class: null, protocol: null, activity: null, seen: null, page: null })} className="btn-soft pill-32 text-small">
              Clear
            </button>
          )}
        </div>
      </div>

      {recordsOff(error) ? <Notice tone="info">{OFF_NOTE}</Notice> : <ErrorNote error={error} />}
      {!data && !error && <EmptyNote>Loading the wallets</EmptyNote>}

      {data && (
        <Panel
          title={data.total ? `${num(data.total)} ${data.total === 1 ? "wallet" : "wallets"}` : "No wallet"}
          note={filtered ? "Matching the filters" : "Every network wallet Hermes recorded, users and the team's alike"}
          action={<ExportButton kind="wallets" query={query({ ...params, page: undefined })} />}
          className={cn("transition-opacity duration-150", loading && "opacity-60")}
        >
          {data.wallets.length ? (
            <Table
              head={["Wallet", "First seen", "Last active", "Interactions", "Transactions", "Protocols", "Deposits", "Withdrawals", "Volume"]}
              align={["left", "left", "left", "right", "right", "right", "right", "right", "right"]}
            >
              {data.wallets.map((w) => (
                <tr key={w.address}>
                  <Td>
                    <span className="inline-flex min-w-0 items-center gap-0.5">
                      <Link
                        href={href(`/wallets${query({ ...Object.fromEntries(DIRECTORY_KEYS.map((k) => [k, get(k)])), address: w.address })}`)}
                        className="font-mono text-small font-medium underline-offset-4 hover:underline"
                        title={w.address}
                      >
                        {shortAddress(w.address)}
                      </Link>
                      <CopyButton value={w.address} label="Copy wallet address" />
                      {w.class !== "user" && <ClassTag value={w.class} />}
                    </span>
                    <span className="block text-micro text-muted-foreground">{w.walletApp ?? (w.lastEvent ? eventLabel(w.lastEvent) : "No in-app event")}</span>
                  </Td>
                  <Td className="text-muted-foreground">
                    <span title={dateTime(w.firstSeen)}>{ago(w.firstSeen)}</span>
                  </Td>
                  <Td>
                    <span title={dateTime(w.lastActive)}>{ago(w.lastActive)}</span>
                  </Td>
                  <Td className="text-right tabular-nums">{num(w.interactions)}</Td>
                  <Td className="text-right tabular-nums">{num(w.transactions)}</Td>
                  <Td className="text-right tabular-nums">{num(w.protocols)}</Td>
                  <Td className="text-right tabular-nums">
                    {num(w.deposits)}
                    <span className="block text-micro text-muted-foreground">{usd(w.depositUsd)}</span>
                  </Td>
                  <Td className="text-right tabular-nums">
                    {num(w.withdrawals)}
                    <span className="block text-micro text-muted-foreground">{usd(w.withdrawalUsd)}</span>
                  </Td>
                  <Td className="text-right font-medium tabular-nums">{usd(w.volumeUsd)}</Td>
                </tr>
              ))}
            </Table>
          ) : (
            <EmptyNote>{filtered ? "No wallet matches these filters" : "No wallet yet. One appears when it builds a transaction or, with Accept All, uses the app"}</EmptyNote>
          )}
          {data.total > data.pageSize && (
            <nav aria-label="Pages of wallets" className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <span className="text-small text-muted-foreground tabular-nums">
                {num(first)}–{num(last)} of {num(data.total)}
              </span>
              <span className="flex gap-2">
                <button type="button" disabled={page === 0} onClick={() => set({ page: page - 1 || null })} className="btn-frame pill-32 text-small">
                  Previous
                </button>
                <button type="button" disabled={last >= data.total} onClick={() => set({ page: page + 1 })} className="btn-frame pill-32 text-small">
                  Next
                </button>
              </span>
            </nav>
          )}
        </Panel>
      )}
    </div>
  )
}

// ---------- One wallet ----------

function Profile({ address }: { address: string }) {
  const { get, set } = useQueryState()
  const book = useRouteBook()
  const before = get("before")
  const { data, error, loading, reload } = useAdminData<WalletProfile>(`/insights/wallets/${encodeURIComponent(address)}${query({ before })}`, 60_000)
  const missing = error instanceof AdminApiError && error.status === 404
  const back = () => set({ address: null, before: null })

  return (
    <div className="flex flex-col gap-6">
      <button type="button" onClick={back} className="inline-flex w-fit items-center gap-1 text-small font-medium text-muted-foreground transition-colors duration-150 hover:text-foreground">
        <ChevronLeft className="size-4" aria-hidden="true" />
        Wallets
      </button>
      <PageHeader title="Wallet" />
      <div className="-mt-4 flex min-w-0 flex-wrap items-center gap-x-1 gap-y-1">
        <span className="min-w-0 break-all font-mono text-small sm:text-body">{address}</span>
        <CopyButton value={address} label="Copy wallet address" />
        {data && (
          <a
            href={data.explorer}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-small font-medium underline-offset-4 hover:underline"
          >
            Solscan
            <ExternalLink className="size-3.5 text-muted-foreground" aria-hidden="true" />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        )}
      </div>

      {missing ? (
        <Notice tone="info">Hermes has no record of this wallet</Notice>
      ) : recordsOff(error) ? (
        <Notice tone="info">{OFF_NOTE}</Notice>
      ) : (
        <ErrorNote error={error} />
      )}
      {!data && !error && <EmptyNote>Loading the wallet</EmptyNote>}
      {data && <ProfileBody data={data} loading={loading} reload={reload} book={book} before={before} setBefore={(value) => set({ before: value })} />}
    </div>
  )
}

function ProfileBody({
  data,
  loading,
  reload,
  book,
  before,
  setBefore,
}: {
  data: WalletProfile
  loading: boolean
  reload: () => Promise<void>
  book: ReturnType<typeof useRouteBook>
  before: string
  setBefore: (value: number | null) => void
}) {
  const href = useAdminHref()
  const { summary } = data
  const landed = (summary.statuses.confirmed ?? 0) + (summary.statuses.finalized ?? 0)

  return (
    <div className={cn(`flex flex-col ${GUTTER} transition-opacity duration-150`, loading && "opacity-60")}>
      <StatStrip label="This wallet" className="md:grid-cols-3 xl:grid-cols-6">
        <Stat label="First seen" value={<span title={dateTime(data.firstSeen)}>{ago(data.firstSeen)}</span>} sub={dateTime(data.firstSeen)} />
        <Stat label="Last active" value={<span title={dateTime(data.lastActive)}>{ago(data.lastActive)}</span>} sub={dateTime(data.lastActive)} />
        <Stat label="Transactions" value={num(summary.transactions)} sub={`${num(landed)} landed, ${num(summary.failed)} failed`} />
        <Stat label="Deposits" value={num(summary.deposits)} sub={usd(summary.depositUsd)} />
        <Stat label="Withdrawals" value={num(summary.withdrawals)} sub={usd(summary.withdrawalUsd)} />
        <Stat label="Net flow" value={usd(summary.netUsd)} sub={summary.reroutes ? `${num(summary.reroutes)} Reroutes, not added` : "Deposits less withdrawals"} />
      </StatStrip>

      <ScoreCard data={data} />
      <StoryPanel data={data} />
      <HoldingsPanel address={data.address} />

      <div className={`grid grid-cols-[minmax(0,1fr)] ${GUTTER} xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]`}>
        <div className={`flex min-w-0 flex-col ${GUTTER}`}>
          <ClassPanel data={data} reload={reload} />
          <TagsPanel data={data} reload={reload} />
        </div>
        <Panel title="Wallet apps" note="The wallet app named when it connected, from visitors who chose Accept All">
          {data.walletApps.length ? (
            <Table head={["App", "Connections", "First", "Last"]} align={["left", "right", "left", "left"]}>
              {data.walletApps.map((a) => (
                <tr key={a.app}>
                  <Td className="font-medium">{a.app}</Td>
                  <Td className="text-right tabular-nums">{num(a.times)}</Td>
                  <Td className="text-muted-foreground">{dateTime(a.firstAt)}</Td>
                  <Td>{dateTime(a.lastAt)}</Td>
                </tr>
              ))}
            </Table>
          ) : (
            <EmptyNote>No connection recorded. Hermes records one only after Accept All</EmptyNote>
          )}
        </Panel>
      </div>

      <div className={`grid grid-cols-[minmax(0,1fr)] ${GUTTER} xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]`}>
        <Panel title="Protocols" note="Each protocol this wallet looked at or used">
          {data.protocols.length ? (
            <Table head={["Protocol", "Views", "Transactions", "Deposits", "Withdrawals", "Last"]} align={["left", "right", "right", "right", "right", "left"]}>
              {data.protocols.map((p) => (
                <tr key={p.protocol}>
                  <Td>
                    <ProtocolLabel id={p.protocol} />
                  </Td>
                  <Td className="text-right tabular-nums">{num(p.views)}</Td>
                  <Td className="text-right tabular-nums">{num(p.transactions)}</Td>
                  <Td className="text-right tabular-nums">
                    {num(p.deposits)}
                    <span className="block text-micro text-muted-foreground">{usd(p.depositUsd)}</span>
                  </Td>
                  <Td className="text-right tabular-nums">
                    {num(p.withdrawals)}
                    <span className="block text-micro text-muted-foreground">{usd(p.withdrawalUsd)}</span>
                  </Td>
                  <Td className="text-muted-foreground">{p.lastAt ? <span title={dateTime(p.lastAt)}>{ago(p.lastAt)}</span> : "–"}</Td>
                </tr>
              ))}
            </Table>
          ) : (
            <EmptyNote>No protocol yet</EmptyNote>
          )}
        </Panel>
        <Panel title="By token" note="What the chain shows leaving and reaching this wallet">
          {data.assets.length ? (
            <Table head={["Token", "Deposited", "In USD", "Withdrawn", "In USD"]} align={["left", "right", "right", "right", "right"]}>
              {data.assets.map((a) => (
                <tr key={a.token}>
                  <Td className="font-medium">{a.token}</Td>
                  <Td className="text-right tabular-nums">{num(a.depositAmount, 6)}</Td>
                  <Td className="text-right tabular-nums">{usd(a.depositUsd)}</Td>
                  <Td className="text-right tabular-nums">{num(a.withdrawalAmount, 6)}</Td>
                  <Td className="text-right tabular-nums">{usd(a.withdrawalUsd)}</Td>
                </tr>
              ))}
            </Table>
          ) : (
            <EmptyNote>No transaction yet</EmptyNote>
          )}
        </Panel>
      </div>

      <Panel title="Transactions" note="Every transaction Hermes built for this wallet, newest first, with what the chain says">
        {data.transactions.length ? (
          <Table
            head={["When", "Kind", "Route", "Asked", "Landed", "Moved", "Status", "Signature"]}
            align={["left", "left", "left", "right", "right", "left", "left", "left"]}
          >
            {data.transactions.map((t) => (
              <tr key={t.id}>
                <Td className="text-muted-foreground">
                  <Link href={href(`/transactions?id=${t.id}`)} className="underline-offset-4 hover:text-foreground hover:underline">
                    <When at={t.createdAt} id={t.ref} />
                  </Link>
                </Td>
                <Td>{KIND_LABEL[t.kind] ?? t.kind}</Td>
                <Td>
                  <RouteLabel id={t.route} book={book} />
                  {t.fromRoute && (
                    <span className="block text-micro text-muted-foreground">From {book.routes.get(t.fromRoute)?.name ?? t.fromRoute}</span>
                  )}
                </Td>
                <Td className="text-right tabular-nums">
                  {num(t.requested, 6)} {t.token}
                  {t.usd != null && <span className="block text-micro text-muted-foreground">{usd(t.usd)}</span>}
                </Td>
                <Td className="text-right tabular-nums">
                  {t.verifiedAmount != null ? (
                    <>
                      {num(t.verifiedAmount, 6)} {t.token}
                      <span className={cn("block text-micro", t.amountMismatch ? "font-medium text-warning" : "text-muted-foreground")}>
                        {t.amountMismatch ? "Not the amount asked" : usd(t.verifiedUsd)}
                      </span>
                    </>
                  ) : (
                    <span className="text-muted-foreground">–</span>
                  )}
                </Td>
                <Td>
                  {t.transfers.length ? (
                    <ul className="flex flex-col gap-0.5 text-small tabular-nums">
                      {t.transfers.map((x) => (
                        <li key={x.mint} title={x.mint}>
                          <span className={x.direction === "in" ? "text-success" : "text-muted-foreground"}>{x.direction === "in" ? "In" : "Out"}</span>{" "}
                          {num(Math.abs(x.amount), 6)} {mintLabel(x.mint)}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <span className="text-muted-foreground">–</span>
                  )}
                </Td>
                <Td>
                  <StatusBadge status={t.status} />
                  {t.stop && (
                    <span className="block max-w-[16rem] truncate text-micro text-muted-foreground" title={t.stop.reason ?? undefined}>
                      {stopLabel(t.stop)}
                    </span>
                  )}
                  {t.failure && (
                    <span className="block max-w-[16rem] truncate text-micro text-muted-foreground" title={t.failure}>
                      {t.failure}
                    </span>
                  )}
                </Td>
                <Td>
                  <SignatureLink signature={t.signature} explorer={t.explorer} />
                </Td>
              </tr>
            ))}
          </Table>
        ) : (
          <EmptyNote>No transaction built for this wallet yet</EmptyNote>
        )}
      </Panel>

      <Panel
        title="Activity"
        note={before ? "Older events" : "What this wallet did, newest first. In-app events come only after Accept All"}
        action={
          before ? (
            <button type="button" onClick={() => setBefore(null)} className="btn-soft pill-28 text-small">
              Newest
            </button>
          ) : undefined
        }
      >
        {data.timeline.length ? (
          <ol className="flex flex-col">
            {data.timeline.map((e) => (
              <li
                key={e.id}
                className="grid grid-cols-[minmax(0,1fr)] gap-x-4 gap-y-1 border-b border-row-line py-3 first:pt-0 last:border-b-0 last:pb-0 sm:grid-cols-[8.5rem_minmax(0,1fr)_auto]"
              >
                <span className="text-small text-muted-foreground" title={dateTime(e.at)}>
                  {dateTime(e.at).replace(" UTC", "")}
                </span>
                <span className="min-w-0">
                  <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-medium">{eventLabel(e.name)}</span>
                    {e.route && <RouteLabel id={e.route} book={book} className="text-small text-muted-foreground" />}
                  </span>
                  <EventProps properties={e.properties} />
                </span>
                <span className="flex items-center gap-2 sm:justify-end">
                  {e.transaction && (
                    <Link href={href(`/transactions?id=${e.transaction.id}`)} className="text-small font-medium underline-offset-4 hover:underline">
                      <StatusBadge status={e.transaction.status} />
                    </Link>
                  )}
                  {e.source !== "api" && <span className="text-micro text-muted-foreground">{e.source === "android" ? "Android app" : "Site"}</span>}
                </span>
              </li>
            ))}
          </ol>
        ) : (
          <EmptyNote>{before ? "No older event" : "No event yet"}</EmptyNote>
        )}
        {data.timelineMore != null && (
          <button type="button" onClick={() => setBefore(data.timelineMore)} className="btn-frame mt-4 pill-32 text-small">
            Show older
          </button>
        )}
      </Panel>
    </div>
  )
}

// Who this wallet is to Hermes: a user, or the team's own or a test wallet that stays out of every count
// How long a wait reads: "4 min", "3 h", "2 days"
function span(seconds: number): string {
  if (seconds < 90) return `${seconds} s`
  if (seconds < 5400) return `${Math.round(seconds / 60)} min`
  if (seconds < 172800) return `${Math.round(seconds / 3600)} h`
  return `${Math.round(seconds / 86400)} days`
}

const SOURCE_WORD: Record<string, string> = { web: "Website", android: "Android" }

function ScoreCard({ data }: { data: WalletProfile }) {
  const c = data.card
  const user = data.class === "user"
  return (
    <StatStrip label="Score card" className="md:grid-cols-3 xl:grid-cols-6">
      <Stat label="User number" value={user ? `#${num(c.rank)}` : "–"} sub={user ? `of ${num(c.users)} by first seen` : "Not counted: not a user"} />
      <Stat label="Days active" value={num(c.daysActive)} sub={c.visits ? `${num(c.visits)} visits recorded` : "Visits need Accept All"} />
      <Stat
        label="First deposit"
        value={c.secondsToFirstDeposit != null ? span(c.secondsToFirstDeposit) : "None yet"}
        sub={c.firstDepositAt ? `after first seen, on ${dateTime(c.firstDepositAt)}` : `${num(c.stopped)} stopped short`}
      />
      <Stat label="Reroutes" value={num(c.reroutes)} sub={`${num(c.deposits)} deposits landed`} />
      <Stat label="Claim links" value={`${num(c.gifts)} sent`} sub={`${num(c.claims)} claimed`} />
      <Stat
        label="Uses"
        value={c.sources.length > 1 ? "Both" : c.sources.length ? SOURCE_WORD[c.sources[0]] ?? c.sources[0] : "–"}
        sub={`${c.sources.length > 1 ? "Website and Android, " : ""}${c.alerts ? "alerts on" : "no alerts"}${c.declined ? `, declined ${num(c.declined)}` : ""}`}
      />
    </StatStrip>
  )
}

function HoldingsPanel({ address }: { address: string }) {
  const { data, error, loading } = useAdminData<WalletHoldings>(`/insights/wallets/${encodeURIComponent(address)}/holdings`, 120_000)
  return (
    <Panel title="Holds now" note="What this wallet holds in each route right now, read on chain the way Portfolio reads it. Not stored">
      <ErrorNote error={error} />
      {data ? (
        <div className="flex flex-col gap-3">
          {data.positions.length ? (
            <Table head={["Route", "Holding", "Value", "Earned"]} align={["left", "right", "right", "right"]}>
              {data.positions.map((p) => (
                <tr key={p.routeId}>
                  <Td className="font-medium">{p.name}</Td>
                  <Td className="text-right tabular-nums">
                    {num(p.holding.amount, 6)} <span className="text-muted-foreground">{p.holding.symbol}</span>
                  </Td>
                  <Td className="text-right tabular-nums">{p.valueUsd != null ? usd(p.valueUsd) : "–"}</Td>
                  <Td className="text-right tabular-nums">{p.earnedUsd != null ? usd(p.earnedUsd) : "–"}</Td>
                </tr>
              ))}
            </Table>
          ) : (
            <EmptyNote>Nothing in any route right now</EmptyNote>
          )}
          <p className="text-micro text-muted-foreground">
            {data.totalUsd != null ? `${usd(data.totalUsd)} in all. ` : ""}
            {data.unavailable.length ? `Not read just now: ${data.unavailable.join(", ")}. ` : ""}
            Read {data.updatedAt.slice(11, 16)} UTC
          </p>
        </div>
      ) : (
        !error && <EmptyNote>{loading ? "Reading the chain" : "Nothing read yet"}</EmptyNote>
      )}
    </Panel>
  )
}

function StoryPanel({ data }: { data: WalletProfile }) {
  const [all, setAll] = useState(false)
  const lines = all ? data.story : data.story.slice(0, 8)
  return (
    <Panel title="What it did" note="Each visit in plain words, newest first. Steps in the app show only after Accept All, or from the Android app">
      {data.story.length ? (
        <div className="flex flex-col gap-3">
          <ol className="flex flex-col gap-2.5">
            {lines.map((line, i) => (
              <li key={`${line.day}-${i}`} className="grid grid-cols-[minmax(0,1fr)] gap-1 sm:grid-cols-[6.5rem_minmax(0,1fr)] sm:gap-3">
                <span className="text-micro tabular-nums text-muted-foreground sm:pt-0.5">{line.day}</span>
                <span className="text-small">{line.steps.join(" → ")}</span>
              </li>
            ))}
          </ol>
          {data.story.length > 8 && (
            <button type="button" onClick={() => setAll(!all)} className="btn-soft pill-32 self-start text-small">
              {all ? "Show less" : `Show all ${num(data.story.length)}`}
            </button>
          )}
        </div>
      ) : (
        <EmptyNote>Nothing recorded yet</EmptyNote>
      )}
    </Panel>
  )
}

function TagsPanel({ data, reload }: { data: WalletProfile; reload: () => Promise<void> }) {
  const can = useCan("operator")
  const { busy, error, run } = useAdminAction()
  const [text, setText] = useState(data.tags.join(", "))
  const [note, setNote] = useState(data.tagsNote ?? "")
  useEffect(() => {
    setText(data.tags.join(", "))
    setNote(data.tagsNote ?? "")
  }, [data.tags, data.tagsNote])
  const tags = [...new Set(text.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean))]
  const changed = tags.join(",") !== data.tags.join(",") || (note.trim() || null) !== (data.tagsNote ?? null)
  const save = async () => {
    const done = await run(`/insights/wallets/${encodeURIComponent(data.address)}/tags`, "PUT", { tags, note: note.trim() || null })
    if (done) await reload()
  }
  return (
    <Panel title="Tags and notes" note="The team's own labels, such as tester, partner or asked for help. They don't change any count">
      <div className="flex flex-col gap-3">
        <label className="flex flex-col gap-1.5">
          <span className="text-small text-muted-foreground">Tags, split by commas</span>
          <input
            type="text"
            value={text}
            maxLength={300}
            onChange={(e) => setText(e.target.value)}
            disabled={!can || busy}
            placeholder="tester, partner"
            className={inputClass}
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-small text-muted-foreground">Notes</span>
          <textarea
            value={note}
            maxLength={500}
            rows={3}
            onChange={(e) => setNote(e.target.value)}
            disabled={!can || busy}
            placeholder="What they asked, what we told them"
            className={cn(inputClass, "h-auto py-2")}
          />
        </label>
        <button type="button" disabled={!can || busy || !changed} onClick={() => void save()} className="btn-frame pill-36 self-start text-small">
          {busy ? "Saving" : "Save"}
        </button>
        {error && <Notice tone="critical">{error}</Notice>}
        <RoleNote min="operator" />
      </div>
    </Panel>
  )
}

function ClassPanel({ data, reload }: { data: WalletProfile; reload: () => Promise<void> }) {
  const can = useCan("operator")
  const { busy, error, run } = useAdminAction()
  const [value, setValue] = useState<WalletClass>(data.class)
  const [note, setNote] = useState(data.classNote ?? "")
  useEffect(() => {
    setValue(data.class)
    setNote(data.classNote ?? "")
  }, [data.class, data.classNote])
  const changed = value !== data.class || (note.trim() || null) !== (data.classNote ?? null)

  const save = async () => {
    const done = await run(`/insights/wallets/${encodeURIComponent(data.address)}/class`, "PUT", { class: value, note: note.trim() || null })
    if (done) await reload()
  }

  return (
    <Panel title="Kind of wallet" note="Internal and test wallets stay out of every count. Their records stay">
      <div className="flex flex-col gap-3">
        <Segmented label="Kind of wallet" value={value} onChange={setValue} options={CLASSES} disabled={!can || busy} />
        <label className="flex flex-col gap-1.5">
          <span className="text-small text-muted-foreground">Note, for the team</span>
          <input
            type="text"
            value={note}
            maxLength={200}
            onChange={(e) => setNote(e.target.value)}
            disabled={!can || busy}
            placeholder="Whose it is, or why"
            className={inputClass}
          />
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" disabled={!can || busy || !changed} onClick={() => void save()} className="btn-frame pill-36 text-small">
            {busy ? "Saving" : "Save"}
          </button>
          {data.class !== "user" && <ClassTag value={data.class} />}
        </div>
        {error && <Notice tone="critical">{error}</Notice>}
        <RoleNote min="operator" />
      </div>
    </Panel>
  )
}
