import { netPnl, roe } from '../lib/calc.ts'
import { fmtPct, fmtSigned, tone } from '../lib/format.ts'
import type { Trade } from '../lib/types.ts'

export function SideBadge({ trade }: { trade: Trade }) {
  return (
    <span className={`badge ${trade.side}`}>
      {trade.side === 'long' ? '롱' : '숏'} {trade.leverage}x
    </span>
  )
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
            <span className="hint">{fmtPct(roe(trade), true)}</span>
          </>
        )}
      </div>
    </a>
  )
}
