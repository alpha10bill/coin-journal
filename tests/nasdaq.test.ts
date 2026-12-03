import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { openJournalDB, putLocal } from '../src/data/db.ts'
import { syncOnce } from '../src/data/sync.ts'
import { DEFAULT_MNQ_FEE, margin, netPnl, points, roe, unitOf } from '../src/lib/calc.ts'
import { emptyForm, formFromTrade, switchMarket, tradeFromForm, validate } from '../src/lib/form.ts'
import { merge3 } from '../src/lib/merge.ts'
import { isRecordPath, normalizeRecord, pathFor, serialize } from '../src/lib/records.ts'
import { dimensions, summarize } from '../src/lib/stats.ts'
import { DEFAULT_SETTINGS, type Trade } from '../src/lib/types.ts'
import { FakeRemote, trade } from './helpers.ts'

const mnq = (patch: Partial<Trade> = {}) =>
  trade({
    id: 'nq-test',
    market: 'nasdaq',
    pointValue: 2,
    symbol: 'MNQ',
    sizeMode: 'qty',
    size: 2,
    leverage: 1,
    entryPrice: 21000,
    exitPrice: 21025,
    fee: 2.4,
    ...patch,
  })

const form = (patch = {}) => ({
  ...switchMarket(emptyForm(), 'nasdaq'),
  entryAt: '2026-12-01T23:30',
  exitAt: '2026-12-02T00:10',
  entryPrice: '21,000',
  exitPrice: '21025',
  size: '2',
  ...patch,
})

describe('나스닥 MNQ', () => {
  it('포인트 × 계약 수 × $2에서 수수료를 뺀다', () => {
    expect(netPnl(mnq())).toBe(97.6) // 25pt × 2계약 × $2 − 2.4
    expect(points(mnq())).toBe(25)
    expect(netPnl(mnq({ side: 'short' }))).toBe(-102.4)
    expect(points(mnq({ side: 'short' }))).toBe(-25)
  })
  it('증거금과 수익률은 계산하지 않는다', () => {
    expect(margin(mnq())).toBeNull()
    expect(roe(mnq())).toBeNull()
  })
  it('수수료 칸을 비우면 계약당 금액으로 채우고, 적으면 그 값을 쓴다', () => {
    expect(tradeFromForm(form(), undefined, 1.2).fee).toBe(2.4)
    expect(tradeFromForm(form({ fee: '3' }), undefined, 1.2).fee).toBe(3)
    expect(tradeFromForm(form({ fee: '0' }), undefined, 1.2).fee).toBe(0)
    expect(tradeFromForm(form({ status: 'open' }), undefined, 1.2).fee).toBe(0)
  })
  it('기본 수수료는 1계약 왕복 $1.17이다', () => {
    expect(tradeFromForm(form({ size: '1' }), undefined, DEFAULT_MNQ_FEE).fee).toBe(1.17)
    expect(tradeFromForm(form({ size: '3' }), undefined, DEFAULT_MNQ_FEE).fee).toBe(3.51)
  })
  it('설정 수수료가 바뀌어도 저장한 매매는 수정할 때 그대로다', () => {
    for (const fee of [2.4, 0]) {
      const t = mnq({ fee })
      expect(tradeFromForm(formFromTrade(t), t, 9)).toEqual(t)
    }
  })
  it('계약 수는 정수여야 하고 레버리지는 묻지 않는다', () => {
    expect(validate(form({ leverage: '' }))).toEqual({})
    expect(validate(form({ size: '1.5' })).size).toBeTruthy()
  })
  it('코인 기록에는 나스닥 항목이 생기지 않는다', () => {
    const t = trade()
    expect(serialize(normalizeRecord(t)!)).toBe(serialize(t))
    expect(tradeFromForm(formFromTrade(t), t)).not.toHaveProperty('market')
    expect(serialize(normalizeRecord(DEFAULT_SETTINGS)!)).not.toContain('mnqFee')
  })
  it('저장소를 거쳐도 나스닥 항목이 남는다', () => {
    expect(normalizeRecord(JSON.parse(serialize(mnq())))).toMatchObject({ market: 'nasdaq', pointValue: 2 })
    expect(normalizeRecord({ ...DEFAULT_SETTINGS, mnqFee: 1.2 })).toMatchObject({ mnqFee: 1.2 })
  })
  it('코인으로 바꿔 저장하면 나스닥 항목이 지워진다', () => {
    const base = mnq()
    const toCrypto = tradeFromForm({ ...formFromTrade(base), market: 'crypto', leverage: '10' }, base)
    const { merged } = merge3(base, toCrypto, { ...base, review: '다른 기기' }, 'ours')
    expect(merged).not.toHaveProperty('market')
    expect(merged).not.toHaveProperty('pointValue')
    expect(merged.review).toBe('다른 기기')
  })
  it('섞어 보면 USD로 합산하고, 레버리지 분석에서는 뺀다', () => {
    const list = [trade(), mnq()]
    expect(unitOf(list)).toBe('USD')
    expect(unitOf([trade()])).toBe('USDT')
    expect(summarize(list).net).toBe(197.6)
    expect(dimensions.find((d) => d.id === 'leverage')!.keys(mnq())).toEqual([])
  })
})

describe('나스닥 저장 위치', () => {
  it('별도 폴더에 저장해 이전 버전 앱이 건드리지 못하게 한다', () => {
    expect(pathFor(mnq())).toBe('nasdaq/nq-test.json')
    expect(pathFor(trade({ id: 'abc' }))).toBe('trades/abc.json')
    expect(isRecordPath('nasdaq/nq-test.json')).toBe(true)
    expect(tradeFromForm(form()).id.startsWith('nq-')).toBe(true)
    expect(tradeFromForm(switchMarket(form(), 'crypto')).id.startsWith('nq-')).toBe(false)
  })
  it('이전 버전 탭이 만든 잘못된 사본은 읽지도 올리지도 않는다', async () => {
    expect(isRecordPath('trades/nq-test.json')).toBe(false)
    expect(isRecordPath('nasdaq/abc.json')).toBe(false)
    const remote = new FakeRemote()
    const db = await openJournalDB('nq-stray')
    await db.put('records', { path: 'trades/nq-test.json', data: mnq(), dirty: true, remoteSha: null, rev: 1 })
    await syncOnce(db, remote, 'me/data')
    expect(remote.files().has('trades/nq-test.json')).toBe(false)
  })
  it('다른 기기로 동기화된다', async () => {
    const remote = new FakeRemote()
    const a = await openJournalDB('nq-a')
    const b = await openJournalDB('nq-b')
    await putLocal(a, mnq())
    await syncOnce(a, remote, 'me/data')
    await syncOnce(b, remote, 'me/data')
    expect(remote.files().has('nasdaq/nq-test.json')).toBe(true)
    expect((await b.get('records', 'nasdaq/nq-test.json'))!.data).toMatchObject({ market: 'nasdaq', fee: 2.4 })
  })
})
