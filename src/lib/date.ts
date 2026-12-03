const pad = (n: number) => String(n).padStart(2, '0')

export const toDateKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const toLocalInput = (d: Date) => `${toDateKey(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`
export const todayKey = () => toDateKey(new Date())

/** 'YYYY-MM-DD' 또는 'YYYY-MM-DDTHH:mm' → 로컬 Date */
export function parseLocal(s: string): Date {
  const [date, time = '00:00'] = s.split('T')
  const [y, m, d] = date.split('-').map(Number)
  const [hh, mm] = time.split(':').map(Number)
  return new Date(y, m - 1, d, hh, mm)
}

export function addDays(key: string, n: number): string {
  const d = parseLocal(key)
  d.setDate(d.getDate() + n)
  return toDateKey(d)
}

export const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토']

export function formatDateLong(key: string): string {
  const d = parseLocal(key)
  return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 (${WEEKDAYS[d.getDay()]})`
}

export function formatDateShort(key: string): string {
  const d = parseLocal(key)
  return `${d.getMonth() + 1}.${d.getDate()}`
}

export const formatDateTime = (s: string) => (s ? s.replace('T', ' ').replace(/-/g, '.') : '–')

export function formatDuration(minutes: number): string {
  if (minutes < 60) return `${Math.round(minutes)}분`
  if (minutes < 60 * 24) {
    const h = Math.floor(minutes / 60)
    const m = Math.round(minutes % 60)
    return m ? `${h}시간 ${m}분` : `${h}시간`
  }
  const d = Math.floor(minutes / 1440)
  const h = Math.round((minutes % 1440) / 60)
  return h ? `${d}일 ${h}시간` : `${d}일`
}

export type PeriodKey = '7d' | '30d' | '90d' | 'month' | 'year' | 'all' | 'custom'

export interface Range {
  from: string | null
  to: string | null
}

export function rangeFor(period: PeriodKey, today = todayKey(), custom?: Range): Range {
  switch (period) {
    case '7d':
      return { from: addDays(today, -6), to: today }
    case '30d':
      return { from: addDays(today, -29), to: today }
    case '90d':
      return { from: addDays(today, -89), to: today }
    case 'month':
      return { from: today.slice(0, 8) + '01', to: today }
    case 'year':
      return { from: today.slice(0, 5) + '01-01', to: today }
    case 'custom':
      return custom ?? { from: null, to: null }
    default:
      return { from: null, to: null }
  }
}

export const inRange = (key: string, r: Range) => (!r.from || key >= r.from) && (!r.to || key <= r.to)
