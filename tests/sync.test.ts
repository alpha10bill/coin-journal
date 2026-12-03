import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { openJournalDB, putLocal, type DB } from '../src/data/db.ts'
import { syncOnce } from '../src/data/sync.ts'
import { DEFAULT_SETTINGS, type Trade } from '../src/lib/types.ts'
import { FakeRemote, trade } from './helpers.ts'

let n = 0
const device = () => openJournalDB(`device-${++n}`)
const sync = (db: DB, remote: FakeRemote, repo = 'me/data') => syncOnce(db, remote, repo)
const get = async (db: DB, id: string) => (await db.get('records', `trades/${id}.json`))!
const data = async (db: DB, id: string) => (await get(db, id)).data as Trade

async function pair() {
  const remote = new FakeRemote()
  const a = await device()
  const b = await device()
  const t = trade({ review: '처음' })
  await putLocal(a, t)
  await sync(a, remote)
  await sync(b, remote)
  return { remote, a, b, t }
}

describe('동기화', () => {
  it('빈 저장소를 초기화하고 다른 기기에 전달한다', async () => {
    const { remote, a, b, t } = await pair()
    expect(remote.read(`trades/${t.id}.json`).review).toBe('처음')
    expect((await data(b, t.id)).review).toBe('처음')
    expect((await get(a, t.id)).dirty).toBe(false)
    expect((await get(b, t.id)).dirty).toBe(false)
  })

  it('바뀐 게 없으면 커밋하지 않는다', async () => {
    const { remote, a, b } = await pair()
    const before = remote.commitCount
    await sync(a, remote)
    await sync(b, remote)
    expect(remote.commitCount).toBe(before)
  })

  it('한쪽만 고치면 그대로 반영된다', async () => {
    const { remote, a, b, t } = await pair()
    await putLocal(a, { ...t, review: 'A 수정', updatedAt: '2026-04-01T00:00:00.000Z' })
    await sync(a, remote)
    const r = await sync(b, remote)
    expect((await data(b, t.id)).review).toBe('A 수정')
    expect(r.conflicts).toBe(0)
  })

  it.each([
    ['원격이 더 최신', '2026-05-02T00:00:00.000Z', '2026-05-01T00:00:00.000Z', 'A', 'B'],
    ['로컬이 더 최신', '2026-05-01T00:00:00.000Z', '2026-05-02T00:00:00.000Z', 'B', 'A'],
  ])('양쪽에서 고치면 최신이 이기고 진 쪽은 보관한다: %s', async (_name, aTime, bTime, winner, loser) => {
    const { remote, a, b, t } = await pair()
    await putLocal(a, { ...t, review: 'A', updatedAt: aTime })
    await putLocal(b, { ...t, review: 'B', updatedAt: bTime })
    await sync(a, remote)
    const r = await sync(b, remote)
    await sync(a, remote)
    expect(r.conflicts).toBe(1)
    expect((await data(a, t.id)).review).toBe(winner)
    expect((await data(b, t.id)).review).toBe(winner)
    expect(remote.read(`trades/${t.id}.json`).review).toBe(winner)
    expect((await b.getAll('conflicts')).map((c) => (c.data as Trade).review)).toEqual([loser])
  })

  it('삭제 표시가 다른 기기에도 전달된다', async () => {
    const { remote, a, b, t } = await pair()
    await putLocal(a, { ...t, deleted: true, updatedAt: '2026-04-01T00:00:00.000Z' })
    await sync(a, remote)
    await sync(b, remote)
    expect((await data(b, t.id)).deleted).toBe(true)
  })

  it('업로드 중에 또 고친 내용은 대기 상태로 남아 다음에 올라간다', async () => {
    const remote = new FakeRemote()
    const a = await device()
    const t = trade({ review: 'v1' })
    await putLocal(a, t)
    remote.beforeUpdateRef = () => putLocal(a, { ...t, review: 'v2', updatedAt: '2026-04-01T00:00:00.000Z' })
    await sync(a, remote)
    expect((await get(a, t.id)).dirty).toBe(true)
    expect((await data(a, t.id)).review).toBe('v2')
    const r = await sync(a, remote)
    expect(r.conflicts).toBe(0)
    expect(remote.read(`trades/${t.id}.json`).review).toBe('v2')
  })

  it('push가 밀리면 다시 받아서 둘 다 살린다', async () => {
    const { remote, a, b } = await pair()
    const fromA = trade({ symbol: 'ETHUSDT' })
    const fromB = trade({ symbol: 'SOLUSDT' })
    await putLocal(a, fromA)
    await putLocal(b, fromB)
    remote.beforeUpdateRef = async () => void (await sync(b, remote))
    await sync(a, remote)
    expect(remote.files().has(`trades/${fromA.id}.json`)).toBe(true)
    expect(remote.files().has(`trades/${fromB.id}.json`)).toBe(true)
    expect((await data(a, fromB.id)).symbol).toBe('SOLUSDT')
  })

  it('공개 저장소에는 아무것도 올리지 않는다', async () => {
    const remote = new FakeRemote()
    remote.isPrivate = false
    const a = await device()
    await putLocal(a, trade())
    await expect(sync(a, remote)).rejects.toThrow('Private')
    expect(remote.headSha).toBeNull()
  })

  it('이미지는 올라가고, 다른 기기에는 목록만 먼저 생긴다', async () => {
    const remote = new FakeRemote()
    const a = await device()
    const b = await device()
    await a.put('images', { path: 'images/abc.png', data: new Uint8Array([1, 2, 3]).buffer, type: 'image/png', remoteSha: null, createdAt: 0 })
    await putLocal(a, trade({ images: [{ path: 'images/abc.png', caption: '' }] }))
    await sync(a, remote)
    expect(remote.files().has('images/abc.png')).toBe(true)
    await sync(b, remote)
    const img = await b.get('images', 'images/abc.png')
    expect(img!.data).toBeNull()
    expect([...new Uint8Array(await remote.readBlob(img!.remoteSha!))]).toEqual([1, 2, 3])
  })

  it('저장소를 바꾸면 모든 기록을 새 저장소에 올린다', async () => {
    const { a, t } = await pair()
    const other = new FakeRemote()
    await sync(a, other, 'me/other')
    expect(other.files().has(`trades/${t.id}.json`)).toBe(true)
  })

  it('깨진 원격 파일은 건너뛰고 알려준다', async () => {
    const { remote, b } = await pair()
    const tree = await remote.createTree(await remote.commitTree(remote.headSha!), [{ path: 'trades/broken.json', content: '{oops' }])
    await remote.updateRef('main', await remote.createCommit('x', tree, remote.headSha!))
    const r = await sync(b, remote)
    expect(r.warnings[0]).toContain('trades/broken.json')
  })
})

describe('두 기기의 수정 합치기', () => {
  it('서로 다른 칸을 고치면 둘 다 살아남는다', async () => {
    const { remote, a, b, t } = await pair()
    await putLocal(a, { ...t, review: 'A의 긴 복기', updatedAt: '2026-05-01T00:00:00.000Z' })
    await sync(a, remote)
    await putLocal(b, { ...t, lesson: 'B의 다짐', updatedAt: '2026-05-02T00:00:00.000Z' })
    const r = await sync(b, remote)
    await sync(a, remote)
    for (const db of [a, b]) expect(await data(db, t.id)).toMatchObject({ review: 'A의 긴 복기', lesson: 'B의 다짐' })
    expect(r.conflicts).toBe(0)
  })

  it('양쪽에서 붙인 이미지와 태그를 모두 지킨다', async () => {
    const { remote, a, b, t } = await pair()
    await putLocal(a, { ...t, setups: ['돌파'], images: [{ path: 'images/a.png', caption: '' }], updatedAt: '2026-05-01T00:00:00.000Z' })
    await sync(a, remote)
    await putLocal(b, { ...t, setups: ['눌림목'], images: [{ path: 'images/b.png', caption: '' }], updatedAt: '2026-05-02T00:00:00.000Z' })
    await sync(b, remote)
    const merged = await data(b, t.id)
    expect(merged.setups.sort()).toEqual(['눌림목', '돌파'])
    expect(merged.images.map((i) => i.path).sort()).toEqual(['images/a.png', 'images/b.png'])
  })

  it('새 기기에서 설정을 먼저 바꿔도 기존 태그 목록이 지워지지 않는다', async () => {
    const remote = new FakeRemote()
    const a = await device()
    const b = await device()
    await putLocal(a, { ...DEFAULT_SETTINGS, setups: [...DEFAULT_SETTINGS.setups, '내 셋업'], updatedAt: '2026-05-01T00:00:00.000Z' })
    await sync(a, remote)
    await putLocal(b, { ...DEFAULT_SETTINGS, pnlColors: 'kr', updatedAt: '2026-05-02T00:00:00.000Z' })
    await sync(b, remote)
    const s = remote.read('settings.json')
    expect(s.setups).toContain('내 셋업')
    expect(s.pnlColors).toBe('kr')
  })

  it('읽지 못하는 원격 파일은 덮어쓰지 않는다', async () => {
    const { remote, a, t } = await pair()
    const path = `trades/${t.id}.json`
    const tree = await remote.createTree(await remote.commitTree(remote.headSha!), [{ path, content: '{oops' }])
    await remote.updateRef('main', await remote.createCommit('x', tree, remote.headSha!))
    const broken = remote.files().get(path)
    await putLocal(a, { ...t, review: '새 글', updatedAt: '2026-05-01T00:00:00.000Z' })
    await sync(a, remote)
    expect(remote.files().get(path)).toBe(broken)
    expect((await get(a, t.id)).dirty).toBe(true)
  })

  it('이미지가 많으면 나눠 올리고, 업로드가 실패해도 글은 올라간다', async () => {
    const remote = new FakeRemote()
    const a = await device()
    const paths = Array.from({ length: 45 }, (_, i) => `images/p${i}.png`)
    for (const path of paths) await a.put('images', { path, data: new Uint8Array([1]).buffer, type: 'image/png', remoteSha: null, createdAt: 0 })
    const t = trade({ images: paths.map((path) => ({ path, caption: '' })) })
    await putLocal(a, t)
    const upload = remote.createBlob.bind(remote)
    let calls = 0
    remote.createBlob = async (x) => {
      if (++calls > 30) throw new Error('rate limit')
      return upload(x)
    }
    await expect(sync(a, remote)).rejects.toThrow('rate limit')
    expect(remote.files().has(`trades/${t.id}.json`)).toBe(true)
    remote.createBlob = upload
    await sync(a, remote)
    expect(paths.every((p) => remote.files().has(p))).toBe(true)
  })
})

describe('2차 리뷰에서 찾은 경우', () => {
  it('업로드 응답을 못 받은 뒤 되돌린 수정이 유지된다', async () => {
    const { remote, a, t } = await pair()
    await putLocal(a, { ...t, review: '바꿈', updatedAt: '2026-05-01T00:00:00.000Z' })
    const real = remote.updateRef.bind(remote)
    remote.updateRef = async (branch, sha) => {
      await real(branch, sha)
      throw new Error('응답 유실')
    }
    await expect(sync(a, remote)).rejects.toThrow('응답 유실')
    remote.updateRef = real
    await putLocal(a, { ...t, review: '처음', updatedAt: '2026-05-02T00:00:00.000Z' })
    await sync(a, remote)
    expect(remote.read(`trades/${t.id}.json`).review).toBe('처음')
  })

  it('한쪽에서 지운 매매를 다른 쪽에서 고치면 알려준다', async () => {
    const { remote, a, b, t } = await pair()
    await putLocal(a, { ...t, deleted: true, updatedAt: '2026-05-01T00:00:00.000Z' })
    await sync(a, remote)
    await putLocal(b, { ...t, review: '지워진 줄 모르고 쓴 복기', updatedAt: '2026-05-02T00:00:00.000Z' })
    const r = await sync(b, remote)
    expect(r.conflicts).toBe(1)
    expect((await data(b, t.id)).review).toBe('지워진 줄 모르고 쓴 복기')
  })
})

describe('같은 날짜의 메모를 두 기기에서 새로 만든 경우', () => {
  it('글과 이미지가 모두 남는다', async () => {
    const remote = new FakeRemote()
    const a = await device()
    const b = await device()
    const day = { kind: 'day' as const, id: '2026-05-01', text: '', images: [] }
    await putLocal(a, { ...day, images: [{ path: 'images/a.png', caption: '' }], updatedAt: '2026-05-01T00:00:00.000Z' })
    await putLocal(b, { ...day, text: 'B의 메모', updatedAt: '2026-05-01T01:00:00.000Z' })
    await sync(a, remote)
    const r = await sync(b, remote)
    expect(remote.read('days/2026-05-01.json')).toMatchObject({ text: 'B의 메모', images: [{ path: 'images/a.png' }] })
    expect(r.conflicts).toBe(0)
  })
})
