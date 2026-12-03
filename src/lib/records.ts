import { DEFAULT_SETTINGS, type DayNote, type ImageRef, type JournalRecord, type Settings, type Trade } from './types.ts'

export const SETTINGS_PATH = 'settings.json'
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/
export const IMAGE_PATH_RE = /^images\/[A-Za-z0-9_-]{1,64}\.(png|jpg|jpeg|webp|gif)$/

export function pathFor(r: JournalRecord): string {
  if (r.kind === 'trade') return `trades/${r.id}.json`
  if (r.kind === 'day') return `days/${r.id}.json`
  return SETTINGS_PATH
}

export function isRecordPath(path: string): boolean {
  return path === SETTINGS_PATH || /^trades\/[A-Za-z0-9_-]{1,64}\.json$/.test(path) || /^days\/\d{4}-\d{2}-\d{2}\.json$/.test(path)
}

const str = (v: unknown, d = '') => (typeof v === 'string' ? v : d)
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const strList = (v: unknown, d: string[] = []) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : d)
const images = (v: unknown): ImageRef[] =>
  Array.isArray(v)
    ? v
        .filter((x) => x && typeof x.path === 'string' && IMAGE_PATH_RE.test(x.path))
        .map((x) => ({ path: x.path as string, caption: str(x.caption) }))
    : []

/** 원격 저장소·백업 파일처럼 밖에서 온 데이터를 안전한 모양으로 맞춘다. 못 쓰는 데이터면 null. */
export function normalizeRecord(raw: unknown): JournalRecord | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const updatedAt = str(r.updatedAt, '1970-01-01T00:00:00.000Z')
  const deleted = r.deleted === true ? { deleted: true as const } : {}

  if (r.kind === 'trade') {
    if (!ID_RE.test(str(r.id))) return null
    const t: Trade = {
      kind: 'trade',
      id: str(r.id),
      symbol: str(r.symbol),
      side: r.side === 'short' ? 'short' : 'long',
      entryAt: str(r.entryAt),
      exitAt: str(r.exitAt) || null,
      entryPrice: num(r.entryPrice),
      exitPrice: num(r.exitPrice),
      leverage: num(r.leverage) ?? 1,
      sizeMode: r.sizeMode === 'qty' ? 'qty' : 'margin',
      size: num(r.size),
      fee: num(r.fee) ?? 0,
      funding: num(r.funding) ?? 0,
      pnlManual: num(r.pnlManual),
      setups: strList(r.setups),
      emotions: strList(r.emotions),
      mistakes: strList(r.mistakes),
      followedRules: typeof r.followedRules === 'boolean' ? r.followedRules : null,
      reason: str(r.reason),
      review: str(r.review),
      lesson: str(r.lesson),
      images: images(r.images),
      createdAt: str(r.createdAt, updatedAt),
      updatedAt,
      ...deleted,
    }
    return t
  }
  if (r.kind === 'day') {
    if (!DAY_RE.test(str(r.id))) return null
    const d: DayNote = { kind: 'day', id: str(r.id), text: str(r.text), images: images(r.images), updatedAt, ...deleted }
    return d
  }
  if (r.kind === 'settings') {
    const s: Settings = {
      kind: 'settings',
      id: 'settings',
      setups: strList(r.setups, DEFAULT_SETTINGS.setups),
      emotions: strList(r.emotions, DEFAULT_SETTINGS.emotions),
      mistakes: strList(r.mistakes, DEFAULT_SETTINGS.mistakes),
      pnlColors: r.pnlColors === 'kr' ? 'kr' : 'global',
      updatedAt,
    }
    return s
  }
  return null
}

/** 키 순서를 고정해 같은 내용이면 항상 같은 바이트가 되게 한다. */
export function serialize(r: JournalRecord): string {
  const sorted = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(sorted)
    if (v && typeof v === 'object') {
      return Object.fromEntries(
        Object.keys(v as object)
          .sort()
          .map((k) => [k, sorted((v as Record<string, unknown>)[k])]),
      )
    }
    return v
  }
  return JSON.stringify(sorted(r), null, 2) + '\n'
}

export function newId(): string {
  const rand = crypto.getRandomValues(new Uint8Array(5))
  return Date.now().toString(36) + '-' + Array.from(rand, (b) => b.toString(16).padStart(2, '0')).join('')
}
