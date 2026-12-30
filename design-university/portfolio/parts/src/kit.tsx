import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react'

/** One `act` button per screen. A disabled button stays focusable and says why through `reason`. */
export function Button({ kind = 'act', reason, onClick, children, ...rest }: Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'disabled'> & { kind?: 'act' | 'quiet'; reason?: string }) {
  const why = useId()
  const button = (
    <button type="button" {...rest} className={`k-btn ${kind}`} aria-disabled={reason ? true : undefined} aria-describedby={reason ? why : undefined}
      onClick={(e) => (reason ? e.preventDefault() : onClick?.(e))}>
      {children}
    </button>
  )
  return reason ? <span className="k-why">{button}<small id={why}>{reason}</small></span> : button
}

/** Native radios, so arrow keys, forms and screen readers work without any code of ours. */
export function Segmented<T extends string>({ label, options, value, onChange }: { label: string; options: readonly { value: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  const name = useId()
  return (
    <fieldset className="k-seg"><legend>{label}</legend><div>
      {options.map((o) => (
        <label key={o.value}><input type="radio" name={name} checked={o.value === value} onChange={() => onChange(o.value)} /><span>{o.label}</span></label>
      ))}
    </div></fieldset>
  )
}

/** Checks when the reader leaves the field, never while they first type. An error clears as soon as it is fixed. */
export function Field({ label, hint, check, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'onBlur' | 'value'> & { label: string; hint?: string; check?: (v: string) => string | null }) {
  const id = useId()
  const [bad, setBad] = useState<string | null>(null)
  return (
    <div className="k-field">
      <label className="k-label" htmlFor={id}>{label}</label>
      <input {...rest} id={id} aria-invalid={bad ? true : undefined} aria-describedby={`${id}m`}
        onBlur={(e) => e.target.value && setBad(check?.(e.target.value) ?? null)}
        onChange={(e) => bad && setBad(check?.(e.target.value) ?? null)} />
      <p id={`${id}m`} role="status" data-bad={bad ? '' : undefined}>{bad ?? hint}</p>
    </div>
  )
}

export type Point = { label: string; value: number | null }
/** The control is the chart. A native range covers the plot; gaps in the data stay gaps and are read out as such. */
export function ScrubChart({ title, points, format, window: w, start }: { title: string; start?: number; points: Point[]; format: (v: number) => string; window?: [number, number] }) {
  const [i, setI] = useState(start ?? points.length - 1)
  const clip = useId()
  const at = Math.min(i, points.length - 1)
  const real = points.flatMap((p) => (p.value == null ? [] : [p.value]))
  if (!real.length) return <p role="status">{title}: no readings yet.</p>
  const lo = Math.min(...real), hi = Math.max(...real), W = 600, H = 150
  const x = (n: number) => (points.length < 2 ? 12 : (n / (points.length - 1)) * W)
  const y = (v: number) => (hi === lo ? H / 2 : H - 12 - ((v - lo) / (hi - lo)) * (H - 32))
  const runs: number[][] = []
  points.forEach((p, n) => { if (p.value == null) return; const last = runs[runs.length - 1]; last && last[last.length - 1] === n - 1 ? last.push(n) : runs.push([n]) })
  const area = runs.map((r) => `M${x(r[0])} ${H}${r.map((n) => `L${x(n)} ${y(points[n].value!)}`).join('')}V${H}Z`).join('')
  const p = points[at], say = p.value == null ? 'No reading' : format(p.value)
  return (
    <div>
      <div className="k-read"><span>{title}<br />{p.label}</span><b>{say}</b></div>
      <div className="k-chart">
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
          <path d={area} fill="var(--data)" />
          {w && <><clipPath id={clip}><path d={area} /></clipPath><rect clipPath={`url(#${clip})`} x={x(w[0])} width={x(w[1]) - x(w[0])} height={H} fill="var(--act)" /></>}
          {runs.filter((r) => r.length === 1).map(([n]) => <path key={n} d={`M${x(n)} ${H}V${y(points[n].value!)}`} stroke="var(--data)" strokeWidth={14} vectorEffect="non-scaling-stroke" />)}
          <path className="hand" d={`M${x(at)} 0V${H}`} stroke="var(--text)" strokeWidth={3} vectorEffect="non-scaling-stroke" />
        </svg>
        <input type="range" min={0} max={points.length - 1} value={at} aria-label={title} aria-valuetext={`${p.label}, ${say}`} onChange={(e) => setI(+e.target.value)} />
      </div>
    </div>
  )
}

/** Native dialog: focus is held inside, Escape closes, and focus goes back to what opened it. */
export function Sheet({ open, onClose, title, children, actions }: { open: boolean; onClose: () => void; title: string; children: ReactNode; actions: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null), id = useId()
  useEffect(() => { const d = ref.current; if (!d) return; if (open && !d.open) d.showModal(); if (!open && d.open) d.close() }, [open])
  return (
    <dialog ref={ref} className="k-sheet" aria-labelledby={id} onClose={onClose} onCancel={(e) => { e.preventDefault(); onClose() }} onClick={(e) => e.target === ref.current && onClose()}>
      <h2 id={id}>{title}</h2><p>{children}</p><div className="row">{actions}</div>
    </dialog>
  )
}
