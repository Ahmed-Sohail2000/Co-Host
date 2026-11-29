# Security

## Aikido scan

We scanned this repository with [Aikido](https://www.aikido.dev) on Sun 29 Nov 2026.

| # | Finding (from Aikido) | Fix | Status |
|---|---|---|---|
| 1 | Express is not emitting security headers (×3) | `helmet` with a tuned CSP (`script-src 'self'`, no inline scripts or handlers) | Fixed in #16 |
| 2 | Potential file inclusion via reading a file | `isSafeId()` + `path.relative` containment for show files | Fixed in #16 |
| 3 | HTTP request might enable SSRF | Same-origin, http/https-only URL check before fetching card SVGs | Fixed in #16 |
| 4 | Document write methods can lead to XSS (×2) | DOMPurify (SVG profile) before inserting cards; ids and spec text escaped | Fixed in #16 |
| 5 | raw-body 2.5.3 in `archive/` and `archive/ai-studio-app/` | Override to raw-body 4.0.0 (archived code, never run) | Fixed in #16 and #22 |
| 6 | raw-body 3.0.2 in the main app | Not applied: raw-body 4 breaks body-parser 2.4 (`getBody is not a function`, every JSON POST fails). Not exploitable here: the CVE needs an invalid `limit`, and ours is the constant `"12mb"`. Waiting for a body-parser release that supports raw-body 4. | Accepted risk (Aikido PRs #15, #21 closed) |

![Aikido final scan of Co-Host: 0 critical, 0 high, 1 medium, 2 low, 13 ignored](docs/screenshots/19-aikido-final-scan.png)

![Aikido dashboard after the fixes](docs/screenshots/07-aikido-dashboard.png)

Final scan of the latest main on 29 Nov 2026, 13:33: Co-Host has 0 critical, 0 high, 1 medium and 2 low issues, 13 ignored. Earlier dashboard, after the fixes: 4 grouped issues left, none critical or high; 12 solved and 17 auto-ignored in the last 7 days.

## Hardening already in the code

| Risk | Fix | Where |
|---|---|---|
| Script injection through SVG shown in the OBS overlay | Server-side sanitiser before saving, plus a browser `DOMParser` sanitiser before rendering (removes `script`, `foreignObject`, `iframe`/`object`/`embed`, `on*` handlers, `javascript:` and external links) | `src/security.mjs`, `src/store.mjs`, `public/svg-stage.js` |
| HTML injection through CSV, Gemini or Tavily text | Text is escaped before it is put in the page | `public/overlay.js`, `public/console.js`, `public/remote.js` |
| Anyone on the same Wi-Fi controlling the stream | Every non-GET `/api` request from another device needs the per-session key from the QR code (`x-cohost-key`), compared in constant time; the key is only shown to localhost | `src/security.mjs`, `server.mjs`, `public/remote.js` |
| Remote URL and key leaked to a third-party QR service | The QR code is generated locally (`/api/remote-qr.svg`, localhost only) | `server.mjs`, `public/console.js` |
| Path traversal on card files | `path.basename` on every requested file name | `src/store.mjs` |
| Leaking API keys | Keys only in `.env` (git-ignored), read on the server, never logged or sent to the browser | `src/env.mjs` |
| Fingerprinting and MIME sniffing | `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `x-powered-by` disabled | `src/security.mjs` |

## Reporting

Please open a private security advisory on GitHub, not a public issue.
