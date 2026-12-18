// A table already on screen as a CSV file, built in the browser: the admin's smaller tables (users per day, usage per
// route, API callers). The long lists (transactions, wallets, activity) come from the API instead, every row their
// filters match, audited (GET /api/admin/insights/export/:kind).

type Cell = string | number | boolean | null | undefined

const cell = (value: Cell): string => {
  if (value == null) return ""
  const text = String(value)
  // A cell that starts like a formula is quoted, so a spreadsheet never runs it (as report-table.ts does)
  const safe = /^[=+\-@\t\r]/.test(text) && !/^-?\d/.test(text) ? `'${text}` : text
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}

export function toCsv(head: string[], rows: Cell[][]): string {
  return [head, ...rows].map((row) => row.map(cell).join(",")).join("\r\n") + "\r\n"
}

export function saveCsv(name: string, head: string[], rows: Cell[][]): void {
  const blob = new Blob([toCsv(head, rows)], { type: "text/csv;charset=utf-8" })
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export const today = () => new Date().toISOString().slice(0, 10)
