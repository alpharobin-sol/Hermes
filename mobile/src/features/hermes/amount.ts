import { useState } from 'react'

// The same rules as the site's frontend/lib/amount.ts: keep the two alike.
// Reads and writes amounts the way people write them. "1,500" is one thousand five hundred and "1,5" is one and a half:
// a comma with exactly three digits after it groups thousands, any other comma is the decimal. On a device whose own
// numbers use a comma for the decimal (German, French, Portuguese), "1,500" is 1.5, as it is everywhere else there.
// A lone dot is always the decimal.

// The device writes 1.1 as "1,1"
export const commaIsDecimal = (): boolean => (1.1).toLocaleString().includes(',')

const plain = (whole: string, fraction?: string) => {
  const digits = whole.replace(/^0+(?=\d)/, '')
  return fraction ? `${digits || '0'}.${fraction}` : digits
}

// What was typed as a plain number ("1500", "1.5"), "" when there is none yet, or null when it isn't an amount
export function readAmount(typed: string, comma = commaIsDecimal()): string | null {
  const text = typed.replace(/\s/g, '')
  // No separator, or one dot: "1500", "1.5", ".5", "1."
  const dot = /^(\d*)(?:\.(\d*))?$/.exec(text)
  if (dot) return plain(dot[1], dot[2])
  // One comma: thousands only as "1,500" on a device that groups with commas, never "0,500"
  const one = /^(\d*),(\d*)$/.exec(text)
  if (one)
    return !comma && /^[1-9]\d{0,2}$/.test(one[1]) && one[2].length === 3 ? one[1] + one[2] : plain(one[1], one[2])
  // Several, or both kinds: full groups of three, the last one maybe still being typed, then a decimal of the other kind
  const mixed = /^(\d{1,3}(?:,\d{3})+)\.(\d*)$/.exec(text) ?? /^(\d{1,3}(?:\.\d{3})+),(\d*)$/.exec(text)
  if (mixed) return plain(mixed[1].replace(/[.,]/g, ''), mixed[2])
  if (/^\d{1,3}(?:,\d{3})+,\d{0,3}$|^\d{1,3}(?:\.\d{3})+\.\d{0,3}$/.test(text)) return plain(text.replace(/[.,]/g, ''))
  return null
}

// A plain number as the box shows it: "1,500.25", or "1500,25" where the comma is the decimal. Zeros that end a decimal go, so
// "1,500" typed for one and a half on such a device reads back as "1,5".
export function writeAmount(value: string, comma = commaIsDecimal()): string {
  const parts = /^(\d+)(?:\.(\d*?)0*)?$/.exec(value)
  if (!parts) return value
  const whole = comma ? parts[1] : parts[1].replace(/\B(?=(\d{3})+$)/g, ',')
  return parts[2] ? `${whole}${comma ? ',' : '.'}${parts[2]}` : whole
}

// An amount box's text: what is typed stays as typed, the plain number goes on, and leaving the box writes it in full
export function useAmountText(value: string, onValue: (value: string) => void) {
  const [typed, setTyped] = useState<string | null>(null)
  return {
    value: typed !== null && readAmount(typed) === value ? typed : writeAmount(value),
    onChangeText: (text: string) => {
      const next = readAmount(text)
      if (next === null) return
      setTyped(text)
      onValue(next)
    },
    onBlur: () => setTyped(null),
  }
}
