import { useEffect, useState } from 'react'
import { patchTradeText, setTradeDeleted, updateTrade, useStore } from '../data/store.ts'
import { holdingMinutes, isNasdaq, margin, MNQ_POINT_VALUE, netPnl, points, positionValue, quantity, tradeDate, unitOf } from '../lib/calc.ts'
import { formatDateTime, formatDuration } from '../lib/date.ts'
import { fmtMoney, fmtPoints, fmtPrice, fmtSigned, tone } from '../lib/format.ts'
import type { Trade } from '../lib/types.ts'
import { AutoText, Empty, Stat } from '../ui/common.tsx'
import { Icon } from '../ui/Icon.tsx'
import { ImageAttach } from '../ui/Images.tsx'
import { navigate, usePrintRedirect } from '../ui/router.ts'
import { returnLabel, SideBadge } from '../ui/TradeRow.tsx'
import { errorMessage, toast } from '../ui/toast.ts'
import { neighbors } from './Trades.tsx'

export function tradeFacts(t: Trade): [string, string][] {
  const hold = holdingMinutes(t)
  const q = quantity(t)
  const m = margin(t)
  const value = positionValue(t)
  const usdt = (n: number | null) => (n === null ? '–' : `${fmtMoney(n)} USDT`)
  const common: [string, string][] = [
    ['진입', formatDateTime(t.entryAt)],
    ['청산', t.exitAt ? formatDateTime(t.exitAt) : '보유 중'],
    ['보유 시간', hold === null ? '–' : formatDuration(hold)],
    ['진입가', fmtPrice(t.entryPrice)],
    ['청산가', fmtPrice(t.exitPrice)],
  ]
  if (isNasdaq(t)) {
    return [
      ...common,
      ['계약 수', t.size === null ? '–' : `${t.size}계약`],
      ['포인트', fmtPoints(points(t))],
      ['1포인트 가치', `$${t.pointValue ?? MNQ_POINT_VALUE} × 계약`],
      ['포지션 크기', value === null ? '–' : `${fmtMoney(value)} USD`],
      ['수수료', `${fmtMoney(t.fee)} USD`],
    ]
  }
  return [
    ...common,
    ['수량', fmtPrice(q)],
    ['증거금', usdt(m)],
    ['포지션 크기', usdt(value)],
    ['수수료', `${fmtMoney(t.fee)} USDT`],
    ['펀딩비', `${fmtSigned(t.funding)} USDT`],
  ]
}

export function Tags({ trade }: { trade: Trade }) {
  const rows: [string, string[]][] = [
    ['셋업', trade.setups],
    ['심리', trade.emotions],
    ['실수', trade.mistakes],
    ['원칙', trade.followedRules === null ? [] : [trade.followedRules ? '지킴' : '어김']],
  ]
  return (
    <dl className="tag-list">
      {rows.map(([label, tags]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>
            {tags.length ? (
              tags.map((t) => (
                <span key={t} className="badge">
                  {t}
                </span>
              ))
            ) : (
              <span className="muted">–</span>
            )}
          </dd>
        </div>
      ))}
    </dl>
  )
}

/** 평소에는 접어 두는 메모 한 칸. 전에 세 칸을 나눠 쓴 기록은 그대로 보여준다 */
function Notes({ trade }: { trade: Trade }) {
  const hasText = !!(trade.reason || trade.review || trade.lesson)
  const [open, setOpen] = useState(hasText)
  // 한 번 나눠 쓴 칸이 보였으면 계속 보여준다. 글을 지우는 도중에 칸이 사라지면 안 된다
  const hasSplit = !!(trade.reason || trade.lesson)
  const [latched, setLatched] = useState(hasSplit)
  const split = latched || hasSplit
  useEffect(() => {
    if (hasText) setOpen(true)
  }, [hasText])
  useEffect(() => {
    if (hasSplit) setLatched(true)
  }, [hasSplit])

  return (
    <section className="card">
      <details className="notes" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary>{split ? '글 기록' : '메모 (선택)'}</summary>
        {split && (
          <div className="field">
            <span className="label">진입 근거</span>
            <p className="prose">{trade.reason || <span className="muted">적어 둔 진입 근거가 없어요.</span>}</p>
          </div>
        )}
        <AutoText
          target={`trade:${trade.id}:review`}
          label={split ? '복기' : '메모'}
          labelHidden={!split}
          value={trade.review}
          placeholder="나중에 검색하고 싶은 말을 적어 두세요"
          rows={split ? 7 : 3}
          onSave={(value, base) => patchTradeText(trade.id, 'review', value, base)}
        />
        {split && (
          <AutoText
            target={`trade:${trade.id}:lesson`}
            label="다음에는"
            value={trade.lesson}
            rows={3}
            onSave={(value, base) => patchTradeText(trade.id, 'lesson', value, base)}
          />
        )}
      </details>
    </section>
  )
}

export function TradeDetail({ id }: { id: string }) {
  const { trades } = useStore()
  const trade = trades.find((t) => t.id === id)
  const near = neighbors(id, trades)

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (e.metaKey || e.ctrlKey || e.altKey || el.closest('input, textarea, select, dialog, svg')) return
      if (e.key === 'ArrowLeft' && near.newer) navigate(`/trade/${near.newer}`)
      if (e.key === 'ArrowRight' && near.older) navigate(`/trade/${near.older}`)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [near.newer, near.older])
  usePrintRedirect(`/report?type=trade&id=${id}`)

  if (!trade) {
    return (
      <Empty title="매매를 찾을 수 없어요" detail="삭제했거나 아직 동기화되지 않은 기록일 수 있어요.">
        <a className="btn" href="#/trades">
          매매 목록 보기
        </a>
      </Empty>
    )
  }

  const pnl = netPnl(trade)
  const remove = async () => {
    await setTradeDeleted(trade.id, true)
    navigate('/trades', true)
    toast(`${trade.symbol} 매매를 삭제했어요`, {
      label: '되돌리기',
      run: () => void setTradeDeleted(trade.id, false).then(() => navigate(`/trade/${trade.id}`)),
    })
  }

  return (
    // key: 다른 매매로 넘어갈 때 입력 중인 글이 먼저 저장되고 새로 그려지게
    <div className="page" key={trade.id}>
      <div className="row between wrap no-print">
        <a className="btn text" href="#/trades">
          <Icon name="left" size={16} /> 매매 목록
        </a>
        <div className="row gap-s">
          <a className={`icon-btn ${near.newer ? '' : 'disabled'}`} href={near.newer ? `#/trade/${near.newer}` : undefined} aria-label="이전 매매 (더 최근)" title="더 최근 매매 (←)">
            <Icon name="left" />
          </a>
          <a className={`icon-btn ${near.older ? '' : 'disabled'}`} href={near.older ? `#/trade/${near.older}` : undefined} aria-label="다음 매매 (더 이전)" title="더 이전 매매 (→)">
            <Icon name="right" />
          </a>
        </div>
      </div>

      <section className="card">
        <div className="row between wrap">
          <div>
            <div className="row gap-s">
              <h1>{trade.symbol}</h1>
              <SideBadge trade={trade} />
            </div>
            <div className={`hero ${tone(pnl)}`}>{pnl === null ? '보유 중' : `${fmtSigned(pnl)} ${unitOf([trade])}`}</div>
            {pnl !== null && (
              <div className="muted">
                {isNasdaq(trade) ? '계약당' : '증거금 대비'} {returnLabel(trade)}
                {trade.pnlManual !== null && ' · 실현손익 직접 입력'}
              </div>
            )}
          </div>
          <div className="row gap-s wrap no-print">
            <a className="btn primary" href={`#/edit/${trade.id}`}>
              수정하기
            </a>
            <a className="btn" href={`#/report?type=trade&id=${trade.id}`}>
              인쇄하기
            </a>
            <button type="button" className="btn danger" onClick={() => void remove()}>
              삭제하기
            </button>
          </div>
        </div>
      </section>

      <section className="card">
        <h2>차트 이미지</h2>
        <ImageAttach
          large
          images={trade.images}
          onChange={(fn) => void updateTrade(trade.id, (t) => ({ ...t, images: fn(t.images) })).catch((e) => toast(errorMessage(e)))}
        />
      </section>

      <section className="card">
        <div className="stats compact">
          {tradeFacts(trade).map(([label, value]) => (
            <Stat key={label} label={label} value={value} />
          ))}
        </div>
        <Tags trade={trade} />
        <a className="btn text" href={`#/day/${tradeDate(trade)}`}>
          이 날의 일지 보기 <Icon name="right" size={16} />
        </a>
      </section>

      <Notes trade={trade} />
    </div>
  )
}
