// Where a swap's route came from, the way Titan names the venue that won: "Jupiter via Meteora", or "DFlow via
// Manifest" when Hermes's second router paid out more (the API puts 'DFlow' first in its route labels)
export function routerLabel(labels: string[], sep = ' → '): string {
  const router = labels[0] === 'DFlow' ? 'DFlow' : 'Jupiter'
  const venues = router === 'DFlow' ? labels.slice(1) : labels
  return `${router}${venues.length > 0 ? ` via ${venues.join(sep)}` : ''}`
}
