import { useEffect, useRef } from 'react'
import { useStore } from './data/store.ts'
import { Analysis } from './pages/Analysis.tsx'
import { Dashboard } from './pages/Dashboard.tsx'
import { Calendar, Day } from './pages/Journal.tsx'
import { Report } from './pages/Report.tsx'
import { Settings } from './pages/Settings.tsx'
import { TradeDetail } from './pages/TradeDetail.tsx'
import { TradeForm } from './pages/TradeForm.tsx'
import { Trades, tradesScroll } from './pages/Trades.tsx'
import { Empty } from './ui/common.tsx'
import { Icon, type IconName } from './ui/Icon.tsx'
import { navigate, useRoute, type Route } from './ui/router.ts'
import { dismissToast, useToast } from './ui/toast.ts'

const nav: { to: string; label: string; icon: IconName; pages: string[] }[] = [
  { to: '/', label: '대시보드', icon: 'home', pages: [''] },
  { to: '/trades', label: '매매', icon: 'list', pages: ['trades', 'trade', 'new', 'edit'] },
  { to: '/calendar', label: '일지', icon: 'calendar', pages: ['calendar', 'day'] },
  { to: '/analysis', label: '분석', icon: 'chart', pages: ['analysis'] },
  { to: '/report', label: '리포트', icon: 'print', pages: ['report'] },
  { to: '/settings', label: '설정', icon: 'settings', pages: ['settings'] },
]

function Page({ route }: { route: Route }) {
  switch (route.page) {
    case '':
      return <Dashboard />
    case 'trades':
      return <Trades />
    case 'new':
      return <TradeForm key="new" id="" />
    case 'edit':
      return <TradeForm key={route.param} id={route.param} />
    case 'trade':
      return <TradeDetail id={route.param} />
    case 'calendar':
      return <Calendar month={route.param} />
    case 'day':
      return <Day date={route.param} />
    case 'analysis':
      return <Analysis />
    case 'report':
      return <Report query={route.query} />
    case 'settings':
      return <Settings />
    default:
      return (
        <Empty title="없는 화면이에요">
          <a className="btn" href="#/">
            대시보드로 가기
          </a>
        </Empty>
      )
  }
}

function SyncChip() {
  const { sync } = useStore()
  const label =
    sync.phase === 'off'
      ? '이 기기에만 저장'
      : sync.phase === 'syncing'
        ? '동기화 중'
        : sync.phase === 'error'
          ? '동기화 실패'
          : sync.pending > 0
            ? `대기 ${sync.pending}건`
            : '동기화됨'
  return (
    <a className={`sync-chip ${sync.phase}`} href="#/settings" title={sync.error ?? label}>
      <Icon name="sync" size={14} />
      <span>{label}</span>
    </a>
  )
}

function ToastView() {
  const t = useToast()
  const action = useRef<HTMLButtonElement>(null)
  // 되돌리기는 시간 제한이 있어 키보드로 바로 누를 수 있어야 한다
  useEffect(() => action.current?.focus({ preventScroll: true }), [t?.id])
  return (
    <div className="toast-area no-print" role="status">
      {t && (
        <div className="toast" key={t.id}>
          <span>{t.message}</span>
          {t.action && (
            <button
              ref={action}
              type="button"
              onClick={() => {
                t.action!.run()
                dismissToast()
              }}
            >
              {t.action.label}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

export function App() {
  const route = useRoute()
  const { ready, fatal, settings } = useStore()

  useEffect(() => {
    document.documentElement.dataset.pnl = settings.pnlColors
  }, [settings.pnlColors])

  useEffect(() => {
    window.scrollTo(0, route.page === 'trades' ? tradesScroll() : 0)
    // 화면이 바뀌면 키보드 위치를 본문으로. 자동 포커스된 칸이나 알림 버튼은 그대로 둔다
    const main = document.querySelector('main')
    if (main && !main.contains(document.activeElement) && !document.activeElement?.closest('.toast-area')) {
      main.focus({ preventScroll: true })
    }
  }, [route.page, route.param])

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (e.metaKey || e.ctrlKey || e.altKey || el.closest('input, textarea, select, dialog')) return
      if (e.code === 'KeyN') {
        e.preventDefault()
        navigate('/new')
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])

  return (
    <div className="shell">
      <nav className="sidebar no-print" aria-label="주 메뉴">
        <a className="brand" href="#/">
          매매일지
        </a>
        <ul>
          {nav.map((n) => (
            <li key={n.to}>
              <a href={`#${n.to}`} aria-current={n.pages.includes(route.page) ? 'page' : undefined}>
                <Icon name={n.icon} />
                <span>{n.label}</span>
              </a>
            </li>
          ))}
        </ul>
        <SyncChip />
      </nav>
      <main tabIndex={-1}>
        {fatal ? <Empty title="앱을 열 수 없어요" detail={fatal} /> : ready ? <Page route={route} /> : null}
      </main>
      <ToastView />
    </div>
  )
}
