import { toLocalInput } from './date.ts'
import { newId } from './records.ts'
import type { ImageRef, Side, SizeMode, Trade } from './types.ts'

export interface FormValues {
  id: string
  status: 'closed' | 'open'
  symbol: string
  side: Side
  entryAt: string
  exitAt: string
  entryPrice: string
  exitPrice: string
  leverage: string
  sizeMode: SizeMode
  size: string
  fee: string
  funding: string
  pnlManual: string
  setups: string[]
  emotions: string[]
  mistakes: string[]
  followedRules: boolean | null
  reason: string
  review: string
  lesson: string
  images: ImageRef[]
}

export type FormErrors = Partial<Record<keyof FormValues, string>>

/** '65,000.5' → 65000.5, 빈 칸 → null, 숫자가 아니면 NaN */
export function parseNum(s: string): number | null {
  const t = s.replace(/[,\s]/g, '').replace(/^−/, '-')
  if (t === '') return null
  return /^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(t) ? Number(t) : NaN
}

/** String(4.2e-7)처럼 지수 표기가 되면 다시 읽지 못한다 */
const text = (n: number | null) =>
  n === null ? '' : n.toLocaleString('en-US', { useGrouping: false, maximumSignificantDigits: 15 })

export function emptyForm(last?: Trade, now = new Date()): FormValues {
  return {
    id: newId(),
    status: 'closed',
    symbol: last?.symbol ?? '',
    side: 'long',
    // 진입 시각을 '지금'으로 채우면 보유 시간·시간대 분석이 조용히 틀어진다
    entryAt: '',
    exitAt: toLocalInput(now),
    entryPrice: '',
    exitPrice: '',
    leverage: String(last?.leverage ?? 10),
    sizeMode: last?.sizeMode ?? 'margin',
    size: '',
    fee: '',
    funding: '',
    pnlManual: '',
    setups: [],
    emotions: [],
    mistakes: [],
    followedRules: null,
    reason: '',
    review: '',
    lesson: '',
    images: [],
  }
}

export function formFromTrade(t: Trade): FormValues {
  return {
    id: t.id,
    status: t.exitAt ? 'closed' : 'open',
    symbol: t.symbol,
    side: t.side,
    entryAt: t.entryAt,
    exitAt: t.exitAt ?? '',
    entryPrice: text(t.entryPrice),
    exitPrice: text(t.exitPrice),
    leverage: text(t.leverage),
    sizeMode: t.sizeMode,
    size: text(t.size),
    fee: t.fee ? text(t.fee) : '',
    funding: t.funding ? text(t.funding) : '',
    pnlManual: text(t.pnlManual),
    setups: t.setups,
    emotions: t.emotions,
    mistakes: t.mistakes,
    followedRules: t.followedRules,
    reason: t.reason,
    review: t.review,
    lesson: t.lesson,
    images: t.images,
  }
}

export function tradeFromForm(v: FormValues, existing?: Trade): Trade {
  const closed = v.status === 'closed'
  const n = (s: string) => {
    const x = parseNum(s)
    return x === null || Number.isNaN(x) ? null : x
  }
  const now = new Date().toISOString()
  return {
    kind: 'trade',
    id: v.id,
    symbol: v.symbol.trim().toUpperCase(),
    side: v.side,
    entryAt: v.entryAt,
    exitAt: closed ? v.exitAt || null : null,
    entryPrice: n(v.entryPrice),
    exitPrice: closed ? n(v.exitPrice) : null,
    leverage: n(v.leverage) ?? 1,
    sizeMode: v.sizeMode,
    size: n(v.size),
    fee: Math.abs(n(v.fee) ?? 0),
    funding: n(v.funding) ?? 0,
    pnlManual: closed ? n(v.pnlManual) : null,
    setups: v.setups,
    emotions: v.emotions,
    mistakes: v.mistakes,
    followedRules: v.followedRules,
    reason: v.reason,
    review: v.review,
    lesson: v.lesson,
    images: v.images,
    createdAt: existing?.createdAt ?? now,
    updatedAt: existing?.updatedAt ?? now,
  }
}

export function validate(v: FormValues): FormErrors {
  const e: FormErrors = {}
  if (!v.symbol.trim()) e.symbol = '종목을 입력해 주세요 (예: BTCUSDT)'
  if (!v.entryAt) e.entryAt = '진입 시각을 골라 주세요'

  // 보유 중일 때는 화면에 없는 청산 칸을 검사하지 않는다
  const closedOnly = v.status === 'closed' ? (['exitPrice', 'fee', 'funding', 'pnlManual'] as const) : []
  for (const k of ['entryPrice', 'size', 'leverage', ...closedOnly] as const) {
    if (Number.isNaN(parseNum(v[k]))) e[k] = '숫자만 입력해 주세요'
  }
  for (const k of ['entryPrice', 'size', ...(v.status === 'closed' ? (['exitPrice'] as const) : [])] as const) {
    const x = parseNum(v[k])
    if (!e[k] && x !== null && x <= 0) e[k] = '0보다 큰 값을 입력해 주세요'
  }
  const lev = parseNum(v.leverage)
  if (!e.leverage && (lev === null || lev < 1 || lev > 1000)) e.leverage = '1에서 1000 사이로 입력해 주세요'

  if (v.status === 'closed') {
    if (!v.exitAt) e.exitAt = '청산 시각을 골라 주세요'
    else if (v.entryAt && v.exitAt < v.entryAt) e.exitAt = '청산 시각이 진입보다 빨라요'
    // 거래소 실현손익을 직접 적으면 가격·크기는 없어도 된다
    if (parseNum(v.pnlManual) === null) {
      const need = '손익 계산에 필요해요. 또는 아래 실현손익을 직접 입력해 주세요'
      for (const k of ['entryPrice', 'exitPrice', 'size'] as const) if (!e[k] && !v[k].trim()) e[k] = need
    }
  }
  return e
}

/** 임시 저장 뒤에 원본이 바뀌었을 때: 직접 고치지 않은 칸은 최신 값으로 바꾼다 */
export function rebaseForm(draft: FormValues, base: FormValues, latest: FormValues): FormValues {
  const out = { ...draft } as Record<string, unknown>
  for (const key of Object.keys(latest) as (keyof FormValues)[]) {
    if (JSON.stringify(draft[key]) === JSON.stringify(base[key])) out[key] = latest[key]
  }
  return out as unknown as FormValues
}

/**
 * 되살린 임시 저장을 저장할 때 비교할 기준. 직접 고친 칸은 고치기 시작할 때의 값을 남겨야,
 * 그 사이 다른 곳에서 바뀐 것을 저장 단계에서 알아채고 보관할 수 있다.
 */
export function rebaseOrigin(draft: FormValues, base: Trade, latest: Trade): Trade {
  const before = formFromTrade(base)
  const out = { ...latest } as unknown as Record<string, unknown>
  for (const key of Object.keys(before) as (keyof FormValues)[]) {
    if (JSON.stringify(draft[key]) === JSON.stringify(before[key])) continue
    const fields: (keyof Trade)[] = ['status', 'exitAt', 'exitPrice', 'pnlManual'].includes(key)
      ? ['exitAt', 'exitPrice', 'pnlManual']
      : key === 'size' || key === 'sizeMode'
        ? ['sizeMode', 'size']
        : [key as keyof Trade]
    for (const f of fields) out[f] = base[f]
  }
  return out as unknown as Trade
}
