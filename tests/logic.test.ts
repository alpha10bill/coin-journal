import { describe, expect, it } from 'vitest'
import { parseBackup } from '../src/data/backup.ts'
import { gitBlobSha } from '../src/data/bytes.ts'
import { isReviewed, margin, netPnl, quantity, reviewLabel, roe, tradeDate } from '../src/lib/calc.ts'
import { rangeFor } from '../src/lib/date.ts'
import { emptyForm, formFromTrade, parseNum, rebaseForm, rebaseOrigin, tradeFromForm, validate } from '../src/lib/form.ts'
import { merge3 } from '../src/lib/merge.ts'
import { fmtSigned } from '../src/lib/format.ts'
import { normalizeRecord, serialize } from '../src/lib/records.ts'
import { afterLossStreak, dailySeries, dimensions, groupBy, insights, revengeEntries, summarize } from '../src/lib/stats.ts'
import { trade } from './helpers.ts'

const manual = (pnl: number, hour: number, patch = {}) =>
  trade({
    pnlManual: pnl,
    entryAt: `2026-03-02T${String(hour).padStart(2, '0')}:00`,
    exitAt: `2026-03-02T${String(hour).padStart(2, '0')}:30`,
    ...patch,
  })

describe('손익 계산', () => {
  it('롱: 증거금×레버리지로 수량을 구하고 수수료·펀딩을 반영한다', () => {
    const t = trade({ fee: 2, funding: -1 })
    expect(quantity(t)).toBe(10)
    expect(netPnl(t)).toBe(97)
    expect(roe(t)).toBe(97)
  })
  it('숏은 방향이 반대다', () => {
    expect(netPnl(trade({ side: 'short' }))).toBe(-100)
  })
  it('수량 기준이면 증거금을 거꾸로 구한다', () => {
    const t = trade({ sizeMode: 'qty', size: 2, leverage: 4 })
    expect(margin(t)).toBe(50)
    expect(netPnl(t)).toBe(20)
  })
  it('실현손익을 직접 적으면 그 값을 쓴다', () => {
    expect(netPnl(trade({ pnlManual: -7, fee: 3 }))).toBe(-7)
  })
  it('오차 수준의 값은 본전으로 본다', () => {
    expect(netPnl(trade({ exitPrice: 100.1, fee: 1 }))! === 0).toBe(true)
  })
  it('새 기록의 진입 시각은 직접 골라야 한다', () => {
    expect(validate({ ...emptyForm(), symbol: 'BTC', pnlManual: '1' }).entryAt).toBeTruthy()
  })
  it('보유 중이면 손익이 없고 날짜는 진입일이다', () => {
    const t = trade({ exitAt: null })
    expect(netPnl(t)).toBeNull()
    expect(tradeDate(t)).toBe('2026-03-02')
  })
})

describe('통계', () => {
  const list = [manual(100, 1), manual(-50, 3), manual(-50, 5), manual(30, 7)]
  it('요약', () => {
    const s = summarize(list)
    expect(s).toMatchObject({ count: 4, wins: 2, losses: 2, net: 30, winRate: 50, maxDrawdown: 100, maxLossStreak: 2 })
    expect(s.profitFactor).toBeCloseTo(1.3)
    expect(s.payoff).toBeCloseTo(1.3)
  })
  it('첫 거래부터 손실이면 0에서부터 낙폭을 잰다', () => {
    expect(summarize([manual(-40, 1)]).maxDrawdown).toBe(40)
  })
  it('일별 누적', () => {
    const next = manual(10, 1, { entryAt: '2026-03-03T01:00', exitAt: '2026-03-03T02:00' })
    expect(dailySeries([next, ...list]).map((d) => [d.date, d.pnl, d.cumulative])).toEqual([
      ['2026-03-02', 30, 30],
      ['2026-03-03', 10, 40],
    ])
  })
  it('태그가 여러 개면 각 그룹에 포함한다', () => {
    const g = groupBy([manual(10, 1, { setups: ['돌파', '눌림목'] })], dimensions[0].keys)
    expect(g.map((x) => x.key).sort()).toEqual(['눌림목', '돌파'])
  })
  it('손실 직후 재진입과 연패 뒤 매매를 찾는다', () => {
    const a = manual(-10, 1)
    const b = manual(-10, 2) // a 청산(01:30) 30분 뒤 진입
    const c = manual(5, 8)
    expect(revengeEntries([a, b, c]).map((t) => t.id)).toEqual([b.id])
    expect(afterLossStreak([a, b, c]).map((t) => t.id)).toEqual([c.id])
  })
  it('표본이 적으면 패턴을 말하지 않는다', () => {
    expect(insights([manual(1, 1)], String)).toEqual([])
    const many = [1, 3, 5, 7, 9].map((h) => manual(-10, h, { mistakes: ['추격 진입'] }))
    expect(insights(many, String).some((i) => i.title.includes('추격 진입'))).toBe(true)
  })
})

describe('입력 검증', () => {
  const base = { ...emptyForm(), entryAt: '2026-01-02T09:00', exitAt: '2026-01-02T10:00', symbol: 'btcusdt', entryPrice: '65,000', exitPrice: '66000', size: '100' }
  it('쉼표 있는 숫자를 읽고 종목은 대문자로', () => {
    expect(validate(base)).toEqual({})
    expect(tradeFromForm(base)).toMatchObject({ symbol: 'BTCUSDT', entryPrice: 65000 })
  })
  it('숫자가 아니면 막는다', () => {
    expect(parseNum('1e5')).toBeNaN()
    expect(validate({ ...base, entryPrice: 'abc' }).entryPrice).toBeTruthy()
  })
  it('실현손익만 있어도 저장할 수 있다', () => {
    expect(validate({ ...base, entryPrice: '', exitPrice: '', size: '', pnlManual: '-12.5' })).toEqual({})
  })
  it('청산 시각이 진입보다 빠르면 막는다', () => {
    expect(validate({ ...base, entryAt: '2026-01-02T10:00', exitAt: '2026-01-02T09:00' }).exitAt).toBeTruthy()
  })
  it('아주 작은 가격도 수정 화면에서 다시 읽힌다', () => {
    const t = trade({ entryPrice: 0.00000042, exitPrice: 0.0000005 })
    expect(validate(formFromTrade(t))).toEqual({})
    expect(tradeFromForm(formFromTrade(t), t)).toEqual(t)
  })
  it('보유 중이면 숨겨진 칸의 오류로 막지 않는다', () => {
    expect(validate({ ...base, status: 'open', exitPrice: '12a' })).toEqual({})
  })
  it('보유 중이면 청산 값을 저장하지 않는다', () => {
    expect(tradeFromForm({ ...base, status: 'open' })).toMatchObject({ exitAt: null, exitPrice: null })
  })
  it('수정 화면으로 갔다 와도 값이 같다', () => {
    const t = trade({ funding: -1.5, fee: 0.4 })
    expect(tradeFromForm(formFromTrade(t), t)).toEqual(t)
  })
})

describe('외부 데이터', () => {
  it('git과 같은 blob sha를 만든다', async () => {
    expect(await gitBlobSha('hello\n')).toBe('ce013625030ba8dba906f756967f9e9ca394464a')
  })
  it('직렬화는 키 순서와 무관하다', () => {
    const t = trade()
    const reversed = Object.fromEntries(Object.entries(t).reverse())
    expect(serialize(reversed as never)).toBe(serialize(t))
  })
  it('빠진 값은 채우고 위험한 경로는 버린다', () => {
    const r = normalizeRecord({ kind: 'trade', id: 'x', images: [{ path: '../../etc' }, { path: 'images/a.png' }] })
    expect(r).toMatchObject({ leverage: 1, setups: [], images: [{ path: 'images/a.png', caption: '' }] })
    expect(normalizeRecord({ kind: 'trade', id: '../x' })).toBeNull()
  })
  it('다른 파일은 백업으로 받지 않는다', () => {
    expect(() => parseBackup('{}')).toThrow()
    expect(() => parseBackup('nope')).toThrow()
  })
})

describe('표시', () => {
  it('0에 가까운 값에는 부호를 붙이지 않는다', () => {
    expect(fmtSigned(-0.001)).toBe('0.00')
    expect(fmtSigned(-1234.5)).toBe('−1,234.50')
  })
  it('기간 계산', () => {
    expect(rangeFor('7d', '2026-03-03')).toEqual({ from: '2026-02-25', to: '2026-03-03' })
  })
})

describe('병합', () => {
  it('폼에서 건드리지 않은 칸은 그 사이 바뀐 값을 지킨다', () => {
    const base = trade()
    const form = { ...base, symbol: 'ETHUSDT' }
    const latest = { ...base, review: '나중에 쓴 복기', updatedAt: '2026-04-01T00:00:00.000Z' }
    const { merged, clashed } = merge3(base, form, latest, 'ours')
    expect(merged).toMatchObject({ symbol: 'ETHUSDT', review: '나중에 쓴 복기' })
    expect(clashed).toBe(false)
  })
  it('청산 정보는 한 묶음으로 고른다', () => {
    const base = trade({ exitAt: null, exitPrice: null })
    const ours = { ...base, exitAt: '2026-03-02T12:00', exitPrice: 120 }
    const theirs = { ...base, exitAt: '2026-03-02T13:00', pnlManual: 5 }
    const { merged, clashed } = merge3(base, ours, theirs, 'theirs')
    expect(merged).toMatchObject({ exitAt: '2026-03-02T13:00', exitPrice: null, pnlManual: 5 })
    expect(clashed).toBe(true)
  })
  it('임시 저장을 되살릴 때 직접 고친 칸만 남긴다', () => {
    const base = formFromTrade(trade())
    const draft = { ...base, reason: '고치던 근거' }
    const latest = { ...base, review: '새 복기' }
    expect(rebaseForm(draft, base, latest)).toMatchObject({ reason: '고치던 근거', review: '새 복기' })
  })
})

describe('패턴 문구', () => {
  it('본전 수준의 손실은 패턴이라고 하지 않는다', () => {
    const list = [25, 25, -25, -25, -0.01].map((p, i) => manual(p, i * 2 + 1, { emotions: ['평온'] }))
    expect(insights(list, String).filter((i) => i.tone === 'bad' && i.title.includes('평온'))).toEqual([])
  })
})

describe('2차 리뷰: 병합과 임시 저장', () => {
  it('되살린 임시 저장이 더 새 글을 덮으면 겹침으로 알고, 이미지는 모두 남긴다', () => {
    const img = (n: string) => ({ path: `images/${n}.png`, caption: '' })
    const base = trade()
    const draft = { ...formFromTrade(base), review: '먼저 쓴 초안', images: [img('x')] }
    const latest = { ...base, review: '나중에 쓴 복기', images: [img('y')], updatedAt: '2026-04-01T00:00:00.000Z' }
    const values = rebaseForm(draft, formFromTrade(base), formFromTrade(latest))
    const origin = rebaseOrigin(draft, base, latest)
    const { merged, clashed } = merge3(origin, tradeFromForm(values, latest), latest, 'ours')
    expect(clashed).toBe(true)
    expect(merged.images.map((i) => i.path).sort()).toEqual(['images/x.png', 'images/y.png'])
  })
  it('다른 쪽이 지운 이미지라도 설명을 고쳤으면 남긴다', () => {
    const base = trade({ images: [{ path: 'images/a.png', caption: '' }] })
    const { merged } = merge3(base, { ...base, images: [{ path: 'images/a.png', caption: '설명' }] }, { ...base, images: [] }, 'theirs')
    expect(merged.images).toEqual([{ path: 'images/a.png', caption: '설명' }])
  })
})

describe('캡처 중심 복기', () => {
  it('캡처나 메모가 있으면 복기한 매매로 친다', () => {
    expect(isReviewed(trade())).toBe(false)
    expect(isReviewed(trade({ reason: '진입 전 근거만' }))).toBe(false)
    expect(isReviewed(trade({ images: [{ path: 'images/a.png', caption: '' }] }))).toBe(true)
    expect(isReviewed(trade({ review: '메모 한 줄' }))).toBe(true)
  })

  it('나눠 쓴 기록만 복기라고 부른다', () => {
    expect(reviewLabel(trade({ review: '한 줄' }))).toBe('메모')
    expect(reviewLabel(trade({ reason: '근거', review: '복기' }))).toBe('복기')
  })
})
