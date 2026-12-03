import { useState } from 'react'
import { isClosed, isReviewed, netPnl, tradeDate } from '../lib/calc.ts'
import { formatDateLong } from '../lib/date.ts'
import { fmtSigned, tone } from '../lib/format.ts'
import { useStore } from '../data/store.ts'
import type { Trade } from '../lib/types.ts'
import { Empty, PageHeader, Segmented } from '../ui/common.tsx'
import { useMarket } from '../ui/market.tsx'
import { TradeCard, TradeRow } from '../ui/TradeRow.tsx'

const initial = { q: '', side: 'all', result: 'all', tag: 'all', review: 'all' }
// 상세 화면에 다녀와도 필터가 유지되게 밖에 둔다
let remembered = initial
let visibleIds: string[] = []
let rememberedPages = 1
let rememberedScroll = 0

type View = 'list' | 'chart'
const VIEW_KEY = 'coin-journal.trades-view'
// 차트 보기는 이미지를 불러오므로 한 번에 적게 보여준다
const PAGE_SIZE = { list: 100, chart: 24 }

function readView(): View {
  try {
    return localStorage.getItem(VIEW_KEY) === 'chart' ? 'chart' : 'list'
  } catch {
    return 'list'
  }
}

export const tradesScroll = () => rememberedScroll

export function showPendingReviews() {
  remembered = { ...initial, review: 'todo' }
  rememberedPages = 1
  rememberedScroll = 0
}

/** 상세 화면의 이전/다음 이동 순서 */
export function neighbors(id: string, all: Trade[]) {
  const alive = new Set(all.map((t) => t.id))
  let ids = visibleIds.filter((x) => alive.has(x))
  if (!ids.includes(id)) ids = all.map((t) => t.id)
  const i = ids.indexOf(id)
  return { newer: i > 0 ? ids[i - 1] : null, older: i >= 0 && i < ids.length - 1 ? ids[i + 1] : null }
}

function matches(t: Trade, f: typeof initial): boolean {
  const q = f.q.trim().toLowerCase()
  if (q && ![t.symbol, t.reason, t.review, t.lesson].join('\n').toLowerCase().includes(q)) return false
  if (f.side !== 'all' && t.side !== f.side) return false
  const p = netPnl(t)
  if (f.result === 'win' && !(p !== null && p > 0)) return false
  if (f.result === 'loss' && !(p !== null && p < 0)) return false
  if (f.result === 'open' && p !== null) return false
  if (f.tag !== 'all' && ![...t.setups, ...t.emotions, ...t.mistakes].includes(f.tag)) return false
  if (f.review === 'todo' && (isReviewed(t) || !isClosed(t))) return false
  return true
}

export function Trades() {
  const { trades: all } = useStore()
  const { trades, picker, unit } = useMarket(all)
  const [f, setF] = useState(remembered)
  const [pages, setPagesState] = useState(rememberedPages)
  const setPages = (n: number) => setPagesState((rememberedPages = n))
  const [view, setViewState] = useState(readView)
  const limit = pages * PAGE_SIZE[view]
  const setView = (next: View) => {
    setViewState(next)
    setPages(1)
    try {
      localStorage.setItem(VIEW_KEY, next)
    } catch {
      /* 이번 화면에서만 유지 */
    }
  }
  const update = (patch: Partial<typeof initial>) => {
    remembered = { ...f, ...patch }
    setF(remembered)
    setPages(1)
  }
  const filtered = trades.filter((t) => matches(t, f))
  visibleIds = filtered.map((t) => t.id)
  const tags = [...new Set(trades.flatMap((t) => [...t.setups, ...t.emotions, ...t.mistakes]))].sort()
  const todo = trades.filter((t) => isClosed(t) && !isReviewed(t)).length
  const filtering = JSON.stringify(f) !== JSON.stringify(initial)

  const groups = new Map<string, Trade[]>()
  for (const t of filtered.slice(0, limit)) {
    const key = tradeDate(t)
    groups.set(key, [...(groups.get(key) ?? []), t])
  }
  const dayTotal = (key: string) =>
    filtered.filter((t) => tradeDate(t) === key).reduce((s, t) => s + (netPnl(t) ?? 0), 0)

  return (
    // 상세로 넘어가기 직전의 스크롤 위치를 기억한다
    <div className="page" onClickCapture={() => (rememberedScroll = window.scrollY)}>
      <PageHeader title="매매" sub={`${trades.length}건 · 복기 대기 ${todo}건`}>
        <Segmented
          label="보기"
          value={view}
          onChange={setView}
          options={[
            { value: 'list', label: '목록' },
            { value: 'chart', label: '차트' },
          ]}
        />
        <a className="btn primary" href="#/new">
          매매 기록하기
        </a>
      </PageHeader>

      {picker}

      {all.length === 0 ? (
        <Empty title="아직 기록한 매매가 없어요" detail="첫 매매를 기록하면 여기에 날짜별로 쌓여요.">
          <a className="btn primary" href="#/new">
            첫 매매 기록하기
          </a>
        </Empty>
      ) : (
        <>
          <div className="filters">
            <input type="search" aria-label="종목·메모 검색" placeholder="종목·메모 검색" value={f.q} onChange={(e) => update({ q: e.target.value })} />
            <select aria-label="방향" value={f.side} onChange={(e) => update({ side: e.target.value })}>
              <option value="all">롱·숏 전체</option>
              <option value="long">롱</option>
              <option value="short">숏</option>
            </select>
            <select aria-label="결과" value={f.result} onChange={(e) => update({ result: e.target.value })}>
              <option value="all">결과 전체</option>
              <option value="win">수익</option>
              <option value="loss">손실</option>
              <option value="open">보유 중</option>
            </select>
            <select aria-label="태그" value={f.tag} onChange={(e) => update({ tag: e.target.value })}>
              <option value="all">태그 전체</option>
              {tags.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
            <select aria-label="복기 상태" value={f.review} onChange={(e) => update({ review: e.target.value })}>
              <option value="all">복기 전체</option>
              <option value="todo">복기 대기만</option>
            </select>
          </div>

          {trades.length === 0 ? (
            <Empty title="이 시장에는 기록한 매매가 없어요" detail="위에서 다른 시장을 골라 보세요." />
          ) : filtered.length === 0 ? (
            <Empty title="조건에 맞는 매매가 없어요">
              <button type="button" className="btn" onClick={() => update(initial)}>
                필터 지우기
              </button>
            </Empty>
          ) : (
            <>
              {filtering && (
                <p className="muted">
                  {filtered.length}건 · 합계{' '}
                  <b className={tone(filtered.reduce((s, t) => s + (netPnl(t) ?? 0), 0))}>
                    {fmtSigned(filtered.reduce((s, t) => s + (netPnl(t) ?? 0), 0))} {unit}
                  </b>
                </p>
              )}
              {view === 'chart' ? (
                <ul className="gallery">
                  {filtered.slice(0, limit).map((t) => (
                    <li key={t.id}>
                      <TradeCard trade={t} />
                    </li>
                  ))}
                </ul>
              ) : (
                [...groups].map(([date, list]) => (
                <section key={date} className="card list-card">
                  <a className="day-head" href={`#/day/${date}`}>
                    <span>{formatDateLong(date)}</span>
                    <span className={tone(dayTotal(date))}>{fmtSigned(dayTotal(date))}</span>
                  </a>
                  {list.map((t) => (
                    <TradeRow key={t.id} trade={t} />
                  ))}
                </section>
                ))
              )}
              {filtered.length > limit && (
                <button type="button" className="btn wide" onClick={() => setPages(pages + 1)}>
                  더 보기
                </button>
              )}
            </>
          )}
        </>
      )}
    </div>
  )
}
