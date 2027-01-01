"use client"
import { useState, type ComponentProps } from "react"

import { readAmount, writeAmount } from "@/lib/amount"

// Every amount box. It shows what is typed as it was typed, hands on the plain number it reads as ("1,500" is 1500),
// and writes that number out in full once the box is left, so what Hermes read is what the box says.
export function AmountInput({
  value,
  onValue,
  ...props
}: Omit<ComponentProps<"input">, "value" | "onChange" | "type"> & { value: string; onValue: (value: string) => void }) {
  const [typed, setTyped] = useState<string | null>(null)
  return (
    <input
      {...props}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      // Max, a share button or a new token changes the number from outside: the box follows it
      value={typed !== null && readAmount(typed) === value ? typed : writeAmount(value)}
      onChange={(e) => {
        const next = readAmount(e.target.value)
        if (next === null) return
        setTyped(e.target.value)
        onValue(next)
      }}
      onBlur={() => setTyped(null)}
    />
  )
}
