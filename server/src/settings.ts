import type { DatabaseSync } from 'node:sqlite'
import type { FastifyInstance } from 'fastify'
import { sanitizeSettings, settingsSchema } from '../../shared/settings.ts'
import { currentUser } from './auth.ts'

export function registerSettings(app: FastifyInstance, db: DatabaseSync) {
  app.get('/api/settings', async (req, reply) => {
    const user = currentUser(db, req)
    if (!user) return reply.code(401).send({ error: 'Не выполнен вход' })
    const row = db.prepare('SELECT json FROM settings WHERE user_id = ?').get(user.id) as { json: string } | undefined
    return { settings: row ? sanitizeSettings(JSON.parse(row.json)) : null }
  })

  app.put('/api/settings', { schema: { body: settingsSchema } }, async (req, reply) => {
    const user = currentUser(db, req)
    if (!user) return reply.code(401).send({ error: 'Не выполнен вход' })
    const settings = sanitizeSettings(req.body)
    db.prepare(
      `INSERT INTO settings (user_id, json, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at`,
    ).run(user.id, JSON.stringify(settings), Date.now())
    return { settings }
  })
}
