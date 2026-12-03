import { useSyncExternalStore } from 'react'

export interface Toast {
  id: number
  message: string
  action?: { label: string; run: () => void }
}

let current: Toast | null = null
let timer: ReturnType<typeof setTimeout> | undefined
const listeners = new Set<() => void>()

export function toast(message: string, action?: Toast['action']) {
  current = { id: Date.now(), message, action }
  clearTimeout(timer)
  timer = setTimeout(dismissToast, action ? 7000 : 3500)
  listeners.forEach((l) => l())
}

export function dismissToast() {
  current = null
  listeners.forEach((l) => l())
}

export const useToast = () =>
  useSyncExternalStore(
    (l) => (listeners.add(l), () => void listeners.delete(l)),
    () => current,
  )

export const errorMessage = (e: unknown) => (e instanceof Error ? e.message : String(e))
