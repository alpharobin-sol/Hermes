// Makes the brand kit's zip (public/brand/kit/hermes-brand-kit.zip) from lib/brand-kit.json, the same list the
// brand page (/brand) offers file by file. Runs before every build (npm's prebuild), so the zip always holds the
// files the page links to. A file that sits outside public is copied in first, so it can be downloaded on its own, and
// a large PNG is drawn from its SVG master (`render`), so the two never drift.
import { copyFileSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import sharp from "sharp"

const FRONTEND = join(dirname(fileURLToPath(import.meta.url)), "..")
const PUBLIC = join(FRONTEND, "public")
const kit = JSON.parse(readFileSync(join(FRONTEND, "lib", "brand-kit.json"), "utf8"))

const README = `Hermes brand kit
https://www.hermesagg.xyz/brand

Hermes is a guide to Solana yield. This kit holds the brand guidelines (a 16:9 PDF), the logo, the app icons, the
two typefaces, the
profile photo, the X header, three announcement cards, the Aurora in characters, the hero art, the views drawn in characters, Tala the mascot and
the design tokens. The brand page shows how to use each one.

The logo
- The lockup is the teal wing and the word Hermes. Each comes as an SVG, sharp at any size, and a large PNG.
- Use the files as they are. Never redraw, recolour, stretch, rotate, outline or add an effect (glow, gradient, gold,
  shadow) to the wing or the word.
- Light grounds take the lockup with the ink word; dark grounds and the hero field take the paper word.
  One-colour lockups are for places that can only print one colour.
- Clear space on every side: the height of the word's capital H. Smallest lockup: 96px wide on screen, 20mm in print.
- Below 24px use the wing alone; from 16 to 24px use the small cut, which keeps the gaps between the feathers open.
- The Android app icon is the wing on a dark square, the icon of Hermes for Android and its dApp Store listing. Use it
  as it is, for the app only.

Tala, the mascot
- Tala carries Hermes's news, never money: a terracotta felt egg in Hermes's winged hat, holding one letter sealed
  with the wing.
- The felt renders suit posts and launches. The flat files suit apps and emails: the flat master from 48px, the small
  master below it, the avatar in round slots and the profile picture where a site crops it round.
- Use the files as they are. Never redraw, recolour or stretch Tala, or take off the winged hat. Its colours stay the
  same on dark and light grounds.
- Never put Tala beside coins, charts or a promised return, and never where a wallet signs.
- One Tala at a time.

Colour
- The colours are those of Guido Reni's Aurora (1614), the fresco Hermes began with. Umber #160B08 is the dark ground,
  with parchment #F7E6C4 for words. White #FFFFFF is the light ground, with a deep umber #23110B for words.
- Gold #F3C57A is the painting's sky: the art, the light on a dark panel, small labels. Never a button or a number. On
  gold, use the one-colour ink lockup: the teal wing doesn't read there.
- Teal #1AB5B7 is the wing, the main button, selection and live dots. Teal text is #086264 on white, #4FD6D7 on umber.
- Green, amber and red mean good, careful and wrong, and always come with words. Colour alone never carries meaning.
- tokens/hermes-tokens.json holds every colour in light and dark, the type scale, the corners, the shadows and the
  motion. tokens/hermes-tokens.css holds the same as CSS custom properties.

Type
- Onest for the interface, numbers and body text, with tabular figures for rates.
- Source Serif 4 Display for headlines, at weight 500, never for numbers or buttons.
- These two are the only Hermes typefaces. Both are free under the SIL Open Font License, and their files are in type/.
  The word in the logo is Onest Bold, outlined and
  tracked tighter: use the logo files, never type the word.

Words
- Plain and exact: what a route pays, what it would leave after costs, what it takes to withdraw.
- Write "Hermes routes to Kamino" or "integrates with". Never "partnered with".
- Never write "audited", "risk-free", "guaranteed", "safest" or "free forever", and never promise a return.

The Aurora is Guido Reni's fresco of 1614 (public domain), redrawn in characters with the Hermes disc where Apollo had
his head. Crop it, never recolour it. The hero figure is original art made for Hermes (an open-weight image model under Apache-2.0, from a text prompt
alone). It may be used with Hermes, cropped but not recoloured, and never behind numbers or in a place where someone
signs a transaction. Tala is Hermes's own: the felt renders were made with an image model, and the flat files are drawn
in SVG to match them.

The Hermes name, logo and Tala may be used to write about Hermes or link to it, not to suggest that Hermes runs,
endorses or partners with anything else. Questions: x.com/Hermes_agg or the Telegram group linked on the site.
`

// CRC-32, as zip needs it
const TABLE = new Uint32Array(256).map((_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc32 = (buf) => {
  let c = 0xffffffff
  for (const byte of buf) c = TABLE[(c ^ byte) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

// A plain zip: every file stored as it is (images are compressed already), with a fixed date so the same files
// make the same zip
function zip(entries) {
  const parts = []
  const central = []
  let offset = 0
  const DOS_TIME = 0
  const DOS_DATE = ((2026 - 1980) << 9) | (12 << 5) | 5
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, "utf8")
    const crc = crc32(data)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x0800, 6) // names in UTF-8
    local.writeUInt16LE(0, 8) // stored
    local.writeUInt16LE(DOS_TIME, 10)
    local.writeUInt16LE(DOS_DATE, 12)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(data.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(nameBuf.length, 26)
    local.writeUInt16LE(0, 28)
    parts.push(local, nameBuf, data)
    const head = Buffer.alloc(46)
    head.writeUInt32LE(0x02014b50, 0)
    head.writeUInt16LE(20, 4)
    head.writeUInt16LE(20, 6)
    head.writeUInt16LE(0x0800, 8)
    head.writeUInt16LE(0, 10)
    head.writeUInt16LE(DOS_TIME, 12)
    head.writeUInt16LE(DOS_DATE, 14)
    head.writeUInt32LE(crc, 16)
    head.writeUInt32LE(data.length, 20)
    head.writeUInt32LE(data.length, 24)
    head.writeUInt16LE(nameBuf.length, 28)
    head.writeUInt32LE(offset, 42)
    central.push(head, nameBuf)
    offset += local.length + nameBuf.length + data.length
  }
  const centralSize = central.reduce((sum, b) => sum + b.length, 0)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(centralSize, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...parts, ...central, end])
}

const entries = [{ name: "hermes-brand-kit/README.txt", data: Buffer.from(README, "utf8") }]
for (const group of kit.groups) {
  for (const item of group.items) {
    for (const file of item.files) {
      const target = join(PUBLIC, file.src)
      if (file.from) {
        mkdirSync(dirname(target), { recursive: true })
        copyFileSync(join(FRONTEND, file.from), target)
      }
      if (file.render) {
        // Drawn at the size asked, from the vector, not scaled up from a smaller picture
        const svg = readFileSync(join(FRONTEND, file.render.from))
        const [, , w, h] = svg.toString().match(/viewBox="([^"]+)"/)[1].split(/\s+/).map(Number)
        const density = 72 * (file.render.width ? file.render.width / w : file.render.height / h)
        mkdirSync(dirname(target), { recursive: true })
        // An app icon goes to stores that refuse transparency (`opaque`), so its PNG keeps no alpha channel
        const image = sharp(svg, { density }).resize(file.render.width ? { width: file.render.width } : { height: file.render.height })
        await (file.render.opaque ? image.removeAlpha() : image).png({ compressionLevel: 9 }).toFile(target)
      }
      statSync(target) // a missing file stops the build here, not on the page
      entries.push({ name: `hermes-brand-kit/${file.zip}`, data: readFileSync(target) })
    }
  }
}
const out = join(PUBLIC, "brand", "kit", kit.name)
mkdirSync(dirname(out), { recursive: true })
writeFileSync(out, zip(entries))
// Every kit file's size, for the brand page where it runs without a disk (on Cloudflare)
const sizes = { [`/brand/kit/${kit.name}`]: statSync(out).size }
for (const group of kit.groups) for (const item of group.items) for (const file of item.files) sizes[file.src] = statSync(join(PUBLIC, file.src)).size
writeFileSync(join(PUBLIC, "brand", "kit", "sizes.json"), JSON.stringify(sizes))
console.log(`Brand kit: ${entries.length} files, ${(statSync(out).size / 1e6).toFixed(1)} MB`)
