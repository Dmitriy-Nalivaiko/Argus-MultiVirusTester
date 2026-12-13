import { expect, test } from 'vitest'
import { looksSensitive } from './sensitive.ts'

const f = (name: string, content = 'hello') => new File([content], name)

test.each([
  ['passwords.txt'],
  ['Пароли от сайтов.docx'],
  ['Database.kdbx'],
  ['id_rsa'],
  ['wallet.dat'],
  ['скан паспорта.jpg'],
  ['server.pem'],
])('%s — по имени', async (name) => {
  expect(await looksSensitive(f(name))).toBe(true)
})

test('по содержимому текстового файла', async () => {
  expect(await looksSensitive(f('notes.txt', 'почта: a@b.c\nпароль: hunter2'))).toBe(true)
  expect(await looksSensitive(f('key.txt', '-----BEGIN OPENSSH PRIVATE KEY-----\nabc'))).toBe(true)
})

test('обычные файлы и программы не трогаем', async () => {
  expect(await looksSensitive(f('setup.exe', 'password=123'))).toBe(false)
  expect(await looksSensitive(f('wallet-app-setup.exe'))).toBe(false)
  expect(await looksSensitive(f('report.pdf'))).toBe(false)
  expect(await looksSensitive(f('notes.txt', 'купить хлеб'))).toBe(false)
  expect(await looksSensitive(f('compass.txt', 'passenger list'))).toBe(false)
})

test('скрипты с паролями открытым текстом тоже предупреждают', async () => {
  expect(await looksSensitive(f('deploy.ps1', "$password = 'Winter2026!'"))).toBe(true)
  expect(await looksSensitive(f('build.bat', 'echo building'))).toBe(false)
})
