import { expect, test } from 'vitest'
import { DEFAULTS, sanitizeSettings } from './settings.ts'

test('мусор превращается в настройки по умолчанию', () => {
  expect(sanitizeSettings(null)).toEqual(DEFAULTS)
  expect(sanitizeSettings('dark')).toEqual(DEFAULTS)
})

test('валидные значения сохраняются, невалидные и лишние отбрасываются', () => {
  // __proto__ через JSON.parse — собственный ключ, как в настоящем запросе (в литерале объекта он менял бы прототип)
  const s = sanitizeSettings(JSON.parse('{"theme":"dark","fontSize":"huge","uploadFiles":"yes","evil":"<script>","__proto__":{"x":1}}'))
  expect(s).toEqual({ ...DEFAULTS, theme: 'dark' })
  expect('evil' in s).toBe(false)
  expect(Object.getPrototypeOf(s)).toBe(Object.prototype)
  expect(Object.hasOwn(s, '__proto__')).toBe(false)
})
