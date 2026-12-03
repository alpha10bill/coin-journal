import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import { pathFor } from '../lib/records.ts'
import type { JournalRecord } from '../lib/types.ts'

export interface RecordEntry {
  path: string
  data: JournalRecord
  /** 아직 원격에 올라가지 않은 변경이 있음 */
  dirty: boolean
  /** 마지막으로 맞춰 본 원격 파일의 git blob sha */
  remoteSha: string | null
  /** 로컬에서 바뀔 때마다 증가. 업로드 중에 또 수정했는지 확인용 */
  rev: number
  /** dirty일 때: 마지막으로 원격과 같았던 내용. 두 기기의 수정을 합칠 때의 기준 */
  base?: JournalRecord
  /** 올리는 중인 내용. 응답을 못 받았는데 원격이 이것과 같으면 업로드는 성공한 것 */
  sent?: JournalRecord
}

/** 로컬에서 고친 새 항목. 처음 어긋나는 순간의 내용을 base로 남긴다. */
export function dirtyEntry(path: string, data: JournalRecord, prev: RecordEntry | undefined): RecordEntry {
  return {
    path,
    data,
    dirty: true,
    remoteSha: prev?.remoteSha ?? null,
    rev: (prev?.rev ?? 0) + 1,
    base: prev?.dirty ? prev.base : prev?.remoteSha ? prev.data : undefined,
    sent: prev?.sent,
  }
}

export interface ImageEntry {
  path: string
  /** null이면 원격에만 있고 아직 내려받지 않음 */
  data: ArrayBuffer | null
  type: string
  remoteSha: string | null
  createdAt: number
}

export interface ConflictEntry {
  id?: number
  path: string
  data: JournalRecord
  savedAt: string
  reason: string
}

interface Schema extends DBSchema {
  records: { key: string; value: RecordEntry }
  images: { key: string; value: ImageEntry }
  conflicts: { key: number; value: ConflictEntry }
  kv: { key: string; value: unknown }
}

export type DB = IDBPDatabase<Schema>

export function openJournalDB(name = 'coin-journal'): Promise<DB> {
  return openDB<Schema>(name, 1, {
    upgrade(db) {
      db.createObjectStore('records', { keyPath: 'path' })
      db.createObjectStore('images', { keyPath: 'path' })
      db.createObjectStore('conflicts', { keyPath: 'id', autoIncrement: true })
      db.createObjectStore('kv')
    },
  })
}

export async function putLocal(db: DB, data: JournalRecord): Promise<void> {
  const path = pathFor(data)
  const tx = db.transaction('records', 'readwrite')
  const prev = await tx.store.get(path)
  await tx.store.put(dirtyEntry(path, data, prev))
  await tx.done
}

export async function addConflict(db: DB, data: JournalRecord, reason: string): Promise<void> {
  await db.add('conflicts', { path: pathFor(data), data, reason, savedAt: new Date().toISOString() })
}
