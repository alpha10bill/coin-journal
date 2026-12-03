import { useMemo, useState } from 'react'
import { useStore } from '../data/store.ts'
import { holdingMinutes, isNasdaq, margin, netPnl } from '../lib/calc.ts'
import { formatDuration } from '../lib/date.ts'
import { fmtMoney, fmtPct, fmtSigned, tone } from '../lib/format.ts'
import { closedSorted, dimensions, groupBy, insights, summarize, type Group } from '../lib/stats.ts'
import type { Trade } from '../lib/types.ts'
import { Empty, PageHeader, Segmented } from '../ui/common.tsx'
import { useMarket } from '../ui/market.tsx'
import { usePeriod } from '../ui/Period.tsx'
import { Insights } from '../ui/Summary.tsx'

export function BreakdownTable({ groups, label, unit }: { groups: Group[]; label: string; unit: string }) {
  const max = Math.max(...groups.map((g) => Math.abs(g.summary.net)), 1e-9)
  return (
    <div className="table-wrap">
      <table className="breakdown">
        <thead>
          <tr>
            <th>{label}</th>
            <th className="num">건수</th>
            <th className="num">승률</th>
            <th className="num">평균</th>
            <th className="num">합계 ({unit})</th>
            <th className="bar-col" aria-hidden="true" />
          </tr>
        </thead>
        <tbody>
          {groups.map(({ key, summary: s }) => (
            <tr key={key}>
              <td>{key}</td>
              <td className="num">{s.count}</td>
              <td className="num">{s.winRate === null ? '–' : fmtPct(s.winRate)}</td>
              <td className="num">{fmtSigned(s.expectancy ?? 0)}</td>
              <td className={`num strong ${tone(s.net)}`}>{fmtSigned(s.net)}</td>
              <td className="bar-col" aria-hidden="true">
                <div className="diverge">
                  <span
                    className={s.net >= 0 ? 'profit' : 'loss'}
                    style={{ width: `${(Math.abs(s.net) / max) * 50}%`, [s.net >= 0 ? 'left' : 'right']: '50%' }}
                  />
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function WinVsLoss({ trades }: { trades: Trade[] }) {
  const closed = closedSorted(trades)
  const wins = closed.filter((t) => netPnl(t)! > 0)
  const losses = closed.filter((t) => netPnl(t)! < 0)
  const avg = (list: Trade[], f: (t: Trade) => number | null) => {
    const xs = list.map(f).filter((x): x is number => x !== null)
    return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null
  }
  const rows: [string, (t: Trade) => number | null, (n: number) => string][] = [
    ['평균 보유 시간', holdingMinutes, formatDuration],
  ]
  // 단위가 다른 값은 해당 시장의 매매만으로 평균을 낸다
  if (closed.some((t) => !isNasdaq(t))) {
    rows.push(
      ['평균 레버리지 (코인)', (t) => (isNasdaq(t) ? null : t.leverage), (n) => `${n.toFixed(1)}배`],
      ['평균 증거금 (코인)', margin, (n) => `${fmtMoney(n)} USDT`],
    )
  }
  if (closed.some(isNasdaq)) {
    rows.push(['평균 계약 수 (나스닥)', (t) => (isNasdaq(t) ? t.size : null), (n) => `${n.toFixed(1)}계약`])
  }
  const s = summarize(trades)
  const cell = (list: Trade[], f: (t: Trade) => number | null, fmt: (n: number) => string) => {
    const x = avg(list, f)
    return x === null ? '–' : fmt(x)
  }
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th />
            <th className="num">수익 매매 ({wins.length})</th>
            <th className="num">손실 매매 ({losses.length})</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, f, fmt]) => (
            <tr key={label}>
              <td>{label}</td>
              <td className="num">{cell(wins, f, fmt)}</td>
              <td className="num">{cell(losses, f, fmt)}</td>
            </tr>
          ))}
          <tr>
            <td>최장 연속</td>
            <td className="num">{s.maxWinStreak}연승</td>
            <td className="num">{s.maxLossStreak}연패</td>
          </tr>
        </tbody>
      </table>
    </div>
  )
}

export function Analysis() {
  const { trades: all } = useStore()
  const { trades, picker, unit, market } = useMarket(all)
  const period = usePeriod(trades)
  const [dim, setDim] = useState('setup')
  // 시장 비교는 둘 다 보일 때만 의미가 있다
  const shown = dimensions.filter(
    (d) =>
      (d.id !== 'market' || (market === 'all' && period.trades.some(isNasdaq))) &&
      // 레버리지는 코인 매매에만 있다
      (d.id !== 'leverage' || period.trades.some((t) => !isNasdaq(t))),
  )
  const dimension = shown.find((d) => d.id === dim) ?? shown[0]
  const groups = groupBy(period.trades, dimension.keys, dimension.order)
  const count = closedSorted(period.trades).length
  // 분석 기준 탭을 누를 때마다 다시 계산하지 않게
  const found = useMemo(
    () => insights(period.trades, fmtSigned, unit),
    [all, market, period.range.from, period.range.to],
  )

  return (
    <>
      <PageHeader title="패턴 분석" sub="어떤 조건에서 벌고 잃는지 확인해요" />
      {picker}
      {period.picker}
      {count === 0 ? (
        <Empty title="분석할 청산 매매가 없어요" detail="기간을 넓히거나 매매를 기록해 주세요.">
          <a className="btn primary" href="#/new">
            매매 기록하기
          </a>
        </Empty>
      ) : (
        <>
          <section className="card">
            <h2>눈에 띄는 패턴</h2>
            <Insights list={found} count={count} />
          </section>
          <section className="card">
            <h2>조건별 성과</h2>
            <div className="scroll-x">
              <Segmented label="분석 기준" value={dimension.id} onChange={setDim} options={shown.map((d) => ({ value: d.id, label: d.label }))} />
            </div>
            <BreakdownTable groups={groups} label={dimension.label} unit={unit} />
            {['setup', 'emotion', 'mistake'].includes(dim) && <p className="hint">태그를 여러 개 단 매매는 각 항목에 모두 포함돼요.</p>}
          </section>
          <section className="card">
            <h2>수익 매매와 손실 매매의 차이</h2>
            <WinVsLoss trades={period.trades} />
          </section>
        </>
      )}
    </>
  )
}
