import type { Settings } from '../../../shared/settings.ts'
import type { LookupResult, Note } from '../../../shared/sources.ts'
import { keyHeaders } from './keys.ts'
import type { Vault } from './vault.ts'

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function request<T>(method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  const res = await fetch(url, {
    method,
    credentials: 'same-origin',
    headers: body === undefined ? headers : { 'Content-Type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
    // На мобильной сети оборванный запрос может висеть минутами: сервер сам ждёт сервисы не дольше 15 с
    signal: AbortSignal.timeout(45_000),
  })
  const data = (await res.json().catch(() => ({}))) as { error?: unknown }
  if (!res.ok) throw new ApiError(res.status, typeof data.error === 'string' ? data.error : 'Сервер недоступен')
  return data as T
}

type Me = { email: string }

export const api = {
  me: () => request<Me>('GET', '/api/me'),
  login: (email: string, password: string) => request<Me>('POST', '/api/auth/login', { email, password }),
  register: (email: string, password: string) => request<Me>('POST', '/api/auth/register', { email, password }),
  logout: () => request<{ ok: true }>('POST', '/api/auth/logout'),
  logoutAll: () => request<{ ok: true }>('POST', '/api/auth/logout-all'),
  changePassword: (current: string, next: string) => request<{ ok: true }>('POST', '/api/account/password', { current, next }),
  deleteAccount: (password: string) => request<{ ok: true }>('POST', '/api/account/delete', { password }),
  getSettings: () => request<{ settings: Settings | null }>('GET', '/api/settings'),
  putSettings: (s: Settings) => request<{ settings: Settings }>('PUT', '/api/settings', s),
  sources: () => request<{ active: string[]; upload: boolean; uploadable: string[] }>('GET', '/api/sources'),
  // Свой ключ посетителя (если есть) уходит заголовком только на наш сервер
  lookup: (source: string, sha256: string) => request<LookupResult>('POST', '/api/lookup', { source, sha256 }, keyHeaders([source])),
  checkKey: (source: string, key: string) =>
    request<{ ok: boolean; note?: Note }>('POST', '/api/keys/check', { source }, { [`x-key-${source}`]: key }),
  getVault: () => request<{ vault: unknown }>('GET', '/api/vault'),
  putVault: (vault: Vault) => request<{ ok: true }>('PUT', '/api/vault', vault),
  deleteVault: () => request<{ ok: true }>('DELETE', '/api/vault'),
  async upload(file: File, sourceIds: readonly string[]): Promise<{ sha256: string; sent: Record<string, boolean> }> {
    // Сервисам уходит только расширение, имя файла остаётся у пользователя
    const ext = /\.([a-z0-9]{1,10})$/i.exec(file.name)?.[1]?.toLowerCase() ?? ''
    const res = await fetch('/api/upload', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/octet-stream', 'X-File-Ext': ext, ...keyHeaders(sourceIds) },
      body: file,
    })
    const data = (await res.json().catch(() => ({}))) as { error?: unknown; sha256?: string; sent?: Record<string, boolean> }
    if (!res.ok || !data.sha256 || !data.sent) throw new ApiError(res.status, typeof data.error === 'string' ? data.error : 'upload failed')
    return { sha256: data.sha256, sent: data.sent }
  },
}
