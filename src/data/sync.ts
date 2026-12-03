import { merge3, sameRecord } from '../lib/merge.ts'
import { IMAGE_PATH_RE, isRecordPath, normalizeRecord, pathFor, serialize } from '../lib/records.ts'
import { DEFAULT_SETTINGS, type JournalRecord } from '../lib/types.ts'
import { gitBlobSha, mimeFor, pool, toBase64 } from './bytes.ts'
import type { DB, RecordEntry } from './db.ts'
import type { Remote, RemoteFile, TreeWrite } from './github.ts'

export interface SyncResult {
  pulled: number
  pushed: number
  conflicts: number
  warnings: string[]
}

const decoder = new TextDecoder()
/** 커밋 하나에 담는 이미지 수. 깃허브 쓰기 한도에 걸려도 앞서 올린 것은 남는다. */
const IMAGE_BATCH = 20

function parseRecord(path: string, buf: ArrayBuffer): JournalRecord | null {
  try {
    const r = normalizeRecord(JSON.parse(decoder.decode(buf)))
    return r && pathFor(r) === path ? r : null
  } catch {
    return null
  }
}

/** 연결 대상 저장소가 바뀌면 이전 저장소 기준의 동기화 상태를 버리고 전부 다시 맞춘다 */
async function resetIfRepoChanged(db: DB, repoKey: string) {
  const prev = (await db.get('kv', 'syncRepo')) as string | undefined
  if (prev === repoKey) return
  if (prev !== undefined) {
    const tx = db.transaction(['records', 'images'], 'readwrite')
    for (const e of await tx.objectStore('records').getAll()) {
      await tx.objectStore('records').put({ ...e, base: undefined, remoteSha: null, dirty: true, rev: e.rev + 1 })
    }
    for (const e of await tx.objectStore('images').getAll()) {
      await tx.objectStore('images').put({ ...e, remoteSha: null })
    }
    await tx.done
  }
  await db.put('kv', repoKey, 'syncRepo')
}

/** 한 번도 올린 적 없는 설정·일지 메모는 두 기기가 같은 빈 상태에서 출발한 것으로 본다 */
function blankFor(r: JournalRecord): JournalRecord | undefined {
  if (r.kind === 'settings') return DEFAULT_SETTINGS
  if (r.kind === 'day') return { kind: 'day', id: r.id, text: '', images: [], updatedAt: r.updatedAt }
  return undefined
}

/** 원격 파일 하나를 로컬에 반영. 읽기·판단·쓰기를 한 트랜잭션에서 해야 그 사이 저장분을 덮지 않는다. */
async function applyRemote(db: DB, path: string, sha: string, remote: JournalRecord, result: SyncResult) {
  const tx = db.transaction(['records', 'conflicts'], 'readwrite')
  const store = tx.objectStore('records')
  const local = await store.get(path)
  const clean: RecordEntry = { path, data: remote, dirty: false, remoteSha: sha, rev: (local?.rev ?? 0) + 1 }
  const keep = (data: JournalRecord, reason: string) =>
    tx.objectStore('conflicts').add({ path, data, reason, savedAt: new Date().toISOString() })

  if (!local || sameRecord(local.data, remote)) {
    await store.put(clean)
    if (!local) result.pulled += 1
  } else if (!local.dirty) {
    // 원격이 과거로 돌아간 경우에도 지금 내용은 남긴다
    if (remote.updatedAt < local.data.updatedAt) await keep(local.data, '저장소의 더 오래된 내용으로 바뀌기 전의 내용')
    await store.put(clean)
    result.pulled += 1
  } else {
    const remoteNewer = remote.updatedAt > local.data.updatedAt
    const base =
      local.sent && sameRecord(local.sent, remote)
        ? local.sent
        : (local.base ?? (local.remoteSha ? undefined : blankFor(local.data)))
    const { merged, clashed } = base
      ? merge3(base, local.data, remote, remoteNewer ? 'theirs' : 'ours')
      : { merged: remoteNewer ? remote : local.data, clashed: true }
    if (clashed) {
      result.conflicts += 1
      await keep(
        remoteNewer ? local.data : remote,
        remoteNewer ? '다른 기기의 더 최근 수정본으로 바뀌기 전, 이 기기의 내용' : '이 기기의 더 최근 수정본이 덮어쓴, 다른 기기의 내용',
      )
    }
    if (sameRecord(merged, remote)) await store.put(clean)
    else await store.put({ path, data: merged, base: remote, dirty: true, remoteSha: sha, rev: local.rev + 1 })
    result.pulled += 1
  }
  await tx.done
}

/** 읽지 못한 원격 파일의 경로를 돌려준다. 그 파일은 덮어쓰지 않는다. */
async function pull(db: DB, remote: Remote, files: RemoteFile[], result: SyncResult): Promise<Set<string>> {
  const unreadable = new Set<string>()
  const records = files.filter((f) => isRecordPath(f.path))
  const known = new Map((await db.getAll('records')).map((e) => [e.path, e]))
  const changed = records.filter((f) => known.get(f.path)?.remoteSha !== f.sha)

  const fetched = await pool(changed, 6, async (f) => ({ ...f, data: parseRecord(f.path, await remote.readBlob(f.sha)) }))
  for (const f of fetched) {
    if (!f.data) {
      unreadable.add(f.path)
      result.warnings.push(`읽을 수 없는 파일을 건너뛰었어요: ${f.path}`)
    } else await applyRemote(db, f.path, f.sha, f.data, result)
  }

  const remotePaths = new Set(files.map((f) => f.path))
  const tx = db.transaction(['records', 'images'], 'readwrite')
  const rs = tx.objectStore('records')
  const is = tx.objectStore('images')
  // 원격에서 직접 지워진 파일: 로컬 자료는 지우지 않고 다시 올린다 (삭제는 deleted 표시로만 전달)
  for (const e of await rs.getAll()) {
    if (e.remoteSha && !remotePaths.has(e.path)) await rs.put({ ...e, base: undefined, remoteSha: null, dirty: true })
  }
  const images = new Map(files.filter((f) => IMAGE_PATH_RE.test(f.path)).map((f) => [f.path, f.sha]))
  for (const e of await is.getAll()) {
    const sha = images.get(e.path) ?? null
    if (e.remoteSha !== sha) await is.put({ ...e, remoteSha: sha })
    images.delete(e.path)
  }
  for (const [path, sha] of images) {
    await is.put({ path, data: null, type: mimeFor(path), remoteSha: sha, createdAt: Date.now() })
  }
  await tx.done
  return unreadable
}

/** done: 다 올림 · more: 이미지가 더 남음 · rejected: 그 사이 원격이 바뀜 */
async function push(
  db: DB,
  remote: Remote,
  branch: string,
  head: string,
  treeSha: string,
  files: RemoteFile[],
  skip: Set<string>,
  result: SyncResult,
): Promise<'done' | 'more' | 'rejected'> {
  const all = await db.getAll('records')
  const dirty = all.filter((e) => e.dirty && !skip.has(e.path) && isRecordPath(e.path))
  const remotePaths = new Set(files.map((f) => f.path))
  const wanted = new Set(all.flatMap((e) => (e.data.kind !== 'settings' && !e.data.deleted ? e.data.images.map((i) => i.path) : [])))

  const uploads: { path: string; sha: string }[] = []
  let more = false
  let failure: unknown
  let failures = 0
  for (const path of wanted) {
    if (remotePaths.has(path)) continue
    const img = await db.get('images', path)
    if (!img?.data) {
      result.warnings.push(`원본이 없어 올리지 못한 이미지가 있어요: ${path}`)
      continue
    }
    if (uploads.length === IMAGE_BATCH) {
      more = true
      break
    }
    try {
      uploads.push({ path, sha: await remote.createBlob(toBase64(img.data)) })
    } catch (e) {
      // 이미지 때문에 글까지 못 올라가면 안 된다. 올린 것은 커밋하고 알린다.
      // 한 장만 문제면 건너뛰고, 계속 실패하면(한도 초과 등) 멈춘다.
      failure = e
      if (++failures === 3) break
    }
  }

  if (dirty.length || uploads.length) {
    const contents = dirty.map((e) => ({ entry: e, content: serialize(e.data) }))
    const writes: TreeWrite[] = [...contents.map((c) => ({ path: c.entry.path, content: c.content })), ...uploads]
    const newTree = await remote.createTree(treeSha, writes)
    const message = `일지 동기화: 기록 ${dirty.length}건, 이미지 ${uploads.length}개`
    const commit = await remote.createCommit(message, newTree, head)
    for (const c of contents) {
      const tx = db.transaction('records', 'readwrite')
      const current = await tx.store.get(c.entry.path)
      if (current) await tx.store.put({ ...current, sent: c.entry.data })
      await tx.done
    }
    if (!(await remote.updateRef(branch, commit))) return 'rejected'

    for (const c of contents) {
      const sha = await gitBlobSha(c.content)
      const tx = db.transaction('records', 'readwrite')
      const current = await tx.store.get(c.entry.path)
      if (current) {
        const editedMeanwhile = current.rev !== c.entry.rev
        const base = editedMeanwhile ? c.entry.data : undefined
        await tx.store.put({ ...current, remoteSha: sha, dirty: editedMeanwhile, base, sent: undefined })
      }
      await tx.done
    }
    for (const u of uploads) {
      const img = await db.get('images', u.path)
      if (img) await db.put('images', { ...img, remoteSha: u.sha })
    }
    result.pushed += dirty.length
  }
  if (failure) throw failure
  return more ? 'more' : 'done'
}

export async function syncOnce(db: DB, remote: Remote, repoKey: string): Promise<SyncResult> {
  const info = await remote.info()
  if (!info.private) {
    throw new Error('공개 저장소에는 올리지 않아요. 저장소를 Private으로 바꾼 뒤 다시 시도해 주세요.')
  }
  await resetIfRepoChanged(db, repoKey.toLowerCase())

  const result: SyncResult = { pulled: 0, pushed: 0, conflicts: 0, warnings: [] }
  for (let rejected = 0; rejected < 4; ) {
    let head = await remote.head(info.defaultBranch)
    if (!head) {
      await remote.init()
      head = await remote.head(info.defaultBranch)
      if (!head) throw new Error('저장소를 초기화하지 못했어요.')
    }
    const treeSha = await remote.commitTree(head)
    const files = await remote.tree(treeSha)
    result.warnings = []
    const unreadable = await pull(db, remote, files, result)
    const outcome = await push(db, remote, info.defaultBranch, head, treeSha, files, unreadable, result)
    if (outcome === 'done') return result
    if (outcome === 'rejected') rejected += 1
  }
  throw new Error('다른 기기에서 계속 저장 중이에요. 잠시 뒤 다시 동기화해 주세요.')
}
