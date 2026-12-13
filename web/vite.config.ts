import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    // web/ без своего package.json, поэтому Vite открывает /@fs/ на весь репозиторий: закрываем базу и секреты
    // (первые четыре правила — значения Vite по умолчанию, их нужно повторить)
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/server/data/**', '**/*.db', '**/*.db-*'] },
    // Host не переписываем (короткая запись прокси в Vite переписывает): сервер сверяет Origin с Host (защита от CSRF)
    proxy: { '/api': { target: 'http://127.0.0.1:3000', changeOrigin: false } },
  },
})
