import { useSyncExternalStore } from 'react'
import { DEFAULTS, sanitizeSettings, type Settings } from '../../../shared/settings.ts'
import { setLang } from '../i18n/index.ts'
import { resolveLang } from '../i18n/lang.ts'
import { api } from './api.ts'

const KEY = 'vt.settings'
const listeners = new Set<() => void>()

function load(): Settings {
  try {
    return sanitizeSettings(JSON.parse(localStorage.getItem(KEY) ?? 'null'))
  } catch {
    return { ...DEFAULTS }
  }
}

let current = load()

export function applySettings(s: Settings): Promise<void> {
  const d = document.documentElement.dataset
  d.theme = s.theme
  d.accent = s.accent
  d.radius = s.radius
  d.fontSize = s.fontSize
  d.font = s.font
  d.width = s.width
  d.density = s.density
  d.motion = s.motion
  return setLang(resolveLang(s.lang))
}

export const getSettings = () => current

export function setSettings(next: Settings) {
  current = sanitizeSettings(next)
  localStorage.setItem(KEY, JSON.stringify(current))
  // Словарь не загрузился (нет сети) — интерфейс просто останется на прежнем языке
  applySettings(current).catch(() => {})
  listeners.forEach((l) => l())
}

export function useSettings(): Settings {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    getSettings,
  )
}

/** После входа серверные настройки главнее; если на сервере их ещё нет, отправляем локальные. */
export async function pullSettings() {
  const { settings } = await api.getSettings()
  if (settings) setSettings(settings)
  else await api.putSettings(current)
}
