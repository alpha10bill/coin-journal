import { useEffect, useRef, useState } from 'react'
import { addImage, canCaptureScreen, captureScreen } from '../data/images.ts'
import { imageUrl, useStore } from '../data/store.ts'
import type { ImageRef } from '../lib/types.ts'
import { Icon } from './Icon.tsx'
import { errorMessage, toast } from './toast.ts'

export function useImageUrl(path: string) {
  const [state, setState] = useState<{ url?: string; error?: string }>({})
  const [attempt, setAttempt] = useState(0)
  const { sync } = useStore()
  const failed = useRef(false)
  failed.current = !!state.error
  // 내려받지 못한 이미지는 다음 동기화나 인터넷 재연결 때 다시 시도한다
  useEffect(() => {
    if (failed.current) setAttempt((n) => n + 1)
  }, [sync.lastAt])
  useEffect(() => {
    let alive = true
    setState({})
    imageUrl(path).then(
      (url) => alive && setState({ url }),
      (e) => alive && setState({ error: errorMessage(e) }),
    )
    return () => {
      alive = false
    }
  }, [path, attempt])
  return state
}

export function StoredImage({ path, alt, onSettled }: { path: string; alt: string; onSettled?: () => void }) {
  const { url, error } = useImageUrl(path)
  const done = useRef(onSettled)
  done.current = onSettled
  useEffect(() => {
    if (error) done.current?.()
  }, [error])
  if (error) return <span className="img-placeholder">{error}</span>
  if (!url) return <span className="img-placeholder">불러오는 중</span>
  return <img src={url} alt={alt} onLoad={() => done.current?.()} onError={() => done.current?.()} />
}

function Lightbox({ image, onClose }: { image: ImageRef; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  return (
    <dialog ref={ref} className="lightbox" aria-label="첨부 이미지 크게 보기" onClose={onClose} onClick={() => ref.current?.close()}>
      <button type="button" className="icon-btn lightbox-close" aria-label="닫기" title="닫기 (Esc)">
        <Icon name="close" />
      </button>
      <StoredImage path={image.path} alt={image.caption || '첨부 이미지'} />
      {image.caption && <p>{image.caption}</p>}
    </dialog>
  )
}

/** 입력을 잠깐 멈추거나, Enter를 누르거나, 화면을 벗어날 때 저장한다 */
function Caption({
  label,
  value,
  delay,
  onCommit,
}: {
  label: string
  value: string
  delay: number
  onCommit: (v: string) => void
}) {
  const [text, setText] = useState(value)
  const latest = useRef(value)
  const saved = useRef(value)
  const commit = useRef(onCommit)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  commit.current = onCommit

  const flush = useRef(() => {
    clearTimeout(timer.current)
    if (latest.current === saved.current) return
    saved.current = latest.current
    commit.current(latest.current)
  }).current

  useEffect(() => {
    if (latest.current === saved.current && value !== saved.current) {
      latest.current = saved.current = value
      setText(value)
    }
  }, [value])
  useEffect(() => flush, [flush])

  return (
    <input
      aria-label={label}
      placeholder="설명 (선택)"
      value={text}
      onChange={(e) => {
        latest.current = e.target.value
        setText(e.target.value)
        clearTimeout(timer.current)
        if (delay) timer.current = setTimeout(flush, delay)
        else flush()
      }}
      onBlur={flush}
      onKeyDown={(e) => {
        // 폼 안에서 Enter가 매매 저장으로 이어지지 않게
        if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) {
          e.preventDefault()
          if (!e.nativeEvent.isComposing) flush()
        }
      }}
    />
  )
}

/** 붙여넣기(⌘V) · 끌어다 놓기 · 파일 선택 · 화면 캡처로 이미지를 붙인다 */
export function ImageAttach({
  images,
  onChange,
  onBusy,
  liveCaption = false,
  large = false,
}: {
  images: ImageRef[]
  onChange: (fn: (prev: ImageRef[]) => ImageRef[]) => void
  onBusy?: (busy: boolean) => void
  /** 입력할 때마다 바로 반영 (저장 비용이 없는 작성 폼용) */
  liveCaption?: boolean
  /** 캡처 속 글씨를 바로 읽을 수 있게 화면 폭에 맞춰 크게 */
  large?: boolean
}) {
  const [busy, setBusy] = useState(0)
  const [over, setOver] = useState(false)
  const [open, setOpen] = useState<ImageRef | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const change = useRef(onChange)
  change.current = onChange
  const largeRef = useRef(large)
  largeRef.current = large

  useEffect(() => onBusy?.(busy > 0), [busy, onBusy])

  const add = useRef(async (files: Blob[]) => {
    if (!files.length) return
    setBusy((n) => n + 1)
    try {
      for (const file of files) {
        const ref = await addImage(file)
        change.current((prev) => [...prev, ref])
      }
      if (largeRef.current) toast(files.length > 1 ? `이미지 ${files.length}장을 첨부했어요` : '이미지를 첨부했어요')
    } catch (e) {
      toast(errorMessage(e))
    } finally {
      setBusy((n) => n - 1)
    }
  }).current

  useEffect(() => {
    const imageFiles = (list: FileList | undefined | null) => Array.from(list ?? []).filter((f) => f.type.startsWith('image/'))
    const paste = (e: ClipboardEvent) => {
      const files = imageFiles(e.clipboardData?.files)
      if (!files.length) return
      // 표 계산 앱 복사처럼 글과 그림이 함께 오면, 글상자에서는 글 붙여넣기를 지킨다
      const typing = (e.target as HTMLElement).closest?.('textarea, input')
      if (typing && e.clipboardData?.getData('text/plain').trim()) return
      e.preventDefault()
      void add(files)
    }
    const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files')
    const dragover = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      setOver(true)
    }
    const dragleave = (e: DragEvent) => !e.relatedTarget && setOver(false)
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return
      // 놓치면 브라우저가 파일을 열면서 작성 중인 화면을 떠난다
      e.preventDefault()
      setOver(false)
      const images = imageFiles(e.dataTransfer?.files)
      if (!images.length) toast('이미지 파일만 첨부할 수 있어요 (PNG, JPG, WEBP, GIF)')
      void add(images)
    }
    window.addEventListener('paste', paste)
    window.addEventListener('dragover', dragover)
    window.addEventListener('dragleave', dragleave)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('paste', paste)
      window.removeEventListener('dragover', dragover)
      window.removeEventListener('dragleave', dragleave)
      window.removeEventListener('drop', drop)
    }
  }, [add])

  const capture = async () => {
    try {
      const blob = await captureScreen()
      if (blob) await add([blob])
    } catch (e) {
      toast(errorMessage(e))
    }
  }

  const dropzone = (
      <div className={`dropzone no-print ${over ? 'over' : ''}`}>
        <p>
          <kbd>⌘</kbd> <kbd>⌃</kbd> <kbd>⇧</kbd> <kbd>4</kbd> 로 영역을 캡처하고 <kbd>⌘</kbd> <kbd>V</kbd> 로 붙여넣으세요
        </p>
        <div className="row wrap center">
          <button type="button" className="btn small" onClick={() => input.current?.click()}>
            <Icon name="image" size={16} /> 파일 선택
          </button>
          {canCaptureScreen() && (
            <button type="button" className="btn small" onClick={capture}>
              <Icon name="screen" size={16} /> 창 캡처
            </button>
          )}
        </div>
        <span className="hint" aria-live="polite">
          {busy > 0 ? '이미지를 첨부하는 중' : '끌어다 놓아도 돼요'}
        </span>
        <input
          ref={input}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          multiple
          hidden
          onChange={(e) => {
            void add(Array.from(e.target.files ?? []))
            e.target.value = ''
          }}
        />
      </div>
  )
  const list = images.length > 0 && (
    <ul className="thumbs">
          {images.map((img, i) => (
            <li key={img.path}>
              <button type="button" className="thumb" onClick={() => setOpen(img)} aria-label={`이미지 ${i + 1} 크게 보기`}>
                <StoredImage path={img.path} alt={img.caption || `첨부 이미지 ${i + 1}`} />
              </button>
              <div className="row gap-s">
                <Caption
                  delay={liveCaption ? 0 : 400}
                  label={`이미지 ${i + 1} 설명`}
                  value={img.caption}
                  onCommit={(caption) => change.current((prev) => prev.map((p) => (p.path === img.path ? { ...p, caption } : p)))}
                />
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={`이미지 ${i + 1} 삭제`}
                  title="이미지 삭제"
                  onClick={() => {
                    onChange((prev) => prev.filter((p) => p.path !== img.path))
                    toast('이미지를 뺐어요', {
                      label: '되돌리기',
                      run: () =>
                        change.current((prev) =>
                          prev.some((p) => p.path === img.path) ? prev : [...prev.slice(0, i), img, ...prev.slice(i)],
                        ),
                    })
                  }}
                >
                  <Icon name="close" size={16} />
                </button>
              </div>
            </li>
          ))}
    </ul>
  )

  return (
    // 크게 보기에서는 캡처가 먼저, 첨부 영역이 아래
    <div className={`attach ${large ? 'large' : ''}`}>
      {large ? list : dropzone}
      {large ? dropzone : list}
      {open && <Lightbox image={open} onClose={() => setOpen(null)} />}
    </div>
  )
}
