import { expect, test } from 'vitest'
import { activeSources, coverage, keyHeaders } from './keys.ts'
import { isVault, open, seal } from './vault.ts'

test('копия ключей: расшифровывается своим паролем, чужим — нет, ключа в открытом виде в ней нет', async () => {
  const keys = { virustotal: 'vt-key-0123456789', abusech: 'abuse-key-0123456789' }
  const vault = await seal(keys, 'my keys password')
  expect(isVault(vault)).toBe(true)
  expect(JSON.stringify(vault)).not.toContain('vt-key')
  expect(await open(vault, 'my keys password')).toEqual(keys)
  await expect(open(vault, 'wrong password!')).rejects.toThrow()
  // Подмена шифротекста ловится проверкой целостности AES-GCM
  const tampered = { ...vault, ct: btoa(String.fromCharCode(...Uint8Array.from(atob(vault.ct), (c, i) => c.charCodeAt(0) ^ (i === 0 ? 1 : 0)))) }
  await expect(open(tampered, 'my keys password')).rejects.toThrow()
})

test('точность и счётчик: без ключей низкая, с VirusTotal — средняя; ключ abuse.ch включает обе базы', () => {
  expect(coverage(['otx', 'circl'], {})).toEqual({ percent: 2, level: 'low', on: 2, total: 11 })
  expect(coverage(['otx', 'circl'], { virustotal: 'vt-key-0123456789' })).toMatchObject({ percent: 42, level: 'medium', on: 3 })
  expect(activeSources([], { abusech: 'abuse-key-0123456789' }).map((s) => s.id)).toEqual(['bazaar', 'threatfox'])
  expect(keyHeaders(['bazaar', 'circl', 'threatfox'], { abusech: 'abuse-key-0123456789' })).toEqual({
    'x-key-bazaar': 'abuse-key-0123456789',
    'x-key-threatfox': 'abuse-key-0123456789',
  })
})
