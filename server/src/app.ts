import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import cookie from '@fastify/cookie'
import helmet from '@fastify/helmet'
import rateLimit from '@fastify/rate-limit'
import fastifyStatic from '@fastify/static'
import Fastify from 'fastify'
import { registerAuth } from './auth.ts'
import { openDb } from './db.ts'
import { registerScan } from './scan.ts'
import { registerSettings } from './settings.ts'
import { registerVault } from './vault.ts'

const WEB_DIST = fileURLToPath(new URL('../../web/dist', import.meta.url))

export async function buildApp({
  dbPath,
  logger = false,
  env = process.env,
}: {
  dbPath: string
  logger?: boolean
  env?: Record<string, string | undefined>
}) {
  const isProd = env.NODE_ENV === 'production'
  // За reverse proxy задайте TRUST_PROXY (число прокси или их IP): иначе rate limit видит всех пользователей как один IP
  const tp = env.TRUST_PROXY
  const trustProxy = !tp ? false : /^\d+$/.test(tp) ? (_addr: string, hop: number) => hop < Number(tp) : tp
  // Защита от DNS rebinding: чужой сайт может направить своё имя на наш IP, и браузер сочтёт запросы «своими»
  const allowedHosts = (env.ALLOWED_HOSTS ?? 'localhost,127.0.0.1,[::1]').split(',').map((h) => h.trim().toLowerCase()).filter(Boolean)
  const app = Fastify({
    logger,
    bodyLimit: 16 * 1024,
    trustProxy,
    // Медленные клиенты (slowloris) не держат соединение вечно; запас — на загрузку файла до 32 МБ
    requestTimeout: 120_000,
    // Строгая валидация: лишние поля и строки вместо чисел/булевых дают 400, а не молча исправляются
    ajv: { customOptions: { removeAdditional: false, coerceTypes: false } },
  })

  const db = openDb(dbPath)
  app.addHook('onClose', async () => db.close())

  await app.register(helmet, {
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        imgSrc: ["'self'", 'data:'],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        requireTrustedTypesFor: ["'script'"],
        // На http://localhost апгрейд до https сломал бы загрузку
        ...(isProd ? { upgradeInsecureRequests: [] } : {}),
      },
    },
  })
  await app.register(rateLimit, { max: 100, timeWindow: '1 minute' })
  await app.register(cookie)

  app.addHook('onRequest', async (req, reply) => {
    let hostname = ''
    try {
      hostname = new URL(`http://${req.headers.host ?? ''}`).hostname
    } catch {
      // пустой или битый Host
    }
    if (!allowedHosts.includes(hostname)) return reply.code(421).send({ error: 'Неизвестный адрес сервера' })
  })
  // Ответы API не кэшируются браузером и прокси: в них данные аккаунта и результаты проверок
  app.addHook('onSend', async (req, reply) => {
    if (req.url.startsWith('/api/')) reply.header('cache-control', 'no-store')
  })

  // CSRF: изменяющие запросы принимаем только со своего же origin
  app.addHook('onRequest', async (req, reply) => {
    if (req.method === 'GET' || req.method === 'HEAD') return
    let originHost: string | undefined
    try {
      originHost = new URL(req.headers.origin ?? '').host
    } catch {
      originHost = undefined
    }
    const site = req.headers['sec-fetch-site']
    if (originHost !== req.headers.host || (site !== undefined && site !== 'same-origin')) {
      return reply.code(403).send({ error: 'Запрос с чужого сайта отклонён' })
    }
  })

  registerAuth(app, db)
  registerSettings(app, db)
  registerVault(app, db)
  registerScan(app, db, env)

  if (existsSync(WEB_DIST)) await app.register(fastifyStatic, { root: WEB_DIST })
  return app
}
