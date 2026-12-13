const hex = (buf: ArrayBuffer) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('')

/** Хеши считаются в браузере: для проверки по хешу сам файл никуда не отправляется. */
export async function hashFile(file: File): Promise<{ sha256: string; sha1: string }> {
  const data = await file.arrayBuffer()
  // По очереди, а не параллельно: digest копирует данные, и две копии файла в сотни МБ сразу роняют вкладку на телефоне
  const sha256 = hex(await crypto.subtle.digest('SHA-256', data))
  const sha1 = hex(await crypto.subtle.digest('SHA-1', data))
  return { sha256, sha1 }
}

export const isSha256 = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s)
