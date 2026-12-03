import { useMemo, useState } from 'react'
import { useStore } from '../data/store.ts'
import { holdingMinutes, margin, netPnl } from '../lib/calc.ts'
import { formatDuration } from '../lib/date.ts'
import { fmtMoney, fmtPct, fmtSigned, tone } from '../lib/format.ts'
import { closedSorted, dimensions, groupBy, insights, summarize, type Group } from '../lib/stats.ts'
import type { Trade } from '../lib/types.ts'
import { Empty, PageHeader, Segmented } from '../ui/common.tsx'
import { usePeriod } from '../ui/Period.tsx'
import { Insights } from '../ui/Summary.tsx'

export function BreakdownTable({ groups, label }: { groups: Group[]; label: string }) {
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
            <th className="num">합계 (USDT)</th>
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
    ['평균 레버리지', (t) => t.leverage, (n) => `${n.toFixed(1)}배`],
    ['평균 증거금', margin, (n) => `${fmtMoney(n)} USDT`],
  ]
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
  const { trades } = useStore()
  const period = usePeriod(trades)
  const [dim, setDim] = useState('setup')
  const dimension = dimensions.find((d) => d.id === dim)!
  const groups = groupBy(period.trades, dimension.keys, dimension.order)
  const count = closedSorted(period.trades).length
  // 분석 기준 탭을 누를 때마다 다시 계산하지 않게
  const found = useMemo(() => insights(period.trades, fmtSigned), [trades, period.range.from, period.range.to])

  return (
    <>
      <PageHeader title="패턴 분석" sub="어떤 조건에서 벌고 잃는지 확인해요" />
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
              <Segmented label="분석 기준" value={dim} onChange={setDim} options={dimensions.map((d) => ({ value: d.id, label: d.label }))} />
            </div>
            <BreakdownTable groups={groups} label={dimension.label} />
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
