import type { ImageResponse } from "next/og"

// Share images go out as JPEG. next/og draws PNG, and with the fresco in it a card is about 560 KB: WhatsApp leaves out
// a preview image over about 300 KB, so a link showed no picture there. The same card as a JPEG is a fifth of that.
// On Cloudflare the Images binding converts it; under Node, sharp does.
type Images = {
  input(stream: ReadableStream): { output(o: { format: string; quality: number }): Promise<{ response(): Response }> }
}

const WORKERS = "cloudflare:workers"

async function cloudflareImages(): Promise<Images | null> {
  try {
    const mod = (await import(/* @vite-ignore */ /* webpackIgnore: true */ WORKERS)) as { env?: { IMAGES?: Images } }
    return mod.env?.IMAGES ?? null
  } catch {
    return null
  }
}

export async function asJpeg(image: ImageResponse): Promise<Response> {
  const images = await cloudflareImages()
  if (images && image.body) {
    const out = await images.input(image.body).output({ format: "image/jpeg", quality: 84 })
    return new Response(out.response().body, { headers: { "content-type": "image/jpeg" } })
  }
  const sharp = (await import("sharp")).default
  const png = Buffer.from(await image.arrayBuffer())
  const jpeg = await sharp(png).jpeg({ quality: 84, mozjpeg: true }).toBuffer()
  return new Response(new Uint8Array(jpeg), { headers: { "content-type": "image/jpeg" } })
}
