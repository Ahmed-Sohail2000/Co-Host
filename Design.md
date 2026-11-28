# Co-Host — Architecture & Feature Design

## 1. Overview
**Co-Host** is a vertical live-shopping broadcast studio panel (supporting both **9:16 1080×1920** and **16:9 1920×1080** OBS canvases) for an AI live-shopping co-host. Styled with dark-glass panels (`rgba(12,14,20,0.72)` + `backdrop-filter: blur(12px)`, `16px` corners), electric teal `#19E3C4` spotlight/active accents, amber `#FFB020` verified-source badges, and crimson `#FF4D5E` strictly for LIVE and blocked messages, it connects **F13 Espresso**, **Gemini**, **Gradium**, **Tavily**, **ClickHouse Cloud**, **OBS Studio (Browser Source + Virtual Camera + WebSocket v5)**, and **Aikido Security**.

---

## 2. System Architecture

```
Browser (Co-Host Host Panel, Port 3000)
  ├── Local Server (Configurable in Setup Drawer, default http://127.0.0.1:8013)
  │     ├── POST /api/draw       -> F13 Espresso (photo -> labelled SVG, dashboard bar chart)
  │     ├── GET  /api/cache      -> Saved F13 drawings library
  │     ├── GET  /api/cache/{id} -> Retrieve cached SVG (auto-hydrated by product.svgId)
  │     ├── POST /api/state      -> Syncs live overlay to OBS Browser Source (<= 5 req/s debounce)
  │     └── /web/overlay.html    -> Real 1:1 OBS Browser Source overlay iframe
  │
  ├── OBS Studio WebSocket v5 (Optional, direct browser ws://127.0.0.1:4455 via obs-websocket-js)
  │     ├── Password stored strictly in sessionStorage (never localStorage or server)
  │     ├── GetSceneList / SetCurrentProgramScene -> Live Scene Switcher
  │     └── GetSceneItemList / SetSceneItemEnabled -> Show/Hide overlay source sync
  │
  └── Express Backend (Port 3000, reads all secrets strictly from process.env)
        ├── /api/gemini/* (GEMINI_API_KEY)
        │     ├── POST /api/gemini/chat-evaluate     -> Single-pass guard + question detection + <=140-char grounded answer
        │     ├── POST /api/gemini/camera-watch      -> 768x768 JPEG (<= 1 FPS) catalog & scene-graph part watcher
        │     ├── POST /api/gemini/guard             -> Chat safety & intent classifier
        │     ├── POST /api/gemini/tool-route        -> Function Calling router (f13_draw_diagram | highlight_product_part | search_product_specs)
        │     ├── POST /api/gemini/explain-label     -> Selected SVG label + product facts -> spoken Gradium explanation
        │     ├── POST /api/gemini/web-answer        -> Tavily-grounded answer + cited source domain
        │     └── POST /api/gemini/audio-description -> 30-second top-to-bottom accessible product tour
        └── /api/partners/* (TAVILY_API_KEY, GRADIUM_API_KEY, CLICKHOUSE_*, optional YOUTUBE_API_KEY)
              ├── GET  /api/partners/status              -> Live health check row for Setup Drawer
              ├── GET  /api/partners/youtube-chat        -> YouTube Live Chat API (`liveChatMessages.list`, server-side YOUTUBE_API_KEY)
              ├── GET  /api/partners/search?q=...        -> Tavily HTTPS web fact-checking (`https://api.tavily.com/search`)
              ├── POST /api/partners/event               -> ClickHouse `INSERT INTO cohost_events FORMAT JSONEachRow`
              ├── GET  /api/partners/stats               -> ClickHouse top-10 `SELECT ... FORMAT JSON` (powers Show Tray Q counts + Dashboard)
              ├── GET  /api/partners/clickhouse-overview -> ClickHouse `DESCRIBE TABLE cohost_events`, event mix & recent rows
              ├── POST /api/partners/tts                 -> Gradium REST TTS (`https://api.gradium.ai/api/speech/tts`, browser fallback)
              ├── GET  /api/partners/security/audit      -> Aikido live workspace audit (0 secrets, SVG XSS, DOM sinks, server isolation)
              └── POST /api/partners/security/scan       -> Aikido deterministic file / SVG threat scanner + sanitized preview
```

---

## 3. Core Features & Modules

### 3.1 Centralized Configuration & Structured Logging
- **`src/config/appConfig.ts`**: Centralizes Gemini model (`gemini-4-hydrogen`), dark glass color tokens (`#19E3C4`, `#FFB020`, `#FF4D5E`), default local server (`http://127.0.0.1:8013`), OBS WebSocket defaults (`ws://127.0.0.1:4455`), state debounce (`200 ms`), 8s answer card auto-hide, 3s Auto-publish / 2s Auto-pin countdowns, 768×768 JPEG 0.7 camera capture, 3-frame product switch & 2-frame part spotlight thresholds, and Demo Chat script.
- **`src/utils/logger.ts`**: Info-level logging (`logFunctionCall` and `logGenAiCall`) stripping `inlineData`, base64 frames, oversized SVGs, and redacting secrets/passwords.

### 3.2 Pure Logic Modules (Unit-Tested via `node:test`)
- **`src/services/chatQueueLogic.ts`**: Duplicate question grouping (`×N`), 200 in-memory / 50 visible message cap, `all | questions | blocked` filtering, and strict Auto-publish safety gating (`auto` + `safe` + `!needsSeller` + `confidence >= 0.8`).
- **`src/services/cameraCoHostLogic.ts`**: `CameraCoHostTracker` enforcing 3 consecutive frames `>= 0.75` before suggesting a product switch and 2 consecutive stable frames before softly spotlighting `partInView`.
- **`src/services/svgSanitizer.ts`** & **`src/services/sceneGraphBuilder.ts`**: Sanitizes all untrusted SVGs before DOM mounting and extracts deterministic `{ labels: [{ id, text, bbox%, anchor%, viaLine }] }` merging multi-line labels.
- **`src/services/obsWebSocketClient.ts`**: Real `obs-websocket-js` v5 client with `sessionStorage`-only password handling, scene switching, and `SetSceneItemEnabled` toggling.

### 3.3 Screens & Interactive Components
1. **Navigation (`src/components/NavRail.tsx`)**: 76px dark glass left rail on desktop (`>= 1100px`) and 60px fixed bottom tab bar on mobile (`< 1100px`) switching between **Live**, **Products**, **Dashboard**, **Credits**, plus the **Setup** drawer trigger.
2. **Live Studio (`src/components/LiveScreen.tsx`)**:
   - **Live Chat Column (`src/components/LiveChatColumn.tsx`, 320px)**: `Demo` / `Paste` / `YouTube` adapters, `All` / `Questions` / `Blocked` tabs, role color indicators (seller gold, mod blue, first-time buyer teal outline), `×N` duplicate badges, `role="log"`, click-to-load into Composer, hover **Answer / Pin / Ignore**.
   - **Stage Preview (`src/components/StagePreview.tsx`, Center Hero)**: `9:16` vertical (default) / `16:9` landscape toggle, live camera (`getUserMedia` + OBS Virtual Camera selector) or studio demo canvas, real `${SERVER}/web/overlay.html?api=${SERVER}` `<iframe>` when local server is live, draggable F13 SVG overlay with staggered 40ms stroke draw-in, dimming mask + pulsing `#19E3C4` spotlight ring, Answer Card (≤ 2 lines, auto-hides after 8s), Pinned Chat pill, lower-left fading chat overlay, bottom Pinned Product bar (`Show / Hide`, `Buy`), and `OBS: connected / not connected` pill.
   - **Co-Host Column (`src/components/CoHostColumn.tsx`, 360px)**: `Off | Assist | Auto` switch with cancellable 3s countdown, Answer Composer (**Show on stream**, **Edit**, **Speak**, **Skip**, **Tavily**, **30s Tour**), Scene-Graph **Part Chips**, and **Camera Co-Host** panel (768×768 JPEG thumbnail, detected product + confidence bar, `"Looks like you're showing X. Pin it?"`, quiet reconnect indicator, privacy notice).
   - **Show Tray (`src/components/ShowTray.tsx`)**: Horizontal drag-to-reorder product cards with F13 SVG thumbnail, price, live ClickHouse `N Q` count, status badge, **Pin**, **+ Add product** modal (`src/components/AddProductModal.tsx`), keyboard shortcuts (`1–9`, `Space`, `Esc`, `Enter`), and mobile slide-up bottom sheet.
3. **Products (`src/components/ProductsScreen.tsx` & `src/components/ProductCard.tsx`)**: Dark-glass catalog editor, photo upload (≤ 5 MB), multilingual F13 `/api/draw` generator, cached SVG hydration (`GET /api/cache/{id}`), and SVG file upload.
4. **Dashboard (`src/components/DashboardScreen.tsx`)**: Dark-glass ClickHouse Cloud analytics (4 KPIs, Top SVG parts chart, Event mix Donut / F13 SVG chart, `cohost_events` `MergeTree` Schema & Live Rows inspector).
5. **Credits & Security (`src/components/SecurityScreen.tsx`)**: 6 Partner credit cards + live Aikido codebase audit (55 files, 0 findings) + interactive File & SVG threat scanner.
6. **OBS Setup Drawer (`src/components/SetupDrawer.tsx`)** & **Toast Stack (`src/components/ToastStack.tsx`)**: Verified 5-step OBS checklist, OBS WebSocket v5 controls, Partner Status Row, and non-blocking Retry toasts.

---

## 4. Automated Verification
- **Unit Tests (`src/tests/cohostCore.test.ts`)**: 11 suites passing via `npx --yes tsx --test src/tests/cohostCore.test.ts`.
- **Aikido Security Audit**: `GET /api/partners/security/audit` scans all 55 workspace files with 0 findings across Secrets, SVG XSS, DOM Sinks, and Server-Only Secret Isolation.
