import type { KeyId } from '../../../shared/sources.ts'
import { api } from './api.ts'
import { cleanKeys, getKeys, getVaultState, setKeys, setVaultState, type Keys } from './keys.ts'

// Шифрование копии ключей для аккаунта: PBKDF2-SHA256 → AES-GCM-256, всё в браузере через Web Crypto.
// Пароль ключей на сервер не уходит; забыли его — копия в аккаунте бесполезна, ключи на устройстве остаются.

export type Vault = { v: 1; salt: string; iv: string; ct: string }

// Рекомендация OWASP для PBKDF2-SHA256
const ITERATIONS = 600_000
export const MIN_VAULT_PASSWORD = 10

const toB64 = (bytes: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(bytes)))
const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))

async function derive(password: string, salt: Uint8Array<ArrayBuffer>) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: ITERATIONS, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, [
    'encrypt',
    'decrypt',
  ])
}

export async function seal(keys: Keys, password: string): Promise<Vault> {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await derive(password, salt), new TextEncoder().encode(JSON.stringify(keys)))
  return { v: 1, salt: toB64(salt), iv: toB64(iv), ct: toB64(ct) }
}

/** Неверный пароль (или подменённая копия) — исключение: AES-GCM проверяет целостность */
export async function open(vault: Vault, password: string): Promise<Keys> {
  const key = await derive(password, fromB64(vault.salt))
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(vault.iv) }, key, fromB64(vault.ct))
  return cleanKeys(JSON.parse(new TextDecoder().decode(plain)))
}

export function isVault(v: unknown): v is Vault {
  const o = v as Partial<Vault> | null
  return !!o && o.v === 1 && typeof o.salt === 'string' && typeof o.iv === 'string' && typeof o.ct === 'string'
}

/** После входа: есть ли в аккаунте копия ключей, которую в этом браузере ещё не расшифровали.
 * shortcut: «synced» не замечает, что копию обновили с другого устройства; при нужде сравнивать updated_at */
export async function syncVaultState() {
  const { vault } = await api.getVault()
  const state = getVaultState()
  if (!isVault(vault)) {
    if (state !== 'none') setVaultState('none')
  } else if (state === 'none') setVaultState('locked')
}

/** Перенос ключей из аккаунта в этот браузер. Ключи, введённые здесь раньше, не теряются. */
export async function unlockVault(vault: Vault, password: string) {
  const fromAccount = await open(vault, password)
  const merged = { ...fromAccount, ...getKeys() }
  const same = Object.entries(merged).every(([id, key]) => fromAccount[id as KeyId] === key)
  setKeys(merged, same ? 'synced' : 'stale')
}

/** Сохранить ключи в аккаунт. Существующую копию обновляем только тем же паролем: опечатка не должна молча сменить пароль ключей. */
export async function saveVault(password: string, existing: unknown): Promise<Vault> {
  if (isVault(existing)) await open(existing, password)
  const vault = await seal(getKeys(), password)
  await api.putVault(vault)
  setVaultState('synced')
  return vault
}
