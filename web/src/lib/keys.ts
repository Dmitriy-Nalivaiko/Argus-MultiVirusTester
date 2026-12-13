import { useSyncExternalStore } from 'react'
import { KEYS, SOURCES, USER_KEY_RE, type KeyId } from '../../../shared/sources.ts'

// Ключи сервисов посетителя. Живут в этом браузере; копия в аккаунте — только зашифрованная (lib/vault.ts).
// На сервер ключ уходит заголовком с каждым запросом проверки и там не сохраняется.

export type Keys = Partial<Record<KeyId, string>>
/** Копия в аккаунте: нет / совпадает с ключами здесь / ключи здесь менялись после сохранения / есть, но здесь ещё не расшифрована */
export type VaultState = 'none' | 'synced' | 'stale' | 'locked'
type Stored = { keys: Keys; vault: VaultState }

const STORAGE = 'argus.keys'
const IDS = new Set<string>(KEYS.map((k) => k.id))
const listeners = new Set<() => void>()

/** Из недоверенных данных (localStorage, расшифрованная копия) берём только известные сервисы и ключи допустимого вида */
export function cleanKeys(v: unknown): Keys {
  const keys: Keys = {}
  if (!v || typeof v !== 'object') return keys
  for (const [id, key] of Object.entries(v)) if (IDS.has(id) && typeof key === 'string' && USER_KEY_RE.test(key)) keys[id as KeyId] = key
  return keys
}

function load(): Stored {
  try {
    const v = JSON.parse(localStorage.getItem(STORAGE) ?? 'null') as { keys?: unknown; vault?: unknown } | null
    const vault = v?.vault === 'synced' || v?.vault === 'stale' || v?.vault === 'locked' ? v.vault : 'none'
    return { keys: cleanKeys(v?.keys), vault }
  } catch {
    return { keys: {}, vault: 'none' }
  }
}

let state = load()

function save(next: Stored) {
  state = next
  localStorage.setItem(STORAGE, JSON.stringify(next))
  listeners.forEach((l) => l())
}

export const getKeys = () => state.keys
export const getVaultState = () => state.vault
export const useKeyState = () =>
  useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => state,
  )

export function setKey(id: KeyId, value: string | undefined) {
  const keys = Object.fromEntries(Object.entries(state.keys).filter(([k]) => k !== id)) as Keys
  if (value) keys[id] = value
  save({ keys, vault: state.vault === 'synced' ? 'stale' : state.vault })
}

export const setKeys = (keys: Keys, vault: VaultState) => save({ keys: cleanKeys(keys), vault })
export const setVaultState = (vault: VaultState) => save({ ...state, vault })

/** При выходе: ключи стираются, только если их точная копия есть в аккаунте (иначе они бы потерялись) */
export function forgetAccountKeys() {
  save({ keys: state.vault === 'synced' ? {} : state.keys, vault: 'none' })
}

/** Заголовки x-key-<источник> для запроса к своему серверу */
export function keyHeaders(sourceIds: readonly string[], keys: Keys = state.keys): Record<string, string> {
  const headers: Record<string, string> = {}
  for (const id of sourceIds) {
    const keyId = SOURCES.find((s) => s.id === id)?.keyId
    const key = keyId && keys[keyId]
    if (key) headers[`x-key-${id}`] = key
  }
  return headers
}

/** Источники, которые проверят файл: подключённые на сервере плюс те, к которым у посетителя есть свой ключ */
export const activeSources = (serverActive: readonly string[], keys: Keys = state.keys) =>
  SOURCES.filter((s) => serverActive.includes(s.id) || (s.keyId !== undefined && keys[s.keyId] !== undefined))

export type Level = 'low' | 'medium' | 'high' | 'max'

/** «Точность» — сумма весов подключённых источников (в сумме 100) */
export function coverage(serverActive: readonly string[], keys: Keys = state.keys) {
  const counted = SOURCES.filter((s) => s.weight)
  const on = activeSources(serverActive, keys).filter((s) => s.weight)
  const percent = on.reduce((sum, s) => sum + (s.weight ?? 0), 0)
  const level: Level = percent < 20 ? 'low' : percent < 50 ? 'medium' : percent < 80 ? 'high' : 'max'
  return { percent, level, on: on.length, total: counted.length }
}
