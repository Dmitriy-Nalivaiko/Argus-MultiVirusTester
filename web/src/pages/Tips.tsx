import { useT } from '../i18n/index.ts'

// shortcut: советы статичны и лежат в словарях; позже их можно отдавать с сервера (/api/tips)
const TIPS_UPDATED = new Date(2026, 11, 13)

export function TipsPage() {
  const t = useT()
  return (
    <>
      <h1>{t.tips.title}</h1>
      <p className="muted">{t.tips.updated(TIPS_UPDATED.toLocaleDateString(t.locale))}</p>
      {t.tips.groups.map((g) => (
        <section key={g.title}>
          <h2>{g.title}</h2>
          <ul className="cards">
            {g.tips.map((tip) => (
              <li key={tip.title} className="card">
                <h3>{tip.title}</h3>
                <p>{tip.text}</p>
                {tip.steps && (
                  <ol>
                    {tip.steps.map((s) => (
                      <li key={s}>{s}</li>
                    ))}
                  </ol>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  )
}
