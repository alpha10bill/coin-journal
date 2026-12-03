import { useStore } from '../data/store.ts'
import { isClosed, isReviewed } from '../lib/calc.ts'
import { fmtSigned } from '../lib/format.ts'
import { dailySeries, insights, summarize } from '../lib/stats.ts'
import { CumulativeChart, DailyBars } from '../ui/Charts.tsx'
import { Empty, PageHeader } from '../ui/common.tsx'
import { useMarket } from '../ui/market.tsx'
import { usePeriod } from '../ui/Period.tsx'
import { Insights, SummaryCard } from '../ui/Summary.tsx'
import { TradeRow } from '../ui/TradeRow.tsx'
import { showPendingReviews } from './Trades.tsx'

export function Dashboard() {
  const { trades: all, config, conflicts } = useStore()
  const { trades, picker, unit } = useMarket(all)
  const period = usePeriod(trades)
  const summary = summarize(period.trades)
  const days = dailySeries(period.trades)
  const todo = trades.filter((t) => isClosed(t) && !isReviewed(t))
  const open = trades.filter((t) => !isClosed(t))

  return (
    <>
      <PageHeader title="대시보드">
        <a className="btn primary" href="#/new">
          매매 기록하기
        </a>
      </PageHeader>

      {!config && (
        <div className="notice row between wrap">
          <span>지금은 이 기기에만 저장돼요. 깃허브를 연결하면 다른 기기와 연동돼요.</span>
          <a className="btn small" href="#/settings">
            깃허브 연결하기
          </a>
        </div>
      )}

      {conflicts.length > 0 && (
        <div className="notice row between wrap">
          <span>두 곳에서 같은 내용을 고쳐 보관해 둔 이전 버전이 {conflicts.length}건 있어요.</span>
          <a className="btn small" href="#/settings">
            확인하기
          </a>
        </div>
      )}

      {picker}

      {all.length === 0 ? (
        <Empty title="첫 매매를 기록해 보세요" detail="손익 그래프와 패턴 분석이 기록을 바탕으로 만들어져요.">
          <a className="btn primary" href="#/new">
            첫 매매 기록하기
          </a>
        </Empty>
      ) : (
        <>
          {period.picker}
          {summary.count === 0 ? (
            <Empty title="이 기간에는 청산한 매매가 없어요" detail="기간을 넓혀서 확인해 보세요." />
          ) : (
            <>
              <SummaryCard s={summary} unit={unit} title="기간 순손익" />
              <section className="card">
                <h2>누적 손익</h2>
                <CumulativeChart points={days} unit={unit} />
              </section>
              <section className="card">
                <h2>거래일별 손익</h2>
                <DailyBars points={days} />
                <details>
                  <summary>표로 보기</summary>
                  <table>
                    <thead>
                      <tr>
                        <th>날짜</th>
                        <th className="num">건수</th>
                        <th className="num">손익</th>
                        <th className="num">누적</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[...days].reverse().map((d) => (
                        <tr key={d.date}>
                          <td>
                            <a href={`#/day/${d.date}`}>{d.date}</a>
                          </td>
                          <td className="num">{d.count}</td>
                          <td className="num">{fmtSigned(d.pnl)}</td>
                          <td className="num">{fmtSigned(d.cumulative)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </details>
              </section>
              <section className="card">
                <div className="row between">
                  <h2>눈에 띄는 패턴</h2>
                  <a className="btn text" href="#/analysis">
                    전체 분석 보기
                  </a>
                </div>
                <Insights list={insights(period.trades, fmtSigned, unit).slice(0, 3)} count={summary.count} />
              </section>
            </>
          )}

          {open.length > 0 && (
            <section className="card list-card">
              <h2>보유 중</h2>
              {open.map((t) => (
                <TradeRow key={t.id} trade={t} showDate />
              ))}
            </section>
          )}
          {todo.length > 0 && (
            <section className="card list-card">
              <div className="row between">
                <h2>복기를 기다리는 매매 {todo.length}건</h2>
                <a className="btn text" href="#/trades" onClick={showPendingReviews}>
                  모두 보기
                </a>
              </div>
              {todo.slice(0, 5).map((t) => (
                <TradeRow key={t.id} trade={t} showDate />
              ))}
            </section>
          )}
        </>
      )}
    </>
  )
}
