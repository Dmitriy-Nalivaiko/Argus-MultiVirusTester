import type { Settings } from '../../../shared/settings.ts'

export type Lang = Exclude<Settings['lang'], 'system'>

const LANGS: Lang[] = ['ru', 'en', 'uk', 'de', 'es']
// Языки, носители которых обычно лучше читают по-русски, чем по-английски
const NEAR: Record<string, Lang> = { be: 'ru', kk: 'ru', ky: 'ru', tg: 'ru', uz: 'ru' }

/** «Как в системе» → первый язык браузера, который есть в переводах; иначе английский. */
export function resolveLang(setting: Settings['lang']): Lang {
  if (setting !== 'system') return setting
  for (const tag of navigator.languages ?? [navigator.language]) {
    const base = tag.slice(0, 2).toLowerCase()
    if ((LANGS as string[]).includes(base)) return base as Lang
    if (NEAR[base]) return NEAR[base]
  }
  return 'en'
}

// Названия языков — каждый на своём языке; общие для всех словарей
export const LANG_NAMES = { ru: 'Русский', en: 'English', uk: 'Українська', de: 'Deutsch', es: 'Español' }
