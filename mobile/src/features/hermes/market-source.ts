// The market data source the API last named (its attribution's url): CoinGecko's when the API runs on a CoinGecko
// key, else the free sources. The credit reads it where a screen has no attribution of its own (the price check).
let lastSourceUrl: string | undefined

export function noteMarketSource(url: string | undefined): void {
  if (url) lastSourceUrl = url
}

export const marketSourceUrl = (): string | undefined => lastSourceUrl
