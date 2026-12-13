import { afterAll, expect, test } from 'vitest'
import { DEFAULTS } from '../../shared/settings.ts'
import { buildApp } from './app.ts'

const app = await buildApp({ dbPath: ':memory:', env: { ALLOWED_HOSTS: 'argus.test' } })
afterAll(() => app.close())

const same = { host: 'argus.test', origin: 'http://argus.test', 'sec-fetch-site': 'same-origin' }
const register = (email: string) =>
  app.inject({ method: 'POST', url: '/api/auth/register', headers: same, payload: { email, password: 'correct horse battery' } })

test('одинаковые на вид адреса в разных формах Юникода — один аккаунт', async () => {
  expect((await register('josé@test.io')).statusCode).toBe(200)
  expect((await register('jose\u0301@test.io')).statusCode).toBe(409)
})

test('управляющие и невидимые символы в email запрещены', async () => {
  expect((await register('\u202Eevil@test.io')).statusCode).toBe(400)
  expect((await register('a\u0000b@test.io')).statusCode).toBe(400)
})

const sid = (res: { cookies: { name: string; value: string }[] }) => res.cookies.find((c) => c.name === '__Host-sid')?.value ?? ''
const as = (cookie: string, method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: object) =>
  app.inject({ method, url, payload, headers: same, cookies: cookie ? { '__Host-sid': cookie } : {} })
const creds = { email: 'owner@test.io', password: 'correct horse battery' }

test('выход везде закрывает все сессии, включая украденную', async () => {
  const mine = sid(await register(creds.email))
  const stolen = sid(await app.inject({ method: 'POST', url: '/api/auth/login', headers: same, payload: creds }))
  expect((await as(stolen, 'GET', '/api/me')).statusCode).toBe(200)
  expect((await as(mine, 'POST', '/api/auth/logout-all')).statusCode).toBe(200)
  expect((await as(stolen, 'GET', '/api/me')).statusCode).toBe(401)
  expect((await as(mine, 'GET', '/api/me')).statusCode).toBe(401)
  expect((await as('', 'POST', '/api/auth/logout-all')).statusCode).toBe(401)
})

test('удаление аккаунта требует пароль и стирает аккаунт с настройками', async () => {
  const cookie = sid(await app.inject({ method: 'POST', url: '/api/auth/login', headers: same, payload: creds }))
  expect((await as(cookie, 'PUT', '/api/settings', { ...DEFAULTS, theme: 'dark' })).statusCode).toBe(200)
  // Одной cookie мало: без пароля аккаунт не удалить
  expect((await as(cookie, 'POST', '/api/account/delete', { password: 'wrong password' })).statusCode).toBe(403)
  expect((await as(cookie, 'POST', '/api/account/delete', { password: creds.password })).statusCode).toBe(200)
  expect((await as(cookie, 'GET', '/api/me')).statusCode).toBe(401)
  expect((await app.inject({ method: 'POST', url: '/api/auth/login', headers: same, payload: creds })).statusCode).toBe(401)
  // Email освобождается, старых настроек у нового аккаунта нет
  const again = await register(creds.email)
  expect(again.statusCode).toBe(200)
  expect((await as(sid(again), 'GET', '/api/settings')).json()).toEqual({ settings: null })
})

test('смена пароля: нужен старый пароль, остальные сессии закрываются, текущая остаётся', async () => {
  const user = { email: 'changer@test.io' }
  await register(user.email)
  const device = sid(await app.inject({ method: 'POST', url: '/api/auth/login', headers: same, payload: { email: user.email, password: 'correct horse battery' } }))
  const thief = sid(await app.inject({ method: 'POST', url: '/api/auth/login', headers: same, payload: { email: user.email, password: 'correct horse battery' } }))

  expect((await as(device, 'POST', '/api/account/password', { current: 'wrong one', next: 'brand new password' })).statusCode).toBe(403)
  expect((await as(device, 'POST', '/api/account/password', { current: 'correct horse battery', next: 'short' })).statusCode).toBe(400)
  const ok = await as(device, 'POST', '/api/account/password', { current: 'correct horse battery', next: 'brand new password' })
  expect(ok.statusCode).toBe(200)
  // Текущее устройство получает новую сессию, украденная перестаёт работать
  expect((await as(sid(ok), 'GET', '/api/me')).statusCode).toBe(200)
  expect((await as(thief, 'GET', '/api/me')).statusCode).toBe(401)
  expect((await as(device, 'GET', '/api/me')).statusCode).toBe(401)
  const login = (password: string) => app.inject({ method: 'POST', url: '/api/auth/login', headers: same, payload: { email: user.email, password } })
  expect((await login('correct horse battery')).statusCode).toBe(401)
  expect((await login('brand new password')).statusCode).toBe(200)
})

test('копия ключей в аккаунте: только своя, только шифротекст нужного вида, удаляется с аккаунтом', async () => {
  const vault = { v: 1, salt: 'c2FsdHNhbHRzYWx0c2FsdA==', iv: 'aXZpdml2aXZpdml2', ct: 'Y2lwaGVydGV4dA==' }
  const owner = sid(await register('vault@test.io'))
  expect((await as('', 'GET', '/api/vault')).statusCode).toBe(401)
  expect((await as(owner, 'GET', '/api/vault')).json()).toEqual({ vault: null })
  expect((await as(owner, 'PUT', '/api/vault', vault)).statusCode).toBe(200)
  expect((await as(owner, 'GET', '/api/vault')).json()).toEqual({ vault })

  // Лишние поля, не base64 и слишком большой шифротекст не принимаются
  for (const bad of [{ ...vault, key: 'plain' }, { ...vault, ct: 'not base64!' }, { ...vault, ct: 'A'.repeat(8004) }, { ...vault, v: 2 }]) {
    expect((await as(owner, 'PUT', '/api/vault', bad)).statusCode).toBe(400)
  }

  // Чужой аккаунт копию не видит
  const other = sid(await register('other-vault@test.io'))
  expect((await as(other, 'GET', '/api/vault')).json()).toEqual({ vault: null })

  // Удаление аккаунта стирает и копию
  expect((await as(owner, 'POST', '/api/account/delete', { password: 'correct horse battery' })).statusCode).toBe(200)
  const again = sid(await register('vault@test.io'))
  expect((await as(again, 'GET', '/api/vault')).json()).toEqual({ vault: null })
  expect((await as(again, 'DELETE', '/api/vault')).statusCode).toBe(200)
})
