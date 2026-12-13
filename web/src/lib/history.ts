import { isSha256 } from './hash.ts'
import type { Report } from './scan.ts'

// История только в этом браузере: сервер не знает, какие файлы вы проверяли
const KEY = 'vt.history'
const MAX = 50

type Loose = Record<string, unknown>
const isObj = (v: unknown): v is Loose => typeof v === 'object' && v !== null && !Array.isArray(v)
const STATUSES = ['clean', 'suspicious', 'malicious', 'unknown', 'error']
const CATEGORIES = ['av', 'sandbox', 'intel', 'local']
const optStr = (v: unknown) => v === undefined || typeof v === 'string'

// localStorage — недоверенные данные (их мог испортить кто угодно на этом устройстве): битая запись не должна ронять приложение
function isResult(r: unknown) {
  return (
    isObj(r) &&
    typeof r.sourceId === 'string' &&
    typeof r.name === 'string' &&
    CATEGORIES.includes(r.category as string) &&
    STATUSES.includes(r.status as string) &&
    optStr(r.detection) &&
    optStr(r.note) &&
    typeof r.checkedAt === 'string' &&
    isObj(r.raw)
  )
}

export function isReport(r: unknown): r is Report {
  if (!isObj(r) || !isObj(r.file)) return false
  const f = r.file
  return (
    typeof r.id === 'string' &&
    typeof r.uploaded === 'boolean' &&
    typeof r.finishedAt === 'string' &&
    typeof f.name === 'string' &&
    typeof f.size === 'number' &&
    typeof f.type === 'string' &&
    isSha256(f.sha256) &&
    typeof f.sha1 === 'string' &&
    Array.isArray(r.results) &&
    r.results.every(isResult) &&
    Array.isArray(r.iocs) &&
    r.iocs.every((i) => typeof i === 'string')
  )
}

export function loadHistory(): Report[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    // Отчёты старого демо-режима (demo: true) содержали выдуманные результаты: не показываем их как настоящие
    return Array.isArray(list) ? list.filter((r) => isReport(r) && !(r as Loose).demo) : []
  } catch {
    return []
  }
}

export function addToHistory(report: Report) {
  localStorage.setItem(KEY, JSON.stringify([report, ...loadHistory()].slice(0, MAX)))
}

export function clearHistory() {
  localStorage.removeItem(KEY)
}
