import type { PegPoint } from './api'
import { gapText } from './format'
import { LineChart } from './line-chart'

// The gap between market and value over time, in percent: zero and −1% always drawn as guides
export function PegChart({ points, bin }: { points: PegPoint[]; bin: string }) {
  return (
    <LineChart
      points={points.map((p) => ({ at: p.at, value: p.gap === null ? null : p.gap * 100 }))}
      format={(v) => gapText(v / 100)}
      label={`Gap over time, ${bin} bins`}
      guides={[
        { value: 0, tone: 'plain', text: '0%' },
        { value: -1, tone: 'warn', text: '−1%' },
      ]}
      floor={{ lo: -1.2, hi: 0.3 }}
    />
  )
}
