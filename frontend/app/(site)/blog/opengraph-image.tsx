import { postImage } from "@/lib/og-post"

export const alt = "The Hermes blog: Solana yield, week by week"
export const size = { width: 1200, height: 630 }
export const contentType = "image/jpeg"
export const revalidate = 3600

export default function Image() {
  return postImage({ label: "Blog", title: "Solana yield, week by week", line: "What every route paid, from Hermes's own readings." })
}
