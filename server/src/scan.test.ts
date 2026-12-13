import { createHash } from 'node:crypto'
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { buildApp } from './app.ts'

// Внешние сервисы подменены: тесты не ходят в сеть и не тратят чужие лимиты
const fetchMock = vi.fn<typeof fetch>()
vi.stubGlobal('fetch', fetchMock)
// Подменяем только часы: так поминутный бюджет VirusTotal не мешает соседним тестам
vi.useFakeTimers({ toFake: ['Date'] })

const app = await buildApp({ dbPath: ':memory:', env: { VT_API_KEY: 'test-key', ALLOWED_HOSTS: 'argus.test' } })
const bare = await buildApp({ dbPath: ':memory:', env: { ALLOWED_HOSTS: 'argus.test' } })
afterAll(async () => {
  await app.close()
  await bare.close()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})
beforeEach(() => {
  fetchMock.mockReset()
  vi.setSystemTime(Date.now() + 61_000)
})

const same = { host: 'argus.test', origin: 'http://argus.test', 'sec-fetch-site': 'same-origin' }
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const lookup = (source: string, sha256: string, a = app) =>
  a.inject({ method: 'POST', url: '/api/lookup', headers: same, payload: { source, sha256 } })

const H1 = 'a'.repeat(64)
const vtFile = (malicious: number) =>
  json(200, {
    data: {
      attributes: {
        last_analysis_stats: { malicious, suspicious: 0, undetected: 60 - malicious, harmless: 0 },
        last_analysis_results: Object.fromEntries(
          Array.from({ length: malicious }, (_, i) => [`Engine${i}`, { category: 'malicious', result: `Trojan.Gen.${i}` }]),
        ),
        popular_threat_classification: { suggested_threat_label: 'trojan.gen' },
      },
    },
  })

test('неверный хеш и неизвестный источник — 400', async () => {
  expect((await lookup('virustotal', 'not-a-hash')).statusCode).toBe(400)
  expect((await lookup('evil.example', H1)).statusCode).toBe(400)
  expect(fetchMock).not.toHaveBeenCalled()
})

test('без ключа, без API и локальные источники не ходят в сеть', async () => {
  expect((await lookup('metadefender', H1)).json()).toEqual({ status: 'unknown', note: 'noKey' })
  expect((await lookup('jotti', H1)).json()).toEqual({ status: 'unknown', note: 'noApi' })
  expect((await lookup('clamav', H1)).json()).toEqual({ status: 'unknown', note: 'desktopOnly' })
  expect(fetchMock).not.toHaveBeenCalled()
})

test('VirusTotal: разбор ответа, ключ в заголовке и кэш', async () => {
  fetchMock.mockResolvedValueOnce(vtFile(5))
  const reply = await lookup('virustotal', H1)
  expect(reply.headers['cache-control']).toBe('no-store')
  const res = reply.json()
  expect(res).toMatchObject({ status: 'malicious', detection: 'trojan.gen' })
  // Из чужого ответа берутся только известные числовые поля
  expect(Object.keys(res.raw.stats)).toEqual(['malicious', 'suspicious', 'undetected', 'harmless', 'timeout', 'failure', 'type-unsupported'])
  const [url, init] = fetchMock.mock.calls[0] ?? []
  expect(url).toBe(`https://www.virustotal.com/api/v3/files/${H1}`)
  expect(new Headers(init?.headers).get('x-apikey')).toBe('test-key')
  expect(init?.redirect).toBe('error')
  // Второй запрос берётся из кэша
  expect((await lookup('virustotal', H1)).json()).toEqual(res)
  expect(fetchMock).toHaveBeenCalledTimes(1)
})

test('одно-два срабатывания — «подозрительно», не «угроза»', async () => {
  fetchMock.mockResolvedValueOnce(vtFile(1))
  expect((await lookup('virustotal', 'b'.repeat(64))).json()).toMatchObject({ status: 'suspicious' })
})

test('лимит сервиса — ошибка без кэша, неизвестный файл — «нет данных»', async () => {
  const h = 'c'.repeat(64)
  fetchMock.mockResolvedValueOnce(json(429, { error: { code: 'QuotaExceededError' } }))
  expect((await lookup('virustotal', h)).json()).toEqual({ status: 'error', note: 'quota' })
  fetchMock.mockResolvedValueOnce(json(404, { error: { code: 'NotFoundError' } }))
  expect((await lookup('virustotal', h)).json()).toEqual({ status: 'unknown' })
  expect(fetchMock).toHaveBeenCalledTimes(2)
})

test('чужие данные в ответе не ломают разбор', async () => {
  fetchMock.mockResolvedValueOnce(json(200, { data: { attributes: { last_analysis_stats: 'oops', last_analysis_results: [1, 2] } } }))
  expect((await lookup('virustotal', 'd'.repeat(64))).json()).toEqual({ status: 'unknown', note: 'pending' })
})

test('загрузка: хеш считает сервер, сервисам уходит только расширение, потом ждём анализ', async () => {
  // Больше общих 16 КБ: у загрузки свой лимит в 32 МБ
  const bytes = Buffer.alloc(100 * 1024, 7)
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  fetchMock.mockResolvedValueOnce(json(200, { data: { type: 'analysis', id: 'x' } }))
  const res = await app.inject({
    method: 'POST',
    url: '/api/upload',
    headers: { ...same, 'content-type': 'application/octet-stream', 'x-file-ext': 'exe' },
    payload: bytes,
  })
  expect(res.json()).toEqual({ sha256, sent: { virustotal: true } })
  const form = fetchMock.mock.calls[0]?.[1]?.body
  expect(form).toBeInstanceOf(FormData)
  expect((form as FormData).get('file')).toMatchObject({ name: 'sample.exe', size: bytes.length })

  // Пока сервис анализирует, «не знаю» превращается в «анализируется» и не кэшируется
  fetchMock.mockResolvedValueOnce(json(404, {}))
  expect((await lookup('virustotal', sha256)).json()).toEqual({ status: 'unknown', note: 'pending' })
  fetchMock.mockResolvedValueOnce(vtFile(0))
  expect((await lookup('virustotal', sha256)).json()).toMatchObject({ status: 'clean' })
})

test('загрузка проверяет расширение и наличие сервисов; двоичное тело есть только у /api/upload', async () => {
  const up = (headers: Record<string, string>, a = app) =>
    a.inject({ method: 'POST', url: '/api/upload', headers: { ...same, 'content-type': 'application/octet-stream', ...headers }, payload: Buffer.from('x') })
  expect((await up({ 'x-file-ext': '../evil' })).statusCode).toBe(400)
  expect((await up({}, bare)).statusCode).toBe(503)
  const other = await app.inject({ method: 'PUT', url: '/api/settings', headers: { ...same, 'content-type': 'application/octet-stream' }, payload: Buffer.from('x') })
  expect(other.statusCode).toBe(415)
  expect(fetchMock).not.toHaveBeenCalled()
})

test('общий бюджет VirusTotal: не больше 4 запросов в минуту на весь сервер', async () => {
  fetchMock.mockImplementation(async () => vtFile(0))
  for (let i = 0; i < 4; i++) expect((await lookup('virustotal', String(i).repeat(64))).json()).toMatchObject({ status: 'clean' })
  expect((await lookup('virustotal', 'e'.repeat(64))).json()).toEqual({ status: 'error', note: 'quota' })
  expect(fetchMock).toHaveBeenCalledTimes(4)
})

test('чужое имя хоста (DNS rebinding) отклоняется для любых запросов', async () => {
  const evil = { host: 'rebind.attacker.example:3999', origin: 'http://rebind.attacker.example:3999', 'sec-fetch-site': 'same-origin' }
  expect((await app.inject({ method: 'GET', url: '/api/me', headers: evil })).statusCode).toBe(421)
  expect((await app.inject({ method: 'POST', url: '/api/lookup', headers: evil, payload: { source: 'virustotal', sha256: H1 } })).statusCode).toBe(421)
  expect(fetchMock).not.toHaveBeenCalled()
})

test('JSON на /api/upload не разбирается (иначе 32 МБ JSON съедают память)', async () => {
  const res = await app.inject({ method: 'POST', url: '/api/upload', headers: { ...same, 'content-type': 'application/json' }, payload: '[{},{}]' })
  expect(res.statusCode).toBe(415)
})

test('гонка: ответ «не знаю», начатый до загрузки, не затирает ожидание анализа', async () => {
  const fresh = await buildApp({ dbPath: ':memory:', env: { VT_API_KEY: 'k', ALLOWED_HOSTS: 'argus.test' } })
  const bytes = Buffer.from('race condition sample')
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  let answer: (r: Response) => void = () => {}
  fetchMock.mockImplementationOnce(() => new Promise<Response>((r) => (answer = r)))
  const early = lookup('virustotal', sha256, fresh)
  await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))

  fetchMock.mockResolvedValueOnce(json(200, { data: { type: 'analysis', id: 'x' } }))
  const up = await fresh.inject({ method: 'POST', url: '/api/upload', headers: { ...same, 'content-type': 'application/octet-stream' }, payload: bytes })
  expect(up.json()).toMatchObject({ sent: { virustotal: true } })

  answer(json(404, {}))
  expect((await early).json()).toEqual({ status: 'unknown', note: 'pending' })
  // «Не знаю» не попало в кэш: следующий опрос снова спрашивает сервис и видит результат
  fetchMock.mockResolvedValueOnce(vtFile(4))
  expect((await lookup('virustotal', sha256, fresh)).json()).toMatchObject({ status: 'malicious' })
  await fresh.close()
})

test('не больше трёх загрузок одновременно на весь сервер', async () => {
  const fresh = await buildApp({ dbPath: ':memory:', env: { VT_API_KEY: 'k', ALLOWED_HOSTS: 'argus.test' } })
  const answers: ((r: Response) => void)[] = []
  fetchMock.mockImplementation(() => new Promise<Response>((r) => answers.push(r)))
  const send = (i: number) =>
    fresh.inject({ method: 'POST', url: '/api/upload', headers: { ...same, 'content-type': 'application/octet-stream' }, payload: Buffer.from(`file ${i}`) })
  const first = [send(1), send(2), send(3)]
  await vi.waitFor(() => expect(answers).toHaveLength(3))
  expect((await send(4)).statusCode).toBe(503)
  for (const a of answers) a(json(200, { data: { id: 'x' } }))
  expect((await Promise.all(first)).map((r) => r.statusCode)).toEqual([200, 200, 200])
  // Слот освобождается после ответа
  fetchMock.mockResolvedValueOnce(json(200, { data: { id: 'x' } }))
  expect((await send(5)).statusCode).toBe(200)
  await fresh.close()
})

describe('песочницы и TI', () => {
  const env = {
    ALLOWED_HOSTS: 'argus.test',
    TRIAGE_API_KEY: 'tk',
    INTEZER_API_KEY: 'ik',
    ANYRUN_API_KEY: 'ak',
    CAPE_URL: 'https://cape.example/apiv2/',
  }
  let extra: Awaited<ReturnType<typeof buildApp>>
  beforeAll(async () => {
    extra = await buildApp({ dbPath: ':memory:', env })
  })
  afterAll(() => extra.close())
  const hash = (c: string) => c.repeat(64)
  const urls = () => fetchMock.mock.calls.map(([u]) => String(u))

  test('без адреса CAPE и без ключей — «не настроен»', async () => {
    for (const s of ['cape', 'triage', 'intezer', 'anyrun']) expect((await lookup(s, hash('1'), bare)).json()).toEqual({ status: 'unknown', note: 'noKey' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  test('Tria.ge: берёт готовый отчёт, ID из ответа проверяется', async () => {
    fetchMock.mockResolvedValueOnce(json(200, { data: [{ id: '201023-abc', status: 'reported' }] }))
    fetchMock.mockResolvedValueOnce(json(200, { analysis: { score: 10, family: ['agenttesla'], tags: ['stealer'] } }))
    expect((await lookup('triage', hash('2'), extra)).json()).toMatchObject({ status: 'malicious', detection: 'agenttesla', raw: { score: 10 } })
    expect(urls()).toEqual([`https://api.tria.ge/v0/search?query=sha256:${hash('2')}&limit=20`, 'https://api.tria.ge/v1/samples/201023-abc/overview.json'])
    expect(new Headers(fetchMock.mock.calls[0]?.[1]?.headers).get('authorization')).toBe('Bearer tk')

    // Анализ ещё идёт — ждём; чужой ID с «../» в путь не попадает
    fetchMock.mockResolvedValueOnce(json(200, { data: [{ id: 'x', status: 'running' }] }))
    expect((await lookup('triage', hash('3'), extra)).json()).toEqual({ status: 'unknown', note: 'pending' })
    fetchMock.mockReset()
    fetchMock.mockResolvedValueOnce(json(200, { data: [{ id: '../../v0/samples', status: 'reported' }] }))
    expect((await lookup('triage', hash('4'), extra)).json()).toEqual({ status: 'unknown' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  test('Intezer: токен берётся один раз и обновляется после 401', async () => {
    fetchMock.mockResolvedValueOnce(json(200, { result: 'tok1' }))
    fetchMock.mockResolvedValueOnce(json(200, { result: { verdict: 'malicious', family_name: 'Emotet' } }))
    fetchMock.mockResolvedValueOnce(json(404, {}))
    expect((await lookup('intezer', hash('5'), extra)).json()).toMatchObject({ status: 'malicious', detection: 'Emotet' })
    expect((await lookup('intezer', hash('6'), extra)).json()).toEqual({ status: 'unknown' })
    expect(urls().filter((u) => u.endsWith('/get-access-token'))).toHaveLength(1)
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({ api_key: 'ik' })
    expect(new Headers(fetchMock.mock.calls[2]?.[1]?.headers).get('authorization')).toBe('Bearer tok1')

    fetchMock.mockReset()
    fetchMock.mockResolvedValueOnce(json(401, {}))
    expect((await lookup('intezer', hash('7'), extra)).json()).toEqual({ status: 'error', note: 'noKey' })
    fetchMock.mockResolvedValueOnce(json(200, { result: 'tok2' }))
    fetchMock.mockResolvedValueOnce(json(200, { result: { verdict: 'trusted' } }))
    expect((await lookup('intezer', hash('7'), extra)).json()).toMatchObject({ status: 'clean' })
  })

  test('CAPE: последняя готовая задача, malscore и семейства; лимит в теле ответа — quota', async () => {
    fetchMock.mockResolvedValueOnce(json(200, { error: [], data: [{ id: 3, status: 'reported' }, { id: 9, status: 'reported' }, { id: 12, status: 'running' }] }))
    fetchMock.mockResolvedValueOnce(json(200, { error: false, data: { malscore: 4.5, detections: [{ family: 'Lumma', details: [] }] } }))
    expect((await lookup('cape', hash('8'), extra)).json()).toMatchObject({ status: 'malicious', detection: 'Lumma', raw: { malscore: 4.5, task: '9' } })
    expect(urls()).toEqual([`https://cape.example/apiv2/tasks/search/sha256/${hash('8')}/`, 'https://cape.example/apiv2/tasks/view/9/'])

    fetchMock.mockResolvedValueOnce(json(200, { error: [], data: [{ id: 1, status: 'reported' }] }))
    fetchMock.mockResolvedValueOnce(json(200, { error: false, data: { malscore: 3 } }))
    expect((await lookup('cape', hash('9'), extra)).json()).toMatchObject({ status: 'suspicious' })
    fetchMock.mockResolvedValueOnce(json(200, { error: true, error_value: 'Rate limit exceeded for this API' }))
    expect((await lookup('cape', hash('b'), extra)).json()).toEqual({ status: 'error', note: 'quota' })
  })

  test('ANY.RUN TI Lookup: уровень угрозы и пустой ответ', async () => {
    fetchMock.mockResolvedValueOnce(json(200, { summary: { threatLevel: 2, tags: ['remcos'] }, sourceTasks: [{ related: 'x' }] }))
    expect((await lookup('anyrun', hash('c'), extra)).json()).toMatchObject({ status: 'malicious', detection: 'remcos' })
    const init = fetchMock.mock.calls[0]?.[1]
    expect(new Headers(init?.headers).get('authorization')).toBe('API-Key ak')
    expect(JSON.parse(String(init?.body))).toEqual({ query: `sha256:"${hash('c')}"` })
    fetchMock.mockResolvedValueOnce(json(200, { summary: { threatLevel: null }, sourceTasks: [], relatedFiles: [] }))
    expect((await lookup('anyrun', hash('d'), extra)).json()).toEqual({ status: 'unknown' })
  })

  test('загрузка уходит и в Tria.ge (настройки до файла), и в CAPE по своему адресу', async () => {
    fetchMock.mockImplementation(async () => json(201, { result_url: '/analyses/x' }))
    // Intezer сначала просит токен — он уже в памяти после прошлого теста
    const res = await extra.inject({ method: 'POST', url: '/api/upload', headers: { ...same, 'content-type': 'application/octet-stream', 'x-file-ext': 'exe' }, payload: Buffer.from('sandbox me') })
    expect(res.json()).toMatchObject({ sent: { triage: true, intezer: true, cape: true } })
    const triage = fetchMock.mock.calls.find(([u]) => String(u) === 'https://api.tria.ge/v0/samples')?.[1]?.body as FormData
    expect([...triage.keys()]).toEqual(['_json', 'file'])
    expect(urls()).toContain('https://cape.example/apiv2/tasks/create/file/')
  })
})

test('список рабочих источников: только подключённые, без служебных пометок', async () => {
  const sources = async (a: typeof app) => (await a.inject({ method: 'GET', url: '/api/sources', headers: same })).json()
  // Без ключей работают только сервисы, которым ключ не нужен; загрузки нет
  const uploadable = ['virustotal', 'metadefender', 'hybrid', 'triage', 'intezer', 'cape']
  expect(await sources(bare)).toEqual({ active: ['otx', 'circl'], upload: false, uploadable })
  expect(await sources(app)).toEqual({ active: ['virustotal', 'otx', 'circl'], upload: true, uploadable })
})

describe('ключи посетителя', () => {
  const withKey = (key: string, source: string, sha256: string, a = bare) =>
    a.inject({ method: 'POST', url: '/api/lookup', headers: { ...same, [`x-key-${source}`]: key }, payload: { source, sha256 } })
  const sentKey = (i = 0) => new Headers(fetchMock.mock.calls[i]?.[1]?.headers).get('x-apikey')

  test('ключ посетителя доходит до сервиса и важнее ключа сервера', async () => {
    fetchMock.mockResolvedValueOnce(vtFile(0))
    expect((await withKey('visitor-key-1', 'virustotal', 'e'.repeat(64))).json()).toMatchObject({ status: 'clean' })
    expect(sentKey()).toBe('visitor-key-1')
    fetchMock.mockResolvedValueOnce(vtFile(0))
    await withKey('visitor-key-2', 'virustotal', 'f'.repeat(64), app)
    expect(sentKey(1)).toBe('visitor-key-2')
  })

  test('мусорный ключ и ключ для источника без ключей посетителя — 400, запроса к сервису нет', async () => {
    for (const [key, source] of [['has space x', 'virustotal'], ['short', 'virustotal'], ['ключ-кириллицей', 'virustotal'], ['valid-key-1', 'circl'], ['valid-key-1', 'cape']] as const) {
      expect((await withKey(key, source, H1)).statusCode).toBe(400)
    }
    expect(fetchMock).not.toHaveBeenCalled()
  })

  test('неподходящий ключ — badKey, а не «не настроен»', async () => {
    fetchMock.mockResolvedValueOnce(json(401, {}))
    expect((await withKey('wrong-key-123', 'virustotal', '1'.repeat(64))).json()).toEqual({ status: 'error', note: 'badKey' })
  })

  test('бюджет отдельный на каждый ключ', async () => {
    fetchMock.mockImplementation(async () => json(404, {}))
    for (const c of ['4', '5', '6', '7']) expect((await withKey('budget-key-a', 'virustotal', c.repeat(64))).json()).toEqual({ status: 'unknown' })
    // У ключа A лимит VirusTotal (4 в минуту) кончился, у ключа B — свой
    const a5 = await withKey('budget-key-a', 'virustotal', 'b'.repeat(64))
    expect(a5.json()).toEqual({ status: 'error', note: 'quota' })
    expect((await withKey('budget-key-b', 'virustotal', 'c'.repeat(64))).json()).toEqual({ status: 'unknown' })
  })

  test('проверка ключа: работает / не подходит / без ключа', async () => {
    const check = (key?: string) =>
      bare.inject({ method: 'POST', url: '/api/keys/check', headers: { ...same, ...(key ? { 'x-key-virustotal': key } : {}) }, payload: { source: 'virustotal' } })
    fetchMock.mockResolvedValueOnce(vtFile(60))
    expect((await check('good-key-123')).json()).toEqual({ ok: true })
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('275a021bbfb6489e54d471899f7db9d1663fc695ec2fe2a2c4538aabf651fd0f')
    fetchMock.mockResolvedValueOnce(json(403, {}))
    expect((await check('bad-key-1234')).json()).toEqual({ ok: false, note: 'badKey' })
    expect((await check()).statusCode).toBe(400)
    // Ключ abuse.ch проверяется через MalwareBazaar, CAPE ключи посетителей не принимает
    expect((await bare.inject({ method: 'POST', url: '/api/keys/check', headers: same, payload: { source: 'cape' } })).statusCode).toBe(400)
  })

  test('сам ключ посетителя не остаётся в памяти сервера: в картах токенов и бюджетов только хеш', async () => {
    const key = 'intezer-visitor-1'
    const set = vi.spyOn(Map.prototype, 'set')
    fetchMock.mockResolvedValueOnce(json(200, { result: 'tok-v' }))
    fetchMock.mockResolvedValueOnce(json(200, { result: { verdict: 'malicious', family_name: 'Emotet' } }))
    expect((await withKey(key, 'intezer', '8'.repeat(64))).json()).toMatchObject({ status: 'malicious' })
    const stored = set.mock.calls.flat().filter((a) => typeof a === 'string' && a.includes(key))
    set.mockRestore()
    expect(stored).toEqual([])
  })

  test('загрузка уходит с ключом посетителя даже без ключей на сервере', async () => {
    fetchMock.mockImplementation(async () => json(200, { data: { id: 'x' } }))
    const res = await bare.inject({
      method: 'POST',
      url: '/api/upload',
      headers: { ...same, 'content-type': 'application/octet-stream', 'x-key-virustotal': 'upload-key-1' },
      payload: Buffer.from('visitor upload'),
    })
    expect(res.json()).toMatchObject({ sent: { virustotal: true } })
    expect(sentKey()).toBe('upload-key-1')
  })
})

describe('ключи посетителя: кэш и отвергнутые ключи', () => {
  const ask = (key: string, sha256: string) =>
    bare.inject({ method: 'POST', url: '/api/lookup', headers: { ...same, 'x-key-virustotal': key }, payload: { source: 'virustotal', sha256 } })

  test('ответ по ключу посетителя не попадает в общий кэш', async () => {
    fetchMock.mockImplementation(async () => vtFile(5))
    const h = '9'.repeat(64)
    expect((await ask('private-key-1', h)).json()).toMatchObject({ status: 'malicious' })
    // Второй посетитель с другим ключом не получает чужой ответ из кэша: сервер снова спрашивает сервис
    await ask('private-key-2', h)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    // А без ключа (у bare ключа сервера нет) — «не настроено», а не чужой результат
    const anon = await bare.inject({ method: 'POST', url: '/api/lookup', headers: same, payload: { source: 'virustotal', sha256: h } })
    expect(anon.json()).toEqual({ status: 'unknown', note: 'noKey' })
  })

  test('отвергнутый сервисом ключ 10 минут не уходит к сервису повторно', async () => {
    fetchMock.mockImplementation(async () => json(401, {}))
    expect((await ask('stolen-key-1', 'a'.repeat(64))).json()).toEqual({ status: 'error', note: 'badKey' })
    expect((await ask('stolen-key-1', 'b'.repeat(64))).json()).toEqual({ status: 'error', note: 'badKey' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
