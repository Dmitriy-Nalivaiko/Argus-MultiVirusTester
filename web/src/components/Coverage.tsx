import { useT } from '../i18n/index.ts'
import { coverage, useKeyState, type Level } from '../lib/keys.ts'
import { Alert, Help } from './ui.tsx'

const LEVELS: Level[] = ['low', 'medium', 'high', 'max']
const COLOR = { low: 'danger', medium: 'suspicious', high: 'clean', max: 'clean' } as const

/** «Точность: низкая ▮▯▯▯ · подключено 2 из 11» */
export function Meter({ active }: { active: readonly string[] }) {
  const t = useT()
  const { keys } = useKeyState()
  const c = coverage(active, keys)
  const filled = LEVELS.indexOf(c.level)
  return (
    <span className="level" data-v={COLOR[c.level]}>
      <span className="level-bars" aria-hidden="true">
        {LEVELS.map((l, i) => (
          <i key={l} className={i <= filled ? 'on' : undefined} />
        ))}
      </span>
      <strong>{t.coverage.label(t.coverage.levels[c.level])}</strong>
      <span className="muted">· {t.coverage.count(c.on, c.total)}</span>
      <Help topic={t.coverage.title} text={t.coverage.help} />
    </span>
  )
}

/** На главной: пока точность низкая — заметное предложение настроить, потом одна строка */
export function CoverageBanner({ active }: { active: readonly string[] }) {
  const t = useT()
  const { keys, vault } = useKeyState()
  const { level } = coverage(active, keys)
  return (
    <div className="stack coverage">
      {vault === 'locked' && (
        <Alert v="info">
          <a href="#/setup">{t.coverage.locked}</a>
        </Alert>
      )}
      {level === 'low' ? (
        <Alert v="suspicious" title={t.coverage.lowTitle}>
          <p className="alert-text">{t.coverage.lowText}</p>
          <div className="row start">
            <Meter active={active} />
            <a className="cta" href="#/setup">
              {t.coverage.setup}
            </a>
          </div>
        </Alert>
      ) : (
        <p className="row start">
          <Meter active={active} />
          {level !== 'max' && <a href="#/setup">{t.coverage.more}</a>}
        </p>
      )}
    </div>
  )
}
