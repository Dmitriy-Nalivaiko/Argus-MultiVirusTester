import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'

// Сторож от утечки ключей: .env.example публикуется вместе с кодом, ключи пишут только в .env
test('в .env.example нет ключей: все переменные с KEY, TOKEN или SECRET пустые', () => {
  const filled = readFileSync('.env.example', 'utf8')
    .split(/\r?\n/)
    .map((line) => /^\s*([A-Z_]+)\s*=\s*(\S.*)$/.exec(line))
    .filter((m) => m !== null && /KEY|TOKEN|SECRET|PASS/.test(m[1] ?? ''))
    .map((m) => m?.[1])
  expect(filled, 'Ключи пишите в .env, а не в .env.example').toEqual([])
})

test('git не возьмёт .env, базу, образцы и сборку', () => {
  const ignore = readFileSync('.gitignore', 'utf8').split(/\r?\n/)
  for (const rule of ['.env', '.env.*', 'server/data/', '*.db', 'samples/', 'web/dist/']) expect(ignore).toContain(rule)
})
