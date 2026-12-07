import { getFullUrl } from "./yield-api"

// How a signed transaction went out: Jito alone, Jito then the RPC too after 20 seconds, the RPC, or the wallet's own
// send. Kept by signature for the report, so Hermes can measure how its swaps land (Engine IV).
export type SentVia = "jito" | "jito-rpc" | "rpc" | "wallet"
const sentVia = new Map<string, SentVia>()

export function noteSent(signature: string, via: SentVia): void {
  sentVia.set(signature, via)
  if (sentVia.size > 50) sentVia.delete(sentVia.keys().next().value as string)
}

function post(body: unknown): void {
  void fetch(getFullUrl("/api/usage/report"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    keepalive: true,
  }).catch(() => undefined)
}

// Tells Hermes that a transaction it built was signed: the build's id, the signature and how it was sent, nothing about
// the wallet. The API checks the chain and adds it to counts per day and route for the admin, and measures what its
// swap filled at. It never holds up or fails a send.
export function reportUsage(id: string | null | undefined, signature: string | null | undefined): void {
  if (!id || !signature) return
  post({ id, signature, ...(sentVia.has(signature) ? { via: sentVia.get(signature) } : {}) })
}

// The network's test run refused a build before it was sent: for slippage, Hermes counts it against the swap's pair
// and size, so it stops tightening slippage where swaps get refused (Engine IV)
export function reportRefusal(id: string | null | undefined, refused: "slippage" | "other"): void {
  if (!id) return
  post({ id, refused })
}
