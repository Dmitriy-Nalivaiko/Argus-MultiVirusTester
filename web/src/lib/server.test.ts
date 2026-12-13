import { expect, test, vi } from 'vitest'
import { api } from './api.ts'
import { loadServer } from './server.ts'

vi.mock('./api.ts', () => ({ api: { sources: vi.fn() } }))

test('после сбоя сервер спрашиваем заново, а успешный ответ запоминаем', async () => {
  const info = { active: ['circl'], upload: false, uploadable: [] }
  vi.mocked(api.sources).mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValue(info)

  await expect(loadServer()).rejects.toThrow()
  expect(await loadServer()).toBe(info)
  expect(await loadServer()).toBe(info)
  expect(api.sources).toHaveBeenCalledTimes(2)
})
