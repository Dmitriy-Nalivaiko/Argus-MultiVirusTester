import { expect, test, vi } from 'vitest'
import { getT, setLang } from './index.ts'

test('побеждает последний выбранный язык, даже если словари пришли не по порядку', async () => {
  const html = { lang: '' }
  vi.stubGlobal('document', { documentElement: html })
  await Promise.all([setLang('uk'), setLang('de'), setLang('en')])
  expect(getT().locale).toBe('en-US')
  expect(html.lang).toBe('en')
})
