"use client"

import { useEffect, useMemo, useState } from "react"
import { useConnection, useWallet } from "@solana/wallet-adapter-react"
import { ConnectWalletDialog } from "@/components/app/wallet-connect/CustomConnectKit"
import { VersionedTransaction } from "@solana/web3.js"
import { Check, Circle, ExternalLink } from "lucide-react"

import { cn } from "@/lib/utils"
import { adminFetch } from "@/lib/admin/api"
import { dateTime, num, shortAddress, solscanAccount, solscanTx } from "@/lib/admin/format"
import { isDeclined, sendAndWatch } from "@/lib/send-transaction"
import { Badge, EmptyNote, ErrorNote, Facts, Field, GUTTER, inputClass, Notice, PageHeader, Panel, RoleNote, Segmented, SegmentMeter, Table, Td, useAdminData, useCan } from "../ui"

// From the owner's burn guide: a wallet kept only for burns signs them here, the creator wallet is only ever read.
// Hermes builds and simulates each burn, the burn wallet signs it in the browser, nothing else holds a key.

interface TokenAccount {
  address: string
  mint: string
  program: "token" | "token-2022"
  decimals: number
  amountRaw: string
  amountUi: string
  rentSol: number
}

interface BurnStatus {
  burnWallet: string | null
  burnMint: string | null
  creatorWallet: string | null
  historyRpc: boolean
  burnWalletSol: number | null
  dustSol: number
  accounts: TokenAccount[] | null
}

interface BurnRecord {
  signature: string
  at: string | null
  mint: string
  amountUi: string
  amountRaw: string
  closed: boolean
}

interface FeeLog {
  wallet: string | null
  dustSol: number
  balance: number | null
  records: { signature: string; at: string | null; sol: number }[] | null
}

const GAS_SOL = 0.01

// The app compiles for older browsers, so no bigint literals or ** on bigints
const ZERO = BigInt(0)
const HUNDRED = BigInt(100)
const tenTo = (decimals: number) => BigInt("1" + "0".repeat(decimals))

// A decimal amount typed by hand, in the token's smallest unit, without floating point
function toRaw(text: string, decimals: number): bigint | null {
  const clean = text.trim()
  if (!/^\d*\.?\d*$/.test(clean) || clean === "" || clean === ".") return null
  const [whole, fraction = ""] = clean.split(".")
  if (fraction.length > decimals) return null
  return BigInt(whole || "0") * tenTo(decimals) + BigInt((fraction + "0".repeat(decimals)).slice(0, decimals) || "0")
}

function fromRaw(raw: bigint, decimals: number): string {
  const base = tenTo(decimals)
  const whole = raw / base
  const fraction = (raw % base).toString().padStart(decimals, "0").replace(/0+$/, "")
  return `${whole.toLocaleString("en-US")}${fraction ? `.${fraction}` : ""}`
}

export function BurnPage() {
  const { publicKey } = useWallet()
  const connected = publicKey?.toBase58() ?? null
  const status = useAdminData<BurnStatus>(`/burn/status${connected ? `?wallet=${connected}` : ""}`)
  const history = useAdminData<{ wallet: string | null; records: BurnRecord[] | null }>("/burn/history")
  const fees = useAdminData<FeeLog>("/burn/creator-fees")

  const refresh = () => {
    void status.reload()
    void history.reload()
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Burns" note="Token burns from the burn wallet, and creator fee claims" />
      <ErrorNote error={status.error} />
      {status.data && (
        <div className={`grid grid-cols-[minmax(0,1fr)] ${GUTTER} xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]`}>
          <Checklist status={status.data} burns={history.data?.records ?? null} />
          <Controller status={status.data} connected={connected} onBurned={refresh} />
        </div>
      )}
      <div className={`grid grid-cols-[minmax(0,1fr)] ${GUTTER} xl:grid-cols-2`}>
        <BurnHistory data={history.data} error={history.error} reload={() => adminFetch("/burn/history?fresh=1").then(() => history.reload())} />
        <CreatorFees data={fees.data} error={fees.error} reload={() => adminFetch("/burn/creator-fees?fresh=1").then(() => fees.reload())} />
      </div>
    </div>
  )
}

function Checklist({ status, burns }: { status: BurnStatus; burns: BurnRecord[] | null }) {
  const items = [
    { done: status.historyRpc, label: "A dedicated RPC for history", hint: "SOLANA_HISTORY_RPC_URL on the API, a Helius URL: the public RPC drops long history reads" },
    { done: !!status.creatorWallet, label: "The creator wallet's address", hint: "CREATOR_WALLET on the API. Only the address: it never connects here" },
    { done: !!status.burnWallet, label: "A wallet kept only for burns", hint: "BURN_WALLET on the API. Move the tokens to burn into it first" },
    { done: (status.burnWalletSol ?? 0) >= GAS_SOL, label: `About ${GAS_SOL} SOL in the burn wallet for fees`, hint: status.burnWalletSol != null ? `It holds ${num(status.burnWalletSol, 4)} SOL` : "Set BURN_WALLET first" },
    { done: !!burns && burns.length > 0, label: "A small test burn on mainnet first", hint: "Burn a little and check it on Solscan before a large one" },
  ]
  const done = items.filter((item) => item.done).length
  return (
    <Panel
      title="Before the first burn"
      note={status.burnMint ? `Only ${shortAddress(status.burnMint)} can be burned (BURN_MINT)` : "Set BURN_MINT on the API to allow one token only"}
      action={<span className="text-small font-medium tabular-nums">{done} of {items.length}</span>}
    >
      <SegmentMeter value={done} of={items.length} className="mb-5" />
      <ol className="flex flex-col gap-4">
        {items.map((item) => (
          <li key={item.label} className="flex items-start gap-3">
            {item.done ? <Check className="mt-0.5 size-4 shrink-0 text-success" aria-label="Done" /> : <Circle className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-label="Not yet" />}
            <div>
              <div className={cn("text-small font-medium", !item.done && "text-muted-foreground")}>{item.label}</div>
              <div className="text-small text-muted-foreground">{item.hint}</div>
            </div>
          </li>
        ))}
      </ol>
      <p className="mt-5 border-t border-row-line pt-4 text-small text-muted-foreground">
        Hermes never asks for a private key. Never export the creator wallet's key to do a burn: send the tokens to the burn wallet instead
      </p>
    </Panel>
  )
}

function Controller({ status, connected, onBurned }: { status: BurnStatus; connected: string | null; onBurned: () => void }) {
  const { connection } = useConnection()
  const { publicKey, sendTransaction, disconnect, wallet } = useWallet()
  const [picking, setPicking] = useState(false)
  const owner = useCan("owner")
  const [accountAddress, setAccountAddress] = useState<string | null>(null)
  const [preset, setPreset] = useState<"25" | "50" | "100" | "custom">("100")
  const [custom, setCustom] = useState("")
  const [close, setClose] = useState(true)
  const [state, setState] = useState<{ kind: "idle" | "building" | "signing" | "confirming" | "done" | "error"; text?: string; signature?: string }>({ kind: "idle" })

  const isBurnWallet = !!connected && connected === status.burnWallet
  const isCreator = !!connected && connected === status.creatorWallet
  const accounts = useMemo(() => (status.accounts ?? []).filter((a) => BigInt(a.amountRaw) > ZERO), [status.accounts])
  const account = accounts.find((a) => a.address === accountAddress) ?? accounts[0] ?? null
  useEffect(() => setState({ kind: "idle" }), [accountAddress, preset, custom, connected])

  const balance = account ? BigInt(account.amountRaw) : ZERO
  const amount: bigint | null = !account ? null : preset === "custom" ? toRaw(custom, account.decimals) : preset === "100" ? balance : (balance * BigInt(preset)) / HUNDRED
  const all = amount !== null && amount === balance
  const valid = amount !== null && amount > ZERO && amount <= balance
  const busy = state.kind === "building" || state.kind === "signing" || state.kind === "confirming"

  async function burn() {
    if (!account || !amount || !publicKey) return
    setState({ kind: "building" })
    try {
      const built = await adminFetch<{ transaction: string; lastValidBlockHeight: number; mint: string; amountRaw: string; close: boolean; rentBackSol: number }>("/burn/build", {
        method: "POST",
        body: { wallet: publicKey.toBase58(), account: account.address, amountRaw: amount.toString(), close: all && close },
      })
      setState({ kind: "signing" })
      const bytes = Uint8Array.from(atob(built.transaction), (c) => c.charCodeAt(0))
      const outcome = await sendAndWatch({
        connection,
        sendTransaction,
        transaction: VersionedTransaction.deserialize(bytes),
        user: publicKey,
        lastValidBlockHeight: built.lastValidBlockHeight,
        onSigned: (signature) => setState({ kind: "confirming", signature }),
      })
      if (outcome.kind === "declined") return setState({ kind: "error", text: "You declined in your wallet. Nothing was burned." })
      if (outcome.kind === "expired")
        return setState({ kind: "error", text: outcome.reason ? `The wallet couldn't send it: ${outcome.reason}. Nothing was burned.` : "The wallet didn't answer and nothing landed. Check the burn wallet on Solscan before trying again." })
      if (outcome.kind !== "landed") return
      await adminFetch("/burn/sent", { method: "POST", body: { signature: outcome.signature, mint: built.mint, amountRaw: built.amountRaw, failed: outcome.failed } }).catch(() => undefined)
      if (outcome.failed) return setState({ kind: "error", text: "The burn failed on chain. Nothing was burned.", signature: outcome.signature })
      setState({ kind: "done", signature: outcome.signature, text: `Burned ${fromRaw(BigInt(built.amountRaw), account.decimals)}${built.close ? `, account closed, ${num(built.rentBackSol, 5)} SOL rent back` : ""}.` })
      onBurned()
    } catch (err) {
      setState({ kind: "error", text: isDeclined(err) ? "You declined in your wallet. Nothing was burned." : err instanceof Error ? err.message : String(err) })
    }
  }

  return (
    <Panel title="Burn" note={status.burnWallet ? `Burn wallet ${shortAddress(status.burnWallet)}` : "Set BURN_WALLET on the API first"}>
      {isCreator ? (
        <Notice tone="critical">
          This is the creator wallet. It never signs here. Disconnect it and connect the burn wallet.{" "}
          <button type="button" onClick={() => disconnect()} className="font-semibold text-teal underline underline-offset-2">
            Disconnect
          </button>
        </Notice>
      ) : connected && !isBurnWallet ? (
        <Notice tone="warning">
          Connected: {shortAddress(connected)} ({wallet?.adapter.name}). Switch to the burn wallet{status.burnWallet ? ` ${shortAddress(status.burnWallet)}` : ""} in your wallet app, or{" "}
          <button type="button" onClick={() => disconnect()} className="font-semibold text-teal underline underline-offset-2">
            disconnect
          </button>
          . Your admin session stays signed in.
        </Notice>
      ) : accounts.length === 0 ? (
        <EmptyNote>The burn wallet holds no token{status.burnMint ? " of BURN_MINT" : ""} to burn.</EmptyNote>
      ) : (
        <div className="flex flex-col gap-5">
          {!connected && (
        <div className="flex flex-col gap-2">
          <button type="button" onClick={() => setPicking(true)} className="btn-frame self-start text-body">
            <span>Connect the burn wallet</span>
          </button>
          <p className="m-0 text-small text-muted-foreground">
            Phantom, Solflare, Backpack, Jupiter or any wallet installed in this browser. On a phone, open this page in the
            wallet app's own browser, or pick Wallet on this phone.
          </p>
          <ConnectWalletDialog open={picking} onOpenChange={setPicking} />
        </div>
          )}
          <Field label="Token account" hint="Found in the burn wallet: the mint, its decimals and the balance">
            <select className={inputClass} value={account?.address ?? ""} onChange={(e) => setAccountAddress(e.target.value)}>
              {accounts.map((a) => (
                <option key={a.address} value={a.address}>
                  {shortAddress(a.mint)} · {a.amountUi} · {a.decimals} decimals{a.program === "token-2022" ? " · Token-2022" : ""}
                </option>
              ))}
            </select>
          </Field>
          {account && (
            <Facts
              className="md:grid-cols-4"
              items={[
                {
                  label: "Mint",
                  value: (
                    <a href={solscanAccount(account.mint)} target="_blank" rel="noopener noreferrer" className="text-teal underline-offset-2 hover:underline">
                      {shortAddress(account.mint)}
                    </a>
                  ),
                },
                { label: "Balance", value: fromRaw(balance, account.decimals) },
                { label: "Decimals", value: account.decimals },
                { label: "Rent if closed", value: `${num(account.rentSol, 5)} SOL` },
              ]}
            />
          )}
          <div className="flex flex-wrap items-end gap-4">
            <div>
              <div className="label-caps mb-1.5">Amount</div>
              <Segmented
                label="Amount"
                value={preset}
                onChange={setPreset}
                options={[
                  { value: "25", label: "25%" },
                  { value: "50", label: "50%" },
                  { value: "100", label: "100%" },
                  { value: "custom", label: "Amount" },
                ]}
              />
            </div>
            {preset === "custom" && (
              <Field label="Tokens to burn" className="w-56">
                <input className={inputClass} inputMode="decimal" value={custom} onChange={(e) => setCustom(e.target.value.replace(/[^\d.]/g, ""))} placeholder="0" />
              </Field>
            )}
          </div>
          {account && amount !== null && (
            <div className="text-body">
              Burns <span className="font-semibold">{fromRaw(amount, account.decimals)}</span> of {fromRaw(balance, account.decimals)}
              {all && <span className="text-muted-foreground"> (the exact balance, to the last unit)</span>}
            </div>
          )}
          {all && (
            <label className="flex items-center gap-2.5 text-body">
              <input type="checkbox" checked={close} onChange={(e) => setClose(e.target.checked)} className="size-4 accent-[var(--teal)]" />
              Close the empty account and get {account ? num(account.rentSol, 5) : ""} SOL rent back
            </label>
          )}
          <div className="flex flex-wrap items-center gap-3">
            {isBurnWallet && <button type="button" disabled={!owner || !valid || busy} onClick={() => void burn()} className="btn-primary text-body">
              {state.kind === "building" ? "Building and simulating" : state.kind === "signing" ? "Approve in your wallet" : state.kind === "confirming" ? "Confirming" : "Burn"}
            </button>}
            <WalletAppBurn disabled={!owner || !valid || busy || !account} request={account && amount ? { account: account.address, amountRaw: amount.toString(), close: all && close } : null} primary={!isBurnWallet} onDone={onBurned} />
            <span className="text-small text-muted-foreground">Simulated before you sign: exactly this amount leaves, nothing else</span>
          </div>
          {state.kind === "done" && (
            <Notice tone="good">
              {state.text}{" "}
              {state.signature && (
                <a href={solscanTx(state.signature)} target="_blank" rel="noopener noreferrer" className="font-semibold text-teal underline underline-offset-2">
                  View on Solscan
                </a>
              )}
            </Notice>
          )}
          {state.kind === "error" && <Notice tone="critical">{state.text}</Notice>}
        </div>
      )}
      <RoleNote min="owner" />
    </Panel>
  )
}

function BurnHistory({ data, error, reload }: { data: { wallet: string | null; records: BurnRecord[] | null } | null; error: unknown; reload: () => Promise<unknown> }) {
  return (
    <Panel
      title="Burn log"
      note="Read from the chain: the burn wallet's last 100 transactions"
      action={
        <button type="button" onClick={() => void reload()} className="btn-frame pill-32 text-small">
          Refresh
        </button>
      }
    >
      <ErrorNote error={error} />
      {!data?.wallet ? (
        <EmptyNote>Set BURN_WALLET on the API</EmptyNote>
      ) : data.records === null ? (
        <EmptyNote>The chain didn't answer. Try Refresh.</EmptyNote>
      ) : data.records.length === 0 ? (
        <EmptyNote>No burn yet</EmptyNote>
      ) : (
        <Table head={["When", "Mint", "Amount", "Closed", ""]}>
          {data.records.map((r) => (
            <tr key={`${r.signature}-${r.amountRaw}`}>
              <Td>{dateTime(r.at)}</Td>
              <Td>{shortAddress(r.mint)}</Td>
              <Td className="font-semibold tabular-nums">{r.amountUi}</Td>
              <Td>{r.closed ? "Yes" : "No"}</Td>
              <Td>
                <a href={solscanTx(r.signature)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-teal underline-offset-2 hover:underline">
                  Solscan <ExternalLink className="size-3" aria-hidden="true" />
                </a>
              </Td>
            </tr>
          ))}
        </Table>
      )}
    </Panel>
  )
}

function CreatorFees({ data, error, reload }: { data: FeeLog | null; error: unknown; reload: () => Promise<unknown> }) {
  const total = (data?.records ?? []).reduce((s, r) => s + r.sol, 0)
  return (
    <Panel
      title="Creator fee claims"
      note={data ? `SOL received above ${data.dustSol} SOL, in the creator wallet's last 100 transactions` : undefined}
      action={
        <button type="button" onClick={() => void reload()} className="btn-frame pill-32 text-small">
          Refresh
        </button>
      }
    >
      <ErrorNote error={error} />
      {!data?.wallet ? (
        <EmptyNote>Set CREATOR_WALLET on the API: its public address only</EmptyNote>
      ) : (
        <>
          <Facts
            className="mb-4"
            items={[
              {
                label: "Creator wallet",
                value: (
                  <a href={solscanAccount(data.wallet)} target="_blank" rel="noopener noreferrer" className="text-teal underline-offset-2 hover:underline">
                    {shortAddress(data.wallet)}
                  </a>
                ),
                sub: data.balance != null ? `${num(data.balance, 4)} SOL now` : undefined,
              },
              { label: "Received", value: `${num(total, 4)} SOL`, sub: `${data.records?.length ?? 0} transfers in` },
            ]}
          />
          {data.records === null ? (
            <EmptyNote>The chain didn't answer. Try Refresh.</EmptyNote>
          ) : data.records.length === 0 ? (
            <EmptyNote>Nothing above the dust line yet</EmptyNote>
          ) : (
            <Table head={["When", "SOL in", ""]}>
              {data.records.map((r) => (
                <tr key={r.signature}>
                  <Td>{dateTime(r.at)}</Td>
                  <Td className="font-semibold tabular-nums">+{num(r.sol, 4)}</Td>
                  <Td>
                    <a href={solscanTx(r.signature)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-teal underline-offset-2 hover:underline">
                      Solscan <ExternalLink className="size-3" aria-hidden="true" />
                    </a>
                  </Td>
                </tr>
              ))}
            </Table>
          )}
          <p className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-small text-muted-foreground">
            <Badge tone="info">Read only</Badge> Every SOL increase counts, claims and plain transfers alike. Hermes only reads this address
          </p>
        </>
      )}
    </Panel>
  )
}


// Sign in the burn wallet's own app by Solana Pay: a one-time link and its QR code. The admin stays signed in here,
// the wallet app asks the API for the burn (checked and simulated for BURN_WALLET only), signs and sends it.
function WalletAppBurn({ request, disabled, primary, onDone }: { request: { account: string; amountRaw: string; close: boolean } | null; disabled: boolean; primary: boolean; onDone: () => void }) {
  const [link, setLink] = useState<{ id: string; url: string; qr: string | null; built?: boolean } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [making, setMaking] = useState(false)
  const key = request ? `${request.account}:${request.amountRaw}:${request.close}` : ""
  useEffect(() => setLink(null), [key])
  useEffect(() => {
    if (!link || link.built) return
    const timer = setInterval(async () => {
      const state = await adminFetch<{ open: boolean; built: boolean }>(`/burn/request/${link.id}`).catch(() => null)
      if (state?.built) {
        setLink((l) => (l ? { ...l, built: true } : l))
        onDone()
        return
      }
      if (state && !state.open) setLink(null)
    }, 5000)
    return () => clearInterval(timer)
  }, [link, onDone])

  async function make() {
    if (!request) return
    setMaking(true)
    setError(null)
    try {
      const made = await adminFetch<{ id: string; url: string }>("/burn/request", { method: "POST", body: request })
      const QR = await import("qrcode")
      const qr = await QR.toString(made.url, { type: "svg", margin: 1, errorCorrectionLevel: "M" }).catch(() => null)
      setLink({ ...made, qr })
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setMaking(false)
    }
  }

  return (
    <div className="flex w-full flex-col gap-3">
      {!link ? (
        <button type="button" disabled={disabled || making} onClick={() => void make()} className={primary ? "btn-primary self-start text-body" : "btn-frame self-start text-body"}>
          <span>{making ? "Making the link" : "Sign in your wallet app"}</span>
        </button>
      ) : (
        <div className="flex flex-col gap-3 rounded-field bg-background p-4 sm:flex-row sm:items-center sm:gap-5">
          {link.qr && <span className="block size-44 shrink-0 rounded-tile bg-white p-2 [&>svg]:size-full" dangerouslySetInnerHTML={{ __html: link.qr }} />}
          <div className="flex flex-col gap-2 text-body">
            <span>On this phone, tap the button to open your wallet app. On a computer, scan the code with the burn wallet's app.</span>
            <a href={link.url} className="btn-primary self-start text-body">
              <span>Open in wallet app</span>
            </a>
            {link.built && <span className="text-small font-semibold">Your wallet took the burn. It shows in the burn log once it lands.</span>}
            <span className="text-small text-muted-foreground">Works for 10 minutes, once. Only the burn wallet can sign it. The burn log updates when it lands.</span>
          </div>
        </div>
      )}
      {error && <Notice tone="critical">{error}</Notice>}
    </div>
  )
}
