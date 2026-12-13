// Each protocol's own logo, by key (owner's call, 4 Dec 2026): its official mark on its brand colour, in a 256 square
// tile the app rounds to a circle. The files are in public/protocols, with each one's source in the README there. A
// route whose protocol has no file here shows its two letters in a medallion instead.
const LOGOS: Record<string, string> = {
  jito: "/protocols/jito.svg",
  marinade: "/protocols/marinade.svg",
  jpool: "/protocols/jpool.svg",
  sanctum: "/protocols/sanctum.svg",
  blazestake: "/protocols/blazestake.png",
  binance: "/protocols/binance.svg",
  jupiter: "/protocols/jupiter.svg",
  drift: "/protocols/drift.svg",
  helius: "/protocols/helius.svg",
  bybit: "/protocols/bybit.svg",
  kamino: "/protocols/kamino.svg",
  project0: "/protocols/project0.svg",
  steakhouse: "/protocols/steakhouse.svg",
}

// Longest keys first, so a longer key wins over one it starts with
const KEYS = Object.keys(LOGOS).sort((a, b) => b.length - a.length)

// The logo for a route id. A route's id is its protocol's key, or the key and more: "kamino-usdc", "jupiter-lend-sol"
// (Jupiter's logo), "sanctum-infinity", "steakhouse-usdc" (Steakhouse Financial curates that Kamino vault).
export function routeLogo(routeId: string): string | null {
  const key = KEYS.find((k) => routeId === k || routeId.startsWith(`${k}-`))
  return key ? LOGOS[key] : null
}

// Each protocol's name as it writes it, by the API's protocol key
export const PROTOCOL_LABEL: Record<string, string> = {
  blazestake: "BlazeStake",
  sanctum: "Sanctum",
  jito: "Jito",
  jupiter: "Jupiter",
  marinade: "Marinade",
  helius: "Helius",
  drift: "Drift",
  jpool: "JPool",
  bybit: "Bybit",
  binance: "Binance",
  project0: "Project 0",
  "jupiter-lend": "Jupiter Lend",
  kamino: "Kamino",
  steakhouse: "Steakhouse",
}

export const protocolLabel = (id: string) => PROTOCOL_LABEL[id] ?? id
// The same name, under the name the admin's Intelligence page and the mainnet page use
export const protocolName = protocolLabel
