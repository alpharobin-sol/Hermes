// How browsers send, learned by Hermes from how sends went (Engine IV, 11 Dec 2026;
// backend/src/services/send-outcomes.ts). Served in GET /api/status, read by components/status-banner.tsx every
// minute and used by lib/send-transaction.ts. Kept apart from the send code, so the site's pages don't load web3.js.
//
// jito: "probe" while Jito keeps refusing or not answering for everyone: most swaps go through the RPC at once, and
// 1 in probeEvery still tries Jito, so Hermes sees when it works again.
// signOnly: wallet apps whose own send keeps failing on a kind of screen. They sign only there, and Hermes sends.
export interface SendPlan {
  jito: "on" | "probe"
  probeEvery: number
  signOnly: { wallet: string; device: string }[]
}

let plan: SendPlan = { jito: "on", probeEvery: 5, signOnly: [] }

export function applySendPlan(next: SendPlan | null | undefined): void {
  if (!next || (next.jito !== "on" && next.jito !== "probe") || !Array.isArray(next.signOnly)) return
  plan = {
    jito: next.jito,
    probeEvery: Math.max(1, Math.round(next.probeEvery) || 5),
    signOnly: next.signOnly.filter((entry) => typeof entry?.wallet === "string" && typeof entry?.device === "string"),
  }
}

export const sendPlan = (): SendPlan => plan
