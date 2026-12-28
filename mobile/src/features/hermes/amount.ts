// What an amount box keeps of what was typed or pasted, or null to leave the box as it was. Many keyboards type a
// comma for the decimal, so a comma turns into a dot in the box as it is typed: "1,5" is 1.5, never 15. With both in
// a pasted amount, the last one is the decimal ("1,234.5", "1.234,5"). Letters, minus signs and a second dot are refused.
export function typedAmount(value: string): string | null {
  const text = value.replace(/\s/g, '')
  if (!/^[\d.,]*$/.test(text)) return null
  const commas = text.split(',').length - 1
  const dots = text.split('.').length - 1
  if (commas === 0) return dots <= 1 ? text : null
  // A separator typed after the decimal is already in
  if (/[.,]$/.test(text) && commas + dots > 1) return null
  if (dots === 0)
    return commas === 1 ? text.replace(',', '.') : /^\d{1,3}(,\d{3})+$/.test(text) ? text.replace(/,/g, '') : null
  if (/^\d{1,3}(,\d{3})+\.\d*$/.test(text)) return text.replace(/,/g, '')
  if (/^\d{1,3}(\.\d{3})+,\d*$/.test(text)) return text.replace(/\./g, '').replace(',', '.')
  return null
}
