import { useRef, useState, type FormEvent } from 'react'
import { flushSync } from 'react-dom'
import { OPTIONS, type Settings } from '../../../shared/settings.ts'
import type { Account } from '../App.tsx'
import { VerdictChip } from '../components/Report.tsx'
import { Alert, Help } from '../components/ui.tsx'
import { useT } from '../i18n/index.ts'
import type { Choice } from '../i18n/ru.ts'
import { ApiError, api } from '../lib/api.ts'
import { clearHistory, loadHistory } from '../lib/history.ts'
import { forgetAccountKeys, setVaultState } from '../lib/keys.ts'
import { pullSettings, setSettings, useSettings } from '../lib/settings.ts'
import { syncVaultState } from '../lib/vault.ts'
import { overall } from '../lib/verdict.ts'

const GROUPS: { key: 'look' | 'text' | 'ui'; choices: Choice[] }[] = [
  { key: 'look', choices: ['theme', 'accent', 'radius'] },
  { key: 'text', choices: ['fontSize', 'font'] },
  { key: 'ui', choices: ['lang', 'width', 'density', 'reportMode', 'hints', 'motion'] },
]

export function ProfilePage({ account, setAccount }: { account: Account; setAccount: (a: Account) => void }) {
  const t = useT()
  const settings = useSettings()
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const [history, setHistory] = useState(loadHistory)
  const accountTitle = useRef<HTMLHeadingElement>(null)

  // Вход, выход и удаление заменяют форму с фокусом: переносим фокус к заголовку блока, а не в начало страницы
  function changeAccount(a: Account) {
    flushSync(() => setAccount(a))
    accountTitle.current?.focus()
  }

  function update(patch: Partial<Settings>) {
    const next = { ...settings, ...patch }
    setSettings(next)
    if (account.status !== 'user') return
    clearTimeout(timer.current)
    timer.current = setTimeout(() => api.putSettings(next).catch(() => {}), 500)
  }

  return (
    <>
      <h1>{t.profile.title}</h1>

      <section>
        <h2 ref={accountTitle} tabIndex={-1}>
          {t.profile.account}
          <Help topic={t.profile.account} text={t.profile.accountHelp} />
        </h2>
        <AccountBox account={account} setAccount={changeAccount} />
      </section>

      <section>
        <h2>{t.profile.settings}</h2>
        {GROUPS.map((g) => (
          <div key={g.key} className="group">
            <h3>{t.profile.groups[g.key]}</h3>
            {g.choices.map((k) => {
              const text = t.choices[k]
              return (
                <fieldset key={k}>
                  <legend>
                    {text.title}
                    <Help topic={text.title} text={text.help} />
                  </legend>
                  <div className="choices">
                    {OPTIONS[k].map((v) => (
                      <label key={v} data-swatch={k === 'accent' ? v : undefined}>
                        <input type="radio" name={k} checked={settings[k] === v} onChange={() => update({ [k]: v })} />
                        {(text.values as Record<string, string>)[v]}
                      </label>
                    ))}
                  </div>
                </fieldset>
              )
            })}
          </div>
        ))}
        <div className="row start">
          <label className="check">
            <input type="checkbox" checked={settings.uploadFiles} onChange={(e) => update({ uploadFiles: e.target.checked })} />
            {t.profile.uploadDefault}
          </label>
          <Help topic={t.profile.uploadDefault} text={t.profile.uploadDefaultHelp} />
        </div>
      </section>

      <section>
        <h2>
          {t.profile.history}
          <Help topic={t.profile.history} text={t.profile.historyHelp} />
        </h2>
        {history.length === 0 ? (
          <p className="muted">{t.profile.historyEmpty}</p>
        ) : (
          <>
            <ul className="rows">
              {history.map((r) => (
                <li key={r.id}>
                  <a className="filename" href={`#/report/${r.id}`}>
                    {r.file.name}
                  </a>
                  <span className="muted small">{new Date(r.finishedAt).toLocaleString(t.locale)}</span>
                  <VerdictChip verdict={overall(r.results)} />
                </li>
              ))}
            </ul>
            <p>
              <button
                type="button"
                onClick={() => {
                  if (!confirm(t.profile.clearConfirm)) return
                  clearHistory()
                  setHistory([])
                }}
              >
                {t.profile.clearHistory}
              </button>
            </p>
          </>
        )}
      </section>
    </>
  )
}

function AccountBox({ account, setAccount }: { account: Account; setAccount: (a: Account) => void }) {
  const t = useT()
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  if (account.status === 'loading') return <p className="muted">{t.profile.loading}</p>
  if (account.status === 'offline') return <Alert v="info">{t.profile.offline}</Alert>
  if (account.status === 'user') {
    // Ключи с копией в аккаунте стираются из браузера при выходе; после удаления аккаунта копии больше нет — ключи остаются
    const signedOut = (deleted = false) => {
      if (deleted) setVaultState('none')
      else forgetAccountKeys()
      setMode('login')
      setError('')
      setAccount({ status: 'guest' })
    }
    return (
      <div className="stack">
        <p>{t.profile.signedIn(account.email)}</p>
        <div className="row start">
          <button type="button" onClick={() => void api.logout().then(() => signedOut(), () => signedOut())}>
            {t.profile.logout}
          </button>
          <button
            type="button"
            // В отличие от обычного выхода, тут важно знать, что сервер закрыл сессии: при ошибке остаёмся в аккаунте
            onClick={() => void api.logoutAll().then(() => signedOut(), () => setError(t.profile.errors.offline))}
          >
            {t.profile.logoutAll}
          </button>
          <Help topic={t.profile.logoutAll} text={t.profile.logoutAllHelp} />
        </div>
        {error && <Alert v="danger">{error}</Alert>}
        <ChangePassword />
        <DeleteAccount onDeleted={() => signedOut(true)} />
      </div>
    )
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    const form = new FormData(e.currentTarget)
    const email = String(form.get('email')).trim()
    const password = String(form.get('password'))
    setBusy(true)
    setError('')
    try {
      const me = mode === 'login' ? await api.login(email, password) : await api.register(email, password)
      setAccount({ status: 'user', email: me.email })
      await pullSettings().catch(() => {})
      await syncVaultState().catch(() => {})
    } catch (err) {
      // Тексты ошибок берём из словаря по коду ответа: сервер не знает язык интерфейса
      const status = err instanceof ApiError ? err.status : 0
      const e = t.profile.errors
      setError(status === 401 ? e.badCredentials : status === 409 ? e.taken : status === 400 ? e.invalid : status === 429 ? e.tooMany : e.offline)
    } finally {
      setBusy(false)
    }
  }

  const register = mode === 'register'
  return (
    <form className="stack narrow" onSubmit={submit}>
      <p className="muted">{t.profile.intro}</p>
      <label className="field">
        {t.profile.email}
        <input name="email" type="email" required maxLength={254} autoComplete="email" />
      </label>
      <label className="field">
        {t.profile.password}
        {register && t.profile.passwordHint}
        <input
          name="password"
          type="password"
          required
          minLength={register ? 10 : 1}
          maxLength={256}
          autoComplete={register ? 'new-password' : 'current-password'}
        />
      </label>
      {error && <Alert v="danger">{error}</Alert>}
      <div className="row start">
        <button type="submit" className="primary" aria-disabled={busy || undefined}>
          {register ? t.profile.register : t.profile.login}
        </button>
        <button type="button" className="link" onClick={() => setMode(register ? 'login' : 'register')}>
          {register ? t.profile.toLogin : t.profile.toRegister}
        </button>
      </div>
    </form>
  )
}

function ChangePassword() {
  const t = useT()
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    const form = e.currentTarget
    const data = new FormData(form)
    setBusy(true)
    setMessage(null)
    try {
      await api.changePassword(String(data.get('current')), String(data.get('next')))
      form.reset()
      setMessage({ ok: true, text: t.profile.passwordChanged })
    } catch (err) {
      const status = err instanceof ApiError ? err.status : 0
      const x = t.profile.errors
      setMessage({ ok: false, text: status === 403 ? x.wrongPassword : status === 400 ? x.tooShort : status === 429 ? x.tooMany : x.offline })
    } finally {
      setBusy(false)
    }
  }

  return (
    <details>
      <summary>{t.profile.changePassword}</summary>
      <form className="stack narrow" onSubmit={submit}>
        <label className="field">
          {t.profile.currentPassword}
          <input name="current" type="password" required maxLength={256} autoComplete="current-password" />
        </label>
        <label className="field">
          {t.profile.newPassword}
          {t.profile.passwordHint}
          <input name="next" type="password" required minLength={10} maxLength={256} autoComplete="new-password" />
        </label>
        {message && <Alert v={message.ok ? 'clean' : 'danger'}>{message.text}</Alert>}
        {/* Ошибку объявит сам Alert (role=alert), а об успехе скринридеру скажет эта живая область */}
        <p className="vh" role="status">
          {message?.ok ? message.text : ''}
        </p>
        <div>
          <button type="submit" aria-disabled={busy || undefined}>
            {t.profile.changePassword}
          </button>
        </div>
      </form>
    </details>
  )
}

function DeleteAccount({ onDeleted }: { onDeleted: () => void }) {
  const t = useT()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    const password = String(new FormData(e.currentTarget).get('password'))
    setBusy(true)
    setError('')
    try {
      await api.deleteAccount(password)
      onDeleted()
    } catch (err) {
      const status = err instanceof ApiError ? err.status : 0
      const x = t.profile.errors
      setError(status === 403 ? x.wrongPassword : status === 429 ? x.tooMany : x.offline)
    } finally {
      setBusy(false)
    }
  }

  return (
    <details>
      <summary>{t.profile.deleteAccount}</summary>
      <form className="stack narrow" onSubmit={submit}>
        <Alert v="danger">{t.profile.deleteText}</Alert>
        <label className="field">
          {t.profile.password}
          <input name="password" type="password" required maxLength={256} autoComplete="current-password" />
        </label>
        {error && <Alert v="danger">{error}</Alert>}
        <div>
          <button type="submit" className="danger" aria-disabled={busy || undefined}>
            {t.profile.deleteConfirm}
          </button>
        </div>
      </form>
    </details>
  )
}
