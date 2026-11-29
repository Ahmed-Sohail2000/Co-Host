# Co-host — Live-Shopping AI Co-host powered by F13 Espresso

> **Pitch:** *"Every live seller deserves a co-host."*
> Built at **Big Berlin Hack (28–29 Nov 2026)** for the **F13 Espresso Track**.

## The Problem & Why Native Vector Graphics (F13 Espresso) Win

Live-shopping sellers (on Whatnot, TikTok Shop, etc.) run fast auctions across collectibles, trading cards, sneakers, fashion, kitchen appliances, and electronics. Buyers hesitate to bid when they don't understand what makes an item special — and sellers can't answer every chat question while holding a product on camera.

Static AI image generators fail here: you get a flat raster image with no precise control, blurry zoom, and no way to point to a specific feature on cue.

**Co-host** embeds **F13 Espresso's native SVG vector graphics** directly into the live stream via an **OBS Studio Browser Source**:
- **Lossless `viewBox` Macro Zoom (`2.3×`):** Pressing `1–4` smoothly zooms the live vector camera directly onto a specific `<text>` label, leader line, and semantic `<g id="component-N">` part — staying razor-sharp at any resolution.
- **Snap Any Real Object → Live Vector (`<7s`):** Using F13's multimodal image input, the seller can snap any physical product from their phone remote (`📸 Snap Any Object → Vector Card`) and get a labelled vector overlay ready to put on stream in seconds.
- **Traceable Facts & Zero-Hallucination Guardrails:** Every product fact is researched with clickable Tavily sources, prices are never guessed from web search, label highlights are strictly constrained to extracted SVG `<text>` nodes, and every product card requires seller approval before going on air.

---

## Architecture

```
Whatnot CSV / Product Photo
         │
         ▼
  Node.js + Express (server.mjs)
   ├── Tavily (@tavily/core) ──► Verified product sources
   ├── Google Gemini (@google/genai) ──► Traceable facts + F13 prompt + constrained label mapping
   ├── F13 Espresso API (src/f13.mjs) ──► Native SVG vector cards (text & multimodal image input)
   └── Server-Sent Events (/api/events, 25s heartbeat)
         │
         ├──► Seller Console (/)          — Prep, Show Switcher, Overlay Library, Live Control + QR
         ├──► OBS Overlay (/overlay)      — Transparent 1920×1080 Browser Source + Macro Zoom + Stamps
         └──► Phone Remote (/remote)      — Bottom thumb-zone controls + Live Camera Snap
```

---

## Partner Technologies (5 Official Big Berlin Hack Partners)

1. **F13 Espresso API** (`POST /v1/chat/completions`, `model: "espresso"`, [src/f13.mjs](src/f13.mjs)) — Native SVG vector generation (`labels: true`, `language`, multimodal `image_url` input for live camera snaps).
2. **Google Gemini API** (`@google/genai`, `gemini-3-flash-preview`, [src/llm.mjs](src/llm.mjs)) — Structured JSON extraction for product facts, F13 prompt authoring, live library routing, and constrained label mapping.
3. **Tavily Search API** (`@tavily/core`, [src/research.mjs](src/research.mjs)) — Real-time web research returning traceable source URLs for every product fact.
4. **Gradium Realtime STT API** (`wss://api.gradium.ai/api/speech/asr`, [src/gradium.mjs](src/gradium.mjs)) — Hands-free **🎙️ Voice Cue**: seller talks naturally on stream, Gradium transcribes 24 kHz PCM in real time, and Co-host routes the transcript into an instant library card or a live F13 vector card in the Ready Tray for 1-tap approval.
5. **ClickHouse Cloud** (HTTPS SQL API, `cohost_events` MergeTree table, [src/clickhouse.mjs](src/clickhouse.mjs)) — Real-time live-show observability and analytics tracking every card cue, highlighted feature, live question, camera snap, and voice narration (with in-memory buffer fallback when unconfigured).

**Runtime & Frontend:** Node.js 20+ (ESM), Express 5, Server-Sent Events (SSE), vanilla HTML/CSS/JS (zero build step), OBS Studio Browser Source.

---

## Setup & Installation

### Prerequisites
- **Node.js 20+** (`node -v`)
- API keys for **F13 Espresso**, **Google Gemini**, and **Tavily**
- **OBS Studio** (optional, for live streaming; `/overlay?preview=1` works in any browser)

### 1. Install dependencies
```bash
npm install
```

### 2. Configure environment variables
```bash
cp .env.example .env
```
Edit `.env` and fill in:
```env
PORT=3014
ESPRESSO_API_KEY=your_f13_key
GEMINI_API_KEY=your_gemini_key
GEMINI_MODEL=gemini-3-flash-preview
TAVILY_API_KEY=your_tavily_key
```

### 3. Run the server
```bash
npm run dev
```
Open:
- **Seller Console:** `http://localhost:3014/`
- **OBS Browser Source (1920×1080):** `http://localhost:3014/overlay` (or `/overlay?preview=1` for studio preview)
- **Phone Remote:** Scan the QR code in the Console sidebar (or visit `http://<your-lan-ip>:3014/remote` on the same Wi-Fi/hotspot)

---

## Live Controls (One-Hand German QWERTZ / QWERTY Ergonomics)

- **`Space`** — Show / toggle active product card on stream
- **`1` – `4`** — Macro-zoom highlight Fact 1–4 + bottom caption bar
- **`Esc`** — Hide overlay immediately
- **`←` / `→`** — Previous / Next product in the run of show
- **OBS Layouts:** Switch live between `Top-Right`, `Top-Left`, `Bottom-Left`, `Floating Sticker` (transparent no-box vector), and `9:16 Vertical Stream`, plus `SOLD!` / `AUTHENTIC` vector stamps.

---

## Server API Reference

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/events` | SSE live state stream (with 25s heartbeat) |
| `GET` | `/api/state` | Full JSON state snapshot (shows, active product, onAir, tray, allOverlays) |
| `GET` | `/api/health` | Connection status for API keys + LAN remote URL |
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
