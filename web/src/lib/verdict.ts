import type { Category, SourceResult } from './scan.ts'

// Логика без текста: подписи берутся из словаря выбранного языка (web/src/i18n)

export type Verdict = 'clean' | 'suspicious' | 'danger' | 'unknown'

const detected = (r: SourceResult) => r.status === 'malicious' || r.status === 'suspicious'
// Ответил по делу: «нет данных», ошибки и недоступные источники в счёт не идут
const answered = (r: SourceResult) => r.status !== 'unknown' && r.status !== 'error'

export function overall(results: SourceResult[]): Verdict {
  const bad = results.filter((r) => r.status === 'malicious')
  if (bad.length >= 3 || bad.some((r) => r.category === 'sandbox')) return 'danger'
  if (results.some(detected)) return 'suspicious'
  // Файл, который никто не знает, — не «чистый»: так выглядит и свежий вредонос
  return results.some(answered) ? 'clean' : 'unknown'
}

const CATEGORIES: Category[] = ['av', 'sandbox', 'intel', 'local']

export function summarize(results: SourceResult[]) {
  const categories = CATEGORIES.map((category) => {
    const items = results.filter((r) => r.category === category)
    return { category, total: items.filter(answered).length, detected: items.filter(detected).length, verdict: overall(items) }
  })
  return { total: results.filter(answered).length, detected: results.filter(detected).length, detections: results.filter(detected), categories }
}

export type Kind =
  | 'eicar' | 'pua' | 'adware' | 'ransom' | 'backdoor' | 'stealer' | 'miner' | 'worm'
  | 'exploit' | 'downloader' | 'trojan' | 'virus' | 'hacktool' | 'heuristic' | 'unknown'
type Level = 'low' | 'medium' | 'high'

// Порядок важен: первое совпадение побеждает («not-a-virus» раньше «virus», «Trojan-PSW» раньше «Trojan»)
const RULES: [RegExp, Kind, Level][] = [
  [/eicar/i, 'eicar', 'low'],
  [/not-a-virus|\bpua\b|\bpup\b|riskware|risktool|unwanted/i, 'pua', 'low'],
  [/adware/i, 'adware', 'low'],
  [/ransom|filecoder|cryptolock/i, 'ransom', 'high'],
  [/backdoor|\brat\b|remoteadmin/i, 'backdoor', 'high'],
  [/steal|spy|pws|psw|keylog|banker/i, 'stealer', 'high'],
  [/miner/i, 'miner', 'medium'],
  [/worm/i, 'worm', 'high'],
  [/exploit|cve-\d/i, 'exploit', 'high'],
  [/downloader|dropper/i, 'downloader', 'high'],
  [/trojan/i, 'trojan', 'high'],
  [/virus|virut|sality/i, 'virus', 'high'],
  [/hacktool/i, 'hacktool', 'medium'],
  [/heur|generic|agen|\bml\b|malware|packed|entropy|unsigned/i, 'heuristic', 'medium'],
]

export function explainDetection(name: string | undefined): { kind: Kind; level: Level } {
  const hit = RULES.find(([re]) => re.test(name ?? ''))
  return hit ? { kind: hit[1], level: hit[2] } : { kind: 'unknown', level: 'medium' }
}

/** Вердикт по одному срабатыванию для режима «Кратко». */
export function detectionVerdict(r: SourceResult): Verdict {
  return explainDetection(r.detection).level === 'low' || r.status === 'suspicious' ? 'suspicious' : 'danger'
}

export type AdviceKey = 'eicar' | 'danger' | 'falsePositive' | 'caution' | 'unknown'
const WEAK_KINDS = new Set<Kind>(['pua', 'adware', 'heuristic'])

export function advice(verdict: Verdict, results: SourceResult[]): { key: AdviceKey; count: number } | null {
  const hits = results.filter(detected)
  const count = hits.length
  if (count > 0 && hits.every((r) => explainDetection(r.detection).kind === 'eicar')) return { key: 'eicar', count }
  if (verdict === 'danger') return { key: 'danger', count }
  if (verdict === 'suspicious') {
    // «Ложное срабатывание» — только если каждое срабатывание слабое: «подозрительно» или эвристика/PUA/реклама.
    // Уверенное «вредоносно» без названия (например, база известных вредоносов CIRCL) слабым не считается
    const weak = count <= 2 && hits.every((r) => r.status === 'suspicious' || WEAK_KINDS.has(explainDetection(r.detection).kind))
    return { key: weak ? 'falsePositive' : 'caution', count }
  }
  if (verdict === 'unknown') return { key: 'unknown', count }
  return null
}
