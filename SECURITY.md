# Политика безопасности

[English version below](#security-policy-english)

## Поддерживаемые версии

| Версия | Исправления безопасности |
|---|---|
| 1.0.x | да |
| < 1.0 | нет |

## Как сообщить об уязвимости

**Не открывайте публичный issue.** Сообщите приватно через GitHub: вкладка **Security** → **Report a vulnerability** или сразу [эта форма](https://github.com/Dmitriy-Nalivaiko/Argus-MultiVirusTester/security/advisories/new). Отчёт увидят только сопровождающие проекта.

Что приложить:

- что уязвимо и чем это грозит;
- шаги для воспроизведения или proof of concept;
- версию Argus и настройки, если они важны (например, `NODE_ENV`, `TRUST_PROXY`, прокси перед сервером).

Не прикладывайте настоящие ключи API, пароли и чужие файлы. Мы подтвердим получение, обсудим исправление в том же приватном отчёте и упомянем вас в описании исправления, если вы не против.

## Что в рамках

Код этого репозитория: сайт (`web/`), сервер (`server/`), общий код (`shared/`) и настройки по умолчанию, а также инструкции по развёртыванию в [docs/GUIDE.md](docs/GUIDE.md), если следование им делает сервер уязвимым. Например:

- XSS, обход CSP или Trusted Types;
- CSRF, обход проверки `ALLOWED_HOSTS` (DNS rebinding);
- SSRF: запрос сервера Argus на адрес, который не задан в адаптере;
- утечка ключей посетителя в лог, кэш, адрес запроса или другому посетителю; возможность для сервера прочитать зашифрованную копию ключей;
- обход входа, кража или подмена сессии, удаление аккаунта без пароля;
- раскрытие того, кто какой файл проверял, сверх известного ограничения кэша (см. ниже);
- обход лимитов, из-за которого можно сжечь ключ сервера или чужой ключ.

## Что вне рамок

- **Сторонние сервисы** (VirusTotal, MetaDefender, Kaspersky OpenTIP, Hybrid Analysis, abuse.ch, AlienVault OTX, CIRCL, Tria.ge, Intezer, ANY.RUN, CAPE): о проблемах в них сообщайте их владельцам.
- **Неверный вердикт или ложное срабатывание** — это не уязвимость, откройте обычный issue по шаблону «Неверный вердикт».
- **Чужие экземпляры Argus** с изменённым кодом или настройками, которые расходятся с гайдом: сообщайте их владельцам.
- **Известное ограничение общего кэша:** по скорости ответа можно понять, проверял ли кто-то этот хеш на этом сервере за последние часы. Оно описано в README.
- Публичность файлов, которые посетитель сам отправил в сервисы с галочкой «Отправлять сам файл в сервисы»: сайт предупреждает об этом перед отправкой.
- DoS большим объёмом трафика, социальная инженерия, атаки, требующие контроля над устройством или браузером посетителя (например, вредоносное расширение).
- Отчёты автоматических сканеров без показанного вреда.

## Как устроена защита

Кратко; подробно — в разделе «Приватность и безопасность» в [README](README.md#приватность-и-безопасность).

- **Файлы.** SHA-256 считается в браузере; по умолчанию сервисам уходит только он. Отправленный файл сервер держит только в памяти запроса, на диск не пишет, сервисам передаёт как `sample.<расширение>`.
- **Ключи посетителей** хранятся в браузере и приходят на сервер заголовком с каждой проверкой; сервер их не хранит и не пишет в лог; ответы, полученные по ключу посетителя, в общий кэш не попадают. Ключ, который сервис отверг, 10 минут не отправляется повторно, а у всех ключей посетителей есть общий поминутный потолок на каждый сервис: сервер нельзя превратить в прокси для проверки краденых ключей. Копия в аккаунте шифруется в браузере отдельным паролем (PBKDF2-SHA256, 600 000 итераций → AES-256-GCM), сервер хранит только шифротекст.
- **Аккаунты.** Пароли — Argon2id. Сессия — cookie `__Host-` с HttpOnly, Secure и SameSite=Strict; в базе только хеш токена. Удаление аккаунта требует пароль.
- **Веб.** CSP с Trusted Types, проверка Origin и Sec-Fetch-Site (CSRF), список разрешённых имён `ALLOWED_HOSTS` (DNS rebinding), rate limit, строгая валидация входных данных; ESLint запрещает вставку сырого HTML.
- **Запросы к сервисам.** Адреса только из проверенного hex-хеша и фиксированных хостов, без редиректов, с таймаутами; ответы читаются не больше 5 МБ, берутся только известные поля. Адрес песочницы CAPE задаёт только владелец сервера.
- **Данные на сервере.** Аккаунт, настройки интерфейса и общий кэш ответов по хешу без имён файлов, IP и привязки к аккаунтам. Журнала «кто что проверял» нет; история проверок хранится только в браузере.
- **Зависимости.** Немного прямых зависимостей с точными версиями; `.npmrc` запрещает install-скрипты, пакеты из git и версии моложе 7 дней.

## Как тестировать

Проверяйте на своём экземпляре (`npm start` на своём компьютере). Не атакуйте чужие публичные экземпляры, не используйте чужие ключи и не отправляйте в сервисы файлы, которые вам не принадлежат.

---

## Security policy (English)

**Supported versions:** 1.0.x receives security fixes; versions below 1.0 do not.

**Reporting:** please do not open a public issue. Report privately via GitHub: **Security** tab → **Report a vulnerability**, or use [this form](https://github.com/Dmitriy-Nalivaiko/Argus-MultiVirusTester/security/advisories/new). Include what is affected, the impact, steps to reproduce, and the Argus version and relevant settings. Do not include real API keys, passwords or other people's files.

**In scope:** the code in this repository (`web/`, `server/`, `shared/`), its default configuration, and the deployment steps in `docs/GUIDE.md`. Examples: XSS or CSP/Trusted Types bypass, CSRF, `ALLOWED_HOSTS` bypass, SSRF from the server, leaking visitor API keys, the server being able to read the encrypted key copy, authentication or session flaws, revealing who scanned which file beyond the documented cache limitation, bypassing rate limits to burn API keys.

**Out of scope:** third-party services (VirusTotal, MetaDefender, Kaspersky OpenTIP, Hybrid Analysis, abuse.ch, AlienVault OTX, CIRCL, Tria.ge, Intezer, ANY.RUN, CAPE): report to their owners; wrong verdicts and false positives (use the “Wrong verdict” issue template); modified or misconfigured third-party instances; the documented shared-cache timing limitation; files a visitor chose to upload to services; volumetric DoS, social engineering, attacks that require control of the visitor’s device or browser; automated scanner output without demonstrated impact.

**Testing:** use your own local instance. Do not attack public instances you do not own, use other people’s keys, or upload files that are not yours.
