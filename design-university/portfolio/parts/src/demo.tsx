import { useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import tide from './tide.json'
import { Button, Field, ScrubChart, Segmented, Sheet } from './kit'

const day: { label: string; value: number | null }[] = tide
const email = (v: string) => (/^\S+@\S+\.\S+$/.test(v) ? null : 'That email looks incomplete. It needs an @ and a dot.')
const m = (v: number) => `${v.toFixed(1)} m`
function Part({ name, note, code, children }: { name: string; note: string; code: string; children: ReactNode }) {
  return <section><div><h2>{name}</h2><p>{note}</p></div><div className="live">{children}</div><pre tabIndex={0} aria-label={`${name}, code`}>{code}</pre></section>
}
function Demo() {
  const [near, setNear] = useState<'30' | '60' | '120'>('60')
  const [theme, setTheme] = useState<'day' | 'night'>('day')
  const [open, setOpen] = useState(false)
  const [set, setSet] = useState(false)
  return (
    <main className="kit" data-theme={theme}>
      <header><h1>Neap parts</h1><Segmented label="Theme" value={theme} onChange={setTheme} options={[{ value: 'day', label: 'Day' }, { value: 'night', label: 'Night' }]} /></header>
      <Part name="Button" note="One orange button a screen. If it can’t be pressed, it stays in reach of the keyboard and says why." code={`<Button onClick={wake}>Wake me 11:20</Button>
<Button kind="quiet">Now</Button>
<Button reason="No daylight window on Thursday">Wake me</Button>`}>
        <div className="row"><Button onClick={() => setOpen(true)}>{set ? 'Alarm set. Change it' : 'Wake me 11:20'}</Button><Button kind="quiet">Now</Button><Button reason="No daylight window on Thursday">Wake me</Button></div>
      </Part>
      <Part name="Segmented" note="Two to four short answers, all in view. Longer lists want a menu." code={`<Segmented label="Theme" value={theme} onChange={setTheme}
  options={[{ value: 'day', label: 'Day' }, …]} />`}>
        <Segmented label="How near the top?" value={near} onChange={setNear} options={[{ value: '30', label: 'Only the top' }, { value: '60', label: 'Near it' }, { value: '120', label: 'Any depth' }]} />
      </Part>
      <Part name="Scrub chart" note="Drag it, or use the arrow keys. The value is always written out, and a gap stays a gap." code={`<ScrubChart title="Water, 27 December" points={day}
  format={(v) => \`\${v.toFixed(1)} m\`} window={[25, 29]} start={16} />`}>
        <ScrubChart title="Water, 27 December" points={day} format={m} window={[25, 29]} start={16} />
        <div className="three"><ScrubChart title="Same day, sensor down" points={day.map((p, i) => (i > 14 && i < 22 ? { ...p, value: null } : p))} format={m} start={12} /><ScrubChart title="One reading" points={day.slice(0, 1)} format={m} /><ScrubChart title="A new spot" points={[]} format={String} /></div>
      </Part>
      <Part name="Field" note="Checked when you leave it, never while you type. The message clears the moment it’s right." code={`<Field label="Email" type="email" hint="Only for the alarm."
  check={(v) => valid(v) ? null : 'It needs an @ and a dot.'} />`}>
        <Field label="Email" type="email" autoComplete="email" hint="Only for the alarm." check={email} />
      </Part>
      <Part name="Sheet" note="A dialog on a laptop, a sheet from the bottom on a phone. Escape closes it and hands focus back." code={`<Sheet open={open} onClose={close} title="An hour’s warning?"
  actions={…}>The window opens at 12:20.</Sheet>`}>
        <Button kind="quiet" onClick={() => setOpen(true)}>Open the sheet</Button>
      </Part>
      <Sheet open={open} onClose={() => setOpen(false)} title="An hour’s warning?" actions={<><Button onClick={() => { setSet(true); setOpen(false) }}>Wake me 11:20</Button><Button kind="quiet" onClick={() => setOpen(false)}>Not now</Button></>}>The window opens at 12:20. This rings an hour before.</Sheet>
    </main>
  )
}
createRoot(document.getElementById('root')!).render(<Demo />)
