import { getFullUrl } from "./yield-api"

// Tells Hermes that a transaction it built was signed: the build's id and the signature, nothing about the wallet.
// The API checks the chain and adds it to counts per day and route for the admin. It never holds up or fails a send.
export function reportUsage(id: string | null | undefined, signature: string | null | undefined): void {
  if (!id || !signature) return
  void fetch(getFullUrl("/api/usage/report"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id, signature }),
    keepalive: true,
  }).catch(() => undefined)
}
