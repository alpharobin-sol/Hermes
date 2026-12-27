// Live routes from Hermes's public API. When it can't be reached, a dated snapshot, and the page says which one it shows.
import snapshot from './snapshot.json'
export async function loadRoutes() {
  try {
    const r = await fetch('https://api.hermesagg.xyz/v1/routes', { signal: AbortSignal.timeout(6000) })
    if (!r.ok) throw new Error(r.status)
    const j = await r.json()
    return { routes: j.data.filter(x => x.apy != null), asOf: j.meta.asOf, top: j.meta.topRatedMin, live: true }
  } catch { return { routes: snapshot.data, asOf: snapshot.asOf, top: snapshot.topRatedMin, live: false } }
}
const clock = d => new Date(d).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })
const day = d => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
export const readLine = d => d.live ? `Live from Hermes's API, read at ${clock(d.asOf)} UTC` : `The live rates didn't load. These are from ${day(d.asOf)}, ${clock(d.asOf)} UTC`
export const pct = n => (n * 100).toFixed(2) + '%'
export const KIND = { 'liquid-staking': 'Liquid staking', lending: 'Lending', 'lending-vault': 'Lending vault', vault: 'Lending vault', 'private-credit': 'Private credit' }
export const kind = r => KIND[r.type] || r.type.replace(/-/g, ' ').replace(/^./, c => c.toUpperCase())
