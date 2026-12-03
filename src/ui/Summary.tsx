import { fmtMoney, fmtPct, fmtRatio, fmtSigned, tone } from '../lib/format.ts'
import { MIN_SAMPLE, type Insight, type Summary } from '../lib/stats.ts'
import { Stat } from './common.tsx'
import { WinLossBar } from './Charts.tsx'

export function SummaryCard({ s, title, unit }: { s: Summary; title: string; unit: string }) {
  return (
    <section className="card">
      <div className="muted">{title}</div>
      <div className={`hero ${tone(s.net)}`}>{fmtSigned(s.net)} {unit}</div>
      <WinLossBar wins={s.wins} losses={s.losses} evens={s.evens} />
      <div className="stats">
        <Stat label="승률" value={s.winRate === null ? '–' : fmtPct(s.winRate)} sub={`청산 ${s.count}건${s.evens ? ' · 본전 제외' : ''}`} />
        <Stat label="프로핏 팩터" value={fmtRatio(s.profitFactor)} sub="총수익 ÷ 총손실" />
        <Stat label="손익비" value={fmtRatio(s.payoff)} sub="평균수익 ÷ 평균손실" />
        <Stat label="매매당 기대값" value={s.expectancy === null ? '–' : fmtSigned(s.expectancy)} tone={tone(s.expectancy)} />
        <Stat label="평균 수익" value={s.avgWin === null ? '–' : fmtSigned(s.avgWin)} tone={tone(s.avgWin)} />
        <Stat label="평균 손실" value={s.avgLoss === null ? '–' : fmtSigned(s.avgLoss)} tone={tone(s.avgLoss)} />
        <Stat label="최대 낙폭" value={fmtMoney(s.maxDrawdown)} sub="누적 고점 대비" />
        <Stat label="수수료" value={fmtMoney(s.fees)} sub={unit === 'USD' && !s.funding ? undefined : `펀딩 ${fmtSigned(s.funding)}`} />
      </div>
    </section>
  )
}

export function Insights({ list, count }: { list: Insight[]; count: number }) {
  if (!list.length) {
    return (
      <p className="muted">
        {count < MIN_SAMPLE ? `청산 매매가 ${MIN_SAMPLE}건 이상 쌓이면 패턴을 알려드려요.` : '지금은 눈에 띄는 패턴이 없어요.'}
      </p>
    )
  }
  return (
    <ul className="insights">
      {list.map((i) => (
        <li key={i.title}>
          <span className={`badge ${i.tone}`}>{i.tone === 'good' ? '강점' : i.tone === 'bad' ? '주의' : '비교'}</span>
          <div>
            <strong>{i.title}</strong>
            <div className="hint">
              {i.detail} · 표본 {i.sample}건{i.sample < 10 && ' (아직 적어요)'}
            </div>
          </div>
        </li>
      ))}
    </ul>
  )
}
