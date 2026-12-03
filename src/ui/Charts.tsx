import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { formatDateLong, formatDateShort } from '../lib/date.ts'
import { fmtSigned, fmtTick, tone } from '../lib/format.ts'
import type { DayPoint } from '../lib/stats.ts'

const H = 220
const PAD = { top: 12, right: 12, bottom: 24, left: 52 }

function useWidth() {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(640)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => e.contentRect.width > 0 && setWidth(Math.round(e.contentRect.width)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return { ref, width }
}

/** 0을 포함하는 깔끔한 눈금 */
export function niceTicks(min: number, max: number, count = 4): number[] {
  const lo = Math.min(0, min)
  const hi = Math.max(0, max)
  const span = hi - lo || 1
  const raw = span / count
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw)!
  const ticks: number[] = []
  for (let v = Math.floor(lo / step) * step; v <= Math.ceil(hi / step) * step + step / 2; v += step) {
    ticks.push(Math.round(v * 1e8) / 1e8)
  }
  return ticks.length > 1 ? ticks : [0, step]
}

function Frame({
  points,
  values,
  label,
  xAt,
  children,
}: {
  points: DayPoint[]
  values: number[]
  label: string
  xAt: (i: number, plotWidth: number) => number
  children: (s: { x: (i: number) => number; y: (v: number) => number; plotWidth: number; active: number | null }) => ReactNode
}) {
  const { ref, width } = useWidth()
  const [active, setActive] = useState<number | null>(null)
  const ticks = niceTicks(Math.min(...values), Math.max(...values))
  const lo = ticks[0]
  const hi = ticks[ticks.length - 1]
  const plotWidth = width - PAD.left - PAD.right
  const x = (i: number) => PAD.left + xAt(i, plotWidth)
  const y = (v: number) => PAD.top + ((hi - v) / (hi - lo)) * (H - PAD.top - PAD.bottom)

  const move = (e: PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    const px = ((e.clientX - box.left) / box.width) * width
    let best = 0
    for (let i = 1; i < points.length; i++) if (Math.abs(x(i) - px) < Math.abs(x(best) - px)) best = i
    setActive(best)
  }
  const key = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    const step = e.key === 'ArrowLeft' ? -1 : 1
    setActive((a) => Math.min(points.length - 1, Math.max(0, (a ?? (step > 0 ? -1 : points.length)) + step)))
  }

  const p = active !== null ? points[active] : null
  const labelIdx = points.length < 3 ? points.map((_, i) => i) : [0, Math.floor((points.length - 1) / 2), points.length - 1]

  return (
    <div ref={ref} className="chart">
      <svg
        viewBox={`0 0 ${width} ${H}`}
        width="100%"
        role="img"
        aria-label={label}
        tabIndex={0}
        onPointerMove={move}
        onPointerDown={move}
        onPointerLeave={() => setActive(null)}
        onBlur={() => setActive(null)}
        onKeyDown={key}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line className={t === 0 ? 'axis' : 'grid'} x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} />
            <text x={PAD.left - 8} y={y(t) + 4} textAnchor="end">
              {fmtTick(t)}
            </text>
          </g>
        ))}
        {labelIdx.map((i) => (
          <text
            key={i}
            x={x(i)}
            y={H - 6}
            textAnchor={points.length > 2 && i === 0 ? 'start' : points.length > 2 && i === points.length - 1 ? 'end' : 'middle'}
          >
            {formatDateShort(points[i].date)}
          </text>
        ))}
        {children({ x, y, plotWidth, active })}
      </svg>
      {p && active !== null && (
        <div className="tooltip" style={{ left: `${Math.min(80, Math.max(20, (x(active) / width) * 100))}%` }}>
          <div className="hint">
            {formatDateLong(p.date)} · {p.count}건
          </div>
          <div>
            당일 <b className={tone(p.pnl)}>{fmtSigned(p.pnl)}</b>
          </div>
          <div>
            누적 <b className={tone(p.cumulative)}>{fmtSigned(p.cumulative)}</b>
          </div>
        </div>
      )}
    </div>
  )
}

export function CumulativeChart({ points, unit }: { points: DayPoint[]; unit: string }) {
  const last = points[points.length - 1].cumulative
  const cls = last >= 0 ? 'profit' : 'loss'
  return (
    <Frame
      points={points}
      values={points.map((p) => p.cumulative)}
      label={`누적 손익 추이. 마지막 값 ${fmtSigned(last)} ${unit}`}
      xAt={(i, w) => (points.length === 1 ? w : ((i + 1) / points.length) * w)}
    >
      {({ x, y, active }) => {
        // 첫 거래 전의 0에서 출발한다
        const line = `M${PAD.left},${y(0)}` + points.map((p, i) => `L${x(i)},${y(p.cumulative)}`).join('')
        const end = points.length - 1
        const mark = active ?? end
        return (
          <g className={`series ${cls}`}>
            <path className="area" d={`${line}L${x(end)},${y(0)}Z`} />
            <path className="line" d={line} />
            {active !== null && <line className="crosshair" x1={x(active)} x2={x(active)} y1={PAD.top} y2={H - PAD.bottom} />}
            <circle className="dot" cx={x(mark)} cy={y(points[mark].cumulative)} r={4.5} />
          </g>
        )
      }}
    </Frame>
  )
}

export function DailyBars({ points }: { points: DayPoint[] }) {
  return (
    <Frame
      points={points}
      values={points.map((p) => p.pnl)}
      label={`거래일별 손익 막대 그래프. ${points.length}일`}
      xAt={(i, w) => ((i + 0.5) / points.length) * w}
    >
      {({ x, y, plotWidth, active }) => {
        const slot = plotWidth / points.length
        const w = Math.max(1, Math.min(24, slot - 2))
        return points.map((p, i) => {
          const zero = y(0)
          const end = y(p.pnl)
          const h = Math.abs(end - zero)
          if (h < 0.5) return null
          const r = Math.min(4, w / 2, h)
          const dir = p.pnl >= 0 ? -1 : 1
          const left = x(i) - w / 2
          return (
            <path
              key={p.date}
              className={`bar ${p.pnl >= 0 ? 'profit' : 'loss'}`}
              opacity={active === null || active === i ? 1 : 0.45}
              d={`M${left},${zero}V${end - dir * r}Q${left},${end} ${left + r},${end}H${left + w - r}Q${left + w},${end} ${left + w},${end - dir * r}V${zero}Z`}
            />
          )
        })
      }}
    </Frame>
  )
}

export function WinLossBar({ wins, losses, evens }: { wins: number; losses: number; evens: number }) {
  const total = wins + losses + evens
  if (!total) return null
  return (
    <div>
      <div className="split" role="img" aria-label={`승 ${wins}건, 패 ${losses}건, 본전 ${evens}건`}>
        {wins > 0 && <span className="profit" style={{ flexGrow: wins }} />}
        {evens > 0 && <span className="even" style={{ flexGrow: evens }} />}
        {losses > 0 && <span className="loss" style={{ flexGrow: losses }} />}
      </div>
      <div className="row between hint">
        <span>승 {wins}</span>
        {evens > 0 && <span>본전 {evens}</span>}
        <span>패 {losses}</span>
      </div>
    </div>
  )
}
