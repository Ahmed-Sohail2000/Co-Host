# Co-Host — AI Live-Shopping Host Panel

> **Viewers can't touch the product. Co-Host lets them see inside it, hear it, and trust it.**

**Co-Host** is an open-source, full-stack smart broadcast host panel for AI-assisted live shopping alongside **OBS Studio**. Designed in a crisp **Daylight Light Mode** (with instant **Studio Dark Mode** toggle) and typeset in **Bricolage Grotesque**, **Public Sans**, and **JetBrains Mono**, Co-Host turns any product description or photo into an editable, animated, labelled vector diagram using **F13 Espresso** (55 languages, text or image input, aligned `photo: true` raster cross-fade, and interactive movable SVG parts). **Gemini** curates F13 prompts and maps viewer questions deterministically to exact SVG parts, **Tavily** fact-checks unknown specs with cited sources, **Gradium** speaks answers and 30-second accessible Audio Description tours aloud, **ClickHouse Cloud** persists both **Product Inventory (`cohost_products`)** and **Live Event Analytics (`cohost_events`)**, **OBS Studio** receives a transparent zero-config **Built-in Browser Source Overlay (`/obs/overlay`)**, and **Aikido Security** audits both workspace code (SAST) and locked dependencies (`package-lock.json` SCA).

---

## Table of Contents

1. [Architecture Overview](#1-architecture-overview)
2. [Technology Partners & Frameworks](#2-technology-partners--frameworks)
3. [Quick Start & Installation](#3-quick-start--installation)
4. [Environment Variables & Secret Isolation](#4-environment-variables--secret-isolation)
5. [Built-in OBS Studio Browser Source Relay](#5-built-in-obs-studio-browser-source-relay)
6. [F13 Espresso API & Gemini Prompt Curator](#6-f13-espresso-api--gemini-prompt-curator)
7. [ClickHouse Cloud Inventory & Analytics Schema](#7-clickhouse-cloud-inventory--analytics-schema)
8. [Keyboard Shortcuts (Hotkeys)](#8-keyboard-shortcuts-hotkeys)
9. [API Summary](#9-api-summary)
10. [Repository Structure](#10-repository-structure)
11. [Jury Evaluation & Verification Guide](#11-jury-evaluation--verification-guide)
12. [Security Architecture (Aikido SAST + SCA)](#12-security-architecture-aikido-sast--sca)
13. [License](#13-license)

---

## 1. Architecture Overview

```text
┌────────────────────────────────────────────────────────────────────────────┐
│ Browser SPA — Daylight Light Mode & Studio Dark Mode Broadcast Studio      │
│  Left Rail (Desktop) / Bottom Bar (Mobile): Live · Products · Dashboard ·  │
│  Credits · Theme Toggle · Hotkeys (?) · Setup Drawer (OBS Relay & WS v5)   │
│  Live Studio: Chat (Demo/Paste/YouTube) | Stage Preview (Interactive Move  │
│               Parts, Animated Build, Photo↔Vector Slider, OBS Relay) |     │
│               Co-Host (Off/Assist/Auto, Composer, Part Chips, Camera AI)   │
│               + Bottom Drag-to-Reorder Show Tray (1-9, Space, A, M, T, ?)  │
└───────────────┬──────────────────────┬───────────────────┬─────────────────┘
                │ Port 3000 (Express)  │ Built-in OBS SSE  │ OBS ws://:4455
                ▼                      ▼                   ▼
┌─────────────────────────────────┐  ┌──────────────────┐ ┌──────────────────┐
│ Express Backend (`server.ts`)   │  │ /obs/overlay     │ │ OBS WebSocket v5 │
│ Secrets read strictly via env:  │  │ • 1080×1920 9:16 │ │ • Scene Switcher │
│ • /api/gemini/* (curate-f13-    │  │ • 1920×1080 16:9 │ │ • SetSceneItem   │
│   prompt, chat-evaluate,        │  │ • /api/obs/stream│ │   Enabled sync   │
│   camera-watch, explain-label,  │  │ • Transparent BG │ │ • Password only  │
│   web-answer, audio-description)│  │ • window.obsstudio│ │   in sessionStor │
│ • /api/partners/f13/* (Espresso)│  └──────────────────┘ └──────────────────┘
│ • /api/partners/inventory (CH)  │
│ • /api/partners/search (Tavily) │
│ • /api/partners/tts (Gradium)   │
│ • /api/partners/event & stats   │
│ • /api/partners/security/*      │
└─────────────────────────────────┘
```

For deeper diagrams and data contracts, see [`Design.md`](./Design.md) and [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md).

---

## 2. Technology Partners & Frameworks

### Adopted Partner Stack (All 6 Partners Live-Verified)

| Partner | Load-Bearing Role in Co-Host | Integration Path |
|---|---|---|
| **F13 Espresso** | Generates crisp, editable, labelled SVGs from **text prompts or reference photos** (≤ 5 MB) across **all 55 official languages**, optional 1:1 aligned **`photo: true`** raster for Photo ↔ Vector cross-fade, animated stroke draw-on playback, and Dashboard vector charts. | Direct server proxy `POST /api/partners/f13/draw` (`ESPRESSO_API_KEY`, 300 s timeout, automatic retry on 502/504/429) + optional `:8013` local mirror fallback |
| **Gemini (Google DeepMind)** | **Frontier Prompt Curator** crafting optimal F13 Espresso prompts from seller ideas/photos, single-pass live chat safety & Q&A evaluator (`<= 140 chars`), 768×768 JPEG Camera Co-Host watcher, Tavily synthesis, SVG label explainer, and 30-second Audio Description tours. | `@google/genai` SDK (`gemini-4-hydrogen`, `ThinkingLevel.LOW`, `responseSchema`) on `server.ts` (`/api/gemini/*`) |
| **Gradium** | Synthesizes natural spoken WAV audio for viewer answers, tapped SVG labels, and synchronized 30-second Audio Description tours. | Official REST TTS `POST https://api.gradium.ai/api/speech/tts` (`x-api-key`, `only_audio: true`) via `/api/partners/tts` with `window.speechSynthesis` fallback |
| **Tavily** | Real-time web scraping & fact-checking when seller facts do not cover a viewer's question; supplies amber verified-source citations (`verified · domain`). | `POST https://api.tavily.com/search` (`Authorization: Bearer`, `max_results: 5`) via `/api/partners/search` |
| **ClickHouse Cloud** | Dual-table real-time data platform: **`cohost_products`** (`ReplacingMergeTree`) stores structured live-shopping **Product Inventory** (SKU, price, stock, category, SVG languages, facts) and **`cohost_events`** (`MergeTree`) streams `question`, `highlight`, `blocked`, and `audio_description` telemetry. | HTTPS Basic auth via `/api/partners/inventory`, `/api/partners/event`, `/api/partners/stats` & `/api/partners/clickhouse-overview` |
| **Aikido Security** | Automated SAST workspace audit (`0` findings across 60 files), interactive File & SVG XSS scanner, zero-`innerHTML` rendering (including `/obs/overlay`), dual-layer prompt-injection guard, server-only secret isolation, and committed **`package-lock.json`** for JavaScript SCA scanning. | Live inspector on **Credits** screen (`/api/partners/security/audit` & `/scan`), [`SECURITY.md`](./SECURITY.md), and unit tests |

### Core Frameworks & Tooling

| Layer | Technology | Purpose |
|---|---|---|
| **Frontend UI** | React 19, TypeScript 7, Tailwind CSS 4 (`@custom-variant dark`), Lucide React | Daylight Light Mode + Studio Dark Mode vertical (9:16) & landscape (16:9) broadcast studio |
| **Typography** | Bricolage Grotesque, Public Sans, JetBrains Mono | Editorial studio display headings, legible UI body copy, and tabular metrics/hotkeys |
| **Build & Server** | Vite 8, Express 4, `tsx` | Single-origin SPA, built-in OBS Browser Source SSE relay, and secure partner proxy on port `3000` |
| **AI SDK** | `@google/genai` (`^2.4.0`) | Server-side Gemini structured JSON, prompt curation, and multimodal vision |
| **OBS Control** | Built-in `/obs/overlay` + `obs-websocket-js` v5 + OBS Virtual Camera | Transparent OBS Browser Source (`https://obsproject.com/browser-source`) + `ws://127.0.0.1:4455` scene & source sync |
| **Testing** | Node.js `node:test` + `tsx` | 13 deterministic unit test suites |

---

## 3. Quick Start & Installation

### Prerequisites
- **Node.js** 20+ (with `npm`)
- Optional for live streaming: **OBS Studio** (30+)

### Step 1: Clone & Install Dependencies

```bash
git clone <your-public-github-repo-url>
cd co-host
npm install
```

### Step 2: Configure Environment Variables

```bash
cp .env.example .env
# Populate server-side keys in .env or AI Studio Secrets (never commit .env)
```

### Step 3: Run in Development Mode (Port 3000)

```bash
npm run dev
```

Open **`http://localhost:3000`** in Chrome.
Co-Host works immediately out of the box with a bundled F13 labelled leather backpack SVG, 3 seeded inventory products, built-in OBS overlay relay at `http://localhost:3000/obs/overlay`, automatic in-memory ClickHouse fallback, and automatic browser speech fallback.

### Step 4: Verification & Production Build

```bash
# TypeScript typecheck
npm run lint

# Deterministic core unit test suite (13 suites)
npx tsx --test src/tests/cohostCore.test.ts

# Production bundle
npm run build

# Start production Express server on port 3000
NODE_ENV=production npm start
```

---

## 4. Environment Variables & Secret Isolation

All secrets are read **strictly on the Express backend (`process.env`)** and are **never shipped to browser bundles, printed in logs, or exposed in UI inputs**.

| Variable | Required | Used By | Notes |
|---|---|---|---|
| `GEMINI_API_KEY` | Yes (for AI) | `/api/gemini/*` | Used by `@google/genai` on the server |
| `ESPRESSO_API_KEY` | Optional | `/api/partners/f13/*` | F13 Espresso Cloud API key (`Bearer`); falls back to local `:8013` if unset |
| `ESPRESSO_BASE_URL` | Optional | `/api/partners/f13/*` | Defaults to `https://ls-espresso-openai-yezmxbhcwq-ew.a.run.app/v1` |
| `TAVILY_API_KEY` | Optional | `/api/partners/search` | Server-side Tavily web spec search |
| `GRADIUM_API_KEY` | Optional | `/api/partners/tts` | Official Gradium REST TTS (`x-api-key`); falls back to browser voice |
| `GRADIUM_TTS_URL` | Optional | `/api/partners/tts` | Defaults to `https://api.gradium.ai/api/speech/tts` (EU/US regional endpoints supported) |
| `GRADIUM_VOICE_ID` | Optional | `/api/partners/tts` | Defaults to `YTpq7expH9539ERJ` (copy custom voice `uid` from `studio.gradium.ai`) |
| `CLICKHOUSE_URL` | Optional | `/api/partners/inventory`, `/event`, `/stats` | ClickHouse Cloud HTTPS endpoint (`https://<id>.<region>.clickhouse.cloud:8443`) |
| `CLICKHOUSE_USER` | Optional | ClickHouse endpoints | Defaults to `default` |
| `CLICKHOUSE_PASSWORD` | Optional | ClickHouse endpoints | ClickHouse Cloud password (also accepts `CLICKHOUSE_API_KEY`) |
| `YOUTUBE_API_KEY` | Optional | `/api/partners/youtube-chat` | Optional live YouTube chat polling |

---

## 5. Built-in OBS Studio Browser Source Relay

Co-Host ships with a native, transparent **OBS Studio Browser Source** relay compliant with the [OBS Browser Source specification](https://obsproject.com/browser-source) — no separate Python server is required to stream overlays into OBS:

1. In **OBS Studio**, add a **Browser Source** above your camera source.
2. Paste one of the built-in relay URLs (also copyable from the in-app **Setup** drawer):
   - **Vertical 9:16 (Whatnot / TikTok / Shorts)**: `http://localhost:3000/obs/overlay?layout=vertical` — Width `1080`, Height `1920`
   - **Landscape 16:9 (YouTube / Twitch)**: `http://localhost:3000/obs/overlay?layout=landscape` — Width `1920`, Height `1080`
3. Keep transparent Custom CSS:
   ```css
   body { background-color: rgba(0, 0, 0, 0); margin: 0px auto; overflow: hidden; }
   ```
4. The overlay subscribes to **`GET /api/obs/stream` (SSE)**, renders sanitized F13 SVGs cleanly via `DOMParser` + `document.importNode`, replays progressive stroke draw-on animations, spotlights queried parts with a pulsing `#19E3C4` ring, reflects any repositioned SVG parts from **Move Parts** mode, and responds to native `window.obsstudio` visibility events.

---

## 6. F13 Espresso API & Gemini Prompt Curator

Co-Host implements the full **F13 Espresso OpenAI-compatible Vector API** (`/v1/chat/completions`, `model: "espresso"`):
- **Text-only & Multimodal Image Input**: Describe a product in text or attach a PNG/JPEG/WebP product photo (≤ 5 MB) from **Products** or **+ Add product**.
- **All 55 Official F13 Languages**: Choose any of the 55 supported ISO language codes (`en`, `de`, `fr`, `es`, `tr`, `ar`, `ja`, `ko`, `zh`, `hi`, `pt`, `it`, `nl`, `pl`, `uk`, etc.) for diagram callout labelling.
- **`photo: true` Aligned Raster Cross-Fade**: Request an aligned 1:1 PNG alongside the SVG so hosts can smoothly cross-fade **Photo ↔ Vector** directly on the Live Stage.
- **Animated SVG Build (`A`)**: Progressive stroke draw-on + label fade-in animation synced to both the Stage Preview and OBS Browser Source.
- **Interactive Movable SVG Parts (`M`)**: Toggle **Move Parts** on the Live Stage to drag and reposition individual `<text>` labels or `<g>`/shape parts inside the F13 SVG with a one-click **Reset**.
- **Frontier Gemini Prompt Curator**: Click **Curate with Gemini** to have `gemini-4-hydrogen` rewrite seller notes or reference photos into an optimal F13 vector prompt with clean diagram kind and suggested part labels.

---

## 7. ClickHouse Cloud Inventory & Analytics Schema

Co-Host automatically creates and syncs two ClickHouse Cloud tables:

### Product Inventory (`cohost_products`)
```sql
CREATE TABLE IF NOT EXISTS cohost_products (
  id          String,
  sku         String,
  name        String,
  price       String,
  stock_qty   Int32,
  category    String,
  buy_link    String,
  languages   String,
  facts_json  String,
  updated_at  UInt64
) ENGINE = ReplacingMergeTree(updated_at)
ORDER BY (id);
```

### Live Event Telemetry (`cohost_events`)
```sql
CREATE TABLE IF NOT EXISTS cohost_events (
  ts         UInt64,
  session    String,
  product_id String,
  label_id   String,
  label      String,
  kind       LowCardinality(String),
  viewer     String,
  language   LowCardinality(String),
  blocked    UInt8
) ENGINE = MergeTree
ORDER BY (product_id, ts);
```

---

## 8. Keyboard Shortcuts (Hotkeys)

Press **`?`** anywhere in Co-Host (or click **Hotkeys** in the left rail) to view the interactive shortcut overlay:

| Key | Action |
|---|---|
| **`1` – `9`** | Pin product #1–#9 from the Show Tray |
| **`Space`** | Toggle F13 SVG overlay on/off stream |
| **`Enter`** | Show current drafted answer on stream |
| **`A`** | Replay Animated SVG Build draw-on effect |
| **`M`** | Toggle interactive Move SVG Parts mode |
| **`T`** | Start / stop 30-second Audio Description tour |
| **`Esc`** | Hide overlay or close open drawer/modal |
| **`?`** | Open / close Keyboard Shortcuts modal |

---

## 9. API Summary

| Method & Path | Handler | Purpose |
|---|---|---|
| `GET /api/health` | `server.ts` | Liveness check (`{ ok: true, app: 'Co-Host' }`) |
| `GET /obs/overlay` | `src/server/obsRelayService.ts` | Transparent built-in OBS Browser Source HTML (`9:16` / `16:9`) |
| `GET /api/obs/stream` | `src/server/obsRelayService.ts` | Real-time SSE broadcast stream for OBS Browser Source |
| `GET / POST /api/obs/state` | `src/server/obsRelayService.ts` | Read / publish live overlay state |
| `POST /api/gemini/curate-f13-prompt` | `src/server/f13PromptCurator.ts` | Frontier Gemini Prompt Curator for F13 Espresso |
| `POST /api/gemini/chat-evaluate` | `src/server/chatEvaluateAgent.ts` | Single-pass guard + scene-graph Q&A |
| `POST /api/gemini/camera-watch` | `src/server/cameraWatchAgent.ts` | 768×768 webcam product & part recognition |
| `POST /api/gemini/web-answer` | `src/server/geminiRoutes.ts` | Synthesizes Tavily results with verified domain citation |
| `POST /api/gemini/audio-description` | `src/server/geminiRoutes.ts` | Top-to-bottom 30-second accessible product tour |
| `GET /api/partners/status` | `src/server/partnerRoutes.ts` | Live 6-partner health probes (Gemini, F13, Tavily, Gradium, ClickHouse, Aikido) |
| `GET /api/partners/f13/health` | `src/server/f13EspressoService.ts` | Direct F13 Espresso `/v1/models` health probe |
| `POST /api/partners/f13/draw` | `src/server/f13EspressoService.ts` | F13 Espresso vector drawing (text/image, 55 languages, `photo: true`) |
| `GET / POST /api/partners/inventory` | `src/server/clickhouseService.ts` | ClickHouse `cohost_products` inventory fetch & upsert |
| `GET /api/partners/search?q=...` | `src/server/tavilyService.ts` | Server-side Tavily web spec search |
| `POST /api/partners/event` & `GET /stats` | `src/server/clickhouseService.ts` | ClickHouse `cohost_events` write & top-10 query |
| `GET /api/partners/clickhouse-overview` | `src/server/clickhouseService.ts` | Live ClickHouse schemas, inventory rows & recent telemetry |
| `POST /api/partners/tts` | `src/server/gradiumTts.ts` | Gradium REST TTS WAV synthesis (`audio/wav`) |
| `GET /api/partners/security/audit` & `POST /scan` | `src/server/aikidoScanner.ts` | Live Aikido SAST + SCA lockfile audit & interactive SVG/file scanner |

---

## 10. Repository Structure

```text
├── server.ts                            # Express + Vite server entry point (port 3000)
├── package-lock.json                    # Committed npm lockfile for Aikido JavaScript SCA
├── index.html                           # Fonts (Bricolage Grotesque, Public Sans, JetBrains Mono)
├── Design.md                            # Living architecture & feature design document
├── SECURITY.md                          # Aikido security controls & threat model
├── src/
│   ├── App.tsx                          # Root 4-screen studio orchestrator, theme, hotkeys & sync
│   ├── index.css                        # Tailwind v4 theme, Daylight/Dark glass, animations
│   ├── config/appConfig.ts              # Centralized models, 55 F13 languages, OBS & hotkeys
│   ├── types/cohost.ts                  # Shared TypeScript interfaces
│   ├── server/
│   │   ├── f13EspressoService.ts        # Direct F13 Espresso Cloud API proxy
│   │   ├── f13PromptCurator.ts          # Frontier Gemini Prompt Curator
│   │   ├── obsRelayService.ts           # Built-in OBS Browser Source HTML + SSE relay
│   │   ├── clickhouseService.ts         # ClickHouse cohost_products + cohost_events service
│   │   ├── tavilyService.ts             # Server-side Tavily search
│   │   ├── gradiumTts.ts                # Server-side Gradium REST TTS
│   │   ├── aikidoScanner.ts             # Aikido SAST workspace audit + SVG/file scanner
│   │   ├── geminiRoutes.ts              # /api/gemini/* Express router
│   │   └── partnerRoutes.ts             # /api/partners/* Express router
│   ├── services/
│   │   ├── svgPartInteraction.ts        # Pure interactive SVG part drag/reset math
│   │   ├── svgSanitizer.ts              # Strict SVG allowlist/denylist sanitizer
│   │   ├── sceneGraphBuilder.ts         # Deterministic <text> + leader-line extractor
│   │   ├── chatSecurity.ts              # Prompt-injection & rate-limit guard
│   │   ├── chatQueueLogic.ts            # Duplicate grouping & Auto-publish safety gate
│   │   ├── cameraCoHostLogic.ts         # Multi-frame product & part tracker
│   │   ├── obsWebSocketClient.ts        # OBS Studio WebSocket v5 client
│   │   ├── partnerApiClient.ts          # Server-first partner client with local fallback
│   │   └── voiceService.ts              # Gradium -> fallback sequential audio player
│   ├── components/
│   │   ├── NavRail.tsx                  # Left rail / mobile bottom nav + Theme & Hotkeys
│   │   ├── HotkeysModal.tsx             # Interactive keyboard shortcuts reference modal
│   │   ├── LiveScreen.tsx               # 3-column Broadcast Studio + Show Tray
│   │   ├── StagePreview.tsx             # Hero 9:16/16:9 monitor, Move Parts, Animate, Photo↔Vector
│   │   ├── LiveChatColumn.tsx           # Demo / Paste / YouTube live chat column
│   │   ├── CoHostColumn.tsx             # Assist/Auto composer, Part Chips & Camera Co-Host
│   │   ├── ShowTray.tsx                 # Drag-to-reorder product tray
│   │   ├── ProductsScreen.tsx           # Catalog + ClickHouse Inventory sync
│   │   ├── ProductCard.tsx              # 55-lang F13 generator, Gemini Curator & SKU editor
│   │   ├── AddProductModal.tsx          # New product modal with F13 text/image + Curator
│   │   ├── DashboardScreen.tsx          # 6-partner health strip + ClickHouse 3-tab inspector
│   │   ├── SecurityScreen.tsx           # 6 partner cards + Aikido SAST/SCA live scanner
│   │   └── SetupDrawer.tsx              # Built-in OBS Browser Source & WebSocket v5 setup
│   └── tests/cohostCore.test.ts         # 13 deterministic node:test suites
```

---

## 11. Jury Evaluation & Verification Guide

1. **6-Partner Health Strip**: Open **Dashboard** or the **Setup** drawer to inspect real-time server-side health checks across **Gemini**, **F13 Espresso**, **Tavily**, **Gradium**, **ClickHouse Cloud**, and **Aikido Security**.
2. **Interactive Broadcast Studio (Live Screen)**:
   - Press **`Space`** or click **Show on stream** to display the sanitized F13 backpack overlay.
   - Press **`A`** to replay the **Animated SVG Build** draw-on effect.
   - Press **`M`** (**Move Parts**) to drag any SVG label or shape directly on the canvas, then click **Reset**.
   - Click **Demo** in Live Chat to watch Gemini + Tavily + Gradium + ClickHouse + Aikido handle part questions, web fact-checks, multilingual questions, purchase intents, and blocked prompt-injection attacks.
   - Press **`T`** for a synchronized 30-second **Audio Description** tour.
   - Open `http://localhost:3000/obs/overlay?layout=vertical` in a browser or OBS Browser Source to verify live transparent SSE synchronization.
3. **Products & F13 Curator**: Open **Products** to test the **55-language** F13 Espresso selector, **Curate with Gemini** prompt optimizer, `photo: true` toggle, and **Sync ClickHouse Inventory**.
4. **Automated Tests**:
   ```bash
   npx tsx --test src/tests/cohostCore.test.ts
   ```

---

## 12. Security Architecture (Aikido SAST + SCA)

See [`SECURITY.md`](./SECURITY.md) for the full threat model and Aikido checklist:
- **Committed Lockfile (`package-lock.json`)**: Enables full Aikido JavaScript SCA dependency auditing with zero missing-lockfile warnings.
- **Zero `innerHTML` / `dangerouslySetInnerHTML`**: All SVGs (including the built-in `/obs/overlay` HTML page) are sanitized and mounted via `DOMParser` + `document.importNode`; all viewer text uses `textContent` / React escaping.
- **Server-Only Secret Isolation**: All API keys (`GEMINI_API_KEY`, `ESPRESSO_API_KEY`, `TAVILY_API_KEY`, `GRADIUM_API_KEY`, `CLICKHOUSE_*`) stay strictly inside Express `process.env` and are automatically redacted from logs.
- **Dual Prompt-Injection Defense**: Deterministic regex/URL/length `quickGuard` + Gemini structured safety evaluation.

---

## 13. License

Released under the [MIT License](./LICENSE).
