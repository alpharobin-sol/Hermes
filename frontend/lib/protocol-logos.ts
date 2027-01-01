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
  nysa: "/protocols/nysa.png",
  hastra: "/protocols/hastra.svg",
  onre: "/protocols/onre.png",
  perena: "/protocols/perena.png",
}

const TOKEN_MARKS: Record<string, string> = {
  SOL: "/brand-logos/solanaTokenMark.svg",
  USDC: "/brand-logos/usdcLogoMark.svg",
  JupUSD: "/brand-logos/jupusdLogoMark.png",
}

// Longest keys first, so a longer key wins over one it starts with
const KEYS = Object.keys(LOGOS).sort((a, b) => b.length - a.length)

// The logo for a route id. A route's id is its protocol's key, or the key and more: "kamino-usdc", "jupiter-lend-sol"
// (Jupiter's logo), "sanctum-infinity", "steakhouse-usdc" (Steakhouse Financial curates that Kamino vault), "nysa-rwa-prime" (Nysa curates it).
export function routeLogo(routeId: string): string | null {
  // A claim link of the wallet's own token (token-SOL, token-USDC, token-JupUSD) shows that token's mark
  if (routeId.startsWith("token-")) return TOKEN_MARKS[routeId.slice(6)] ?? null
  const key = KEYS.find((k) => routeId === k || routeId.startsWith(`${k}-`))
  return key ? LOGOS[key] : null
}

// Each protocol's name as people write it, by the protocol key a route carries ("jupiter-lend" is Jupiter Lend)
const NAMES: Record<string, string> = {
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
  nysa: "Nysa",
  hastra: "Hastra",
  onre: "OnRe",
  perena: "Perena",
  lulo: "Lulo",
}

export const protocolName = (id: string) => NAMES[id] ?? id
