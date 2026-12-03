import { holdingMinutes, isClosed, isNasdaq, netPnl, roe, tradeDate } from './calc.ts'
import { parseLocal, WEEKDAYS } from './date.ts'
import type { Trade } from './types.ts'

export interface Summary {
  count: number
  wins: number
  losses: number
  evens: number
  net: number
  grossProfit: number
  grossLoss: number
  winRate: number | null
  profitFactor: number | null
  avgWin: number | null
  avgLoss: number | null
  payoff: number | null
  expectancy: number | null
  avgRoe: number | null
  maxDrawdown: number
  fees: number
  funding: number
  maxWinStreak: number
  maxLossStreak: number
  best: Trade | null
  worst: Trade | null
}

/** 청산된 매매를 청산 시각 순으로 */
export function closedSorted(trades: Trade[]): Trade[] {
  return trades
    .filter(isClosed)
    .sort((a, b) => a.exitAt!.localeCompare(b.exitAt!) || a.createdAt.localeCompare(b.createdAt))
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null)

export function summarize(trades: Trade[]): Summary {
  const closed = closedSorted(trades)
  const wins: number[] = []
  const losses: number[] = []
  const roes: number[] = []
  let net = 0
  let peak = 0
  let maxDrawdown = 0
  let winStreak = 0
  let lossStreak = 0
  let maxWinStreak = 0
  let maxLossStreak = 0
  let fees = 0
  let funding = 0
  let best: Trade | null = null
  let worst: Trade | null = null

  for (const t of closed) {
    const p = netPnl(t)!
    net += p
    fees += t.fee
    funding += t.funding
    peak = Math.max(peak, net)
    maxDrawdown = Math.max(maxDrawdown, peak - net)
    if (p > 0) {
      wins.push(p)
      winStreak += 1
      lossStreak = 0
    } else if (p < 0) {
      losses.push(p)
      lossStreak += 1
      winStreak = 0
    } else {
      winStreak = 0
      lossStreak = 0
    }
    maxWinStreak = Math.max(maxWinStreak, winStreak)
    maxLossStreak = Math.max(maxLossStreak, lossStreak)
    const r = roe(t)
    if (r !== null) roes.push(r)
    if (p > 0 && (!best || p > netPnl(best)!)) best = t
    if (p < 0 && (!worst || p < netPnl(worst)!)) worst = t
  }

  const grossProfit = wins.reduce((s, x) => s + x, 0)
  const grossLoss = -losses.reduce((s, x) => s + x, 0)
  const decided = wins.length + losses.length
  const avgWin = mean(wins)
  const avgLoss = mean(losses)

  return {
    count: closed.length,
    wins: wins.length,
    losses: losses.length,
    evens: closed.length - decided,
    net,
    grossProfit,
    grossLoss,
    winRate: decided ? (wins.length / decided) * 100 : null,
    profitFactor: grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? Infinity : null,
    avgWin,
    avgLoss,
    payoff: avgWin !== null && avgLoss !== null ? avgWin / -avgLoss : null,
    expectancy: closed.length ? net / closed.length : null,
    avgRoe: mean(roes),
    maxDrawdown,
    fees,
    funding,
    maxWinStreak,
    maxLossStreak,
    best,
    worst,
  }
}

export interface DayPoint {
  date: string
  pnl: number
  cumulative: number
  count: number
}

export function dailySeries(trades: Trade[]): DayPoint[] {
  const byDay = new Map<string, { pnl: number; count: number }>()
  for (const t of closedSorted(trades)) {
    const key = tradeDate(t)
    const d = byDay.get(key) ?? { pnl: 0, count: 0 }
    d.pnl += netPnl(t)!
    d.count += 1
    byDay.set(key, d)
  }
  let cumulative = 0
  return [...byDay.keys()].sort().map((date) => {
    const d = byDay.get(date)!
    cumulative += d.pnl
    return { date, pnl: d.pnl, count: d.count, cumulative }
  })
}

export interface Group {
  key: string
  summary: Summary
}

/** keysOf가 여러 값을 주면(태그) 매매가 각 그룹에 모두 포함된다 */
export function groupBy(trades: Trade[], keysOf: (t: Trade) => string[], order?: string[]): Group[] {
  const map = new Map<string, Trade[]>()
  for (const t of closedSorted(trades)) {
    for (const k of new Set(keysOf(t))) {
      const list = map.get(k)
      if (list) list.push(t)
      else map.set(k, [t])
    }
  }
  const groups = [...map].map(([key, list]) => ({ key, summary: summarize(list) }))
  if (order) return groups.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key))
  return groups.sort((a, b) => b.summary.net - a.summary.net)
}

const NONE = '태그 없음'
const HOURS = ['00–04시', '04–08시', '08–12시', '12–16시', '16–20시', '20–24시']
const HOLD = ['15분 이내', '15분–1시간', '1–4시간', '4–24시간', '1일 이상']
const LEV = ['1–5배', '6–10배', '11–25배', '26–50배', '51배 이상']

export const dimensions: { id: string; label: string; keys: (t: Trade) => string[]; order?: string[] }[] = [
  { id: 'setup', label: '셋업', keys: (t) => (t.setups.length ? t.setups : [NONE]) },
  { id: 'emotion', label: '심리', keys: (t) => (t.emotions.length ? t.emotions : [NONE]) },
  { id: 'mistake', label: '실수', keys: (t) => (t.mistakes.length ? t.mistakes : ['실수 없음']) },
  {
    id: 'rules',
    label: '원칙 준수',
    keys: (t) => [t.followedRules === null ? '미체크' : t.followedRules ? '지킴' : '어김'],
    order: ['지킴', '어김', '미체크'],
  },
  { id: 'market', label: '시장', keys: (t) => [isNasdaq(t) ? '나스닥' : '코인'], order: ['코인', '나스닥'] },
  { id: 'symbol', label: '종목', keys: (t) => [t.symbol || '미입력'] },
  { id: 'side', label: '방향', keys: (t) => [t.side === 'long' ? '롱' : '숏'], order: ['롱', '숏'] },
  {
    id: 'weekday',
    label: '진입 요일',
    keys: (t) => [WEEKDAYS[parseLocal(t.entryAt).getDay()] + '요일'],
    order: ['월', '화', '수', '목', '금', '토', '일'].map((d) => d + '요일'),
  },
  { id: 'hour', label: '진입 시간대', keys: (t) => [HOURS[Math.floor(parseLocal(t.entryAt).getHours() / 4)]], order: HOURS },
  {
    id: 'holding',
    label: '보유 시간',
    keys: (t) => {
      const m = holdingMinutes(t)
      if (m === null) return []
      return [HOLD[m <= 15 ? 0 : m <= 60 ? 1 : m <= 240 ? 2 : m <= 1440 ? 3 : 4]]
    },
    order: HOLD,
  },
  {
    id: 'leverage',
    label: '레버리지',
    keys: (t) => isNasdaq(t) ? [] : [LEV[t.leverage <= 5 ? 0 : t.leverage <= 10 ? 1 : t.leverage <= 25 ? 2 : t.leverage <= 50 ? 3 : 4]],
    order: LEV,
  },
]

/** 각 매매의 진입 시점까지 청산이 끝난 직전 매매를 n개까지 (오래된 것부터) */
function closedBefore(closed: Trade[], n: number): (t: Trade) => Trade[] {
  const exits = closed.map((c) => parseLocal(c.exitAt!).getTime())
  return (t) => {
    const entry = parseLocal(t.entryAt).getTime()
    let lo = 0
    let hi = exits.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (exits[mid] <= entry) lo = mid + 1
      else hi = mid
    }
    const out: Trade[] = []
    for (let i = lo - 1; i >= 0 && out.length < n; i--) if (closed[i].id !== t.id) out.unshift(closed[i])
    return out
  }
}

/** 직전 청산이 손실이고 60분 안에 다시 진입한 매매 */
export function revengeEntries(trades: Trade[]): Trade[] {
  const closed = closedSorted(trades)
  const before = closedBefore(closed, 1)
  return closed.filter((t) => {
    const [last] = before(t)
    return !!last && netPnl(last)! < 0 && parseLocal(t.entryAt).getTime() - parseLocal(last.exitAt!).getTime() <= 60 * 60000
  })
}

/** 진입 시점까지 직전 청산 2건 이상이 연속 손실이었던 매매 */
export function afterLossStreak(trades: Trade[], streak = 2): Trade[] {
  const closed = closedSorted(trades)
  const before = closedBefore(closed, streak)
  return closed.filter((t) => {
    const prev = before(t)
    return prev.length === streak && prev.every((c) => netPnl(c)! < 0)
  })
}

export interface Insight {
  tone: 'good' | 'bad' | 'info'
  title: string
  detail: string
  sample: number
}

/** 패턴이라고 말하기 위한 최소 건수 */
export const MIN_SAMPLE = 5

export function insights(trades: Trade[], fmt: (n: number) => string, unit = 'USDT'): Insight[] {
  const out: Insight[] = []
  const closed = closedSorted(trades)
  if (closed.length < MIN_SAMPLE) return out
  const total = summarize(closed)
  // 평균 손익의 10%도 안 되는 차이는 본전 수준으로 보고 말하지 않는다
  const bigLoss = (s: Summary) => s.net < 0 && s.expectancy! <= -0.1 * Math.abs(total.avgLoss ?? 0)
  const bigWin = (s: Summary) => s.net > 0 && s.expectancy! >= 0.1 * (total.avgWin ?? 0)

  const pick = (dimId: string, exclude: string[]) => {
    const dim = dimensions.find((d) => d.id === dimId)!
    return groupBy(closed, dim.keys).filter((g) => g.summary.count >= MIN_SAMPLE && !exclude.includes(g.key))
  }
  const add = (toneName: Insight['tone'], title: string, s: Summary) =>
    out.push({
      tone: toneName,
      title,
      detail: `승률 ${s.winRate === null ? '–' : s.winRate.toFixed(0) + '%'} · 합계 ${fmt(s.net)} ${unit}`,
      sample: s.count,
    })

  // '가장'은 비교할 대상이 둘 이상일 때만 쓴다
  const setups = pick('setup', [NONE])
  const best = setups[0]
  if (best && bigWin(best.summary)) {
    add('good', setups.length > 1 ? `합계 수익이 가장 큰 셋업은 '${best.key}'` : `'${best.key}' 셋업은 수익이 나고 있어요`, best.summary)
  }
  const worstSetup = setups.at(-1)
  if (worstSetup && bigLoss(worstSetup.summary)) add('bad', `'${worstSetup.key}' 셋업의 합계가 마이너스예요`, worstSetup.summary)

  const mistakes = pick('mistake', ['실수 없음'])
  const mistake = mistakes.at(-1)
  if (mistake && bigLoss(mistake.summary)) {
    add('bad', mistakes.length > 1 ? `손실 합계가 가장 큰 실수는 '${mistake.key}'` : `'${mistake.key}' 매매의 합계가 마이너스예요`, mistake.summary)
  }

  const emotion = pick('emotion', [NONE]).at(-1)
  if (emotion && bigLoss(emotion.summary)) add('bad', `'${emotion.key}' 상태 매매의 합계가 마이너스예요`, emotion.summary)

  /** 두 묶음의 매매당 평균을 나란히 보여준다. 표본은 적은 쪽 기준 */
  const versus = (toneName: Insight['tone'], title: string, aName: string, a: Summary, bName: string, b: Summary) =>
    out.push({
      tone: toneName,
      title,
      detail: `매매당 평균: ${aName} ${fmt(a.expectancy!)} (${a.count}건) · ${bName} ${fmt(b.expectancy!)} (${b.count}건)`,
      sample: Math.min(a.count, b.count),
    })

  const kept = closed.filter((t) => t.followedRules === true)
  const broke = closed.filter((t) => t.followedRules === false)
  if (kept.length >= MIN_SAMPLE && broke.length >= MIN_SAMPLE) {
    versus('info', '원칙을 지켰을 때와 어겼을 때', '지킴', summarize(kept), '어김', summarize(broke))
  }

  const compare = (list: Trade[], title: string, name: string) => {
    const ids = new Set(list.map((t) => t.id))
    const rest = closed.filter((t) => !ids.has(t.id))
    if (list.length < MIN_SAMPLE || rest.length < MIN_SAMPLE) return
    const a = summarize(list)
    const b = summarize(rest)
    if (bigLoss(a) && a.expectancy! < b.expectancy!) versus('bad', title, name, a, '그 외', b)
  }
  compare(revengeEntries(closed), '손실 직후 1시간 안에 다시 들어간 매매가 더 나빠요', '재진입')
  compare(afterLossStreak(closed), '2연패 뒤의 매매가 더 나빠요', '2연패 뒤')

  const hours = pick('hour', [])
  const worstHour = hours.at(-1)
  if (hours.length > 1 && worstHour && bigLoss(worstHour.summary)) add('bad', `${worstHour.key} 진입의 합계가 가장 낮아요`, worstHour.summary)

  return out
}
