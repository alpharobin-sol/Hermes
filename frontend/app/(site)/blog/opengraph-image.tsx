import { postImage } from "@/lib/og-post"

export const alt = "The Hermes blog: Solana yield, in plain words"
export const size = { width: 1200, height: 630 }
export const contentType = "image/jpeg"
export const revalidate = 3600

export default function Image() {
  return postImage({ label: "Blog", title: "Solana yield, in plain words", line: "Research, guides and every week's rates." })
}
