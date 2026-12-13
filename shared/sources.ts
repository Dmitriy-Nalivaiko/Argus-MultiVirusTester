// Общее для клиента и сервера: список источников и формат ответа /api/lookup

export type Category = 'av' | 'sandbox' | 'intel' | 'local'
export type Status = 'clean' | 'suspicious' | 'malicious' | 'unknown' | 'error'
export type Note = 'desktopOnly' | 'noApi' | 'noKey' | 'badKey' | 'quota' | 'timeout' | 'failed' | 'pending'

type Source = {
  id: string
  name: string
  category: Category
  link?: (sha256: string) => string
  /** Вклад в «точность» проверки, в сумме 100 */
  weight?: number
  /** Ключ, который посетитель может подключить сам (см. KEYS); у abuse.ch один ключ на две базы */
  keyId?: KeyId
}

/** Насколько сложно получить ключ: в этом порядке сервисы и предлагаются */
export type Signup = 'none' | 'social' | 'email' | 'request' | 'paid'
export const SIGNUP_ORDER: Signup[] = ['none', 'social', 'email', 'request', 'paid']

// Ссылка ведёт сразу на страницу ключа (после входа). Адреса сверены в декабре 2026.
// CIRCL и OTX работают без ключа, поэтому их здесь нет. CAPE тоже нет: адрес песочницы от посетителя заставил бы сервер ходить куда угодно (SSRF), её подключает только владелец
export const KEYS = [
  { id: 'virustotal', name: 'VirusTotal', signup: 'social', url: 'https://www.virustotal.com/gui/my-apikey' },
  { id: 'abusech', name: 'abuse.ch: MalwareBazaar + ThreatFox', signup: 'social', url: 'https://auth.abuse.ch/' },
  { id: 'metadefender', name: 'MetaDefender Cloud', signup: 'email', url: 'https://metadefender.com/login' },
  { id: 'opentip', name: 'Kaspersky OpenTIP', signup: 'email', url: 'https://opentip.kaspersky.com/token' },
  { id: 'hybrid', name: 'Hybrid Analysis', signup: 'email', url: 'https://hybrid-analysis.com/my-account?tab=%23api-key-tab' },
  { id: 'intezer', name: 'Intezer', signup: 'email', url: 'https://analyze.intezer.com/account-details' },
  { id: 'triage', name: 'Tria.ge', signup: 'request', url: 'https://tria.ge/signup/researcher' },
  { id: 'anyrun', name: 'ANY.RUN', signup: 'paid', url: 'https://app.any.run/profile/' },
] as const satisfies readonly { id: string; name: string; signup: Signup; url: string }[]
export type KeyId = (typeof KEYS)[number]['id']

/** Ключ посетителя: печатные ASCII-символы (ключ уходит в заголовок запроса к сервису), не длиннее 200 */
export const USER_KEY_RE = /^[\x21-\x7e]{8,200}$/

// Ссылки только там, где формат адреса проверен; у остальных сервисов публичной страницы по хешу нет или она не подтверждена
export const SOURCES: Source[] = [
  { id: 'virustotal', name: 'VirusTotal', category: 'av', link: (h) => `https://www.virustotal.com/gui/file/${h}`, weight: 40, keyId: 'virustotal' },
  { id: 'metadefender', name: 'MetaDefender Cloud', category: 'av', link: (h) => `https://metadefender.com/results/file/${h}/hash/overview`, weight: 15, keyId: 'metadefender' },
  { id: 'opentip', name: 'Kaspersky OpenTIP', category: 'av', weight: 12, keyId: 'opentip' },
  { id: 'jotti', name: 'Jotti', category: 'av', link: (h) => `https://virusscan.jotti.org/en-US/search/hash/${h}` },
  { id: 'drweb', name: 'Dr.Web', category: 'av' },
  { id: 'hybrid', name: 'Hybrid Analysis', category: 'sandbox', link: (h) => `https://www.hybrid-analysis.com/sample/${h}`, weight: 10, keyId: 'hybrid' },
  { id: 'anyrun', name: 'ANY.RUN', category: 'sandbox', weight: 3, keyId: 'anyrun' },
  { id: 'triage', name: 'Tria.ge', category: 'sandbox', weight: 5, keyId: 'triage' },
  { id: 'cape', name: 'CAPE', category: 'sandbox' },
  { id: 'bazaar', name: 'MalwareBazaar', category: 'intel', link: (h) => `https://bazaar.abuse.ch/sample/${h}/`, weight: 6, keyId: 'abusech' },
  { id: 'threatfox', name: 'ThreatFox', category: 'intel', weight: 4, keyId: 'abusech' },
  { id: 'otx', name: 'AlienVault OTX', category: 'intel', link: (h) => `https://otx.alienvault.com/indicator/file/${h}`, weight: 1 },
  { id: 'circl', name: 'CIRCL hashlookup', category: 'intel', link: (h) => `https://hashlookup.circl.lu/lookup/sha256/${h}`, weight: 1 },
  { id: 'intezer', name: 'Intezer', category: 'intel', weight: 3, keyId: 'intezer' },
  { id: 'clamav', name: 'ClamAV', category: 'local' },
  { id: 'yara', name: 'YARA', category: 'local' },
  { id: 'pe', name: 'PE', category: 'local' },
  { id: 'defender', name: 'Windows Defender', category: 'local' },
]

export type LookupResult = {
  status: Status
  detection?: string
  note?: Note
  iocs?: string[]
  raw?: Record<string, unknown>
}

export const SHA256_RE = /^[0-9a-f]{64}$/
// Прямая загрузка в VirusTotal принимает до 32 МБ; больше — только по хешу
export const MAX_UPLOAD_BYTES = 32 * 1024 * 1024
