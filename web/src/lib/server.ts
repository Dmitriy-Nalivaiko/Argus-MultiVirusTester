import { useEffect, useSyncExternalStore } from 'react'
import { api } from './api.ts'

export type ServerInfo = Awaited<ReturnType<typeof api.sources>>

let state: ServerInfo | 'offline' | null = null
let pending: Promise<ServerInfo> | undefined
const listeners = new Set<() => void>()
const set = (s: typeof state) => ((state = s), listeners.forEach((l) => l()))

/** Что подключено на сервере. Успешный ответ запоминается на сессию, после сбоя следующий вызов спросит заново. */
export function loadServer(): Promise<ServerInfo> {
  if (pending) return pending
  // Повтор после сбоя снова «спрашивает»: видно, что попытка идёт, а новая ошибка заново объявится скринридеру
  if (state === 'offline') set(null)
  pending = api.sources().then(
    (info) => (set(info), info),
    (e: unknown) => {
      pending = undefined
      set('offline')
      throw e
    },
  )
  return pending
}

const retry = () => void loadServer().catch(() => {})

/** null — ещё спрашиваем, 'offline' — сервер не отвечает. */
export function useServer(): ServerInfo | 'offline' | null {
  useEffect(() => {
    retry()
    // Связь вернулась — переспрашиваем сами, чтобы человеку не пришлось обновлять страницу
    addEventListener('online', retry)
    return () => removeEventListener('online', retry)
  }, [])
  return useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => state)
}
