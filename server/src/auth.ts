import { argon2, createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { promisify } from 'node:util'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'

const argon2Async = promisify(argon2)

// Параметры OWASP для Argon2id: 19 МиБ памяти, 2 прохода, 1 поток
const PARAMS = { memory: 19456, passes: 2, parallelism: 1, tagLength: 32 }
const SESSION_MS = 30 * 24 * 60 * 60 * 1000
export const COOKIE = '__Host-sid'

export async function hashPassword(password: string): Promise<string> {
  const nonce = randomBytes(16)
  const hash = await argon2Async('argon2id', { message: password, nonce, ...PARAMS })
  return `argon2id$m=${PARAMS.memory},t=${PARAMS.passes},p=${PARAMS.parallelism}$${nonce.toString('base64')}$${hash.toString('base64')}`
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [alg, params, salt, hash] = stored.split('$')
  const m = /^m=(\d+),t=(\d+),p=(\d+)$/.exec(params ?? '')
  if (alg !== 'argon2id' || !m || !salt || !hash) return false
  const expected = Buffer.from(hash, 'base64')
  const actual = await argon2Async('argon2id', {
    message: password,
    nonce: Buffer.from(salt, 'base64'),
    memory: Number(m[1]),
    passes: Number(m[2]),
    parallelism: Number(m[3]),
    tagLength: expected.length,
  })
  return timingSafeEqual(actual, expected)
}

// Для несуществующего email всё равно считаем хеш: время ответа не выдаёт, есть ли аккаунт
const dummyHash = hashPassword(randomBytes(16).toString('hex'))

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex')

export type User = { id: number; email: string }

// NFKC: «josé» в разных формах Юникода — один адрес. Управляющие и невидимые символы (NUL, RTL-override) запрещены.
const normalizeEmail = (email: string) => (/[\p{Cc}\p{Cf}]/u.test(email) ? null : email.normalize('NFKC').toLowerCase())

export function currentUser(db: DatabaseSync, req: FastifyRequest): User | undefined {
  const token = req.cookies[COOKIE]
  if (!token) return undefined
  return db
    .prepare('SELECT u.id, u.email FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?')
    .get(sha256(token), Date.now()) as User | undefined
}

function startSession(db: DatabaseSync, reply: FastifyReply, userId: number) {
  const token = randomBytes(32).toString('base64url')
  const expires = Date.now() + SESSION_MS
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(Date.now())
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(sha256(token), userId, expires)
  // В БД только хеш токена: утечка базы не даёт войти в чужие сессии
  reply.setCookie(COOKIE, token, { httpOnly: true, secure: true, sameSite: 'strict', path: '/', expires: new Date(expires) })
}

type Creds = { email: string; password: string }

const credsSchema = (minPassword: number) => ({
  body: {
    type: 'object',
    additionalProperties: false,
    required: ['email', 'password'],
    properties: {
      email: { type: 'string', maxLength: 254, pattern: '^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$' },
      password: { type: 'string', minLength: minPassword, maxLength: 256 },
    },
  },
})

const strictLimit = { rateLimit: { max: 10, timeWindow: '15 minutes' } }

export function registerAuth(app: FastifyInstance, db: DatabaseSync) {
  app.post('/api/auth/register', { schema: credsSchema(10), config: strictLimit }, async (req, reply) => {
    const { email, password } = req.body as Creds
    const normalized = normalizeEmail(email)
    if (!normalized) return reply.code(400).send({ error: 'Недопустимые символы в email' })
    if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(normalized)) {
      return reply.code(409).send({ error: 'Этот email уже зарегистрирован' })
    }
    const pass = await hashPassword(password)
    const { lastInsertRowid } = db
      .prepare('INSERT INTO users (email, pass, created_at) VALUES (?, ?, ?)')
      .run(normalized, pass, Date.now())
    startSession(db, reply, Number(lastInsertRowid))
    return { email: normalized }
  })

  app.post('/api/auth/login', { schema: credsSchema(1), config: strictLimit }, async (req, reply) => {
    const { email, password } = req.body as Creds
    const normalized = normalizeEmail(email)
    if (!normalized) return reply.code(401).send({ error: 'Неверный email или пароль' })
    const row = db.prepare('SELECT id, pass FROM users WHERE email = ?').get(normalized) as { id: number; pass: string } | undefined
    const ok = await verifyPassword(password, row?.pass ?? (await dummyHash))
    if (!row || !ok) return reply.code(401).send({ error: 'Неверный email или пароль' })
    startSession(db, reply, row.id)
    return { email: normalized }
  })

  app.post('/api/auth/logout', async (req, reply) => {
    const token = req.cookies[COOKIE]
    if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token))
    reply.clearCookie(COOKIE, { httpOnly: true, secure: true, sameSite: 'strict', path: '/' })
    return { ok: true }
  })

  const clearSession = (reply: FastifyReply) => reply.clearCookie(COOKIE, { httpOnly: true, secure: true, sameSite: 'strict', path: '/' })

  // Если cookie украли (например, стилер), выход на своём устройстве вора не выкинет: нужен выход везде
  app.post('/api/auth/logout-all', async (req, reply) => {
    const user = currentUser(db, req)
    if (!user) return reply.code(401).send({ error: 'Не выполнен вход' })
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id)
    clearSession(reply)
    return { ok: true }
  })

  // Смена пароля закрывает все остальные сессии: если пароль утёк, вор теряет и вход, и уже открытые сессии
  app.post(
    '/api/account/password',
    {
      config: strictLimit,
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['current', 'next'],
          properties: {
            current: { type: 'string', minLength: 1, maxLength: 256 },
            next: { type: 'string', minLength: 10, maxLength: 256 },
          },
        },
      },
    },
    async (req, reply) => {
      const user = currentUser(db, req)
      if (!user) return reply.code(401).send({ error: 'Не выполнен вход' })
      const { current, next } = req.body as { current: string; next: string }
      const row = db.prepare('SELECT pass FROM users WHERE id = ?').get(user.id) as { pass: string }
      if (!(await verifyPassword(current, row.pass))) return reply.code(403).send({ error: 'Неверный пароль' })
      db.prepare('UPDATE users SET pass = ? WHERE id = ?').run(await hashPassword(next), user.id)
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id)
      startSession(db, reply, user.id)
      return { ok: true }
    },
  )

  // Удаление требует пароль: одной украденной cookie для этого мало. Сессии и настройки удаляются каскадом.
  app.post(
    '/api/account/delete',
    {
      config: strictLimit,
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['password'],
          properties: { password: { type: 'string', minLength: 1, maxLength: 256 } },
        },
      },
    },
    async (req, reply) => {
      const user = currentUser(db, req)
      if (!user) return reply.code(401).send({ error: 'Не выполнен вход' })
      const row = db.prepare('SELECT pass FROM users WHERE id = ?').get(user.id) as { pass: string }
      if (!(await verifyPassword((req.body as { password: string }).password, row.pass))) {
        return reply.code(403).send({ error: 'Неверный пароль' })
      }
      db.prepare('DELETE FROM users WHERE id = ?').run(user.id)
      clearSession(reply)
      return { ok: true }
    },
  )

  app.get('/api/me', async (req, reply) => {
    const user = currentUser(db, req)
    if (!user) return reply.code(401).send({ error: 'Не выполнен вход' })
    return { email: user.email }
  })
}
