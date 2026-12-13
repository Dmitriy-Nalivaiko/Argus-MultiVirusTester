import { afterAll, expect, test } from 'vitest'
import { DEFAULTS } from '../../shared/settings.ts'
import { buildApp } from './app.ts'
import { COOKIE } from './auth.ts'

const app = await buildApp({ dbPath: ':memory:', env: { ALLOWED_HOSTS: 'vt.test' } })
afterAll(() => app.close())

const same = { host: 'vt.test', origin: 'http://vt.test', 'sec-fetch-site': 'same-origin' }
const creds = { email: 'User@Example.com', password: 'correct horse battery' }
let sid = ''

const call = (method: 'GET' | 'POST' | 'PUT', url: string, payload?: object, headers: Record<string, string> = same) =>
  app.inject({ method, url, payload, headers, cookies: sid ? { [COOKIE]: sid } : {} })

test('регистрация ставит защищённую cookie', async () => {
  const res = await call('POST', '/api/auth/register', creds)
  expect(res.statusCode).toBe(200)
  expect(res.json()).toEqual({ email: 'user@example.com' })
  const c = res.cookies.find((x) => x.name === COOKIE)
  expect(c).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Strict', path: '/' })
  sid = c?.value ?? ''
  expect(res.headers['content-security-policy']).toContain("default-src 'self'")
})

test('повторная регистрация и короткий пароль отклоняются', async () => {
  expect((await call('POST', '/api/auth/register', creds)).statusCode).toBe(409)
  expect((await call('POST', '/api/auth/register', { email: 'a@b.cd', password: 'short' })).statusCode).toBe(400)
})

test('настройки: пусто → сохранить → прочитать', async () => {
  expect((await call('GET', '/api/me')).json()).toEqual({ email: 'user@example.com' })
  expect((await call('GET', '/api/settings')).json()).toEqual({ settings: null })
  const dark = { ...DEFAULTS, theme: 'dark' }
  expect((await call('PUT', '/api/settings', dark)).statusCode).toBe(200)
  expect((await call('GET', '/api/settings')).json()).toEqual({ settings: dark })
})

test('невалидные настройки дают 400', async () => {
  expect((await call('PUT', '/api/settings', { ...DEFAULTS, theme: 'pink' })).statusCode).toBe(400)
  expect((await call('PUT', '/api/settings', { ...DEFAULTS, evil: 1 })).statusCode).toBe(400)
  expect((await call('PUT', '/api/settings', { ...DEFAULTS, uploadFiles: 'true' })).statusCode).toBe(400)
})

test('запросы с чужого сайта отклоняются', async () => {
  const put = (h: Record<string, string>) => call('PUT', '/api/settings', DEFAULTS, h)
  expect((await put({ host: 'vt.test' })).statusCode).toBe(403)
  expect((await put({ ...same, origin: 'https://evil.test' })).statusCode).toBe(403)
  expect((await put({ ...same, 'sec-fetch-site': 'cross-site' })).statusCode).toBe(403)
})

test('вход: неверный пароль 401, верный 200; после выхода сессия недействительна', async () => {
  const old = sid
  sid = ''
  expect((await call('POST', '/api/auth/login', { ...creds, password: 'wrong password!' })).statusCode).toBe(401)
  expect((await call('POST', '/api/auth/login', { email: 'nobody@example.com', password: 'whatever123' })).statusCode).toBe(401)
  const ok = await call('POST', '/api/auth/login', creds)
  expect(ok.statusCode).toBe(200)
  sid = ok.cookies.find((x) => x.name === COOKIE)?.value ?? ''
  expect(sid).not.toBe('')
  expect(sid).not.toBe(old)
  await call('POST', '/api/auth/logout')
  expect((await call('GET', '/api/me')).statusCode).toBe(401)
})
