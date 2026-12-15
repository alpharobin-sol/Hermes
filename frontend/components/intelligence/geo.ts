// Country shapes for the globe and the flat map: public/geo/countries.json, built by scripts/countries-geo.mjs from
// Natural Earth (public domain). Loaded once per visit, on the screens that draw it.

export interface CountryFeature {
  type: "Feature"
  id: string // ISO 3166-1 alpha-2
  properties: { n: string; c: [number, number] } // name, label point (lng, lat)
  geometry: { type: "Polygon" | "MultiPolygon"; coordinates: any }
}

let loading: Promise<CountryFeature[]> | null = null

export function loadCountries(): Promise<CountryFeature[]> {
  if (!loading) {
    loading = fetch("/geo/countries.json")
      .then((response) => {
        if (!response.ok) throw new Error(`countries ${response.status}`)
        return response.json()
      })
      .then((body: { features: CountryFeature[] }) => body.features)
      .catch((error) => {
        loading = null
        throw error
      })
  }
  return loading
}

/** WebGL2 or WebGL, and not a browser that asked to save data */
export function canDrawGlobe(): boolean {
  if (typeof window === "undefined") return false
  const connection = (navigator as any).connection
  if (connection?.saveData) return false
  try {
    const canvas = document.createElement("canvas")
    return Boolean(canvas.getContext("webgl2") || canvas.getContext("webgl"))
  } catch {
    return false
  }
}
