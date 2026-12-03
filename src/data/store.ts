import { useSyncExternalStore } from 'react'
import { tradeDate } from '../lib/calc.ts'
import { merge3, sameRecord } from '../lib/merge.ts'
import { pathFor, serialize, SETTINGS_PATH, tradePath } from '../lib/records.ts'
import { DEFAULT_SETTINGS, type DayNote, type JournalRecord, type Settings, type Trade } from '../lib/types.ts'
import { fromBase64, mimeFor, toBase64 } from './bytes.ts'
import { toast } from '../ui/toast.ts'
import { dirtyEntry, openJournalDB, type ConflictEntry, type DB } from './db.ts'
import { githubRemote, type GitHubConfig } from './github.ts'
import { syncOnce } from './sync.ts'
import { draftTexts, readUnsaved, removeUnsaved } from './unsaved.ts'

export interface SyncStatus {
  phase: 'off' | 'idle' | 'syncing' | 'error'
  lastAt: string | null
  error: string | null
  warnings: string[]
  /** 아직 올리지 않은 기록 수 */
  pending: number
}

export interface AppState {
  ready: boolean
  fatal: string | null
  trades: Trade[]
  trash: Trade[]
  days: Record<string, DayNote>
  settings: Settings
  conflicts: ConflictEntry[]
  config: GitHubConfig | null
  sync: SyncStatus
}

const CONFIG_KEY = 'coin-journal.github'
const LAST_SYNC_KEY = 'coin-journal.lastSync'

function readConfig(): GitHubConfig | null {
  try {
    const c = JSON.parse(localStorage.getItem(CONFIG_KEY) ?? 'null')
    return c?.owner && c?.repo && c?.token ? c : null
  } catch {
    return null
  }
}

let state: AppState = {
  ready: false,
  fatal: null,
  trades: [],
  trash: [],
  days: {},
  settings: DEFAULT_SETTINGS,
  conflicts: [],
  config: null,
  sync: { phase: 'off', lastAt: null, error: null, warnings: [], pending: 0 },
}
const listeners = new Set<() => void>()
const set = (patch: Partial<AppState>) => {
  state = { ...state, ...patch }
  listeners.forEach((l) => l())
}
const setSync = (patch: Partial<SyncStatus>) => set({ sync: { ...state.sync, ...patch } })

export const useStore = () =>
  useSyncExternalStore(
    (l) => (listeners.add(l), () => void listeners.delete(l)),
    () => state,
  )
export const getState = () => state

let db: DB
const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('coin-journal') : null

async function reload() {
  const [stored, conflicts] = await Promise.all([db.getAll('records'), db.getAll('conflicts')])
  // 같은 브라우저에 남아 있던 이전 버전 탭이 다른 경로에 만든 사본은 보이지 않게 한다
  const entries = stored.filter((e) => e.path === pathFor(e.data))
  const trades: Trade[] = []
  const trash: Trade[] = []
  const days: Record<string, DayNote> = {}
  let settings = DEFAULT_SETTINGS
  for (const { data } of entries) {
    if (data.kind === 'trade') (data.deleted ? trash : trades).push(data)
    else if (data.kind === 'day') {
      if (!data.deleted) days[data.id] = data
    } else settings = data
  }
  const newestFirst = (a: Trade, b: Trade) =>
    tradeDate(b).localeCompare(tradeDate(a)) || (b.exitAt || b.entryAt).localeCompare(a.exitAt || a.entryAt)
  set({
    trades: trades.sort(newestFirst),
    trash: trash.sort(newestFirst),
    days,
    settings,
    conflicts: conflicts.reverse(),
    sync: { ...state.sync, pending: entries.filter((e) => e.dirty).length },
  })
}

async function changed() {
  await reload()
  channel?.postMessage('changed')
}

export async function initStore() {
  try {
    db = await openJournalDB()
    const config = readConfig()
    let lastAt: string | null = null
    try {
      lastAt = localStorage.getItem(LAST_SYNC_KEY)
    } catch {
      /* 저장소를 못 쓰는 환경 */
    }
    set({ config, sync: { ...state.sync, phase: config ? 'idle' : 'off', lastAt } })
    await reload()
    set({ ready: true })
  } catch (e) {
    set({ ready: true, fatal: `브라우저 저장소를 열지 못했어요. 시크릿 창이라면 일반 창에서 열어 주세요. (${String(e)})` })
    return
  }
  await recoverUnsaved()
  channel?.addEventListener('message', () => void reload())
  // 다른 탭에서 연결을 바꾸거나 끊으면 이 탭도 따라간다
  window.addEventListener('storage', (e) => e.key === CONFIG_KEY && adoptConfig(readConfig()))
  window.addEventListener('focus', () => requestSync(0))
  window.addEventListener('online', () => requestSync(0))
  setInterval(() => document.visibilityState === 'visible' && requestSync(0), 5 * 60_000)
  // 브라우저가 공간 부족 때 임의로 지우지 않도록 요청
  void navigator.storage?.persist?.()
  void cleanupOrphanImages()
  requestSync(0)
}

/* ---------- 동기화 ---------- */

let timer: ReturnType<typeof setTimeout> | undefined
let running: Promise<void> | null = null
let again = false

export function requestSync(delay = 2500) {
  if (!state.config) return
  clearTimeout(timer)
  timer = setTimeout(() => void syncNow(), delay)
}

function adoptConfig(config: GitHubConfig | null) {
  if (JSON.stringify(config) === JSON.stringify(state.config)) return
  set({ config, sync: { ...state.sync, phase: config ? 'idle' : 'off', error: null, warnings: [] } })
}

export function syncNow(): Promise<void> {
  if (running) {
    again = true
    return running
  }
  const run = async () => {
    // 메모리의 값은 다른 탭에서 바뀌었을 수 있다
    const cfg = readConfig()
    adoptConfig(cfg)
    if (!cfg) return
    setSync({ phase: 'syncing', error: null })
    try {
      const work = () => syncOnce(db, githubRemote(cfg), `${cfg.owner}/${cfg.repo}`)
      const result = navigator.locks ? await navigator.locks.request('coin-journal-sync', work) : await work()
      const lastAt = new Date().toISOString()
      localStorage.setItem(LAST_SYNC_KEY, lastAt)
      setSync({ phase: state.config ? 'idle' : 'off', lastAt, warnings: result.warnings })
      if (result.conflicts) toast(`두 기기의 수정이 겹친 기록이 ${result.conflicts}건 있어요. 설정에서 이전 버전을 확인하세요`)
    } catch (e) {
      setSync({ phase: state.config ? 'error' : 'off', error: e instanceof Error ? e.message : String(e) })
    }
    await changed()
  }
  running = run().finally(() => {
    running = null
    if (again) {
      again = false
      requestSync(500)
    }
  })
  return running
}

export async function connectGitHub(cfg: GitHubConfig) {
  const info = await githubRemote(cfg).info()
  if (!info.private) throw new Error('공개 저장소예요. 일지는 Private 저장소에만 저장할 수 있어요.')
  localStorage.setItem(CONFIG_KEY, JSON.stringify(cfg))
  set({ config: cfg })
  await syncNow()
}

export function disconnectGitHub() {
  clearTimeout(timer)
  localStorage.removeItem(CONFIG_KEY)
  set({ config: null, sync: { ...state.sync, phase: 'off', error: null, warnings: [] } })
}

/* ---------- 기록 저장 ---------- */

/** 두 기기 시계가 달라도 수정 순서가 뒤집히지 않게 이전 값보다는 항상 뒤로 */
function stamp(prev?: JournalRecord): string {
  const now = Date.now()
  const before = prev ? Date.parse(prev.updatedAt) : 0
  return new Date(Math.max(now, before + 1)).toISOString()
}

/** 최신 저장본을 읽어 고치고 쓰는 것을 한 트랜잭션으로 처리 */
async function mutate<T extends JournalRecord>(
  path: string,
  fn: (prev: T | undefined) => { next: T; lost?: { data: T; reason: string } } | null,
) {
  const tx = db.transaction(['records', 'conflicts'], 'readwrite')
  const store = tx.objectStore('records')
  const entry = await store.get(path)
  const out = fn(entry?.data as T | undefined)
  if (out) {
    if (out.lost) {
      await tx.objectStore('conflicts').add({ path, ...out.lost, savedAt: new Date().toISOString() })
    }
    await store.put(dirtyEntry(path, { ...out.next, updatedAt: stamp(entry?.data) }, entry))
  }
  await tx.done
  if (out) {
    await changed()
    requestSync()
  }
  return !!out?.lost
}

/** base: 편집을 시작할 때의 내용. 그 사이 바뀐 항목 중 직접 고치지 않은 것은 최신 값을 지킨다. */
export function saveTrade(trade: Trade, base: Trade | null) {
  return mutate<Trade>(pathFor(trade), (prev) => {
    if (!prev || !base || sameRecord(prev, base)) return { next: trade }
    const { merged, clashed } = merge3(base, trade, prev, 'ours')
    delete merged.deleted
    return { next: merged, lost: clashed ? { data: prev, reason: '편집하는 동안 다른 곳에서 바뀐 내용' } : undefined }
  })
}

type TextField = 'review' | 'lesson'

export function patchTradeText(id: string, field: TextField, value: string, base: string) {
  return mutate<Trade>(tradePath(id), (prev) => {
    if (!prev || prev[field] === value) return null
    return {
      next: { ...prev, [field]: value },
      lost: prev[field] !== base ? { data: prev, reason: '입력하는 동안 다른 곳에서 바뀐 내용' } : undefined,
    }
  })
}

export function updateTrade(id: string, fn: (t: Trade) => Trade) {
  return mutate<Trade>(tradePath(id), (prev) => (prev ? { next: fn(prev) } : null))
}

export const setTradeDeleted = (id: string, deleted: boolean) => updateTrade(id, (t) => ({ ...t, deleted }))

export function updateDay(date: string, fn: (d: DayNote) => DayNote, baseText?: string) {
  return mutate<DayNote>(`days/${date}.json`, (prev) => {
    const current: DayNote =
      prev && !prev.deleted ? prev : { kind: 'day', id: date, text: '', images: [], updatedAt: new Date(0).toISOString() }
    const next = fn(current)
    if (serialize(next) === serialize(current)) return null
    return {
      next,
      lost:
        baseText !== undefined && current.text !== baseText && current.text !== next.text
          ? { data: current, reason: '입력하는 동안 다른 곳에서 바뀐 내용' }
          : undefined,
    }
  })
}

export function updateSettings(fn: (s: Settings) => Settings) {
  return mutate<Settings>(SETTINGS_PATH, (prev) => ({ next: fn(prev ?? DEFAULT_SETTINGS) }))
}

export async function restoreConflict(id: number) {
  const c = await db.get('conflicts', id)
  if (!c) return
  await mutate(c.path, (prev) => ({
    next: c.data,
    lost: prev ? { data: prev, reason: '보관본을 복원하기 전의 내용' } : undefined,
  }))
  await db.delete('conflicts', id)
  await changed()
}

export async function discardConflict(id: number) {
  const entry = await db.get('conflicts', id)
  await db.delete('conflicts', id)
  await changed()
  return async () => {
    if (entry) await db.put('conflicts', entry)
    await changed()
  }
}

/* ---------- 새로고침·창 닫기 직전에 적던 글 ---------- */

async function recoverUnsaved() {
  for (const u of await readUnsaved()) {
    try {
      const clashed =
        u.target === 'trade'
          ? await patchTradeText(u.id, u.field as TextField, u.value, u.base)
          : await updateDay(u.id, (d) => ({ ...d, text: u.value }), u.base)
      removeUnsaved(u.key)
      if (clashed) toast('저장 전에 닫혔던 글을 되살렸어요. 이전 내용은 설정에 보관했어요')
    } catch {
      /* 다음에 열 때 다시 시도한다 */
    }
  }
}

/* ---------- 이미지 ---------- */

export async function storeImage(path: string, data: ArrayBuffer, type: string) {
  await db.put('images', { path, data, type, remoteSha: null, createdAt: Date.now() })
}

const urlCache = new Map<string, Promise<string>>()

export function imageUrl(path: string): Promise<string> {
  let p = urlCache.get(path)
  if (!p) {
    p = loadImageBytes(path).then(({ data, type }) => URL.createObjectURL(new Blob([data], { type })))
    p.catch(() => urlCache.delete(path))
    urlCache.set(path, p)
  }
  return p
}

async function loadImageBytes(path: string): Promise<{ data: ArrayBuffer; type: string }> {
  let img = await db.get('images', path)
  if (img?.data) return { data: img.data, type: img.type }
  // 다른 기기에서 올린 이미지는 처음 볼 때 내려받는다
  if (!img?.remoteSha) {
    await running
    img = await db.get('images', path)
  }
  if (img?.data) return { data: img.data, type: img.type }
  if (!img?.remoteSha || !state.config) throw new Error('이미지가 아직 동기화되지 않았어요')
  const data = await githubRemote(state.config).readBlob(img.remoteSha)
  await db.put('images', { ...img, data })
  return { data, type: img.type }
}

/** 저장하지 않고 버린 첨부 파일 정리 (하루 지난 것만) */
async function cleanupOrphanImages() {
  const used = new Set<string>()
  const collect = (v: unknown) => {
    for (const m of JSON.stringify(v ?? null).matchAll(/images\/[A-Za-z0-9_-]+\.(?:png|jpg|jpeg|webp|gif)/g)) used.add(m[0])
  }
  collect(draftTexts())
  const tx = db.transaction(['records', 'conflicts', 'images'], 'readwrite')
  collect(await tx.objectStore('records').getAll())
  collect(await tx.objectStore('conflicts').getAll())
  for (const img of await tx.objectStore('images').getAll()) {
    if (!used.has(img.path) && !img.remoteSha && Date.now() - img.createdAt > 86_400_000) {
      await tx.objectStore('images').delete(img.path)
    }
  }
  await tx.done
}

/* ---------- 백업 ---------- */

export async function exportBackup(): Promise<{ json: string; missing: number }> {
  const records = (await db.getAll('records')).map((e) => e.data)
  const paths = new Set(records.flatMap((r) => (r.kind === 'settings' ? [] : r.images.map((i) => i.path))))
  const images: { path: string; base64: string }[] = []
  let missing = 0
  for (const path of paths) {
    try {
      images.push({ path, base64: toBase64((await loadImageBytes(path)).data) })
    } catch {
      missing += 1
    }
  }
  return {
    json: JSON.stringify({ app: 'coin-journal', version: 1, exportedAt: new Date().toISOString(), records, images }),
    missing,
  }
}

export async function importBackup(text: string): Promise<{ added: number; skipped: number }> {
  const { parseBackup } = await import('./backup.ts')
  const backup = parseBackup(text)
  for (const img of backup.images) {
    const existing = await db.get('images', img.path)
    if (!existing?.data) {
      await db.put('images', {
        path: img.path,
        data: fromBase64(img.base64),
        type: mimeFor(img.path),
        remoteSha: existing?.remoteSha ?? null,
        createdAt: Date.now(),
      })
    }
  }
  let added = 0
  let skipped = 0
  for (const record of backup.records) {
    const tx = db.transaction(['records', 'conflicts'], 'readwrite')
    const store = tx.objectStore('records')
    const path = pathFor(record)
    const entry = await store.get(path)
    // 같은 기록이 이미 있으면 더 최근에 수정한 쪽을 남기고, 다른 쪽은 보관한다
    const take = !entry || record.updatedAt > entry.data.updatedAt
    if (entry && !sameRecord(entry.data, record)) {
      await tx.objectStore('conflicts').add({
        path,
        data: take ? entry.data : record,
        reason: take ? '백업을 가져오기 전의 내용' : '백업 파일에 있던 다른 버전',
        savedAt: new Date().toISOString(),
      })
    }
    if (take) {
      await store.put(dirtyEntry(path, record, entry))
      added += 1
    } else skipped += 1
    await tx.done
  }
  await changed()
  requestSync()
  return { added, skipped }
}
