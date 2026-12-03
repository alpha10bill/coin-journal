import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { holdText, releaseText } from '../data/unsaved.ts'

export function PageHeader({ title, sub, children }: { title: ReactNode; sub?: ReactNode; children?: ReactNode }) {
  return (
    <header className="page-header no-print">
      <div>
        <h1>{title}</h1>
        {sub && <p className="muted">{sub}</p>}
      </div>
      {children && <div className="row wrap">{children}</div>}
    </header>
  )
}

export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: { value: T; label: string }[]
  onChange: (v: T) => void
}) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((o) => (
        <button type="button" key={o.value} aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Stat({ label, value, tone = '', sub }: { label: string; value: ReactNode; tone?: string; sub?: ReactNode }) {
  return (
    <div className="stat">
      <div className="stat-label">{label}</div>
      <div className={`stat-value ${tone}`}>{value}</div>
      {sub && <div className="stat-sub">{sub}</div>}
    </div>
  )
}

export function Empty({ title, detail, children }: { title: string; detail?: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <strong>{title}</strong>
      {detail && <p className="muted">{detail}</p>}
      {children && <div className="row wrap">{children}</div>}
    </div>
  )
}

export function TagPicker({
  label,
  options,
  value,
  onChange,
  onCreate,
}: {
  label: string
  options: string[]
  value: string[]
  onChange: (v: string[]) => void
  onCreate: (tag: string) => void
}) {
  const [adding, setAdding] = useState(false)
  const [text, setText] = useState('')
  const all = [...options, ...value.filter((v) => !options.includes(v))]
  const commit = () => {
    const tag = text.trim()
    if (tag) {
      if (!options.includes(tag)) onCreate(tag)
      if (!value.includes(tag)) onChange([...value, tag])
    }
    setText('')
    setAdding(false)
  }
  return (
    <fieldset className="tags">
      <legend>{label}</legend>
      <div className="row wrap gap-s">
        {all.map((tag) => (
          <button
            type="button"
            key={tag}
            className="chip"
            aria-pressed={value.includes(tag)}
            onClick={() => onChange(value.includes(tag) ? value.filter((v) => v !== tag) : [...value, tag])}
          >
            {tag}
          </button>
        ))}
        {adding ? (
          <input
            className="chip-input"
            autoFocus
            aria-label={`새 ${label} 태그`}
            value={text}
            maxLength={20}
            onChange={(e) => setText(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return
              if (e.key === 'Enter') {
                e.preventDefault()
                commit()
              }
              if (e.key === 'Escape') {
                setText('')
                setAdding(false)
              }
            }}
          />
        ) : (
          <button type="button" className="chip ghost" onClick={() => setAdding(true)}>
            + 추가
          </button>
        )}
      </div>
    </fieldset>
  )
}

/** 입력을 멈추면 알아서 저장하는 글상자 */
export function AutoText({
  target,
  label,
  value,
  placeholder,
  rows = 5,
  labelHidden = false,
  onSave,
}: {
  /** 저장 전에 창이 닫혀도 되살릴 수 있게 하는 식별자 */
  target: string
  label: string
  value: string
  placeholder?: string
  rows?: number
  /** 바깥에 이미 제목이 있을 때 */
  labelHidden?: boolean
  onSave: (value: string, base: string) => Promise<unknown>
}) {
  const id = useId()
  const [text, setText] = useState(value)
  const [status, setStatus] = useState<'' | 'editing' | 'saved' | 'error'>('')
  const latest = useRef(value)
  const base = useRef(value)
  const save = useRef(onSave)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  save.current = onSave

  const flush = useRef(() => {
    clearTimeout(timer.current)
    if (latest.current === base.current) return
    const next = latest.current
    const prev = base.current
    base.current = next
    save.current(next, prev).then(
      () => {
        releaseText(target, next)
        setStatus(latest.current === next ? 'saved' : 'editing')
      },
      () => {
        base.current = prev
        setStatus('error')
      },
    )
  }).current

  useEffect(() => {
    // 입력 중이 아닐 때만 바깥에서 바뀐 값(동기화 등)을 받아들인다
    if (latest.current === base.current && value !== base.current) {
      latest.current = base.current = value
      setText(value)
    }
  }, [value])

  useEffect(() => {
    window.addEventListener('pagehide', flush)
    return () => {
      window.removeEventListener('pagehide', flush)
      flush()
    }
  }, [flush])

  return (
    <div className="field">
      <div className="row between">
        <label htmlFor={id} className={labelHidden ? 'visually-hidden' : undefined}>
          {label}
        </label>
        <span className="hint" aria-live="polite">
          {status === 'saved' ? '저장됨' : status === 'error' ? '저장하지 못했어요. 내용을 복사해 두세요' : ''}
        </span>
      </div>
      <textarea
        id={id}
        rows={rows}
        value={text}
        placeholder={placeholder}
        onChange={(e) => {
          latest.current = e.target.value
          holdText(target, e.target.value, base.current)
          setText(e.target.value)
          setStatus('editing')
          clearTimeout(timer.current)
          timer.current = setTimeout(flush, 800)
        }}
        onBlur={flush}
      />
    </div>
  )
}
