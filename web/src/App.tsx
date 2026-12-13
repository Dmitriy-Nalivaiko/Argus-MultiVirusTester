import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useT } from './i18n/index.ts'
import { ApiError, api } from './lib/api.ts'
import { pullSettings } from './lib/settings.ts'
import { syncVaultState } from './lib/vault.ts'
import { ProfilePage } from './pages/Profile.tsx'
import { ScanPage } from './pages/Scan.tsx'
import { SetupPage } from './pages/Setup.tsx'
import { TipsPage } from './pages/Tips.tsx'

export type Account = { status: 'loading' | 'offline' | 'guest' } | { status: 'user'; email: string }

// Hash-роутинг: сборка работает с любого зеркала, из десктоп-приложения и с флешки, без настройки сервера
const subscribeHash = (cb: () => void) => (addEventListener('hashchange', cb), () => removeEventListener('hashchange', cb))

const PAGES = ['scan', 'setup', 'tips', 'profile'] as const
type Page = (typeof PAGES)[number]

export function App() {
  const t = useT()
  const hash = useSyncExternalStore(subscribeHash, () => location.hash)
  const [account, setAccount] = useState<Account>({ status: 'loading' })
  const main = useRef<HTMLElement>(null)

  const page: Page = PAGES.find((p) => p !== 'scan' && hash.startsWith(`#/${p}`)) ?? 'scan'
  const reportId = hash.startsWith('#/report/') ? hash.slice('#/report/'.length) : null

  useEffect(() => {
    api.me().then(
      ({ email }) => {
        setAccount({ status: 'user', email })
        pullSettings().catch(() => {})
        syncVaultState().catch(() => {})
      },
      (e: unknown) => setAccount({ status: e instanceof ApiError && e.status === 401 ? 'guest' : 'offline' }),
    )
  }, [])

  useEffect(() => {
    document.title = `${t.nav[page]} · Argus`
  }, [t, page])

  useEffect(() => {
    scrollTo(0, 0)
    main.current?.focus({ preventScroll: true })
  }, [page, reportId])

  return (
    <div className="wrap">
      <header className="top">
        <a className="logo" href="#/">
          <img className="logo-mark" src="/favicon.svg" alt="" width="32" height="32" />
          Argus
        </a>
        <nav aria-label={t.nav.label}>
          {PAGES.map((p) => (
            <a key={p} href={p === 'scan' ? '#/' : `#/${p}`} aria-current={page === p ? 'page' : undefined}>
              {t.nav[p]}
            </a>
          ))}
        </nav>
      </header>
      <main ref={main} tabIndex={-1}>
        {page === 'setup' && <SetupPage account={account} />}
        {page === 'tips' && <TipsPage />}
        {page === 'profile' && <ProfilePage account={account} setAccount={setAccount} />}
        {page === 'scan' && <ScanPage key={reportId ?? 'new'} reportId={reportId} />}
      </main>
    </div>
  )
}
