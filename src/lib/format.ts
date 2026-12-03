const nf = (min: number, max: number) => new Intl.NumberFormat('en-US', { minimumFractionDigits: min, maximumFractionDigits: max })
const money = nf(2, 2)
const price = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 8 })

/** -0.001 처럼 반올림하면 0이 되는 값은 부호를 붙이지 않는다 */
const clean = (n: number, digits = 2) => (Math.abs(n) < 0.5 / 10 ** digits ? 0 : n)

export const fmtMoney = (n: number) => money.format(clean(n))
export function fmtSigned(n: number): string {
  const v = clean(n)
  return v > 0 ? `+${money.format(v)}` : v < 0 ? `−${money.format(-v)}` : money.format(0)
}
export function fmtPct(n: number | null, signed = false): string {
  if (n === null || !Number.isFinite(n)) return '–'
  const v = clean(n, 1)
  const body = `${Math.abs(v).toFixed(1)}%`
  if (v < 0) return `−${body}`
  return signed && v > 0 ? `+${body}` : body
}
export const fmtPoints = (n: number | null) => (n === null ? '–' : `${fmtSigned(n)}pt`)
export const fmtPrice = (n: number | null) => (n === null ? '–' : price.format(n))
export const fmtRatio = (n: number | null) => (n === null ? '–' : n === Infinity ? '∞' : n.toFixed(2))
export function fmtCompact(n: number): string {
  const a = Math.abs(n)
  const sign = n < 0 ? '−' : ''
  if (a >= 1_000_000) return `${sign}${+(a / 1_000_000).toFixed(1)}M`
  if (a >= 10_000) return `${sign}${+(a / 1000).toFixed(1)}K`
  if (a >= 100) return `${sign}${Math.round(a).toLocaleString('en-US')}`
  return `${sign}${+a.toFixed(1)}`
}
/** 차트 축: 0.25 같은 작은 눈금이 반올림돼 틀리게 보이지 않게 */
export const fmtTick = (n: number) => (Math.abs(n) < 100 ? `${n < 0 ? '−' : ''}${+Math.abs(n).toFixed(2)}` : fmtCompact(n))
export const tone = (n: number | null) => (n === null || clean(n) === 0 ? '' : n > 0 ? 'profit' : 'loss')
