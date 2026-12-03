export interface RemoteFile {
  path: string
  sha: string
}

export type TreeWrite = { path: string; content: string } | { path: string; sha: string }

/** 동기화 엔진이 필요로 하는 원격 저장소 기능. 테스트에서는 가짜 구현을 끼운다. */
export interface Remote {
  info(): Promise<{ private: boolean; defaultBranch: string }>
  /** 빈 저장소면 null */
  head(branch: string): Promise<string | null>
  init(): Promise<void>
  commitTree(commitSha: string): Promise<string>
  tree(treeSha: string): Promise<RemoteFile[]>
  readBlob(sha: string): Promise<ArrayBuffer>
  createBlob(base64: string): Promise<string>
  createTree(baseTree: string, writes: TreeWrite[]): Promise<string>
  createCommit(message: string, tree: string, parent: string): Promise<string>
  /** fast-forward가 아니면 false */
  updateRef(branch: string, sha: string): Promise<boolean>
}

export interface GitHubConfig {
  owner: string
  repo: string
  token: string
}

export class GitHubError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

function describe(status: number, detail: string, rateLimited: boolean): string {
  if (status === 401) return '토큰이 만료됐거나 잘못됐어요. 설정에서 새 토큰을 넣어 주세요.'
  if (rateLimited) return '깃허브 요청 한도를 넘었어요. 잠시 뒤 다시 시도해 주세요.'
  if (status === 403) return '토큰에 쓰기 권한이 없어요. Contents 권한을 Read and write로 설정해 주세요.'
  if (status === 404) return '저장소를 찾을 수 없어요. 이름과 토큰의 저장소 접근 범위를 확인해 주세요.'
  return `깃허브 오류 (${status}): ${detail}`
}

export function githubRemote(cfg: GitHubConfig): Remote {
  const root = `https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}`

  async function request(path: string, init: { method?: string; body?: unknown; accept?: string } = {}) {
    let res: Response
    try {
      res = await fetch(root + path, {
        method: init.method ?? 'GET',
        // 브라우저 캐시된 ref를 읽으면 다른 기기의 변경을 놓친다
        cache: 'no-store',
        headers: {
          Authorization: `Bearer ${cfg.token}`,
          Accept: init.accept ?? 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: init.body ? JSON.stringify(init.body) : undefined,
      })
    } catch {
      throw new GitHubError(0, '깃허브에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.')
    }
    if (!res.ok) {
      const detail = await res.json().then((j) => String(j.message ?? ''), () => '')
      const limited = res.status === 429 || res.headers.get('x-ratelimit-remaining') === '0' || /rate limit/i.test(detail)
      throw new GitHubError(res.status, describe(res.status, detail, limited))
    }
    return res
  }
  const json = async <T>(path: string, init?: Parameters<typeof request>[1]) => (await request(path, init)).json() as Promise<T>

  return {
    async info() {
      const r = await json<{ private: boolean; default_branch: string }>('')
      return { private: r.private, defaultBranch: r.default_branch }
    },
    async head(branch) {
      try {
        const r = await json<{ object: { sha: string } }>(`/git/ref/heads/${encodeURIComponent(branch)}`)
        return r.object.sha
      } catch (e) {
        if (e instanceof GitHubError && (e.status === 409 || e.status === 404)) return null
        throw e
      }
    },
    async init() {
      await request('/contents/README.md', {
        method: 'PUT',
        body: { message: '매매일지 데이터 저장소 시작', content: btoa('# coin journal data\n') },
      })
    },
    async commitTree(sha) {
      return (await json<{ tree: { sha: string } }>(`/git/commits/${sha}`)).tree.sha
    },
    async tree(sha) {
      const r = await json<{ truncated: boolean; tree: { path: string; sha: string; type: string }[] }>(
        `/git/trees/${sha}?recursive=1`,
      )
      if (r.truncated) throw new GitHubError(0, '저장소 파일이 너무 많아 목록을 모두 읽지 못했어요.')
      return r.tree.filter((f) => f.type === 'blob').map(({ path, sha }) => ({ path, sha }))
    },
    async readBlob(sha) {
      return (await request(`/git/blobs/${sha}`, { accept: 'application/vnd.github.raw+json' })).arrayBuffer()
    },
    async createBlob(base64) {
      return (await json<{ sha: string }>('/git/blobs', { method: 'POST', body: { content: base64, encoding: 'base64' } })).sha
    },
    async createTree(baseTree, writes) {
      const tree = writes.map((w) => ({ mode: '100644', type: 'blob', ...w }))
      return (await json<{ sha: string }>('/git/trees', { method: 'POST', body: { base_tree: baseTree, tree } })).sha
    },
    async createCommit(message, tree, parent) {
      return (await json<{ sha: string }>('/git/commits', { method: 'POST', body: { message, tree, parents: [parent] } })).sha
    },
    async updateRef(branch, sha) {
      try {
        await request(`/git/refs/heads/${encodeURIComponent(branch)}`, { method: 'PATCH', body: { sha, force: false } })
        return true
      } catch (e) {
        if (e instanceof GitHubError && (e.status === 422 || e.status === 409)) return false
        throw e
      }
    },
  }
}
