import { statSync } from "node:fs"
import { join } from "node:path"
import { readAsset } from "@/lib/asset-file"
import type { Metadata } from "next"
import type { CSSProperties, ReactNode } from "react"
import Image from "next/image"
import Link from "next/link"
import { Download, X } from "lucide-react"

import kit from "@/lib/brand-kit.json"
import tokens from "@/public/brand/kit/hermes-tokens.json"
import { BrandColors, CopyLine } from "@/components/site/brand-copy"
import { SocialLinks } from "@/components/app/layout/social-links"
import { Mark } from "@/components/app/layout/mark"
import { Wordmark } from "@/components/app/layout/wordmark"
import aurora from "@/public/brand/aurora-banner.jpg"
import marble from "@/public/brand/email-hermes.jpg"
import caduceus from "@/assets/images/hermes-caduceus.jpg"
import talaRender from "@/public/brand/mascot/tala-render-master.jpg"
import talaThink from "@/public/brand/mascot/tala-render-think.jpg"
import talaDelivering from "@/public/brand/mascot/tala-render-delivering.jpg"

// The brand page, after Gloam's (gloam.trade/brand) and the brand pages of Aave, Linear, Vercel and Base: the name,
// the logo with its clear space and misuse, the colours (each copies its hex), the type, the shapes and motion, the
// art, Tala the mascot, the voice, every file and a zip of them all, and how the name and logo may be used. Every value is read from
// the design system's tokens (design-system/tokens.json, copied into public/brand/kit by `npm run tokens`), and
// every file from lib/brand-kit.json, the list scripts/brand-kit.mjs zips before each build.
export const dynamic = "force-static"

export const metadata: Metadata = {
  title: "Hermes Brand: Logo, Colours, Type and Brand Kit",
  description:
    "The Hermes logo, colours, type, art, mascot and voice, with every file to download and a ready-made kit. How to write about Hermes and use its name and logo.",
  alternates: { canonical: "/brand" },
}

const SECTIONS = [
  { id: "name", label: "Name" },
  { id: "logo", label: "Logo" },
  { id: "colour", label: "Colour" },
  { id: "type", label: "Type" },
  { id: "shape", label: "Shape" },
  { id: "imagery", label: "Imagery" },
  { id: "mascot", label: "Mascot" },
  { id: "voice", label: "Voice" },
  { id: "downloads", label: "Downloads" },
  { id: "use", label: "Use" },
]

const NIGHT = "#160b08"
const AURORA = "#f6ead0"

// The colours worth knowing, in the order a page uses them. The rest are in the tokens file.
const SWATCHES = [
  { name: "background", label: "Background", role: "The page" },
  { name: "card", label: "Card", role: "Plaques, panels, dialogs" },
  { name: "foreground", label: "Foreground", role: "Text and headlines" },
  { name: "muted-foreground", label: "Muted", role: "Labels, sources, units" },
  { name: "primary", label: "Teal", role: "The main button, the best rate, the selected route" },
  { name: "ink", label: "Ink", role: "Teal as text: the best APY, links" },
  { name: "ornament", label: "Ornament", role: "Section capitals, Roman numerals" },
  { name: "gilt", label: "Gilt", role: "Frames and rules, never text" },
  { name: "secondary", label: "Sky gold", role: "Active tabs, hovered rows" },
  { name: "success", label: "Olive", role: "Safety 80 and up" },
  { name: "warning", label: "Ochre", role: "Safety 60 to 79" },
  { name: "destructive", label: "Vermilion", role: "Under 60, errors" },
]

// Literal class names, so Tailwind sees each one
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

// Tala's colours stay the same on Night and Aurora (design-system/assets/Mascot)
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
  { name: "umber", label: "Umber", hex: "#2b140e", role: "Every line and the eyes" },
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

const CORNERS = [
  { name: "tile", px: 8, className: "rounded-tile", use: "Keys, tooltips" },
  { name: "row", px: 12, className: "rounded-row", use: "Rows, menu items, notices" },
  { name: "field", px: 16, className: "rounded-field", use: "Boxes inside a card" },
  { name: "inset", px: 20, className: "rounded-inset", use: "A card's inner frame" },
  { name: "card", px: 24, className: "rounded-card", use: "Cards, dialogs, plaques" },
  { name: "panel", px: 32, className: "rounded-panel", use: "Wide panels and plates" },
]

const VOICE = [
  { write: "Compare today's rates side by side", not: "Earn insane yields" },
  { write: "Hermes routes to Jito", not: "Hermes partnered with Jito" },
  { write: "Top rated: Safety 80 or more", not: "The safest route" },
  { write: "Withdrawals may wait while the reserve is borrowed", not: "Withdraw any time, no risk" },
  { write: "Rates move. Nothing here is a promise", not: "Guaranteed returns" },
]

type KitFile = { label: string; src: string; zip: string; from?: string }

// Sizes are read when the page is built, from the files the kit zips (scripts/brand-kit.mjs runs first)
// Filled from the build's list of sizes where the files can't be read from disk (on Cloudflare)
let builtSizes: Record<string, number> = {}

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

function hex(name: string, theme: "dark" | "light"): string {
  const token = tokens.color.tokens.find((t) => t.name === name)
  const value = token?.value
  return typeof value === "string" ? value : value?.[theme] ?? ""
}

export default async function BrandPage() {
  try {
    builtSizes = JSON.parse((await readAsset("public/brand/kit/sizes.json")).toString("utf8"))
  } catch {}
  const zipHref = `/brand/kit/${kit.name}`
  const zipSize = size(zipHref)
  const fileCount = kit.groups.reduce((sum, group) => sum + group.items.reduce((n, item) => n + item.files.length, 0), 0) + 1
  const swatches = SWATCHES.map((swatch) => ({ ...swatch, night: hex(swatch.name, "dark"), aurora: hex(swatch.name, "light") }))
  const logoFiles = kit.groups.find((group) => group.id === "logo")?.items ?? []
  const filesOf = (label: string) => (logoFiles.find((item) => item.label === label)?.files ?? []) as KitFile[]
  const mascotFiles = kit.groups.find((group) => group.id === "mascot")?.items ?? []
  const talaFiles = (label: string) => (mascotFiles.find((item) => item.label === label)?.files ?? []) as KitFile[]
  const talaColours = TALA_COLOURS.map(({ hex, ...colour }) => ({ ...colour, night: hex, aurora: hex }))

  return (
    <div className="site-frame pb-16 pt-6 md:pb-24 md:pt-10">
      <div className="plaque arch [--arch:44px] md:[--arch:80px]">
        <div className="plaque-inner px-5 pb-8 pt-10 text-center sm:px-8 md:px-12 md:pb-10 md:pt-14">
          <span className="eyebrow-pill">
            <span className="diamond" aria-hidden="true" />
            Brand
          </span>
          <h1 className="mt-4 font-display text-display font-semibold sm:text-display-lg lg:text-hero">The Hermes brand</h1>
          <p className="mx-auto mt-4 max-w-[560px] text-body text-muted-foreground md:text-lead">
            The logo, colours, type, art and words that make Hermes look like itself. Take what you need to write about Hermes
            or link to it.
          </p>
          <div className="mt-6 flex flex-col items-center gap-3">
            <a href={zipHref} download className="btn-frame pill-48 text-body">
              <Download className="size-4" aria-hidden="true" />
              <span>Download the kit</span>
            </a>
            <p className="m-0 text-small text-muted-foreground">
              {fileCount} files{zipSize ? `, ${zipSize}` : ""}: the logo and app icon, social images, Tala, art and design tokens
            </p>
          </div>
        </div>
      </div>

      <nav
        aria-label="On this page"
        className="sticky top-16 z-30 -mx-4 mt-8 border-b border-border bg-background/95 px-4 backdrop-blur supports-[backdrop-filter]:bg-background/85 md:top-[76px] md:-mx-8 md:px-8"
      >
        <ul className="m-0 flex list-none gap-1 overflow-x-auto p-0 py-3 [scrollbar-width:none]">
          {SECTIONS.map((section) => (
            <li key={section.id} className="shrink-0">
              <a
                href={`#${section.id}`}
                className="pill pill-32 text-small font-medium text-muted-foreground transition-colors duration-150 hover:bg-secondary hover:text-foreground"
              >
                {section.label}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <Section id="name" numeral="I" eyebrow="Name" title="One word, one capital">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Card>
            <p className="m-0 font-display text-display font-semibold">Hermes</p>
            <p className="m-0 mt-3 text-body text-muted-foreground">
              A guide to Solana yield. Hermes shows live rates side by side, rates every route with a Safety Score and builds the
              deposit for the route you pick. You sign it in your own wallet.
            </p>
          </Card>
          <Card>
            <ul className="m-0 flex list-none flex-col gap-3 p-0 text-body">
              <Rule>
                Write <b className="font-semibold">Hermes</b>: one word, a capital H. Hermes Agg and HermesAgg are for handles and
                search, where Hermes alone is taken.
              </Rule>
              <Rule>Hermes routes to a protocol or integrates with it. Never &ldquo;partnered with&rdquo; until a deal is signed.</Rule>
              <Rule>Best APY means the highest APY shown right now. Never promise a return.</Rule>
              <Rule>Never write audited, risk-free, guaranteed or safest.</Rule>
            </ul>
          </Card>
        </div>
      </Section>

      <Section id="logo" numeral="II" eyebrow="Logo" title="The wing and the word">
        <p className="m-0 max-w-[640px] text-body text-muted-foreground">
          A teal wing in three strokes, every end a curve, beside the word. Use the files as they are: the white word on Night
          and dark grounds, the black word on Aurora and light ones. Each comes as an SVG, sharp at any size, and a large PNG.
          The Android app&apos;s icon sets the wing on Night in a square.
        </p>
        <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2">
          <LogoCard label="Wordmark on Night" note="The default" ground={NIGHT} files={filesOf("Wordmark on Night")}>
            <Wordmark tone="night" className="h-9" />
          </LogoCard>
          <LogoCard label="Wordmark on Aurora" note="Light grounds" ground={AURORA} files={filesOf("Wordmark on Aurora")}>
            <Wordmark tone="aurora" className="h-9" />
          </LogoCard>
          <LogoCard label="The wing" note="Tight spaces, under 20px tall" files={filesOf("The wing")}>
            <Mark label="Hermes wing" className="h-16" />
          </LogoCard>
          <LogoCard label="Android app icon" note="Hermes for Android and the dApp Store" files={filesOf("Android app icon")}>
            <Image
              src="/brand/hermes-app-icon.svg"
              alt="The Hermes app icon: the teal wing on Night"
              width={1024}
              height={1024}
              unoptimized
              className="size-24 rounded-card shadow-card"
            />
          </LogoCard>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <Card>
            <h3 className="m-0 font-display text-title font-bold">Room and size</h3>
            <div className="mt-5 flex justify-center">
              <div className="relative rounded-field border border-dashed border-gilt p-6">
                <span className="absolute left-1/2 top-1 -translate-x-1/2 text-micro text-muted-foreground">½</span>
                <span className="absolute left-2 top-1/2 -translate-y-1/2 text-micro text-muted-foreground">½</span>
                <div className="outline-dashed outline-1 outline-gilt">
                  {/* 48px tall, or the box's width on a 320px phone */}
                  <Wordmark className="h-auto w-full max-w-[278px]" />
                </div>
              </div>
            </div>
            <ul className="m-0 mt-5 flex list-none flex-col gap-3 p-0 text-body">
              <Rule>Leave half the logo&apos;s height clear on every side.</Rule>
              <Rule>Set the wordmark 20px tall or more. Smaller, use the wing alone.</Rule>
              <Rule>One logo at a time: never the Night and Aurora files side by side.</Rule>
            </ul>
          </Card>
          <Card>
            <h3 className="m-0 font-display text-title font-bold">Never</h3>
            <ul className="m-0 mt-5 grid list-none grid-cols-2 gap-3 p-0 sm:grid-cols-3">
              <Misuse label="Don't stretch it" style={{ transform: "scaleX(1.4)" }} small />
              <Misuse label="Don't recolour it" style={{ filter: "hue-rotate(150deg) saturate(1.8)" }} />
              <Misuse label="Don't rotate it" style={{ transform: "rotate(-14deg)" }} />
              <Misuse label="Don't add effects" style={{ filter: "drop-shadow(0 0 6px #1ab5b7) drop-shadow(0 0 2px #1ab5b7)" }} />
              <li className="flex flex-col gap-2">
                <MisuseTile>
                  <span className="flex items-center gap-1.5">
                    <Mark className="h-6" />
                    <span className="font-display text-title font-bold">Hermes</span>
                  </span>
                </MisuseTile>
                <MisuseLabel>Don&apos;t retype the word</MisuseLabel>
              </li>
              <li className="flex flex-col gap-2">
                <MisuseTile>
                  <Image src={aurora} alt="" fill sizes="200px" className="object-cover" />
                  <Wordmark className="relative h-6" />
                </MisuseTile>
                <MisuseLabel>Don&apos;t set it on art</MisuseLabel>
              </li>
            </ul>
          </Card>
        </div>
      </Section>

      <Section id="colour" numeral="III" eyebrow="Colour" title="Umber night, parchment and a teal wing">
        <p className="m-0 max-w-[640px] text-body text-muted-foreground">
          From Guido Reni&apos;s Aurora fresco. Night is the default theme, Aurora the light one. Click a colour to copy it.
        </p>
        <div className="mt-6">
          <BrandColors swatches={swatches} />
        </div>
        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
          <Card>
            <h3 className="m-0 font-display text-title font-bold">Teal is a signal</h3>
            <p className="m-0 mt-2 text-body text-muted-foreground">
              It marks three things: the main button, the best rate and the selected route. One teal button per screen.
            </p>
          </Card>
          <Card>
            <h3 className="m-0 font-display text-title font-bold">Gilt is ornament</h3>
            <p className="m-0 mt-2 text-body text-muted-foreground">
              Frames, rules and the diamond. Never text: it reads at 2.6 to 1 on a card.
            </p>
          </Card>
          <Card>
            <h3 className="m-0 font-display text-title font-bold">Status has words</h3>
            <p className="m-0 mt-2 text-body text-muted-foreground">
              Olive, ochre and vermilion always sit beside a number or a word, never colour alone.
            </p>
          </Card>
        </div>
      </Section>

      <Section id="type" numeral="IV" eyebrow="Type" title="Two families">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Card>
            <p className="m-0 font-display text-hero font-semibold">Aa</p>
            <h3 className="m-0 mt-2 font-display text-title font-bold">Cormorant Garamond</h3>
            <p className="m-0 mt-2 text-body text-muted-foreground">
              Headlines from 20px up, Roman numerals and the capitals over a section. Weights 600 and 700, with lining figures.
            </p>
            <p className="m-0 mt-4 font-display text-heading font-semibold">Your guide to Solana yield</p>
          </Card>
          <Card>
            <p className="m-0 text-hero font-semibold">Aa</p>
            <h3 className="m-0 mt-2 font-display text-title font-bold">Inter</h3>
            <p className="m-0 mt-2 text-body text-muted-foreground">
              Labels, route names, sentences, buttons and every number, in tabular figures so rates hold their width. Weights 400
              to 600.
            </p>
            <p className="m-0 mt-4 flex flex-wrap items-baseline gap-x-3 text-lead font-semibold tabular-nums">
              <span>Kamino Lend</span>
              <span className="label-caps">Safety</span>
              <span>0123456789%</span>
            </p>
          </Card>
        </div>
        <div className="plaque mt-4">
          <div className="plaque-inner overflow-hidden">
            <table className="w-full border-collapse text-left">
              <caption className="sr-only">The type scale</caption>
              <thead>
                <tr className="border-b border-hairline">
                  <th scope="col" className="label-caps px-4 py-3 md:px-5">Step</th>
                  <th scope="col" className="label-caps hidden px-4 py-3 md:table-cell">Used for</th>
                  <th scope="col" className="label-caps px-4 py-3 md:px-5">Sample</th>
                </tr>
              </thead>
              <tbody>
                {tokens.type.scale.map((step) => {
                  const display = parseInt(step.fontSize) >= 20
                  return (
                    <tr key={step.name} className="border-b border-row-line last:border-0">
                      <th scope="row" className="whitespace-nowrap px-4 py-3 text-left md:px-5">
                        <span className="block text-small font-semibold">{step.name}</span>
                        <span className="block text-small font-normal tabular-nums text-muted-foreground">
                          {parseInt(step.fontSize)} / {parseInt(step.lineHeight)}
                        </span>
                      </th>
                      <td className="hidden px-4 py-3 text-small text-muted-foreground md:table-cell">{step.usage}</td>
                      <td className="px-4 py-3 md:px-5">
                        <span className={`${SCALE_CLASS[step.name]} block whitespace-nowrap ${display ? "font-display font-semibold" : ""}`}>
                          Hermes
                        </span>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
        <p className="m-0 mt-3 text-small text-muted-foreground">
          Both are free under the SIL Open Font License on Google Fonts. Sentence case everywhere, capitals only for labels and the
          Roman capitals, and no italic.
        </p>
      </Section>

      <Section id="shape" numeral="V" eyebrow="Shape and motion" title="Curves from the wing">
        <p className="m-0 max-w-[640px] text-body text-muted-foreground">
          Every end of the wing is a curve, so every corner is too. Six steps on 4px set them, and arches crown the cards, like
          the fresco&apos;s frame.
        </p>
        <ul className="m-0 mt-6 grid list-none grid-cols-2 gap-3 p-0 sm:grid-cols-3 lg:grid-cols-6">
          {CORNERS.map((corner) => (
            <li key={corner.name} className="flex flex-col gap-3 rounded-field border border-border bg-card p-4">
              <span className={`block size-20 border border-frame bg-secondary ${corner.className}`} aria-hidden="true" />
              <span>
                <span className="block text-small font-semibold">
                  {corner.name} · <span className="tabular-nums">{corner.px}px</span>
                </span>
                <span className="block text-micro text-muted-foreground">{corner.use}</span>
              </span>
            </li>
          ))}
        </ul>
        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
          <Card>
            <h3 className="m-0 font-display text-title font-bold">Every button is a pill</h3>
            <p className="m-0 mt-2 text-body text-muted-foreground">
              Its corner is half its height. An icon circle sits in the round end with the same gap on three sides, and the text
              side gets a little more room, since the curve eats the corners.
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-3" aria-hidden="true">
              <span className="btn-frame pill-44 text-body">
                <span className="pill-icon grid place-items-center bg-secondary">
                  <Mark className="h-5" />
                </span>
                <span>Hermes</span>
              </span>
              <span className="segmented pill-32">
                <span className="pill bg-secondary text-small font-semibold">SOL</span>
                <span className="pill text-small font-semibold text-muted-foreground">USDC</span>
              </span>
              <span className="pill pill-28 bg-ink-surface text-micro font-semibold text-ink">Best quote</span>
            </div>
          </Card>
          <Card>
            <h3 className="m-0 font-display text-title font-bold">Quick, then still</h3>
            <p className="m-0 mt-2 text-body text-muted-foreground">
              Every transition runs under 300ms and nothing bounces. A hover changes colour only, never size or weight.
            </p>
            <ul className="m-0 mt-4 flex list-none flex-col p-0">
              {tokens.motion.tokens.map((token) => (
                <li key={token.name} className="flex items-baseline justify-between gap-4 border-b border-row-line py-2 last:border-0">
                  <span className="text-small font-semibold tabular-nums">{token.value.endsWith("ms") ? token.value : "Ease out"}</span>
                  <span className="text-right text-small text-muted-foreground">
                    {token.value.endsWith("ms") ? token.usage.split(":")[0] : "Everything that enters or moves"}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </Section>

      <Section id="imagery" numeral="VI" eyebrow="Imagery" title="Classical art, in an arch">
        <p className="m-0 max-w-[640px] text-body text-muted-foreground">
          Public domain or open access, toned to the palette and set inside an arch or a plaque. No stock photos, and no
          character but Tala, below.
        </p>
        <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2">
          <Art
            className="md:col-span-2"
            image={aurora}
            alt="Guido Reni's Aurora fresco with the Hermes wing as Apollo"
            title="Aurora"
            credit="Guido Reni, 1614, public domain, with the wing as Apollo. The hero and the X header."
            fit="aspect-[3/1]"
            sizes="(min-width: 1200px) 1136px, 100vw"
          />
          <Art
            image={caduceus}
            alt="A fresco of Hermes in flight with his caduceus raised"
            title="Hermes in flight"
            credit="A fresco, public domain. Every share image."
            fit="aspect-square"
            top
            sizes="(min-width: 768px) 50vw, 100vw"
          />
          <Art
            image={marble}
            alt="A Roman marble head of Hermes"
            title="The marble"
            credit="Roman, 1st or 2nd century CE. The Metropolitan Museum of Art, open access, object 254925. Every email."
            fit="aspect-square"
            sizes="(min-width: 768px) 50vw, 100vw"
          />
        </div>
      </Section>

      <Section id="mascot" numeral="VII" eyebrow="Mascot" title="Tala carries the news">
        <p className="m-0 max-w-[640px] text-body text-muted-foreground">
          A terracotta felt egg in Hermes&apos;s winged hat, holding one letter sealed with the wing. Hermes was the messenger
          first, so its mascot is one too. Tala also runs the Telegram group.
        </p>
        <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
          <Art
            image={talaRender}
            alt="Tala, a terracotta felt egg in a cream winged hat, holding a letter sealed with the Hermes wing"
            title="Tala"
            credit="The felt master. Launch posts, X and the landing page."
            fit="aspect-video"
            sizes="(min-width: 1024px) 760px, 100vw"
          />
          <Card>
            <h3 className="m-0 font-display text-title font-bold">Why a messenger</h3>
            <ul className="m-0 mt-4 flex list-none flex-col gap-3 p-0 text-body">
              <Rule>The hat is Hermes&apos;s own winged petasos, so the myth reads at a glance.</Rule>
              <Rule>The letter is the job. Hermes reads live rates, scores and risks, and every alert is a letter Tala carries.</Rule>
              <Rule>The seal is the logo wing. Hermes builds a deposit and hands it over sealed: only your wallet opens it.</Rule>
              <Rule>News, never money. Routed deposits never touch Hermes, so Tala never holds money either.</Rule>
            </ul>
          </Card>
        </div>
        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
          <Art
            image={talaThink}
            alt="Tala thinking, a hand to its chin, the sealed letter held close"
            title="Thinking"
            credit="Explainers, Docs and threads that walk through the data."
            fit="aspect-video"
          />
          <Art
            image={talaDelivering}
            alt="Tala holding out the sealed letter"
            title="Delivering"
            credit="Announcements and alerts."
            fit="aspect-video"
          />
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
          <LogoCard label="Flat master" note="Apps and emails, 48px and up" files={talaFiles("Flat master")}>
            <TalaImage file="tala-master.svg" alt="Tala, flat" className="h-28" />
          </LogoCard>
          <LogoCard label="Avatar" note="Round slots and profile pictures" files={talaFiles("Avatar")}>
            <TalaImage file="tala-avatar.svg" alt="Tala's avatar: the hat and face in a gilt ring" className="h-28" />
          </LogoCard>
          <LogoCard label="Small master" note="Under 48px: thicker lines, no shading" files={talaFiles("Small master")}>
            <span className="flex items-end gap-4">
              <TalaImage file="tala-small.svg" alt="Tala, small, at 40px" className="h-10" />
              <TalaImage file="tala-small.svg" alt="Tala, small, at 24px" className="h-6" />
            </span>
          </LogoCard>
        </div>

        <h3 className="m-0 mt-10 font-display text-title font-bold">One place for each state</h3>
        <p className="m-0 mt-2 max-w-[640px] text-body text-muted-foreground">
          Every state shares one frame, so a swap never jumps. A state goes into Hermes once its place is built.
        </p>
        <ul className="m-0 mt-4 grid list-none grid-cols-2 gap-3 p-0 sm:grid-cols-4">
          {TALA_STATES.map((state) => (
            <li key={state.file} className="flex flex-col gap-2">
              <span className="grid h-32 place-items-center rounded-field border border-border bg-secondary">
                <TalaImage file={state.file} alt="" className="h-24" />
              </span>
              <span className="px-1">
                <span className="block text-body font-semibold">{state.label}</span>
                <span className="block text-small text-muted-foreground">{state.place}</span>
              </span>
            </li>
          ))}
        </ul>

        <h3 className="m-0 mt-10 font-display text-title font-bold">Tala&apos;s colours</h3>
        <p className="m-0 mt-2 max-w-[640px] text-body text-muted-foreground">
          The same on Night and Aurora, and never teal: teal is the signal. Click a colour to copy it.
        </p>
        <div className="mt-4">
          <BrandColors swatches={talaColours} themed={false} />
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <Card>
            <h3 className="m-0 font-display text-title font-bold">Do</h3>
            <ul className="m-0 mt-4 flex list-none flex-col gap-3 p-0 text-body">
              <Rule>Use the files as they are. Scale them, never redraw them.</Rule>
              <Rule>One Tala per screen, facing what it points to: a route, a number, an alert.</Rule>
              <Rule>Keep motion under 300ms, and only while something is live.</Rule>
            </ul>
          </Card>
          <Card>
            <h3 className="m-0 font-display text-title font-bold">Never</h3>
            <ul className="m-0 mt-5 grid list-none grid-cols-3 gap-3 p-0">
              <TalaMisuse label="Don't recolour" style={{ filter: "hue-rotate(150deg) saturate(1.4)" }} />
              <TalaMisuse label="Don't stretch" style={{ transform: "scaleX(1.5)" }} />
              <TalaMisuse label="Don't add effects" style={{ filter: "drop-shadow(0 0 6px #1ab5b7) drop-shadow(0 0 2px #1ab5b7)" }} />
            </ul>
            <ul className="m-0 mt-5 flex list-none flex-col gap-3 p-0 text-body">
              <Rule>Where a wallet signs, such as the deposit dialog.</Rule>
              <Rule>Beside coins, charts or money. Tala carries news.</Rule>
              <Rule>Saying anything about returns. Tala never promises a yield.</Rule>
            </ul>
          </Card>
        </div>
        <p className="m-0 mt-3 text-small text-muted-foreground">
          The felt renders were made with an image model on 9 Dec 2026 from one master, and the flat files are drawn in SVG to
          match them. Tala is Hermes&apos;s own.
        </p>
      </Section>

      <Section id="voice" numeral="VIII" eyebrow="Voice" title="Plain words, no hype">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <Card>
            <ul className="m-0 flex list-none flex-col gap-3 p-0 text-body">
              <Rule>Short sentences in plain words, the way you would explain it to a friend.</Rule>
              <Rule>Say where every number comes from, and that rates move.</Rule>
              <Rule>Name the risk next to the reward, never in small print.</Rule>
              <Rule>Sentence case, and no period at the end of a label or button.</Rule>
            </ul>
          </Card>
          <div className="plaque">
            <div className="plaque-inner overflow-hidden">
              <table className="w-full border-collapse text-left">
                <caption className="sr-only">What to write and what not to</caption>
                <thead>
                  <tr className="border-b border-hairline">
                    <th scope="col" className="label-caps w-1/2 px-4 py-3 md:px-5">Write</th>
                    <th scope="col" className="label-caps px-4 py-3 md:px-5">Not</th>
                  </tr>
                </thead>
                <tbody>
                  {VOICE.map((line) => (
                    <tr key={line.write} className="border-b border-row-line align-top last:border-0">
                      <td className="px-4 py-3 text-body font-medium md:px-5">{line.write}</td>
                      <td className="px-4 py-3 text-body text-muted-foreground line-through decoration-destructive md:px-5">{line.not}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </Section>

      <Section id="downloads" numeral="IX" eyebrow="Downloads" title="Every file">
        <div className="flex flex-wrap items-center gap-3">
          <a href={zipHref} download className="btn-frame pill-44 text-body">
            <Download className="size-4" aria-hidden="true" />
            <span>Everything in one zip</span>
          </a>
          {zipSize && (
            <span className="text-small text-muted-foreground">
              {fileCount} files, {zipSize}, with a short guide
            </span>
          )}
        </div>
        <div className="mt-6 gap-4 md:columns-2">
          {kit.groups.map((group) => (
            <div key={group.id} className="plaque mb-4 break-inside-avoid">
              <div className="plaque-inner">
                <h3 className="m-0 border-b border-hairline px-4 py-3 font-display text-title font-bold md:px-5">{group.title}</h3>
                <ul className="m-0 list-none p-0">
                  {group.items.map((item) => (
                    <li
                      key={item.label}
                      className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-row-line px-4 py-3 last:border-0 md:px-5"
                    >
                      <span>
                        <span className="block text-body font-semibold">{item.label}</span>
                        <span className="block text-small text-muted-foreground">{item.note}</span>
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
            </div>
          ))}
        </div>
        <p className="m-0 text-small text-muted-foreground">
          The protocol logos you see on Hermes belong to their owners and are not part of this kit.
        </p>
      </Section>

      <Section id="use" numeral="X" eyebrow="Use" title="Using the name and logo">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Card>
            <h3 className="m-0 font-display text-title font-bold">You may</h3>
            <ul className="m-0 mt-3 flex list-none flex-col gap-3 p-0 text-body">
              <Rule>Use the name and logo to write about Hermes, review it or link to it.</Rule>
              <Rule>Show Hermes&apos;s screens as they are, with the date you took them.</Rule>
              <Rule>Use the X header and the profile photo when you post about Hermes.</Rule>
              <Rule>Post Tala as it is, from the files here, when you write about Hermes.</Rule>
            </ul>
          </Card>
          <Card>
            <h3 className="m-0 font-display text-title font-bold">Please don&apos;t</h3>
            <ul className="m-0 mt-3 flex list-none flex-col gap-3 p-0 text-body">
              <Rule>Suggest that Hermes runs, endorses or partners with your product.</Rule>
              <Rule>Use the name or the wing in your own product&apos;s name or logo.</Rule>
              <Rule>Change the logo, or set it larger than your own mark on your pages.</Rule>
              <Rule>Redraw Tala, give it new poses or make it say anything about returns.</Rule>
            </ul>
          </Card>
        </div>
        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
          <Card>
            <h3 className="m-0 font-display text-title font-bold">A line to credit Hermes</h3>
            <p className="m-0 mt-2 text-body text-muted-foreground">When you quote a rate or a Safety Score from Hermes:</p>
            <div className="mt-4">
              <CopyLine text="Rates from Hermes, hermesagg.xyz" />
            </div>
          </Card>
          <Card>
            <h3 className="m-0 font-display text-title font-bold">Questions</h3>
            <p className="m-0 mt-2 text-body text-muted-foreground">
              Ask on X or in the Telegram group. No one from Hermes will ask for your seed phrase or private key.
            </p>
            <SocialLinks className="mt-4" />
          </Card>
        </div>
        <p className="m-0 mt-6 text-small text-muted-foreground">
          See also <Link href="/docs" className="text-ink underline-offset-4 hover:underline">Docs</Link> for how Hermes works and{" "}
          <Link href="/routes" className="text-ink underline-offset-4 hover:underline">Routes</Link> for every live rate.
        </p>
      </Section>
    </div>
  )
}

function Section({ id, numeral, eyebrow, title, children }: { id: string; numeral: string; eyebrow: string; title: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="reveal scroll-mt-36 pt-16 md:scroll-mt-40 md:pt-24">
      <p className="eyebrow m-0 flex items-center gap-3">
        <span className="tabular-nums">{numeral}</span>
        <span className="diamond" aria-hidden="true" />
        {eyebrow}
      </p>
      <h2 id={`${id}-title`} className="m-0 mb-6 mt-3 font-display text-display-sm font-semibold text-balance md:text-display">
        {title}
      </h2>
      {children}
    </section>
  )
}

function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-card border border-border bg-card p-5 shadow-card md:p-6 ${className}`}>{children}</div>
}

function Rule({ children }: { children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="diamond mt-2 shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </li>
  )
}

function FileLink({ file }: { file: KitFile }) {
  const bytes = size(file.src)
  return (
    <a
      href={file.src}
      download={file.zip.split("/").pop()}
      className="pill pill-32 border border-border text-small font-semibold transition-colors duration-150 hover:bg-secondary"
      aria-label={`Download ${file.zip.split("/").pop()}${bytes ? `, ${bytes}` : ""}`}
    >
      <Download className="size-3.5" aria-hidden="true" />
      <span>
        {file.label}
        {bytes && <span className="font-normal text-muted-foreground"> · {bytes}</span>}
      </span>
    </a>
  )
}

function LogoCard({ label, note, ground, files, children }: { label: string; note: string; ground?: string; files: KitFile[]; children: ReactNode }) {
  return (
    <div className="flex flex-col overflow-hidden rounded-card border border-border bg-card shadow-card">
      <div
        className={`grid h-40 place-items-center border-b border-border ${ground ? "" : "bg-secondary"}`}
        style={ground ? { background: ground } : undefined}
      >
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

function MisuseTile({ children }: { children: ReactNode }) {
  return (
    <div className="relative grid h-24 place-items-center overflow-hidden rounded-field border border-border bg-background">
      {children}
      <span className="absolute left-[-10%] top-1/2 h-0.5 w-[120%] -rotate-[18deg] bg-destructive" aria-hidden="true" />
    </div>
  )
}

function MisuseLabel({ children }: { children: ReactNode }) {
  return (
    <span className="flex items-center gap-1.5 text-small font-medium">
      <X className="size-3.5 shrink-0 text-destructive" aria-hidden="true" />
      {children}
    </span>
  )
}

function Misuse({ label, style, small = false }: { label: string; style: CSSProperties; small?: boolean }) {
  return (
    <li className="flex flex-col gap-2">
      <MisuseTile>
        <div style={style}>
          <Wordmark className={small ? "h-5" : "h-6"} />
        </div>
      </MisuseTile>
      <MisuseLabel>{label}</MisuseLabel>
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

function TalaMisuse({ label, style }: { label: string; style: CSSProperties }) {
  return (
    <li className="flex flex-col gap-2">
      <MisuseTile>
        <div style={style}>
          <TalaImage file="tala-master.svg" alt="" className="h-16" />
        </div>
      </MisuseTile>
      <MisuseLabel>{label}</MisuseLabel>
    </li>
  )
}

function Art({
  image,
  alt,
  title,
  credit,
  fit,
  className = "",
  top = false,
  sizes = "(min-width: 768px) 380px, 100vw",
}: {
  image: Parameters<typeof Image>[0]["src"]
  alt: string
  title: string
  credit: string
  fit: string
  className?: string
  // Crop from the bottom, so the top of a tall picture stays in the arch
  top?: boolean
  sizes?: string
}) {
  return (
    <figure className={`m-0 flex flex-col ${className}`}>
      <div className="plaque arch [--arch:72px]">
        <div className={`plaque-inner relative ${fit}`}>
          <Image src={image} alt={alt} fill sizes={sizes} className={top ? "object-cover object-top" : "object-cover"} />
        </div>
      </div>
      <figcaption className="mt-3 px-1">
        <span className="block text-body font-semibold">{title}</span>
        <span className="block text-small text-muted-foreground">{credit}</span>
      </figcaption>
    </figure>
  )
}
