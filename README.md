# Co-host: every live seller deserves a co-host

> An AI co-host for live shopping. Co-host turns every lot into a precise, labelled **F13 Espresso** vector card, puts it on stream through OBS, zooms losslessly onto the exact detail a buyer cares about, and draws new cards live from the seller's voice or a phone snap.

Built at **Big Berlin Hack (28–29 Nov 2026)** for the **F13 track**, with Google DeepMind Gemini, Tavily, Gradium, ClickHouse and Aikido.

![Co-host console](docs/screenshots/01-console.png)

**2-minute video:** _add link_ · **Pitch and business case:** [docs](https://claude.ai/artifact/QzNdxqtHprSTkEbuUcUJcQ)

---

## The problem

Live sellers on Whatnot, TikTok Shop and YouTube Live run the whole show alone. They hold the product, talk, run the auction and read chat at the same time. Buyers ask "is that the 1st edition?" or "where's the flaw?", the question scrolls away, and people don't bid on what they don't understand. The camera can't show a mint mark sharply, can't cite a source and can't translate.

The market is large and growing fast. Whatnot alone did more than **$8B** in live sales in 2025, and 1 in 8 of its sellers sell full-time. Trust is the bottleneck: **11%** of online returns are "not as described".

## What Co-host does

| Before the show | During the show |
|---|---|
| Import the **Whatnot CSV** of lots | `Space` puts the card on stream through an **OBS Browser Source** |
| **Tavily** researches each lot, with clickable sources | `1`–`4`: lossless **3× macro zoom** onto a fact's label |
| **Gemini** writes up to 4 traceable facts plus the F13 request | **Iron Man auto-assemble**: the card builds itself on stream |
| **F13 Espresso** draws a labelled vector card and an aligned photo | **Photo ↔ Vector wipe**, with labels locked on top |
| The seller **approves** every card before it can go on air | **Red flaw spots**, condition pills, `SOLD!` / `AUTHENTIC` stamps |
| | **Phone remote** (QR code): voice cue with **Gradium** STT, camera snap to card |
| | **ClickHouse** logs every cue, highlight, question and snap |

## How it works

| 1. Prep and approve | 2. On air | 3. Zoom onto the detail |
|---|---|---|
| ![Console](docs/screenshots/01-console.png) | ![Card on stream](docs/screenshots/02-overlay-card.png) | ![Macro zoom](docs/screenshots/03-overlay-zoom.png) |
| Import lots, research, draw, approve | The labelled F13 card on the OBS overlay (German labels) | Press `1`–`4`: the viewBox zooms 3× onto "Rand" and stays sharp |

| 4. Draw live on request | 5. Control it from your phone |
|---|---|
| ![Map card](docs/screenshots/04-overlay-map.png) | <img src="docs/screenshots/05-phone-remote.png" width="260" alt="Phone remote" /> |
| "Show a map of the German mints" becomes an F13 map card, with Berlin highlighted | Show, Ask and Library tabs, voice cue, snap, zoom and flaw markers |

### Workflow

```mermaid
flowchart LR
  CSV[Whatnot CSV / pasted list] --> PREP
  PHOTO[Phone snap / product photo] --> PREP
  VOICE[Seller voice] -->|Gradium realtime STT| ROUTE[Gemini routes the cue]
  subgraph PREP[Prep per lot]
    T[Tavily: sources] --> G[Gemini: traceable facts + F13 request]
    G --> F[F13 Espresso: labelled SVG + aligned photo]
    F --> A[Seller approves]
  end
  ROUTE -->|library hit| LIB[(Card library)]
  ROUTE -->|new picture| F
  A --> LIB
  LIB --> STATE[Server state]
  STATE -->|SSE| CON[Console /]
  STATE -->|SSE| OVL[OBS overlay /overlay]
  STATE -->|SSE| REM[Phone remote /remote]
  STATE --> CH[(ClickHouse cohost_events)]
```

### One live cue, step by step

```mermaid
sequenceDiagram
  participant S as Seller (phone)
  participant R as /remote
  participant API as server.mjs
  participant GR as Gradium STT
  participant GE as Gemini
  participant F as F13 Espresso
  participant O as OBS overlay
  S->>R: hold Voice: "show the edge of the coin"
  R->>API: POST /api/voice/cue (24 kHz PCM, x-cohost-key)
  API->>GR: WebSocket stream, label names as keywords
  GR-->>API: transcript
  API->>GE: route against SVG labels only
  alt label exists
    API-->>O: SSE onAir.highlight = "Rand"; 3x viewBox zoom
  else new picture
    API->>F: draw (labels, language, photo)
    F-->>API: SVG + photo, into the Ready Tray
  end
  API->>API: ClickHouse event
```

## Architecture

```
Whatnot CSV / product photo / seller voice
        │
        ▼
server.mjs (Express 5, one state object, job queue, SSE)
 ├─ src/research.mjs       Tavily: verified sources for every fact
 ├─ src/llm.mjs            Gemini: facts, label mapping, photo checks, cue routing
 ├─ src/requestWriter.mjs  Gemini: writes the F13 request (the kind is chosen by wording)
 ├─ src/f13.mjs, jobs.mjs  F13 Espresso: SVG + aligned photo, background jobs (up to 300 s, 2 req/s)
 ├─ src/gradium.mjs        Gradium realtime STT over WebSocket (24 kHz, 16-bit PCM, 80 ms chunks)
 ├─ src/clickhouse.mjs     ClickHouse cohost_events (MergeTree), in-memory fallback
 ├─ src/security.mjs       SVG sanitiser, remote key, security headers
 └─ src/store.mjs          shows, cards, library (JSON files in data/)
        │  Server-Sent Events (25 s heartbeat)
        ├──▶ Console   /          public/index.html, console.js
        ├──▶ Overlay   /overlay   public/overlay.html, svg-stage.js (zoom, assemble, wipe, flaws)
        └──▶ Remote    /remote    public/remote.html, remote.js
```

**Stack:** Node.js 20+ (ES modules), Express 5, Server-Sent Events, plain HTML/CSS/JS with no build step, and an OBS Studio Browser Source. Every API key stays on the server.

**Why F13 matters here:** F13 returns real SVG, with each label as a `<text>` element and a leader line to its part. Co-host reads that structure to find each label's box and anchor. That's what makes lossless zoom, highlighting, flaw spots and the assemble animation possible. A raster image can't do any of this.

## Technology partners

| Partner | What it does in Co-host | Where |
|---|---|---|
| **F13 Espresso** | Every vector card, from text or a reference photo; `labels`, `language` (55), `photo` for the Photo ↔ Vector wipe; maps and charts on request | [`src/f13.mjs`](src/f13.mjs), [`src/jobs.mjs`](src/jobs.mjs), [`public/svg-stage.js`](public/svg-stage.js) |
| **Google DeepMind Gemini** | Traceable facts from sources, F13 request writing, fact → label mapping limited to real labels, photo mismatch checks, voice-cue routing | [`src/llm.mjs`](src/llm.mjs), [`src/requestWriter.mjs`](src/requestWriter.mjs) |
| **Tavily** | Web research with source URLs for every fact | [`src/research.mjs`](src/research.mjs) |
| **Gradium** | Realtime speech-to-text for hands-free voice cues | [`src/gradium.mjs`](src/gradium.mjs) |
| **ClickHouse** | Live-show analytics: cues, highlights, questions, snaps | [`src/clickhouse.mjs`](src/clickhouse.mjs) |
| **Aikido** | Repository security scan; findings fixed and documented | [`SECURITY.md`](SECURITY.md) |

**Quick check for judges:** `GET /api/health` shows the live status of every partner key. The console sidebar shows the same as coloured dots.

## Getting started

**You need:** Node.js 20+ and API keys for F13 Espresso, Gemini and Tavily. Gradium and ClickHouse are optional, and the app falls back gracefully without them. OBS Studio is optional too: `/overlay?preview=1` works in any browser.

```bash
git clone https://github.com/Ahmed-Sohail2000/Co-Host.git
cd Co-Host
npm install
cp .env.example .env     # fill in the keys (never commit .env)
npm run check:keys       # live check of every partner key (prints OK / FAIL, never the keys)
npm run dev
```

| Open | URL |
|---|---|
| Seller console | http://localhost:3014/ |
| OBS Browser Source (1920×1080) | http://localhost:3014/overlay (preview in a browser: `/overlay?preview=1`) |
| Phone remote | Scan the QR code in the console sidebar. The phone must be on the same Wi-Fi |

**Demo in 60 seconds:**
1. Click **Load 5 Demo Products**, or import `samples/whatnot-test-lots.csv`.
2. Click **Prepare** on a lot, then **Approve** the card.
3. Go to **Live**: press `Space`, then `1`–`4`, then slide Photo ↔ Vector.

### Environment variables

| Variable | Needed | Purpose |
|---|---|---|
| `ESPRESSO_API_KEY` | yes | F13 Espresso (keys last 48 h) |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | yes | Gemini (default `gemini-3-flash-preview`) |
| `TAVILY_API_KEY` | yes | Research |
| `GRADIUM_API_KEY` | optional | Voice cues |
| `CLICKHOUSE_URL`, `CLICKHOUSE_USER`, `CLICKHOUSE_PASSWORD` | optional | Analytics (in-memory fallback) |
| `REMOTE_KEY` | optional | Fixed phone-remote key (random per run by default) |
| `PORT` | optional | Default `3014` |

## Live controls

| Key | Action |
|---|---|
| `Space` | Show or toggle the active card on stream |
| `1`–`4` | Macro-zoom onto fact 1–4, plus the caption bar |
| `Esc` | Hide the overlay |
| `←` / `→` | Previous / next lot |
| OBS layouts | Top-right, top-left, bottom-left, floating sticker, 9:16 vertical; plus `SOLD!` / `AUTHENTIC` stamps |

## Security

- **Keys** stay on the server, are read from `.env`, are never logged and are never sent to the browser.
- **SVG** is sanitised twice: on the server before it is saved (`src/security.mjs`), and in the browser with `DOMParser` before rendering (`public/svg-stage.js`). Scripts, `foreignObject`, event handlers and external links are removed.
- **Text** from CSV, Gemini, Tavily and chat is escaped before it's shown on stream.
- **Phone remote** writes need a per-session key from the QR code, compared in constant time. The key is only shown to localhost. The QR code is generated locally, never by a third-party service.
- **Headers:** `nosniff`, `no-referrer`, no `x-powered-by`.
- **Aikido** scan results and fixes: see [`SECURITY.md`](SECURITY.md).

## Grounding rules

- Every fact on stream stores its sources. Prices come only from the seller's own data, never from web guesses.
- Highlights can only target labels that really exist in the SVG. If none match, Co-host says so.
- Cards built on F13's `photo` carry an **Illustration** badge.
- Nothing goes on air without the seller's tap. F13 calls run as background jobs, so the show never waits.

## Server API Reference

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/events` | SSE live state stream (with 25s heartbeat) |
| `GET` | `/api/state` | Full JSON state snapshot (shows, active product, onAir, tray, allOverlays) |
| `GET` | `/api/health` | Partner key status; the remote URL and key are shown to localhost only |
| `GET` | `/api/remote-qr.svg` | Locally generated QR code for the phone remote (localhost only) |
| `GET` | `/api/analytics` | ClickHouse summary: events by kind, top highlighted labels |
| `POST` | `/api/voice/cue` | Gradium STT transcript → library card or new F13 draw |
| `POST` | `/api/shows/import` | Import Whatnot CSV or pasted product list |
| `POST` | `/api/shows/:id/select` | Switch between saved shows |
| `POST` | `/api/lots/:id/image` | Attach real product photo (base64 data URI) for F13 multimodal input |
| `POST` | `/api/lots/:id/prepare` | Tavily research → Gemini facts & F13 prompt → background F13 job |
| `POST` | `/api/cards/:id/approve` | Approve card and save to Overlay Library |
| `POST` | `/api/cards/:id/redraw` | Redraw card with edited request/language (cache-busted SVG URL) |
| `POST` | `/api/cards/:id/map-label` | Constrained manual fact → SVG `<text>` label mapping |
| `POST` | `/api/ask` | Live request: instant library hit or background F13 draw to Ready Tray |
| `POST` | `/api/ask-photo` | Phone Remote / Console live camera snap → F13 vector card in Ready Tray |
| `POST` | `/api/overlay/config` | Live OBS layout, macro-zoom toggle, and vector stamp (`SOLD!`, `AUTHENTIC`) |
| `POST` | `/api/air` | Put approved card/highlight on air or hide (`{ cardId: null }`) |
| `POST` | `/api/prev` · `/api/next` | Navigate run of show |


## Repository layout

```
server.mjs            Express server, routes, SSE
src/                  partner modules, jobs, store, security
public/               console, OBS overlay, phone remote (plain HTML/JS/CSS)
samples/              sample F13 SVGs and a Whatnot CSV
docs/screenshots/     README images
reference/            the F13 Espresso playground this started from
archive/              earlier versions, including the AI Studio React app (archive/ai-studio-app)
```

## Team and credits

Built at Big Berlin Hack 2026 (F13 track) by:

| Name | Role |
|---|---|
| **Ahmed Sohail** ([@Ahmed-Sohail2000](https://github.com/Ahmed-Sohail2000)) | Product, pitch, security review, integration |
| **Thinh** | Console, OBS overlay and live-show engine (V5 and V6) |

The earlier AI Studio prototype lives in `archive/ai-studio-app`. Thanks to F13, Google DeepMind, Tavily, Gradium, ClickHouse, Aikido and Tech: Europe.

## License

[MIT](LICENSE)
