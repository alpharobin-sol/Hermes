import { readAsset } from "@/lib/asset-file"
import { loadWeeks, TOP_WEEK } from "@/lib/reports"

// A weekly post's cover: that week's rates as a row of columns, drawn in digits. One column per route, as tall as its
// average APY and written in that APY's own digits, the top rated ones in teal, on steps written in the week's date.
// An SVG with Onest's ten digits inside it, so it is the same picture on every device and sharp at every size.
// Decoration: the post says the numbers.
export const revalidate = 3600

export async function generateStaticParams() {
  return []
}

const COLS = 96
const ROWS = 27
const WIDTH = 1280
const HEIGHT = 720
const ROW = HEIGHT / ROWS
const MARGIN = 7
const TALLEST = 19
const STEPS = 2

// The grounds follow each other week by week, so neighbours in the grid differ
const GROUNDS = [
  { ground: "#331317", faint: 0.13, ink: "#F7F2E8", teal: "#5ED0D2" },
  { ground: "#15171B", faint: 0.14, ink: "#F7F5F0", teal: "#1AB5B7" },
  { ground: "#EFEBE2", faint: 0.16, ink: "#15171B", teal: "#0B7F81" },
]

type Ink = "faint" | "body" | "top" | "step"

const digits = (text: string) => text.replace(/\D/g, "")

export async function GET(_request: Request, { params }: { params: Promise<{ week: string }> }) {
  const { week: start } = await params
  const week = (await loadWeeks()).find((w) => w.start === start)
  if (!week) return new Response("Not found", { status: 404 })
  const font = await readAsset("assets/fonts/Onest-digits-600.woff2")

  const ground = GROUNDS[Math.round(Date.parse(`${start}T00:00:00Z`) / (7 * 24 * 60 * 60 * 1000)) % GROUNDS.length]
  const date = digits(week.start) + digits(week.end)
  const rows = [...week.rows].sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || b.apy - a.apy)
  const highest = Math.max(...rows.map((r) => r.apy), 0.0001)
  const pitch = Math.max(3, Math.floor((COLS - MARGIN * 2) / rows.length))
  const shaft = Math.max(2, Math.min(8, pitch - 3))
  const left = Math.floor((COLS - pitch * rows.length + (pitch - shaft)) / 2)
  const foot = ROWS - STEPS - 1

  const grid: { digit: string; ink: Ink }[][] = Array.from({ length: ROWS }, (_, r) =>
    Array.from({ length: COLS }, (_, c) => ({
      digit: date[(c + r * 5) % date.length],
      ink: r >= foot && r < ROWS - 1 && c >= MARGIN - 4 + (ROWS - 2 - r) && c < COLS - MARGIN + 4 - (ROWS - 2 - r) ? "step" : "faint",
    }))
  )
  rows.forEach((row, i) => {
    const own = digits((row.apy * 100).toFixed(2))
    const tall = Math.max(3, Math.round((row.apy / highest) * TALLEST))
    const x = left + i * pitch
    const ink: Ink = row.score !== null && row.score >= TOP_WEEK ? "top" : "body"
    for (let r = foot - tall; r < foot; r++) {
      // The capital and the base stand one digit wider than the shaft
      const wide = r === foot - tall || r === foot - 1 ? 1 : 0
      for (let c = x - wide; c < x + shaft + wide; c++) {
        if (c >= 0 && c < COLS) grid[r][c] = { digit: own[(c - x + wide + (r - foot + tall) * 2) % own.length], ink }
      }
    }
  })

  const lines = grid
    .map((cells, r) => {
      const runs: { ink: Ink; text: string }[] = []
      for (const cell of cells) {
        const last = runs[runs.length - 1]
        if (last?.ink === cell.ink) last.text += cell.digit
        else runs.push({ ink: cell.ink, text: cell.digit })
      }
      const spans = runs.map((run) => `<tspan class="${run.ink}">${run.text}</tspan>`).join("")
      return `<text x="0" y="${(r * ROW + ROW * 0.78).toFixed(1)}" textLength="${WIDTH}" lengthAdjust="spacing">${spans}</text>`
    })
    .join("")

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" width="${WIDTH}" height="${HEIGHT}"><style>@font-face{font-family:D;src:url(data:font/woff2;base64,${font.toString("base64")}) format("woff2")}text{font:600 21px D,sans-serif;font-variant-numeric:tabular-nums}.faint{fill:${ground.ink};fill-opacity:${ground.faint}}.step{fill:${ground.ink};fill-opacity:.55}.body{fill:${ground.ink};fill-opacity:.82}.top{fill:${ground.teal}}</style><rect width="${WIDTH}" height="${HEIGHT}" fill="${ground.ground}"/>${lines}</svg>`

  return new Response(svg, {
    headers: { "Content-Type": "image/svg+xml; charset=utf-8", "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400" },
  })
}
