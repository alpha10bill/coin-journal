import { serialize } from './records.ts'
import type { ImageRef, JournalRecord } from './types.ts'

/** 따로 합치면 앞뒤가 안 맞을 수 있어 한 묶음으로 다루는 필드 */
const GROUPS: Partial<Record<JournalRecord['kind'], string[][]>> = {
  trade: [
    ['market', 'pointValue', 'sizeMode', 'size'],
    ['exitAt', 'exitPrice', 'pnlManual'],
  ],
}
const TAG_FIELDS = new Set(['setups', 'emotions', 'mistakes'])

type Bag = Record<string, unknown>

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

export const sameRecord = (a: JournalRecord, b: JournalRecord) => serialize(a) === serialize(b)

/** 양쪽의 추가는 모두 살리고, 어느 쪽이든 지운 것은 지운다 */
function mergeTags(base: string[], ours: string[], theirs: string[]): string[] {
  return [...new Set([...theirs, ...ours])].filter((t) => (base.includes(t) ? ours.includes(t) && theirs.includes(t) : true))
}

function mergeImages(base: ImageRef[], ours: ImageRef[], theirs: ImageRef[], preferOurs: boolean) {
  const find = (list: ImageRef[], path: string) => list.find((i) => i.path === path)
  let clashed = false
  const merged: ImageRef[] = []
  for (const path of new Set([...theirs, ...ours].map((i) => i.path))) {
    const b = find(base, path)
    const o = find(ours, path)
    const t = find(theirs, path)
    if (o && t) {
      if (o.caption === t.caption || o.caption === b?.caption) merged.push(t)
      else if (t.caption === b?.caption) merged.push(o)
      else {
        clashed = true
        merged.push(preferOurs ? o : t)
      }
    } else {
      // 한쪽에만 있다: 새로 붙였거나, 다른 쪽이 지웠는데 이쪽은 설명을 고친 경우면 남긴다
      const only = (o ?? t)!
      if (!b || only.caption !== b.caption) merged.push(only)
    }
  }
  return { merged, clashed }
}

/**
 * 공통 조상(base)을 기준으로 필드마다 합친다. 한쪽만 바꾼 값은 그대로 살리고,
 * 같은 값을 서로 다르게 바꿨을 때만 prefer 쪽을 고르고 clashed를 알린다.
 */
export function merge3<T extends JournalRecord>(
  base: T,
  ours: T,
  theirs: T,
  prefer: 'ours' | 'theirs',
): { merged: T; clashed: boolean } {
  const b = base as unknown as Bag
  const o = ours as unknown as Bag
  const t = theirs as unknown as Bag
  const out: Bag = {}
  let clashed = false

  const groups = GROUPS[ours.kind] ?? []
  const grouped = new Set(groups.flat())
  const keys = new Set([...Object.keys(b), ...Object.keys(o), ...Object.keys(t)])
  const units = [...groups, ...[...keys].filter((k) => !grouped.has(k) && k !== 'updatedAt').map((k) => [k])]

  for (const unit of units) {
    const pick = (src: Bag) => unit.map((k) => src[k])
    let from: Bag
    if (same(pick(o), pick(t)) || same(pick(t), pick(b))) from = o
    else if (same(pick(o), pick(b))) from = t
    else if (TAG_FIELDS.has(unit[0])) {
      out[unit[0]] = mergeTags((b[unit[0]] ?? []) as string[], o[unit[0]] as string[], t[unit[0]] as string[])
      continue
    } else if (unit[0] === 'images') {
      const r = mergeImages((b.images ?? []) as ImageRef[], o.images as ImageRef[], t.images as ImageRef[], prefer === 'ours')
      out.images = r.merged
      clashed ||= r.clashed
      continue
    } else {
      clashed = true
      from = prefer === 'ours' ? o : t
    }
    for (const k of unit) if (from[k] !== undefined) out[k] = from[k]
  }

  // 한쪽은 지우고 다른 쪽은 내용을 고쳤으면, 내용은 합쳐 두되 알려준다
  if (Boolean(o.deleted) !== Boolean(t.deleted)) {
    const kept = o.deleted ? t : o
    clashed ||= [...keys].some((k) => k !== 'deleted' && k !== 'updatedAt' && !same(kept[k], b[k]))
  }

  const latest = Math.max(Date.parse(ours.updatedAt), Date.parse(theirs.updatedAt))
  out.updatedAt = new Date(latest + 1).toISOString()
  return { merged: out as unknown as T, clashed }
}
