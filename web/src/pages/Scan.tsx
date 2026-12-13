import { useEffect, useRef, useState } from 'react'
import { CoverageBanner } from '../components/Coverage.tsx'
import { ReportView, StatusChip, formatSize } from '../components/Report.tsx'
import { Alert, Help } from '../components/ui.tsx'
import { useT } from '../i18n/index.ts'
import type { Dict } from '../i18n/ru.ts'
import { addToHistory, loadHistory } from '../lib/history.ts'
import { activeSources, useKeyState } from '../lib/keys.ts'
import { MAX_FILE_BYTES, MAX_UPLOAD_BYTES, scan, type SourceResult } from '../lib/scan.ts'
import { looksSensitive } from '../lib/sensitive.ts'
import { loadServer, useServer } from '../lib/server.ts'
import { useSettings } from '../lib/settings.ts'

type Phase = 'idle' | 'hashing' | 'uploading' | 'scanning'

export function ScanPage({ reportId }: { reportId: string | null }) {
  const t = useT()
  const settings = useSettings()
  const [file, setFile] = useState<File | null>(null)
  const [upload, setUpload] = useState(settings.uploadFiles)
  const [phase, setPhase] = useState<Phase>('idle')
  const [done, setDone] = useState<Record<string, SourceResult>>({})
  const [error, setError] = useState('')
  const [over, setOver] = useState(false)
  const [warn, setWarn] = useState(false)
  const server = useServer()
  const { keys } = useKeyState()
  // Источники, которые проверят файл: подключённые на сервере и те, к которым у посетителя свой ключ.
  // null — ещё спрашиваем сервер, [] — сервер не отвечает
  const info = server && server !== 'offline' ? server : null
  const active = server === null ? null : activeSources(info?.active ?? [], keys)
  const canUpload = !!info && (info.upload || activeSources([], keys).some((s) => info.uploadable.includes(s.id)))

  if (reportId) {
    const report = loadHistory().find((r) => r.id === reportId)
    if (!report) {
      return (
        <>
          <h1>{t.scan.notFound}</h1>
          <p>
            {t.scan.notFoundText} <a href="#/">{t.scan.newScan}</a>
          </p>
        </>
      )
    }
    return (
      <>
        <ReportView report={report} defaultMode={settings.reportMode} canUpload={canUpload} />
        <p>
          <a href="#/">{t.scan.another}</a>
        </p>
      </>
    )
  }

  const sendFile = upload && canUpload
  const offlineText = offlineMessage(t)

  // Одно действие: выбрал файл — проверка началась
  function pick(f: File | undefined) {
    if (!f) return
    if (f.size > MAX_FILE_BYTES) {
      setError(t.scan.tooBig(formatSize(MAX_FILE_BYTES, t)))
      return
    }
    setError('')
    setFile(f)
    void start(f)
  }

  async function start(f: File) {
    if (await looksSensitive(f)) setWarn(true)
    else void run(f, sendFile)
  }

  async function run(f: File, withUpload: boolean) {
    setWarn(false)
    setPhase('hashing')
    setDone({})
    setError('')
    // Файл могли выбрать раньше, чем ответил сервер, или после сбоя связи: ждём ответ или переспрашиваем, а не сдаёмся сразу
    const latest = await loadServer().catch(() => null)
    const list = latest ? activeSources(latest.active, keys) : []
    if (!list.length) {
      setPhase('idle')
      setError(latest ? t.scan.noSources : offlineText)
      return
    }
    try {
      const report = await scan(f, list, {
        upload: withUpload,
        onHashed: () => setPhase(withUpload ? 'uploading' : 'scanning'),
        onUploaded: () => setPhase('scanning'),
        onResult: (r) => setDone((d) => ({ ...d, [r.sourceId]: r })),
      })
      addToHistory(report)
      location.hash = `#/report/${report.id}`
    } catch (e) {
      setPhase('idle')
      const known: Record<string, string> = { upload: t.scan.uploadFailed, read: t.scan.readFailed, 'server unreachable': offlineText }
      setError((e instanceof Error && known[e.message]) || t.scan.failed)
    }
  }

  // Ожидание анализа загруженного файла ещё не результат
  const count = Object.values(done).filter((r) => r.note !== 'pending').length
  const tooBigToUpload = sendFile && file !== null && file.size > MAX_UPLOAD_BYTES
  const status = phase === 'hashing' ? t.scan.hashing : phase === 'uploading' ? t.scan.uploading : t.scan.progress(count, active?.length ?? 0)

  return (
    <>
      <h1>
        {t.scan.title}
        <Help topic={t.scan.title} text={t.scan.help} />
      </h1>
      {info && <CoverageBanner active={info.active} />}
      {server === 'offline' && <ServerDown />}

      {/* Живая область смонтирована всегда: появившуюся сразу с текстом скринридеры часто не зачитывают.
          aria-busy только на списке: на предке живой области он глушит её объявления */}
      <p className="vh" role="status">
        {phase === 'idle' ? '' : status}
      </p>
      {phase === 'idle' ? (
        <div className="stack">
          {/* Отправку файла выбирают до выбора файла: проверка начнётся сразу */}
          {canUpload && (
            <>
              <div className="row start">
                <label className="check">
                  <input type="checkbox" checked={upload} onChange={(e) => setUpload(e.target.checked)} />
                  {t.scan.upload}
                </label>
                <Help topic={t.scan.upload} text={t.scan.uploadHelp} />
              </div>
              {upload ? (
                <Alert v="danger" title={t.scan.uploadOnTitle}>
                  {t.scan.uploadOnText}
                  {tooBigToUpload && <strong className="alert-title">{t.scan.uploadTooBig(formatSize(MAX_UPLOAD_BYTES, t))}</strong>}
                </Alert>
              ) : (
                <p className="hint">{t.scan.uploadOff}</p>
              )}
            </>
          )}

          <label
            className={over ? 'drop over' : 'drop'}
            onDragOver={(e) => {
              e.preventDefault()
              setOver(true)
            }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => {
              e.preventDefault()
              setOver(false)
              pick(e.dataTransfer.files[0])
            }}
          >
            <input
              className="vh"
              type="file"
              onChange={(e) => {
                pick(e.target.files?.[0])
                // Сброс, чтобы тот же файл можно было выбрать ещё раз
                e.target.value = ''
              }}
            />
            <span className="drop-icon" aria-hidden="true" />
            {file ? (
              <span>
                <strong className="filename">{file.name}</strong>
                <br />
                <span className="muted">
                  {formatSize(file.size, t)} · {t.scan.dropChange}
                </span>
              </span>
            ) : (
              <span>
                <strong>{t.scan.dropTitle}</strong>
                <br />
                <span className="muted">{t.scan.dropHint}</span>
              </span>
            )}
          </label>

          {/* Что будет с файлом, новичку важно знать и там, где отправки нет вовсе */}
          {!canUpload && <p className="hint">{t.scan.uploadOff}</p>}

          {error && <Alert v="danger">{error}</Alert>}

          {/* Повтор после отмены или ошибки; обычно проверка стартует сама при выборе файла */}
          {file && (
            <div>
              <button type="button" className="primary" onClick={() => void start(file)}>
                {t.scan.start}
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="stack">
          <p id="scan-status">{status}</p>
          <progress aria-labelledby="scan-status" max={active?.length ?? 0} value={count} />
          <ul className="sources" aria-busy="true">
            {(active ?? []).map((s) => {
              const r = done[s.id]
              return (
                <li key={s.id}>
                  <span>{s.name}</span>
                  {r && r.note !== 'pending' ? (
                    <StatusChip status={r.status} />
                  ) : (
                    <span className="pending">{r ? t.notes.pending : t.scan.pending}</span>
                  )}
                </li>
              )
            })}
          </ul>
        </div>
      )}

      {warn && file && (
        <SensitiveDialog
          upload={sendFile}
          onCancel={() => setWarn(false)}
          onHashOnly={() => void run(file, false)}
          onConfirm={() => void run(file, sendFile)}
        />
      )}
    </>
  )
}

// onLine === false надёжно значит «нет сети»; true ничего не гарантирует, тогда виним сервер
const offlineMessage = (t: Dict) => (navigator.onLine ? t.scan.unavailable : t.scan.noInternet)

/** Сервер не отвечает: что случилось и кнопка повтора (сама связь тоже переспрашивается при появлении сети) */
export function ServerDown() {
  const t = useT()
  return (
    <Alert v="danger">
      {offlineMessage(t)}{' '}
      <button type="button" className="link" onClick={() => void loadServer().catch(() => {})}>
        {t.scan.retry}
      </button>
    </Alert>
  )
}

const DELAY_S = 5

/** Предупреждение о файле с паролями: продолжить можно только через 5 секунд, отменить — сразу. */
function SensitiveDialog(props: { upload: boolean; onCancel: () => void; onHashOnly: () => void; onConfirm: () => void }) {
  const t = useT()
  const ref = useRef<HTMLDialogElement>(null)
  const [left, setLeft] = useState(DELAY_S)

  useEffect(() => {
    const d = ref.current
    if (d && !d.open) d.showModal()
    return () => d?.close()
  }, [])

  useEffect(() => {
    if (left <= 0) return
    const id = setTimeout(() => setLeft(left - 1), 1000)
    return () => clearTimeout(id)
  }, [left])

  const label = props.upload ? t.sensitive.confirmUpload : t.sensitive.confirm
  return (
    <dialog
      ref={ref}
      className="modal"
      data-v="danger"
      aria-labelledby="sensitive-title"
      aria-describedby="sensitive-text"
      onCancel={(e) => {
        e.preventDefault()
        props.onCancel()
      }}
    >
      <div className="modal-head">
        <span className="alert-icon" aria-hidden="true">
          !
        </span>
        <h2 id="sensitive-title">{t.sensitive.title}</h2>
      </div>
      <p id="sensitive-text">{t.sensitive.text}</p>
      <p>
        <strong>{props.upload ? t.sensitive.uploadOn : t.sensitive.uploadOff}</strong>
      </p>
      <div className="row start">
        <button type="button" className="primary" autoFocus onClick={props.onCancel}>
          {t.sensitive.cancel}
        </button>
        {props.upload && (
          <button type="button" onClick={props.onHashOnly}>
            {t.sensitive.hashOnly}
          </button>
        )}
        <button type="button" className="danger" disabled={left > 0} onClick={props.onConfirm}>
          {left > 0 ? t.sensitive.wait(label, left) : label}
        </button>
      </div>
    </dialog>
  )
}
