import { useState } from 'react'
import { updateDay, useStore } from '../data/store.ts'
import { netPnl, tradeDate } from '../lib/calc.ts'
import { addDays, formatDateLong, todayKey, toDateKey, WEEKDAYS } from '../lib/date.ts'
import { fmtCompact, fmtSigned, tone } from '../lib/format.ts'
import { summarize } from '../lib/stats.ts'
import { AutoText, PageHeader } from '../ui/common.tsx'
import { Icon } from '../ui/Icon.tsx'
import { ImageAttach } from '../ui/Images.tsx'
import { useMarket } from '../ui/market.tsx'
import { navigate, usePrintRedirect } from '../ui/router.ts'
import { TradeRow } from '../ui/TradeRow.tsx'
import { errorMessage, toast } from '../ui/toast.ts'

function MemoSearch() {
  const { days } = useStore()
  const [q, setQ] = useState('')
  const needle = q.trim().toLowerCase()
  const found = needle
    ? Object.values(days)
        .filter((d) => d.text.toLowerCase().includes(needle))
        .sort((a, b) => b.id.localeCompare(a.id))
    : []
  return (
    <div className="memo-search">
      <input type="search" aria-label="일지 메모 검색" placeholder="지난 메모 검색" value={q} onChange={(e) => setQ(e.target.value)} />
      {needle && (
        <div className="card list-card">
          {found.length === 0 && <p className="muted pad">'{q.trim()}'이(가) 들어간 메모가 없어요.</p>}
          {found.slice(0, 30).map((d) => (
            <a key={d.id} className="trade-row" href={`#/day/${d.id}`}>
              <div className="trade-main">
                <strong>{formatDateLong(d.id)}</strong>
                <div className="hint ellipsis">{d.text.slice(Math.max(0, d.text.toLowerCase().indexOf(needle) - 20))}</div>
              </div>
            </a>
          ))}
        </div>
      )}
    </div>
  )
}

export function Calendar({ month }: { month: string }) {
  const { trades: all, days } = useStore()
  const { trades, picker, unit } = useMarket(all)
  const current = /^\d{4}-\d{2}$/.test(month) ? month : todayKey().slice(0, 7)
  const [y, m] = current.split('-').map(Number)
  const shift = (n: number) => toDateKey(new Date(y, m - 1 + n, 1)).slice(0, 7)
  const lead = new Date(y, m - 1, 1).getDay()
  const length = new Date(y, m, 0).getDate()
  const cells = [
    ...Array<null>(lead).fill(null),
    ...Array.from({ length }, (_, i) => `${current}-${String(i + 1).padStart(2, '0')}`),
  ]
  const monthTrades = trades.filter((t) => tradeDate(t).startsWith(current))
  const summary = summarize(monthTrades)

  return (
    <>
      <PageHeader title="일지" sub="날짜를 누르면 그날의 매매와 메모를 볼 수 있어요">
        <a className="btn" href={`#/day/${todayKey()}`}>
          오늘 일지 쓰기
        </a>
      </PageHeader>
      <MemoSearch />
      {picker}
      <section className="card">
        <div className="row between">
          <button type="button" className="icon-btn" aria-label="이전 달" title="이전 달" onClick={() => navigate(`/calendar/${shift(-1)}`, true)}>
            <Icon name="left" />
          </button>
          <div className="center-text">
            <h2>
              {y}년 {m}월
            </h2>
            <div className="muted">
              <b className={tone(summary.net)}>{fmtSigned(summary.net)} {unit}</b> · 청산 {summary.count}건
            </div>
          </div>
          <button type="button" className="icon-btn" aria-label="다음 달" title="다음 달" onClick={() => navigate(`/calendar/${shift(1)}`, true)}>
            <Icon name="right" />
          </button>
        </div>
        <div className="calendar">
          {WEEKDAYS.map((d) => (
            <div key={d} className="weekday">
              {d}
            </div>
          ))}
          {cells.map((date, i) => {
            if (!date) return <div key={`b${i}`} />
            const list = monthTrades.filter((t) => tradeDate(t) === date)
            const closed = list.filter((t) => netPnl(t) !== null)
            const pnl = closed.reduce((s, t) => s + netPnl(t)!, 0)
            const note = days[date]
            const hasNote = !!note && (note.text.trim() !== '' || note.images.length > 0)
            return (
              <a
                key={date}
                href={`#/day/${date}`}
                className={`day ${closed.length ? tone(pnl) + '-bg' : ''} ${date === todayKey() ? 'today' : ''}`}
                aria-label={`${formatDateLong(date)}${closed.length ? `, 손익 ${fmtSigned(pnl)}, ${closed.length}건` : ''}${hasNote ? ', 메모 있음' : ''}`}
              >
                <span className="num-day">
                  {Number(date.slice(8))}
                  {hasNote && <i className="note-dot" />}
                </span>
                {closed.length > 0 && (
                  <>
                    <span className={`day-pnl ${tone(pnl)}`}>
                      {pnl > 0 ? '+' : ''}
                      {fmtCompact(pnl)}
                    </span>
                    <span className="day-count">{closed.length}건</span>
                  </>
                )}
                {closed.length === 0 && list.length > 0 && <span className="day-count">보유 {list.length}</span>}
              </a>
            )
          })}
        </div>
      </section>
    </>
  )
}

export function Day({ date }: { date: string }) {
  const { trades: all, days } = useStore()
  const { trades, picker, unit } = useMarket(all)
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : todayKey()
  const list = trades.filter((t) => tradeDate(t) === valid)
  const summary = summarize(list)
  const note = days[valid]
  usePrintRedirect(`/report?type=day&date=${valid}`)

  return (
    <div className="page" key={valid}>
      <div className="row between wrap no-print">
        <a className="btn text" href={`#/calendar/${valid.slice(0, 7)}`}>
          <Icon name="left" size={16} /> 달력
        </a>
        <div className="row gap-s">
          <a className="icon-btn" href={`#/day/${addDays(valid, -1)}`} aria-label="전날" title="전날">
            <Icon name="left" />
          </a>
          <a className="icon-btn" href={`#/day/${addDays(valid, 1)}`} aria-label="다음날" title="다음날">
            <Icon name="right" />
          </a>
        </div>
      </div>
      <PageHeader title={formatDateLong(valid)}>
        <a className="btn" href={`#/report?type=day&date=${valid}`}>
          일간 리포트 인쇄하기
        </a>
      </PageHeader>

      {picker}

      <section className="card">
        <div className="muted">당일 순손익</div>
        <div className={`hero ${tone(summary.net)}`}>{fmtSigned(summary.net)} {unit}</div>
        <div className="muted">
          청산 {summary.count}건 · 승 {summary.wins} · 패 {summary.losses}
        </div>
      </section>

      {list.length > 0 && (
        <section className="card list-card">
          {list.map((t) => (
            <TradeRow key={t.id} trade={t} />
          ))}
        </section>
      )}

      <section className="card">
        <AutoText
          target={`day:${valid}:text`}
          label="오늘의 메모"
          value={note?.text ?? ''}
          placeholder="시장 상황, 컨디션, 오늘 지킬 원칙과 돌아본 점을 적어 보세요"
          rows={7}
          onSave={(text, base) => updateDay(valid, (d) => ({ ...d, text }), base)}
        />
        <ImageAttach
          images={note?.images ?? []}
          onChange={(fn) => void updateDay(valid, (d) => ({ ...d, images: fn(d.images) })).catch((e) => toast(errorMessage(e)))}
        />
      </section>
    </div>
  )
}
