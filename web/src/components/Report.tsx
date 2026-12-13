import { useState } from 'react'
import type { Settings } from '../../../shared/settings.ts'
import { useT } from '../i18n/index.ts'
import type { Dict } from '../i18n/ru.ts'
import { reportLink, type Report, type SourceResult, type Status } from '../lib/scan.ts'
import { advice, detectionVerdict, explainDetection, overall, summarize, type Kind, type Verdict } from '../lib/verdict.ts'
import { Alert, Help } from './ui.tsx'

type Mode = Settings['reportMode']

const STATUS_VERDICT: Record<Status, Verdict> = {
  clean: 'clean',
  suspicious: 'suspicious',
  malicious: 'danger',
  unknown: 'unknown',
  error: 'unknown',
}
const ICONS: Record<Verdict, string> = { clean: '✓', suspicious: '!', danger: '✕', unknown: '?' }

export function formatSize(n: number, t: Dict) {
  const [b, kb, mb] = t.units
  // Десятичный разделитель по языку интерфейса: «1,5 МБ», а не «1.5 МБ»
  const num = (x: number) => x.toLocaleString(t.locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })
  return n < 1024 ? `${n} ${b}` : n < 1024 ** 2 ? `${num(n / 1024)} ${kb}` : `${num(n / 1024 ** 2)} ${mb}`
}

export function StatusChip({ status }: { status: Status }) {
  const t = useT()
  return (
    <span className="chip" data-v={STATUS_VERDICT[status] ?? 'unknown'}>
      {t.statuses[status] ?? status}
    </span>
  )
}

export function VerdictChip({ verdict }: { verdict: Verdict }) {
  const t = useT()
  return (
    <span className="chip" data-v={verdict}>
      <span aria-hidden="true">{ICONS[verdict]}</span> {t.verdicts[verdict]}
    </span>
  )
}

// Старые отчёты из истории могли сохраниться с текстом вместо ключа: показываем как есть
const noteOf = (r: SourceResult, t: Dict) => r.detection ?? (r.note ? t.notes[r.note] : undefined)

// Источники, которые на сервере не подключены, посетителю ничего не говорят: в отчёт их не выводим (и в старых отчётах тоже)
const OFF = new Set<string | undefined>(['noKey', 'noApi', 'desktopOnly'])

export function ReportView({ report: full, defaultMode, canUpload = false }: { report: Report; defaultMode: Mode; canUpload?: boolean }) {
  const t = useT()
  const report = { ...full, results: full.results.filter((r) => !OFF.has(r.note)) }
  const [mode, setMode] = useState(defaultMode)
  const verdict = overall(report.results)
  const sum = summarize(report.results)
  const tip = advice(verdict, report.results)

  return (
    <article className="stack">
      <div>
        <h1 className="filename">{report.file.name}</h1>
        <p className="muted">
          {formatSize(report.file.size, t)} · {new Date(report.finishedAt).toLocaleString(t.locale)}
        </p>
      </div>

      <div className="verdict" data-v={verdict}>
        <span className="verdict-icon" aria-hidden="true">
          {ICONS[verdict]}
        </span>
        <div>
          <h2>
            {t.verdicts[verdict]}
            <Help topic={t.verdicts[verdict]} text={t.report.verdictHelp} />
          </h2>
          {sum.total > 0 && <p>{t.report.found(sum.detected, sum.total)}</p>}
        </div>
      </div>

      {tip ? (
        <Alert v={tip.key === 'unknown' ? 'info' : verdict === 'danger' && tip.key !== 'eicar' ? 'danger' : 'suspicious'} title={t.advice[tip.key].title}>
          <ol>
            {t.advice[tip.key].steps(tip.count).map((s) => (
              <li key={s}>{s}</li>
            ))}
            {/* Советуем отправить файл, только если на этом сервере это возможно и файл ещё не отправляли */}
            {tip.key === 'unknown' && canUpload && !report.uploaded && <li>{t.report.tryUpload}</li>}
          </ol>
        </Alert>
      ) : (
        <Alert v="clean">{t.report.cleanNote}</Alert>
      )}

      <div className="row start">
        <div className="seg" role="group" aria-label={t.report.modeLabel}>
          {(Object.keys(t.modes) as Mode[]).map((m) => (
            <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)}>
              {t.modes[m]}
            </button>
          ))}
        </div>
        <Help topic={t.report.modeLabel} text={t.report.modesHelp} />
      </div>

      {mode === 'brief' ? <Brief report={report} /> : <Details report={report} pro={mode === 'pro'} />}
    </article>
  )
}

function Brief({ report }: { report: Report }) {
  const t = useT()
  const sum = summarize(report.results)
  // Одинаковые угрозы от разных источников показываем одной карточкой со списком источников
  const groups = new Map<Kind, { verdict: Verdict; sources: string[] }>()
  for (const r of sum.detections) {
    const { kind } = explainDetection(r.detection)
    const v = detectionVerdict(r)
    const g = groups.get(kind) ?? { verdict: v, sources: [] }
    if (v === 'danger') g.verdict = 'danger'
    g.sources.push(r.name)
    groups.set(kind, g)
  }

  return (
    <>
      <section>
        <h3>{t.report.byCategory}</h3>
        <ul className="rows">
          {sum.categories.filter((c) => report.results.some((r) => r.category === c.category)).map((c) => (
            <li key={c.category}>
              <span>
                {t.categories[c.category]}
                <Help topic={t.categories[c.category]} text={t.report.categoryHelp[c.category]} />
              </span>
              <span className="muted">{t.report.ofTotal(c.detected, c.total)}</span>
              <VerdictChip verdict={c.verdict} />
            </li>
          ))}
        </ul>
      </section>
      {groups.size > 0 && (
        <section>
          <h3>
            {t.report.whatFound}
            <Help topic={t.report.whatFound} text={t.report.whatFoundHelp} />
          </h3>
          <ul className="cards">
            {[...groups].map(([kind, { verdict, sources }]) => (
              <li key={kind} className="card" data-v={verdict}>
                <div className="row">
                  <strong>{t.kinds[kind].name}</strong>
                  <VerdictChip verdict={verdict} />
                </div>
                <p>{t.kinds[kind].text}</p>
                <p className="muted small">{t.report.foundBy(sources.join(', '))}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}

function Details({ report, pro }: { report: Report; pro: boolean }) {
  const t = useT()
  const { file } = report
  const time = (iso: string) => new Date(iso).toLocaleTimeString(t.locale)
  return (
    <>
      <section>
        <h3>{t.report.file}</h3>
        <dl className="meta">
          <dt>{t.report.size}</dt>
          <dd>
            {formatSize(file.size, t)} ({t.report.bytes(file.size.toLocaleString(t.locale))})
          </dd>
          <dt>{t.report.type}</dt>
          <dd>{file.type}</dd>
          <dt>
            SHA-256
            <Help topic="SHA-256" text={t.report.hashHelp} />
          </dt>
          <dd>
            <span className="mono">{file.sha256}</span> {pro && <CopyButton text={file.sha256} />}
          </dd>
          <dt>SHA-1</dt>
          <dd>
            <span className="mono">{file.sha1}</span> {pro && <CopyButton text={file.sha1} />}
          </dd>
          <dt>{t.report.uploaded}</dt>
          <dd>{report.uploaded ? t.report.uploadedYes : t.report.uploadedNo}</dd>
        </dl>
      </section>

      <section>
        <h3>
          {t.report.allSources}
          <Help topic={t.report.allSources} text={t.report.allSourcesHelp} />
        </h3>
        {/* На телефоне таблица прокручивается вбок: фокус с клавиатуры даёт листать её стрелками */}
        <div className="table-wrap" tabIndex={0} role="region" aria-label={t.report.allSources}>
          <table>
            <thead>
              <tr>
                <th>{t.report.cols.source}</th>
                <th>{t.report.cols.group}</th>
                <th>{t.report.cols.result}</th>
                <th>{t.report.cols.detection}</th>
                <th>{t.report.cols.time}</th>
                {pro && <th>{t.report.cols.report}</th>}
              </tr>
            </thead>
            <tbody>
              {report.results.map((r) => {
                const link = pro ? reportLink(r.sourceId, file.sha256) : undefined
                return (
                  <tr key={r.sourceId}>
                    <td>{r.name}</td>
                    <td>{t.categories[r.category]}</td>
                    <td>
                      <StatusChip status={r.status} />
                    </td>
                    <td className="mono">{noteOf(r, t) ?? '—'}</td>
                    <td>{time(r.checkedAt)}</td>
                    {pro && (
                      <td>
                        {link ? (
                          <a href={link} target="_blank" rel="noopener noreferrer">
                            {t.report.open}
                          </a>
                        ) : (
                          '—'
                        )}
                      </td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>

      {pro && <Pro report={report} />}
    </>
  )
}

function exportJson(report: Report) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `argus-${report.file.sha256.slice(0, 12)}.json`
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function Pro({ report }: { report: Report }) {
  const t = useT()
  return (
    <>
      {report.iocs.length > 0 && (
        <section>
          <h3>
            {t.report.ioc}
            <Help topic="IOC" text={t.report.iocHelp} />
          </h3>
          <ul className="mono">
            {report.iocs.map((i) => (
              <li key={i}>{i}</li>
            ))}
          </ul>
        </section>
      )}
      <section>
        <h3>
          {t.report.raw}
          <Help topic={t.report.raw} text={t.report.rawHelp} />
        </h3>
        {report.results.map((r) => (
          <details key={r.sourceId}>
            <summary>{r.name}</summary>
            <pre>{JSON.stringify(r.raw, null, 2)}</pre>
          </details>
        ))}
      </section>
      <p>
        <button type="button" onClick={() => exportJson(report)}>
          {t.report.export}
        </button>
      </p>
    </>
  )
}

function CopyButton({ text }: { text: string }) {
  const t = useT()
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      className="small-btn"
      onClick={() =>
        navigator.clipboard.writeText(text).then(
          () => setCopied(true),
          () => {},
        )
      }
    >
      {copied ? t.report.copied : t.report.copy}
    </button>
  )
}
