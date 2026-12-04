// Each protocol's own logo, by key. The files live in public/protocols. A route whose protocol has no file here shows
// its two letters in a medallion instead.
const LOGOS: Record<string, string> = {}

// Longest keys first, so "jupiter-lend" would win over "jupiter" if both were listed
const KEYS = Object.keys(LOGOS).sort((a, b) => b.length - a.length)

// The logo for a route id: a route's id is its protocol's key, or the key and a token ("kamino-usdc", "project0-usdt")
export function routeLogo(routeId: string): string | null {
  const key = KEYS.find((k) => routeId === k || routeId.startsWith(`${k}-`))
  return key ? LOGOS[key] : null
}
