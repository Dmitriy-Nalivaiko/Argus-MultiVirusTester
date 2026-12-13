// Одна схема настроек для клиента и сервера.

export const OPTIONS = {
  lang: ['system', 'ru', 'en', 'uk', 'de', 'es'],
  theme: ['system', 'light', 'dark', 'contrast'],
  accent: ['blue', 'green', 'violet', 'orange', 'teal', 'pink'],
  radius: ['sharp', 'normal', 'round'],
  fontSize: ['s', 'm', 'l', 'xl'],
  font: ['system', 'serif', 'mono'],
  width: ['narrow', 'normal', 'wide'],
  density: ['comfortable', 'compact'],
  reportMode: ['brief', 'extended', 'pro'],
  hints: ['show', 'hide'],
  motion: ['system', 'reduce'],
} as const

type Options = typeof OPTIONS
export type Settings = { -readonly [K in keyof Options]: Options[K][number] } & { uploadFiles: boolean }

export const DEFAULTS: Settings = {
  lang: 'system',
  theme: 'system',
  accent: 'blue',
  radius: 'normal',
  fontSize: 'm',
  font: 'system',
  width: 'normal',
  density: 'comfortable',
  reportMode: 'brief',
  hints: 'show',
  motion: 'system',
  uploadFiles: false,
}

const keys = Object.keys(OPTIONS) as (keyof Options)[]

/** Строгая схема для тела PUT /api/settings: лишние поля и неизвестные значения дают 400. */
export const settingsSchema = {
  type: 'object',
  additionalProperties: false,
  required: [...keys, 'uploadFiles'],
  properties: {
    ...Object.fromEntries(keys.map((k) => [k, { enum: OPTIONS[k] }])),
    uploadFiles: { type: 'boolean' },
  },
} as const

/** Мягкая проверка для данных из localStorage и БД: неизвестное отбрасывается, недостающее берётся по умолчанию. */
export function sanitizeSettings(input: unknown): Settings {
  const src = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>
  const out: Record<string, unknown> = { ...DEFAULTS }
  for (const k of keys) {
    if ((OPTIONS[k] as readonly unknown[]).includes(src[k])) out[k] = src[k]
  }
  if (typeof src.uploadFiles === 'boolean') out.uploadFiles = src.uploadFiles
  return out as Settings
}
