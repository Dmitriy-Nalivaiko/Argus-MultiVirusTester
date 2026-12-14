// Запуск одним кликом (Argus.cmd): ставит зависимости, собирает сайт, если он устарел, запускает сервер и открывает браузер.
// Обычный JS, а не TS: на старом Node.js файл должен дойти до проверки версии, а не упасть на синтаксисе.
/* global process, console, URL, fetch, AbortSignal */
import { spawn, spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, readdirSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('..', import.meta.url)))

const HELP = 'Подсказки: START.md, раздел «Если что-то не так».'

function fail(message) {
  console.error(`\n${message}\n`)
  process.exit(1)
}

function run(command, what) {
  console.log(`\n${what}...\n`)
  // Команда — константа из этого файла, без ввода пользователя, поэтому shell безопасен
  if (spawnSync(command, { shell: true, stdio: 'inherit' }).status !== 0) fail(`Не получилось: ${command}. Ошибка выше. ${HELP}`)
}

const mtime = (path) => (existsSync(path) ? statSync(path).mtimeMs : 0)
const newest = (dir) =>
  Math.max(...readdirSync(dir, { recursive: true }).filter((f) => !f.startsWith('dist')).map((f) => mtime(`${dir}/${f}`)))

const [major, minor] = process.versions.node.split('.').map(Number)
if (major < 24 || (major === 24 && minor < 7)) {
  fail(`Нужен Node.js 24.7 или новее, у вас ${process.version}. Обновите его командой\n  winget upgrade OpenJS.NodeJS.LTS\nили установщиком LTS с https://nodejs.org/`)
}

// Хранилище npm пишет node_modules/.package-lock.json последним: если lock новее, зависимости устарели (первый запуск или обновление)
if (mtime('node_modules/.package-lock.json') < mtime('package-lock.json')) {
  run('npm ci --no-audit --no-fund', 'Ставлю зависимости: 1–2 минуты, только в первый раз и после обновления')
}
if (!existsSync('.env')) copyFileSync('.env.example', '.env')
if (mtime('web/dist/index.html') < Math.max(newest('web'), newest('shared'), mtime('package-lock.json'))) {
  run('npm run build', 'Собираю сайт')
}

if (existsSync('.env')) process.loadEnvFile('.env')
const url = `http://localhost:${process.env.PORT ?? 3000}`

function openBrowser() {
  const [cmd, args] =
    process.platform === 'win32' ? ['cmd', ['/c', 'start', '""', url]] : [process.platform === 'darwin' ? 'open' : 'xdg-open', [url]]
  // verbatim: иначе Node экранирует "" и start примет его не за пустой заголовок окна
  spawn(cmd, args, { stdio: 'ignore', detached: true, windowsVerbatimArguments: true }).on('error', () => {}).unref()
}

// Второй двойной клик не должен падать на занятом порту: если Argus уже работает, просто открываем его
// Без process.exit после fetch: на Windows он роняет Node (assertion в libuv), поэтому скрипт завершается сам
const running = await fetch(`${url}/api/sources`, { signal: AbortSignal.timeout(1500) }).then((r) => r.ok, () => false)
if (running) {
  console.log(`Argus уже запущен: ${url}`)
  openBrowser()
} else {
  try {
    await import('../server/src/index.ts')
    console.log(`\nArgus работает: ${url}\nНе закрывайте это окно, пока пользуетесь сайтом. Остановить: Ctrl+C или закрыть окно.\n`)
    openBrowser()
  } catch (e) {
    if (e?.code !== 'EADDRINUSE') throw e
    console.error(`\nПорт ${process.env.PORT ?? 3000} занят другой программой. Откройте файл .env и поменяйте PORT=3000, например, на PORT=3001.\n`)
    process.exitCode = 1
  }
}
