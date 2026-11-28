# Co-Host — Architecture & Feature Design

## 1. Overview
**Co-Host** is the smart broadcast host panel for an AI live-shopping co-host running alongside OBS Studio. When a seller holds up a product on stream, an F13 Espresso labelled vector drawing appears as a transparent OBS overlay. When a viewer asks about a part, Gemini maps the question to the exact SVG label via a deterministic scene graph, highlights that part in OBS, verifies any unknown spec via Tavily web search, speaks the answer via Gradium (with browser voice fallback), and records every interaction in ClickHouse.

---

## 2. System Architecture

```
Browser (Co-Host Host Panel, Port 3000)
  ├── Local Server (Configurable in Settings, default http://localhost:8013)
  │     ├── POST /api/draw       -> F13 Espresso (photo -> labelled SVG, dashboard bar chart)
  │     ├── GET  /api/cache      -> Saved F13 drawings library
  │     ├── GET  /api/cache/{id} -> Retrieve cached SVG
  │     ├── POST /api/state      -> Syncs live overlay to OBS Browser Source (/web/overlay.html)
  │     └── Fallback endpoints   -> /api/search, /api/event, /api/stats, /api/tts if not in AI Studio secrets
  │
  └── Express Backend (Port 3000, reads AI Studio secrets strictly from process.env)
        ├── /api/gemini/* (GEMINI_API_KEY)
        │     ├── POST /api/gemini/guard             -> Chat safety & intent classifier
        │     ├── POST /api/gemini/answer            -> Scene-graph-grounded Q&A (<= 20 words)
        │     ├── POST /api/gemini/web-answer        -> Tavily-grounded answer + cited source domain
        │     ├── POST /api/gemini/audio-description -> 30-second top-to-bottom accessible product tour
        │     └── POST /api/gemini/recognize         -> Auto Co-Host webcam product recognition
        └── /api/partners/* (TAVILY_API_KEY, GRADIUM_API_KEY, CLICKHOUSE_URL/USER/PASSWORD/API_KEY)
              ├── GET  /api/partners/status          -> Harmless live checks for Settings Partner Status Row
              ├── GET  /api/partners/search?q=...    -> Tavily HTTPS search (`https://api.tavily.com/search`)
              ├── POST /api/partners/event           -> ClickHouse `INSERT INTO cohost_events FORMAT JSONEachRow`
              ├── GET  /api/partners/stats           -> ClickHouse top-10 `SELECT ... FORMAT JSON` (memory fallback)
              └── POST /api/partners/tts             -> Gradium REST TTS (`https://api.gradium.ai/api/speech/tts`, browser fallback)
```

---

## 3. Core Features & Modules

### 3.1 Centralized Configuration & Structured Logging
- **`src/config/appConfig.ts`**: Centralizes Gemini model ID (`gemini-4-hydrogen`), Gradium REST TTS endpoint and default voice ID, default local server URL (`http://localhost:8013`), F13 300s timeout and 502/504 retry settings, 6 languages (`en, de, tr, ar, fr, es`), security caps (300 chars, 3s viewer rate limit, 5 MB photo cap), Auto Co-Host parameters (2s interval, 0.75 confidence, 2 consecutive readings), Demo Chat 5-message script, and partner credits.
- **`src/utils/logger.ts`**: Info-level logging (`logFunctionCall` and `logGenAiCall`) for every function call and GenAI invocation, automatically stripping `inlineData`, base64 data URLs, oversized SVG blobs, and redacting secrets/passwords/tokens.

### 3.2 Server-Side Partner Integrations (`src/server/*` & `src/services/partnerApiClient.ts`)
- **`src/server/tavilyService.ts`**: Calls `https://api.tavily.com/search` server-side with `Authorization: Bearer <TAVILY_API_KEY>`, returning `[{ title, url, content }]`.
- **`src/server/clickhouseService.ts`**: Whitelists the 9 `cohost_events` columns (`cleanAnalyticsEvent`), inserts via HTTPS Basic auth (`INSERT INTO cohost_events FORMAT JSONEachRow`, supporting `CLICKHOUSE_URL`/`CLICKHOUSE_HOST` and `CLICKHOUSE_PASSWORD`/`CLICKHOUSE_API_KEY`), queries top-10 parts (`docs/CLICKHOUSE.md` query), and falls back gracefully to server memory if `CLICKHOUSE_URL` is unset.
- **`src/server/gradiumTts.ts`**: Calls Gradium's official REST Text-to-Speech API (`POST https://api.gradium.ai/api/speech/tts` with `x-api-key: <GRADIUM_API_KEY>`, `output_format: "wav"`, `only_audio: true`), with a cached harmless health probe and automatic fallback to local `/api/tts` or `window.speechSynthesis`.
- **`src/server/partnerRoutes.ts`**: Exposes `/api/partners/*` including `GET /api/partners/status` for harmless live checks.
- **`src/services/partnerApiClient.ts`**: Unified browser client calling `/api/partners/*` first (AI Studio secrets) and falling back to the local laptop server (`http://localhost:8013/api/*`) when a secret is not configured in AI Studio.

### 3.3 Deterministic Scene Graph (Code, Never AI)
- **`src/services/svgSanitizer.ts`**: Strips `<script>`, `<foreignObject>`, `<iframe>`, `<object>`, `<embed>`, `<a>`, `on*` event attributes, `javascript:` / `vbscript:` / `data:text/html` URLs, and external `href` attributes before mounting any SVG.
- **`src/services/sceneGraphBuilder.ts`**: Extracts `{ labels: [{ id, text, bbox%, anchor%, viaLine, isTitle, isNumber }] }` directly from rendered SVG `<text>` and leader lines (`<line>`, short `<path>`, `<polyline>`), merging vertically stacked multi-line labels (`"Laptop"` + `"pocket"` -> `"Laptop pocket"`). `sceneForAI()` strips DOM metadata and numeric labels so Gemini receives ONLY compact JSON + seller facts, never raw SVG.

### 3.4 Screens
1. **LIVE (`src/components/LiveScreen.tsx`)**
   - Product switcher, prominent **Show overlay** / **Hide overlay** controls, and live OBS overlay state indicator.
   - **Overlay Preview & Part Chips (`src/components/OverlayPreview.tsx`)**: Displays sanitized F13 drawing with pulsing spotlight ring, radial mask, live answer card preview (`verified · domain` or `seller info`), and clickable part chips that immediately highlight parts in OBS and log `kind: 'highlight'` events.
   - **Chat Console & Activity Log (`src/components/ChatConsole.tsx`)**: Viewer handle, message box capped at 300 characters, language selector, Send button, and **Demo chat** (runs 5 scripted scenarios every 6s: part question, web-search question, Turkish question, buy intent, and prompt-injection attack). Activity log shows newest events first, highlighting blocked attacks in clear red alert rows.
   - **Audio Description**: Generates a 30-second top-to-bottom tour via Gemini, highlights each part via `/api/state`, speaks each sentence via Gradium (or `speechSynthesis`), and waits for audio playback to finish before advancing.
   - **Auto Co-Host (`src/components/AutoCohostPanel.tsx`)**: Optional toggle with camera picker (preferring `"OBS Virtual Camera"`), live preview, 2-second frame capture sent to `/api/gemini/recognize`, switching the shown product only after **2 consecutive readings > 0.75**.
2. **PRODUCTS (`src/components/ProductsScreen.tsx` & `src/components/ProductCard.tsx`)**
   - Seeded in `localStorage` with **Leather backpack (€129)** (including the bundled F13 sample backpack SVG), **Wireless headphones (€89)**, and **Espresso machine (€249)**, each with 5 seller facts and a buy link.
   - Supports editing name/price/buy link/facts, uploading product photos (<= 5 MB), calling **Make overlay** (`/api/draw` with `labels: true` and language `en/de/tr/ar/fr/es`, up to 300s progress timer), picking from **Use saved drawing** (`/api/cache`), or uploading a local `.svg`.
3. **DASHBOARD (`src/components/DashboardScreen.tsx`)**
   - Polls ClickHouse (`/api/partners/stats` -> local server `/api/stats` -> in-memory fallback) every 3 seconds and renders tabular horizontal bars of most-asked parts alongside session event counters.
   - **Draw with F13**: Sends `"bar chart of the parts viewers asked about most: <label n, ...>"` to `/api/draw` and displays the sanitized F13 SVG chart.
4. **CREDITS (`src/components/CreditsScreen.tsx`)**
   - Lists all 6 hackathon partners (**F13**, **Gemini**, **Gradium**, **Tavily**, **ClickHouse**, **Aikido**) with one-line descriptions of their load-bearing role in Co-Host plus the Aikido security verification checklist.
5. **SETTINGS (`src/components/SettingsModal.tsx`)**
   - Displays a compact live **Partner Status Row** (`Gemini ✓/✗, F13 ✓/✗, Tavily ✓/✗, Gradium ✓/✗ (browser voice), ClickHouse ✓/✗ (memory)`) verified via harmless probes without exposing any secret values.
   - Configures the local server base URL (default `http://localhost:8013`), verifies connectivity via `GET /api/state`, and toggles Light / Dark studio theme.

---

## 4. Security Architecture (Aikido Prize)
- **Untrusted SVG Defense**: Strict allowlist/denylist sanitizer (`src/services/svgSanitizer.ts`) removes executable elements, event attributes, and non-fragment links.
- **Zero `innerHTML` for Chat/Answers**: All untrusted text is rendered via React text bindings (`textContent` semantics). Buy links are displayed as plain text, never clickable anchors in the overlay.
- **Abuse Controls (`src/services/chatSecurity.ts`)**: 300-char message cap, control-character stripping, 1-message-per-3-seconds per-viewer rate limit, and `http:` / `https:` URL validation on the Settings server URL.
- **Dual Prompt-Injection Guard**: Local regex `quickGuard` + server-side Gemini `GUARD` JSON classifier block rule overrides, price tampering, insults, and external links; blocked messages are never answered and are logged with `kind: 'blocked', blocked: true`.
- **Grounded Output Validation (`src/services/responseValidators.ts`)**: Every `labelText` returned by Gemini is validated against exact SVG scene-graph labels; every `sourceDomain` is verified against actual Tavily result URLs; every recognized `productName` is verified against the product catalog.
- **Strict Secret Isolation**: `GEMINI_API_KEY`, `TAVILY_API_KEY`, `GRADIUM_API_KEY`, and `CLICKHOUSE_*` are read ONLY on the Express server via `process.env` — never shipped to the browser, never printed to logs, and never displayed in UI.

---

## 5. Verification & Automated Testing
- **Unit Tests (`src/tests/cohostCore.test.ts`)**: Executed via `npx --yes tsx --test src/tests/cohostCore.test.ts`, verifying SVG sanitization, multi-line scene graph extraction, leader-line anchor resolution, chat security/rate limiting, Gemini output validators, Auto Co-Host 2-reading streak logic, ClickHouse event schema whitelisting, and explicit Gradium fallback behavior.
