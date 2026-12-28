// Where a swap's route came from, the way Titan names the venue that won: "Jupiter via Meteora", or "DFlow via
// Manifest" when Hermes's second router paid out more (the API puts "DFlow" first in its route labels)
export function routerLabel(labels: string[], sep = " → "): string {
  const router = labels[0] === "DFlow" ? "DFlow" : "Jupiter"
  const venues = router === "DFlow" ? labels.slice(1) : labels
  return `${router}${venues.length > 0 ? ` via ${venues.join(sep)}` : ""}`
}

// The next best route Hermes checked and how much less it pays ("DFlow, 0.02% less"), for the review. Hermes
// asks Jupiter and DFlow for every swap; nothing shows when the other paid as much.
export function edgeText(beat: { label: string; bps: number } | undefined): string | null {
  if (!beat || !(beat.bps > 0)) return null
  const pct = beat.bps / 100
  const text = pct >= 0.1 ? pct.toFixed(2) : pct >= 0.001 ? pct.toFixed(3) : "<0.001"
  return `${beat.label}, ${text}% less`
}
