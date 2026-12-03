import { useEffect, useSyncExternalStore } from 'react'

export interface Route {
  page: string
  param: string
  query: URLSearchParams
}

const subscribe = (l: () => void) => {
  window.addEventListener('hashchange', l)
  return () => window.removeEventListener('hashchange', l)
}

export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash)
  const [path, search = ''] = hash.replace(/^#\/?/, '').split('?')
  const [page = '', param = ''] = path.split('/')
  return { page, param: decodeURIComponent(param), query: new URLSearchParams(search) }
}

let moved = false
window.addEventListener('hashchange', () => (moved = true))

/** 앱 안에서 온 적이 없으면 뒤로 가기가 앱 밖으로 나가므로 fallback으로 보낸다 */
export function leave(fallback: string) {
  if (moved) history.back()
  else navigate(fallback)
}

export function navigate(to: string, replace = false) {
  if (replace) {
    history.replaceState(null, '', `#${to}`)
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  } else window.location.hash = to
}

/** 입력칸이 있는 화면은 그대로 인쇄하면 긴 글이 잘리므로 ⌘P를 리포트로 보낸다 */
export function usePrintRedirect(to: string) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.code === 'KeyP') {
        e.preventDefault()
        navigate(to)
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [to])
}
