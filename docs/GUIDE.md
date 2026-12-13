# Argus: полный гайд

Как запустить проект у себя, подключить сервисы проверки бесплатно и выложить сайт в интернет без затрат.

> Нужно просто запустить сайт на своём компьютере? Короткая пошаговая инструкция — [START.md](../START.md).

Посетителю сайта достаточно выбрать файл. Чтобы проверка была точнее, он может за 1–2 минуты подключить свои бесплатные ключи на странице «Источники» (у каждого сервиса кнопка прямо на страницу ключа). Всё, что ниже, делает один раз владелец сайта; ключи в `.env` необязательны и дают общий лимит на всех посетителей.

Содержание:

1. [Что нужно](#1-что-нужно)
2. [Запуск на своём компьютере](#2-запуск-на-своём-компьютере)
3. [Бесплатные ключи сервисов](#3-бесплатные-ключи-сервисов)
4. [Бесплатный хостинг](#4-бесплатный-хостинг)
5. [Установка на сервер: Oracle Cloud + DuckDNS + Caddy](#5-установка-на-сервер-oracle-cloud--duckdns--caddy)
6. [Обновление, резервные копии, проблемы](#6-обновление-резервные-копии-проблемы)
7. [Все настройки .env](#7-все-настройки-env)
8. [Разработка](#8-разработка)

Лимиты и условия сервисов сверены в декабре 2026 года. Они меняются, поэтому перед запуском публичного сайта проверьте их по ссылкам в разделе 3.

---

## 1. Что нужно

- **Node.js 24.7 или новее.** Проект тестировался на Node 24.18. Сервер использует встроенные в Node `node:sqlite` и `crypto.argon2`, поэтому ни базы данных, ни компилятора ставить не надо.
- **Около 300 МБ** на диске для зависимостей.
- Для публичного сайта: сервер с доступом из интернета и HTTPS (раздел 4).

Установка Node.js на Windows (PowerShell):

```powershell
winget install OpenJS.NodeJS.LTS
```

После установки откройте новое окно терминала и проверьте версию: должно быть `v24.7` или выше.

```powershell
node -v
```

---

## 2. Запуск на своём компьютере

### Первый запуск

В папке проекта:

```powershell
npm install
```

```powershell
Copy-Item .env.example .env
```

Файл `.env` хранит настройки и ключи. В git он не попадает (он в `.gitignore`), публиковать его нельзя.

### Режим разработки

Нужны два окна терминала. В первом запустите API:

```powershell
npm run dev:server
```

Во втором запустите сайт:

```powershell
npm run dev:web
```

Откройте http://localhost:5173. Сайт сам перезагружается при правке кода, сервер — при правке кода и `.env`.

Без единого ключа работают два источника: CIRCL hashlookup и AlienVault OTX. Чтобы проверка стала полноценной, добавьте ключи (раздел 3).

### Как будет на сервере (production)

```powershell
npm run build
```

```powershell
npm start
```

Сайт и API открываются с одного адреса: http://localhost:3000.

> Вход в аккаунт работает только по HTTPS или на `localhost`: cookie сессии защищена флагом `Secure`. По адресу вида `http://192.168.1.10:3000` в локальной сети войти не получится, а проверка файлов работает.

---

## 3. Бесплатные ключи сервисов

Ключи можно подключить двумя способами:

- **Каждый посетитель — свои**, на странице «Источники» сайта. Ключ хранится в его браузере, лимит у каждого свой. Владельцу ничего делать не нужно.
- **Владелец — для всех**, в `.env` на сервере, например `VT_API_KEY=ваш_ключ`. Это общий лимит на всех посетителей. Сохранили файл, и сервер в режиме разработки перезапустится сам; в production перезапустите его вручную. Какие сервисы не подключены, сервер пишет в лог при запуске.

Ключ пишите только в `.env`, не в `.env.example`: второй файл публикуется вместе с кодом (`npm test` упадёт, если там окажется ключ).

С чего начать: VirusTotal (около 70 антивирусов за один запрос), потом abuse.ch (один ключ на две базы), OpenTIP и MetaDefender.

| Сервис | Переменная | Цена | Лимит бесплатного ключа | Где взять |
|---|---|---|---|---|
| VirusTotal | `VT_API_KEY` | бесплатно | 4 запроса в минуту, 500 в день | [virustotal.com](https://www.virustotal.com/) → регистрация → профиль → API key |
| Kaspersky OpenTIP | `OPENTIP_API_KEY` | бесплатно | 2000 запросов в день | [opentip.kaspersky.com](https://opentip.kaspersky.com/) → регистрация → раздел API |
| MetaDefender Cloud | `METADEFENDER_API_KEY` | бесплатно | от 1000 проверок хеша в день, точное число зависит от аккаунта | [metadefender.com](https://metadefender.com/) → регистрация, ключ создаётся вместе с аккаунтом |
| MalwareBazaar и ThreatFox | `ABUSECH_AUTH_KEY` | бесплатно | «разумное использование» (fair use) | [auth.abuse.ch](https://auth.abuse.ch/) → вход через Google, GitHub, X или LinkedIn |
| Hybrid Analysis | `HYBRID_ANALYSIS_API_KEY` | бесплатно | поиск по хешу работает с обычным ключом, лимит виден в профиле | [hybrid-analysis.com](https://hybrid-analysis.com/) → регистрация → профиль → API key |
| AlienVault OTX | `OTX_API_KEY` | бесплатно, необязателен | без ключа лимит ниже | [otx.alienvault.com](https://otx.alienvault.com/) → регистрация → настройки |
| CIRCL hashlookup | не нужен | бесплатно | — | работает сразу |
| Tria.ge | `TRIAGE_API_KEY` | бесплатный аккаунт исследователя, выдают по заявке | — | [tria.ge/signup/researcher](https://tria.ge/signup/researcher), в заявке объясните, зачем нужен доступ |
| Intezer | `INTEZER_API_KEY` | условия неясны | — | [analyze.intezer.com](https://analyze.intezer.com/): есть ли сейчас бесплатный тариф с API, подтвердить не удалось |
| ANY.RUN | `ANYRUN_API_KEY` | платно | — | поиск по хешу есть только в платном TI Lookup |
| CAPE | `CAPE_URL`, `CAPE_API_TOKEN` | бесплатно, если поставить самому | — | своя песочница; нужен мощный отдельный компьютер, для начала не нужна |

Полностью бесплатный набор — первые семь строк таблицы. Этого достаточно для нормального сайта.

### Важные условия

- **VirusTotal запрещает коммерческое использование бесплатного ключа.** Если на сайте появится реклама, платные функции или он станет частью бизнеса, нужен платный Premium API. Создавать несколько аккаунтов, чтобы обойти лимиты, тоже запрещено, за это банят навсегда. ([условия VirusTotal](https://docs.virustotal.com/docs/terms-of-service), [лимиты](https://docs.virustotal.com/reference/public-vs-premium-api))
- **abuse.ch** бесплатен при разумном использовании. Для коммерческого проекта может понадобиться платная подписка. ([условия](https://abuse.ch/terms-of-use/))
- **Загруженные файлы видят другие.** Файлы, которые посетители отправляют целиком (галочка «Отправлять сам файл в сервисы»), становятся доступны пользователям VirusTotal, а в Tria.ge все загрузки публичны и не удаляются. Сайт предупреждает об этом посетителей, а по умолчанию отправляется только хеш.
- **Лимиты общие на весь сайт.** 500 запросов VirusTotal в день — примерно 500 проверок уникальных файлов в сутки. Повторные проверки того же файла берутся из кэша (6 часов), лимит они не тратят. Сервер сам не даёт превысить поминутный лимит каждого сервиса.

Узнать точные лимиты своего ключа: MetaDefender показывает их в аккаунте, Hybrid Analysis — в профиле во вкладке API key.

---

## 4. Бесплатный хостинг

Сайту нужен компьютер, который работает круглосуточно, и HTTPS. Варианты:

| Вариант | Бесплатно? | Подходит? | Почему |
|---|---|---|---|
| **Oracle Cloud Always Free + DuckDNS + Caddy** | да | **да, рекомендуется** | настоящий сервер навсегда, постоянный адрес, HTTPS |
| Свой компьютер + Cloudflare Quick Tunnel | да | только показать друзьям | адрес случайный и меняется при каждом запуске, компьютер должен быть включён |
| Свой компьютер + Cloudflare Tunnel со своим доменом | домен платный | да | нужен купленный домен, подключённый к Cloudflare |
| Google Cloud e2-micro | почти | можно | сама машина бесплатна, но внешний IPv4 стоит около 3,65 доллара в месяц |
| Render, Koyeb и подобные бесплатные PaaS | да | **нет** | диск стирается при перезапуске (пропадут аккаунты и кэш), сервис засыпает без посетителей |

**Oracle Cloud Always Free** даёт виртуальную машину на ARM: всего до 2 ядер и 12 ГБ памяти. Для Argus этого хватит с большим запасом. Что важно знать заранее:

- при регистрации нужна банковская карта для проверки личности, списаний на Always Free нет;
- в популярных регионах бывает ошибка «Out of host capacity»: тогда пробуйте создать машину позже или выберите при регистрации другой домашний регион (поменять его потом нельзя);
- Oracle может отключить машину, которая долго простаивает, а если выйти за бесплатные лимиты, машины отключаются.

**DuckDNS** бесплатно даёт адрес вида `имя.duckdns.org`. **Caddy** — веб-сервер, который сам получает и продлевает бесплатный HTTPS-сертификат Let's Encrypt.

Если хочется просто показать сайт, а сервер разворачивать пока рано, подойдёт Quick Tunnel. Запустите `npm start`, поставьте [cloudflared](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/) и выполните команду:

```powershell
cloudflared tunnel --url http://localhost:3000
```

Cloudflare выдаст адрес вида `https://abc-def.trycloudflare.com`. Сайт по нему сначала ответит ошибкой 421: сервер пускает только по разрешённым именам. Добавьте имя в `.env` и перезапустите сервер:

```ini
ALLOWED_HOSTS=localhost,127.0.0.1,[::1],abc-def.trycloudflare.com
TRUST_PROXY=1
```

При каждом новом запуске туннеля имя меняется, и его придётся вписывать заново. Пока туннель работает, сайт доступен всем, у кого есть ссылка.

---

## 5. Установка на сервер: Oracle Cloud + DuckDNS + Caddy

Команды в этом разделе выполняются на сервере (Ubuntu), а не на Windows.

### 5.1. Создать машину

1. Зарегистрируйтесь на [oracle.com/cloud/free](https://www.oracle.com/cloud/free/).
2. Compute → Instances → Create instance.
   - Image: **Ubuntu 24.04**.
   - Shape: **VM.Standard.A1.Flex** (Ampere), 1 OCPU и 6 ГБ памяти. Этого хватит, а остаток лимита останется про запас.
   - Скачайте SSH-ключ, который предложит Oracle, или укажите свой.
3. Запишите публичный IP машины (Public IP address).
4. Откройте порты 80 и 443 в облаке: Networking → Virtual Cloud Networks → ваша сеть → Security Lists → Default → Add Ingress Rules. Источник `0.0.0.0/0`, протокол TCP, порты `80` и `443` (два правила).

Подключитесь к серверу с Windows:

```powershell
ssh -i путь\к\ключу.key ubuntu@ПУБЛИЧНЫЙ_IP
```

Образ Ubuntu в Oracle закрывает порты ещё и своим файрволом. Откройте 80 и 443 и там:

```sh
sudo iptables -I INPUT -p tcp -m multiport --dports 80,443 -m state --state NEW -j ACCEPT
sudo netfilter-persistent save
```

### 5.2. Получить адрес DuckDNS

1. Войдите на [duckdns.org](https://www.duckdns.org/) через GitHub или Google.
2. Создайте поддомен, например `my-argus`, и впишите в поле `current ip` публичный IP сервера.

Сайт будет доступен по адресу `my-argus.duckdns.org`. В примерах ниже подставьте своё имя.

### 5.3. Поставить Node.js

```sh
curl -fsSL https://deb.nodesource.com/setup_24.x -o nodesource_setup.sh
sudo bash nodesource_setup.sh
sudo apt-get install -y nodejs
node -v
```

### 5.4. Залить проект

Через git (если проект лежит на GitHub):

```sh
sudo git clone https://github.com/Dmitriy-Nalivaiko/Argus-MultiVirusTester.git /opt/argus
```

Без git скопируйте папку проекта с Windows. `node_modules` копировать не нужно, его лучше удалить перед копированием:

```powershell
scp -i путь\к\ключу.key -r C:\путь\к\argus ubuntu@ПУБЛИЧНЫЙ_IP:/tmp/argus
```

```sh
sudo mv /tmp/argus /opt/argus
```

Установите зависимости и соберите сайт:

```sh
cd /opt/argus
sudo npm ci
sudo npm run build
```

### 5.5. Настроить .env

```sh
sudo cp .env.example .env
sudo nano .env
```

Измените:

```ini
HOST=127.0.0.1
ALLOWED_HOSTS=my-argus.duckdns.org
TRUST_PROXY=1
NODE_ENV=production
VT_API_KEY=...
# и остальные ключи из раздела 3
```

- `HOST=127.0.0.1`: сервер принимает подключения только от Caddy, а не напрямую из интернета.
- `ALLOWED_HOSTS`: ваш домен. Запросы на другие имена получат ошибку 421, это защита от DNS rebinding.
- `TRUST_PROXY=1`: перед сервером один прокси (Caddy). Без этого лимиты запросов посчитают всех посетителей одним IP.
- `NODE_ENV=production`: включает строгий HTTPS-режим.

### 5.6. Автозапуск через systemd

Отдельный пользователь без прав, чтобы уязвимость в сайте не дала доступ ко всему серверу:

```sh
sudo useradd --system --home /opt/argus --shell /usr/sbin/nologin argus
sudo mkdir -p /opt/argus/server/data
sudo chown -R argus:argus /opt/argus/server/data
sudo chown argus:argus /opt/argus/.env
sudo chmod 600 /opt/argus/.env
```

Создайте файл службы `sudo nano /etc/systemd/system/argus.service`:

```ini
[Unit]
Description=Argus
After=network-online.target
Wants=network-online.target

[Service]
User=argus
WorkingDirectory=/opt/argus
ExecStart=/usr/bin/node --env-file=.env server/src/index.ts
Restart=on-failure
# Писать можно только в папку базы, остальная система только для чтения
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
ReadWritePaths=/opt/argus/server/data

[Install]
WantedBy=multi-user.target
```

Запустите:

```sh
sudo systemctl daemon-reload
sudo systemctl enable --now argus
sudo systemctl status argus
```

Лог, в том числе список неподключённых сервисов:

```sh
sudo journalctl -u argus -n 50
```

### 5.7. HTTPS через Caddy

Поставьте Caddy по [официальной инструкции для Ubuntu](https://caddyserver.com/docs/install#debian-ubuntu-raspbian). Затем откройте конфиг `sudo nano /etc/caddy/Caddyfile`, удалите всё содержимое и впишите:

```
my-argus.duckdns.org {
	reverse_proxy 127.0.0.1:3000
}
```

```sh
sudo systemctl reload caddy
```

Caddy сам получит сертификат Let's Encrypt за минуту-две (иногда дольше). Откройте `https://my-argus.duckdns.org` — сайт готов.

---

## 6. Обновление, резервные копии, проблемы

### Обновление

```sh
cd /opt/argus
sudo git pull
sudo npm ci
sudo npm run build
sudo systemctl restart argus
```

### Резервная копия

Все данные сервера (аккаунты, настройки, кэш) лежат в одном файле `server/data/app.db`. Копируйте его при остановленной службе:

```sh
sudo systemctl stop argus
sudo cp /opt/argus/server/data/app.db ~/argus-backup-$(date +%F).db
sudo systemctl start argus
```

История проверок хранится в браузерах посетителей, на сервере её нет.

### Частые проблемы

| Симптом | Причина и решение |
|---|---|
| «Неизвестный адрес сервера» (421) | Имени сайта нет в `ALLOWED_HOSTS`. Впишите точное имя без `https://` и порта. |
| На главной «Точность: низкая · подключено 2 из 11» | Ключей нет ни в браузере, ни в `.env`. Подключите их на странице «Источники» или впишите в `.env` и перезапустите сервер; лог покажет, какие сервисы не подключены. |
| У источника «Исчерпан лимит запросов к сервису» | Кончился лимит ключа (у VirusTotal 4 запроса в минуту и 500 в день) или общий поминутный бюджет сервера. Подождите минуту, а если кончился дневной лимит — до завтра. |
| Не получается войти в аккаунт | Сайт открыт по `http://` не на `localhost`. Вход работает только по HTTPS. |
| Caddy не получает сертификат | Закрыты порты 80/443 (в Security List Oracle или в iptables) или в DuckDNS указан не тот IP. |
| «Out of host capacity» в Oracle | Свободных ARM-машин в регионе нет. Пробуйте позже. |
| `npm install` ругается на версию Node | Нужен Node 24.7 или новее: `node -v`. |

---

## 7. Все настройки .env

| Переменная | По умолчанию | Что делает |
|---|---|---|
| `PORT` | `3000` | Порт сервера |
| `HOST` | `127.0.0.1` | На каком адресе слушать. `0.0.0.0` — только если сервер должен быть доступен снаружи (Docker, VPS без прокси) |
| `ALLOWED_HOSTS` | `localhost,127.0.0.1,[::1]` | Имена, по которым открывают сайт, через запятую |
| `TRUST_PROXY` | выключено | Число прокси перед сервером (`1` для Caddy или Cloudflare Tunnel) или их IP |
| `DB_PATH` | `server/data/app.db` | Файл базы SQLite |
| `NODE_ENV` | — | `production` на сервере с HTTPS |
| `VT_API_KEY`, `METADEFENDER_API_KEY`, `HYBRID_ANALYSIS_API_KEY`, `OPENTIP_API_KEY`, `ABUSECH_AUTH_KEY`, `OTX_API_KEY`, `TRIAGE_API_KEY`, `INTEZER_API_KEY`, `ANYRUN_API_KEY` | пусто | Ключи сервисов (раздел 3) |
| `CAPE_URL`, `CAPE_API_TOKEN` | пусто | Адрес своей песочницы CAPE (`…/apiv2`) и токен, если нужен |

Ключи из `.env` никогда не попадают в браузер: их видит только сервер.

---

## 8. Разработка

Проверки перед pull request (их же запускает CI, подробнее — в [CONTRIBUTING.md](../CONTRIBUTING.md)):

```powershell
npm test
```

```powershell
npm run typecheck
```

```powershell
npm run lint
```

```powershell
npm run build
```

Устройство проекта:

- `web/` — сайт: React 19 + TypeScript, сборка Vite. Тексты на 5 языках в `web/src/i18n/`.
- `server/` — API: Fastify 5 + TypeScript, запускается Node без сборки. `server/src/adapters.ts` — подключение каждого сервиса проверки, `server/src/scan.ts` — проверка, кэш, загрузка файлов.
- `shared/` — общие для сайта и сервера список источников и схема настроек.

Новый сервис подключается так:

1. Добавьте его в `SOURCES` в `shared/sources.ts`.
2. Опишите адаптер в `ADAPTERS` в `server/src/adapters.ts`: имя переменной с ключом, функцию `lookup` (по хешу) и, если сервис умеет, `upload`.
3. Добавьте переменную с ключом в `.env.example` (пустой), строку — в таблицы источников в [README.md](../README.md) и [README.en.md](../README.en.md) и в раздел 3 этого гайда. Напишите тест в `server/src/scan.test.ts` с подменённым `fetch`.
4. Если посетитель может подключить свой ключ (запись в `KEYS`), добавьте подсказку, как его получить (`setup.hints` в `web/src/i18n`), во все 5 языков.

Ответы чужих сервисов считаются недоверенными: адаптер берёт только нужные поля, проверяет их типы и ограничивает размер. Подробнее о защите — в разделе [«Приватность и безопасность»](../README.md#приватность-и-безопасность) в README.
