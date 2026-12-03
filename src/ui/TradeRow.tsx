import { isNasdaq, netPnl, points, roe } from '../lib/calc.ts'
import { fmtPct, fmtPoints, fmtSigned, tone } from '../lib/format.ts'
import type { Trade } from '../lib/types.ts'

export function sideLabel(t: Trade) {
  const side = t.side === 'long' ? '롱' : '숏'
  if (!isNasdaq(t)) return `${side} ${t.leverage}x`
  return t.size === null ? side : `${side} ${t.size}계약`
}

/** 코인은 증거금 대비 수익률, 나스닥은 포인트 */
export const returnLabel = (t: Trade) => (isNasdaq(t) ? fmtPoints(points(t)) : fmtPct(roe(t), true))

export function SideBadge({ trade }: { trade: Trade }) {
  return <span className={`badge ${trade.side}`}>{sideLabel(trade)}</span>
}

export function TradeRow({ trade, showDate = false }: { trade: Trade; showDate?: boolean }) {
  const pnl = netPnl(trade)
  const time = (trade.exitAt || trade.entryAt).slice(11, 16)
  const date = (trade.exitAt || trade.entryAt).slice(5, 10).replace('-', '.')
  const tags = [...trade.setups, ...trade.mistakes]
  return (
    <a className="trade-row" href={`#/trade/${trade.id}`}>
      <div className="trade-main">
        <div className="row gap-s">
          <strong>{trade.symbol}</strong>
          <SideBadge trade={trade} />
          {trade.images.length > 0 && <span className="hint">사진 {trade.images.length}</span>}
        </div>
        <div className="hint ellipsis">
          {showDate ? `${date} ` : ''}
          {time}
          {tags.length > 0 && ` · ${tags.join(', ')}`}
        </div>
      </div>
      <div className="trade-pnl">
        {pnl === null ? (
          <span className="badge">보유 중</span>
        ) : (
          <>
            <strong className={tone(pnl)}>{fmtSigned(pnl)}</strong>
            <span className="hint">{returnLabel(trade)}</span>
          </>
        )}
      </div>
    </a>
  )
}
