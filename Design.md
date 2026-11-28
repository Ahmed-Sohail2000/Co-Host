# Co-Host — Architecture & Feature Design

## 1. Overview
**Co-Host** is a live-shopping broadcast studio panel (supporting both **9:16 1080×1920** vertical and **16:9 1920×1080** landscape OBS canvases) for an AI live-shopping co-host. Styled by default in **Daylight Light Mode** (`#F6F8FB` studio canvas, crisp `#FFFFFF` frosted glass panels, `#0F172A` slate ink, electric teal `#0D9488` / `#19E3C4` spotlight accents, amber `#D97706` / `#FFB020` verified-source badges, crimson `#E11D48` LIVE/blocked indicators) with an instant **Studio Dark Mode** toggle, and typeset in **Bricolage Grotesque** (display), **Public Sans** (body), and **JetBrains Mono** (tabular telemetry & hotkeys), it integrates **F13 Espresso**, **Gemini**, **Gradium**, **Tavily**, **ClickHouse Cloud**, **OBS Studio (Built-in Browser Source Relay + Virtual Camera + WebSocket v5)**, and **Aikido Security**.

---

## 2. System Architecture

```
Browser (Co-Host Host Panel, Port 3000)
  ├── Express Backend (Port 3000, reads all secrets strictly from process.env)
  │     ├── Built-in OBS Studio Browser Source Relay (`src/server/obsRelayService.ts`)
  │     │     ├── GET  /obs/overlay                -> Transparent OBS Browser Source (1080x1920 & 1920x1080, window.obsstudio aware)
  │     │     ├── GET  /api/obs/stream             -> Server-Sent Events (SSE) real-time broadcast push
  │     │     └── GET / POST /api/obs/state        -> Live overlay state (SVG, spotlight, animated build, answer card, moved parts)
  │     │
  │     ├── /api/gemini/* (GEMINI_API_KEY, gemini-4-hydrogen)
  │     │     ├── POST /api/gemini/curate-f13-prompt -> Frontier Gemini Prompt Curator (idea / facts / photo -> F13 Espresso prompt)
  │     │     ├── POST /api/gemini/chat-evaluate     -> Single-pass guard + question detection + <=140-char grounded answer
  │     │     ├── POST /api/gemini/camera-watch      -> 768x768 JPEG (<= 1 FPS) catalog & scene-graph part watcher
  │     │     ├── POST /api/gemini/guard             -> Chat safety & intent classifier
  │     │     ├── POST /api/gemini/tool-route        -> Function Calling router (f13_draw_diagram | highlight_product_part | search_product_specs)
  │     │     ├── POST /api/gemini/explain-label     -> Selected SVG label + product facts -> spoken Gradium explanation
  │     │     ├── POST /api/gemini/web-answer        -> Tavily-grounded answer + cited source domain
  │     │     └── POST /api/gemini/audio-description -> 30-second top-to-bottom accessible product tour
  │     │
  │     └── /api/partners/* (ESPRESSO_API_KEY, TAVILY_API_KEY, GRADIUM_API_KEY, CLICKHOUSE_*, YOUTUBE_API_KEY)
  │           ├── GET  /api/partners/status              -> Live 6-partner health check row (Gemini, F13, Tavily, Gradium, ClickHouse, Aikido)
  │           ├── GET  /api/partners/f13/health          -> Direct F13 Espresso Cloud `/v1/models` health probe
  │           ├── POST /api/partners/f13/draw            -> Direct F13 Espresso Cloud API (text/image, 55 languages, photo:true, 300s timeout, retry)
  │           ├── GET / POST /api/partners/inventory     -> ClickHouse `cohost_products` ReplacingMergeTree inventory read/upsert
  │           ├── GET  /api/partners/youtube-chat        -> YouTube Live Chat API (`liveChatMessages.list`, server-side YOUTUBE_API_KEY)
  │           ├── GET  /api/partners/search?q=...        -> Tavily HTTPS web fact-checking (`https://api.tavily.com/search`)
  │           ├── POST /api/partners/event               -> ClickHouse `INSERT INTO cohost_events FORMAT JSONEachRow`
  │           ├── GET  /api/partners/stats               -> ClickHouse top-10 `SELECT ... FORMAT JSON` (Show Tray Q counts + Dashboard)
  │           ├── GET  /api/partners/clickhouse-overview -> ClickHouse `cohost_events` + `cohost_products` schemas, counts & live rows
  │           ├── POST /api/partners/tts                 -> Gradium REST TTS (`https://api.gradium.ai/api/speech/tts`, browser fallback)
  │           ├── GET  /api/partners/security/audit      -> Aikido live workspace SAST + SCA lockfile audit (0 findings)
  │           └── POST /api/partners/security/scan       -> Aikido deterministic file / SVG threat scanner + sanitized preview
  │
  ├── Optional Local F13 / OBS Mirror (Configurable in Setup Drawer, default http://127.0.0.1:8013)
  │     └── Fallback for POST /api/draw, GET /api/cache, and POST /api/state when ESPRESSO_API_KEY is unset
  │
  └── OBS Studio WebSocket v5 (Optional, direct browser ws://127.0.0.1:4455 via obs-websocket-js)
        ├── Password stored strictly in sessionStorage (never localStorage or server)
        ├── GetSceneList / SetCurrentProgramScene -> Live Scene Switcher
        └── GetSceneItemList / SetSceneItemEnabled -> Show/Hide overlay source sync
```

---

## 3. Core Features & Modules

### 3.1 Centralized Configuration, Typography & Structured Logging
- **`src/config/appConfig.ts`**: Centralizes Gemini model (`gemini-4-hydrogen`), F13 Espresso Cloud config (`model: 'espresso'`, `baseUrl`, all **55 official F13 language codes** `F13_ALL_LANGUAGES`, 300s timeout), built-in OBS Browser Source relay (`builtInPath: '/obs/overlay'`, `docsUrl: 'https://obsproject.com/browser-source'`, transparent CSS), Daylight Light Mode default (`defaultTheme: 'light'`), keyboard shortcut catalog (`hotkeys`), state debounce (`200 ms`), 8s answer card auto-hide, 3s Auto-publish / 2s Auto-pin countdowns, 768×768 JPEG camera capture, and Demo Chat script.
- **`src/index.css` & `index.html`**: Loads **Bricolage Grotesque**, **Public Sans**, and **JetBrains Mono**; configures Tailwind v4 `@custom-variant dark (&:where(.dark, .dark *));`; defines Daylight `.cohost-glass`, broadcast-safe `.cohost-stage-glass` (always dark over live video), spring `.cohost-card-lift` / `.cohost-panel-enter` transitions, progressive `.cohost-svg-animate-build` stroke draw-on animation, and `.cohost-svg-move-mode` interactive part cursors.
- **`src/utils/logger.ts`**: Info-level logging (`logFunctionCall` and `logGenAiCall`) stripping `inlineData`, base64 images, oversized SVGs, and redacting secrets/passwords.

### 3.2 Pure Logic & Server Partner Modules (Unit-Tested via `node:test`)
- **`src/server/f13EspressoService.ts`**: Server-side F13 Espresso Cloud proxy supporting text-only prompts, multimodal image input (`imageDataUrl` ≤ 5 MB), all 55 official F13 languages, `labels: boolean`, `photo: true` (1:1 aligned raster PNG for Photo ↔ Vector cross-fade), automatic retry on `502`/`504`, and `Retry-After` handling on `429`.
- **`src/server/f13PromptCurator.ts`**: Frontier Gemini Prompt Curator transforming short seller descriptions, bullet facts, or product photos into clean, print-ready F13 Espresso SVG prompts with suggested diagram `kind` and part labels.
- **`src/server/obsRelayService.ts`**: Built-in transparent OBS Studio Browser Source relay (`/obs/overlay` + `/api/obs/stream` SSE + `/api/obs/state`) rendered strictly via `DOMParser` + `document.importNode` + `textContent` (zero `innerHTML` for Aikido compliance).
- **`src/server/clickhouseService.ts`**: Manages both **`cohost_products`** (`ReplacingMergeTree(updated_at) ORDER BY (id)`) for structured live-shopping product inventory (`sku`, `price`, `stock_qty`, `category`, `languages`, `facts_json`) and **`cohost_events`** (`MergeTree ORDER BY (product_id, ts)`) for viewer Q&A / spotlight / blocked analytics.
- **`src/services/svgPartInteraction.ts`**: Pure viewBox coordinate transform math (`screenDeltaToSvgDelta`, `parseTranslateOffset`, `formatTranslateOffset`, `findMovableSvgTarget`, `resetSvgPartOffsets`) enabling hosts to drag and reposition individual `<text>` labels and `<g>` / shape parts directly inside live F13 SVGs.
- **`src/services/chatQueueLogic.ts` & `src/services/cameraCoHostLogic.ts`**: Duplicate question grouping (`×N`), Auto-publish safety gating, and 3-frame product switch / 2-frame part spotlight tracking.
- **`src/services/svgSanitizer.ts` & `src/services/sceneGraphBuilder.ts`**: Strict SVG allowlist/denylist sanitizer and deterministic multi-line label + leader-line anchor extraction.
- **`src/services/obsWebSocketClient.ts`**: Direct `obs-websocket-js` v5 client with `sessionStorage`-only password handling.

### 3.3 Screens & Interactive Components
1. **Navigation (`src/components/NavRail.tsx`) & Hotkeys (`src/components/HotkeysModal.tsx`)**: Daylight glass left rail (desktop) / bottom tab bar (mobile) switching between **Live**, **Products**, **Dashboard**, and **Credits**, plus a **Light / Dark Theme Toggle**, **Hotkeys (`?`)** modal (`1–9`, `Space`, `Enter`, `A`, `M`, `T`, `Esc`, `?`), and **Setup** drawer trigger.
2. **Live Studio (`src/components/LiveScreen.tsx`)**:
   - **Live Chat Column (`src/components/LiveChatColumn.tsx`)**: `Demo` / `Paste` / `YouTube` adapters, `All` / `Questions` / `Blocked` tabs, role badges, `×N` grouping, click-to-load composer.
   - **Stage Preview (`src/components/StagePreview.tsx`, Center Hero)**: `9:16` / `16:9` toggle, webcam / OBS Virtual Camera or studio canvas, **OBS Relay** live `/obs/overlay` iframe preview toggle, **Move Parts (`M`)** drag-to-reposition individual SVG parts/labels + **Reset**, **Animate (`A`)** progressive stroke draw-on replay, **Photo ↔ Vector cross-fade slider** (when `photo: true` raster is present), pulsing `#19E3C4` spotlight ring, Answer Card, Pinned Product bar, and `OBS: live` indicator.
   - **Co-Host Column (`src/components/CoHostColumn.tsx`)**: `Off | Assist | Auto` switch, Answer Composer (**Show on stream**, **Edit**, **Speak**, **Skip**, **Tavily**, **30s Tour**), Scene-Graph **Part Chips**, and **Camera Co-Host**.
   - **Show Tray (`src/components/ShowTray.tsx`)**: Drag-to-reorder product cards with SVG thumbnails, live ClickHouse `N Q` count, **Pin**, and **+ Add product** modal (`src/components/AddProductModal.tsx`) supporting text/image F13 drawing, 55 languages, `photo: true`, SKU/stock, and Gemini Prompt Curation.
3. **Products (`src/components/ProductsScreen.tsx` & `src/components/ProductCard.tsx`)**: Catalog & inventory manager with SKU/stock/category editing, **Sync ClickHouse Inventory** button, 55-language F13 Espresso generator (text or image, `photo: true`, diagram kind), **Curate with Gemini** prompt optimizer, animated SVG replay, and SVG file upload.
4. **Dashboard (`src/components/DashboardScreen.tsx`)**: 6-Partner Live Health Strip (Gemini, F13, Tavily, Gradium, ClickHouse, Aikido), 4 KPIs, Top SVG parts chart, F13 vector chart generator, and 3-tab ClickHouse Inspector (**Inventory `cohost_products`**, **Schema `cohost_events`**, **Live Rows**).
5. **Credits & Security (`src/components/SecurityScreen.tsx`)**: 6 Technology Partner cards + live Aikido SAST workspace audit (`0` findings) + **`package-lock.json` SCA Lockfile Verified** badge + interactive File & SVG threat scanner.
6. **OBS Setup Drawer (`src/components/SetupDrawer.tsx`)**: Built-in OBS Browser Source URL (`/obs/overlay?layout=vertical` & `landscape`), link to official `https://obsproject.com/browser-source` documentation, copyable transparent CSS snippet, OBS WebSocket v5 controls, optional local `:8013` mirror URL, and 6-partner status grid.

---

## 4. Automated Verification
- **Unit Tests (`src/tests/cohostCore.test.ts`)**: 13 suites passing via `npx --yes tsx --test src/tests/cohostCore.test.ts` (including F13 Espresso 55-language & multimodal payloads, Gemini Prompt Curator normalization, interactive SVG part drag math, and ClickHouse `cohost_products` inventory sanitization).
- **Aikido SAST + SCA Security Audit**: `GET /api/partners/security/audit` scans all workspace files with `0` findings and verifies committed `/package-lock.json` for JavaScript SCA dependency scanning.
