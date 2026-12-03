import { useCallback, useEffect, useState } from 'react'
import { useStore } from '../data/store.ts'
import { netPnl, reviewLabel, tradeDate, unitOf } from '../lib/calc.ts'
import { addDays, formatDateLong, formatDateTime, inRange, todayKey, type Range } from '../lib/date.ts'
import { fmtSigned, tone } from '../lib/format.ts'
import { dailySeries, dimensions, groupBy, insights, summarize } from '../lib/stats.ts'
import type { DayNote, ImageRef, Trade } from '../lib/types.ts'
import { CumulativeChart, DailyBars } from '../ui/Charts.tsx'
import { Empty, PageHeader, Segmented, Stat } from '../ui/common.tsx'
import { StoredImage } from '../ui/Images.tsx'
import { marketLabel, useMarket } from '../ui/market.tsx'
import { DateRange } from '../ui/Period.tsx'
import { navigate } from '../ui/router.ts'
import { Insights, SummaryCard } from '../ui/Summary.tsx'
import { returnLabel, SideBadge, sideLabel } from '../ui/TradeRow.tsx'
import { BreakdownTable } from './Analysis.tsx'
import { Tags, tradeFacts } from './TradeDetail.tsx'

type ReportType = 'day' | 'period' | 'trade'

function Figures({ images, onSettled }: { images: ImageRef[]; onSettled: (path: string) => void }) {
  return (
    <>
      {images.map((img) => (
        <figure key={img.path}>
          <StoredImage path={img.path} alt={img.caption || '첨부 이미지'} onSettled={() => onSettled(img.path)} />
          {img.caption && <figcaption>{img.caption}</figcaption>}
        </figure>
      ))}
    </>
  )
}

function TradeSheet({ trade, images, onSettled }: { trade: Trade; images: boolean; onSettled: (path: string) => void }) {
  const pnl = netPnl(trade)
  // 한 쪽보다 긴 카드를 안 나누게 하면 첫 쪽이 제목만 남는다
  const short = trade.reason.length + trade.review.length + trade.lesson.length < 600 && (!images || trade.images.length <= 1)
  return (
    <article className={`card sheet ${short ? 'keep' : ''}`}>
      <div className="keep">
      <div className="row between">
        <div className="row gap-s">
          <h2>{trade.symbol}</h2>
          <SideBadge trade={trade} />
          <span className="muted">{formatDateTime(trade.exitAt || trade.entryAt)}</span>
        </div>
        <strong className={`big ${tone(pnl)}`}>
          {pnl === null ? '보유 중' : `${fmtSigned(pnl)} ${unitOf([trade])} (${returnLabel(trade)})`}
        </strong>
      </div>
      <div className="stats compact">
        {tradeFacts(trade).map(([label, value]) => (
          <Stat key={label} label={label} value={value} />
        ))}
      </div>
        <Tags trade={trade} />
      </div>
      {(
        [
          ['진입 근거', trade.reason],
          [reviewLabel(trade), trade.review],
          ['다음에는', trade.lesson],
        ] as const
      ).map(
        ([label, text]) =>
          text.trim() && (
            <div key={label}>
              <h3>{label}</h3>
              <p className="prose">{text}</p>
            </div>
          ),
      )}
      {images && <Figures images={trade.images} onSettled={onSettled} />}
    </article>
  )
}

function DayMemo({ note, images, onSettled }: { note: DayNote; images: boolean; onSettled: (path: string) => void }) {
  if (!note.text.trim() && !(images && note.images.length)) return null
  return (
    <section className="card sheet">
      <h3>{formatDateLong(note.id)} 메모</h3>
      {note.text.trim() && <p className="prose">{note.text}</p>}
      {images && <Figures images={note.images} onSettled={onSettled} />}
    </section>
  )
}

export function Report({ query }: { query: URLSearchParams }) {
  const { trades: all, days } = useStore()
  const { trades, picker, unit, market } = useMarket(all)
  const type = (['day', 'period', 'trade'].includes(query.get('type') ?? '') ? query.get('type') : 'day') as ReportType
  const date = query.get('date') || todayKey()
  // 칸을 비우면(값이 빈 문자열) 그쪽은 제한 없음
  const bound = (key: string, fallback: string) => (query.has(key) ? query.get(key) || null : fallback)
  const range: Range = { from: bound('from', addDays(todayKey(), -29)), to: bound('to', todayKey()) }
  const rangeLabel = `${range.from ?? '처음'} ~ ${range.to ?? '지금'}`
  const id = query.get('id') ?? ''
  const [withImages, setWithImages] = useState(true)
  const [withDetails, setWithDetails] = useState(false)
  const [settled, setSettled] = useState<Set<string>>(new Set())
  const onSettled = useCallback((path: string) => setSettled((s) => (s.has(path) ? s : new Set(s).add(path))), [])

  const go = (patch: Record<string, string>) => {
    const next = new URLSearchParams(query)
    for (const [k, v] of Object.entries(patch)) next.set(k, v)
    navigate(`/report?${next}`, true)
  }

  const chronological = (a: Trade, b: Trade) => (a.exitAt || a.entryAt).localeCompare(b.exitAt || b.entryAt)
  const selected =
    type === 'trade'
      ? all.filter((t) => t.id === id)
      : trades.filter((t) => (type === 'day' ? tradeDate(t) === date : inRange(tradeDate(t), range))).sort(chronological)
  const notes = Object.values(days)
    .filter((n) => (type === 'day' ? n.id === date : type === 'period' ? inRange(n.id, range) : false))
    .sort((a, b) => a.id.localeCompare(b.id))
  const summary = summarize(selected)
  const series = dailySeries(selected)
  const showSheets = type !== 'period' || withDetails

  const wanted = withImages
    ? [...(showSheets ? selected.flatMap((t) => t.images) : []), ...notes.flatMap((n) => n.images)].map((i) => i.path)
    : []
  const waiting = wanted.filter((p) => !settled.has(p)).length

  const marketName = type !== 'trade' && market !== 'all' ? `${marketLabel[market]} ` : ''
  const title =
    marketName +
    (type === 'day'
      ? `${formatDateLong(date)} 일간 리포트`
      : type === 'period'
        ? `${rangeLabel} 기간 리포트`
        : selected[0]
          ? `${selected[0].symbol} 매매 리포트`
          : '매매 리포트')

  // PDF로 저장할 때 파일 이름이 된다
  useEffect(() => {
    document.title =
      type === 'day'
        ? `매매일지_${date}`
        : type === 'period'
          ? `매매일지_${range.from ?? '처음'}_${range.to ?? '지금'}`
          : `매매일지_${selected[0]?.symbol ?? ''}_${selected[0] ? tradeDate(selected[0]) : ''}`
    return () => {
      document.title = '매매일지'
    }
  })

  const empty = selected.length === 0 && !notes.some((n) => n.text.trim() || n.images.length)

  return (
    <>
      <PageHeader title="리포트" sub="인쇄 창에서 'PDF로 저장'을 고르면 파일로 남길 수 있어요">
        <button type="button" className="btn primary" disabled={empty || waiting > 0} onClick={() => window.print()}>
          {waiting > 0 ? `이미지 ${waiting}개 불러오는 중` : '인쇄하기'}
        </button>
      </PageHeader>

      {type !== 'trade' && picker}

      <div className="card no-print">
        <div className="row wrap">
          <Segmented
            label="리포트 종류"
            value={type}
            onChange={(t) => go({ type: t })}
            options={[
              { value: 'day', label: '일간' },
              { value: 'period', label: '기간' },
              { value: 'trade', label: '매매 1건' },
            ]}
          />
          {type === 'day' && <input type="date" aria-label="날짜" value={date} onChange={(e) => e.target.value && go({ date: e.target.value })} />}
          {type === 'period' && <DateRange value={range} onChange={(r) => go({ from: r.from ?? '', to: r.to ?? '' })} />}
          {type === 'trade' && (
            <select aria-label="매매 선택" value={id} onChange={(e) => go({ id: e.target.value })}>
              <option value="">매매를 고르세요</option>
              {all.map((t) => (
                <option key={t.id} value={t.id}>
                  {tradeDate(t)} {t.symbol} {netPnl(t) === null ? '보유 중' : fmtSigned(netPnl(t)!)}
                </option>
              ))}
            </select>
          )}
        </div>
        <div className="row wrap">
          <label className="check">
            <input type="checkbox" checked={withImages} onChange={(e) => setWithImages(e.target.checked)} /> 이미지 포함
          </label>
          {type === 'period' && (
            <label className="check">
              <input type="checkbox" checked={withDetails} onChange={(e) => setWithDetails(e.target.checked)} /> 매매별 상세 포함
            </label>
          )}
        </div>
      </div>

      {empty ? (
        <Empty title="출력할 기록이 없어요" detail={type === 'trade' ? '위에서 매매를 골라 주세요.' : '다른 날짜나 기간을 골라 주세요.'} />
      ) : (
        <div className="paper">
          <h1 className="report-title">{title}</h1>

          {type !== 'trade' && summary.count > 0 && <SummaryCard s={summary} unit={unit} title="순손익" />}

          {type === 'period' && summary.count > 0 && (
            <>
              <section className="card keep">
                <h3>누적 손익</h3>
                <CumulativeChart points={series} unit={unit} />
              </section>
              <section className="card keep">
                <h3>거래일별 손익</h3>
                <DailyBars points={series} />
              </section>
              <section className="card keep">
                <h3>눈에 띄는 패턴</h3>
                <Insights list={insights(selected, fmtSigned, unit)} count={summary.count} />
              </section>
              {['setup', 'emotion', 'mistake'].map((dimId) => {
                const d = dimensions.find((x) => x.id === dimId)!
                return (
                  <section className="card keep" key={dimId}>
                    <h3>{d.label}별 성과</h3>
                    <BreakdownTable groups={groupBy(selected, d.keys)} label={d.label} unit={unit} />
                  </section>
                )
              })}
            </>
          )}

          {type !== 'trade' && selected.length > 0 && (
            <section className="card">
              <h3>매매 목록</h3>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>시각</th>
                      <th>종목</th>
                      <th>방향</th>
                      <th>태그</th>
                      <th className="num">수익률·포인트</th>
                      <th className="num">손익 ({unit})</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selected.map((t) => (
                      <tr key={t.id}>
                        <td>{formatDateTime(t.exitAt || t.entryAt).slice(5)}</td>
                        <td>{t.symbol}</td>
                        <td>{sideLabel(t)}</td>
                        <td className="wrap">{[...t.setups, ...t.mistakes].join(', ')}</td>
                        <td className="num">{returnLabel(t)}</td>
                        <td className={`num ${tone(netPnl(t))}`}>{netPnl(t) === null ? '보유 중' : fmtSigned(netPnl(t)!)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {notes.map((n) => (
            <DayMemo key={n.id} note={n} images={withImages} onSettled={onSettled} />
          ))}

          {showSheets && selected.map((t) => <TradeSheet key={t.id} trade={t} images={withImages} onSettled={onSettled} />)}
        </div>
      )}
    </>
  )
}
