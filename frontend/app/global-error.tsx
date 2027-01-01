"use client"

// The root layout itself failed, so nothing of the site's frame is there: plain HTML in the brand's colours
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, background: "#0B0C0D", color: "#F5F5F4", fontFamily: "ui-sans-serif, system-ui, sans-serif" }}>
        <main style={{ maxWidth: 560, margin: "0 auto", padding: "120px 24px" }}>
          <p style={{ fontSize: 11, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase", color: "#A4A7AC", margin: 0 }}>
            Something broke
          </p>
          <h1 style={{ fontFamily: "Georgia, serif", fontWeight: 500, fontSize: 44, lineHeight: 1.1, margin: "16px 0" }}>
            Hermes didn&apos;t load.
          </h1>
          <p style={{ fontSize: 17, lineHeight: 1.55, color: "#A4A7AC", margin: 0 }}>
            Nothing was sent and your wallet wasn&apos;t asked for anything. Try again in a moment.
          </p>
          <button
            type="button"
            onClick={reset}
            style={{ marginTop: 24, height: 48, padding: "0 18px", border: 0, background: "#F5F5F4", color: "#0B0C0D", fontSize: 15, fontWeight: 600, cursor: "pointer" }}
          >
            Try again
          </button>
        </main>
      </body>
    </html>
  )
}
