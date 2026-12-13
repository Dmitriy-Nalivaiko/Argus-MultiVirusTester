import { expect, test } from 'vitest'
import { isReport } from './history.ts'

const good = {
  id: '1',
  uploaded: false,
  finishedAt: '2026-12-13T00:00:00Z',
  file: { name: 'a.exe', size: 1, type: '—', sha256: 'a'.repeat(64), sha1: 'b'.repeat(40) },
  results: [{ sourceId: 'circl', name: 'CIRCL', category: 'intel', status: 'clean', checkedAt: '', raw: {} }],
  iocs: [],
}

test('корректный отчёт проходит', () => {
  expect(isReport(good)).toBe(true)
})

test('битые записи из localStorage отсеиваются, а не роняют приложение', () => {
  expect(isReport({ ...good, results: [null] })).toBe(false)
  expect(isReport({ ...good, results: [{ ...good.results[0], status: 'pwned' }] })).toBe(false)
  expect(isReport({ ...good, file: { ...good.file, sha256: '<img src=x onerror=alert(1)>' } })).toBe(false)
  expect(isReport({ ...good, iocs: [{}] })).toBe(false)
  expect(isReport(null)).toBe(false)
})
