// How a send ended and why (backend services/send-outcomes.ts), in words

export const RESULT_LABEL: Record<string, string> = {
  landed: "Landed",
  failed: "Failed on chain",
  declined: "Declined in the wallet",
  refused: "Test run refused it",
  "sign-failed": "Wallet couldn't sign",
  "wallet-failed": "Wallet's send failed",
  "send-failed": "Hermes's send failed",
  "not-landed": "Sent, never landed",
  "no-answer": "Wallet never answered",
}
export const CAUSE_LABEL: Record<string, string> = {
  slippage: "Price moved past slippage",
  blockhash: "Blockhash not found",
  balance: "Balance too low",
  compute: "Compute limit",
  size: "Too large",
  account: "Account",
  program: "Program error",
  "wallet-internal": "Wallet internal error",
  "wallet-connection": "Wallet connection",
  network: "Network",
  "not-landed": "Not landed",
  "no-answer": "No answer",
  other: "Other",
}
