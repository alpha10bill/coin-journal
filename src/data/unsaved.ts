// 새로고침이나 창 닫기 직전의 입력도 남도록, 동기적으로 쓰이는 localStorage에 둔다.
// (pagehide에서 시작한 IndexedDB 쓰기는 끝까지 간다는 보장이 없다)

const TEXT = 'coin-journal.unsaved:'
const DRAFT = 'coin-journal.draft:'

// 탭이 살아 있는 동안 잠금을 쥔다. 다른 탭이 입력 중인 글을 가져가지 않게 구분하는 용도.
const TAB = Math.random().toString(36).slice(2)
const LOCK = 'coin-journal-tab:'
void globalThis.navigator?.locks?.request(LOCK + TAB, () => new Promise<never>(() => {}))

async function openTabs(): Promise<Set<string>> {
  const held = (await globalThis.navigator?.locks?.query())?.held ?? []
  return new Set(held.flatMap((l) => (l.name?.startsWith(LOCK) ? [l.name.slice(LOCK.length)] : [])))
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* 저장 공간이 없으면 일반 저장 경로에 맡긴다 */
  }
}

function read<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') as T | null
  } catch {
    return null
  }
}

export const removeUnsaved = (key: string) => localStorage.removeItem(key)

const keys = (prefix: string) => Object.keys(localStorage).filter((k) => k.startsWith(prefix))

/* 자동 저장 글상자 */

/** 'trade:<id>:review' 또는 'day:<날짜>:text' */
export function holdText(target: string, value: string, base: string) {
  // 저장된 내용으로 되돌아왔으면 남겨 둘 것이 없다 (남기면 나중에 새 글을 덮는다)
  if (value === base) removeUnsaved(TEXT + target)
  else write(TEXT + target, { value, base, tab: TAB })
}

export function releaseText(target: string, saved: string) {
  if (read<{ value: string }>(TEXT + target)?.value === saved) removeUnsaved(TEXT + target)
}

/** 닫힌 탭이 남긴, 아직 저장되지 않은 글 */
export async function readUnsaved() {
  const alive = await openTabs()
  return keys(TEXT).flatMap((key) => {
    const [target, id, field] = key.slice(TEXT.length).split(':')
    const v = read<{ value: unknown; base: unknown; tab?: string }>(key)
    if (!v || typeof v.value !== 'string' || typeof v.base !== 'string' || v.value === v.base) return []
    if (v.tab && alive.has(v.tab)) return []
    return [{ key, target, id, field, value: v.value, base: v.base }]
  })
}

/* 매매 작성 폼의 임시 저장 */

export const loadDraft = <T>(key: string) => read<T>(DRAFT + key)
export const saveDraft = (key: string, value: unknown) => write(DRAFT + key, value)
export const clearDraft = (key: string) => removeUnsaved(DRAFT + key)
export const draftTexts = () => keys(DRAFT).map((k) => localStorage.getItem(k))
