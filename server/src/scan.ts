import { createHash } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { MAX_UPLOAD_BYTES, SOURCES, USER_KEY_RE, type LookupResult, type Note } from '../../shared/sources.ts'
import { ADAPTERS, DEFAULT_PER_MINUTE, UpstreamError, type Adapter } from './adapters.ts'

type Env = Record<string, string | undefined>

const HOUR = 3600_000
// Найденное меняется редко; «не знаю» — чаще (файл могли только что загрузить)
const ttl = (r: LookupResult) => (r.status === 'unknown' ? HOUR : 6 * HOUR)
const PENDING_MS = 15 * 60_000
const MAX_PARALLEL_UPLOADS = 3
// Хеш тестового файла EICAR: им проверяем, что ключ посетителя рабочий
const EICAR = '275a021bbfb6489e54d471899f7db9d1663fc695ec2fe2a2c4538aabf651fd0f'
const VISITOR_KEYS = new Set(SOURCES.filter((s) => s.keyId).map((s) => s.id))

class BadKey extends Error {}
/** Ключ посетителя из заголовка x-key-<источник>. Ключи не пишутся ни в лог, ни в кэш, на сервере не хранятся. */
function visitorKey(req: FastifyRequest, source: string): string | undefined {
  const v = req.headers[`x-key-${source}`]
  if (v === undefined) return undefined
  if (typeof v !== 'string' || !VISITOR_KEYS.has(source) || !USER_KEY_RE.test(v)) throw new BadKey()
  return v
}
const keyTag = (key: string) => createHash('sha256').update(key).digest('hex').slice(0, 16)

export function registerScan(app: FastifyInstance, db: DatabaseSync, env: Env) {
  const getCached = db.prepare('SELECT json FROM lookups WHERE source = ? AND sha256 = ? AND expires_at > ?')
  const putCached = db.prepare('INSERT OR REPLACE INTO lookups (source, sha256, json, expires_at) VALUES (?, ?, ?, ?)')
  const dropCached = db.prepare('DELETE FROM lookups WHERE source = ? AND sha256 = ?')
  const dropExpired = db.prepare('DELETE FROM lookups WHERE expires_at <= ?')

  // Файлы, отправленные на анализ: пока ждём результат, «не знаю» не кэшируем.
  // shortcut: в памяти процесса; при нескольких экземплярах сервера перенести в БД
  const pending = new Map<string, number>()

  const keyOf = (a: Adapter) => (a.key ? env[a.key] : undefined)
  const baseOf = (a: Adapter) => (a.baseEnv ? env[a.baseEnv]?.replace(/\/+$/, '') : undefined) ?? ''
  const configured = (a: Adapter) => (!a.key || !!keyOf(a) || !!a.keyOptional) && (!a.baseEnv || !!baseOf(a))

  // Посетителям показываем только то, что на этом сервере реально работает; владельцу — список неподключённого в лог
  const active = SOURCES.filter((s) => {
    const a = ADAPTERS[s.id]
    return a !== undefined && configured(a)
  }).map((s) => s.id)
  const canUpload = active.some((id) => ADAPTERS[id]?.upload)
  const off = SOURCES.filter((s) => ADAPTERS[s.id] && !active.includes(s.id)).map((s) => s.name)
  if (off.length) app.log.warn(`Не подключены (нет ключей в .env, см. README): ${off.join(', ')}`)
  const uploadable = Object.entries(ADAPTERS).flatMap(([id, a]) => (a.upload ? [id] : []))
  app.get('/api/sources', async () => ({ active, upload: canUpload, uploadable }))

  // Поминутный бюджет запросов на каждый ключ: на ключ сервера — общий для всех посетителей, на ключ посетителя — свой.
  // Анонимный поток случайных хешей не сожжёт лимит ключа за секунды. Кэш бюджет не тратит.
  // shortcut: только поминутно и в памяти; дневной лимит VirusTotal (500) так не защищён
  const calls = new Map<string, number[]>()
  function takeBudget(bucket: string, perMinute: number) {
    const now = Date.now()
    // Ключей посетителей может быть много: старые окна выбрасываем, чтобы карта не росла без конца
    if (calls.size > 5000) for (const [k, ts] of calls) if (!ts.some((t) => t > now - 60_000)) calls.delete(k)
    const recent = (calls.get(bucket) ?? []).filter((t) => t > now - 60_000)
    if (recent.length >= perMinute) return false
    recent.push(now)
    calls.set(bucket, recent)
    return true
  }
  const bucketOf = (source: string, visitor?: string) => (visitor ? `${source}:${keyTag(visitor)}` : source)

  // Без этих ограничений сервер работал бы прокси для массовой проверки краденых ключей,
  // а сервисы могли бы забанить его IP вместе с ключом владельца.
  // shortcut: потолок общий на всех посетителей и только в памяти; на большом сайте считать по IP или выносить в Redis
  const VISITOR_PER_MINUTE = 60
  const rejected = new Map<string, number>()
  const REJECT_MS = 10 * 60_000
  /** Можно ли сейчас обратиться к сервису с ключом посетителя: ключ не отвергнут недавно и общий потолок не исчерпан */
  function visitorGate(source: string, visitor: string, perMinute: number): Note | undefined {
    const now = Date.now()
    if ((rejected.get(bucketOf(source, visitor)) ?? 0) > now) return 'badKey'
    if (!takeBudget(bucketOf(source, visitor), perMinute) || !takeBudget(`${source}:visitors`, VISITOR_PER_MINUTE)) return 'quota'
    return undefined
  }
  function remember(source: string, visitor: string | undefined, note: Note) {
    if (!visitor || note !== 'badKey') return
    const now = Date.now()
    if (rejected.size > 5000) for (const [k, until] of rejected) if (until <= now) rejected.delete(k)
    rejected.set(bucketOf(source, visitor), now + REJECT_MS)
  }
  const noteOf = (e: unknown, visitor?: string): Note => {
    const note = e instanceof UpstreamError ? e.note : e instanceof Error && e.name === 'TimeoutError' ? 'timeout' : 'failed'
    // 401/403 с ключом посетителя — значит, не подходит именно его ключ
    return note === 'noKey' && visitor ? 'badKey' : note
  }

  async function lookup(source: string, sha256: string, visitor?: string): Promise<LookupResult> {
    const adapter = ADAPTERS[source]
    if (!adapter) return { status: 'unknown', note: SOURCES.find((s) => s.id === source)?.category === 'local' ? 'desktopOnly' : 'noApi' }
    // Ключ посетителя важнее ключа сервера: так у каждого свой лимит
    const key = visitor ?? keyOf(adapter)
    if (!visitor && !configured(adapter)) return { status: 'unknown', note: 'noKey' }

    const id = `${source}:${sha256}`
    // Проверяем «ждём анализ» в момент использования, а не до await: загрузка могла закончиться, пока шёл запрос
    const waiting = () => (pending.get(id) ?? 0) > Date.now()
    const row = getCached.get(source, sha256, Date.now()) as { json: string } | undefined
    if (row) {
      const cached = JSON.parse(row.json) as LookupResult
      if (!(waiting() && cached.status === 'unknown')) return cached
    }

    const perMinute = adapter.perMinute ?? DEFAULT_PER_MINUTE
    const blocked = visitor ? visitorGate(source, visitor, perMinute) : takeBudget(source, perMinute) ? undefined : 'quota'
    if (blocked) return { status: 'error', note: blocked }
    let result: LookupResult
    try {
      result = await adapter.lookup(sha256, key ?? '', AbortSignal.timeout(15_000), baseOf(adapter))
    } catch (e) {
      const note = noteOf(e, visitor)
      remember(source, visitor, note)
      return { status: 'error', note }
    }
    if (result.note === 'pending' || (waiting() && result.status === 'unknown')) return { ...result, note: 'pending' }
    pending.delete(id)
    // Ответ по ключу посетителя в общий кэш не кладём: у Tria.ge и Intezer по личному ключу видны его приватные анализы
    if (visitor) return result
    const now = Date.now()
    dropExpired.run(now)
    // Срок жизни округлён до часа: по нему нельзя точно восстановить время проверки
    putCached.run(source, sha256, JSON.stringify(result), Math.ceil((now + ttl(result)) / HOUR) * HOUR)
    return result
  }

  app.post(
    '/api/lookup',
    {
      // Одна проверка — 18 запросов, плюс опрос после загрузки файла
      config: { rateLimit: { max: 120, timeWindow: '1 minute' } },
      // Не пишем в лог каждую проверку (IP + время): сервер не должен вести журнал «кто что проверял»
      logLevel: 'warn',
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['source', 'sha256'],
          properties: {
            source: { type: 'string', enum: SOURCES.map((s) => s.id) },
            sha256: { type: 'string', pattern: '^[0-9a-f]{64}$' },
          },
        },
      },
    },
    // Хеш в теле, а не в адресе: адреса попадают в логи, а сервер не должен помнить, кто что проверял
    async (req, reply) => {
      const { source, sha256 } = req.body as { source: string; sha256: string }
      let visitor: string | undefined
      try {
        visitor = visitorKey(req, source)
      } catch {
        return reply.code(400).send({ error: 'Неверный формат ключа' })
      }
      return lookup(source, sha256, visitor)
    },
  )

  // Проверка ключа посетителя одним пробным запросом (хеш EICAR): «работает» или «не подходит»
  app.post(
    '/api/keys/check',
    {
      config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
      logLevel: 'warn',
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['source'],
          properties: { source: { type: 'string', enum: [...VISITOR_KEYS] } },
        },
      },
    },
    async (req, reply) => {
      const { source } = req.body as { source: string }
      let visitor: string | undefined
      try {
        visitor = visitorKey(req, source)
      } catch {
        return reply.code(400).send({ error: 'Неверный формат ключа' })
      }
      const adapter = ADAPTERS[source]
      if (!visitor || !adapter) return reply.code(400).send({ error: 'Нужен ключ' })
      const blocked = visitorGate(source, visitor, adapter.perMinute ?? DEFAULT_PER_MINUTE)
      if (blocked) return { ok: false, note: blocked }
      try {
        await adapter.lookup(EICAR, visitor, AbortSignal.timeout(15_000), '')
        return { ok: true }
      } catch (e) {
        const note = noteOf(e, visitor)
        remember(source, visitor, note)
        // Лимит исчерпан — значит, сервис ключ узнал
        return { ok: note === 'quota', note }
      }
    },
  )

  // Двоичное тело разрешено только этому маршруту (отдельная область плагина), остальным — прежние 16 КБ JSON.
  // JSON и прочие парсеры здесь убраны: иначе 32 МБ JSON разбирались бы в объекты и съедали сотни МБ памяти
  void app.register(async (scope) => {
    scope.removeAllContentTypeParsers()

    // Каждая загрузка держит в памяти до ~64 МБ (тело и его копия для отправки): ограничиваем их число на весь сервер.
    // Хук срабатывает до чтения тела, поэтому лишние запросы не занимают память.
    let inFlight = 0
    const counted = new WeakSet<object>()
    scope.addHook('onRequest', async (req, reply) => {
      if (inFlight >= MAX_PARALLEL_UPLOADS) return reply.code(503).send({ error: 'Сервер занят загрузками, попробуйте через минуту' })
      inFlight++
      counted.add(req)
    })
    const release = async (req: object) => {
      if (counted.delete(req)) inFlight--
    }
    scope.addHook('onResponse', release)
    scope.addHook('onRequestAbort', release)
    scope.addContentTypeParser('application/octet-stream', { parseAs: 'buffer', bodyLimit: MAX_UPLOAD_BYTES }, (_req, body, done) => {
      done(null, body)
    })

    scope.post(
      '/api/upload',
      {
        config: { rateLimit: { max: 5, timeWindow: '10 minutes' } },
        logLevel: 'warn',
        schema: { headers: { type: 'object', properties: { 'x-file-ext': { type: 'string', pattern: '^[a-z0-9]{0,10}$' } } } },
      },
      async (req, reply) => {
        const body = req.body
        if (!Buffer.isBuffer(body) || body.length === 0) return reply.code(400).send({ error: 'Нужен файл в теле запроса' })

        let targets
        try {
          targets = Object.entries(ADAPTERS).flatMap(([id, a]) => {
            const visitor = visitorKey(req, id)
            const key = visitor ?? keyOf(a)
            const base = baseOf(a)
            return a.upload && (visitor || (configured(a) && (key || a.keyOptional))) ? [{ id, upload: a.upload, key: key ?? '', base }] : []
          })
        } catch {
          return reply.code(400).send({ error: 'Неверный формат ключа' })
        }
        if (targets.length === 0) return reply.code(503).send({ error: 'На сервере не настроены сервисы для загрузки' })

        // Хеш считаем сами: клиенту не верим. Файл живёт только в памяти этого запроса, на диск не пишется.
        const sha256 = createHash('sha256').update(body).digest('hex')
        const ext = req.headers['x-file-ext']
        // Имя файла пользователя может содержать личные данные: сервисам уходит только расширение
        const name = typeof ext === 'string' && ext ? `sample.${ext}` : 'sample'
        const file = new Blob([body])

        const now = Date.now()
        for (const [k, until] of pending) if (until <= now) pending.delete(k)

        const sent: Record<string, boolean> = {}
        await Promise.all(
          targets.map(async (t) => {
            try {
              await t.upload(file, name, t.key, AbortSignal.timeout(120_000), t.base)
              pending.set(`${t.id}:${sha256}`, now + PENDING_MS)
              dropCached.run(t.id, sha256)
              sent[t.id] = true
            } catch {
              sent[t.id] = false
            }
          }),
        )
        return { sha256, sent }
      },
    )
  })
}
