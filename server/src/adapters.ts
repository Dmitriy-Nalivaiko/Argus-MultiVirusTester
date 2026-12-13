import { createHash } from 'node:crypto'
import type { LookupResult, Note, Status } from '../../shared/sources.ts'

// Адаптеры внешних сервисов. Формат ответов сверен с их документацией (декабрь 2026).
// Ответы чужих серверов — недоверенные данные: берём только нужные поля и проверяем их типы.

export class UpstreamError extends Error {
  note: Note
  constructor(note: Note) {
    super(note)
    this.note = note
  }
}

export type Adapter = {
  /** Переменная окружения с ключом; без неё источник показывает «ключ не настроен» */
  key?: string
  keyOptional?: boolean
  /** Сколько запросов в минуту сервер в целом отправляет этому сервису */
  perMinute?: number
  /** Переменная окружения с адресом сервиса, для тех, что ставят у себя (CAPE); без неё — «не настроен» */
  baseEnv?: string
  lookup: (sha256: string, key: string, signal: AbortSignal, base: string) => Promise<LookupResult>
  upload?: (file: Blob, name: string, key: string, signal: AbortSignal, base: string) => Promise<void>
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 200) : undefined)
// Чужие ответы ограничены: не больше MAX_ENGINES движков, ответ сервиса не больше 5 МБ
const MAX_ENGINES = 100
const MAX_BODY = 5 * 1024 * 1024
export const DEFAULT_PER_MINUTE = 30
const strs = (v: unknown, max: number) => arr(v).map(str).filter((s): s is string => s !== undefined).slice(0, max)

/** null — сервис не знает файл (404) */
// Редиректы запрещены: fetch переносит на чужой хост и наши заголовки с ключами (x-apikey и т.п.)
async function call(url: string, init: RequestInit): Promise<unknown> {
  const res = await fetch(url, { ...init, redirect: 'error' })
  // Тело ответа с ошибкой не нужно, но его надо закрыть, иначе соединение висит до сборки мусора
  if (!res.ok) await res.body?.cancel().catch(() => {})
  if (res.status === 404) return null
  if (res.status === 429) throw new UpstreamError('quota')
  if (res.status === 401 || res.status === 403) throw new UpstreamError('noKey')
  if (!res.ok) throw new UpstreamError('failed')
  if (!res.body) return null
  const chunks: Uint8Array[] = []
  let size = 0
  for await (const chunk of res.body) {
    size += chunk.byteLength
    if (size > MAX_BODY) throw new UpstreamError('failed')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown
}

// Несколько движков из десятков легко ошибаются: «вредоносно» — от трёх срабатываний
const byEngines = (n: number): Status => (n >= 3 ? 'malicious' : n > 0 ? 'suspicious' : 'clean')

async function postFile(url: string, headers: Record<string, string>, file: Blob, name: string, signal: AbortSignal, extra: Record<string, string> = {}) {
  const form = new FormData()
  // Поля перед файлом: Tria.ge читает настройки (_json) до самого образца
  for (const [k, v] of Object.entries(extra)) form.append(k, v)
  form.append('file', file, name)
  const res = await fetch(url, { method: 'POST', headers, body: form, signal, redirect: 'error' })
  if (res.status === 429) throw new UpstreamError('quota')
  if (!res.ok) throw new UpstreamError('failed')
}

// Идентификаторы из чужих ответов попадают в путь следующего запроса: пропускаем только безопасные символы
const safeId = (v: unknown) => {
  const s = typeof v === 'number' && Number.isSafeInteger(v) ? String(v) : typeof v === 'string' ? v : ''
  return /^[\w-]{1,64}$/.test(s) ? s : undefined
}
const json = (body: unknown) => ({ headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

// Intezer выдаёт короткоживущий токен по ключу; храним его в памяти, при 401 берём новый
const intezerTokens = new Map<string, { token: string; until: number }>()
// Карта живёт весь процесс: держим в ней хеш ключа, а не сам ключ посетителя
const tokenId = (key: string) => createHash('sha256').update(key).digest('hex')
const INTEZER = 'https://analyze.intezer.com/api/v2-0'
async function intezerAuth(key: string, signal: AbortSignal) {
  let t = intezerTokens.get(tokenId(key))
  if (!t || t.until < Date.now()) {
    // Ключи посетителей: не даём карте токенов расти без конца
    if (intezerTokens.size > 1000) for (const [k, v] of intezerTokens) if (v.until < Date.now()) intezerTokens.delete(k)
    const token = str(obj(await call(`${INTEZER}/get-access-token`, { method: 'POST', ...json({ api_key: key }), signal })).result)
    if (!token) throw new UpstreamError('noKey')
    t = { token, until: Date.now() + 10 * 60_000 }
    intezerTokens.set(tokenId(key), t)
  }
  return { authorization: `Bearer ${t.token}` }
}
async function intezer(path: string, key: string, signal: AbortSignal) {
  try {
    return await call(`${INTEZER}${path}`, { headers: await intezerAuth(key, signal), signal })
  } catch (e) {
    if (e instanceof UpstreamError && e.note === 'noKey') intezerTokens.delete(tokenId(key))
    throw e
  }
}
const INTEZER_VERDICTS: Record<string, Status> = { malicious: 'malicious', suspicious: 'suspicious', trusted: 'clean', no_threats: 'clean', neutral: 'clean' }

const TRIAGE = 'https://api.tria.ge'
const bearer = (key: string) => ({ authorization: `Bearer ${key}` })
// Шкала Tria.ge 0–10 (как её показывает сайт): 8–10 — вредонос, 6–7 — подозрительное поведение
const byScore = (score: number, bad: number, warn: number): Status => (score >= bad ? 'malicious' : score >= warn ? 'suspicious' : 'clean')
const CAPE_HEADERS = (key: string): Record<string, string> => (key ? { authorization: `Token ${key}` } : {})
// CAPE сообщает об ошибках телом { error: true, error_value } с кодом 200
function capeData(body: unknown) {
  const b = obj(body)
  if (b.error === true) throw new UpstreamError(/rate limit/i.test(str(b.error_value) ?? '') ? 'quota' : 'failed')
  return b.data
}

const STATS = ['malicious', 'suspicious', 'undetected', 'harmless', 'timeout', 'failure', 'type-unsupported']
const HA_HEADERS = (key: string) => ({ 'api-key': key, 'user-agent': 'Falcon Sandbox', accept: 'application/json' })

export const ADAPTERS: Record<string, Adapter> = {
  virustotal: {
    key: 'VT_API_KEY',
    // Бесплатный ключ: 4 запроса в минуту
    perMinute: 4,
    async lookup(h, key, signal) {
      const body = await call(`https://www.virustotal.com/api/v3/files/${h}`, { headers: { 'x-apikey': key }, signal })
      if (!body) return { status: 'unknown' }
      const a = obj(obj(obj(body).data).attributes)
      const stats = obj(a.last_analysis_stats)
      const hits = Object.entries(obj(a.last_analysis_results))
        .map(([engine, r]) => ({ engine: str(engine) ?? '?', category: str(obj(r).category), result: str(obj(r).result) }))
        .filter((e) => e.category === 'malicious' || e.category === 'suspicious')
      const scanned = num(stats.malicious) + num(stats.suspicious) + num(stats.undetected) + num(stats.harmless)
      if (scanned === 0) return { status: 'unknown', note: 'pending' }
      const label = str(obj(a.popular_threat_classification).suggested_threat_label) ?? hits.find((e) => e.result)?.result
      return {
        status: byEngines(hits.length),
        detection: hits.length ? label : undefined,
        raw: {
          stats: Object.fromEntries(STATS.map((k) => [k, num(stats[k])])),
          label,
          type: str(a.type_description),
          name: str(a.meaningful_name),
          detections: Object.fromEntries(hits.slice(0, MAX_ENGINES).map((e) => [e.engine, e.result ?? e.category])),
        },
      }
    },
    upload: (file, name, key, signal) => postFile('https://www.virustotal.com/api/v3/files', { 'x-apikey': key }, file, name, signal),
  },

  metadefender: {
    key: 'METADEFENDER_API_KEY',
    async lookup(h, key, signal) {
      const body = await call(`https://api.metadefender.com/v4/hash/${h}`, { headers: { apikey: key }, signal })
      if (!body) return { status: 'unknown' }
      const s = obj(obj(body).scan_results)
      if ('progress_percentage' in s && num(s.progress_percentage) < 100) return { status: 'unknown', note: 'pending' }
      const hits = Object.entries(obj(s.scan_details))
        .map(([engine, d]) => ({ engine: str(engine) ?? '?', threat: str(obj(d).threat_found) }))
        .filter((d) => d.threat)
      const verdict = str(s.scan_all_result_a)
      return {
        status: num(s.total_avs) === 0 ? 'unknown' : byEngines(hits.length),
        detection: hits[0]?.threat,
        raw: { verdict, detected: num(s.total_detected_avs), total: num(s.total_avs), detections: Object.fromEntries(hits.slice(0, MAX_ENGINES).map((d) => [d.engine, d.threat])) },
      }
    },
    upload: (file, name, key, signal) => postFile('https://api.metadefender.com/v4/file', { apikey: key, filename: name }, file, name, signal),
  },

  opentip: {
    key: 'OPENTIP_API_KEY',
    async lookup(h, key, signal) {
      const body = obj(await call(`https://opentip.kaspersky.com/api/v1/search/hash?request=${h}`, { headers: { 'x-api-key': key }, signal }))
      const zone = str(body.Zone)
      const ZONES: Record<string, Status> = { Red: 'malicious', Yellow: 'suspicious', Green: 'clean' }
      const status = (zone && ZONES[zone]) || 'unknown'
      const detections = arr(body.DetectionsInfo).map((d) => str(obj(d).DetectionName)).filter(Boolean)
      return {
        status,
        detection: status === 'malicious' || status === 'suspicious' ? detections[0] : undefined,
        raw: { zone, fileStatus: str(obj(body.FileGeneralInfo).FileStatus), detections: detections.slice(0, 10) },
      }
    },
  },

  hybrid: {
    key: 'HYBRID_ANALYSIS_API_KEY',
    async lookup(h, key, signal) {
      const body = await call(`https://hybrid-analysis.com/api/v2/overview/${h}`, { headers: HA_HEADERS(key), signal })
      if (!body) return { status: 'unknown' }
      const b = obj(body)
      const verdict = str(b.verdict) ?? ''
      const status: Status = /malicious/i.test(verdict)
        ? 'malicious'
        : /suspicious/i.test(verdict)
          ? 'suspicious'
          : /whitelist|no specific threat|no threat/i.test(verdict) || b.whitelisted === true
            ? 'clean'
            : 'unknown'
      return {
        status,
        detection: status === 'malicious' || status === 'suspicious' ? (str(b.vx_family) ?? verdict) : undefined,
        raw: { verdict, threatScore: num(b.threat_score), family: str(b.vx_family), multiscan: num(b.multiscan_result), type: str(b.type), tags: strs(b.tags, 10) },
      }
    },
    // Быстрая проверка (антивирусы и ML), без полного запуска в песочнице: её можно делать с бесплатным ключом
    upload: (file, name, key, signal) =>
      postFile('https://hybrid-analysis.com/api/v2/quick-scan/file', HA_HEADERS(key), file, name, signal, { scan_type: 'all' }),
  },

  bazaar: {
    key: 'ABUSECH_AUTH_KEY',
    async lookup(h, key, signal) {
      const body = obj(
        await call('https://mb-api.abuse.ch/api/v1/', {
          method: 'POST',
          headers: { 'Auth-Key': key },
          body: new URLSearchParams({ query: 'get_info', hash: h }),
          signal,
        }),
      )
      const q = str(body.query_status)
      if (q === 'hash_not_found') return { status: 'unknown' }
      if (q !== 'ok') throw new UpstreamError(q === 'no_api_key' ? 'noKey' : 'failed')
      const d = obj(arr(body.data)[0])
      const tags = strs(d.tags, 10)
      // MalwareBazaar хранит только вредоносные образцы: найден — значит вредонос
      return {
        status: 'malicious',
        detection: str(d.signature) ?? tags[0] ?? 'malware',
        raw: { signature: str(d.signature), tags, fileType: str(d.file_type), firstSeen: str(d.first_seen) },
      }
    },
  },

  threatfox: {
    key: 'ABUSECH_AUTH_KEY',
    async lookup(h, key, signal) {
      const body = obj(
        await call('https://threatfox-api.abuse.ch/api/v1/', {
          method: 'POST',
          headers: { 'Auth-Key': key, 'content-type': 'application/json' },
          body: JSON.stringify({ query: 'search_hash', hash: h }),
          signal,
        }),
      )
      const q = str(body.query_status)
      const data = arr(body.data).map(obj)
      if (q !== 'ok' || data.length === 0) {
        if (q === 'ok' || q === 'no_result') return { status: 'unknown' }
        throw new UpstreamError('failed')
      }
      const iocs = data.map((d) => str(d.ioc)).filter((s): s is string => s !== undefined)
      return {
        status: 'malicious',
        detection: str(data[0]?.malware_printable),
        iocs: iocs.slice(0, 20),
        raw: { malware: str(data[0]?.malware_printable), threatType: str(data[0]?.threat_type), confidence: num(data[0]?.confidence_level), iocs: iocs.length },
      }
    },
  },

  otx: {
    key: 'OTX_API_KEY',
    keyOptional: true,
    async lookup(h, key, signal) {
      const body = obj(
        await call(`https://otx.alienvault.com/api/v1/indicators/file/${h}/general`, { headers: key ? { 'X-OTX-API-KEY': key } : {}, signal }),
      )
      const p = obj(body.pulse_info)
      const count = num(p.count)
      // Упоминание в отчётах сообщества — сигнал, но не приговор: такие подборки бывают шумными
      return count > 0
        ? { status: 'suspicious', raw: { pulses: count, names: arr(p.pulses).map((x) => str(obj(x).name)).filter(Boolean).slice(0, 5) } }
        : { status: 'unknown' }
    },
  },

  circl: {
    async lookup(h, _key, signal) {
      const body = await call(`https://hashlookup.circl.lu/lookup/sha256/${h}`, { headers: { accept: 'application/json' }, signal })
      if (!body) return { status: 'unknown' }
      const b = obj(body)
      const known = str(b.KnownMalicious)
      // CIRCL — база известных файлов (NSRL и пакеты дистрибутивов); KnownMalicious — пометка, что файл есть в базах вредоносов
      return {
        status: known ? 'malicious' : 'clean',
        detection: known ? `Known malicious (${known})` : undefined,
        raw: { fileName: str(b.FileName), source: str(b.source), knownMalicious: known, trust: num(b['hashlookup:trust']) || undefined },
      }
    },
  },

  // Песочница Tria.ge: ищем последний готовый отчёт по хешу. Ключ — в личном кабинете tria.ge (бесплатно для исследователей)
  triage: {
    key: 'TRIAGE_API_KEY',
    async lookup(h, key, signal) {
      // shortcut: синтаксис запроса sha256: взят с сайта Tria.ge, его документация закрыта от автоматических запросов; сверить при первом ключе
      const samples = arr(obj(await call(`${TRIAGE}/v0/search?query=sha256:${h}&limit=20`, { headers: bearer(key), signal })).data).map(obj)
      if (samples.length === 0) return { status: 'unknown' }
      const done = samples.find((x) => x.status === 'reported')
      if (!done) return samples.some((x) => x.status !== 'failed') ? { status: 'unknown', note: 'pending' } : { status: 'unknown' }
      const id = safeId(done.id)
      if (!id) return { status: 'unknown' }
      const a = obj(obj(await call(`${TRIAGE}/v1/samples/${id}/overview.json`, { headers: bearer(key), signal })).analysis)
      const score = num(a.score)
      const family = strs(a.family, 5)
      const status = byScore(score, 8, 6)
      return { status, detection: status === 'clean' ? undefined : (family[0] ?? `score ${score}/10`), raw: { score, family, tags: strs(a.tags, 10), sample: id } }
    },
    upload: (file, name, key, signal) =>
      postFile(`${TRIAGE}/v0/samples`, bearer(key), file, name, signal, { _json: JSON.stringify({ kind: 'file', interactive: false }) }),
  },

  intezer: {
    key: 'INTEZER_API_KEY',
    async lookup(h, key, signal) {
      const body = await intezer(`/files/${h}`, key, signal)
      if (!body) return { status: 'unknown' }
      const r = obj(obj(body).result)
      const verdict = str(r.verdict)
      const status = (verdict && INTEZER_VERDICTS[verdict]) || 'unknown'
      const family = str(r.family_name)
      return {
        status,
        detection: status === 'malicious' || status === 'suspicious' ? (family ?? verdict) : undefined,
        raw: { verdict, subVerdict: str(r.sub_verdict), family },
      }
    },
    async upload(file, name, key, signal) {
      const form = new FormData()
      form.append('file', file, name)
      // 201 — анализ создан, 409 — этот файл уже анализируется: для нас одно и то же
      const res = await fetch(`${INTEZER}/analyze`, { method: 'POST', headers: await intezerAuth(key, signal), body: form, signal, redirect: 'error' })
      if (res.status === 401) intezerTokens.delete(tokenId(key))
      if (res.status === 429 || res.status === 403) throw new UpstreamError('quota')
      if (!res.ok && res.status !== 409) throw new UpstreamError('failed')
    },
  },

  // CAPE обычно ставят у себя: адрес API (…/apiv2) в CAPE_URL, токен нужен, только если на сервере включена авторизация
  cape: {
    key: 'CAPE_API_TOKEN',
    keyOptional: true,
    baseEnv: 'CAPE_URL',
    perMinute: 5,
    async lookup(h, key, signal, base) {
      const tasks = arr(capeData(await call(`${base}/tasks/search/sha256/${h}/`, { headers: CAPE_HEADERS(key), signal }))).map(obj)
      if (tasks.length === 0) return { status: 'unknown' }
      const done = tasks.filter((t) => t.status === 'reported').sort((a, b) => num(b.id) - num(a.id))
      if (!done[0]) return tasks.some((t) => !String(t.status).startsWith('failed')) ? { status: 'unknown', note: 'pending' } : { status: 'unknown' }
      const id = safeId(done[0].id)
      if (!id) return { status: 'unknown' }
      const t = obj(capeData(await call(`${base}/tasks/view/${id}/`, { headers: CAPE_HEADERS(key), signal })))
      const score = num(t.malscore)
      // Старые версии CAPE отдают detections строкой, новые — списком { family, details }
      const families = typeof t.detections === 'string' ? strs([t.detections], 1) : arr(t.detections).map((d) => str(obj(d).family)).filter((s): s is string => !!s).slice(0, 5)
      // Пороги как в интерфейсе CAPE: больше 6 — красный, больше 2 — жёлтый
      const status: Status = families.length || score > 6 ? 'malicious' : score > 2 ? 'suspicious' : 'clean'
      return { status, detection: status === 'clean' ? undefined : (families[0] ?? `malscore ${score}`), raw: { malscore: score, families, task: id } }
    },
    upload: (file, name, key, signal, base) => postFile(`${base}/tasks/create/file/`, CAPE_HEADERS(key), file, name, signal),
  },

  // ANY.RUN: поиск по хешу есть только в TI Lookup (отдельный продукт); API песочницы ищет лишь по своим задачам
  anyrun: {
    key: 'ANYRUN_API_KEY',
    async lookup(h, key, signal) {
      const body = obj(
        await call('https://api.any.run/v1/intelligence/api/search', {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `API-Key ${key}` },
          body: JSON.stringify({ query: `sha256:"${h}"` }),
          signal,
        }),
      )
      const summary = obj(body.summary)
      const tasks = arr(body.sourceTasks).length
      const found = Object.entries(body).some(([k, v]) => k !== 'summary' && arr(v).length > 0)
      if (!found) return { status: 'unknown' }
      const LEVELS: Status[] = ['clean', 'suspicious', 'malicious']
      const level = summary.threatLevel
      const status = (typeof level === 'number' && LEVELS[level]) || 'unknown'
      const tags = strs(summary.tags, 10)
      return { status, detection: status === 'clean' ? undefined : tags[0], raw: { threatLevel: num(summary.threatLevel), tags, tasks, lastSeen: str(summary.lastSeen) } }
    },
  },
}
