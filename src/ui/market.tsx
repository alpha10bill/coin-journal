import { useSyncExternalStore } from 'react'
import { isNasdaq, unitOf } from '../lib/calc.ts'
import type { Trade } from '../lib/types.ts'
import { Segmented } from './common.tsx'

export type MarketFilter = 'all' | 'crypto' | 'nasdaq'

const KEY = 'coin-journal.market'
const listeners = new Set<() => void>()

const read = (): MarketFilter => {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'crypto' || v === 'nasdaq' ? v : 'all'
  } catch {
    return 'all'
  }
}
let current = read()

function setMarket(v: MarketFilter) {
  current = v
  try {
    localStorage.setItem(KEY, v)
  } catch {
    /* 이번 화면에서만 유지 */
  }
  listeners.forEach((l) => l())
}

export const marketLabel = { all: '', crypto: '코인', nasdaq: '나스닥' } as const

/** 모든 화면이 같은 시장 선택을 따른다. 나스닥 기록이 없으면 전환 버튼을 숨긴다. */
export function useMarket(all: Trade[]) {
  const stored = useSyncExternalStore(
    (l) => (listeners.add(l), () => void listeners.delete(l)),
    () => current,
  )
  const has = all.some(isNasdaq)
  const market: MarketFilter = has ? stored : 'all'
  const trades = market === 'all' ? all : all.filter((t) => isNasdaq(t) === (market === 'nasdaq'))
  const picker = has ? (
    <div className="row wrap no-print">
      <Segmented
        label="시장"
        value={market}
        onChange={setMarket}
        options={[
          { value: 'all', label: '전체' },
          { value: 'crypto', label: '코인' },
          { value: 'nasdaq', label: '나스닥' },
        ]}
      />
      {market === 'all' && <span className="hint">1 USDT = 1 USD로 합산</span>}
    </div>
  ) : null
  const unit = market === 'nasdaq' ? 'USD' : unitOf(trades)
  return { market, trades, picker, unit }
}
