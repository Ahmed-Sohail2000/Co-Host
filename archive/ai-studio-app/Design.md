# Co-Host Studio — Architecture & Feature Design

## 1. Overview
**Co-Host Studio** is a broadcast-grade live-shopping studio web application for sellers streaming on vertical **9:16 (1080×1920)** or landscape **16:9 (1920×1080)** platforms (such as Whatnot, YouTube Live, and OBS Studio). While a seller speaks on camera, Co-Host answers viewer chat questions by placing a hero **F13 Espresso** labelled vector drawing + 1:1 aligned studio photo (**F13 Photo Reveal**) on stream, spotlighting the exact product part asked about with an animated `#14B8A6` pointing ring, displaying a short grounded answer card, and speaking the answer live via **Gradium**.

### Design System & Layout Philosophy
- **Aesthetic**: Broadcast control room crossed with a luxury shopping studio — calm, high-contrast, dark by default with an instant Light mode toggle.
- **Colour Tokens** (configured in `src/config.ts` & `src/index.css`):
  - **Dark (default)**: Canvas `#0B0D12`, Surface `#12151C`, Raised `#181C25`, Border `#232836`, Primary Ink `#E8EAF0`, Muted Ink `#8A91A3`.
  - **Light**: Canvas `#F6F7F9`, Surface/Raised `#FFFFFF`, Border `#E4E7EC`, Primary Ink `#0F1218`, Muted Ink `#5B6474`.
  - **Disciplined Accents**:
    - Electric Teal (`#14B8A6`) for primary actions, active states, pointing ring, Drawing ↔ Photo wipe divider, and `.cohost-active-glow` (`0 0 0 1px rgba(20,184,166,0.4), 0 0 24px rgba(20,184,166,0.15)`).
    - Broadcast Red (`#EF4444`) strictly for `LIVE`, recording, and blocked indicators.
    - Warm Amber (`#F5B544`) strictly for the product price and `Buy` highlight.
- **Typography**: `Space Grotesk` (headings, brand wordmark, product name), `Inter` (UI labels, chat, answer cards, interactive SVG pill labels), and `JetBrains Mono` (prices, timers, viewer counts, hotkey key-caps, part numbers).
- **Non-Scrolling 1080p Studio Layout**: Fits cleanly inside `1920×1080` with zero page scrolling (and stays crisp with zero clipped controls at `1280×800`):
  - Full-width `56 px` **TopBar** (`Co-Host Studio` wordmark + LIVE pill / timer / viewer count + Theme toggle + Hotkeys `?` + `OBS Setup` drawer trigger).
  - Left `72 px` **NavRail** (`Live`, `Products`, `Analytics`, `Security`).
  - Three-column Live Workspace (`Chat 300px` | `Stage Hero flex-1` | `Co-Host Controls 340px`).
  - Docked `112 px` horizontal **Show Tray** at the bottom of the Live workspace.

---

## 2. System Architecture & Data Flow

```
Browser — Co-Host Studio (React + Vite SPA, Port 3000)
  ├── Local Persistence
  │     ├── localStorage (`cohost.products.v1`, `cohost.settings.v2`, webcam deviceId & mirror)
  │     ├── sessionStorage (`cohost.obs.ws.password` — never written to localStorage or server)
  │     └── IndexedDB (`cohost-studio-assets` via `src/services/assetCache.ts` — offline F13 SVGs & 1024×1024 photos)
  │
  ├── Express Backend (Port 3000 — all API keys read strictly from process.env)
  │     ├── Built-in OBS Browser Source Relay (`src/server/obsRelayService.ts`)
  │     │     ├── GET  /obs/overlay          -> Transparent OBS Browser Source (9:16 & 16:9, Drawing ↔ Photo wipe, 3D Tilt/Explode, Build, Card Theme)
  │     │     ├── GET  /api/obs/stream       -> Real-time Server-Sent Events (SSE) push to OBS Browser Source
  │     │     └── GET / POST /api/obs/state  -> Live overlay payload (SVG, photoDataUrl, photoBlendPct, spotlight, view 3D/scale/theme/build, answer card)
  │     │
  │     ├── /api/gemini/* (`GEMINI_API_KEY`, `gemini-4-hydrogen`)
  │     │     ├── POST /api/gemini/curate-f13-prompt -> Frontier Gemini Prompt Curator (product facts/photo -> F13 prompt)
  │     │     ├── POST /api/gemini/chat-evaluate     -> Single-pass guard + question detection + <=140-char scene-graph grounded answer
  │     │     ├── POST /api/gemini/camera-watch      -> 768×768 JPEG (<=1 FPS) product & part watcher
  │     │     ├── POST /api/gemini/guard             -> Prompt-injection & safety classifier
  │     │     ├── POST /api/gemini/tool-route        -> Function-calling router (draw / spotlight / web search)
  │     │     ├── POST /api/gemini/explain-label     -> Clicked SVG part -> spoken answer in viewer language
  │     │     ├── POST /api/gemini/web-answer        -> Tavily-grounded answer + cited source domain
  │     │     └── POST /api/gemini/audio-description -> 30-second top-to-bottom accessible product tour
  │     │
  │     └── /api/partners/* (`ESPRESSO_API_KEY`, `TAVILY_API_KEY`, `GRADIUM_API_KEY`, `CLICKHOUSE_*`, `YOUTUBE_API_KEY`)
  │           ├── GET  /api/partners/status              -> 6-partner live status strip
  │           ├── GET  /api/partners/f13/health          -> F13 Espresso Cloud `/v1/models` probe
  │           ├── POST /api/partners/f13/draw            -> F13 Espresso Cloud API (`photo: true`, `labels: true`, 55 languages, 300s timeout, 1× Gemini 422 rephrase retry, 429 1s wait)
  │           ├── GET / POST /api/partners/inventory     -> ClickHouse `cohost_products` inventory read/upsert
  │           ├── GET  /api/partners/youtube-chat        -> YouTube Live Chat API (`liveChatMessages.list`)
  │           ├── GET  /api/partners/search?q=...        -> Tavily live web verification
  │           ├── POST /api/partners/event               -> ClickHouse `cohost_events` analytics insert
  │           ├── GET  /api/partners/stats               -> ClickHouse top-10 stats + measured query latency
  │           ├── GET  /api/partners/clickhouse-overview -> ClickHouse schema, counts & recent rows
  │           ├── POST /api/partners/tts                 -> Gradium REST TTS (`https://api.gradium.ai/api/speech/tts`, browser fallback)
  │           ├── GET  /api/partners/security/audit      -> Aikido SAST + committed `package-lock.json` SCA audit
  │           └── POST /api/partners/security/scan       -> Aikido deterministic SVG/file threat scan + sanitized preview
  │
  ├── Optional Local F13 / OBS Proxy (`http://127.0.0.1:8013` configurable in Setup Drawer)
  │     └── Contract: `POST /api/draw`, `GET /api/cache`, `POST /api/state` (throttled <= 5 req/s)
  │
  └── Optional OBS Studio WebSocket v5 (`ws://127.0.0.1:4455` via `obs-websocket-js`)
        └── Direct browser connection for Scene Switching & Overlay Source visibility sync
```

---

## 3. Feature Modules (One File per Feature)

| Module | Purpose | Partner(s) |
| --- | --- | --- |
| `src/config.ts` | Single source of truth for all models, URLs, timeouts, retries, rate limits, Camera AI cadence/size, Photo Reveal steps, snap presets, 55 F13 languages, hotkeys, theme colours, feature toggles, and `logLevel`. | All |
| `src/logger.ts` | Structured logger (`logFunctionCall`, `logGenAiCall`) honoring `config.ts` `logLevel`, replacing inline images/audio/base64 and >200-char SVGs with short summaries (`[image/jpeg 182 KB]`), redacting secrets/headers, and masking viewer names. | Aikido |
| `src/services/f13Client.ts` | Client proxy for F13 Espresso Cloud & local `:8013` fallback (`photo: true`, `labels: true`, throttled `/api/state` pushes). | F13 Espresso |
| `src/server/f13EspressoService.ts` | Server-side F13 Espresso Cloud client enforcing `photo: true` & `labels: true`, 300s timeout, 429 1s wait, and structured `F13UnsupportedRequestError` (422) for Gemini single-retry rephrasing. | F13 Espresso, Gemini |
| `src/server/f13PromptCurator.ts` | Curates seller descriptions, facts, and product photos into crisp F13 Espresso vector prompts. | Gemini, F13 Espresso |
| `src/services/photoReveal.ts` | Pure math for Drawing ↔ Photo wipe clamping, `P` flip (`0% ↔ 100%`), `[` / `]` ±10% stepping, and `Shift+1..4` F13 product zone snap presets. | F13 Espresso |
| `src/services/assetCache.ts` | IndexedDB persistence (`cohost-studio-assets`) caching large F13 SVGs and 1024×1024 aligned photos offline across reloads. | F13 Espresso |
| `src/services/svgSanitizer.ts` | Strict allowlist/denylist SVG sanitizer stripping `<script>`, `<foreignObject>`, `<iframe>`, `on*` handlers, and `javascript:`/`http:` hrefs. | Aikido |
| `src/services/sceneGraphBuilder.ts` | Parses sanitized F13 SVGs into normalized interactive part labels and leader-line anchor coordinates for the locked overlay layer and `Parts` tab. | F13 Espresso |
| `src/services/svgPartInteraction.ts` | ViewBox coordinate math for moving individual SVG labels/parts directly on stage. | F13 Espresso |
| `src/services/webcamManager.ts` | Reliable webcam lifecycle: never calls `getUserMedia` on mount; requests `1280×720` with automatic fallback, enumerates devices, remembers `deviceId` & preview-only mirror in `localStorage`, maps permission/not-found/in-use errors to friendly messages, and stops all tracks on off/unmount. | Local Camera / OBS Virtual Cam |
| `src/services/sayItSeeIt.ts` | Hold-`V` Web Speech API (`SpeechRecognition`) controller so the seller can speak a product spec live and trigger an instant F13 draw. | F13 Espresso, Gemini |
| `src/services/chatQueueLogic.ts` | Pure queue grouping (`×N`), duplicate merging, viewer rate limiting, and Auto-publish safety gating. | Gemini, Aikido |
| `src/services/cameraCoHostLogic.ts` | 1-FPS frame stabilization (3-frame product switch, 2-frame part spotlight) for Camera AI. | Gemini |
| `src/services/gradiumVoice.ts` | Server-proxied Gradium TTS playback with Web Speech API fallback. | Gradium |
| `src/services/geminiClient.ts` | Typed browser client for `/api/gemini/*` endpoints. | Gemini |
| `src/services/partnerClient.ts` | Typed browser client for Tavily search, ClickHouse inventory/events/stats, YouTube Live chat, and Aikido audits. | Tavily, ClickHouse, Aikido |
| `src/services/obsWebSocketClient.ts` | Direct browser OBS WebSocket v5 controller (`sessionStorage`-only password). | OBS Studio |
| `src/server/obsRelayService.ts` | Built-in transparent OBS Browser Source (`/obs/overlay`) + SSE stream (`/api/obs/stream`) using strict `DOMParser` + `document.importNode` + `textContent` (zero `innerHTML`) and Drawing ↔ Photo `clip-path` wipe. | OBS Studio, F13 Espresso |
| `src/server/clickhouseService.ts` | ClickHouse Cloud `cohost_products` (`ReplacingMergeTree`) and `cohost_events` (`MergeTree`) integration. | ClickHouse |

---

## 4. Screens & Key Workflows

1. **TopBar (`src/components/TopBar.tsx`) & NavRail (`src/components/NavRail.tsx`)**:
   - Full-width `56 px` broadcast bar with `<CoHostLogo />`, **Co-Host Studio**, live status (`LIVE` red pill, mono broadcast timer, viewer count, `Go Live` / `End Stream`), Dark/Light theme toggle, Hotkeys (`?`), and `OBS Setup`.
   - `72 px` left rail switching between **Live**, **Products**, **Analytics**, and **Security**.
2. **Live Studio (`src/components/LiveScreen.tsx`)**:
   - **Live Chat (`src/components/LiveChatColumn.tsx`)**: Avatar initials, subtle teal `Q` badge for product questions, `.cohost-chat-match-glow` highlight on the matched question, `Demo` / `Paste` / `YouTube` adapters, empty state with `Run demo chat` and `+1 message`, and bottom quick question composer.
   - **Stage Hero (`src/components/StagePreview.tsx`)**:
     - Clean **Allow camera** card on first load (or clean studio backdrop fallback) with camera selector & preview-only mirror toggle.
     - **F13 Product Zone**: Frosted-glass card in the lower-right 45% (9:16) or right third (16:9) — never covers the seller's face. Supports drag-to-move, bottom-right corner resize, `Shift+1..4` snap presets, 3D `Flat / Tilt / Explode`, 1.2s stroke build + 60ms staggered label pop-in (`B`), and **F13 Photo Reveal** (`Drawing ↔ Photo` horizontal wipe slider with `#14B8A6` vertical divider, `P` flip, `[` / `]` ±10% step).
     - **Locked Interactive Labels & Pointing Ring**: High-contrast Inter 600 white-on-dark pill labels with `#14B8A6` leader lines and a pulsing `#14B8A6` pointing ring sit permanently on top of both the vector drawing and the aligned 1024×1024 photo.
     - **Non-Clipping Lower-Third Bar**: Product name (`Space Grotesk`), `#F5B544` monospace price, `Buy` pill, and `Hide` control.
     - **Single Grouped Bottom Toolbar**: `[Camera]` | `[View: Flat / Tilt / Explode]` | `[Size]` | `[Effects: Build, Draw↔Photo]` | `[Output: 9:16 / 16:9, OBS URL]` | `[Reset]`.
   - **Co-Host Controls (`src/components/CoHostColumn.tsx`)**:
     - Header mode toggle (`Off` / `Assist` / `Auto`) with 3-second cancel ring.
     - Four compact non-scrolling tabs: **Answer** (draft composer + `Show on stream ⏎`), **Parts** (2-column clickable part list with `1–9` hotkey chips), **Voice** (6 languages, `Speak live`, `30 s tour`, Hold-`V` `Say it, see it`), and **Camera AI** (1-FPS Gemini vision watcher).
   - **Show Tray (`src/components/ShowTray.tsx`)**: Docked `112 px` horizontal product strip with `240 px` cards, SVG thumbnails, ready/drawing/not-drawn status dot, live draw timer, quick `Draw` button, drag-to-reorder, and `+ Add product`.
3. **Products (`src/components/ProductsScreen.tsx` & `src/components/ProductCard.tsx`)**:
   - Defaults every F13 generation to `photo: true` & `labels: true`, shows an inline **Drawing ↔ Photo** wipe slider with locked labels on each product card, supports 55 F13 languages, Gemini Prompt Curation, ClickHouse inventory sync, and shimmer progress + elapsed draw timer.
4. **Analytics (`src/components/DashboardScreen.tsx`)**: 6-Partner Live Health Strip, ClickHouse `query X ms` latency badge, KPI cards, Top SVG parts chart, F13 chart generator, and ClickHouse table inspector.
5. **Security & Credits (`src/components/SecurityScreen.tsx`)**: 6 Partner cards, live Aikido SAST workspace audit (`0` findings), committed `package-lock.json` SCA badge, and interactive SVG/file threat scanner.

---

## 5. Keyboard Shortcuts (`APP_CONFIG.hotkeys`)

| Hotkey | Action |
| --- | --- |
| `1 – 9` | Point & speak product part 1–9 (`Alt+1–9` pins Show Tray product 1–9) |
| `Shift + 1..4` | Snap F13 product zone: Lower-Right, Lower-Left, Bottom Dock, Hero Focus |
| `P` | Flip Drawing ↔ Photo reveal (`0% ↔ 100%`) with labels locked on top |
| `[` / `]` | Step Drawing ↔ Photo reveal by `−10%` / `+10%` |
| `B` | Replay 1.2s stroke build animation + 60ms staggered label pop-in |
| `V` (hold) | **Say it, see it** — speak a product spec to draw a fresh F13 overlay |
| `Space` | Show or hide the live F13 overlay in OBS |
| `Enter` | Show & speak the drafted Co-Host answer on stream |
| `Arrows` | Move product zone 1.5% (`Shift+Arrows`: 5%) |
| `+` / `−` | Resize product zone scale (`0.4× – 1.8×`) |
| `3` | Cycle 3D view mode: `Flat → Tilt → Explode` |
| `I / J / K / L` | Rotate 3D Tilt / Explode view in 4° steps |
| `T` | Toggle overlay card theme (Dark / Light) |
| `R` | Reset position, scale, photo wipe, and 3D rotation |
| `Esc` | Hide answer card or close active modal/drawer |
| `?` | Open or close keyboard shortcuts modal |

---

## 6. Local Proxy Contract & Partner Secrets
- **Local F13 / OBS Proxy** (optional fallback at `http://127.0.0.1:8013`):
  - `POST /api/draw` — `{ prompt, kind, language, photo: true, labels: true, image_data_url? }` → `{ svg, photo_data_url? }`
  - `GET /api/cache` — returns cached SVGs/photos
  - `POST /api/state` — throttled ≤ 5 req/s (`200 ms`) overlay sync payload
- **Server-Only Environment Variables** (never exposed to browser):
  - `GEMINI_API_KEY` — Gemini (`gemini-4-hydrogen`)
  - `ESPRESSO_API_KEY` — F13 Espresso Cloud API (falls back to local `:8013` or starter vector + seeded aligned backpack photo if unset)
  - `GRADIUM_API_KEY` — Gradium REST TTS (falls back to Web Speech synthesis if unset)
  - `TAVILY_API_KEY` — Tavily live web search
  - `CLICKHOUSE_URL`, `CLICKHOUSE_USER`, `CLICKHOUSE_PASSWORD` — ClickHouse Cloud inventory & events
  - `YOUTUBE_API_KEY` — YouTube Live Chat polling (optional; Demo & Paste work offline)
