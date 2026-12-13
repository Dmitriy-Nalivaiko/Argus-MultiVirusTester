import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { KEYS, SIGNUP_ORDER, SOURCES, USER_KEY_RE } from '../../../shared/sources.ts'
import type { Account } from '../App.tsx'
import { Meter } from '../components/Coverage.tsx'
import { Alert, Help } from '../components/ui.tsx'
import { useT } from '../i18n/index.ts'
import { api } from '../lib/api.ts'
import { setKey, setVaultState, useKeyState, type Keys } from '../lib/keys.ts'
import { useServer } from '../lib/server.ts'
import { MIN_VAULT_PASSWORD, isVault, saveVault, unlockVault } from '../lib/vault.ts'
import { ServerDown } from './Scan.tsx'

type Msg = { v: 'clean' | 'suspicious' | 'danger'; text: string } | null

const gainOf = (ids: readonly string[]) => SOURCES.filter((s) => ids.includes(s.id)).reduce((sum, s) => sum + (s.weight ?? 0), 0)

export function SetupPage({ account }: { account: Account }) {
  const t = useT()
  const server = useServer()
  const { keys, vault } = useKeyState()
  const serverActive = server && server !== 'offline' ? server.active : []
  // Без регистрации: то, что работает на сервере без ключей (CIRCL, OTX)
  const free = SOURCES.filter((s) => s.weight && !s.keyId && serverActive.includes(s.id))
  const hasKeys = Object.keys(keys).length > 0

  return (
    <>
      <h1>{t.setup.title}</h1>
      <p className="setup-meter">
        <Meter active={serverActive} />
      </p>
      <p>{t.setup.intro}</p>
      <p className="hint">{t.setup.privacy}</p>
      {server === 'offline' && <ServerDown />}
      {/* На новом устройстве сначала предлагаем вернуть свои ключи из аккаунта */}
      {vault === 'locked' && <VaultBox account={account} keys={keys} />}

      {SIGNUP_ORDER.map((signup) => {
        const items = KEYS.filter((k) => k.signup === signup)
        if (signup === 'none' ? free.length === 0 : items.length === 0) return null
        return (
          <section key={signup}>
            <h2>{t.setup.groups[signup]}</h2>
            <ul className="cards">
              {signup === 'none'
                ? free.map((s) => (
                    <li key={s.id} className="card key-card">
                      <div className="row">
                        <strong>{s.name}</strong>
                        <span className="chip" data-v="clean">
                          ✓ {t.setup.ready}
                        </span>
                      </div>
                      <span className="muted small">{t.setup.gain(s.weight ?? 0)}</span>
                    </li>
                  ))
                : items.map((k) => <KeyCard key={k.id} item={k} mine={keys[k.id]} serverActive={serverActive} />)}
            </ul>
          </section>
        )
      })}

      {/* Копию в аккаунте предлагаем, как только появился хоть один ключ */}
      {vault !== 'locked' && (hasKeys || vault !== 'none') && <VaultBox account={account} keys={keys} />}
      <p>
        <a href="#/">{t.setup.back}</a>
      </p>
    </>
  )
}

function KeyCard({ item, mine, serverActive }: { item: (typeof KEYS)[number]; mine?: string; serverActive: readonly string[] }) {
  const t = useT()
  const [msg, setMsg] = useState<Msg>(null)
  const [busy, setBusy] = useState(false)
  const card = useRef<HTMLLIElement>(null)
  const msgId = useId()
  const ids = SOURCES.filter((s) => s.keyId === item.id).map((s) => s.id)
  const onServer = ids.every((id) => serverActive.includes(id))

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    const key = String(new FormData(e.currentTarget).get('key')).trim()
    if (!USER_KEY_RE.test(key)) return setMsg({ v: 'danger', text: t.setup.badFormat })
    setBusy(true)
    setMsg(null)
    try {
      const r = await api.checkKey(ids[0] ?? item.id, key)
      if (r.ok) {
        flushSync(() => {
          setKey(item.id, key)
          setMsg(r.note === 'quota' ? { v: 'suspicious', text: t.setup.quota } : { v: 'clean', text: t.setup.works })
        })
        // Форма с фокусом исчезла: без этого фокус улетит в начало страницы, а скринридер не скажет, что ключ подошёл
        card.current?.focus()
      } else setMsg({ v: 'danger', text: r.note === 'badKey' ? t.setup.bad : t.setup.failed })
    } catch {
      setMsg({ v: 'danger', text: t.setup.failed })
    } finally {
      setBusy(false)
    }
  }

  return (
    <li ref={card} tabIndex={-1} className="card key-card">
      <div className="row">
        <strong>{item.name}</strong>
        {mine ? (
          <span className="chip" data-v="clean">
            ✓ {t.setup.connected}
          </span>
        ) : (
          <span className="muted small">{t.setup.gain(gainOf(ids))}</span>
        )}
      </div>
      <p className="small muted">{t.setup.hints[item.id]}</p>
      {mine ? (
        <button
          type="button"
          className="link"
          onClick={() => {
            setKey(item.id, undefined)
            setMsg(null)
            // Кнопка исчезает: фокус остаётся в карточке, а не улетает в начало страницы
            card.current?.focus()
          }}
        >
          {t.setup.remove}
        </button>
      ) : (
        <form className="row start" onSubmit={submit}>
          {/* Ссылка ведёт прямо на страницу ключа; noreferrer — сервис не узнает, с какой страницы пришли */}
          <a className="cta" href={item.url} target="_blank" rel="noopener noreferrer">
            {t.setup.getKey}
          </a>
          <label className="key-input">
            <span className="vh">{t.setup.keyLabel(item.name)}</span>
            <input
              name="key"
              type="password"
              required
              maxLength={200}
              autoComplete="off"
              spellCheck={false}
              placeholder={t.setup.paste}
              aria-invalid={msg?.v === 'danger' || undefined}
              aria-describedby={msg ? msgId : undefined}
            />
          </label>
          {/* aria-disabled, а не disabled: отключённая кнопка теряет фокус, и он улетает в начало страницы */}
          <button type="submit" aria-disabled={busy || undefined}>
            {busy ? t.setup.checking : t.setup.save}
          </button>
        </form>
      )}
      {onServer && !mine && <p className="hint">{t.setup.onServer}</p>}
      {msg && (
        <div id={msgId}>
          <Alert v={msg.v}>{msg.text}</Alert>
        </div>
      )}
    </li>
  )
}

function VaultBox({ account, keys }: { account: Account; keys: Keys }) {
  const t = useT()
  const v = t.setup.vault
  const { vault } = useKeyState()
  // undefined — ещё спрашиваем сервер, null — копии нет
  const [remote, setRemote] = useState<unknown>(undefined)
  const [msg, setMsg] = useState<Msg>(null)
  const [busy, setBusy] = useState(false)
  const title = useRef<HTMLHeadingElement>(null)
  const user = account.status === 'user'

  useEffect(() => {
    if (user) api.getVault().then((r) => setRemote(r.vault), () => setRemote(null))
  }, [user])

  if (account.status === 'loading' || account.status === 'offline') return null
  const box = (children: ReactNode) => (
    <section>
      <h2 ref={title} tabIndex={-1}>
        {v.title}
        <Help topic={v.title} text={v.help} />
      </h2>
      <div className="stack narrow">{children}</div>
    </section>
  )

  if (!user)
    return box(
      <Alert v="info" title={v.offer}>
        {v.guest} <a href="#/profile">{v.toLogin}</a>
      </Alert>,
    )
  if (remote === undefined) return null

  async function act(e: FormEvent<HTMLFormElement>, kind: 'create' | 'update' | 'unlock') {
    e.preventDefault()
    if (busy) return
    const form = new FormData(e.currentTarget)
    const password = String(form.get('password'))
    if (kind === 'create' && password !== String(form.get('repeat'))) return setMsg({ v: 'danger', text: v.mismatch })
    setBusy(true)
    setMsg(null)
    try {
      if (kind === 'unlock' && isVault(remote)) await unlockVault(remote, password)
      else setRemote(await saveVault(password, remote))
      // Форма исчезает вместе с фокусом: возвращаем его к заголовку блока, а не в начало страницы
      title.current?.focus()
    } catch (err) {
      // Web Crypto при неверном пароле бросает OperationError; ApiError — проблема связи
      setMsg({ v: 'danger', text: err instanceof DOMException ? v.wrong : v.failed })
    } finally {
      setBusy(false)
    }
  }

  async function removeCopy() {
    if (!confirm(v.removeConfirm)) return
    try {
      await api.deleteVault()
      setRemote(null)
      setVaultState('none')
      setMsg(null)
    } catch {
      setMsg({ v: 'danger', text: v.failed })
    }
  }

  const passwordField = (label: string, name: string, autoComplete: string) => (
    <label className="field">
      {label}
      <input name={name} type="password" required minLength={MIN_VAULT_PASSWORD} maxLength={256} autoComplete={autoComplete} />
    </label>
  )
  const forgot = (
    <button type="button" className="link" onClick={() => void removeCopy()}>
      {v.forgot} {v.remove}
    </button>
  )
  const status = msg && <Alert v={msg.v}>{msg.text}</Alert>

  if (!isVault(remote)) {
    if (Object.keys(keys).length === 0) return null
    return box(
      <form className="stack" onSubmit={(e) => void act(e, 'create')}>
        <p>{v.offer}</p>
        {passwordField(v.password, 'password', 'new-password')}
        {passwordField(v.repeat, 'repeat', 'new-password')}
        <p className="hint">{v.forgotNote}</p>
        {status}
        <button type="submit" className="primary" aria-disabled={busy || undefined}>
          {busy ? v.busy : v.save}
        </button>
      </form>,
    )
  }
  if (vault === 'synced')
    return box(
      <>
        <Alert v="clean">{v.synced}</Alert>
        {status}
        <button type="button" className="link" onClick={() => void removeCopy()}>
          {v.remove}
        </button>
      </>,
    )
  const unlock = vault !== 'stale'
  return box(
    <form className="stack" onSubmit={(e) => void act(e, unlock ? 'unlock' : 'update')}>
      <p>{unlock ? v.locked : v.stale}</p>
      {passwordField(v.password, 'password', 'current-password')}
      {status}
      <div className="row start">
        <button type="submit" className="primary" aria-disabled={busy || undefined}>
          {busy ? v.busy : unlock ? v.unlock : v.update}
        </button>
        {forgot}
      </div>
    </form>,
  )
}
