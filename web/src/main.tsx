import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'
import { applySettings, getSettings } from './lib/settings.ts'
import './styles.css'

const root = document.getElementById('root') as HTMLElement

// Рисуем, когда пришёл словарь языка: иначе мелькнул бы текст на чужом языке
applySettings(getSettings()).then(
  () =>
    createRoot(root).render(
      <StrictMode>
        <App />
      </StrictMode>,
    ),
  () => {
    // Словаря нет — значит, и языка нет: короткое сообщение на двух языках, как в <noscript>
    root.textContent = 'Не удалось загрузить страницу: проверьте интернет и обновите её. Could not load the page: check your connection and reload.'
  },
)
