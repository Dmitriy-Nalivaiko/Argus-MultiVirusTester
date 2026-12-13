import type { DatabaseSync } from 'node:sqlite'
import type { FastifyInstance } from 'fastify'
import { currentUser } from './auth.ts'

// Копия ключей сервисов в аккаунте. Шифрует браузер паролем ключей (PBKDF2 + AES-GCM), пароль сюда не приходит:
// сервер хранит только шифротекст, поэтому утечка базы или украденная сессия ключей не раскрывают.
const b64 = (max: number) => ({ type: 'string', minLength: 4, maxLength: max, pattern: '^[A-Za-z0-9+/]+={0,2}$' })
const vaultSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['v', 'salt', 'iv', 'ct'],
  properties: { v: { const: 1 }, salt: b64(64), iv: b64(32), ct: b64(8000) },
}

export function registerVault(app: FastifyInstance, db: DatabaseSync) {
  app.get('/api/vault', async (req, reply) => {
    const user = currentUser(db, req)
    if (!user) return reply.code(401).send({ error: 'Не выполнен вход' })
    const row = db.prepare('SELECT json FROM vaults WHERE user_id = ?').get(user.id) as { json: string } | undefined
    return { vault: row ? (JSON.parse(row.json) as unknown) : null }
  })

  app.put('/api/vault', { schema: { body: vaultSchema }, config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req, reply) => {
    const user = currentUser(db, req)
    if (!user) return reply.code(401).send({ error: 'Не выполнен вход' })
    db.prepare(
      `INSERT INTO vaults (user_id, json, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at`,
    ).run(user.id, JSON.stringify(req.body), Date.now())
    return { ok: true }
  })

  app.delete('/api/vault', async (req, reply) => {
    const user = currentUser(db, req)
    if (!user) return reply.code(401).send({ error: 'Не выполнен вход' })
    db.prepare('DELETE FROM vaults WHERE user_id = ?').run(user.id)
    return { ok: true }
  })
}
