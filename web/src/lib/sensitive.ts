// Распознаём файлы, которые явно содержат пароли, ключи или документы: их не нужно проверять, а отправлять в сервисы опасно.
// Всё проверяется локально, содержимое никуда не уходит.

const BINARY = /\.(exe|dll|msi|scr|com|sys|jar|apk|lnk)$/i
const SECRET_EXT = /\.(kdbx?|pem|key|ppk|pfx|p12|ovpn|env|wallet|keychain|1pif|agilekeychain)$/i
const SECRET_NAME =
  /passw|парол|доступы|credential|secret|seed.?phrase|mnemonic|recovery.?code|backup.?code|wallet|кошел[её]к|passport|паспорт|снилс|id_(rsa|ed25519|ecdsa)|login.?data|logins\.json|key[34]\.db/i
// Скрипты тоже читаем: в deploy.ps1 или .bat часто лежат пароли открытым текстом
const TEXT_EXT = /\.(txt|csv|json|ini|cfg|conf|log|md|xml|ya?ml|sql|rtf|bat|cmd|ps1|vbs|js|sh|py)$/i
const SECRET_CONTENT =
  /-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(password|passwd|pwd|login)\s*[:=]|(пароль|логин)\s*[:=]|\bAKIA[0-9A-Z]{16}\b|\bghp_[A-Za-z0-9]{36}\b/i

export async function looksSensitive(file: File): Promise<boolean> {
  // У программ имя ничего не говорит о содержимом, а внутри стилеров полно строк «password=»: не трогаем их
  if (BINARY.test(file.name)) return false
  if (SECRET_EXT.test(file.name) || SECRET_NAME.test(file.name)) return true
  if (!TEXT_EXT.test(file.name)) return false
  return SECRET_CONTENT.test(await file.slice(0, 256 * 1024).text())
}
