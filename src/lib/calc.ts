import { parseLocal } from './date.ts'
import type { Trade } from './types.ts'

export function quantity(t: Trade): number | null {
  if (t.size === null || t.size <= 0) return null
  if (t.sizeMode === 'qty') return t.size
  if (!t.entryPrice || t.entryPrice <= 0) return null
  return (t.size * Math.max(t.leverage, 1)) / t.entryPrice
}

export function margin(t: Trade): number | null {
  if (t.size === null || t.size <= 0) return null
  if (t.sizeMode === 'margin') return t.size
  if (!t.entryPrice) return null
  return (t.size * t.entryPrice) / Math.max(t.leverage, 1)
}

export function positionValue(t: Trade): number | null {
  const q = quantity(t)
  return q !== null && t.entryPrice ? q * t.entryPrice : null
}

/** 수수료·펀딩 제외 가격 차익 */
export function grossPnl(t: Trade): number | null {
  const q = quantity(t)
  if (q === null || t.entryPrice === null || t.exitPrice === null) return null
  const dir = t.side === 'long' ? 1 : -1
  return (t.exitPrice - t.entryPrice) * q * dir
}

/** 순손익. 청산 전이거나 계산할 수 없으면 null */
export function netPnl(t: Trade): number | null {
  if (!t.exitAt) return null
  if (t.pnlManual !== null) return t.pnlManual
  const g = grossPnl(t)
  // 부동소수점 오차(-5e-14 같은 값)가 본전을 패배로 만들지 않게 반올림
  return g === null ? null : Math.round((g - t.fee + t.funding) * 1e8) / 1e8
}

/** 증거금 대비 수익률(%) */
export function roe(t: Trade): number | null {
  const p = netPnl(t)
  const m = margin(t)
  return p !== null && m ? (p / m) * 100 : null
}

export const isClosed = (t: Trade) => netPnl(t) !== null

export function holdingMinutes(t: Trade): number | null {
  if (!t.exitAt || !t.entryAt) return null
  const diff = (parseLocal(t.exitAt).getTime() - parseLocal(t.entryAt).getTime()) / 60000
  return diff >= 0 ? diff : null
}

/** 손익이 귀속되는 날짜: 청산했으면 청산일, 아니면 진입일 */
export const tradeDate = (t: Trade) => (t.exitAt || t.entryAt).slice(0, 10)

export const isReviewed = (t: Trade) => t.review.trim() !== '' || t.lesson.trim() !== ''
