import { SITE_URL } from "@/lib/site"
import { MAINNET_END, MAINNET_EVENT, MAINNET_NOTE, MAINNET_PATH, MAINNET_START } from "@/lib/mainnet"

// The launch as a calendar event (Apple Calendar, Outlook and most phone calendars open it), with a reminder 15
// minutes before. Built at deploy: it changes only when the launch time does.
export const dynamic = "force-static"

// iCalendar text: CRLF line ends, commas, semicolons and backslashes escaped, lines folded at 75 octets
const escape = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n")

function fold(line: string): string {
  const bytes = Buffer.from(line, "utf8")
  if (bytes.length <= 75) return line
  const parts: string[] = []
  let start = 0
  let limit = 75
  while (start < bytes.length) {
    let end = Math.min(start + limit, bytes.length)
    // never cut a character in two
    while (end < bytes.length && (bytes[end] & 0xc0) === 0x80) end--
    parts.push(bytes.subarray(start, end).toString("utf8"))
    start = end
    limit = 74
  }
  return parts.join("\r\n ")
}

export function GET() {
  const url = `${SITE_URL}${MAINNET_PATH}`
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Hermes//Mainnet//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:mainnet-${MAINNET_START}@hermesagg.xyz`,
    `DTSTAMP:${MAINNET_START}`,
    `DTSTART:${MAINNET_START}`,
    `DTEND:${MAINNET_END}`,
    `SUMMARY:${escape(MAINNET_EVENT)}`,
    `DESCRIPTION:${escape(`${MAINNET_NOTE}\n\n${url}`)}`,
    `URL:${url}`,
    `LOCATION:${escape(`${SITE_URL}/app`)}`,
    "BEGIN:VALARM",
    "TRIGGER:-PT15M",
    "ACTION:DISPLAY",
    `DESCRIPTION:${escape("Hermes mainnet goes live in 15 minutes")}`,
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ]
  return new Response(lines.map(fold).join("\r\n") + "\r\n", {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      // inline, so iPhones offer Add to Calendar; browsers that can't show it save it as this file
      "Content-Disposition": 'inline; filename="hermes-mainnet.ics"',
    },
  })
}
