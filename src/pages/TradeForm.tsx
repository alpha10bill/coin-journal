import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type InputHTMLAttributes, type ReactNode } from 'react'
import { saveTrade, updateSettings, useStore } from '../data/store.ts'
import { clearDraft, loadDraft, saveDraft } from '../data/unsaved.ts'
import { DEFAULT_MNQ_FEE, isNasdaq, MNQ_POINT_VALUE, netPnl, points, positionValue, quantity, roe } from '../lib/calc.ts'
import { toLocalInput } from '../lib/date.ts'
import { emptyForm, formFromTrade, parseNum, rebaseForm, rebaseOrigin, switchMarket, tradeFromForm, validate, type FormErrors, type FormValues } from '../lib/form.ts'
import { fmtMoney, fmtPct, fmtPoints, fmtPrice, fmtSigned, tone } from '../lib/format.ts'
import type { Trade } from '../lib/types.ts'
import { Empty, PageHeader, Segmented, TagPicker } from '../ui/common.tsx'
import { ImageAttach } from '../ui/Images.tsx'
import { leave, navigate } from '../ui/router.ts'
import { errorMessage, toast } from '../ui/toast.ts'

function Field({
  label,
  error,
  hint,
  children,
  ...props
}: { label: string; error?: string; hint?: ReactNode; children?: ReactNode } & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId()
  return (
    <div className={`field ${error ? 'invalid' : ''}`}>
      <label htmlFor={id}>{label}</label>
      {children ?? <input id={id} aria-invalid={!!error} aria-describedby={error ? `${id}-e` : undefined} {...props} />}
      {error ? (
        <span className="error" id={`${id}-e`}>
          {error}
        </span>
      ) : (
        hint && <span className="hint">{hint}</span>
      )}
    </div>
  )
}

interface Draft {
  values: FormValues
  /** 수정을 시작할 때의 원본. 새 매매면 null */
  base: Trade | null
}

export function TradeForm({ id }: { id: string }) {
  const { trades } = useStore()
  const existing = id ? trades.find((t) => t.id === id) : undefined
  const draftKey = id || 'new'
  const [initial, setInitial] = useState<(Draft & { restored: boolean }) | null>(null)
  const [version, setVersion] = useState(0)

  const fresh = useCallback((): Draft => {
    if (existing) return { values: formFromTrade(existing), base: existing }
    const last = [...trades].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
    return { values: emptyForm(last), base: null }
  }, [existing, trades])

  useEffect(() => {
    if (id && !existing) return
    const saved = loadDraft<Draft>(draftKey)
    const d = saved?.values
      ? { ...saved, values: { ...saved.values, market: saved.values.market ?? saved.base?.market ?? 'crypto' } }
      : null
    if (!d) setInitial({ ...fresh(), restored: false })
    else if (existing && d.base) {
      setInitial({
        values: rebaseForm(d.values, formFromTrade(d.base), formFromTrade(existing)),
        base: rebaseOrigin(d.values, d.base, existing),
        restored: true,
      })
    } else setInitial({ ...d, restored: true })
    // 처음 한 번만 채운다. 이후의 동기화가 입력 중인 값을 덮으면 안 된다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftKey, !!existing])

  if (id && !existing) {
    return (
      <Empty title="매매를 찾을 수 없어요" detail="삭제했거나 아직 동기화되지 않은 기록일 수 있어요.">
        <a className="btn" href="#/trades">
          매매 목록 보기
        </a>
      </Empty>
    )
  }
  if (!initial) return null
  return (
    <Editor
      key={version}
      {...initial}
      draftKey={draftKey}
      existing={existing}
      onDiscard={() => {
        clearDraft(draftKey)
        setInitial({ ...fresh(), restored: false })
        setVersion((v) => v + 1)
      }}
    />
  )
}

function Editor({
  values,
  base,
  restored,
  draftKey,
  existing,
  onDiscard,
}: Draft & { restored: boolean; draftKey: string; existing?: Trade; onDiscard: () => void }) {
  const { settings, trades } = useStore()
  const [v, setV] = useState(values)
  const [touched, setTouched] = useState(false)
  const [errors, setErrors] = useState<FormErrors>({})
  const [busy, setBusy] = useState(false)
  const [saving, setSaving] = useState(false)
  const formRef = useRef<HTMLFormElement>(null)
  const stash = useRef<Partial<Record<FormValues['market'], Partial<FormValues>>>>({})
  const scaledFee = useRef<string | null>(null)
  // 처음 상태로 고정한다. 글을 지우는 도중에 칸이 사라지면 안 된다
  const [notes] = useState(() => ({
    reason: !!(values.reason || base?.reason),
    lesson: !!(values.lesson || base?.lesson),
    open: !!(values.reason || values.review || values.lesson),
  }))

  /* 임시 저장: 화면을 벗어나거나 새로고침해도 작성 중인 내용이 남는다 */
  useEffect(() => {
    if (touched) saveDraft(draftKey, { values: v, base } satisfies Draft)
  }, [v, touched, base, draftKey])

  const update = useCallback((fn: (prev: FormValues) => FormValues) => {
    setTouched(true)
    setV(fn)
  }, [])
  const set = <K extends keyof FormValues>(key: K, value: FormValues[K]) => {
    update((prev) => ({ ...prev, [key]: value }))
    setErrors((e) => (e[key] ? { ...e, [key]: undefined } : e))
  }
  const input = (key: 'symbol' | 'entryPrice' | 'exitPrice' | 'leverage' | 'size' | 'fee' | 'funding' | 'pnlManual' | 'entryAt' | 'exitAt') => ({
    name: key,
    value: v[key],
    error: errors[key],
    onChange: (e: { target: { value: string } }) => set(key, e.target.value),
  })
  const decimal = { inputMode: 'decimal' as const, autoComplete: 'off' }

  const nasdaq = v.market === 'nasdaq'
  const unit = nasdaq ? 'USD' : 'USDT'
  const mnqFee = settings.mnqFee ?? DEFAULT_MNQ_FEE
  const chooseMarket = (m: FormValues['market']) => {
    if (m === v.market) return
    const { id, symbol, leverage, sizeMode, size, fee, funding } = v
    stash.current[v.market] = { id, symbol, leverage, sizeMode, size, fee, funding }
    const kept = stash.current[m]
    update((p) => (kept ? { ...p, ...kept, market: m } : switchMarket(p, m, lastOf(m))))
    setErrors({})
  }
  /** 저장해 둔 수수료를 손대지 않았다면, 계약 수를 바꿀 때 계약당 금액을 유지해 다시 계산한다 */
  const changeSize = (size: string) => {
    set('size', size)
    const count = parseNum(size)
    if (!existing || existing.market !== 'nasdaq' || !existing.size || !existing.fee || !count || count < 0) return
    const auto = (n: number) => String(Math.round((existing.fee / existing.size!) * n * 100) / 100)
    // 저장된 값, 방금 자동으로 넣은 값, 지금 계약 수의 자동 값(임시 저장 복원 뒤) 중 하나면 손대지 않은 것
    const before = parseNum(v.size)
    const untouched = v.fee === formFromTrade(existing).fee || v.fee === scaledFee.current || (!!before && v.fee === auto(before))
    if (!untouched) return
    scaledFee.current = auto(count)
    set('fee', scaledFee.current)
  }
  const preview = tradeFromForm(v, existing, mnqFee)
  const autoFee = tradeFromForm({ ...v, fee: '', status: 'closed' }, existing, mnqFee).fee
  const pnl = netPnl(preview)
  const qty = quantity(preview)
  const value = positionValue(preview)
  const closed = v.status === 'closed'

  const submit = async (e?: FormEvent) => {
    e?.preventDefault()
    if (saving) return
    if (busy) return toast('이미지 첨부가 끝나면 저장할 수 있어요')
    const found = validate(v)
    setErrors(found)
    const first = Object.keys(found)[0]
    if (first) {
      formRef.current?.querySelector<HTMLInputElement>(`[name="${first}"]`)?.focus()
      return toast('빨간색으로 표시한 칸을 확인해 주세요')
    }
    setSaving(true)
    try {
      const clashed = await saveTrade(tradeFromForm(v, existing, settings.mnqFee ?? DEFAULT_MNQ_FEE), base)
      setTouched(false)
      clearDraft(draftKey)
      toast(clashed ? '저장했어요. 그 사이 바뀐 이전 내용은 설정에 보관했어요' : '저장했어요')
      navigate(`/trade/${v.id}`, true)
    } catch (err) {
      setSaving(false)
      toast(`저장하지 못했어요. ${errorMessage(err)}`)
    }
  }

  const submitRef = useRef(submit)
  submitRef.current = submit
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && (e.key === 'Enter' || e.code === 'KeyS')) {
        e.preventDefault()
        // 입력 중인 칸(이미지 설명 등)이 먼저 반영되게 한 박자 늦춘다
        const focused = document.activeElement as HTMLElement | null
        focused?.blur()
        setTimeout(() => void submitRef.current(), 0)
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])

  const sameMarket = trades.filter((t) => isNasdaq(t) === nasdaq)
  const symbols = [...new Set(sameMarket.map((t) => t.symbol))]
  const lastOf = (market: FormValues['market']) =>
    trades.filter((t) => isNasdaq(t) === (market === 'nasdaq')).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
  const createTag = (field: 'setups' | 'emotions' | 'mistakes') => (tag: string) =>
    void updateSettings((s) => (s[field].includes(tag) ? s : { ...s, [field]: [...s[field], tag] }))

  return (
    <form className="page" ref={formRef} onSubmit={submit} noValidate>
      <PageHeader title={existing ? '매매 수정' : '매매 기록'} />
      {restored && (
        <div className="notice row between wrap">
          <span>작성 중이던 내용을 불러왔어요.</span>
          <button type="button" className="btn small" onClick={onDiscard}>
            {existing ? '수정 내용 버리기' : '새로 작성하기'}
          </button>
        </div>
      )}

      <section className="card">
        <h2>차트 이미지</h2>
        <ImageAttach large liveCaption images={v.images} onBusy={setBusy} onChange={(fn) => update((p) => ({ ...p, images: fn(p.images) }))} />
      </section>

      <section className="card">
        <div className="row wrap">
          {/* 저장한 매매의 시장은 바꾸지 않는다. 저장 위치와 계산 방식이 다르다 */}
          {existing ? (
            <span className="badge">{nasdaq ? '나스닥 MNQ' : '코인 선물'}</span>
          ) : (
            <Segmented
              label="시장"
              value={v.market}
              onChange={chooseMarket}
              options={[
                { value: 'crypto', label: '코인 선물' },
                { value: 'nasdaq', label: '나스닥 MNQ' },
              ]}
            />
          )}
          <Segmented
            label="방향"
            value={v.side}
            onChange={(x) => set('side', x)}
            options={[
              { value: 'long', label: '롱' },
              { value: 'short', label: '숏' },
            ]}
          />
          <Segmented
            label="상태"
            value={v.status}
            onChange={(x) => {
              set('status', x)
              if (x === 'closed' && !v.exitAt) set('exitAt', toLocalInput(new Date()))
            }}
            options={[
              { value: 'closed', label: '청산 완료' },
              { value: 'open', label: '보유 중' },
            ]}
          />
        </div>
        <div className="grid cols-3">
          <Field label="종목" {...input('symbol')} placeholder={nasdaq ? 'MNQ' : 'BTCUSDT'} list="symbols" autoCapitalize="characters" autoComplete="off" autoFocus={!existing && !v.symbol} />
          <datalist id="symbols">
            {symbols.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
          <Field label="진입 시각" type="datetime-local" {...input('entryAt')} />
          {closed && (
            <Field
              label="청산 시각"
              type="datetime-local"
              {...input('exitAt')}
              hint={!existing && v.entryAt && v.exitAt === values.exitAt ? '지금 시각을 채워 뒀어요. 다르면 고쳐 주세요' : undefined}
            />
          )}
          <Field label="진입가" {...input('entryPrice')} {...decimal} />
          {closed && <Field label="청산가" {...input('exitPrice')} {...decimal} />}
          {nasdaq ? (
            <Field
              label="계약 수"
              {...input('size')}
              onChange={(e) => changeSize(e.target.value)}
              inputMode="numeric"
              autoComplete="off"
              hint={`MNQ 1포인트 = $${MNQ_POINT_VALUE} × 계약 수`}
            />
          ) : (
            <Field label="레버리지 (배)" {...input('leverage')} {...decimal} />
          )}
        </div>
        {!nasdaq && (
        <div className="grid cols-3">
          <div className="field">
            <span className="label">크기 기준</span>
            <Segmented
              label="크기 기준"
              value={v.sizeMode}
              onChange={(x) => set('sizeMode', x)}
              options={[
                { value: 'margin', label: '증거금' },
                { value: 'qty', label: '코인 수량' },
              ]}
            />
          </div>
          <Field
            label={v.sizeMode === 'margin' ? '증거금 (USDT)' : '수량 (코인)'}
            {...input('size')}
            {...decimal}
            hint={
              qty !== null && value !== null
                ? v.sizeMode === 'margin'
                  ? `수량 ${fmtPrice(qty)} · 포지션 ${fmtMoney(value)} USDT`
                  : `포지션 ${fmtMoney(value)} USDT`
                : undefined
            }
          />
        </div>
        )}
        {closed && (
          <>
            <div className="grid cols-3">
              <Field
                label={`수수료 합계 (${unit})`}
                {...input('fee')}
                {...decimal}
                placeholder={nasdaq ? `자동 ${fmtMoney(autoFee)}` : '0'}
                hint={
                  !nasdaq ? undefined : mnqFee ? (
                    `비우면 계약당 ${fmtMoney(mnqFee)} USD로 계산해요`
                  ) : (
                    <>
                      <a href="#/settings">설정에서 계약당 수수료</a>를 넣으면 자동 계산돼요
                    </>
                  )
                }
              />
              {!nasdaq && (
                <Field label="펀딩비 (USDT)" {...input('funding')} inputMode="text" autoComplete="off" placeholder="0" hint="냈으면 -를 붙여요" />
              )}
              <Field
                label="실현손익 직접 입력 (선택)"
                {...input('pnlManual')}
                inputMode="text"
                autoComplete="off"
                hint={`적으면 계산값 대신 써요. 수수료${nasdaq ? '' : '·펀딩비'}까지 반영한 순손익`}
              />
            </div>
            <div className="preview" aria-live="polite">
              <span>예상 순손익</span>
              {pnl === null ? (
                <span className="muted">값을 입력하면 계산돼요</span>
              ) : (
                <strong className={tone(pnl)}>
                  {fmtSigned(pnl)} {unit}
                  {roe(preview) !== null && <small> {fmtPct(roe(preview), true)}</small>}
                  {nasdaq && points(preview) !== null && <small> {fmtPoints(points(preview))}</small>}
                </strong>
              )}
            </div>
          </>
        )}
      </section>

      <section className="card">
        <h2>복기 태그</h2>
        <TagPicker label="진입 셋업" options={settings.setups} value={v.setups} onChange={(x) => set('setups', x)} onCreate={createTag('setups')} />
        <TagPicker label="심리 상태" options={settings.emotions} value={v.emotions} onChange={(x) => set('emotions', x)} onCreate={createTag('emotions')} />
        <TagPicker label="실수" options={settings.mistakes} value={v.mistakes} onChange={(x) => set('mistakes', x)} onCreate={createTag('mistakes')} />
        <div className="field">
          <span className="label">원칙을 지켰나요?</span>
          <Segmented
            label="원칙 준수"
            value={v.followedRules === null ? 'none' : v.followedRules ? 'yes' : 'no'}
            onChange={(x) => set('followedRules', x === 'none' ? null : x === 'yes')}
            options={[
              { value: 'yes', label: '지켰어요' },
              { value: 'no', label: '어겼어요' },
              { value: 'none', label: '미체크' },
            ]}
          />
        </div>
      </section>

      <section className="card">
        <details open={notes.open}>
          <summary>{notes.reason || notes.lesson ? '글 기록' : '메모 (선택)'}</summary>
          {notes.reason || notes.lesson ? (
            (
              [
                ['reason', '진입 근거'],
                ['review', '복기'],
                ['lesson', '다음에는'],
              ] as const
            ).map(([key, label]) => (
              <div className="field" key={key}>
                <label htmlFor={`f-${key}`}>{label}</label>
                <textarea id={`f-${key}`} rows={key === 'lesson' ? 3 : 5} value={v[key]} onChange={(e) => set(key, e.target.value)} />
              </div>
            ))
          ) : (
            <div className="field">
              <textarea aria-label="메모" rows={3} placeholder="나중에 검색하고 싶은 말을 적어 두세요" value={v.review} onChange={(e) => set('review', e.target.value)} />
            </div>
          )}
        </details>
      </section>

      <div className="form-actions">
        <button type="button" className="btn" onClick={() => leave('/trades')}>
          나가기
        </button>
        <button type="submit" className="btn primary" disabled={saving}>
          저장하기 <kbd>⌘↵</kbd>
        </button>
      </div>
    </form>
  )
}
