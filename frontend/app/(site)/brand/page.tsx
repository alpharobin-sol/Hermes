import { statSync } from "node:fs"
import { join } from "node:path"
import { readAsset } from "@/lib/asset-file"
import type { Metadata } from "next"
import type { CSSProperties, ReactNode } from "react"
import Image from "next/image"
import Link from "next/link"
import { Download, FileText, X } from "lucide-react"

import kit from "@/lib/brand-kit.json"
import tokens from "@/public/brand/kit/hermes-tokens.json"
import { BrandColors, CopyLine, type Swatch } from "@/components/site/brand-copy"
import { PageField } from "@/components/site/page-field"
import { PageHead } from "@/components/site/page-head"
import { Mark } from "@/components/app/layout/mark"
import { Wordmark } from "@/components/app/layout/wordmark"

// The brand guide: the logo as it was resharpened in December 2026 (same wing, cleaner, the word now in Onest), its clear
// space, sizes and misuse, the colours with their contrast, the two typefaces, shape and motion, the hero art, Tala the
// mascot, the voice, every file and a zip of them all, and how the name and logo may be used. Every value is read from the design
// system's tokens (design-system/tokens.json, copied into public/brand/kit by `npm run tokens`), and every file from
// lib/brand-kit.json, the list scripts/brand-kit.mjs zips before each build.
export const dynamic = "force-static"

export const metadata: Metadata = {
  title: "Hermes Brand Guide: Logo, Colour, Type and Brand Kit",
  description:
    "The Hermes logo, colours, type, art, mascot and voice, with every file to download and a ready-made kit. How to write about Hermes and use its name and logo.",
  alternates: { canonical: "/brand" },
}

const SECTIONS = [
  { id: "logo", label: "Logo" },
  { id: "colour", label: "Colour" },
  { id: "type", label: "Type" },
  { id: "shape", label: "Shape and motion" },
  { id: "imagery", label: "Imagery" },
  { id: "mascot", label: "Mascot" },
  { id: "voice", label: "Voice" },
  { id: "downloads", label: "Downloads" },
  { id: "use", label: "Use" },
]

// Tala's colours are the same in both themes (design-system/assets/Mascot)
const TALA_COLOURS = [
  { name: "terracotta", label: "Terracotta", hex: "#d2693f", role: "The body" },
  { name: "terracotta-shade", label: "Terracotta shade", hex: "#b9552f", role: "The body away from the light" },
  { name: "band", label: "Band", hex: "#c0532c", role: "The hat band" },
  { name: "cream", label: "Cream", hex: "#f5e6c6", role: "The hat" },
  { name: "cream-shade", label: "Cream shade", hex: "#e2c99f", role: "Under the brim" },
  { name: "tala-gilt", label: "Gilt", hex: "#f0b84f", role: "The hat's wings" },
  { name: "vellum", label: "Vellum", hex: "#fbf2de", role: "The letter" },
  { name: "wax", label: "Wax", hex: "#e3a23b", role: "The seal" },
  { name: "wax-press", label: "Wax press", hex: "#b97a22", role: "The wing pressed into the seal" },
  { name: "night", label: "Night", hex: "#2b140e", role: "Every line and the eyes" },
]

// Each state has one place in Hermes, and waits until that place is built
const TALA_STATES = [
  { file: "tala-master.svg", label: "Stand", place: "The master: wherever Tala simply appears" },
  { file: "tala-wave.svg", label: "Wave", place: "The welcome card on a first visit" },
  { file: "tala-think.svg", label: "Think", place: "Match and Find your route while they rank" },
  { file: "tala-walk-a.svg", label: "Walk", place: "Loading, in two frames of 250ms" },
  { file: "tala-cheer.svg", label: "Cheer", place: "Getting started, once all four steps are done" },
  { file: "tala-worry.svg", label: "Worry", place: "Hermes running with gaps" },
  { file: "tala-empty.svg", label: "Empty", place: "An empty Portfolio, or deposits paused" },
  { file: "tala-sleep.svg", label: "Sleep", place: "Maintenance, or the API not answering" },
]

const TALA_RENDERS: ViewArt[] = [
  { name: "tala-render-master", width: 1344, height: 756, caption: "Tala. Launch posts and X.", alt: "Tala, a terracotta felt egg in a cream winged hat, holding a letter sealed with the Hermes wing" },
  { name: "tala-render-think", width: 1344, height: 756, caption: "Thinking. Explainers, Docs and threads that walk through the data.", alt: "Tala thinking, a hand to its chin, the sealed letter held close" },
  { name: "tala-render-delivering", width: 1344, height: 756, caption: "Delivering. Announcements and alerts.", alt: "Tala holding out the sealed letter" },
]

const INK = "#23110B"
const PARCHMENT = "#F7E6C4"
const WHITE = "#FFFFFF"
const FIELD = "#160b08"

// The wing at the sizes it's drawn for: the small cut up to 24px, the master above
const LADDER = [
  { px: 16, className: "h-4" },
  { px: 20, className: "h-5" },
  { px: 24, className: "h-6" },
  { px: 32, className: "h-8" },
  { px: 48, className: "h-12" },
]

// The colours that carry the brand, in the order they're used most
const CORE = [
  { label: "Umber", hex: "#160B08", role: "The dark theme and the footer: the shadows in Guido Reni's Aurora.", on: PARCHMENT },
  { label: "Parchment", hex: "#F7E6C4", role: "Words on umber.", on: INK },
  { label: "Gold", hex: "#F3C57A", role: "The painting's sky. The light on umber: panel edges, the art, small labels. Never a button or a number.", on: INK },
  { label: "Teal", hex: "#1AB5B7", role: "The wing, the main button, selection and live dots. Never text.", on: INK },
  { label: "White", hex: "#FFFFFF", role: "The light theme's ground. Its words are a deep umber, #23110B.", on: INK },
  { label: "Teal text", hex: "#086264", role: "Links, live figures and the best number in a list. On umber it is #4FD6D7.", on: WHITE },
]

// The full set, light and dark, from the tokens
const SWATCHES: { name: string; label: string }[] = [
  { name: "background", label: "Ground" },
  { name: "foreground", label: "Text" },
  { name: "card", label: "Card" },
  { name: "primary", label: "Main button" },
  { name: "secondary", label: "Fill" },
  { name: "muted-foreground", label: "Second text" },
  { name: "hairline", label: "Hairline" },
  { name: "teal", label: "Teal text" },
  { name: "teal-fill", label: "Teal" },
  { name: "ornament", label: "Editorial label" },
  { name: "success", label: "Good" },
  { name: "warning", label: "Careful" },
  { name: "destructive", label: "Wrong" },
  { name: "accent", label: "Selected row" },
  { name: "plate", label: "Inset" },
  { name: "border", label: "Border" },
]

const SCALE_CLASS: Record<string, string> = {
  micro: "text-micro",
  small: "text-small",
  body: "text-body",
  lead: "text-lead",
  title: "text-title",
  heading: "text-heading",
  "display-sm": "text-display-sm",
  display: "text-display",
  "display-lg": "text-display-lg",
  hero: "text-hero",
}

// A short specimen per step, so the large ones fit on a line. Words only: no rate is made up here.
const SAMPLE: Record<string, string> = {
  hero: "Solana yield",
  "display-lg": "Every route",
  display: "Teal wing, ink word",
  "display-sm": "Before you deposit",
  heading: "Review deposit",
  title: "Compare without a wallet",
  lead: "What each route leaves after costs",
  body: "Withdrawals may wait while the reserve is borrowed.",
  small: "Source: the reserve's own account, read live",
  micro: "Data age and labels",
}
const SERIF_STEPS = ["hero", "display-lg", "display"]

const CORNER_CLASS: Record<string, string> = {
  "radius-tile": "rounded-tile",
  "radius-row": "rounded-row",
  "radius-field": "rounded-field",
  "radius-card": "rounded-card",
  "radius-panel": "rounded-panel",
}

const VOICE = [
  { write: "Compare today's rates side by side", not: "Earn insane yields" },
  { write: "What you could earn after costs", not: "Maximise your returns" },
  { write: "Hermes routes to Jito", not: "Hermes partnered with Jito" },
  { write: "Top rated: Safety Score 80 or more", not: "The safest route" },
  { write: "Withdrawals may wait while the reserve is borrowed", not: "Withdraw any time, no risk" },
  { write: "No Hermes fee today", not: "Free forever" },
  { write: "Rates move. Nothing here is a promise", not: "Guaranteed returns" },
]

// What the December 2026 resharpen changed. The wing and the placement are the founder's; the word moves to Onest.
const RETOUCH = [
  "The wing is one feather drawn once and placed three times, as the original was built, so the three ends match.",
  "Corners are exact arcs that meet the straight edges without a kink, and each feather's corners scale with it.",
  "A small cut opens the gaps between the feathers so the wing stays three strokes at 16 to 24 pixels.",
  "The word is set in Onest Bold, the typeface the product uses, outlined from the font and tracked a touch tighter.",
  "Bold, because its strokes match the old word's weight against the wing: the lockup keeps its balance.",
  "The word is a soft ink or a soft white, never pure black or white, so it sits easily on either ground.",
]

type KitFile = { label: string; src: string; zip: string }
type KitItem = { label: string; note: string; files: KitFile[] }

// Filled from the build's list of sizes where the files can't be read from disk (on Cloudflare)
let builtSizes: Record<string, number> = {}

// Sizes are read when the page is built, from the files the kit zips (scripts/brand-kit.mjs runs first)
function size(src: string): string | null {
  try {
    let bytes: number
    try {
      bytes = statSync(join(process.cwd(), "public", src)).size
    } catch (error) {
      if (!(src in builtSizes)) throw error
      bytes = builtSizes[src]
    }
    return bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`
  } catch {
    return null
  }
}

function hex(name: string, theme: "light" | "dark"): string {
  const token = tokens.color.tokens.find((t) => t.name === name)
  const value = token?.value as string | { light: string; dark: string } | undefined
  return typeof value === "string" ? value : value?.[theme] ?? ""
}

// WCAG contrast between two hex colours, for the swatches' labels
function contrast(a: string, b: string): number {
  const lum = (h: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl
  }
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

// The views in the kit, as the site serves them (public/art/views, from design-system/assets/ascii/render-views.sh)
type ViewArt = { name: string; width: number; height: number; caption: string; alt: string }
const VIEWS_WIDE: ViewArt[] = [
  { name: "temple-night", width: 2400, height: 1000, caption: "The temple, night", alt: "A Greek temple front drawn in characters on night" },
  { name: "temple-gold", width: 2400, height: 1000, caption: "The temple, gold", alt: "A Greek temple front drawn in ink characters on gold" },
  { name: "temple-paper", width: 2400, height: 1000, caption: "The temple, paper", alt: "A Greek temple front drawn in ink characters on paper" },
]
const VIEWS_ROW: ViewArt[] = [
  { name: "sun-night", width: 2400, height: 1000, caption: "Sun over the hills", alt: "A sun going down behind layered hills, drawn in characters" },
  { name: "bust-gold", width: 1200, height: 1200, caption: "The bust", alt: "The head and shoulders of a marble Hermes, drawn in ink characters on gold" },
  { name: "column-paper", width: 800, height: 1600, caption: "The column", alt: "A single column drawn in ink characters on paper" },
]

// The catalogue of covers the blog wears (public/art/covers, from design-system/assets/ascii/render-covers.sh)
const COVERS: { name: string; caption: string; alt: string }[] = [
  { name: "ship-night", caption: "Ship: money on the move", alt: "A Greek ship under sail, drawn in characters on night" },
  { name: "sandal-gold", caption: "Winged sandal: speed", alt: "Hermes's feet in winged sandals, drawn in ink characters on gold" },
  { name: "scales-night", caption: "Scales: weighing two things", alt: "A balance scale, drawn in characters on night" },
  { name: "owl-gold", caption: "Owl: judgement", alt: "The owl of Athena, drawn in ink characters on gold" },
  { name: "olive-paper", caption: "Olive tree: slow growth", alt: "An old olive tree, drawn in ink characters on paper" },
  { name: "amphorae-night", caption: "Amphorae: what is stored", alt: "Three Greek jars, drawn in characters on night" },
  { name: "coins-gold", caption: "Drachmas: rates and returns", alt: "Stacks of Greek coins, drawn in ink characters on gold" },
  { name: "columns-paper", caption: "Broken columns: risk", alt: "A row of columns, some broken, drawn in ink characters on paper" },
]

function View({ name, width, height, caption, alt }: ViewArt) {
  return (
    <figure className="m-0 flex flex-col gap-2">
      <div className="overflow-hidden rounded-card border border-border">
        <Image src={`/art/views/${name}-${width}.webp`} alt={alt} width={width} height={height} sizes="(min-width: 768px) 33vw, 100vw" className="h-auto w-full" />
      </div>
      <figcaption className="text-small text-muted-foreground">{caption}</figcaption>
    </figure>
  )
}

const items = (kit.groups as { id: string; title: string; items: KitItem[] }[]).flatMap((group) => group.items)
// The guidelines PDF, printed from design-system/guide/guide.html
const GUIDE = items.find((item) => item.label === "Brand guidelines")?.files[0]?.src ?? "/brand/kit/guide/hermes-brand-guidelines.pdf"
const filesOf = (label: string) => items.find((item) => item.label === label)?.files ?? []

export default async function BrandPage() {
  try {
    builtSizes = JSON.parse((await readAsset("public/brand/kit/sizes.json")).toString("utf8"))
  } catch {}
  const zipHref = `/brand/kit/${kit.name}`
  const zipSize = size(zipHref)
  const guideSize = size(GUIDE)
  const swatches: Swatch[] = SWATCHES.map((swatch) => ({
    ...swatch,
    role: tokens.color.tokens.find((t) => t.name === swatch.name)?.usage ?? "",
    light: hex(swatch.name, "light"),
    dark: hex(swatch.name, "dark"),
  }))
  const talaColours: Swatch[] = TALA_COLOURS.map(({ hex, ...colour }) => ({ ...colour, light: hex, dark: hex }))

  return (
    <div className="pb-24 md:pb-32">
      <PageField art="apollo" labelledBy="brand-title">
        <PageHead
          id="brand-title"
          eyebrow="Brand guide"
          title="The wing, the word and the light they came from."
          intro="The logo, the colours, the type and the art, with every file to download. The colours are Guido Reni's Aurora."
        >
          <div className="flex flex-wrap gap-3">
            <a href={zipHref} download className="btn-primary pill pill-40 gap-2 whitespace-nowrap text-body">
              <Download className="size-4" aria-hidden="true" />
              Brand kit
              {/* the size, where there is room; Downloads lists every file's */}
              {zipSize && <span className="hidden sm:inline">· {zipSize}</span>}
            </a>
            <a href={GUIDE} download className="btn-frame pill pill-40 gap-2 whitespace-nowrap text-body">
              <FileText className="size-4" aria-hidden="true" />
              Guidelines PDF
              {guideSize && <span className="hidden sm:inline">· {guideSize}</span>}
            </a>
          </div>
        </PageHead>
      </PageField>
      <div className="site-frame">
        <nav aria-label="On this page" className="mt-5">
          <ul className="m-0 flex list-none flex-wrap gap-x-6 gap-y-2 p-0">
            {SECTIONS.map((section) => (
              <li key={section.id}>
                <a href={`#${section.id}`} className="text-body font-medium text-muted-foreground transition-colors hover:text-foreground">
                  {section.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </div>

      <Section id="logo" eyebrow="Logo" title="Teal wing, ink word.">
        <p className="max-w-[640px] text-body text-muted-foreground md:text-lead">
          A wing in three feathers beside the word Hermes. Light grounds take the ink word, dark grounds and the hero field
          the pale word. The wing stays teal on all three.
        </p>
        <div className="mt-8 grid grid-cols-1 gap-4 lg:grid-cols-2">
          <LogoTile label="Lockup on light grounds" note="White and other light grounds" ground={WHITE} files={filesOf("Lockup on light grounds")}>
            <Wordmark className="h-10" tone="light" />
          </LogoTile>
          <LogoTile label="Lockup on dark grounds" note="Umber and other dark grounds" ground={INK} files={filesOf("Lockup on dark grounds")}>
            <Wordmark className="h-10" tone="dark" />
          </LogoTile>
          <LogoTile label="On the hero field" note="And the dark theme. The same dark lockup" ground={FIELD} files={filesOf("Lockup on dark grounds")}>
            <Wordmark className="h-10" tone="dark" />
          </LogoTile>
          <LogoTile label="Android app icon" note="Hermes for Android and the dApp Store" ground={WHITE} files={filesOf("Android app icon")}>
            <Image src="/brand/hermes-app-icon.svg" alt="The Hermes app icon: the teal wing on a dark square" width={1024} height={1024} unoptimized className="size-24 rounded-card" />
          </LogoTile>
        </div>

        <div className="mt-16 grid grid-cols-1 gap-10 lg:grid-cols-2 lg:gap-16">
          <div>
            <h3 className="text-title font-semibold">Clear space and size</h3>
            <p className="mt-2 text-body text-muted-foreground">
              Keep clear space on every side equal to the height of the word&apos;s capital H. Nothing else, type, edges or
              other marks, goes inside it.
            </p>
            <figure className="m-0 mt-5">
              <ClearSpace />
              <figcaption className="mt-3 text-small text-muted-foreground">
                The dashed box is the clear space. H is the capital&apos;s height, about 85% of the lockup&apos;s.
              </figcaption>
            </figure>
            <dl className="m-0 mt-6 grid border-y border-hairline sm:grid-cols-3">
              {[
                ["Lockup", "96px wide or more", "20mm in print"],
                ["Wing alone", "24px and up", "When the lockup won't fit"],
                ["Small cut", "16 to 24px", "Favicons and tabs"],
              ].map(([term, value, note], index) => (
                <div key={term} className={`flex flex-col gap-1 py-4 ${index > 0 ? "border-hairline max-sm:border-t sm:border-l sm:pl-4" : "sm:pr-4"}`}>
                  <dt className="label-caps">{term}</dt>
                  <dd className="m-0 text-body font-semibold">{value}</dd>
                  <dd className="m-0 text-small text-muted-foreground">{note}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-6 flex flex-wrap items-end gap-6 rounded-card border border-border bg-card p-5">
              {LADDER.map((step) => (
                <span key={step.px} className="flex flex-col items-center gap-2">
                  <Mark className={step.className} cut={step.px <= 24 ? "small" : undefined} />
                  <span className="text-micro text-muted-foreground">
                    {step.px}px{step.px <= 24 ? ", small cut" : ""}
                  </span>
                </span>
              ))}
            </div>
          </div>
          <div>
            <h3 className="text-title font-semibold">What the resharpen changed</h3>
            <p className="mt-2 text-body text-muted-foreground">
              The founder&apos;s wing and placement stay. The wing is drawn cleaner and the word moves to Onest.
            </p>
            <ol className="m-0 mt-5 flex list-none flex-col border-b border-hairline p-0">
              {RETOUCH.map((line, index) => (
                <li key={line} className="grid grid-cols-[28px_minmax(0,1fr)] gap-3 border-t border-hairline py-3.5 text-body">
                  <span className="figure text-small font-semibold text-muted-foreground">{String(index + 1).padStart(2, "0")}</span>
                  {line}
                </li>
              ))}
            </ol>
          </div>
        </div>

        <h3 className="mt-16 text-title font-semibold">Don&apos;t</h3>
        <ul className="m-0 mt-5 grid list-none grid-cols-2 gap-3 p-0 md:grid-cols-3 lg:grid-cols-6">
          <Misuse label="Recolour the wing">
            <span className="flex" style={{ filter: "hue-rotate(150deg) saturate(1.6)" }}>
              <Wordmark className="h-6" />
            </span>
          </Misuse>
          <Misuse label="Stretch or squash">
            <span className="flex" style={{ transform: "scaleX(1.35)" }}>
              <Wordmark className="h-6" />
            </span>
          </Misuse>
          <Misuse label="Rotate">
            <span className="flex" style={{ transform: "rotate(-10deg)" }}>
              <Wordmark className="h-6" />
            </span>
          </Misuse>
          <Misuse label="Add glow, gold or shadow">
            <span className="flex" style={{ filter: "drop-shadow(0 0 5px #D4A017) drop-shadow(0 2px 2px rgb(0 0 0 / 0.4))" }}>
              <Wordmark className="h-6" />
            </span>
          </Misuse>
          <Misuse label="Set it over the figure" ground="url(/art/hermes-figure-portrait-600.webp) 50% 30% / 220% no-repeat">
            <Wordmark className="h-6" tone="light" />
          </Misuse>
          <Misuse label="Type the word">
            <span className="flex items-center gap-1.5">
              <Mark className="h-6" />
              <span className="font-display text-title font-medium">Hermes</span>
            </span>
          </Misuse>
        </ul>
      </Section>

      <Section id="colour" eyebrow="Colour" title="Umber, gold and white.">
        <p className="max-w-[640px] text-body text-muted-foreground md:text-lead">
          The palette is Guido Reni&apos;s Aurora (1614), the fresco Hermes began with. Dark, the default, is its umber,
          lit with the gold of its sky. Light is white. Teal is the wing, the main button and whatever is live. Green,
          amber and red always come with words.
        </p>
        <ul className="m-0 mt-8 grid list-none gap-3 p-0 sm:grid-cols-2 lg:grid-cols-3">
          {CORE.map((colour) => (
            <li key={colour.hex} className="overflow-hidden rounded-card border border-border bg-card">
              <div className="flex h-32 items-end justify-between p-4" style={{ background: colour.hex, color: colour.on }}>
                <span className="text-title font-semibold">{colour.label}</span>
                <span className="text-small font-medium">{colour.hex}</span>
              </div>
              <div className="flex flex-col gap-1 p-4">
                <span className="text-small text-foreground">{colour.role}</span>
                <span className="text-micro text-muted-foreground">
                  {contrast(colour.hex, "#FFFFFF").toFixed(1)}:1 on white · {contrast(colour.hex, FIELD).toFixed(1)}:1 on umber
                </span>
              </div>
            </li>
          ))}
        </ul>
        <h3 className="mt-14 text-title font-semibold">Every colour, both themes</h3>
        <p className="mt-2 max-w-[640px] text-body text-muted-foreground">
          Dark comes first. Click a colour to copy it.
        </p>
        <div className="mt-6">
          <BrandColors swatches={swatches} />
        </div>
      </Section>

      <Section id="type" eyebrow="Type" title="Onest for the work, Source Serif for the voice.">
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 break-words lg:grid-cols-2">
          <div className="rounded-card border border-border bg-card p-6 md:p-8">
            <span className="label-caps">Onest · interface, numbers, body</span>
            <p className="mt-6 text-display-sm font-semibold">Compare routes</p>
            <p className="figure mt-2 whitespace-normal text-lead text-muted-foreground">0123456789 % · Aa Bb Gg Rr</p>
            <p className="mt-4 text-body text-muted-foreground">
              Everything you read and press in the app. Figures are tabular, so live rates hold their width as they change.
              Weights 400 to 700.
            </p>
          </div>
          <div className="rounded-card border border-border bg-card p-6 md:p-8">
            <span className="label-caps">Source Serif 4 Display · editorial heads</span>
            <p className="mt-6 font-display text-display font-medium leading-tight">Your guide to Solana yield.</p>
            <p className="mt-4 text-body text-muted-foreground">
              Headlines, set at weight 500. Never for numbers, buttons or anything in a money flow. Both typefaces are free
              under the SIL Open Font License, and their files are in Downloads.
            </p>
          </div>
        </div>
        <h3 className="mt-14 text-title font-semibold">The scale</h3>
        <ul className="m-0 mt-5 flex list-none flex-col border-b border-hairline p-0">
          {[...tokens.type.scale].reverse().map((step) => (
            <li key={step.name} className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 gap-y-1 border-t border-hairline py-4 sm:grid-cols-[120px_minmax(0,1fr)_auto]">
              <span className="label-caps max-sm:hidden">{step.name}</span>
              <span className="flex min-w-0 flex-col gap-1">
                <span className={`${SCALE_CLASS[step.name] ?? "text-body"} truncate ${SERIF_STEPS.includes(step.name) ? "font-display font-medium" : "font-semibold"}`}>
                  {SAMPLE[step.name] ?? step.name}
                </span>
                <span className="text-small text-muted-foreground">{step.usage}</span>
              </span>
              <span className="text-small tabular-nums text-muted-foreground">
                {step.fontSize} / {step.lineHeight}
              </span>
            </li>
          ))}
        </ul>
      </Section>

      <Section id="shape" eyebrow="Shape and motion" title="Thin rules, quiet corners, motion with a reason.">
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-2 lg:gap-16">
          <div>
            <h3 className="text-title font-semibold">Corners</h3>
            <ul className="m-0 mt-5 grid list-none grid-cols-3 gap-3 p-0 sm:grid-cols-5">
              {tokens.radius.tokens
                .filter((token) => CORNER_CLASS[token.name])
                .map((token) => (
                  <li key={token.name} className="flex flex-col gap-2">
                    <span className={`block aspect-square border border-gilt bg-card ${CORNER_CLASS[token.name]}`} />
                    <span className="text-small font-semibold">{token.value}</span>
                    <span className="text-micro text-muted-foreground">{token.usage}</span>
                  </li>
                ))}
            </ul>
          </div>
          <div>
            <h3 className="text-title font-semibold">Rules</h3>
            <ul className="m-0 mt-5 flex list-none flex-col border-b border-hairline p-0">
              {[
                "One main button per view. Everything else is a frame, a fill or a link.",
                "Controls have soft corners, 8px at most. No oversized pills.",
                "Surfaces are flat: one fill and a hairline. Glass only on the site's header bar. No gold chrome.",
                "Motion is a colour or a slide under 200ms. Nothing moves in a money flow unless it shows progress.",
                "A live figure that's stale, failed or missing says so in words. It never shows as zero.",
              ].map((line) => (
                <li key={line} className="border-t border-hairline py-3.5 text-body">
                  {line}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </Section>

      <Section id="imagery" eyebrow="Imagery" title="Everything drawn in characters.">
        <figure className="m-0 mb-10 overflow-hidden rounded-card border border-border">
          <Image src="/brand/kit/art/hermes-aurora.jpg" alt="Guido Reni's Aurora in coloured characters: the Hours dancing around Apollo, the Hermes disc where his head was" width={2880} height={960} sizes="(min-width: 1440px) 1376px, 100vw" className="h-auto w-full" />
          <figcaption className="border-t border-border bg-card px-4 py-3.5 text-small text-muted-foreground md:px-6">
            Guido Reni&apos;s Aurora, 1614, public domain. Every Hermes colour comes from it. In characters it closes the site
            and opens its inner pages, and the disc stays sharp.
          </figcaption>
        </figure>
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)] lg:gap-16">
          <figure className="m-0 self-start overflow-hidden rounded-card border border-border">
            <Image src="/brand/kit/art/hermes-figure.jpg" alt="A marble Hermes in a winged cap, drawn in coloured characters on night" width={2048} height={1152} sizes="(min-width: 1024px) 720px, 100vw" className="h-auto w-full" />
          </figure>
          <div className="flex flex-col gap-4">
            <p className="text-body text-muted-foreground md:text-lead">
              Every picture is ASCII: the Aurora, or a source made for Hermes, redrawn as coloured Onest characters over a darker
              copy of itself. From a distance it reads as the picture; up close it is type. The hills and this seated
              Hermes carry the homepage; the views below carry Docs, the app, the whitepaper and posts, in three
              palettes: night for dark grounds, gold for the morning sky, paper for light grounds.
            </p>
            <ul className="m-0 flex list-none flex-col border-b border-hairline p-0">
              {[
                "Characters, never a photograph: a new picture goes through the same renderer. Tala, below, is the one exception.",
                "The figure or the land carries the characters; the sky stays quiet.",
                "The figure sits right, the words sit left on the flat field. Crop it, never recolour it.",
                "Never behind numbers, and never in a dialog where someone connects a wallet or signs.",
              ].map((line) => (
                <li key={line} className="border-t border-hairline py-3 text-body">
                  {line}
                </li>
              ))}
            </ul>
            <p className="text-small text-muted-foreground">
              The hills and the seated Hermes were made with Z-Image-Turbo (Apache-2.0) from a text prompt alone, no
              reference image, on 7 December 2026, and the catalogue&apos;s eight the same way on 1 January 2027; the bust is
              cut from the seated Hermes. The temple, the sun and the
              column are drawn in code. Prompts, seeds and the renderers are in design-system/assets/ascii.
            </p>
          </div>
        </div>
        <div className="mt-12 flex flex-col gap-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {VIEWS_WIDE.map((view) => (
              <View key={view.name} {...view} />
            ))}
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-[2.4fr_1fr_0.5fr]">
            {VIEWS_ROW.map((view) => (
              <View key={view.name} {...view} />
            ))}
          </div>
          <div className="mt-8">
            <h3 className="text-title font-semibold">The catalogue</h3>
            <p className="mt-2 max-w-[68ch] text-body text-muted-foreground">
              Eight subjects from the same world, each with one meaning. A post takes the one that says what it is about.
            </p>
            <ul className="m-0 mt-6 grid list-none grid-cols-2 gap-x-4 gap-y-6 p-0 lg:grid-cols-4">
              {COVERS.map((cover) => (
                <li key={cover.name}>
                  <div className="overflow-hidden rounded-card border border-border">
                    <Image src={`/art/covers/${cover.name}.webp`} alt={cover.alt} width={1920} height={1080} sizes="(min-width: 1024px) 25vw, 50vw" className="h-auto w-full" />
                  </div>
                  <p className="mt-2 text-small text-muted-foreground">{cover.caption}</p>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </Section>

      <Section id="mascot" eyebrow="Mascot" title="Tala carries the news.">
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)] lg:gap-16">
          <TalaRender {...TALA_RENDERS[0]} sizes="(min-width: 1024px) 720px, 100vw" />
          <div className="flex flex-col gap-5">
            <p className="text-body text-muted-foreground md:text-lead">
              A terracotta felt egg in Hermes&apos;s winged hat, holding one letter sealed with the wing. Hermes was the
              messenger first, so its mascot is one too. Tala also runs the Telegram group.
            </p>
            <Rules
              title="Why a messenger"
              lines={[
                "The hat is Hermes's own winged petasos, so the myth reads at a glance.",
                "The letter is the job. Hermes reads live rates, scores and risks, and every alert is a letter Tala carries.",
                "The seal is the logo wing. Hermes builds a deposit and hands it over sealed: only your wallet opens it.",
                "News, never money. Routed deposits never touch Hermes, so Tala never holds money either.",
              ]}
            />
          </div>
        </div>
        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
          {TALA_RENDERS.slice(1).map((render) => (
            <TalaRender key={render.name} {...render} />
          ))}
        </div>

        <div className="mt-12 grid grid-cols-1 gap-4 md:grid-cols-3">
          <LogoTile label="Flat master" note="Apps and emails, 48px and up" ground={WHITE} files={filesOf("Flat master")}>
            <TalaImage file="tala-master.svg" alt="Tala, flat" className="h-28" />
          </LogoTile>
          <LogoTile label="Avatar" note="Round slots and profile pictures" ground={WHITE} files={filesOf("Avatar")}>
            <TalaImage file="tala-avatar.svg" alt="Tala's avatar: the hat and face in a gilt ring" className="h-28" />
          </LogoTile>
          <LogoTile label="Small master" note="Under 48px: thicker lines, no shading" ground={WHITE} files={filesOf("Small master")}>
            <span className="flex items-end gap-4">
              <TalaImage file="tala-small.svg" alt="Tala, small, at 40px" className="h-10" />
              <TalaImage file="tala-small.svg" alt="Tala, small, at 24px" className="h-6" />
            </span>
          </LogoTile>
        </div>

        <h3 className="mt-14 text-title font-semibold">One place for each state</h3>
        <p className="mt-2 max-w-[640px] text-body text-muted-foreground">
          Every state shares one frame, so a swap never jumps. A state goes into Hermes once its place is built.
        </p>
        <ul className="m-0 mt-6 grid list-none grid-cols-2 gap-x-3 gap-y-6 p-0 sm:grid-cols-4">
          {TALA_STATES.map((state) => (
            <li key={state.file} className="flex flex-col gap-3">
              <span className="grid h-36 place-items-center rounded-card border border-border bg-card">
                <TalaImage file={state.file} alt="" className="h-24" />
              </span>
              <span>
                <span className="block text-body font-semibold">{state.label}</span>
                <span className="block text-small text-muted-foreground">{state.place}</span>
              </span>
            </li>
          ))}
        </ul>

        <h3 className="mt-14 text-title font-semibold">Tala&apos;s colours</h3>
        <p className="mt-2 max-w-[640px] text-body text-muted-foreground">
          The same in both themes, and never teal: teal is the signal. Click a colour to copy it.
        </p>
        <div className="mt-6">
          <BrandColors swatches={talaColours} themed={false} />
        </div>

        <div className="mt-14 grid grid-cols-1 gap-10 lg:grid-cols-2 lg:gap-16">
          <Rules
            title="Do"
            lines={[
              "Use the files as they are. Scale them, never redraw them.",
              "One Tala per screen, facing what it points to: a route, a number, an alert.",
              "Keep motion in the app under 300ms, and only while something is live.",
            ]}
          />
          <Rules
            title="Never"
            lines={[
              "Where a wallet signs, such as the deposit dialog.",
              "Beside coins, charts or money. Tala carries news.",
              "Saying anything about returns. Tala never promises a yield.",
            ]}
          />
        </div>
        <ul className="m-0 mt-8 grid list-none grid-cols-1 gap-3 p-0 min-[400px]:grid-cols-3">
          <TalaMisuse label="Recolour" style={{ filter: "hue-rotate(150deg) saturate(1.4)" }} />
          <TalaMisuse label="Stretch or squash" style={{ transform: "scaleX(1.5)" }} />
          <TalaMisuse label="Add effects" style={{ filter: "drop-shadow(0 0 6px #1ab5b7) drop-shadow(0 0 2px #1ab5b7)" }} />
        </ul>
        <p className="mt-6 max-w-[760px] text-small text-muted-foreground">
          The felt renders were made with an image model on 9 Dec 2026 from one master, and the flat files are drawn in SVG
          to match them. Tala is Hermes&apos;s own.
        </p>
      </Section>

      <Section id="voice" eyebrow="Voice" title="Plain, exact, never a promise.">
        <p className="max-w-[640px] text-body text-muted-foreground md:text-lead">
          Say what a route pays, what it would leave after costs and what it takes to get out. Name the source. Leave out the
          hype.
        </p>
        <div className="mt-8 overflow-hidden rounded-card border border-border bg-card">
          <div className="grid grid-cols-2 border-b border-hairline bg-plate">
            <span className="label-caps px-4 py-3 md:px-6">Write</span>
            <span className="label-caps border-l border-hairline px-4 py-3 md:px-6">Not</span>
          </div>
          {VOICE.map((line) => (
            <div key={line.write} className="grid grid-cols-2 border-b border-row-line last:border-b-0">
              <span className="px-4 py-3.5 text-body md:px-6">{line.write}</span>
              <span className="border-l border-hairline px-4 py-3.5 text-body text-muted-foreground line-through decoration-destructive/60 md:px-6">
                {line.not}
              </span>
            </div>
          ))}
        </div>
      </Section>

      <Section id="downloads" eyebrow="Downloads" title="Every file, or all of them at once.">
        <div className="flex flex-col gap-10">
          {(kit.groups as { id: string; title: string; items: KitItem[] }[]).map((group) => (
            <div key={group.id}>
              <h3 className="text-title font-semibold">{group.title}</h3>
              <ul className="m-0 mt-4 flex list-none flex-col overflow-hidden rounded-card border border-border bg-card p-0">
                {group.items.map((item) => (
                  <li key={item.label} className="flex flex-wrap items-center justify-between gap-3 border-b border-row-line px-4 py-3.5 last:border-b-0 md:px-6">
                    <span className="flex min-w-0 flex-col">
                      <span className="text-body font-semibold">{item.label}</span>
                      <span className="text-small text-muted-foreground">{item.note}</span>
                    </span>
                    <span className="flex flex-wrap gap-2">
                      {item.files.map((file) => (
                        <FileLink key={file.src} file={file} />
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <a href={zipHref} download className="btn-frame pill pill-40 gap-2 self-start text-body">
            <Download className="size-4" aria-hidden="true" />
            Everything as one zip{zipSize ? ` · ${zipSize}` : ""}
          </a>
        </div>
      </Section>

      <Section id="use" eyebrow="Use" title="Using the name and logo.">
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-2 lg:gap-16">
          <Rules
            title="You can"
            lines={[
              "Use the name and logo to write about Hermes, review it or link to it.",
              "Show Hermes's screens as they are, with the date you took them.",
              "Use the X header and the profile photo when you post about Hermes.",
              "Post Tala as it is, from the files here, when you write about Hermes.",
            ]}
          />
          <Rules
            title="Please don't"
            lines={[
              "Suggest that Hermes runs, endorses or partners with your product.",
              "Use the name or the wing in your own product's name or logo.",
              "Change the logo, or set it larger than your own mark on your pages.",
              "Redraw Tala, give it new poses or make it say anything about returns.",
            ]}
          />
        </div>
        <div className="mt-10 grid grid-cols-1 gap-6 lg:grid-cols-2 lg:gap-16">
          <div>
            <h3 className="text-title font-semibold">A line to credit Hermes</h3>
            <div className="mt-4">
              <CopyLine text="Rates from Hermes, hermesagg.xyz" />
            </div>
          </div>
          <div>
            <h3 className="text-title font-semibold">Questions</h3>
            <p className="mt-2 text-body text-muted-foreground">
              Ask on X or in the Telegram group, both linked in the footer. No one from Hermes will ever ask for your seed
              phrase or private key. See also{" "}
              <Link href="/docs/terms" className="font-medium text-teal underline underline-offset-2">
                the terms
              </Link>
              .
            </p>
          </div>
        </div>
      </Section>
    </div>
  )
}

function Section({ id, eyebrow, title, children }: { id: string; eyebrow: string; title: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="site-frame scroll-mt-24 pt-20 md:pt-28">
      <span className="eyebrow">{eyebrow}</span>
      <h2 id={`${id}-title`} className="mt-4 max-w-[760px] text-balance font-display text-display-sm font-medium md:text-display">
        {title}
      </h2>
      <div className="mt-5">{children}</div>
    </section>
  )
}

function Rules({ title, lines }: { title: string; lines: string[] }) {
  return (
    <div>
      <h3 className="text-title font-semibold">{title}</h3>
      <ul className="m-0 mt-4 flex list-none flex-col border-b border-hairline p-0">
        {lines.map((line) => (
          <li key={line} className="border-t border-hairline py-3.5 text-body">
            {line}
          </li>
        ))}
      </ul>
    </div>
  )
}

function FileLink({ file }: { file: KitFile }) {
  const bytes = size(file.src)
  const name = file.zip.split("/").pop()
  return (
    <a
      href={file.src}
      download={name}
      className="pill pill-32 gap-1.5 border border-border text-small font-semibold transition-colors duration-150 hover:bg-secondary"
      aria-label={`Download ${name}${bytes ? `, ${bytes}` : ""}`}
    >
      <Download className="size-3.5" aria-hidden="true" />
      <span>
        {file.label}
        {bytes && <span className="font-normal text-muted-foreground"> · {bytes}</span>}
      </span>
    </a>
  )
}

function LogoTile({ label, note, ground, files, children }: { label: string; note: string; ground: string; files: KitFile[]; children: ReactNode }) {
  return (
    <div className="flex flex-col overflow-hidden rounded-card border border-border bg-card">
      <div className="grid h-48 place-items-center border-b border-border" style={{ background: ground }}>
        {children}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 p-4">
        <span>
          <span className="block text-body font-semibold">{label}</span>
          <span className="block text-small text-muted-foreground">{note}</span>
        </span>
        <span className="flex flex-wrap gap-2">
          {files.map((file) => (
            <FileLink key={file.src} file={file} />
          ))}
        </span>
      </div>
    </div>
  )
}

// The lockup inside its clear space: H is the capital's height in the word, 102.26 of the lockup's 120 units. The
// lockup scales with the screen so the figure fits a phone.
const CLEAR_H = "clamp(28px, 8vw, 56px)"
const CLEAR_PAD = `calc(${CLEAR_H} * 102.26 / 120)`

function ClearSpace() {
  return (
    <div className="grid place-items-center rounded-card border border-border bg-card px-4 py-8">
      <div className="relative border border-dashed border-teal" style={{ padding: CLEAR_PAD }}>
        <span aria-hidden="true" className="absolute left-0 top-0 grid place-items-center text-micro font-semibold text-teal" style={{ width: CLEAR_PAD, height: CLEAR_PAD }}>
          H
        </span>
        <span aria-hidden="true" className="absolute bottom-0 right-0 grid place-items-center text-micro font-semibold text-teal" style={{ width: CLEAR_PAD, height: CLEAR_PAD }}>
          H
        </span>
        <div className="outline outline-1 outline-hairline" style={{ height: CLEAR_H }}>
          <Wordmark className="h-full" />
        </div>
      </div>
    </div>
  )
}

function Misuse({ label, ground, children }: { label: string; ground?: string; children: ReactNode }) {
  const style: CSSProperties | undefined = ground ? { background: ground } : undefined
  return (
    <li className="flex flex-col gap-2">
      <div className="relative grid h-24 place-items-center overflow-hidden rounded-field border border-border bg-card" style={style}>
        {children}
        <span aria-hidden="true" className="absolute right-2 top-2 grid size-5 place-items-center rounded-full bg-destructive text-card">
          <X className="size-3" strokeWidth={3} />
        </span>
      </div>
      <span className="text-small text-muted-foreground">{label}</span>
    </li>
  )
}

// Tala's flat files are SVGs, drawn as they are
function TalaImage({ file, alt, className }: { file: string; alt: string; className: string }) {
  const square = file.startsWith("tala-avatar")
  return (
    <Image
      src={`/brand/mascot/${file}`}
      alt={alt}
      width={square ? 536 : 630}
      height={square ? 536 : 660}
      unoptimized
      className={`w-auto ${className}`}
    />
  )
}

function TalaRender({ name, width, height, caption, alt, sizes = "(min-width: 768px) 50vw, 100vw" }: ViewArt & { sizes?: string }) {
  return (
    <figure className="m-0 flex flex-col gap-2 self-start">
      <div className="overflow-hidden rounded-card border border-border">
        <Image src={`/brand/mascot/${name}.jpg`} alt={alt} width={width} height={height} sizes={sizes} className="h-auto w-full" />
      </div>
      <figcaption className="text-small text-muted-foreground">{caption}</figcaption>
    </figure>
  )
}

function TalaMisuse({ label, style }: { label: string; style: CSSProperties }) {
  return (
    <Misuse label={label}>
      <span className="flex" style={style}>
        <TalaImage file="tala-master.svg" alt="" className="h-16" />
      </span>
    </Misuse>
  )
}
