# Security

## Aikido scan

We scanned this repository with [Aikido](https://www.aikido.dev) on Sun 29 Nov 2026.

| # | Finding (from Aikido) | Severity | Fix | Status |
|---|---|---|---|---|
| 1 | _to fill in from the Aikido dashboard_ | | | |
| 2 | | | | |
| 3 | | | | |

Add a screenshot of the scan before and after the fixes to `docs/screenshots/`.

## Hardening already in the code

| Risk | Fix | Where |
|---|---|---|
| Script injection through SVG shown in the OBS overlay | Server-side sanitiser before saving, plus a browser `DOMParser` sanitiser before rendering (removes `script`, `foreignObject`, `iframe`/`object`/`embed`, `on*` handlers, `javascript:` and external links) | `src/security.mjs`, `src/store.mjs`, `public/svg-stage.js` |
| HTML injection through CSV, Gemini or Tavily text | Text is escaped before it is put in the page | `public/overlay.html`, `public/console.js`, `public/remote.js` |
| Anyone on the same Wi-Fi controlling the stream | Every non-GET `/api` request from another device needs the per-session key from the QR code (`x-cohost-key`), compared in constant time; the key is only shown to localhost | `src/security.mjs`, `server.mjs`, `public/remote.js` |
| Remote URL and key leaked to a third-party QR service | The QR code is generated locally (`/api/remote-qr.svg`, localhost only) | `server.mjs`, `public/console.js` |
| Path traversal on card files | `path.basename` on every requested file name | `src/store.mjs` |
| Leaking API keys | Keys only in `.env` (git-ignored), read on the server, never logged or sent to the browser | `src/env.mjs` |
| Fingerprinting and MIME sniffing | `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `x-powered-by` disabled | `src/security.mjs` |

## Reporting

Please open a private security advisory on GitHub, not a public issue.
