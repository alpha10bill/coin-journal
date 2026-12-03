import { useState, type FormEvent } from 'react'
import {
  connectGitHub,
  discardConflict,
  disconnectGitHub,
  exportBackup,
  importBackup,
  restoreConflict,
  setTradeDeleted,
  syncNow,
  updateSettings,
  useStore,
} from '../data/store.ts'
import { DEFAULT_MNQ_FEE, tradeDate } from '../lib/calc.ts'
import { todayKey } from '../lib/date.ts'
import { parseNum } from '../lib/form.ts'
import type { JournalRecord } from '../lib/types.ts'
import { PageHeader, Segmented } from '../ui/common.tsx'
import { Icon } from '../ui/Icon.tsx'
import { errorMessage, toast } from '../ui/toast.ts'

const time = (iso: string) => new Date(iso).toLocaleString('ko-KR', { dateStyle: 'medium', timeStyle: 'short' })

function GitHubSection() {
  const { config, sync } = useStore()
  const [owner, setOwner] = useState(config?.owner ?? '')
  const [repo, setRepo] = useState(config?.repo ?? 'coin-journal-data')
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const connect = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    if (!owner.trim() || !repo.trim() || !token.trim()) return setError('세 칸을 모두 입력해 주세요.')
    setBusy(true)
    try {
      await connectGitHub({ owner: owner.trim(), repo: repo.trim(), token: token.trim() })
      setToken('')
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card">
      <h2>깃허브 동기화</h2>
      {config ? (
        <>
          <p>
            <b>
              {config.owner}/{config.repo}
            </b>
            에 연결돼 있어요.
          </p>
          <p className="muted" aria-live="polite">
            {sync.phase === 'syncing'
              ? '동기화하는 중'
              : sync.lastAt
                ? `마지막 동기화 ${time(sync.lastAt)}`
                : '아직 동기화하지 않았어요'}
            {sync.pending > 0 && ` · 올릴 기록 ${sync.pending}건`}
          </p>
          {sync.error && <p className="error">{sync.error}</p>}
          {sync.warnings.map((w) => (
            <p key={w} className="error">
              {w}
            </p>
          ))}
          <div className="row wrap">
            <button type="button" className="btn primary" disabled={sync.phase === 'syncing'} onClick={() => void syncNow()}>
              지금 동기화하기
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                disconnectGitHub()
                toast('이 기기에서 토큰을 지웠어요. 기록은 남아 있어요')
              }}
            >
              연결 해제하기
            </button>
          </div>
          <p className="hint">토큰이 만료되면 연결을 해제한 뒤 새 토큰으로 다시 연결하세요.</p>
        </>
      ) : (
        <>
          <ol className="steps">
            <li>
              <a href="https://github.com/new" target="_blank" rel="noreferrer">
                깃허브에서 새 저장소 만들기
              </a>
              : 이름 <code>coin-journal-data</code>, 반드시 <b>Private</b>
            </li>
            <li>
              <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer">
                Fine-grained 토큰 만들기
              </a>
              : Repository access는 <b>Only select repositories</b>에서 방금 만든 저장소만, Permissions는 <b>Contents → Read and write</b>
            </li>
            <li>아래에 입력하고 연결하기. 다른 Mac에서도 같은 방법으로 한 번만 하면 돼요.</li>
          </ol>
          <form onSubmit={connect} noValidate>
            <div className="grid cols-3">
              <div className="field">
                <label htmlFor="gh-owner">깃허브 아이디</label>
                <input id="gh-owner" value={owner} onChange={(e) => setOwner(e.target.value)} autoComplete="off" autoCapitalize="off" spellCheck={false} />
              </div>
              <div className="field">
                <label htmlFor="gh-repo">데이터 저장소 이름</label>
                <input id="gh-repo" value={repo} onChange={(e) => setRepo(e.target.value)} autoComplete="off" spellCheck={false} />
              </div>
              <div className="field">
                <label htmlFor="gh-token">토큰</label>
                <input id="gh-token" type="password" value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" placeholder="github_pat_…" />
              </div>
            </div>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <button type="submit" className="btn primary" disabled={busy}>
              {busy ? '연결하는 중' : '깃허브 연결하기'}
            </button>
          </form>
          <p className="hint">토큰은 이 브라우저에만 저장돼요. 공용 컴퓨터에서는 연결하지 마세요.</p>
        </>
      )}
    </section>
  )
}

function TagEditor({ field, label }: { field: 'setups' | 'emotions' | 'mistakes'; label: string }) {
  const { settings } = useStore()
  const [text, setText] = useState('')
  const add = (e: FormEvent) => {
    e.preventDefault()
    const tag = text.trim()
    if (tag) void updateSettings((s) => (s[field].includes(tag) ? s : { ...s, [field]: [...s[field], tag] }))
    setText('')
  }
  return (
    <div className="field">
      <span className="label">{label}</span>
      <div className="row wrap gap-s">
        {settings[field].map((tag) => (
          <button
            type="button"
            key={tag}
            className="chip"
            aria-label={`${tag} 태그 목록에서 빼기`}
            onClick={() => {
              void updateSettings((s) => ({ ...s, [field]: s[field].filter((t) => t !== tag) }))
              toast(`'${tag}' 태그를 목록에서 뺐어요`, {
                label: '되돌리기',
                run: () => void updateSettings((s) => (s[field].includes(tag) ? s : { ...s, [field]: [...s[field], tag] })),
              })
            }}
          >
            {tag} <Icon name="close" size={12} />
          </button>
        ))}
        <form onSubmit={add}>
          <input className="chip-input" aria-label={`새 ${label} 태그`} placeholder="+ 새 태그" maxLength={20} value={text} onChange={(e) => setText(e.target.value)} />
        </form>
      </div>
    </div>
  )
}

function MnqFee() {
  const { settings } = useStore()
  const [text, setText] = useState(String(settings.mnqFee ?? DEFAULT_MNQ_FEE))
  const [error, setError] = useState('')
  const save = (e?: FormEvent) => {
    e?.preventDefault()
    const value = parseNum(text)
    if (Number.isNaN(value) || (value !== null && value < 0)) return setError('0 이상의 숫자를 입력해 주세요')
    setError('')
    if ((value ?? 0) === (settings.mnqFee ?? DEFAULT_MNQ_FEE)) return
    void updateSettings((s) => ({ ...s, mnqFee: value ?? 0 })).then(() => toast('수수료를 저장했어요'))
  }
  return (
    <form className="field" onSubmit={save} noValidate>
      <label htmlFor="mnq-fee">계약당 왕복 수수료 (USD)</label>
      <input id="mnq-fee" inputMode="decimal" autoComplete="off" placeholder="0" value={text} onChange={(e) => setText(e.target.value)} onBlur={() => save()} />
      {error ? (
        <span className="error">{error}</span>
      ) : (
        <span className="hint">진입과 청산을 합친 1계약 비용이에요. 증권사 값을 넣으세요. 이미 저장한 매매는 바뀌지 않아요.</span>
      )}
    </form>
  )
}

function describeRecord(r: JournalRecord): { title: string; body: string } {
  if (r.kind === 'trade') {
    return {
      title: `매매 ${r.symbol} ${tradeDate(r)}${r.deleted ? ' (삭제됨)' : ''}`,
      body: [`진입 근거: ${r.reason}`, `복기: ${r.review}`, `다음에는: ${r.lesson}`, '', JSON.stringify(r, null, 2)].join('\n'),
    }
  }
  if (r.kind === 'day') return { title: `${r.id} 일지 메모`, body: r.text }
  return { title: '태그·표시 설정', body: JSON.stringify(r, null, 2) }
}

export function Settings() {
  const { settings, conflicts, trash } = useStore()
  const [busy, setBusy] = useState(false)

  const download = async () => {
    setBusy(true)
    try {
      const { json, missing } = await exportBackup()
      const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }))
      const a = document.createElement('a')
      a.href = url
      a.download = `매매일지-백업-${todayKey()}.json`
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
      toast(missing ? `백업했어요. 이미지 ${missing}개는 내려받지 못해 빠졌어요` : '백업 파일을 내려받았어요')
    } catch (e) {
      toast(`백업하지 못했어요. ${errorMessage(e)}`)
    } finally {
      setBusy(false)
    }
  }

  const upload = async (file: File) => {
    try {
      const { added, skipped } = await importBackup(await file.text())
      toast(`${added}건을 가져왔어요${skipped ? `, ${skipped}건은 이미 최신이에요` : ''}`)
    } catch (e) {
      toast(errorMessage(e))
    }
  }

  return (
    <>
      <PageHeader title="설정" />
      <GitHubSection />

      <section className="card">
        <h2>태그 관리</h2>
        <TagEditor field="setups" label="진입 셋업" />
        <TagEditor field="emotions" label="심리 상태" />
        <TagEditor field="mistakes" label="실수" />
        <p className="hint">목록에서 빼도 이미 기록한 매매의 태그는 그대로 남아요.</p>
      </section>

      <section className="card">
        <h2>나스닥 (MNQ)</h2>
        <MnqFee key={settings.mnqFee ?? 'none'} />
      </section>

      <section className="card">
        <h2>손익 색상</h2>
        <Segmented
          label="손익 색상"
          value={settings.pnlColors}
          onChange={(pnlColors) => void updateSettings((s) => ({ ...s, pnlColors }))}
          options={[
            { value: 'global', label: '수익 초록 · 손실 빨강' },
            { value: 'kr', label: '수익 빨강 · 손실 파랑' },
          ]}
        />
      </section>

      <section className="card">
        <h2>백업</h2>
        <p className="muted">모든 기록과 이미지를 파일 하나로 내려받거나 다시 가져와요.</p>
        <div className="row wrap">
          <button type="button" className="btn" disabled={busy} onClick={() => void download()}>
            {busy ? '백업 만드는 중' : '백업 파일 내려받기'}
          </button>
          <label className="btn file-btn">
            백업 파일 가져오기
            <input
              type="file"
              accept="application/json,.json"
              className="visually-hidden"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) void upload(f)
                e.target.value = ''
              }}
            />
          </label>
        </div>
      </section>

      {conflicts.length > 0 && (
        <section className="card">
          <h2>보관된 이전 버전 {conflicts.length}건</h2>
          <p className="muted">두 기기에서 같은 기록을 고쳤을 때 밀려난 내용이에요. 이 기기에만 보관돼요.</p>
          {conflicts.map((c) => {
            const d = describeRecord(c.data)
            return (
              <details key={c.id}>
                <summary>
                  {d.title} <span className="hint">{time(c.savedAt)}</span>
                </summary>
                <p className="hint">{c.reason}</p>
                <pre>{d.body}</pre>
                <div className="row wrap">
                  <button type="button" className="btn small" onClick={() => void restoreConflict(c.id!).then(() => toast('이 버전으로 되돌렸어요'))}>
                    이 버전 복원하기
                  </button>
                  <button
                    type="button"
                    className="btn small danger"
                    onClick={() =>
                      void discardConflict(c.id!).then((undo) => toast('보관본을 지웠어요', { label: '되돌리기', run: () => void undo() }))
                    }
                  >
                    보관본 지우기
                  </button>
                </div>
              </details>
            )
          })}
        </section>
      )}

      {trash.length > 0 && (
        <section className="card">
          <h2>삭제한 매매 {trash.length}건</h2>
          <ul className="plain">
            {trash.map((t) => (
              <li key={t.id} className="row between">
                <span>
                  {tradeDate(t)} {t.symbol}
                </span>
                <button type="button" className="btn small" onClick={() => void setTradeDeleted(t.id, false).then(() => toast('매매를 되살렸어요'))}>
                  되살리기
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}
