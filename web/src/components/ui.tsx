import { useId, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useT } from '../i18n/index.ts'
import { useSettings } from '../lib/settings.ts'

/**
 * Кнопка «?» с объяснением. Popover API даёт закрытие по клику мимо и Esc без своего кода;
 * CSS anchor positioning ставит окно рядом с кнопкой, а без его поддержки окно просто будет по центру.
 */
export function Help({ topic, text }: { topic: string; text: string }) {
  const t = useT()
  const { hints } = useSettings()
  const id = useId().replace(/[^\w-]/g, '')
  if (hints === 'hide') return null
  return (
    <>
      <button
        type="button"
        className="help"
        popoverTarget={`help${id}`}
        aria-label={t.helpButton(topic)}
        title={t.helpButton(topic)}
        style={{ anchorName: `--help${id}` }}
      >
        ?
      </button>
      {/* В body, а не внутри заголовка: текст подсказки не должен попадать в имя заголовка для скринридеров */}
      {createPortal(
        <span id={`help${id}`} popover="auto" className="help-pop" style={{ positionAnchor: `--help${id}` }}>
          {text}
        </span>,
        document.body,
      )}
    </>
  )
}

const ALERT_ICONS = { clean: '✓', suspicious: '!', danger: '!', info: 'i' }

export function Alert({ v, title, children }: { v: keyof typeof ALERT_ICONS; title?: ReactNode; children?: ReactNode }) {
  return (
    <div className="alert" data-v={v} role={v === 'danger' ? 'alert' : v === 'clean' ? 'status' : 'note'}>
      <span className="alert-icon" aria-hidden="true">
        {ALERT_ICONS[v]}
      </span>
      <div>
        {title && <strong className="alert-title">{title}</strong>}
        {children}
      </div>
    </div>
  )
}
