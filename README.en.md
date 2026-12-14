<div align="center">

# Argus

**Check a file against many antivirus engines and threat databases at once. By default only the hash leaves your computer; the file itself stays with you.**

[![CI](https://github.com/Dmitriy-Nalivaiko/Argus-MultiVirusTester/actions/workflows/ci.yml/badge.svg)](https://github.com/Dmitriy-Nalivaiko/Argus-MultiVirusTester/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node.js 24.7+](https://img.shields.io/badge/node-%E2%89%A5%2024.7-339933?logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![UI languages: ru, en, uk, de, es](https://img.shields.io/badge/languages-ru%20%C2%B7%20en%20%C2%B7%20uk%20%C2%B7%20de%20%C2%B7%20es-informational)](web/src/i18n)

[Русский](README.md) | **English**

</div>

Argus is an open-source website for checking files. You pick a file, and it asks VirusTotal (about 70 antivirus engines), Kaspersky OpenTIP, MetaDefender, Hybrid Analysis, MalwareBazaar and several other services about it, then combines the answers into one plain-language report.

A single antivirus can be wrong, and uploading a file to each service one by one is slow and risky: uploaded files are visible to other people. Argus computes the file’s fingerprint (SHA-256) in your browser and by default sends only that.

| Scan | Report | Sources |
|---|---|---|
| ![Home page: file picker and accuracy banner](docs/screenshots/en/scan.png) | ![Scan report](docs/screenshots/en/report.png) | ![Sources page: connecting API keys](docs/screenshots/en/setup.png) |

## Features

- **One button.** Pick or drop a file and the scan starts.
- **Private by default.** Services receive only the SHA-256. The file itself (up to 32 MB) is sent only if you tick a checkbox. If a file looks like passwords, keys or personal documents, the site warns you first; this check runs locally.
- **Works without keys.** CIRCL hashlookup and AlienVault OTX answer right away. Visitors connect the other services themselves in 1–2 minutes on the “Sources” page: each button opens the service’s API key page directly, and services that need no sign-up or let you sign in with Google come first.
- **Shows how complete the scan is.** An “accuracy” banner (low, medium, high, maximum) and a counter of connected sources.
- **Three report modes.** “Brief”: the verdict in plain language and what to do. “Extended”: a table of all sources and file details. “Pro”: indicators of compromise (IOC), MITRE techniques, raw service responses and JSON export.
- **Your keys stay with you.** They are stored in the browser. You can keep a copy in your account, encrypted in the browser with a separate keys password (PBKDF2 + AES-256-GCM): the server only sees ciphertext.
- **No account required.** Scan history is stored only in the browser.
- **Easy to read.** Five interface languages (Russian, English, Ukrainian, German, Spanish), light, dark and high-contrast themes, text size and font, density, and an option to turn off animations. The “Tips” page has simple rules for avoiding malware.
- **Easy to self-host.** All you need is Node.js 24.7+: SQLite is built into Node, so there is no external database. The [guide](docs/GUIDE.md) (in Russian) explains how to put the site online for free.

## How it works

1. The browser computes the file’s SHA-256. The file stays on your computer.
2. The Argus server asks all connected services about this hash in parallel.
3. The answers are combined into a report: overall verdict, the result from each source, and any indicators found.
4. If file upload is enabled, the file is first sent to the services that accept uploads, and Argus waits for their results.

What leaves your computer:

| Data | Where it goes | When |
|---|---|---|
| File SHA-256 | the Argus server and the connected services | on every scan |
| The file itself | the Argus server (in request memory only) and services that accept uploads | only with the “Send the file itself to the services” checkbox; services get `sample.<extension>` instead of the real file name |
| Visitor API keys | the Argus server and the service the key belongs to | with every scan, in a request header; the server does not store or log them |
| Scan history | nowhere | stored only in the browser |

Files uploaded in full become available to VirusTotal users, and all Tria.ge uploads are public. The site warns about this before sending.

## Quick start

**Windows, one click.** Download [Argus.zip](https://github.com/Dmitriy-Nalivaiko/Argus-MultiVirusTester/releases/latest/download/Argus.zip), unpack it and double-click `Argus.cmd`. If Node.js is missing, it installs it with winget, then builds the site and opens it in your browser. The first run takes 2–3 minutes, later ones take seconds.

**Manually, on any OS.** You need Node.js 24.7 or newer (for the built-in `node:sqlite` and `crypto.argon2`). On macOS and Linux, `node scripts/launch.mjs` does what `Argus.cmd` does.

```sh
git clone https://github.com/Dmitriy-Nalivaiko/Argus-MultiVirusTester.git
cd Argus-MultiVirusTester
npm ci
npm run build && npm start
```

Open http://localhost:3000. A step-by-step guide for Windows, including installing Node.js and fixing common errors, is in **[START.md](START.md)** (in Russian).

## Connecting API keys

CIRCL hashlookup and AlienVault OTX work without any keys. Other services are connected with keys in two ways:

- **Visitors bring their own keys.** On the “Sources” page (`#/setup`) every service has a button that opens its API key page directly; services with no sign-up or with Google/GitHub sign-in come first. The site shows the “accuracy” (how many reliable sources are connected) and suggests setting it up while it is low. Keys live in the visitor’s browser and are sent to the server in a header with each scan; the server does not store or log them. Each key has its own rate limit.
- **The owner provides keys for everyone.** In `.env` on the server (template: `.env.example`). This is a shared limit for all visitors; a visitor’s key takes priority over the server’s key. On startup the server logs which services are not connected. Only the owner can connect CAPE: a sandbox address supplied by a visitor would let anyone point the server at arbitrary hosts.

A signed-in visitor can save keys in their account: the browser encrypts them with a separate keys password (PBKDF2-SHA256, 600,000 iterations → AES-256-GCM), and the server stores only the ciphertext. On another device the keys come back after entering the keys password. On sign-out, the keys are wiped from the browser if the account holds an exact copy of them.

## Sources

| Source | Key | By hash | File upload |
|---|---|---|---|
| VirusTotal | `VT_API_KEY` | yes | yes, up to 32 MB |
| MetaDefender Cloud | `METADEFENDER_API_KEY` | yes | yes |
| Hybrid Analysis | `HYBRID_ANALYSIS_API_KEY` | yes | quick scan |
| Kaspersky OpenTIP | `OPENTIP_API_KEY` | yes | — |
| MalwareBazaar, ThreatFox | `ABUSECH_AUTH_KEY` | yes | — |
| AlienVault OTX | `OTX_API_KEY` (optional) | yes | — |
| CIRCL hashlookup | not needed | yes | — |
| Tria.ge | `TRIAGE_API_KEY` | yes, existing reports | yes, full run |
| Intezer | `INTEZER_API_KEY` | yes | yes |
| ANY.RUN | `ANYRUN_API_KEY` (TI Lookup access) | yes | — |
| CAPE | `CAPE_URL` + `CAPE_API_TOKEN` (if required) | yes, existing reports | yes |

VirusTotal, MetaDefender, Hybrid Analysis, OpenTIP, abuse.ch and OTX offer free keys. API terms for Tria.ge and Intezer depend on the account plan. ANY.RUN searches by hash only through TI Lookup. CAPE is usually self-hosted: set the address of its API (the public capesandbox.com did not respond during development). Where to get each key and its limits: [docs/GUIDE.md](docs/GUIDE.md#3-бесплатные-ключи-сервисов) (in Russian).

Jotti and Dr.Web have no API for hash lookups (Dr.Web vxCube only accepts file uploads and requires a corporate subscription): the report marks them, and Jotti gets a link for a manual check. ClamAV, YARA, PE parsing and Windows Defender will come in the desktop version.

A free VirusTotal key allows 4 requests per minute and 500 per day, and its terms forbid use in commercial services. Responses are cached in SQLite (files the service knows for 6 hours, “no data” for an hour) to save rate limits.

## Privacy and security

What is stored and where it goes:

- Hash lookup: SHA-256 is computed in the browser, and the file is not sent anywhere until you enable upload.
- An uploaded file is kept by the server only in request memory, never written to disk, and the server computes the hash itself. Services receive `sample.<extension>` instead of the real file name.
- Scan history is stored only in the browser. The server holds accounts, interface settings and a shared cache of service responses by hash (no file names, no IPs, no link to accounts; timestamps rounded to the hour). Scans are not written to the server log.
- Shared cache caveat: response timing can reveal whether someone checked this hash on this server in the last few hours. Keep this in mind for a private corporate instance.
- Visitor keys: printable ASCII only, up to 200 characters, only in a header (never in the URL), never written to the log or the cache. The account copy is ciphertext in a strict format, up to 8 KB.
- Owner keys are stored only in `.env` on the server and never reach the browser.

How the server is protected:

- Passwords are hashed with Argon2id. The session lives in a `__Host-` cookie with HttpOnly, Secure and SameSite=Strict; the database stores only a hash of the token. You can sign out on all devices (in case the cookie was stolen) and delete the account; deletion requires the password, the cookie alone is not enough.
- CSRF protection (Origin and Sec-Fetch-Site checks), DNS rebinding protection (an `ALLOWED_HOSTS` allowlist), rate limiting, strict validation, CSP with Trusted Types.
- Requests to services: URLs are built only from a validated hex hash and fixed hosts, redirects are disallowed (otherwise keys could leak to another host), timeouts apply, and only the needed fields are taken from responses.
- A per-minute request budget for each key (VirusTotal: 4 per minute): shared by everyone for the server’s key, separate for each visitor’s key. A flood of random hashes will not burn through key limits. Cache hits do not use the budget.
- Service responses are read up to 5 MB; at most 100 engines and only known fields make it into the report and the cache.
- `.npmrc` disables package install scripts and installs only versions older than 7 days. ESLint forbids inserting raw HTML.

Found a vulnerability? Please report it privately as described in [SECURITY.md](SECURITY.md).

## Deployment

Production build: `npm run build && npm start`. The server serves the built site and the API from one address. On a server with HTTPS, set `NODE_ENV=production` and your host name in `ALLOWED_HOSTS` (see `.env.example`).

The full guide covers free keys, free hosting (Oracle Cloud Always Free + DuckDNS + Caddy with a Let's Encrypt certificate), autostart with systemd, updates and backups: **[docs/GUIDE.md](docs/GUIDE.md)** (in Russian).

## Development

```sh
npm ci
npm run dev:server   # API at http://127.0.0.1:3000
npm run dev:web      # site at http://localhost:5173
```

Checks: `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`. CI runs the same.

- `web/`: the site, React 19 + TypeScript, built with Vite. Hash routing and no external resources, so the build works from any mirror. Texts in 5 languages live in `web/src/i18n/`.
- `server/`: the API, Fastify 5 + TypeScript, run directly by Node without a build step. SQLite via `node:sqlite`.
- `shared/`: the source list (`sources.ts`) and settings schema (`settings.ts`) shared by the site and the server.

## Contributing

Bug reports, ideas, translations and new sources are welcome. How to run the project, which checks to pass and how to add a service: [CONTRIBUTING.md](CONTRIBUTING.md). If Argus got a verdict wrong, open an issue with the “Wrong verdict” template.

Do not attach the files themselves, API keys or personal data to issues: the file hash is enough. We never commit malware samples to the repository (the `samples/` folder is in `.gitignore`).

## License

[MIT](LICENSE). Third-party services have their own terms: for example, a free VirusTotal key may not be used in commercial services.
