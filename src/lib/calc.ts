import { parseLocal } from './date.ts'
import type { Trade } from './types.ts'

export const MNQ_POINT_VALUE = 2
/** MNQ 1계약 왕복 수수료(USD) 기본값: 진입 0.585 + 청산 0.585. 설정에서 바꿀 수 있다 */
export const DEFAULT_MNQ_FEE = 1.17

export const isNasdaq = (t: Trade) => t.market === 'nasdaq'
/** 섞여 있으면 1 USDT = 1 USD로 보고 USD로 표시한다 */
export const unitOf = (trades: Trade[]) => (trades.some(isNasdaq) ? 'USD' : 'USDT')

/** 가격 1이 움직일 때의 손익 배수. 나스닥은 계약 수 × 포인트 가치 */
export function quantity(t: Trade): number | null {
  if (t.size === null || t.size <= 0) return null
  if (isNasdaq(t)) return t.size * (t.pointValue ?? MNQ_POINT_VALUE)
  if (t.sizeMode === 'qty') return t.size
  if (!t.entryPrice || t.entryPrice <= 0) return null
  return (t.size * Math.max(t.leverage, 1)) / t.entryPrice
}

export function margin(t: Trade): number | null {
  // 나스닥은 증거금을 기록하지 않으므로 수익률 대신 포인트로 본다
  if (isNasdaq(t) || t.size === null || t.size <= 0) return null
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

/** 계약당 얻은 포인트 (수수료 제외) */
export function points(t: Trade): number | null {
  if (!t.exitAt || t.entryPrice === null || t.exitPrice === null) return null
  const diff = (t.exitPrice - t.entryPrice) * (t.side === 'long' ? 1 : -1)
  return Math.round(diff * 1e8) / 1e8
}

export const isClosed = (t: Trade) => netPnl(t) !== null

export function holdingMinutes(t: Trade): number | null {
  if (!t.exitAt || !t.entryAt) return null
  const diff = (parseLocal(t.exitAt).getTime() - parseLocal(t.entryAt).getTime()) / 60000
  return diff >= 0 ? diff : null
}

/** 손익이 귀속되는 날짜: 청산했으면 청산일, 아니면 진입일 */
export const tradeDate = (t: Trade) => (t.exitAt || t.entryAt).slice(0, 10)

/** 차트 캡처나 메모를 남겼으면 복기한 매매 */
export const isReviewed = (t: Trade) => t.images.length > 0 || t.review.trim() !== '' || t.lesson.trim() !== ''

/** 진입 근거·다음에는 칸을 쓴 기록은 세 칸을 그대로 보여주고, 아니면 메모 한 칸만 쓴다 */
export const reviewLabel = (t: Trade) => (t.reason.trim() || t.lesson.trim() ? '복기' : '메모')
