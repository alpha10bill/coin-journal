import { useState } from 'react'
import { tradeDate } from '../lib/calc.ts'
import { addDays, inRange, rangeFor, todayKey, type PeriodKey, type Range } from '../lib/date.ts'
import type { Trade } from '../lib/types.ts'
import { Segmented } from './common.tsx'

const options: { value: PeriodKey; label: string }[] = [
  { value: '7d', label: '7일' },
  { value: '30d', label: '30일' },
  { value: '90d', label: '90일' },
  { value: 'year', label: '올해' },
  { value: 'all', label: '전체' },
  { value: 'custom', label: '직접' },
]

// 화면을 오가도 고른 기간이 유지되게
let remembered: { period: PeriodKey; custom: Range } = {
  period: '30d',
  custom: { from: addDays(todayKey(), -13), to: todayKey() },
}

export function usePeriod(trades: Trade[]) {
  const [state, setState] = useState(remembered)
  const update = (patch: Partial<typeof remembered>) => {
    remembered = { ...state, ...patch }
    setState(remembered)
  }
  const range = rangeFor(state.period, todayKey(), state.custom)
  const filtered = trades.filter((t) => inRange(tradeDate(t), range))
  const picker = (
    <div className="row wrap no-print">
      <Segmented label="기간" value={state.period} options={options} onChange={(period) => update({ period })} />
      {state.period === 'custom' && <DateRange value={state.custom} onChange={(custom) => update({ custom })} />}
    </div>
  )
  return { range, trades: filtered, picker }
}

export function DateRange({ value, onChange }: { value: Range; onChange: (r: Range) => void }) {
  return (
    <div className="row gap-s">
      <input type="date" aria-label="시작일" value={value.from ?? ''} onChange={(e) => onChange({ ...value, from: e.target.value || null })} />
      <span className="muted">–</span>
      <input type="date" aria-label="종료일" value={value.to ?? ''} onChange={(e) => onChange({ ...value, to: e.target.value || null })} />
    </div>
  )
}
