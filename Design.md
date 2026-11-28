# Co-Host — Architecture & Feature Design

## 1. Overview
**Co-Host** is a live-shopping broadcast studio panel (supporting both **9:16 1080×1920** vertical and **16:9 1920×1080** landscape OBS canvases) for an AI live-shopping co-host. Styled in a **Broadcast Control Room** aesthetic (**Dark Mode by default**: `#0B0D12` canvas, `#12151C` / `#1A1E27` surfaces, frosted glass panels, `#F4F6FA` / `#9AA3B2` ink) with a clean **Light Mode** toggle (`#F6F7F9` canvas, `#FFFFFF` / `#EEF0F4` surfaces), accented with Electric Teal (`#19E3C4`), Amber (`#FFB020`), Coral (`#FF5A6A`), and Indigo (`#5B6CFF`), and typeset in **Inter Tight** (display & wordmark), **DM Sans** (body), and **JetBrains Mono** (tabular telemetry & hotkey key-caps). Integrates **F13 Espresso**, **Gemini**, **Gradium**, **Tavily**, **ClickHouse Cloud**, **OBS Studio (Built-in Browser Source Relay + Virtual Camera + WebSocket v5)**, and **Aikido Security**.

---

## 2. System Architecture

```
Browser (Co-Host Host Panel, Port 3000)
  ├── Express Backend (Port 3000, reads all secrets strictly from process.env)
  │     ├── Built-in OBS Studio Browser Source Relay (`src/server/obsRelayService.ts`)
  │     │     ├── GET  /obs/overlay                -> Transparent OBS Browser Source (1080x1920 & 1920x1080, 3D Tilt/Explode, Build, Card Theme)
  │     │     ├── GET  /api/obs/stream             -> Server-Sent Events (SSE) real-time broadcast push
  │     │     └── GET / POST /api/obs/state        -> Live overlay state (SVG, spotlight, view 3D/scale/theme/build, answer card, moved parts)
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
  │           ├── GET  /api/partners/stats               -> ClickHouse top-10 `SELECT ... FORMAT JSON` (Show Tray Q counts + Dashboard latency)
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

### 3.1 Centralized Configuration, Brand Mark, Typography & Structured Logging
- **`src/components/CoHostLogo.tsx`**: Custom SVG brand mark featuring two overlapping speech bubbles forming a play triangle.
- **`src/config/appConfig.ts`**: Centralizes Gemini model (`gemini-4-hydrogen`), F13 Espresso Cloud config (`model: 'espresso'`, `baseUrl`, all **55 official F13 language codes** `F13_ALL_LANGUAGES`, 300s timeout), built-in OBS Browser Source relay (`builtInPath: '/obs/overlay'`, `docsUrl: 'https://obsproject.com/browser-source'`), Dark Mode default (`defaultTheme: 'dark'`), full Part B §6 keyboard shortcut catalog (`Arrows`, `Shift+Arrows`, `+`/`−`, `3`, `I`/`J`/`K`/`L`, `B`, `T`, `R`, `Space`, `1–9`, `Enter`, `Esc`, `?`), state debounce (`200 ms`), 8s answer card auto-hide, 3s Auto-publish / 2s Auto-pin countdowns, 768×768 JPEG camera capture, and Demo Chat script.
- **`src/index.css` & `index.html`**: Loads **Inter Tight**, **DM Sans**, and **JetBrains Mono**; configures Tailwind v4 `@custom-variant dark (&:where(.dark, .dark *));`; defines Stitch dark/light glass tokens, `.cohost-3d-stage` & `.cohost-3d-explode` 3D layer depth transforms, `.cohost-wave-bar` live voice equalizer animation, `.cohost-kbd` hotkey key-caps, and progressive `.cohost-svg-animate-build` stroke draw-on animation.
- **`src/utils/logger.ts`**: Info-level logging (`logFunctionCall` and `logGenAiCall`) stripping `inlineData`, base64 images, oversized SVGs, and redacting secrets/passwords.

### 3.2 Pure Logic & Server Partner Modules (Unit-Tested via `node:test`)
- **`src/server/f13EspressoService.ts`**: Server-side F13 Espresso Cloud proxy supporting text-only prompts, multimodal image input (`imageDataUrl` ≤ 5 MB), all 55 official F13 languages, `labels: boolean`, `photo: true`, automatic retry on `502`/`504`, and `Retry-After` handling on `429`.
- **`src/server/f13PromptCurator.ts`**: Frontier Gemini Prompt Curator transforming short seller descriptions, bullet facts, or product photos into clean, print-ready F13 Espresso SVG prompts with suggested diagram `kind` and part labels.
- **`src/server/obsRelayService.ts`**: Built-in transparent OBS Studio Browser Source relay (`/obs/overlay` + `/api/obs/stream` SSE + `/api/obs/state`) supporting `view` (`scale`, `mode` flat/tilt/explode, `rx`, `ry`, `theme`, `build`), rendered strictly via `DOMParser` + `document.importNode` + `textContent` (zero `innerHTML` for Aikido compliance).
- **`src/server/clickhouseService.ts`**: Manages both **`cohost_products`** (`ReplacingMergeTree(updated_at) ORDER BY (id)`) for structured live-shopping product inventory and **`cohost_events`** (`MergeTree ORDER BY (product_id, ts)`) for viewer Q&A / spotlight / blocked analytics.
- **`src/services/svgPartInteraction.ts`**: Pure viewBox coordinate transform math enabling hosts to drag and reposition individual `<text>` labels and `<g>` / shape parts directly inside live F13 SVGs.
- **`src/services/chatQueueLogic.ts` & `src/services/cameraCoHostLogic.ts`**: Duplicate question grouping (`×N`), Auto-publish safety gating, and 3-frame product switch / 2-frame part spotlight tracking.
- **`src/services/svgSanitizer.ts` & `src/services/sceneGraphBuilder.ts`**: Strict SVG allowlist/denylist sanitizer and deterministic multi-line label + leader-line anchor extraction.
- **`src/services/obsWebSocketClient.ts`**: Direct `obs-websocket-js` v5 client with `sessionStorage`-only password handling.

### 3.3 Screens & Interactive Components
1. **Navigation (`src/components/NavRail.tsx`) & Hotkeys (`src/components/HotkeysModal.tsx`)**: Slim dark/light left rail (desktop) / bottom tab bar (mobile) with `<CoHostLogo />`, **Live**, **Products**, **Dashboard**, **Credits**, **Dark / Light Theme Toggle**, **Hotkeys (`?`)**, and **Setup** drawer trigger.
2. **Live Studio (`src/components/LiveScreen.tsx`)**:
   - **Live Chat Column (`src/components/LiveChatColumn.tsx`)**: `Demo` / `Paste` / `YouTube` adapters, `All` / `Questions` / `Blocked` tabs, Stitch role colors (Indigo mod / Teal buyer / Amber VIP), `×N` grouping, and an always-visible bottom quick viewer question input bar.
   - **Stage Preview (`src/components/StagePreview.tsx`, Center Hero)**: `StageDashboardHeader` with `CoHostLogo` and floating `Sign in · Account` popover, `9:16` / `16:9` toggle, webcam / OBS Virtual Camera or studio canvas, **OBS Relay** live `/obs/overlay` iframe preview toggle, **Move Parts** & **Animate (`B`)**, interactive draggable/resizable SVG overlay with **3D Flat / Tilt / Explode (`3`)** and `I`/`J`/`K`/`L` tilt angles, **2-second `"Powered by <Partner>"` micro-tag**, pulsing `#19E3C4` spotlight ring, Indigo `seller info` / Amber `verified · source` Answer Card, collapsible Pinned Product bar, and Floating Bottom View Toolbar (`Flat | Tilt | Explode`, `− 100% +`, `Build [B]`, `Card [T]`, `Reset [R]`).
   - **Co-Host Column (`src/components/CoHostColumn.tsx`)**: `Off | Assist | Auto` switch with circular SVG 3-second cancel countdown ring, Answer Composer (`Gemini · XX%`, **Show on stream ⏎**, **Edit**, **Speak**, **Skip**), Scene-Graph **Part Chips**, and tabbed Studio Tools:
     - **Voice**: 6-language picker (`EN`/`DE`/`TR`/`AR`/`FR`/`ES`), custom voice description text input + **Speak Live** (Gradium TTS) with animated equalizer bars, and **30s Tour** Accessibility Audio Description.
     - **Scrape → SVG**: 1-click **Tavily Web Scrape → Gemini Prompt Curator → F13 SVG** pipeline with verified source citations.
     - **Camera AI**: 1-FPS Gemini vision watcher for auto product switching & part spotlighting.
   - **Show Tray (`src/components/ShowTray.tsx`)**: Drag-to-reorder product cards with SVG thumbnails, live ClickHouse `N Q` count, **Pin**, desktop hotkey strip (`1–9 Pin`, `3 3D`, `B Build`, `T Card`, `Space Overlay`, `? Keys`), and **+ Add product** modal.
3. **Products (`src/components/ProductsScreen.tsx` & `src/components/ProductCard.tsx`)**: Catalog & inventory manager with SKU/stock/category editing, **Sync ClickHouse Inventory**, 55-language F13 Espresso generator, **Curate with Gemini**, animated SVG replay, and SVG file upload.
4. **Dashboard (`src/components/DashboardScreen.tsx`)**: 6-Partner Live Health Strip, measured ClickHouse `query X ms` badge, 4 KPIs, Top SVG parts chart, F13 vector chart generator, and 3-tab ClickHouse Inspector.
5. **Credits & Security (`src/components/SecurityScreen.tsx`)**: 6 Technology Partner cards, live Aikido SAST workspace audit (`0` findings), **`package-lock.json` SCA Lockfile Verified** badge, interactive File & SVG threat scanner, and `"Built at Big Berlin Hack 2026"` footer.
6. **OBS Setup Drawer (`src/components/SetupDrawer.tsx`)**: Built-in OBS Browser Source URL (`/obs/overlay?layout=vertical` & `landscape`), copyable transparent CSS snippet, OBS WebSocket v5 controls, optional local `:8013` mirror URL, and 6-partner status grid.

---

## 4. Automated Verification
- **Unit Tests (`src/tests/cohostCore.test.ts`)**: 13 suites passing via `npx --yes tsx --test src/tests/cohostCore.test.ts`.
- **Aikido SAST + SCA Security Audit**: `GET /api/partners/security/audit` scans all workspace files with `0` findings and verifies committed `/package-lock.json` for JavaScript SCA dependency scanning.
