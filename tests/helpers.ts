import { gitBlobSha } from '../src/data/bytes.ts'
import type { Remote, TreeWrite } from '../src/data/github.ts'
import type { Trade } from '../src/lib/types.ts'

let seq = 0

export function trade(patch: Partial<Trade> = {}): Trade {
  seq += 1
  return {
    kind: 'trade',
    id: `t${seq}`,
    symbol: 'BTCUSDT',
    side: 'long',
    entryAt: '2026-03-02T10:00',
    exitAt: '2026-03-02T11:00',
    entryPrice: 100,
    exitPrice: 110,
    leverage: 10,
    sizeMode: 'margin',
    size: 100,
    fee: 0,
    funding: 0,
    pnlManual: null,
    setups: [],
    emotions: [],
    mistakes: [],
    followedRules: null,
    reason: '',
    review: '',
    lesson: '',
    images: [],
    createdAt: '2026-03-02T00:00:00.000Z',
    updatedAt: '2026-03-02T00:00:00.000Z',
    ...patch,
  }
}

/** 메모리 안의 작은 git 저장소 */
export class FakeRemote implements Remote {
  isPrivate = true
  headSha: string | null = null
  commits = new Map<string, { tree: string; parent: string | null }>()
  trees = new Map<string, Map<string, string>>()
  blobs = new Map<string, Uint8Array>()
  commitCount = 0
  /** updateRef 직전에 끼어드는 훅 (다른 기기의 push 흉내) */
  beforeUpdateRef: (() => Promise<void>) | null = null
  private n = 0

  async info() {
    return { private: this.isPrivate, defaultBranch: 'main' }
  }
  async head() {
    return this.headSha
  }
  async init() {
    const tree = `tree${++this.n}`
    this.trees.set(tree, new Map())
    this.headSha = `c${++this.n}`
    this.commits.set(this.headSha, { tree, parent: null })
  }
  async commitTree(sha: string) {
    return this.commits.get(sha)!.tree
  }
  async tree(sha: string) {
    return [...this.trees.get(sha)!].map(([path, s]) => ({ path, sha: s }))
  }
  async readBlob(sha: string) {
    return this.blobs.get(sha)!.slice().buffer as ArrayBuffer
  }
  async createBlob(base64: string) {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
    const sha = `img${++this.n}`
    this.blobs.set(sha, bytes)
    return sha
  }
  async createTree(base: string, writes: TreeWrite[]) {
    const next = new Map(this.trees.get(base)!)
    for (const w of writes) {
      if ('content' in w) {
        const sha = await gitBlobSha(w.content)
        this.blobs.set(sha, new TextEncoder().encode(w.content))
        next.set(w.path, sha)
      } else next.set(w.path, w.sha)
    }
    const id = `tree${++this.n}`
    this.trees.set(id, next)
    return id
  }
  async createCommit(_message: string, tree: string, parent: string) {
    const id = `c${++this.n}`
    this.commits.set(id, { tree, parent })
    return id
  }
  async updateRef(_branch: string, sha: string) {
    const hook = this.beforeUpdateRef
    this.beforeUpdateRef = null
    await hook?.()
    if (this.commits.get(sha)!.parent !== this.headSha) return false
    this.headSha = sha
    this.commitCount += 1
    return true
  }
  files() {
    return this.trees.get(this.commits.get(this.headSha!)!.tree)!
  }
  read(path: string) {
    return JSON.parse(new TextDecoder().decode(this.blobs.get(this.files().get(path)!)!))
  }
}
