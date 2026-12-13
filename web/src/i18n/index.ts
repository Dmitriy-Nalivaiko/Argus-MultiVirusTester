import { useSyncExternalStore } from 'react'
import type { Lang } from './lang.ts'
import type { Dict } from './ru.ts'

// Словари грузятся по требованию: на слабой сети первым экраном приходит только язык посетителя, а не все пять
const LOAD: Record<Lang, () => Promise<Dict>> = {
  ru: () => import('./ru.ts').then((m) => m.ru),
  en: () => import('./en.ts').then((m) => m.en),
  uk: () => import('./uk.ts').then((m) => m.uk),
  de: () => import('./de.ts').then((m) => m.de),
  es: () => import('./es.ts').then((m) => m.es),
}

const listeners = new Set<() => void>()
// Назначается до первого рендера (main.tsx ждёт setLang)
let current: Dict
let wanted: Lang | undefined

/** Грузит словарь и переключает интерфейс; пока он грузится, остаётся прежний язык. */
export async function setLang(lang: Lang) {
  wanted = lang
  const dict = await LOAD[lang]()
  // Пока грузили, могли выбрать другой язык: он главнее
  if (wanted !== lang) return
  current = dict
  // lang у <html> меняем вместе с текстом, чтобы скринридер читал его правильным произношением
  document.documentElement.lang = lang
  listeners.forEach((l) => l())
}

export const getT = () => current

export function useT(): Dict {
  return useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), getT)
}
