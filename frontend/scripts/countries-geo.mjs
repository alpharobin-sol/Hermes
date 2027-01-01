// Builds the country shapes the Solana activity globe draws (public/geo/countries.json and the Android app's copy).
// Source: Natural Earth's admin 0 countries (public domain), 1:110m for every country, plus 1:50m for the small ones
// 1:110m leaves out (Singapore, Hong Kong, the Cayman Islands, Malta, Bahrain, Macao, Mauritius), which host
// validators. Coordinates rounded to 0.01 degrees, properties cut to the code, the name and a label point.
//
// node scripts/countries-geo.mjs <ne_110m_admin_0_countries.geojson> <ne_50m_admin_0_countries.geojson>
// The two files come from github.com/nvkelso/natural-earth-vector (geojson/).
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const [small, large] = process.argv.slice(2)
if (!small || !large) {
  console.error("usage: node scripts/countries-geo.mjs <ne_110m.geojson> <ne_50m.geojson>")
  process.exit(1)
}

const round = (value) => Math.round(value * 100) / 100
const roundRing = (ring) => {
  const out = []
  for (const [lng, lat] of ring) {
    const point = [round(lng), round(lat)]
    const last = out[out.length - 1]
    if (!last || last[0] !== point[0] || last[1] !== point[1]) out.push(point)
  }
  return out
}
const roundGeometry = (geometry) =>
  geometry.type === "Polygon"
    ? { type: "Polygon", coordinates: geometry.coordinates.map(roundRing).filter((ring) => ring.length >= 4) }
    : { type: "MultiPolygon", coordinates: geometry.coordinates.map((poly) => poly.map(roundRing).filter((ring) => ring.length >= 4)).filter((poly) => poly.length) }

// ISO_A2 is -99 for a few countries in Natural Earth (France, Norway); the _EH field fills them in
const code = (props) => {
  const value = props.ISO_A2_EH && props.ISO_A2_EH !== "-99" ? props.ISO_A2_EH : props.ISO_A2
  return value && value !== "-99" ? value : null
}

const feature = (f) => ({
  type: "Feature",
  id: code(f.properties),
  properties: { n: f.properties.NAME, c: [round(f.properties.LABEL_X), round(f.properties.LABEL_Y)] },
  geometry: roundGeometry(f.geometry),
})

const read = (file) => JSON.parse(fs.readFileSync(file, "utf8")).features.filter((f) => code(f.properties) && f.geometry)
const base = read(small)
const have = new Set(base.map((f) => code(f.properties)))
const extra = read(large).filter((f) => !have.has(code(f.properties)))
const features = [...base, ...extra].map(feature).filter((f) => f.geometry.coordinates.length)

const out = JSON.stringify({ type: "FeatureCollection", features })
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const targets = [path.join(root, "public/geo/countries.json"), path.join(root, "../mobile/src/features/hermes/countries.json")]
for (const target of targets) {
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(target, out)
}
console.log(`${features.length} countries (${extra.length} from 1:50m), ${(out.length / 1024).toFixed(0)} KB`)
