# Co-Host — System Architecture

> **Synced to the live Co-Host codebase (`server.ts`, `src/server/*`, `src/services/*`, `src/components/*`).**
> Built for transparent jury evaluation across **Gemini**, **F13 Espresso**, **Gradium**, **Tavily**, **ClickHouse Cloud**, and **Aikido Security**.

---

## 1. High-Level Topology

```text
                        ┌──────────────────────────────────────────────────────┐
                        │               SELLER STUDIO (LAPTOP)                 │
                        │  Camera -> OBS Studio (1920x1080 + Virtual Camera)   │
                        │  OBS Browser Source -> :8013/web/overlay.html        │
                        └──────────────────────────▲───────────────────────────┘
                                                   │ POST /api/state
                                                   │ POST /api/draw (F13 Espresso)
                                                   │ GET  /api/cache
┌──────────────────────────────────────────────────┴───────────────────────────┐
│  Co-Host Browser SPA — Whatnot-Inspired 3-Column Live Seller Studio (:3000)  │
│  ┌─────────────────────┬──────────────────────────────┬────────────────────┐ │
│  │ Left: Show Tray     │ Center: Broadcast Monitor    │ Right: Live Chat   │ │
│  │ • Pinned catalog    │ • Dark obsidian 16:9 stage   │ • Newest-first     │ │
│  │ • Audio Description │ • LIVE / STANDBY HUD         │   chat & traces    │ │
│  │ • Auto Co-Host Cam  │ • Sanitized F13 SVG + Ring   │ • F13 Tool button  │ │
│  │ • Demo Chat runner  │ • Pinned product price dock  │ • Bottom composer  │ │
│  │                     │ • Quick-tap Spotlight Parts  │   (300-char cap)   │ │
│  └─────────────────────┴──────────────────────────────┴────────────────────┘ │
│  Deterministic Core: svgSanitizer.ts -> sceneGraphBuilder.ts (sceneForAI)    │
└──────────────────────────────────────┬───────────────────────────────────────┘
                                       │ Same-origin HTTP/HTTPS (Port 3000)
                                       ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│  Co-Host Express Backend (`server.ts`, Port 3000 — All Cloud Secrets Here)   │
│                                                                              │
│  ┌────────────────────────────────────┐  ┌─────────────────────────────────┐ │
│  │ Gemini Routes (`/api/gemini/*`)    │  │ Partner Routes (`/api/partners`)│ │
│  │ Model: gemini-4-hydrogen (LOW)     │  │                                 │ │
│  │ • POST /guard       (JSON guard)   │  │ • GET  /status (live probes)    │ │
│  │ • POST /tool-route  (Fn Calling) ──┼──┼─► triggers f13_draw_diagram     │ │
│  │ • POST /answer      (Scene Q&A)    │  │ • GET  /search  -> Tavily REST  │ │
│  │ • POST /web-answer  (Cite domain)  │  │ • POST /tts     -> Gradium WAV  │ │
│  │ • POST /audio-description (30s)    │  │ • POST /event   -> ClickHouse   │ │
│  │ • POST /recognize   (Webcam)       │  │ • GET  /stats   -> ClickHouse   │ │
│  └────────────────────────────────────┘  └─────────────────────────────────┘ │
└──────────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Core Architectural Principles

### 2.1 Deterministic Scene Graph (Code, Never Raw SVG to AI)
Raster images cannot be addressed part-by-part. **F13 Espresso** generates clean, labelled vector SVGs with `<text>` nodes and leader lines (`<line>`, `<path>`, `<polyline>`).
1. `src/services/svgSanitizer.ts` strips `<script>`, `<foreignObject>`, `<iframe>`, `<object>`, `<embed>`, `<a>`, `on*` handlers, `javascript:` URIs, and external `href`s before any SVG mounts.
2. `src/services/sceneGraphBuilder.ts` extracts exact geometry directly from SVG coordinates into a compact JSON schema:
   ```json
   {
     "labels": [
       {
         "id": "L2",
         "text": "Laptop pocket",
         "bbox": { "x": 2.5, "y": 32.5, "w": 9.0, "h": 6.5 },
         "anchor": { "x": 34.6, "y": 41.2 },
         "isTitle": false
       }
     ]
   }
   ```
   - Vertically stacked multi-line labels (`"Laptop"` + `"pocket"`) are merged into `"Laptop pocket"`.
   - Leader-line far-end coordinates become `anchor` (`{ x, y }` percentages) for the pulsing spotlight ring.
   - Pure numbers are omitted from `sceneForAI()`.
3. Gemini **never receives raw SVG**. Every `labelText` returned by Gemini is strictly validated by `src/services/responseValidators.ts` against exact scene-graph labels before ringing the overlay.

### 2.2 Gemini Function Calling → F13 Espresso Tool Pipeline (`/api/gemini/tool-route`)
When a viewer sends a safe question in Live Chat, Co-Host calls `POST /api/gemini/tool-route` (`src/server/f13ToolAgent.ts`), which binds **3 `@google/genai` `FunctionDeclaration` tools** to `gemini-4-hydrogen`:

| Tool Name | When Gemini Invokes It | Execution Flow |
|---|---|---|
| `f13_draw_diagram` | Viewer asks to **draw, zoom into, diagram, show a cutaway, or generate a labelled chart/view** (or asks for an overlay in another language). | Returns `{ request, language, answer }`. The client automatically calls F13 `POST /api/draw` (300 s timeout, retry on 502/504), sanitizes the new SVG, updates the live Broadcast Monitor, pushes `POST /api/state` to OBS, logs to ClickHouse, and speaks the confirmation via Gradium. |
| `highlight_product_part` | Viewer asks about an existing product part covered by seller facts and the current scene graph. | Validated deterministically against `scene.labels` (`parseF13ToolCall`). Rings the exact part, updates the OBS answer card, speaks via Gradium, and logs `kind: "question"`. |
| `search_product_specs` | Viewer asks an external spec/weight/material question not answered by seller facts. | Queries `GET /api/partners/search` (**Tavily**), synthesizes a ≤ 20-word answer via `POST /api/gemini/web-answer`, verifies `sourceDomain` against real Tavily URLs, and displays `verified · <domain>`. |

> **Graceful Degradation**: If the local F13 server (`http://localhost:8013`) is unreachable when Gemini invokes `f13_draw_diagram`, Co-Host logs the complete Gemini tool trace in Live Chat (`Gemini called f13_draw_diagram(...)`) and tells the host to start `./start.sh` on `:8013` without crashing the stream.

---

## 3. End-to-End Request Flows

### 3.1 Live Viewer Question & Security Flow
```text
Viewer Chat (<= 300 chars, 1 msg / 3s per handle)
  │
  ▼
1. Local Regex Guard (`quickGuard` in chatSecurity.ts)
   └─ Blocks rule overrides, price tampering, links immediately (0 API cost)
  │
  ▼
2. Server Structured Guard (`POST /api/gemini/guard`)
   ├─ intent === "attack" || !safe -> Red Blocked Card + ClickHouse (kind:"blocked", blocked:1)
   ├─ intent === "buy"             -> Plain-text buy link on OBS + Gradium TTS
   ├─ intent === "chatter"         -> Logged quietly, overlay untouched
   └─ intent === "question"        -> Proceed to Step 3
  │
  ▼
3. Gemini Function Calling Router (`POST /api/gemini/tool-route`)
   ├─ tool: f13_draw_diagram       -> Calls F13 POST /api/draw -> sanitizes SVG -> OBS /api/state -> Gradium TTS
   ├─ tool: search_product_specs   -> Tavily /api/partners/search -> /api/gemini/web-answer -> verified badge
   └─ tool: highlight_product_part -> Rings exact SVG label -> OBS /api/state -> Gradium TTS -> ClickHouse
```

### 3.2 Accessible 30-Second Audio Description Tour
1. Seller clicks **Audio Description** in the Left Show Tray.
2. `POST /api/gemini/audio-description` produces `{ intro, steps: [{ labelText, sentence }] }`.
3. `validateAudioDescriptionTour()` drops any hallucinated label and sorts steps strictly **top-to-bottom by `bbox.y`**.
4. Co-Host speaks the intro via Gradium (or browser voice fallback), then sequentially rings each part on the Broadcast Monitor + OBS `/api/state`, waiting for each audio clip to finish before advancing, and logs `kind: "audio_description"` to ClickHouse.

### 3.3 Auto Co-Host Webcam Switching
1. Seller enables **Auto Co-Host** and selects **OBS Virtual Camera** (or any webcam).
2. Every 2 seconds, a 640px JPEG frame is posted to `POST /api/gemini/recognize`.
3. `AutoCohostStreakTracker` switches the live product overlay **only after 2 consecutive readings > 0.75 confidence** for the same catalog product, eliminating broadcast flicker.

---

## 4. Component & Secret Isolation Boundary

| Component | Runtime Location | Secrets Held | Never Exposed To |
|---|---|---|---|
| **Co-Host Browser SPA** | Host Chrome tab (`http://localhost:3000`) | **None** (only editable local server URL `http://localhost:8013`) | N/A |
| **Express Server (`server.ts`)** | AI Studio / Node.js container (port `3000`) | `GEMINI_API_KEY`, `TAVILY_API_KEY`, `GRADIUM_API_KEY`, `CLICKHOUSE_URL`, `CLICKHOUSE_USER`, `CLICKHOUSE_PASSWORD` | Browser JS bundle, DOM, Settings UI, logs |
| **Local Relay (`server.py` / `:8013`)** | Seller's streaming laptop | `ESPRESSO_API_KEY` (F13) + OBS overlay state | Cloud container / browser |

---

## 5. Data Contracts & Storage

### 5.1 ClickHouse Cloud Schema (`cohost_events`)
Automatically provisioned idempotently by `ensureClickHouseTable()` in `src/server/clickhouseService.ts`:

```sql
CREATE TABLE IF NOT EXISTS cohost_events (
  ts         UInt64,                    -- epoch milliseconds
  session    String,                    -- e.g. 'live-stream'
  product_id String,                    -- e.g. 'bag'
  label_id   String,                    -- e.g. 'L2'
  label      String,                    -- exact SVG label, e.g. 'Laptop pocket'
  kind       LowCardinality(String),    -- question | highlight | blocked | audio_description
  viewer     String,                    -- viewer handle
  language   LowCardinality(String),    -- en | de | tr | ar | fr | es
  blocked    UInt8                      -- 1 for blocked attacks, 0 otherwise
) ENGINE = MergeTree
ORDER BY (product_id, ts);
```

### 5.2 Local F13 Relay Contract (`:8013`)
- `POST /api/draw` — `{ request: string, labels?: boolean, language?: string, image?: string }` → returns OpenAI-style chat completion JSON where `choices[0].message.content` contains the raw SVG (300 s timeout, automatic retry once on HTTP `502`/`504`/`429`).
- `GET /api/cache` / `GET /api/cache/{id}` — lists and fetches cached F13 SVG drawings.
- `POST /api/state` — `{ visible, product: { name, price }, svg, highlight, card: { text, source }, askedBy, lang }` → updates OBS Browser Source (`/web/overlay.html`).

### 5.3 Gradium TTS Configuration
- **Default endpoint (`GRADIUM_TTS_URL`)**: `https://api.gradium.ai/api/speech/tts` (global auto-routing; EU `https://eu.api.gradium.ai/api/speech/tts`, US `https://us.api.gradium.ai/api/speech/tts`).
- **Default voice (`GRADIUM_VOICE_ID`)**: `YTpq7expH9539ERJ` (override with any voice `uid` copied from `studio.gradium.ai` → **Voice Library** or **Voice Design**).
- **Audio format**: `output_format: "wav"`, `only_audio: true`, authenticated via `x-api-key`. Falls back seamlessly to local `:8013/api/tts` then browser `window.speechSynthesis`.

---

## 6. Verification & Demo Runbook

1. **Automated Unit Suite**: `npx tsx --test src/tests/cohostCore.test.ts` (7 suites covering SVG XSS sanitization, multi-line scene graph math, chat guards/rate limits, anti-hallucination validators, Auto Co-Host streaks, ClickHouse schema whitelisting, Gradium fallback, and Gemini Function Calling `parseF13ToolCall`).
2. **Live Partner Health Check**: Open **Settings → Partner status** (`GET /api/partners/status`) to confirm live green `✓` checks for Gemini, Tavily, Gradium, and ClickHouse (plus F13 when `:8013` is running).
3. **3-Minute Live Jury Demo**:
   - **Step 1 (Whatnot Broadcast Stage)**: Click **Show overlay** on `Leather backpack (€129)` and tap a **Spotlight Part** chip (`Laptop pocket`).
   - **Step 2 (Gemini → F13 Function Calling)**: Click **Ask Gemini to draw with F13 tool** in Live Chat to watch Gemini autonomously emit `f13_draw_diagram` and execute `/api/draw`.
   - **Step 3 (5-Scenario Demo Chat)**: Click **Demo chat** in the left Show Tray to showcase Q&A ringing, Tavily `verified · domain`, Turkish multilingual speech, buy-link handling, and red Aikido prompt-injection blocking.
   - **Step 4 (Accessibility & Analytics)**: Click **Audio description** for the 30-second blind-viewer tour, then open **Dashboard** to see real-time ClickHouse bars and **Draw with F13**.
