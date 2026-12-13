import { MAX_UPLOAD_BYTES, SOURCES, type Category, type LookupResult, type Note, type Status } from '../../../shared/sources.ts'
import { api } from './api.ts'
import { hashFile, isSha256 } from './hash.ts'

export { MAX_UPLOAD_BYTES, SOURCES, type Category, type Note, type Status }
export type Source = (typeof SOURCES)[number]

export function reportLink(sourceId: string, sha256: unknown): string | undefined {
  const src = SOURCES.find((s) => s.id === sourceId)
  return src?.link && isSha256(sha256) ? src.link(sha256) : undefined
}

export type SourceResult = {
  sourceId: string
  name: string
  category: Category
  status: Status
  detection?: string
  note?: Note
  checkedAt: string
  raw: Record<string, unknown>
}

export type FileInfo = { name: string; size: number; type: string; sha256: string; sha1: string }

export type Report = {
  id: string
  uploaded: boolean
  file: FileInfo
  results: SourceResult[]
  iocs: string[]
  finishedAt: string
}

export const MAX_FILE_BYTES = 650 * 1024 * 1024

const POLL_MS = 15_000
const POLLS = 12
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export async function scan(
  file: File,
  sources: readonly Source[],
  opts: { upload: boolean; onHashed: () => void; onUploaded: () => void; onResult: (r: SourceResult) => void },
): Promise<Report> {
  // Файл перемещён или не помещается в память устройства — это не ошибка сети, и «повторить» тут не поможет
  const hashes = await hashFile(file).catch(() => {
    throw new Error('read')
  })
  opts.onHashed()

  let uploadedTo: string[] = []
  if (opts.upload && file.size <= MAX_UPLOAD_BYTES) {
    const res = await api.upload(file, sources.map((s) => s.id)).catch(() => {
      throw new Error('upload')
    })
    // Сервер считает хеш сам: если он не совпал, файл по дороге изменился
    if (res.sha256 !== hashes.sha256) throw new Error('hash mismatch')
    uploadedTo = Object.keys(res.sent).filter((id) => res.sent[id])
  }
  opts.onUploaded()

  const lookup = (id: string): Promise<LookupResult> =>
    api.lookup(id, hashes.sha256).catch((): LookupResult => ({ status: 'error', note: 'failed' }))

  const iocs = new Set<string>()
  let reached = false
  const results = await Promise.all(
    sources.map(async (src) => {
      const toResult = (r: LookupResult): SourceResult => ({
        sourceId: src.id,
        name: src.name,
        category: src.category,
        status: r.status,
        detection: r.detection,
        note: r.note,
        checkedAt: new Date().toISOString(),
        raw: r.raw ?? {},
      })
      let r = await lookup(src.id)
      // Отправленный файл анализируется минуту-другую: спрашиваем ещё, пока не будет ответа
      for (let i = 0; i < POLLS && r.note === 'pending' && uploadedTo.includes(src.id); i++) {
        opts.onResult(toResult(r))
        await sleep(POLL_MS)
        r = await lookup(src.id)
      }
      if (r.status !== 'error') reached = true
      for (const ioc of r.iocs ?? []) iocs.add(ioc)
      const result = toResult(r)
      opts.onResult(result)
      return result
    }),
  )
  // Ни один источник не ответил — скорее всего, сервер недоступен (например, сайт открыт с зеркала без бэкенда)
  if (!reached) throw new Error('server unreachable')

  return {
    id: crypto.randomUUID(),
    uploaded: uploadedTo.length > 0,
    file: { name: file.name, size: file.size, type: file.type || '—', ...hashes },
    results,
    iocs: [...iocs],
    finishedAt: new Date().toISOString(),
  }
}
